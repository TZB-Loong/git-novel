# Components and Pages

> 组件与页面规范，基于 `src/components/` 与 `src/pages/` 的真实实现（2026-12 瑞士目录改版后）。

## 组件清单

| 组件 | 职责 |
|------|------|
| `BaseHead.astro` | SEO 元信息：canonical、`og:*`、`twitter:card`、favicon、主题色 |
| `Header.astro` | 站点导航（黑色方块品牌、首页/索引、明暗主题切换） |
| `Footer.astro` | 页脚 colophon（品牌、Index、版本信息） |
| `NoteCard.astro` | 可复用的索引卡片（封面、标题、日期、标签）；当前首页/归档不渲染 |
| `NoteCoverImage.astro` | `astro:assets` 封面图封装，缺封面时回退占位 |
| `Lightbox.astro` | 预留的 GLightbox 组件；阅读页目前内联初始化 GLightbox |
| `Giscus.tsx` / `Giscus.astro` | GitHub Discussions 评论，`mapping=pathname`（未在页面启用） |

## 页面结构

- `src/pages/index.astro`：索引式首页 — `.masthead` 刊头、`.cover-story` 封面故事、
  `.issue-index` 最新条目（4 条编号目录）、`.topic-section` 主题索引。
- `src/pages/notes/index.astro`：索引归档 — `groupByYear` 按年分组；`.archive-controls`
  使用主题 `<select>` + 标题/标签搜索 + 多年度时才出现的年份按钮；`.entry-row` 为无缩略图的紧凑索引行。
- `src/pages/notes/[...slug].astro`：阅读页 — `.reading-header`、`.cover-figure`、
  `.reading-shell`（桌面粘性目录 / 移动端 `<details>` 折叠）、`.reading-prose` 无衬线正文、
  `.post-pager` 上一篇/下一篇。

## 数据与工具

- `src/lib/archive.ts`：`groupByYear`（年份倒序、组内保持输入顺序）、`collectTagCounts`
  （按次数倒序、同次数按 locale 排序）。
- `src/lib/reading.ts`：`estimateReadingMinutes`（中文 400 字/分钟 + 英文 220 词/分钟，
  忽略代码块与图片语法，最少 1 分钟）。
- `src/lib/date.ts`：日期格式化、按日期排序、上一篇/下一篇。

## 约定

- React island 只有 `Giscus.tsx` 一个，通过 `client:idle` 懒加载；当前页面未挂载。
- Giscus 配置集中放 `src/lib/config.ts`；配置为空占位时不阻断构建。
- 图片经 `astro:assets` 构建期生成响应式缩略图，`<img>` 使用 `srcset`。
- 主题 token 全部集中在 `src/styles/global.css` 的 `:root` / `:root[data-theme="dark"]`；
  D 版使用 `--bg` / `--surface` / `--text` / `--border` / `--accent`，新组件禁止写死旧主题变量。
- 暗色模式：`data-theme` 由 `BaseHead.astro` 内联脚本在首屏前设置，Header 的
  `[data-theme-toggle]` 负责切换并写入 `localStorage.theme`。

## 未实现目标

`src/pages/gallery/` 与 `src/pages/articles/` 目录已建但无路由文件；相册索引页、
单相册页与 Lightbox 网格、文章集合页面按 `.trellis/legacy/specs/` 的目标状态补齐。
