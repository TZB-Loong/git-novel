# Horizon 素材收件箱（git-novel · LLM 推理与 Agent）

规则：每收到一批按「站内是否已写过 / 本机能不能实测 / 证据是否够」三问判一次，写一行结论。

## 2026-12-29 批（8 条，12-29 收到）

| # | 条目 | 判定 | 原因 |
|---|---|---|---|
| 1 | llama.cpp b13773 Vulkan ARGMAX → TOP_K(k=1) ⭐7.0 | 不采 | 只影响 Vulkan 后端（RTX 5090/4070 数据），本机 M4 Pro Metal 无法复测 |
| 2 | llama.cpp b13758 MoE 专家磁盘后备主机缓存 ⭐7.0 | 备选（低优先） | 与本地 Qwen4-35B-A3B MoE 沾边，但说明写明「Metal/集成 GPU 上 fit 不会选主机层」；要复测需先把 llama.cpp 从 b13070 升到 b13758+ |
| 3 | MOBIUS-1 Flash 9B 循环决策模型（vLLM Semantic Router 团队）⭐7.0 | 备选（关注） | Apache-2.0、12GB 可装、Decision Bench 93.1/92.8/92.3；本机没有该权重，暂不能实测 |
| 4 | llama.cpp F8_E4M3 把 Metal 图切分 290 → 2（Qwen3.8-27B-NVFP4）⭐7.0 | 备选（主题最贴） | Metal + Apple Silicon 贴站内主线，但只有第三方单条帖子、无测试方法；复测需 Qwen3.8-27B-NVFP4 权重，本机没有 |
| 5 | SourceKV：注意力头维度共享 KV 检索索引（arXiv 2612.41824）⭐7.0 | 不采 | 只有摘要，无代码、无评审、无基准数字 |
| 6 | Magnet：serverless LLM 的 push-pull 调度 + Wasm 缓存亲和路由 ⭐7.0 | 不采 | 纯论文 + 回放 trace，无本地可复测面 |
| 7 | Qwen4-35B 量化缩容 1GB 反而变慢（83.20 vs 88.00 tok/s，专家解码 +42%）⭐7.0 | **首选** | 接站内 Qwen4-35B 系列两篇；本机有 Qwen4-35B-A3B（Q4_K_M 38.5GB）+ M4 Pro 48GB，可实测量化取舍 |
| 8 | llama.cpp b13795 新增 BitNet b1.58 2B4T 支持 ⭐6.0 | 备选（可做小实测） | 2B 小模型可在本机跑；需把 llama.cpp 升到 b13795+ 再测吞吐 |

**本批建议**：先做 #7（有本地模型、能复测、接既有系列）；#8 可作下一篇小实测；#4 记号待权重。

数据来源：admin ~/dev/Horizon/data/summaries/horizon-2026-12-29-zh.md 第 303 行起「## git-novel · LLM 推理与 Agent」节。

## 2026-12-31 批（11 条，12-31 收到）

