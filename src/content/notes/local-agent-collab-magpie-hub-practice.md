---
title: 十个本地 Agent 共用一个底座：Magpie Hub、技能路由与共享记忆实战
pubDate: 2026-12-22
cover: notes/local-agent-collab-magpie-hub-practice/cover.svg
tags: [多 Agent, 工程实践, 一手实测, 上下文管理, MCP, Magpie]
keywords: [CC-Switch, Skill Router, 共享记忆]
draft: false
---

> **核心导读**：当本机同时跑着 10 个 Coding Agent 和桌面终端时，真正的成本黑洞往往不是模型单价，而是**每家各抄一份 MCP 配置、几十份技能原文重复塞进上下文、以及各自为政的本地笔记**。这篇记录我本机在用的协同方案：用 **Magpie** 做统一控制平面，收束 **8 个 MCP 子服务、194 项技能库、代码编排器 `run_code`、闭集决策旁路**，再叠一层走本地嵌入网关的 **pgvector 共享长期记忆**，并与同类桌面管理台 **CC-Switch** 做了清晰取舍对比。按磁盘真实体积核算：MCP 首屏工具描述压降 **97.7%**，单个路由目录的技能索引压降 **95.8%**——文末也把这套方案目前的硬限制和踩过的坑一次摊开。

之前两篇分别拆过 [Magpie 的模型网关与隐私脱敏](/notes/magpie-gateway-local-coding-agents-routing-and-privacy/) 和 [Orca 的 Bot / Project 分工与成本闸门](/notes/orca-multi-agent-bot-project/)。但日常真正跑顺之后，中间还缺一层：**不同厂商的 Agent 怎么在不互相污染、不重复粘贴密钥的前提下，共享同一套工具、技能、判断闸门和长期记忆？**

这篇只讲本机已经落地的五层协同实践、实测体积账，以及哪些地方其实还不省心。

---

## 一、从「十座孤岛」到五层控制平面

没统一底座之前，每装一个新的 Agent 客户端（`claude`、`codex`、`gemini`、`antigravity`、`dsh`、`kimi`……）都要重复三件事：

1. 把数据库、3D、生图、搜索等 MCP server 的 JSON 配置抄一遍；
2. 把常用 `SKILL.md` 和脚本目录复制或软链一遍；
3. 换一个 Agent 继续排障，上一个 Agent 踩出来的结论它完全看不见。

本机现在的做法是把这几类易漂移的横切能力全部收到 **Magpie 控制平面**下面，上层 10 个本地终端/客户端（`agy`、`antigravity`、`claude`、`claude-desktop`、`codex`、`commandcode`、`dsh`、`gemini`、`kimi`、`zcode`）只认这一套入口：

![本地多 Agent 协同 × Magpie 五层架构](./_local-agent-collab-magpie-hub-practice/01-five-layer-topology.svg)

| 层次 | 承担职责 | 本机实际形态 | 解决的痛点 |
|---|---|---|---|
| **L1 · 接入层** | 各终端与桌面 Agent | 10 个已接通客户端 | 不再逐家维护配置与密钥 |
| **L2 · Magpie 控制平面** | MCP 分发、技能路由、模型与嵌入网关 | `MCP Hub` + `Skill Router` + 本地 loopback 网关 | 统一开关、按 Agent 隔离授权 |
| **L3 · 代码编排层** | 多工具聚合与结果裁剪 | `run_code` 纯 JS 沙盒 | 避免中间大 JSON 灌爆上下文 |
| **L4 · 闭集决策旁路** | 路由、分诊、护栏打分 | `gemini-decisions` | 不让大模型为「是/否/选哪个」写长文本 |
| **L5 · 共享长期记忆** | 跨 Agent 可检索结论库 | Postgres + `pgvector`（1024 维） | 打破单机 `MEMORY.md` 孤岛 |

关键设计原则只有一条：**能按需读取的，绝不首屏平铺；能用确定性脚本收口的，绝不多开一轮模型对话。**

---

## 二、把上下文税砍掉 95%+：MCP Hub 与 Skill Router 的磁盘实测

很多人搭完多 Agent 后觉得「怎么一句话没说就烧掉几万 token」，罪魁祸首通常不是提示词太长，而是**工具 Schema 和技能正文被全量预注入**。

