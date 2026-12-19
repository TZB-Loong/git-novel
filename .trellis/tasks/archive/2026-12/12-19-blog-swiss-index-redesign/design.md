# Design — Swiss index

## Tokens

Light: `--bg:#fbfbf9`, `--surface:#fff`, `--surface-soft:#f2f2ee`, `--text:#111`, `--text-soft:#3d3d3d`, `--text-muted:#767676`, `--border:#e2e2dd`, `--border-strong:#111`, `--accent:#e84e1b`, `--accent-soft:#fbe9e2`.

Dark: `--bg:#0d0d0d`, `--surface:#141414`, `--surface-soft:#1b1b1b`, `--text:#f3f3ef`, `--text-soft:#c8c8c2`, `--text-muted:#8d8d86`, `--border:#2a2a28`, `--border-strong:#f3f3ef`, `--accent:#ff5a24`.

Type: Helvetica Neue / Inter / PingFang SC sans for all display and body; SF Mono for metadata. Radius 0–2px, 1px rules, no shadows (except none), no texture.

## Layout

- Header: black square brand mark with white 夏; nav active orange underline.
- Home: top utility bar; 2-column masthead; 2-column frontpage (cover story 1.4fr / index 0.6fr); theme index 2 columns.
- Archive: large title, stats, filter bar; 120px year rail + index rows (number/date/title+tags/arrow), no thumbnails.
- Article: 920px header, cover figure with 1px border, 200px sticky TOC + 760px sans prose; no drop cap; mobile details closed by JS.
- Footer: black top rule, mono labels, "SET IN HELVETICA".

## Compatibility

Same routes, content schema, `?tag=` deep link and `localStorage.theme`. A implementation remains in git history; D is a new commit on top.