| # | 条目 | 判定 | 原因 |
|---|---|---|---|
| 1 | llama.cpp b13841 为 HY4 Flash 加原生 DFly2 投机解码草稿 ⭐7.0 | 不采 | 需 HY4 / HY4.1 Flash 权重（本机没有）；发布说明未给吞吐或延迟数据，只能转述 |
| 2 | llama.cpp b13812 OpenVINO 后端修复（NPU MoE 预填充 +11%）⭐7.0 | 不采 | 面向 Intel OpenVINO / NPU 后端，M4 Pro 走 Metal，无对应代码路径；且只有本地测试、无跨硬件基准 |
| 3 | RAGFlow CVE-2026-162161：登录用户读密钥 + 沙箱 Python 路径提权 root（CVSS 8.8）⭐7.0 | 备选（安全向，原**首选**候选） | 原文已核（GHSA-87gf-pg5x-f665 抓到全文：`/api/v1/system/variables`、`mail.password`、`python_bin`→`/bin/sh`、CVSS 8.8、0.26.2→0.27.3 / rc1→rc3 口径全部对得上），接站内 `mcp-enterprise-scale-tool-rag-and-security-guide` 的安全章节；卡在本机无 docker，复现要先装，暂不占主位 |
| 4 | llama.cpp b13844 mtmd 加 Granite Docling V2 支持（第一部分）⭐6.0 | 不采 | 本机无 Granite Docling 权重；且明说只实现 coarse 路由、MTP 张量不启用、密度路由未实现 |
| 5 | llama.cpp b13837 修 CUDA MUL_MAT 非对齐视图崩溃 ⭐6.0 | 不采 | 纯 CUDA 内核修复，Metal 路径不受影响，本机无法复现也无法验证 |
| 6 | 8×H200 上 vLLM vs SGLang：GLM-5.4-FP8 延迟与吞吐 ⭐6.0 | 备选（方法论向，数据已回原文核对） | GPUStack 原文数字逐个复现：42,205 token 提示 TTFT 4.06s vs 8.18s；128 并发代码 vLLM 4,676.1 vs SGLang 1,910.5 tok/s；active slots 192（DP8+TP1+EP8，24/卡）vs 48（6/卡）；prefill chunk 4096→512；聚合 KV 405,648 vs 454,656。原文自述「差距反映完整部署配置差异」——题眼与原文一致，可直接引 |
| 7 | Zenn：Databricks 上用 vLLM 跑 sci-llm-jp-4-8b-thinking ⭐6.0 | 不采 | 日语学术特化 8B，与站内主线弱相关；原文自述个人验证、无性能结论 |
| 8 | SageMaker HyperPod 新增 LLM 推理调优（推荐作业）⭐6.0 | 不采 | 公告无方法、无候选配置范围、无实测数据；纯托管服务，本机零可复测面 |
| 9 | SGLang 前缀缓存：命中时 TTFT 最高降 96%、负载下吞吐 4× ⭐6.0 | **首选** | 本机已复现同量级效果（见下方实测）；站内 `qwen4-35b-strata-vs-llamacpp` 已记录「`--cache-reuse` 在多模态下被引擎强制关闭」，正好把「命中率决定收益」写实 |
| 10 | Prefill/Decode 分离：拆两个资源池降尾延迟 ⭐6.0 | 备选（低优先） | 只有导流帖 + 摘要，无实测、无配置、无版本；站内已有 chunked prefill 基准，可作延伸但缺原文数据 |
| 11 | BotFleaMarket 探测 593 家网店：46% 美国大型零售拦截 Agent、Shopify 仅 4% ⭐6.0 | 备选（可小样本复测） | 「HTTP 200 + 挑战页」这个特征可用 curl 小样本自测；接站内 `monid-free-social-api` 的反爬/限流主题；但原报告无方法与样本定义，数字只能当线索 |

### #9 本机预验证（2026-12-31，M4 Pro 48GB）

`~/dev/llama-b13070/llama-server` + `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`，`-c 4096 -np 1`，纯文本（不挂 `--mmproj`），同一 675-token 提示词连发三次、`cache_prompt: true`：

| 轮次 | prompt_n | cache_n | prompt_ms | 实际耗时 |
|---|---:|---:|---:|---:|
| 1 | 675 | 0 | 1251.7 | 1.43 s |
| 2 | 4 | 671 | 46.9 | 0.21 s |
| 3 | 4 | 671 | 44.3 | 0.21 s |

prefill 时间 **1251.7 ms → 45 ms（−96.4%）**，与条目宣称的「TTFT 最高降 96%」同量级——差异完全由命中率解释，不是引擎魔法。

附带发现（可入正文）：Homebrew 装的 llama.cpp（build 10520）**不认识 `qwen4exp` 架构**，加载本机 Qwen4-35B-A3B 直接报 `unknown model architecture: 'qwen4exp'`；能跑的是 `~/dev/llama-b13070` 那份构建。写实测笔记时要交代用哪个构建。

**本批建议**：做 #9（本机有效果、有既有文章可接、能把「命中率 vs 宣称数字」讲成方法论）；#3 作为安全向备选，等拿到 advisory 原文再动；#11 可做一次小样本 curl 复测当补丁。

数据来源：admin ~/dev/Horizon/data/summaries/horizon-2026-12-31-zh.md 第 123–302 行「## git-novel · LLM 推理与 Agent」节。

### 原文核验（12-31 二次，Horizon 补链后自查）