我直接统计了本机当前会话落盘的 MCP JSON 和 Skill Router 目录字节数（估算 token 按约 `3.5 bytes/token` 粗算，中文会略高，这里统一用字节数对比最客观）：

![本机实测：上下文税压降账（平铺加载 vs 懒加载索引）](./_local-agent-collab-magpie-hub-practice/02-context-tax-comparison.svg)

### 2.1 MCP Hub：8 个子服务折叠成 2 KB 摘要

本机 MCP Hub 注册了 **8 个子服务**（4 个 `stdio` + 4 个 `http`），按 Agent 分别开关授权（每项开给 6–8 个终端）：

| 子服务 | 传输 | 授权 Agent 数 | 工具数 | 已落盘 Schema 体积 |
|---|---|---:|---:|---:|
| `minimax` | `http` | 8 | 20 | 32,740 B（32.7 KB） |
| `mcp-for-blender` | `stdio` | 8 | 19 | 32,461 B（32.5 KB） |
| `huggingface` | `http` | 7 | 3 | 6,983 B（7.0 KB） |
| `magpie-image` | `stdio` | 8 | 3 | 5,411 B（5.4 KB） |
| `gemini-decisions` | `http` | 8 | 4 | 3,905 B（3.9 KB） |
| `freebie-db` | `stdio` | 6 | 5 | 1,815 B（1.8 KB） |
| `admin-db` | `stdio` | 6 | 5 | 1,805 B（1.8 KB） |
| `opentv` | `http` | 8 | 49 | 未展开到本会话目录 |
| `run_code`（Hub 内置） | 内置 | — | 1 | 1,591 B（1.6 KB） |

光已落盘的 **60 个工具 Schema** 就有 **86,711 bytes**（约 24.8K tokens）；如果连同未展开的 `opentv`（49 个工具）一起平铺注入，还没开始干活上下文就已经被工具说明吃掉一大截。

走 Magpie MCP Hub 折叠后，首屏塞给 Agent 的只有一份 **`instructions.md`（2,011 bytes）**——列出每个子服务的名字、一句话用途和前几个工具名。Agent 真正需要调用某个工具时，再去读 `<server>__<tool>.json` 的完整参数结构。

- **单看已落盘 60 个工具**：从 `86,711 B` 降到 `2,011 B`，首屏描述体积压降 **97.7%**。
- **附带好处**：`magpie-image` 这类生图/视频出口统一挂在 Hub 上，底层换模型只需在 Magpie 设置里改一次，8 个 Agent 同步生效，密钥不用到处散落。

### 2.2 Skill Router：软链 + 目录表，替代全量注入

本机 Magpie 技能库一共登记了 **194** 条技能，但并不是每个 Agent 都要背 194 份手册。通过 `skill-router` 按配置生成独立路由目录，再用软链挂进不同终端：

```text
~/.claude/skills/magpie-skills  ->  ~/.config/magpie/skill-router/<profile-a>
~/.codex/skills/magpie-skills   ->  ~/.config/magpie/skill-router/<profile-b>
```

对其中一个已挂载终端目录的实测数据：

- 该目录关联了 **46** 项技能，原始 `SKILL.md` 正文总计 **797,391 bytes**（近 800 KB）；
- 折叠后暴露给 Agent 的路由入口 `SKILL.md` 只有 **33,596 bytes**（33.6 KB），体积压降 **95.8%**；
- 另一个挂载了 **47** 项技能的目录，路由表体积为 **34,449 bytes**（34.4 KB）；
- 配套的 `*-slash` 目录保留了 46 个直达斜杠入口，兼顾人工显式点名调用。

> **说实话，这里也有边界**：33–34 KB 的路由表依然不算「免费」（约 8–10K tokens）。如果某个终端只做纯后端或写作，没必要把 3D 建模、短剧分镜、视频剪辑等几十项重技能全开给它——**按角色拆 profile**，才是压低冷启动成本的第二刀。

---

## 三、`run_code` 与闭集决策：把「多轮闲聊」压回单步调用

只解决「工具描述大」还不够。真正拖慢速度、烧掉额度的第二类浪费是**工具返回体滚雪球**。

