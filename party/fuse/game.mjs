// Short Fuse: authoritative rules. Pure logic: no DOM, no window, no network.
// The host feeds it intents and calls tick(); it answers with plain JSON
// messages through the injected broadcast/sendTo. Time and randomness are
// injected so the whole thing runs under `node --test`.
//
// What stays on the host and is never published: each charge's fuse deadline
// and the bots' plans. Everything in publicState() is safe for every screen.

import { LOCK_KINDS, JAM_MS } from './locks.mjs';

export const MAX_SEATS = 8;
export const MIN_SEATS = 3;
export const FLIGHT_MS = 520; // a thrown charge is in the air this long
export const CATCH_GRACE_MS = 320; // a charge never blows before it has visibly landed
export const INTRO_MS = 4000; // modifier card + 3-2-1
export const BOOM_MS = 2200; // explosion and "who got it"
export const TALLY_MS = 3000; // between-round scoreboard
export const ABANDON_MS = 3500; // a charge held by a disconnected player burns down fast
export const TAUNT_GAP_MS = 650;
export const SHAKE_GAP_MS = 4000;
export const FUMBLE_GAP_MS = 250;
export const TAUNTS = ['HA', 'BOO', 'TICK', 'OOPS'];

/** Fastest a human could possibly clear each lock. Anything quicker is ignored. */
export const MIN_SOLVE_MS = { seq: 400, trace: 250, notch: 120, dial: 200, switch: 250 };

export const MODS = {
  plain: { name: 'CLEAN RUN', line: 'No tricks. Crack the lock, flick it away.', min: 2 },
  noreturn: { name: 'NO RETURN', line: "You can't throw it back at whoever threw it.", min: 3 },
  twin: { name: 'TWIN CHARGE', line: 'Two charges are live at once.', min: 3 },
  hair: { name: 'HAIR TRIGGER', line: 'Very short fuse. Move.', min: 2 },
  masked: { name: 'MASKED', line: 'Names and sigils hidden. Remember who is where.', min: 3 },
  carousel: { name: 'CAROUSEL', line: 'The ring keeps turning.', min: 2 },
  deadbolt: { name: 'DEADBOLT', line: 'Two locks before every throw.', min: 2 },
  close: { name: 'CLOSE QUARTERS', line: 'Neighbours only.', min: 4 },
};

/** Fuse length range in ms for each kind of round, before the pace setting. */
const FUSE = { normal: [11000, 26000], hair: [4500, 10000], deadbolt: [15000, 32000] };
export const PACES = { quick: 0.72, normal: 1, long: 1.35 };

/** The house bots. `shape`/`col` index the sigil set and palette in the client. */
export const BOT_CAST = [
  { name: 'VOLT', shape: 6, col: 2, react: [170, 380], skill: 0.95, fumble: 0.34, aim: [150, 400], spite: 0.35 },
  { name: 'MOTH', shape: 4, col: 1, react: [420, 820], skill: 1.35, fumble: 0.07, aim: [300, 700], spite: 0.15 },
  { name: 'HEX', shape: 3, col: 0, react: [260, 520], skill: 1.1, fumble: 0.16, aim: [220, 520], spite: 0.92 },
  { name: 'OHM', shape: 7, col: 1, react: [340, 600], skill: 1.15, fumble: 0.12, aim: [260, 560], spite: 0.5 },
  { name: 'NIX', shape: 5, col: 0, react: [150, 900], skill: 1.05, fumble: 0.26, aim: [120, 800], spite: 0.65 },
  { name: 'ZED', shape: 1, col: 2, react: [500, 1050], skill: 1.0, fumble: 0.2, aim: [250, 500], spite: 0.3 },
  { name: 'GRIT', shape: 2, col: 1, react: [300, 520], skill: 1.25, fumble: 0.1, aim: [300, 480], spite: 0.75 },
];
const SOLVE_BASE = { seq: 1150, trace: 950, notch: 820, dial: 1000, switch: 880 };

const int = (v, lo, hi, fallback) => (Number.isInteger(v) && v >= lo && v <= hi ? v : fallback);

/**
 * Give every player a distinct sigil (shape 0-7, colour 0-2), keeping the one
 * they asked for when it is free. Deterministic from roster order, so the lobby
 * (which only has the roster) and the match agree.
 */
