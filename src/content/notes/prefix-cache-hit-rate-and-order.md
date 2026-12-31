---
title: 前缀缓存省的 96%，由命中率和顺序决定
pubDate: 2026-12-31
cover: notes/prefix-cache-hit-rate-and-order/cover.svg
tags: [一手实测, 大模型推理, 本地推理, llama.cpp, 性能优化]
keywords: [前缀缓存, prompt caching, TTFT, RadixAttention, cache_prompt, cache-reuse, Qwen4-35B-A3B]
draft: false
---

> **核心导读**：前缀缓存（prompt caching）被宣传成「TTFT 最高降 96%」「吞吐 4 倍」。我在 M4 Pro 上用 Qwen4-35B-A3B 复了一遍：同一个 675 token 的提示连发三次，prefill 从 1251.7 ms 掉到 45 ms，确实 −96.4%——但同一个数字换个分母就变成 −85.3%，再换个提示长度就变成 −0%。那 96% 不是引擎的本事，是「你的请求里有多少 token 能被复用」的算术结果。更关键的是顺序：把图放在前面，换一张图，后面整段文本的缓存全废。

## 一、先把 96% 拆开：它是 prefill 占 TTFT 的比例，不是引擎效率

一份公开发布的托管端点基准里，同一个引擎、同一套模型、**全部命中**的条件下，只改共享前缀长度：

| 共享前缀 | 缓存命中时的 TTFT | 降幅 |
|---|---:|---:|
| 2,048 token | 530.3 ms → 72.6 ms | **−86.3%** |
| 8,192 token | — | **−96.4%** |

测的是 24 GB 单卡端点上的 7B 蒸馏模型（1.5B 与 7B 两档），缓存开关各跑一遍。同一份基准里还有两个数字：开缓存后单端点 1 秒能扛 6.26 个请求、关掉只有 1.56 个（**4.0×**），折到成本是每百万请求 **$62.48 vs $251.17**。

注意它没说「缓存把引擎变快了 4 倍」，说的是「同一块卡，每秒多服务了 4 倍的请求」——省下来的 GPU 时间被拿去服务下一个请求了，这是吞吐口径，不是延迟口径。

而 86.3% 和 96.4% 的差别，只有一个变量：**共享前缀有多长**。缓存都命中了，降幅却差了 10 个百分点，说明这个百分比度量的不是引擎效率，而是「被缓存掉的 prefill 占原 TTFT 的多大一块」。前缀越长，prefill 占比越大，百分比就越漂亮。

![同一组数据，两种分母：prefill 降 96.4%，端到端只降 85.3%](./_prefix-cache-hit-rate-and-order/01-two-denominators.svg)

## 二、我在本机复现：同一句提示连发三次

M4 Pro 48 GB，`llama-server`（`~/dev/llama-b13070`）+ `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`，`-c 4096 -np 1`，纯文本（不挂视觉头），一条 675 token 的提示，`cache_prompt: true`，连发三次：

| 轮次 | 本次实算 token | 命中 token | prefill 耗时 | 端到端 |
|---|---:|---:|---:|---:|
| 1 | 675 | 0 | **1251.7 ms** | 1.43 s |
| 2 | 4 | 671 | **46.9 ms** | 0.21 s |
| 3 | 4 | 671 | **44.3 ms** | 0.21 s |

第二次开始，675 个 token 里 671 个直接来自缓存，引擎只需算最后那 4 个。

同一组数字，两种口径：

| 口径 | 冷 | 热 | 降幅 |
|---|---:|---:|---:|
| prefill 时间（`prompt_ms`） | 1251.7 ms | 45 ms | **−96.4%** |
| 端到端（wall） | 1.43 s | 0.21 s | **−85.3%** |

96.4% 和 85.3% 是同一组数据。差的那 11 个百分点，就是非 prefill 的固定开销：请求解析、调度、首 token 生成的启动成本，那 0.21 s 的地板不会因为缓存而变小。谁在汇报「降 96%」，你得先问一句：分子是 prefill 还是端到端？

![同一提示连发三次：命中 671 token 后，prefill 从 1251.7 ms 掉到 45 ms](./_prefix-cache-hit-rate-and-order/02-local-runs.svg)

## 三、命中率一掉，收益立刻按比例缩水

本机单价很直白：1251.7 ms / 675 token ≈ **1.854 ms/token**。设共享前缀 P 个 token、命中比例 h，端到端时间大约是：

```
TTFT(h) ≈ 0.21s + (1 − h) × 1.22s      # 675 token 这一档，实测拟合
```

把 h 从 0 拉到 1：

| 命中率 h | 端到端 TTFT | 相对收益 |
|---:|---:|---:|
| 0% | 1.43 s | 0% |
| 25% | 1.12 s | 21.3% |
| 50% | 0.82 s | 42.7% |
| 75% | 0.52 s | 64.0% |
| 100% | 0.21 s | 85.3% |

**收益曲线就是命中率本身，只是被固定开销压了一头。** 不存在「开了缓存就快 96%」这回事——96% 是 h=100% 且前缀足够长时的天花板。

工程上哪些写法会把 h 直接打到 0：

- system prompt 里塞当前时间、`Date.now()`、随机 request id；
- 把用户问题拼在 system prompt 前面；
- 每轮把历史消息重新排序、裁剪后再发；
- 多轮对话里把「最新一条」放在最前。

只要共享前缀在第一个不同 token 处断开，后面全部重算。缓存命中要求**逐 token 前缀完全一致**，不是「差不多」。

![命中率与端到端收益：0% → 85.3%，曲线就是命中率本身](./_prefix-cache-hit-rate-and-order/03-hit-rate-decay.svg)