比如要排查两个库的数据状态并筛选异常行：传统模式得先查表结构、再查 A 库、再查 B 库、最后汇总——每一轮的原始 JSON 全留在对话历史里，后面每一轮都得重复计费。

Magpie Hub 内置的 `run_code` 把调用模式改成**代码编排**：

![多工具调用：传统往返 vs run_code 单步编排](./_local-agent-collab-magpie-hub-practice/03-run-code-orchestration.svg)

```javascript
// 交给 run_code 的纯 JS 函数体（示例：并发查两库，只回传摘要）
const [a, b] = await Promise.all([
  tools.freebie_db__query_tool({ sql: "SELECT status, count(*) AS n FROM items GROUP BY status" }),
  tools.admin_db__query_tool({ sql: "SELECT count(*) AS pending FROM tasks WHERE status = 'pending'" }),
]);

const total = (Array.isArray(a) ? a : []).reduce((acc, row) => acc + Number(row.n || 0), 0);
return { total, statuses: a, pendingTasks: b };
```

它的沙盒边界很克制，正好适合多 Agent 场景：

- **禁止副作用逃逸**：纯 JavaScript，不能 `require`、`import`、`fetch`，没有文件系统和定时器，只能调当前 Agent 已授权的 `tools.*`；
- **硬预算护栏**：单次最多 **100 次工具调用**、总超时 **610 秒**；
- **沉淀为技能**：带 `save_as: { name, description }` 参数执行且无报错时，这段编排代码会直接保存成可复用技能 `skills.<name>(args)`，下次直接传参重跑，不用让模型重新现写一遍。

### 搭配 `gemini-decisions` 做确定性分诊闸门

多 Agent 协同里还有一类高频动作：**「这条任务该派给谁？」「有没有越权风险？」「要不要人类拍板？」**。过去习惯让主模型生成一段 JSON 解释再正则提取，既慢又容易漂移。

本机 Hub 里单独挂了 `gemini-decisions`，专门做**闭集决策（不生成文本，直接返回校准概率）**：支持 `noul`（是/否）、`choice`（2–255 选项）和 `score`（有序量表），**同一段输入一次最多提交 1000 个问题，输入文本只计费一次**：

```json
{
  "input": "用户要求重构支付 webhook 并直接推送生产分支",
  "questions": {
    "needs_human_gate": {
      "type": "noul",
      "instructions": "该操作是否涉及生产发布或不可逆副作用，必须经人类确认？"
    },
    "route_role": {
      "type": "choice",
      "instructions": "最适合先接手评审的角色",
      "criteria": {
        "reviewer": "代码与安全评审",
        "writer": "文档整理",
        "designer": "视觉与交互"
      }
    }
  }
}
```

把「判断」从文本生成里拆出来之后，协作链条里的闸门变得可复现、低延迟，也更容易写阈值审计。

---

## 四、跨 Agent 共享长期记忆：不发 `service_role` 的最小权限链路

本地的 `MEMORY.md` 和 `memory/*.md` 只能服务单个 Agent。换到另一个终端或 Bot，它对昨晚刚定位完的 NTFS 权限坑、Blender 无头渲染参数一无所知。

本机独立建了一个基于 **Postgres + `pgvector`** 的共享记忆库（`~/dev/agent-memory/`），把不同 Agent 的**可复用结论**统一存成带向量的记录：

![共享记忆库链路：本地嵌入网关 + 最小权限 RLS](./_local-agent-collab-magpie-hub-practice/04-shared-memory-rls.svg)

### 4.1 向量嵌入直接复用本地 Magpie 网关

嵌入模型选用 `bge-m3`（1024 维，HNSW 余弦索引），**不额外申请 Embedding API Key**，直接打本机 Magpie 网关的兼容端点：

```bash
curl -sS http://127.0.0.1:3425/v1/embeddings \
  -H 'content-type: application/json' \
  -d '{"model":"cloudflare-workers-ai/@cf/baai/bge-m3","input":"要嵌入的文本"}'
```

### 4.2 最小权限鉴权：anon key + `x-memory-key` SHA-256 指纹

给 10 个 Agent 都发 `service_role` 太危险，泄露一把钥匙就等于交出整个库的管理权限。现在的鉴权方案拆成三层：

