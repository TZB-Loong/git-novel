---
title: 一台工作机的 12 月 token 账：7.14 亿里 93.9% 是缓存读
pubDate: 2026-12-28
cover: notes/orca-session-token-ledger-december/cover.svg
tags: [工程实践, 一手实测, TokenOps, 数据分析, Orca]
keywords: [会话存储, 缓存命中]
draft: false
---

> **核心导读**：`~/Library/Application Support/orca/agy-sessions/` 下面躺着 52 个会话根目录、134 个会话、906 个 jsonl、1.1GB。把里面的 token 字段抽出来一算：**3,955 次模型调用、43,092,345 input、4,696,992 output、666,749,796 cache_read，合计 714,539,133 token。缓存命中率 93.93%，output 只占全量的 0.66%**——每产生 1 个 output token，背后垫着 142 个 cache_read token。这篇把这个账从"目录在哪"一直算到"每个数字为什么长这样"，中途先处理一个必须处理的坑：**同一份记录在目录里存了四遍，直接遍历 906 个文件会把每个总量都放大 3.96 倍**。

站内此前的成本类文章讲的是模型和公式——[Agent 上线前的两条曲线](/notes/agent-preflight-two-curves/) 算的是通过率与单任务成本的关系，[企业接入大模型前先算三笔账](/notes/enterprise-llm-three-bills/) 讲的是计价、网关与私有化。这篇不一样：**用本机真实落盘的会话记录，算一本真实发生过的账**。

---

## 一、数据在哪，以及为什么不能直接遍历

先看目录结构：

```bash
S="$HOME/Library/Application Support/orca/agy-sessions"
ls "$S" | wc -l                      # 52
find "$S" -name '*.jsonl' | wc -l    # 906
du -sh "$S"                          # 1.1G
```

这 52 个目录里每个的结构大致长这样：

```text
<session-id>/
├── conversations/<conv-id>.db          # SQLite，steps 表 + protobuf
├── brain/<conv-id>/                    # 真正的会话内容
│   └── .system_generated/logs/
│       ├── transcript.jsonl            # 134 份
│       ├── transcript_full.jsonl       # 134 份
│       └── chunks/
│           ├── transcript/*.jsonl
│           └── transcript_full/*.jsonl
├── cache/ · log/ · mcp/ · annotations/
```

关键点：**日志存了四份**——`transcript.jsonl`、`transcript_full.jsonl`，以及两者各一份的 `chunks/` 分块版。同一行记录在这四个地方各出现一次。

如果直接对 906 个 jsonl 做遍历：

```text
记录数       15,653
input        170,799,381
output        18,007,137
cache_read 2,633,062,131
```

每个数字都约等于真实值的 4 倍（15,653 ÷ 3,955 = 3.96）。**所有关于"我一共用了多少 token"的文章，如果作者是直接 grep 目录的，这个数大概率就错了 4 倍。**

正确的口径只有一句：**只读 134 个 `transcript.jsonl`**。

```bash
# 只认 transcript.jsonl，且只统计带 token 字段的行
python3 - <<'PY'
import os, json
S = os.path.expanduser("~/Library/Application Support/orca/agy-sessions")
recs = []
for root, _, files in os.walk(S):
    for f in files:
        if f != "transcript.jsonl": continue
        for line in open(os.path.join(root, f), errors="ignore"):
            if '"input_tokens"' not in line: continue
            try: d = json.loads(line)
            except Exception: continue
            if "input_tokens" in d: recs.append(d)
print("records", len(recs))
print("input", sum(d["input_tokens"] for d in recs))
print("output", sum(d["output_tokens"] for d in recs))
print("cache_read", sum(d["cache_read_tokens"] for d in recs))
PY
# records 3955
# input 43092345
# output 4696992
# cache_read 666749796
```

顺带验证：`transcript.jsonl` 与 `transcript_full.jsonl` 两套聚合出来是**同一组数字**（3955 / 43,092,345 / 4,696,992 / 666,749,796）——差异在 `content` 字段的截断上，不在 token 上。所以用哪套都行，但**不能两套都读**。

![数据在哪：一份记录在这个目录里存了四遍](./_orca-session-token-ledger-december/01-where-the-data-lives.svg)

---

## 二、总账：714,539,133 token 的构成

| 项 | 数值 | 占比 |
|---|---:|---:|
| `cache_read_tokens` | 666,749,796 | 93.32% |
| `input_tokens` | 43,092,345 | 6.03% |
| `output_tokens` | 4,696,992 | 0.66% |
| **合计** | **714,539,133** | 100% |
| 调用次数 | 3,955 | — |
| 会话数（有 token 记录） | 46 | — |
| 覆盖日期 | 2026-12-07 → 2026-12-27（18 天有数据） | — |

