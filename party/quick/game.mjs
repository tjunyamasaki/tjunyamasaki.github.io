// Authoritative rules for Quick, Quick! Pure logic: no DOM, no network, time
// and randomness injected. The host (or solo) owns one of these; every screen
// renders from the snapshots it publishes.
//
// A match is a list of challenges. For each one the host publishes the
// challenge id, seed, params and a start time on the shared clock a few
// seconds ahead. Phones play locally and report once; the host checks the
// report is plausible, and when everyone is in (or the deadline passes) it
// ranks the round. Anyone who did not report scores as a no-show, so a
// dropped phone never stalls the match.

import { CHALLENGES, CHALLENGE_IDS, rankRound } from './challenges.mjs';
import { mulberry32, rngFrom, hashString, clamp } from './rng.mjs';

export const LENGTHS = { short: 5, classic: 7, long: 9 };
export const BOT_LEVELS = ['chill', 'sharp'];

export const TIMING = {
  intro: 3900, // snapshot -> challenge start (title card, then 3-2-1)
  grace: 1300, // after a challenge ends, how long late reports are still accepted
  early: 650, // beat between the last report and the results
  minPlay: 900, // never cut to results sooner than this after the start
  flash: 4200, // round ranking on screen
  table: 3600, // then the league table
  finalFlash: 5200, // last round: ranking, then straight to the podium
  progressEvery: 250,
};

// ───────────────────────── bots ─────────────────────────

/** Skill traits are 0..1: speed (reflex, mashing), steady (precision), focus (judgement), nerve (how far they push), jumpy (false starts). */
export const BOTS = [
  { key: 'turbo', name: 'Turbo', blurb: 'Fast. Too fast.', avatar: { f: 2, c: 0 }, skill: { speed: 0.95, steady: 0.35, focus: 0.45, nerve: 0.95, jumpy: 0.9 } },
  { key: 'nana', name: 'Nana Bea', blurb: 'Slow hands, perfect timing.', avatar: { f: 5, c: 1 }, skill: { speed: 0.2, steady: 0.9, focus: 0.85, nerve: 0.35, jumpy: 0.02 } },
  { key: 'wobbles', name: 'Wobbles', blurb: 'Nobody knows. Not even Wobbles.', avatar: { f: 6, c: 2 }, wild: true, skill: { speed: 0.5, steady: 0.4, focus: 0.5, nerve: 0.6, jumpy: 0.45 } },
  { key: 'prof', name: 'Prof. Peck', blurb: 'Counts everything twice.', avatar: { f: 3, c: 4 }, skill: { speed: 0.4, steady: 0.72, focus: 0.96, nerve: 0.5, jumpy: 0.05 } },
  { key: 'gus', name: 'Lil Gus', blurb: 'Just happy to be here.', avatar: { f: 1, c: 3 }, skill: { speed: 0.55, steady: 0.5, focus: 0.5, nerve: 0.45, jumpy: 0.2 } },
  { key: 'dot', name: 'Dot', blurb: 'Annoyingly good at this.', avatar: { f: 7, c: 5 }, skill: { speed: 0.75, steady: 0.75, focus: 0.75, nerve: 0.7, jumpy: 0.08 } },
  { key: 'biff', name: 'Biff', blurb: 'All thumbs, no brakes.', avatar: { f: 4, c: 0 }, skill: { speed: 0.88, steady: 0.2, focus: 0.3, nerve: 0.8, jumpy: 0.4 } },
];

const AVERAGE = { speed: 0.5, steady: 0.5, focus: 0.5, nerve: 0.5, jumpy: 0.2 };

/** The skill a bot plays one round with: its profile, nudged by the level, with Wobbles re-rolled every time. */
export function botSkill(avatar, level, r) {
  const profile = BOTS.find((bot) => bot.key === avatar?.bot);
  const base = profile?.skill || AVERAGE;
  const lift = level === 'sharp' ? 0.12 : -0.1;
  const out = {};
  for (const trait of Object.keys(AVERAGE)) {
    let value = base[trait];
    if (profile?.wild) value += r.range(-0.45, 0.45);
    if (trait === 'speed' || trait === 'steady' || trait === 'focus') value += lift;
    out[trait] = clamp(value, 0, 1);
  }
  return out;
}

// ───────────────────────── match set-up ─────────────────────────

