---
name: textbook-cards
description: "Turn long interviews, deep-dive analyses, research reports, methodology guides, or dense articles into print-grade 3:4 micro-textbook card decks (1800x2400 PNG + borderless multi-page PDF + fixed-size dark press-proof overview). Deterministic HTML + CSS + SVG + Playwright rendering in Chinese and native English with two styles: (1) default — Greg Isenberg / Edward Tufte pure-white print textbook with #FFE45C highlighter spine, custom SVGs, three-line tables, and 5-type margin notes; (2) stickman-margin — crisp print body paired with auto-sketched pen-and-highlighter diagrams, humanist sans-serif margin notes, and a custom minimalist stick-figure persona generated from the user's uploaded photo or cartoon avatar. Use when asked to turn long content into textbook-style cards, Tufte/Greg-style micro-textbook decks, stickman-annotated study cards, or multi-page 3:4 carousel PDFs (做成教材风卡片 / Tufte 微教材图卡 / 火柴人眉批教材卡 / 3:4 多页图卡 PDF)."
---

# Print Micro-Textbook Card Studio (`textbook-cards`)

Transform dense, high-signal long-form material into publication-grade **3:4 micro-textbook card decks and borderless multi-page PDFs** ready for X Carousels, LinkedIn Documents, Xiaohongshu, and WeChat. All layouts use deterministic `HTML + CSS + SVG + Playwright` rendering with automated pixel verification.

- **Best for**: Interviews, post-mortems, research reports, product teardowns, frameworks, tutorials, and high-density essays.
- **Not for**: One-liner tweets or full-illustration comic cards.

## Step 1: Choose Style (Read Only What You Need)

Default to **`default`** when the user does not specify a style. Both styles scale naturally to the material's density (**strictly ≤ 18 pages**) and output `1800×2400` PNGs, a borderless multi-page `.pdf`, and a fixed-size dark press-proof overview.

| Style (`variant`) | Output & Aspect | Visual Character | Required References | Scripts |
| :--- | :--- | :--- | :--- | :--- |
| **`default`** (default) | `3:4` (`1800×2400`) PNG + **multi-page PDF** + dark overview (`3:4` & optional `1:1`) | **Greg / Tufte Print Micro-Textbook**: pure white paper, `#FFE45C` single-accent highlight spine, custom geometric SVGs, three-line tables, 5-type margin notes | [design-tokens.md](references/design-tokens.md) + [content-craft.md](references/content-craft.md) | `scripts/render_cards.js` + `scripts/render_overview.js` |
| **`stickman-margin`** | `3:4` (`1800×2400`) PNG + **multi-page PDF** + dark overview (`3:4` & optional `1:1`) | **Personal Stickman Margin-Note Textbook**: crisp print body & three-line tables on the left + auto-sketched pen/highlighter diagrams (`sketch_svg.js`) + humanist sans-serif margin notes + **the user's own stickman persona** with curved dashed arrows | [design-tokens.md](references/design-tokens.md) + [content-craft.md](references/content-craft.md) + [variant-stickman-margin.md](references/variant-stickman-margin.md) | `scripts/render_cards.js` (`variant: "stickman-margin"`) + `scripts/clean_transparent.js` + `scripts/render_overview.js` |

## Step 2 (Only for `stickman-margin`): Onboard or Reuse the User's Stickman Persona

Never invent or reuse someone else's personal character. Before generating `stickman-margin` cards:

1. **Check for an existing local stickman pack**: Ask or check whether the user already has a folder of transparent stickman PNGs (passed via `stickmanDir` in `cards_spec.json` or `--stickman-dir`). If so, reuse it directly and only generate 1–2 extra poses if the current topic calls for a specific new prop or action.
2. **Ask the user to upload a photo or cartoon avatar**: If no character pack exists yet, prompt the user to upload **1 clear portrait photo of themselves** or **1 cartoon avatar / mascot image** they want turned into a minimalist stick-figure version.
   - If the user has no image handy, offer two lightweight fallbacks: describe 1–2 simple traits (e.g., glasses, bob hair, cap) for a generic custom stickman, or switch to `default` style (pure print, no character).
3. **Lock 1 Master Anchor → Generate Page-Matched Poses**: Read [references/variant-stickman-margin.md](references/variant-stickman-margin.md) for the exact visual DNA, prompt constraints, two-step anchor workflow, and white-background transparency cleanup (`scripts/clean_transparent.js`). Always confirm the single Master Stickman pose with the user first, then generate transparent action poses anchored on it and save them to a reusable local folder.

## Five Non-Negotiable Floors

