// Mochi Bash: the authoritative match. Pure logic: no DOM, no network, no
// timers. The host calls tick() often; time and randomness are injected.
//
//   lobby -> countdown -> play -> roundEnd -> (countdown ... | matchEnd) -> lobby
//
// Reliable output: the whole public match state, re-published on every change
// (it is a few hundred bytes). Fast output: a snapshot of the blobs about 20
// times a second, self-contained, with the last half second of events riding
// along so a lost packet never loses a bonk.

import { createSim, planRound, DT, EV, MAX_BLOBS } from './sim.mjs';
import { createBot, personaFor, PERSONAS } from './bots.mjs';

export const FLAVOUR_COUNT = 8;
export const STEP_MS = DT * 1000;
export const COUNTDOWN_MS = 3600;
export const ROUND_END_MS = 4600;
export const SNAP_EVERY = 3; // steps: 20 Hz
export const EVENT_KEEP = 30; // steps an event keeps riding in snapshots
export const TARGET_MIN = 1;
export const TARGET_MAX = 7;
const MAX_CATCHUP = 15; // steps per tick; a stalled host slows the game rather than teleporting it

const AUTOPILOT = { ...PERSONAS[4], name: 'autopilot', aggro: 0.45, greed: 0, caution: 1.3 };

/** One flavour per player, first come first served, stable for anyone in `keep`. */
export function assignFlavours(players, keep = {}) {
  const taken = new Set();
  const result = {};
  for (const p of players) {
    const f = keep[p.id];
    if (Number.isInteger(f) && !taken.has(f)) { result[p.id] = f; taken.add(f); }
  }
  for (const p of players) {
    if (p.id in result) continue;
    let f = Number.isInteger(p.avatar?.f) ? ((p.avatar.f % FLAVOUR_COUNT) + FLAVOUR_COUNT) % FLAVOUR_COUNT : 0;
    for (let k = 0; k < FLAVOUR_COUNT && taken.has(f); k++) f = (f + 1) % FLAVOUR_COUNT;
    result[p.id] = f;
    taken.add(f);
  }
  return result;
}

const FLAG = { ALIVE: 1, FALLING: 2, GONE: 4, STUN: 8, DASH: 16, BIG: 32, HOT: 64, SAFE: 128 };
export const BLOB_FIELDS = 9;

/** Compact, self-contained picture of the round for the fast channel. */
export function encodeSnapshot(sim, round, recent) {
  const b = [];
  for (const o of sim.blobs) {
    let flags = 0;
    if (o.alive) flags |= FLAG.ALIVE;
    if (o.falling) flags |= FLAG.FALLING;
    if (o.gone) flags |= FLAG.GONE;
    if (o.stun > 0) flags |= FLAG.STUN;
    if (o.dash > 0) flags |= FLAG.DASH;
    if (o.big > 0) flags |= FLAG.BIG;
    if (o.hot > 0 || (o.dash > 0 && o.dashHot)) flags |= FLAG.HOT;
    if (o.safe) flags |= FLAG.SAFE;
    b.push(
      Math.round(o.x * 100), Math.round(o.z * 100), Math.round(Math.max(-20, o.y) * 100),
      Math.round(o.vx * 10), Math.round(o.vz * 10), flags,
      o.cd > 0 ? Math.max(1, Math.round((o.cd / o.cdMax) * 20)) : 0,
      Math.round(o.aimA * 100), Math.round(o.aimP * 20),
    );
  }
  const snap = { t: 's', r: round, k: sim.n, q: Math.round(sim.t * 60), b };
  const m = sim.mallet;
  if (m) snap.h = [Math.round(m.x * 100), Math.round(m.z * 100), Math.round(m.t0 * 60), Math.round(m.t1 * 60)];
  if (sim.pickups.length) {
    snap.p = [];
    for (const p of sim.pickups) snap.p.push(p.id, p.type, Math.round(p.x * 100), Math.round(p.z * 100));
  }
  if (sim.wind.s > 0) snap.w = [Math.round(sim.wind.a * 100), Math.round(sim.wind.s * 10)];
  if (recent.length) snap.e = recent.map((e) => [e.id, e.type, e.n, round2(e.a), round2(e.b), round2(e.c), round2(e.d), round2(e.e)]);
  return snap;
}
const round2 = (v) => Math.round(v * 100) / 100;

/** Decode a snapshot's blob block into plain objects (allocates: not for hot loops). */
export function decodeBlobs(b) {
  const out = [];
  for (let i = 0; i + BLOB_FIELDS <= b.length; i += BLOB_FIELDS) {
    const flags = b[i + 5];
    out.push({
      x: b[i] / 100, z: b[i + 1] / 100, y: b[i + 2] / 100, vx: b[i + 3] / 10, vz: b[i + 4] / 10,
      alive: Boolean(flags & FLAG.ALIVE), falling: Boolean(flags & FLAG.FALLING), gone: Boolean(flags & FLAG.GONE),
      stun: Boolean(flags & FLAG.STUN), dash: Boolean(flags & FLAG.DASH), big: Boolean(flags & FLAG.BIG),
      hot: Boolean(flags & FLAG.HOT), safe: Boolean(flags & FLAG.SAFE),
      cd: b[i + 6] / 20, aimA: b[i + 7] / 100, aimP: b[i + 8] / 20,
    });
  }
  return out;
}
export { FLAG };

