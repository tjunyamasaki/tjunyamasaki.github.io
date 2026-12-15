// Stroke codec for Bad Portraits. Pure: no DOM, no network.
//
// A painting is an array of strings, one per stroke. Each stroke string is
//   1 header char  (colour index * 4 + size index, in base64url)
//   4 chars/point  (x then y, each 12 bits = two base64url chars)
// Coordinates live on a 4096 x 4096 grid over the square canvas, so replaying
// a painting is resolution independent and crisp at any size.
//
// Worst case on the wire (see LIMITS): 2400 points * 4 chars + 240 strokes *
// (1 header + 3 JSON chars) is about 10.6 KB, far inside the transport's
// default 64 KB message cap.

export const GRID = 4096;
const MAXQ = GRID - 1;

export const PALETTE = [
  { name: 'Lamp black', hex: '#221d1a' },
  { name: 'Burnt umber', hex: '#6f4326' },
  { name: 'Flesh tint', hex: '#eab08e' },
  { name: 'Vermilion', hex: '#cf3a2b' },
  { name: 'Rose madder', hex: '#e2779a' },
  { name: 'Yellow ochre', hex: '#e3a81f' },
  { name: 'Sap green', hex: '#4c8a3d' },
  { name: 'Ultramarine', hex: '#2c4fa3' },
  { name: 'Cerulean', hex: '#69b4d8' },
  { name: 'Chalk white', hex: '#fdfaf0' },
];

/** Brush diameters as a fraction of the canvas side. */
export const SIZES = [0.011, 0.026, 0.058];

export const LIMITS = Object.freeze({
  strokes: 240, // strokes per painting
  strokePoints: 160, // points per stroke
  points: 2400, // points per painting
  minStep: 14, // grid units between kept points while drawing (about 1.2 px on a 340 px canvas)
});

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUE = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i++) VALUE[ALPHABET.charCodeAt(i)] = i;

export const quantise = (unit) => {
  const q = Math.round(unit * MAXQ);
  return q < 0 ? 0 : q > MAXQ ? MAXQ : q;
};

/** Stroke object { c, s, pts: [x0, y0, x1, y1, ...] } -> wire string. */
export function encodeStroke(stroke) {
  let out = ALPHABET[stroke.c * 4 + stroke.s];
  const pts = stroke.pts;
  for (let i = 0; i < pts.length; i++) {
    const v = pts[i] < 0 ? 0 : pts[i] > MAXQ ? MAXQ : pts[i] | 0;
    out += ALPHABET[v >> 6] + ALPHABET[v & 63];
  }
  return out;
}

/** Wire string -> stroke object, or null when it is not a well-formed stroke. */
export function decodeStroke(text, limits = LIMITS) {
  if (typeof text !== 'string') return null;
  const n = (text.length - 1) / 4;
  if (!Number.isInteger(n) || n < 1 || n > limits.strokePoints) return null;
  const head = text.charCodeAt(0);
  const h = head < 128 ? VALUE[head] : -1;
  if (h < 0) return null;
  const c = h >> 2;
  const s = h & 3;
  if (c >= PALETTE.length || s >= SIZES.length) return null;
  const pts = new Array(n * 2);
  for (let i = 0, at = 1; i < n * 2; i++, at += 2) {
    const a = text.charCodeAt(at);
    const b = text.charCodeAt(at + 1);
    const hi = a < 128 ? VALUE[a] : -1;
    const lo = b < 128 ? VALUE[b] : -1;
    if (hi < 0 || lo < 0) return null;
    pts[i] = (hi << 6) | lo;
  }
  return { c, s, pts };
}

/**
 * Host-side validation of a submitted painting. Returns a clean copy (array of
 * stroke strings) or null. An empty array is a valid (blank) canvas.
 */
export function validatePainting(raw, limits = LIMITS) {
  if (!Array.isArray(raw) || raw.length > limits.strokes) return null;
  let total = 0;
  const clean = [];
  for (const text of raw) {
    if (typeof text !== 'string' || text.length > 1 + limits.strokePoints * 4) return null;
    if (!decodeStroke(text, limits)) return null;
    total += (text.length - 1) / 4;
    if (total > limits.points) return null;
    clean.push(text);
  }
  return clean;
}

export const decodePainting = (painting) => painting.map((text) => decodeStroke(text)).filter(Boolean);
export const paintingPoints = (painting) => painting.reduce((sum, text) => sum + (text.length - 1) / 4, 0);
export const paintingBytes = (painting) => JSON.stringify(painting).length;

