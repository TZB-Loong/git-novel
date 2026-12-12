---
title: 同一台 M4 Pro 跑 Qwen4-35B：Strata 输给 llama.cpp，输在读题慢
pubDate: 2026-12-12
cover: notes/qwen4-35b-strata-vs-llamacpp/cover.svg
tags: [Qwen4, llama.cpp, Apple Silicon, M4 Pro, MoE, 本地推理, 推测解码, 一手实测]
draft: false
---

> **核心导读**：一开始的判断是 Strata 针对 Qwen4 MoE 做了专门优化，可能比本地 llama.cpp 快 1.5–2.5 倍。真机跑完同口径长上下文压测，结论反过来：**Strata 吐字快约 20%，但读题（Prefill）只有 llama.cpp 的三分之一左右，Agent 体感完败。**
>
> 这篇是 2026-12-11 到 12-12 在一台 Apple M4 Pro 48 GB 上的完整实测记录：两个引擎的部署构成、128K 窗口的同口径数据、Strata 256K 和 MTP 的踩坑、llama-server 的 4 项调优（1 项是反效果，1 项在多模态下不生效），以及最终定版的启动命令。
>
> 三个数字先放这里：Strata 冷读 37.1K token 要 271 秒，llama.cpp 冷读 51.3K 只要 137.6 秒；llama.cpp 开内置 MTP 投机解码后，缓存续写的吐字速度从 38.63 提到 45.96 tok/s；把批处理从默认的 2048 拉到 4096，Prefill 反而降了 6%。

---

## 一、为什么测这两个引擎

- **硬件**：Apple M4 Pro，48 GB 统一内存，macOS 26.6.2。`sysctl iogpu.wired_limit_mb` 为 0，没有额外调高 GPU 锁定上限。
- **模型**：Qwen4-35B-A3B，MoE 架构，总参 35B，每个 token 激活 8 个专家（共 256 个）。用的是无审查版 Q4 级别权重，带视觉多模态。
- **动机**：Strata 官方对 Qwen4 MoE 有专门优化，预期比 llama.cpp 快 1.5–2.5 倍。这个预期值得花一个晚上验证，因为 Agent 场景里长上下文的读入速度比吐字速度更影响体感。

两个方案跑的是同一个模型的不同打包：

| | 方案 A：Strata | 方案 B：llama.cpp |
|---|---|---|
| 引擎 | Strata Metal 0.1.77（`strata-q4-lite`） | llama.cpp build 13070（`llama-server`） |
| 权重 | `Qwen4-35B-A3B-Unbound-Balanced.strata` + PLE-Q4 查表 | `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf` |
| 磁盘占用 | 下载 35.4 GB，预处理后约 39 GB | 36 GiB 主文件 + 858 MiB 视觉头 |
| 端口 | 8080 | 8089 |

## 二、方案 A：Strata 的实测

### 2.1 部署构成

模型来自 Hugging Face 的 `nokeepai/Qwen4-35B-A3B-Unbound-Strata`。我核对了仓库文件清单，Balanced 档的四个文件大小与原始测试记录一致：

| 文件 | 大小 |
|---|---:|
| `Qwen4-35B-A3B-Unbound-Balanced.strata` | 22.64 GB |
| `Qwen4-35B-A3B-PLE-Q4.gguf` | 11.52 GB |
| `Qwen4-35B-A3B-Unbound-MTP.strata` | 0.38 GB |
| `Qwen4-35B-A3B-Vision.strata` | 0.89 GB |

128K 档的启动参数写在 `~/.local/share/strata/install/` 的配置里：`--max-context 131072 --expert-cache 64 --mmap-experts --prefill auto --spec 2`，`drafting` 为 `off`。

### 2.2 128K 窗口：吐字快，读题慢

| 场景 | 输入 token | Decode（tok/s） | 首字延迟 | Prefill（tok/s） |
|---|---:|---:|---:|---:|
| 短文本 | 45 | 49.00 | 0.71 s | — |
| 冷读 | 9.9K | 49.19 | 83.01 s | 约 120 |
| 冷读 | 20.0K | 48.79 | 144.64 s | 约 138 |
| 冷读 | 37.1K | 48.11 | 271.34 s | 约 137 |
| 缓存续写 | 37.2K | 47.89 | 0.79 s | 命中缓存 |

Decode 稳定在 48–49 tok/s，这是它的强项。问题在 Prefill：**120–138 tok/s，相当于 llama.cpp 的三分之一。** 37K token 的冷读要等 4 分半钟。

大海捞针测试（9.9K / 20K / 37K 三个长度的暗号）全部准确召回，所以慢不是读不懂，是读得慢。

### 2.3 256K 与两个踩坑

