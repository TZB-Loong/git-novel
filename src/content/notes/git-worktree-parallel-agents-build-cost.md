---
title: 两棵树并行跑 Agent：git worktree 共享 501 MiB 对象库，代价是每棵树一份依赖
pubDate: 2026-12-24
cover: notes/git-worktree-parallel-agents-build-cost/cover.svg
tags: [多 Agent, 工程实践, 一手实测]
keywords: [git, worktree, 并行, 构建成本, 磁盘账本]
draft: false
---

> **核心导读**：让两个 AI Agent 同时改代码，最容易被忽略的一道坎不是模型、不是上下文，是**构建产物目录会打架**。两个进程同时往同一个 `dist/` 写，谁后跑谁覆盖。`git worktree` 是这个问题最干净的答案：一个对象库，多份工作区。但它省下的和它花掉的并不对称——这篇是实测账：第二棵树只多占 **156K** 的 git 元数据，却要多付 **237M 依赖 + 96M 产物**；并行构建几乎免费（2.4s / 1.9s，12 核无排队），真正的门槛是冷启动那两笔（9.6s 装依赖 + 15.6s 首次构建）。

站内 [多 Agent 团队不是多开窗口](/notes/orca-multi-agent-bot-project/) 讲的是 Bot 与 Project 的分工与成本闸门，那篇停在"该怎么组织工作"。这一篇往下挖一层，到 Git 的文件系统结构：**两台 Agent 并行跑，底下到底共享了什么，又各付了什么。**

---

## 一、先看现在这台机器上有什么

不是假设场景。本机此刻就有两棵树：

```bash
$ git worktree list --porcelain
worktree /Volumes/ssd/git-novel
HEAD c75de6fd450aec69f120fe3e5c3d4a0623338299
branch refs/heads/main

worktree ~/orca/workspaces/git-novel/main-2
HEAD 6d47a18ab7af083e4e80cde57590c02dda07308a
branch refs/heads/main-2
```

两条关键信息：分支不同（`main` / `main-2`），提交不同（`c75de6f` / `6d47a18`）。同一个仓库，两套工作区。

再看磁盘：

```bash
$ du -sh .git .git/objects .git/worktrees node_modules dist
517M   .git
516M   .git/objects
156K   .git/worktrees
282M   node_modules
98M    dist

$ git count-objects -vH | grep size-pack
size-pack: 501.63 MiB
```

第二棵树的 git 元数据只有 **156K**——它就一个目录，里面装着这棵树的 `HEAD`、`index`、`commondir` 之类的指针文件。真正贵的东西（对象库 501.63 MiB）只有一份，两棵树读同一个。

![worktree 到底共享什么、不共享什么](./_git-worktree-parallel-agents-build-cost/01-what-is-shared.svg)

---

## 二、共享与不共享的完整清单

| 路径 | 共享？ | 实测体积 | 后果 |
|---|---|---|---|
| `.git/objects/` | **共享** | 501.63 MiB | 历史、blob、tree、commit 只有一份 |
| `.git/refs/` | **共享** | 小 | 分支引用并列，互不干扰 |
| `.git/config` | **共享** | 小 | remote、user 配置一份 |
| `.git/hooks/` | **共享** | 小 | 钩子脚本两棵树都生效 |
| `.git/info/exclude` | **共享** | 小 | 本地忽略规则一份 |
| `.git/worktrees/<id>/` | 每树一份 | 156K | HEAD、index、ORIG_HEAD 等指针 |
| 工作区文件 | 每树一份 | 约 62M 源码 | 完整第二份 |
| `node_modules/` | **每树一份** | 282M / 237M | 被 gitignore，不跟着走 |
| `dist/` | **每树一份** | 98M / 96M | 构建产物，天然隔离 |
| 构建缓存（`.astro`、`.vite`） | 每树一份 | 不算大 | 冷启动重来 |

第 8、9 行就是全部成本所在。这也是它和"多开分支 + `git stash`"的本质区别：**worktree 隔离的是工作区而不是引用**，所以依赖和产物天然各有一份——既能并行构建，也必须各付一份体积。

反过来，如果你只是想切过去改几行、不同时构建，用 `git switch` 就够，不必开树。判断依据只有三条：

![该开 worktree 还是该开分支：判断表与冲突处置](./_git-worktree-parallel-agents-build-cost/04-decision-table.svg)