/** Ramer-Douglas-Peucker on a flat [x0, y0, x1, y1, ...] array. Keeps both ends. */
export function simplify(pts, eps) {
  const n = pts.length >> 1;
  if (n <= 2) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [0, n - 1];
  const e2 = eps * eps;
  while (stack.length) {
    const b = stack.pop();
    const a = stack.pop();
    if (b - a < 2) continue;
    const ax = pts[a * 2];
    const ay = pts[a * 2 + 1];
    const dx = pts[b * 2] - ax;
    const dy = pts[b * 2 + 1] - ay;
    const len2 = dx * dx + dy * dy;
    let best = -1;
    let bestD = e2;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i * 2] - ax;
      const py = pts[i * 2 + 1] - ay;
      let d;
      if (len2 === 0) d = px * px + py * py;
      else {
        let t = (px * dx + py * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = px - t * dx;
        const qy = py - t * dy;
        d = qx * qx + qy * qy;
      }
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push(a, best, best, b); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

/** Simplify harder and harder until the stroke has at most `max` points. */
export function fitPoints(pts, max, eps = 5) {
  let out = pts;
  let e = eps;
  while ((out.length >> 1) > max && e < GRID * 2) {
    out = simplify(pts, e);
    e *= 1.5;
  }
  if ((out.length >> 1) > max) out = out.slice(0, max * 2);
  return out;
}

/**
 * The drawing budget. The easel feeds it pointer positions (0..1) and it keeps
 * the painting inside LIMITS as it goes: points closer than minStep are
 * dropped, a long stroke is simplified in place, and when the whole painting
 * nears its budget older strokes are simplified a little harder. `full` turns
 * true only if that still is not enough (the paint has run out).
 */
export function createSketch(limits = LIMITS) {
  let strokes = [];
  let live = null;
  let full = false;
  let spent = false; // squeezing has already failed: do not try again until something is removed

  const count = () => {
    let n = live ? live.pts.length >> 1 : 0;
    for (const st of strokes) n += st.pts.length >> 1;
    return n;
  };

  function squeeze() {
    if (spent) return false;
    for (const eps of [8, 14, 24, 40]) {
      for (const st of strokes) st.pts = simplify(st.pts, eps);
      if (count() <= limits.points * 0.85) return true;
    }
    spent = count() >= limits.points;
    return !spent;
  }

  function begin(c, s, x, y) {
    if (live) end();
    if (strokes.length >= limits.strokes || (count() >= limits.points - 1 && !squeeze())) { full = true; return false; }
    full = false;
    live = { c, s, pts: [quantise(x), quantise(y)] };
    return true;
  }

  function extend(x, y) {
    if (!live) return false;
    const qx = quantise(x);
    const qy = quantise(y);
    const pts = live.pts;
    const dx = qx - pts[pts.length - 2];
    const dy = qy - pts[pts.length - 1];
    if (dx * dx + dy * dy < limits.minStep * limits.minStep) return false;
    if (count() >= limits.points && !squeeze()) { full = true; return false; }
    pts.push(qx, qy);
    if ((pts.length >> 1) > limits.strokePoints) live.pts = fitPoints(pts, Math.floor(limits.strokePoints * 0.6), 6);
    return true;
  }

  function end() {
    if (!live) return null;
    const done = live;
    live = null;
    done.pts = fitPoints(simplify(done.pts, 4), limits.strokePoints);
    strokes.push(done);
    return done;
  }

  return {
    begin, extend, end,
    cancel() { live = null; },
    undo() { live = null; full = false; spent = false; return strokes.pop() || null; },
    clear() { strokes = []; live = null; full = false; spent = false; },
    load(painting) {
      const clean = validatePainting(painting, limits);
      strokes = clean ? decodePainting(clean) : [];
      live = null; full = false; spent = false;
    },
    toPainting() { return strokes.map(encodeStroke); },
    get strokes() { return strokes; },
    get live() { return live; },
    get full() { return full; },
    get points() { return count(); },
  };
}

/** Cheap facts about a painting, used by the critic, the titles and bot taste. */
export function paintingStats(painting) {
  const colours = new Set();
  const cells = new Set();
  let points = 0;
  let ink = 0;
  let minX = MAXQ; let minY = MAXQ; let maxX = 0; let maxY = 0;
  for (const text of painting) {
    const st = decodeStroke(text);
    if (!st) continue;
    colours.add(st.c);
    const pts = st.pts;
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i];
      const y = pts[i + 1];
      points++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      cells.add((x >> 9) + (y >> 9) * 8);
      if (i) ink += Math.hypot(x - pts[i - 2], y - pts[i - 1]) * SIZES[st.s];
    }
  }
  const blank = points === 0;
  return {
    blank,
    strokes: painting.length,
    points,
    colours: colours.size,
    coverage: cells.size / 64, // share of an 8 x 8 grid the strokes touch
    spread: blank ? 0 : Math.max(maxX - minX, maxY - minY) / MAXQ,
    ink: ink / GRID, // rough painted area in canvas units
  };
}
