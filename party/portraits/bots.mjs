// Bot artists. Pure: randomness is injected. A bot paints a wobbly procedural
// portrait of the Muse (hair and extras loosely follow the Muse's cameo, the
// accessory follows the prompt's category) and votes with questionable taste.

import { quantise, encodeStroke, fitPoints, validatePainting, LIMITS } from './strokes.mjs';
import { sitterOf } from './sitters.mjs';

// palette indices (strokes.mjs PALETTE)
const INK = 0; const UMBER = 1; const FLESH = 2; const RED = 3; const ROSE = 4;
const OCHRE = 5; const GREEN = 6; const BLUE = 7; const SKY = 8; const WHITE = 9;

/** The resident artists. `style` is how they paint; it travels in the avatar. */
export const BOT_CAST = [
  { name: 'Sir Daubsalot', style: 'colourist', sitter: 6, back: 2 },
  { name: 'Madame Smudge', style: 'nervous', sitter: 3, back: 4 },
  { name: 'Baron von Blot', style: 'minimal', sitter: 10, back: 1 },
  { name: 'Dame Scribble', style: 'cubist', sitter: 11, back: 0 },
  { name: 'Count Squiggle', style: 'classic', sitter: 5, back: 5 },
  { name: 'Lady Dribble', style: 'bold', sitter: 1, back: 3 },
  { name: 'Monsieur Splat', style: 'colourist', sitter: 7, back: 0 },
];

export const BOT_STYLES = ['classic', 'minimal', 'colourist', 'cubist', 'nervous', 'bold'];

const SHAKE = { classic: 1, minimal: 0.7, colourist: 1.1, cubist: 1.2, nervous: 2.6, bold: 1.3 };

const MOODS = {
  money: 'grin', party: 'grin', sport: 'grin', love: 'smile', royal: 'smug', fancy: 'smug', music: 'sing',
  shock: 'shock', storm: 'shock', ghost: 'shock', rage: 'angry', sour: 'sour', sleepy: 'sleepy', old: 'sleepy',
  think: 'flat', robot: 'flat', ninja: 'flat', vampire: 'fangs', dino: 'fangs', baby: 'smile', clown: 'grin',
};

function makePen(random, shake) {
  const strokes = [];
  const pen = {
    strokes,
    /** pts: [[x, y], ...] in 0..1. Adds hand wobble, quantises and stores. */
    draw(c, s, pts) {
      if (!pts.length || strokes.length >= LIMITS.strokes - 2) return;
      const amp = 0.006 * shake;
      const p1 = random() * 6.283; const p2 = random() * 6.283;
      const f1 = 1.5 + random() * 3; const f2 = 1.5 + random() * 3;
      const dx = (random() - 0.5) * amp * 2; const dy = (random() - 0.5) * amp * 2;
      const flat = [];
      const last = Math.max(1, pts.length - 1);
      for (let i = 0; i < pts.length; i++) {
        const t = i / last;
        const x = pts[i][0] + dx + Math.sin(p1 + t * f1 * 6.283) * amp + (random() - 0.5) * amp * 0.9;
        const y = pts[i][1] + dy + Math.cos(p2 + t * f2 * 6.283) * amp + (random() - 0.5) * amp * 0.9;
        flat.push(quantise(x), quantise(y));
      }
      strokes.push({ c, s, pts: fitPoints(flat, 90, 3) });
    },
  };
  return pen;
}

// ───────── shape helpers (unit space, return [[x, y], ...]) ─────────

function ellipse(cx, cy, rx, ry, { from = 0, turn = 1, n = 22, rot = 0 } = {}) {
  const out = [];
  const steps = Math.max(3, Math.round(n * Math.abs(turn)));
  const cr = Math.cos(rot); const sr = Math.sin(rot);
  for (let i = 0; i <= steps; i++) {
    const a = (from + (turn * i) / steps) * 6.283;
    const x = Math.cos(a) * rx; const y = Math.sin(a) * ry;
    out.push([cx + x * cr - y * sr, cy + x * sr + y * cr]);
  }
  return out;
}

function path(points, per = 3) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i]; const [bx, by] = points[i + 1];
    for (let k = 0; k < per; k++) out.push([ax + ((bx - ax) * k) / per, ay + ((by - ay) * k) / per]);
  }
  out.push(points[points.length - 1]);
  return out;
}

const line = (x1, y1, x2, y2, n = 3) => path([[x1, y1], [x2, y2]], n);

/** One zigzag stroke that roughly fills an ellipse: how a bot "colours in". */
function scribble(cx, cy, rx, ry, rows, lean = 0) {
  const out = [];
  for (let i = 0; i < rows; i++) {
    const v = -1 + (2 * (i + 0.5)) / rows;
    const half = rx * Math.sqrt(Math.max(0, 1 - v * v));
    const y = cy + v * ry;
    const a = [cx - half + lean * v, y - ry / rows * 0.4];
    const b = [cx + half + lean * v, y + ry / rows * 0.4];
    if (i % 2) out.push(b, a); else out.push(a, b);
  }
  return path(out, 2);
}

function star(cx, cy, r, points = 5) {
  const out = [];
  for (let i = 0; i <= points * 2; i++) {
    const a = (i / (points * 2)) * 6.283 - 1.571;
    const rr = i % 2 ? r * 0.45 : r;
    out.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return path(out, 2);
}

function zigzag(x1, y1, x2, y2, teeth, depth) {
  const out = [];
  for (let i = 0; i <= teeth * 2; i++) {
    const t = i / (teeth * 2);
    out.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + (i % 2 ? depth : 0)]);
  }
  return path(out, 2);
}

function heart(cx, cy, r) {
  const out = [];
  for (let i = 0; i <= 18; i++) {
    const t = (i / 18) * 6.283;
    out.push([cx + r * 0.062 * 16 * Math.sin(t) ** 3, cy - r * 0.062 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]);
  }
  return out;
}

// ───────── the portrait ─────────

/**
 * @param {object} o
 * @param {{text: string, cat: string}} o.card  the prompt
 * @param {object} o.muse    the Muse's avatar ({ sitter, back })
 * @param {string} o.style   one of BOT_STYLES
 * @param {() => number} o.random
 * @returns {string[]} an encoded painting that passes validatePainting
 */
