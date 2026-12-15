// Replays vector strokes onto a 2D canvas. Used by the easel (live stroke and
// committed layer) and by every framed picture in the exhibition. Strokes are
// smoothed with a Catmull-Rom spline through the stored points, so a painting
// is crisp at any size.

import { PALETTE, SIZES, GRID, decodeStroke } from './strokes.mjs';

const UNIT = 1 / (GRID - 1);

/**
 * Draw points [from..to] of one decoded stroke { c, s, pts }.
 * `px` is the canvas side in the context's current units.
 */
export function drawStroke(ctx, stroke, px, from = 0, to = (stroke.pts.length >> 1) - 1) {
  const pts = stroke.pts;
  const n = pts.length >> 1;
  if (!n) return;
  const k = px * UNIT;
  const width = Math.max(1, SIZES[stroke.s] * px);
  const colour = PALETTE[stroke.c].hex;
  if (to > n - 1) to = n - 1;
  if (from < 0) from = 0;
  if (n === 1 || to <= from) {
    if (n > 1 && to < from) return;
    const i = (n === 1 ? 0 : from) * 2;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(pts[i] * k, pts[i + 1] * k, width / 2, 0, 6.2832);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[from * 2] * k, pts[from * 2 + 1] * k);
  for (let i = from; i < to; i++) {
    const a = i > 0 ? i - 1 : i;
    const d = i + 2 < n ? i + 2 : i + 1;
    const x1 = pts[i * 2]; const y1 = pts[i * 2 + 1];
    const x2 = pts[i * 2 + 2]; const y2 = pts[i * 2 + 3];
    let h1x = (x2 - pts[a * 2]) / 6; let h1y = (y2 - pts[a * 2 + 1]) / 6;
    let h2x = (pts[d * 2] - x1) / 6; let h2y = (pts[d * 2 + 1] - y1) / 6;
    // keep the handles shorter than the span so uneven spacing cannot loop
    const span = Math.hypot(x2 - x1, y2 - y1) * 0.42;
    const l1 = Math.hypot(h1x, h1y);
    const l2 = Math.hypot(h2x, h2y);
    if (l1 > span && l1 > 0) { h1x *= span / l1; h1y *= span / l1; }
    if (l2 > span && l2 > 0) { h2x *= span / l2; h2y *= span / l2; }
    ctx.bezierCurveTo((x1 + h1x) * k, (y1 + h1y) * k, (x2 - h2x) * k, (y2 - h2y) * k, x2 * k, y2 * k);
  }
  ctx.stroke();
}

export function drawStrokes(ctx, strokes, px) {
  for (let i = 0; i < strokes.length; i++) drawStroke(ctx, strokes[i], px);
}

/** Decode once, draw many times. */
export const decodeForPaint = (painting) => (Array.isArray(painting) ? painting.map((t) => decodeStroke(t)).filter(Boolean) : []);

/** Size a canvas for crisp output and return its 2D context scaled to CSS px. */
export function fitCanvas(canvas, cssSize, dpr = Math.min(2, globalThis.devicePixelRatio || 1)) {
  const side = Math.max(1, Math.round(cssSize * dpr));
  if (canvas.width !== side) canvas.width = side;
  if (canvas.height !== side) canvas.height = side;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(side / cssSize, 0, 0, side / cssSize, 0, 0);
  return ctx;
}

/**
 * Incremental "being painted" replay. advance(ctx, px, upTo) draws only the
 * points between the previous call and `upTo` (a count of points across the
 * whole painting), so a replay costs the same as one full render in total.
 */
export function createReplay(strokes) {
  let total = 0;
  for (const st of strokes) total += st.pts.length >> 1;
  let si = 0; // stroke being drawn
  let pi = 0; // points of it already drawn
  let done = 0;
  return {
    total,
    get finished() { return done >= total; },
    advance(ctx, px, upTo) {
      let budget = Math.min(total, Math.ceil(upTo)) - done;
      while (budget > 0 && si < strokes.length) {
        const n = strokes[si].pts.length >> 1;
        const take = Math.min(budget, n - pi);
        drawStroke(ctx, strokes[si], px, Math.max(0, pi - 1), pi + take - 1);
        pi += take; done += take; budget -= take;
        if (pi >= n) { si++; pi = 0; }
      }
    },
  };
}
