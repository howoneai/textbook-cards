#!/usr/bin/env node
/**
 * textbook-cards: Zero-extra-dependency border-seeded white-background remover
 * & transparency verifier for custom user stickman PNGs (uses the same Playwright
 * browser already required by render_cards.js).
 *
 * Unlike naive global color-keying (which punches holes inside a stickman's white
 * face or shirt), this script floods ONLY from the outer image border, keeping
 * interior whites solid while smoothly anti-aliasing outer edges.
 *
 * Usage:
 *   node clean_transparent.js <input.png> <output.png> [--threshold 240] [--pad 24] [--no-crop]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { findSystemChromeFallback } = require('./sketch_svg');

function parseArgs(argv) {
  const pos = [];
  const opts = { threshold: 240, pad: 24, crop: true };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--no-crop') {
      opts.crop = false;
    } else if (k === '--threshold' && argv[i + 1]) {
      opts.threshold = parseInt(argv[++i], 10) || 240;
    } else if (k === '--pad' && argv[i + 1]) {
      opts.pad = parseInt(argv[++i], 10) || 24;
    } else if (!k.startsWith('--')) {
      pos.push(k);
    }
  }
  return { input: pos[0], output: pos[1], ...opts };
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

function getMime(p) {
  const ext = path.extname(p).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.input || !args.output) {
    console.error('Usage: node clean_transparent.js <input.png> <output.png> [--threshold 240] [--pad 24] [--no-crop]');
    process.exit(1);
  }

  const inPath = path.resolve(args.input);
  const outPath = path.resolve(args.output);
  if (!fs.existsSync(inPath)) {
    throw new Error('Input image not found: ' + inPath);
  }

  const dataUri = `data:${getMime(inPath)};base64,${fs.readFileSync(inPath).toString('base64')}`;
  const { chromium } = loadPlaywright();
  const executablePath = findChromeExecutable();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
  });

  const page = await browser.newPage();
  const result = await page.evaluate(async ({ dataUri, threshold, pad, crop }) => {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUri;
    });

    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const cvs = document.createElement('canvas');
    cvs.width = w;
    cvs.height = h;
    const ctx = cvs.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;

    const alphaAt = (x, y) => d[(y * w + x) * 4 + 3];
    const cornersBefore = [alphaAt(0, 0), alphaAt(w - 1, 0), alphaAt(0, h - 1), alphaAt(w - 1, h - 1)];
    const alreadyTransparent = cornersBefore.every(a => a <= 16);

    function isBgCandidate(idx) {
      const p = idx * 4;
      const a = d[p + 3];
      if (a <= 10) return true;
      const r = d[p], g = d[p + 1], b = d[p + 2];
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      return r >= threshold && g >= threshold && b >= threshold && sat <= 18;
    }

    if (!alreadyTransparent) {
      const n = w * h;
      const visited = new Uint8Array(n);
      const bg = new Uint8Array(n);
      const queue = new Int32Array(n);
      let head = 0, tail = 0;

      function seed(x, y) {
        const idx = y * w + x;
        if (visited[idx]) return;
        visited[idx] = 1;
        if (isBgCandidate(idx)) {
          bg[idx] = 1;
          queue[tail++] = idx;
        }
      }

      for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1); }
      for (let y = 0; y < h; y++) { seed(0, y); seed(w - 1, y); }

      while (head < tail) {
        const idx = queue[head++];
        const cx = idx % w;
        const cy = (idx - cx) / w;
        if (cx > 0) { const ni = idx - 1; if (!visited[ni]) { visited[ni] = 1; if (isBgCandidate(ni)) { bg[ni] = 1; queue[tail++] = ni; } } }
        if (cx + 1 < w) { const ni = idx + 1; if (!visited[ni]) { visited[ni] = 1; if (isBgCandidate(ni)) { bg[ni] = 1; queue[tail++] = ni; } } }
        if (cy > 0) { const ni = idx - w; if (!visited[ni]) { visited[ni] = 1; if (isBgCandidate(ni)) { bg[ni] = 1; queue[tail++] = ni; } } }
        if (cy + 1 < h) { const ni = idx + w; if (!visited[ni]) { visited[ni] = 1; if (isBgCandidate(ni)) { bg[ni] = 1; queue[tail++] = ni; } } }
      }

      for (let i = 0; i < n; i++) {
        if (bg[i]) {
          const p = i * 4;
          d[p] = 0; d[p + 1] = 0; d[p + 2] = 0; d[p + 3] = 0;
        }
      }

      // 1px outer halo anti-alias de-fringe
      const softLow = Math.max(180, threshold - 45);
      for (let y = 1; y < h - 1; y++) {
        const row = y * w;
        for (let x = 1; x < w - 1; x++) {
          const i = row + x;
          if (bg[i]) continue;
          if (!(bg[i - 1] || bg[i + 1] || bg[i - w] || bg[i + w])) continue;
          const p = i * 4;
          const r = d[p], g = d[p + 1], b = d[p + 2], a = d[p + 3];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          if (luma >= softLow && sat <= 24) {
            const t = Math.max(0, Math.min(1, (threshold - luma) / Math.max(1, threshold - softLow)));
            d[p + 3] = Math.round(a * t);
          }
        }
      }
      ctx.putImageData(imgData, 0, 0);
    } else {
      // Scrub faint alpha<=8 background dust on natively transparent PNGs without touching artwork
      let changed = false;
      for (let i = 3; i < d.length; i += 4) {
        if (d[i] > 0 && d[i] <= 8) {
          d[i - 3] = 0; d[i - 2] = 0; d[i - 1] = 0; d[i] = 0;
          changed = true;
        }
      }
      if (changed) ctx.putImageData(imgData, 0, 0);
    }

    let finalCvs = cvs;
    let outW = w, outH = h;
    if (crop) {
      let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          if (d[(row + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX >= minX && maxY >= minY) {
        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        const side = Math.max(bw, bh) + pad * 2;
        const outCvs = document.createElement('canvas');
        outCvs.width = side;
        outCvs.height = side;
        const octx = outCvs.getContext('2d', { willReadFrequently: true });
        const ox = Math.floor((side - bw) / 2);
        const oy = Math.floor((side - bh) / 2);
        octx.drawImage(cvs, minX, minY, bw, bh, ox, oy, bw, bh);
        finalCvs = outCvs;
        outW = side;
        outH = side;
      }
    }

    const fctx = finalCvs.getContext('2d', { willReadFrequently: true });
    const fd = fctx.getImageData(0, 0, outW, outH).data;
    const fAlpha = (x, y) => fd[(y * outW + x) * 4 + 3];
    const cornersAfter = [fAlpha(0, 0), fAlpha(outW - 1, 0), fAlpha(0, outH - 1), fAlpha(outW - 1, outH - 1)];
    let opaqueCount = 0;
    for (let i = 3; i < fd.length; i += 4) {
      if (fd[i] > 16) opaqueCount++;
    }
    return {
      status: alreadyTransparent ? 'ALREADY_TRANSPARENT' : 'CLEANED',
      width: outW,
      height: outH,
      corners_alpha: cornersAfter,
      opaque_ratio: Number((opaqueCount / Math.max(1, outW * outH)).toFixed(4)),
      pngBase64: finalCvs.toDataURL('image/png').replace(/^data:image\/png;base64,/, ''),
    };
  }, { dataUri, threshold: args.threshold, pad: args.pad, crop: args.crop });

  await browser.close();

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, Buffer.from(result.pngBase64, 'base64'));
  delete result.pngBase64;
  result.output = outPath;

  const ok = result.corners_alpha.every(a => a === 0) && result.opaque_ratio > 0.01;
  console.log(ok ? '[OK]' : '[WARN]', JSON.stringify(result));
  if (!ok) process.exit(2);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
