# Components and Pages

> 组件与页面规范，基于 `src/components/` 与 `src/pages/` 的真实实现（2026-12 曜石暗舱 / 雾面托盘改版后）。

## 组件清单

| 组件 | 职责 |
|------|------|
| `BaseHead.astro` | SEO 元信息、RSS `<link>`、默认深色防闪烁脚本、`<ClientRouter />`（View Transitions） |
| `Header.astro` | 磨砂透明无底线顶栏（品牌、`首页`/`索引` 胶囊、`⌘K` 搜索触发、RSS、明暗切换） |
| `Footer.astro` | 无边框 colophon（品牌、导航、快捷键提示） |
| `NoteCard.astro` | 海报式封面卡片（支持 `lead` 大卡、收藏按钮、`transition:name` 封面跨页形变） |
| `NoteCoverImage.astro` | `astro:assets` 封面图封装，缺封面时回退占位 |
| `CommandPalette.tsx` | 全局 `⌘K`/`/` 搜索岛（`client:idle` + `transition:persist`），懒加载 `/search-index.json`，支持标题/标签/拼音匹配及快捷操作 |
| `TagCombobox.tsx` | 可搜索拼音的 314 标签弹层岛（`client:idle`），替代原生 `<select>`，通过事件与索引页同步 |
| `Lightbox.astro` | 预留的 GLightbox 组件；阅读页目前按 `astro:page-load` 动态初始化 GLightbox |
| `Giscus.tsx` / `Giscus.astro` | GitHub Discussions 评论，`mapping=pathname`（未在页面启用） |

## 页面与端点

- `src/pages/index.astro`：展舱式首页 — Hero + 统计胶囊、Top 8 高频主题原位筛选、Bento 3 封精选 + 9 封近期画廊矩阵（首屏直出 12 张封面）。
- `src/pages/notes/index.astro`：双态索引 — Top 5 标签胶囊 + `TagCombobox` + 收藏筛选 + 关键词/拼音搜索 + `列表 / 画廊` 视图切换（URL `?tag=&year=&q=&view=&saved=1` 双向同步），列表态支持桌面端悬停封面浮窗与 `j`/`k`/`Enter`/`Esc` 键盘导航。
- `src/pages/notes/[...slug].astro`：静默留白阅读页 — 顶部渐变进度条、复制链接与收藏、圆角封面放大角标、基于滚动位置的 Scroll-Spy 滑动指示目录、代码块语言栏与一键复制、`j`/`k` 跳节、`[`/`]` 翻篇、`NoteCard` 相关推荐。
- `src/pages/search-index.json.ts`：构建期静态索引，使用 `pinyin-pro` 预计算全拼与首字母，并对非 SVG 封面生成 `480px` WebP 缩略图。

## 数据与工具

- `src/lib/search.ts`：构建期拼音索引生成（仅服务端/端点导入，避免将 `pinyin-pro` 字典打进浏览器）。
- `src/lib/search-match.ts`：零依赖浏览器端搜索匹配器，供 `CommandPalette` 和 `TagCombobox` 复用。
- `src/scripts/site.ts`：共享客户端状态（明暗主题默认 `'dark'`、`localStorage` 收藏、Header 滚动态、指针聚光灯、`g+h`/`g+n` 跳转）。
- `src/lib/archive.ts` / `reading.ts` / `excerpt.ts` / `related.ts` / `date.ts`：原有归档、阅读时长、摘要、相关笔记与日期工具。

## 约定

- **视觉底座**：默认深色「曜石暗舱」（`#06090f` / `#0d121c` / 翠绿 `#34d399` + 天青 `#38bdf8`），浅色切换为「雾面托盘」（`#f4f5f2` / `#ffffff` 柔影卡）。全站禁用 `#111` / `#000` 粗分割线。
- **排印**：中文大标题 `letter-spacing: -0.02em`、`line-height: 1.24~1.28`，正文 `16px / 1.82`（`72ch`），元信息底线 `12px`（`0.75rem`），数字使用 `tabular-nums`。
- **动效**：统一 `prefers-reduced-motion: reduce` 降级；页面脚本监听 `astro:page-load` 并做防重复绑定，兼容 `<ClientRouter />`。