| 条目 | 核到的原始口径 | 与本批初判的差异 |
|---|---|---|
| #3 | [GHSA-87gf-pg5x-f665](https://github.com/advisories/GHSA-87gf-pg5x-f665)：RAGFlow 0.26.2 before 0.27.3、1.0.0-rc1 before 1.0.0-rc3，任意已认证用户经 `/api/v1/system/variables` 读改系统设置（含 `mail.password`），把 `sandbox.local.python_bin` 指向 `/bin/sh` 后 CodeExec agent 节点在 API 容器内以 root 执行。修复 PR [#21410](https://github.com/infiniflow/ragflow/pull/21410) / commit `ad5c331`。**该条不在仓库级 advisory 列表，只在全局 advisory 库** | 从「社交帖孤证」升级为可引原文；仍缺本地复现（无 docker） |
| #6 | [GPUStack 原文](https://gpustack.ai/blog/glm-5-4-fp8-vllm-vs-sglang-h200/)所有数字逐条命中；原文结论句 "The gap reflects the full deployment configurations, including differences in active slots and prefill chunk sizes." | 数据从「须回原文」变为「已核，可引」 |
| #9 | [AWS 原文](https://aws.amazon.com/blogs/machine-learning/how-to-use-prompt-caching-for-llms-on-amazon-sagemaker-ai/)：ml.g5.xlarge + SGLang DLC + RadixAttention，测 DeepSeek-R1-Distill-Qwen-1.5B / 7B；2,048 token 共享前缀 TTFT 530.3→72.6 ms（**−86.3%**），8,192 token 时 **−96.4%**；缓存开启后单端点 6.26 req/s vs 1.56（**4.0×**），$62.48 vs $251.17 / 百万请求 | 「最高 96%」= 8K 共享前缀下的 96.4%，2K 时只有 86.3%——**收益随共享前缀长度上升**，这句话必须写进正文，否则 96% 会被当成通用数字 |

核验环境备注：NVD 页面对本机返回 403（Cloudflare 挑战），GHSA / GPUStack / AWS 三处均可直接取全文。

## 2027-01-01 批（6 条，01-01 收到）

| # | 条目 | 判定 | 原因 |
|---|---|---|---|
| 1 | llama.cpp v1.3.0：多模型支持 + MoE 磁盘宿主层 + 服务端持久化提示缓存 ⭐9.0 | **首选（可做「这一周 llama.cpp 在做什么」）** | 发布页已核：`--moe-cache-fit` 预热/自动适配、`server: add disk-cache` 持久化提示缓存、统一 KV 抢占、BF16 激活、稀疏 KV 卸载、`llama serve` 改服务模式、ggml 升 v1.4.0。接站内前缀缓存两篇（disk-cache 就是「缓存跨进程活着」）；本机是 MoE（Qwen4-35B-A3B），磁盘 MoE 缓存可测——但 brew 只有 1.2.0，要自建 v1.3.0，且要确认新版本认 `qwen4exp` 架构 |
| 2 | Coda：长上下文无损 KV 卸载（自投机解码 + 分层 KV 协同）⭐7.0 | 备选（需 GPU，适合做解读专题） | arXiv 2612.22688 摘要已核：**标题是「Efficient Long-Context LLM Serving via Lossless KV Cache Offloading」**（不是「自投机解码与分层 KV 缓存」，那是方法）；数字：H100 NVL（PCIe）1.30–2.79×、GH200（NVLink-C2C）2.16–3.44× 于 vLLM；比 SOTA 无损卸载高 23–48%；含 log-structured KV、带宽感知调度、层流水预取。本机无 vLLM/H100，只能解读，接站内 `speculative-decoding-engineering-traps-vllm-qwen25` |
| 3 | Xing4.1-Flash：286B MoE 代码模型（HF 页显示 286B，非 285B）、17B 激活、1M 上下文、Apache-2.0 ⭐7.0 | 不采 | 本机 48 GB 跑不动（286B 即使 4bit 也 ~150 GB）；Terminal-Bench 50 对 32.3 无评测细节、无独立复现；只够转述，增量为零 |
| 4 | llama.cpp b13870 Vulkan MoE 缓存内部算子 ⭐6.0 | 不采（并入 #1 周报两行） | Vulkan 计算着色器 + bda，M4 Pro 走 Metal 无此路径；发布说明无性能数据 |
| 5 | llama.cpp b13866 DFly2 投机解码支持量化 KV + mmproj ⭐6.0 | 不采（并入 #1 周报两行） | 需 HY4 Flash 权重（本机没有）；只是窄幅补丁，无基准 |
| 6 | ora-vllm：vLLM 直接加载 GGUF / EXL3 ⭐6.0 | 不采 | 仓库 OraLLMCompress/ora-vllm（33 stars）自述是 **CUDA kernel 插件**；Mac 无 CUDA，装不上也测不了；216 tok/s @4090/30B 是厂商自测，且摘要写的是「厂商自报、无独立基准」 |

