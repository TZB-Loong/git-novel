# source-ledger · 2026-12-31 · 多 Agent 共置调度（Cast）

> 内部台账，不进正文。

| 字段 | 值 |
|---|---|
| 选题来源 | 用户直接给链：https://huggingface.co/papers/2612.46239 |
| 论文页 | https://arxiv.org/abs/2612.46239 ；PDF https://arxiv.org/pdf/2612.46239（v1，2026-12-29 09:00 UTC，2403 KB，约 18 页） |
| 标题 | Cast: Locality-Aware Co-location for Efficient Multi-Agent LLM Serving |
| 作者 | Seungjae Lim, Sukmin Cho, Sumin Lee, Youngjin Kwon（KAIST） |
| 抓取时间 | 2026-12-31 20:05 CST（封面页 curl 160 KB；PDF 3.1 MB，pdftotext 2288 行） |
| 关键机制 | 以「agent group = 共置在同一 DP rank 的 agent 集合」为单位；代价模型联合预测 prefix retention / missed-prefill demand / shared step time；DP Router + Runtime Monitor + Prefix Cache GC；固定点迭代；vLLM v0.13.0 上约 6,000 行 Python 实现 |
| 关键数字（源） | 相对 Agentix（cache-affinity routing）：平均调用延迟 −11~44%（DP2）/ −1~23%（DP4），P99 调用延迟 −29~64% / −2~33%，平均 E2E JCT −11~42% / −1~19%；TPOT −21~56%（DP2）/ −6~29%（DP4）；>128 s 复用距离的 hit/reusable：8%（Agentix）vs 62%（Cast）；每任务与 ≥16K prefill 重叠的解码步 931 → 145，同时 rel 解码时长 394 s → 143 s/任务；专家内核最多 1.40×；排序相关 ρ 0.92–0.99；负载漂移 −19.2%，统计漂移 −35.6%，迁移期 −30.5% / JCT −9.8%；GC：>128 s 6.2% → 27.3%，总命中 21.0% → 25.1%；预测下降 ≥5% 才换摆法 |
| 测试环境（源） | Qwen3-30B-A3B、GLM-4.7-Flash、gpt-oss-20b；DP2 = 4×A6000（TP2），DP4 = 4×PRO 6000；AutoGen 工作流：SWE-bench、AppWorld、GDPval、GAIA，负载 1.2 / 3.6 / 4.2 tasks/min |
| 本文增量（本机实测） | M4 Pro 48 GB，`~/dev/llama-b13070/llama-server`，Qwen4-35B-A3B Q4_K_M，`-c 8192 -np 2`（n_ctx_slot=4096，kv_unified=false）：A（200 token 输出）单独 42.6 tok/s / 4.75 s；同实例并发 1.2K token prefill → 29.0 tok/s / 6.95 s（+2.20 s，B prefill 2.29 s）；并发 3.5K prefill → 17.7 tok/s / 11.37 s（+6.62 s，B prefill 6.72 s）。对照实验：异前缀 1.2K 请求插入后，A 的 142 token 前缀仍命中（cache_n=142），因为该 server 两槽 KV 隔离 —— 只测到「算力争用」，没测到「容量挤出」 |
| 未采用 | 未复现 MoE 专家重叠（llama.cpp 不暴露 per-token expert 统计）；未跑多 DP rank 的路由/迁移；公式为简化转写，非逐字翻译 |
| 置信度 | 源数字取自 PDF 正文（Table / §5）；本机数字为 2026-12-31 实测，脚本在 /tmp 未入库 |
