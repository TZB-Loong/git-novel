# Implement — 纸本杂志改版

## Ordered checklist

1. **Tests first (red)**
   - Add `src/lib/archive.test.ts` covering year grouping order/immutability, tag counts sort/tie-break.
   - Add `src/lib/reading.test.ts` covering CJK, Latin, mixed, code/image stripping, minimum 1 minute.
2. **Helpers (green)**
   - Implement `src/lib/archive.ts` and `src/lib/reading.ts` until tests pass.
3. **Global foundation**
   - Rewrite `src/styles/global.css` tokens, base typography, header/footer, all page sections; remove old green palette and card-grid styles; keep print/reduced-motion.
   - Update `Header.astro` (seal brand, 目次 nav) and `Footer.astro` (colophon).
   - Update `BaseHead.astro` theme-color values and `public/favicon.svg`.
4. **Home**
   - Rewrite `src/pages/index.astro`: masthead, cover story, issue index, topic index.
5. **Archive**
   - Rewrite `src/pages/notes/index.astro`: year-grouped rows, year nav, topic select, search, result count, empty state; client filter script preserves `?tag=`.
6. **Article**
   - Update `src/pages/notes/[...slug].astro`: kicker + reading time, cover caption, details TOC, new pager; keep GLightbox and progress bar.
7. **Responsive / dark QA**
   - Run dev server; screenshot 1440 and 390 for home/archive/article, light and dark.
   - Fix overflow, spacing, contrast, hover/focus issues.
8. **Quality gate**
   - `npm test -- --coverage`
   - `npm run build`
   - `git diff --check`
   - Review final diff for accidental content changes.
9. **Commit**
   - `style: redesign blog as a paper journal`

## Validation commands

```bash
npm test -- --coverage
npm run build
git diff --check
```

## Rollback

- UI-only change; `git revert <commit>` restores previous layout. No content or schema migration.
