// Cut-paper toolkit: everything in the game is a flat shape with slightly
// uneven, scissor-cut edges. Shapes are generated once as SVG path strings.

export const INK = {
  night: '#150c1d',
  plumBlack: '#1f1229',
  aubergine: '#2e1a3a',
  plum: '#472a52',
  mauve: '#6b436e',
  rose: '#b56f80',
  blush: '#e0a3a0',
  ochre: '#dc9c3c',
  ochreDeep: '#b47326',
  candle: '#f8cd62',
  cream: '#f7e9cb',
  paper: '#efdfbb',
  paperShade: '#dcc79b',
  teal: '#4f9089',
  tealDeep: '#2e6266',
  tealPale: '#93c4b6',
  jam: '#bb3a4b',
  jamDeep: '#8a2438',
  ink: '#2b1830',
};

export function seeded(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n) => Math.round(n * 10) / 10;

/** Sample a Catmull-Rom spline through `keys` into short straight facets. */
export function spline(keys, per = 3, closed = true) {
  const n = keys.length;
  const at = (i) => (closed ? keys[((i % n) + n) % n] : keys[Math.max(0, Math.min(n - 1, i))]);
  const out = [];
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    const p0 = at(i - 1); const p1 = at(i); const p2 = at(i + 1); const p3 = at(i + 2);
    for (let j = 0; j < per; j++) {
      const t = j / per; const t2 = t * t; const t3 = t2 * t;
      out.push([
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  if (!closed) out.push(keys[n - 1]);
  return out;
}

export function oval(cx, cy, rx, ry, n = 14, rot = 0, from = 0, to = Math.PI * 2) {
  const out = [];
  const full = Math.abs(to - from - Math.PI * 2) < 1e-6;
  const count = full ? n : n + 1;
  const c = Math.cos(rot); const s = Math.sin(rot);
  for (let i = 0; i < count; i++) {
    const a = from + ((to - from) * i) / n;
    const x = Math.cos(a) * rx; const y = Math.sin(a) * ry;
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return out;
}

/** Join points into a path, nudging each vertex so no edge is quite true. */
export function cut(points, seed = 1, jit = 0.8, closed = true) {
  const rnd = seeded(seed * 7919 + points.length);
  let d = '';
  points.forEach(([x, y], i) => {
    d += `${i ? 'L' : 'M'}${r1(x + (rnd() - 0.5) * 2 * jit)} ${r1(y + (rnd() - 0.5) * 2 * jit)}`;
  });
  return closed ? `${d}Z` : d;
}

/**
 * One piece of paper. `s` is the strength of the hard shadow it casts on the
 * sheet below, `tex` lays the gouache grain over it.
 */
export function sheet(d, fill, { s = 0, dx = 1.2, dy = 2.2, tex = false, cls = '', o = 1, edge = 0 } = {}) {
  let out = '';
  if (s) out += `<path d="${d}" transform="translate(${dx} ${dy})" fill="#0f0616" opacity="${s}"/>`;
  out += `<path d="${d}" fill="${fill}" stroke="${fill}" stroke-width="1" stroke-linejoin="round"${cls ? ` class="${cls}"` : ''}${o < 1 ? ` opacity="${o}"` : ''}/>`;
  if (tex) out += `<path d="${d}" fill="url(#gz)"/>`;
  if (edge) out += `<path d="${d}" fill="none" stroke="#fff3d6" stroke-opacity="${edge}" stroke-width=".9" transform="translate(-.5 -.7)"/>`;
  return out;
}

export const blob = (cx, cy, rx, ry, fill, opts = {}, seed = 1, n = 12, rot = 0) => sheet(cut(oval(cx, cy, rx, ry, n, rot), seed, opts.jit ?? Math.min(1, Math.min(rx, ry) * 0.07)), fill, opts);

/** A thick hand-cut stroke along a polyline (eyebrows, strings, stitches). */
export function strip(points, width, seed = 1, jit = 0.6) {
  const left = []; const right = [];
  points.forEach(([x, y], i) => {
    const a = points[Math.max(0, i - 1)]; const b = points[Math.min(points.length - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len; const ny = (b[0] - a[0]) / len;
    const w = (Array.isArray(width) ? width[i] : width) / 2;
    left.push([x + nx * w, y + ny * w]);
    right.unshift([x - nx * w, y - ny * w]);
  });
  return cut([...left, ...right], seed, jit);
}

/**
 * The gouache-and-fibre grain, painted once on a canvas and reused as an SVG
 * pattern (#gz) and as the page overlay. Tiles seamlessly.
 */
export function makeGrain(size = 256, seed = 11) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const rnd = seeded(seed);
  const wrap = (draw) => { for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { g.save(); g.translate(ox, oy); draw(); g.restore(); } };
  // Uneven paint: broad soft patches, lighter and darker.
  for (let i = 0; i < 34; i++) {
    const x = rnd() * size; const y = rnd() * size; const r = 14 + rnd() * 34; const light = rnd() < 0.5;
    wrap(() => {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, light ? 'rgba(255,244,214,0.04)' : 'rgba(24,8,30,0.03)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  // Dry-brush streaks.
  g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const x = rnd() * size; const y = rnd() * size; const len = 14 + rnd() * 40; const a = -0.35 + rnd() * 0.25;
    const light = rnd() < 0.55; const w = 0.6 + rnd() * 1.6;
    wrap(() => {
      g.strokeStyle = light ? `rgba(255,246,222,${0.03 + rnd() * 0.04})` : `rgba(20,6,28,${0.02 + rnd() * 0.03})`;
      g.lineWidth = w;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    });
  }
  // Paper fibres.
  for (let i = 0; i < 260; i++) {
    const x = rnd() * size; const y = rnd() * size; const len = 2 + rnd() * 7; const a = rnd() * Math.PI;
    const light = rnd() < 0.6;
    wrap(() => {
      g.strokeStyle = light ? `rgba(255,250,235,${0.05 + rnd() * 0.08})` : `rgba(30,12,36,${0.05 + rnd() * 0.07})`;
      g.lineWidth = 0.5;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + (rnd() - 0.5) * 3, y + Math.sin(a) * len * 0.5 + (rnd() - 0.5) * 3, x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    });
  }
  // Speckle.
  const image = g.getImageData(0, 0, size, size);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const v = rnd();
    if (v < 0.5) continue;
    const light = rnd() < 0.5;
    const alpha = px[i + 3] / 255; const add = (v - 0.5) * 0.11;
    const outA = alpha + add * (1 - alpha);
    const mix = (c, target) => Math.round((c * alpha + target * add * (1 - alpha)) / (outA || 1));
    px[i] = mix(px[i], light ? 255 : 25); px[i + 1] = mix(px[i + 1], light ? 246 : 10); px[i + 2] = mix(px[i + 2], light ? 224 : 30);
    px[i + 3] = Math.round(outA * 255);
  }
  g.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
