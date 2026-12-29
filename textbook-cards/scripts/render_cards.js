#!/usr/bin/env node
/**
 * textbook-cards: Deterministic 3:4 (1200x1600 @1.5x = 1800x2400) card renderer, PDF exporter & 6-gate pixel verifier.
 * Supports variants: "default" (Greg/Tufte print textbook) and "stickman-margin" (custom stickman margin-note textbook).
 *
 * Usage:
 *   node render_cards.js --spec /path/to/cards_spec.json --out /path/to/out_dir [--stickman-dir /path/to/stickman_pack]
 *
 * Spec JSON schema:
 * {
 *   "variant": "default" | "stickman-margin",        // default: "default"
 *   "stickmanDir": "/abs/or/relative/stickman_pack", // optional folder for {{STICKMAN:filename.png}} resolution
 *   "lang": "zh" | "en",
 *   "bookTitle": "Build AI Products: Less Structure, More Intelligence",
 *   "sourceText": "Source: Primary Interview / Research Report (2026)",
 *   "bottomLabel": "Key Takeaway",                   // defaults: zh "核心判断" / "划重点", en "Key Takeaway"
 *   "forbiddenRegex": "",                            // optional regex string checked on rendered text
 *   "pages": [
 *     {
 *       "filename": "01-cover.png",
 *       "type": "cover",
 *       "bodyHtml": "..."                            // supports {{STICKMAN:stickman_yellow_slash.png}} auto-inlining
 *     },
 *     {
 *       "filename": "02-ch1.png",
 *       "type": "chapter",
 *       "pgNum": 2,
 *       "chNum": 1,
 *       "chTitle": "Product Boundaries: Split Work from Life",
 *       "chShortLabel": "Product Boundaries",
 *       "bodyHtml": "<div class=\"row\">...</div>...",
 *       "bottomText": "Two-line sharp takeaway..."
 *     }
 *   ]
 * }
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { SKETCH_BROWSER_FN, inlineLocalImages, findSystemChromeFallback } = require('./sketch_svg');

const SKILL_ROOT = path.resolve(__dirname, '..');
const DEFAULT_STICKMAN_DIR = path.join(SKILL_ROOT, 'templates', 'stickman');
const FONTS_DIR = path.join(SKILL_ROOT, 'templates', 'fonts');
const STICKMAN_CACHE = new Map();
let CHARTER_CSS_CACHE = null;

function getBundledCharterCss() {
  if (CHARTER_CSS_CACHE !== null) return CHARTER_CSS_CACHE;
  const specs = [
    { file: 'Charter-Regular.otf', weight: 400, style: 'normal' },
    { file: 'Charter-Bold.otf', weight: 700, style: 'normal' },
    { file: 'Charter-Italic.otf', weight: 400, style: 'italic' },
    { file: 'Charter-BoldItalic.otf', weight: 700, style: 'italic' },
  ];
  const rules = [];
  for (const s of specs) {
    const fp = path.join(FONTS_DIR, s.file);
    if (!fs.existsSync(fp)) continue;
    const b64 = fs.readFileSync(fp).toString('base64');
    rules.push(
      `@font-face { font-family: "Charter"; src: url("data:font/otf;base64,${b64}") format("opentype"); font-weight: ${s.weight}; font-style: ${s.style}; font-display: block; }`
    );
  }
  const dmPath = path.join(FONTS_DIR, 'DMSans[opsz,wght].ttf');
  if (fs.existsSync(dmPath)) {
    const dmB64 = fs.readFileSync(dmPath).toString('base64');
    rules.push(
      `@font-face { font-family: "DM Sans Official"; src: url("data:font/truetype;base64,${dmB64}") format("truetype"); font-weight: 300 800; font-style: normal; font-display: block; }`
    );
  }
  CHARTER_CSS_CACHE = rules.join('\n');
  return CHARTER_CSS_CACHE;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--')) {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[k.slice(2)] = next;
        i++;
      } else {
        args[k.slice(2)] = true;
      }
    }
  }
  return args;
}

function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    'playwright',
    path.join(os.homedir(), 'node_modules/playwright'),
    '/usr/local/lib/node_modules/playwright',
    '/opt/homebrew/lib/node_modules/playwright',
  ].filter(Boolean);

  for (const c of candidates) {
    try {
      return require(c);
    } catch (_) {}
  }
  throw new Error('Playwright module not found. Install playwright (`npm install playwright`) or set PLAYWRIGHT_PATH.');
}

function findChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const cacheRoots = [
    path.join(os.homedir(), 'Library/Caches/ms-playwright'),
    path.join(os.homedir(), '.cache/ms-playwright'),
  ];
  for (const root of cacheRoots) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs.readdirSync(root).filter(d => d.startsWith('chromium')).sort().reverse();
    for (const d of dirs) {
      const base = path.join(root, d);
      const probes = [
        path.join(base, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'),
        path.join(base, 'chrome-headless-shell-mac-x64/chrome-headless-shell'),
        path.join(base, 'chrome-headless-shell-linux/chrome-headless-shell'),
        path.join(base, 'chrome-linux/chrome'),
        path.join(base, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
      ];
      for (const p of probes) {
        if (fs.existsSync(p)) return p;
      }
    }
  }
  return findSystemChromeFallback();
}

function getMimeForAsset(fname) {
  const ext = path.extname(fname).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  return 'image/png';
}

function resolveAssetTokens(html, stickmanDirs) {
  if (!html) return '';
  const withStickman = html.replace(/\{\{STICKMAN:([a-zA-Z0-9._-]+)\}\}/g, (_, fname) => {
    for (const dir of stickmanDirs) {
      if (!dir) continue;
      const fullPath = path.join(dir, fname);
      if (fs.existsSync(fullPath)) {
        if (STICKMAN_CACHE.has(fullPath)) return STICKMAN_CACHE.get(fullPath);
        const mime = getMimeForAsset(fname);
        const uri = `data:${mime};base64,` + fs.readFileSync(fullPath).toString('base64');
        STICKMAN_CACHE.set(fullPath, uri);
        return uri;
      }
    }
    const searched = stickmanDirs.filter(Boolean).join(', ') || '(none)';
    throw new Error(
      `Stickman asset "${fname}" not found. Searched: [${searched}]. ` +
      `Generate your custom stickman pack first and pass --stickman-dir or set "stickmanDir" in cards_spec.json.`
    );
  });
  return inlineLocalImages(withStickman);
}

function getBaseCss(lang, variant) {
  const isZh = lang === 'zh';
  const isStickman = variant === 'stickman-margin';
  const bodyFont = isZh
    ? '"Charter", "Georgia", "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", serif'
    : '"Charter", "Georgia", serif';
  const displayFont = isZh
    ? '"Charter", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif'
    : '"Charter", "Georgia", serif';
  const italicFont = isZh
    ? '"Charter", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif'
    : '"Charter", "Georgia", serif';
  const stickmanNoteFont = isZh
    ? '"DM Sans Official", "PingFang SC", "Noto Sans CJK SC", "Noto Sans SC", sans-serif'
    : '"Charter", "Georgia", serif';
  const marginFont = isStickman && isZh ? stickmanNoteFont : bodyFont;

  const charterCss = getBundledCharterCss();
  return `
${charterCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 1200px; height: 1600px; overflow: hidden;
  background: #FFFFFF;
  color: #1A1A1A;
  font-family: ${bodyFont};
  -webkit-font-smoothing: antialiased;
  font-kerning: normal;
}
.page {
  width: 1200px; height: 1600px;
  padding: 50px 76px 40px 76px;
  display: flex; flex-direction: column;
  position: relative;
}
.page.cover-page { padding-top: 64px; }

.it, .zh-it, .kai {
  font-family: ${italicFont};
  font-style: ${isZh ? 'normal' : 'italic'};
  color: #4A4A4A;
}

mark, .hl {
  background: #FFE45C;
  color: #141414;
  padding: 1px 4px 1px 4px;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}
.hl-title {
  display: inline-block;
  line-height: 1.12;
  background: #FFE45C;
  color: #141414;
  padding: ${isZh ? '1px 12px 7px 10px' : '1px 12px 5px 10px'};
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}

.run-head {
  display: flex; justify-content: space-between; align-items: baseline;
  font-size: ${isZh ? '18px' : '17.5px'}; color: #5E5E5E;
  margin-bottom: 18px; flex-shrink: 0;
}
.run-head .book-title {
  font-family: ${italicFont};
  font-style: ${isZh ? 'normal' : 'italic'};
  color: #555555;
}
.run-head .pg-num { font-variant-numeric: tabular-nums; }

.ch-head {
  display: flex; align-items: baseline; gap: 26px;
  margin-bottom: 18px; flex-shrink: 0;
}
.ch-num {
  font-family: "Charter", "Georgia", serif;
  font-size: 72px; font-weight: 400; line-height: 0.92;
  color: #141414; flex-shrink: 0;
}
.ch-title {
  font-family: ${displayFont};
  font-size: ${isZh ? '46px' : '42px'}; font-weight: 700;
  line-height: ${isZh ? '1.22' : '1.18'};
  color: #141414; letter-spacing: ${isZh ? '-0.015em' : '-0.02em'};
}

.body-flow {
  flex: 1; min-height: 0;
  display: flex; flex-direction: column;
}
.row {
  display: grid;
  grid-template-columns: 728px 262px;
  column-gap: 58px;
  align-items: start;
}
.row + .row { margin-top: 20px; }
.full-block { width: 100%; margin: 18px 0; }

p.p {
  font-size: ${isZh ? '22px' : '20.5px'};
  line-height: ${isZh ? '1.62' : '1.56'};
  color: #1E1E1E; margin-bottom: 14px;
  text-align: left; hyphens: none;
}
p.p:last-child { margin-bottom: 0; }
p.p strong { font-weight: 700; color: #111111; }

h3.sub-h {
  font-family: ${displayFont};
  font-size: ${isZh ? '25px' : '23.5px'}; font-weight: 700; color: #141414;
  margin-bottom: 8px; line-height: 1.25; letter-spacing: -0.01em;
}
h3.sub-h .sn { font-family: "Charter", "Georgia", serif; margin-right: 10px; }
h3.sub-h .hl { padding: 0 8px 3px 6px; display: inline; }

.mn {
  font-family: ${marginFont};
  font-size: ${isZh ? '18.2px' : '17px'};
  font-weight: ${isStickman && isZh ? '500' : '400'};
  letter-spacing: ${isStickman && isZh ? '0.01em' : '0'};
  line-height: ${isZh ? '1.56' : '1.48'};
  color: #242424; margin-bottom: 16px; text-align: left;
}
.mn:last-child { margin-bottom: 0; }
.mn b { font-weight: 700; color: #111111; }
.mn .src { color: #5E5E5E; font-style: ${isZh ? 'normal' : 'italic'}; }

/* Stickman margin commentary helpers (stickman-margin variant) */
.margin-hero {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.margin-hero img {
  object-fit: contain;
  display: block;
}
.hand-arrow {
  position: absolute;
  pointer-events: none;
}
.cov-top {
  display: grid;
  grid-template-columns: 1fr 310px;
  column-gap: 20px;
  align-items: end;
  margin-bottom: 20px;
}
.cov-stick-wrap {
  position: relative;
  height: 300px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: flex-end;
}
.cov-stick-wrap img {
  width: 288px;
  height: 288px;
  object-fit: contain;
}
.sketch-art-wrap {
  position: relative;
  width: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
}
.sketch-art-wrap img.sketch-art-img {
  display: block;
  max-width: 100%;
  height: auto;
  object-fit: contain;
}
.sketch-art-wrap svg.sketch-art-overlay {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.tbl-cap {
  font-size: ${isZh ? '18px' : '17.5px'}; line-height: 1.4;
  color: #1E1E1E; margin-bottom: 7px;
}
.tbl-cap b { font-weight: 700; color: #111111; margin-right: 8px; }

table.book-tbl {
  width: 100%; border-collapse: collapse;
  border-top: 2px solid #141414;
  border-bottom: 2px solid #141414;
  font-size: ${isZh ? '19px' : '17.8px'};
  line-height: ${isZh ? '1.44' : '1.38'};
}
table.book-tbl thead th {
  text-align: left;
  font-family: ${italicFont};
  font-style: ${isZh ? 'normal' : 'italic'};
  font-weight: 400; color: #3D3D3D;
  padding: 8px 14px 8px 0;
  border-bottom: 1px solid #141414;
  font-size: ${isZh ? '18px' : '17px'};
}
table.book-tbl tbody td {
  padding: 8.5px 14px 8.5px 0;
  border-bottom: 1px solid #DCDCDC;
  vertical-align: top; color: #1E1E1E;
}
table.book-tbl tbody tr:last-child td { border-bottom: none; }
table.book-tbl tbody td.col1 { font-weight: 700; color: #141414; }
table.book-tbl tbody tr.hl-row td { background: #FFE45C; padding: 8px 10px 9px 8px; }

.fig-cap {
  font-family: ${italicFont};
  font-style: ${isZh ? 'normal' : 'italic'};
  font-size: ${isZh ? '17.8px' : '17px'};
  line-height: ${isZh ? '1.45' : '1.42'};
  color: #3D3D3D; margin-top: 8px;
}
.fig-cap b {
  font-family: ${bodyFont};
  font-style: normal;
  font-weight: 700; color: #141414; margin-right: 6px;
}

.ex-block {
  margin-top: auto; padding-top: 14px;
  border-top: 2px solid #141414;
  display: grid;
  grid-template-columns: ${isZh ? (isStickman ? '96px' : '116px') : '142px'} 1fr;
  column-gap: 18px; align-items: baseline; flex-shrink: 0;
}
.ex-label {
  font-family: ${isStickman && isZh ? italicFont : bodyFont};
  font-size: ${isZh ? '19.5px' : '18.5px'}; font-weight: 700;
  color: #141414; letter-spacing: -0.01em;
}
.ex-text {
  font-size: ${isZh ? '19.5px' : '18.5px'};
  line-height: ${isZh ? '1.48' : '1.45'}; color: #1E1E1E;
}
.page-foot {
  margin-top: 12px;
  display: flex; justify-content: space-between; align-items: baseline;
  font-size: ${isZh ? '16.5px' : '15.5px'}; color: #6B6B6B; flex-shrink: 0;
}

/* Cover styles */
.cov-title {
  font-family: ${displayFont};
  font-size: ${isZh ? '96px' : '92px'}; font-weight: 700;
  line-height: ${isZh ? '1.20' : '1.16'};
  letter-spacing: ${isZh ? '-0.02em' : '-0.03em'};
  color: #141414; margin-bottom: 22px;
}
.cov-top .cov-title { margin-bottom: 0; font-size: ${isZh ? '94px' : '88px'}; }
.cov-rule {
  border-top: 2.5px solid #141414; padding-top: 14px;
  display: flex; justify-content: space-between; align-items: baseline;
  font-size: ${isZh ? '22px' : '20.5px'}; color: #1E1E1E; margin-bottom: 22px;
}
.cov-fig { margin-bottom: 28px; }
.cov-lower {
  flex: 1; display: grid;
  grid-template-columns: 484px 496px;
  column-gap: 68px; align-items: start;
}
.dropcap-p {
  font-size: ${isZh ? '22px' : '20.8px'};
  line-height: ${isZh ? '1.62' : '1.56'};
  color: #1E1E1E; margin-bottom: 16px; text-align: left;
}
.dropcap-p:last-child { margin-bottom: 0; }
.dropcap {
  float: left;
  font-family: ${isZh ? displayFont : '"Charter", "Georgia", serif'};
  font-size: ${isZh ? '76px' : '86px'}; font-weight: ${isZh ? '700' : '400'};
  line-height: ${isZh ? '0.88' : '0.78'};
  padding: ${isZh ? '4px 12px 0 0' : '6px 12px 0 0'};
  color: #141414;
}
.toc-head {
  font-family: ${displayFont};
  font-size: ${isZh ? '22px' : '21px'}; font-weight: 700; color: #141414;
  padding-bottom: 10px; border-bottom: 2px solid #141414; margin-bottom: 2px;
}
table.toc-tbl {
  width: 100%; border-collapse: collapse;
  border-bottom: 2px solid #141414;
  font-size: ${isZh ? '19.5px' : '19px'}; line-height: 1.38;
}
table.toc-tbl td {
  padding: 15px 0; border-bottom: 1px solid #DCDCDC; vertical-align: top;
}
table.toc-tbl tr:last-child td { border-bottom: none; }
table.toc-tbl td.tn { width: 30px; color: #5E5E5E; }
table.toc-tbl td.tt { color: #1A1A1A; padding-right: 12px; font-weight: 700; }
table.toc-tbl td.tt .td-sub {
  display: block; font-size: ${isZh ? '16px' : '15.5px'};
  color: #5E5E5E; margin-top: 3px; font-weight: 400;
  font-family: ${italicFont};
  font-style: ${isZh ? 'normal' : 'italic'};
}
table.toc-tbl td.tp { width: 30px; text-align: right; color: #444444; }
.toc-note {
  margin-top: 16px; font-size: ${isZh ? '17.5px' : '17px'};
  line-height: 1.5; color: #4A4A4A;
}
.toc-note b { color: #141414; }
`;
}

function buildPageHtml(spec, pg, idx, totalPages, baseCss, stickmanDirs) {
  const lang = spec.lang === 'zh' ? 'zh-CN' : 'en';
  const isZh = spec.lang === 'zh';
  const isStickman = (spec.variant || 'default') === 'stickman-margin';
  const pgNum = pg.pgNum || (idx + 1);
  const defaultBottom = isStickman
    ? (isZh ? '划重点' : 'Key Takeaway')
    : (isZh ? '核心判断' : 'Key Takeaway');
  const bottomLabel = pg.bottomLabel || spec.bottomLabel || defaultBottom;
  const bodyHtml = resolveAssetTokens(pg.bodyHtml || '', stickmanDirs);

  if (pg.type === 'cover') {
    return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><style>${baseCss}${spec.extraCss || ''}</style></head><body>
<div class="page cover-page">
  ${bodyHtml}
  <div class="page-foot">
    <span>${pg.sourceText || spec.sourceText || ''}</span>
    <span>${pgNum} / ${totalPages}</span>
  </div>
</div>
</body></html>`;
  }

  const chFootRight = pg.footerRight || (isZh
    ? `第 ${pg.chNum} 章 · ${pg.chShortLabel || ''}`
    : `Ch. ${pg.chNum} · ${pg.chShortLabel || ''}`);

  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><style>${baseCss}${spec.extraCss || ''}</style></head><body>
<div class="page">
  <div class="run-head">
    <span class="book-title">${spec.bookTitle || ''}</span>
    <span class="pg-num">${pgNum} / ${totalPages}</span>
  </div>
  <div class="ch-head">
    <span class="ch-num">${pg.chNum}</span>
    <h1 class="ch-title">${pg.chTitle}</h1>
  </div>
  <div class="body-flow">
    ${bodyHtml}
  </div>
  <div class="ex-block">
    <div class="ex-label">${bottomLabel}</div>
    <div class="ex-text">${pg.bottomText || ''}</div>
  </div>
  <div class="page-foot">
    <span>${pg.sourceText || spec.sourceText || ''}</span>
    <span>${chFootRight}</span>
  </div>
</div>
</body></html>`;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.spec || !args.out) {
    console.error('Usage: node render_cards.js --spec <cards_spec.json> --out <output_dir> [--stickman-dir <dir>]');
    process.exit(1);
  }

  const specPath = path.resolve(args.spec);
  const specDir = path.dirname(specPath);
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const variant = spec.variant || 'default';
  const outDir = path.resolve(args.out);
  fs.mkdirSync(outDir, { recursive: true });

  const stickmanDirs = [];
  if (args['stickman-dir']) {
    stickmanDirs.push(path.resolve(args['stickman-dir']));
  }
  if (spec.stickmanDir) {
    stickmanDirs.push(path.isAbsolute(spec.stickmanDir) ? spec.stickmanDir : path.resolve(specDir, spec.stickmanDir));
  }
  stickmanDirs.push(DEFAULT_STICKMAN_DIR);

  const { chromium } = loadPlaywright();
  const executablePath = findChromeExecutable();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
  });

  const baseCss = getBaseCss(spec.lang || 'zh', variant);
  const totalPages = spec.pages.length;
  if (totalPages > 18 && !spec.allowOver18) {
    console.error(`[GATE_FAIL] Deck has ${totalPages} pages; maximum allowed is 18 pages.`);
    process.exit(2);
  }
  const useSketch = spec.sketchSvg !== undefined
    ? !!spec.sketchSvg
    : (variant === 'stickman-margin');
  const sketchOpts = {
    mode: 'yellow-margin',
    lang: spec.lang || 'zh',
    accent: '#FFE45C',
  };
  let allPerfect = true;
  const pdfBodies = [];

  for (let i = 0; i < totalPages; i++) {
    const pg = spec.pages[i];
    const html = buildPageHtml(spec, pg, i, totalPages, baseCss, stickmanDirs);
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 1600 }, deviceScaleFactor: 1.5 });
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    if (useSketch) {
      await page.evaluate(SKETCH_BROWSER_FN, sketchOpts);
      await page.evaluate(() => document.fonts.ready);
    }

    const m = await page.evaluate(({ isCover, isZh, forbiddenPattern }) => {
      const scrollH = document.documentElement.scrollHeight;
      const foot = document.querySelector('.page-foot');
      const ex = document.querySelector('.ex-block');
      const targetTop = Math.round((isCover ? foot : ex).getBoundingClientRect().top);

      let leftBottom = 0, rightBottom = 0;
      if (isCover) {
        const lower = document.querySelector('.cov-lower');
        if (lower && lower.children.length >= 2) {
          leftBottom = Math.round(lower.children[0].getBoundingClientRect().bottom);
          rightBottom = Math.round(lower.children[1].getBoundingClientRect().bottom);
        }
      } else {
        const rows = Array.from(document.querySelectorAll('.body-flow > .row'));
        if (rows.length > 0) {
          const last = rows[rows.length - 1];
          if (last.children.length >= 2) {
            leftBottom = Math.round(last.children[0].getBoundingClientRect().bottom);
            rightBottom = Math.round(last.children[1].getBoundingClientRect().bottom);
          }
        }
      }
      const maxColBottom = Math.max(leftBottom, rightBottom);
      const colDiff = Math.abs(leftBottom - rightBottom);
      const gapBeforeBottom = targetTop - maxColBottom;

      const svgClips = [];
      for (const svg of document.querySelectorAll('svg')) {
        if (svg.classList.contains('hand-arrow')) continue;
        const sRect = svg.getBoundingClientRect();
        for (const t of svg.querySelectorAll('text')) {
          const r = t.getBoundingClientRect();
          if (r.width === 0) continue;
          if (r.left < sRect.left - 2 || r.right > sRect.right + 2 || r.top < sRect.top - 2 || r.bottom > sRect.bottom + 2) {
            svgClips.push(t.textContent.trim().slice(0, 32));
          }
        }
      }

      const orphanCells = [];
      for (const td of document.querySelectorAll('table.book-tbl tbody td')) {
        const range = document.createRange();
        range.selectNodeContents(td);
        const rects = Array.from(range.getClientRects()).filter(r => r.width > 1 && r.height > 1);
        const lineYs = [];
        for (const r of rects) {
          if (!lineYs.some(y => Math.abs(y - r.top) < 6)) lineYs.push(r.top);
        }
        if (lineYs.length >= 2) {
          const txt = td.innerText.trim();
          const lastLineY = Math.max(...lineYs);
          const lastLineW = rects.filter(r => Math.abs(r.top - lastLineY) < 6).reduce((a, b) => a + b.width, 0);
          if (isZh) {
            if (lastLineW < 42 && txt.length > 5) {
              orphanCells.push({ cell: txt.slice(0, 24), lastW: Math.round(lastLineW) });
            }
          } else {
            const words = txt.split(/\s+/);
            const lastWord = words[words.length - 1] || '';
            const style = getComputedStyle(td);
            const cvs = document.createElement('canvas').getContext('2d');
            cvs.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            const lastWordW = cvs.measureText(lastWord).width;
            const isSingleWordLine = lastLineW <= lastWordW + 8;
            if (isSingleWordLine && words.length > 3 && lastWord.length <= 9) {
              orphanCells.push({ cell: txt.slice(0, 24), last: lastWord });
            }
          }
        }
      }

      const imgsOk = Array.from(document.images).every(img => img.complete && img.naturalWidth > 0);
      const footFits = foot ? Math.round(foot.getBoundingClientRect().bottom) <= 1598 : true;
      const forbiddenFound = forbiddenPattern ? new RegExp(forbiddenPattern, 'i').test(document.body.innerText) : false;
      const fontsOk = document.fonts.size >= 0 && Array.from(document.fonts).every(f => f.status !== 'error');

      return {
        scrollH, targetTop, leftBottom, rightBottom, colDiff, gapBeforeBottom,
        svgClips, orphanCells, forbiddenFound, footFits, fontsOk, imgsOk,
      };
    }, { isCover: pg.type === 'cover', isZh: spec.lang === 'zh', forbiddenPattern: spec.forbiddenRegex || '' });

    const maxGap = pg.type === 'cover' ? 46 : 42;
    const ok =
      m.scrollH === 1600 &&
      m.gapBeforeBottom >= 18 && m.gapBeforeBottom <= maxGap &&
      m.colDiff <= 14 &&
      m.svgClips.length === 0 &&
      m.orphanCells.length === 0 &&
      !m.forbiddenFound &&
      m.footFits &&
      m.fontsOk &&
      m.imgsOk;

    if (!ok) allPerfect = false;
    const outPath = path.join(outDir, pg.filename || `${String(i + 1).padStart(2, '0')}.png`);
    await page.screenshot({ path: outPath, type: 'png' });
    console.log(ok ? '[PERFECT]' : '[TUNE]', path.basename(outPath, '.png'), JSON.stringify(m));
    const innerBody = html.replace(/^[\s\S]*?<body>/i, '').replace(/<\/body>[\s\S]*$/i, '');
    pdfBodies.push(innerBody);
    await ctx.close();
  }

  if (spec.pdfName !== false) {
    const pdfPath = path.join(outDir, spec.pdfName || '00-Textbook-Cards-3x4.pdf');
    const pdfPage = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
    const pdfCss = `${baseCss}${spec.extraCss || ''}\n@page{size:1200px 1600px;margin:0;}\nhtml,body{height:auto;overflow:visible;}\n.page{page-break-after:always;break-after:page;overflow:hidden;}\n.page:last-child{page-break-after:auto;break-after:auto;}`;
    const langAttr = spec.lang === 'zh' ? 'zh-CN' : 'en';
    await pdfPage.setContent(`<!DOCTYPE html><html lang="${langAttr}"><head><meta charset="utf-8"><style>${pdfCss}</style></head><body>${pdfBodies.join('')}</body></html>`, { waitUntil: 'networkidle' });
    await pdfPage.evaluate(() => document.fonts.ready);
    if (useSketch) {
      await pdfPage.evaluate(SKETCH_BROWSER_FN, sketchOpts);
      await pdfPage.evaluate(() => document.fonts.ready);
    }
    await pdfPage.pdf({ path: pdfPath, width: '1200px', height: '1600px', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
    await pdfPage.close();
    console.log('[PDF_OK]', pdfPath);
  }

  await browser.close();
  if (!allPerfect) process.exit(2);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
