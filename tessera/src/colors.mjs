// Player colours: the starting palette, plus checks for colours picked by hand
// so two seats never end up too alike to tell apart on the board.
export const PALETTE = ['#e0453a', '#3d7fe6', '#f0c330', '#a05ee0', '#3b3f4a'];

/** '#rgb' or '#rrggbb' (any case) to '#rrggbb', or null if it is not a colour. */
export function normalizeHex(value) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value || '').trim());
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h.replace(/./g, c => c + c);
  return `#${h}`;
}

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

/** How different two colours look (weighted RGB; ~0 same, ~765 black vs white). */
export function colorDistance(a, b) {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}

export const MIN_DISTANCE = 90;

/** The index of the first other seat whose colour is too close to `hex`, or -1. */
export function clashWith(seats, hex, except) {
  return seats.findIndex((s, i) => i !== except && s.color && colorDistance(normalizeHex(s.color) || '#000000', hex) < MIN_DISTANCE);
}

/** A palette colour no seat is close to yet (falls back to the first unused one). */
export function freeColor(seats) {
  return PALETTE.find(c => clashWith(seats, c, -1) < 0)
    || PALETTE.find(c => !seats.some(s => s.color === c))
    || PALETTE[0];
}
