---
title: 本地向量存储三选一：sqlite-vec 比 NumPy 慢 19 倍，但召回率一样
pubDate: 2026-12-25
cover: notes/local-vector-store-benchmark-sqlite-vec-vs-numpy/cover.svg
tags: [工程实践, 一手实测, 本地优先]
keywords: [向量检索, sqlite-vec, NumPy, 嵌入]
draft: false
---

> **核心导读**：给本地知识库选向量存储时，最常被拿来比较的是"pgvector 还是 sqlite-vec"。但在 10 万条以下，"要不要上数据库"这个问题比"上哪个数据库"重要得多。这篇在 M4 Pro 上用同一批 1024 维向量跑了三个后端：`sqlite-vec` 的 `vec0` 虚拟表、纯 NumPy 内存暴力、以及最朴素的 SQLite BLOB 全表扫。结果有点反直觉——**5 万条规模下，NumPy 的 P50 是 1.48ms，sqlite-vec 是 28.37ms，差 19 倍；但三家的 Recall@10 全是 1.0000**。慢的原因不是索引坏了，是三者都在做精确最近邻，差的是每行反序列化的常数。

前一篇 [十个本地 Agent 共用一个底座](/notes/local-agent-collab-magpie-hub-practice/) 里，共享记忆那一层我一句带过了 `pgvector + bge-m3 1024d`，没给证据。这篇把那个空补上——顺便回答一个更前置的问题：**你这个规模，真的需要一个向量数据库吗？**

---

## 一、先把测试边界钉死

任何"向量检索横评"第一件要说清的事：测的是什么。

| 项 | 本测设置 |
|---|---|
| 维度 | 1024（对齐 `bge-m3` 这类常见嵌入） |
| 数据类型 | `float32`，单位向量（L2 归一化） |
| 向量来源 | 确定性伪随机（`numpy.random.default_rng(42)`），**不是真实文本嵌入** |
| 规模 | 1,000 / 10,000 / 50,000 三档 |
| 查询数 | 每档 20 条，取 P50 与 P95 |
| Top-K | 10 |
| 硬件 | Apple M4 Pro，12 核，48GB 统一内存 |
| 软件 | SQLite 3.54.1 · sqlite-vec 0.1.9 · NumPy 2.5.5 · Python 3.15 |
| 索引 | **三家全部不做 ANN，都是精确扫描** |

最后那一行决定了整篇文章的结论形状。既然都是精确扫描，那 Recall@10 一定都是 1.0——**这个测试测不出来"哪个更准"，它只能测"哪个更快、哪个更省盘、哪个能持久化"**。

用伪随机向量而不是真实文本嵌入，理由也很直白：嵌入模型的质量是另一道题（那要看检索结果对不对），而存储层的性能不该被嵌入模型的选择污染。换成真实嵌入，向量分布会变（更聚集），但对"逐行反序列化 vs 一次矩阵乘"这个常数差距没有本质影响。

---

## 二、三个后端各是什么形态

![三个后端的真实形态：同一批向量，三种存放方式](./_local-vector-store-benchmark-sqlite-vec-vs-numpy/01-three-backends.svg)

### ① sqlite-vec 的 `vec0` 虚拟表

```sql
CREATE VIRTUAL TABLE v USING vec0(
  id INTEGER PRIMARY KEY,
  emb float[1024]
);
```

查询走 SQL 的 `MATCH` 语法：

```sql
SELECT id, distance FROM v
WHERE emb MATCH ? AND k = 10
ORDER BY distance;
```

`vec0` 在这个版本上是**精确 KNN**：它没有 HNSW/IVF 那种近似索引，就是老老实实扫全表算距离。它的价值不在速度，在于：

- 单文件，`cp` 一下就是备份
- 可以跟普通表 `JOIN`，做"向量相似 + 业务条件"的联合过滤
- 多进程可以同时读

### ② NumPy 常驻内存

```python
sims = vecs @ q                      # 一次 BLAS 矩阵向量乘
idx  = np.argpartition(-sims, 10)[:10]
idx  = idx[np.argsort(-sims[idx])]
```

零构建、零磁盘、零 SQL 解析。代价是数据必须全在内存里（50k × 1024 × 4B ≈ 196MB），以及进程一退出就没了。

### ③ SQLite BLOB + Python 循环

```sql
CREATE TABLE v(id INTEGER PRIMARY KEY, emb BLOB);
```

查询时把每一行拉出来，`np.frombuffer`，逐条点积。这是"我知道要持久化，但懒得引扩展"时最常写出来的形态。它的存在意义是给我们一个对照：**持久化本身有多贵？**

---

## 三、完整可跑的测试脚本

