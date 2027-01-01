---
title: llama.cpp v1.3.0 实测：提示缓存跨重启，MoE 缓存在 M4 Pro 上没开起来
pubDate: 2027-01-01
cover: notes/llamacpp-v130-disk-prompt-cache-and-moe-cache/cover.svg
tags: [llama.cpp, 本地推理, 一手实测, 大模型推理, 性能优化]
keywords: [llama.cpp v1.3.0, prompt cache, cache-disk, moe-cache-fit, moe-cache-mib, Qwen4-35B-A3B, 提示缓存持久化]
draft: false
---

> **核心导读**：llama.cpp 发了 v1.3.0，一周里最值得看的两处改动是**服务端持久化提示缓存**（`--cache-disk`）和 **MoE 专家缓存**（`--moe-cache-fit` / `--moe-cache-mib`）。我在 M4 Pro 上从源码建了 v1.3.0（tag `v1.3.0`，commit `f1abd29`），拿本机 Qwen4-35B-A3B 把两个点都跑了一遍：**跨进程提示缓存成功了**——一条 1,448 token 的提示，冷启动 2.56 秒、重启后 0.27 秒（prefill 2388.6 ms → 64.6 ms）；**MoE 缓存没开起来**——不是版本缺陷，是启用条件在这台机器上没被满足：引擎明确打了一行 `no layer has all of its experts in CPU memory, MoE cache is disabled`，下面把三条尝试和这条日志一起摆出来。

## 一、这一周 llama.cpp 改了什么

v1.3.0 的发布说明很长，按「能影响部署决策」拆成三块：

| 方向 | 内容 | 我的判断 |
|---|---|---|
| 模型支持 | Aion Instruct、Quark、Mistral NemoChonk Nano/Flash、GLM-5.4、MiniCPM-o 5.5、Granite Docling V2、Glimmer 1.5、HY4 Flash DFly2 | 逐条列型号的版本，除非你要的那个模型在里面，否则看一眼就过 |
| **服务端提示缓存** | `server: add disk-cache`（#32303）、`unified-KV preemption`、`server` 新增一批 `--cache-disk-*` 参数 | **本周最实务的改动**：前缀缓存第一次能跨进程、跨重启活着（下面第二章实测） |
| **MoE 缓存** | `--moe-cache-fit` 自动适配、`--moe-cache-mib`（GPU 侧）、`--moe-cache-host-mib`（主机/磁盘侧）、`--moe-cache-cpu-share`（缓存未命中时由 CPU 计算的比例） | 方向对，但对**模型能整个放进显存**的机器来说，这条等于不生效（第三章） |
| 其它 | BF16 激活（可选）、稀疏 KV 卸载（`--kv-offload-dir`）、`llama serve` 改由服务模式支撑、ggml 升到 v1.4.0、BPE 预分词器换掉 `std::regex` | 集成方要检查 `llama.h` / `mtmd.h` / server 的参数变化 |

同周还有两个窄幅补丁，单独列出来，因为一个涉及缓存布局、一个只影响特定后端：

- **b13866（DFly2 投机解码 × 量化 KV / 多模态）**：DFly2 现在可以在**量化 KV 缓存**和带 `mmproj` 的目标模型下工作；同时给 HY4 Flash 的量化 KV 补上了 MLA key 的 **Hadamard 旋转**——SWA 与稀疏层在写入前旋转 Q、K，在 `wv_b` 之前把 latent 输出旋回，DFly2 draft 读目标行时反向旋转。**代价：MLA key 现在以旋转后的形式存储，依赖旧 KV 布局、自己读 K 缓存的代码需要跟着改。** 发布说明没有吞吐或精度数据。
- **b13870（Vulkan 后端 MoE 缓存算子）**：用计算着色器实现 `ggml_internal_cache_assign/fill/book`，走 buffer device address，要求 64 位整数；只支持 4 字节拷贝粒度，带 share 的 assign 不支持（查找回落主机侧），llvmpipe 下禁用。只对 Vulkan 后端有意义。

## 二、环境：为什么必须从源码建

| 构建 | 版本 | 加载本机 Qwen4-35B-A3B（`qwen4exp` 架构） |
|---|---|---|
| Homebrew `llama.cpp` | build 10520 / 1.2.0 | **失败**：`unknown model architecture: 'qwen4exp'` |
| `~/dev/llama-b13070` | 旧构建 | 可用 |
| 自建 tag `v1.3.0`（commit `f1abd29`） | `1.3.0-dev (build 1)` | **可用**（源码里 `LLM_ARCH_QWEN4EXP` 已在列） |

