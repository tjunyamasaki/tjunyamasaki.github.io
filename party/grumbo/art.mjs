// All the artwork: Grumbo, his pantry cave, the hoard, the thieves, the icons.
// Every function returns { w, h, svg } (a viewBox size and its inner markup),
// built from hand-cut paper shapes in paper.mjs. Nothing is loaded.

import { INK, seeded, spline, oval, cut, sheet, blob, strip } from './paper.mjs';

const mirror = (points, axis) => points.map(([x, y]) => [axis * 2 - x, y]);
const tri = (a, b, c, fill, opts, seed = 1) => sheet(cut([a, b, c], seed, 0.5), fill, opts);

// ───────────────────────────── Grumbo ─────────────────────────────

const FUR = INK.teal; const FUR_D = INK.tealDeep; const FUR_P = INK.tealPale;

/** His head, 220 x 200. mode: 'sleep' or 'awake'. */
export function grumboHead(mode = 'sleep') {
  const awake = mode === 'awake';
  const drop = awake ? 14 : 0; // the jaw falls open when he roars
  const skullKeys = [[58, 22], [100, 13], [142, 22], [174, 58], [189, 104 + drop * 0.4], [170, 147 + drop], [100, 161 + drop], [30, 147 + drop], [11, 104 + drop * 0.4], [26, 58]];
  let s = '';
  s += sheet(cut(spline(skullKeys, 3), 3, 1), FUR, { tex: true, edge: 0.14 });
  // forehead fur
  for (const [x, y, k] of [[84, 30, 1], [100, 26, 2], [116, 30, 3]]) s += tri([x - 6, y], [x, y + 9], [x + 6, y], FUR_D, { o: 0.55 }, k);
  // cheeks
  s += blob(34, 114 + drop * 0.5, 13, 9, INK.rose, { o: 0.45 }, 4);
  s += blob(166, 114 + drop * 0.5, 13, 9, INK.rose, { o: 0.45 }, 5);

  if (!awake) {
    // heavy lids, shut eyes
    s += blob(62, 68, 23, 16, FUR_D, { s: 0.22, dy: 1.6 }, 6, 12);
    s += blob(138, 68, 23, 16, FUR_D, { s: 0.22, dy: 1.6 }, 7, 12);
    s += `<g class="g-shut-l">${sheet(strip([[46, 73], [54, 79], [62, 81], [70, 79], [78, 73]], [2.6, 4, 4.4, 4, 2.6], 8, 0.3), INK.ink)}</g>`;
    s += `<g class="g-shut-r">${sheet(strip([[122, 73], [130, 79], [138, 81], [146, 79], [154, 73]], [2.6, 4, 4.4, 4, 2.6], 9, 0.3), INK.ink)}</g>`;
    // grumpy brows
    s += `<g class="g-brow-l">${sheet(strip([[36, 49], [58, 51], [84, 59]], [7, 11, 7], 12, 0.9), INK.ink, { s: 0.25, dy: 1.5 })}</g>`;
    s += `<g class="g-brow-r">${sheet(strip([[164, 49], [142, 51], [116, 59]], [7, 11, 7], 13, 0.9), INK.ink, { s: 0.25, dy: 1.5 })}</g>`;
  } else {
    s += blob(62, 70, 21, 22, '#fbf0cf', { s: 0.28, dy: 1.6 }, 6, 14);
    s += blob(138, 70, 21, 22, '#fbf0cf', { s: 0.28, dy: 1.6 }, 7, 14);
    s += `<g class="g-glare"><circle cx="68" cy="74" r="6.5" fill="${INK.ink}"/><circle cx="132" cy="74" r="6.5" fill="${INK.ink}"/><circle cx="66" cy="71.5" r="1.8" fill="#fff"/><circle cx="130" cy="71.5" r="1.8" fill="#fff"/></g>`;
    s += sheet(strip([[30, 40], [58, 50], [92, 68]], [9, 14, 9], 12, 0.9), INK.ink, { s: 0.3, dy: 1.8 });
    s += sheet(strip([[170, 40], [142, 50], [108, 68]], [9, 14, 9], 13, 0.9), INK.ink, { s: 0.3, dy: 1.8 });
  }

  // muzzle
  s += blob(100, 122 + drop * 0.6, 66, 38 + drop * 0.6, FUR_P, { s: 0.2, tex: true }, 14, 16);
  if (!awake) {
    s += sheet(strip([[72, 142], [86, 136], [100, 134], [114, 136], [128, 142]], [2.4, 3.4, 3.6, 3.4, 2.4], 15, 0.3), INK.ink);
    s += tri([69, 141], [76, 124], [83, 139], INK.cream, { s: 0.3, dy: 1.2 }, 16);
    s += tri([117, 139], [124, 124], [131, 141], INK.cream, { s: 0.3, dy: 1.2 }, 17);
  } else {
    s += sheet(cut(spline([[52, 124], [100, 114], [148, 124], [156, 156], [100, 172], [44, 156]], 3), 18, 0.8), '#3b0f26', { s: 0.2 });
    s += blob(100, 160, 30, 11, INK.jam, {}, 19, 10);
    s += blob(96, 158, 12, 4, INK.blush, { o: 0.6 }, 20, 8);
    // upper teeth
    const teeth = [];
    for (let i = 0; i <= 6; i++) { teeth.push([58 + i * 14, 119 - Math.abs(i - 3) * 0.6]); if (i < 6) teeth.push([65 + i * 14, 131 - Math.abs(i - 2.5) * 0.8]); }
    s += sheet(cut([...teeth, [144, 115], [56, 115]], 21, 0.5), INK.cream, { s: 0.25, dy: 1.4 });
    s += tri([58, 162], [68, 134], [80, 164], INK.cream, { s: 0.3, dy: 1.2 }, 16);
    s += tri([120, 164], [132, 134], [142, 162], INK.cream, { s: 0.3, dy: 1.2 }, 17);
  }
  // moustache: droops when asleep, bristles when furious
  const tash = awake
    ? [[98, 110], [70, 100], [30, 84], [16, 92], [34, 108], [62, 120], [96, 122]]
    : [[98, 108], [70, 105], [40, 116], [24, 136], [36, 140], [60, 126], [96, 120]];
  s += `<g class="g-tash-l">${sheet(cut(spline(tash, 2), 22, 0.7), INK.cream, { s: 0.28, dy: 1.8, tex: true })}</g>`;
  s += `<g class="g-tash-r">${sheet(cut(spline(mirror(tash, 100), 2), 23, 0.7), INK.cream, { s: 0.28, dy: 1.8, tex: true })}</g>`;
  // nose
  s += blob(100, 95, 26, 20, INK.plum, { s: 0.32, dy: 2 }, 24, 14);
  s += blob(91, 88, 8, 4.5, INK.rose, { o: 0.75 }, 25, 8, -0.4);
  s += `<ellipse cx="91" cy="103" rx="3.4" ry="2.2" fill="${INK.plumBlack}"/><ellipse cx="109" cy="103" rx="3.4" ry="2.2" fill="${INK.plumBlack}"/>`;
  return { w: 220, h: 200, svg: `<g transform="translate(10 12)">${s}</g>` };
}