下面是产出本文全部数字的脚本，直接存成 `bench.py` 就能跑。

```python
#!/usr/bin/env python3
"""向量存储三后端实测：sqlite-vec(vec0) / numpy 暴力 / sqlite BLOB 全表扫描"""
import os, sqlite3, time, json, statistics
import numpy as np
import sqlite_vec

DIM = 1024
SIZES = [1000, 10000, 50000]
NQ = 20          # 查询数
TOPK = 10
SEED = 42


def gen(n, dim, seed=SEED):
    rng = np.random.default_rng(seed)
    v = rng.standard_normal((n, dim), dtype=np.float32)
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    return v


def gen_queries(k, dim, seed=SEED + 1):
    rng = np.random.default_rng(seed)
    q = rng.standard_normal((k, dim), dtype=np.float32)
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    return q


def connect(path):
    db = sqlite3.connect(path)
    db.enable_load_extension(True)
    sqlite_vec.load(db)
    db.enable_load_extension(False)
    return db


def bench_sqlite_vec(vecs, queries, path, topk=TOPK):
    if os.path.exists(path):
        os.remove(path)
    db = connect(path)
    db.execute(f"CREATE VIRTUAL TABLE v USING vec0(id INTEGER PRIMARY KEY, emb float[{DIM}])")
    t0 = time.perf_counter()
    db.executemany("INSERT INTO v(id, emb) VALUES (?, ?)",
                   ((i, sqlite_vec.serialize_float32(vecs[i])) for i in range(len(vecs))))
    db.commit()
    build = time.perf_counter() - t0
    lat, ids_all = [], []
    t1 = time.perf_counter()
    for q in queries:
        s = time.perf_counter()
        rows = db.execute(
            "SELECT id, distance FROM v WHERE emb MATCH ? AND k = ? ORDER BY distance",
            (sqlite_vec.serialize_float32(q), topk)).fetchall()
        lat.append((time.perf_counter() - s) * 1000)
        ids_all.append([r[0] for r in rows])
    total = time.perf_counter() - t1
    db.close()
    return dict(build=build, total=total, lat=lat, ids=ids_all,
                size=os.path.getsize(path))


def bench_numpy(vecs, queries, topk=TOPK):
    lat, ids_all = [], []
    t1 = time.perf_counter()
    for q in queries:
        s = time.perf_counter()
        sims = vecs @ q
        idx = np.argpartition(-sims, topk)[:topk]
        idx = idx[np.argsort(-sims[idx])]
        lat.append((time.perf_counter() - s) * 1000)
        ids_all.append(idx.tolist())
    total = time.perf_counter() - t1
    return dict(build=0.0, total=total, lat=lat, ids=ids_all, size=vecs.nbytes)


def bench_sqlite_blob(vecs, queries, path, topk=TOPK):
    if os.path.exists(path):
        os.remove(path)
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE v(id INTEGER PRIMARY KEY, emb BLOB)")
    t0 = time.perf_counter()
    db.executemany("INSERT INTO v(id, emb) VALUES (?, ?)",
                   ((i, vecs[i].tobytes()) for i in range(len(vecs))))
    db.commit()
    build = time.perf_counter() - t0
    lat, ids_all = [], []
    t1 = time.perf_counter()
    for q in queries:
        s = time.perf_counter()
        scored = []
        for rid, blob in db.execute("SELECT id, emb FROM v"):
            v = np.frombuffer(blob, dtype=np.float32)
            scored.append((float(v @ q), rid))
        scored.sort(reverse=True)
        lat.append((time.perf_counter() - s) * 1000)
        ids_all.append([r[1] for r in scored[:topk]])
    total = time.perf_counter() - t1
    db.close()
    return dict(build=build, total=total, lat=lat, ids=ids_all,
                size=os.path.getsize(path))


def pct(xs, p):
    xs = sorted(xs)
    k = (len(xs) - 1) * p / 100.0
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def recall(truth, got, k=TOPK):
    hit = sum(len(set(t) & set(g[:k])) for t, g in zip(truth, got))
    return hit / (len(truth) * k)


for n in SIZES:
    vecs, qs = gen(n, DIM), gen_queries(NQ, DIM)
    base = bench_numpy(vecs, qs)
    truth = base["ids"]
    res = {"n": n}
    for name, fn in (
        ("sqlite-vec", lambda: bench_sqlite_vec(vecs, qs, f"vec_{n}.db")),
        ("numpy",      lambda: base),
        ("sqlite-blob", lambda: bench_sqlite_blob(vecs, qs, f"blob_{n}.db")),
    ):
        r = fn()
        res[name] = dict(build_ms=round(r["build"] * 1000, 1),
                         p50_ms=round(pct(r["lat"], 50), 2),
                         p95_ms=round(pct(r["lat"], 95), 2),
                         disk_mb=round(r["size"] / 1048576, 1),
                         recall=round(recall(truth, r["ids"]), 4))
    print(json.dumps(res, ensure_ascii=False), flush=True)
```