/** Draw `n` different challenges, making sure the nerve/judgement ones are represented. */
export function drawOrder(r, n) {
  const pool = r.shuffle(CHALLENGE_IDS);
  const order = pool.slice(0, Math.min(n, pool.length));
  const rest = pool.slice(order.length);
  const brainy = (id) => CHALLENGES[id].kind === 'nerve' || CHALLENGES[id].kind === 'judgement';
  let have = order.filter(brainy).length;
  for (let i = 0; i < order.length && have < 2; i++) {
    if (brainy(order[i])) continue;
    const swap = rest.findIndex(brainy);
    if (swap < 0) break;
    [order[i], rest[swap]] = [rest[swap], order[i]];
    have++;
  }
  return order;
}

/** Positions (1 = leader, ties share) from a totals object, for a list of seat ids. */
export function standings(totals, ids) {
  const sorted = ids.map((id, seat) => ({ id, seat, total: totals[id] || 0 })).sort((a, b) => b.total - a.total || a.seat - b.seat);
  let place = 0;
  return sorted.map((row, i) => {
    if (i === 0 || sorted[i - 1].total !== row.total) place = i + 1;
    return { id: row.id, total: row.total, place };
  });
}

// ───────────────────────── the game ─────────────────────────

export function createGame({ players, broadcast, sendTo = () => {}, now, random = Math.random, lock = () => {}, forceOrder = null }) {
  const state = { phase: 'lobby', settings: { length: 'classic', bots: 'chill' }, match: null };
  // Host-only working data that never leaves this object.
  let order = [];
  let reports = new Map(); // player id -> cleaned result
  let plans = new Map(); // bot id -> { res, at, prog }
  let progress = new Map(); // player id -> 0..1
  let lastProgressAt = 0;
  let lastProgressText = '';
  let allInAt = 0;

  const snapshot = () => ({ t: 'S', phase: state.phase, settings: state.settings, match: state.match });
  const lastSync = new Map();
  const publish = () => broadcast(snapshot());
  const seed32 = () => Math.floor(random() * 4294967296) >>> 0;

  function start() {
    const roster = players();
    const count = LENGTHS[state.settings.length] || LENGTHS.classic;
    const seats = roster.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar ?? null, bot: Boolean(p.bot) }));
    const forced = typeof forceOrder === 'function' ? forceOrder() : forceOrder; // tests and demos can script a match
    order = Array.isArray(forced) && forced.some((id) => CHALLENGES[id]) ? forced.filter((id) => CHALLENGES[id]) : drawOrder(rngFrom(seed32()), count);
    const totals = {};
    for (const seat of seats) totals[seat.id] = 0;
    state.match = { n: order.length, seats, totals, round: null, last: null, podiumAt: 0 };
    lock(true);
    beginRound(0);
  }

  function beginRound(i) {
    const id = order[i];
    const challenge = CHALLENGES[id];
    const seed = seed32();
    const match = state.match;
    const params = challenge.setup(rngFrom(seed), { players: match.seats.length });
    const startAt = now() + TIMING.intro;
    reports = new Map();
    plans = new Map();
    progress = new Map();
    lastProgressAt = 0;
    lastProgressText = '';
    allInAt = 0;
    const present = new Set(players().map((p) => p.id));
    for (const seat of match.seats) {
      if (!seat.bot || !present.has(seat.id)) continue;
      const r = rngFrom(mulberry32((seed ^ hashString(seat.id)) >>> 0));
      const plan = challenge.bot(params, botSkill(seat.avatar, state.settings.bots, r), r);
      plans.set(seat.id, { res: plan.res, at: Math.max(0, plan.at), prog: challenge.progress ? challenge.progress(params, plan.res) : 0 });
    }
    state.phase = 'round';
    match.round = {
      i, id, seed, params, startAt,
      endAt: startAt + challenge.duration,
      deadline: startAt + challenge.duration + TIMING.grace,
      final: i === order.length - 1 && order.length > 1,
      done: [],
    };
    publish();
  }

  function accept(id, raw, elapsed) {
    const round = state.match.round;
    const cleaned = CHALLENGES[round.id].clean(round.params, raw, elapsed);
    if (!cleaned) return false;
    reports.set(id, cleaned);
    round.done.push(id);
    broadcast({ t: 'done', r: round.i, id });
    return true;
  }

  function report(from, msg) {
    if (state.phase !== 'round') return;
    const round = state.match.round;
    if (msg.r !== round.i || reports.has(from)) return;
    const seat = state.match.seats.find((s) => s.id === from);
    if (!seat || seat.bot) return;
    const t = now();
    if (t < round.startAt - 50 || t > round.deadline) return;
    accept(from, msg.d, t - round.startAt);
  }

  function noteProgress(from, msg) {
    if (state.phase !== 'round') return;
    const round = state.match.round;
    if (msg.r !== round.i || typeof msg.v !== 'number' || !(msg.v >= 0 && msg.v <= 1)) return;
    const seat = state.match.seats.find((s) => s.id === from);
    if (!seat || seat.bot || reports.has(from)) return;
    progress.set(from, Math.round(msg.v * 100) / 100);
  }

  function sendProgress(t) {
    const round = state.match.round;
    const elapsed = t - round.startAt;
    const out = {};
    let any = false;
    for (const [id, v] of progress) { out[id] = v; any = true; }
    for (const [id, plan] of plans) {
      if (!plan.prog) continue;
      out[id] = Math.round(plan.prog * clamp(elapsed / Math.max(1, plan.at), 0, 1) * 100) / 100;
      any = true;
    }
    lastProgressAt = t;
    if (!any) return;
    const text = JSON.stringify(out);
    if (text === lastProgressText) return;
    lastProgressText = text;
    broadcast({ t: 'prog', r: round.i, p: out }, { fast: true });
  }

  function finishRound() {
    const match = state.match;
    const round = match.round;
    const t = now();
    const ids = match.seats.map((s) => s.id);
    const results = new Map(ids.map((id) => [id, reports.get(id) ?? null]));
    const rows = rankRound(round.id, round.params, results, { final: round.final });
    const before = {};
    for (const row of standings(match.totals, ids)) before[row.id] = row.place;
    for (const row of rows) match.totals[row.id] = (match.totals[row.id] || 0) + row.pts;
    const last = round.i === match.n - 1;
    match.last = {
      i: round.i, id: round.id, params: round.params, final: round.final, rows, before,
      at: t,
      tableAt: t + (last ? TIMING.finalFlash : TIMING.flash),
      until: t + (last ? TIMING.finalFlash : TIMING.flash + TIMING.table),
    };
    match.round = null;
    state.phase = 'results';
    publish();
  }

  function tick() {
    const t = now();
    if (state.phase === 'round') {
      const round = state.match.round;
      const elapsed = t - round.startAt;
      for (const [id, plan] of plans) {
        if (!reports.has(id) && elapsed >= plan.at) {
          if (!accept(id, plan.res, Math.max(elapsed, plan.at) + 1)) plans.delete(id); // never retry a bad plan
        }
      }
      if (elapsed >= 0 && t - lastProgressAt >= TIMING.progressEvery) sendProgress(t);
      const roster = players();
      const waiting = state.match.seats.some((seat) => {
        if (reports.has(seat.id)) return false;
        if (seat.bot) return plans.has(seat.id);
        const p = roster.find((q) => q.id === seat.id);
        return Boolean(p && p.connected);
      });
      if (!waiting && elapsed >= TIMING.minPlay) {
        if (!allInAt) allInAt = t;
        if (t - allInAt >= TIMING.early) finishRound();
      } else {
        allInAt = 0;
        if (t >= round.deadline) finishRound();
      }
    } else if (state.phase === 'results') {
      const last = state.match.last;
      if (t >= last.until) {
        if (last.i + 1 < state.match.n) beginRound(last.i + 1);
        else { state.phase = 'podium'; state.match.podiumAt = t; publish(); }
      }
    }
  }

  function toLobby() {
    state.phase = 'lobby';
    state.match = null;
    reports = new Map(); plans = new Map(); progress = new Map();
    lock(false);
    publish();
  }

  function intent(msg, from) {
    // Identity is `from` (the connection), never anything in the payload.
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
    const sender = players().find((p) => p.id === from);
    if (!sender) return;
    switch (msg.t) {
      case 'start':
        if (sender.host && state.phase === 'lobby' && players().length >= 2) start();
        break;
      case 'set':
        if (!sender.host || state.phase !== 'lobby') return;
        if (typeof msg.length === 'string' && Object.hasOwn(LENGTHS, msg.length)) state.settings.length = msg.length;
        if (BOT_LEVELS.includes(msg.bots)) state.settings.bots = msg.bots;
        publish();
        break;
      case 'again':
        if (sender.host && state.phase === 'podium') toLobby();
        break;
      case 'sync': { // a player who has no snapshot (it joined, but the first one never arrived) asks again
        const t = now();
        if (t - (lastSync.get(from) ?? -Infinity) < 400) return;
        lastSync.set(from, t);
        sendTo(from, snapshot());
        break;
      }
      case 'r': report(from, msg); break;
      case 'p': noteProgress(from, msg); break;
      default:
    }
  }

  return {
    state,
    intent,
    tick,
    publish,
    /** Full snapshot to one player (joiners and rejoiners). */
    sync: (id) => sendTo(id, snapshot()),
    snapshot,
  };
}