/**
 * Head, ears and nightcap as one still picture, for the pages between rounds
 * and the last page of the book. Same placements as the live scene.
 */
export function grumboPortrait(mode = 'sleep') {
  const awake = mode === 'awake';
  const head = grumboHead(mode);
  const ear = grumboEar();
  const cap = grumboCap();
  const k = 220 / (awake ? 234 : 184);
  const at = awake ? { earL: 4, earR: 172, earY: 2, earW: 58, capX: 62, capY: -58, capW: 150 } : { earL: 4, earR: 134, earY: -4, earW: 46, capX: 48, capY: -50, capW: 122 };
  const nest = (a, x, y, w) => `<svg x="${(x * k).toFixed(1)}" y="${(y * k).toFixed(1)}" width="${(w * k).toFixed(1)}" height="${(w * k * a.h / a.w).toFixed(1)}" viewBox="0 0 ${a.w} ${a.h}" overflow="visible">${a.svg}</svg>`;
  let s = nest(ear, at.earL, at.earY, at.earW);
  s += `<g transform="translate(${((at.earR * 2 + at.earW) * k).toFixed(1)} 0) scale(-1 1)">${nest(ear, at.earR, at.earY, at.earW)}</g>`;
  s += head.svg;
  s += nest(cap, at.capX, at.capY, at.capW);
  const top = Math.ceil(-at.capY * k) + 4;
  return { w: head.w, h: head.h + top, svg: `<g transform="translate(0 ${top})">${s}</g>` };
}

/**
 * The eye that cracks open when he is nearly awake: three small sheets (white,
 * iris, lid) so the iris can dart about without repainting his face. 48 x 30,
 * drawn in the head's own coordinates around (138, 75).
 */
export function grumboEye() {
  const shift = (inner) => `<g transform="translate(-114 -60)">${inner}</g>`;
  return {
    w: 48, h: 30,
    white: shift(sheet(cut(spline([[119, 76], [128, 68], [138, 65.5], [148, 68], [157, 76], [148, 82], [138, 84], [128, 82]], 2), 10, 0.3), '#f6e39a', { s: 0.3, dy: 1.2 })),
    iris: shift(`<ellipse cx="138" cy="75" rx="5.4" ry="7.6" fill="${INK.ink}"/><circle cx="136.3" cy="72" r="1.5" fill="#fff8e0"/>`),
    lid: shift(sheet(cut([[116, 59], [160, 59], [159, 70], [150, 67.5], [138, 66], [126, 67.5], [117, 70]], 11, 0.3), FUR_D)),
  };
}

/** One ear, 60 x 62. Flip with CSS for the other side. */
export function grumboEar() {
  let s = sheet(cut(spline([[10, 56], [4, 14], [22, 3], [50, 28], [44, 58]], 3), 31, 0.8), FUR, { tex: true });
  s += sheet(cut(spline([[17, 50], [13, 20], [23, 13], [40, 32], [37, 52]], 2), 32, 0.6), INK.rose, { s: 0.2, dx: 0.8, dy: 1.2 });
  return { w: 60, h: 62, svg: s };
}

/** The striped nightcap, 160 x 120, hinged at its band. */
export function grumboCap() {
  const cone = cut(spline([[12, 98], [22, 58], [56, 24], [94, 16], [128, 34], [146, 66], [134, 76], [116, 54], [94, 48], [84, 60], [104, 92]], 3), 41, 0.9);
  let s = `<clipPath id="cap-clip"><path d="${cone}"/></clipPath>`;
  s += sheet(cone, INK.ochre, { tex: true, edge: 0.16 });
  let stripes = '';
  for (let i = 0; i < 9; i++) {
    const x = -10 + i * 22;
    stripes += sheet(cut([[x, 110], [x + 34, -6], [x + 44, -6], [x + 10, 110]], 42 + i, 0.8), INK.cream, { o: 0.92 });
  }
  s += `<g clip-path="url(#cap-clip)">${stripes}</g>`;
  // ruffled band
  const band = [];
  for (let i = 0; i <= 8; i++) band.push([6 + i * 13, 96 - i * 0.9 - (i % 2 ? 5 : 0)]);
  for (let i = 8; i >= 0; i--) band.push([6 + i * 13, 110 - i * 0.9 + (i % 2 ? 3 : 0)]);
  s += sheet(cut(band, 52, 0.7), INK.cream, { s: 0.3, dy: 2, tex: true });
  // pompom
  const pom = [];
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; const r = i % 2 ? 15 : 10.5; pom.push([141 + Math.cos(a) * r, 78 + Math.sin(a) * r]); }
  s += `<g class="g-pom">${sheet(cut(pom, 53, 0.8), INK.cream, { s: 0.3, dy: 2 })}</g>`;
  return { w: 160, h: 120, svg: s };
}