1. **是否要同时构建**——同时构建就必须开树，`dist` 会打架。
2. **是否要同时改同一个文件的同一区域**——是的话别并行，worktree 不解决语义冲突，只把它推后。
3. **是否需要同时持有不同依赖版本**——需要就开树，`node_modules` 天然隔离，不用切版本。

---

## 三、建树与装依赖的真实耗时

这次是在第二棵树上从零开始的完整过程：

```bash
# 建树（在已有仓库里）
$ git worktree add -b feat-x ../wt-feat-x main
Preparing worktree (new branch 'feat-x')

# 第二棵树没有 node_modules（gitignore 的东西不会带过去）
$ ls $WT/node_modules 2>/dev/null | head -1
# （空）

# 装依赖
$ cd $WT && time npm ci
added 623 packages, and audited 624 packages in 8s
231 packages are looking for funding
real 9.60
user 3.53
sys 3.67

$ du -sh node_modules
237M
```

注意 `npm ci` 的 `user 3.53s` 与 `real 9.60s` 的差值：绝大部分时间在等网络与解压，不在算。这也是为什么第二棵树的安装成本看起来"不算贵"但有下限——**9.6 秒是这台机器在这个网络下的地板价**。

然后首次构建：

```bash
$ cd $WT && time npm run build
[build] 78 page(s) built in 2.42s
[build] Complete!
real 15.62
user 47.46
sys 1.43
```

`real 15.62s` 对 `user 47.46s`——三个多核并行，说明冷缓存构建是能吃满多核的。与此对照，主树在删掉 `dist` 和构建缓存之后的冷构建：

```bash
$ rm -rf node_modules/.astro node_modules/.vite dist
$ time npm run build
[build] 78 page(s) built in 2.42s
[build] Complete!
real 14.63
user 49.16
sys 1.45
```

两棵树的冷构建几乎一样：14.63s 与 15.62s。这个一致性说明**构建成本只跟内容有关，跟树无关**——worktree 不会让你的构建变慢，它只是要你再付一次冷启动。

热缓存构建就便宜得多：

```bash
$ time npm run build          # 第二次起
[build] 78 page(s) built in 2.42s
real 3.43
user 2.81
sys 0.81
```

---

## 四、并行构建：真的是并行

关键问题是"两棵树同时构建会不会互相拖"。做法是两边同时起：

```bash
# 一条命令里并发跑两边，各自计时
( cd /Volumes/ssd/git-novel      && time npm run build > /tmp/a.log 2>&1 ) &
( cd $WT                        && time npm run build 2>&1 | tail -3 ) &
wait

# 树 A: real 2.40  user 2.89  sys 0.71
# 树 B: real 1.94  user 2.68  sys 0.73
```

两边都是热缓存，各自 2.4s / 1.9s，与单树热构建的 3.43s 同一量级，甚至更快（缓存命中的运气）。**12 核的机器上，两棵树并行构建没有排队**。

![构建耗时：冷缓存是并行的真门槛，热缓存几乎免费](./_git-worktree-parallel-agents-build-cost/03-build-timeline.svg)

完整账本：

| 场景 | real | user | sys |
|---|---|---|---|
| 树 A 冷缓存 | 14.63s | 49.16s | 1.45s |
| 树 B 冷缓存 | 15.62s | 47.46s | 1.43s |
| 树 A 热缓存 | 3.43s | 2.81s | 0.81s |
| 两树同时（均热） | 2.40s / 1.94s | 2.89 / 2.68s | 0.71 / 0.73s |
| `npm ci`（树 B） | 9.60s | 3.53s | 3.67s |

结论：**并行的边际成本在热态下接近于零，在冷态下等于"再装一遍 + 再构建一遍"**。所以真正要优化的不是并行本身，而是"别频繁销毁重建 worktree"。

---

## 五、磁盘账：净增 333M

![磁盘账：开第二棵树到底多花了多少](./_git-worktree-parallel-agents-build-cost/02-disk-ledger.svg)

| 项 | 体积 | 是否随树数线性增长 |
|---|---|---|
| `.git/objects`（共享） | 501.63 MiB | **否** |
| `.git/worktrees`（每树） | 156K | 是（但可忽略） |
| 源码 + public（每树） | 约 62M | 是 |
| `node_modules`（每树） | 237–282M | 是 |
| `dist`（每树） | 96–98M | 是 |

开第二棵树净增 **约 333M**（依赖 237M + 产物 96M），第三棵树再加约 330M。共享的 501 MiB 历史一分钱不用再付。

