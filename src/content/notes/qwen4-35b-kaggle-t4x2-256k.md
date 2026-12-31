---
title: 用两张免费 T4 跑 256K 上下文：Qwen4-35B 的 Kaggle 免编译实战
pubDate: 2026-12-07
cover: notes/qwen4-35b-kaggle-t4x2-256k/cover.svg
tags: [大模型推理, 性能优化, 量化, Kaggle, llama.cpp, Qwen4]
draft: false
---

> **核心导读**：Kaggle 免费双卡 T4，单卡 16 GiB，合计 30 GiB 可用显存；模型是 33.0 GiB 的 Qwen4-35B-A3B IQ4_XS，还要开 256K 上下文。按常规思路，这组数字凑不到一起。
>
> 实际跑通了：把 11.5 GB 的 n-gram 嵌入表卸到系统内存，主模型平分双卡，Flash Attention + q8_0 KV 量化，256K 配置一次加载成功、零降级。热态生成 **34.28 tok/s**，提示处理 **77.65 tok/s**。
>
> 这篇记录完整参数、实测数字和五个坑。所有数字来自 2026-12-06 至 12-07 的实机台账；没有测过的，不写。

---

## 一、先把约束摆出来

- **GPU**：Kaggle T4×2，单卡 16 GiB。
- **可用显存**：合计约 30 GiB（实际每卡可用 15,360 MiB）。
- **CPU**：4 vCPU。
- **系统盘**：`/kaggle/working` 20 GiB；`/tmp` 实测可用 **2,513.1 GiB**。
- **模型**：Qwen4-35B-A3B，IQ4_XS，**33.0 GiB**。
- **目标上下文**：256K（262,144 tokens）。

三个硬约束：

1. 模型 33.0 GiB，已经超过两张卡合计的 30 GiB；
2. 还要放 KV 缓存，256K 上下文下不是小数目；
3. Kaggle 只有 4 核 CPU，源码编译 CUDA 要 1–2 小时。

所以不能「把模型整块塞进显存」，只能拆。

## 二、免编译：30 秒拿到 CUDA 版 llama.cpp

Kaggle 的内核环境不适合现场编译。改用 llama.cpp 官方滚动发布的预编译包：

```text
llama-b13026-bin-ubuntu-cuda-12.8-x64.tar.gz
cudart-llama-b13026-bin-ubuntu-cuda-12.8-x64.tar.gz
```

两个包解压后，有一个容易漏的细节：**cudart 要解到独立目录，并把其中的 `.so` 复制到 `llama-server` 同级目录，再设 `LD_LIBRARY_PATH`**。否则 `llama-server` 能启动，但认不出 GPU，所有层都跑在 CPU 上。

这一步从下载到能跑，大约 30 秒。

## 三、拆显存：把 11.5 GB 的嵌入表请出显存

读 GGUF 文件头，可以看到一个异常大的张量：

```text
per_layer_token_embd.weight
```

它对应约 20.48B 参数，量化后约 **11.5 GB**。这是 n-gram 词嵌入表，不是 transformer 主干。把它留在显存里，两张 T4 根本不够。

启动参数只做一件事：**把这个张量单独卸载到 CPU，其余层全部上 GPU**。

```bash
llama-server \
  -m Qwen4-35B-A3B-Uncensored-AD-IQ4_XS.gguf \
  -ngl 99 \
  -ot "per_layer_token_embd\.weight=CPU" \
  -sm layer \
  -ts 1,1 \
  -c 262144 -fa on -ctk q8_0 -ctv q8_0 \
  --host 127.0.0.1 --port 8080
```

四个参数的分工：

- `-ngl 99`：所有层都交给 GPU；
- `-ot ...=CPU`：只把嵌入表这一个张量留在 CPU；
- `-sm layer` + `-ts 1,1`：按层切分，两张卡各一半；
- `-c 262144 -fa on -ctk q8_0 -ctv q8_0`：256K 上下文、Flash Attention、8-bit KV 缓存量化。

