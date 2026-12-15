// Hand-built geometry for the toy world: everything is a few merged
// primitives with vertex colours so each prop is a single draw call.

import {
  BufferGeometry, Float32BufferAttribute, SphereGeometry, IcosahedronGeometry, CylinderGeometry, BoxGeometry, Matrix4, Vector3, Quaternion, Euler,
} from './three.mjs';

const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const TAU = Math.PI * 2;

/** Place a primitive: position, scale and rotation in one go. */
export function at(x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));
}

/** Merge parts ({ g, m, c: 0xrrggbb }) into one non-indexed geometry with position/normal/color. */
export function merge(parts) {
  const position = [];
  const normal = [];
  const color = [];
  for (const part of parts) {
    const g = (part.g.index ? part.g.toNonIndexed() : part.g.clone());
    if (part.m) g.applyMatrix4(part.m);
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    const existing = g.attributes.color?.array;
    const c = hex(part.c ?? 0xffffff);
    for (let i = 0; i < p.length; i += 3) {
      position.push(p[i], p[i + 1], p[i + 2]);
      normal.push(n[i], n[i + 1], n[i + 2]);
      if (existing) color.push(existing[i] * c[0], existing[i + 1] * c[1], existing[i + 2] * c[2]);
      else color.push(c[0], c[1], c[2]);
    }
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(position, 3));
  out.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  out.setAttribute('color', new Float32BufferAttribute(color, 3));
  return out;
}

/** The mochi body: a squat dome sitting on y = 0, with the original sphere direction kept for the face shader. */
export function mochiGeometry() {
  const g = new SphereGeometry(1, 32, 22);
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const dir = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    dir[i * 3] = x; dir[i * 3 + 1] = y; dir[i * 3 + 2] = z;
    const sy = y < 0 ? 0.6 : 0.84;
    const t = Math.min(1, Math.max(0, (0.35 - y) / 1.1));
    const bulge = 1 + 0.1 * t * t * (3 - 2 * t);
    pos.setXYZ(i, x * bulge, y * sy + 0.6, z * bulge);
    const nx = x / bulge;
    const ny = y / sy;
    const nz = z / bulge;
    const len = Math.hypot(nx, ny, nz) || 1;
    nor.setXYZ(i, nx / len, ny / len, nz / len);
  }
  g.setAttribute('dir', new Float32BufferAttribute(dir, 3));
  g.computeBoundingSphere();
  return g;
}

/**
 * A chunky slab with a bevelled top edge, flat shaded. With `full` it is a
 * disc; otherwise an annular wedge starting at angle 0, to be rotated into its
 * sector per instance. Top is y = 0, bottom y = -depth.
 */
export function slabGeometry({ ri = 0, ro, span = TAU, depth = 0.9, gap = 0.04, bevel = 0.1, seg = 6, full = false, top = 0xffffff, side = 0xd9a871 }) {
  const position = [];
  const normal = [];
  const color = [];
  const cTop = hex(top);
  const cBevel = cTop.map((v) => v * 0.93);
  const cSide = hex(side);
  const cBottom = cSide.map((v) => v * 0.8);

  const outline = (inset, y) => {
    const rO = ro - gap - inset;
    const rI = full ? 0 : ri + gap + inset;
    const aO = full ? 0 : (gap + inset) / rO;
    const aI = full ? 0 : (gap + inset) / rI;
    const outer = [];
    const inner = [];
    for (let k = 0; k <= seg; k++) {
      const u = k / seg;
      const ao = aO + (span - 2 * aO) * u;
      const ai = aI + (span - 2 * aI) * u;
      outer.push([Math.cos(ao) * rO, y, Math.sin(ao) * rO]);
      inner.push([Math.cos(ai) * rI, y, Math.sin(ai) * rI]);
    }
    return { outer, inner };
  };
  const mid = full ? 0 : span / 2;
  const rMid = full ? 0 : (ri + ro) / 2;
  const centre = [Math.cos(mid) * rMid, 0, Math.sin(mid) * rMid];

  const tri = (a, b, c, want, col) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len; ny /= len; nz /= len;
    let p = [a, b, c];
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { p = [a, c, b]; nx = -nx; ny = -ny; nz = -nz; }
    for (const q of p) { position.push(q[0], q[1], q[2]); normal.push(nx, ny, nz); color.push(col[0], col[1], col[2]); }
  };
  const quad = (a, b, c, d, want, col) => { tri(a, b, c, want, col); tri(a, c, d, want, col); };
  const outward = (a, b, up) => {
    const mx = (a[0] + b[0]) / 2 - centre[0];
    const mz = (a[2] + b[2]) / 2 - centre[2];
    const len = Math.hypot(mx, mz) || 1;
    return [mx / len, up, mz / len];
  };

  const topRing = outline(bevel, 0);
  const rim = outline(0, -bevel);
  const base = outline(0, -depth);
  for (let k = 0; k < seg; k++) {
    quad(topRing.inner[k], topRing.inner[k + 1], topRing.outer[k + 1], topRing.outer[k], [0, 1, 0], cTop);
    quad(base.inner[k], base.inner[k + 1], base.outer[k + 1], base.outer[k], [0, -1, 0], cBottom);
  }
  const loop = (o) => (full ? o.outer : [...o.outer, ...o.inner.slice().reverse(), o.outer[0]]);
  const lt = loop(topRing);
  const lr = loop(rim);
  const lb = loop(base);
  for (let k = 0; k < lt.length - 1; k++) {
    quad(lt[k], lt[k + 1], lr[k + 1], lr[k], outward(lr[k], lr[k + 1], 1), cBevel);
    quad(lr[k], lr[k + 1], lb[k + 1], lb[k], outward(lr[k], lr[k + 1], 0), cSide);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.setAttribute('color', new Float32BufferAttribute(color, 3));
  return g;
}

