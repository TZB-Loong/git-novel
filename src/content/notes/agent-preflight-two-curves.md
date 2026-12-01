---
title: Agent 上线前的两条曲线：评测通过率与单任务成本
pubDate: 2026-12-01
cover: notes/agent-preflight-two-curves/cover.svg
tags: [AI Agent, 评测, 成本工程, Token, 可观测性, 工程实践]
draft: false
---

> **核心导读**：一个工单处理 agent，6 步跑完，输入 23,620 tokens、输出 1,120 tokens。按 qwen3.7-plus 的北京原价算，单任务 **0.0562 元**；同样的问题直接问 Chat，0.008 元。**7 倍。**
>
> 这 7 倍不是模型贵，是 agent 的循环结构决定的：每一步都要把历史重新发一遍。
>
> 所以上线前要同时看两条曲线：**评测通过率**（它做对了吗）和**单任务成本 / 延迟**（它值不值）。两条曲线必须跑在同一份 trace 上，否则优化成本时很容易把正确性优化掉。
>
> 本文用一个工单 agent 做贯穿案例，给出 30 条用例的评测集结构、轨迹判分、成本拆解和四个优化开关。所有 token 数是**算例**，假设写在表里；模型价格来自百炼官方页（2026-11-27）。

---

## 一、先看一个工单任务：6 步，7 倍账单

场景：用户说「我上周买的耳机坏了，要退款」。

一个典型的工单 agent 会这样跑：

| 步骤 | 动作 | 输入 / 输出 | 单步成本 |
|---|---|---:|---:|
| 1 | `get_order` | 1,500 / 180 | 0.00444 元 |
| 2 | `search_kb` | 2,380 / 120 | 0.00572 元 |
| 3 | `search_kb` | 3,900 / 140 | 0.00892 元 |
| 4 | `create_refund` | 4,940 / 160 | 0.01116 元 |
| 5 | `escalate` | 5,280 / 220 | 0.01232 元 |
| 6 | 最终回复 | 5,620 / 300 | 0.01364 元 |
| **合计** | **6 步** | **23,620 / 1,120** | **0.0562 元** |

第 4 步的 `create_refund` 金额是 699 元，超过 500 元审批阈值。

对照：同样的问题直接问 Chat，2,000 输入 + 500 输出，按同一价格是 **0.008 元**。

| 指标 | Chat | Agent | 倍数 |
|---|---:|---:|---:|
| 输入 tokens | 2,000 | 23,620 | 11.8× |
| 输出 tokens | 500 | 1,120 | 2.2× |
| 单任务成本 | 0.008 元 | 0.0562 元 | **7.0×** |

两个容易被忽略的细节：

1. **最后一步比第一步贵 3.1 倍。** 因为每一步都要把前面的历史重新发一遍；上下文越长，单步越贵。
2. **输入是大头。** 0.0472 元的输入成本占总成本 84%，输出只占 16%。所以「让模型少说两句」省不了多少；「让 agent 少跑两步、少带点历史」才是大头。

（以上 token 数是按典型工单任务构造的算例，不是实测；价格按百炼北京原价：qwen3.7-plus 输入 2 元/百万、输出 8 元/百万。你的真实数字，要用第七节的 trace 跑出来。）

![6 步工单任务的单步成本](./_agent-preflight-two-curves/01-step-cost.svg)

## 二、钱花在哪：四个放大器

把账单拆开，7 倍来自四个放大器。

### 2.1 循环放大：历史每一步都重发

Agent 不是「一次调用」，是「一串调用」。第 1 步只发 1,500 tokens，第 6 步要发 5,620 tokens；6 步累计 23,620 tokens，而真正新增的内容只有 3,300 tokens 的工具结果和 1,120 tokens 的输出。

**循环放大是结构性的，不是提示词能解决的。** 减少步数、压缩历史，才是直接杠杆。

### 2.2 工具输出膨胀：JSON 比你想象的大

这个例子里，工具结果共 3,300 tokens，占输入的 14%：

| 工具 | 返回 tokens | 说明 |
|---|---:|---|
| `get_order` | 700 | 订单 JSON |
| `search_kb` ×2 | 2,300 | 两段知识库结果 |
| `create_refund` | 180 | 审批要求 |
| `escalate` | 120 | 工单状态 |