依赖安装：

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install sqlite-vec numpy
python -c "import sqlite_vec, numpy; print('ok')"
python bench.py
```

---

## 四、结果：三张表

### 查询延迟

| 规模 | 后端 | P50 | P95 | 相对 NumPy |
|---:|---|---:|---:|---:|
| 1,000 | NumPy | **0.02 ms** | 0.04 ms | 1.0× |
| 1,000 | sqlite-vec | 0.53 ms | 0.58 ms | 26× |
| 1,000 | SQLite BLOB | 1.44 ms | 1.67 ms | 72× |
| 10,000 | NumPy | **0.31 ms** | 0.40 ms | 1.0× |
| 10,000 | sqlite-vec | 5.38 ms | 5.70 ms | 17× |
| 10,000 | SQLite BLOB | 17.04 ms | 17.98 ms | 55× |
| 50,000 | NumPy | **1.48 ms** | 2.14 ms | 1.0× |
| 50,000 | sqlite-vec | 28.37 ms | 30.18 ms | 19× |
| 50,000 | SQLite BLOB | 93.63 ms | 103.39 ms | 63× |

![查询延迟随规模增长：三条曲线都是线性的，只是斜率差一个量级](./_local-vector-store-benchmark-sqlite-vec-vs-numpy/02-latency-curves.svg)

### 写入成本与磁盘

| 规模 | 后端 | 写入耗时 | 落盘体积 | 理论值 |
|---:|---|---:|---:|---:|
| 1,000 | sqlite-vec | 118 ms | 4.1 MB | 3.9 MB |
| 1,000 | SQLite BLOB | 6 ms | 4.4 MB | 3.9 MB |
| 1,000 | NumPy | 0 ms | 3.9 MB | 3.9 MB |
| 10,000 | sqlite-vec | 1,098 ms | 40.3 MB | 39.1 MB |
| 10,000 | SQLite BLOB | 51 ms | 44.0 MB | 39.1 MB |
| 10,000 | NumPy | 0 ms | 39.1 MB | 39.1 MB |
| 50,000 | sqlite-vec | 5,448 ms | 197.3 MB | 195.3 MB |
| 50,000 | SQLite BLOB | 268 ms | 219.8 MB | 195.3 MB |
| 50,000 | NumPy | 0 ms | 195.3 MB | 195.3 MB |

### 召回

三档 × 三后端，**Recall@10 全部 = 1.0000**。

![构建成本与磁盘占用：谁在写入时付费，谁在查询时付费](./_local-vector-store-benchmark-sqlite-vec-vs-numpy/03-write-and-disk.svg)

---

## 五、为什么 sqlite-vec 慢了 19 倍

这个结果第一次看很反直觉——一个专门做向量检索的扩展，居然比五行 NumPy 慢一个量级。拆开看就合理了。

**第一，它做的是精确扫描，不是索引检索。** `vec0` 在当前版本上不提供 HNSW/IVF 这类近似索引。它每次查询都是把 5 万行全部算一遍距离。这跟 NumPy 的算法复杂度完全一样，都是 O(n·d)。

**第二，常数差距在于"怎么算"。** NumPy 那行 `vecs @ q` 落到 BLAS 的 `sgemv`：连续内存、SIMD 向量化、多线程分块。`vec0` 走的是 SQLite 虚拟表接口：逐行取出序列化的 blob、反序列化成 `float32` 数组、逐条做点积。同样是 5 万次点积，一个在寄存器里连续流水，一个在 Python/C 边界上反复分配。

**第三，还有 SQL 层的固定开销。** 语句解析、参数绑定、游标迭代——这些在 1,000 条时相对占比极高（0.53ms 里可能一半是开销），到 5 万条时被计算摊薄，但仍然存在。

所以 19 倍不是"实现烂"，是**用通用数据库的接口做了一件 BLAS 天生擅长的事**。要抹平这个差距，得等它的 ANN 索引路径成熟，或者干脆换一个原生带索引的引擎。

反过来说，BLOB 方案那 63 倍就纯粹是写法问题：Python 循环里逐行 `np.frombuffer` 再点积，等于把 BLAS 的并行能力全部放弃。**一样是持久化，`vec0` 比"自己拉 BLOB 循环算"快 3.3 倍**（28.37 vs 93.63ms）——这是 `vec0` 真正值得的那部分。

---

## 六、磁盘：谁在膨胀

| 方案 | 5 万条体积 | 相对理论值 |
|---|---:|---:|
| 理论下界（50000 × 1024 × 4B） | 195.3 MB | 100% |
| NumPy `.npy` 连续数组 | 195.3 MB | 100.0% |
| sqlite-vec `vec0` | 197.3 MB | 101.0% |
| SQLite BLOB 表 | 219.8 MB | **112.5%** |

BLOB 方案多出来那 12.5% 是 SQLite 的页填充与行头开销：一条 BLOB 记录除了 4096 字节的向量本体，还有页头、cell 指针、行 ID、溢出页链。5 万条累积下来就是 24MB 的税。

`vec0` 只多 1%，说明它做了紧凑的列式存储（向量本体连着放，不带行头）——这是它比 BLOB 更值得用的第二个理由。

---

## 七、选型：按数据量与生命周期，不按"哪个快"

![选型：按数据量与生命周期决定](./_local-vector-store-benchmark-sqlite-vec-vs-numpy/04-choosing.svg)

三条判据，按顺序问：

**① 需要重启后还在吗？**

不需要 → **NumPy 常驻内存**。进程内检索最快，50k 只要 1.48ms，零依赖零磁盘。典型场景：一次会话内的临时检索、批处理任务里的相似度计算、RAG 的候选重排。

需要 → 往下问。

**② 需要与关系数据做联合过滤吗？**

需要 → **sqlite-vec**。这是它真正的杀手锏：向量和业务行在同一张库里，一个 SQL 就能做完"相似度 + 时间范围 + 标签"的联合查询。纯 NumPy 做不到，BLOB 方案做得又慢又丑。

不需要，且写入极频繁 → **BLOB 方案**仍然是合理的。5 万条写入 268ms vs `vec0` 的 5,448ms，差 20 倍。如果场景是"每秒几十次 upsert、查询很少"，BLOB 反而更合适。

**③ 超过 50 万条了吗？**

超过 → **这三家都别用**。精确扫描在百万级不再现实（按本文斜率外推，5 万条 1.48ms 的 NumPy 在 100 万条约 30ms，`vec0` 约 570ms）。这时候需要的是原生带 HNSW/IVF 索引的引擎，选型标准完全变成另一套（索引构建时间、内存占用、增量更新代价、过滤后召回）。

**一条额外提醒：换存储后端不会提升召回率。** 本文三档九组数据的 Recall@10 全是 1.0000，因为都在做精确计算。召回差只有两个原因：嵌入模型不行，或者 chunk 切得不对。这两件事都在存储层之上。

---

## 八、回到本机场景

本机那个笔记库是 76 篇文章，切成 chunk 之后大概几千条。这个规模连本文的 1,000 档都只是刚够到：

| 规模 | NumPy P50 | sqlite-vec P50 | 差值 |
|---|---:|---:|---:|
| 1,000 | 0.02 ms | 0.53 ms | 0.51 ms |

半毫秒的差别，在一个人机交互的检索里毫无意义（一次网络往返就是它的几十倍）。所以在这个规模下，选谁**完全取决于要不要持久化**：

- 如果记忆库是"每次启动重建一次索引"，用 NumPy，代码五行。
- 如果记忆库要跟会话表、文档表放在一起做联合查询，用 sqlite-vec，单文件、可备份、可 join。

前一篇里那句 `pgvector + bge-m3 1024d`，现在可以补完整：**那个选择成立的理由不是速度，是"它跟业务数据待在同一个 Postgres 里"**。速度上它不会比本文任何一个方案快一个量级——pgvector 默认也是精确扫描，开 HNSW 之后才有 ANN 的收益，而 HNSW 的构建成本在几万条规模上完全不值得。上它的前提是你已经有一个 Postgres 在跑。没有的话，为几千条向量单独起一个数据库服务，是纯粹的负收益。

---

## 九、可以直接拿走的三个数

1. **5 万条 × 1024 维 ≈ 196MB 内存 / 197MB 磁盘**——这个换算可以心算：`n × 维度 × 4B`。
2. **精确扫描的 P50 ≈ 每 10 万条 3ms（NumPy）/ 57ms（sqlite-vec）**——用这个估你的规模上限。
3. **BLOB 方案比 `vec0` 慢 3.3 倍、多占 12.5% 磁盘**——如果已经在用 BLOB，换 `vec0` 是纯收益，除了写入会慢 20 倍。

真正值得花力气的两件事，都在存储层外面：**换更好的嵌入模型，和把 chunk 切对**。存储引擎的选择在 10 万条以下只是一次性的几百行代码，嵌入模型的选择决定的是系统能不能用。
