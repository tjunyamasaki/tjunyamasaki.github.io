// Drawing kit for the vector-display look. Everything glows without a single
// shadowBlur in the frame loop: soft halos are sprites rendered once, lines
// are stroked in a few additive passes, and particles are batched per colour.

import { sigilPath } from './sigils.mjs';
import { textPath, textWidth } from './vfont.mjs';

export const PAL = ['#ff2ad4', '#20f3ff', '#f2ff2a', '#ffffff'];
export const MAGENTA = 0;
export const CYAN = 1;
export const YELLOW = 2;
export const WHITE = 3;

const TAU = Math.PI * 2;

// Cached art is drawn once on an offscreen canvas and then frozen into an
// ImageBitmap: drawing from a live canvas makes the browser snapshot it on
// every drawImage, which costs far more than the blit itself.
export function makeCanvas(w, h) {
  w = Math.max(1, Math.ceil(w));
  h = Math.max(1, Math.ceil(h));
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
export function freeze(canvas) {
  try { if (canvas.transferToImageBitmap) return canvas.transferToImageBitmap(); } catch { /* keep the canvas */ }
  return canvas;
}

// ───────────────────────── cached sprites ─────────────────────────

const blobs = [];
/** Soft radial halo in a palette colour, white-hot in the middle. */
export function blob(col) {
  if (blobs[col]) return blobs[col];
  const size = 128;
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.3, hexA(PAL[col], 0.55));
  grad.addColorStop(0.6, hexA(PAL[col], 0.14));
  grad.addColorStop(1, hexA(PAL[col], 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  blobs[col] = freeze(c);
  return blobs[col];
}

export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

export function drawBlob(ctx, col, x, y, r, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.drawImage(blob(col), x - r, y - r, r * 2, r * 2);
}

const sprites = new Map();
/**
 * A sigil with real bloom, rendered once per (shape, colour, size). The blur
 * happens here, at cache time, never in the frame loop.
 */
export function sigilSprite(sigil, col, r, dpr, dim = false) {
  const key = `${sigil.name}:${col}:${Math.round(r * 10)}:${dpr}:${dim ? 1 : 0}`;
  let sprite = sprites.get(key);
  if (sprite) return sprite;
  const pad = r * 0.9 + 6;
  const half = r * 1.2 + pad;
  const c = makeCanvas(half * 2 * dpr, half * 2 * dpr);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.globalCompositeOperation = 'lighter';
  const line = Math.max(1.4, r * 0.085);
  if (!dim) {
    g.shadowColor = PAL[col];
    g.shadowBlur = r * 0.75;
    g.strokeStyle = PAL[col];
    g.lineWidth = line * 2.2;
    g.globalAlpha = 0.55;
    g.beginPath(); sigilPath(g, sigil, half, half, r); g.stroke();
    g.shadowBlur = r * 0.3;
    g.globalAlpha = 0.9;
    g.lineWidth = line * 1.3;
    g.beginPath(); sigilPath(g, sigil, half, half, r); g.stroke();
    g.shadowBlur = 0;
    g.strokeStyle = '#fff';
    g.globalAlpha = 0.95;
    g.lineWidth = line * 0.55;
    g.beginPath(); sigilPath(g, sigil, half, half, r); g.stroke();
  } else {
    g.strokeStyle = PAL[col];
    g.globalAlpha = 0.38;
    g.lineWidth = line;
    g.setLineDash([r * 0.22, r * 0.2]);
    g.beginPath(); sigilPath(g, sigil, half, half, r); g.stroke();
  }
  sprite = { canvas: freeze(c), half };
  sprites.set(key, sprite);
  return sprite;
}

export function clearSprites() {
  for (const sprite of sprites.values()) sprite.canvas.close?.();
  sprites.clear();
}

// The stage sets the frame's base transform (device scale plus screen shake)
// here so rotated sprites can be placed without save/restore or getTransform.
const base = { s: 1, tx: 0, ty: 0 };
export function setBase(ctx, scale, tx, ty) {
  base.s = scale; base.tx = tx; base.ty = ty;
  ctx.setTransform(scale, 0, 0, scale, tx, ty);
}

export function drawSprite(ctx, sprite, x, y, rot = 0, scale = 1, alpha = 1) {
  const h = sprite.half * scale;
  ctx.globalAlpha = alpha;
  if (rot) {
    const c = Math.cos(rot) * base.s;
    const s = Math.sin(rot) * base.s;
    ctx.setTransform(c, s, -s, c, x * base.s + base.tx, y * base.s + base.ty);
    ctx.drawImage(sprite.canvas, -h, -h, h * 2, h * 2);
    ctx.setTransform(base.s, 0, 0, base.s, base.tx, base.ty);
  } else {
    ctx.drawImage(sprite.canvas, x - h, y - h, h * 2, h * 2);
  }
}

// ───────────────────────── glowing strokes ─────────────────────────

/** Stroke the current path as a glowing vector line: halo, body, hot core. */
export function glow(ctx, col, width = 1.6, alpha = 1, core = true) {
  ctx.strokeStyle = PAL[col];
  ctx.globalAlpha = 0.055 * alpha;
  ctx.lineWidth = width * 9;
  ctx.stroke();
  ctx.globalAlpha = 0.11 * alpha;
  ctx.lineWidth = width * 5;
  ctx.stroke();
  ctx.globalAlpha = 0.26 * alpha;
  ctx.lineWidth = width * 2.6;
  ctx.stroke();
  ctx.globalAlpha = 0.9 * alpha;
  ctx.lineWidth = width * 1.2;
  ctx.stroke();
  if (core) {
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = 0.85 * alpha;
    ctx.lineWidth = Math.max(0.8, width * 0.5);
    ctx.stroke();
  }
}

/** Cheaper two-pass line for background detail. */
export function faint(ctx, col, width = 1, alpha = 0.5) {
  ctx.strokeStyle = PAL[col];
  ctx.globalAlpha = alpha * 0.25;
  ctx.lineWidth = width * 4;
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Vector text with optional chromatic fringe for the big moments. */
export function vtext(ctx, text, x, y, h, col, alpha = 1, fringe = 0, slant = 0) {
  const w = Math.max(1.25, h * 0.05);
  if (fringe > 0) {
    ctx.beginPath(); textPath(ctx, text, x - fringe, y, h, slant);
    ctx.strokeStyle = PAL[CYAN]; ctx.globalAlpha = 0.8 * alpha; ctx.lineWidth = w * 1.2; ctx.stroke();
    ctx.beginPath(); textPath(ctx, text, x + fringe, y, h, slant);
    ctx.strokeStyle = PAL[MAGENTA]; ctx.globalAlpha = 0.8 * alpha; ctx.lineWidth = w * 1.2; ctx.stroke();
  }
  ctx.beginPath(); textPath(ctx, text, x, y, h, slant);
  glow(ctx, col, w, alpha);
}
export { textWidth };

// ───────────────────────── particles ─────────────────────────

const N_SPARK = 420;
const sp = {
  x: new Float32Array(N_SPARK), y: new Float32Array(N_SPARK), vx: new Float32Array(N_SPARK), vy: new Float32Array(N_SPARK),
  life: new Float32Array(N_SPARK), max: new Float32Array(N_SPARK), col: new Uint8Array(N_SPARK), drag: new Float32Array(N_SPARK), next: 0,
};

export function spark(x, y, vx, vy, life, col, drag = 2.4) {
  const i = sp.next;
  sp.next = (i + 1) % N_SPARK;
  sp.x[i] = x; sp.y[i] = y; sp.vx[i] = vx; sp.vy[i] = vy; sp.life[i] = life; sp.max[i] = life; sp.col[i] = col; sp.drag[i] = drag;
}

export function burst(x, y, count, speed, life, col, spread = TAU, dir = 0) {
  for (let i = 0; i < count; i++) {
    const a = dir + (Math.random() - 0.5) * spread;
    const v = speed * (0.3 + Math.random() * 0.9);
    spark(x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.5 + Math.random() * 0.7), col < 0 ? (Math.random() * 4) | 0 : col);
  }
}

const N_FRAG = 180;
const fr = {
  x: new Float32Array(N_FRAG), y: new Float32Array(N_FRAG), vx: new Float32Array(N_FRAG), vy: new Float32Array(N_FRAG),
  a: new Float32Array(N_FRAG), spin: new Float32Array(N_FRAG), len: new Float32Array(N_FRAG),
  life: new Float32Array(N_FRAG), max: new Float32Array(N_FRAG), col: new Uint8Array(N_FRAG), next: 0,
};

/** Line debris: short rotating segments thrown outwards. */
export function debris(x, y, count, speed, life, col) {
  for (let n = 0; n < count; n++) {
    const i = fr.next;
    fr.next = (i + 1) % N_FRAG;
    const a = Math.random() * TAU;
    const v = speed * (0.25 + Math.random());
    fr.x[i] = x; fr.y[i] = y; fr.vx[i] = Math.cos(a) * v; fr.vy[i] = Math.sin(a) * v;
    fr.a[i] = Math.random() * TAU; fr.spin[i] = (Math.random() - 0.5) * 14; fr.len[i] = 5 + Math.random() * 16;
    fr.life[i] = fr.max[i] = life * (0.55 + Math.random() * 0.6);
    fr.col[i] = col < 0 ? (Math.random() * 4) | 0 : col;
  }
}

const N_WAVE = 10;
const wv = { x: new Float32Array(N_WAVE), y: new Float32Array(N_WAVE), t: new Float32Array(N_WAVE), dur: new Float32Array(N_WAVE), r: new Float32Array(N_WAVE), col: new Uint8Array(N_WAVE), w: new Float32Array(N_WAVE), next: 0 };

/** Expanding ring. `delay` lets one blast send several in sequence. */
export function shockwave(x, y, radius, dur, col, delay = 0, width = 2) {
  const i = wv.next;
  wv.next = (i + 1) % N_WAVE;
  wv.x[i] = x; wv.y[i] = y; wv.t[i] = -delay; wv.dur[i] = dur; wv.r[i] = radius; wv.col[i] = col; wv.w[i] = width;
}

const N_POP = 14;
const pops = Array.from({ length: N_POP }, () => ({ text: '', x: 0, y: 0, t: 0, dur: 0, h: 12, col: 0, vy: 0 }));
let popNext = 0;
/** Floating vector text (taunts, JAM, -1). */
export function pop(text, x, y, h, col, dur = 1.1, vy = -28) {
  const p = pops[popNext];
  popNext = (popNext + 1) % N_POP;
  p.text = text; p.x = x; p.y = y; p.t = 0; p.dur = dur; p.h = h; p.col = col; p.vy = vy;
}

export function clearFx() {
  sp.life.fill(0); fr.life.fill(0); wv.dur.fill(0);
  for (const p of pops) p.dur = 0;
}

let live = 0;
/** True while anything is still flying: the loop can idle when it is not. */
export const fxBusy = () => live > 0;

export function stepFx(dt) {
  live = 0;
  for (let i = 0; i < N_SPARK; i++) {
    if (sp.life[i] <= 0) continue;
    sp.life[i] -= dt;
    const k = Math.exp(-sp.drag[i] * dt);
    sp.vx[i] *= k; sp.vy[i] *= k;
    sp.x[i] += sp.vx[i] * dt; sp.y[i] += sp.vy[i] * dt;
    live++;
  }
  for (let i = 0; i < N_FRAG; i++) {
    if (fr.life[i] <= 0) continue;
    fr.life[i] -= dt;
    const k = Math.exp(-1.5 * dt);
    fr.vx[i] *= k; fr.vy[i] *= k;
    fr.x[i] += fr.vx[i] * dt; fr.y[i] += fr.vy[i] * dt; fr.a[i] += fr.spin[i] * dt;
    live++;
  }
  for (let i = 0; i < N_WAVE; i++) {
    if (wv.dur[i] <= 0) continue;
    wv.t[i] += dt;
    if (wv.t[i] >= wv.dur[i]) wv.dur[i] = 0; else live++;
  }
  for (const p of pops) {
    if (p.dur <= 0) continue;
    p.t += dt; p.y += p.vy * dt;
    if (p.t >= p.dur) p.dur = 0; else live++;
  }
}

export function drawFx(ctx) {
  ctx.lineCap = 'round';
  // sparks: streaks that shorten as they die, one path per colour
  for (let col = 0; col < 4; col++) {
    let any = false;
    ctx.beginPath();
    for (let i = 0; i < N_SPARK; i++) {
      if (sp.life[i] <= 0 || sp.col[i] !== col) continue;
      const k = 0.012 + 0.05 * (sp.life[i] / sp.max[i]);
      ctx.moveTo(sp.x[i], sp.y[i]);
      ctx.lineTo(sp.x[i] - sp.vx[i] * k, sp.y[i] - sp.vy[i] * k);
      any = true;
    }
    if (!any) continue;
    ctx.strokeStyle = PAL[col];
    ctx.globalAlpha = 0.3; ctx.lineWidth = 4.5; ctx.stroke();
    ctx.globalAlpha = 1; ctx.lineWidth = 1.5; ctx.stroke();
  }
  // debris: two brightness buckets per colour
  for (let col = 0; col < 4; col++) {
    for (let bucket = 0; bucket < 2; bucket++) {
      let any = false;
      ctx.beginPath();
      for (let i = 0; i < N_FRAG; i++) {
        if (fr.life[i] <= 0 || fr.col[i] !== col) continue;
        const f = fr.life[i] / fr.max[i];
        if ((f > 0.4 ? 0 : 1) !== bucket) continue;
        const dx = Math.cos(fr.a[i]) * fr.len[i] * 0.5;
        const dy = Math.sin(fr.a[i]) * fr.len[i] * 0.5;
        ctx.moveTo(fr.x[i] - dx, fr.y[i] - dy);
        ctx.lineTo(fr.x[i] + dx, fr.y[i] + dy);
        any = true;
      }
      if (!any) continue;
      const a = bucket ? 0.4 : 1;
      ctx.strokeStyle = PAL[col];
      ctx.globalAlpha = 0.25 * a; ctx.lineWidth = 6; ctx.stroke();
      ctx.globalAlpha = a; ctx.lineWidth = 1.8; ctx.stroke();
    }
  }
  for (let i = 0; i < N_WAVE; i++) {
    if (wv.dur[i] <= 0 || wv.t[i] < 0) continue;
    const f = wv.t[i] / wv.dur[i];
    const ease = 1 - (1 - f) * (1 - f) * (1 - f);
    ctx.beginPath();
    ctx.arc(wv.x[i], wv.y[i], Math.max(0.5, wv.r[i] * ease), 0, TAU);
    // big rings are fill-rate heavy: three passes instead of the full five
    const a = (1 - f) * (1 - f);
    const w = wv.w[i] * (1 - f * 0.6);
    ctx.strokeStyle = PAL[wv.col[i]];
    ctx.globalAlpha = 0.16 * a; ctx.lineWidth = w * 5; ctx.stroke();
    ctx.globalAlpha = 0.9 * a; ctx.lineWidth = w * 1.3; ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.globalAlpha = 0.8 * a; ctx.lineWidth = Math.max(0.8, w * 0.5); ctx.stroke();
  }
  for (const p of pops) {
    if (p.dur <= 0) continue;
    const f = p.t / p.dur;
    const punch = f < 0.12 ? 0.6 + (f / 0.12) * 0.5 : 1.1 - Math.min(1, (f - 0.12) * 4) * 0.1;
    vtext(ctx, p.text, p.x, p.y, p.h * punch, p.col, f > 0.7 ? (1 - f) / 0.3 : 1, f < 0.2 ? 1.5 : 0);
  }
  ctx.globalAlpha = 1;
}

/** A jagged electric arc from (x0,y0) to (x1,y1), added to the current path. */
export function arcPath(ctx, x0, y0, x1, y1, jitter, segs = 5) {
  ctx.moveTo(x0, y0);
  const nx = -(y1 - y0);
  const ny = x1 - x0;
  const len = Math.hypot(nx, ny) || 1;
  for (let i = 1; i < segs; i++) {
    const f = i / segs;
    const j = ((Math.random() - 0.5) * 2 * jitter) / len;
    ctx.lineTo(x0 + (x1 - x0) * f + nx * j, y0 + (y1 - y0) * f + ny * j);
  }
  ctx.lineTo(x1, y1);
}