效果：

| 配置 | 双卡显存占用 | 每卡余量 |
|---|---|---|
| 16K 上下文 | 10.5 GiB + 10.4 GiB | 约 4.5 GiB |
| 256K + q8_0 KV | **13,285 + 13,279 MiB** | 约 2 GiB |

256K 配置下，每卡只剩约 2 GiB 余量。这是能跑和 OOM 之间的窄缝。

![显存拆分：主模型上双卡，嵌入表留内存](./_qwen4-35b-kaggle-t4x2-256k/01-memory-split.svg)

## 四、256K 的加载策略：先满血，失败再降级

脚本里预置了三档配置，按顺序尝试：

1. `256K-q8_0`：`-c 262144 -fa on -ctk q8_0 -ctv q8_0`
2. `256K-q4_0`：同上，KV 降到 4-bit
3. `128K-q8_0`：上下文减半，KV 保持 8-bit

实机结果是 **第一档一次加载成功，零降级**。这一点比数字本身更重要：它说明 30 GiB 显存 + 11.5 GB CPU 卸载的组合，确实能覆盖 256K。

代价是启动时间：33 GB 模型下载约 5 分钟，256K 加载约 3 分 20 秒，隧道建立 17 秒，**总计 512 秒（8 分 32 秒）**。

## 五、实测：冷启动和热态是两个世界

| 指标 | 冷启动第 1 条 | 热态第 2 条 |
|---|---:|---:|
| 提示处理 | **0.37 tok/s**（101.6 秒） | **77.65 tok/s**（0.33 秒） |
| 生成 | **11.25 tok/s** | **34.28 tok/s** |

冷启动的 101.6 秒不是模型慢，是 **mmap 首次缺页**：11.5 GB 的嵌入表放在系统内存映射里，第一次请求要把它从磁盘冷读进来。读完之后，热态提示处理快了 **208 倍**。

生成速度 34.28 tok/s，比原帖在同类硬件上的 21 tok/s 高约 63%，已经接近 Colab L4 的水平。

这次端到端实测总在线 **11 分钟**就停机止损，没有长时间占用免费额度。

![冷启动 vs 热态：提示处理 208 倍差距](./_qwen4-35b-kaggle-t4x2-256k/02-cold-vs-hot.svg)

## 六、和 Colab L4 对比：别混用两套数字

Colab L4 单卡 23 GiB，同一模型、同样把嵌入表放内存，但配置不同，数字也不同：

- **Kaggle T4×2 · 256K / q8_0**：提示 **77.65**、生成 **34.28** tok/s；显存 13,285 + 13,279 MiB。
- **Colab L4 · 256K / q8_0**：提示 31.35、生成 18.84 tok/s；显存 20,164 / 23,034 MiB。
- **Colab L4 · 16K**：提示 44.0、生成 39.4 tok/s。

**这里必须说明口径**：转派材料里的 44.0 / 39.4 tok/s 是 Colab L4 在 **16K** 配置下的数字；256K 配置下，台账记录的是 31.35 / 18.84。两者不能混着引用。

对比结论：

- **生成速度**：L4 单卡在 16K 下更快（39.4 vs 34.28），但 256K 下反而降到 18.84；
- **显存宽裕度**：双 T4 合计 30 GiB，比 L4 的 23 GiB 更适合长上下文；
- **可用性**：L4 经常遇到区域无库存，`create_runtime` 直接 `Precondition check failed`；Kaggle 免费但 CLI 排队久。

## 七、五个真实的坑

### 7.1 `releases/latest` 指向旧 tag

llama.cpp 的 `releases/latest` 指向 `v1.1.1`，而支持 `qwen4exp` 的预编译包在滚动发布 `b13026`。按 latest 下载，会拿到一个不认新模型的版本。

### 7.2 `--no-mmap` 已被移除

