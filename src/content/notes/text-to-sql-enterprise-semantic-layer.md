---
title: Thoughtworks 把 Text-to-SQL 打到 Hold：企业缺的不是模型，是语义层
pubDate: 2026-12-01
cover: notes/text-to-sql-enterprise-semantic-layer/cover.svg
tags: [评测, 数据分析]
keywords: [Text-to-SQL, 语义层, AI 应用, 企业落地]
draft: false
---

> **核心导读**：Thoughtworks 技术雷达（2025-11）把 Text to SQL 放进 **Hold**，理由写得很直接：可靠性经常低于预期；模型因为 schema 和领域理解有限而频繁幻觉；所有生成的查询都需要人工复核。
>
> 但 VLDB 2026 的一项企业消融实验给出了另一半答案：**schema 注解在几乎所有检索设置下都是最强的单项增益**；few-shot 与注解互补；validation 主要减少执行失败，并不会显著提高语义正确率。
>
> 所以问题不是「要不要用 Text-to-SQL」，而是「你有没有一套能让模型正确理解业务的语义层」。本文用一个零售 schema 做贯穿，给出语义层、检索、SQL guard、执行准确率和人工复核的完整做法。

---

## 一、Hold 的三条理由，值得逐条读

Thoughtworks 技术雷达的 Text to SQL 条目，2025-11 的环是 **Hold**（页面标注 not on the current edition，最后更新 2025-11）。原文三条：

- `its reliability often falls short of expectations` —— 不能把「SQL 跑通」当成「答案正确」，要有评测。
- `LLMs frequently hallucinate due to limited schema or domain understanding` —— 幻觉的根因是 schema / 领域知识不足，不是模型不聪明。
- `human review is required for all generated queries` —— 高风险查询必须有人复核，不是全自动。

雷达还写了一句更直白的：`We've moved this blip to Hold to discourage its use in unsupervised workflows.` 注意关键词是 **unsupervised**——Hold 不是「禁用」，是「不要在无人监督的工作流里用」。

这个条目 2024-04 还是 Trial，2025-11 降到 Hold。这不是模型退步，而是企业落地暴露了同一个问题：**模型会写 SQL，但不一定理解你的业务口径。**

## 二、一个问题的五种歧义

看一个很普通的问题：

> 上个月华东的销售额是多少？

把它拆开，至少有五个维度需要定义：

| 维度 | 可能的定义 | 选错的后果 |
|---|---|---|
| 时间 | 自然月 / 财月 / UTC / 北京时间 | 跨月订单漏算或多算 |
| 区域 | 大区 / 省份 / 门店归属 | 华东口径不一致 |
| 销售额 | 含税 / 不含税 / 扣退款 / 扣优惠 | 虚高或偏低 |
| 订单状态 | 支付 / 完成 / 含取消 | 把退款订单算进 GMV |
| 币种 | CNY / USD / 汇率日 | 跨境订单错算 |

模型很可能写出这样一条 SQL：

```sql
SELECT SUM(amount)
FROM orders
WHERE region = '华东'
  AND created_at >= '2026-11-01'
  AND created_at < '2026-12-01';
```

语法正确、能跑、有结果。但它可能：把退款订单算进去了、金额是含税的、时间按 UTC 截断、区域用的是省份而不是大区。

**Text-to-SQL 的失败，多数不是 SQL 语法错误，而是语义契约错误。** 模型写了一条合法的 SQL，回答的却是另一个问题。

![一个问题的五种歧义](./_text-to-sql-enterprise-semantic-layer/01-ambiguity.svg)

## 三、VLDB 2026 的消融实验：什么真的有用

VLDB 2026 Workshop 有一篇《Prompting Strategies for Enterprise Text-to-SQL: An Ablation Study》，用 Intel 遥测数据的真实企业场景做消融。它先描述了企业 schema 的常态：

> Enterprise databases often contain hundreds or thousands of tables, extensive metadata, noisy naming conventions, and specialized domain terminology.

在这样的环境里，把完整 schema 塞进 prompt 会超出上下文，还会引入推理噪声。论文对比了四类手段，结论很集中：

- **Schema 注解**：几乎在所有检索设置下都是**最强单项增益**；但如果注解本身写错，模型会错得更自信。
- **Few-shot 示例**：与注解**互补**，单用效果有限；不能替代指标定义。
- **Validation**：主要**减少执行失败**，提高鲁棒性；不会显著提高语义正确率。
- **检索**：决定 prompt 里放什么；检索差，prompt 再好也没用；不能补业务口径。

