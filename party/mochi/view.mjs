// What a screen draws: one plain "view" of the round, refreshed every frame.
// The host fills it straight from its sim (no added latency); guests fill it
// from the snapshot stream, drawn a little in the past so there are always two
// snapshots to blend between. Pure logic: no DOM, no Three.js.

import { BLOB_FIELDS, FLAG } from './game.mjs';
import { MAX_BLOBS, STEP_HZ } from './sim.mjs';

export const DELAY_STEPS = 6; // guests draw 100 ms behind the newest snapshot
const EXTRAPOLATE_STEPS = 9;
const RATE = STEP_HZ / 1000; // steps per millisecond

export function createView() {
  const blobs = [];
  for (let i = 0; i < MAX_BLOBS; i++) {
    blobs.push({ x: 0, z: 0, y: 0, vx: 0, vz: 0, alive: false, falling: false, gone: false, stun: false, dash: false, big: false, hot: false, safe: false, cd: 0, aimA: 0, aimP: 0 });
  }
  const pickups = [];
  for (let i = 0; i < 4; i++) pickups.push({ id: 0, type: 0, x: 0, z: 0 });
  return { active: false, round: 0, time: 0, steps: 0, count: 0, blobs, mallet: { on: false, x: 0, z: 0, t0: 0, t1: 0 }, pickups, pickupCount: 0, windA: 0, windS: 0 };
}

/** Host and solo: copy the sim, blending the last step for display rates above 60 Hz. */
export function viewFromSim(view, sim, round, alpha) {
  view.active = true;
  view.round = round;
  view.time = sim.t;
  view.steps = sim.n;
  view.count = sim.blobs.length;
  for (let i = 0; i < sim.blobs.length; i++) {
    const b = sim.blobs[i];
    const v = view.blobs[i];
    v.x = b.px + (b.x - b.px) * alpha;
    v.z = b.pz + (b.z - b.pz) * alpha;
    v.y = b.py + (b.y - b.py) * alpha;
    v.vx = b.vx; v.vz = b.vz;
    v.alive = b.alive; v.falling = b.falling; v.gone = b.gone;
    v.stun = b.stun > 0; v.dash = b.dash > 0; v.big = b.big > 0;
    v.hot = b.hot > 0 || (b.dash > 0 && Boolean(b.dashHot)); v.safe = b.safe;
    v.cd = b.cd > 0 ? b.cd / b.cdMax : 0;
    v.aimA = b.aimA; v.aimP = b.aimP;
  }
  const m = sim.mallet;
  view.mallet.on = Boolean(m);
  if (m) { view.mallet.x = m.x; view.mallet.z = m.z; view.mallet.t0 = m.t0; view.mallet.t1 = m.t1; }
  view.pickupCount = Math.min(sim.pickups.length, view.pickups.length);
  for (let i = 0; i < view.pickupCount; i++) {
    const p = sim.pickups[i];
    const q = view.pickups[i];
    q.id = p.id; q.type = p.type; q.x = p.x; q.z = p.z;
  }
  view.windA = sim.wind.a;
  view.windS = sim.wind.s;
  return view;
}

const lerpAngle = (a, b, u) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * u;
};

/**
 * Guest side: a short buffer of snapshots and a clock that follows the host's
 * step counter from packet arrival times.
 * @param onEvent (type, a, b, c, d, e) => void, fired when the drawn time reaches the event
 */