/** The sleeping heap under its patchwork quilt, 310 x 210. */
export function grumboBody() {
  const hill = cut(spline([[14, 206], [12, 140], [44, 68], [112, 22], [198, 16], [264, 58], [296, 132], [294, 206]], 4), 61, 1.2);
  let s = sheet(hill, FUR, { tex: true, edge: 0.12 });
  // tufts along his back
  for (const [x, y, k] of [[40, 86, 1], [58, 62, 2], [80, 44, 3]]) s += tri([x - 9, y + 4], [x - 4, y - 12], [x + 7, y - 2], FUR, {}, 60 + k);
  for (const [x, y, k] of [[60, 120, 4], [84, 96, 5], [48, 150, 6]]) s += tri([x - 7, y], [x, y + 10], [x + 7, y], FUR_D, { o: 0.5 }, 60 + k);
  // quilt
  const quilt = cut(spline([[118, 20], [200, 12], [268, 54], [300, 130], [300, 206], [262, 208], [236, 180], [206, 196], [172, 172], [140, 186], [112, 150], [100, 86]], 3), 71, 1.1);
  s += `<clipPath id="quilt-clip"><path d="${quilt}"/></clipPath>`;
  s += sheet(quilt, INK.plum, { s: 0.3, dx: -1.5, dy: 2.5 });
  const patch = [INK.rose, INK.ochre, INK.mauve, INK.cream, INK.jam, FUR_P, INK.plum, INK.ochreDeep];
  const rnd = seeded(77);
  let patches = '';
  for (let row = -1; row < 8; row++) {
    for (let col = -1; col < 9; col++) {
      const x = 80 + col * 31 + row * 7; const y = -6 + row * 30 - col * 6;
      const fill = patch[Math.floor(rnd() * patch.length)];
      patches += sheet(cut([[x + 1.5, y + 1.5], [x + 28, y - 4], [x + 33, y + 24], [x + 6, y + 29]], row * 9 + col + 80, 1.1), fill, { tex: fill === INK.cream || fill === INK.ochre });
      if (rnd() < 0.4) patches += `<circle cx="${x + 17}" cy="${y + 12}" r="${2 + rnd() * 2}" fill="${rnd() < 0.5 ? INK.cream : INK.plumBlack}" opacity=".7"/>`;
    }
  }
  s += `<g clip-path="url(#quilt-clip)">${patches}<path d="${quilt}" fill="url(#gz)"/></g>`;
  // hem stitches
  s += `<path d="${cut(spline([[122, 30], [200, 22], [262, 62], [290, 132], [290, 198]], 3, false), 72, 0.5, false)}" fill="none" stroke="${INK.cream}" stroke-width="1.6" stroke-dasharray="5 5" stroke-linecap="round" opacity=".75"/>`;
  return { w: 310, h: 210, svg: s };
}

/** Tail with a tuft, 130 x 96. Hinged at the top right. */
export function grumboTail() {
  let s = sheet(strip(spline([[118, 12], [112, 48], [86, 72], [50, 76], [22, 60]], 3, false), [24, 25, 25, 25, 24, 23, 22, 21, 20, 19, 17, 15, 13], 91, 0.8), FUR, { tex: true, edge: 0.12 });
  const tuft = [];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; const r = i % 2 ? 17 : 10; tuft.push([20 + Math.cos(a) * r, 56 + Math.sin(a) * r * 0.9]); }
  s += sheet(cut(tuft, 92, 0.8), FUR_D, { s: 0.25 });
  return { w: 130, h: 96, svg: s };
}

/** A paw with three claws, 78 x 46. */
export function grumboPaw() {
  let s = '';
  for (const [x, k] of [[12, 1], [26, 2], [40, 3]]) s += tri([x - 5, 30], [x - 1, 43], [x + 6, 31], INK.cream, { s: 0.3, dy: 1 }, 100 + k);
  s += sheet(cut(spline([[6, 30], [8, 12], [34, 4], [66, 8], [76, 26], [60, 36], [20, 38]], 3), 104, 0.7), FUR, { s: 0.3, tex: true });
  s += `<path d="M20 34 q2 -8 0 -13 M34 35 q2 -8 0 -14" stroke="${FUR_D}" stroke-width="1.8" fill="none" stroke-linecap="round" opacity=".7"/>`;
  return { w: 78, h: 46, svg: s };
}

/** A fuzzy bedroom slipper on the end of a foot, 84 x 60. */
export function grumboSlipper() {
  let s = sheet(cut(spline([[10, 30], [16, 10], [40, 4], [50, 20], [44, 44], [16, 46]], 3), 111, 0.7), FUR, { tex: true });
  s += sheet(cut(spline([[22, 40], [26, 16], [50, 6], [74, 20], [78, 44], [60, 54], [30, 54]], 3), 112, 0.8), INK.jam, { s: 0.3, tex: true, edge: 0.14 });
  s += sheet(cut([[24, 50], [78, 48], [79, 55], [26, 57]], 113, 0.6), INK.jamDeep);
  const pom = [];
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; const r = i % 2 ? 11 : 7.5; pom.push([52 + Math.cos(a) * r, 22 + Math.sin(a) * r]); }
  s += sheet(cut(pom, 114, 0.6), INK.ochre, { s: 0.3 });
  return { w: 84, h: 60, svg: s };
}

/** Upright and furious in his dressing gown, 280 x 320. Hinged along the bottom. */
export function grumboTorso() {
  const body = cut(spline([[30, 322], [14, 236], [40, 128], [88, 62], [140, 48], [192, 62], [240, 128], [266, 236], [250, 322]], 4), 121, 1.2);
  let s = sheet(body, FUR, { tex: true });
  s += blob(140, 150, 52, 70, FUR_P, { tex: true }, 122, 16);
  for (const [y, k] of [[118, 1], [140, 2], [162, 3]]) s += tri([128, y], [140, y + 11], [152, y], FUR_D, { o: 0.45 }, 122 + k);
  // dressing gown: two overlapping front panels
  const left = cut(spline([[30, 322], [14, 236], [40, 128], [84, 66], [112, 60], [150, 224], [156, 322]], 3), 126, 1.1);
  const right = cut(spline([[250, 322], [266, 236], [240, 128], [196, 66], [168, 60], [128, 232], [122, 322]], 3), 127, 1.1);
  s += `<clipPath id="gown-r"><path d="${right}"/></clipPath><clipPath id="gown-l"><path d="${left}"/></clipPath>`;
  const dots = (seed) => { const rnd = seeded(seed); let d = ''; for (let i = 0; i < 46; i++) d += `<circle cx="${(rnd() * 280).toFixed(1)}" cy="${(60 + rnd() * 262).toFixed(1)}" r="${(2.2 + rnd() * 1.6).toFixed(1)}" fill="${INK.ochre}" opacity=".8"/>`; return d; };
  s += sheet(right, INK.plum, { s: 0.3, dx: -2, dy: 2, tex: true });
  s += `<g clip-path="url(#gown-r)">${dots(5)}</g>`;
  s += sheet(strip(spline([[170, 58], [150, 130], [128, 232], [122, 322]], 3, false), 11, 128, 0.7), INK.ochre, { s: 0.22, dx: -1.5 });
  s += sheet(left, INK.plum, { s: 0.34, dx: 2, dy: 2, tex: true });
  s += `<g clip-path="url(#gown-l)">${dots(9)}</g>`;
  s += sheet(strip(spline([[110, 58], [130, 130], [150, 224], [156, 322]], 3, false), 11, 129, 0.7), INK.ochre, { s: 0.22, dx: 1.5 });
  // rope belt with a tassel
  s += sheet(strip(spline([[18, 246], [80, 262], [140, 266], [200, 262], [262, 246]], 3, false), 13, 130, 0.8), INK.ochre, { s: 0.3 });
  s += sheet(cut(spline([[134, 262], [150, 262], [158, 300], [146, 312], [130, 300]], 2), 131, 0.7), INK.ochreDeep, { s: 0.3 });
  s += blob(142, 266, 10, 9, INK.cream, { s: 0.3 }, 132, 9);
  return { w: 280, h: 322, svg: s };
}