/** The bamboo steamer drum the core sits on. */
export function steamerGeometry(radius) {
  const r = radius - 0.28;
  const parts = [
    { g: new CylinderGeometry(r, r, 2.3, 40, 1, true), m: at(0, -2.05), c: 0xecc88f },
    { g: new CylinderGeometry(r * 0.96, r * 0.8, 0.5, 40), m: at(0, -3.45), c: 0xd9a871 },
  ];
  for (const y of [-1.15, -2.05, -2.95]) parts.push({ g: new CylinderGeometry(r + 0.08, r + 0.08, 0.26, 40), m: at(0, y), c: 0xc98f5a });
  return merge(parts);
}

export function cloudGeometry() {
  const s = () => new IcosahedronGeometry(1, 1);
  return merge([
    { g: s(), m: at(0, 0, 0, 1.5, 0.95, 1.2) },
    { g: s(), m: at(1.35, -0.12, 0.1, 1.05, 0.7, 0.9) },
    { g: s(), m: at(-1.4, -0.18, -0.1, 1.1, 0.68, 0.9) },
    { g: s(), m: at(0.55, 0.42, -0.3, 0.85, 0.65, 0.8) },
    { g: s(), m: at(-0.6, 0.3, 0.35, 0.8, 0.55, 0.75) },
  ]);
}

/** The kine: a mochi-pounding mallet, head down, striking face on y = 0. */
export function malletGeometry(radius) {
  return merge([
    { g: new CylinderGeometry(radius, radius * 0.97, 2.1, 28), m: at(0, 1.05), c: 0xff8a8a },
    { g: new CylinderGeometry(radius + 0.07, radius + 0.07, 0.24, 28), m: at(0, 0.42), c: 0xfff1d6 },
    { g: new CylinderGeometry(radius + 0.07, radius + 0.07, 0.24, 28), m: at(0, 1.7), c: 0xfff1d6 },
    { g: new CylinderGeometry(0.2, 0.17, 5.2, 12), m: at(2.6, 1.1, 0, 1, 1, 1, 0, 0, Math.PI / 2), c: 0xd9a066 },
    { g: new SphereGeometry(0.26, 12, 8), m: at(5.2, 1.1, 0), c: 0xb97a45 },
  ]);
}

/** A flat five-point star in the XY plane. */
export function starGeometry() {
  const position = [];
  const normal = [];
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * TAU + Math.PI / 2;
    const a1 = ((i + 1) / 10) * TAU + Math.PI / 2;
    const r0 = i % 2 ? 0.45 : 1;
    const r1 = i % 2 ? 1 : 0.45;
    position.push(0, 0, 0, Math.cos(a0) * r0, Math.sin(a0) * r0, 0, Math.cos(a1) * r1, Math.sin(a1) * r1, 0);
    normal.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  return g;
}

const ball = (w = 12, h = 8) => new SphereGeometry(1, w, h);

