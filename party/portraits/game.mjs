// Authoritative rules for Bad Portraits. Pure logic: no DOM, no network, time
// and randomness injected. The host (or solo) runs one of these; every screen,
// the host's included, renders only from the messages it sends out.
//
// Outbound messages (all on the reliable channel):
//   { t: 'state', ... }                    broadcast, small: the whole public state
//   { t: 'piece', round, k, strokes, ... } broadcast once per painting when the show opens
//   { t: 'you', round, k, vote }           private: which unsigned piece is yours
//   { t: 'wall', items: [...] }            broadcast at the end: every round's winner
// Inbound intents: settings, start, submit, vote, skip, again.

import { dealPrompts, shuffled } from './deck.mjs';
import { validatePainting, paintingStats } from './strokes.mjs';
import { paintPortrait, botVote } from './bots.mjs';
import { tally } from './scoring.mjs';
import { plaqueFor } from './plaques.mjs';

export const PHASE = Object.freeze({
  LOBBY: 'lobby', INTRO: 'intro', PAINT: 'paint', SHOW: 'show', VOTE: 'vote', REVEAL: 'reveal', LEDGER: 'ledger', FINAL: 'final',
});

export const TIMING = Object.freeze({
  intro: 7000,
  paintGrace: 2500, // after the deadline, how long the host waits for final submissions to arrive
  showLead: 1400,
  showEach: 4300,
  showTail: 600,
  vote: 25000,
  reveal: 7500,
  revealEach: 700,
  ledger: 7000,
});

export const PAINT_SECONDS = [30, 45, 60];
export const MIN_SEATS = 3;
const MATCH_BUDGET_SECONDS = 630; // "around ten minutes"

/** The most rounds a match may have so it stays around ten minutes. */
export function maxRoundsFor(playerCount, paintSecs) {
  const n = Math.max(MIN_SEATS, playerCount);
  const round = (TIMING.intro + TIMING.showLead + n * TIMING.showEach + TIMING.reveal + n * TIMING.revealEach + TIMING.ledger) / 1000 + paintSecs + 15;
  return Math.max(2, Math.min(8, Math.floor(MATCH_BUDGET_SECONDS / round)));
}

/**
 * @param {object} io
 * @param {() => {id, name, avatar, host, bot, connected}[]} io.players  live roster
 * @param {(msg: object, toId?: string) => void} io.send  broadcast, or private when toId is given
 * @param {() => number} io.now      shared clock in ms
 * @param {() => number} io.random
 * @param {() => unknown} [io.addBot]  seat one more bot (used to reach three seats)
 * @param {(locked: boolean) => void} [io.lock]
 */