/** A raised arm in a gown sleeve, 110 x 200, hinged at the bottom (the shoulder). */
export function grumboArm() {
  let s = '';
  for (const [x, y, k, rot] of [[22, 18, 1, -18], [44, 6, 2, 0], [66, 10, 3, 14], [84, 26, 4, 30]]) {
    s += `<g transform="rotate(${rot} ${x} ${y + 16})">${tri([x - 7, y + 18], [x, y - 6], [x + 7, y + 18], INK.cream, { s: 0.3, dy: 1 }, 140 + k)}</g>`;
  }
  s += sheet(cut(spline([[18, 70], [14, 36], [34, 20], [66, 18], [90, 34], [92, 70], [56, 84]], 3), 145, 0.9), FUR, { s: 0.3, tex: true });
  s += blob(54, 54, 17, 13, FUR_P, { o: 0.75 }, 146, 10);
  s += sheet(cut(spline([[20, 74], [56, 62], [92, 74], [96, 150], [84, 200], [34, 200], [16, 150]], 3), 147, 1), INK.plum, { s: 0.32, tex: true });
  s += sheet(strip(spline([[16, 80], [56, 68], [96, 80]], 3, false), 15, 148, 0.8), INK.ochre, { s: 0.28 });
  return { w: 110, h: 200, svg: s };
}

/** The paper starburst that springs up behind him, 400 x 400. */
export function burst() {
  const ring = (n, r1, r2, seed, cx = 200, cy = 200) => {
    const rnd = seeded(seed); const pts = [];
    for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2; const r = (i % 2 ? r1 : r2) * (0.9 + rnd() * 0.2); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
    return cut(pts, seed, 1.5);
  };
  let s = sheet(ring(13, 118, 196, 151), INK.jam, { tex: true });
  s += sheet(ring(13, 104, 170, 152), INK.ochre, { s: 0.3, tex: true });
  s += sheet(ring(11, 92, 140, 153), INK.cream, { s: 0.3, tex: true });
  return { w: 400, h: 400, svg: s };
}

/** A jagged speech balloon, stretched behind the roar. 300 x 110. */
export function roarBalloon() {
  const rnd = seeded(161); const pts = [];
  const n = 22;
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2; const spike = i % 2 ? 1 : 0.84 + rnd() * 0.05;
    pts.push([150 + Math.cos(a) * 146 * spike, 52 + Math.sin(a) * 46 * spike]);
  }
  let s = sheet(cut(pts, 162, 1.2), INK.cream, { s: 0.4, dy: 3, tex: true });
  s += tri([128, 14], [150, -10], [166, 12], INK.cream, {}, 163);
  return { w: 300, h: 104, svg: s };
}

// ───────────────────────────── treats and the hoard ─────────────────────────────

function tartMarkup(x, y, r, seed, shadow = 0.3) {
  const rim = [];
  for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; const rr = i % 2 ? r : r * 0.86; rim.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.92]); }
  let s = sheet(cut(rim, seed, r * 0.04), '#eac27c', { s: shadow, dx: r * 0.06, dy: r * 0.16 });
  s += blob(x, y, r * 0.62, r * 0.57, INK.jam, {}, seed + 1, 10);
  s += blob(x - r * 0.2, y - r * 0.2, r * 0.2, r * 0.1, '#f3a6a0', { o: 0.8 }, seed + 2, 7, -0.5);
  return s;
}
function cookieMarkup(x, y, r, seed, shadow = 0.3) {
  let s = blob(x, y, r, r * 0.92, '#c98c44', { s: shadow, dx: r * 0.06, dy: r * 0.16, jit: r * 0.06 }, seed, 11);
  const rnd = seeded(seed);
  for (let i = 0; i < 5; i++) { const a = rnd() * 6.28; const d = rnd() * r * 0.6; s += blob(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, r * 0.15, r * 0.13, INK.plum, {}, seed + i, 6); }
  return s;
}
function bunMarkup(x, y, r, seed, shadow = 0.3) {
  let s = blob(x, y, r, r * 0.9, '#e7b98e', { s: shadow, dx: r * 0.06, dy: r * 0.16 }, seed, 11);
  const icing = [];
  for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; const rr = r * (i % 2 ? 0.78 : 0.6); icing.push([x + Math.cos(a) * rr, y - r * 0.06 + Math.sin(a) * rr * 0.85]); }
  s += sheet(cut(icing, seed + 1, r * 0.04), '#f2c3c4');
  s += blob(x, y - r * 0.12, r * 0.24, r * 0.22, INK.jam, {}, seed + 2, 7);
  return s;
}
const TREATS = [tartMarkup, cookieMarkup, bunMarkup];

/** One loose treat, 30 x 30. kind 0 tart, 1 cookie, 2 iced bun. */
export function treat(kind = 0) {
  return { w: 30, h: 30, svg: TREATS[kind % 3](15, 14, 12, 200 + kind, 0.35) };
}

/** The heap he sleeps on, 360 x 170. */
export function hoard() {
  const top = (x) => 168 - 126 * Math.sin(Math.PI * Math.max(0, Math.min(1, (x - 4) / 352))) ** 0.75;
  const mound = cut(spline([[4, 170], [22, 112], [72, 62], [130, 44], [230, 44], [288, 62], [338, 112], [356, 170]], 4), 211, 1.4);
  let s = sheet(mound, INK.ochreDeep, { tex: true });
  s += sheet(cut(spline([[30, 170], [50, 120], [100, 84], [180, 70], [260, 84], [310, 120], [330, 170]], 3), 212, 1.2), '#9c5f22', { o: 0.7 });
  const rnd = seeded(213);
  const items = [];
  for (let i = 0; i < 400 && items.length < 64; i++) {
    const x = 14 + rnd() * 332; const y = 50 + rnd() * 112;
    if (y < top(x) + 8) continue;
    const depth = (y - 50) / 112; const r = 9.5 + depth * 6 + rnd() * 2.5;
    if (items.some((it) => Math.hypot(it.x - x, (it.y - y) * 1.5) < (it.r + r) * 0.7)) continue;
    items.push({ x, y, r, kind: rnd() < 0.56 ? 0 : rnd() < 0.62 ? 1 : 2, seed: 220 + i });
  }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) s += TREATS[it.kind](it.x, it.y, it.r, it.seed, 0.34);
  // a jam jar and a slice of cake for good measure
  s += `<g transform="translate(44 96) rotate(-8)">${sheet(cut([[0, 8], [30, 8], [32, 44], [-2, 44]], 241, 0.8), '#9a2f45', { s: 0.34 })}${sheet(cut([[4, 20], [26, 20], [26, 36], [4, 36]], 242, 0.6), INK.cream)}${sheet(cut([[-3, 0], [33, 0], [33, 10], [-3, 10]], 243, 0.7), INK.ochre, { s: 0.25, dy: 1 })}</g>`;
  s += `<g transform="translate(276 92) rotate(7)">${sheet(cut([[0, 40], [8, 6], [44, 20], [46, 40]], 244, 0.8), INK.cream, { s: 0.34 })}${sheet(cut([[2, 30], [46, 28], [46, 33], [1, 35]], 245, 0.5), INK.jam)}${sheet(cut([[4, 18], [45, 22], [45, 26], [3, 23]], 246, 0.5), INK.jam)}${sheet(cut([[6, 8], [10, 0], [46, 16], [44, 22]], 247, 0.6), '#f2c3c4')}</g>`;
  // glints
  for (const [x, y, k] of [[96, 70, 1], [250, 64, 2], [180, 108, 3], [320, 128, 4], [36, 150, 5]]) {
    s += `<path d="M${x} ${y - 6}L${x + 1.6} ${y - 1.6}L${x + 6} ${y}L${x + 1.6} ${y + 1.6}L${x} ${y + 6}L${x - 1.6} ${y + 1.6}L${x - 6} ${y}L${x - 1.6} ${y - 1.6}Z" fill="#fff6d8" class="g-glint g-glint-${k}"/>`;
  }
  return { w: 360, h: 170, svg: s };
}

