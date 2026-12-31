---
title: 48GB M4 Pro 本地推理横评：Ollama vs vLLM-Metal vs llama.cpp，哪些数字能信？
pubDate: 2026-12-07
cover: notes/m4-pro-48gb-local-inference-ollama-vllm-llamacpp/cover.svg
tags: [本地推理, Apple Silicon, M4 Pro, llama.cpp]
keywords: [Ollama, vLLM-Metal]
draft: true
---

> **这是一篇「进行中」的横评。** 站内已经有 48GB M4 Pro 上的 llama.cpp、MLX、PyTorch/MPS 实测，但没有 Ollama 和 vLLM-Metal 的可比数字。所以本文只写已经测过的，缺的明确标 **「待补实测」**，不拿厂商宣传或别人的机器数字来凑。
>
> 先说结论：**48GB 统一内存的真实可用预算约 38–40GB；能日常跑的是 27B Q4 级模型，不是 125B。** 三个框架里，llama.cpp 有站内 baseline，MLX 有端到端案例，Ollama 和 vLLM-Metal 还需要同一模型、同一量化下的对照。

---

## 一、先把「48GB」拆开

Mac 的统一内存是 CPU 和 GPU 共用的。系统、浏览器、ComfyUI 前端常驻之后，留给权重的实际预算大约 **38–40GB**，还要再扣采样期的激活值。

这就决定了两条边界：

- **27B Q4**：能跑，且有对话余量；
- **125B 级**：即使 1-bit 量化也要 72.5GB 落盘、75GB 内存，48GB 点不亮。

## 二、站内已有的实测

| 框架 | 站内实测 | 模型 / 配置 | 生成速度 | 备注 |
|---|---|---|---:|---|
| llama.cpp | [DFlash2 实测](/notes/2026-dflash2-m4-test/) | Qwen3.8-27B，baseline | **9.98 tok/s** | prompt 48.76 tok/s |
| llama.cpp + DFlash2 | 同上 | speculative decoding | 2.84 tok/s | 本机无加速，反而变慢 |
| llama.cpp | 同上 | Uncensored baseline | 10.30 tok/s | 同机对照 |
| MLX | [MiniMax-H3 实测](/notes/minimax-h3-local-benchmark-48gb-mac/) | 33B Q8，896×512 | 32 分 16 秒/条 | 端到端，不是 tok/s |
| PyTorch / MPS | [SenseNova U1 部署](/notes/sensenova-u1-m4-pro-deployment/) | 35G 权重 | — | 被 `CUDA/XPU only` 拦截 |
| Ollama | 无 | — | — | **待补实测** |
| vLLM-Metal | 无 | — | — | **待补实测** |

这张表最值得注意的不是 9.98 或 10.30，而是**同一台机器、同一个模型，换一个解码策略就能从 9.98 掉到 2.84**。所以「某框架多少 tok/s」如果不带模型、量化、上下文和解码配置，基本没有比较价值。

## 三、内存墙：三个真实账本

### 3.1 MiniMax-H3：bf16 全家桶 113.5GB

| 组合 | 权重合计 | 48GB 可行性 |
|---|---:|---|
| bf16 主干 + bf16 编码器 | 113.5 GB | 不可行 |
| int8 主干 + int8 编码器 | 63.5 GB | 不可行 |
| Q8 主干 + nvfp4 编码器 | 41.1 GB | 勉强，激活余量不足 |

Q8 组合已经贴着 48GB 的上限；512p 单步 182 秒，每 token 成本抬 35%，还会把机器推进 swap。这不是「能不能跑」，是「跑起来还能不能干别的」。

### 3.2 Qwen3.8-Flash-Next 125B：最小 1-bit 也要 75GB

| 精度 | 落盘体积 | 官方最低统一内存 |
|---|---:|---:|
| BF16 | 355 GB | 355 GB |
| UD-IQ1_S 1-bit | 72.5 GB | 75 GB |
| Q4_K_M | ~103–112 GB | 112 GB |

