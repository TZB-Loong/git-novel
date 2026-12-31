---
title: 6GB 显存跑 MiniMax-H3：能跑，但省下的是 CUDA 依赖，不是等待时间
pubDate: 2026-12-19
cover: notes/h3-ncnn-vulkan-6gb-minimax-h3/cover.svg
tags: [本地推理]
keywords: [MiniMax-H3, ncnn, Vulkan, AI 视频, 低显存, 开源项目]
draft: false
---

> **核心导读**：最近流传一个说法：6GB 显存能跑 MiniMax-H3。把 h3-ncnn-vulkan 的模型清单、显存预算和基准数字对完，我的判断更克制：6GB 只是最低门槛的入场券，真正的工程价值是它把 MiniMax-H3 从 CUDA/PyTorch 栈里拆了出来；代价是约 128GB 的下载、Vulkan 驱动和以小时计的等待。
>
> 这篇不是「6GB 卡出片教程」。项目文档提供可核查的数字，文章给的是判断：哪些是真门槛，哪些只是被顺口说轻了的条件。

## 一、先拆四个卖点：哪三个成立，哪一个被说轻了

围绕 h3-ncnn-vulkan 的四个常见卖点是：6GB 显存能跑、模型没有量化、Vulkan 跨厂商、不需要 CUDA/PyTorch/Python/FFmpeg。

这四条里，**三条成立得比听上去更硬，一条被说轻了**。

### 1.1 跨厂商和「不装 Python 栈」是真的

h3-ncnn-vulkan 用 ncnn 做推理框架、Vulkan 做 GPU 加速。ncnn 是轻量推理引擎，Vulkan 是跨平台的图形与计算 API，所以它在 Windows、Linux、macOS 上，AMD、Intel、NVIDIA 的显卡都有机会跑。

「不需要 CUDA/PyTorch/Python/FFmpeg」也不是营销话术：它发布的是独立可执行文件，模型权重是提前转换好的 ncnn 格式，推理链路里没有 Python 解释器和 PyTorch 运行时。这一点对旧卡用户比 6GB 更有意义——**你不需要先拥有一套能装 CUDA 12.x 的环境**。

### 1.2 没有量化，但也不是「无损魔法」

文本编码器和 DiT 用 BF16，视觉编码器和 VAE 用 FP32。模型没有压到 4-bit 或 8-bit，所以画质损失比量化路线小。

代价被转到两个地方：

- **权重流式加载**：权重不要求全部常驻显存，运行时按层从磁盘读入；
- **分块推理**：视频 VAE 按 tile 处理，避免一次性展开整段视频的中间张量。

所以它不是「把 128GB 模型压缩成 6GB」，而是「让 128GB 模型不在显存里同时存在」。显存省下来了，磁盘 I/O 和等待时间补上去。

### 1.3 6GB 是预算表上的可能性，不是基准卡

项目公开的基准测试用的是 RX 9060 XT（15,872 MiB 显存预算）和 RTX 3060（11,776 MiB），**两台测试卡的显存都高于 6GB**。6GB 能跑，是从项目的 VRAM 预算表推算出来的，不是基准测试里的实测结果。

这个区别很重要：如果你拿一张 6GB 卡直接套 832×480、243 帧，预算表上 5,760 MiB 看似能塞进去，实际还要叠加系统、Vulkan 驱动和运行时的额外占用，翻车概率不低。

## 二、6GB 的账：能落在哪些档位

项目文档给出的 VRAM 预算，是按「磁盘权重流式 + rough mode 0 + WebM 输出」估的规划值。挑对 6GB 最相关的几档：

| 输出分辨率 | 帧数 | 时长 | RAM 预算 | VRAM 预算 |
|---|---:|---:|---:|---:|
| 640×352 | 56 | 2.33 s | 1,408 | 1,408 |
| 640×352 | 124 | 5.17 s | 1,408 | 2,304 |
| 640×352 | 243 | 10.13 s | 1,408 | 3,712 |
| 832×480 | 56 | 2.33 s | 1,408 | 2,048 |
| 832×480 | 124 | 5.17 s | 1,408 | 3,584 |
| 832×480 | 243 | 10.13 s | 1,408 | 5,760 |

![不同分辨率与帧数的显存预算](./_h3-ncnn-vulkan-6gb-minimax-h3/02-memory-budget.svg)

把 6,144 MiB 当成 6GB 卡的实际上限，结论是：

- **能跑**：640×352 的 56/124/243 帧，832×480 的 56/124 帧，1280×736 的 56 帧；
- **贴着上限**：832×480 的 243 帧，预算 5,760 MiB，留给系统和驱动的余量已经不多；
- **别碰**：1024×1024 的 124 帧（7,424 MiB）、1280×736 的 124 帧（6,784 MiB）、1920×1088 的 56 帧（6,784 MiB）。

所以更准确的表述不是「6GB 能跑 MiniMax-H3」，而是「6GB 能跑 MiniMax-H3 的低分辨率、短片段档位」。

## 三、速度账：s/it 不是 6GB 卡的实测