```bash
git clone --depth 1 --branch v1.3.0 https://github.com/ggml-org/llama.cpp llama-v130
cd llama-v130
cmake -B build -DCMAKE_BUILD_TYPE=Release -DGGML_METAL=ON \
  -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF
cmake --build build --target llama-server -j 8     # M4 Pro 上 45 秒建完
```

![v1.3.0 三个改动方向与本机可测性](./_llamacpp-v130-disk-prompt-cache-and-moe-cache/01-scope.svg)

## 三、实测 A：服务端提示缓存，跨重启还活着

启动（`-c 4096 -np 1`，只开一个槽）：

```bash
llama-server -m ~/models/qwen4-35b-a3b-uncensored/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -c 4096 -np 1 -t 6 --cache-disk /tmp/pcachedisk
```

同一条提示（分词后 1,441 个 token，原始文本走 `/completion`，没经 chat template 展开），跑三种状态：

| 状态 | 本次实算 token | 命中 token | prefill 耗时 | 端到端 |
|---|---:|---:|---:|---:|
| 冷启动（第 1 次） | 1,441 | 0 | **2388.6 ms** | **2.56 s** |
| 同进程再发 | 4 | 1,437 | 42.1 ms | 0.20 s |
| **进程重启后再发** | 4 | **1,437** | **64.6 ms** | **0.27 s** |

重启那一步的日志说得很直白——停机时写盘，启动时读回：

```text
# SIGTERM 优雅退出
saved prompt with 1448 tokens to disk, 161.613 MiB, '7248831a….cache'
# 重启后
disk prompt cache '/tmp/pcachedisk': 1 prompts, 0 other files, 161.613 MiB
loaded prompt with 1448 tokens from disk, 161.613 MiB
```

**端到端 2.56 s → 0.27 s（−89.5%），prefill 2388.6 ms → 64.6 ms（−97.3%）**。缓存跨进程、跨重启都活着，这就是「服务端持久化提示缓存」这句话的实际含义。

两个数字容易看岔，一并交代：表里「本次实算 + 命中」两列在三种状态下都等于 **1,441**（1,441+0、4+1,437、4+1,437），这是提示分词后的 token 数（日志 `prompt eval time = 2388.61 ms / 1441 tokens`）；
日志和落盘信息里出现的 **1,448** 是槽里序列的总长度：1,441 提示去掉末尾 1 个（给生成留位）再加 8 个生成 token（日志 `total time = 2545.24 ms / 1449 tokens` 即 1,441+8）。
命中后仍要重算末尾 **4** 个 token（1,441 − 1,437）：本机在 675、602、410 token 的提示上重算的也都是 4 个，属于这套引擎的缓存粒度，三次可复现。

![冷启动 2.56 s → 进程内 0.20 s → 重启后 0.27 s](./_llamacpp-v130-disk-prompt-cache-and-moe-cache/02-disk-cache.svg)

### 三个必须知道的触发条件

| 现象 | 原因（源码/日志） | 结论 |
|---|---|---|
| 第一次试 671 token 的提示，停机后目录里只有 `.lock`，没有 `.cache` | `--cache-disk-min-tokens` 默认 **1024**；短于它的提示不写盘 | 提示要够长（≥1024 token），否则等于没开 |
| 直接 `kill -9` 没留下文件 | 落盘发生在 `destroy()` → `flush_prompt_cache()`，必须**优雅退出**（SIGTERM / Ctrl-C） | 停机要发 TERM，别 kill -9 |
| 没设上限时目录会一直长 | `--cache-disk-max-size` 默认 `-1`（无上限）；写一个 1448 token 的提示占 **161.6 MiB**，约 114 KiB/token | 按「槽数 × 上下文长度 × 114 KiB」估空间，并配 `--cache-disk-max-size` |
| 启动就有一行警告 `--cache-disk is experimental` | 参数说明里写着「behavior and file format can change」 | 升级版本后旧缓存文件可能读不回来，当临时缓存看 |

## 四、实测 B：MoE 缓存为什么在这台机器上开不起来

先跑默认配置当基线（单槽 `-c 4096`，`-t 6`），输出长度 200 token；`--cpu-moe` 两行是 120 token 输出（CPU 专家慢，缩短了生成长度），**只有同一对（20.9–22.1 对 23.0–23.2）可以横比，别跨行比速度**：

