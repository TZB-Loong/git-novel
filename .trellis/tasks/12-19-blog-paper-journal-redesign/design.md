# Design — 纸本杂志改版

## 1. 设计语言

### Palette (light)
| Token | Value | Usage |
|---|---|---|
| `--paper` | `#f4efe5` | page background |
| `--paper-deep` | `#ebe4d6` | soft blocks / table head |
| `--paper-elevated` | `#faf6ee` | reading surface |
| `--ink` | `#1c1916` | headings / primary text |
| `--ink-soft` | `#4a4338` | body text |
| `--ink-muted` | `#7d7466` | metadata |
| `--rule` | `#d8cebd` | hairlines |
| `--rule-strong` | `#b8ab95` | strong rules |
| `--vermilion` | `#a73927` | accent / seals / links |
| `--vermilion-soft` | `#f1dcd2` | tag backgrounds |

### Palette (dark)
Warm ink paper rather than neutral gray: `--paper:#171513`, `--paper-deep:#211e1a`, `--paper-elevated:#1e1b18`, `--ink:#ede7da`, `--ink-soft:#c9c1b2`, `--ink-muted:#958b7c`, `--rule:#3a342d`, `--vermilion:#d4634a`.

### Type
- Display / reading: `"Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "SimSun", Georgia, serif`
- UI: `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif`
- Metadata: `"SF Mono", "JetBrains Mono", ui-monospace, Menlo, monospace`
- No external webfont request: the site must render immediately on GitHub Pages and in mainland China. Songti SC / STSong gives the intended paper-journal voice on macOS; Source Han Serif / SimSun are fallbacks.

### Shape & depth
- Radius 0–3px, hairline rules, double rules for section breaks.
- Shadows almost removed; depth comes from paper blocks and rules, not elevation.

## 2. Page structure

### Header (`Header.astro`)
- Brand seal: square vermilion outline with 「夏」 instead of a filled black block.
- Brand name in serif; subtitle in mono uppercase.
- Nav items: 首页 / 目次; active state = vermilion underline.
- Theme toggle kept as accessible button.

### Footer (`Footer.astro`)
- Colophon layout: brand + 导航 + 版本信息 (Astro 5 / GitHub Pages / issue no.).
- Bottom line in mono with copyright, motto, and "SET IN SONG TI".

### Home (`src/pages/index.astro`)
1. `.masthead`: issue metadata row, serif display title, intro + stats + CTA.
2. `.frontpage`: 2-column — `.cover-story` (latest note, large cover + text) and `.issue-index` (4 recent notes as numbered rows).
3. `.topic-section`: top 8 tags as a numbered index with dotted leaders; links to `/notes/?tag=...`.

Data: `visibleNotes` (drafts excluded in prod), `sortedNotes` with covers, `latest`, `issueEntries = sortedNotes.slice(1,5)`, `topTags` (top 8).

### Archive (`src/pages/notes/index.astro`)
- `.archive-header`: kicker, title 「目次」, description, stats (total / years / latest).
- `.archive-controls`: year buttons (`全部`, each year with count), native `<select>` for all tags, search input. Sticky below header on desktop.
- `.archive-list`: one `.year-block` per year; year numeral sticky in a 140px left rail; rows are compact `.entry-row` with index / date / title+tags / 64×40 cover / arrow.
- JS filter: combines year + tag + query; updates `?tag=` (and `?year=`), result count, hides empty year blocks. Rows carry `data-year`, `data-tags`, `data-title`.
- No NoteCard grid on this page. `NoteCard.astro` stays for compatibility but is no longer rendered.

### Article (`src/pages/notes/[...slug].astro`)
- `.reading-header`: kicker with note number + reading time, title, date / reading time / tag count, tags.
- `.cover-figure`: cover + `.cover-caption` strip.
- `.reading-shell`: 220px TOC rail + 760px prose column.
  - TOC uses `<details open>`; inline script closes it on screens ≤ 960px on first load.
- `.reading-prose`: serif body, 1.08rem / 2.0 line-height, drop cap on first paragraph, vermilion accented headings, paper blockquotes, framed images, responsive tables, ink-dark code blocks.
- `.post-pager`: 2-column previous/next with top double rule.
- Reading progress bar remains, recolored vermilion.

## 3. Data helpers (TDD)
- `src/lib/archive.ts`
  - `groupByYear(entries)` → `{ year, entries }[]`, newest year first, preserves incoming order inside a year.
  - `collectTagCounts(entries)` → `[tag, count][]`, count desc, then locale order.
- `src/lib/reading.ts`
  - `estimateReadingMinutes(body)` → integer ≥ 1; CJK at 400 chars/min + Latin at 220 words/min, strips code fences / image syntax.
- Tests co-located: `archive.test.ts`, `reading.test.ts`.

## 4. Compatibility / risk
- Content schema and all note URLs untouched.
- `?tag=` contract preserved; `?year=` added.
- Theme storage key `theme` unchanged.
- Reverting is one `git revert` of the UI commit; no data migration.
- Risk: long Chinese titles on narrow rows — handled with `min-width:0`, wrapping (not ellipsis) for entry titles; clamp only inside cover cards.
- Risk: details TOC open state on desktop vs mobile — JS only closes on mobile; no-JS keeps it open (acceptable fallback).

## 5. Verification
- Unit tests: `npm test -- --coverage`.
- Build: `npm run build`.
- Browser screenshots: home / archive / article at 1440 and 390, light + dark.
- Manual checks: theme persistence, tag deep link, year+tag+search combination, mobile TOC toggle, keyboard focus.
