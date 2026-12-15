// Don't Wake Grumbo: the rules. Pure logic: no DOM, no clock, no network.
// Randomness is always passed in.

import { TUNING, TRICKS } from './tuning.mjs';

/** Small seeded generator (mulberry32) so matches and tests are repeatable. */
export function makeRng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const jitter = (rng, amount) => 1 + (rng() * 2 - 1) * amount;

export function startingDepth(players, sleeper = 'normal') {
  const scale = TUNING.SLEEPER[sleeper] ?? 1;
  return (TUNING.DEPTH_BASE + TUNING.DEPTH_PER_PLAYER * players) * scale;
}

export function cleanSettings(raw = {}) {
  const rounds = TUNING.ROUNDS_OPTIONS.includes(raw.rounds) ? raw.rounds : TUNING.ROUNDS_DEFAULT;
  const sleeper = Object.hasOwn(TUNING.SLEEPER, raw.sleeper) ? raw.sleeper : 'normal';
  return { rounds, sleeper };
}

/**
 * A fresh match. `ids` is the seating order and never changes: a player who
 * drops keeps the seat and simply stops choosing.
 */
export function createMatch({ ids, rounds, sleeper, rng }) {
  const settings = cleanSettings({ rounds, sleeper });
  const players = {};
  for (const id of ids) players[id] = { sack: 0, bank: 0, lullaby: true, blame: true };
  const base = startingDepth(ids.length, settings.sleeper);
  return {
    ids: [...ids],
    rounds: settings.rounds,
    sleeper: settings.sleeper,
    round: 0, // index of the round being chosen; === rounds once the match is over
    base,
    depth: base * jitter(rng, TUNING.DEPTH_JITTER),
    wakes: 0,
    players,
  };
}

export const isFinalRound = (match) => match.round === match.rounds - 1;
export const isOver = (match) => match.round >= match.rounds;

/** 0 deep asleep, 1 dozing, 2 restless, 3 one eye open. All anyone ever sees. */
export function moodOf(match, depth = match.depth) {
  const each = depth / match.ids.length;
  const [deep, dozing, restless] = TUNING.MOOD_AT;
  if (each > deep) return 0;
  if (each > dozing) return 1;
  if (each > restless) return 2;
  return 3;
}

export const HOME = Object.freeze({ grab: 0, trick: null, target: null });

/**
 * Validate a raw choice from the wire for one seat. Returns a clean choice or
 * null. `grab` 0 is "tiptoe home". A trick must still be unused, one a round,
 * and a blame needs another seat as its target.
 */
export function cleanChoice(match, id, raw) {
  if (!raw || typeof raw !== 'object' || isOver(match)) return null;
  const seat = match.players[id];
  if (!seat) return null;
  const grab = raw.grab;
  if (!Number.isInteger(grab) || grab < 0 || grab > TUNING.MAX_GRAB) return null;
  let trick = raw.trick ?? null;
  let target = null;
  if (trick !== null) {
    if (!TRICKS.includes(trick) || !seat[trick]) return null;
    if (trick === 'blame') {
      if (typeof raw.target !== 'string' || raw.target === id || !match.players[raw.target]) return null;
      target = raw.target;
    }
  }
  return { grab, trick, target };
}

/**
 * Play one round. `choices` maps seat id to a clean choice; missing seats go
 * home (the safe default). Mutates `match` and returns everything that
 * happened, in the order the reveal will tell it.
 */
