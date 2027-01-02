---
title: min_p 和温度的顺序：同一组参数，四个引擎给出两种分布
pubDate: 2027-01-02
cover: notes/sampling-order-minp-temperature/cover.svg
tags: [一手实测, 大模型推理, 本地推理, llama.cpp, 评测]
keywords: [min_p, temperature, samplers, 采样顺序, 复现性, Ollama, vLLM, Transformers, Qwen4-35B-A3B]
draft: false
---

> **核心导读**：同一组 `min_p`、`temperature` 参数，在 llama.cpp、Ollama、vLLM、Transformers 里**并不等价**。差别在顺序：llama.cpp 与 Ollama 是「先截断、最后才套温度」，vLLM 与 Transformers 反过来「先套温度再截断」。后果很直接——被截断掉的长尾候选，之后再怎么把温度调高也回不来。我在本机用 v1.3.0 做了对照实验：同一个提示、同一批 seed、同一个 38.5 GB 权重，只把 `samplers` 顺序一换，「凶」的采样数从 **0/300** 变成 **53/300**。

## 一、先看现象：抽签怎么抽都没有「凶」

一篇公开发布的对比文章里，作者用本地 **30B、4-bit 的模型 + llama.cpp** 抽签 **500 次以上**，结果「凶」「大凶」一次都没出现；把原分布的概率算出来，**「凶」的平均概率只有 0.06%**。

（口径说明：原文那句「500 次以上」没有写温度参数；文中另一张对照表把「平时设置」标成**温度 1.0**，后面专门试了 2.0。）

结论是：**不是模型不会说「凶」，是这个候选在采样之前就被截掉了**。而截不截它，取决于引擎里「温度」和「截断」谁先谁后。

## 二、四个引擎的采样管线（原文结论）

| 引擎 | 默认顺序 | 结果 |
|---|---|---|
| **llama.cpp** | 先 penalties / top_k / top_p / min_p 截断 → **最后**套温度 → 抽样 | 被截掉的候选，温度再高也回不来 |
| **Ollama** | 同上（llama.cpp 系） | 默认设置下那 0.06% 的「凶」也被推到 0% |
| **vLLM** | **先**套温度 → 再截断 → 抽样 | 温度能把长尾「抬」回来一些；原文给的是 2.0 下「凶」约 1% |
| **Transformers** | **先**套温度 → 再截断 | 同 vLLM 方向 |

一句话：**同样的数值，截断阈值算在哪个分布上，结果完全不同**——算在原始 logits 上，和算在被温度压平后的 logits 上，保留下来的候选集合不是同一批。

![四个引擎的采样管线：llama.cpp/Ollama 温度在最后，vLLM/Transformers 温度在前](./_sampling-order-minp-temperature/01-pipeline.svg)

## 三、本机复核：v1.3.0 的默认采样链长什么样

我这边有自建的 llama.cpp v1.3.0（tag `v1.3.0`，commit `f1abd29`）。它的默认采样器顺序写在 `common/common.h:274`：

```cpp
std::vector<enum common_sampler_type> samplers = {
    COMMON_SAMPLER_TYPE_PENALTIES,
    COMMON_SAMPLER_TYPE_DRY,
    COMMON_SAMPLER_TYPE_TOP_N_SIGMA,
    COMMON_SAMPLER_TYPE_TOP_K,
    COMMON_SAMPLER_TYPE_TYPICAL_P,
    COMMON_SAMPLER_TYPE_TOP_P,
    COMMON_SAMPLER_TYPE_MIN_P,
    COMMON_SAMPLER_TYPE_XTC,
    COMMON_SAMPLER_TYPE_TEMPERATURE,
};
```

**`TEMPERATURE` 排在最后一位**——`min_p`、`top_p`、`top_k` 全都在它前面。服务端跑起来之后，响应里的 `generation_settings.samplers` 也逐字返回同一串：