社区那条「硬盘来凑」的路线，本质是把 51B 的 n-gram PLE 放到 NVMe + mmap 按需分页：实测 12 t/s，一个带缓存的 Agent 任务跑了 **5 小时 22 分**。能点亮，但不能日常用。

### 3.3 SenseNova U1：35G 也未必能跑

权重是真开源，ComfyUI 节点能注册；但 PyTorch 本地路径在 M4 Pro 上被 `CUDA/XPU only` 拦住，`vram_mode balanced` 进不去，`full+cpu` 要把 35G 全量塞进统一内存。结论：**模型大小不是唯一门槛，框架的硬件白名单同样是门槛。**

## 四、三个框架怎么比，才算公平

至少要固定这五项：

1. **同一个模型、同一个量化**（Q4_K_M 对 Q4_K_M）；
2. **同一个 prompt**（中文、固定长度）；
3. **同一个上下文长度**（比如 4K，不要一个 4K 一个 32K）；
4. **同一个 batch / 并发**；
5. **同时报 tok/s 和内存峰值**。

只报 tok/s 不报内存，等于只报一半。48GB 机器的瓶颈往往不是算力，是内存墙。

## 五、待补实测清单

- [ ] Ollama：Qwen3.8-27B Q4_K_M，4K 上下文，生成 tok/s + 内存峰值。
- [ ] vLLM-Metal：同模型同量化，同 prompt，同上下文。
- [ ] llama.cpp：同条件复跑，作为基线。
- [ ] 三者都记录：首 token 延迟、生成速度、内存峰值、swap 是否触发。

在这些数字补齐之前，任何「Ollama 比 llama.cpp 快/慢」的结论都只能算假设。

![三个框架的实测状态：已测与待补](./_m4-pro-48gb-local-inference-ollama-vllm-llamacpp/01-status-matrix.svg)

## 六、现阶段怎么选

- **要稳、要可控**：llama.cpp。站内有 baseline，参数透明，DFlash2 这类新特性也能第一时间试。
- **要 Apple 原生、吃统一内存**：MLX。MiniMax-H3 的端到端案例说明它能跑大模型，但要注意它是「一条视频 32 分钟」的吞吐，不是聊天 tok/s。
- **要开箱即用**：Ollama。体验最顺，但本机还没有同条件实测，先别把它写进选型结论。
- **要服务化、连续批处理**：vLLM-Metal 值得试，但同样缺本机数字。

## 七、结论

48GB M4 Pro 是一台很好的「27B Q4 本地机」，不是「125B 本地机」。

三个框架的差异，在没做同条件对照之前，更多是**使用体验**的差异，不是**性能**的差异。本文把已测的写清楚，把没测的标出来；等 Ollama 和 vLLM-Metal 的数字补齐，再更新这张表。

---

## 参考资料

- [DFlash2 本机实测：Apple M4 Pro 能跑，但没有加速](/notes/2026-dflash2-m4-test/)
- [MiniMax-H3 本地实测：33B 全模态模型在 48GB Mac 上的三条落地路线](/notes/minimax-h3-local-benchmark-48gb-mac/)
- [Qwen3.8-Flash-Next 125B 本地落地评估](/notes/qwen38-flash-next-m4-pro-feasibility/)
- [SenseNova U1(.5) 本机部署实录](/notes/sensenova-u1-m4-pro-deployment/)

**说明**

- 表中所有 tok/s、内存、耗时均来自上述站内实测；Ollama 与 vLLM-Metal 没有本机数据，标为「待补实测」。
- 不同文章的实验条件不完全一致（模型、量化、上下文、prompt 不同），不能直接横向排名；本文只做「已有数字的归档 + 缺口标注」。
- 48GB 可用预算 38–40GB 是站内实测口径，不是 Apple 官方保证。