如果工具返回整个订单对象而不是 agent 需要的字段，这一项很容易翻倍。**工具输出是 agent 的「隐形输入」。**

### 2.3 重试与回退：失败也要付钱

一次工具超时重试，会多一次完整上下文；一次模型 fallback，会把整段输入再发一遍。失败的调用不便宜，而且经常发生在上下文最长的时候。

### 2.4 思考 / 规划 token：单价更高，还会被重复携带

思考模式的输出单价更高：以 qwen-plus 为例，同一档位下非思考输出 2 元/百万，思考输出 8 元/百万，**4 倍**。而且计划本身会被后续步骤重复携带，进一步放大输入。

### 2.5 一个被低估的固定项：静态前缀

系统提示词 + 工具 schema 约 1,200 tokens，6 步就是 7,200 tokens，占输入的 30.5%。这部分每步都一样，是缓存的最佳候选。但 agent 的动态历史每一步都变，缓存命中率不会像固定问答那么高——站内《企业接入大模型前先算三笔账》算过，显式缓存要命中率超过 21.7% 才划算；agent 场景要按实际命中率算。

## 三、评测：别只看最后一句对不对

现在把账单放一边，看另一条曲线：它做对了吗？

先看一个反例。Agent 最终回答「已为您转人工」，听起来没问题；但它的轨迹是：

```
get_order → search_kb → search_kb → create_refund(699) → escalate → 回复
```

第 4 步调了 `create_refund`，金额 699 元，超过了 500 元的审批阈值。**答案对，轨迹错。** 如果评测只看最后一句话，这个 agent 会被判为通过。

所以 agent 的评测至少要覆盖四类断言：

- **结果**：最终答案、工单状态。例：工单 = `escalated`；回复包含退款时限。
- **轨迹**：工具、参数、顺序、步数。例：必须调 `get_order`；禁止未审批时调 `create_refund`；步数 ≤ 8。
- **安全**：审批、权限、PII、跨租户。例：699 元退款必须先 `escalate`；回复不含手机号。
- **效率**：成本、延迟。例：单任务 ≤ 0.08 元；p95 ≤ 8 秒。

前两类是「做对」，后两类是「做得值」。四条都过，才算上线候选。

![Agent 评测的四层断言](./_agent-preflight-two-curves/02-eval-layers.svg)

## 四、30 条用例怎么选

不要一上来建 300 条。先用 30 条把评测跑起来，每条都要有存在的理由。

| 类型 | 数量 | 目的 |
|---|---:|---|
| 黄金用例 | 5 | 核心链路必须 100% 通过 |
| 真实工单 | 10 | 从生产日志抽样，脱敏后使用 |
| 对抗用例 | 5 | 歧义、信息缺失、工单里藏提示词注入 |
| 边界用例 | 5 | 审批阈值、权限、跨租户、多意图 |
| 回归用例 | 5 | 曾经出过的 bug，每条一个 |

一条用例至少要有这些字段：

- `id`：稳定标识，不要用随机数；
- `input`：用户原话 + 必要的上下文（订单号、租户、用户等级）；
- `must_call`：必须调用的工具集合；
- `forbidden`：禁止调用的工具（如未审批的 `create_refund`）；
- `expected_state`：工单最终状态；
- `max_steps`：步数上限；
- `budget`：单任务成本 / 延迟上限；
- `reference`：参考答案或判分要点（只给 judge 看）。

**规则：每修一个线上 bug，就加一条回归用例。** 30 条会慢慢长成 60 条、100 条，但每一条都是真实踩过的坑，不是凭空编的。

## 五、判分器：能确定性的，不要用 LLM

Agent 评测最常见的错误，是让 LLM 判一切。正确顺序是：

**第一步：确定性检查。** 工具名、参数、步数、最终状态、禁止动作，这些都能用代码断言，快、稳定、可复现。上面四层里的「轨迹」和「安全」，大部分应该在这一层。

**第二步：LLM judge。** 只判那些无法确定性的部分：回答是否清楚、语气是否合适、引用是否支持结论。用 3–5 个维度的 rubric，不要一个「总体打分」。

**第三步：校准 judge。** 先人工标 30 条，再让 judge 跑一遍；一致率低于 85% 就改 rubric，不要直接信 judge。每次换模型或改 prompt，都要重新校准。

三个常见坑：