export function createFeed(onEvent = () => {}) {
  let snaps = [];
  let round = -1;
  let offset = 0; // host step counter minus local ms * RATE, tracked from the promptest packets
  let hasClock = false;
  let lastEvent = 0;
  let pending = []; // events waiting for the drawn time to reach them

  function reset() {
    snaps = []; round = -1; hasClock = false; lastEvent = 0; pending = [];
  }

  function push(snap, at) {
    if (!snap || !Array.isArray(snap.b) || !Number.isFinite(snap.k) || snap.b.length % BLOB_FIELDS !== 0) return;
    if (snap.r !== round) { reset(); round = snap.r; }
    if (Array.isArray(snap.e)) {
      for (const e of snap.e) {
        if (!Array.isArray(e) || !(e[0] > lastEvent)) continue;
        lastEvent = e[0];
        pending.push(e);
      }
    }
    const newest = snaps[snaps.length - 1];
    if (newest && snap.k <= newest.k) return; // late or duplicate: its events were still worth reading
    snaps.push(snap);
    if (snaps.length > 12) snaps.shift();
    const sample = snap.k - at * RATE;
    if (!hasClock || sample > offset || sample < offset - 40) { offset = sample; hasClock = true; } else offset += (sample - offset) * 0.04;
  }

  function sample(view, at) {
    if (!snaps.length) { view.active = false; return view; }
    const newest = snaps[snaps.length - 1];
    let k = at * RATE + offset - DELAY_STEPS;
    if (k > newest.k + EXTRAPOLATE_STEPS) k = newest.k + EXTRAPOLATE_STEPS;
    let a = snaps[0];
    let b = snaps[0];
    for (let i = snaps.length - 1; i >= 0; i--) {
      if (snaps[i].k <= k) { a = snaps[i]; b = snaps[Math.min(i + 1, snaps.length - 1)]; break; }
    }
    let u = 0;
    let ahead = 0; // seconds past the newest snapshot
    if (b !== a) u = Math.min(1, Math.max(0, (k - a.k) / (b.k - a.k)));
    else if (k > a.k) ahead = (k - a.k) / STEP_HZ;
    const same = a.b.length === b.b.length;
    if (!same) { b = a; u = 0; }

    view.active = true;
    view.round = round;
    view.steps = k;
    view.time = (a.q + (b.q - a.q) * u) / STEP_HZ + (a.q > 0 && b === a ? ahead : 0);
    view.count = Math.min(MAX_BLOBS, a.b.length / BLOB_FIELDS);
    for (let i = 0; i < view.count; i++) {
      const o = i * BLOB_FIELDS;
      const v = view.blobs[i];
      const flags = a.b[o + 5];
      v.vx = a.b[o + 3] / 10; v.vz = a.b[o + 4] / 10;
      v.x = (a.b[o] + (b.b[o] - a.b[o]) * u) / 100;
      v.z = (a.b[o + 1] + (b.b[o + 1] - a.b[o + 1]) * u) / 100;
      v.y = (a.b[o + 2] + (b.b[o + 2] - a.b[o + 2]) * u) / 100;
      v.alive = Boolean(flags & FLAG.ALIVE); v.falling = Boolean(flags & FLAG.FALLING); v.gone = Boolean(flags & FLAG.GONE);
      v.stun = Boolean(flags & FLAG.STUN); v.dash = Boolean(flags & FLAG.DASH); v.big = Boolean(flags & FLAG.BIG);
      v.hot = Boolean(flags & FLAG.HOT); v.safe = Boolean(flags & FLAG.SAFE);
      if (ahead > 0 && v.alive) { v.x += v.vx * ahead; v.z += v.vz * ahead; }
      v.cd = (a.b[o + 6] + (b.b[o + 6] - a.b[o + 6]) * u) / 20;
      v.aimP = (a.b[o + 8] + (b.b[o + 8] - a.b[o + 8]) * u) / 20;
      v.aimA = lerpAngle(a.b[o + 7] / 100, b.b[o + 7] / 100, u);
    }
    const h = a.h;
    view.mallet.on = Array.isArray(h);
    if (h) { view.mallet.x = h[0] / 100; view.mallet.z = h[1] / 100; view.mallet.t0 = h[2] / STEP_HZ; view.mallet.t1 = h[3] / STEP_HZ; }
    const p = Array.isArray(a.p) ? a.p : null;
    view.pickupCount = p ? Math.min(view.pickups.length, Math.floor(p.length / 4)) : 0;
    for (let i = 0; i < view.pickupCount; i++) {
      const q = view.pickups[i];
      q.id = p[i * 4]; q.type = p[i * 4 + 1]; q.x = p[i * 4 + 2] / 100; q.z = p[i * 4 + 3] / 100;
    }
    view.windA = a.w ? a.w[0] / 100 : 0;
    view.windS = a.w ? a.w[1] / 10 : 0;

    // Release the events the drawn time has reached.
    if (pending.length) {
      let fired = 0;
      for (const e of pending) {
        if (e[2] > k) break;
        onEvent(e[1], e[3], e[4], e[5], e[6], e[7]);
        fired++;
      }
      if (fired) pending.splice(0, fired);
    }
    return view;
  }

  return { push, sample, reset, get size() { return snaps.length; }, get round() { return round; } };
}