项目公开的基准数据里，832×480、124 帧的 text-to-video，DiT transformer 第二步耗时是：

| 引擎 | RX 9060 XT | RTX 3060 |
|---|---:|---:|
| stable-diffusion.cpp（Vulkan）20261127 | 83.81 s/it | 375.59 s/it |
| h3-ncnn-vulkan 20261210 | 33.24 s/it | 78.50 s/it |

按这两个数，h3-ncnn 的单步耗时约是 stable-diffusion.cpp Vulkan 版的 1/2.5 和 1/4.8。这是 h3-ncnn 真正有说服力的地方：**同样的 Vulkan 路线，它把 DiT 的调度效率拉开了数倍。**

但别把这两个数直接当成 6GB 卡的预期。测试卡显存更大，权重分页压力更小；6GB 卡在相同分辨率下会把更多时间花在磁盘读权重上。我的判断是：**这两组数字是 6GB 卡的上界，不是平均值。**

FL2VA 的 rough mode 更能说明工程取舍。832×480、56 帧，RX 9060 XT：

| 模式 | s/it |
|---|---:|
| stable-diffusion.cpp（Vulkan）20261127 | 46.19 |
| rough-mode 0 | 18.31 |
| rough-mode 1 | 17.79 |
| rough-mode 2 | 16.73 |
| rough-mode 3 | 14.37 |

![FL2VA 不同 rough mode 的单步耗时](./_h3-ncnn-vulkan-6gb-minimax-h3/03-benchmark.svg)

从 rough-mode 0 到 3，单步耗时降了约 21.5%。这个收益不是白拿的：rough mode 越高，画面细节和稳定度越要打折。对本地试玩可以开，对成片交付要自己看效果再定。

## 四、最短上手路径

### 4.1 先把最小链路跑通

从项目发布页下载对应系统的压缩包，把模型目录放在可执行文件旁边：

```
h3-ncnn-vulkan
models/
    h3/
        text_encoder/
        transformer/
        vae/
        audio_vae/
        processor/
```

把包目录加入 PATH，先跑一条低分辨率测试：

```bash
export PATH="$PWD:$PATH"

h3-ncnn-vulkan \
  -p "A red ceramic teapot slowly rotates on a pale oak table in daylight." \
  -s 384,256 -f 56 -o test.webm
```

跑通之后再升档。我的建议顺序是：**384×256 / 56 帧 → 640×352 / 56 帧 → 640×352 / 124 帧 → 832×480 / 124 帧**。每升一档看显存峰值和耗时，不要直接上 832×480 / 243 帧。

### 4.2 首尾帧和参考素材

首尾帧：

```bash
h3-ncnn-vulkan -t fl2va -i first.png -i last.png \
  -p "The red ceramic teapot slowly turns cobalt blue." \
  -s 384,256 -f 124 -o keyframes.webm
```

多关键帧：

```bash
h3-ncnn-vulkan -t fl2va -i A.png -i B.png -i C.png -i D.png \
  -f 73 -f 90 -f 107 \
  -p "The teapot turns to the left." \
  -p "The teapot continues turning as it moves closer." \
  -p "The teapot completes the turn in close-up." -o joined.webm
```

参考图/音频（Ref2VA）需要额外的模型文件：

```bash
h3-ncnn-vulkan -t ref2va -i teapot.png --reference-audio tone.wav \
  -p "Using <Picture 1> as the reference, show the teapot rotating slowly. Use <Audio 1> as the sound reference." \
  --reference-short-edge 512 -s 384,256 -f 124 -o reference.webm
```

### 4.3 翻车时先查这三处

| 现象 | 先做什么 |
|---|---|
| Vulkan 初始化失败 | 更新显卡驱动，跑 `vulkaninfo --summary` 确认设备可见 |
| 显存不足 | 降 `-s`、降 `-f`，再考虑 rough mode |
| 磁盘空间不够 | 用 `H3_WEIGHT_TMPDIR` 指向另一块盘，预留几十 GiB |

## 五、我的判断：它适合谁

**适合**：手里有 6–8GB 显存的旧卡、至少 200GB 空闲硬盘、愿意用时间换空间的人；想在 AMD/Intel/NVIDIA 任意 Vulkan 设备上验证多模态生成链路的人；不想为一次实验装 CUDA/PyTorch 全套环境的人。

**不适合**：需要稳定出片、批量生产、1080p 长视频的人。对这些场景，租一张大显存卡或直接用托管服务，成本和时间都更可控。

这个项目最值得记住的不是「6GB」这个数字，而是它证明了一条路线：**大模型推理可以被拆成「轻量运行时 + 磁盘权重流 + 分块计算」，从而离开 CUDA/PyTorch 生态，落到更普通的 Vulkan 设备上。** 这条路线目前还很慢，但方向比参数表更有价值。

## 六、数据口径

文中性能数字来自该项目的公开文档和模型清单；关于 6GB 卡实际耗时、档位建议和适用人群的判断，是本文基于这些数据的分析，不是该项目的实测结论。