export function assignSigils(list) {
  const shapes = new Set();
  const pairs = new Set();
  const out = {};
  // People keep the sigil they picked ahead of bots; with eight shapes and at
  // most eight seats nobody has to share one.
  const ordered = [...list.filter((p) => !p.bot), ...list.filter((p) => p.bot)];
  for (const p of ordered) {
    let h = 0;
    for (const ch of String(p.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    let shape = int(p.avatar?.shape, 0, 7, h % 8);
    let col = int(p.avatar?.col, 0, 2, (h >>> 3) % 3);
    for (let i = 0; i < 8 && shapes.has(shape); i++) shape = (shape + 1) % 8;
    for (let i = 0; i < 24 && pairs.has(shape * 3 + col); i++) {
      shape = (shape + 1) % 8;
      if (i % 8 === 7) col = (col + 1) % 3;
    }
    shapes.add(shape);
    pairs.add(shape * 3 + col);
    out[p.id] = [shape, col];
  }
  return out;
}

const aliveIds = (s) => s.seats.filter((id) => s.pl[id] && !s.pl[id].out);

/**
 * Who may the holder of this charge throw to? Works on the public snapshot, so
 * the host validates with it and every client highlights with it.
 */
export function validTargets(s, chargeId) {
  const c = s.ch?.find((x) => x.id === chargeId);
  if (!c) return [];
  const alive = aliveIds(s);
  const others = alive.filter((id) => id !== c.h);
  if (!others.length) return [];
  let set = others;
  // Two charges never stack on one player while there is anyone else to hit.
  const busy = new Set(s.ch.filter((x) => x.id !== c.id).map((x) => x.h));
  const free = set.filter((id) => !busy.has(id));
  if (free.length) set = free;
  if (s.mod === 'noreturn' && c.f) {
    const kept = set.filter((id) => id !== c.f);
    if (kept.length) set = kept;
  } else if (s.mod === 'close') {
    const at = alive.indexOf(c.h);
    if (at >= 0) {
      const near = new Set([alive[(at + 1) % alive.length], alive[(at - 1 + alive.length) % alive.length]]);
      const kept = set.filter((id) => near.has(id));
      if (kept.length) set = kept;
    }
  }
  return set;
}

export function createGame({ players, broadcast, sendTo = () => {}, now = () => Date.now(), rng = Math.random, addBot = () => null, removeBot = () => {}, lock = () => {} }) {
  const S = {
    ph: 'lobby',
    set: { lives: 2, pace: 'normal' },
    round: 0,
    mod: 'plain',
    seats: [],
    pl: {},
    ch: [], // { id, h, f, t0, dur, open, lk, lockAt, deadline, fuse, plan, abandoned, flares }
    tI: 0,
    tL: 0,
    tN: 0,
    span: 0,
    spin: 0,
    last: null,
    rank: [],
    best: null,
  };
  let chargeSerial = 0;
  let lastKind = '';
  let recentMods = [];
  let lastVictim = '';
  let elimOrder = [];
  let closest = null; // { id, ms }
  const cool = new Map(); // `${id}:${what}` -> last time
  const botState = new Map(); // id -> { prof, nextHeckle }

  const rand = (lo, hi) => lo + rng() * (hi - lo);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const roster = () => players();
  const alive = () => aliveIds(S);

  function publicState() {
    return {
      ph: S.ph,
      set: { ...S.set },
      round: S.round,
      mod: S.mod,
      seats: S.seats.slice(),
      pl: Object.fromEntries(Object.entries(S.pl).map(([id, p]) => [id, { n: p.n, sg: p.sg, bot: p.bot, l: p.l, out: p.out, thr: p.thr, hit: p.hit, fum: p.fum }])),
      ch: S.ch.map((c) => ({ id: c.id, h: c.h, f: c.f, t0: c.t0, dur: c.dur, open: c.open, lk: { ...c.lk }, lockAt: c.lockAt })),
      tI: S.tI,
      tL: S.tL,
      tN: S.tN,
      span: S.span,
      spin: S.spin,
      last: S.last ? { ...S.last } : null,
      rank: S.rank.slice(),
      best: S.best,
    };
  }

  const publish = (...ev) => broadcast(ev.length ? { t: 's', s: publicState(), ev } : { t: 's', s: publicState() });
  const fx = (msg) => broadcast({ t: 'fx', ...msg }, { fast: true });
  const sync = (id) => sendTo(id, { t: 's', s: publicState() });

  function cooled(id, what, gap, t) {
    const key = `${id}:${what}`;
    if (t - (cool.get(key) ?? -1e12) < gap) return false;
    cool.set(key, t);
    return true;
  }

  // ───────────────────────── lobby ─────────────────────────

  function freeBotProfile() {
    const names = new Set(roster().map((p) => p.name));
    return BOT_CAST.find((b) => !names.has(b.name)) || null;
  }

  function addOneBot() {
    if (roster().length >= MAX_SEATS) return false;
    const prof = freeBotProfile();
    if (!prof) return false;
    return Boolean(addBot({ name: prof.name, avatar: { shape: prof.shape, col: prof.col } }));
  }

  function profileOf(id) {
    let state = botState.get(id);
    if (!state) {
      const name = S.pl[id]?.n ?? roster().find((p) => p.id === id)?.name;
      state = { prof: BOT_CAST.find((b) => b.name === name) || BOT_CAST[0], nextHeckle: 0 };
      botState.set(id, state);
    }
    return state;
  }

  function startMatch() {
    // Only people who are actually here get a seat; a lost connection sits
    // this match out and is back in the next lobby.
    const here = () => roster().filter((p) => p.bot || p.connected !== false);
    while (here().length < MIN_SEATS && addOneBot()) { /* fill */ }
    // People before bots: the room lets eight people in on top of any bots,
    // so a full house pushes the bots out rather than a late arrival.
    const people = here().filter((p) => !p.bot).slice(0, MAX_SEATS);
    const keep = new Set(people.map((p) => p.id));
    for (const p of here()) if (p.bot && keep.size < MAX_SEATS) keep.add(p.id);
    const list = here().filter((p) => keep.has(p.id));
    if (list.length < 2) return;
    const sigils = assignSigils(list);
    S.seats = list.map((p) => p.id);
    S.pl = {};
    for (const p of list) S.pl[p.id] = { n: p.name, sg: sigils[p.id], bot: Boolean(p.bot), l: S.set.lives, out: 0, thr: 0, hit: 0, fum: 0 };
    S.round = 0;
    S.rank = [];
    S.best = null;
    S.last = null;
    S.ch = [];
    recentMods = [];
    lastVictim = '';
    lastKind = '';
    elimOrder = [];
    closest = null;
    botState.clear();
    cool.clear();
    lock(true);
    startIntro(now());
  }

  // ───────────────────────── rounds ─────────────────────────

  const humansAlive = () => alive().some((id) => !S.pl[id].bot);

  function chooseMod() {
    if (S.round === 1) return 'plain';
    const n = alive().length;
    const eligible = Object.keys(MODS).filter((k) => k !== 'plain' && n >= MODS[k].min);
    const fresh = eligible.filter((k) => !recentMods.includes(k));
    const pool = fresh.length ? fresh : eligible.filter((k) => k !== recentMods.at(-1));
    return pool.length ? pick(pool) : 'plain';
  }

  function newLock(n, of) {
    const kinds = LOCK_KINDS.filter((k) => k !== lastKind);
    lastKind = pick(kinds);
    return { k: lastKind, seed: Math.floor(rng() * 0x7fffffff), n, of };
  }

  function startIntro(t) {
    S.round++;
    S.mod = chooseMod();
    recentMods.push(S.mod);
    if (recentMods.length > 3) recentMods.shift();
    S.ph = 'intro';
    S.tI = t;
    // With only bots left the match hurries to its end.
    const rush = !humansAlive();
    S.tL = t + (S.round === 1 ? INTRO_MS + 600 : rush ? INTRO_MS - 1400 : INTRO_MS);
    S.tN = S.tL;
    S.spin = S.mod === 'carousel' ? (rng() < 0.5 ? 1 : -1) * ((Math.PI * 2) / 9500) : 0;
    S.last = null;
    const range = FUSE[S.mod] || FUSE.normal;
    const scale = (PACES[S.set.pace] || 1) * (rush ? 0.5 : 1);
    S.span = Math.round(range[1] * scale);
    const locks = S.mod === 'deadbolt' ? 2 : 1;
    const ids = alive();
    const count = S.mod === 'twin' && ids.length >= 3 ? 2 : 1;
    let pool = ids.filter((id) => id !== lastVictim);
    if (pool.length < count) pool = ids.slice();
    S.ch = [];
    for (let i = 0; i < count; i++) {
      const holder = pool.splice(Math.floor(rng() * pool.length), 1)[0];
      const fuse = Math.round(rand(range[0], range[1]) * scale);
      const flares = [];
      for (let k = 0, n = Math.floor(rng() * 3); k < n; k++) flares.push(S.tL + fuse * rand(0.3, 0.9));
      flares.sort((a, b) => a - b);
      S.ch.push({
        id: ++chargeSerial, h: holder, f: null, t0: S.tL, dur: FLIGHT_MS, open: false,
        lk: newLock(1, locks), lockAt: S.tL + FLIGHT_MS, deadline: S.tL + fuse, fuse, plan: null, abandoned: false, flares,
      });
    }
    publish({ k: 'intro' });
  }

  function isConnected(id) {
    const p = roster().find((x) => x.id === id);
    return Boolean(p && p.connected !== false);
  }

  function explode(c, t) {
    const victim = c.h;
    const p = S.pl[victim];
    S.ch = S.ch.filter((x) => x !== c);
    p.l = Math.max(0, p.l - 1);
    p.hit++;
    const out = p.l === 0;
    if (out) { p.out = S.round; elimOrder.push(victim); }
    lastVictim = victim;
    S.last = { v: victim, by: c.f, out, c: c.id };
    const ev = [{ k: 'boom', c: c.id, v: victim, by: c.f, out }];
    const left = alive();
    scheduleHeckles(t, victim);
    if (left.length <= 1) {
      S.ch = [];
      S.ph = 'boom';
      S.tN = t + BOOM_MS;
      finish(left[0]);
    } else if (S.ch.length) {
      if (out) for (const other of S.ch) if (other.h === victim) reassign(other, t, ev);
    } else {
      S.ph = 'boom';
      S.tN = t + BOOM_MS;
    }
    publish(...ev);
  }

  function finish(winner) {
    S.rank = [winner, ...elimOrder.slice().reverse()].filter(Boolean);
    S.best = closest ? { ...closest } : null;
  }

  /** A charge whose holder is gone drops to someone still in the game. */
  function reassign(c, t, ev) {
    const from = c.h;
    const targets = aliveIds(S).filter((id) => id !== from);
    if (!targets.length) { S.ch = S.ch.filter((x) => x !== c); return; }
    const freeOnes = targets.filter((id) => !S.ch.some((x) => x !== c && x.h === id));
    launch(c, from, pick(freeOnes.length ? freeOnes : targets), t);
    ev.push({ k: 'throw', c: c.id, f: from, to: c.h, drop: true });
  }

  function launch(c, from, to, t) {
    c.f = from;
    c.h = to;
    c.t0 = t;
    c.dur = FLIGHT_MS;
    c.open = false;
    c.lk = newLock(1, c.lk.of);
    c.lockAt = t + FLIGHT_MS;
    c.plan = null;
    c.abandoned = false;
  }

  // ───────────────────────── intents ─────────────────────────

  function doCrack(c, from, msg, t) {
    if (c.h !== from || c.open) return;
    if (msg.n !== c.lk.n) return; // a stale report for an earlier lock
    if (t - c.lockAt < MIN_SOLVE_MS[c.lk.k]) return; // faster than a human
    if (c.lk.n < c.lk.of) {
      c.lk = newLock(c.lk.n + 1, c.lk.of);
      c.lockAt = t;
      publish({ k: 'crack', c: c.id, id: from, more: true });
    } else {
      c.open = true;
      publish({ k: 'crack', c: c.id, id: from });
    }
  }

  function doThrow(c, from, msg, t) {
    const ok = c && c.h === from && c.open && t >= c.t0 + c.dur && validTargets(S, c.id).includes(msg.to);
    if (!ok) { if (Number.isInteger(msg.c)) sendTo(from, { t: 'no', c: msg.c }); return; }
    const margin = c.deadline - t;
    if (margin > 0 && (!closest || margin < closest.ms)) closest = { id: from, ms: Math.round(margin) };
    S.pl[from].thr++;
    launch(c, from, msg.to, t);
    publish({ k: 'throw', c: c.id, f: from, to: msg.to });
  }

  function intent(msg, from) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    const sender = roster().find((p) => p.id === from);
    if (!sender) return;
    tick(); // settle anything already due, so ordering matches the clock
    const t = now();
    switch (msg.type) {
      case 'start':
        if (sender.host && S.ph === 'lobby') startMatch();
        break;
      case 'again':
        if (sender.host && S.ph === 'results') { S.ph = 'lobby'; S.ch = []; lock(false); publish(); }
        break;
      case 'set':
        if (!sender.host || S.ph !== 'lobby') break;
        if (Number.isInteger(msg.lives) && msg.lives >= 1 && msg.lives <= 4) S.set.lives = msg.lives;
        if (typeof msg.pace === 'string' && Object.hasOwn(PACES, msg.pace)) S.set.pace = msg.pace;
        publish();
        break;
      case 'bot':
        if (!sender.host || S.ph !== 'lobby') break;
        if (msg.op === 'add') addOneBot();
        else if (msg.op === 'del') {
          const bots = roster().filter((p) => p.bot);
          if (bots.length) removeBot(bots.at(-1).id);
        }
        break;
      case 'kick': {
        if (!sender.host || S.ph !== 'lobby' || typeof msg.id !== 'string') break;
        const target = roster().find((p) => p.id === msg.id);
        if (target && !target.host) removeBot(target.id);
        break;
      }
      case 'crack': {
        if (S.ph !== 'play') break;
        const c = S.ch.find((x) => x.id === msg.c);
        if (c) doCrack(c, from, msg, t);
        break;
      }
      case 'throw': {
        if (S.ph !== 'play' || !S.pl[from] || typeof msg.to !== 'string') break;
        doThrow(S.ch.find((x) => x.id === msg.c), from, msg, t);
        break;
      }
      case 'fumble': {
        if (S.ph !== 'play') break;
        const c = S.ch.find((x) => x.id === msg.c);
        if (!c || c.h !== from || c.open || t < c.t0 + c.dur) break;
        if (!cooled(from, 'fumble', FUMBLE_GAP_MS, t)) break;
        S.pl[from].fum++;
        fx({ k: 'fumble', id: from });
        break;
      }
      case 'taunt':
        if (!isHeckler(from) || !Number.isInteger(msg.g) || msg.g < 0 || msg.g >= TAUNTS.length) break;
        if (cooled(from, 'taunt', TAUNT_GAP_MS, t)) fx({ k: 'taunt', id: from, g: msg.g });
        break;
      case 'shake':
        if (!isHeckler(from)) break;
        if (cooled(from, 'shake', SHAKE_GAP_MS, t)) fx({ k: 'shake', id: from });
        break;
      default:
    }
  }

  const isHeckler = (id) => Boolean(S.pl[id]?.out) && S.ph !== 'lobby' && S.ph !== 'results';

  // ───────────────────────── bots ─────────────────────────

  function planBot(c, t) {
    const { prof } = profileOf(c.h);
    const base = SOLVE_BASE[c.lk.k] * prof.skill * rand(0.85, 1.3);
    let at = Math.max(t, c.lockAt) + rand(prof.react[0], prof.react[1]) * (c.lk.n > 1 ? 0.5 : 1);
    const fumbles = [];
    while (fumbles.length < 3 && rng() < prof.fumble) {
      at += base * rand(0.4, 0.9);
      fumbles.push(at);
      at += JAM_MS;
    }
    c.plan = { n: c.lk.n, fumbles, crackAt: at + base, throwAt: 0 };
  }

  function botTarget(c) {
    const { prof } = profileOf(c.h);
    const options = validTargets(S, c.id);
    if (!options.length) return null;
    // Spite: straight back at whoever just threw it, when the rules allow.
    if (c.f && options.includes(c.f) && rng() < prof.spite) return c.f;
    // Otherwise lean towards humans and whoever is comfortably ahead.
    const weights = options.map((id) => (S.pl[id].bot ? 1 : 1.35) + S.pl[id].l * 0.25);
    let roll = rng() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < options.length; i++) { roll -= weights[i]; if (roll <= 0) return options[i]; }
    return options.at(-1);
  }

  function runBot(c, t) {
    if (!c.plan || c.plan.n !== c.lk.n) planBot(c, t);
    const plan = c.plan;
    while (plan.fumbles.length && t >= plan.fumbles[0]) {
      plan.fumbles.shift();
      S.pl[c.h].fum++;
      fx({ k: 'fumble', id: c.h });
    }
    if (!c.open) {
      if (t >= plan.crackAt) {
        const holder = c.h;
        doCrack(c, holder, { n: c.lk.n }, t);
        if (c.open) { const { prof } = profileOf(holder); plan.throwAt = t + rand(prof.aim[0], prof.aim[1]); }
      }
    } else if (plan.throwAt && t >= plan.throwAt) {
      const to = botTarget(c);
      if (to) doThrow(c, c.h, { c: c.id, to }, t);
    }
  }

  function scheduleHeckles(t, victim) {
    for (const id of S.seats) {
      const p = S.pl[id];
      if (!p.bot || !p.out || id === victim) continue;
      if (rng() < 0.6) profileOf(id).nextHeckle = t + rand(250, 1300);
    }
  }

  function runHecklers(t) {
    for (const id of S.seats) {
      const p = S.pl[id];
      if (!p.bot || !p.out) continue;
      const state = profileOf(id);
      if (!state.nextHeckle) state.nextHeckle = t + rand(3000, 9000);
      if (t < state.nextHeckle) continue;
      state.nextHeckle = t + rand(5000, 13000);
      if (S.ph === 'play' && rng() < 0.22) intent({ type: 'shake' }, id);
      else intent({ type: 'taunt', g: Math.floor(rng() * TAUNTS.length) }, id);
    }
  }

  // ───────────────────────── clock ─────────────────────────

  let ticking = false;
  function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const t = now();
      if (S.ph === 'intro' && t >= S.tL) { S.ph = 'play'; publish({ k: 'live' }); }
      if (S.ph === 'play') {
        for (const c of S.ch.slice()) {
          if (!S.ch.includes(c)) continue;
          const landed = t >= c.t0 + c.dur;
          if (landed && !c.abandoned && !S.pl[c.h].bot && !isConnected(c.h)) {
            c.abandoned = true;
            c.deadline = Math.min(c.deadline, t + ABANDON_MS);
          }
          while (c.flares.length && t >= c.flares[0]) { c.flares.shift(); if (t < c.deadline - 400) fx({ k: 'flare', c: c.id }); }
          if (t >= c.deadline && t >= c.t0 + c.dur + CATCH_GRACE_MS) { explode(c, t); continue; }
          if (landed && S.pl[c.h].bot) runBot(c, t);
        }
      }
      if (S.ph === 'boom' && t >= S.tN) {
        if (alive().length <= 1) { S.ph = 'results'; S.ch = []; lock(false); publish({ k: 'results' }); }
        else { S.ph = 'tally'; S.tN = t + (humansAlive() ? TALLY_MS : TALLY_MS - 1200); publish({ k: 'tally' }); }
      }
      if (S.ph === 'tally' && t >= S.tN) startIntro(t);
      if (S.ph !== 'lobby' && S.ph !== 'results') runHecklers(t);
    } finally {
      ticking = false;
    }
  }

  /** The roster changed: anyone seated who is no longer in the room is out. */
  function rosterChanged() {
    if (S.ph === 'lobby' || S.ph === 'results') {
      // Someone arrived in a room already padded to eight: drop a bot for them.
      const all = roster();
      const spare = all.filter((p) => p.bot);
      if (S.ph === 'lobby' && all.length > MAX_SEATS && spare.length) removeBot(spare.at(-1).id);
      return;
    }
    const present = new Set(roster().map((p) => p.id));
    const t = now();
    const ev = [];
    let changed = false;
    for (const id of S.seats) {
      const p = S.pl[id];
      if (present.has(id) || p.out) continue;
      p.out = S.round || 1;
      p.l = 0;
      p.gone = true;
      elimOrder.push(id);
      changed = true;
    }
    if (!changed) return;
    const left = alive();
    if (left.length <= 1) {
      S.ch = [];
      finish(left[0]);
      S.ph = 'results';
      lock(false);
      publish({ k: 'results' });
      return;
    }
    for (const c of S.ch.slice()) {
      if (!S.pl[c.h].out) continue;
      if (S.ph === 'play') reassign(c, t, ev);
      else {
        // Not live yet: hand the start to someone else without a throw.
        const options = left.filter((id) => !S.ch.some((x) => x !== c && x.h === id));
        c.h = pick(options.length ? options : left);
      }
    }
    publish(...ev);
  }

  return { intent, tick, sync, rosterChanged, publishNow: publish, publicState, get phase() { return S.ph; }, _state: S };
}
