// A tiny stroke font in the spirit of a vector display: every glyph is a few
// polylines on a 4 x 6 grid. Used only where text is part of the art (logo,
// countdown, round cards, taunts); interface text is real DOM text.

const G = {
  A: ['0602204246', '0444'],
  B: ['06003041423303', '3344453606'],
  C: ['4130100105163645'],
  D: ['00304145360600'],
  E: ['40000646', '0333'],
  F: ['400006', '0333'],
  G: ['41301001051636454323'],
  H: ['0006', '4046', '0343'],
  I: ['1030', '1636', '2026'],
  J: ['4045361605'],
  K: ['0006', '400346'],
  L: ['000646'],
  M: ['0600234046'],
  N: ['06004640'],
  O: ['103041453616050110'],
  P: ['06003041423303'],
  Q: ['103041453616050110', '2446'],
  R: ['06003041423303', '2346'],
  S: ['413010010213334445361605'],
  T: ['0040', '2026'],
  U: ['000516364540'],
  V: ['002640'],
  W: ['0016233640'],
  X: ['0046', '4006'],
  Y: ['002340', '2326'],
  Z: ['00400646'],
  0: ['103041453616050110', '1531'],
  1: ['112026', '1636'],
  2: ['01103041420646'],
  3: ['01103041423313', '334445361605'],
  4: ['36300444'],
  5: ['400003334445361605'],
  6: ['4130100105163645443303'],
  7: ['004016'],
  8: ['13020110304142331304051636454433'],
  9: ['0516364541301001021343'],
  '!': ['2024', '2526'],
  '?': ['011030414224', '2526'],
  '-': ['1333'],
  '+': ['1333', '2224'],
  '.': ['2526'],
  ':': ['2122', '2425'],
  '/': ['0640'],
  "'": ['2022'],
  '>': ['104316'],
  '<': ['300336'],
};

// Decode once into flat number arrays: [x0, y0, x1, y1, ...] per stroke.
const GLYPHS = {};
for (const [ch, strokes] of Object.entries(G)) {
  GLYPHS[ch] = strokes.map((s) => {
    const pts = new Float32Array(s.length);
    for (let i = 0; i < s.length; i++) pts[i] = s.charCodeAt(i) - 48;
    return pts;
  });
}

const ADVANCE = 5.7; // grid units per character
export const textWidth = (text, h) => ((text.length * ADVANCE - (ADVANCE - 4)) * h) / 6;

/**
 * Add `text` to the current path of `ctx`, centred on (cx, cy), cap height h.
 * The caller strokes it (see gfx.glow) so one path can take several passes.
 */
export function textPath(ctx, text, cx, cy, h, slant = 0) {
  const u = h / 6;
  let x = cx - textWidth(text, h) / 2;
  const y = cy - h / 2;
  for (let i = 0; i < text.length; i++) {
    const strokes = GLYPHS[text[i]];
    if (strokes) {
      for (let s = 0; s < strokes.length; s++) {
        const p = strokes[s];
        for (let k = 0; k < p.length; k += 2) {
          const px = x + p[k] * u + (3 - p[k + 1]) * u * slant;
          const py = y + p[k + 1] * u;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
      }
    }
    x += ADVANCE * u;
  }
}

/** SVG path data for the same glyphs, for the few DOM places that want them. */
export function textSvg(text, h) {
  const u = h / 6;
  let x = 0;
  let d = '';
  for (const ch of text) {
    for (const p of GLYPHS[ch] || []) {
      for (let k = 0; k < p.length; k += 2) d += `${k ? 'L' : 'M'}${(x + p[k] * u).toFixed(1)} ${(p[k + 1] * u).toFixed(1)}`;
    }
    x += ADVANCE * u;
  }
  return d;
}