论文还强调，企业场景不能只看执行准确率，还要看延迟、token 消耗和推理成本。

**一个必须说明的边界**：这是一个企业案例（Intel 遥测，GPT-4.1）的消融结果，不是通用基准；结论是方向性的，不是「注解一定提升 X%」。

但它和 Thoughtworks 的 Hold 拼在一起，指向同一个判断：**把预算从「换更强的模型」挪到「写清楚表和指标」，回报更高。**

## 四、语义层：四张表

语义层不是一份文档，而是一份**人和模型都能读的契约**。最少要有四张表：

- **表目录**：表名、粒度、负责人、更新时间。例：`orders` 一行一个订单。
- **字段字典**：字段、类型、含义、枚举、同义词、PII。例：`status` 取 paid / completed / refunded / cancelled。
- **指标层**：指标名、公式、过滤、维度、时间粒度。例：GMV = 已支付订单金额，含税，不扣退款。
- **关系与同义词**：join key、基数、业务术语。例：华东 = 上海 / 江苏 / 浙江 / 安徽 / 福建 / 江西 / 山东。

一个可以落地的 YAML 片段：

```yaml
tables:
  orders:
    grain: 一行一个订单
    columns:
      amount:
        type: decimal
        description: 订单金额，含税，未扣退款
      status:
        type: enum
        values: [paid, completed, refunded, cancelled]
metrics:
  gmv:
    description: 已支付订单金额，含税，不扣退款
    formula: SUM(orders.amount)
    filters: status IN ('paid', 'completed')
    time_grain: day
```

三点经验：

1. **指标层是最值钱的一层。** 表名和字段名模型能猜，业务口径猜不出来；GMV 含不含退款、销售额含不含税，必须写死。
2. **同义词要进语义层。** 「华东」「大区」「区域」在业务嘴里是一个词，在数据库里可能是三张表。
3. **语义层要版本化。** 指标定义改了，评测集和 prompt 都要跟着改；没有版本的语义层，等于没有。

![语义层的四张表](./_text-to-sql-enterprise-semantic-layer/02-semantic-layer.svg)

## 五、检索：只给模型 3–5 张表

企业 schema 动辄几百上千张表，不可能全塞。做法是两段：

1. **表检索**：按问题找 3–5 张相关表；
2. **列裁剪**：只保留需要的字段、枚举、join key 和指标定义。

一个最小的关键词 + 别名检索（生产里换成 embedding + 关键词混合）：

```python
def retrieve_tables(question, catalog, top_k=5):
    terms = set(question.lower().split())
    scored = []
    for table in catalog:
        score = len(terms & set(table["aliases"]))
        if score:
            scored.append((score, table["name"]))
    return [name for _, name in sorted(scored, reverse=True)[:top_k]]
```

注意：检索索引里不能只有表名。**业务同义词、指标名、字段中文名都要进索引**，否则「销售额」永远匹配不到 `gmv`。

VLDB 的结论也支持这一点：检索质量强烈影响 prompt 效果。检索错了，后面 prompt 写得再漂亮也没用。

## 六、生成与校验：SQL guard

生成之后，先过 guard，再执行。

**权限与安全**：

- 只读数据库账号；
- 表白名单、字段白名单；
- 禁止 DDL / DML（insert / update / delete / drop / alter / create / truncate）；
- 强制 `LIMIT`、语句超时；
- 行级权限与 PII 脱敏。

一个最小的 guard：

```python
FORBIDDEN = ("insert", "update", "delete", "drop", "alter", "create", "truncate")

def guard(sql: str) -> str:
    lowered = sql.lower()
    if any(word in lowered for word in FORBIDDEN):
        raise ValueError("only read-only queries are allowed")
    if "limit" not in lowered:
        sql = sql.rstrip(";") + " LIMIT 1000"
    return sql
```

**校验循环**：语法检查 → `EXPLAIN` → 带 `LIMIT` 执行 → 结果 sanity check（行数、空值、量级）→ 失败重试。

这里有一个关键认知，来自 VLDB 的消融：**validation 主要减少执行失败，不会显著提高语义正确率。** SQL 跑通，只说明它没报错；答得对不对，要靠语义层和评测。

高风险查询（退款、财务、对外报表）必须加人工复核。Thoughtworks 的原话是「all generated queries」，企业里可以按风险分级，但高风险那一档不能省。

## 七、验收：执行准确率，不是 SQL 字符串

百度云的落地指南给了一个很实用的验收口径：