1. **Page Cap, Fixed Dimensions & Multi-Page PDF**: Natural page count up to **18 pages max** (enforced by script gate — never pad thin content). Every single card and the primary `3:4` dark overview lock to **`1800×2400`** (`1200×1600 @1.5x`); optional `1:1` square overview locks to `1800×1800`. `render_cards.js` automatically exports a borderless multi-page `.pdf` alongside the PNGs.
2. **Visual Cleanliness & Zero Filler Meta-Labels**: Strictly forbid rounded pill badges, thin colored chips, and decorative left accent bars. Never print self-describing format, style, or page-count filler labels anywhere on covers, inner pages, or overviews (e.g., `"Six-page field textbook"`, `"· 八页手绘眉批教材"`, `"实证精读"`, `"Swipe to read"`). Metadata and footers hold only factual source, author, or date. Keep headline line-height generous (`≥ 1.16–1.22`) and highlight padding balanced so `#FFE45C` blocks never stick together or clip descenders (`g / y / p`).
3. **6-Gate Automated Pixel Verification**: Every card must pass all `render_cards.js` gates (`scrollH === 1600`, `gapBeforeBottom` `18–42px`, `colDiff ≤ 14px`, zero table orphan words/characters, zero SVG text clipping, all images loaded). Every dark overview must pass `render_overview.js`'s anti-dead-void gate (`12px ≤ gapBetween ≤ 150px`).
4. **Topic-Specific Visuals & Action-Matched Characters**: Every SVG or hand-drawn concept visual must pass the **"cover the text and still guess the mechanism"** test — never reuse generic curves or filler icons. In `stickman-margin`, every pose, expression, prop, and curved arrow target must match that specific page's argument or emotion.
5. **Bundled True Fonts, Primary Facts & Preserved Title**: `render_cards.js` and `render_overview.js` auto-embed the bundled baseline-fixed `Charter` (4 weights, preventing highlighter baseline shift) and `DM Sans` fonts; CJK falls back to system serif/sans (`Songti SC` / `Noto Serif CJK SC`, `PingFang SC` / `Noto Sans CJK SC`). Verify names, numbers, and official quotes from primary sources before writing; rewrite English decks natively rather than literal translation; keep the original or user-given title by default unless the user approves an alternative.

## Execution Workflow

1. **Read Style References & Plan Structure**: Read `references/design-tokens.md` and `references/content-craft.md` (plus `references/variant-stickman-margin.md` for stickman decks). Decompose the source into a cover and independent decision chapters (≤ 18 pages total), assigning each page a genuine mechanism SVG and/or three-line table plus 4–6 non-repeating margin notes aligned horizontally with the left column.
2. **Prepare Custom Stickman Assets (`stickman-margin` only)**: Complete Step 2 above. Reference local stickman files via `src="{{STICKMAN:filename.png}}"` with `"stickmanDir": "/abs/path/to/pack"` in `cards_spec.json` (or `--stickman-dir`). Clean geometric SVGs are automatically converted into pen-and-highlighter hand-drawn illustrations by `scripts/sketch_svg.js` (disable per-SVG with `data-sketch="off"` or globally with `"sketchSvg": false`).
3. **Render Cards & Tune to 100% `[PERFECT]`**:
   ```bash
   node "<skill-root>/scripts/render_cards.js" --spec /tmp/cards_spec.json --out /tmp/out_cards [--stickman-dir /path/to/stickman-pack]
   ```
   Fix every `[TUNE]` diagnostic before proceeding:
   - `colDiff > 14`: adjust margin-note `margin-top` or tighten/add half a sentence in the right column.
   - `gapBeforeBottom > 42` or `< 18`: adjust SVG height, row spacing, or copy length so content lands cleanly above the bottom takeaway block.
   - `orphanCells` non-empty: widen that table column (`th style="width: ..."`) or tighten phrasing.
   - `svgClips` non-empty: widen `viewBox` or wrap/shorten SVG `<text>`.
4. **Render Fixed-Size Dark Press-Proof Overview**:
   ```bash
   node "<skill-root>/scripts/render_overview.js" --spec /tmp/overview_spec.json --out /tmp/out_cards
   ```
   For wide `4×2` (7–8 card) grids in `3:4`, supply `indexStrip` (3–4 factual metric anchors) to prevent a dead black void above the grid.
5. **Visual Inspection & Delivery**: Inspect the final `3:4` overview, key cards (cover and densest diagram/table pages), and optional `390px` mobile check image for line breaks, highlight centering, contrast, and clean stickman edges. Deliver the overview, numbered `01`–`0N` PNGs, and multi-page `.pdf` in a clean output directory (keeping temp JSONs in `/tmp`).