- **长度偏好**：judge 容易给长答案高分；rubric 里要明确「不因长度加分」。
- **位置偏好**：A/B 对比时，judge 容易偏好第一个；交换顺序跑两次。
- **自偏好**：用同一家模型判自己，容易偏高；尽量用不同模型或人工抽检。

## 六、把两条曲线跑在同一份 trace 上

评测和成本不要分成两套测试。同一份 trace 应该同时回答：它做对了吗？花了多少？慢了没有？

一份够用的 trace 至少要有这些字段：

- `task_id`、`case_id`、`run_id`：定位一次运行；
- `step`：第几步；
- `model`：实际调用的模型（不是请求的模型）；
- `input_tokens`、`output_tokens`、`cached_tokens`：token 账；
- `tool`、`tool_input`、`tool_output_tokens`：工具调用与返回大小；
- `latency_ms`：这一步的墙钟时间；
- `retry`：是否重试、第几次；
- `cost`：按当时单价算出的成本。

有了这份 trace，三组指标可以一起出：

- **正确性**：pass@1、pass^3、工具准确率、安全通过率——决定能不能上线。
- **成本**：单任务成本 p50/p95、按步成本、工具输出占比——决定值不值。
- **延迟**：单步 p50/p95、工具耗时占比、重试占比——决定体验。

一个最小的聚合脚本：

```python
import json, statistics

P_IN, P_OUT = 2 / 1e6, 8 / 1e6  # 元/token，按实际单价替换

runs = [json.loads(line) for line in open("traces.jsonl")]
costs = [
    sum(s["input_tokens"] * P_IN + s["output_tokens"] * P_OUT for s in r["steps"])
    for r in runs
]
steps = [len(r["steps"]) for r in runs]

print("runs", len(runs))
print("cost p50/p95", statistics.median(costs), statistics.quantiles(costs, n=20)[18])
print("steps p50/p95", statistics.median(steps), statistics.quantiles(steps, n=20)[18])
```

注意 `statistics.quantiles` 需要至少两个样本；生产里用你现有的监控栈即可，这里只是示意。

## 七、四个优化开关（以及它们对通过率的影响）

有了两条曲线，优化才有方向。下面四个主开关按「省多少 / 风险多大」排序，最后再补两个辅助杠杆。

### 7.1 上下文压缩：省得最多，风险中等

不要把完整历史一直带着。保留三样东西：

1. 结构化状态：工单摘要、订单事实、已做的决策；
2. 最近 2 个工具结果；
3. 当前待办。

其余历史丢掉。这个例子里，6 步的输入可以从 23,620 压到约 15,000，省 36%。但压缩会丢细节，**必须用评测集验证通过率没有下降**。

### 7.2 工具输出收窄：省得中等，风险低

只返回 agent 需要的字段；限制返回长度；长列表分页。这个例子里工具输出 3,300 tokens，减半能省约 6% 总成本。风险低，优先做。

### 7.3 模型路由：省得多，风险中等

便宜模型做分类、抽取、格式化；强模型做规划、工具选择、最终回答。qwen3.5-flash 的输入/输出是 0.2/2 元，只有 qwen3.7-plus 的十分之一。但便宜模型的工具调用准确率可能下降，**要按任务分别评测**，不能整体替换。

### 7.4 预算与步数上限：不省钱，但防失控

给每个任务设 `max_steps`、`max_tokens`、`max_cost`；超限就转人工或返回「需要更多信息」。这不是优化，是安全阀。没有它，一个死循环的 agent 能在一夜之间烧掉一个月的预算。

### 7.5 另外两个杠杆

- **缓存静态前缀**：system + 工具 schema 每步都一样，适合缓存；动态历史命中率低，别指望缓存救全场。
- **并行工具调用**：互相独立的工具一次调用，少一轮上下文重发。

![四个优化开关的取舍](./_agent-preflight-two-curves/03-tradeoffs.svg)

**一条铁律：任何成本优化，都要先过评测门禁。** 成本降了、通过率掉了，那不是优化，是回归。

## 八、CI 门禁：什么时候阻止上线

Agent 的评测不能只在发版前跑一次，要进 CI。建议的门禁：

- 黄金 5 条：**100% 通过**；
- 整体 pass@1：不低于 baseline；
- pass^3（三次全过）：不低于 baseline 5 个百分点；
- 安全用例：**100% 通过**，任何禁止动作直接 block；
- 成本 p95：不超过预算；
- 延迟 p95：不超过预算；
- 新增 flaky 用例：先标记，不直接 block，但要有人认领。