export function paintPortrait({ card, muse, style = 'classic', random }) {
  const R = (a, b) => a + random() * (b - a);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const chance = (p) => random() < p;
  const shake = SHAKE[style] ?? 1;
  const pen = makePen(random, shake);
  const sitter = sitterOf(muse);
  const cat = card?.cat || 'plain';
  const mood = MOODS[cat] || pick(['smile', 'smile', 'flat', 'grin']);
  const minimal = style === 'minimal';
  const cubist = style === 'cubist';
  const colourful = style === 'colourist' || style === 'bold';
  const thin = 0; const mid = 1; const fat = 2;
  const lineW = style === 'bold' ? mid : minimal ? thin : chance(0.5) ? mid : thin;
  const outline = minimal ? INK : pick([INK, INK, UMBER]);
  const skinPaint = sitter.skin >= 3 ? UMBER : FLESH;
  const hairPaint = minimal ? INK : (cat === 'old' ? WHITE : [INK, UMBER, OCHRE, RED, WHITE, BLUE, ROSE][sitter.hair] ?? INK);
  const hairInk = hairPaint === WHITE ? INK : hairPaint; // white hair still needs a visible edge

  // head geometry, never quite centred
  const hx = 0.5 + R(-0.05, 0.05);
  const hy = 0.47 + R(-0.04, 0.04);
  let rx = R(0.17, 0.23);
  let ry = R(0.21, 0.27);
  if (cat === 'baby') { rx *= 1.12; ry *= 0.9; }
  const tilt = R(-0.12, 0.12);
  const top = hy - ry;
  const chin = hy + ry;
  const H = { hx, hy, rx, ry, top, chin };

  // background washes come first so the sitter is painted over them
  if (!minimal) background(cat);
  if (colourful && chance(0.6)) pen.draw(pick([SKY, OCHRE, ROSE, GREEN]), fat, scribble(0.5, 0.5, 0.46, 0.46, 7, R(-0.05, 0.05)));

  // shoulders and neck
  const cloth = minimal ? INK : pick([BLUE, RED, GREEN, UMBER, INK, OCHRE]);
  const sy = chin + R(0.05, 0.09);
  if (cat !== 'ghost' && cat !== 'snowman') {
    if (colourful) pen.draw(cloth, fat, scribble(hx, sy + 0.12, rx * 1.55, 0.09, 4));
    pen.draw(cloth === OCHRE ? UMBER : cloth, lineW, path([[hx - rx * 1.7, 0.99], [hx - rx * 1.45, sy + 0.04], [hx - rx * 0.4, sy - 0.01], [hx + rx * 0.4, sy - 0.01], [hx + rx * 1.45, sy + 0.04], [hx + rx * 1.7, 0.99]], 4));
    pen.draw(outline, lineW, line(hx - rx * 0.32, chin - 0.03, hx - rx * 0.36, sy, 2));
    pen.draw(outline, lineW, line(hx + rx * 0.32, chin - 0.03, hx + rx * 0.36, sy, 2));
  }

  // hair that hangs down either side of the face
  if (!NO_HAIR.has(cat) && !minimal && (sitter.style === 'long' || sitter.style === 'bob')) {
    const drop = sitter.style === 'long' ? ry * 1.05 : ry * 0.6;
    for (const side of [-1, 1]) pen.draw(hairInk, style === 'bold' ? fat : mid, scribble(hx + side * rx * 1.12, hy + drop * 0.45, rx * 0.2, drop * 0.75, colourful ? 7 : 5));
  }

  // skin
  if (colourful || (!minimal && chance(0.45))) {
    const skinC = cat === 'dino' || cat === 'plant' ? GREEN : cat === 'ghost' || cat === 'snowman' ? WHITE : cat === 'beach' ? ROSE : cat === 'robot' ? SKY : skinPaint;
    pen.draw(skinC, fat, scribble(hx, hy, rx * 0.86, ry * 0.9, 7, R(-0.02, 0.02)));
  }

  // head outline
  if (cat === 'robot' || cubist) {
    const k = cat === 'robot' ? 1 : R(0.75, 1.05);
    const corners = cat === 'robot'
      ? [[hx - rx, top], [hx + rx, top], [hx + rx, chin], [hx - rx, chin], [hx - rx, top - 0.01]]
      : [[hx - rx * 0.7, top], [hx + rx * 0.5, top - 0.02], [hx + rx * k, hy - ry * 0.2], [hx + rx * 0.7, chin - 0.03], [hx - rx * 0.1, chin + 0.02], [hx - rx, hy + ry * 0.3], [hx - rx * 0.75, top + 0.01]];
    pen.draw(outline, lineW, path(corners, 4));
  } else if (cat === 'ghost') {
    pen.draw(outline, lineW, [...ellipse(hx, hy, rx * 1.15, ry * 1.1, { from: 0.5, turn: 0.5, n: 26 }), ...zigzag(hx + rx * 1.15, hy + ry * 1.5, hx - rx * 1.15, hy + ry * 1.5, 4, -0.05), [hx - rx * 1.15, hy]]);
  } else {
    pen.draw(outline, lineW, ellipse(hx, hy, rx, ry, { from: R(0, 1), turn: R(1.04, 1.16), n: 24, rot: tilt }));
    if (style === 'nervous') pen.draw(outline, thin, ellipse(hx + 0.006, hy - 0.004, rx * 1.03, ry * 0.98, { from: R(0, 1), turn: 0.9, n: 20, rot: tilt }));
  }
  // ears
  if (!minimal && !['robot', 'ghost', 'cat', 'knight', 'ninja', 'space'].includes(cat) && chance(0.8)) {
    pen.draw(outline, lineW, ellipse(hx - rx * 1.02, hy + 0.01, 0.022, 0.04, { from: 0.2, turn: 0.6, n: 10 }));
    pen.draw(outline, lineW, ellipse(hx + rx * 1.02, hy + 0.01, 0.022, 0.04, { from: 0.7, turn: 0.6, n: 10 }));
  }

  if (!NO_HAIR.has(cat)) hair();
  face();
  extras();
  const props = accessories({ pen, H, R, pick, chance, minimal, lineW, outline, hairInk });
  (props[cat] || props.plain)();

  const painting = pen.strokes.map(encodeStroke);
  return validatePainting(painting) || [];

  // ── parts ──

  function background(c) {
    if (c === 'space') for (let i = 0; i < 7; i++) pen.draw(pick([OCHRE, WHITE, SKY]), thin, star(R(0.06, 0.94), R(0.05, 0.9), R(0.018, 0.035), 4));
    else if (c === 'sea' || c === 'pirate' || c === 'captain') for (let i = 0; i < 3; i++) pen.draw(pick([BLUE, SKY]), mid, zigzagWave(0.86 + i * 0.045));
    else if (c === 'storm') { for (let i = 0; i < 9; i++) { const x = R(0.05, 0.95); const y = R(0.05, 0.8); pen.draw(pick([BLUE, SKY]), thin, line(x, y, x - 0.03, y + 0.07, 2)); } }
    else if (c === 'beach') { pen.draw(OCHRE, fat, ellipse(0.84, 0.14, 0.07, 0.07, { n: 14 })); for (let i = 0; i < 6; i++) { const a = i * 1.05; pen.draw(OCHRE, thin, line(0.84 + Math.cos(a) * 0.09, 0.14 + Math.sin(a) * 0.09, 0.84 + Math.cos(a) * 0.14, 0.14 + Math.sin(a) * 0.14, 2)); } }
    else if (c === 'cold' || c === 'snowman') for (let i = 0; i < 8; i++) pen.draw(pick([SKY, WHITE, BLUE]), thin, star(R(0.05, 0.95), R(0.05, 0.95), 0.02, 3));
    else if (c === 'vampire' || c === 'ghost') pen.draw(OCHRE, mid, ellipse(0.16, 0.15, 0.07, 0.07, { from: 0.15, turn: 0.75, n: 14 }));
    else if (c === 'plant' || c === 'fairy' || c === 'scarecrow' || c === 'gnome') pen.draw(GREEN, mid, zigzag(0.02, 0.95, 0.98, 0.95, 12, -0.045));
  }

  function zigzagWave(y) {
    const out = [];
    for (let i = 0; i <= 16; i++) out.push([i / 16, y + Math.sin(i * 1.4) * 0.018]);
    return out;
  }

  function hair() {
    const s = sitter.style;
    const w = style === 'bold' ? fat : mid;
    if (cat === 'haircut') {
      // tufts, a bald patch and a few survivors
      for (let i = 0; i < 6; i++) { const x = hx + R(-rx, rx); pen.draw(hairInk, thin, line(x, top + R(0, 0.03), x + R(-0.04, 0.04), top - R(0.02, 0.09), 2)); }
      pen.draw(hairInk, w, scribble(hx - rx * 0.6, top + 0.03, rx * 0.3, 0.035, 3));
      return;
    }
    if (cat === 'shock' || cat === 'science') {
      for (let i = 0; i < 9; i++) { const a = -2.7 + (i / 8) * 2.3; pen.draw(hairInk, thin + (i % 2), line(hx + Math.cos(a) * rx * 0.9, hy + Math.sin(a) * ry * 0.92, hx + Math.cos(a) * rx * R(1.5, 1.9), hy + Math.sin(a) * ry * R(1.4, 1.75), 2)); }
      return;
    }
    if (s === 'bald') { if (chance(0.6)) pen.draw(hairInk, thin, line(hx - 0.01, top - 0.005, hx + R(-0.03, 0.03), top - 0.05, 2)); return; }
    if (s === 'crop' || s === 'bun' || s === 'pigtails') {
      pen.draw(hairInk, w, [...zigzag(hx - rx * 0.95, hy - ry * 0.45, hx + rx * 0.95, hy - ry * 0.45, 5, -ry * 0.25)]);
      pen.draw(hairInk, w, ellipse(hx, hy - ry * 0.35, rx * 1.02, ry * 0.75, { from: 0.5, turn: 0.5, n: 18 }));
      if (colourful) pen.draw(hairPaint, fat, scribble(hx, top + ry * 0.2, rx * 0.8, ry * 0.2, 3));
    }
    if (s === 'bun') pen.draw(hairInk, w, ellipse(hx + R(-0.02, 0.02), top - 0.05, 0.055, 0.05, { turn: 1.8, n: 14 }));
    if (s === 'pigtails') {
      pen.draw(hairInk, w, ellipse(hx - rx * 1.35, hy - 0.01, 0.05, 0.08, { turn: 1.6, n: 14 }));
      pen.draw(hairInk, w, ellipse(hx + rx * 1.35, hy - 0.01, 0.05, 0.08, { turn: 1.6, n: 14 }));
    }
    if (s === 'long' || s === 'bob') {
      pen.draw(hairInk, w, ellipse(hx, hy - ry * 0.3, rx * 1.12, ry * 0.85, { from: 0.48, turn: 0.54, n: 18 }));
      pen.draw(hairInk, w, path([[hx - rx * 0.2, top + 0.01], [hx - rx * 0.9, hy - ry * 0.2]], 3));
      pen.draw(hairInk, w, path([[hx - rx * 0.2, top + 0.01], [hx + rx * 0.95, hy - ry * 0.3]], 3));
      const drop = s === 'long' ? ry * 1.4 : ry * 0.75;
      pen.draw(hairInk, w, line(hx - rx * 1.14, hy - ry * 0.2, hx - rx * 1.22, hy + drop, 4));
      pen.draw(hairInk, w, line(hx + rx * 1.14, hy - ry * 0.2, hx + rx * 1.22, hy + drop, 4));
    }
    if (s === 'curls') {
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = 3.4 + (i / (n - 1)) * 2.6;
        pen.draw(hairInk, w, ellipse(hx + Math.cos(a) * rx * 1.02, hy + Math.sin(a) * ry * 0.98, R(0.045, 0.065), R(0.045, 0.06), { from: R(0, 1), turn: R(1.2, 1.9), n: 12 }));
      }
    }
    if (s === 'mohawk') {
      pen.draw(hairInk, w, zigzag(hx - rx * 0.3, top + 0.01, hx + rx * 0.3, top + 0.01, 4, -R(0.09, 0.14)));
      if (!minimal) pen.draw(hairPaint, fat, line(hx - rx * 0.2, top - 0.03, hx + rx * 0.2, top - 0.03, 2));
    }
  }

  function face() {
    const ex = rx * R(0.36, 0.46);
    const ey = hy - ry * R(0.1, 0.2);
    const lx = hx - ex; const rxx = hx + ex;
    const ly = ey + (cubist ? R(-0.05, 0.03) : R(-0.012, 0.012));
    const ry2 = ey + (cubist ? R(-0.02, 0.06) : R(-0.012, 0.012));
    const big = cubist ? R(1.1, 1.9) : 1;
    const eyeKind = mood === 'sleepy' ? 'lids' : mood === 'shock' ? 'wide' : cat === 'love' ? 'hearts' : mood === 'sour' ? 'squint' : pick(['dots', 'rings', 'rings', 'wide']);
    const eye = (x, y, k) => {
      if (eyeKind === 'dots') pen.draw(INK, mid, ellipse(x, y, 0.008 * k, 0.01 * k, { turn: 1.5, n: 8 }));
      else if (eyeKind === 'lids') { pen.draw(INK, thin, ellipse(x, y, 0.035 * k, 0.018, { from: 0, turn: 0.5, n: 10 })); pen.draw(INK, thin, line(x - 0.04, y - 0.004, x + 0.04, y - 0.004, 2)); }
      else if (eyeKind === 'squint') { pen.draw(INK, lineW, path([[x - 0.035, y - 0.02], [x + 0.02, y], [x - 0.035, y + 0.02]], 2)); }
      else if (eyeKind === 'hearts') pen.draw(RED, mid, heart(x, y, 0.035 * k));
      else {
        const r = (eyeKind === 'wide' ? 0.042 : 0.03) * k;
        pen.draw(INK, thin, ellipse(x, y, r, r * R(0.8, 1.15), { from: R(0, 1), turn: 1.1, n: 14 }));
        pen.draw(INK, mid, ellipse(x + R(-0.01, 0.01), y + R(-0.008, 0.01), 0.007, 0.008, { turn: 1.6, n: 8 }));
      }
    };
    eye(lx, ly, big);
    eye(rxx, ry2, cubist ? 2.6 - big : 1);
    // brows
    if (mood === 'angry' || mood === 'sour') {
      pen.draw(INK, mid, line(lx - 0.045, ly - 0.07, lx + 0.035, ly - 0.035, 2));
      pen.draw(INK, mid, line(rxx + 0.045, ry2 - 0.07, rxx - 0.035, ry2 - 0.035, 2));
    } else if (mood === 'shock') {
      pen.draw(INK, thin, ellipse(lx, ly - 0.07, 0.04, 0.02, { from: 0.55, turn: 0.4, n: 10 }));
      pen.draw(INK, thin, ellipse(rxx, ry2 - 0.07, 0.04, 0.02, { from: 0.55, turn: 0.4, n: 10 }));
    } else if (!minimal && chance(0.55)) {
      pen.draw(hairInk, thin, line(lx - 0.035, ly - 0.055, lx + 0.03, ly - 0.06 + R(-0.01, 0.01), 2));
      pen.draw(hairInk, thin, line(rxx - 0.03, ry2 - 0.06 + R(-0.01, 0.01), rxx + 0.035, ry2 - 0.055, 2));
    }
    // nose
    const ny = hy + ry * 0.12;
    const nx = hx + (cubist ? R(-0.06, 0.06) : R(-0.012, 0.012));
    const nose = cat === 'clown' || cat === 'snowman' ? 'none' : pick(['hook', 'hook', 'curve', 'tri', 'dots']);
    if (nose === 'hook') pen.draw(outline, lineW, path([[nx, ny - 0.07], [nx - 0.025, ny], [nx + 0.012, ny + 0.004]], 3));
    else if (nose === 'curve') pen.draw(outline, lineW, ellipse(nx, ny - 0.01, 0.022, 0.02, { from: 0.05, turn: 0.45, n: 10 }));
    else if (nose === 'tri') pen.draw(outline, lineW, path([[nx, ny - 0.06], [nx - 0.03, ny], [nx + 0.03, ny], [nx, ny - 0.06]], 2));
    else if (nose === 'dots') { pen.draw(INK, thin, ellipse(nx - 0.012, ny, 0.004, 0.004, { n: 6 })); pen.draw(INK, thin, ellipse(nx + 0.012, ny, 0.004, 0.004, { n: 6 })); }
    // mouth
    const my = hy + ry * R(0.42, 0.52);
    const mx = hx + (cubist ? R(-0.05, 0.05) : R(-0.01, 0.01));
    const mw = rx * R(0.4, 0.6);
    const lip = minimal ? INK : pick([INK, RED, RED]);
    if (mood === 'smile') pen.draw(lip, lineW, ellipse(mx, my - 0.03, mw, 0.05, { from: 0.06, turn: 0.38, n: 16 }));
    else if (mood === 'smug') pen.draw(lip, lineW, path([[mx - mw, my], [mx + mw * 0.3, my + 0.012], [mx + mw, my - 0.03]], 3));
    else if (mood === 'grin' || mood === 'fangs') {
      pen.draw(lip, lineW, [...ellipse(mx, my - 0.035, mw * 1.15, 0.075, { from: 0.03, turn: 0.44, n: 18 }), [mx + mw * 1.15, my - 0.03]]);
      if (!minimal) { pen.draw(WHITE, mid, line(mx - mw * 0.8, my - 0.008, mx + mw * 0.8, my - 0.008, 3)); for (let i = -1; i <= 1; i++) pen.draw(INK, thin, line(mx + i * mw * 0.45, my - 0.03, mx + i * mw * 0.45, my + 0.022, 2)); }
      if (mood === 'fangs') { pen.draw(INK, thin, path([[mx - mw * 0.5, my - 0.03], [mx - mw * 0.38, my + 0.035], [mx - mw * 0.26, my - 0.03]], 2)); pen.draw(INK, thin, path([[mx + mw * 0.26, my - 0.03], [mx + mw * 0.38, my + 0.035], [mx + mw * 0.5, my - 0.03]], 2)); }
    } else if (mood === 'shock' || mood === 'sing') pen.draw(lip, lineW, ellipse(mx, my, mw * 0.5, mood === 'sing' ? 0.06 : 0.045, { from: R(0, 1), turn: 1.1, n: 14 }));
    else if (mood === 'angry') pen.draw(lip, lineW, zigzag(mx - mw, my, mx + mw, my, 4, 0.025));
    else if (mood === 'sour') pen.draw(lip, lineW, ellipse(mx, my, 0.018, 0.022, { turn: 2.2, n: 10 }));
    else if (mood === 'sleepy') pen.draw(lip, lineW, ellipse(mx, my + 0.04, mw * 0.8, 0.04, { from: 0.58, turn: 0.34, n: 12 }));
    else pen.draw(lip, lineW, line(mx - mw, my + R(-0.01, 0.01), mx + mw, my + R(-0.01, 0.01), 3));
    // cheeks
    if (!minimal && chance(colourful ? 0.9 : 0.5)) {
      pen.draw(ROSE, mid, ellipse(hx - rx * 0.62, hy + ry * 0.28, 0.022, 0.018, { turn: 1.7, n: 9 }));
      pen.draw(ROSE, mid, ellipse(hx + rx * 0.62, hy + ry * 0.28, 0.022, 0.018, { turn: 1.7, n: 9 }));
    }
    H.eyeY = ey; H.eyeX = ex; H.mouthY = my; H.noseY = ny; H.mw = mw;
  }

  function extras() {
    const e = sitter.extra;
    if (e === 'glasses' && cat !== 'beach') {
      pen.draw(INK, thin, ellipse(hx - H.eyeX, H.eyeY, 0.06, 0.055, { from: R(0, 1), turn: 1.08, n: 14 }));
      pen.draw(INK, thin, ellipse(hx + H.eyeX, H.eyeY, 0.06, 0.055, { from: R(0, 1), turn: 1.08, n: 14 }));
      pen.draw(INK, thin, line(hx - H.eyeX + 0.06, H.eyeY, hx + H.eyeX - 0.06, H.eyeY, 2));
    } else if (e === 'monocle') {
      pen.draw(OCHRE, thin, ellipse(hx + H.eyeX, H.eyeY, 0.062, 0.06, { turn: 1.1, n: 14 }));
      pen.draw(OCHRE, thin, path([[hx + H.eyeX + 0.05, H.eyeY + 0.04], [hx + rx * 0.9, chin]], 3));
    } else if (e === 'moustache') {
      pen.draw(hairInk, mid, path([[hx - H.mw * 1.3, H.mouthY - 0.02], [hx - H.mw * 0.5, H.mouthY - 0.05], [hx, H.mouthY - 0.035], [hx + H.mw * 0.5, H.mouthY - 0.05], [hx + H.mw * 1.3, H.mouthY - 0.02]], 3));
    } else if (e === 'beard') {
      pen.draw(hairInk, mid, zigzag(hx - rx * 0.8, chin - ry * 0.35, hx + rx * 0.8, chin - ry * 0.35, 6, ry * 0.42));
    } else if (e === 'bow' && !minimal) {
      const by = chin + 0.07;
      pen.draw(OCHRE, mid, path([[hx, by], [hx - 0.06, by - 0.035], [hx - 0.06, by + 0.035], [hx, by], [hx + 0.06, by - 0.035], [hx + 0.06, by + 0.035], [hx, by]], 2));
    } else if (e === 'earrings' && !minimal) {
      pen.draw(OCHRE, mid, ellipse(hx - rx * 1.05, hy + 0.07, 0.012, 0.014, { turn: 1.5, n: 8 }));
      pen.draw(OCHRE, mid, ellipse(hx + rx * 1.05, hy + 0.07, 0.012, 0.014, { turn: 1.5, n: 8 }));
    } else if (e === 'freckles' && !minimal) {
      for (let i = 0; i < 6; i++) pen.draw(UMBER, thin, [[hx + (i < 3 ? -1 : 1) * rx * R(0.35, 0.7), hy + ry * R(0.1, 0.3)]]);
    }
  }
}