256K（262,144）窗口可以稳跑：30 秒加载，剩余显存 3,778 MiB，中文问答 49.10 tok/s，代码生成 49.85 tok/s。

两个坑都出在部署环境上，不是模型或硬件的问题：

1. **MTP 的文件名对不上。** 无限制版的文件名是 `Qwen4-35B-A3B-Unbound-MTP.strata`，引擎写死找 `Qwen4-35B-A3B-MTP.strata`。补一个软链后能转出 `mtp-q2_0.gguf`（106 MB），但控制端启动时提示：

   > Drafting is not available for this build on a Mac yet; the model runs without it.

   也就是说 **0.1.77 的 Mac Metal 版还没对 Qwen4 放开 MTP 草稿层**。Strata 0.2.29 的发布说明写的是「new Qwen4 engines 0.1.77 for NVIDIA (Windows and Linux). Mac and Intel Arc: later.」，与这个提示吻合。

2. **Desktop 版和 Terminal 版不同步。** 本机装的是 Strata.app 0.2.24，配套引擎目录是 0.1.72；0.1.77 按原始记录来自 Strata Terminal 0.2.29，是通过组件更新单独拉下来的，Terminal 的版本号本机已无法核实。两个版本各带一份引擎，配置里的 `cwd` 指向的 `~/.local/strata-control` 在磁盘上已经不存在。

### 2.4 真实调用暴露的短板

压测之外，一次真实 Agent 请求发来 45,412 token 的新上下文，引擎日志显示 M4 Pro 走的是兼容核：

```
the older expert / attention kernels (no M5 layout)
```

Prefill 约 135 tok/s，读到 37.6K 时已经耗时 283 秒。**只要换新会话或微调系统提示词，就会再卡几分钟。** 这条日志我在本机留存的 0.1.72 和 0.1.77 两个引擎二进制里都检索到了，说明 M4 Pro 不在 M5 优化核的覆盖范围内。

