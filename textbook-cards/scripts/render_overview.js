#!/usr/bin/env node
/**
 * textbook-cards: Fixed-dimension dark press-proof overview renderer.
 * Produces standard 3:4 (1800x2400) primary overview (exact match with cards)
 * and optional 1:1 (1800x1800) square overview + 390px mobile visual check.
 *
 * Usage:
 *   node render_overview.js --spec /path/to/overview_spec.json --out /path/to/out_dir
 *
 * Spec JSON schema:
 * {
 *   "lang": "zh" | "en",
 *   "titleHighlightPosition": "after" | "first",                       // default: "after" (Line 1 white, highlight below); "first" highlights Line 1 to match cover
 *   "titleLine1": "Build AI Products:",                                // white line (or highlighted first line if titleHighlightPosition === "first" and titleHighlightLines omitted)
 *   "titleHighlightLines": ["Less Structure,", "More Intelligence"],   // yellow line(s)
 *   "titleSubLines": ["把 FS 还给 State", "让 OS 按需附着"],             // white line(s) below yellow line when titleHighlightPosition === "first"
 *   "titleHighlightCompact": "Less Structure, More Intelligence",      // compact single-line yellow fallback for dense 1:1 grids
 *   "subLead": "Five structural decisions from primary field notes...",// subtitle for 3:4 (and spacious 1:1)
 *   "subLeadCompact": "Short 1-line subtitle for spacious 1:1...",     // optional tighter 1:1 subtitle
 *   "indexStrip": [                                                    // optional 3-4 key metrics bar for 3:4 (recommended for 4x2 8-card grids to prevent dead black void)
 *     { "num": "<6%", "desc": "Median CPU stays idle<br>across agent lifetimes" }
 *   ],
 *   "metaLeft": "Product architecture notes",                          // factual source/author only — never write page counts or format tags
 *   "metaRight": "Primary interview · 2026",
 *   "sourceCompact": "Primary interview · 2026",                       // factual source/date only — no "N-page textbook" labels
 *   "cards": ["/abs/path/01.png", "/abs/path/02.png", ...],            // 4, 6, 8, 9, or up to 18 3:4 PNGs
 *   "formats": ["3x4", "1x1"],                                         // default: ["3x4", "1x1"]
 *   "outputNames": {
 *     "3x4": "00-Overview-3x4.png",
 *     "1x1": "00-Overview-1x1.png"
 *   },
 *   "maxGapBetween": 150,                                              // anti-dead-void gate (px, default 150)
 *   "mobileCheckPath": "/tmp/mobile_390_check.png",                    // optional
 *   "forbiddenRegex": ""                                               // optional
 * }
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { findSystemChromeFallback } = require('./sketch_svg');

const SKILL_ROOT = path.resolve(__dirname, '..');
const FONTS_DIR = path.join(SKILL_ROOT, 'templates', 'fonts');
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
    try { return require(c); } catch (_) {}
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
      for (const rel of [
        'chrome-headless-shell-mac-arm64/chrome-headless-shell',
        'chrome-headless-shell-mac-x64/chrome-headless-shell',
        'chrome-headless-shell-linux/chrome-headless-shell',
        'chrome-linux/chrome',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      ]) {
        const p = path.join(base, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  return findSystemChromeFallback();
}

function computeGrid(count, canvasW, marginLR, gap, maxGridH) {
  let cols, rows;
  if (count <= 4) { cols = 2; rows = 2; }
  else if (count <= 6) { cols = 3; rows = 2; }
  else if (count <= 8) { cols = 4; rows = 2; }
  else if (count <= 9) { cols = 3; rows = 3; }
  else if (count <= 12) { cols = 4; rows = 3; }
  else if (count <= 15) { cols = 5; rows = 3; }
  else { cols = 6; rows = 3; }

  const availW = canvasW - marginLR * 2;
  let cardW = Math.floor((availW - gap * (cols - 1)) / cols);
  // Snap to multiple of 3 for exact 3:4 integer height
  cardW = cardW - (cardW % 3);
  let cardH = (cardW * 4) / 3;
  let gridH = cardH * rows + gap * (rows - 1);

  if (maxGridH && gridH > maxGridH) {
    cardH = Math.floor((maxGridH - gap * (rows - 1)) / rows);
    cardH = cardH - (cardH % 4);
    cardW = (cardH * 3) / 4;
    gridH = cardH * rows + gap * (rows - 1);
  }
  const gridW = cardW * cols + gap * (cols - 1);
  return { cols, rows, cardW, cardH, gridW, gridH, gap };
}

function renderTitleBlocks(spec, compactSingleLine) {
  const hlFirst = spec.titleHighlightPosition === 'first';
  if (compactSingleLine) {
    const line1 = spec.titleLine1 || (spec.titleHighlightLines || [])[0] || '';
    const compactHl = spec.titleHighlightCompact || (spec.titleHighlightLines || []).join(' ');
    const compactSub = (spec.titleSubLines || []).join(' · ') || spec.titleLine2 || '';
    if (hlFirst) {
      return `<div class="title-line2">${(spec.titleHighlightLines || [line1])[0] || ''}</div>\n    ${compactSub ? `<div class="title-line1" style="margin-top:6px;margin-bottom:0;">${compactSub}</div>` : ''}`;
    }
    return `<div class="title-line1">${line1}</div>\n    <div class="title-line2">${compactHl}</div>`;
  }

  if (hlFirst) {
    const hlLines = spec.titleHighlightLines && spec.titleHighlightLines.length
      ? spec.titleHighlightLines
      : [spec.titleLine1 || ''];
    const subLines = spec.titleSubLines && spec.titleSubLines.length
      ? spec.titleSubLines
      : (spec.titleLine2 ? [spec.titleLine2] : []);
    const hlHtml = hlLines.map(l => `<div class="title-hl">${l}</div>`).join('\n    ');
    const subHtml = subLines.map((l, idx) =>
      `<div class="title-line1"${idx === subLines.length - 1 ? ' style="margin-bottom:0;"' : ''}>${l}</div>`
    ).join('\n    ');
    return `${hlHtml}${subHtml ? '\n    ' + subHtml : ''}`;
  }

  const hlLines = spec.titleHighlightLines || [spec.titleHighlightCompact || ''];
  return `${spec.titleLine1 ? `<div class="title-line1">${spec.titleLine1}</div>\n    ` : ''}${hlLines.map(l => `<div class="title-hl">${l}</div>`).join('\n    ')}`;
}

function build3x4Html(spec, cardUrls) {
  const isZh = spec.lang === 'zh';
  const charterCss = getBundledCharterCss();
  const bodyFont = isZh
    ? '"Charter", "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", serif'
    : '"Charter", "Georgia", serif';
  const displayFont = isZh
    ? '"Charter", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif'
    : '"Charter", "Georgia", serif';

  const g = computeGrid(cardUrls.length, 1200, 54, 24, 980);
  const hasStrip = Array.isArray(spec.indexStrip) && spec.indexStrip.length > 0;
  const stripCols = hasStrip ? spec.indexStrip.length : 4;
  const titleHtml = renderTitleBlocks(spec, false);

  const stripHtml = hasStrip
    ? `<div class="index-strip">
      ${spec.indexStrip.map(item => `<div class="idx-item">
        <div class="idx-num">${item.num || ''}</div>
        <div class="idx-desc">${item.desc || ''}</div>
      </div>`).join('\n      ')}
    </div>`
    : '';

  return `<!DOCTYPE html><html lang="${isZh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><style>
${charterCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 1200px; height: 1600px; overflow: hidden;
  background: #161616; color: #FFFFFF;
  font-family: ${bodyFont};
  -webkit-font-smoothing: antialiased;
  font-kerning: normal;
}
.canvas {
  width: 1200px; height: 1600px;
  padding: 72px 54px 54px 54px;
  background: #161616;
  display: flex; flex-direction: column; justify-content: space-between;
}
.header { display: flex; flex-direction: column; align-items: flex-start; }
.title-line1 {
  font-family: ${displayFont};
  font-size: ${isZh ? (hasStrip ? '86px' : '84px') : '86px'}; font-weight: 700;
  line-height: ${isZh ? '1.08' : '1.04'};
  letter-spacing: ${isZh ? '-0.02em' : '-0.028em'};
  color: #FFFFFF; margin-bottom: ${hasStrip ? '14px' : '10px'};
}
.title-hl {
  display: inline-block;
  font-family: ${displayFont};
  font-size: ${isZh ? (hasStrip ? '90px' : '86px') : '90px'}; font-weight: 700;
  line-height: ${isZh ? '1.06' : '1.03'};
  letter-spacing: ${isZh ? '-0.02em' : '-0.03em'};
  background: #FFE45C; color: #141414;
  padding: ${isZh ? '1px 18px 9px 14px' : '1px 16px 7px 12px'};
  margin-bottom: ${hasStrip ? '14px' : (isZh ? '10px' : '8px')};
}
.title-hl:last-of-type { margin-bottom: ${spec.titleHighlightPosition === 'first' ? (hasStrip ? '14px' : '10px') : '0'}; }
.sub-lead {
  margin-top: ${hasStrip ? '30px' : '26px'};
  font-size: ${isZh ? (hasStrip ? '24px' : '23px') : '22.5px'};
  line-height: ${isZh ? '1.52' : '1.44'};
  color: #D2D2CE;
  max-width: ${isZh ? '1092px' : '980px'};
}
.index-strip {
  margin-top: 30px; width: 100%;
  padding: 22px 0;
  border-top: 1px solid #323232;
  border-bottom: 1px solid #323232;
  display: grid;
  grid-template-columns: repeat(${stripCols}, 1fr);
  column-gap: 26px;
}
.idx-item {
  border-left: 1px solid #2A2A2A;
  padding-left: 20px;
}
.idx-item:first-child { border-left: none; padding-left: 0; }
.idx-num {
  font-family: "Charter", "Noto Serif CJK SC", serif;
  font-size: 40px; font-weight: 700; line-height: 1.08;
  color: #FFE45C; margin-bottom: 8px;
  font-variant-numeric: tabular-nums;
}
.idx-desc {
  font-size: 17.5px; line-height: 1.42;
  color: #C8C8C4;
}
.meta-row {
  margin-top: 22px; width: 100%;
  ${hasStrip ? '' : 'padding-top: 18px; border-top: 1px solid #303030;'}
  display: flex; justify-content: space-between; align-items: baseline;
  font-size: 19px; color: #B6B6B2;
}
.meta-row .strong { color: #EAEAE6; }
.grid-wrap { width: 100%; display: flex; justify-content: center; }
.grid {
  width: ${g.gridW}px;
  display: grid;
  grid-template-columns: repeat(${g.cols}, ${g.cardW}px);
  grid-template-rows: repeat(${g.rows}, ${g.cardH}px);
  gap: ${g.gap}px;
}
.sheet {
  width: ${g.cardW}px; height: ${g.cardH}px;
  background: #FFFFFF;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.58), 0 4px 10px rgba(0, 0, 0, 0.28);
  overflow: hidden;
}
.sheet img { width: 100%; height: 100%; display: block; object-fit: cover; }
</style></head><body>
<div class="canvas">
  <div class="header">
    ${titleHtml}
    ${spec.subLead ? `<div class="sub-lead">${spec.subLead}</div>` : ''}
    ${stripHtml}
    <div class="meta-row">
      <span class="strong">${spec.metaLeft || ''}</span>
      <span>${spec.metaRight || ''}</span>
    </div>
  </div>
  <div class="grid-wrap">
    <div class="grid">
      ${cardUrls.map(u => `<div class="sheet"><img src="${u}" /></div>`).join('\n      ')}
    </div>
  </div>
</div>
</body></html>`;
}

function build1x1Html(spec, cardUrls) {
  const isZh = spec.lang === 'zh';
  const charterCss = getBundledCharterCss();
  const bodyFont = isZh
    ? '"Charter", "Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", serif'
    : '"Charter", "Georgia", serif';
  const displayFont = isZh
    ? '"Charter", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif'
    : '"Charter", "Georgia", serif';

  const probe = computeGrid(cardUrls.length, 1200, 45, 24, 976);
  const spacious = probe.gridH <= 760;
  const g = spacious
    ? computeGrid(cardUrls.length, 1200, 51, 22, 760)
    : probe;

  if (spacious) {
    const titleHtml = renderTitleBlocks(spec, false);
    const leadText = spec.subLeadCompact || spec.subLead || '';
    return `<!DOCTYPE html><html lang="${isZh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><style>
${charterCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 1200px; height: 1200px; overflow: hidden;
  background: #161616; color: #FFFFFF;
  font-family: ${bodyFont};
  -webkit-font-smoothing: antialiased;
  font-kerning: normal;
}
.canvas {
  width: 1200px; height: 1200px;
  padding: 54px 51px 48px 51px;
  background: #161616;
  display: flex; flex-direction: column; justify-content: space-between;
}
.header { display: flex; flex-direction: column; align-items: flex-start; }
.title-line1 {
  font-family: ${displayFont};
  font-size: ${isZh ? '58px' : '56px'}; font-weight: 700;
  line-height: 1.08; letter-spacing: ${isZh ? '-0.02em' : '-0.025em'};
  color: #FFFFFF; margin-bottom: 10px;
}
.title-hl {
  display: inline-block;
  font-family: ${displayFont};
  font-size: ${isZh ? '62px' : '60px'}; font-weight: 700;
  line-height: 1.06; letter-spacing: ${isZh ? '-0.02em' : '-0.025em'};
  background: #FFE45C; color: #141414;
  padding: ${isZh ? '1px 14px 7px 12px' : '1px 14px 5px 12px'};
  margin-bottom: 8px;
}
.title-hl:last-of-type { margin-bottom: ${spec.titleHighlightPosition === 'first' ? '10px' : '0'}; }
.sub-lead {
  margin-top: 20px;
  font-size: ${isZh ? '20px' : '19.5px'}; line-height: 1.48;
  color: #D2D2CE; max-width: 1098px;
}
.meta-row {
  margin-top: 18px; width: 100%; padding-top: 15px;
  border-top: 1px solid #303030;
  display: flex; justify-content: space-between; align-items: baseline;
  font-size: 17.5px; color: #B4B4B0;
}
.meta-row .strong { color: #EAEAE6; }
.grid-wrap { width: 100%; display: flex; justify-content: center; }
.grid {
  width: ${g.gridW}px;
  display: grid;
  grid-template-columns: repeat(${g.cols}, ${g.cardW}px);
  grid-template-rows: repeat(${g.rows}, ${g.cardH}px);
  gap: ${g.gap}px;
}
.sheet {
  width: ${g.cardW}px; height: ${g.cardH}px;
  background: #FFFFFF;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.58), 0 4px 10px rgba(0, 0, 0, 0.28);
  overflow: hidden;
}
.sheet img { width: 100%; height: 100%; display: block; object-fit: cover; }
</style></head><body>
<div class="canvas">
  <div class="header">
    ${titleHtml}
    ${leadText ? `<div class="sub-lead">${leadText}</div>` : ''}
    <div class="meta-row">
      <span class="strong">${spec.metaLeft || spec.sourceCompact || ''}</span>
      <span>${spec.metaRight || ''}</span>
    </div>
  </div>
  <div class="grid-wrap">
    <div class="grid">
      ${cardUrls.map(u => `<div class="sheet"><img src="${u}" /></div>`).join('\n      ')}
    </div>
  </div>
</div>
</body></html>`;
  }

  const titleHtml = renderTitleBlocks(spec, true);
  return `<!DOCTYPE html><html lang="${isZh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><style>
${charterCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 1200px; height: 1200px; overflow: hidden;
  background: #161616; color: #FFFFFF;
  font-family: ${bodyFont};
  -webkit-font-smoothing: antialiased;
  font-kerning: normal;
}
.canvas {
  width: 1200px; height: 1200px;
  padding: 36px 45px 45px 45px;
  background: #161616;
  display: flex; flex-direction: column; justify-content: space-between;
}
.header { display: flex; flex-direction: column; align-items: flex-start; }
.title-line1 {
  font-family: ${displayFont};
  font-size: ${isZh ? '36px' : '34px'}; font-weight: 700;
  line-height: 1.13; letter-spacing: ${isZh ? '-0.015em' : '-0.022em'};
  color: #FFFFFF; margin-bottom: 6px;
}
.title-line2 {
  display: inline-block;
  font-family: ${displayFont};
  font-size: ${isZh ? '39px' : '38px'}; font-weight: 700;
  line-height: 1.07; letter-spacing: ${isZh ? '-0.015em' : '-0.024em'};
  background: #FFE45C; color: #141414;
  padding: 1px 12px 5px 10px;
}
.source-line {
  margin-top: 11px; font-size: ${isZh ? '16.5px' : '16px'};
  font-weight: 400; line-height: 1.3; color: #B4B4B0;
}
.grid-wrap { width: 100%; display: flex; justify-content: center; }
.grid {
  width: ${g.gridW}px;
  display: grid;
  grid-template-columns: repeat(${g.cols}, ${g.cardW}px);
  grid-template-rows: repeat(${g.rows}, ${g.cardH}px);
  gap: ${g.gap}px;
}
.sheet {
  width: ${g.cardW}px; height: ${g.cardH}px;
  background: #FFFFFF;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.58), 0 4px 10px rgba(0, 0, 0, 0.28);
  overflow: hidden;
}
.sheet img { width: 100%; height: 100%; display: block; object-fit: cover; }
</style></head><body>
<div class="canvas">
  <div class="header">
    ${titleHtml}
    <div class="source-line">${spec.sourceCompact || spec.metaLeft || ''}</div>
  </div>
  <div class="grid-wrap">
    <div class="grid">
      ${cardUrls.map(u => `<div class="sheet"><img src="${u}" /></div>`).join('\n      ')}
    </div>
  </div>
</div>
</body></html>`;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.spec || !args.out) {
    console.error('Usage: node render_overview.js --spec <overview_spec.json> --out <output_dir>');
    process.exit(1);
  }

  const spec = JSON.parse(fs.readFileSync(args.spec, 'utf8'));
  const outDir = path.resolve(args.out);
  fs.mkdirSync(outDir, { recursive: true });
  const tmpHtmlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'textbook-ov-'));

  const cardUrls = spec.cards.map(p => {
    const abs = path.resolve(p);
    if (!fs.existsSync(abs)) throw new Error('Card file not found: ' + abs);
    return 'file://' + encodeURI(abs);
  });

  const formats = spec.formats || ['3x4', '1x1'];
  const names = spec.outputNames || {};
  const maxGap = spec.maxGapBetween || 150;
  const { chromium } = loadPlaywright();
  const executablePath = findChromeExecutable();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
  });

  let primary3x4Path = null;

  for (const fmt of formats) {
    const is3x4 = fmt === '3x4';
    const w = 1200, h = is3x4 ? 1600 : 1200;
    const html = is3x4 ? build3x4Html(spec, cardUrls) : build1x1Html(spec, cardUrls);
    const htmlPath = path.join(tmpHtmlDir, `overview_${fmt}.html`);
    fs.writeFileSync(htmlPath, html, 'utf8');

    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1.5 });
    const page = await ctx.newPage();
    await page.goto('file://' + htmlPath, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);

    const m = await page.evaluate((forbiddenPattern) => {
      const hd = document.querySelector('.header').getBoundingClientRect();
      const gr = document.querySelector('.grid').getBoundingClientRect();
      const imgs = Array.from(document.querySelectorAll('img')).map(im => im.complete && im.naturalWidth > 0);
      const bad = forbiddenPattern ? new RegExp(forbiddenPattern, 'i').test(document.body.innerText) : false;
      return {
        sh: document.documentElement.scrollHeight,
        sw: document.documentElement.scrollWidth,
        headerH: Math.round(hd.height),
        gridH: Math.round(gr.height),
        gapBetween: Math.round(gr.top - hd.bottom),
        imgCount: imgs.length,
        allImgsOk: imgs.every(Boolean),
        forbiddenFound: bad,
      };
    }, spec.forbiddenRegex || '');

    const gapOk = m.gapBetween >= 12 && (spec.allowLargeGap || m.gapBetween <= maxGap);
    if (!m.allImgsOk || m.forbiddenFound || m.sh !== h || m.sw !== w || !gapOk) {
      throw new Error(`Overview ${fmt} gate failed (expected 12 <= gapBetween <= ${maxGap}): ` + JSON.stringify(m));
    }

    const filename = names[fmt] || (is3x4 ? '00-Overview-3x4.png' : '00-Overview-1x1.png');
    const outPath = path.join(outDir, filename);
    await page.screenshot({ path: outPath, type: 'png' });
    if (is3x4) primary3x4Path = outPath;
    console.log(`[OVERVIEW_${fmt.toUpperCase()}_OK]`, filename, `${Math.round(w * 1.5)}x${Math.round(h * 1.5)}`, JSON.stringify(m));
    await ctx.close();
  }

  if (spec.mobileCheckPath && primary3x4Path) {
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 520 }, deviceScaleFactor: 1 });
    const mPage = await mCtx.newPage();
    const mHtmlPath = path.join(tmpHtmlDir, 'mobile_check.html');
    fs.writeFileSync(
      mHtmlPath,
      `<!DOCTYPE html><html><body style="margin:0;overflow:hidden;"><img src="file://${encodeURI(primary3x4Path)}" style="width:390px;height:520px;display:block;"/></body></html>`,
      'utf8'
    );
    await mPage.goto('file://' + mHtmlPath, { waitUntil: 'networkidle' });
    await mPage.screenshot({ path: path.resolve(spec.mobileCheckPath), type: 'png' });
    console.log('[MOBILE_390_OK]', path.resolve(spec.mobileCheckPath));
    await mCtx.close();
  }

  await browser.close();
  fs.rmSync(tmpHtmlDir, { recursive: true, force: true });
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
