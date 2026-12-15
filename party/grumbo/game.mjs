// The host's side of Don't Wake Grumbo: phases, the shared clock, secrecy.
// Pure logic. Everything it needs from the outside world is injected:
//
//   players()            current roster [{ id, name, avatar, host, bot, connected }]
//   broadcast(msg)       host -> everyone
//   sendTo(id, msg)      host -> one player (their own secret choice)
//   now()                shared clock, ms
//   schedule(fn, ms)     returns a cancel function
//   rng()                0..1
//   lock(flag)           refuse new players while a match runs
//
// Choices stay inside this object until the round resolves. The only things
// that leave before then are "who has locked in" flags, and each player's own
// choice echoed back to them alone.

import { TUNING, BEATS, TEMPERAMENTS } from './tuning.mjs';
import { createMatch, resolveRound, cleanChoice, cleanSettings, publicView, standings, isOver, isFinalRound } from './rules.mjs';
import { buildReveal } from './script.mjs';
import { createBotMemory, botChoose, botObserve } from './bots.mjs';

export const THIEF_COUNT = 8;

/**
 * Give every player a distinct thief. Players keep the one they asked for
 * when it is free; clashes move along to the next free silhouette. Pure, so
 * every phone works out the same answer from the same roster.
 */
export function assignLooks(players) {
  const taken = new Set();
  const looks = {};
  for (const p of players) {
    let want = Number.isInteger(p.avatar?.thief) ? ((p.avatar.thief % THIEF_COUNT) + THIEF_COUNT) % THIEF_COUNT : 0;
    for (let i = 0; i < THIEF_COUNT && taken.has(want); i++) want = (want + 1) % THIEF_COUNT;
    taken.add(want);
    looks[p.id] = want;
  }
  return looks;
}

