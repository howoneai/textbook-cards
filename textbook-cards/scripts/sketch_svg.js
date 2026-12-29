/**
 * textbook-cards: Zero-dependency deterministic hand-drawn SVG engine.
 * Converts clean geometric SVG diagrams into crisp architectural-pen + yellow highlighter
 * hand-drawn illustrations in the browser DOM (used for PNG screenshots & PDF export).
 *
 * Only activated for the `stickman-margin` variant
 * unless explicitly overridden with `sketchSvg: true|false` in spec or `data-sketch="off"`.
 */

const fs = require('fs');
const path = require('path');

function findSystemChromeFallback() {
  const candidates = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function getMimeForImage(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  return 'image/png';
}

function inlineLocalImages(html) {
  if (!html) return '';
  return html.replace(/(<img\b[^>]*?\bsrc=["'])((?:file:\/\/)?\/[^"']+)(["'])/gi, (full, pre, rawSrc, post) => {
    let fsPath = rawSrc;
    if (fsPath.startsWith('file://')) {
      fsPath = decodeURI(fsPath.replace(/^file:\/\//, ''));
    }
    if (!fs.existsSync(fsPath)) return full;
    try {
      const mime = getMimeForImage(fsPath);
      const b64 = fs.readFileSync(fsPath).toString('base64');
      return `${pre}data:${mime};base64,${b64}${post}`;
    } catch (_) {
      return full;
    }
  });
}

/**
 * Browser-side function executed via `page.evaluate(SKETCH_BROWSER_FN, opts)`.
 * Keep completely self-contained (no Node closures) so Playwright can serialize it.
 */
function SKETCH_BROWSER_FN(opts) {
  const mode = (opts && opts.mode) || 'yellow-margin'; // 'yellow-margin' | 'violet-field'
  const lang = (opts && opts.lang) || 'zh';
  const accent = (opts && opts.accent) || (mode === 'violet-field' ? '#6B2FD9' : '#FFE45C');
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // Deterministic PRNG (FNV-1a seed + Mulberry32)
  function hashStr(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randRange(rng, min, max) {
    return min + (max - min) * rng();
  }
  function fmt(n) {
    return Number(n.toFixed(2));
  }

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null && v !== '') el.setAttribute(k, String(v));
      }
    }
    return el;
  }

  function normalizeColor(c) {
    if (!c) return '';
    return c.trim().toLowerCase();
  }

  function parseRgb(c) {
    const s = normalizeColor(c);
    if (!s || s === 'none' || s === 'transparent') return null;
    if (s.startsWith('#')) {
      let hex = s.slice(1);
      if (hex.length === 3) hex = hex.split('').map(ch => ch + ch).join('');
      if (hex.length !== 6) return null;
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: 1,
      };
    }
    const m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
    if (m) {
      return {
        r: parseFloat(m[1]),
        g: parseFloat(m[2]),
        b: parseFloat(m[3]),
        a: m[4] !== undefined ? parseFloat(m[4]) : 1,
      };
    }
    return null;
  }

  function isLightGrayOrFaint(stroke, opacity) {
    if (opacity < 0.35) return true;
    const rgb = parseRgb(stroke);
    if (!rgb) return false;
    if (rgb.a < 0.35) return true;
    const luma = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
    const sat = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
    return luma > 180 && sat < 24;
  }

  function classifyFill(fillAttr, computedFill) {
    const raw = normalizeColor(fillAttr || '');
    const comp = normalizeColor(computedFill || '');
    if (raw === 'none' || raw === 'transparent') return { kind: 'none' };
    if (!raw && (comp === 'none' || comp === 'transparent')) return { kind: 'none' };

    if (raw.includes('violethatchlight')) return { kind: 'violet-hatch-light' };
    if (raw.includes('violethatch')) return { kind: 'violet-hatch' };
    if (raw.includes('grayhatch')) return { kind: 'gray-hatch' };
    if (raw.startsWith('url(')) return { kind: 'passthrough', raw };

    const rgb = parseRgb(raw || comp);
    if (!rgb || rgb.a < 0.02) return { kind: 'none' };

    // Pure paper white or warm ivory paper
    if (rgb.r >= 244 && rgb.g >= 240 && rgb.b >= 230) {
      return { kind: 'paper', color: raw || comp };
    }

    // Yellow highlighter family (#FFE45C, #FFF29C, #FEF08A, #FDE047)
    if (rgb.r >= 230 && rgb.g >= 200 && rgb.b <= 175 && (rgb.r - rgb.b) >= 70) {
      return { kind: 'highlighter-yellow', color: raw || comp };
    }

    // Soft violet tint -> hand-drawn pen hachure in violet-field mode
    if (mode === 'violet-field' && rgb.b >= 225 && rgb.r >= 215 && rgb.g >= 205 && rgb.b > rgb.g + 6) {
      return { kind: 'violet-hatch-soft', color: raw || comp };
    }

    // Light neutral gray tint
    const luma = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
    const sat = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
    if (luma >= 212 && sat <= 18) {
      return { kind: 'light-gray-tint', color: raw || comp };
    }

    return { kind: 'solid-organic', color: raw || comp };
  }

  // Smooth hand-drawn segment between two points with natural pen bowing & optional overshoot
  function roughLineD(x1, y1, x2, y2, rng, cfg) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1.5) return `M ${fmt(x1)} ${fmt(y1)} L ${fmt(x2)} ${fmt(y2)}`;

    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;

    const rough = cfg.roughness !== undefined ? cfg.roughness : 1.55;
    const lockStart = !!cfg.lockStart || !!cfg.lockEnds;
    const lockEnd = !!cfg.lockEnd || !!cfg.lockEnds;
    const overshoot = cfg.overshoot || 0;

    let sx = x1, sy = y1, ex = x2, ey = y2;
    const endJit = Math.min(2.1, rough * 0.95);
    if (!lockStart) {
      sx += randRange(rng, -endJit, endJit);
      sy += randRange(rng, -endJit, endJit);
    }
    if (!lockEnd) {
      ex += randRange(rng, -endJit, endJit);
      ey += randRange(rng, -endJit, endJit);
    }
    if (overshoot > 0 && len > 20) {
      const os1 = randRange(rng, overshoot * 0.35, overshoot * 0.9);
      const os2 = randRange(rng, overshoot * 0.55, overshoot * 1.25);
      if (!lockStart) { sx -= ux * os1; sy -= uy * os1; }
      if (!lockEnd) { ex += ux * os2; ey += uy * os2; }
    }

    // Noticeable yet disciplined architectural-pen bowing
    const maxBow = Math.min(4.2, Math.sqrt(len) * 0.21) * (cfg.bowing !== undefined ? cfg.bowing : 1.3);
    const bowDir = rng() < 0.5 ? -1 : 1;
    const bow1 = bowDir * randRange(rng, 0.35, 1.0) * maxBow;
    const bow2 = bowDir * randRange(rng, 0.2, 0.95) * maxBow + randRange(rng, -0.75, 0.75) * rough;

    const t1 = randRange(rng, 0.26, 0.39);
    const t2 = randRange(rng, 0.61, 0.76);
    const c1x = sx + (ex - sx) * t1 + nx * bow1;
    const c1y = sy + (ey - sy) * t1 + ny * bow1;
    const c2x = sx + (ex - sx) * t2 + nx * bow2;
    const c2y = sy + (ey - sy) * t2 + ny * bow2;

    return `M ${fmt(sx)} ${fmt(sy)} C ${fmt(c1x)} ${fmt(c1y)}, ${fmt(c2x)} ${fmt(c2y)}, ${fmt(ex)} ${fmt(ey)}`;
  }

  // Hand-drawn open arrowhead (two slightly asymmetric curved flicks at endpoint)
  function buildHandArrowhead(tipX, tipY, dirX, dirY, styleInfo, rng) {
    const len = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / len;
    const uy = dirY / len;
    const headLen = Math.max(9, Math.min(14, styleInfo.strokeWidth * 5.2));
    const spread = 0.44; // ~25 deg
    const cosA = Math.cos(spread + randRange(rng, -0.05, 0.06));
    const sinA = Math.sin(spread + randRange(rng, -0.05, 0.06));
    const cosB = Math.cos(-spread + randRange(rng, -0.06, 0.05));
    const sinB = Math.sin(-spread + randRange(rng, -0.06, 0.05));

    const w1Len = headLen * randRange(rng, 0.92, 1.08);
    const w2Len = headLen * randRange(rng, 0.88, 1.06);
    const w1x = tipX - (ux * cosA - uy * sinA) * w1Len;
    const w1y = tipY - (ux * sinA + uy * cosA) * w1Len;
    const w2x = tipX - (ux * cosB - uy * sinB) * w2Len;
    const w2y = tipY - (ux * sinB + uy * cosB) * w2Len;

    const d1 = roughLineD(w1x, w1y, tipX, tipY, rng, { roughness: 0.7, bowing: 0.7, lockEnd: true });
    const d2 = roughLineD(w2x, w2y, tipX, tipY, rng, { roughness: 0.7, bowing: 0.7, lockEnd: true });
    return svgEl('path', {
      d: `${d1} ${d2}`,
      fill: 'none',
      stroke: styleInfo.stroke,
      'stroke-width': fmt(styleInfo.strokeWidth * 1.05),
      'stroke-opacity': fmt(styleInfo.strokeOpacity),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    });
  }

  // Catmull-Rom points -> smooth cubic Bezier path
  function pointsToSmoothD(pts, closed) {
    if (pts.length < 2) return '';
    if (pts.length === 2) {
      return `M ${fmt(pts[0].x)} ${fmt(pts[0].y)} L ${fmt(pts[1].x)} ${fmt(pts[1].y)}${closed ? ' Z' : ''}`;
    }
    let d = `M ${fmt(pts[0].x)} ${fmt(pts[0].y)}`;
    const n = pts.length;
    const segCount = closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      const a0 = (!closed && i === 0) ? p1 : p0;
      const a3 = (!closed && i === n - 2) ? p2 : p3;
      const cp1x = p1.x + (p2.x - a0.x) / 6;
      const cp1y = p1.y + (p2.y - a0.y) / 6;
      const cp2x = p2.x - (a3.x - p1.x) / 6;
      const cp2y = p2.y - (a3.y - p1.y) / 6;
      d += ` C ${fmt(cp1x)} ${fmt(cp1y)}, ${fmt(cp2x)} ${fmt(cp2y)}, ${fmt(p2.x)} ${fmt(p2.y)}`;
    }
    if (closed) d += ' Z';
    return d;
  }

  // Hand-drawn ellipse / circle (1.08-turn natural freehand pen loop)
  function roughEllipseD(cx, cy, rx, ry, rng, passIdx) {
    const steps = Math.max(12, Math.min(24, Math.round(Math.max(rx, ry) * 0.45)));
    const startAngle = randRange(rng, -0.5, 0.5) + passIdx * 1.1;
    const extraArc = passIdx === 0 ? randRange(rng, 0.32, 0.58) : randRange(rng, 0.12, 0.28);
    const totalAngle = Math.PI * 2 + extraArc;
    const maxR = Math.max(rx, ry);
    const jit = Math.min(2.8, Math.max(0.75, maxR * 0.055));
    const pts = [];
    let prevOff = 0;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const ang = startAngle + totalAngle * t;
      const off = prevOff * 0.48 + randRange(rng, -jit, jit) * 0.52;
      prevOff = off;
      const endDrift = i === steps ? randRange(rng, -1.8, 2.2) : 0;
      pts.push({
        x: cx + (rx + off + endDrift) * Math.cos(ang),
        y: cy + (ry + off * 0.92) * Math.sin(ang),
      });
    }
    return pointsToSmoothD(pts, false);
  }

  // Sample an SVGPathElement along a single subpath with smooth low-frequency wobble
  function roughSinglePathD(tempPath, rng, cfg) {
    const len = tempPath.getTotalLength();
    if (!isFinite(len) || len < 2) return tempPath.getAttribute('d') || '';

    const rawD = (tempPath.getAttribute('d') || '').trim();
    const isClosed = /[zZ]\s*$/.test(rawD);
    if (len < 12) return rawD;

    const step = Math.max(12, Math.min(28, len / Math.max(6, Math.round(len / 18))));
    const count = Math.max(3, Math.round(len / step));
    const pts = [];
    const amp = Math.min(2.85, (cfg.roughness || 1.45) * 1.4);
    let smoothNoise = 0;

    for (let i = 0; i <= count; i++) {
      const dist = (len * i) / count;
      const p = tempPath.getPointAtLength(dist);
      const isEndpoint = !isClosed && (i === 0 || i === count);
      if (isEndpoint && cfg.lockEnds) {
        pts.push({ x: p.x, y: p.y });
        continue;
      }
      const eps = Math.min(2, len * 0.01);
      const pPrev = tempPath.getPointAtLength(Math.max(0, dist - eps));
      const pNext = tempPath.getPointAtLength(Math.min(len, dist + eps));
      const tx = pNext.x - pPrev.x;
      const ty = pNext.y - pPrev.y;
      const tl = Math.hypot(tx, ty) || 1;
      const nx = -ty / tl;
      const ny = tx / tl;

      smoothNoise = smoothNoise * 0.58 + randRange(rng, -amp, amp) * 0.42;
      const weight = isEndpoint ? 0.35 : 1.0;
      pts.push({
        x: p.x + nx * smoothNoise * weight,
        y: p.y + ny * smoothNoise * weight,
      });
    }
    if (isClosed && pts.length > 2) pts.pop();
    return pointsToSmoothD(pts, isClosed);
  }

  function splitSubpaths(d) {
    if (!d) return [];
    const parts = d.trim().split(/(?=[Mm])/).map(s => s.trim()).filter(Boolean);
    if (parts.length <= 1) return [d.trim()];
    if (parts.slice(1).some(p => p.startsWith('m'))) return [d.trim()];
    return parts;
  }

  // Clipped hand-drawn fill (Stabilo angled highlighter swipes OR right-hand -42 deg pen hachure)
  let clipCounter = 0;
  function buildFillGroup(svg, origEl, bbox, fillInfo, fillOpacity, rng) {
    if (!bbox || bbox.width < 2 || bbox.height < 2) return null;
    const g = svgEl('g', { 'data-sketch-fill': fillInfo.kind });
    if (fillOpacity < 0.999) g.setAttribute('opacity', fmt(fillOpacity));

    if (fillInfo.kind === 'paper' || fillInfo.kind === 'solid-organic') {
      const clone = origEl.cloneNode(false);
      clone.removeAttribute('id');
      clone.setAttribute('stroke', 'none');
      clone.setAttribute('fill', fillInfo.color);
      g.appendChild(clone);
      return g;
    }

    if (fillInfo.kind === 'passthrough') {
      const clone = origEl.cloneNode(false);
      clone.removeAttribute('id');
      clone.setAttribute('stroke', 'none');
      clone.setAttribute('fill', fillInfo.raw);
      g.appendChild(clone);
      return g;
    }

    let defs = svg.querySelector('defs');
    if (!defs) {
      defs = svgEl('defs');
      svg.insertBefore(defs, svg.firstChild);
    }
    const clipId = `sk-clip-${++clipCounter}`;
    const clip = svgEl('clipPath', { id: clipId });
    const clipShape = origEl.cloneNode(false);
    clipShape.removeAttribute('id');
    clipShape.removeAttribute('stroke');
    clipShape.removeAttribute('fill');
    clipShape.removeAttribute('style');
    clip.appendChild(clipShape);
    defs.appendChild(clip);

    const clipped = svgEl('g', { 'clip-path': `url(#${clipId})` });

    if (fillInfo.kind === 'highlighter-yellow') {
      // Visible Stabilo-style hand-swiped yellow marker strokes with natural overlap bands & paper breath
      const hlColor = fillInfo.color || '#FFE45C';
      const sw = Math.max(12, Math.min(24, bbox.height * 0.24));
      const stepY = sw * 0.88;
      // Subtle paper-breathing light tint so no harsh white voids appear, while strokes remain unmistakably visible
      const under = origEl.cloneNode(false);
      under.removeAttribute('id');
      under.setAttribute('stroke', 'none');
      under.setAttribute('fill', '#FFF6B3');
      under.setAttribute('fill-opacity', '0.45');
      clipped.appendChild(under);

      // Slightly slanted broad marker strokes (-5 deg like natural right-hand highlight)
      const tilt = -Math.min(18, bbox.width * 0.045);
      for (let y = bbox.y - 6; y <= bbox.y + bbox.height + 16; y += stepY) {
        const y1 = y + randRange(rng, -2.5, 2.5);
        const y2 = y + tilt + randRange(rng, -3.5, 3.5);
        const xStart = bbox.x - 8 + randRange(rng, -4, 6);
        const xEnd = bbox.x + bbox.width + 8 + randRange(rng, -6, 4);
        const d = roughLineD(xStart, y1, xEnd, y2, rng, {
          roughness: 1.8,
          bowing: 1.35,
        });
        clipped.appendChild(svgEl('path', {
          d,
          fill: 'none',
          stroke: hlColor,
          'stroke-width': fmt(sw * randRange(rng, 0.78, 0.96)),
          'stroke-opacity': fmt(randRange(rng, 0.58, 0.78)),
          'stroke-linecap': 'butt',
        }));
      }
      // Second thin marker-edge overlap accent strokes (gives authentic translucent ink pooling)
      for (let y = bbox.y + stepY * 0.45; y <= bbox.y + bbox.height + 8; y += stepY * 1.45) {
        const y1 = y + randRange(rng, -2, 2);
        const y2 = y + tilt + randRange(rng, -3, 3);
        const d = roughLineD(bbox.x - 4, y1, bbox.x + bbox.width + 4, y2, rng, {
          roughness: 1.5,
          bowing: 1.2,
        });
        clipped.appendChild(svgEl('path', {
          d,
          fill: 'none',
          stroke: '#F2C92E',
          'stroke-width': fmt(Math.max(3.5, sw * 0.24)),
          'stroke-opacity': fmt(randRange(rng, 0.24, 0.38)),
          'stroke-linecap': 'round',
        }));
      }
      g.appendChild(clipped);
      return g;
    }

    // Right-hand natural pen hachure (-42 deg: bottom-left -> top-right `/`)
    let baseFill = null;
    let baseOpacity = 0;
    let strokeColor = accent;
    let strokeOpacity = 0.46;
    let strokeW = 1.4;
    let spacing = 10.5;
    const angleDeg = -42;

    if (fillInfo.kind === 'violet-hatch') {
      baseFill = '#F2ECFC';
      baseOpacity = 0.68;
      strokeColor = accent;
      strokeOpacity = 0.44;
      strokeW = 1.4;
      spacing = 10.5;
    } else if (fillInfo.kind === 'violet-hatch-light' || fillInfo.kind === 'violet-hatch-soft') {
      baseFill = '#F4EFFC';
      baseOpacity = fillInfo.kind === 'violet-hatch-soft' ? 0.6 : 0.28;
      strokeColor = accent;
      strokeOpacity = 0.34;
      strokeW = 1.25;
      spacing = 12.5;
    } else if (fillInfo.kind === 'gray-hatch') {
      baseFill = mode === 'violet-field' ? '#F7F3EA' : '#FAFAFA';
      baseOpacity = 0.5;
      strokeColor = '#7A766E';
      strokeOpacity = 0.44;
      strokeW = 1.3;
      spacing = 11.2;
    } else if (fillInfo.kind === 'light-gray-tint') {
      const isLarge = bbox.width * bbox.height > 36000;
      baseFill = fillInfo.color;
      baseOpacity = isLarge ? 0.65 : 0.52;
      strokeColor = '#8E8B84';
      strokeOpacity = isLarge ? 0.18 : 0.28;
      strokeW = 1.1;
      spacing = isLarge ? 17 : 12.5;
    }

    if (baseFill && baseOpacity > 0) {
      const wash = origEl.cloneNode(false);
      wash.removeAttribute('id');
      wash.setAttribute('stroke', 'none');
      wash.setAttribute('fill', baseFill);
      wash.setAttribute('fill-opacity', fmt(baseOpacity));
      clipped.appendChild(wash);
    }

    const rad = (angleDeg * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const diag = Math.hypot(bbox.width, bbox.height) + 28;
    const cx = bbox.x + bbox.width / 2;
    const cy = bbox.y + bbox.height / 2;
    const nx = -dy;
    const ny = dx;

    for (let offset = -diag / 2; offset <= diag / 2; offset += spacing * randRange(rng, 0.80, 1.22)) {
      const jitterAng = randRange(rng, -0.042, 0.042); // ±2.4 deg organic pen angle variation
      const ldx = Math.cos(rad + jitterAng);
      const ldy = Math.sin(rad + jitterAng);
      const mx = cx + nx * offset;
      const my = cy + ny * offset;
      const half = diag * 0.56;
      const d = roughLineD(mx - ldx * half, my - ldy * half, mx + ldx * half, my + ldy * half, rng, {
        roughness: 1.25,
        bowing: 1.15,
      });
      clipped.appendChild(svgEl('path', {
        d,
        fill: 'none',
        stroke: strokeColor,
        'stroke-width': fmt(strokeW * randRange(rng, 0.84, 1.18)),
        'stroke-opacity': fmt(strokeOpacity * randRange(rng, 0.82, 1.18)),
        'stroke-linecap': 'round',
      }));
    }

    g.appendChild(clipped);
    return g;
  }

  function appendStrokePasses(group, dPass1, dPass2, styleInfo, doublePass, skipMarkers) {
    const p1Attrs = {
      d: dPass1,
      fill: 'none',
      stroke: styleInfo.stroke,
      'stroke-width': fmt(styleInfo.strokeWidth * (doublePass ? 1.08 : 1.02)),
      'stroke-opacity': fmt(styleInfo.strokeOpacity * (doublePass ? 0.96 : 1.0)),
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    };
    if (styleInfo.dasharray) p1Attrs['stroke-dasharray'] = styleInfo.dasharray;
    if (!skipMarkers) {
      if (styleInfo.markerStart) p1Attrs['marker-start'] = styleInfo.markerStart;
      if (styleInfo.markerEnd) p1Attrs['marker-end'] = styleInfo.markerEnd;
      if (styleInfo.markerMid) p1Attrs['marker-mid'] = styleInfo.markerMid;
    }
    group.appendChild(svgEl('path', p1Attrs));

    if (doublePass && dPass2) {
      group.appendChild(svgEl('path', {
        d: dPass2,
        fill: 'none',
        stroke: styleInfo.stroke,
        'stroke-width': fmt(Math.max(0.85, styleInfo.strokeWidth * 0.66)),
        'stroke-opacity': fmt(styleInfo.strokeOpacity * 0.48),
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }));
    }
  }

  function isInsideProtectedContainer(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const tag = cur.tagName.toLowerCase();
      if (tag === 'defs' || tag === 'clippath' || tag === 'mask' || tag === 'pattern' || tag === 'marker') {
        return true;
      }
      if (cur.hasAttribute('data-no-sketch') || cur.getAttribute('data-sketch') === 'off') {
        return true;
      }
      cur = cur.parentNode;
    }
    return false;
  }

  const diagramFontZh = '"DM Sans Official", "PingFang SC", "Noto Sans CJK SC", "Noto Sans SC", sans-serif';
  const diagramFontEn = '"DM Sans Official", "Inter", sans-serif';
  const diagramMonoFont = '"IBM Plex Mono", "SFMono-Regular", "DejaVu Sans Mono", "Menlo", "Noto Sans CJK SC", monospace';

  function looksLikeCodeLine(textStr) {
    const s = (textStr || '').trim();
    if (!s) return false;
    const hasCjk = /[\u4e00-\u9fff]/.test(s);
    if (hasCjk) return false;
    return /[{}\[\]=<>]|":|"op"|^\s*[a-zA-Z_$][\w$]*\s*\(/.test(s);
  }

  const svgs = Array.from(document.querySelectorAll('svg'));
  svgs.forEach((svg, svgIdx) => {
    if (svg.getAttribute('aria-hidden') === 'true') return;
    if (svg.classList.contains('hand-arrow')) return;
    if (svg.getAttribute('data-sketch') === 'off') return;
    if (svg.getAttribute('data-sketch-done') === '1') return;

    svg.setAttribute('data-sketch-done', '1');

    // 1. Switch diagram labels to handwritten font matching stickman margin notes
    const texts = Array.from(svg.querySelectorAll('text'));
    texts.forEach(t => {
      if (isInsideProtectedContainer(t)) return;
      const curFamily = (t.getAttribute('font-family') || '').toLowerCase();
      const isMono = curFamily.includes('mono') || t.getAttribute('data-code') === '1' || looksLikeCodeLine(t.textContent);
      if (isMono) {
        t.setAttribute('font-family', diagramMonoFont);
      } else if (lang === 'zh') {
        t.setAttribute('font-family', diagramFontZh);
        if (t.getAttribute('font-style') === 'italic') {
          t.setAttribute('font-style', 'normal');
        }
      } else {
        t.setAttribute('font-family', diagramFontEn);
      }
    });

    // Collect text boxes so hatching never obscures readable diagram copy
    const textBoxes = texts.map(t => {
      try {
        const b = t.getBBox();
        return (b && b.width > 0 && b.height > 0) ? b : null;
      } catch (_) { return null; }
    }).filter(Boolean);

    function rectContainsAnyText(b) {
      if (!b || b.width < 60 || b.height < 40) return false;
      return textBoxes.some(tb => {
        const cx = tb.x + tb.width / 2;
        const cy = tb.y + tb.height / 2;
        return cx >= b.x + 2 && cx <= b.x + b.width - 2 && cy >= b.y + 2 && cy <= b.y + b.height - 2;
      });
    }

    // 2. Transform geometric shapes in document order
    const shapes = Array.from(svg.querySelectorAll('line, rect, circle, ellipse, polyline, polygon, path'))
      .filter(el => !isInsideProtectedContainer(el));

    shapes.forEach((el, shapeIdx) => {
      const tag = el.tagName.toLowerCase();
      const cs = window.getComputedStyle(el);
      const fillAttr = el.getAttribute('fill');
      const strokeAttr = el.getAttribute('stroke');
      const compFill = cs.fill;
      const compStroke = cs.stroke;

      const stroke = (strokeAttr && strokeAttr !== 'none')
        ? strokeAttr
        : (compStroke && compStroke !== 'none' ? compStroke : 'none');
      const hasStroke = stroke !== 'none' && stroke !== 'transparent';
      const strokeWidth = parseFloat(el.getAttribute('stroke-width') || cs.strokeWidth || '1.5') || 1.5;
      const elOpacity = parseFloat(el.getAttribute('opacity') || cs.opacity || '1');
      const strokeOpacity = (parseFloat(el.getAttribute('stroke-opacity') || cs.strokeOpacity || '1')) * elOpacity;
      const fillOpacity = (parseFloat(el.getAttribute('fill-opacity') || cs.fillOpacity || '1')) * elOpacity;
      const dasharray = el.getAttribute('stroke-dasharray') || (cs.strokeDasharray !== 'none' ? cs.strokeDasharray : '');
      const markerStart = el.getAttribute('marker-start') || '';
      const markerEnd = el.getAttribute('marker-end') || '';
      const markerMid = el.getAttribute('marker-mid') || '';
      const transform = el.getAttribute('transform') || '';

      let bbox = null;
      try { bbox = el.getBBox(); } catch (_) {}

      const fillInfo = classifyFill(fillAttr, compFill);
      const isHatchFill = fillInfo.kind === 'violet-hatch' || fillInfo.kind === 'violet-hatch-light' ||
        fillInfo.kind === 'violet-hatch-soft' || fillInfo.kind === 'gray-hatch' || fillInfo.kind === 'light-gray-tint';
      const effectiveFillInfo = (tag === 'rect' && isHatchFill && rectContainsAnyText(bbox))
        ? { kind: 'paper', color: '#FCF9F2' }
        : fillInfo;
      const hasFill = effectiveFillInfo.kind !== 'none';
      if (!hasFill && !hasStroke) return;

      const seedStr = `${svgIdx}:${shapeIdx}:${tag}:${bbox ? `${Math.round(bbox.x)},${Math.round(bbox.y)},${Math.round(bbox.width)},${Math.round(bbox.height)}` : ''}`;
      const rng = makeRng(hashStr(seedStr));

      const faintLine = isLightGrayOrFaint(stroke, strokeOpacity);
      const isDashed = !!dasharray && dasharray !== 'none';
      const doublePass = hasStroke && !isDashed && !faintLine && strokeWidth >= 1.1;

      const styleInfo = {
        stroke,
        strokeWidth,
        strokeOpacity,
        dasharray: isDashed ? dasharray : '',
        markerStart,
        markerEnd,
        markerMid,
      };

      const wrapper = svgEl('g', { 'data-sketch-from': tag });
      if (transform) wrapper.setAttribute('transform', transform);

      const isTiny = bbox && bbox.width <= 13 && bbox.height <= 13;

      if (hasFill) {
        if (isTiny) {
          const clone = el.cloneNode(false);
          clone.removeAttribute('id');
          clone.removeAttribute('transform');
          clone.setAttribute('stroke', 'none');
          wrapper.appendChild(clone);
        } else {
          const fillNode = buildFillGroup(svg, el, bbox, effectiveFillInfo, fillOpacity, rng);
          if (fillNode) {
            fillNode.querySelectorAll('[transform]').forEach(n => n.removeAttribute('transform'));
            wrapper.appendChild(fillNode);
          }
        }
      }

      if (hasStroke) {
        if (tag === 'line') {
          const x1 = parseFloat(el.getAttribute('x1') || '0');
          const y1 = parseFloat(el.getAttribute('y1') || '0');
          const x2 = parseFloat(el.getAttribute('x2') || '0');
          const y2 = parseFloat(el.getAttribute('y2') || '0');
          const replaceEndMarker = !!markerEnd;
          const replaceStartMarker = !!markerStart;
          const cfg = {
            roughness: faintLine ? 0.85 : 1.55,
            bowing: faintLine ? 0.7 : 1.25,
            lockStart: replaceStartMarker || faintLine,
            lockEnd: replaceEndMarker || faintLine,
          };
          const d1 = roughLineD(x1, y1, x2, y2, rng, cfg);
          const d2 = doublePass ? roughLineD(x1, y1, x2, y2, rng, { ...cfg, roughness: 1.95 }) : '';
          appendStrokePasses(wrapper, d1, d2, styleInfo, doublePass, replaceEndMarker || replaceStartMarker);
          if (replaceEndMarker) wrapper.appendChild(buildHandArrowhead(x2, y2, x2 - x1, y2 - y1, styleInfo, rng));
          if (replaceStartMarker) wrapper.appendChild(buildHandArrowhead(x1, y1, x1 - x2, y1 - y2, styleInfo, rng));
        } else if (tag === 'rect') {
          const x = parseFloat(el.getAttribute('x') || '0');
          const y = parseFloat(el.getAttribute('y') || '0');
          const w = parseFloat(el.getAttribute('width') || '0');
          const h = parseFloat(el.getAttribute('height') || '0');
          // Architectural sketch micro-overshoot on corners for unmistakable hand-drawn character
          const os = (w > 28 && h > 22 && !isDashed) ? 3.8 : 0;
          const sides = [
            [x, y, x + w, y],
            [x + w, y, x + w, y + h],
            [x + w, y + h, x, y + h],
            [x, y + h, x, y],
          ];
          const cfg = { roughness: faintLine ? 0.9 : 1.55, bowing: 1.25, overshoot: os };
          const d1 = sides.map(s => roughLineD(s[0], s[1], s[2], s[3], rng, cfg)).join(' ');
          const d2 = doublePass
            ? sides.map(s => roughLineD(s[0], s[1], s[2], s[3], rng, { ...cfg, overshoot: os * 0.45, roughness: 1.95 })).join(' ')
            : '';
          appendStrokePasses(wrapper, d1, d2, styleInfo, doublePass, false);
        } else if (tag === 'circle' || tag === 'ellipse') {
          const cx = parseFloat(el.getAttribute('cx') || '0');
          const cy = parseFloat(el.getAttribute('cy') || '0');
          const rx = parseFloat(el.getAttribute(tag === 'circle' ? 'r' : 'rx') || '0');
          const ry = parseFloat(el.getAttribute(tag === 'circle' ? 'r' : 'ry') || '0');
          if (rx <= 5.5 && ry <= 5.5) {
            const d1 = roughEllipseD(cx, cy, rx, ry, rng, 0);
            appendStrokePasses(wrapper, d1, '', styleInfo, false, false);
          } else {
            const d1 = roughEllipseD(cx, cy, rx, ry, rng, 0);
            const d2 = doublePass ? roughEllipseD(cx, cy, rx, ry, rng, 1) : '';
            appendStrokePasses(wrapper, d1, d2, styleInfo, doublePass, false);
          }
        } else if (tag === 'polyline' || tag === 'polygon') {
          const rawPts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number).filter(n => !isNaN(n));
          const pts = [];
          for (let i = 0; i + 1 < rawPts.length; i += 2) pts.push({ x: rawPts[i], y: rawPts[i + 1] });
          if (pts.length >= 2) {
            const closed = tag === 'polygon';
            const segs = [];
            for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1]]);
            if (closed && pts.length > 2) segs.push([pts[pts.length - 1], pts[0]]);
            const replaceEndMarker = !!markerEnd && !closed;
            const cfg = {
              roughness: isTiny ? 0.6 : (faintLine ? 0.9 : 1.5),
              bowing: isTiny ? 0.5 : 1.2,
              lockEnds: !!(markerStart || markerEnd || isTiny),
            };
            const d1 = segs.map(([a, b]) => roughLineD(a.x, a.y, b.x, b.y, rng, cfg)).join(' ');
            const d2 = (doublePass && !isTiny)
              ? segs.map(([a, b]) => roughLineD(a.x, a.y, b.x, b.y, rng, { ...cfg, roughness: 1.9 })).join(' ')
              : '';
            appendStrokePasses(wrapper, d1, d2, styleInfo, doublePass && !isTiny, replaceEndMarker);
            if (replaceEndMarker) {
              const pLast = pts[pts.length - 1];
              const pPrev = pts[pts.length - 2];
              wrapper.appendChild(buildHandArrowhead(pLast.x, pLast.y, pLast.x - pPrev.x, pLast.y - pPrev.y, styleInfo, rng));
            }
          }
        } else if (tag === 'path') {
          const rawD = el.getAttribute('d') || '';
          const subpaths = splitSubpaths(rawD);
          const replaceEndMarker = !!markerEnd && subpaths.length === 1;
          const lockEnds = !!(markerStart || markerEnd || isTiny);
          const cfg = { roughness: faintLine ? 0.85 : 1.5, lockEnds };

          const renderPass = (passRough) => {
            if (subpaths.length === 1) {
              return roughSinglePathD(el, rng, { ...cfg, roughness: passRough });
            }
            const out = [];
            for (const sub of subpaths) {
              const tmp = svgEl('path', { d: sub });
              svg.appendChild(tmp);
              out.push(roughSinglePathD(tmp, rng, { ...cfg, roughness: passRough }));
              svg.removeChild(tmp);
            }
            return out.join(' ');
          };

          const d1 = renderPass(cfg.roughness);
          const d2 = (doublePass && !isTiny) ? renderPass(cfg.roughness * 1.35) : '';
          appendStrokePasses(wrapper, d1, d2, styleInfo, doublePass && !isTiny, replaceEndMarker);
          if (replaceEndMarker) {
            const totalL = el.getTotalLength();
            if (totalL > 6) {
              const pEnd = el.getPointAtLength(totalL);
              const pPrev = el.getPointAtLength(Math.max(0, totalL - 8));
              wrapper.appendChild(buildHandArrowhead(pEnd.x, pEnd.y, pEnd.x - pPrev.x, pEnd.y - pPrev.y, styleInfo, rng));
            }
          }
        }
      }

      if (el.parentNode) {
        el.parentNode.replaceChild(wrapper, el);
      }
    });
  });
}

module.exports = {
  SKETCH_BROWSER_FN,
  inlineLocalImages,
  findSystemChromeFallback,
};