// ───────────────────────────── the cave ─────────────────────────────

/** Back wall with pantry shelves, 520 x 900. The bottom 520 is the stage. */
export function caveBack() {
  let s = `<rect width="520" height="900" fill="${INK.plumBlack}"/><rect width="520" height="900" fill="url(#gz)"/>`;
  const rnd = seeded(301);
  // stone blocks, barely there
  for (let i = 0; i < 46; i++) {
    const x = rnd() * 500; const y = rnd() * 860; const w = 40 + rnd() * 60; const h = 22 + rnd() * 26;
    s += sheet(cut([[x, y], [x + w, y + (rnd() - 0.5) * 4], [x + w + (rnd() - 0.5) * 4, y + h], [x + (rnd() - 0.5) * 4, y + h]], 310 + i, 1.4), i % 3 ? '#291737' : '#2f1a3d', { o: 0.75 });
  }
  // shelves of jars: it is a pantry, after all
  const shelf = (x, y, w, seed) => {
    const r2 = seeded(seed); let out = '';
    let cx = x + 6;
    while (cx < x + w - 14) {
      const jw = 14 + r2() * 12; const jh = 18 + r2() * 20; const kind = r2();
      const fill = kind < 0.4 ? '#573360' : kind < 0.7 ? '#6e3a52' : '#3f5a66';
      out += sheet(cut(spline([[cx, y], [cx - 1, y - jh * 0.8], [cx + jw * 0.25, y - jh], [cx + jw * 0.75, y - jh], [cx + jw + 1, y - jh * 0.8], [cx + jw, y]], 2), seed + cx, 0.6), fill, { s: 0.3, dy: 1.4 });
      out += sheet(cut([[cx + jw * 0.18, y - jh - 5], [cx + jw * 0.82, y - jh - 5], [cx + jw * 0.84, y - jh + 1], [cx + jw * 0.16, y - jh + 1]], seed + cx + 1, 0.5), r2() < 0.5 ? '#a8722e' : '#8c5a70');
      if (r2() < 0.5) out += sheet(cut([[cx + 3, y - jh * 0.6], [cx + jw - 3, y - jh * 0.6], [cx + jw - 3, y - jh * 0.25], [cx + 3, y - jh * 0.25]], seed + cx + 2, 0.5), '#c9b48a', { o: 0.55 });
      cx += jw + 4 + r2() * 5;
    }
    out += sheet(cut([[x - 6, y], [x + w + 6, y - 1], [x + w + 5, y + 8], [x - 5, y + 9]], seed, 0.9), '#5a3550', { s: 0.4, dy: 3 });
    return out;
  };
  s += shelf(76, 520, 132, 331) + shelf(312, 536, 132, 332) + shelf(92, 598, 104, 333) + shelf(330, 612, 100, 334);
  s += shelf(150, 430, 220, 335);
  return { w: 520, h: 900, svg: s };
}

/**
 * A cave mouth: a sheet of rock with an arch cut out of it, 700 x 900 (the
 * world sits at x 155..545, y 380..900). layer 0 is the far, paler arch;
 * layer 1 the near, dark one with stalactites.
 */
export function caveArch(layer = 0) {
  const rnd = seeded(351 + layer * 17);
  const half = layer ? 222 : 182; const tall = layer ? 650 : 566; const power = layer ? 2.1 : 2.5;
  const left = []; const right = [];
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const h = tall * Math.sin((i / n) * Math.PI / 2); // more points near the top
    const w = half * Math.sqrt(Math.max(0, 1 - (h / tall) ** power)) + (i === 0 ? 14 : 0);
    const wob = (rnd() - 0.5) * (layer ? 16 : 12);
    let spike = 0;
    if (layer && h > 330 && i % 2 === 0 && i < n) spike = 14 + rnd() * 30; // stalactites
    left.push([350 - w + wob * 0.6, 900 - h + spike + wob]);
    const wob2 = (rnd() - 0.5) * (layer ? 16 : 12);
    let spike2 = 0;
    if (layer && h > 330 && i % 2 === 1 && i < n) spike2 = 12 + rnd() * 34;
    right.unshift([350 + w + wob2 * 0.6, 900 - h + spike2 + wob2]);
  }
  const hole = cut([...left, ...right], 352 + layer, 1.6);
  const fill = layer ? '#24132e' : '#38204a';
  let s = `<path d="M-6 -6H706V906H-6Z ${hole}" fill="${fill}" fill-rule="evenodd"/><path d="M-6 -6H706V906H-6Z ${hole}" fill="url(#gz)" fill-rule="evenodd"/>`;
  if (!layer) s += `<path d="${hole}" fill="none" stroke="#f5c97a" stroke-opacity=".16" stroke-width="5"/>`;
  // cracks and facets in the rock
  for (let i = 0; i < 16; i++) {
    const side = i % 2 ? 1 : -1; const y = 380 + rnd() * 500; const x = 350 + side * (half + 30 + rnd() * 120);
    s += sheet(cut([[x, y], [x + 22 + rnd() * 18, y + 7], [x + 16, y + 30 + rnd() * 16], [x - 4, y + 22]], 360 + i + layer * 20, 1.5), layer ? '#2c1836' : '#432757', { o: 0.7 });
  }
  return { w: 700, h: 900, svg: s };
}

