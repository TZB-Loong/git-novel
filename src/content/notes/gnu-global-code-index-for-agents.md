---
title: 给 AI 编码 agent 装一个代码索引：GNU Global 在本机的实测
pubDate: 2026-12-06
cover: notes/gnu-global-code-index-for-agents/cover.svg
tags: [AI Agent, Coding Agent, 工程实践]
keywords: [GNU Global, 代码索引, 工具链]
draft: false
---

> **核心导读**：本机原先没有 `global` 记录。这次从零装了一遍 GNU Global 6.7，在 git-novel 的 `src` 副本上建索引，记录真实的命令、耗时和坑。
>
> 结论先说：**默认配置几乎不索引 TypeScript**——557 个文件只产出 16K 的 GTAGS，查 `toSlug` 查不到；切到 universal-ctags 并补上 `.ts/.tsx` 的 langmap 后，0.15 秒建完 232K 的库，定义能查到。但它只给定义，不给引用；TS 的引用还得靠 `rg`。
>
> 所以它不是 LSP 的替代品，而是一个很便宜的「符号入口」：让 agent 少读几个文件、少猜几个路径。

---

## 一、为什么 agent 需要一个符号索引

Agent 在代码库里找东西，通常只有两条路：

1. **文本搜索**：`rg "toSlug"`，把命中的文件都读一遍；
2. **符号索引**：`global -x toSlug`，直接拿到「定义在哪个文件、第几行」。

文本搜索的问题是噪声：`toSlug` 可能出现在定义、调用、测试、文档、注释里，agent 要读很多文件才能分清哪个是定义。上下文预算有限，读错文件的代价很高。

符号索引把「名字 → 文件:行号」这一步先做完，agent 只需要读那一个文件。GNU Global 就是这类工具里最老、最轻的一个。

## 二、第一次跑：默认配置几乎什么都没索引

安装很顺：

```bash
brew install global
global --version
# global (GNU Global) 6.7
```

它顺带装了 universal-ctags（后面会用到）。然后拿 git-novel 的 `src` 做测试：

```bash
cp -R /Volumes/ssd/git-novel/src /tmp/gtags-demo/src
cd /tmp/gtags-demo
gtags -v
```

建库只花了 **0.07 秒**，但数据库小得可疑：

```bash
ls -lh GTAGS GRTAGS GPATH
# GTAGS   16K
# GRTAGS  16K
# GPATH   96K
```

查一个确定存在的函数：

```bash
global -x toSlug
# 没有输出
```

`toSlug` 就在 `src/lib/slug.ts` 第 9 行，`global` 却查不到。原因不是工具坏了，而是**默认配置的 langmap 里没有 TypeScript**：`default` label 只挂了 C/C++/Java/PHP/Yacc/asm 这些原生解析器，TS 文件根本没进索引。

557 个文件里，真正是 TS/TSX/Astro 的只有 21 个，其余是 SVG、图片和 Markdown。索引小，不只是因为语言没覆盖，也因为大部分文件本来就不是代码。

## 三、修复：切 universal-ctags，补 TS langmap

Homebrew 已经把 universal-ctags 装好了，它在 `gtags.conf` 里对应 `universal-ctags` 这个 label。问题是这个 label 的 langmap 也没有 TypeScript。

做法是复制一份配置，在 `universal-ctags` 段里补两组配置（langmap + parser）：

```conf
:langmap=JavaScript\:.js.jsx:\
:langmap=TypeScript\:.ts.tsx:\
:gtags_parser=JavaScript\:$ctagslib:\
:gtags_parser=TypeScript\:$ctagslib:\
```

然后指定配置重建：

```bash
GTAGSCONF=./gtags.conf GTAGSLABEL=universal-ctags gtags -v
# real 0.15s
```

结果：

| 指标 | 默认 | 补丁后 |
|---|---:|---:|
| 建库耗时 | 0.07s | 0.15s |
| GTAGS | 16K | 232K |
| `global -x toSlug` | 空 | 命中 |
| 解析语言 | C/C++/Java/PHP | + TS/TSX/JS |

现在能查到定义了：

```bash
global -x toSlug
# toSlug  9  src/lib/slug.ts  export function toSlug(filename: string): string {
```

给 agent 用的时候，加 `-a` 输出绝对路径，省得它再拼工作目录：

```bash
global -a -x toSlug
# toSlug  9  /private/tmp/gtags-demo/src/lib/slug.ts  export function toSlug(...)
```

这一步是整个过程中最重要的坑：**工具本身没问题，默认配置不覆盖你的语言**。装完先拿一个已知符号试一下，查不到就别急着接进 agent。

![GNU Global 的四个步骤：装、跑、补配置、接 agent](./_gnu-global-code-index-for-agents/01-setup-path.svg)