| 配置 | 日志/判定 | 解码速度 |
|---|---|---:|
| 默认 | — | **45.9–46.0 tok/s** |
| `--moe-cache-fit` | `the model fits in the device memory (22249 of 38338 MiB free), no experts are kept in the CPU and the MoE cache is not used` | **46.1–46.2 tok/s** |
| `--n-cpu-moe 10` | 前 10 层专家放 CPU；无 MoE 缓存 | 40.0–40.3 tok/s |
| `--n-cpu-moe 10 --moe-cache-mib 2048` | `impl: no layer has all of its experts in CPU memory, MoE cache is disabled` | 40.0–40.3 tok/s |
| `--cpu-moe`（全部专家进 CPU） | 无缓存；120 token 输出 | 20.9–22.1 tok/s |
| `--cpu-moe --moe-cache-mib 2048` | **同样** `no layer has all of its experts in CPU memory, MoE cache is disabled` | 23.0–23.2 tok/s |
| `--cpu-moe --moe-cache-mib 2048 --load-mode none` | 同一行警告 | — |

三件事：

1. **`--moe-cache-fit` 在这台机器上等于空转**：48 GB 统一内存里模型 38.5 GB 装得下，它判定「没有专家需要留在 CPU」，于是缓存根本不启用（46.1 vs 46.0，差别在噪声里）。这个参数的价值在「装不下」的机器上。
2. **想强行试，用 `--moe-cache-mib` 也没成**：无论 `--n-cpu-moe 10` 还是 `--cpu-moe`，引擎都打同一行 `no layer has all of its experts in CPU memory, MoE cache is disabled`——源码里启用条件要求**某一层自己的全部专家张量都在主机缓冲里**（`ggml_backend_buffer_is_host`），`--cpu-moe` 在这套权重（`qwen4exp`）上没有满足这个条件。
3. **所以 v1.3.0 的 MoE 缓存这次没测成，卡点就是这行日志**，不是「环境限制」四个字能打发的：模型装得下（fit 跳过）、强行拆分后被分组条件拒掉（`no layer has all of its experts in CPU memory`）。要看到它工作，得换一台「模型放不进显存、必须把整层专家留 CPU」的机器或模型（例如 70B 级 MoE + 24 GB 卡），或者在支持这条路径的架构上复测。

![三条 MoE 缓存路径与本机各自撞上的判定](./_llamacpp-v130-disk-prompt-cache-and-moe-cache/03-moe-gate.svg)

## 五、这版值不值得升、怎么用

| 场景 | 建议 | 依据 |
|---|---|---|
| 多轮/固定 system prompt 的服务，且进程会重启（发布、OOM 重启、维护） | **值得升**，开 `--cache-disk DIR` + `--cache-disk-max-size` | 重启后首请求 2.56 s → 0.27 s；前提是提示 ≥ 1024 token |
| 提示很短（几百 token） | 别指望它，先看 `--cache-disk-min-tokens` 默认 1024 | 671 token 提示实测**不写盘** |
| 停机脚本会 kill -9 | 改优雅退出，否则等于白开 | 落盘只在 `destroy()` 的 flush 里 |
| 模型装不进显存，靠 CPU 专家硬撑 | 升，配 `--moe-cache-fit`（让它自动算 `--moe-cache-mib` / `--moe-cache-host-mib`） | 本机装得下，这条没测到；`fit` 的判定逻辑已在日志里确认 |
| 模型装得进显存 | 升不升都行；`--moe-cache-fit` 会自己判「不用缓存」 | 实测 46.1 vs 46.0 tok/s，无变化 |
| 用 Vulkan 后端 | 留意 b13870，但只支持 4 字节粒度、带 share 的 assign 不走这套算子 | 发布说明，无基准数据 |
| 用 DFly2 投机解码 + 量化 KV | 升，但先查自研的 KV 读取代码：MLA key 改成旋转后存储了 | b13866 的改动说明 |

## 六、证据边界

- **本机**：M4 Pro 48 GB，自建 `llama.cpp v1.3.0-dev (build 1, f1abd29)`——用的是 `--depth 1 --branch v1.3.0` 的 tag 克隆，没有跟 main；下游要逐位复现请 `git checkout f1abd29`（或直接 checkout tag `v1.3.0`），模型 `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`（38.5 GB），`-c 4096 -np 1 -t 6`，文本请求、无并发；速度为 2–3 次重复的区间；磁盘缓存测试用一条 1,441 token 的固定提示（槽里含 8 个生成 token，共 1,448）。
- **没测到的**：MoE 缓存真正启用后的收益（卡在 `no layer has all of its experts in CPU memory`）；`--moe-cache-host-mib` 的主机/磁盘分层；多槽/并发下的磁盘缓存行为；量化 KV 与 DFly2 组合（本机无 HY4 Flash 权重）；Vulkan 算子（M4 Pro 走 Metal）。
- **公开信息**：v1.3.0 发布说明与两个补丁的说明来自项目自己的 release 页；里面没有基准数据，本笔记里的所有吞吐/延迟数字都是本机测的。