export function createGame({ players, send, now, random = Math.random, addBot = () => null, lock = () => {} }) {
  const S = {
    phase: PHASE.LOBBY,
    settings: { rounds: 0, paintSecs: 45 }, // rounds 0 = one turn each (capped)
    round: 0,
    rounds: 0,
    cast: [],
    scores: {},
    rosettes: {},
    muse: null,
    card: null,
    at: 0,
    until: 0,
    done: [],
    count: 0,
    voted: [],
    result: null,
    history: [],
  };
  let R = null; // private round data
  let cards = [];
  let museQueue = [];
  let museAt = 0;
  let wall = [];

  const roster = () => players();
  const find = (id) => roster().find((p) => p.id === id);
  const present = (id) => Boolean(find(id));
  const active = (id) => { const p = find(id); return Boolean(p && (p.bot || p.connected)); };

  function effectiveRounds() {
    const n = Math.max(MIN_SEATS, roster().length);
    const max = maxRoundsFor(n, S.settings.paintSecs);
    const wanted = S.settings.rounds || n;
    return Math.max(2, Math.min(max, wanted));
  }

  function snapshot() {
    const inLobby = S.phase === PHASE.LOBBY;
    return {
      t: 'state',
      phase: S.phase,
      settings: { ...S.settings },
      rounds: inLobby ? effectiveRounds() : S.rounds,
      maxRounds: maxRoundsFor(roster().length, S.settings.paintSecs),
      round: S.round,
      cast: S.cast,
      scores: S.scores,
      rosettes: S.rosettes,
      muse: S.muse,
      card: S.card,
      at: S.at,
      until: S.until,
      done: S.done,
      count: S.count,
      voted: S.voted,
      result: S.result,
      history: S.history,
    };
  }
  const publish = () => send(snapshot());

  function setPhase(phase, duration) {
    S.phase = phase;
    S.at = now();
    S.until = duration ? S.at + duration : 0;
  }

  // ───────── match flow ─────────

  function seatBots() {
    let guard = 8;
    while (roster().length < MIN_SEATS && guard-- > 0) addBot();
  }

  function syncCast() {
    for (const p of roster()) {
      const seat = S.cast.find((c) => c.id === p.id);
      if (seat) { seat.name = p.name; seat.avatar = p.avatar; } else {
        S.cast.push({ id: p.id, name: p.name, avatar: p.avatar, bot: p.bot });
        S.scores[p.id] = S.scores[p.id] || 0;
        museQueue.push(p.id);
      }
    }
  }

  function start() {
    seatBots();
    S.cast = []; S.scores = {}; S.rosettes = {}; S.history = []; S.result = null;
    museQueue = []; museAt = 0; wall = [];
    syncCast();
    museQueue = shuffled(museQueue, random);
    S.rounds = effectiveRounds();
    cards = dealPrompts(S.rounds, random);
    lock(true);
    beginRound(0);
  }

  function nextMuse(participants) {
    for (let tries = 0; tries < museQueue.length * 2; tries++) {
      const id = museQueue[museAt++ % museQueue.length];
      if (participants.includes(id) && (active(id) || tries >= museQueue.length)) return id;
    }
    return participants[0] ?? null;
  }

  function beginRound(index) {
    seatBots(); // people may have left for good: keep the room at three easels
    syncCast();
    const participants = S.cast.map((c) => c.id).filter(present);
    S.round = index;
    S.muse = nextMuse(participants);
    S.card = cards[index];
    S.done = []; S.voted = []; S.count = 0; S.result = null;
    R = { participants, paintings: new Map(), pieces: [], votes: {}, plan: new Map() };
    setPhase(PHASE.INTRO, TIMING.intro);
    publish();
  }

  function toPaint() {
    setPhase(PHASE.PAINT, S.settings.paintSecs * 1000);
    const span = S.until - S.at;
    for (const id of R.participants) if (find(id)?.bot) R.plan.set(id, { paintAt: S.at + span * (0.3 + random() * 0.6), voteAt: 0 });
    publish();
  }

  function botPaints(id) {
    if (R.paintings.has(id)) return;
    const bot = find(id) || S.cast.find((c) => c.id === id);
    const muse = S.cast.find((c) => c.id === S.muse);
    R.paintings.set(id, paintPortrait({ card: S.card, muse: muse?.avatar, style: bot?.avatar?.style, random }));
    if (!S.done.includes(id)) S.done.push(id);
  }

  function paintSettled() {
    const humans = R.participants.filter((id) => { const p = find(id); return p && !p.bot && p.connected; });
    return humans.every((id) => R.paintings.has(id));
  }

  function finishPaint() {
    for (const id of R.participants) if (find(id)?.bot || S.cast.find((c) => c.id === id)?.bot) botPaints(id);
    const museName = S.cast.find((c) => c.id === S.muse)?.name || '';
    const order = shuffled(R.participants, random);
    R.pieces = order.map((author, k) => {
      const strokes = R.paintings.get(author) || [];
      const stats = paintingStats(strokes);
      return { k, author, strokes, stats, blank: stats.blank, ...plaqueFor({ museName, card: S.card, stats, seed: Math.floor(random() * 0xffffffff) }) };
    });
    S.count = R.pieces.length;
    for (const piece of R.pieces) send(pieceMessage(piece));
    for (const piece of R.pieces) if (present(piece.author) && !find(piece.author).bot) send(youMessage(piece.author), piece.author);
    setPhase(PHASE.SHOW, TIMING.showLead + S.count * TIMING.showEach + TIMING.showTail);
    publish();
  }

  const pieceMessage = (p) => ({ t: 'piece', round: S.round, k: p.k, strokes: p.strokes, blank: p.blank, title: p.title, medium: p.medium, review: p.review, critic: p.critic });
  const youMessage = (id) => ({ t: 'you', round: S.round, k: R.pieces.find((p) => p.author === id)?.k ?? -1, vote: R.votes[id] ?? -1 });

  function toVote() {
    setPhase(PHASE.VOTE, TIMING.vote);
    for (const id of R.participants) if (find(id)?.bot) R.plan.set(id, { paintAt: 0, voteAt: S.at + 1500 + random() * 5500 });
    publish();
    if (voteSettled()) finishVote();
  }

  function voters() {
    if (R.pieces.length < 2) return [];
    return R.participants.filter(active);
  }
  const voteSettled = () => voters().every((id) => id in R.votes);

  function botVotes(id) {
    if (id in R.votes) return;
    const own = R.pieces.find((p) => p.author === id)?.k;
    const k = botVote({ pieces: R.pieces, own, random });
    if (k === null || k === undefined) return;
    R.votes[id] = k;
    S.voted.push(id);
  }

  function finishVote() {
    const result = tally({ pieces: R.pieces, votes: R.votes, museId: S.muse });
    for (const [id, delta] of Object.entries(result.deltas)) S.scores[id] = (S.scores[id] || 0) + delta;
    const winner = R.pieces.find((p) => p.k === result.winner);
    if (winner) {
      if (result.acclaimed) S.rosettes[winner.author] = (S.rosettes[winner.author] || 0) + 1;
      S.history.push({ round: S.round, k: winner.k, author: winner.author, title: winner.title });
      wall.push({
        round: S.round, author: winner.author, muse: S.muse, card: S.card, strokes: winner.strokes, blank: winner.blank,
        title: winner.title, medium: winner.medium, review: winner.review, critic: winner.critic,
        points: result.pieces.find((p) => p.k === winner.k)?.points || 0,
      });
    }
    S.result = result;
    setPhase(PHASE.REVEAL, TIMING.reveal + S.count * TIMING.revealEach);
    publish();
  }

  function afterLedger() {
    if (S.round + 1 < S.rounds) { beginRound(S.round + 1); return; }
    R = null;
    setPhase(PHASE.FINAL, 0);
    send({ t: 'wall', items: wall });
    publish();
  }

  /** Advance anything that is due. The host calls this a few times a second. */
  function tick() {
    const t = now();
    switch (S.phase) {
      case PHASE.INTRO:
        if (t >= S.until) toPaint();
        break;
      case PHASE.PAINT: {
        let changed = false;
        for (const [id, plan] of R.plan) if (plan.paintAt && t >= plan.paintAt && !R.paintings.has(id)) { botPaints(id); changed = true; }
        if (paintSettled() || t >= S.until + TIMING.paintGrace) finishPaint();
        else if (changed) publish();
        break;
      }
      case PHASE.SHOW:
        if (t >= S.until) toVote();
        break;
      case PHASE.VOTE: {
        let changed = false;
        for (const [id, plan] of R.plan) if (plan.voteAt && t >= plan.voteAt && !(id in R.votes) && present(id)) { botVotes(id); changed = true; }
        if (voteSettled() || t >= S.until) finishVote();
        else if (changed) publish();
        break;
      }
      case PHASE.REVEAL:
        if (t >= S.until) { setPhase(PHASE.LEDGER, TIMING.ledger); publish(); }
        break;
      case PHASE.LEDGER:
        if (t >= S.until) afterLedger();
        break;
      default:
    }
  }

  // ───────── intents ─────────

  function intent(msg, from) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    const sender = find(from);
    if (!sender) return;
    switch (msg.type) {
      case 'settings': {
        if (!sender.host || S.phase !== PHASE.LOBBY) return;
        if (PAINT_SECONDS.includes(msg.paintSecs)) S.settings.paintSecs = msg.paintSecs;
        if (Number.isInteger(msg.rounds) && msg.rounds >= 0 && msg.rounds <= 8) S.settings.rounds = msg.rounds;
        const max = maxRoundsFor(roster().length, S.settings.paintSecs);
        if (S.settings.rounds > max) S.settings.rounds = max;
        publish();
        return;
      }
      case 'start':
        if (sender.host && S.phase === PHASE.LOBBY) start();
        return;
      case 'again':
        if (!sender.host || S.phase !== PHASE.FINAL) return;
        S.phase = PHASE.LOBBY; S.at = now(); S.until = 0;
        S.cast = []; S.history = []; S.result = null; S.muse = null; S.card = null; wall = [];
        lock(false);
        publish();
        return;
      case 'skip':
        if (!sender.host) return;
        if (S.phase === PHASE.SHOW || S.phase === PHASE.REVEAL || S.phase === PHASE.LEDGER) { S.until = now(); tick(); }
        return;
      case 'submit': {
        if (S.phase !== PHASE.PAINT || msg.round !== S.round) return;
        if (!R.participants.includes(from) || R.paintings.has(from) || sender.bot) return;
        const painting = validatePainting(msg.strokes);
        if (!painting) return;
        R.paintings.set(from, painting);
        S.done.push(from);
        if (paintSettled()) finishPaint(); else publish();
        return;
      }
      case 'vote': {
        if (S.phase !== PHASE.VOTE || msg.round !== S.round) return;
        if (!R.participants.includes(from) || from in R.votes) return;
        const piece = Number.isInteger(msg.k) ? R.pieces.find((p) => p.k === msg.k) : null;
        if (!piece || piece.author === from) return;
        R.votes[from] = piece.k;
        S.voted.push(from);
        send(youMessage(from), from);
        if (voteSettled()) finishVote(); else publish();
        return;
      }
      default:
    }
  }

  /** Everything one player needs to draw the current screen (join, rejoin). */
  function sync(id) {
    if (R && R.pieces.length && [PHASE.SHOW, PHASE.VOTE, PHASE.REVEAL, PHASE.LEDGER].includes(S.phase)) {
      for (const piece of R.pieces) send(pieceMessage(piece), id);
      if (R.participants.includes(id)) send(youMessage(id), id);
    }
    if (S.phase === PHASE.FINAL) send({ t: 'wall', items: wall }, id);
    send(snapshot(), id);
  }

  /** Someone joined, dropped, returned or left. */
  function rosterChanged() {
    if (S.phase === PHASE.LOBBY) { publish(); return; }
    for (const p of roster()) { const seat = S.cast.find((c) => c.id === p.id); if (seat) { seat.name = p.name; seat.avatar = p.avatar; } }
    if (S.phase === PHASE.PAINT && paintSettled()) finishPaint();
    else if (S.phase === PHASE.VOTE && voteSettled()) finishVote();
  }

  return { intent, tick, sync, rosterChanged, publish, snapshot, get phase() { return S.phase; } };
}
