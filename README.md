# git-novel

基于 Astro 5 的个人图文笔记博客，部署在 GitHub Pages。站点采用白底、无衬线、严格网格的
索引式布局：首页刊头、封面故事与最新条目，`/notes/` 索引归档，以及单栏阅读页。

## 本地开发

```bash
npm install
npm run dev      # http://localhost:4321/
npm run build    # 输出到 dist/
npm run preview  # 预览构建结果
npm test         # 运行 Vitest 单测
npm run test:coverage
```

## 添加内容

### 图文笔记

在 `src/content/notes/` 新建 `.md` 文件。带 `cover` 字段的笔记会出现在首页与 `/notes/` 索引：

```yaml
---
title: 笔记标题
pubDate: 2024-03-20
cover: notes/my-cover.jpg   # 相对 src/assets/ 的路径
---

正文...
```

封面图片放在 `src/assets/notes/`。

## 部署

1. 在 GitHub 仓库 Settings → Pages → Source 选择 "GitHub Actions"。
2. 启用 Discussions（Settings → General → Features → Discussions）。
3. `astro.config.ts` 的 `site` 固定为 `https://tzb-loong.github.io/git-novel`，`base: '/git-novel'`；仓库不保留 `public/CNAME`，由 GitHub Pages 原生地址承载。
4. （可选）配置 Giscus 评论：
   - 访问 https://giscus.app，填入仓库信息生成 `data-repo-id` 与 `data-category-id`。
   - 把得到的值填入 `src/lib/config.ts` 的 `rawGiscus` 对象。
5. 推送 main 分支，GitHub Actions 自动构建部署到 `https://tzb-loong.github.io/git-novel/`。

## 测试

- Vitest 覆盖 `src/lib/*.ts` 与 `src/content/config.ts`，覆盖率 ≥ 80%。
- `.astro` 组件不在单测范围（静态站点 UI 层豁免），通过 `npm run build` 验证。
- CI 在 build 前运行 `npm test -- --coverage`，失败阻断部署。

## 目录结构

见 `docs/superpowers/specs/2026-06-24-astro-blog-foundation-design.md` 第 2 节。

## 内容模型

当前只有 `notes` 内容集合。frontmatter 需要 `title` 与 `pubDate`，可选 `cover`、`tags`、`draft`。图片正文放在 `src/content/notes/_<note-name>/`，封面放在 `src/assets/notes/`。
