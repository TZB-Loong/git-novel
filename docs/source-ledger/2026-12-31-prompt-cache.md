# source-ledger · 2026-12-31 · 前缀缓存（命中率与顺序）

> 内部台账，不进正文。

| 字段 | 值 |
|---|---|
| 选题来源 | Horizon 日报 2026-12-31「git-novel · LLM 推理与 Agent」第 9 条（SGLang 前缀缓存 TTFT −96%） |
| 源 URL（基准） | https://aws.amazon.com/blogs/machine-learning/how-to-use-prompt-caching-for-llms-on-amazon-sagemaker-ai/ |
| 抓取时间 | 2026-12-31 19:40 CST（curl，1622502 B） |
| 源环境 | ml.g5.xlarge（24 GB GPU）单卡，SGLang DLC + RadixAttention，DeepSeek-R1-Distill-Qwen-1.5B / 7B |
| 关键数字（源） | 2,048 token 共享前缀：TTFT 530.3 ms → 72.6 ms（−86.3%）；8,192 token：−96.4%；开缓存 6.26 req/s vs 1.56（4.0×）；$62.48 vs $251.17 / 百万请求；「收益取决于流量模式」 |
| 正文引用口径 | 只写参数与数字，不写平台/作者名；写成「一份公开发布的托管端点基准」「24 GB 单卡端点」 |
| 本文增量（本机实测） | M4 Pro 48 GB，`~/dev/llama-b13070/llama-server`，Qwen4-35B-A3B Q4_K_M（38.5 GB），`-c 4096 -np 1`：675 token 提示三连发 prompt_ms 1251.7 → 46.9 → 44.3（cache_n 0 → 671），wall 1.43 → 0.21；两种分母 −96.4%（prefill）vs −85.3%（端到端）；带图文本在前 602 token/1401.9 ms → 4 token/51.1 ms；图在前 410 token/916.0 ms → 4 token/47.5 ms，换图 410 token/885.8 ms 全重算；挂 mmproj 时日志 `cache_reuse is not supported by multimodal, it will be disabled`，但 cache_prompt 仍命中 671（43.7 ms）；Homebrew llama.cpp build 10520 加载报 `unknown model architecture: 'qwen4exp'` |
| 置信度 | 源数字已回原文逐条核对（2026-12-31）；本机数字为当日实测，脚本与日志在 /tmp 会话内未入库 |
| 未采用条目 | #3 RAGFlow CVE（等 docker 复现）、#6 GPUStack vLLM vs SGLang（数据已核，留作方法论选题）、#10/#11 缺原文 |
