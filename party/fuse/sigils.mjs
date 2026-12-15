// Player sigils: eight line-art glyphs, each a few polylines inside a unit
// circle. Drawn on canvas for the ring and as SVG paths in the DOM.

const TAU = Math.PI * 2;
const poly = (n, r = 1, rot = -Math.PI / 2, step = 1) => {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = rot + ((i * step) % n) * (TAU / n);
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return pts;
};
const star = (n, r1, r2, rot = -Math.PI / 2) => {
  const pts = [];
  for (let i = 0; i <= n * 2; i++) {
    const a = rot + (i * TAU) / (n * 2);
    const r = i % 2 ? r2 : r1;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return pts;
};

export const SIGILS = [
  { name: 'DELTA', spin: 0.5, paths: [poly(3, 1), poly(3, 0.42, Math.PI / 2)] },
  { name: 'RHOMB', spin: -0.4, paths: [poly(4, 1), [0, -0.45, 0, 0.45], [-0.45, 0, 0.45, 0]] },
  { name: 'PENTA', spin: 0.35, paths: [poly(5, 1), poly(5, 0.5, Math.PI / 2)] },
  { name: 'HIVE', spin: -0.3, paths: [poly(6, 1, 0), [0, 0, 1, 0], [0, 0, -0.5, 0.866], [0, 0, -0.5, -0.866]] },
  { name: 'NOVA', spin: 0.6, paths: [star(4, 1.08, 0.36), poly(4, 0.2, 0)] },
  { name: 'STAR', spin: -0.45, paths: [poly(5, 1.05, -Math.PI / 2, 2)] },
  { name: 'BOLT', spin: 0, wobble: 0.35, paths: [[0.3, -1.05, -0.5, 0.12, 0.08, 0.12, -0.3, 1.05, 0.5, -0.12, -0.08, -0.12, 0.3, -1.05]] },
  { name: 'ORBIT', spin: 0.8, paths: [poly(20, 0.92), [-0.55, 0, 0.55, 0], [0, -1.15, 0, -0.7], [0, 1.15, 0, 0.7]] },
];

/** The anonymous glyph everyone wears in a MASKED round. */
export const MASK = { name: 'MASK', spin: 0.25, paths: [poly(4, 1), poly(4, 0.55), [0, -0.12, 0, 0.12]] };

export function sigilPath(ctx, sigil, x, y, r, rot = 0) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  for (const p of sigil.paths) {
    for (let k = 0; k < p.length; k += 2) {
      const px = x + (p[k] * c - p[k + 1] * s) * r;
      const py = y + (p[k] * s + p[k + 1] * c) * r;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
  }
}

/** SVG path data in a -1.2..1.2 box. */
export function sigilSvg(sigil) {
  let d = '';
  for (const p of sigil.paths) for (let k = 0; k < p.length; k += 2) d += `${k ? 'L' : 'M'}${p[k].toFixed(3)} ${p[k + 1].toFixed(3)}`;
  return d;
}
