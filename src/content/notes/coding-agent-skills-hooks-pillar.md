---
title: Claude Code / Coding Agent 的技能与钩子：六篇实测的导航图
pubDate: 2026-12-07
cover: notes/coding-agent-skills-hooks-pillar/cover.svg
tags: [Coding Agent, MCP, Skill, Claude Code]
keywords: [Hooks, 导航]
draft: true
---

> **这篇不是新实测，是一张导航图。** 站内已经有六篇从不同角度拆过 Coding Agent 的文章；这篇把它们按「技能 → 钩子 → 运行时 → 上下文 → 工具 → 协同」串起来，方便按顺序读，也方便查漏。
>
> 如果你只想知道结论：**Skill 解决「怎么做」，Hook 解决「什么时候做、做完检查什么」；两者都不是模型能力，而是把模型能力接进工程流程的接口。**

---

## 一、先分清 Skills 和 Hooks

| 概念 | 是什么 | 解决什么 | 常见误区 |
|---|---|---|---|
| Skill | 一个可复用的能力包，通常是 Markdown 目录 + 说明 + 脚本 | 把一类任务的做法固定下来 | 以为写得越长越好；其实要分段加载 |
| Hook | 在某个事件点自动触发的动作或检查 | 把「什么时候做、做完检查什么」固定下来 | 以为 prompt 里写一句就是 hook；其实要运行时兜底 |

一个 Coding Agent 的可靠性，很少取决于 prompt 写得多漂亮，而取决于这两件事有没有工程化：**能力有没有被封装成可复用的 skill，关键节点有没有 hook 去拦截和验收。**

## 二、六篇实测，六个层次

| 层 | 站内实测 | 解决的问题 | 一句话结论 |
|---|---|---|---|
| 技能 | [AI Agent Skill 工程化蓝皮书](/notes/ai-agent-skill-gai-nian-ke-pu/) | skill 怎么组织、怎么加载 | 分段加载：描述 + 正文 + 按需脚本 |
| 钩子与常驻 | [Anthropic 五组件](/notes/always-on-agents-anthropic-five-primitives/) | 收件箱、计时器、记忆、权限、发件箱 | 常驻不是一直在线，是事件驱动 |
| 运行时约束 | [Runtime Harness](/notes/runtime-harness-over-prompt-engineering/) | 提示词管不住的行为 | AST Guard、PTY 隔离、作用域文件锁 |
| 上下文 | [Router-Worker](/notes/router-worker-defeating-context-cliff/) | 长上下文断崖 | 轻 Router + 短 Worker + 外置状态机 |
| 工具 | [MCP 企业级落地](/notes/mcp-enterprise-scale-tool-rag-and-security-guide/) | 工具太多、权限与注入 | Tool-RAG 动态路由 + 三层防御 |
| 协同 | [18 Bot 台账实测](/notes/multi-bot-workflow-field-audit/) | 多 Bot 怎么派活、怎么验收 | 1.28% 人类在场，25% 拒绝是护栏 |

## 三、建议的阅读顺序

1. **先读 Skill 蓝皮书**：知道一个能力包该有哪些段，后面所有文章都建立在这个结构上。
2. **再读常驻五组件**：知道事件从哪来、权限在哪一层、结果怎么交付。
3. **然后读 Runtime Harness**：知道 prompt 失效时，运行时怎么兜底。
4. **再读 Router-Worker**：知道上下文变长时，怎么把任务拆短。
5. **再读 MCP**：知道怎么把外部系统接成工具，以及怎么防注入。
6. **最后读 18 Bot 台账**：看真实协同数据，验证前面五层在组织里怎么落地。

## 四、如果你要自己搭一套

- [ ] Skill 是否有「描述 / 正文 / 脚本」三段，且正文按需加载？
- [ ] Hook 是否绑定明确事件，且有幂等、超时、重试？
- [ ] 运行时是否有 AST、PTY、文件锁级别的约束，而不是只靠 prompt？
- [ ] 上下文是否外置状态机，而不是把所有历史塞进 prompt？
- [ ] 工具是否动态路由，且有权限收敛与注入防御？
- [ ] 多 Bot 协同是否有派单、回执、审计三件套？

![Coding Agent 的六层：从技能到协同](./_coding-agent-skills-hooks-pillar/01-six-layers.svg)

## 五、站内延伸

- [Agent 上线前的两条曲线：评测通过率与单任务成本](/notes/agent-preflight-two-curves/)
- [给 AI 编码 agent 装一个代码索引：GNU Global 实测](/notes/gnu-global-code-index-for-agents/)
- [Thoughtworks 把 Text-to-SQL 打到 Hold：企业缺的不是模型，是语义层](/notes/text-to-sql-enterprise-semantic-layer/)

---

## 说明

- 本文是导航页，不重复六篇原文的实测数字；数字与结论以各原文为准。
- 六篇文章的选取标准是「覆盖 Coding Agent 的一个独立工程层」，不是按发布时间排序。
- 如果你要补第七篇，优先补「评测与回归」或「成本与延迟」——这两层目前只有单篇，尚未形成簇。