## 四、能力边界：定义可以，引用不行

补好配置后，逐项测了一遍：

- **定义（`-x`）**：TS 可用。
- **文件级搜索（`-g`）**：可用，列出包含某个字符串的文件。
- **引用（`-r`）**：C 可用；TS 不可用。
- **Astro**：不可用，ctags 不认 `.astro`。
- **增量更新（`-i`）**：可用，加一个函数后 0.10 秒完成，能查到新符号。

![能力边界：定义可以，引用不行](./_gnu-global-code-index-for-agents/02-capability.svg)

引用这一条最容易被误解。我用一个 C 文件做了对照：

```c
int add(int a, int b) { return a + b; }
int main(void) { return add(1, 2); }
```

`global -x add` 给出定义，`global -r add` 给出 `demo.c`——C 的引用是可查的。但同一个 `global -r toSlug` 在 TS 项目里没有输出，因为 universal-ctags 插件只产定义，不产引用。

还有一个细节：增量更新时 universal-ctags 会打印一条 TOML 解析器警告，但不影响索引结果。

**我的判断**：对 TS/JS 项目，引用查询应该交给 tsserver / LSP；GNU Global 的定位是「定义入口」和「文件级定位」，不是完整的代码智能。

## 五、给 agent 的接法

不要直接把 `gtags` 塞进 prompt。更实用的做法是包一个小 CLI，只暴露三个动作：

```bash
#!/usr/bin/env bash
# code-index: def <symbol> | files <pattern> | refs <symbol>
set -euo pipefail
export GTAGSCONF="$HOME/.config/gtags/gtags.conf"
export GTAGSLABEL=universal-ctags

case "${1:-}" in
  def)   global -a -x "$2" ;;
  files) global -a -g "$2" ;;
  refs)  global -a -r "$2" 2>/dev/null || true
         rg -n --no-heading "$2" . || true ;;
  *) echo "usage: code-index def|files|refs <arg>" >&2; exit 2 ;;
esac
```

Agent 的使用规则可以写成三句话：

1. 先 `def`，拿到定义文件，只读那一个文件；
2. `def` 没命中，再 `files` 找候选文件；
3. 查引用时，C/C++/Java 用 `refs`，TS/JS 直接用 `rg`，不要假设索引里有引用。

另外两件事：

- **索引目录不要进仓库**：`GTAGS`、`GRTAGS`、`GPATH` 加进 `.gitignore`，或者用 `--gtagsdir` 放到仓库外。
- **刷新时机**：全量重建在这个仓库是 0.15 秒，可以在每次任务前跑；monorepo 不一定这么便宜，改成文件保存后 `gtags -i`。

## 六、什么时候不该用

- **TS/JS 的引用查询**：tsserver / LSP 更准，GNU Global 只给定义。
- **Astro、Vue、Svelte 这类单文件组件**：ctags 解析质量不稳定，别指望。
- **monorepo**：先测全量建库时间和库大小，再决定要不要接。
- **一次性搜索**：`rg` 够了，没必要为一次查询建索引。
- **agent 已经有 LSP 工具**：不要再加一层索引，维护两套符号来源会打架。

## 七、结论

GNU Global 的优点是便宜、快、无依赖：装完 0.15 秒建库，查询 0.00 秒返回，非常适合做 agent 的「符号入口」。

但它有三个明确边界：

1. **默认配置不覆盖你的语言**，装完必须拿已知符号验一次；
2. **ctags 插件只产定义**，TS 的引用查不到；
3. **不是 LSP**，复杂重构、类型跳转不要指望它。

如果只做一件事：**先补 langmap，再用 `global -a -x` 查一个你确定的符号。** 查得到，再接进 agent；查不到，先解决语言覆盖，不要怪模型。

---

## 参考资料

- GNU Global 官方文档：<https://www.gnu.org/software/global/>
- Homebrew formula：`brew info global`（本机安装版本 6.7）
- universal-ctags：<https://github.com/universal-ctags/ctags>
- 本机实测环境：macOS（Apple Silicon）、Homebrew 7.0.19、GNU Global 6.7、universal-ctags 6.2.1；索引对象为 git-novel `src` 副本（557 个文件，其中 21 个 TS/TSX/Astro）。

**说明**

- 建库耗时、库大小、查询结果是本机单次实测，不是跨机器基准。
- `gtags.conf` 的补丁只针对 TypeScript/JavaScript；其他语言按同样方式加 langmap 和 parser。
- 文中 `global -r` 的 C 对照是独立小样例，不是 git-novel 仓库内容。
- 本机原先没有 `global` 的安装或使用记录，本文记录的是这次从零安装并运行的过程。