export function createHost({ players, broadcast, sendTo, now, schedule, rng, lock = () => {}, solo = false }) {
  let phase = 'lobby'; // lobby | intro | choose | reveal | results
  let settings = cleanSettings();
  let match = null;
  let seats = []; // frozen at the start of a match: [{ id, name, look, bot, temper }]
  let choices = new Map(); // id -> clean choice. Never published before the reveal.
  let memories = new Map(); // bot id -> memory
  let stats = {}; // id -> { grabbed, lost, caught, sang, framed }
  let introUntil = 0;
  let chooseFrom = 0;
  let deadline = 0;
  let reveal = null; // { startAt, endAt, nextAt, script }
  let results = null;
  let serial = 0;
  let hurried = false;
  let timers = new Set();

  const later = (fn, ms) => {
    let cancel = () => {};
    const run = () => { timers.delete(cancel); fn(); };
    cancel = schedule(run, Math.max(0, ms));
    timers.add(cancel);
    return () => { cancel(); timers.delete(cancel); };
  };
  const clearTimers = () => { for (const cancel of timers) cancel(); timers = new Set(); };

  function snapshot() {
    const snap = { t: 'snap', serial: ++serial, phase, settings: { ...settings }, solo };
    if (phase === 'lobby') return snap;
    snap.seats = seats.map((s) => ({ ...s }));
    snap.view = publicView(match);
    snap.stats = stats;
    if (phase === 'intro') snap.introUntil = introUntil;
    if (phase === 'choose') {
      snap.chooseFrom = chooseFrom;
      snap.deadline = deadline;
      snap.locked = seats.filter((s) => choices.has(s.id)).map((s) => s.id);
    }
    if (phase === 'reveal') snap.reveal = reveal;
    if (phase === 'results') snap.results = results;
    return snap;
  }

  const publishNow = () => broadcast(snapshot());

  /** Everything one player needs after joining or reloading. */
  function sync(id) {
    sendTo(id, snapshot());
    if (phase === 'choose' && choices.has(id)) sendTo(id, { t: 'mine', round: match.round, choice: choices.get(id) });
  }

  const roster = () => players();
  const isConnectedHuman = (id) => roster().some((p) => p.id === id && !p.bot && p.connected);

  // ── lobby ──────────────────────────────────────────────────────────────

  function start() {
    const everyone = roster().filter((p) => p.bot || p.connected).slice(0, TUNING.MAX_PLAYERS);
    if (everyone.length < TUNING.MIN_PLAYERS) return false;
    clearTimers();
    const looks = assignLooks(everyone);
    const bots = everyone.filter((p) => p.bot);
    const offset = Math.floor(rng() * TEMPERAMENTS.length);
    seats = everyone.map((p) => {
      let temper = null;
      if (p.bot) temper = TEMPERAMENTS.includes(p.avatar?.temper) ? p.avatar.temper : TEMPERAMENTS[(bots.indexOf(p) + offset) % TEMPERAMENTS.length];
      return { id: p.id, name: p.name, look: looks[p.id], bot: Boolean(p.bot), temper };
    });
    match = createMatch({ ids: seats.map((s) => s.id), rounds: settings.rounds, sleeper: settings.sleeper, rng });
    memories = new Map(seats.filter((s) => s.bot).map((s) => [s.id, createBotMemory(s.temper)]));
    stats = {};
    for (const s of seats) stats[s.id] = { grabbed: 0, lost: 0, caught: 0, trips: 0 };
    choices = new Map();
    reveal = null;
    results = null;
    lock(true);
    phase = 'intro';
    introUntil = now() + TUNING.INTRO_MS;
    later(beginChoose, TUNING.INTRO_MS);
    publishNow();
    return true;
  }

  function backToLobby() {
    clearTimers();
    phase = 'lobby';
    match = null; seats = []; choices = new Map(); reveal = null; results = null;
    lock(false);
    publishNow();
  }

  // ── a round ────────────────────────────────────────────────────────────

  function beginChoose() {
    clearTimers();
    phase = 'choose';
    hurried = false;
    choices = new Map();
    reveal = null;
    chooseFrom = now();
    const length = isFinalRound(match) ? TUNING.CHOOSE_FINAL_MS : TUNING.CHOOSE_MS;
    deadline = chooseFrom + length;
    later(resolve, length);
    // Bots make up their minds at their own pace, so the lock-in lights
    // come on one by one like a real table.
    const view = publicView(match);
    for (const seat of seats) {
      if (!seat.bot) continue;
      const delay = TUNING.BOT_LOCK_MIN_MS + rng() * (TUNING.BOT_LOCK_MAX_MS - TUNING.BOT_LOCK_MIN_MS);
      const round = match.round;
      later(() => botLock(seat.id, view, round), delay);
    }
    publishNow();
  }

  function botLock(id, view, round) {
    if (phase !== 'choose' || match.round !== round || choices.has(id)) return;
    const raw = botChoose({ me: id, view, memory: memories.get(id), rng });
    choices.set(id, cleanChoice(match, id, raw) ?? { grab: 0, trick: null, target: null });
    publishNow();
    checkAllIn();
  }

  const waitingOn = () => seats.filter((s) => !choices.has(s.id) && (s.bot || isConnectedHuman(s.id)));

  function checkAllIn() {
    if (phase !== 'choose') return;
    const waiting = waitingOn();
    if (waiting.length === 0) {
      // Everyone who can choose has: no need to burn the rest of the candle.
      clearTimers();
      deadline = Math.min(deadline, now() + TUNING.ALL_LOCKED_MS);
      later(resolve, deadline - now());
      publishNow();
      return;
    }
    if (!hurried && waiting.every((s) => s.bot)) {
      // Only bots left: they stop dawdling.
      hurried = true;
      const view = publicView(match);
      const round = match.round;
      waiting.forEach((s, i) => later(() => botLock(s.id, view, round), TUNING.BOT_HURRY_MS * (0.5 + i * 0.45 + rng() * 0.4)));
    }
  }

  function choose(id, raw) {
    if (phase !== 'choose' || choices.has(id)) return;
    if (!seats.some((s) => s.id === id && !s.bot)) return;
    const choice = cleanChoice(match, id, raw);
    if (!choice) return;
    choices.set(id, choice);
    sendTo(id, { t: 'mine', round: match.round, choice });
    publishNow();
    checkAllIn();
  }

  function resolve() {
    if (phase !== 'choose') return;
    clearTimers();
    const picked = Object.fromEntries(choices);
    const outcome = resolveRound(match, picked, rng); // missing seats tiptoe home
    for (const g of outcome.grabs) stats[g.id].grabbed += g.n;
    for (const h of outcome.homes) if (h.banked > 0) stats[h.id].trips += 1;
    for (const l of outcome.losers) { stats[l.id].lost += l.lost; stats[l.id].caught += 1; }
    for (const [id, memory] of memories) botObserve(memory, id, outcome);
    const names = Object.fromEntries(seats.map((s) => [s.id, s.name]));
    const script = buildReveal(outcome, { names, rounds: match.rounds, rng });
    const startAt = now() + BEATS.LEAD_IN;
    const endAt = startAt + script.duration;
    const over = isOver(match);
    const nextAt = endAt + (over ? BEATS.RESULTS_PAUSE : TUNING.TALLY_MS);
    reveal = { startAt, endAt, nextAt, script };
    choices = new Map();
    phase = 'reveal';
    later(over ? finish : beginChoose, nextAt - now());
    publishNow();
  }

  function finish() {
    clearTimers();
    phase = 'results';
    results = { standings: standings(match), wakes: match.wakes };
    publishNow();
  }

  // ── the outside world ──────────────────────────────────────────────────

  /** A message from a player. `from` is the connection's id, never the payload's. */
  function intent(msg, from) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    const sender = roster().find((p) => p.id === from);
    if (!sender || sender.bot) return;
    switch (msg.type) {
      case 'choose':
        choose(from, msg);
        break;
      case 'settings':
        if (!sender.host || phase !== 'lobby') return;
        settings = cleanSettings({ rounds: msg.rounds ?? settings.rounds, sleeper: msg.sleeper ?? settings.sleeper });
        publishNow();
        break;
      case 'start':
        if (!sender.host || phase !== 'lobby') return;
        start();
        break;
      case 'again':
        if (!sender.host || phase !== 'results') return;
        if (solo) start(); else backToLobby();
        break;
      case 'lobby':
        if (!sender.host || phase === 'lobby') return;
        backToLobby();
        break;
      default:
    }
  }

  /** Roster changed: someone dropped, returned or left. Never stalls a round. */
  function rosterChanged() {
    if (phase === 'choose') checkAllIn();
  }

  function stop() { clearTimers(); }

  return {
    intent, sync, publishNow, rosterChanged, stop, start,
    get phase() { return phase; },
    get settings() { return { ...settings }; },
    /** Test hook: the match in progress. The UI never reads this. */
    get match() { return match; },
  };
}