这个数字对 SSD 不值一提，但它引出一个更重要的推论：**worktree 的成本模型是"每棵树一份依赖"，所以工作区数量应该按"同时活跃的构建需求"来定**，而不是"按分支数"来定。有二十个分支不需要二十棵树；同时只跑两个 Agent 就用两棵。

省下来的那部分也有办法：

```bash
# 依赖复用（pnpm 的内容寻址存储天然跨树去重）
pnpm install --store-dir ~/.pnpm-store

# 或者 npm 走缓存：第二棵树安装会命中本地 cache，但没有硬链接去重
npm ci --prefer-offline

# 产物别提交、别备份：dist 每树一份是预料之中，不进任何同步目录
cat .gitignore | grep -E '^(dist|node_modules|\.astro)$'
```

---

## 六、四个必踩的坑

**坑一：同一个分支不能在两棵树同时 checkout。**

```bash
$ git worktree add ../wt-dup main
fatal: 'main' is already checked out at '/Volumes/ssd/git-novel'
```

这是保护机制，不是 bug。要并行就开新分支，或者用 `--detach` 挂一个游离 HEAD。

**坑二：钩子在每棵树都跑。**

`.git/hooks/` 是共享的，`pre-commit` 里放的耗时脚本会在两棵树里各跑一遍。并行时这会让"两棵树同时提交"变成"两个慢钩子同时跑"。修法是把耗时检查挪到 CI，本地钩子只留 lint 级别的。

**坑三：构建缓存不在版本里。**

`.astro`、`.vite`、`dist` 都在 `node_modules/` 下或干脆被 ignore，`git worktree add` 不会带过去。所以新树的第一次构建一定是冷的——这就是上表里那 15 秒的来源。

**坑四：remove 之前必须先 commit。**

```bash
$ git worktree remove ../wt-feat-x
fatal: '../wt-feat-x' contains modified or untracked files, use --force to delete it
```

未提交的改动会被拒绝删除。这是好事——但意味着**清理流程要先确认那棵树是干净的**。目录被手动 `rm -rf` 掉之后，用 `prune` 清残留：

```bash
git worktree prune        # 清掉落单的元数据
git worktree list         # 确认只剩需要的
```

---

## 七、给 Agent 用的最小纪律

把 Agent 放进 worktree，需要的不只是创建命令，是三条纪律：

1. **一棵树一个分支，一棵树一个 Agent。** 不要两个 Agent 共享一棵树——那样等于没开 worktree，`dist` 和 `index` 还是打架。
2. **树的生命周期比任务长一点。** 别一个任务建一次树，冷启动那两笔（9.6s + 15.6s）会被反复付。让树活过一个 feature 的周期。
3. **合并回主树的时机由人定，不由 Agent 定。** 并行改完之后冲突是语义级的，worktree 帮不上忙。这里需要的是前一篇讲的"编码与验证物理隔离"，而不是 git 命令。

一条可直接粘贴的日常流水：

```bash
#!/usr/bin/env bash
# 给一个新 Agent 准备独立工作区
set -euo pipefail
BRANCH="${1:?用法: spawn-tree <branch>}"
WT="../wt-${BRANCH}"

git worktree add -b "$BRANCH" "$WT" main
( cd "$WT" && npm ci && npm run build )

echo "工作区: $(cd "$WT" && pwd)"
echo "分支  : $(git -C "$WT" rev-parse --abbrev-ref HEAD)"
echo "净增  : $(du -sh "$WT/node_modules" "$WT/dist" | awk '{s+=$1} END {print s"M 量级"}')"

# 收尾（确认已提交后）
# git worktree remove "$WT" && git worktree prune
```

---

## 八、这件事的位置

`git worktree` 不是新东西，它是 Git 2007 年就有的功能。它被重新拿出来，是因为 Agent 把"并行改代码"从人的习惯变成了机器的常态——人同时改两块代码是罕见的，两个 Agent 同时跑是默认设置。

而它解决的是一个非常窄的问题：**文件系统级的工作区隔离**。它不解决：

- 语义冲突（两处改动指向同一个函数的不同理解）
- 依赖版本漂移（两棵树各自升级了不同次版本）
- 构建产物的一致（两棵树各自的 `dist` 都合法，但只有一份能上线）

所以它的正确位置是"并行执行的地基"，上面那层仍然要人来管。地基便宜（156K 元数据 + 333M 工作区）、并行几乎免费（热态 2.4s / 1.9s）、冷启动有固定价格（约 25 秒一次）。把这三个数记住，就不会拿它去解决它解决不了的问题。
