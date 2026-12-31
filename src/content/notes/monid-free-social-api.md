---
title: 「无限免费」的社媒 API：Monid 免费层的真实额度与 Agent 接入账
pubDate: 2026-12-10
cover: notes/monid-free-social-api/cover.svg
tags: [AI Agent, 工程实践, TokenOps]
keywords: [社媒数据, Reddit, 限流]
draft: false
---

> **核心导读**：一条 X 帖子说 Monid 把 Reddit、TikTok、YouTube 的 API「无限免费」了，建议每个人马上装进 Antigravity、Codex 和 Claude Code。
>
> 去 Monid 官方页面查过之后，结论是：**免费是真的，「无限」不是。** 官方写的是 17 个社媒接口单价 $0.00，但有硬限速：每小时 50 次、每天 200 次，所有免费工具合计每天 300 次。
>
> 这篇把官方额度拆开算清楚，换算成「一天能做多少调研」，再算一笔反直觉的账：按官方划掉的原价，这些免费额度一个月值不到 5 美元。真正值钱的是省掉的反爬和平台密钥管理。最后给出把它接进 Agent 时该设的预算闸门。

---

## 一、原帖说了什么

原帖作者是逸尘（[@gengdaJ](https://x.com/gengdaJ/status/2130852503222939885)），2026-12-10 发布，抓取时约 1.8 万次浏览、184 个赞。要点如下（原文引用）：

- 开头：「无限免费的 Reddit、TikTok 和 YouTube API？？？搜索、主页、帖子、评论、转写全免费？」
- 建议：「严肃建议每个人迅速把此接口装入你的 Antigravity、Codex 和 Claude Code。」
- 痛点：Reddit 数据对营销和 GEO（让品牌出现在 AI 回答里的优化）很重要，但反爬和 IP 限制严，自动化抓取容易封号；Reddit 官方免费 API 额度「做一份调研报告都不够」。
- 结论：「Monid 这波直接掀桌子，把 Reddit 的 API 接口完全免费了。」
- 案例：帮朋友在海外卖静音口罩，用 Antigravity + Monid 抓到「几十条帖子、几个 subreddit 和几百条真实用户评论」，做成报告。

帖子里的短链指向 `monid.ai/lp/free-social-api?utm_source=freeapi.so`，带推广来源参数。作者简介写明了「付费咨询：企业 AI 服务 & AI 自媒体增长」和付费社群。这不影响信息本身的真假，但读的时候要知道：**这是一条带推广性质的帖子，案例数字是作者自述，无法独立核实。**

帖子没有提到的两件事，恰好是工程上最要紧的：**额度是多少**，以及**超了额度会怎样**。

## 二、官方口径：免费层到底给了什么

以下内容全部来自 Monid 官方页面，2026-12-10 抓取。

### 2.1 接口清单：17 个，不是 20 个

[官方落地页](https://monid.ai/lp/free-social-api) 列出的免费接口，每个都把原价划掉、标成 $0.00：

| 平台 | 接口 | 划掉的原价（美元/次） |
|---|---|---:|
| Reddit | search、subreddit-posts、post、comments、user | 0.0003 – 0.000792 |
| TikTok | search、profile、videos、video、comments、transcript | 0.00015 – 0.00047 |
| YouTube | search、video、transcript、comments、channel、channel-videos | 0.00015 – 0.00051 |

合计 5 + 6 + 6 = **17 个**。路径统一是 `/free/<平台>/<接口>`。有些转述说 Reddit 有 8 个接口，落地页上数不出来。

「免费」的含义，官方 API 文档里有定义。`free` 这个标签的说明原文是：

> $0. A free tier: permanent, with tighter per-workspace rate limits.

（[来源：Endpoint tags and their meaning](https://monid.ai/docs/api-reference/public-registry/endpoint-tags-and-their-meaning.md)）

两个关键词：**permanent**（长期有效，不是限时活动）和 **tighter per-workspace rate limits**（按工作区限速，比付费接口更紧）。

### 2.2 限速：三层闸门

落地页上的额度原文：

> 50 free calls/hour, 200/day across Reddit, TikTok, and YouTube (~2,000–5,000 posts/day, up to 25 comments/call on Reddit, 20 on TikTok and YouTube). 300 calls/day across all free tools. Resets at 00:00 UTC. Empty results that cost us nothing don't count. Paid endpoints available beyond the limit.

拆成三层：

![Monid 免费层的三层限速](./_monid-free-social-api/01-quota-gates.svg)

| 闸门 | 数值 | 范围 |
|---|---:|---|
| 每小时 | 50 次 | Reddit + TikTok + YouTube 合计 |
| 每天（社媒） | 200 次 | 同上 |
| 每天（全部免费工具） | 300 次 | 社媒之外的免费工具也算在内 |

其他规则：

- **单次评论上限**：Reddit 25 条，TikTok 和 YouTube 20 条。
- **重置时间**：每天 00:00 UTC，也就是北京时间早上 8 点。
- **空结果不计数**：返回为空、Monid 自己也没花成本的调用，不扣额度。
- **超限之后**：可以改用付费接口。

「约 2,000–5,000 条帖子/天」是官方自己的折算，相当于 200 次调用、每次 10–25 条。这是厂商口径，实际取决于每次查询返回多少条。

## 三、纠偏：「无限」差在哪

把原帖和官方页面并排放：

| 说法 | 原帖 | 官方页面 |
|---|---|---|
| 是否免费 | 完全免费 | 单价 $0.00，长期有效 ✓ |
| 是否无限 | 无限免费 | 每小时 50 次、每天 200 次 |
| 超限怎么办 | 未提 | 转付费接口 |
| 接入方式 | 装进 Agent 即可 | 需要注册拿 Monid key |

**「无限」是夸张。** 一个常见的误读是：既然 Reddit 官方 API 不够用，换成 Monid 就能放开抓。实际上 Monid 的免费层同样有限速，只是换了一个限速方。

再看时间维度。每小时 50 次、每天 200 次，意味着**连续跑满 4 小时，当天额度就用完了**。Agent 一旦进入「搜一下、翻几页、再拉评论」的循环，调用次数涨得很快。

**我的判断**：这个量级够做小规模选品调研，比如一个品类、几个关键词、拉几百条评论写一份报告。原帖的静音口罩案例（几十条帖子、几百条评论），按每次最多 25 条评论算，大约几十次调用，落在免费额度内，说得通。但它**跑不了持续批量监控**，比如每小时扫几十个竞品的新帖和评论。

## 四、一笔反直觉的账：免费额度值多少钱

官方把原价划掉，正好可以拿来算「免费省了多少」。

![每天 200 次调用按原价折算](./_monid-free-social-api/02-saved-cost.svg)

| 场景 | 计算 | 折合 |
|---|---|---:|
| 每天 200 次，全按最便宜的 $0.00015 | 200 × 0.00015 | $0.03 / 天 |
| 每天 200 次，全按最贵的 $0.000792 | 200 × 0.000792 | 约 $0.16 / 天 |
| 每天跑满 30 天，按最贵价 | 6,000 × 0.000792 | 约 $4.75 / 月 |

官方落地页自己的演示也是这个量级：一次完整任务 5 次调用，原价合计 $0.0018。

所以**免费额度的钱本身不值钱**，一个月不到 5 美元，比一杯咖啡还便宜。它真正省掉的是三样东西：

1. **反爬成本**：不用自己维护代理 IP、浏览器指纹和封号后的账号替换。
2. **平台密钥管理**：不用分别去申请 Reddit、TikTok、YouTube 的开发者账号和密钥，一个 Monid key 覆盖。
3. **接入工作量**：Agent 通过一个 CLI 或 MCP 服务就能调用，返回的是结构化 JSON。

反过来说，**如果超出免费额度转付费，单价也很低**。对企业来说，决定用不用 Monid 的关键不是「免费」，而是能不能接受一个第三方中间商来代理社媒数据，包括它的稳定性、数据合规和供应商依赖。

## 五、接进 Agent 之前：先装预算闸门

原帖建议「迅速装入」Agent。接入方式官方给了两种（见 [monid.ai/SKILL.md](https://monid.ai/SKILL.md)）：

- **CLI**：`npm install -g @monid-ai/cli@latest`，再运行 `monid setup`；
- **MCP**：把 `https://mcp.monid.ai/v1` 加到客户端，浏览器里 OAuth 登录。

工程上要注意一点：**Monid 本质上是付费接口市场，免费层只是其中一个货架。** 官方 SKILL.md 自己的描述是「hundreds of paid data and AI endpoints behind one key and one balance, paid per call」，落地页也写着同一个 key 能用 4,400 多个工具。Agent 拿到 key 之后，完全有能力自己找到并调用付费接口。

好在官方留了几道闸门（均见 [官方文档索引](https://monid.ai/docs/llms.txt)）：

![Agent 调用 Monid 的预算闸门](./_monid-free-social-api/03-budget-guard.svg)

| 机制 | 官方说明 | 用法 |
|---|---|---|
| 免费额度用完 | 返回 429，并附「下一步建议」，例如付费版本，注明需要支出权限 | 让 Agent 把 429 当成「今天到此为止」，而不是自动换付费接口 |
| 预算控制 budget control | 限制工作区在一个时间窗口内能花多少钱 | 只想白嫖就设低额度 |
| 单次上限 run cap | 限制单次调用最多花多少钱 | 防止某次调用意外跑出高价 |
| 钱包余额 | 余额不足返回 402，Agent 不能自己充值，要把付款链接交给人 | 不充值，钱包就是最后一道闸 |

建议的接入顺序：

1. **先只给免费接口。** 在 Agent 的指令里写明只调用 `/free/` 路径；
2. **把 429 处理写进提示词。** 「遇到额度耗尽就停下并汇报，不要切换付费接口」；
3. **设预算和单次上限。** 即使 Agent 没听话，钱也花不出去；
4. **记账。** 每次任务记录调用次数，按「4 小时用完一天额度」反推任务能不能在一天内跑完。

## 六、小结

| 问题 | 结论 | 依据 |
|---|---|---|
| 免费是真的吗 | 是，17 个接口 $0.00，长期有效 | 官方页面 |
| 无限吗 | 不是，50 次/小时、200 次/天 | 官方页面 |
| 够用吗 | 够做小规模调研，不够做持续监控 | 我的判断 |
| 省了多少钱 | 按原价一个月不到 5 美元 | 按官方原价计算 |
| 接入风险 | Agent 可能顺手用上付费接口 | 官方 SKILL.md，需自己设闸 |

一句话：**适合拿来给 Agent 补上「看看海外用户怎么说」的能力，别指望它替代一套正式的数据采集管道。**

---

## 出处与核实说明

**官方文档原文**（2026-12-10 抓取）：

- 接口清单、原价、限速与重置规则：[Monid Free Social API 落地页](https://monid.ai/lp/free-social-api)
- `free` 标签定义、429 附带付费建议的说明：[Endpoint tags and their meaning](https://monid.ai/docs/api-reference/public-registry/endpoint-tags-and-their-meaning.md)
- 接入方式、付费接口市场的定位：[monid.ai/SKILL.md](https://monid.ai/SKILL.md)
- 预算控制、单次上限、余额不足 402：[Monid 文档索引](https://monid.ai/docs/llms.txt)

**原帖**：[逸尘 @gengdaJ，2026-12-10](https://x.com/gengdaJ/status/2130852503222939885)。静音口罩案例的帖子数、评论数为作者自述，未独立核实。

**我的判断**：「够做小规模调研、跑不了持续监控」「免费额度一个月值不到 5 美元」两条，前者是基于限速的推断，后者是按落地页原价的算术，不代表实际账单。

**没有实测**：本文没有用自己的 key 实际调用过 Monid，所有额度数字都是官方文档口径。落地页演示中 Reddit search 的原价显示为 $0.00033，与接口表里的 $0.0003 略有出入，本文按接口表计算。Reddit 官方 API 的具体免费额度，本文没有拿到一手来源，所以不给数字。