## 四、顺序决定断裂点：图片放前面，换一张图全废

同样挂视觉头，把一张 32×32 的图放进请求，测两种顺序：

| 消息顺序 | 第一次 | 第二次（同图） | 换一张图 |
|---|---:|---:|---:|
| 文本在前、图在后 | 602 token / 1401.9 ms | 4 token / 51.1 ms | — |
| **图在前、文本在后** | 410 token / 916.0 ms | 4 token / 47.5 ms | **410 token / 885.8 ms** |

第二行最后一列是重点：只换了一张 32×32 的图，后面那段固定文本的缓存**整段作废**，重新算了 410 个 token。

原因不复杂：前缀是从头逐 token 比对的。图排在前面，图片 token 一变，后面所有 token 的位置都错了，缓存链从第一处不同就断。文本排在前面，图放最后，换图只会让尾部重算，前面几百个 token 照样命中。

**把稳定内容放最前，易变内容放最后**——这不是什么最佳实践口号，是缓存数据结构的硬约束。system prompt → 固定示例 → 会话历史 → 本轮输入 → 图片/附件，按稳定性从高到低排。

![顺序决定断裂点：图在前，换图重算 410 token；文本在前，换图只重算尾部](./_prefix-cache-hit-rate-and-order/04-order-matters.svg)

## 五、多模态挂上以后，被关掉的是 `--cache-reuse`，不是前缀缓存

站内[此前那篇 Qwen4-35B 对比](/notes/qwen4-35b-strata-vs-llamacpp/)里记过一条：挂 `--mmproj` 时引擎打印 `cache_reuse is not supported by multimodal, it will be disabled`。这次把整句话在日志里复现出来了：

```text
0.08.108.685 I srv  load_model: loaded multimodal model, '.../mmproj-Qwen4-35B-A3B-F16.gguf'
0.08.108.689 W srv  load_model: cache_reuse is not supported by multimodal, it will be disabled
```

但它关掉的是 `--cache-reuse`（按阈值部分复用前缀的激进机制），**不是普通的整段前缀缓存**。同一台机器、挂上视觉头、加上 `--cache-reuse 256` 之后再跑那三连发：

| 轮次 | 实算 token | 命中 token | prefill |
|---|---:|---:|---:|
| 1（挂 mmproj） | 675 | 0 | — |
| 2 | 4 | 671 | 43.7 ms |
| 3 | 4 | 671 | 43.8 ms |

`cache_prompt` 照样命中，跟纯文本模式几乎没有差别（45 ms 级）——这也是[流式首 token 那篇](/notes/ttft-streaming-latency/)里「减 prefill、prefix cache」的落地证据。所以那条日志别读成「多模态不能用缓存」——它只是不能再做滑窗式的部分复用，整段前缀复用不受影响。

| 机制 | 参数 | 挂视觉头后 |
|---|---|---|
| 整段前缀缓存 | `cache_prompt`（默认开） | **仍生效** |
| 部分前缀复用 | `--cache-reuse <n>` | 被引擎强制关闭 |

## 六、版本比参数更容易绊住你

同一台机器、同一个模型文件，两个构建的结果：

| 构建 | 加载 Qwen4-35B-A3B（`qwen4exp` 架构） | 结果 |
|---|---|---|
| Homebrew `llama.cpp` build 10520 | `unknown model architecture: 'qwen4exp'` | 启动即退出 |
| `~/dev/llama-b13070` | 正常 | 可测缓存 |

这种报错不会提示你「升个版本」，它只会安静地 `exiting due to model loading error`。写实测记录时把构建号带上，别人复现不了，多半就差在这儿。

## 七、落成五条检查清单

| 检查项 | 做法 | 为什么 |
|---|---|---|
| 1. 前缀顺序 | 稳定内容 → 易变内容（时间、id、本轮输入、图片） | 第一个不同的 token 之后全部重算 |
| 2. 时间/随机量 | 从 system prompt 里挪到请求尾部 | 否则命中率恒为 0 |
| 3. 报口径 | 说降幅时同时给分母（prefill / 端到端）和命中率 | 96.4% 与 85.3% 是同一组数据 |
| 4. 多模态 | 别把 `cache_reuse is not supported` 读成「缓存全关」 | 关闭的是部分复用，`cache_prompt` 仍在 |
| 5. 构建号 | 记录 llama.cpp build 与模型架构名 | 架构不认识的构建，加载直接失败 |

一句话收束：**前缀缓存不是加速器，是折扣券——折扣多少由命中率写，而命中率由你排在前面的那些 token 决定。**

## 八、证据边界

- **本机数字**：M4 Pro 48 GB，`llama-server` build b13070，Qwen4-35B-A3B Q4_K_M（38.5 GB），`-c 4096 -np 1`，单条 slot、无并发、无其它负载；`prompt_ms` 与 wall time 均取自 `/completion` 响应与进程日志；每条都是冷启动后首轮对照，第三轮稳定在 44 ms。
- **公开基准数字**：24 GB 单卡托管端点，SGLang 的 RadixAttention，DeepSeek-R1-Distill-Qwen-1.5B / 7B，共享前缀 2,048 与 8,192 token，缓存开/关各一组；原文明确说明收益取决于流量模式与前缀共享结构。这两个降幅是 TTFT 口径，不是 prefill 口径。
- **未测**：并发下的缓存竞争与淘汰、多槽位 slot 之间的缓存共享、SGLang 与 llama.cpp 实现差异造成的命中粒度不同。命中率对并发写缓存的影响，需要至少 `-np 4` 才能看出来。