/**
 * @param io.now       () => ms on the room clock
 * @param io.rand      () => 0..1
 * @param io.roster    () => room.players
 * @param io.publish   (state) => void   reliable, to everyone
 * @param io.fast      (snapshot) => void   unreliable, to everyone
 */
export function createGame({ now, rand = Math.random, roster, publish, fast = () => {}, hazards = true }) {
  const state = {
    t: 'm', v: 0, phase: 'lobby', target: 3, round: 0,
    seats: [], scores: {}, bashes: {}, rs: null, out: [], winner: null, nextAt: 0,
    decided: false, standings: null,
  };
  let sim = null;
  let clock = 0; // room time the sim has been stepped up to
  let dirty = false;
  let recent = []; // events of the last EVENT_KEEP steps
  let brains = new Map(); // seat id -> bot brain
  let lastOut = []; // elimination order of the previous round, for tie-breaks

  const publishNow = () => { state.v++; dirty = false; publish(state); };
  const seatOf = (id) => state.seats.findIndex((s) => s.id === id);
  const person = (id) => roster().find((p) => p.id === id);

  function startRound() {
    const players = roster();
    const present = new Set(players.map((p) => p.id));
    const keep = {};
    const seated = [];
    for (const seat of state.seats) if (present.has(seat.id)) { keep[seat.id] = seat.f; seated.push(seat.id); }
    for (const p of players) if (!seated.includes(p.id) && seated.length < MAX_BLOBS) seated.push(p.id);
    const inSeats = seated.map((id) => players.find((p) => p.id === id));
    if (inSeats.length < 2) {
      // Nobody left to bash: close the match with whoever is still here.
      state.seats = state.seats.filter((seat) => present.has(seat.id));
      finishMatch();
      return;
    }
    const flavours = assignFlavours(inSeats, keep);
    state.seats = inSeats.map((p) => ({ id: p.id, f: flavours[p.id], name: p.name, bot: Boolean(p.bot) }));
    for (const id of Object.keys(state.scores)) if (!present.has(id)) { delete state.scores[id]; delete state.bashes[id]; }
    for (const seat of state.seats) { state.scores[seat.id] ??= 0; state.bashes[seat.id] ??= 0; }

    state.round++;
    const seed = Math.floor(rand() * 0xffffffff) >>> 0;
    const plan = planRound(seed, state.seats.length);
    sim = createSim({ plan, hazards });
    const t = now();
    clock = t;
    recent = [];
    brains = new Map();
    state.rs = { seed: plan.seed, rings: plan.rings, fallAt: plan.fallAt, galeAt: plan.galeAt, goAt: t + COUNTDOWN_MS };
    state.out = [];
    state.winner = null;
    state.decided = false;
    state.standings = null;
    state.phase = 'countdown';
    publishNow();
    fast(encodeSnapshot(sim, state.round, recent));
  }

  function endRound() {
    let winnerIndex = sim.blobs.findIndex((b) => b.alive);
    if (winnerIndex < 0) {
      // Everyone left fell in the same breath: the last one to go takes it.
      const last = state.out[state.out.length - 1];
      winnerIndex = last ? seatOf(last.id) : 0;
    }
    sim.settle(winnerIndex);
    const winner = state.seats[winnerIndex];
    state.winner = winner.id;
    state.scores[winner.id] = (state.scores[winner.id] || 0) + 1;
    state.decided = state.scores[winner.id] >= state.target;
    state.phase = 'roundEnd';
    state.nextAt = now() + ROUND_END_MS;
    lastOut = state.out.map((o) => o.id);
    dirty = true;
  }

  function finishMatch() {
    const order = (id) => { const k = lastOut.indexOf(id); return k < 0 ? 99 : k; }; // later out is better
    state.standings = state.seats
      .map((s) => ({ id: s.id, f: s.f, name: s.name, bot: s.bot, wins: state.scores[s.id] || 0, bashes: state.bashes[s.id] || 0 }))
      .sort((a, b) => b.wins - a.wins || b.bashes - a.bashes || order(b.id) - order(a.id));
    state.phase = 'matchEnd';
    state.nextAt = 0;
    sim = null;
    publishNow();
  }

  function toLobby() {
    state.phase = 'lobby';
    state.round = 0;
    state.seats = [];
    state.scores = {};
    state.bashes = {};
    state.rs = null;
    state.out = [];
    state.winner = null;
    state.decided = false;
    state.standings = null;
    sim = null;
    publishNow();
  }

  function intent(msg, from) {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    const sender = person(from);
    if (!sender) return;
    switch (msg.t) {
      case 'start':
        if (!sender.host || state.phase !== 'lobby' || roster().length < 2) return;
        state.scores = {}; state.bashes = {}; state.seats = []; state.round = 0; lastOut = [];
        startRound();
        return;
      case 'cfg':
        if (!sender.host || state.phase !== 'lobby') return;
        if (!Number.isInteger(msg.target) || msg.target < TARGET_MIN || msg.target > TARGET_MAX) return;
        state.target = msg.target;
        publishNow();
        return;
      case 'again':
        if (!sender.host || state.phase !== 'matchEnd') return;
        toLobby();
        return;
      case 'quit': // host abandons the match and returns everyone to the lobby
        if (!sender.host || state.phase === 'lobby') return;
        toLobby();
        return;
      default:
    }
    if (!sim || sender.bot) return;
    const index = seatOf(from);
    if (index < 0) return;
    if (msg.t === 'aim') {
      if (state.phase !== 'countdown' && state.phase !== 'play') return;
      if (typeof msg.a !== 'number' || typeof msg.p !== 'number') return;
      sim.setAim(index, msg.a, msg.p);
    } else if (msg.t === 'go') {
      if (state.phase !== 'play') return;
      if (typeof msg.a !== 'number' || typeof msg.p !== 'number') return;
      if (!Number.isFinite(msg.a) || Math.abs(msg.a) > 7 || !(msg.p >= 0 && msg.p <= 1)) return;
      sim.launch(index, msg.a, msg.p);
    } else if (msg.t === 'seed') {
      if (state.phase !== 'play') return;
      if (typeof msg.x !== 'number' || typeof msg.z !== 'number') return;
      sim.throwSeed(index, msg.x, msg.z);
    }
  }

  function runBots() {
    const players = roster();
    for (let i = 0; i < state.seats.length; i++) {
      const seat = state.seats[i];
      const p = players.find((q) => q.id === seat.id);
      if (!p) continue;
      const auto = p.bot || !p.connected;
      if (!auto) { if (brains.has(seat.id)) { brains.delete(seat.id); sim.setAim(i, 0, 0); } continue; }
      let brain = brains.get(seat.id);
      if (!brain) {
        const persona = p.bot ? personaFor(Number.isInteger(p.avatar?.b) ? p.avatar.b : i) : AUTOPILOT;
        brain = createBot(persona, rand);
        brain.brain.nextThink = sim.t + 0.3 + rand() * 0.6;
        brains.set(seat.id, brain);
      }
      brain.think(sim, i);
    }
  }

  function absorbEvents() {
    const events = sim.drainEvents();
    for (const e of events) {
      recent.push(e);
      if (e.type === EV.KO) {
        const seat = state.seats[e.a];
        const by = e.b >= 0 ? state.seats[e.b] : null;
        if (seat) state.out.push({ id: seat.id, by: by ? by.id : null });
        if (by) state.bashes[by.id] = (state.bashes[by.id] || 0) + 1;
        dirty = true;
      }
    }
    const oldest = sim.n - EVENT_KEEP;
    while (recent.length && recent[0].n < oldest) recent.shift();
    if (recent.length > 24) recent.splice(0, recent.length - 24);
  }

  /** Someone left for good: their mochi pops out of the round. */
  function rosterChanged() {
    if (!sim || (state.phase !== 'play' && state.phase !== 'countdown')) return;
    const present = new Set(roster().map((p) => p.id));
    state.seats.forEach((seat, i) => {
      const b = sim.blobs[i];
      if (present.has(seat.id) || !b.alive) return;
      b.alive = false; b.gone = true; b.koAt = sim.t; b.aimP = 0; b.queued = null;
      state.out.push({ id: seat.id, by: null, left: true });
      dirty = true;
    });
    if (state.phase === 'countdown' && sim.aliveCount() <= 1) { finishMatch(); }
  }

  /** Advance to the room clock. `maxSteps` caps the catch-up after a stall. */
  function tick(maxSteps = MAX_CATCHUP) {
    if (!sim) return;
    const t = now();
    if (state.phase === 'roundEnd' && t >= state.nextAt) {
      if (state.decided) finishMatch(); else startRound();
      return;
    }
    if (state.phase === 'countdown' && t >= state.rs.goAt) {
      sim.live = true;
      state.phase = 'play';
      dirty = true;
    }
    let steps = Math.floor((t - clock) / STEP_MS);
    if (steps > maxSteps) { clock = t - maxSteps * STEP_MS; steps = maxSteps; }
    for (let k = 0; k < steps; k++) {
      clock += STEP_MS;
      if (state.phase === 'play') runBots();
      sim.step();
      absorbEvents();
      if (state.phase === 'play' && sim.aliveCount() <= 1) endRound();
      if (sim.n % SNAP_EVERY === 0) fast(encodeSnapshot(sim, state.round, recent));
    }
    if (dirty) publishNow();
  }

  return {
    state, intent, tick, publishNow, rosterChanged,
    get sim() { return sim; },
    get recent() { return recent; },
    /** 0..1 progress into the current sim step, for smooth host-side drawing. */
    alpha: () => (sim ? Math.min(1, Math.max(0, (now() - clock) / STEP_MS)) : 0),
  };
}