/** The floor the thieves creep across, 430 x 150. */
export function caveFloor() {
  let s = sheet(cut(spline([[-10, 160], [-10, 30], [50, 16], [130, 24], [215, 14], [300, 24], [380, 16], [440, 30], [440, 160]], 4), 381, 1.4), '#54305a', { tex: true, edge: 0.14 });
  s += sheet(cut(spline([[-10, 160], [-10, 78], [70, 62], [215, 72], [360, 62], [440, 78], [440, 160]], 4), 382, 1.2), '#3a2146', { tex: true, edge: 0.08 });
  return { w: 430, h: 150, svg: s };
}

/** The dark lip of rock at the very front, where the thieves stand. 430 x 70. */
export function caveLip() {
  const s = sheet(cut(spline([[-10, 80], [-10, 16], [60, 6], [140, 12], [215, 5], [290, 12], [370, 6], [440, 16], [440, 80]], 4), 383, 1.2), '#27142f', { tex: true, edge: 0.1 });
  return { w: 430, h: 70, svg: s };
}

/** A fat candle on a saucer, 44 x 78 (the flame is separate). */
export function candle() {
  let s = sheet(cut(spline([[-10, 92], [-6, 78], [10, 72], [34, 72], [52, 78], [56, 92]], 2), 390, 0.8), '#5d3963', { s: 0.3, tex: true });
  s += sheet(cut([[2, 66], [42, 66], [36, 76], [8, 76]], 391, 0.6), INK.ochreDeep, { s: 0.35 });
  s += sheet(cut(spline([[11, 68], [10, 26], [14, 20], [22, 23], [30, 19], [34, 26], [35, 44], [33, 68]], 2), 392, 0.6), INK.cream, { s: 0.3, tex: true });
  s += sheet(cut(spline([[28, 24], [34, 27], [35, 46], [31, 52], [29, 40]], 2), 393, 0.4), INK.paperShade);
  s += `<path d="M22 22v-7" stroke="${INK.ink}" stroke-width="1.6" stroke-linecap="round"/>`;
  return { w: 44, h: 92, svg: s };
}

/** A flame, 26 x 40, hinged at the bottom. */
export function flame() {
  let s = sheet(cut(spline([[13, 38], [3, 26], [8, 12], [13, 1], [18, 12], [23, 26]], 3), 396, 0.5), INK.ochre);
  s += sheet(cut(spline([[13, 37], [7, 28], [10, 18], [13, 10], [16, 18], [19, 28]], 3), 397, 0.4), INK.candle);
  s += sheet(cut(spline([[13, 36], [10, 30], [13, 22], [16, 30]], 2), 398, 0.3), '#fff6d8');
  return { w: 26, h: 40, svg: s };
}

/** "QUIET" notice nailed to the wall, 92 x 64. */
export function notice() {
  let s = sheet(cut([[4, 8], [88, 4], [90, 63], [6, 69]], 401, 1), INK.paper, { s: 0.4, dy: 3, tex: true });
  s += `<text x="47" y="31" text-anchor="middle" font-family="Fraunces, Georgia, serif" font-weight="800" font-size="18" fill="${INK.jamDeep}" transform="rotate(-2 47 30)">QUIET!</text>`;
  const small = `text-anchor="middle" font-family="Fraunces, Georgia, serif" font-style="italic" font-weight="500" font-size="10" fill="${INK.ink}" transform="rotate(-2 47 48)"`;
  s += `<text x="47" y="45" ${small}>by order of</text><text x="47" y="56" ${small}>the landlord</text>`;
  s += `<circle cx="46" cy="9" r="2.6" fill="${INK.ink}"/>`;
  return { w: 92, h: 73, svg: s };
}

// ───────────────────────────── thieves ─────────────────────────────

export const THIEVES = [
  { name: 'Pip', col: '#e6a843', dark: '#a86a1f' },
  { name: 'Mo', col: '#dd7f92', dark: '#96405a' },
  { name: 'Dot', col: '#8fcbba', dark: '#3f7f78' },
  { name: 'Bram', col: '#f3e2bb', dark: '#a8905e' },
  { name: 'Fig', col: '#cf5364', dark: '#7f2238' },
  { name: 'Nell', col: '#ad95d4', dark: '#62488c' },
  { name: 'Ossie', col: '#aeb463', dark: '#666c2a' },
  { name: 'Tuck', col: '#73a6cf', dark: '#33608a' },
];

const BELL = [[9, 60], [8, 42], [11, 27], [22, 19], [33, 27], [36, 42], [35, 60]];