**本批建议**：做 #1——一篇「llama.cpp v1.3.0 这一周」：主线 = MoE 磁盘宿主缓存 + 服务端持久化提示缓存（接站内前缀缓存两篇，可测），#4/#5 作为同一周的两个小改动各两行；#2 留作「长上下文 + 无损卸载」的解读专题，等有 GPU 环境再说。

数据来源：admin ~/dev/Horizon/data/summaries/horizon-2027-01-01-zh.md 第 35–146 行「## git-novel · LLM 推理与 Agent」节。

### 原文核验（01-01 二次，自查）

| 条目 | 核到的原始口径 | 与初判的差异 |
|---|---|---|
| #1 | 发布页正文：Overview + API changes 逐条命中（`llama.h: add BF16 activation, host MoE-cache and sparse-KV offload context parameters`、`server: add disk-cache, unified-KV preemption and tool-choice prompt-hint options`、`service mode backs llama serve`、`ggml updated to v1.4.0`） | 无差异；确认「持久化提示缓存」= `server disk-cache`（#32303） |
| #2 | arXiv 2612.22688：Coda: Efficient Long-Context LLM Serving via Lossless KV Cache Offloading；log-structured KV + 带宽感知调度 + 层流水预取；H100 NVL 1.30–2.79×、GH200 2.16–3.44×、比 SOTA 无损卸载高 23–48% | 标题与摘要把「自投机解码 + 分层 KV 协同」写成手段，不是标题；补上原先缺失的基准数字 |
| #3 | HF 模型卡：`Text Generation model with 286B parameters.`；`license:apache`；285B/17B/1M 字样均在页内 | 参数量订正为 **286B**（日报写 285B，可能沿用 Preview 口径） |
| #6 | GitHub API：`OraLLMCompress/ora-vllm` 33 stars，描述 `Third-party exact-wire GGUF and EXL3 CUDA kernel plugin for vLLM` | 确认是 CUDA 插件，Mac 不可用 |
| 本机 | `brew info llama.cpp` → 已装 build 10520，可升级到 stable **1.2.0**，拿不到 v1.3.0；`~/dev/llama-b13070` 是二进制包无 git 源 | v1.3.0 要自建（clone 后 cmake build），先确认支持 `qwen4exp` |

## 2027-01-02 批（9 条，01-02 收到）

| # | 条目 | 判定 | 原因 |
|---|---|---|---|
| 1 | llama.cpp b13894 CUDA/HIP 的 MXFP4 内核调优 ⭐7.0 | 不采 | 纯 CUDA/HIP 内核（对齐 32 位加载、RDNA3/4、CDNA1、Vega 20）；M4 Pro 走 Metal 无对应路径；发布说明无基准 |
| 2 | LLM 的「随机」为何有偏：min_p 与温度顺序（llama.cpp / Ollama / vLLM / Transformers）⭐7.0 | **首选** | 原文已读（Zenn `yellowback`，2027-01-02）；本机可复测，且正好接站内本地推理系列 |
| 3 | Erlang/OTP + OpenAI Erlang SDK 0.2.0 的 42 项兼容性测试 ⭐7.0 | 不采 | Erlang 栈，本机无 Erlang；条目是二手转述；与站内主线弱 |
| 4 | llama.cpp b13886 Q4_K/Q5_K MoE 专家 CUDA MMQ 内核 ⭐6.0 | 不采 | CUDA 内核；Metal 无此路径；无基准 |
| 5 | llama.cpp b13884 Vulkan 移除 RMS_NORM 手写融合 ⭐6.0 | 不采 | Vulkan 路径；原文自述 RTX 5090 上未见明显速度变化，只是后端简化 |
| 6 | llama.cpp b13882 非 MMA CUDA 设备 Q8_1 tile scale 的 F16 精度修复 ⭐6.0 | 不采 | 只影响无 MMA 的 CUDA 设备 MUL_MAT 路径；Metal 不受影响 |
| 7 | CACM/arXiv：LLM 推理能耗、水耗与碳足迹基准（How Hungry is AI?）⭐6.0 | 备选（数字硬，可做能耗账） | arXiv 2505.09598 / CACM 10.1145/3830021：30 个模型、最耗能的单条长提示 >29 Wh、最省与最费差 >65×、0.42 Wh 短查询 × 7 亿次/天 ≈ 35,000 户美国家庭用电；本机可测面有限（需 powermetrics 权限），先记备选 |
| 8 | arXiv 2612.51084《Understanding the Principles and Techniques of Efficient LLM Inference》⭐6.0 | 备选（教学/方法论向） | 摘要已核：给了 CPU/GPU 切换的 handoff 阈值；20 组 model-device 里 19 组名义下为正，±5% 吞吐波动后 16 组仍为正；覆盖 KV 压缩、chunked prefill、投机解码；可接站内 chunked prefill / TTFT 两篇 |
| 9 | arXiv 2612.49167《Beyond the Kernel：滑动窗口注意力缺陷实证研究》⭐6.0 | 备选（解读价值高，无法本机复测） | 摘要已核：3,171 个 issue/PR × 7 个推理栈 → 636 个确认缺陷；45% 在 KV cache 管理、27% 在 glue、9% 在注意力 kernel；39% 是「静默」缺陷（窗口约定 77% 静默、attention sink 74%，缓存管理只有 20%）；窗口约定 W 与 W−1 各库理解不同，SGLang Triton 后端被差分测试证实 decode 少看一个 key |