从这张表能直接读出三个结论：

**第一，缓存命中率 93.93%。** 口径：`cache_read / (cache_read + input)` = 666,749,796 ÷ (666,749,796 + 43,092,345)。也就是说，一个请求送进模型时，**只有 6.07% 的输入 token 是真正"新读"的**，其余都是上一轮已经算过的上下文。

**第二，output 只有 0.66%。** 4,696,992 ÷ 714,539,133。如果把 token 当成物流单量看，99.34% 的搬运都发生在"重放上下文"上。

**第三，每 1 个 output，垫 142 个 cache_read。** 666,749,796 ÷ 4,696,992 = 142.0。如果哪天缓存失效、这 6.67 亿 token 全部按普通 input 重算，输入侧会从 4,309 万涨到 7.10 亿（`cache_read + input = 709,842,141`），是现在的 **16.5 倍**。

这就是为什么缓存命中率是这个账本里唯一值得盯的指标：它一个数就决定了成本的数量级。

---

## 三、按天：18 天，峰值一天吃掉 30.2%

| 日期 | 调用 | input | output | cache_read | 命中率 |
|---|---:|---:|---:|---:|---:|
| 12-07 | 132 | 719,064 | 165,463 | 6,904,976 | 90.6% |
| 12-08 | 379 | 5,115,330 | 398,819 | 82,967,144 | 94.2% |
| 12-09 | 216 | 2,318,626 | 242,592 | 21,342,464 | 90.2% |
| 12-10 | 79 | 1,218,721 | 116,251 | 6,802,697 | 84.8% |
| 12-13 | 155 | 702,556 | 104,675 | 16,223,604 | 95.8% |
| 12-14 | 302 | 4,195,550 | 321,488 | 39,352,538 | 90.4% |
| 12-15 | 201 | 2,722,572 | 259,322 | 41,383,316 | 93.8% |
| 12-16 | 110 | 569,466 | 44,809 | 8,886,838 | 94.0% |
| 12-17 | 486 | 3,087,735 | 528,126 | 55,787,815 | 94.8% |
| 12-18 | 259 | 1,669,151 | 462,041 | 50,596,967 | 96.8% |
| 12-19 | 129 | 1,350,954 | 185,119 | 31,775,851 | 95.9% |
| 12-21 | 153 | 1,060,828 | 147,570 | 21,261,327 | 95.2% |
| **12-22** | **889** | **14,388,622** | **1,284,055** | **199,968,932** | 93.3% |
| 12-23 | 89 | 970,144 | 88,460 | 9,541,786 | 90.8% |
| 12-24 | 212 | 1,582,300 | 244,371 | 52,533,060 | 97.1% |
| 12-25 | 60 | 1,039,143 | 59,860 | 11,802,374 | 91.9% |
| 12-26 | 6 | 49,803 | 1,905 | 194,617 | 79.6% |
| 12-27 | 98 | 331,780 | 42,066 | 9,423,490 | 96.6% |

三个观察：

- **12-22 一天 889 次调用、215.6M token，占全月 30.2%。** 这天大概率是某个集中产出日——它单独顶掉了剩下 17 天里的一大部分。
- **缺 12-11、12-12、12-20 三天。** 21 天的区间里 18 天有记录，不是数据丢了，是那三天没有产生带 token 的调用（后台静默、或者根本没在这台机器上跑）。
- **命中率在 84.8%–97.1% 之间浮动。** 最低的 12-10（84.8%）和 12-26（79.6%，只有 6 次调用）都是小样本日；调用量上到 300+ 之后，命中率稳定在 90% 以上。

![日账：18 天有记录，12-22 一天吃掉 30.2% 的 token](./_orca-session-token-ledger-december/02-daily-stack.svg)

---

## 四、按模型：8 个型号，一家占 42.6%

| 模型 | 调用 | input | output | cache_read | 命中率 |
|---|---:|---:|---:|---:|---:|
| gemini-4-neon-medium | 1,929 | 16,242,395 | 2,095,133 | 285,743,769 | 94.6% |
| gemini-helium-xhigh | 723 | 12,657,401 | 1,120,278 | 183,437,048 | 93.5% |
| gemini-4-neon-high | 585 | 7,967,605 | 811,264 | 103,957,668 | 92.9% |
| gemini-helium-high | 414 | 5,084,918 | 416,200 | 79,707,793 | 94.0% |
| gemini-helium-medium | 104 | 381,583 | 43,971 | 9,618,107 | 96.2% |
| gemini-4-hydrogen-tiered-high | 190 | 595,404 | 153,775 | 506,438 | **46.0%** |
| （model 字段缺失） | 7 | 44,324 | 47,463 | 3,556,484 | 98.8% |
| gemini-4-neon-xhigh | 3 | 118,715 | 8,908 | 222,489 | 65.2% |