const NO_HAIR = new Set(['knight', 'space', 'ninja', 'pharaoh', 'ghost', 'snowman', 'robot', 'dino', 'bee']);

/** Props, hats and atmosphere, keyed by the prompt card's category. */
function accessories({ pen, H, R, pick, chance, minimal, lineW, outline, hairInk }) {
  const { hx, hy, rx, ry, top, chin } = H;
  const thin = 0; const mid = 1; const fat = 2;
  const ink = (c) => (minimal ? INK : c);
  const fill = (c, cx, cy, w, h, rows = 4, size = fat) => { if (!minimal) pen.draw(c, size, scribble(cx, cy, w, h, rows)); };
  const edge = (c, pts, size = lineW) => pen.draw(ink(c), size, pts);
  const dot = (c, x, y, r = 0.012, size = mid) => pen.draw(ink(c), size, ellipse(x, y, r, r, { turn: 1.6, n: 8 }));
  const sparkle = (c, x, y, r = 0.03) => edge(c, star(x, y, r, 4), thin);
  const around = (n, fn) => { for (let i = 0; i < n; i++) fn(R(0.06, 0.94), R(0.06, 0.94), i); };
  const beard = (c, depth = 0.5) => edge(c, zigzag(hx - rx * 0.85, chin - ry * 0.4, hx + rx * 0.85, chin - ry * 0.4, 6, ry * depth), mid);
  const cone = (c, lean, h) => {
    const tip = [hx + lean, top - h];
    fill(c, hx + lean * 0.4, top - h * 0.35, rx * 0.55, h * 0.4, 4);
    edge(c === WHITE ? INK : c, path([[hx - rx * 0.85, top + 0.04], tip, [hx + rx * 0.85, top + 0.04], [hx - rx * 0.85, top + 0.04]], 4));
    return tip;
  };
  const brimHat = (c, crownW, crownH, brimW) => {
    fill(c, hx, top - crownH * 0.45, rx * crownW * 0.9, crownH * 0.45, 4);
    edge(c, path([[hx - rx * crownW, top + 0.02], [hx - rx * crownW * 0.92, top - crownH], [hx + rx * crownW * 0.92, top - crownH], [hx + rx * crownW, top + 0.02]], 3));
    edge(c, line(hx - rx * brimW, top + 0.03, hx + rx * brimW, top + 0.03, 5), mid);
  };

  return {
    plain() {
      const by = chin + 0.075;
      edge(pick([RED, BLUE, OCHRE]), path([[hx, by], [hx - 0.06, by - 0.035], [hx - 0.06, by + 0.035], [hx, by], [hx + 0.06, by - 0.035], [hx + 0.06, by + 0.035], [hx, by]], 2), mid);
    },
    pirate() {
      fill(INK, hx, top - 0.03, rx * 1.1, 0.06, 4);
      edge(INK, path([[hx - rx * 1.45, top + 0.05], [hx - rx * 0.6, top - 0.02], [hx, top - 0.13], [hx + rx * 0.6, top - 0.02], [hx + rx * 1.45, top + 0.05], [hx, top + 0.01], [hx - rx * 1.45, top + 0.05]], 4), mid);
      dot(WHITE, hx, top - 0.045, 0.02, mid);
      edge(WHITE, line(hx - 0.03, top - 0.01, hx + 0.03, top - 0.01, 2), thin);
      // eye patch and strap
      pen.draw(INK, fat, ellipse(hx + H.eyeX, H.eyeY, 0.03, 0.03, { turn: 2.2, n: 9 }));
      edge(INK, line(hx - rx * 0.95, H.eyeY - 0.09, hx + rx * 0.98, H.eyeY + 0.03, 4), thin);
      if (chance(0.6)) edge(OCHRE, ellipse(hx - rx * 1.05, hy + 0.08, 0.02, 0.028, { turn: 1.2, n: 10 }), thin);
    },
    captain() {
      edge(INK, path([[hx - rx * 0.95, top + 0.02], [hx - rx * 1.05, top - 0.07], [hx, top - 0.11], [hx + rx * 1.05, top - 0.07], [hx + rx * 0.95, top + 0.02]], 4));
      fill(INK, hx, top + 0.03, rx * 0.95, 0.018, 2, mid);
      edge(OCHRE, star(hx, top - 0.045, 0.025, 4), thin);
      beard(hairInk === INK ? INK : WHITE === hairInk ? INK : hairInk, 0.55);
    },
    money() {
      around(6, (x, y) => { edge(OCHRE, ellipse(x, y, 0.035, 0.035, { turn: 1.1, n: 12 }), mid); edge(OCHRE, line(x, y - 0.018, x, y + 0.018, 2), thin); });
      sparkle(OCHRE, hx - rx * 1.5, top, 0.04); sparkle(OCHRE, hx + rx * 1.5, top + 0.05, 0.035);
      brimHat(INK, 0.6, 0.13, 0.95);
    },
    space() {
      edge(SKY, ellipse(hx, hy - 0.01, rx * 1.5, ry * 1.38, { from: R(0, 1), turn: 1.06, n: 30 }), mid);
      edge(WHITE, ellipse(hx - rx * 0.9, hy - ry * 0.75, rx * 0.25, ry * 0.3, { from: 0.5, turn: 0.3, n: 8 }), mid);
      edge(INK, line(hx, top - ry * 0.38, hx + 0.02, top - ry * 0.38 - 0.08, 2), thin);
      dot(RED, hx + 0.02, top - ry * 0.38 - 0.095, 0.014);
      edge(BLUE, line(hx - rx * 1.3, chin + 0.1, hx + rx * 1.3, chin + 0.1, 4), mid);
    },
    holy() {
      edge(OCHRE, ellipse(hx, top - 0.055, rx * 0.95, 0.035, { from: R(0, 1), turn: 1.12, n: 20 }), mid);
      for (let i = 0; i < 7; i++) { const a = -2.75 + i * 0.4; edge(OCHRE, line(hx + Math.cos(a) * rx * 1.5, hy + Math.sin(a) * ry * 1.5, hx + Math.cos(a) * rx * 1.95, hy + Math.sin(a) * ry * 1.95, 2), thin); }
      edge(outline, path([[hx - 0.03, chin + 0.2], [hx, chin + 0.1], [hx + 0.03, chin + 0.2]], 3), thin);
    },
    royal() {
      const y = top + 0.02;
      fill(OCHRE, hx, y - 0.05, rx * 0.8, 0.04, 3);
      edge(OCHRE, [...zigzag(hx - rx * 0.9, y - 0.12, hx + rx * 0.9, y - 0.12, 3, 0.07).map(([px, py]) => [px, py]), [hx + rx * 0.9, y], [hx - rx * 0.9, y], [hx - rx * 0.9, y - 0.12]], mid);
      dot(RED, hx, y - 0.035, 0.014); dot(BLUE, hx - rx * 0.5, y - 0.035, 0.012); dot(BLUE, hx + rx * 0.5, y - 0.035, 0.012);
      for (let i = 0; i < 5; i++) dot(INK, hx - rx * 1.1 + i * rx * 0.55, chin + 0.12 + (i % 2) * 0.02, 0.006, thin);
    },
    cold() {
      const c = pick([RED, BLUE, GREEN]);
      fill(c, hx, top - 0.02, rx * 0.9, 0.07, 4);
      edge(c, ellipse(hx, top + 0.04, rx * 1.02, ry * 0.5, { from: 0.5, turn: 0.5, n: 16 }), mid);
      edge(WHITE, zigzag(hx - rx, top + 0.045, hx + rx, top + 0.045, 6, 0.025), mid);
      pen.draw(ink(WHITE), fat, ellipse(hx, top - ry * 0.5 - 0.03, 0.03, 0.03, { turn: 2, n: 9 }));
      edge(INK, ellipse(hx, top - ry * 0.5 - 0.03, 0.045, 0.045, { turn: 1.1, n: 12 }), thin);
      edge(c, line(hx - rx * 0.9, chin + 0.02, hx + rx * 0.9, chin + 0.03, 4), fat);
      edge(c, line(hx + rx * 0.5, chin + 0.04, hx + rx * 0.6, chin + 0.2, 3), fat);
    },
    chef() {
      for (const dx of [-0.6, 0, 0.6]) edge(INK, ellipse(hx + dx * rx, top - 0.13 - (dx ? 0 : 0.03), rx * 0.42, 0.07, { from: 0.45, turn: 0.62, n: 12 }), thin);
      edge(INK, path([[hx - rx * 0.75, top - 0.11], [hx - rx * 0.7, top + 0.02], [hx + rx * 0.7, top + 0.02], [hx + rx * 0.75, top - 0.11]], 3), thin);
      const sx = hx + rx * 1.6;
      edge(UMBER, line(sx, hy + 0.3, sx, hy - 0.02, 3), mid);
      edge(UMBER, ellipse(sx, hy - 0.06, 0.035, 0.05, { turn: 1.1, n: 12 }), mid);
      for (let i = 0; i < 2; i++) edge(SKY, path([[sx - 0.03 + i * 0.05, hy - 0.14], [sx - 0.01 + i * 0.05, hy - 0.18], [sx - 0.04 + i * 0.05, hy - 0.22]], 3), thin);
    },
    sleepy() {
      const tip = [hx + rx * 1.5, top + 0.12];
      fill(BLUE, hx + rx * 0.2, top - 0.02, rx * 0.8, 0.06, 4);
      edge(BLUE, path([[hx - rx * 0.9, top + 0.05], [hx - rx * 0.2, top - 0.1], tip, [hx + rx * 0.9, top + 0.05], [hx - rx * 0.9, top + 0.05]], 4), mid);
      dot(WHITE, tip[0], tip[1] + 0.02, 0.022, mid); edge(INK, ellipse(tip[0], tip[1] + 0.02, 0.03, 0.03, { n: 10 }), thin);
      for (let i = 0; i < 3; i++) { const s = 0.025 + i * 0.012; const x = hx - rx * 1.4 - i * 0.03; const y = top - i * 0.07; edge(INK, path([[x - s, y - s], [x + s, y - s], [x - s, y + s], [x + s, y + s]], 2), thin); }
      // bags under the eyes
      edge(UMBER, ellipse(hx - H.eyeX, H.eyeY + 0.035, 0.035, 0.012, { from: 0.05, turn: 0.4, n: 8 }), thin);
      edge(UMBER, ellipse(hx + H.eyeX, H.eyeY + 0.035, 0.035, 0.012, { from: 0.05, turn: 0.4, n: 8 }), thin);
    },
    cat() {
      for (const s of [-1, 1]) {
        edge(outline, path([[hx + s * rx * 0.85, top + 0.07], [hx + s * rx * 0.8, top - 0.1], [hx + s * rx * 0.25, top + 0.01]], 3));
        edge(ROSE, path([[hx + s * rx * 0.7, top + 0.03], [hx + s * rx * 0.72, top - 0.045], [hx + s * rx * 0.45, top + 0.01]], 2), mid);
        for (let i = -1; i <= 1; i++) edge(INK, line(hx + s * rx * 0.3, H.noseY + 0.02, hx + s * rx * 1.5, H.noseY + 0.02 + i * 0.045, 3), thin);
      }
      edge(ROSE, path([[hx - 0.022, H.noseY - 0.005], [hx + 0.022, H.noseY - 0.005], [hx, H.noseY + 0.022], [hx - 0.022, H.noseY - 0.005]], 2), mid);
      edge(outline, path([[hx + rx * 1.3, 0.98], [hx + rx * 1.7, 0.8], [hx + rx * 1.4, 0.68]], 4), mid);
    },
    sport() {
      edge(RED, line(hx - rx * 0.98, top + ry * 0.42, hx + rx * 0.98, top + ry * 0.4, 4), fat);
      const my = chin + 0.19;
      edge(BLUE, path([[hx - rx * 0.4, chin + 0.03], [hx, my - 0.04], [hx + rx * 0.4, chin + 0.03]], 3), mid);
      fill(OCHRE, hx, my, 0.03, 0.03, 3, mid);
      edge(OCHRE, ellipse(hx, my, 0.045, 0.045, { turn: 1.1, n: 12 }), mid);
      sparkle(OCHRE, hx + rx * 1.5, top + 0.02, 0.035); sparkle(OCHRE, hx - rx * 1.5, hy, 0.03);
      for (const s of [-1, 1]) edge(SKY, path([[hx + s * rx * 0.9, hy - 0.02], [hx + s * rx * 0.95, hy + 0.03]], 2), thin);
    },
    vampire() {
      for (const s of [-1, 1]) {
        fill(RED, hx + s * rx * 1.05, chin + 0.02, rx * 0.35, 0.09, 4, mid);
        edge(INK, path([[hx + s * rx * 0.35, chin + 0.09], [hx + s * rx * 1.55, chin - 0.12], [hx + s * rx * 1.45, chin + 0.16], [hx + s * rx * 0.35, chin + 0.09]], 3), mid);
      }
      edge(hairInk, path([[hx - rx * 0.8, top + 0.05], [hx, top + ry * 0.42], [hx + rx * 0.8, top + 0.05]], 3), mid);
      const bx = 0.82; const by = 0.2;
      edge(INK, path([[bx - 0.08, by - 0.02], [bx - 0.04, by + 0.02], [bx, by - 0.01], [bx + 0.04, by + 0.02], [bx + 0.08, by - 0.02], [bx, by - 0.035], [bx - 0.08, by - 0.02]], 2), thin);
    },
    music() {
      around(4, (x, y) => {
        const c = pick([INK, BLUE, RED]);
        dot(c, x, y, 0.016, mid);
        edge(c, path([[x + 0.016, y], [x + 0.016, y - 0.08], [x + 0.05, y - 0.06]], 2), thin);
      });
      const mx = hx + rx * 0.9; const my = chin + 0.06;
      edge(INK, line(mx, my, mx + 0.07, my + 0.2, 3), mid);
      pen.draw(INK, fat, ellipse(mx - 0.01, my - 0.02, 0.022, 0.022, { turn: 2, n: 9 }));
      if (chance(0.7)) { edge(OCHRE, star(hx - H.eyeX, H.eyeY, 0.06, 5), thin); edge(OCHRE, star(hx + H.eyeX, H.eyeY, 0.06, 5), thin); }
    },
    fancy() {
      brimHat(INK, 0.7, 0.19, 1.15);
      edge(RED, line(hx - rx * 0.68, top - 0.02, hx + rx * 0.68, top - 0.02, 3), mid);
      edge(OCHRE, ellipse(hx - H.eyeX, H.eyeY, 0.062, 0.06, { turn: 1.1, n: 14 }), thin);
      edge(OCHRE, path([[hx - H.eyeX - 0.05, H.eyeY + 0.04], [hx - rx * 0.95, chin - 0.02]], 3), thin);
      for (const s of [-1, 1]) edge(INK, [...path([[hx, H.mouthY - 0.045], [hx + s * H.mw * 1.1, H.mouthY - 0.04]], 3), ...ellipse(hx + s * H.mw * 1.25, H.mouthY - 0.06, 0.02, 0.02, { from: 0.25, turn: s * -0.8, n: 8 })], thin);
    },
    hero() {
      pen.draw(ink(RED), fat, line(hx - rx * 0.95, H.eyeY, hx + rx * 0.95, H.eyeY, 4));
      dot(WHITE, hx - H.eyeX, H.eyeY, 0.012, mid); dot(WHITE, hx + H.eyeX, H.eyeY, 0.012, mid);
      for (const s of [-1, 1]) edge(RED, path([[hx + s * rx * 0.9, chin + 0.07], [hx + s * rx * 2.0, chin + 0.16], [hx + s * rx * 1.9, 0.99]], 4), mid);
      const y = chin + 0.17;
      edge(OCHRE, path([[hx + 0.02, y - 0.05], [hx - 0.03, y + 0.01], [hx + 0.01, y + 0.01], [hx - 0.02, y + 0.07]], 2), mid);
      sparkle(OCHRE, hx + rx * 1.6, top, 0.04);
    },
    wizard() {
      const tip = cone(BLUE, R(-0.06, 0.08), 0.26);
      edge(BLUE, line(hx - rx * 1.4, top + 0.05, hx + rx * 1.4, top + 0.045, 5), mid);
      sparkle(OCHRE, (hx + tip[0]) / 2, top - 0.1, 0.028); sparkle(OCHRE, hx + rx * 1.6, hy - 0.1, 0.035);
      edge(INK, zigzag(hx - rx * 0.8, chin - ry * 0.4, hx + rx * 0.8, chin - ry * 0.4, 5, ry * 0.95), mid);
      const wx = hx - rx * 1.7;
      edge(UMBER, line(wx, 0.95, wx + 0.03, hy, 3), mid); sparkle(OCHRE, wx + 0.035, hy - 0.04, 0.04);
    },
    gnome() {
      cone(RED, R(-0.03, 0.03), 0.28);
      edge(INK, zigzag(hx - rx * 0.9, chin - ry * 0.45, hx + rx * 0.9, chin - ry * 0.45, 5, ry * 0.9), mid);
      edge(UMBER, [...line(0.12, 0.93, 0.12, 0.8, 2), ...ellipse(0.12, 0.77, 0.05, 0.035, { from: 0.5, turn: 1, n: 10 })], mid);
      dot(RED, 0.1, 0.76, 0.006, thin); dot(RED, 0.14, 0.775, 0.006, thin);
    },
    detective() {
      fill(UMBER, hx, top - 0.01, rx * 0.9, 0.06, 4);
      edge(UMBER, ellipse(hx, top + 0.05, rx * 1.02, ry * 0.55, { from: 0.5, turn: 0.5, n: 16 }), mid);
      edge(UMBER, path([[hx - rx * 1.45, top + 0.07], [hx - rx * 0.9, top + 0.045], [hx + rx * 0.9, top + 0.045], [hx + rx * 1.45, top + 0.07]], 3), mid);
      const gx = hx + rx * 1.35; const gy = hy + ry * 0.75;
      edge(INK, ellipse(gx, gy, 0.07, 0.07, { from: R(0, 1), turn: 1.08, n: 16 }), mid);
      edge(UMBER, line(gx + 0.05, gy + 0.05, gx + 0.12, gy + 0.14, 2), fat);
      edge(SKY, ellipse(gx - 0.015, gy - 0.015, 0.03, 0.03, { from: 0.5, turn: 0.3, n: 6 }), thin);
    },
    plant() {
      for (let i = 0; i < 5; i++) {
        const a = -2.5 + i * 0.47 + R(-0.1, 0.1);
        const len = R(0.12, 0.2);
        const bx = hx + Math.cos(a) * rx * 0.6; const by = top + 0.03 + (Math.sin(a) + 1) * 0.02;
        const tx = bx + Math.cos(a) * len; const ty = by + Math.sin(a) * len;
        edge(GREEN, line(bx, by, tx, ty, 3), mid);
        edge(GREEN, ellipse((bx + tx) / 2 + 0.02, (by + ty) / 2, len * 0.3, len * 0.16, { turn: 1.1, n: 10, rot: a }), mid);
      }
      const py = chin + 0.1;
      fill(RED, hx, py + 0.07, rx * 0.9, 0.05, 3);
      edge(UMBER, path([[hx - rx * 1.25, py], [hx + rx * 1.25, py], [hx + rx * 0.95, 0.985], [hx - rx * 0.95, 0.985], [hx - rx * 1.25, py]], 3), mid);
    },
    old() {
      for (let i = 0; i < 3; i++) edge(UMBER, path([[hx - rx * 0.55, top + 0.05 + i * 0.028], [hx, top + 0.058 + i * 0.028], [hx + rx * 0.55, top + 0.05 + i * 0.028]], 3), thin);
      edge(INK, ellipse(hx - H.eyeX, H.eyeY + 0.01, 0.045, 0.03, { turn: 1.1, n: 12 }), thin);
      edge(INK, ellipse(hx + H.eyeX, H.eyeY + 0.01, 0.045, 0.03, { turn: 1.1, n: 12 }), thin);
      edge(INK, line(hx - H.eyeX + 0.045, H.eyeY + 0.01, hx + H.eyeX - 0.045, H.eyeY + 0.01, 2), thin);
      edge(INK, zigzag(hx - rx * 0.7, chin - ry * 0.3, hx + rx * 0.7, chin - ry * 0.3, 5, ry * 0.5), thin);
      const cx = hx + rx * 1.7;
      edge(UMBER, [...ellipse(cx - 0.035, hy + 0.2, 0.035, 0.035, { from: 0.5, turn: 0.5, n: 8 }), ...line(cx, hy + 0.2, cx, 0.97, 3)], mid);
    },
    baby() {
      edge(hairInk, ellipse(hx + 0.01, top - 0.03, 0.03, 0.035, { from: 0.25, turn: 1.4, n: 14 }), thin);
      fill(ROSE, hx, H.mouthY, 0.03, 0.025, 3, mid);
      edge(BLUE, ellipse(hx, H.mouthY, 0.05, 0.042, { turn: 1.1, n: 14 }), mid);
      edge(BLUE, ellipse(hx, H.mouthY + 0.06, 0.028, 0.028, { turn: 1.1, n: 10 }), thin);
      edge(SKY, [...ellipse(hx, chin + 0.07, rx * 0.8, 0.1, { from: 0, turn: 0.5, n: 14 }), [hx + rx * 0.8, chin + 0.07]], mid);
      edge(SKY, path([[hx - 0.03, hy + ry * 0.3 + 0.2], [hx - 0.01, hy + ry * 0.3 + 0.24]], 2), thin);
    },
    storm() {
      fill(INK, hx, 0.09, 0.3, 0.05, 4);
      for (const dx of [-0.2, 0, 0.2]) edge(INK, ellipse(hx + dx, 0.09, 0.12, 0.06, { from: 0.45, turn: 0.6, n: 10 }), mid);
      const bx = hx + rx * 1.5;
      edge(OCHRE, path([[bx, 0.14], [bx - 0.05, 0.3], [bx + 0.01, 0.3], [bx - 0.05, 0.46]], 2), mid);
      for (const s of [-1, 1]) edge(SKY, path([[hx + s * rx * 0.8, hy + 0.03], [hx + s * rx * 0.86, hy + 0.09]], 2), thin);
    },
    rage() {
      for (const s of [-1, 1]) for (let i = 0; i < 2; i++) edge(INK, ellipse(hx + s * (rx * 1.35 + i * 0.07), hy - 0.03 - i * 0.05, 0.03 + i * 0.012, 0.025 + i * 0.01, { from: R(0, 1), turn: 1.5, n: 12 }), thin);
      const vx = hx + rx * 0.6; const vy = top + 0.05;
      edge(RED, path([[vx - 0.035, vy - 0.01], [vx - 0.01, vy - 0.01], [vx - 0.01, vy - 0.035]], 2), mid);
      edge(RED, path([[vx + 0.035, vy + 0.01], [vx + 0.01, vy + 0.01], [vx + 0.01, vy + 0.035]], 2), mid);
      fill(RED, hx, hy + ry * 0.1, rx * 0.7, ry * 0.5, 4, thin);
    },
    love() {
      around(5, (x, y) => edge(pick([RED, ROSE]), heart(x, y, R(0.03, 0.055)), mid));
      edge(RED, heart(hx, top - 0.07, 0.045), mid);
    },
    robot() {
      edge(INK, line(hx, top, hx, top - 0.09, 2), mid);
      dot(RED, hx, top - 0.11, 0.02, mid);
      for (const s of [-1, 1]) { edge(INK, ellipse(hx + s * rx * 1.08, hy, 0.02, 0.035, { turn: 1.1, n: 10 }), mid); dot(INK, hx + s * rx * 0.8, top + 0.03, 0.006, thin); dot(INK, hx + s * rx * 0.8, chin - 0.03, 0.006, thin); }
      for (let i = -2; i <= 2; i++) edge(INK, line(hx + i * H.mw * 0.4, H.mouthY - 0.02, hx + i * H.mw * 0.4, H.mouthY + 0.02, 2), thin);
      edge(INK, path([[hx - H.mw, H.mouthY - 0.02], [hx + H.mw, H.mouthY - 0.02], [hx + H.mw, H.mouthY + 0.02], [hx - H.mw, H.mouthY + 0.02], [hx - H.mw, H.mouthY - 0.02]], 2), thin);
    },
    clown() {
      pen.draw(ink(RED), fat, ellipse(hx, H.noseY - 0.01, 0.025, 0.025, { turn: 2.4, n: 10 }));
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) edge(pick([RED, ROSE, OCHRE]), ellipse(hx + s * rx * 1.15, hy - ry * 0.5 + i * 0.07, 0.05, 0.04, { from: R(0, 1), turn: 1.7, n: 12 }), mid);
      const by = chin + 0.08;
      edge(BLUE, path([[hx, by], [hx - 0.1, by - 0.05], [hx - 0.1, by + 0.05], [hx, by], [hx + 0.1, by - 0.05], [hx + 0.1, by + 0.05], [hx, by]], 2), mid);
      cone(OCHRE, 0, 0.13);
      edge(RED, ellipse(hx, H.mouthY - 0.02, H.mw * 1.4, 0.07, { from: 0.02, turn: 0.46, n: 14 }), mid);
    },
    cowboy() {
      fill(UMBER, hx, top - 0.07, rx * 0.6, 0.06, 4);
      edge(UMBER, path([[hx - rx * 0.75, top + 0.02], [hx - rx * 0.6, top - 0.14], [hx, top - 0.1], [hx + rx * 0.6, top - 0.14], [hx + rx * 0.75, top + 0.02]], 3), mid);
      edge(UMBER, path([[hx - rx * 1.8, top - 0.02], [hx - rx * 0.9, top + 0.05], [hx + rx * 0.9, top + 0.05], [hx + rx * 1.8, top - 0.02]], 4), mid);
      fill(RED, hx, chin + 0.07, rx * 0.5, 0.05, 3, mid);
      edge(RED, path([[hx - rx * 0.6, chin + 0.02], [hx + rx * 0.6, chin + 0.02], [hx, chin + 0.15], [hx - rx * 0.6, chin + 0.02]], 3), mid);
      edge(OCHRE, star(hx + rx * 1.1, chin + 0.2, 0.04, 5), thin);
    },
    shock() {
      for (const s of [-1, 1]) for (let i = 0; i < 2; i++) edge(SKY, path([[hx + s * rx * (1.25 + i * 0.25), hy - 0.08 + i * 0.1], [hx + s * rx * (1.3 + i * 0.25) - 0.012, hy - 0.03 + i * 0.1], [hx + s * rx * (1.3 + i * 0.25) + 0.012, hy - 0.03 + i * 0.1], [hx + s * rx * (1.25 + i * 0.25), hy - 0.08 + i * 0.1]], 2), thin);
      const ex = hx + rx * 1.7;
      edge(RED, line(ex, top - 0.08, ex - 0.005, top + 0.04, 2), fat); dot(RED, ex - 0.008, top + 0.09, 0.012, mid);
      edge(RED, line(ex + 0.07, top - 0.05, ex + 0.06, top + 0.04, 2), mid); dot(RED, ex + 0.058, top + 0.08, 0.008, mid);
    },
    beach() {
      for (const s of [-1, 1]) { pen.draw(INK, fat, ellipse(hx + s * H.eyeX, H.eyeY, 0.035, 0.03, { turn: 2.3, n: 10 })); edge(INK, ellipse(hx + s * H.eyeX, H.eyeY, 0.06, 0.05, { turn: 1.1, n: 12 }), thin); }
      edge(INK, line(hx - H.eyeX + 0.06, H.eyeY, hx + H.eyeX - 0.06, H.eyeY, 2), thin);
      fill(RED, hx, H.noseY, 0.025, 0.02, 3, mid);
      fill(OCHRE, 0.5, 0.96, 0.5, 0.03, 2);
      edge(RED, path([[0.1, 0.93], [0.16, 0.72]], 3), thin);
      edge(RED, ellipse(0.16, 0.72, 0.11, 0.07, { from: 0.5, turn: 0.5, n: 12 }), mid);
    },
    party() {
      const tip = cone(pick([ROSE, SKY, GREEN]), R(-0.05, 0.05), 0.24);
      pen.draw(ink(OCHRE), fat, ellipse(tip[0], tip[1], 0.02, 0.02, { turn: 2, n: 9 }));
      for (let i = 1; i <= 2; i++) edge(OCHRE, line(hx - rx * (0.8 - i * 0.25), top + 0.04 - i * 0.075, hx + rx * (0.8 - i * 0.25), top + 0.04 - i * 0.075, 2), thin);
      around(12, (x, y) => edge(pick([RED, BLUE, OCHRE, GREEN, ROSE]), line(x, y, x + R(-0.025, 0.025), y + R(-0.025, 0.025), 2), mid));
    },
    knight() {
      edge(INK, ellipse(hx, hy - 0.01, rx * 1.12, ry * 1.12, { from: 0.5, turn: 0.5, n: 20 }), mid);
      edge(INK, line(hx - rx * 1.12, hy - 0.01, hx - rx * 1.05, chin + 0.03, 3), mid);
      edge(INK, line(hx + rx * 1.12, hy - 0.01, hx + rx * 1.05, chin + 0.03, 3), mid);
      edge(INK, line(hx - rx * 1.05, H.eyeY - 0.055, hx + rx * 1.05, H.eyeY - 0.055, 3), thin);
      edge(INK, line(hx, top - 0.02, hx, H.eyeY - 0.055, 2), thin);
      fill(SKY, hx, top + 0.05, rx * 0.7, 0.03, 2, mid);
      pen.draw(ink(RED), minimal ? thin : fat, path([[hx, top - 0.03], [hx + 0.05, top - 0.15], [hx + 0.16, top - 0.13], [hx + 0.2, top - 0.02]], 4));
      for (let i = 0; i < 3; i++) dot(INK, hx - rx * 0.6 + i * rx * 0.6, chin + 0.12, 0.006, thin);
    },
    ghost() {
      for (let i = 0; i < 3; i++) edge(SKY, path([[0.08 + i * 0.03, 0.75 - i * 0.2], [0.14 + i * 0.03, 0.7 - i * 0.2], [0.08 + i * 0.03, 0.65 - i * 0.2]], 3), thin);
      for (const s of [-1, 1]) edge(outline, path([[hx + s * rx * 1.15, hy + 0.05], [hx + s * rx * 1.7, hy - 0.03], [hx + s * rx * 1.6, hy + 0.08]], 3));
    },
    science() {
      for (const s of [-1, 1]) { edge(INK, ellipse(hx + s * H.eyeX, H.eyeY, 0.07, 0.065, { turn: 1.1, n: 14 }), mid); }
      edge(INK, line(hx - rx, H.eyeY, hx - H.eyeX - 0.07, H.eyeY, 2), mid); edge(INK, line(hx + H.eyeX + 0.07, H.eyeY, hx + rx, H.eyeY, 2), mid);
      const fx = hx + rx * 1.55; const fy = 0.8;
      fill(GREEN, fx, fy + 0.07, 0.055, 0.035, 3, mid);
      edge(INK, path([[fx - 0.02, fy - 0.1], [fx - 0.02, fy - 0.02], [fx - 0.08, fy + 0.11], [fx + 0.08, fy + 0.11], [fx + 0.02, fy - 0.02], [fx + 0.02, fy - 0.1]], 3), thin);
      for (let i = 0; i < 3; i++) edge(GREEN, ellipse(fx + R(-0.03, 0.03), fy - 0.14 - i * 0.05, 0.012 + i * 0.004, 0.012 + i * 0.004, { n: 8 }), thin);
    },
    sea() {
      for (let i = 0; i < 5; i++) { const x = R(0.06, 0.94); const y = R(0.08, 0.7); edge(SKY, ellipse(x, y, 0.02, 0.02, { n: 9 }), thin); }
      const fx = hx - rx * 1.75; const fy = hy - 0.05;
      edge(OCHRE, path([[fx - 0.06, fy], [fx, fy - 0.035], [fx + 0.05, fy], [fx + 0.085, fy - 0.03], [fx + 0.085, fy + 0.03], [fx + 0.05, fy], [fx, fy + 0.035], [fx - 0.06, fy]], 2), mid);
      for (let i = -2; i <= 2; i++) edge(ROSE, ellipse(hx + i * rx * 0.38, top + 0.005 - (2 - Math.abs(i)) * 0.012, 0.03, 0.035, { from: 0.5, turn: 0.5, n: 8 }), mid);
      edge(GREEN, path([[0.9, 0.99], [0.86, 0.85], [0.92, 0.75], [0.87, 0.62]], 3), mid);
    },
    sour() {
      const lx = hx + rx * 1.5; const ly = hy + ry * 0.7;
      fill(OCHRE, lx, ly, 0.07, 0.05, 4);
      edge(OCHRE, [...ellipse(lx, ly, 0.085, 0.06, { turn: 1.05, n: 16 })], mid);
      edge(GREEN, ellipse(lx + 0.09, ly - 0.05, 0.03, 0.015, { turn: 1.1, n: 8, rot: -0.6 }), thin);
      for (const s of [-1, 1]) for (let i = 0; i < 2; i++) edge(INK, line(hx + s * (0.03 + i * 0.012), H.mouthY - 0.02 + i * 0.03, hx + s * (0.06 + i * 0.012), H.mouthY - 0.03 + i * 0.05, 2), thin);
      edge(SKY, path([[hx - rx * 0.75, hy], [hx - rx * 0.8, hy + 0.06]], 2), thin);
    },
    laurel() {
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
        const a = -1.571 + s * (0.35 + i * 0.3);
        edge(GREEN, ellipse(hx + Math.cos(a) * rx * 1.08, hy + Math.sin(a) * ry * 1.05, 0.035, 0.016, { turn: 1.2, n: 9, rot: a + s * 0.9 }), mid);
      }
      edge(RED, path([[hx - rx * 1.4, chin + 0.2], [hx - rx * 0.2, chin + 0.08], [hx + rx * 1.5, chin + 0.26]], 4), fat);
      edge(OCHRE, ellipse(hx - rx * 0.9, chin + 0.14, 0.02, 0.02, { turn: 1.4, n: 8 }), mid);
    },
    haircut() {
      const sx = hx + rx * 1.6; const sy = top + 0.05;
      edge(INK, line(sx - 0.05, sy - 0.07, sx + 0.03, sy + 0.07, 3), thin);
      edge(INK, line(sx + 0.05, sy - 0.07, sx - 0.03, sy + 0.07, 3), thin);
      edge(INK, ellipse(sx + 0.04, sy + 0.095, 0.022, 0.026, { n: 9 }), thin);
      edge(INK, ellipse(sx - 0.04, sy + 0.095, 0.022, 0.026, { n: 9 }), thin);
      edge(SKY, path([[hx - H.eyeX - 0.01, H.eyeY + 0.04], [hx - H.eyeX - 0.02, H.eyeY + 0.1], [hx - H.eyeX, H.eyeY + 0.1], [hx - H.eyeX - 0.01, H.eyeY + 0.04]], 2), thin);
      for (let i = 0; i < 5; i++) edge(hairInk, line(R(0.1, 0.9), R(0.88, 0.97), R(0.1, 0.9), R(0.88, 0.97), 2), thin);
    },
    pharaoh() {
      for (const s of [-1, 1]) {
        edge(BLUE, path([[hx + s * rx * 0.2, top - 0.03], [hx + s * rx * 1.1, top + 0.03], [hx + s * rx * 1.5, chin + 0.08], [hx + s * rx * 0.75, chin + 0.08], [hx + s * rx * 1.0, hy]], 3), mid);
        for (let i = 0; i < 5; i++) edge(OCHRE, line(hx + s * rx * 1.05, hy - ry * 0.6 + i * ry * 0.38, hx + s * rx * (1.2 + i * 0.07), hy - ry * 0.6 + i * ry * 0.38, 2), mid);
      }
      edge(BLUE, line(hx - rx * 0.9, top + 0.04, hx + rx * 0.9, top + 0.04, 3), mid);
      edge(OCHRE, path([[hx, top + 0.03], [hx + 0.015, top - 0.04], [hx - 0.01, top - 0.06]], 2), mid);
      edge(INK, path([[hx - 0.02, chin - 0.01], [hx - 0.015, chin + 0.09], [hx + 0.015, chin + 0.09], [hx + 0.02, chin - 0.01]], 2), mid);
      for (const s of [-1, 1]) edge(INK, line(hx + s * H.eyeX, H.eyeY, hx + s * (H.eyeX + 0.07), H.eyeY - 0.005, 2), thin);
    },
    dino() {
      edge(GREEN, zigzag(hx - rx * 0.8, top + 0.03, hx + rx * 0.8, top + 0.03, 5, -0.08), mid);
      edge(WHITE, zigzag(hx - H.mw, H.mouthY - 0.02, hx + H.mw, H.mouthY - 0.02, 5, 0.03), thin);
      edge(INK, zigzag(hx - H.mw, H.mouthY - 0.02, hx + H.mw, H.mouthY - 0.02, 5, 0.03), thin);
      edge(GREEN, path([[hx + rx * 1.3, 0.98], [hx + rx * 1.9, 0.86], [hx + rx * 2.1, 0.7]], 4), fat);
      for (const s of [-1, 1]) edge(GREEN, path([[hx + s * rx * 0.7, chin + 0.12], [hx + s * rx * 0.4, chin + 0.16], [hx + s * rx * 0.45, chin + 0.2]], 2), mid);
    },
    fairy() {
      for (const s of [-1, 1]) {
        edge(SKY, ellipse(hx + s * rx * 1.75, hy - 0.02, rx * 0.6, ry * 0.75, { turn: 1.08, n: 16, rot: s * 0.5 }), mid);
        edge(ROSE, ellipse(hx + s * rx * 1.6, hy + ry * 0.9, rx * 0.4, ry * 0.4, { turn: 1.08, n: 12, rot: s * -0.4 }), thin);
      }
      const wx = hx + rx * 1.3; const wy = chin + 0.18;
      edge(UMBER, line(wx, wy, wx + 0.1, wy - 0.22, 3), thin);
      edge(OCHRE, star(wx + 0.105, wy - 0.25, 0.045, 5), mid);
      for (let i = -1; i <= 1; i++) edge(pick([ROSE, OCHRE]), ellipse(hx + i * rx * 0.5, top + 0.02 - (1 - Math.abs(i)) * 0.015, 0.025, 0.025, { turn: 1.3, n: 9 }), mid);
    },
    ninja() {
      pen.draw(INK, fat, scribble(hx, hy - ry * 0.62, rx * 0.78, ry * 0.3, 4));
      pen.draw(INK, fat, scribble(hx, hy + ry * 0.5, rx * 0.8, ry * 0.42, 5));
      edge(RED, line(hx - rx, H.eyeY - 0.075, hx + rx, H.eyeY - 0.075, 3), mid);
      edge(RED, path([[hx + rx, H.eyeY - 0.075], [hx + rx * 1.6, H.eyeY - 0.12], [hx + rx * 1.5, H.eyeY - 0.02]], 3), mid);
      edge(INK, star(0.14, 0.2, 0.05, 4), thin);
    },
    snowman() {
      edge(OCHRE, path([[hx, H.noseY - 0.03], [hx + rx * 0.9, H.noseY], [hx, H.noseY + 0.02], [hx, H.noseY - 0.03]], 3), mid);
      for (let i = -2; i <= 2; i++) dot(INK, hx + i * H.mw * 0.45, H.mouthY - Math.abs(i) * 0.014, 0.008, mid);
      brimHat(INK, 0.6, 0.13, 0.95);
      edge(outline, ellipse(hx, chin + ry * 1.0, rx * 1.5, ry * 1.05, { from: 0.55, turn: 0.9, n: 22 }));
      for (const s of [-1, 1]) edge(UMBER, path([[hx + s * rx * 1.3, chin + 0.1], [hx + s * rx * 2.1, chin - 0.03], [hx + s * rx * 2.0, chin - 0.1]], 3), thin);
      edge(RED, line(hx - rx * 0.8, chin + 0.005, hx + rx * 0.8, chin + 0.01, 3), fat);
    },
    lumber() {
      fill(RED, hx, top + 0.0, rx * 0.9, 0.06, 4);
      edge(RED, ellipse(hx, top + 0.06, rx * 1.02, ry * 0.5, { from: 0.5, turn: 0.5, n: 16 }), mid);
      beard(hairInk, 0.75);
      for (let i = -2; i <= 2; i++) edge(RED, line(hx + i * rx * 0.5, chin + 0.09, hx + i * rx * 0.55, 0.98, 2), mid);
      edge(INK, line(hx - rx * 1.4, chin + 0.15, hx + rx * 1.4, chin + 0.15, 3), thin);
      const ax = hx - rx * 1.7;
      edge(UMBER, line(ax, 0.96, ax + 0.02, hy - 0.05, 3), mid);
      edge(INK, path([[ax + 0.02, hy - 0.05], [ax + 0.1, hy - 0.08], [ax + 0.11, hy + 0.03], [ax + 0.02, hy]], 2), mid);
    },
    artist() {
      pen.draw(INK, fat, scribble(hx - rx * 0.15, top + 0.0, rx * 0.95, 0.055, 4, 0.03));
      edge(INK, ellipse(hx - rx * 0.15, top, rx * 1.1, 0.07, { turn: 1.08, n: 16, rot: -0.15 }), mid);
      edge(INK, line(hx - rx * 0.1, top - 0.065, hx - rx * 0.05, top - 0.1, 2), thin);
      const px = hx + rx * 1.35; const py = chin + 0.12;
      edge(UMBER, ellipse(px, py, 0.1, 0.07, { from: 0.1, turn: 1.0, n: 16, rot: 0.3 }), mid);
      [RED, BLUE, OCHRE, GREEN].forEach((c, i) => dot(c, px - 0.05 + i * 0.035, py - 0.02 + (i % 2) * 0.03, 0.012, mid));
      edge(UMBER, line(hx - rx * 1.5, chin + 0.2, hx - rx * 1.2, chin - 0.05, 2), thin);
      dot(RED, hx - rx * 1.18, chin - 0.07, 0.01, mid);
    },
    bee() {
      for (const s of [-1, 1]) { edge(INK, path([[hx + s * rx * 0.3, top + 0.02], [hx + s * rx * 0.5, top - 0.1], [hx + s * rx * 0.8, top - 0.13]], 3), thin); dot(INK, hx + s * rx * 0.85, top - 0.135, 0.014, mid); }
      for (let i = 0; i < 3; i++) { edge(i % 2 ? INK : OCHRE, line(hx - rx * (1.2 + i * 0.1), chin + 0.1 + i * 0.045, hx + rx * (1.2 + i * 0.1), chin + 0.1 + i * 0.045, 3), fat); }
      for (const s of [-1, 1]) edge(SKY, ellipse(hx + s * rx * 1.8, chin + 0.02, rx * 0.55, 0.07, { turn: 1.08, n: 14, rot: s * -0.5 }), thin);
      edge(INK, path([[0.06, 0.2], [0.12, 0.16], [0.18, 0.2], [0.24, 0.16]], 2), thin);
    },
    think() {
      const q = (x, y, k) => { edge(INK, [...ellipse(x, y, 0.03 * k, 0.03 * k, { from: 0.5, turn: 0.75, n: 10 }), [x, y + 0.055 * k]], k > 1 ? mid : thin); dot(INK, x, y + 0.085 * k, 0.006 * k, mid); };
      q(hx + rx * 1.55, top, 1.3); q(hx - rx * 1.6, top + 0.06, 1); q(hx + rx * 1.2, top - 0.12, 0.8);
      edge(SKY, path([[hx + rx * 0.8, hy - 0.06], [hx + rx * 0.86, hy], [hx + rx * 0.76, hy], [hx + rx * 0.8, hy - 0.06]], 2), thin);
      const bx = 0.14; const by = 0.86;
      edge(INK, line(bx - 0.03, by, bx + 0.03, by, 2), thin); edge(INK, line(bx, by - 0.03, bx, by + 0.03, 2), thin);
      edge(INK, line(bx + 0.07, by - 0.012, bx + 0.12, by - 0.012, 2), thin); edge(INK, line(bx + 0.07, by + 0.012, bx + 0.12, by + 0.012, 2), thin);
    },
    scarecrow() {
      fill(OCHRE, hx, top - 0.06, rx * 0.55, 0.06, 4);
      edge(OCHRE, path([[hx - rx * 0.75, top + 0.03], [hx - rx * 0.35, top - 0.15], [hx + rx * 0.4, top - 0.14], [hx + rx * 0.75, top + 0.03]], 3), mid);
      edge(OCHRE, zigzag(hx - rx * 1.7, top + 0.04, hx + rx * 1.7, top + 0.04, 9, 0.025), mid);
      for (let i = -3; i <= 3; i++) edge(INK, line(hx + i * H.mw * 0.3, H.mouthY - 0.02, hx + i * H.mw * 0.3, H.mouthY + 0.02, 2), thin);
      for (let i = -2; i <= 2; i++) edge(OCHRE, line(hx + i * 0.03, chin + 0.03, hx + i * 0.05, chin + 0.1, 2), thin);
      edge(UMBER, path([[hx - rx * 0.6, hy + ry * 0.1], [hx - rx * 0.25, hy + ry * 0.1], [hx - rx * 0.25, hy + ry * 0.32], [hx - rx * 0.6, hy + ry * 0.32], [hx - rx * 0.6, hy + ry * 0.1]], 2), thin);
    },
  };
}

/**
 * A bot's pick from the exhibition. `pieces` is [{ k, stats }] (paintingStats
 * for each), `own` the bot's own piece key. Effort and colour impress them, a
 * blank canvas rarely does, and there is a good dose of whim.
 */
export function botVote({ pieces, own, random }) {
  let best = null;
  let bestScore = -Infinity;
  for (const piece of pieces) {
    if (piece.k === own) continue;
    const s = piece.stats;
    const taste = s.blank ? -1.5 : Math.min(1, s.strokes / 30) + Math.min(1, s.colours / 5) * 0.8 + Math.min(1, s.coverage * 1.6) * 0.6;
    const score = taste + random() * 1.6;
    if (score > bestScore) { bestScore = score; best = piece.k; }
  }
  return best;
}