**旁证**：Strata 官方仓库的 [issue #8072](https://github.com/Niko1221/Strata/issues/8072) 里，另一位 M4 Pro（64 GB）用户用 0.1.74.1 引擎测到 Prefill 135.0 / 133.6 tok/s（4K / 16K），与原始记录里的 120–138 吻合；同一 issue 里 M5 Max 用户报告约 790 tok/s。**这是引擎在 Apple Silicon 上的已知问题，不是这台机器的个例。**

## 三、方案 B：llama.cpp 的实测

### 3.1 基础配置

初始启动参数：

```bash
/Users/loong/dev/llama-b13070/llama-server \
  -m /Users/loong/models/qwen4-35b-a3b-uncensored/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -ngl 99 -c 131072 -np 1 -ctk q8_0 -ctv q8_0 \
  --reasoning on --reasoning-budget -1 --jinja
```

128K 窗口下进程 RSS 约 27.5 GB（原始记录口径），Swap 零增长。

### 3.2 128K 窗口同口径数据

| 场景 | 输入 token | Prefill（tok/s） | 首字延迟 | Decode（tok/s） |
|---|---:|---:|---:|---:|
| 短文本问答 | 短 | — | — | 40.87 |
| 冷读 | 11.7K | 462.14 | 25.3 s | 38.48 |
| 缓存续写 | 11.7K（命中 11,701） | — | 0.39 s | 38.63 |
| 冷读 | 23.4K | 428.64 | 54.6 s | 39.11 |

**对比结论**：纯吐字比 Strata 慢约 20%（39 对 49 tok/s），但 Prefill 快 3 倍左右。原始记录的结论是 3.2–3.4 倍；用线上日志的 373 对 135 算约 2.8 倍。按这个速度读 45K 约 1 分 45 秒，Strata 要 5 分半。

![读题时间对比：Strata vs llama.cpp](./_qwen4-35b-strata-vs-llamacpp/01-prefill-ttft.svg)

## 四、llama-server 的 4 项调优

检查 GGUF 头部发现主文件自带 MTP 权重（`qwen4exp.nextn_predict_layers = 1`，第 41 层有 6 个 `nextn` 张量），于是逐项实测。先说结论：

![4 项调优的效果](./_qwen4-35b-strata-vs-llamacpp/03-tuning-results.svg)

### 4.1 开内置 MTP + ngram 投机解码：推荐

```bash
--spec-type draft-mtp,ngram-mod
```

日志确认直接从主 GGUF 内部创建 MTP 草稿上下文：

```
common_speculative_init_result: creating MTP draft context against the target model
```

草稿来自主模型内部，输出由主模型逐个校验，所以不改变画质，也几乎不额外占内存。实测效果：

| 场景 | 关闭（tok/s） | 开启（tok/s） | 变化 | 草稿接受率 | 平均步长 |
|---|---:|---:|---:|---:|---:|
| 代码生成 | — | 45.33 | — | 51.5% | 2.54 |
| 缓存续写 11.7K | 38.63 | 45.96 | +19.0% | 57.1% | 2.71 |
| 冷读 11.7K 后生成 | 38.48 | 42.40 | +10.2% | 49.6% | — |
| 短文本开放中文问答 | 40.87 | 39.28 | -3.9% | 39.6% | — |

代码生成一行没有同口径的关闭基线，所以只列开启后的数字。

规律很清楚：**内容越可预测（代码、复用已有上下文），接受率越高，收益越大；开放式问答接受率不到 40%，收益被抵消。** 这和 [llama.cpp 官方文档](https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md)里 ngram-mod 适用场景的描述一致。

### 4.2 拉大批处理：反效果，撤回

把 `-b 2048 -ub 512` 改成 `-b 4096 -ub 2048`：

| 场景 | 默认（tok/s） | 加大（tok/s） | 变化 |
|---|---:|---:|---:|
| 冷读 11.7K | 462.14 | 434.59 | -6.0% |
| 冷读 23.4K | 428.64 | 417.13 | -2.7% |

M4 Pro Metal 上默认的 `-b 2048 -ub 512` 已经是甜点。**我的判断**：这符合 GPU 推理的一般规律，批大小超过硬件并行度后收益递减，但这次没有做更细的对照来定位原因。

### 4.3 `--cache-reuse 256`：多模态下不生效

启动日志提示 `cache_reuse is not supported by multimodal, it will be disabled`。我在本机 `libllama-server-impl.dylib` 里检索到了这行字符串原文，确认是引擎的固定行为：挂 `--mmproj` 时自动关闭，只在纯文本模式可用。

### 4.4 `--reasoning-budget 2048`：显著改善体感

原先 `-1`（无限思考）容易让短问答把几百 token 全耗在思考段里。限制到 2048 后节奏好得多。

## 五、最终定版：200K 上下文

保留视觉、MTP/ngram、思考预算 2048 和默认批大小，把上下文拉到 200K：

```bash
/Users/loong/dev/llama-b13070/llama-server \
  -m /Users/loong/models/qwen4-35b-a3b-uncensored/Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf \
  -ngl 99 -c 204800 -np 1 \
  -fa on -b 2048 -ub 512 \
  -ctk q8_0 -ctv q8_0 \
  --spec-type draft-mtp,ngram-mod \
  --reasoning on --reasoning-budget 2048 \
  --host 127.0.0.1 --port 8089 --alias qwen4-35b-a3b \
  --timeout 86400 --jinja \
  --mmproj /Users/loong/models/qwen4-35b-a3b-uncensored/mmproj-Qwen4-35B-A3B-F16.gguf
```

**本机核对结果**（2026-12-12）：

- **加载**：从 `initializing` 到 `listening` 1.82 秒，从进程启动算起 1.90 秒。原始记录写的是 3 秒，量的是哪一段没有记，两者不矛盾。
- **警告**：启动时有 4 条提示，其中 3 条是 Qwen-VL 视觉相关（建议图像至少 1024 token、默认上限 2116、模型支持到 4096），1 条是未设 API key 的安全提示。**原始记录写的「零警告」不准确，但这些提示不影响运行。** 安全提示值得单独说一句：服务只监听 `127.0.0.1` 时风险有限，一旦改成对外监听就必须加 API key。
- **内存**：进程 RSS 约 25.0 GiB（26.8 GB），这是没有请求在跑时的读数；本次会话早些时候刚跑完 51.3K 请求时读到过 30.0 GiB，之后回落到 25.0 GiB。原始记录写的是 128K 定版约 27.1 GiB、Swap 零增长；「200K 定版只比 128K 多约 1.15 GB」这条来自原始记录，本机没有再跑一次 128K 做对照。Swap 现在是 1.09 GB，没有增长。
- **冒烟**：54.06 tok/s，草稿接受 18/27（66.7%）。

### 线上实测：51.3K token 的真实请求

写这篇文章时，服务还在跑，日志里有一次完整的真实 Agent 请求：

| 指标 | 数值 |
|---|---:|
| 输入 | 51,334 token |
| Prefill | 373.06 tok/s |
| 首字延迟 | 137.6 秒 |
| Decode | 33.82 tok/s |
| 草稿接受率 | 34.8%（平均步长 2.05） |

同样是 50K 级别的输入，Strata 读到 37.6K 就要 283 秒，llama.cpp 读完 51.3K 只要 137.6 秒。

![一次真实 Agent 请求的阶段分解](./_qwen4-35b-strata-vs-llamacpp/02-live-request.svg)

## 六、为什么最后选了 llama.cpp

![决策路径](./_qwen4-35b-strata-vs-llamacpp/04-decision.svg)

| 维度 | Strata 0.1.77 | llama.cpp b13070 |
|---|---|---|
| Decode | 48–49 tok/s | 33.8–46.0 tok/s（开 MTP 后，实测过的场景） |
| Prefill | 120–138 tok/s | 373–462 tok/s |
| 200K+ 上下文 | 256K 可跑，剩余显存 3.7 GB | 200K 可跑，Swap 零增长 |
| MTP 投机解码 | Mac 版未开放 | 主文件自带，直接可用 |
| 部署复杂度 | Desktop 与 Terminal 两套，版本不同步 | 一个二进制加两个模型文件 |
| 结论 | **淘汰，已卸载** | **定版** |

**我的判断**：对 Agent 场景，Prefill 速度比 Decode 速度重要得多。一次 Agent 调用里，输入往往是几万 token，输出只有几百 token；读题慢近 3 倍意味着每次新会话多等几分钟，而吐字慢 20% 只是最后那几百 token 多花一两秒。Strata 的 20% 吐字优势在 Prefill 的近 3 倍劣势面前不成立。

## 七、小结与可复用的结论

1. **MoE 模型在 Apple Silicon 上的 Prefill 是真瓶颈**，选引擎时先测 Prefill，再看 Decode。
2. **投机解码的收益取决于内容的可预测性**：缓存续写 +19%，冷读后生成 +10%，开放问答 -3.9%。先看日志里的接受率，再决定要不要开。
3. **批大小不是越大越好**，M4 Pro Metal 上默认 2048/512 就是甜点。
4. **多模态会关掉 `--cache-reuse`**，要复用缓存就别挂视觉头，或者接受它被禁用。
5. **「宣称针对某芯片优化」要落到日志上验证**。M4 Pro 不在 M5 优化核的覆盖范围内，Strata 走兼容核后 Prefill 只有 135 tok/s。

---

## 出处与核实说明

**本机实测**（2026-12-11 至 12-12，M4 Pro 48 GB）：

- llama-server 进程、启动参数、加载耗时、警告内容：运行中的服务（pid 51779）及其日志。
- 51.3K token 请求的 Prefill / Decode / 接受率：同一份日志。
- GGUF 头部 `qwen4exp.nextn_predict_layers = 1`、6 个 `blk.40.nextn.*` 张量：解析模型文件头得到。
- `cache_reuse is not supported by multimodal` 字符串：`libllama-server-impl.dylib`。
- Strata 配置文件（128K / 256K-MTP 两份）、引擎 0.1.72 / 0.1.77 的版本号、`the older expert / attention kernels (no M5 layout)` 字符串：本机文件。
- 硬件与系统：`sysctl`、`sw_vers`。

**官方文档原文**：

- Strata Mac 版说明（macOS 15 读题慢约 10 倍、macOS 26 才有快核、M5 Max 上 llama.cpp 对比）：[Strata docs/MAC.md](https://github.com/Niko1221/Strata/blob/main/docs/MAC.md)
- Strata 0.2.29 发布说明（Qwen4 引擎 0.1.77 先给 NVIDIA，Mac later）：[Releases](https://github.com/Niko1221/Strata/releases)
- M4 Pro Prefill 约 135 tok/s 的第三方数据点：[issue #8072](https://github.com/Niko1221/Strata/issues/8072)
- 投机解码类型与 ngram-mod 适用场景：[llama.cpp docs/speculative.md](https://github.com/ggml-org/llama.cpp/blob/master/docs/speculative.md)

**原始测试记录、本机已无法复核**：Strata 128K / 256K 的全部压测数字、大海捞针结果、MTP 软链与 `Drafting is not available` 提示、`mtp-q2_0.gguf` 转换结果、llama.cpp 128K 窗口的基线数字。写这篇文章时 Strata 的模型目录（`~/models/qwen4-unbound-strata`）和控制端（`~/.local/strata-control`）已按要求删除，Strata 没有在运行，所以这些数字只能按当时的记录引用，没有二次实测。

**我的判断**：第六节的「Prefill 比 Decode 重要」和第 5 条「先测 Prefill」是基于这次实测的推断；第四节 4.2 的「批大小超过硬件并行度后收益递减」是一般规律，没有做更细的对照。

**与原始记录的出入**：加载耗时（实测 1.82 秒 vs 记录 3 秒，量的口径不同）、警告数量（4 条 vs 零警告）、Strata Desktop 版本（实测 0.2.24，记录里未提）、Strata Terminal 版本（记录为 0.2.29，本机无法核实）。`sysctl iogpu.wired_limit_mb` 为 0 已核对一致。
