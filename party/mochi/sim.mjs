// Mochi Bash: the physics of one round. Pure logic: no DOM, no Three.js, no
// clock. The host steps it at 60 Hz; everything random comes from a seed.
//
// World: a round wafer platform in the XZ plane, made of a solid core disc and
// up to three rings of wedge tiles that crumble from the outside in. Mochi are
// circles that slide with drag, bump with momentum transfer and fall once their
// centre is no longer over a tile.

export const DT = 1 / 60;
export const STEP_HZ = 60;
export const BLOB_R = 0.7;
export const CORE_R = 2.0;
export const RING_W = 1.35;
export const RING_SECTORS = [8, 12, 16];
export const RING_OFFSET = [0, 8, 20];
export const TILE_COUNT = 36;
export const TILE_WARN = 1.6; // seconds a tile wobbles before it drops
export const MAX_BLOBS = 8;

export const K_DRAG = 2.0; // 1/s, speed-proportional drag
export const C_FRIC = 2.2; // units/s^2, constant friction so slides end crisply
export const V_MIN = 4.5;
export const V_MAX = 12.5;
export const CD_MIN = 0.5;
export const CD_POWER = 0.4;
export const CD_BUFFER = 0.25; // a launch this close to ready is queued, not lost
export const DASH_TIME = 0.5;
export const DASH_MASS = 1.3;
export const RESTITUTION = 0.8;
export const GRAVITY = 26;
export const BIG_TIME = 7;
export const BIG_SCALE = 1.4;
export const HOT_TIME = 10;
export const HOT_BOOST = 1.4;
export const MALLET_WARN = 1.5;
export const MALLET_FLAT = 1.3;
export const MALLET_WAVE = 3.5;
export const SEED_FLIGHT = 0.7;
export const SEED_CD = 1.0;
export const SEED_RADIUS = 1.05;
export const SEED_PUSH = 2.8;
export const PICKUP_R = 0.45;

export const EV = { HIT: 1, LAUNCH: 2, KO: 3, SLAM: 4, SEED: 5, SEEDHIT: 6, PICKUP: 7, WARN: 8 };
export const PICKUP = { BIG: 0, HOT: 1 };

const TAU = Math.PI * 2;

export const arenaRadius = (rings) => CORE_R + rings * RING_W;
export const launchSpeed = (power) => V_MIN + (V_MAX - V_MIN) * power;
export const launchCooldown = (power) => CD_MIN + CD_POWER * power;

// Slide table: the same integration the step uses, run once from a silly speed
// down to rest, so previews and bots agree with the sim to the centimetre.
const SLIDE_V = [];
const SLIDE_D = [];
{
  let v = 60;
  let d = 0;
  while (v > 0) {
    SLIDE_V.push(v);
    SLIDE_D.push(d);
    v = Math.max(0, v - (K_DRAG * v + C_FRIC) * DT);
    d += v * DT;
  }
  SLIDE_V.push(0);
  SLIDE_D.push(d);
  const total = d;
  for (let i = 0; i < SLIDE_D.length; i++) SLIDE_D[i] = total - SLIDE_D[i];
}

/** How far a blob slides from speed v with nothing in the way. */
export function stopDistance(v) {
  if (!(v > 0)) return 0;
  if (v >= SLIDE_V[0]) return SLIDE_D[0];
  let lo = 0; // SLIDE_V is descending
  let hi = SLIDE_V.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (SLIDE_V[mid] > v) lo = mid; else hi = mid;
  }
  const f = (v - SLIDE_V[hi]) / (SLIDE_V[lo] - SLIDE_V[hi]);
  return SLIDE_D[hi] + (SLIDE_D[lo] - SLIDE_D[hi]) * f;
}

