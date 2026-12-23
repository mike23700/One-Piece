import * as THREE from 'three';

const DISPLAY = 'Cinzel';
const BODY = '"Cormorant Garamond"';

let MAX_ANISO = 8;
export function setAnisotropy(n) { MAX_ANISO = Math.min(16, n || 8); }

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  return c;
}

export function canvasTexture(canvas, { repeat = null, srgb = true, aniso = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (aniso) t.anisotropy = MAX_ANISO;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.needsUpdate = true;
  return t;
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function trackedText(ctx, text, x, y, tracking = 0, align = 'left') {
  const chars = Array.from(text);
  const widths = chars.map((c) => ctx.measureText(c).width);
  let total = widths.reduce((a, b) => a + b, 0) + tracking * Math.max(0, chars.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cx, y);
    cx += widths[i] + tracking;
  }
  ctx.textAlign = prev;
  return total;
}

export function wrapText(ctx, text, maxWidth) {
  const out = [];
  for (const raw of String(text).split('\n')) {
    if (!raw.trim()) { out.push(''); continue; }
    const words = raw.split(/\s+/);
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxWidth && line) {
        out.push(line);
        line = w;
      } else {
        line = test;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Procedural wall / floor / material textures                        */
/* ------------------------------------------------------------------ */

function speckle(ctx, w, h, r, count, alpha, light = true) {
  for (let i = 0; i < count; i++) {
    const x = r() * w, y = r() * h, s = 0.5 + r() * 2.2;
    ctx.fillStyle = light
      ? `rgba(255,255,255,${alpha * (0.4 + r() * 0.6)})`
      : `rgba(0,0,0,${alpha * (0.4 + r() * 0.6)})`;
    ctx.fillRect(x, y, s, s);
  }
}

function softBlobs(ctx, w, h, r, count, alpha, light = true) {
  for (let i = 0; i < count; i++) {
    const x = r() * w, y = r() * h, rad = 40 + r() * 180;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const col = light ? '255,255,255' : '0,0,0';
    g.addColorStop(0, `rgba(${col},${alpha * (0.5 + r() * 0.5)})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
}

/** Long baked side-wall texture: plaster + wainscot + mouldings. Ratio D:H = 26:7.2 */
export function makeWallTexture(p) {
  const W = 2048, H = 568, PPM = W / 26;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const r = rng(p.seed || 7);

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, p.top);
  g.addColorStop(0.35, p.base);
  g.addColorStop(0.8, p.base);
  g.addColorStop(1, p.baseBottom || p.base);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  softBlobs(ctx, W, H, r, 26, 0.035, true);
  softBlobs(ctx, W, H, r, 26, 0.05, false);
  speckle(ctx, W, H, r, 2600, 0.035, true);
  speckle(ctx, W, H, r, 2200, 0.03, false);

  // faint vertical bays
  for (let i = 0; i < 8; i++) {
    const x = (i / 8) * W;
    const lg = ctx.createLinearGradient(x, 0, x + 26, 0);
    lg.addColorStop(0, 'rgba(0,0,0,0.10)');
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(x, 0, 26, H);
  }

  // crown moulding
  const crownH = 0.3 * PPM;
  ctx.fillStyle = p.crown || 'rgba(255,255,255,0.10)';
  ctx.fillRect(0, 0, W, crownH);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(0, crownH - 3, W, 3);
  ctx.fillStyle = p.gold;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(0, crownH + 4, W, 2.5);
  ctx.globalAlpha = 1;

  // wainscot
  const wh = 1.08 * PPM; // 1.08 m
  const yRail = H - wh;
  ctx.fillStyle = p.wainscot;
  ctx.fillRect(0, yRail, W, wh);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, yRail, W, 3);
  // rail light
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(0, yRail + 3, W, 2);

  // panels (8 bays, 3.25m each)
  const bayW = W / 8;
  for (let i = 0; i < 8; i++) {
    const px = i * bayW + 0.42 * PPM;
    const pw = bayW - 0.84 * PPM;
    const py = yRail + 0.2 * PPM;
    const ph = wh - 0.42 * PPM;
    // recessed panel
    ctx.fillStyle = p.panel || 'rgba(0,0,0,0.10)';
    rr(ctx, px, py, pw, ph, 6);
    ctx.fill();
    // bevel: dark outside, light inside
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.32)';
    rr(ctx, px, py, pw, ph, 6);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    rr(ctx, px + 5, py + 5, pw - 10, ph - 10, 4);
    ctx.stroke();
  }

  // gold rail line
  ctx.fillStyle = p.gold;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(0, yRail - 3, W, 4);
  ctx.globalAlpha = 0.35;
  ctx.fillRect(0, yRail - 9, W, 2);
  ctx.globalAlpha = 1;

  // baseboard
  const bb = 0.2 * PPM;
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(0, H - bb, W, bb);
  ctx.fillStyle = p.gold;
  ctx.globalAlpha = 0.5;
  ctx.fillRect(0, H - bb, W, 2);
  ctx.globalAlpha = 1;

  return canvasTexture(c);
}

/** Small tileable plaster texture for door walls */
export function makePlasterTexture(p) {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const r = rng(p.seed || 3);
  ctx.fillStyle = p.base;
  ctx.fillRect(0, 0, S, S);
  softBlobs(ctx, S, S, r, 10, 0.035, true);
  softBlobs(ctx, S, S, r, 10, 0.05, false);
  speckle(ctx, S, S, r, 1800, 0.035, true);
  speckle(ctx, S, S, r, 1500, 0.03, false);
  // vertical plaster strokes
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.012 + r() * 0.02})`;
    ctx.fillRect(r() * S, 0, 1 + r() * 3, S);
  }
  return canvasTexture(c, { repeat: [1, 1] });
}

/** Marble / stone floor. Returns tileable texture (repeat set by caller). */
export function makeFloorTexture(p) {
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const r = rng(p.seed || 11);
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, p.base);
  g.addColorStop(0.5, p.base2 || p.base);
  g.addColorStop(1, p.base);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  softBlobs(ctx, S, S, r, 18, 0.07, p.lightVeins !== false);
  softBlobs(ctx, S, S, r, 18, 0.08, false);

  // tiles: 2x2 large slabs per tile
  ctx.strokeStyle = p.grout || 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(S / 2, 0); ctx.lineTo(S / 2, S);
  ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(S / 2 + 3, 0); ctx.lineTo(S / 2 + 3, S);
  ctx.moveTo(0, S / 2 + 3); ctx.lineTo(S, S / 2 + 3);
  ctx.stroke();

  // veins
  const veins = p.veins || 26;
  for (let i = 0; i < veins; i++) {
    let x = r() * S, y = r() * S, ang = r() * Math.PI * 2;
    const steps = 14 + Math.floor(r() * 26);
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < steps; s++) {
      ang += (r() - 0.5) * 1.1;
      x += Math.cos(ang) * (10 + r() * 26);
      y += Math.sin(ang) * (10 + r() * 26);
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i % 3 === 0
      ? (p.veinLight || 'rgba(255,244,224,0.10)')
      : (p.veinDark || 'rgba(0,0,0,0.24)');
    ctx.lineWidth = 0.8 + r() * 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  speckle(ctx, S, S, r, 2200, 0.035, true);
  speckle(ctx, S, S, r, 2200, 0.035, false);
  return canvasTexture(c, { repeat: [1, 1] });
}

export function makeCarpetTexture(p) {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const r = rng(p.seed || 5);
  ctx.fillStyle = p.base;
  ctx.fillRect(0, 0, S, S);
  speckle(ctx, S, S, r, 9000, 0.10, false);
  speckle(ctx, S, S, r, 6000, 0.06, true);
  softBlobs(ctx, S, S, r, 10, 0.10, false);
  return canvasTexture(c, { repeat: [1, 1] });
}

/* ------------------------------------------------------------------ */
/*  Artwork textures                                                   */
/* ------------------------------------------------------------------ */

/**
 * Draws an image on a paper mount, museum-plate style.
 */
export function makeArtTexture(img, contentW, contentH, opts = {}) {
  const ppm = opts.ppm || 340;
  const W = Math.round(contentW * ppm);
  const H = Math.round(contentH * ppm);
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const r = rng(opts.seed || 4);
  const paperA = opts.paperA || '#efe6d3';
  const paperB = opts.paperB || '#d8ccb3';

  const bg = ctx.createLinearGradient(0, 0, W * 0.3, H);
  bg.addColorStop(0, paperA);
  bg.addColorStop(1, paperB);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  softBlobs(ctx, W, H, r, 10, 0.05, true);
  speckle(ctx, W, H, r, 1400, 0.04, false);

  // fine inner rule
  ctx.strokeStyle = 'rgba(70,50,25,0.35)';
  ctx.lineWidth = Math.max(1.5, W * 0.003);
  ctx.strokeRect(W * 0.028, H * 0.028, W - W * 0.056, H - H * 0.056);

  const margin = opts.margin ?? 0.075;
  const availW = W * (1 - margin * 2);
  const availH = H * (1 - margin * 2);
  const s = Math.min(availW / img.width, availH / img.height);
  const dw = img.width * s, dh = img.height * s;
  const dx = (W - dw) / 2, dy = (H - dh) / 2;

  // soft shadow under the print
  ctx.save();
  ctx.shadowColor = 'rgba(30,18,8,0.45)';
  ctx.shadowBlur = W * 0.035;
  ctx.shadowOffsetY = W * 0.012;
  ctx.fillStyle = '#111';
  ctx.fillRect(dx, dy, dw, dh);
  ctx.restore();

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, dw, dh);

  // hairline around image
  ctx.strokeStyle = 'rgba(20,12,6,0.4)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(dx, dy, dw, dh);

  // gentle vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(20,10,0,0.20)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  return canvasTexture(c);
}

/** Rendered map board: parchment, world map, title and compass. */
export function makeMapTexture(img, title, sub) {
  const S = 1500;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const r = rng(21);

  // parchment
  const bg = ctx.createRadialGradient(S * 0.5, S * 0.48, S * 0.1, S * 0.5, S * 0.5, S * 0.8);
  bg.addColorStop(0, '#f0e2c2');
  bg.addColorStop(0.65, '#dfcb9f');
  bg.addColorStop(1, '#b9996a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);
  softBlobs(ctx, S, S, r, 30, 0.08, false);
  softBlobs(ctx, S, S, r, 16, 0.10, true);
  speckle(ctx, S, S, r, 3200, 0.05, false);

  // border lines
  ctx.strokeStyle = 'rgba(60,40,18,0.75)';
  ctx.lineWidth = 6;
  ctx.strokeRect(34, 34, S - 68, S - 68);
  ctx.lineWidth = 2;
  ctx.strokeRect(50, 50, S - 100, S - 100);

  // rhumb lines
  ctx.save();
  ctx.translate(S * 0.5, S * 0.55);
  ctx.strokeStyle = 'rgba(70,50,25,0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * S, Math.sin(a) * S);
    ctx.stroke();
  }
  for (const rad of [S * 0.2, S * 0.34, S * 0.46]) {
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // map image (transparent png) centered a bit low
  const mapSize = S * 0.72;
  ctx.imageSmoothingQuality = 'high';
  ctx.save();
  ctx.shadowColor = 'rgba(30,20,5,0.35)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(img, (S - mapSize) / 2, S * 0.16, mapSize, mapSize);
  ctx.restore();

  // title
  ctx.fillStyle = '#2a1c0d';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `900 ${S * 0.058}px ${DISPLAY}`;
  trackedText(ctx, title, S / 2, 128, S * 0.007, 'center');
  ctx.fillStyle = '#6a4a20';
  ctx.font = `600 ${S * 0.022}px ${DISPLAY}`;
  trackedText(ctx, sub, S / 2, 178, S * 0.006, 'center');
  // rule
  ctx.strokeStyle = 'rgba(60,40,18,0.7)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(S * 0.34, 200); ctx.lineTo(S * 0.66, 200);
  ctx.stroke();

  // compass rose bottom-left
  drawCompass(ctx, 210, S - 210, 118, '#3a2712', 'rgba(240,226,194,0.85)');
  // footer note
  ctx.fillStyle = '#4a3418';
  ctx.font = `italic 500 ${S * 0.026}px ${BODY}`;
  ctx.textAlign = 'right';
  ctx.fillText('Carte indicative — d’après les cartes de l’univers de One Piece', S - 84, S - 86);

  return canvasTexture(c);
}

function drawCompass(ctx, cx, cy, R, ink, paper) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  for (const [rad, lw] of [[R, 4], [R * 0.86, 2], [R * 0.42, 2]]) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  // 8 point star
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const len = i % 2 === 0 ? R * 0.95 : R * 0.6;
    const w = R * (i % 2 === 0 ? 0.17 : 0.11);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.lineTo(Math.cos(a + Math.PI / 2) * w, Math.sin(a + Math.PI / 2) * w);
    ctx.lineTo(Math.cos(a - Math.PI / 2) * w, Math.sin(a - Math.PI / 2) * w);
    ctx.closePath();
    ctx.fill();
    // light half
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.lineTo(Math.cos(a + Math.PI / 2) * w, Math.sin(a + Math.PI / 2) * w);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = paper;
    ctx.fill();
    ctx.fillStyle = ink;
  }
  ctx.restore();
}

/** Transparent compass rose decal for the floor. */
export function makeFloorCompassTexture() {
  const S = 1400;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  const gold = 'rgba(214,176,106,0.9)';
  const goldSoft = 'rgba(214,176,106,0.55)';
  const cx = S / 2, cy = S / 2;

  // rings
  for (const [rad, lw, a] of [[600, 3, 0.5], [565, 8, 0.75], [520, 2, 0.5], [360, 2, 0.45], [120, 3, 0.8]]) {
    ctx.strokeStyle = `rgba(214,176,106,${a})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  // ticks
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const r0 = i % 4 === 0 ? 520 : 548;
    ctx.strokeStyle = goldSoft;
    ctx.lineWidth = i % 4 === 0 ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * 565, cy + Math.sin(a) * 565);
    ctx.stroke();
  }
  // main star (16 points: 4 long, 4 medium, 8 short)
  const points = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
    const len = i % 4 === 0 ? 500 : i % 2 === 0 ? 380 : 210;
    const w = i % 4 === 0 ? 62 : i % 2 === 0 ? 46 : 26;
    points.push({ a, len, w });
  }
  for (const p of points) {
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(p.a) * p.len, cy + Math.sin(p.a) * p.len);
    ctx.lineTo(cx + Math.cos(p.a + Math.PI / 2) * p.w, cy + Math.sin(p.a + Math.PI / 2) * p.w);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.fillStyle = 'rgba(214,176,106,0.30)';
    ctx.fill();
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }
  // letters
  ctx.fillStyle = 'rgba(238,208,148,0.95)';
  ctx.font = `900 74px ${DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const L = 648;
  ctx.fillText('N', cx, cy - L);
  ctx.fillText('S', cx, cy + L);
  ctx.fillText('E', cx + L, cy);
  ctx.fillText('O', cx - L, cy);
  ctx.font = `600 40px ${DISPLAY}`;
  ctx.fillStyle = 'rgba(214,176,106,0.8)';
  ctx.fillText('GRAND LINE', cx, cy + 34);

  return canvasTexture(c);
}

/* ------------------------------------------------------------------ */
/*  Wall texts, plaques, timeline                                      */
/* ------------------------------------------------------------------ */

export const WALL_PALETTE = {
  creamOnDark: {
    kicker: '#d8b672', title: '#f4ead6', body: 'rgba(244,234,214,0.88)',
    foot: '#d8b672', rule: '#d8b672',
  },
  darkOnLight: {
    kicker: '#8a6a33', title: '#2a1d11', body: 'rgba(42,29,17,0.86)',
    foot: '#8a6a33', rule: '#8a6a33',
  },
  goldOnDark: {
    kicker: '#e0c184', title: '#f6e8c8', body: 'rgba(246,232,200,0.86)',
    foot: '#e0c184', rule: '#e0c184',
  },
};

/**
 * Transparent text panel (painted-on-wall typography).
 */
export function makeWallTextTexture(spec, opts = {}) {
  const widthPx = opts.widthPx || 1200;
  const heightPx = opts.heightPx || Math.round(widthPx * 0.72);
  const align = opts.align || 'left';
  const pal = opts.palette || WALL_PALETTE.creamOnDark;
  const c = makeCanvas(widthPx, heightPx);
  const ctx = c.getContext('2d');
  const padX = widthPx * 0.055;
  const padY = heightPx * 0.06;
  const maxW = widthPx - padX * 2;
  const availH = heightPx - padY * 2;
  const xText = align === 'center' ? widthPx / 2 : padX;
  const isCenter = align === 'center';

  let k = 1;
  let layout = null;
  for (let iter = 0; iter < 16; iter++) {
    const s = widthPx / 1200;
    const kick = 24 * s * k;
    const ttl = 86 * s * k;
    const bod = 41 * s * k;
    const ft = 21 * s * k;
    const titleFont = `700 ${ttl}px ${DISPLAY}`;
    const bodyFont = `500 ${bod}px ${BODY}`;
    ctx.font = titleFont;
    const titleLines = spec.title ? wrapText(ctx, spec.title, isCenter ? maxW * 0.92 : maxW) : [];
    ctx.font = bodyFont;
    const bodyLines = spec.body ? wrapText(ctx, spec.body, isCenter ? maxW * 0.86 : maxW) : [];
    const kickH = spec.kicker ? kick * 2.1 : 0;
    const titleH = titleLines.length * ttl * 1.14;
    const ruleH = 46 * s * k;
    const bodyH = bodyLines.length * bod * 1.3;
    const footH = spec.foot ? ft * 2.1 + 26 * s * k : 0;
    const gap1 = titleLines.length ? 20 * s * k : 0;
    const gap2 = bodyLines.length ? 34 * s * k : 0;
    const total = kickH + gap1 + titleH + (bodyLines.length ? gap2 : 0) + (bodyLines.length ? ruleH * 0.5 : 0) + bodyH + footH;
    layout = { s, kick, ttl, bod, ft, titleFont, bodyFont, titleLines, bodyLines, kickH, titleH, ruleH, bodyH, footH, gap1, gap2, total };
    if (total <= availH || k <= 0.5) break;
    k -= 0.055;
  }
  const L = layout;
  let y = padY + Math.max(0, (availH - L.total) * (opts.valign === 'center' ? 0.5 : 0.12));
  ctx.textBaseline = 'alphabetic';
  // les titres et le corps suivent l'alignement demandé (le kicker et le pied gèrent le leur)
  ctx.textAlign = isCenter ? 'center' : 'left';

  if (spec.kicker) {
    ctx.font = `600 ${L.kick}px ${DISPLAY}`;
    ctx.fillStyle = pal.kicker;
    const tr = L.kick * 0.34;
    if (isCenter) trackedText(ctx, spec.kicker, xText, y + L.kick, tr, 'center');
    else trackedText(ctx, spec.kicker, xText, y + L.kick, tr, 'left');
    y += L.kickH + L.gap1;
  }
  if (L.titleLines.length) {
    ctx.font = L.titleFont;
    ctx.fillStyle = pal.title;
    for (const line of L.titleLines) {
      ctx.fillText(line, xText, y + L.ttl * 0.82);
      y += L.ttl * 1.14;
    }
  }
  if (L.bodyLines.length) {
    y += L.gap2 * 0.55;
    // rule
    ctx.fillStyle = pal.rule;
    const rw = 76 * L.s;
    if (isCenter) ctx.fillRect(xText - rw / 2, y, rw, Math.max(2, 3 * L.s));
    else ctx.fillRect(padX, y, rw, Math.max(2, 3 * L.s));
    y += L.ruleH * 0.5 + L.gap2 * 0.7;
    ctx.font = L.bodyFont;
    ctx.fillStyle = pal.body;
    for (const line of L.bodyLines) {
      ctx.fillText(line, xText, y + L.bod * 0.86);
      y += L.bod * 1.3;
    }
  }
  if (spec.foot) {
    y += 26 * L.s + 6;
    ctx.font = `600 ${L.ft}px ${DISPLAY}`;
    ctx.fillStyle = pal.foot;
    const tr = L.ft * 0.3;
    if (isCenter) trackedText(ctx, spec.foot, xText, y + L.ft, tr, 'center');
    else trackedText(ctx, spec.foot, xText, y + L.ft, tr, 'left');
  }
  return canvasTexture(c);
}

/** Cream museum label (artwork cartel). */
export function makePlaqueTexture({ title, sub, align = 'left' }) {
  const W = 1100, H = 300;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efe6d2';
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(120,90,40,0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(110,80,35,0.6)';
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, W - 24, H - 24);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(21, 21, W - 42, H - 42);

  const cx = align === 'center' ? W / 2 : 70;
  const al = align === 'center' ? 'center' : 'left';
  ctx.textAlign = al;
  ctx.textBaseline = 'alphabetic';
  // small gold lozenge
  if (align !== 'center') {
    ctx.save();
    ctx.translate(46, H * 0.42);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#a17a38';
    ctx.fillRect(-8, -8, 16, 16);
    ctx.restore();
  }
  ctx.fillStyle = '#241a11';
  let tSize = 64;
  ctx.font = `700 ${tSize}px ${DISPLAY}`;
  const maxT = W - (align === 'center' ? 120 : 150);
  while (ctx.measureText(title).width > maxT && tSize > 34) {
    tSize -= 4;
    ctx.font = `700 ${tSize}px ${DISPLAY}`;
  }
  ctx.fillText(title, align === 'center' ? W / 2 : 84, H * 0.46);
  ctx.fillStyle = '#6a4c24';
  let sSize = 42;
  ctx.font = `italic 500 ${sSize}px ${BODY}`;
  while (ctx.measureText(sub).width > maxT && sSize > 24) {
    sSize -= 3;
    ctx.font = `italic 500 ${sSize}px ${BODY}`;
  }
  ctx.fillText(sub, align === 'center' ? W / 2 : 84, H * 0.72);
  // tiny rule
  ctx.fillStyle = 'rgba(150,110,50,0.7)';
  if (align === 'center') ctx.fillRect(W / 2 - 40, H * 0.8, 80, 3);
  else ctx.fillRect(84, H * 0.8, 70, 3);

  return canvasTexture(c);
}

/** Large timeline plaque: year + sentence. */
export function makeTimelineTexture(year, text) {
  const W = 1000, H = 594;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#f1e8d5');
  g.addColorStop(1, '#ddd0b4');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const r = rng(31 + Number(year));
  speckle(ctx, W, H, r, 900, 0.04, false);
  ctx.strokeStyle = 'rgba(110,80,35,0.65)';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(25, 25, W - 50, H - 50);

  ctx.fillStyle = '#9a7638';
  ctx.font = `600 24px ${DISPLAY}`;
  trackedText(ctx, 'CHRONIQUE', 70, 88, 9, 'left');

  ctx.fillStyle = '#7c211c';
  ctx.font = `900 150px ${DISPLAY}`;
  ctx.fillText(year, 62, 232);

  ctx.fillStyle = 'rgba(120,90,45,0.6)';
  ctx.fillRect(70, 262, 100, 4);

  ctx.fillStyle = '#2b211a';
  ctx.font = `600 50px ${BODY}`;
  const lines = wrapText(ctx, text, W - 140);
  let y = 338;
  for (const line of lines) {
    if (y > H - 48) break;
    ctx.fillText(line, 70, y);
    y += 60;
  }
  // corner diamonds
  for (const [dx, dy] of [[38, 38], [W - 38, 38], [38, H - 38], [W - 38, H - 38]]) {
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#a17a38';
    ctx.fillRect(-7, -7, 14, 14);
    ctx.restore();
  }
  return canvasTexture(c);
}

/** Small plaque for video screens / exhibits */
export function makeLabelTexture(title, sub) {
  const W = 1024, H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'rgba(12,9,7,0.92)';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(201,164,92,0.6)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, W - 20, H - 20);
  ctx.fillStyle = '#ecd9ae';
  ctx.font = `700 62px ${DISPLAY}`;
  let tSize = 62;
  while (ctx.measureText(title).width > W - 90 && tSize > 34) {
    tSize -= 4;
    ctx.font = `700 ${tSize}px ${DISPLAY}`;
  }
  ctx.textAlign = 'center';
  ctx.fillText(title, W / 2, 118);
  ctx.fillStyle = 'rgba(236,217,174,0.62)';
  ctx.font = `600 34px ${DISPLAY}`;
  trackedText(ctx, sub.toUpperCase(), W / 2, 190, 5, 'center');
  return canvasTexture(c);
}

/** Reliure de livre (dos de volume) — texte lu de bas en haut, à la française. */
export function makeBookSpineTexture({ num, color = '#8f1d24', color2 = '#4d0c11', accent = '#e8c987' }) {
  const W = 300, H = 1500;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  // toile teintée avec relief de dos arrondi
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, color2);
  g.addColorStop(0.16, color);
  g.addColorStop(0.52, color);
  g.addColorStop(0.88, color);
  g.addColorStop(1, color2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // trame de reliure
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#000';
  for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 1);
  for (let x = 6; x < W; x += 6) ctx.fillRect(x, 0, 1, H);
  ctx.globalAlpha = 1;
  // reflet vertical
  const hl = ctx.createLinearGradient(18, 0, W * 0.42, 0);
  hl.addColorStop(0, 'rgba(255,255,255,0.24)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(18, 0, W * 0.4, H);
  // filets dorés tête et queue
  ctx.fillStyle = accent;
  const band = (y, h) => ctx.fillRect(W * 0.1, y, W * 0.8, h);
  band(118, 16); band(146, 5);
  band(H - 134, 16); band(H - 162, 5);

  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'middle';

  const fit = (text, maxLen, weight, size, tracking, xCenter, yAcross, fill) => {
    let s = size; let tr = tracking;
    const chars = Array.from(text);
    const measure = () => {
      ctx.font = `${weight} ${s}px ${DISPLAY}`;
      return chars.reduce((a, ch) => a + ctx.measureText(ch).width, 0) + tr * Math.max(0, chars.length - 1);
    };
    while (measure() > maxLen && s > 18) { s -= 2; tr = Math.max(2, tr - 0.4); }
    ctx.fillStyle = fill;
    trackedText(ctx, text, xCenter, yAcross, tr, 'center');
  };

  // médaillon du numéro de tome
  const mx = -452, mr = 126;
  const rg = ctx.createRadialGradient(mx - 36, -44, 12, mx, 0, mr);
  rg.addColorStop(0, '#f7e6b8');
  rg.addColorStop(0.55, accent);
  rg.addColorStop(1, '#8b662b');
  ctx.beginPath();
  ctx.arc(mx, 0, mr, 0, Math.PI * 2);
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(30,18,6,0.5)';
  ctx.stroke();
  ctx.fillStyle = color2;
  ctx.font = `900 168px ${DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.fillText(String(num).padStart(2, '0'), mx, 8);
  ctx.textAlign = 'left';

  // titre, auteur, collection
  fit('ONE PIECE', 590, 900, 128, 10, 0, 0, accent);
  fit('EIICHIRO ODA', 268, 600, 46, 6, 462, -40, accent);
  fit('ÉDITION COULEUR', 268, 600, 30, 4, 462, 46, 'rgba(255,255,255,0.84)');

  // losanges séparateurs
  ctx.fillStyle = accent;
  for (const dx of [-306, 312]) {
    ctx.save();
    ctx.translate(dx, 0);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-13, -13, 26, 26);
    ctx.restore();
  }
  ctx.restore();
  return canvasTexture(c);
}

/** Plat (couverture) d'un volume de la bibliothèque. */
export function makeBookCoverTexture({ num, color = '#8f1d24', color2 = '#4d0c11', accent = '#e8c987' }) {
  const W = 340, H = 1500;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, color);
  g.addColorStop(0.6, color);
  g.addColorStop(1, color2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // trame de toile
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#000';
  for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 1);
  for (let x = 6; x < W; x += 6) ctx.fillRect(x, 0, 1, H);
  ctx.globalAlpha = 1;
  // éclat
  const hl = ctx.createLinearGradient(30, 0, W * 0.62, H * 0.5);
  hl.addColorStop(0, 'rgba(255,255,255,0.16)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hl;
  ctx.fillRect(0, 0, W, H);
  // cadre doré
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.lineWidth = 2;
  ctx.strokeRect(38, 38, W - 76, H - 76);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // auteur
  ctx.fillStyle = accent;
  ctx.font = `600 26px ${DISPLAY}`;
  trackedText(ctx, 'EIICHIRO ODA', W / 2, 150, 5, 'center');
  // emblème : chapeau de paille
  const cx = W / 2, cy = 392;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 34, 96, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx, cy - 4, 52, 56, 0, Math.PI, 0);
  ctx.lineTo(cx + 52, cy + 26);
  ctx.lineTo(cx - 52, cy + 26);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = color2;
  ctx.fillRect(cx - 53, cy + 2, 106, 16);
  // titre
  ctx.fillStyle = accent;
  ctx.font = `900 44px ${DISPLAY}`;
  trackedText(ctx, 'ONE PIECE', cx, 616, 4, 'center');
  // médaillon du tome
  const my = 840, mr = 104;
  ctx.beginPath();
  ctx.arc(cx, my, mr, 0, Math.PI * 2);
  const rg = ctx.createRadialGradient(cx - 30, my - 32, 10, cx, my, mr + 2);
  rg.addColorStop(0, '#f7e6b8');
  rg.addColorStop(0.55, accent);
  rg.addColorStop(1, '#8b662b');
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(30,18,6,0.5)';
  ctx.stroke();
  ctx.fillStyle = color2;
  ctx.font = `600 22px ${DISPLAY}`;
  trackedText(ctx, 'TOME', cx, my - 58, 4, 'center');
  ctx.font = `900 118px ${DISPLAY}`;
  ctx.fillText(String(num), cx, my + 20);
  // collection
  ctx.fillStyle = accent;
  ctx.font = `600 24px ${DISPLAY}`;
  trackedText(ctx, 'ÉDITION COULEUR', cx, 1090, 4, 'center');
  ctx.fillRect(70, 1270, W - 140, 5);
  ctx.fillRect(90, 1290, W - 180, 2);
  ctx.font = `600 22px ${DISPLAY}`;
  trackedText(ctx, 'ONE PIECE', cx, 1366, 6, 'center');
  return canvasTexture(c);
}

/* ------------------------------------------------------------------ */
/*  Utility sprites                                                    */
/* ------------------------------------------------------------------ */

export function makeGlowTexture(inner = 'rgba(255,220,150,1)', mid = 'rgba(255,180,80,0.35)') {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.32, mid);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return canvasTexture(c);
}

export function makeDustTexture() {
  const S = 64;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,240,210,1)');
  g.addColorStop(0.4, 'rgba(255,230,190,0.4)');
  g.addColorStop(1, 'rgba(255,220,170,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return canvasTexture(c);
}

/** Soft light wash on the wall above frames (fake spotlight). */
export function makeWashTexture() {
  const W = 512, H = 1024;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  // cone gradient: bright wide at top, falling to nothing
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,214,150,0.55)');
  g.addColorStop(0.35, 'rgba(255,205,140,0.22)');
  g.addColorStop(1, 'rgba(255,200,130,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(W * 0.30, 0);
  ctx.lineTo(W * 0.70, 0);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  // soften with blur
  const out = makeCanvas(W, H);
  const o = out.getContext('2d');
  o.filter = 'blur(26px)';
  o.drawImage(c, 0, 0);
  return canvasTexture(out);
}

/** Soft rectangular shadow for behind frames */
export function makeSoftShadowTexture() {
  const W = 256, H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.filter = 'blur(18px)';
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  rr(ctx, 52, 52, W - 104, H - 104, 18);
  ctx.fill();
  return canvasTexture(c);
}

/** Procedural swirl pattern for devil fruits */
export function makeSwirlTexture(colors) {
  const W = 512, H = 256;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const [c0, c1, c2] = colors;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, c2);
  g.addColorStop(0.45, c0);
  g.addColorStop(1, c1);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const r = rng(colors[0].length * 37 + 5);
  // repeating spiral "rolls"
  const cell = 62;
  for (let gy = -1; gy < H / cell + 1; gy++) {
    for (let gx = -1; gx < W / cell + 2; gx++) {
      const ox = gx * cell + (gy % 2 ? cell / 2 : 0);
      const oy = gy * cell * 0.86;
      const rad = cell * 0.46;
      const dir = (gx + gy) % 2 ? 1 : -1;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(r() * 0.6);
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.strokeStyle = c1;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 2.6; a += 0.12) {
        const rr2 = rad * (1 - a / (Math.PI * 3.4));
        const x = Math.cos(a * dir) * rr2, y = Math.sin(a * dir) * rr2;
        if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.strokeStyle = c2;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let a = 0.4; a < Math.PI * 2.6; a += 0.12) {
        const rr2 = rad * 0.86 * (1 - a / (Math.PI * 3.4));
        const x = Math.cos(a * dir) * rr2, y = Math.sin(a * dir) * rr2;
        if (a === 0.4) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }
  return canvasTexture(c, { repeat: [2, 1] });
}

/** Rasterize the logo image with a soft glow, returns texture + aspect */
export function makeLogoTexture(img) {
  const W = 1024;
  const H = Math.round(W * (img.height / img.width));
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, W, H);
  return { texture: canvasTexture(c), aspect: img.width / img.height };
}

/* ------------------------------------------------------------------ */
/*  Shared materials                                                   */
/* ------------------------------------------------------------------ */

export const MAT = {
  gold: new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 1, roughness: 0.32, envMapIntensity: 1.5 }),
  goldBright: new THREE.MeshStandardMaterial({ color: 0xe7c987, metalness: 1, roughness: 0.22, envMapIntensity: 1.8 }),
  bronze: new THREE.MeshStandardMaterial({ color: 0x8a6528, metalness: 1, roughness: 0.42, envMapIntensity: 1.2 }),
  darkMetal: new THREE.MeshStandardMaterial({ color: 0x14110d, metalness: 0.7, roughness: 0.5, envMapIntensity: 0.8 }),
  black: new THREE.MeshStandardMaterial({ color: 0x0a0908, roughness: 0.7, metalness: 0.2 }),
  marble: new THREE.MeshStandardMaterial({ color: 0xd9cfba, roughness: 0.42, metalness: 0.05, envMapIntensity: 0.7 }),
  marbleDark: new THREE.MeshStandardMaterial({ color: 0x3a2f28, roughness: 0.35, metalness: 0.1, envMapIntensity: 0.8 }),
  rope: new THREE.MeshStandardMaterial({ color: 0x6e1220, roughness: 0.85, metalness: 0 }),
  leather: new THREE.MeshStandardMaterial({ color: 0x24160f, roughness: 0.55, metalness: 0.05, envMapIntensity: 0.9 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x1c130d, roughness: 0.6, metalness: 0.05, envMapIntensity: 0.6 }),
};

/**
 * Build a framed artwork. Group origin = center of content area; +Z faces viewer.
 * Returns { group, hit }
 */
export function makeFramedArtwork({
  tex, width, height, frame = 0.16, depth = 0.15, mat = MAT.gold, lipMat = MAT.goldBright,
  shadowTex, washTex, cornerSize = 0.62, z = 0,
}) {
  const g = new THREE.Group();
  g.position.z = z;

  if (shadowTex) {
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(width + frame * 2 + 1.15, height + frame * 2 + 1.15),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.55, depthWrite: false, color: 0x000000 })
    );
    sh.position.z = 0.012;
    sh.renderOrder = 1;
    g.add(sh);
  }
  if (washTex) {
    const ww = width * 1.75 + 1.6;
    const wh = Math.max(2.6, height * 1.25);
    const wash = new THREE.Mesh(
      new THREE.PlaneGeometry(ww, wh),
      new THREE.MeshBasicMaterial({ map: washTex, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    wash.position.set(0, height / 2 + frame + wh * 0.32, 0.02);
    wash.renderOrder = 1;
    g.add(wash);
  }

  // content
  const hit = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff })
  );
  hit.position.z = 0.07;
  g.add(hit);

  // frame bars
  const barZ = 0.085 + depth / 2;
  const mkBar = (w, h, x, y, len, dp, m, zz) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, dp), m);
    bar.position.set(x, y, zz);
    bar.castShadow = false;
    bar.receiveShadow = true;
    g.add(bar);
    return bar;
  };
  // main gold frame
  mkBar(width + frame * 2, frame, 0, height / 2 + frame / 2, 0, depth, mat, barZ);
  mkBar(width + frame * 2, frame, 0, -height / 2 - frame / 2, 0, depth, mat, barZ);
  mkBar(frame, height, width / 2 + frame / 2, 0, 0, depth, mat, barZ);
  mkBar(frame, height, -width / 2 - frame / 2, 0, 0, depth, mat, barZ);
  // inner lip
  const lip = 0.035;
  const lipZ = 0.085 + depth / 2 + 0.025;
  mkBar(width + lip * 2, lip, 0, height / 2 + lip / 2, 0, depth + 0.05, lipMat, lipZ);
  mkBar(width + lip * 2, lip, 0, -height / 2 - lip / 2, 0, depth + 0.05, lipMat, lipZ);
  mkBar(lip, height, width / 2 + lip / 2, 0, 0, depth + 0.05, lipMat, lipZ);
  mkBar(lip, height, -width / 2 - lip / 2, 0, 0, depth + 0.05, lipMat, lipZ);
  // corner diamonds
  const cd = frame * cornerSize;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(cd, cd, 0.035), lipMat);
    c.position.set(sx * (width / 2 + frame / 2), sy * (height / 2 + frame / 2), 0.085 + depth + 0.02);
    c.rotation.z = Math.PI / 4;
    g.add(c);
  }
  return { group: g, hit };
}

/** Physical label plate: dark backing + printed face. */
export function makePlaque(tex, width, height) {
  const g = new THREE.Group();
  const back = new THREE.Mesh(new THREE.BoxGeometry(width + 0.07, height + 0.07, 0.035), MAT.bronze);
  back.position.z = 0.0175;
  g.add(back);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: tex, color: 0xf2eadb })
  );
  face.position.z = 0.037;
  g.add(face);
  return g;
}

/** Transparent typography panel */
export function makeTextPlane(tex, width, height, opacity = 1) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false })
  );
  m.renderOrder = 2;
  return m;
}

/** Rope barrier line with posts. Returns group (origin at floor middle), and post positions. */
export function makeRopeBarrier(length, postCount = 3, height = 0.96) {
  const g = new THREE.Group();
  const postGeo = new THREE.CylinderGeometry(0.032, 0.04, height, 12);
  const baseGeo = new THREE.CylinderGeometry(0.15, 0.17, 0.05, 20);
  const ballGeo = new THREE.SphereGeometry(0.06, 16, 12);
  const xs = [];
  for (let i = 0; i < postCount; i++) {
    const x = postCount === 1 ? 0 : -length / 2 + (i / (postCount - 1)) * length;
    xs.push(x);
    const post = new THREE.Mesh(postGeo, MAT.gold);
    post.position.set(x, height / 2, 0);
    g.add(post);
    const base = new THREE.Mesh(baseGeo, MAT.gold);
    base.position.set(x, 0.025, 0);
    g.add(base);
    const ball = new THREE.Mesh(ballGeo, MAT.goldBright);
    ball.position.set(x, height + 0.045, 0);
    g.add(ball);
  }
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i], b = xs[i + 1];
    const pts = [];
    for (let s = 0; s <= 14; s++) {
      const t = s / 14;
      const x = a + (b - a) * t;
      const sag = Math.sin(t * Math.PI) * 0.22;
      pts.push(new THREE.Vector3(x, height - 0.12 - sag, 0));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.026, 8, false), MAT.rope);
    g.add(rope);
  }
  return g;
}