模型名全部是同一个系列的不同档位（neon / helium / hydrogen × medium / high / xhigh）。几个值得说的点：

- **neon-medium 一家占 1,929/3,955 = 48.8% 的调用、304.1M/714.5M = 42.6% 的 token。** 它是这台机器的默认档。
- **`gemini-4-hydrogen-tiered-high` 是唯一的异常。** 190 次调用（排第 5 多），token 却只有 1.26M，命中率 46.0%。原因看它的冷启动数：60/190 = 31.6% 的调用 `cache_read = 0`，而其他高频模型的冷启动只有 4–12%。**平均每次调用 6,608 token，是其他模型的 1/25**——这个模型的调用都是"短、散、一锤子"，上下文还没攒起来就结束了，缓存自然谈不上。低命中率不代表它差，只说明调用模式不同。
- **7 条记录没有 model 字段。** 这 7 条恰好是命中率最高的一组（98.8%），平均每次调用 52 万 token——像是某类长上下文批处理，日志里没记型号。**缺失要写进账本，不能悄悄丢掉。**

![按模型：8 个型号，两家占了 70% 的量，第五家命中率只有 46%](./_orca-session-token-ledger-december/03-model-mix.svg)

---

## 五、按会话：46 个会话，第一名占 39.1%

| 会话（前 8 位） | 调用 | input | output | cache_read | 占总量 |
|---|---:|---:|---:|---:|---:|
| cf027cb0 | 1,229 | 12,866,024 | 1,505,805 | 260,664,056 | 38.5% |
| 6e0323a6 | 514 | 9,544,687 | 878,539 | 107,637,094 | 16.4% |
| 89324b82 | 383 | 5,420,553 | 399,528 | 84,298,130 | 12.6% |
| a7667d79 | 299 | 2,222,958 | 529,113 | 55,907,932 | 8.2% |
| 709ab84b | 350 | 2,779,656 | 252,607 | 37,277,722 | 5.9% |
| 0930639d | 267 | 2,982,261 | 203,046 | 34,436,322 | 5.6% |
| c39d75fb | 160 | 1,421,006 | 120,693 | 20,188,155 | 3.1% |
| 1d0beb15 | 71 | 663,605 | 163,099 | 14,096,239 | 2.2% |

46 个会话里，前 3 个占 67.4%，前 7 个占 89.6%。这是典型的**会话级幂律**：多数会话只活几轮，少数长会话撑起了几乎全部上下文体积。

第一名的 `cf027cb0`：1,229 次调用、2.74 亿 token。它的一次调用平均挂着 21.2 万 cache_read——说明这是个非常长、持续很久的会话，每轮都在拖动一整段历史。

---

## 六、按小时：凌晨 1–3 点是高峰

按 UTC 小时统计 3,955 次调用：

```text
00:67  01:418  02:449  03:367  04:116  05:66
06:285 07:305  08:343  09:387  10:82   11:177
12:330 13:97   14:323  15:101  16:16   17:0
18:17  19:3    20:0    21:0    22:5    23:1
```

三个峰：**01–03 时（418 / 449 / 367）**、**08–09 时（343 / 387）**、**12 时与 14 时（330 / 323）**。

这不是人坐在电脑前敲的时间表——典型的人工时段是 09–18 时均匀分布。凌晨 1–3 点的峰说明：**这台机器上最活跃的是定时/自动化的东西**。16 时到 23 时几乎归零（16:16、17:0、18:17、19:3、20:0、21:0、22:5、23:1），这条"几乎全空的下午到黑夜"曲线，就是自动任务与人工操作的分界线。

![按小时：凌晨 1–3 点才是这台机器的上班时间](./_orca-session-token-ledger-december/04-hour-and-shape.svg)

---

## 七、单次调用的形状：中位数和均值差 3.8 倍

| 指标 | 中位数 | 均值 | 最大值 |
|---|---:|---:|---:|
| input_tokens | 2,897 | 10,896 | 496,719 |
| output_tokens | 509 | 1,188 | 34,132 |
| cache_read_tokens | 129,478 | 168,584 | — |

三件事：

- **input 的均值（10,896）是中位数（2,897）的 3.8 倍**——被极少数超长上下文拉高。这也说明不能用平均值描述"典型调用"。
- **一半的调用，output 不超过 509 token。** 约等于 300 多个中文字。这台机器上过半的模型调用，回答都很短。
- **7.0% 的调用（275 / 3,955）`cache_read = 0`**——冷启动。它们对应"新建会话的头几轮"或者"缓存已过期"，是那份 6.67 亿 cache_read 的反面。

