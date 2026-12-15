// Short Fuse: the tiny locks a holder must crack before they can throw.
//
// Pure logic, no DOM. A lock is generated from (kind, seed) so the host only
// has to send two numbers; the holder's screen and the tests build the same
// puzzle. Geometry is in "lock units": the lock is a disc of radius 1 centred
// on (0, 0), y pointing down like the canvas.

export const LOCK_KINDS = ['seq', 'trace', 'notch', 'dial', 'switch'];

/** How long input is refused after a fumble. */
export const JAM_MS = 550;

const TAU = Math.PI * 2;

/** Small seeded generator (mulberry32). */
export function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let u = len > 0 ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  return Math.hypot(px - (ax + dx * u), py - (ay + dy * u));
}

export const SEQ_RADIUS = 0.66;
export const SEQ_HIT = 0.4;
export const SWITCH_COUNT = 4;
export const SWITCH_GAP = 0.45;
export const TRACE_REACH = 0.3;
export const TRACE_STRAY = 0.48;

/** Build the puzzle description for a lock. Plain JSON-able data. */
export function makeLock(kind, seed) {
  const r = rng32(seed);
  if (kind === 'seq') {
    const rot = r() < 0.5 ? 0 : Math.PI / 6;
    const nodes = [];
    for (let i = 0; i < 6; i++) {
      const a = rot + (i * TAU) / 6;
      nodes.push({ x: Math.cos(a) * SEQ_RADIUS, y: Math.sin(a) * SEQ_RADIUS });
    }
    const pool = [0, 1, 2, 3, 4, 5];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return { kind, nodes, order: pool.slice(0, 4) };
  }
  if (kind === 'trace') {
    const orient = Math.floor(r() * 4);
    const amp = 0.3 + r() * 0.18;
    let sign = r() < 0.5 ? 1 : -1;
    const pts = [];
    for (let i = 0; i < 4; i++) {
      const along = -0.66 + (i * 1.32) / 3;
      const across = sign * amp;
      sign = -sign;
      if (orient === 0) pts.push({ x: along, y: across });
      else if (orient === 1) pts.push({ x: -along, y: across });
      else if (orient === 2) pts.push({ x: across, y: along });
      else pts.push({ x: across, y: -along });
    }
    return { kind, pts };
  }
  if (kind === 'notch') {
    const dir = r() < 0.5 ? 1 : -1;
    const speed = (0.78 + r() * 0.3) * dir; // revolutions per second
    const start = r() * TAU;
    const notch = start + dir * (2.4 + r() * 2.4);
    return { kind, speed, start, notch, half: 0.37 };
  }
  if (kind === 'dial') {
    const target = r() * TAU;
    const start = target + (r() < 0.5 ? -1 : 1) * (1.6 + r() * 1.2);
    return { kind, target, start, tol: 0.27 };
  }
  if (kind === 'switch') {
    const down = 2 + (r() < 0.5 ? 1 : 0);
    const bits = [true, true, true, true];
    const pool = [0, 1, 2, 3];
    for (let n = 0; n < down; n++) {
      const j = Math.floor(r() * pool.length);
      bits[pool.splice(j, 1)[0]] = false;
    }
    return { kind, bits };
  }
  throw new Error(`unknown lock kind ${kind}`);
}

/**
 * Live lock: feed it pointer events in lock units, it answers with
 * null | 'tick' | 'fumble' | 'solved'. `t` is any millisecond clock; the
 * spinner in 'notch' is driven by the same clock.
 */