/** Launch power (0..1) whose slide is about `distance` long. */
export function powerForDistance(distance) {
  let lo = 0;
  let hi = 1;
  if (stopDistance(launchSpeed(1)) <= distance) return 1;
  if (stopDistance(launchSpeed(0)) >= distance) return 0;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    if (stopDistance(launchSpeed(mid)) < distance) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rings to start with: a small table for a small party. */
export const ringsFor = (count) => (count <= 5 ? 2 : 3);

/**
 * The schedule of a round, fixed before it starts so every screen can draw the
 * same crumble without per-tile network traffic. Times are in seconds of round
 * time. A tile that is not part of this round's arena has fallAt 0.
 */
export function planRound(seed, count) {
  const rand = mulberry32(seed);
  const rings = ringsFor(count);
  const fallAt = new Array(TILE_COUNT).fill(0);
  const durations = [6, 7, 8];
  let t = 5;
  for (let ring = rings - 1; ring >= 0; ring--) {
    const n = RING_SECTORS[ring];
    const order = [];
    for (let s = 0; s < n; s++) order.push(s);
    for (let s = n - 1; s > 0; s--) {
      const j = Math.floor(rand() * (s + 1));
      const tmp = order[s]; order[s] = order[j]; order[j] = tmp;
    }
    const span = durations[ring];
    for (let k = 0; k < n; k++) fallAt[RING_OFFSET[ring] + order[k]] = Math.round((t + (span * k) / (n - 1)) * 10) / 10;
    t += span + 1.5;
  }
  const galeAt = Math.round((t + 0.5) * 10) / 10;
  const spin = rand() * TAU;
  const spawn = [];
  const radius = arenaRadius(rings) * (count <= 2 ? 0.45 : 0.62);
  for (let i = 0; i < count; i++) {
    const a = spin + (i / count) * TAU;
    spawn.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  }
  return { seed: seed >>> 0, rings, fallAt, galeAt, galeAngle: rand() * TAU, spawn };
}

export function tileIndexAt(x, z, rings) {
  const r2 = x * x + z * z;
  if (r2 <= CORE_R * CORE_R) return -1; // the core
  const ring = Math.floor((Math.sqrt(r2) - CORE_R) / RING_W);
  if (ring >= rings) return -2; // thin air
  const n = RING_SECTORS[ring];
  let a = Math.atan2(z, x);
  if (a < 0) a += TAU;
  let sector = Math.floor((a / TAU) * n);
  if (sector >= n) sector = n - 1;
  return RING_OFFSET[ring] + sector;
}

function makeBlob(index, x, z) {
  return {
    i: index, x, z, y: 0, px: x, pz: z, py: 0, vx: 0, vz: 0, vy: 0,
    alive: true, falling: false, gone: false,
    cd: 0, cdMax: 1, dash: 0, stun: 0, big: 0, hot: 0, r: BLOB_R, queued: null,
    aimA: 0, aimP: 0, hitBy: -1, hitAt: -99, koAt: -1, koBy: -1, seedCd: 0, bashes: 0, safe: false,
  };
}

export function createSim({ seed = 1, count = 2, plan = planRound(seed, count), hazards = true } = {}) {
  const rand = mulberry32((plan.seed ^ 0x9e3779b9) >>> 0);
  const blobs = plan.spawn.slice(0, MAX_BLOBS).map(([x, z], i) => makeBlob(i, x, z));
  const sim = {
    plan, blobs, rings: plan.rings, fallAt: plan.fallAt,
    t: 0, // round time: only advances while live
    n: 0, // steps since creation, countdown included
    live: false, // false during the countdown: nothing moves, aims still show
    over: false, // round decided: round time stops, the winner cannot fall
    mallet: null, // { x, z, t0, t1 }
    pickups: [], seeds: [], events: [],
    wind: { a: plan.galeAngle, s: 0 },
    nextMallet: hazards ? 8 : Infinity,
    nextPickup: hazards ? 6 : Infinity,
    eventId: 0, pickupId: 0,
  };

  const emit = (type, a = 0, b = 0, c = 0, d = 0, e = 0) => {
    sim.events.push({ id: ++sim.eventId, n: sim.n, type, a, b, c, d, e });
  };

  function supported(x, z, lookahead = 0) {
    const idx = tileIndexAt(x, z, sim.rings);
    if (idx === -1) return true;
    if (idx === -2) return false;
    return sim.t + lookahead < sim.fallAt[idx];
  }

  /** Distance along a ray until the floor ends (or is about to), up to `max`. */
  function runway(x, z, dx, dz, max = 14, lookahead = 0) {
    const step = 0.2;
    for (let d = step; d <= max; d += step) if (!supported(x + dx * d, z + dz * d, lookahead)) return d - step;
    return max;
  }

  function fire(b, angle, power) {
    const boost = b.hot > 0 ? HOT_BOOST : 1;
    const speed = launchSpeed(power) * boost;
    b.vx = b.vx * 0.25 + Math.cos(angle) * speed;
    b.vz = b.vz * 0.25 + Math.sin(angle) * speed;
    b.cd = b.cdMax = launchCooldown(power);
    b.dash = DASH_TIME * (b.hot > 0 ? 1.5 : 1);
    b.dashHot = b.hot > 0;
    b.hot = 0;
    b.aimP = 0;
    b.queued = null;
    emit(EV.LAUNCH, b.i, power, boost > 1 ? 1 : 0);
  }

  function launch(i, angle, power) {
    const b = blobs[i];
    if (!b || !sim.live || sim.over || !b.alive || b.stun > 0) return false;
    if (!Number.isFinite(angle) || !Number.isFinite(power)) return false;
    const p = Math.min(1, Math.max(0.05, power));
    if (b.cd > CD_BUFFER) return false;
    if (b.cd > 0) { b.queued = { a: angle, p }; return true; }
    fire(b, angle, p);
    return true;
  }

  function setAim(i, angle, power) {
    const b = blobs[i];
    if (!b || !b.alive || !Number.isFinite(angle) || !Number.isFinite(power)) return;
    b.aimA = angle;
    b.aimP = Math.min(1, Math.max(0, power));
  }

  function throwSeed(i, x, z) {
    const b = blobs[i];
    if (!b || !sim.live || sim.over || b.alive || b.seedCd > 0) return false;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const limit = arenaRadius(sim.rings) + 1;
    const d = Math.hypot(x, z);
    if (d > limit) { x *= limit / d; z *= limit / d; }
    b.seedCd = SEED_CD;
    const land = sim.t + SEED_FLIGHT;
    sim.seeds.push({ x, z, land, from: i });
    emit(EV.SEED, i, x, z, Math.round(SEED_FLIGHT * STEP_HZ));
    return true;
  }

  function knockOut(b) {
    b.alive = false;
    b.falling = true;
    b.vy = 0;
    b.aimP = 0;
    b.queued = null;
    b.koAt = sim.t;
    b.koBy = sim.t - b.hitAt < 3.5 ? b.hitBy : -1;
    if (b.koBy >= 0) blobs[b.koBy].bashes++;
    emit(EV.KO, b.i, b.koBy, b.x, b.z);
  }

  function collide(a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const min = a.r + b.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) return;
    const d = Math.sqrt(d2) || 0.0001;
    const nx = d2 > 0 ? dx / d : 1;
    const nz = d2 > 0 ? dz / d : 0;
    const ma = (a.big > 0 ? 2.2 : 1) * (a.dash > 0 ? (a.dashHot ? 2.6 : DASH_MASS) : 1);
    const mb = (b.big > 0 ? 2.2 : 1) * (b.dash > 0 ? (b.dashHot ? 2.6 : DASH_MASS) : 1);
    const overlap = min - d;
    const total = ma + mb;
    a.x -= nx * overlap * (mb / total); a.z -= nz * overlap * (mb / total);
    b.x += nx * overlap * (ma / total); b.z += nz * overlap * (ma / total);
    const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    if (rv >= 0) return;
    const j = (-(1 + RESTITUTION) * rv) / (1 / ma + 1 / mb);
    const an = a.vx * nx + a.vz * nz; // who was driving into whom
    const bn = -(b.vx * nx + b.vz * nz);
    a.vx -= (j / ma) * nx; a.vz -= (j / ma) * nz;
    b.vx += (j / mb) * nx; b.vz += (j / mb) * nz;
    const strength = -rv;
    if (strength > 1.2) {
      // The slower party is the victim: a short daze so a big hit means something.
      const daze = Math.min(0.3, 0.08 + strength * 0.016);
      if (an >= bn) { b.cd = Math.max(b.cd, daze); b.cdMax = Math.max(b.cdMax, b.cd); b.queued = null; }
      if (bn >= an) { a.cd = Math.max(a.cd, daze); a.cdMax = Math.max(a.cdMax, a.cd); a.queued = null; }
      a.hitBy = b.i; a.hitAt = sim.t;
      b.hitBy = a.i; b.hitAt = sim.t;
      emit(EV.HIT, (a.x + b.x) / 2, (a.z + b.z) / 2, strength, a.i, b.i);
    }
  }

  function scheduleMallet() {
    const alive = blobs.filter((b) => b.alive);
    if (alive.length < 2) return;
    // Aim at the busiest blob: the one with the closest neighbour.
    let pick = alive[Math.floor(rand() * alive.length)];
    if (rand() < 0.6) {
      let best = Infinity;
      for (const a of alive) for (const b of alive) {
        if (a === b) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < best) { best = d; pick = a; }
      }
    }
    let x = pick.x + pick.vx * 0.3 + (rand() - 0.5) * 1.2;
    let z = pick.z + pick.vz * 0.3 + (rand() - 0.5) * 1.2;
    const limit = Math.max(0.5, arenaRadius(sim.rings) - 1);
    const d = Math.hypot(x, z);
    if (d > limit) { x *= limit / d; z *= limit / d; }
    sim.mallet = { x, z, t0: sim.t, t1: sim.t + MALLET_WARN, done: false };
    emit(EV.WARN, x, z);
  }

  function slam(m) {
    m.done = true;
    for (const b of blobs) {
      if (!b.alive) continue;
      let dx = b.x - m.x;
      let dz = b.z - m.z;
      let d = Math.hypot(dx, dz);
      if (d < 0.05) { const a = rand() * TAU; dx = Math.cos(a); dz = Math.sin(a); d = 1; b.x += dx * 0.01; }
      const nx = dx / d;
      const nz = dz / d;
      const dist = Math.hypot(b.x - m.x, b.z - m.z);
      if (dist < MALLET_FLAT + b.r * 0.4) {
        b.stun = 1.0; b.queued = null; b.aimP = 0;
        b.vx = b.vx * 0.3 + nx * 3; b.vz = b.vz * 0.3 + nz * 3;
      } else if (dist < MALLET_WAVE) {
        const f = 1 - (dist - MALLET_FLAT) / (MALLET_WAVE - MALLET_FLAT);
        const push = (2.5 + 8.5 * f) / (b.big > 0 ? 1.6 : 1);
        b.vx += nx * push; b.vz += nz * push;
      }
    }
    emit(EV.SLAM, m.x, m.z);
  }

  function spawnPickup() {
    for (let tries = 0; tries < 12; tries++) {
      const a = rand() * TAU;
      const r = Math.sqrt(rand()) * (arenaRadius(sim.rings) - 0.5);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (!supported(x, z, 5)) continue;
      if (blobs.some((b) => b.alive && Math.hypot(b.x - x, b.z - z) < 1.4)) continue;
      sim.pickups.push({ id: ++sim.pickupId, type: rand() < 0.5 ? PICKUP.BIG : PICKUP.HOT, x, z, born: sim.t });
      return;
    }
  }

  function step() {
    sim.n++;
    for (const b of blobs) { b.px = b.x; b.pz = b.z; b.py = b.y; }
    if (!sim.live) return;
    if (!sim.over) sim.t += DT; // round time (crumble, hazards) freezes once decided
    const t = sim.t;

    // The gale: a slowly turning wind that only gets stronger, so no round can stall.
    const wind = sim.wind;
    if (!sim.over && t > plan.galeAt) {
      const g = t - plan.galeAt;
      wind.s = Math.min(40, 1.5 + g * 1.5);
      wind.a = plan.galeAngle + g * 0.45;
    } else {
      wind.s = 0;
    }
    const wx = Math.cos(wind.a) * wind.s;
    const wz = Math.sin(wind.a) * wind.s;

    for (const b of blobs) {
      if (b.seedCd > 0) b.seedCd -= DT;
      if (b.gone) continue;
      if (b.falling) {
        b.vy -= GRAVITY * DT;
        b.y += b.vy * DT;
        b.x += b.vx * DT;
        b.z += b.vz * DT;
        b.vx *= 0.992; b.vz *= 0.992;
        if (b.y < -16) { b.gone = true; b.falling = false; }
        continue;
      }
      if (!b.alive) continue;
      if (b.cd > 0) b.cd = Math.max(0, b.cd - DT);
      if (b.dash > 0) b.dash = Math.max(0, b.dash - DT);
      if (b.stun > 0) b.stun = Math.max(0, b.stun - DT);
      if (b.big > 0) { b.big = Math.max(0, b.big - DT); }
      if (b.hot > 0) b.hot = Math.max(0, b.hot - DT);
      const targetR = BLOB_R * (b.big > 0 ? BIG_SCALE : 1);
      b.r += (targetR - b.r) * 0.2;
      if (b.queued && b.cd <= 0 && b.stun <= 0) fire(b, b.queued.a, b.queued.p);

      let speed = Math.hypot(b.vx, b.vz);
      const drag = b.safe ? 6 : K_DRAG;
      if (speed > 0.0001) {
        const next = Math.max(0, speed - (drag * speed + C_FRIC) * DT);
        const k = next / speed;
        b.vx *= k; b.vz *= k;
        speed = next;
      }
      if (wind.s > 0 && (speed > 0.0001 || wind.s > C_FRIC)) {
        const eff = speed > 0.0001 ? wind.s : wind.s - C_FRIC;
        b.vx += (wx / wind.s) * eff * DT;
        b.vz += (wz / wind.s) * eff * DT;
      }
      b.x += b.vx * DT;
      b.z += b.vz * DT;
    }

    for (let i = 0; i < blobs.length; i++) {
      const a = blobs[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < blobs.length; j++) if (blobs[j].alive) collide(a, blobs[j]);
    }

    if (!sim.over) {
      // Pickups.
      for (let k = sim.pickups.length - 1; k >= 0; k--) {
        const p = sim.pickups[k];
        if (!supported(p.x, p.z)) { sim.pickups.splice(k, 1); continue; }
        for (const b of blobs) {
          if (!b.alive || Math.hypot(b.x - p.x, b.z - p.z) > b.r + PICKUP_R) continue;
          if (p.type === PICKUP.BIG) b.big = BIG_TIME; else b.hot = HOT_TIME;
          emit(EV.PICKUP, b.i, p.type, p.x, p.z);
          sim.pickups.splice(k, 1);
          break;
        }
      }
      if (t >= sim.nextPickup) {
        if (sim.pickups.length < 2) spawnPickup();
        sim.nextPickup = t + 6 + rand() * 3;
      }

      // The mallet.
      const m = sim.mallet;
      if (m && !m.done && t >= m.t1) slam(m);
      if (t >= sim.nextMallet && (!m || m.done)) {
        scheduleMallet();
        sim.nextMallet = t + Math.max(3.2, 6.5 - t * 0.09) + rand() * 1.2;
      }

      // Sesame seeds thrown by the knocked-out.
      for (let k = sim.seeds.length - 1; k >= 0; k--) {
        const s = sim.seeds[k];
        if (t < s.land) continue;
        sim.seeds.splice(k, 1);
        for (const b of blobs) {
          if (!b.alive) continue;
          const dx = b.x - s.x;
          const dz = b.z - s.z;
          const d = Math.hypot(dx, dz);
          if (d > SEED_RADIUS) continue;
          const nx = d > 0.01 ? dx / d : 1;
          const nz = d > 0.01 ? dz / d : 0;
          b.vx += nx * SEED_PUSH; b.vz += nz * SEED_PUSH;
        }
        emit(EV.SEEDHIT, s.x, s.z);
      }
    }

    // Anyone whose centre has left the floor is out.
    for (const b of blobs) {
      if (!b.alive || supported(b.x, b.z)) continue;
      if (b.safe) { b.x = b.px; b.z = b.pz; b.vx = 0; b.vz = 0; continue; }
      knockOut(b);
    }
  }

  /** Round decided: freeze the hazards and keep the winner on the table. */
  function settle(winner) {
    sim.over = true;
    sim.seeds.length = 0;
    if (sim.mallet && !sim.mallet.done) sim.mallet = null;
    const b = blobs[winner];
    if (b) { b.safe = true; b.queued = null; b.aimP = 0; }
  }

  const drainEvents = () => sim.events.splice(0);
  const aliveCount = () => { let n = 0; for (const b of blobs) if (b.alive) n++; return n; };

  return Object.assign(sim, { step, launch, setAim, throwSeed, settle, supported, runway, drainEvents, aliveCount, rand });
}