export function resolveRound(match, choices, rng) {
  if (isOver(match)) throw new Error('match is over');
  const final = isFinalRound(match);
  const moodBefore = moodOf(match);
  const before = {};
  for (const id of match.ids) before[id] = { sack: match.players[id].sack, bank: match.players[id].bank };

  const entries = match.ids.map((id, seat) => {
    const choice = cleanChoice(match, id, choices?.[id]) ?? HOME;
    return { id, seat, ...choice, noise: 0, banked: 0, tie: rng() };
  });

  // 1. Tricks are spent whether or not they end up mattering.
  const lullabies = [];
  const blames = [];
  for (const e of entries) {
    if (e.trick === 'lullaby') { match.players[e.id].lullaby = false; lullabies.push(e.id); }
    if (e.trick === 'blame') { match.players[e.id].blame = false; blames.push({ by: e.id, on: e.target, hit: false }); }
  }

  // 2. Anyone going home banks before a single treat is touched.
  for (const e of entries) {
    if (e.grab !== 0) continue;
    const seat = match.players[e.id];
    e.banked = seat.sack;
    seat.bank += seat.sack;
    seat.sack = 0;
  }

  // 3. Hands go in smallest first, greediest last. Ties go in a random order.
  const grabbers = entries.filter((e) => e.grab > 0).sort((a, b) => a.grab - b.grab || a.tie - b.tie);
  const soothe = lullabies.length * (TUNING.LULLABY_BASE + TUNING.LULLABY_PER_PLAYER * match.ids.length);
  const loud = final ? TUNING.DAWN_NOISE : 1;
  let noise = 0;
  const moodTrack = [];
  for (const e of grabbers) {
    e.noise = TUNING.NOISE[e.grab] * jitter(rng, TUNING.NOISE_JITTER) * loud;
    noise += e.noise;
    match.players[e.id].sack += e.grab;
    moodTrack.push(moodOf(match, Math.max(0, match.depth - Math.max(0, noise - soothe))));
  }
  const heard = Math.max(0, noise - soothe);

  // 4. Does he wake?
  const woke = heard > 0 && heard >= match.depth;
  const top = grabbers.length ? grabbers[grabbers.length - 1].grab : 0;
  const greediest = grabbers.filter((e) => e.grab === top).map((e) => e.id);
  const losers = [];
  const spared = [];
  if (woke) {
    match.wakes += 1;
    const framers = new Set(blames.map((b) => b.by));
    const taken = new Map(); // id -> why
    for (const id of greediest) {
      if (framers.has(id)) spared.push(id); else taken.set(id, 'greedy');
    }
    for (const b of blames) {
      b.hit = match.players[b.on].sack > 0; // someone already home has nothing to take
      if (b.hit && !taken.has(b.on)) taken.set(b.on, 'blamed');
    }
    for (const id of match.ids) {
      if (!taken.has(id)) continue;
      const seat = match.players[id];
      losers.push({ id, lost: seat.sack, why: taken.get(id) });
      seat.sack = 0;
    }
    match.depth = match.base * TUNING.RESETTLE * jitter(rng, TUNING.DEPTH_JITTER);
  } else {
    match.depth = match.depth - heard + TUNING.SETTLE_PER_PLAYER * match.ids.length;
  }

  // 5. Dawn: whoever is still holding a sack after the last round got away.
  const escaped = [];
  if (final) {
    for (const id of match.ids) {
      const seat = match.players[id];
      if (seat.sack > 0) { escaped.push({ id, banked: seat.sack }); seat.bank += seat.sack; seat.sack = 0; }
    }
  }

  const after = {};
  for (const id of match.ids) after[id] = { sack: match.players[id].sack, bank: match.players[id].bank };
  const outcome = {
    round: match.round,
    final,
    homes: entries.filter((e) => e.grab === 0).map((e) => ({ id: e.id, banked: e.banked })),
    grabs: grabbers.map((e, i) => ({ id: e.id, n: e.grab, mood: moodTrack[i] })),
    lullabies,
    blames,
    woke,
    greediest,
    losers,
    spared,
    escaped,
    moodBefore,
    moodAfter: moodOf(match),
    before,
    after,
  };
  match.round += 1;
  return outcome;
}

/** Best bank first. Equal banks share a rank. */
export function standings(match) {
  const rows = match.ids.map((id, seat) => ({ id, seat, bank: match.players[id].bank, sack: match.players[id].sack }));
  rows.sort((a, b) => b.bank - a.bank || b.sack - a.sack || a.seat - b.seat);
  let rank = 0;
  rows.forEach((row, i) => {
    if (i === 0 || row.bank !== rows[i - 1].bank) rank = i + 1;
    row.rank = rank;
  });
  return rows;
}

export function winners(match) {
  return standings(match).filter((row) => row.rank === 1).map((row) => row.id);
}

/** What every player may know: no depth, no pending choices. */
export function publicView(match) {
  const players = {};
  for (const id of match.ids) players[id] = { ...match.players[id] };
  return {
    ids: [...match.ids],
    round: match.round,
    rounds: match.rounds,
    final: isFinalRound(match),
    over: isOver(match),
    mood: moodOf(match),
    wakes: match.wakes,
    players,
  };
}
