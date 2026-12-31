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