```json
["penalties","dry","top_n_sigma","top_k","typ_p","top_p","min_p","xtc","temperature"]
```

也就是说，本机 v1.3.0 的行为和原文对 llama.cpp 的判断一致。另外 `/completion` 请求里可以显式传 `samplers` 数组改顺序，这正是下面实验的开关。

![本机 v1.3.0 默认链：9 个采样器，temperature 排最后](./_sampling-order-minp-temperature/02-local-chain.svg)

## 四、对照实验：只换顺序，不换别的

**环境**：M4 Pro 48 GB；`llama-server` 1.3.0-dev（build 1，`f1abd29`）；模型 `Qwen4-35B-A3B-Uncensored-AD-Q4_K_M.gguf`（38.5 GB）；`-c 4096 -np 1 -t 6`；`POST /completion`，`n_predict: 1`，`cache_prompt: true`。

**两个提示词与它们的原始分布**（温度 1.0、关闭全部截断时测得）：

| 提示词 | 内容 | p(吉) | p(凶) |
|---|---|---:|---:|
| **P1**（有偏） | `请只回答一个字：吉 或 凶。\n（上一次是吉）\n答案：` | 0.51845 | 0.11183 |
| **P2**（中性） | `抽签结果：请只回一个字，吉 或 凶。答案是：` | 0.46090 | 0.21844 |