---

## 八、这份账本怎么复算：完整脚本

```python
#!/usr/bin/env python3
"""orca 会话 token 账本：只读 transcript.jsonl，输出按日/模型/会话/小时四张表"""
import os, json, collections, statistics

S = os.path.expanduser("~/Library/Application Support/orca/agy-sessions")

def load():
    recs = []
    for root, _, files in os.walk(S):
        for f in files:
            if f != "transcript.jsonl":       # 关键：只读这一种，其余三种是副本
                continue
            p = os.path.join(root, f)
            sess = p.split("/agy-sessions/")[1].split("/")[0]
            for line in open(p, errors="ignore"):
                if '"input_tokens"' not in line:
                    continue
                try:
                    d = json.loads(line)
                except Exception:
                    continue
                if "input_tokens" in d:
                    recs.append((sess, d))
    return recs

def bucket(recs, key):
    out = collections.defaultdict(lambda: dict(n=0, i=0, o=0, c=0))
    for sess, d in recs:
        k = key(sess, d)
        x = out[k]
        x["n"] += 1
        x["i"] += d.get("input_tokens") or 0
        x["o"] += d.get("output_tokens") or 0
        x["c"] += d.get("cache_read_tokens") or 0
    return out

def hit(x):
    return x["c"] / (x["c"] + x["i"]) * 100 if (x["c"] + x["i"]) else 0.0

def show(name, out, limit=None):
    print(f"\n== {name} ==")
    rows = sorted(out.items(), key=lambda kv: -(kv[1]["i"] + kv[1]["o"] + kv[1]["c"]))
    for k, x in (rows[:limit] if limit else rows):
        print(f"{str(k)[:32]:32} n={x['n']:5} in={x['i']:>11,} out={x['o']:>10,} "
              f"cr={x['c']:>13,} hit={hit(x):5.1f}%")

recs = load()
ti = sum(d["input_tokens"] for _, d in recs)
to = sum(d["output_tokens"] for _, d in recs)
tc = sum(d["cache_read_tokens"] for _, d in recs)
print(f"calls={len(recs)}  in={ti:,}  out={to:,}  cache_read={tc:,}  total={ti+to+tc:,}")
print(f"cache hit={tc/(tc+ti)*100:.2f}%   out/in={to/ti*100:.2f}%   cr/out={tc/to:.1f}x")

show("BY DATE", bucket(recs, lambda s, d: (d.get("created_at") or "")[:10]))
show("BY MODEL", bucket(recs, lambda s, d: d.get("model") or "(missing)"))
show("BY SESSION", bucket(recs, lambda s, d: s[:8]), limit=12)
show("BY HOUR", bucket(recs, lambda s, d: (d.get("created_at") or "")[11:13]))

ins = [d["input_tokens"] for _, d in recs]
outs = [d["output_tokens"] for _, d in recs]
print(f"\ninput  median={statistics.median(ins):,.0f} mean={statistics.mean(ins):,.0f} max={max(ins):,}")
print(f"output median={statistics.median(outs):,.0f} mean={statistics.mean(outs):,.0f} max={max(outs):,}")
print("cold calls (cache_read==0):", sum(1 for _, d in recs if (d.get("cache_read_tokens") or 0) == 0))
```

跑出来的第一行就是总账：

```text
calls=3955  in=43,092,345  out=4,696,992  cache_read=666,749,796  total=714,539,133
cache hit=93.93%   out/in=10.90%   cr/out=142.0x
```

---

## 九、这本账能回答什么、不能回答什么

**能回答的：**

- 这台机器本月一共处理了多少 token、其中多少是"真新输入"。
- 缓存命中率的日/模型/会话分布——这是成本的主开关。
- 哪个会话、哪一天是异常值（12-22；cf027cb0）。
- 自动化任务的时间画像（凌晨三个峰 + 下午到夜间几乎空）。

**不能回答的：**

- **钱。** 这里的记录只有 token 数，没有单价、没有计费口径。不同档位、不同缓存折扣价差很大，**不套单价就不换算成金额**——任何"这个月花了几千块"的说法都必须先声明用了哪张价目表。
- **模型好坏。** 这份数据里没有质量信号（没有评分、没有重试成功/失败）。
- **为什么 12-22 爆量。** 账本能指出是哪一天、哪个会话，但那天在干什么要看会话内容，不在 token 字段里。

一句话收尾：**这 7.14 亿 token 里，真正被模型"看见"的新增内容只有 4,310 万（6.0%）；把缓存这条线守好，比换更便宜的档位有用得多。**