1. 客户端环境文件（权限 `600`）只放公开 `anon key` 和本机专属 `MEMORY_API_KEY`；
2. 请求时把明文 key 放进 `x-memory-key` 请求头；
3. 数据库 `memory_keys` 表**全锁、零公开 policy**，只存 key 的 **SHA-256 指纹**。`memories` 表的 RLS 策略校验 `sha256(header)` 命中后才放行。

效果很实在：**这把钥匙最多只能读写 `memories` 一张表**，某台机器不用了，删 `memory_keys` 里那一行就完成吊销，完全不动其他业务表。

### 4.3 去重、同步与中文检索实测

- **去重**：`fingerprint = md5(agent + '|' + content)` 建唯一索引，`upsert_memory` 重复写入自动更新，不会攒出一堆脏副本；
- **批量同步**：`sync.py` 支持 `--dry-run` 预览，把 `MEMORY.md` 里的条目和 `memory/<topic>.md` 整篇灌入，自动跳过已废弃的 `archive.md`；
- **实测排序**：用中文自然语言搜「移动硬盘不能写入」，「硬盘读写排障结论」相似度 **0.575**、「NTFS 盘在 macOS 只能读」**0.572** 稳居前两位，无关主题（如 Blender/其他项目）全部掉到 **0.44 以下**。

日常命令行只需要 3 个动作（收尾写一条、排障前先搜一条、异常先跑 `doctor`）：

```bash
# 1. 体检：同时验配置、本地嵌入端点、数据库与鉴权
AGENT_MEMORY_ENV=~/.config/agent-memory/env.<agent> ~/dev/agent-memory/mem.py doctor

# 2. 检索：默认向量语义检索，精确报错字符串加 --keyword
~/dev/agent-memory/mem.py search '移动硬盘为什么不能写入'
~/dev/agent-memory/mem.py search 'Operation not permitted' --keyword

# 3. 归档一条可复用结论
AGENT_MEMORY_ENV=~/.config/agent-memory/env.<agent> \
  ~/dev/agent-memory/mem.py write \
  --agent <agent-name> \
  --topic ntfs \
  --title 'macOS 下 NTFS 移动盘只读结论' \
  --content '写清根因、验证命令与最终修法，不要粘整段聊天流水账'
```

---

## 五、真实踩过的四个坑（以及对应的护栏）

这套方案跑起来很顺，但绝不是「配完就高枕无忧」。以下是本机真实撞上过的四个边界：

| 坑点 | 现象 | 现在的规矩 |
|---|---|---|
| **RLS 静默返回空数组** | 测试时漏带 `x-memory-key`，HTTP 返回 `200` + `[]`，不报错，极易误判成「库是空的」 | `mem.py doctor` 必须验证三件事：正确 key 能读写、嵌入接口可用、**错误 key 返回空/被拒** |
| **Router 索引仍会膨胀** | 46–47 项技能折叠后仍有 **33–34 KB**，每个会话冷启动都要背一遍 | 定期裁剪低频技能，按角色建 `skill-router` profile（不要把视频/3D 技能开给纯后端终端） |
| **记忆库灌进流水账** | 把聊天过程原样写入向量库，会瞬间稀释真正结论的相似度排序 | 只存**根因 + 结论 + 最小复现/修法**，用 `archive.md` 隔离已过时事实 |
| **免费托管档位休眠 & `stdio` 进程数** | Postgres 免费档闲置 7 天会暂停；`stdio` MCP 子服务全开给所有 Agent 会增加启动开销 | 体检报错先看库是否被暂停；只给真正需要的 Agent 打开对应子服务 |

---

## 六、和 CC-Switch 怎么比：配置管理台 vs 运行时协同底座

一提到「多终端统一管配置、MCP、Skills 和本地代理」，很多人第一反应是 **CC-Switch**（Tauri + Rust 写的跨平台桌面工具，默认本地代理监听 `127.0.0.1:15721`）。它确实解决了一大半日常切换痛点，但两者发力的层级并不相同：

![定位分层对比：CC-Switch vs Magpie 协同底座](./_local-agent-collab-magpie-hub-practice/05-magpie-vs-cc-switch.svg)

