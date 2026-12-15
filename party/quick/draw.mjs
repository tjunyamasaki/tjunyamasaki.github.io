// Small drawing vocabulary shared by the challenge scenes. Every helper sets a
// scratch record and prints a prebuilt path function, so drawing a frame
// allocates nothing.

import { rrect, ellipse, blob, star } from './riso.mjs';

export const TAU = Math.PI * 2;
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, u) => a + (b - a) * u;
export const easeOut = (u) => 1 - (1 - clamp01(u)) ** 3;
/** Overshooting ease for things that slap or pop in. */
export const backOut = (u) => { const v = clamp01(u) - 1; return 1 + v * v * (2.7 * v + 1.7); };

const G = { x: 0, y: 0, x2: 0, y2: 0, x3: 0, y3: 0, rx: 0, ry: 0, w: 0, h: 0, r: 0, a: 0, ph: 0, n: 0, rot: 0 };
const P = {
  oval: (c) => ellipse(c, G.x, G.y, G.rx, G.ry),
  rect: (c) => rrect(c, G.x, G.y, G.w, G.h, G.r),
  blob: (c) => blob(c, G.x, G.y, G.rx, G.ry, G.a, G.ph, G.n),
  star: (c) => star(c, G.x, G.y, G.rx, G.ry, G.n, G.rot),
  two: (c) => { ellipse(c, G.x - G.a, G.y, G.r, G.r); ellipse(c, G.x + G.a, G.y, G.r, G.r); },
  tri: (c) => { c.moveTo(G.x, G.y); c.lineTo(G.x2, G.y2); c.lineTo(G.x3, G.y3); c.closePath(); },
  seg: (c) => { c.moveTo(G.x, G.y); c.lineTo(G.x2, G.y2); },
  curve: (c) => { c.moveTo(G.x, G.y); c.quadraticCurveTo(G.x2, G.y2, G.x3, G.y3); },
  arcs: (c) => { // two little arches: closed happy eyes (r > 0) or sleepy ones (r < 0)
    const r = Math.abs(G.r);
    const k = G.r > 0 ? -1 : 1;
    c.moveTo(G.x - G.a - r, G.y); c.quadraticCurveTo(G.x - G.a, G.y + k * r * 1.5, G.x - G.a + r, G.y);
    c.moveTo(G.x + G.a - r, G.y); c.quadraticCurveTo(G.x + G.a, G.y + k * r * 1.5, G.x + G.a + r, G.y);
  },
  crosses: (c) => {
    const r = G.r;
    for (const s of [-1, 1]) {
      const x = G.x + s * G.a;
      c.moveTo(x - r, G.y - r); c.lineTo(x + r, G.y + r); c.moveTo(x + r, G.y - r); c.lineTo(x - r, G.y + r);
    }
  },
};

const put = (R, ink, fn, tone, solid) => (solid ? R.solid(ink, fn, tone) : R.shape(ink, fn, tone));

export function oval(R, ink, x, y, rx, ry, tone = 0, solid = false) { G.x = x; G.y = y; G.rx = rx; G.ry = ry; put(R, ink, P.oval, tone, solid); }
export function rect(R, ink, x, y, w, h, r = 0, tone = 0, solid = false) { G.x = x; G.y = y; G.w = w; G.h = h; G.r = r; put(R, ink, P.rect, tone, solid); }
export function lump(R, ink, x, y, rx, ry, wobble = 0.04, phase = 0, lobes = 5, tone = 0, solid = true) { G.x = x; G.y = y; G.rx = rx; G.ry = ry; G.a = wobble; G.ph = phase; G.n = lobes; put(R, ink, P.blob, tone, solid); }
export function burst(R, ink, x, y, outer, inner, points, rot = 0, tone = 0, solid = false) { G.x = x; G.y = y; G.rx = outer; G.ry = inner; G.n = points; G.rot = rot; put(R, ink, P.star, tone, solid); }
export function tri(R, ink, x, y, x2, y2, x3, y3, tone = 0, solid = false) { G.x = x; G.y = y; G.x2 = x2; G.y2 = y2; G.x3 = x3; G.y3 = y3; put(R, ink, P.tri, tone, solid); }
export function seg(R, ink, width, x, y, x2, y2) { G.x = x; G.y = y; G.x2 = x2; G.y2 = y2; R.line(ink, width, P.seg); }
export function curve(R, ink, width, x, y, x2, y2, x3, y3) { G.x = x; G.y = y; G.x2 = x2; G.y2 = y2; G.x3 = x3; G.y3 = y3; R.line(ink, width, P.curve); }
export function knockOval(R, x, y, rx, ry) { G.x = x; G.y = y; G.rx = rx; G.ry = ry; R.knock(P.oval); }
export function knockRect(R, x, y, w, h, r = 0) { G.x = x; G.y = y; G.w = w; G.h = h; G.r = r; R.knock(P.rect); }

export const EYES = { open: 0, happy: 1, sleepy: 2, dead: 3, shock: 4 };

/** A pair of eyes: paper whites with dark pupils that can look around, or drawn-on lines. */
export function eyes(R, x, y, gap, r, lookX = 0, lookY = 0, mode = 0, ink = 'dark') {
  G.x = x; G.y = y; G.a = gap;
  if (mode === EYES.happy || mode === EYES.sleepy) { G.r = mode === EYES.happy ? r * 0.8 : -r * 0.8; R.line(ink, Math.max(2.5, r * 0.42), P.arcs); return; }
  if (mode === EYES.dead) { G.r = r * 0.7; R.line(ink, Math.max(2.5, r * 0.42), P.crosses); return; }
  G.r = mode === EYES.shock ? r * 1.2 : r;
  R.knock(P.two);
  G.x = x + lookX * r * 0.36; G.y = y + lookY * r * 0.36;
  G.r = mode === EYES.shock ? r * 0.3 : r * 0.5;
  R.shape(ink, P.two);
}
