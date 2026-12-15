// Risograph toolkit: three spot inks that overprint with multiply, halftone
// tones, a little misregistration between the ink layers, and paper textures.
// Everything expensive (grain, halftone tiles) is generated once and cached.

export const PAPER = '#f3ead8';
export const INK = { pink: '#ff4f9c', blue: '#2a50e8', yellow: '#ffc51c' };

// Named colours are stacks of ink passes. "dark" is pink over blue, and so on.
const PASSES = {
  pink: ['pink'], blue: ['blue'], yellow: ['yellow'],
  dark: ['blue', 'pink'], red: ['yellow', 'pink'], green: ['yellow', 'blue'], black: ['yellow', 'pink', 'blue'],
};
const TONE_RADIUS = [0, 1.25, 1.95, 2.75]; // dot radius (css px) on an 8px tile, light to heavy

function halftoneTile(color, level, dpr) {
  const size = 8;
  const tile = document.createElement('canvas');
  tile.width = tile.height = Math.round(size * dpr);
  const c = tile.getContext('2d');
  c.scale(tile.width / size, tile.height / size);
  c.fillStyle = color;
  const r = TONE_RADIUS[level];
  for (const [x, y] of [[0, 0], [size, 0], [0, size], [size, size], [size / 2, size / 2]]) {
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  }
  return tile;
}