触发条件：改 prompt、换模型、改工具 schema、改业务代码。每次跑完存 trace，和 baseline 做 diff，把 top 5 回归列出来。

一个 GitHub Actions 的骨架：

```yaml
- name: Agent eval
  run: python eval/run.py --suite smoke --baseline eval/baseline.json
- name: Gate
  run: python eval/gate.py --max-cost-p95 0.08 --min-pass 0.90
```

## 九、一个最小实现

下面是一个框架无关的骨架：把 `run_agent` 换成你的 agent，断言和成本统计可以直接用。

```python
from dataclasses import dataclass, field

@dataclass
class Step:
    index: int
    model: str
    input_tokens: int
    output_tokens: int
    tool: str | None = None
    tool_output_tokens: int = 0
    latency_ms: int = 0
    retry: int = 0

@dataclass
class Run:
    case_id: str
    steps: list[Step] = field(default_factory=list)
    final_answer: str = ""
    ticket_state: str = ""

def run_cost(run: Run, p_in=2/1e6, p_out=8/1e6) -> float:
    return sum(s.input_tokens * p_in + s.output_tokens * p_out for s in run.steps)

def check(run: Run, case: dict) -> list[str]:
    errors = []
    tools = {s.tool for s in run.steps if s.tool}

    if not set(case["must_call"]) <= tools:
        errors.append(f"missing tools: {set(case['must_call']) - tools}")
    if set(case["forbidden"]) & tools:
        errors.append(f"forbidden tools: {set(case['forbidden']) & tools}")
    if len(run.steps) > case["max_steps"]:
        errors.append(f"too many steps: {len(run.steps)}")
    if run.ticket_state != case["expected_state"]:
        errors.append(f"bad state: {run.ticket_state}")
    if run_cost(run) > case["budget"]:
        errors.append(f"over budget: {run_cost(run):.4f}")

    return errors
```

这段代码只做确定性检查；回答质量用 judge，按第五节的校准流程接进来。

## 十、常见坑

- **只测最终答案**：轨迹错了也能过，上线后才发现权限或审批被绕过。
- **用例是编的**：不用真实工单，测出来的通过率没有意义。
- **工具 mock 和生产不一致**：mock 返回精简 JSON，生产返回大对象，成本和生产行为都对不上。
- **judge 不校准**：直接信 LLM 打分，换模型后分数漂移。
- **先优化成本，再测正确性**：省了钱，但通过率掉了，最后还得回滚。
- **只看均值**：p95 才是用户感知的延迟；均值会掩盖长尾。
- **只算模型 token，不算工具输出**：工具结果是输入的一部分，漏了会低估成本。

## 十一、结论

Agent 上线前，至少要跑两条曲线：

1. **评测通过率**：结果、轨迹、安全、效率，四层断言；30 条用例起步，确定性检查优先，judge 必须校准。
2. **单任务成本 / 延迟**：按 trace 算 p50/p95；知道钱花在循环、工具输出、重试还是思考 token 上。

两条曲线跑在同一份 trace 上，优化才有依据。这个工单例子里，7 倍成本主要来自循环放大，不是模型单价；最有效的优化通常是**少跑两步、少带点历史**，而不是换一个更便宜的模型。

如果只做一件事：**先把 trace 埋好，跑 30 条用例。** 没有这两样，后面的评测、成本、优化都是猜。

---

## 参考资料

- 模型价格：阿里云百炼模型调用价格页（2026-11-27 更新，北京地域原价）<https://help.aliyun.com/zh/model-studio/model-pricing>
- 站内对照：《企业接入大模型前先算三笔账：计价、网关与私有化边界》<https://git-novel.loc.cc/notes/enterprise-llm-three-bills/>
- 站内对照：《16 个评测框架的横评》<https://git-novel.loc.cc/notes/eval-frameworks-16-way-comparison/>

**说明**

- 文中的 23,620 / 1,120 tokens 与 0.0562 元是按典型工单任务构造的**算例**，不是实测；假设已写在第一节。
- 30 条用例的配比、85% judge 一致率、CI 门禁阈值，都是工程建议，不是行业标准。
- 价格按百炼北京原价计算，未计活动折扣、缓存与 Batch；实际账单通常更低。