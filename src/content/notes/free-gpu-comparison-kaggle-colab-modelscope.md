---
title: 免费 GPU 横向对比总表：Kaggle、Colab、ModelScope 与免费额度的真实条款
pubDate: 2026-12-07
cover: notes/free-gpu-comparison-kaggle-colab-modelscope/cover.svg
tags: [Kaggle]
keywords: [免费算力, Colab, ModelScope, GPU, 配额]
draft: true
---

> **免费 GPU 不是一种东西。** 同样是「免费」，Kaggle 给的是每周 30 小时 GPU + 20 小时 TPU，Colab 给的是不公开数字的动态分配，ModelScope 给的是每月 36 小时，还有一些平台给的是 API token 或 CPU 小机器。
>
> 这篇把站内已经实测过的平台和条款并到一张表里，重点不是「谁送得多」，而是**同样的小时数，实际能换到多少卡·时、什么机型、什么限制**。所有数字来自站内实测；配额会变，使用前以官方当期条款为准。

---

## 一、总表

| 平台 | 免费额度 | 机型 / 显存 | 关键限制 |
|---|---|---|---|
| **Kaggle** | GPU **30h/周** + TPU **20h/周** | 2×T4（32GB）/ P100（16GB）/ TPU v3-8 | 双卡按 1 卡时计；CLI 排队 20–40 分钟，Draft 秒开 |
| **Colab** | 动态分配，**无公开数字** | T4（15GB） | 90 分钟无交互断；12 小时实例生命周期 |
| **ModelScope** | **36h/月** | T4（16GB）/ A10（24GB） | 4 小时无交互休眠；按月重置，不结转 |
| **weeny.cloud** | 1 vCPU / 1GB / 10GiB | CPU | 30 分钟闲置休眠；7 天试用后降配 |
| **Dahl** | 1 亿 token | API | 7 天不发请求，赠送 token 清零 |
| **coarena** | 每天 $5 额度 | API | 提示词与输出永久保存并授权 |

## 二、为什么不能只看「小时数」

### 2.1 卡·时 vs 挂钟时

Kaggle 的计费口径是**挂钟时间**：同时跑 2×T4 一小时，只扣 1 小时 GPU 配额。也就是说，30 小时/周的「单卡时」实际可以换来 30 小时的**双卡**时间，物理显存翻倍。

商业云通常按「卡·时」计费：2 张卡跑 1 小时 = 2 卡时。两者不能直接比单价。

### 2.2 公开配额 vs 动态配额

Kaggle 和 ModelScope 有明确的数字（30h/20h、36h/月）；Colab 没有公开数字，按账号历史与全局负载动态分配。**「Colab 免费但不知道还剩多少」不是玄学，是产品设计。**

### 2.3 额度重置与过期

- Kaggle：每周固定时间重置；
- ModelScope：自然月首日重置，不结转；
- Dahl：7 天不发请求直接清零，不是慢慢过期；
- Colab：没有可见余额，靠信誉池恢复。

## 三、平台逐个拆

### 3.1 Kaggle：双卡是最大的隐藏福利

站内实测的完整口径见 [Kaggle 免费 GPU/TPU 配额机制](/notes/kaggle-free-gpu-tpu-quota-maximization/)：

- GPU 30h/周、TPU 20h/周，两个池独立；
- 2×T4 与单卡消耗同样的配额；
- 生命周期状态机严格，关机要核验；
- CLI `kernels push` 常排队 20–40 分钟，网页 Draft Session 几乎秒开。

最新的 256K 长上下文实测见 [用两张免费 T4 跑 256K 上下文](/notes/qwen4-35b-kaggle-t4x2-256k/)：双卡 13,285 + 13,279 MiB、热态 34.28 tok/s、启动 512 秒。

### 3.2 Colab：动态分配，别用脚本硬刷

站内实测见 [Colab 免费 T4 算力分配机制](/notes/colab-free-gpu-quota-and-drive-io-guide/)：

- 免费 T4 15GB，配额不公开；
- 90 分钟无交互会断，实例最长 12 小时；
- 连续高负载会降级到低优先级池；
- 不要用「每 5 秒自动点击」的脚本，会被风控判定为恶意重试。

### 3.3 ModelScope：国内网络下的 36 小时

站内实测见 [ModelScope 36h GPU 与创空间](/notes/modelscope-free-gpu-and-space-guide/)：

- 每月 36 小时，T4 16GB / A10 24GB；
- 4 小时无交互自动休眠，是配额保护，不是惩罚；
- 内网 OSS 直连，拉权重比跨境快；
- 额度按月重置，不结转。

### 3.4 其他「免费」：先读条款

站内 [「免费」的真实价签](/notes/free-ai-resources-true-cost/) 把推文宣称、官方条款、实测回执三列并排，结论很一致：

- weeny.cloud：注册排队 863 位，1 vCPU/1GB，30 分钟闲置休眠；
- Dahl：1 亿 token 在账户池，7 天不发请求清零；
- coarena：每天 $5，但提示词与输出永久保存并授权给 AI 实验室；
- Meta Muse：只对美国和加拿大开放；
- Kiroween：要身份验证，先到先得。

**「免费」的代价通常不在价格，在排队、有效期、数据授权和可用性。**

## 四、怎么选

- **短任务、交互式调试**：Colab 或 Kaggle Draft Session。
- **长批量、双卡训练**：Kaggle，记得用挂钟时口径算额度。
- **国内网络、拉权重频繁**：ModelScope。
- **只需要 API、不需要 GPU**：Dahl / coarena，但先读数据条款。
- **要 7×24 公网服务**：免费 Notebook 都不合适，转创空间/云主机或自建。

![免费算力的四个维度：额度、机型、限制、隐性成本](./_free-gpu-comparison-kaggle-colab-modelscope/01-quota-cards.svg)

## 五、一张决策表

| 你的需求 | 优先选 | 原因 |
|---|---|---|
| 跑一次 10 分钟的推理 | Colab | 启动快，T4 够用 |
| 双卡 32GB 跑长上下文 | Kaggle | 双卡按 1 卡时计 |
| 国内拉 30GB 权重 | ModelScope | 内网直连，36h/月 |
| 批量任务、可等 | Kaggle CLI | 排队久但不占交互 |
| 只需要 API | Dahl / coarena | 先看数据条款 |
| 要固定公网入口 | 都不合适 | 用创空间/云主机 |

## 六、结论

免费 GPU 的核心不是「谁送的小时多」，而是**额度口径、机型、限制和隐性成本**四件事。

如果只记一条：**Kaggle 的双卡按 1 卡时计，是这批平台里最容易被低估的福利；Colab 的免费额度不公开，别用脚本硬刷。**

---

## 参考资料

- [白嫖 50 小时加速卡：Kaggle 免费 GPU/TPU 配额机制](/notes/kaggle-free-gpu-tpu-quota-maximization/)
- [告别黑盒封锁：Google Colab 免费 T4 算力分配机制](/notes/colab-free-gpu-quota-and-drive-io-guide/)
- [国产免费算力天花板：ModelScope 36h GPU](/notes/modelscope-free-gpu-and-space-guide/)
- [「免费」的真实价签](/notes/free-ai-resources-true-cost/)
- [用两张免费 T4 跑 256K 上下文](/notes/qwen4-35b-kaggle-t4x2-256k/)

**说明**

- 表中配额、机型、限制均来自站内实测与官方条款；平台政策会变，使用前以当期条款为准。
- 没有把「厂商宣传的小时数」直接换算成卡·时；不同平台的计费口径不同，不能直接排名。
- 本文是横向索引，不重复各平台原文的全部操作步骤。