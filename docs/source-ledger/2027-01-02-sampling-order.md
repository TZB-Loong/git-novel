# source-ledger · 2027-01-02 · min_p 与温度的顺序（四引擎 + 本机 v1.3.0 复测）

> 内部台账，不进正文。

| 字段 | 值 |
|---|---|
| 选题来源 | Horizon 日报 2027-01-02「git-novel · LLM 推理与 Agent」第 2 条（⭐7.0） |
| 源帖 | https://bsky.app/profile/zenn-ai-feed-bot.bsky.social/post/3n63gpwhp532r |
| 原文 | https://zenn.dev/yellowback/articles/llm-random-sampling-engines （作者 ono / yellowback，2027-01-02 发布；从 Bluesky 帖 external embed 取到，日报只有标题+转场帖） |
| 抓取时间 | 2027-01-02 22:20 CST（curl 124,760 B） |
| 原文关键数字 | 本地 30B 4-bit 模型 + llama.cpp 抽签 500+ 次，凶/大凶 0 次；凶平均概率仅 0.06%；llama.cpp / Ollama 默认把温度放最后（截断先把 0.06% 推到 0%）；vLLM / Transformers 温度在前，T=2.0 下凶约 1%；文中另做过 samplers 顺序对照（`["temperature","top_k","top_p","min_p"]`） |
| 原文口径缺口 | 「500 次以上」那句没写温度参数；另表把「平时设置」标为温度 1.0 → 正文分开写 |
| 本机复核（源码） | `~/dev/llama-v130`（tag v1.3.0，commit f1abd29）`common/common.h:274` 默认链：penalties → dry → top_n_sigma → top_k → typical_p → top_p → min_p → xtc → **temperature**；服务端 `generation_settings.samplers` 返回同一串 |
| 本机实验 | 模型 `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`（38.5 GB）；`llama-server` 1.3.0-dev build 1；`-c 4096 -np 1 -t 6`；`POST /completion`、`n_predict=1`、`cache_prompt`；固定 `temperature=3.0, top_k=0, top_p=1.0, min_p=0.25`；每组 seed 0..299（300 次）。P1「请只回答一个字：吉 或 凶。\n（上一次是吉）\n答案：」原始 p(吉)=0.51845、p(凶)=0.11183 → 默认链/显式温度最后：吉 300 / 凶 0；温度最先：吉 91 / 凶 53 / 其他 156。P2 中性提示词：温度最后 吉 166 / 凶 134；温度最先 吉 78 / 凶 58 / 其他 164。控制组 min_p=0：两顺序逐 seed 完全一致（300/300）。原始逐 seed 数据：`benchmark/sampler_order_sweep_2027-01-02.json`（39 KB） |
| 未采用 | vLLM / Ollama / Transformers 未在本机复测（本机未装），正文明确标注为原文结论 |
| 成稿 | `src/content/notes/sampling-order-minp-temperature.md`（`draft: true`，待 owner 审阅）· 封面 `src/assets/notes/sampling-order-minp-temperature/cover.svg` · 正文图 4 张在 `src/content/notes/_sampling-order-minp-temperature/`（01-pipeline / 02-local-chain / 03-sweep-results / 04-threshold） |
| 置信度 | 原文结论与数字取自原文；本机实验数据为 2027-01-02 实测（300 seed/组、2 提示词、5 配置 + 控制组），源码行号已核 |