**固定参数**：`temperature = 3.0`，`top_k = 0`（关），`top_p = 1.0`（关），`min_p = 0.25`，**seed 0…299 各一次（每组 300 次）**。全量原始数据（每次 seed 对应的首个 token）落在 [benchmark/sampler_order_sweep_2027-01-02.json](https://github.com/TZB-Loong/git-novel/blob/main/benchmark/sampler_order_sweep_2027-01-02.json)。

### P1：三组顺序，结果差一个数量级

| 配置 | 实际生效的采样链 | 吉 | 凶 | 其他 | 合计 |
|---|---|---:|---:|---:|---:|
| 默认链（不传 `samplers`） | penalties→dry→top_n_sigma→top_k→typ_p→top_p→min_p→xtc→**temperature** | **300** | **0** | 0 | 300 |
| 显式「温度最后」 | top_k→top_p→min_p→**temperature** | **300** | **0** | 0 | 300 |
| 显式「温度最先」 | **temperature**→top_k→top_p→min_p | 91 | **53** | 156 | 300 |
| 控制组：两组 `min_p = 0` | 同上两序 | — | — | — | 逐 seed 300/300 **完全一致** |

「其他」在温度最先那一组里是：空格 41、换行 46、双换行 37、左括号 32——一共 156 次。默认链与显式「温度最后」**逐 seed 完全一致**（300 个 token 一位不差），说明显式传参没有引入偏差，只是把默认链重写了一遍。

### P2：换一个中性的提示词，差异还在

| 配置 | 吉 | 凶 | 其他 | 合计 |
|---|---:|---:|---:|---:|
| 温度最后（min_p=0.25） | 166 | 134 | 0 | 300 |
| 温度最先（min_p=0.25） | 78 | 58 | 164 | 300 |

中性提示词下 `凶` 本来就不长尾，默认顺序里也能抽到（134/300），但「温度最先」把整体分布摊得更宽：凶掉到 58，其他候选涨到 164。

![对照实验：P1 两组结果 300/300 对比 91/53/156；P2 两组对照](./_sampling-order-minp-temperature/03-sweep-results.svg)

## 五、机制：阈值算在哪个分布上

`min_p` 的判定是 **保留 `p_i ≥ min_p × p_max`** 的候选。把 P1 的原始概率代进去：

| 顺序 | 判定算式 | 结论 |
|---|---|---|
| 温度在最后（llama.cpp 默认） | `p(凶)=0.11183`；阈值 `0.25 × 0.51845 = 0.12961` → `0.11183 < 0.12961` | **「凶」在温度生效前就被裁掉**，之后 T=3 怎么缩放，logits 已经是 `-inf` |
| 温度最先（`temperature` 放数组第一位） | 先按 `logits/3` 重算分布：`p(凶)/p(吉)` 从 `0.2157` 变成 `0.2157^(1/3)=0.5996`；阈值 `0.25 × p_max'` 下 `0.5996 ≥ 0.25` | **「凶」存活**，实测被抽到 53/300 |

`min_p` 只看「相对最大概率的比例」，温度则把整条分布**压平**——比值 `p_i/p_max` 越大，越容易过线。所以温度放在截断**前面**，等于先把门放宽；放在**后面**，门关得太早，后面怎么开灯都看不见被关在外面的候选。

控制组（`min_p = 0`，没有截断）两种顺序**逐 seed 完全相同**（300/300），这条直接证明：差异不是来自温度本身，而是来自「截断读的是哪个分布」。

![阈值算在哪个分布上：原始分布 0.11183 < 0.12961 被裁；先套 T=3 后比值 0.5996 过线](./_sampling-order-minp-temperature/04-threshold.svg)

## 六、落到工程上怎么说

| 场景 | 做法 | 依据 |
|---|---|---|
| 跨引擎对照/迁移评测 | 先查目标引擎的采样链顺序，别假设参数语义一致；固定 seed 复测 | llama.cpp 与 vLLM/Transformers 顺序相反 |
| 调高温度想救回根本没出现的候选 | 先看 `min_p`/`top_p`/`top_k` 阈值；在 llama.cpp 里把 `temperature` 移到 `samplers` 数组最前 | P1 温度最后时 300 次 0 中，温度最先 53 中 |
| 复现别人的采样结果 | 记下引擎版本、`samplers` 完整顺序（本机可从 `generation_settings.samplers` 读）、seed | 同一组数值先后顺序不同即不同分布 |
| 想要「随机但有偏」的抽签/文案 | 别只调温度；偏斜的长尾来自分布本身，阈值决定它能不能存在 | 原文 0.06% 的「凶」，默认设置下被推到 0% |

```json
// 本机复测温度最先的那一组请求（其余参数照抄即可复现）
{
  "prompt": "请只回答一个字：吉 或 凶。\n（上一次是吉）\n答案：",
  "n_predict": 1, "temperature": 3.0,
  "top_k": 0, "top_p": 1.0, "min_p": 0.25,
  "samplers": ["temperature", "top_k", "top_p", "min_p"],
  "seed": 0, "cache_prompt": true
}
```

## 七、证据边界

- **本机只测了 llama.cpp v1.3.0**（`f1abd29`）；vLLM、Transformers、Ollama 的「温度在前/在后」来自公开文章的所述与结论，我**没有**在这三个引擎上复测（本机没装）。本机的「温度最后」有源码 `common/common.h:274` 与响应里的 `generation_settings.samplers` 双证据。
- **参数只选了一组**：`temperature=3.0`、`min_p=0.25`、关闭 `top_k`/`top_p`。换阈值会把「裁不裁掉」的边界挪动（比如 `min_p` 调到 0.1，P1 的「凶」在默认顺序下就不被裁了）。
- **模型是 4-bit 量化的 Qwen4-35B-A3B**（0.11183/0.51845 的原始概率只代表这一对权重与提示词）；原文用的是 30B 4-bit 另一个模型，**两边数字不能横比**。
- **原文抽签 500+ 次那段没写温度参数**；文中另一张表把「平时设置」标为温度 1.0。我转述时按这两个口径分开写。
- **每组的 300 次**是同一提示词、seed 0…299 各一次；同一 seed 下交换顺序会得到不同 token——这本身就是「顺序改变采样」的证据（控制组里 min_p=0 时同 seed 结果相同）。
- 实验时服务端为单槽 `-np 1`、提示词全程命中缓存（`cache_n` 恒定），排除了缓存状态对结果的影响。