export function createLock(spec, t0 = 0) {
  const L = {
    spec,
    kind: spec.kind,
    t0,
    solved: false,
    solvedAt: 0,
    fumbles: 0,
    jamUntil: 0,
    lastTick: 0,
    lastFumble: -1e9,
    // per-kind progress (all present so the renderer can read without checks)
    step: 0,
    active: false,
    px: 0,
    py: 0,
    notch: spec.kind === 'notch' ? spec.notch : 0,
    angle: spec.kind === 'dial' ? spec.start : 0,
    grab: false,
    lastA: 0,
    inside: false,
    bits: spec.kind === 'switch' ? spec.bits.slice() : [],
  };

  const jammed = (t) => t < L.jamUntil;
  const solve = (t) => { L.solved = true; L.solvedAt = t; L.lastTick = t; return 'solved'; };
  const tick = (t) => { L.lastTick = t; return 'tick'; };
  const fumble = (t) => {
    L.fumbles++;
    L.jamUntil = t + JAM_MS;
    L.lastFumble = t;
    L.active = false;
    L.grab = false;
    if (L.kind === 'seq' || L.kind === 'trace') L.step = 0;
    if (L.kind === 'notch') L.notch = wrapAngle(L.notch + 2.3 * Math.sign(spec.speed));
    return 'fumble';
  };

  L.spinnerAngle = (t) => spec.start + TAU * spec.speed * ((t - L.t0) / 1000);
  L.dialError = () => wrapAngle(L.angle - spec.target);

  L.down = (x, y, t) => {
    if (L.solved || jammed(t)) return null;
    if (L.kind === 'seq') {
      let best = -1;
      let bestD = SEQ_HIT;
      for (let i = 0; i < spec.nodes.length; i++) {
        const d = Math.hypot(x - spec.nodes[i].x, y - spec.nodes[i].y);
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best < 0) return null;
      const at = spec.order.indexOf(best);
      if (at >= 0 && at < L.step) return null; // already lit: forgiving
      if (at === L.step) {
        L.step++;
        return L.step === spec.order.length ? solve(t) : tick(t);
      }
      return fumble(t);
    }
    if (L.kind === 'trace') {
      const p = spec.pts[0];
      if (Math.hypot(x - p.x, y - p.y) > SEQ_HIT) return null;
      L.active = true; L.step = 1; L.px = x; L.py = y;
      return tick(t);
    }
    if (L.kind === 'notch') {
      if (Math.hypot(x, y) > 1.25) return null;
      return Math.abs(wrapAngle(L.spinnerAngle(t) - L.notch)) <= spec.half ? solve(t) : fumble(t);
    }
    if (L.kind === 'dial') {
      const d = Math.hypot(x, y);
      if (d > 1.3) return null;
      L.grab = true; L.lastA = Math.atan2(y, x); L.px = x; L.py = y;
      return null;
    }
    if (L.kind === 'switch') {
      if (Math.abs(y) > 0.85) return null;
      const i = Math.floor((x + (SWITCH_COUNT * SWITCH_GAP) / 2) / SWITCH_GAP);
      if (i < 0 || i >= SWITCH_COUNT) return null;
      if (L.bits[i]) { L.bits[i] = false; return fumble(t); }
      L.bits[i] = true;
      return L.bits.every(Boolean) ? solve(t) : tick(t);
    }
    return null;
  };

  L.move = (x, y, t) => {
    if (L.solved) return null;
    if (L.kind === 'trace' && L.active) {
      const pts = spec.pts;
      let stray = Infinity;
      for (let i = 0; i < pts.length - 1; i++) stray = Math.min(stray, segDist(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y));
      let result = null;
      // Sweep the movement segment so a fast finger cannot skip a waypoint.
      while (L.step < pts.length && segDist(pts[L.step].x, pts[L.step].y, L.px, L.py, x, y) <= TRACE_REACH) {
        L.step++;
        result = tick(t);
      }
      L.px = x; L.py = y;
      if (L.step >= pts.length) { L.active = false; return solve(t); }
      if (stray > TRACE_STRAY) return fumble(t);
      return result;
    }
    if (L.kind === 'dial' && L.grab) {
      L.px = x; L.py = y;
      if (Math.hypot(x, y) < 0.12) return null;
      const a = Math.atan2(y, x);
      L.angle += wrapAngle(a - L.lastA);
      L.lastA = a;
      const inside = Math.abs(L.dialError()) <= spec.tol;
      if (inside !== L.inside) { L.inside = inside; if (inside) return tick(t); }
    }
    return null;
  };

  L.up = (x, y, t) => {
    if (L.solved) return null;
    if (L.kind === 'trace' && L.active) return fumble(t);
    if (L.kind === 'dial' && L.grab) {
      L.grab = false;
      if (Math.abs(L.dialError()) <= spec.tol) return solve(t);
      // Only count a real attempt as a fumble, not a stray tap.
      return Math.abs(wrapAngle(L.angle - spec.start)) > 0.2 ? fumble(t) : null;
    }
    return null;
  };

  return L;
}

/**
 * A perfect run for a lock, as a list of pointer steps with delays. Used by
 * the tests (and handy as documentation of what "solving" means).
 */
export function idealInput(spec) {
  const steps = [];
  if (spec.kind === 'seq') {
    for (const i of spec.order) steps.push({ type: 'down', x: spec.nodes[i].x, y: spec.nodes[i].y, dt: 200 });
  } else if (spec.kind === 'trace') {
    steps.push({ type: 'down', x: spec.pts[0].x, y: spec.pts[0].y, dt: 200 });
    for (let i = 1; i < spec.pts.length; i++) {
      const a = spec.pts[i - 1];
      const b = spec.pts[i];
      for (let k = 1; k <= 4; k++) steps.push({ type: 'move', x: a.x + ((b.x - a.x) * k) / 4, y: a.y + ((b.y - a.y) * k) / 4, dt: 40 });
    }
    steps.push({ type: 'up', x: spec.pts.at(-1).x, y: spec.pts.at(-1).y, dt: 20 });
  } else if (spec.kind === 'notch') {
    const dir = Math.sign(spec.speed);
    let gap = wrapAngle(spec.notch - spec.start) * dir;
    if (gap < 0) gap += TAU;
    steps.push({ type: 'down', x: 0, y: 0, dt: (gap / (TAU * Math.abs(spec.speed))) * 1000 });
  } else if (spec.kind === 'dial') {
    const turn = wrapAngle(spec.target - spec.start);
    const a0 = 0.4;
    steps.push({ type: 'down', x: Math.cos(a0) * 0.8, y: Math.sin(a0) * 0.8, dt: 150 });
    for (let k = 1; k <= 10; k++) {
      const a = a0 + (turn * k) / 10;
      steps.push({ type: 'move', x: Math.cos(a) * 0.8, y: Math.sin(a) * 0.8, dt: 50 });
    }
    steps.push({ type: 'up', x: 0, y: 0, dt: 30 });
  } else if (spec.kind === 'switch') {
    spec.bits.forEach((up, i) => {
      if (!up) steps.push({ type: 'down', x: (i + 0.5) * SWITCH_GAP - (SWITCH_COUNT * SWITCH_GAP) / 2, y: 0, dt: 220 });
    });
  }
  return steps;
}