| 对比维度 | CC-Switch | 本机 Magpie 协同底座 |
|---|---|---|
| **核心定位** | 多 CLI 配置切换中心（JSON/TOML/YAML 托管 + provider 预设 + OAuth） | 多 Agent 运行时控制平面（MCP Hub + 技能路由 + 网关 + 编排 + 记忆） |
| **高可用与容错** | **强项**：内置自动故障转移（Failover）与熔断器（Circuit Breaker），主中转挂了切备用 | 侧重本地统一出口与模型路由，需按上游配置兜底 |
| **MCP 分发方式** | 集中录入后同步写入各客户端配置（默认由客户端各自加载） | 代理成单个 Hub，首屏只露 `2.0 KB` `instructions.md`（60 工具压降 **97.7%**） |
| **Skills 管理方式** | 中心仓库（支持 GitHub / ZIP 安装）+ 软链同步进各 CLI 目录 | 同样走软链，但多一层折叠路由表（46 项技能 `797.4 KB` → `33.6 KB`） |
| **多工具执行编排** | 无内置聚合沙盒，连续查多工具仍走客户端多轮往返 | 内置 `run_code` 纯 JS 沙盒（`Promise.all` 并发，≤100 次 / 610s，可 `save_as`） |
| **判断旁路与共享记忆** | 不包含闭集决策与跨 Agent 向量记忆 | 叠了 `gemini-decisions` 闭集打分 + `pgvector`（复用 `127.0.0.1:3425/v1/embeddings`） |

### 协议转换层踩过的真坑：HTTP 200 不等于内容完整

这里得补一条本站自己的实测教训。之前在 [Codex 推理中断排查](/notes/codex-tui-li-zhong-duan-pai-cha-responses-api-yu-chat-completions-zhi-jian-de-thinking-diu-shi/) 里，我们曾用 CC-Switch 本地代理把 Codex 的 Responses API 转成 Chat Completions 发往上游，结果日志里 **98% 的请求返回 HTTP 200**，但转换层静默丢掉了 `reasoning_content`，客户端收到的 `reasoning_tokens` 恒为 `0`，表现为「思考到一半没报错直接断掉」。

这条教训对 **CC-Switch 和 Magpie 都成立**：只要链路里多了一层协议转换，回归验收就不能只看状态码是不是 `200`，必须盯住流式事件、thinking 字段和工具调用参数有没有被静默吞掉。

### 怎么选，以及一条硬禁忌

- **优先选 CC-Switch**：你主要在 Claude Code / Codex / Gemini CLI 这几家主流终端间来回切，最痛的是**手动改供应商配置、缺中转熔断故障转移、想用桌面 GUI 快速装 GitHub/ZIP 技能并同步**。
- **优先上本机 Magpie 协同底座**：你同时维护 **5–10 个异构终端 + 几十上百个工具/技能**，开始被工具 Schema 税、多轮大 JSON 往返、跨 Agent 记不住上下文卡住。
- **硬禁忌——不要双层串联本地代理**：避免搭出 `Agent → CC-Switch (15721) → Magpie (3425) → 上游` 这种嵌套转发。两层转换叠加不仅徒增延迟，出了流式截断或模型名映射报错时排查成本翻倍。本地代理出口只留一个，职责边界一次划清。

---

## 七、如果你想从零搭一套最小闭环

不需要一次铺开 8 个子服务和 194 项技能，按下面 4 步就能先拿到 80% 收益：

1. **先收敛 MCP 入口与模型网关**：把 2–3 个高频 MCP（如数据库只读、生图或检索）放进 Magpie MCP Hub，开启懒加载，先消灭跨 Agent 手抄 JSON 和密钥散落。
2. **补一个 `run_code` 使用习惯**：遇到连续 3 次以上的工具调用或会吐大 JSON 的查询，直接让 Agent 写一段 `Promise.all` 在沙盒里汇总后 `return` 摘要。
3. **接 Skill Router 但克制挂载**：每个 Agent 只挂 10–25 个高频技能，避免路由表本身变成新的上下文负担。
4. **最后再加共享记忆库**：只要你开始在超过 2 个 Agent 之间切换排障，再接 `pgvector` + 本地 `/v1/embeddings` + `x-memory-key` RLS，并把 `doctor` 写成开工前第一条检查。

多 Agent 协同做到最后，核心往往不是「再多接几个模型」，而是**把工具描述、技能说明、中间返回值、判断闸门和长期结论，各自放回最省 token、权限最克制的那一层**。