> 将生成 SQL 与标准 SQL 分别执行，比较结果集是否一致；只要答案正确，写法不同也可通过。

这就是**执行准确率**（execution accuracy）：不比 SQL 字符串，比结果集。

企业自己的问答集，30–50 条起步，建议覆盖：

- 10 条单表聚合（SUM / COUNT / AVG）；
- 10 条多表 join（订单 + 退款 + 区域）；
- 10 条时间/环比/占比/Top-N；
- 10 条歧义、缺失、应拒答；
- 5 条权限边界（不同区域、不同租户）。

错题要归因，不然不知道怎么修：

- **Schema linking**：选错表 / 字段 —— 修表目录、字段字典。
- **指标歧义**：GMV 含不含退款 —— 修指标层。
- **Join 错误**：一对多导致重复求和 —— 修关系与基数。
- **时间粒度**：按日 vs 按月 —— 修指标时间粒度。
- **过滤条件**：漏掉取消订单 —— 修指标过滤。
- **聚合错误**：对比率做 SUM —— 修指标公式。
- **语法 / 执行**：方言不兼容 —— 修 SQL guard / 重试。

报告至少要有：执行准确率、执行失败率、延迟 p50/p95、单次成本、人工复核率。只看「准确率」一个数，会掩盖长尾。

## 八、一个最小实现

把上面的东西串起来，核心就三段：语义上下文、guard、执行准确率。

```python
import sqlite3, yaml

SEMANTIC = yaml.safe_load(open("semantic.yml"))

def build_prompt(question, tables):
    context = {t: SEMANTIC["tables"][t] for t in tables}
    return f"""你是数据分析助手。只能使用下列表和指标：
{context}
问题：{question}
输出：一条只读 SQL，必须带 LIMIT。"""

def run_sql(conn, sql):
    return conn.execute(guard(sql)).fetchall()

def execution_accuracy(conn, generated, reference):
    return run_sql(conn, generated) == run_sql(conn, reference)
```

`generate_sql` 换成你的模型调用；`guard`、`run_sql`、`execution_accuracy` 可以直接复用。

![Text-to-SQL 的企业链路](./_text-to-sql-enterprise-semantic-layer/03-pipeline.svg)

## 九、落地顺序

1. **选一个域**：比如电商订单分析，不要一上来做全公司。
2. **先写 20 个高价值问题**：从业务真实提问里抄，不要自己编。
3. **写指标定义和字段说明**：这是语义层，也是后面所有工作的前提。
4. **做表检索 + prompt**：只给 3–5 张表，带上枚举和 join key。
5. **加 SQL guard + 执行准确率**：先保证只读、可执行、可比较。
6. **高风险查询加人工复核**：退款、财务、对外报表。
7. **第一个域稳定后再扩域**：每扩一个域，先补语义层，再扩评测集。

## 十、结论

Text-to-SQL 不是模型问题，是**语义契约问题**。

Thoughtworks 的 Hold 是对的——在无人监督的工作流里，它现在的可靠性不够。但 Hold 不等于不能用：在边界清晰的域里，把语义层写清楚、把 SQL guard 加上、把高风险查询交给人复核，它就能成为一个可用的数据分析助手。

如果只做一件事：**先写指标定义和字段说明，再写 prompt。** 模型不缺写 SQL 的能力，缺的是你告诉它「销售额到底指什么」。

---

## 参考资料

- Thoughtworks Technology Radar, *Text to SQL*（Hold，2025-11）：<https://www.thoughtworks.com/radar/techniques/text-to-sql>
- Bouattour et al., *Prompting Strategies for Enterprise Text-to-SQL: An Ablation Study*, VLDB 2026 Workshop (NOVAS)：<https://vldb.org/2026/Workshops/VLDB-Workshops-2026/NOVAS/NOVAS26_16.pdf>
- 百度智能云，《企业自然语言转 SQL 自助数据分析落地指南》：<https://cloud.baidu.com/article/10333113>

**说明**

- Thoughtworks 的三条英文引文来自雷达页面原文；VLDB 的四条结论来自论文摘要与实验分析；百度云的验收口径来自其落地指南。
- 文中的零售 schema、SQL 和代码是示例，不是某家企业的生产配置。
- SQL guard、权限、人工复核的具体做法是工程建议，不是行业标准。
- 腾讯云有一篇 Text-to-SQL 实测文章提到「真实业务准确率可能不到 60 分」，正文需要登录，我没有拿到原文，因此没有引用这个数字。