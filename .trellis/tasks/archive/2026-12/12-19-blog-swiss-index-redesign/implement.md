# Implement — Swiss index

1. Create task, write planning artifacts (done).
2. Rewrite `src/styles/global.css` to D tokens/layout; keep class names used by pages; remove serif/drop-cap/paper styling.
3. Update `Header.astro`, `Footer.astro`, `BaseHead.astro`, favicon, default OG SVG/PNG for D.
4. Update `src/pages/index.astro` copy/labels for D masthead and index.
5. Update `src/pages/notes/index.astro` copy and remove cover thumbnails from entry rows.
6. Update `src/pages/notes/[...slug].astro` (drop cap removal is CSS; labels stay).
7. Run tests, `npx tsc --noEmit`, `npm run build`; screenshot 1440/390 light/dark; fix issues.
8. Commit `style: switch blog to swiss index layout`.