/** Little hats, one per flavour, sized for a unit mochi and anchored at its crown. */
export function toppingGeometry(kind) {
  switch (kind) {
    case 'berry':
      return merge([
        { g: ball(14, 10), m: at(0, 0.24, 0, 0.27, 0.32, 0.27), c: 0xff5470 },
        { g: ball(8, 6), m: at(-0.13, 0.5, 0, 0.16, 0.05, 0.1, 0, 0, 0.5), c: 0x7fc456 },
        { g: ball(8, 6), m: at(0.13, 0.5, 0, 0.16, 0.05, 0.1, 0, 0, -0.5), c: 0x7fc456 },
        { g: ball(8, 6), m: at(0, 0.5, 0.12, 0.1, 0.05, 0.16, 0.5, 0, 0), c: 0x7fc456 },
      ]);
    case 'leaf':
      return merge([
        { g: new CylinderGeometry(0.035, 0.045, 0.24, 6), m: at(0, 0.1), c: 0x5a9a3a },
        { g: ball(10, 6), m: at(-0.2, 0.3, 0, 0.26, 0.06, 0.14, 0, 0, -0.6), c: 0x6fb548 },
        { g: ball(10, 6), m: at(0.2, 0.3, 0, 0.26, 0.06, 0.14, 0, 0, 0.6), c: 0x86c95c },
      ]);
    case 'swirl':
      return merge([
        { g: ball(14, 8), m: at(0, 0.06, 0, 0.34, 0.16, 0.34), c: 0xfff4e4 },
        { g: ball(12, 8), m: at(0, 0.24, 0, 0.23, 0.14, 0.23), c: 0xfff4e4 },
        { g: ball(10, 8), m: at(0.01, 0.4, 0, 0.12, 0.12, 0.12), c: 0xfff4e4 },
      ]);
    case 'cube':
      return merge([{ g: new BoxGeometry(0.36, 0.36, 0.36), m: at(0, 0.2, 0, 1, 1, 1, 0.5, 0.6, 0.2), c: 0xff9d2e }]);
    case 'star':
      return merge([{ g: new IcosahedronGeometry(0.26, 0), m: at(0, 0.24, 0), c: 0xfff3b8 }]);
    case 'bean':
      return merge([{ g: ball(12, 8), m: at(0, 0.14, 0, 0.3, 0.17, 0.2, 0, 0.5, 0.15), c: 0x8f5a34 }]);
    case 'seeds':
      return merge([
        { g: ball(8, 6), m: at(-0.2, 0.02, 0.1, 0.11, 0.05, 0.07, 0, 0.6, 0.3), c: 0x3f3a4a },
        { g: ball(8, 6), m: at(0.05, 0.07, -0.08, 0.11, 0.05, 0.07, 0, -0.4, 0), c: 0x3f3a4a },
        { g: ball(8, 6), m: at(0.24, 0.0, 0.12, 0.11, 0.05, 0.07, 0, 0.2, -0.3), c: 0x3f3a4a },
        { g: ball(8, 6), m: at(-0.02, 0.03, 0.26, 0.11, 0.05, 0.07, 0, 1.2, 0), c: 0x3f3a4a },
      ]);
    default: // cream and a cherry
      return merge([
        { g: ball(14, 8), m: at(0, 0.07, 0, 0.32, 0.15, 0.32), c: 0xfff4e4 },
        { g: ball(12, 8), m: at(0, 0.3, 0, 0.15, 0.15, 0.15), c: 0xff4766 },
      ]);
  }
}

/** Pickups: a fat strawberry (grow) and a wasabi swirl (boost). Origin at the base. */
export function pickupGeometry(type) {
  if (type === 0) {
    return merge([
      { g: ball(16, 12), m: at(0, 0.42, 0, 0.42, 0.48, 0.42), c: 0xff5470 },
      { g: ball(8, 6), m: at(-0.2, 0.86, 0, 0.24, 0.07, 0.14, 0, 0, 0.5), c: 0x7fc456 },
      { g: ball(8, 6), m: at(0.2, 0.86, 0, 0.24, 0.07, 0.14, 0, 0, -0.5), c: 0x7fc456 },
      { g: ball(8, 6), m: at(0, 0.86, 0.18, 0.14, 0.07, 0.24, 0.5, 0, 0), c: 0x7fc456 },
      { g: ball(8, 6), m: at(0, 0.86, -0.18, 0.14, 0.07, 0.24, -0.5, 0, 0), c: 0x7fc456 },
    ]);
  }
  return merge([
    { g: ball(16, 10), m: at(0, 0.2, 0, 0.44, 0.22, 0.44), c: 0x9bd45a },
    { g: ball(14, 10), m: at(0.03, 0.45, 0, 0.32, 0.2, 0.32), c: 0xa9dc68 },
    { g: ball(12, 8), m: at(-0.02, 0.68, 0.02, 0.2, 0.17, 0.2), c: 0xb7e578 },
    { g: ball(10, 8), m: at(0.03, 0.87, 0, 0.1, 0.12, 0.1), c: 0xc6ee8c },
  ]);
}

export function seedGeometry() {
  const g = ball(8, 6);
  g.applyMatrix4(at(0, 0, 0, 0.16, 0.09, 0.1));
  return g;
}

export function podiumGeometry() {
  // A stack of steamer baskets, unit height, top at y = 1.
  const parts = [{ g: new CylinderGeometry(1, 1, 1, 32), m: at(0, 0.5), c: 0xf2d29c }];
  for (const y of [0.12, 0.5, 0.88]) parts.push({ g: new CylinderGeometry(1.05, 1.05, 0.12, 32), m: at(0, y), c: 0xc98f5a });
  parts.push({ g: new CylinderGeometry(0.9, 0.9, 0.04, 32), m: at(0, 1.0), c: 0xfff1d0 });
  return merge(parts);
}