/** A drawing surface that prints shapes in spot inks. Coordinates are CSS pixels. */
export function createRiso(canvas, { reduced = false } = {}) {
  const ctx = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  let dpr = 1;
  let patterns = {};
  let boilStep = -1;
  const base = { pink: [1.7, -1.3], blue: [0, 0], yellow: [-1.6, 1.4] };
  const off = { pink: [1.7, -1.3], blue: [0, 0], yellow: [-1.6, 1.4] };

  function resize(w, h, ratio) {
    const d = Math.min(2, Math.max(1, ratio || 1));
    const pw = Math.max(1, Math.round(w * d));
    const ph = Math.max(1, Math.round(h * d));
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    if (d !== dpr) patterns = {};
    W = w; H = h; dpr = d;
  }

  function pattern(ink, level) {
    const key = ink + level;
    if (!patterns[key]) {
      const p = ctx.createPattern(halftoneTile(INK[ink], level, dpr), 'repeat');
      p.setTransform(new DOMMatrix().scale(1 / dpr));
      patterns[key] = p;
    }
    return patterns[key];
  }

  /** Start a frame: clear, and let the registration drift a touch (the "boil" of a hand-fed print). */
  function begin(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, W, H);
    const step = reduced ? 0 : Math.floor(t / 170);
    if (step !== boilStep) {
      boilStep = step;
      let n = (step * 2654435761) >>> 0;
      for (const ink of ['pink', 'yellow']) {
        for (let i = 0; i < 2; i++) {
          n = (Math.imul(n ^ (n >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
          off[ink][i] = base[ink][i] + ((n % 1000) / 1000 - 0.5) * 0.9;
        }
      }
    }
  }

  /** Print the path `fn` builds in `ink` (optionally as a halftone tone 1..3). */
  function shape(ink, fn, tone = 0, rule = 'nonzero') {
    if (ink === 'paper') { knock(fn, rule); return; }
    const passes = PASSES[ink];
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < passes.length; i++) {
      const pass = passes[i];
      ctx.save();
      ctx.translate(off[pass][0], off[pass][1]);
      ctx.beginPath();
      fn(ctx);
      ctx.restore(); // the path stays put; the halftone stays screen-aligned
      ctx.fillStyle = tone ? pattern(pass, tone) : INK[pass];
      ctx.fill(rule);
    }
  }

  /** Stroke the path `fn` builds. */
  function line(ink, width, fn) {
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (ink === 'paper') { // a line scratched back to bare paper
      ctx.globalCompositeOperation = 'destination-out';
      ctx.save();
      ctx.beginPath();
      fn(ctx);
      ctx.restore();
      ctx.strokeStyle = '#000';
      ctx.stroke();
      return;
    }
    const passes = PASSES[ink];
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < passes.length; i++) {
      const pass = passes[i];
      ctx.save();
      ctx.translate(off[pass][0], off[pass][1]);
      ctx.beginPath();
      fn(ctx);
      ctx.restore();
      ctx.strokeStyle = INK[pass];
      ctx.stroke();
    }
  }

  /** Punch the path out to bare paper (what a printer calls a knockout). */
  function knock(fn, rule = 'nonzero') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.save();
    ctx.beginPath();
    fn(ctx);
    ctx.restore();
    ctx.fillStyle = '#000';
    ctx.fill(rule);
  }

  /** An opaque object: knock out what is underneath, then print. */
  function solid(ink, fn, tone = 0) {
    knock(fn);
    shape(ink, fn, tone);
  }

  function text(ink, str, x, y, size, align = 'center') {
    ctx.font = `${size}px Anton, Impact, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    const passes = PASSES[ink];
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < passes.length; i++) {
      ctx.fillStyle = INK[passes[i]];
      ctx.fillText(str, x + off[passes[i]][0], y + off[passes[i]][1]);
    }
  }

  // ── a small pooled particle system: cut-paper confetti ──
  const MAX = 90;
  const P = { x: new Float32Array(MAX), y: new Float32Array(MAX), vx: new Float32Array(MAX), vy: new Float32Array(MAX), rot: new Float32Array(MAX), vr: new Float32Array(MAX), life: new Float32Array(MAX), size: new Float32Array(MAX), ink: new Uint8Array(MAX) };
  const INK_NAMES = ['pink', 'blue', 'yellow'];
  let cursor = 0;
  let alive = 0;
  let cur = 0;
  const bitPath = (c) => {
    const s = P.size[cur];
    c.translate(P.x[cur], P.y[cur]);
    c.rotate(P.rot[cur]);
    if (cur % 3 === 0) { c.moveTo(-s, s * 0.8); c.lineTo(s, s * 0.8); c.lineTo(0, -s); c.closePath(); } else c.rect(-s, -s * 0.6, s * 2, s * 1.2);
  };

  function burst(x, y, ink, count = 12, speed = 320, spread = Math.PI * 2, angle = -Math.PI / 2) {
    for (let i = 0; i < count; i++) {
      const k = cursor;
      cursor = (cursor + 1) % MAX;
      const a = angle + (Math.random() - 0.5) * spread;
      const v = speed * (0.35 + Math.random() * 0.65);
      P.x[k] = x; P.y[k] = y;
      P.vx[k] = Math.cos(a) * v; P.vy[k] = Math.sin(a) * v;
      P.rot[k] = Math.random() * 6.28; P.vr[k] = (Math.random() - 0.5) * 14;
      P.life[k] = 0.6 + Math.random() * 0.6;
      P.size[k] = 3 + Math.random() * 5;
      P.ink[k] = ink === 'mix' ? i % 3 : Math.max(0, INK_NAMES.indexOf(ink));
    }
    alive = MAX;
  }

  function particles(dt) {
    if (!alive) return;
    const s = Math.min(0.05, dt / 1000);
    let any = 0;
    for (let k = 0; k < MAX; k++) {
      if (P.life[k] <= 0) continue;
      P.life[k] -= s;
      P.vy[k] += 900 * s;
      P.x[k] += P.vx[k] * s; P.y[k] += P.vy[k] * s; P.rot[k] += P.vr[k] * s;
      if (P.life[k] <= 0) continue;
      any++;
      cur = k;
      shape(INK_NAMES[P.ink[k]], bitPath);
    }
    alive = any;
  }

  function clearParticles() { P.life.fill(0); alive = 0; }

  return {
    ctx, resize, begin, shape, line, knock, solid, text, burst, particles, clearParticles,
    get W() { return W; }, get H() { return H; }, get busy() { return alive > 0; },
  };
}

// ───────────────────────── path helpers (no allocation) ─────────────────────────

const TAU = Math.PI * 2;

export function rrect(c, x, y, w, h, r) {
  const q = Math.min(r, w / 2, h / 2);
  c.moveTo(x + q, y);
  c.lineTo(x + w - q, y); c.quadraticCurveTo(x + w, y, x + w, y + q);
  c.lineTo(x + w, y + h - q); c.quadraticCurveTo(x + w, y + h, x + w - q, y + h);
  c.lineTo(x + q, y + h); c.quadraticCurveTo(x, y + h, x, y + h - q);
  c.lineTo(x, y + q); c.quadraticCurveTo(x, y, x + q, y);
  c.closePath();
}

export function ellipse(c, x, y, rx, ry) {
  c.moveTo(x + rx, y);
  c.ellipse(x, y, Math.abs(rx), Math.abs(ry), 0, 0, TAU);
  c.closePath();
}

/** A lumpy cut-paper blob: an ellipse whose edge wanders. */
export function blob(c, x, y, rx, ry, wobble = 0.05, phase = 0, lobes = 5) {
  const n = 28;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const k = 1 + wobble * Math.sin(a * lobes + phase) + wobble * 0.5 * Math.sin(a * (lobes + 2) - phase * 1.7);
    const px = x + Math.cos(a) * rx * k;
    const py = y + Math.sin(a) * ry * k;
    if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
  }
  c.closePath();
}

export function star(c, x, y, outer, inner, points, rot = 0) {
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i / (points * 2)) * TAU;
    const r = i % 2 ? inner : outer;
    if (i === 0) c.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  c.closePath();
}

/** An arrow pointing up, centred on 0,0, fitting a box of `s`. Rotate the context to aim it. */
export function arrow(c, s) {
  c.moveTo(0, -s * 0.5);
  c.lineTo(s * 0.46, -s * 0.02);
  c.lineTo(s * 0.17, -s * 0.02);
  c.lineTo(s * 0.17, s * 0.5);
  c.lineTo(-s * 0.17, s * 0.5);
  c.lineTo(-s * 0.17, -s * 0.02);
  c.lineTo(-s * 0.46, -s * 0.02);
  c.closePath();
}

// ───────────────────────── page textures ─────────────────────────

function speckle(size, count, paint) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const c = tile.getContext('2d');
  let n = 0x2f6e2b1;
  const next = () => { n = (Math.imul(n ^ (n >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return n / 4294967296; };
  for (let i = 0; i < count; i++) paint(c, next() * size, next() * size, next, i);
  return tile.toDataURL('image/png');
}

/** Rough, slightly wonky outline for cut-paper blocks, as a CSS polygon(). */
function roughPolygon(seed, amp) {
  let n = seed >>> 0;
  const next = () => { n = (Math.imul(n ^ (n >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return n / 4294967296; };
  const j = () => (next() * amp).toFixed(1);
  const pts = [];
  const steps = 7;
  for (let i = 0; i <= steps; i++) pts.push(`${((i / steps) * 100).toFixed(1)}% ${j()}px`);
  for (let i = 1; i <= 3; i++) pts.push(`calc(100% - ${j()}px) ${((i / 4) * 100).toFixed(1)}%`);
  for (let i = steps; i >= 0; i--) pts.push(`${((i / steps) * 100).toFixed(1)}% calc(100% - ${j()}px)`);
  for (let i = 3; i >= 1; i--) pts.push(`${j()}px ${((i / 4) * 100).toFixed(1)}%`);
  return `polygon(${pts.join(',')})`;
}

/** Generate the paper grain, the ink-dropout speckle and the rough edges once, as CSS variables. */
export function installTextures(root = document.documentElement) {
  const grain = speckle(240, 2600, (c, x, y, next, i) => {
    const fibre = i % 23 === 0;
    c.fillStyle = `rgba(74,52,30,${(0.04 + next() * 0.1).toFixed(3)})`;
    if (fibre) { c.save(); c.translate(x, y); c.rotate(next() * 3.14); c.fillRect(0, 0, 4 + next() * 7, 0.7); c.restore(); } else c.fillRect(x, y, 1 + (next() > 0.8 ? 1 : 0), 1);
  });
  const dropout = speckle(260, 1050, (c, x, y, next, i) => {
    c.fillStyle = `rgba(243,234,216,${(0.35 + next() * 0.55).toFixed(2)})`;
    const big = i % 41 === 0;
    c.beginPath();
    c.arc(x, y, big ? 1.4 + next() * 1.4 : 0.5 + next() * 0.6, 0, 6.3);
    c.fill();
  });
  root.style.setProperty('--grain', `url(${grain})`);
  root.style.setProperty('--dropout', `url(${dropout})`);
  for (let i = 1; i <= 5; i++) root.style.setProperty(`--rough${i}`, roughPolygon(i * 7919, i === 5 ? 5 : i === 2 ? 1.6 : 3));
}