新版 `b13026` 传入 `--no-mmap` 会直接 `rc=1 invalid argument` 退出。正确的解法不是找替代参数，而是**在启动就绪、暴露隧道之前，自动发一条 `max_tokens: 4` 的预热请求**，把 101 秒冷读盘消化在开机阶段。用户拿到 URL 时，首句就是 34 tok/s。

### 7.3 Cloudflare Quick Tunnel 在 Kaggle 触发 429

Kaggle 共享出口 IP 容易触发 `trycloudflare.com` 的 429 限流。解决方法是显式加 `--protocol http2`，并实现三级回落：`cloudflared` → `localhost.run` → `serveo.net`。

### 7.4 CLI 批处理队列 vs 网页交互会话

`kaggle kernels push`（Commit Run）实测早晚都要排队 **20–40 分钟**；网页端的 Draft Session 几乎 **0 秒**分到卡。急用不要走 CLI。

### 7.5 随开随关，防止烧额度

免费额度不是无限。做法是：

- 固定端口的 OpenAI 兼容代理部署在**局域网 Linux 宿主机**，不污染本机环境；
- 对接 Magpie 的独立路由组；
- 远端内核内置一次性密钥保护的 `/__shutdown` 端点；
- 15 分钟空闲自动退出，双保险。

![架构：局域网代理 → Magpie → 隧道 → Kaggle / Colab](./_qwen4-35b-kaggle-t4x2-256k/03-architecture.svg)

## 八、适用边界

这套方案适合：

- 想用免费算力做长上下文实验；
- 能接受 8–9 分钟冷启动；
- 任务可以批处理，不需要 7×24 在线；
- 对隧道 URL 变化不敏感。

不适合：

- 生产 SLA；
- 高并发；
- 需要固定公网入口；
- 对冷启动敏感的首句体验（除非预热）。

还有一个风险：256K 配置每卡只剩约 2 GiB 余量。长 prompt + 并发请求叠加时，仍可能 OOM；脚本的三档降级是兜底，不是保险。

## 九、结论

两张免费 T4 跑 256K，靠的不是「模型变小了」，而是三件事同时成立：

1. **免编译**：官方预编译 CUDA 包，30 秒可用；
2. **精准卸载**：只把 11.5 GB 的 n-gram 嵌入表放 CPU，主模型平分双卡；
3. **KV 量化**：Flash Attention + q8_0，把 256K 的 KV 缓存压进剩余显存。

最终热态生成 34.28 tok/s、提示处理 77.65 tok/s，冷启动 512 秒，11 分钟停机。数字不算惊艳，但在一分钱不花的双 T4 上，这个组合已经越过了「能跑」的门槛。

如果只记一件事：**冷启动的 101 秒是 mmap 首次缺页，不是模型慢；预热请求能把它藏起来。**

---

## 参考资料

- llama.cpp 官方发布（预编译 CUDA 包，tag `b13026`）：<https://github.com/ggml-org/llama.cpp/releases>
- 模型：`AtomicChat/Qwen4-35B-A3B-Uncensored-AD-IQ4_XS`（GGUF，IQ4_XS，33.0 GiB）
- 实测台账：`Shared/kaggle-qwen4/run-ledger.md`、`Shared/colab-qwen4/run-ledger.md`（2026-12-06 至 12-07）
- 参考脚本：`Shared/kaggle-qwen4/kaggle_server.py`、`Shared/colab-qwen4/proxy_server.py`（只读，已脱敏）

**说明**

- 所有 tok/s、显存、耗时均来自上述实机台账；未测数字没有写入。
- Colab L4 的 44.0 / 39.4 tok/s 是 16K 配置，256K 配置为 31.35 / 18.84，正文已分列。
- 个人账号、内网地址、缓存盘 ID、启动密钥均已省略或泛化。
- 免费平台的政策与配额会变，部署前以当期条款为准。