/** A paper thief, 44 x 64. Eight silhouettes, one burglar mask between them. */
export function thief(k = 0) {
  const { col, dark } = THIEVES[k % THIEVES.length];
  const seed = 500 + k * 20;
  let s = '';
  let eyeY = 33; let maskW = 13; let eyeDX = 5;
  const feet = `<ellipse cx="16" cy="61" rx="5" ry="2.6" fill="${INK.ink}"/><ellipse cx="29" cy="61" rx="5" ry="2.6" fill="${INK.ink}"/>`;
  const body = (keys, per = 3) => sheet(cut(spline(keys, per), seed, 0.6), col, { tex: true, edge: 0.2 });
  switch (k % 8) {
    case 0: // Pip: round ears
      s += blob(10, 19, 8, 8, col, { tex: true }, seed + 1, 10) + blob(34, 19, 8, 8, col, { tex: true }, seed + 2, 10);
      s += blob(10, 19, 4.4, 4.4, dark, {}, seed + 3, 8) + blob(34, 19, 4.4, 4.4, dark, {}, seed + 4, 8);
      s += feet + body(BELL);
      break;
    case 1: // Mo: a tall hood with a curl
      s += feet + body([[10, 60], [9, 42], [13, 27], [16, 13], [25, 1], [32, 3], [30, 9], [26, 9], [30, 24], [35, 42], [35, 60]]);
      eyeY = 34;
      break;
    case 2: // Dot: squat, with a bobble hat
      s += feet + body([[4, 60], [3, 44], [8, 31], [22, 25], [36, 31], [41, 44], [40, 60]]);
      s += sheet(cut(spline([[9, 32], [11, 20], [22, 14], [33, 20], [35, 32], [22, 28]], 2), seed + 1, 0.5), dark, { s: 0.25, dy: 1 });
      s += blob(22, 11, 5.5, 5.5, INK.cream, { s: 0.25, dy: 1 }, seed + 2, 9);
      eyeY = 39; maskW = 15;
      break;
    case 3: // Bram: square shoulders, flat cap
      s += feet + body([[8, 60], [7, 30], [9, 22], [15, 19], [29, 19], [35, 22], [37, 30], [36, 60]], 2);
      s += sheet(cut(spline([[6, 23], [10, 14], [24, 11], [35, 15], [43, 22], [30, 24], [10, 25]], 2), seed + 1, 0.5), dark, { s: 0.25, dy: 1 });
      eyeY = 34;
      break;
    case 4: // Fig: cat ears and a tail
      s += sheet(strip(spline([[33, 56], [41, 52], [42, 42], [38, 38]], 3, false), 4.5, seed + 3, 0.3), dark);
      s += tri([8, 27], [8, 8], [20, 20], col, { tex: true }, seed + 1) + tri([36, 27], [36, 8], [24, 20], col, { tex: true }, seed + 2);
      s += tri([10.5, 22], [10.5, 13], [16, 19.5], dark, {}, seed + 4) + tri([33.5, 22], [33.5, 13], [28, 19.5], dark, {}, seed + 5);
      s += feet + body(BELL);
      break;
    case 5: // Nell: long ears, one bent
      s += sheet(cut(spline([[13, 26], [9, 6], [14, 0], [19, 6], [19, 24]], 3), seed + 1, 0.5), col, { tex: true });
      s += sheet(cut(spline([[25, 24], [26, 8], [33, 2], [40, 7], [38, 13], [33, 11], [31, 26]], 3), seed + 2, 0.5), col, { tex: true });
      s += sheet(cut(spline([[14, 22], [12, 8], [14.5, 5], [16.5, 9], [16.5, 22]], 2), seed + 3, 0.3), dark, { o: 0.8 });
      s += feet + body(BELL);
      break;
    case 6: // Ossie: wide, with ear tufts and round goggles
      s += tri([5, 30], [3, 12], [17, 22], col, { tex: true }, seed + 1) + tri([39, 30], [41, 12], [27, 22], col, { tex: true }, seed + 2);
      s += feet + body([[6, 60], [4, 42], [7, 28], [22, 21], [37, 28], [40, 42], [38, 60]]);
      s += blob(22, 50, 9, 8, dark, { o: 0.45 }, seed + 3, 9);
      maskW = 15; eyeDX = 6.5;
      break;
    default: // Tuck: an onion-dome top-knot
      s += feet + body([[10, 60], [8, 42], [11, 30], [17, 24], [13, 15], [22, 3], [31, 15], [27, 24], [33, 30], [36, 42], [34, 60]]);
      s += blob(22, 3, 3.2, 3.2, dark, {}, seed + 1, 7);
      eyeY = 36;
  }
  // the mask and eyes
  if (k % 8 === 6) {
    s += blob(22 - eyeDX, eyeY, 6.6, 6.6, INK.ink, { s: 0.25, dy: 0.8 }, seed + 6, 10) + blob(22 + eyeDX, eyeY, 6.6, 6.6, INK.ink, { s: 0.25, dy: 0.8 }, seed + 7, 10);
  } else {
    s += sheet(cut(spline([[22 - maskW, eyeY - 1], [22 - maskW * 0.6, eyeY - 5], [22, eyeY - 4], [22 + maskW * 0.6, eyeY - 5], [22 + maskW, eyeY - 1], [22 + maskW * 0.6, eyeY + 5], [22, eyeY + 3.4], [22 - maskW * 0.6, eyeY + 5]], 2), seed + 6, 0.4), INK.ink, { s: 0.25, dy: 0.8 });
  }
  s += `<g class="t-eyes"><ellipse cx="${22 - eyeDX}" cy="${eyeY}" rx="2.3" ry="2.7" fill="#fff8e2"/><ellipse cx="${22 + eyeDX}" cy="${eyeY}" rx="2.3" ry="2.7" fill="#fff8e2"/>`
    + `<circle class="t-pupil" cx="${22 - eyeDX + 0.4}" cy="${eyeY + 0.3}" r="1.1" fill="${INK.ink}"/><circle class="t-pupil" cx="${22 + eyeDX + 0.4}" cy="${eyeY + 0.3}" r="1.1" fill="${INK.ink}"/></g>`;
  return { w: 44, h: 64, svg: s };
}

/** A burlap sack, 44 x 44. level 0 limp and empty .. 3 bursting. */
export function sack(level = 1) {
  const burlap = '#d8bd8a'; const shade = '#b39762';
  let s = '';
  if (level === 0) {
    s += sheet(cut(spline([[8, 42], [10, 30], [18, 24], [30, 26], [36, 34], [36, 42]], 3), 601, 0.6), burlap, { s: 0.3, tex: true });
    s += sheet(cut([[16, 26], [22, 16], [30, 20], [28, 28]], 602, 0.5), shade);
  } else {
    const fat = [0, 0, 3.5, 6][level];
    const tall = [0, 0, 3, 7][level];
    if (level === 3) s += tartMarkup(17, 9, 6, 611, 0.3) + cookieMarkup(28, 8, 5.5, 612, 0.3);
    s += sheet(cut(spline([[9 - fat * 0.6, 42], [6 - fat, 30 - tall * 0.3], [12 - fat * 0.3, 19 - tall], [22, 16 - tall], [32 + fat * 0.3, 19 - tall], [38 + fat, 30 - tall * 0.3], [35 + fat * 0.6, 42]], 3), 603 + level, 0.6), burlap, { s: 0.3, tex: true, edge: 0.2 });
    s += sheet(cut(spline([[14, 17 - tall], [16, 9 - tall], [22, 11 - tall], [28, 8 - tall], [30, 17 - tall], [22, 19 - tall]], 2), 607, 0.5), burlap, { s: 0.2, dy: 1 });
    s += sheet(strip([[13, 18 - tall], [22, 20 - tall], [31, 18 - tall]], 3, 608, 0.3), INK.jamDeep);
    if (level >= 2) s += blob(13, 33, 4, 5, shade, { o: 0.5 }, 609, 7) + blob(30, 30, 5, 4, shade, { o: 0.4 }, 610, 7);
  }
  return { w: 44, h: 44, svg: s };
}

/** The mitt on the end of a sneaking arm, 26 x 30 (points up). */
export function mitt(k = 0) {
  const { col, dark } = THIEVES[k % THIEVES.length];
  let s = sheet(cut(spline([[5, 22], [3, 10], [9, 3], [17, 3], [22, 9], [21, 22]], 3), 621, 0.5), col, { s: 0.3, tex: true });
  s += sheet(cut(spline([[1, 16], [-1, 9], [4, 8], [6, 16]], 2), 622, 0.3), col);
  s += sheet(cut([[4, 21], [22, 21], [22, 29], [4, 29]], 623, 0.5), dark);
  return { w: 26, h: 30, svg: s };
}