**本批建议**：做 #2——原文有反直觉结论、本机有 v1.3.0 和权重可以复测（改 `samplers` 顺序对比分布），能把「同一组参数在四个引擎里语义不同」讲实；#7 / #8 / #9 留备选，其中 #9 可写成纯解读稿；#1 #3 #4 #5 #6 不采（四条 kernel 改动可在下一期 llama.cpp 周报里各一行带过）。

数据来源：admin ~/dev/Horizon/data/summaries/horizon-2027-01-02-zh.md 第 173–332 行「## git-novel · LLM 推理与 Agent」节。

### 原文核验（01-02 二次，自查）

| 条目 | 核到的原始口径 | 与初判的差异 |
|---|---|---|
| #2 | 从 Bluesky 帖的 embed 取到原文 https://zenn.dev/yellowback/articles/llm-random-sampling-engines ；作者在 llama.cpp 上用 30B 4bit 模型抽签 500+ 次，凶/大凶 0 次；计算概率：凶平均只有 0.06%；结论是 llama.cpp 与 Ollama 默认把温度放在最后（min_p/top_k/top_p 先按原始分布截断，升温救不回被截掉的候选），vLLM 与 Transformers 温度在前；文里还换了 llama.cpp 的 `samplers` 顺序做了对照实验（`["temperature","top_k","top_p","min_p"]`） | 日报说「仅标题与链接」；实际有全文与实验。本机 v1.3.0 `common/common.h` 的默认链是 penalties → dry → top_n_sigma → top_k → typical_p → top_p → min_p → xtc → **temperature**，与文章结论一致 |
| #7 | arXiv 2505.09598 摘要：30 个商用数据中心模型；最耗能 >29 Wh/长提示，最省与最费 >65×；0.42 Wh 短查询 × 7 亿次/天 ≈ 35,000 美国家庭年用电 | 日报未给数字；原文数字可直接引 |
| #8 | arXiv 2612.51084 摘要：handoff 阈值分析；20 组 model-device 中 19 组名义正、±5% 波动后 16 组仍正；提到 KV 压缩收益依赖 kernel 设计、chunked prefill 平衡 TTFT 与 ITL | 从「无摘要」补到可引结论 |
| #9 | arXiv 2612.49167 摘要：3,171 issues/PR → 636 确认缺陷；45% KV cache、27% glue、9% kernel；39% 静默；窗口约定 77%/74% 静默 vs 缓存管理 20%；SGLang 差分测试确认 decode 少看一个 key，两次旧修复因噪声被弃，作者在上游给了修复建议 | 补到可写解读的颗粒度 |
| 环境 | 本机 `~/dev/llama-v130`（tag v1.3.0, f1abd29）源码在，`llama-server` 已建好；采样链默认顺序可在 `common/common.h:274` 直接引用 | #2 可在本机复测（改 `samplers` 顺序 + `--min-p`），无需再建环境 |