// ───────────────────────────── small things ─────────────────────────────

/** A snore bubble, 60 x 60. */
export function bubble() {
  return {
    w: 60, h: 60,
    svg: `${blob(30, 30, 26, 26, '#bfe3dc', { o: 0.5 }, 701, 16)}<path d="${cut(oval(30, 30, 26, 26, 16), 701, 0.8)}" fill="none" stroke="#e9fbf4" stroke-width="2" opacity=".9"/>${blob(20, 19, 7, 4, '#fff', { o: 0.85 }, 702, 8, -0.6)}`,
  };
}

/** A paper crown for the winner, 44 x 30. */
export function crown() {
  let s = sheet(cut([[4, 28], [2, 8], [12, 16], [22, 2], [32, 16], [42, 8], [40, 28]], 711, 0.6), INK.ochre, { s: 0.35, tex: true, edge: 0.25 });
  s += blob(22, 21, 3, 3, INK.jam, {}, 712, 7) + blob(11, 22, 2, 2, INK.cream, {}, 713, 6) + blob(33, 22, 2, 2, INK.cream, {}, 714, 6);
  return { w: 44, h: 30, svg: s };
}

/** A hand-cut pin-on tag for the blame, 34 x 40. */
export function blameTag() {
  let s = sheet(cut([[6, 12], [17, 4], [28, 12], [28, 37], [6, 37]], 721, 0.6), INK.jam, { s: 0.35, tex: true });
  s += `<circle cx="17" cy="12" r="2.4" fill="${INK.cream}"/><path d="M17 12L26 1" stroke="${INK.cream}" stroke-width="1.6" stroke-linecap="round"/>`;
  s += `<text x="17" y="31" text-anchor="middle" font-family="Fraunces, Georgia, serif" font-weight="900" font-size="15" fill="${INK.cream}">!</text>`;
  return { w: 34, h: 40, svg: s };
}

const ICONS = {
  home: () => sheet(cut([[3, 12], [12, 3], [21, 12], [19, 12], [19, 21], [5, 21], [5, 12]], 801, 0.4), 'currentColor') + `<path d="${cut([[10, 21], [10, 15], [14, 15], [14, 21]], 802, 0.2)}" fill="var(--icon-cut, ${INK.cream})"/>`,
  note: () => sheet(cut(oval(8, 18, 4.4, 3.4, 9, -0.4), 811, 0.3), 'currentColor') + sheet(cut(oval(18, 15.5, 4.4, 3.4, 9, -0.4), 812, 0.3), 'currentColor') + sheet(cut([[10.4, 18], [10.4, 5], [22.2, 2.6], [22.2, 15.5], [20.4, 15.5], [20.4, 7], [12.2, 8.6], [12.2, 18]], 813, 0.2), 'currentColor'),
  pin: () => sheet(cut([[5, 9], [12, 3], [19, 9], [19, 22], [5, 22]], 821, 0.4), 'currentColor') + `<circle cx="12" cy="9" r="1.9" fill="var(--icon-cut, ${INK.cream})"/><path d="M12 13.2v4.2M12 19.2v.4" stroke="var(--icon-cut, ${INK.cream})" stroke-width="2.2" stroke-linecap="round"/>`,
  sound: () => sheet(cut([[3, 9], [8, 9], [14, 4], [14, 20], [8, 15], [3, 15]], 831, 0.3), 'currentColor') + '<path d="M17 8.5q3 3.5 0 7M19.6 6q5 6 0 12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  mute: () => sheet(cut([[3, 9], [8, 9], [14, 4], [14, 20], [8, 15], [3, 15]], 831, 0.3), 'currentColor') + '<path d="M17 9l5 6M22 9l-5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  leave: () => sheet(cut([[4, 3], [14, 3], [14, 21], [4, 21]], 841, 0.4), 'currentColor') + `<circle cx="11" cy="12.5" r="1.2" fill="var(--icon-cut, ${INK.cream})"/><path d="M17 12h6M20.4 9l3 3l-3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  check: () => sheet(cut([[3.5, 12.5], [6.5, 9.6], [10, 13.4], [17.6, 4.6], [21, 7.4], [10.4, 19.8]], 851, 0.3), 'currentColor'),
  plus: () => sheet(cut([[10, 3], [14, 3], [14, 10], [21, 10], [21, 14], [14, 14], [14, 21], [10, 21], [10, 14], [3, 14], [3, 10], [10, 10]], 861, 0.3), 'currentColor'),
  cross: () => `<g transform="rotate(45 12 12)">${sheet(cut([[10.2, 3], [13.8, 3], [13.8, 10.2], [21, 10.2], [21, 13.8], [13.8, 13.8], [13.8, 21], [10.2, 21], [10.2, 13.8], [3, 13.8], [3, 10.2], [10.2, 10.2]], 862, 0.3), 'currentColor')}</g>`,
  send: () => sheet(cut([[2, 11], [22, 2], [15, 22], [11, 14]], 871, 0.4), 'currentColor') + `<path d="M11 14L22 2" stroke="var(--icon-cut, ${INK.cream})" stroke-width="1.4"/>`,
  zzz: () => `<path d="M4 5h9l-9 9h9M14 12h7l-7 8h7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  eye: () => sheet(cut(spline([[2, 12], [7, 6.5], [12, 5], [17, 6.5], [22, 12], [17, 17.5], [12, 19], [7, 17.5]], 2), 881, 0.3), 'currentColor') + `<circle cx="12" cy="12" r="3.6" fill="var(--icon-cut, ${INK.cream})"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>`,
  bot: () => sheet(cut([[5, 8], [19, 8], [20, 20], [4, 20]], 891, 0.4), 'currentColor') + `<path d="M12 8V4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="3.4" r="1.8" fill="currentColor"/><circle cx="9" cy="13" r="1.7" fill="var(--icon-cut, ${INK.cream})"/><circle cx="15" cy="13" r="1.7" fill="var(--icon-cut, ${INK.cream})"/><path d="M9 17h6" stroke="var(--icon-cut, ${INK.cream})" stroke-width="1.6" stroke-linecap="round"/>`,
  book: () => sheet(cut([[2, 5], [11, 7], [11, 21], [2, 19]], 901, 0.3), 'currentColor') + sheet(cut([[22, 5], [13, 7], [13, 21], [22, 19]], 902, 0.3), 'currentColor'),
};

export function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${(ICONS[name] || ICONS.check)()}</svg>`;
}

/** Wrap art in an <svg> element string. */
export function svg(art, cls = '') {
  return `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 ${art.w} ${art.h}" aria-hidden="true">${art.svg}</svg>`;
}
