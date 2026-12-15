import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, PHASE, TIMING, maxRoundsFor, MIN_SEATS } from '../game.mjs';
import { encodeStroke, validatePainting, LIMITS } from '../strokes.mjs';
import { POINTS } from '../scoring.mjs';
import { seeded } from '../plaques.mjs';
import { BOT_CAST } from '../bots.mjs';

/** A fake room: roster, clock, and a log of everything the game sends. */
function table({ humans = ['h', 'g1', 'g2'], seed = 1 } = {}) {
  const roster = humans.map((id, i) => ({ id, name: `P-${id}`, avatar: { sitter: i, back: 0 }, host: id === 'h', bot: false, connected: true }));
  const clock = { t: 1_000_000 };
  const sent = [];
  const views = new Map(); // id -> { state, pieces: Map, you }
  const viewOf = (id) => { if (!views.has(id)) views.set(id, { state: null, pieces: new Map(), you: null, wall: null }); return views.get(id); };
  let locked = false;
  let botSerial = 0;
  const deliver = (msg, id) => {
    const v = viewOf(id);
    const copy = JSON.parse(JSON.stringify(msg));
    if (copy.t === 'state') v.state = copy;
    else if (copy.t === 'piece') v.pieces.set(`${copy.round}:${copy.k}`, copy);
    else if (copy.t === 'you') v.you = copy;
    else if (copy.t === 'wall') v.wall = copy;
  };
  const game = createGame({
    players: () => roster.map((p) => ({ ...p })),
    send: (msg, to) => {
      sent.push({ msg: JSON.parse(JSON.stringify(msg)), to: to ?? null });
      for (const p of roster) if (!p.bot && p.connected && (to === undefined || to === p.id)) deliver(msg, p.id);
    },
    now: () => clock.t,
    random: seeded(seed),
    addBot: () => { const cast = BOT_CAST[botSerial % BOT_CAST.length]; const bot = { id: `b${++botSerial}`, name: cast.name, avatar: { sitter: cast.sitter, back: cast.back, style: cast.style }, host: false, bot: true, connected: true }; roster.push(bot); return bot; },
    lock: (v) => { locked = v; },
  });
  const run = (ms, step = 200) => { for (let t = 0; t < ms; t += step) { clock.t += step; game.tick(); } };
  const until = (phase, limit = 200000) => { let guard = limit / 100; while (game.phase !== phase && guard-- > 0) { clock.t += 100; game.tick(); } assert.equal(game.phase, phase, `reached ${phase}`); };
  return { game, roster, clock, sent, viewOf, run, until, get locked() { return locked; }, state: () => game.snapshot() };
}

const scribble = (c = 0) => [encodeStroke({ c, s: 1, pts: [100, 100, 2000, 2500, 3900, 300] }), encodeStroke({ c: 3, s: 0, pts: [500, 3000, 3500, 3200] })];

test('maxRoundsFor keeps a match near ten minutes', () => {
  for (const n of [3, 4, 5, 6, 7, 8]) {
    for (const secs of [30, 45, 60]) {
      const rounds = maxRoundsFor(n, secs);
      assert.ok(rounds >= 2 && rounds <= 8);
      const perRound = (TIMING.intro + TIMING.showLead + n * TIMING.showEach + TIMING.reveal + n * TIMING.revealEach + TIMING.ledger) / 1000 + secs + 15;
      assert.ok(rounds * perRound <= 11 * 60, `${n} players, ${secs}s: ${rounds} rounds`);
    }
  }
  assert.equal(maxRoundsFor(1, 45), maxRoundsFor(3, 45), 'bots fill to three');
});

test('lobby: only the host changes settings or starts; settings are validated', () => {
  const t = table();
  t.game.publish();
  assert.equal(t.state().phase, PHASE.LOBBY);
  assert.equal(t.state().rounds, 3, 'one turn each by default');
  t.game.intent({ type: 'settings', paintSecs: 30, rounds: 2 }, 'g1');
  assert.equal(t.state().settings.paintSecs, 45, 'guests cannot change settings');
  t.game.intent({ type: 'settings', paintSecs: 31 }, 'h');
  assert.equal(t.state().settings.paintSecs, 45, 'only offered durations');
  t.game.intent({ type: 'settings', paintSecs: 60, rounds: 99 }, 'h');
  assert.equal(t.state().settings.paintSecs, 60);
  assert.equal(t.state().settings.rounds, 0, 'out of range rounds ignored');
  t.game.intent({ type: 'settings', rounds: 8 }, 'h');
  assert.ok(t.state().rounds <= maxRoundsFor(3, 60), 'capped');
  t.game.intent({ type: 'settings', rounds: 2, paintSecs: 45 }, 'h');
  assert.equal(t.state().rounds, 2);
  t.game.intent({ type: 'start' }, 'g2');
  assert.equal(t.game.phase, PHASE.LOBBY, 'guests cannot start');
  t.game.intent({ type: 'start' }, 'nobody');
  t.game.intent(null, 'h'); t.game.intent('start', 'h'); t.game.intent({ type: 42 }, 'h'); t.game.intent({}, 'h');
  assert.equal(t.game.phase, PHASE.LOBBY, 'junk ignored');
  assert.equal(t.locked, false);
  t.game.intent({ type: 'start' }, 'h');
  assert.equal(t.game.phase, PHASE.INTRO);
  assert.equal(t.locked, true, 'room locks for the match');
  assert.equal(t.state().rounds, 2);
});

test('solo: bots fill the room to three seats and the match runs to the end', () => {
  const t = table({ humans: ['h'] });
  t.game.intent({ type: 'start' }, 'h');
  assert.equal(t.roster.length, MIN_SEATS);
  const s0 = t.state();
  assert.equal(s0.cast.length, 3);
  assert.equal(s0.rounds, 3);
  const muses = [];
  for (let round = 0; round < s0.rounds; round++) {
    assert.equal(t.game.phase, PHASE.INTRO);
    const intro = t.state();
    assert.equal(intro.round, round);
    assert.ok(intro.card.text && intro.card.plaque);
    muses.push(intro.muse);
    t.until(PHASE.PAINT);
    const paint = t.state();
    assert.equal(paint.until - paint.at, 45000);
    // bots hand theirs in during the round, not all at once at the start
    t.run(6000);
    assert.equal(t.game.phase, PHASE.PAINT, 'waits for the human');
    t.game.intent({ type: 'submit', round, strokes: scribble() }, 'h');
    assert.equal(t.game.phase, PHASE.SHOW, 'everyone is done: the show opens early');
    const view = t.viewOf('h');
    assert.equal(view.state.count, 3);
    for (let k = 0; k < 3; k++) {
      const piece = view.pieces.get(`${round}:${k}`);
      assert.ok(validatePainting(piece.strokes));
      assert.ok(piece.title && piece.review && piece.critic && piece.medium);
      assert.equal(piece.author, undefined, 'unsigned while on show');
    }
    assert.equal(view.you.round, round);
    assert.deepEqual(view.pieces.get(`${round}:${view.you.k}`).strokes, scribble());
    assert.equal(view.state.result, null);
    t.until(PHASE.VOTE);
    const other = [0, 1, 2].find((k) => k !== view.you.k);
    t.game.intent({ type: 'vote', round, k: view.you.k }, 'h');
    assert.deepEqual(t.state().voted.filter((id) => id === 'h'), [], 'cannot vote for your own');
    t.game.intent({ type: 'vote', round, k: other }, 'h');
    assert.ok(t.state().voted.includes('h'));
    assert.equal(t.viewOf('h').you.vote, other);
    t.until(PHASE.REVEAL, 12000);
    const reveal = t.state();
    assert.equal(reveal.result.pieces.length, 3);
    assert.equal(reveal.result.pieces.reduce((n, p) => n + p.voters.length, 0), 3, 'all three voted');
    for (const p of reveal.result.pieces) assert.ok(!p.voters.includes(p.author), 'nobody voted for themselves');
    assert.equal(reveal.history.length, round + 1);
    t.until(PHASE.LEDGER);
    t.until(round + 1 < s0.rounds ? PHASE.INTRO : PHASE.FINAL);
  }
  assert.equal(new Set(muses).size, 3, 'everyone had a turn as the Muse');
  const end = t.state();
  const total = Object.values(end.scores).reduce((a, b) => a + b, 0);
  assert.ok(total >= 3 * (2 * POINTS.vote + POINTS.museVote), 'points were awarded');
  assert.equal(Object.values(end.rosettes).reduce((a, b) => a + b, 0), 3);
  const wall = t.viewOf('h').wall;
  assert.equal(wall.items.length, 3);
  for (const item of wall.items) { assert.ok(validatePainting(item.strokes)); assert.ok(item.author && item.title && item.card.text); }
  // play again goes back to the lobby with the same people, unlocked
  t.game.intent({ type: 'again' }, 'b1');
  assert.equal(t.game.phase, PHASE.FINAL);
  t.game.intent({ type: 'again' }, 'h');
  assert.equal(t.game.phase, PHASE.LOBBY);
  assert.equal(t.locked, false);
  assert.equal(t.roster.length, 3);
  t.game.intent({ type: 'start' }, 'h');
  assert.equal(t.game.phase, PHASE.INTRO);
  assert.deepEqual(Object.values(t.state().scores), [0, 0, 0], 'scores reset');
});

test('a full match of bots alone never stalls (every card, many seeds)', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const t = table({ humans: ['h'], seed });
    t.roster[0].connected = false; // even the only human is away: deadlines must carry the match
    t.game.intent({ type: 'settings', rounds: 4 }, 'h');
    t.game.intent({ type: 'start' }, 'h');
    t.until(PHASE.FINAL, 900000);
    const s = t.state();
    assert.equal(s.history.length, 4);
    assert.equal(s.scores.h, 0);
  }
});

test('submissions are validated: phase, round, sender, shape, once only', () => {
  const t = table();
  t.game.intent({ type: 'settings', rounds: 2 }, 'h');
  t.game.intent({ type: 'start' }, 'h');
  t.game.intent({ type: 'submit', round: 0, strokes: scribble() }, 'g1');
  assert.deepEqual(t.state().done, [], 'not during the intro');
  t.until(PHASE.PAINT);
  t.game.intent({ type: 'submit', round: 1, strokes: scribble() }, 'g1');
  t.game.intent({ type: 'submit', round: 0, strokes: 'x' }, 'g1');
  t.game.intent({ type: 'submit', round: 0, strokes: [scribble()[0], 'bad!'] }, 'g1');
  t.game.intent({ type: 'submit', round: 0, strokes: new Array(LIMITS.strokes + 1).fill(scribble()[0]) }, 'g1');
  t.game.intent({ type: 'submit', round: 0, strokes: scribble() }, 'stranger');
  t.game.intent({ type: 'submit', round: 0 }, 'g1');
  assert.deepEqual(t.state().done, []);
  t.game.intent({ type: 'submit', round: 0, strokes: scribble(1) }, 'g1');
  assert.deepEqual(t.state().done, ['g1']);
  t.game.intent({ type: 'submit', round: 0, strokes: scribble(2) }, 'g1');
  assert.deepEqual(t.state().done, ['g1'], 'only once');
  // an empty canvas is a legal submission
  t.game.intent({ type: 'submit', round: 0, strokes: [] }, 'g2');
  assert.equal(t.game.phase, PHASE.PAINT, 'still waiting for the host');
  t.game.intent({ type: 'submit', round: 0, strokes: scribble(4) }, 'h');
  assert.equal(t.game.phase, PHASE.SHOW);
  const view = t.viewOf('g1');
  assert.deepEqual(view.pieces.get(`0:${view.you.k}`).strokes, scribble(1), 'the first submission stands');
  const blank = t.viewOf('g2');
  assert.equal(blank.pieces.get(`0:${blank.you.k}`).blank, true);
  // every player was told privately which piece is theirs, and they differ
  assert.equal(new Set(['h', 'g1', 'g2'].map((id) => t.viewOf(id).you.k)).size, 3);
  assert.ok(t.sent.filter((m) => m.msg.t === 'you').every((m) => m.to), '"you" is never broadcast');
  assert.ok(t.sent.filter((m) => m.msg.t === 'state' && !m.to).every((m) => !JSON.stringify(m.msg).includes('author') || m.msg.result), 'no authors leak before the reveal');
});

test('painting has a deadline: late and missing work hangs unfinished', () => {
  const t = table();
  t.game.intent({ type: 'start' }, 'h');
  t.until(PHASE.PAINT);
  const { until } = t.state();
  t.game.intent({ type: 'submit', round: 0, strokes: scribble() }, 'h');
  t.clock.t = until + 500; t.game.tick();
  assert.equal(t.game.phase, PHASE.PAINT, 'grace period for submissions sent at the bell');
  t.game.intent({ type: 'submit', round: 0, strokes: scribble(2) }, 'g1');
  assert.ok(t.state().done.includes('g1'));
  t.clock.t = until + TIMING.paintGrace + 1; t.game.tick();
  assert.equal(t.game.phase, PHASE.SHOW, 'g2 never submitted and cannot stall the round');
  t.game.intent({ type: 'submit', round: 0, strokes: scribble(5) }, 'g2');
  const pieces = [...t.viewOf('h').pieces.values()];
  assert.equal(pieces.length, 3);
  assert.equal(pieces.filter((p) => p.blank).length, 1);
  assert.equal(t.viewOf('g2').pieces.get(`0:${t.viewOf('g2').you.k}`).blank, true);
});

test('votes are validated, the Muse counts double and voting has a deadline', () => {
  const t = table({ humans: ['h', 'g1', 'g2', 'g3'], seed: 5 });
  t.game.intent({ type: 'settings', rounds: 2 }, 'h');
  t.game.intent({ type: 'start' }, 'h');
  t.until(PHASE.PAINT);
  for (const id of ['h', 'g1', 'g2', 'g3']) t.game.intent({ type: 'submit', round: 0, strokes: scribble() }, id);
  assert.equal(t.game.phase, PHASE.SHOW);
  const mine = Object.fromEntries(['h', 'g1', 'g2', 'g3'].map((id) => [id, t.viewOf(id).you.k]));
  t.game.intent({ type: 'vote', round: 0, k: 0 }, 'h');
  assert.deepEqual(t.state().voted, [], 'not during the show');
  t.until(PHASE.VOTE);
  const muse = t.state().muse;
  const others = ['h', 'g1', 'g2', 'g3'].filter((id) => id !== muse);
  const target = others[0];
  for (const bad of [-1, 4, 1.5, '1', null, undefined]) t.game.intent({ type: 'vote', round: 0, k: bad }, 'h');
  t.game.intent({ type: 'vote', round: 3, k: 0 }, 'h');
  t.game.intent({ type: 'vote', round: 0, k: 0 }, 'stranger');
  assert.deepEqual(t.state().voted, []);
  t.game.intent({ type: 'vote', round: 0, k: mine[target] }, muse);
  t.game.intent({ type: 'vote', round: 0, k: mine[others[1]] }, muse);
  assert.deepEqual(t.state().voted, [muse], 'one vote each');
  t.game.intent({ type: 'vote', round: 0, k: mine[others[1]] }, target);
  assert.equal(t.game.phase, PHASE.VOTE, 'two voters still out');
  const deadline = t.state().until;
  t.clock.t = deadline - 100; t.game.tick();
  assert.equal(t.game.phase, PHASE.VOTE);
  t.clock.t = deadline + 1; t.game.tick();
  assert.equal(t.game.phase, PHASE.REVEAL, 'the deadline closes the vote');
  const s = t.state();
  assert.equal(s.scores[target], POINTS.museVote + POINTS.rosette);
  assert.equal(s.scores[others[1]], POINTS.vote);
  assert.equal(s.result.winner, mine[target]);
  assert.equal(s.rosettes[target], 1);
  assert.equal(s.result.pieces.find((p) => p.k === mine[target]).author, target, 'signatures are revealed');
  t.game.intent({ type: 'vote', round: 0, k: mine[target] }, others[2]);
  assert.equal(t.state().scores[target], POINTS.museVote + POINTS.rosette, 'too late');
});

test('a dropped player cannot stall painting or voting, and a rejoiner gets the full picture', () => {
  const t = table();
  t.game.intent({ type: 'settings', rounds: 2 }, 'h');
  t.game.intent({ type: 'start' }, 'h');
  t.until(PHASE.PAINT);
  t.game.intent({ type: 'submit', round: 0, strokes: scribble() }, 'h');
  t.game.intent({ type: 'submit', round: 0, strokes: scribble(6) }, 'g1');
  assert.equal(t.game.phase, PHASE.PAINT);
  // g2 closes the tab mid-round
  t.roster.find((p) => p.id === 'g2').connected = false;
  t.game.rosterChanged();
  assert.equal(t.game.phase, PHASE.SHOW, 'the round carries on without them');
  t.until(PHASE.VOTE);
  // g1 reloads during the vote: the host re-sends everything
  const g1 = t.viewOf('g1');
  const mine = g1.you.k;
  g1.state = null; g1.pieces.clear(); g1.you = null;
  t.game.sync('g1');
  assert.equal(g1.state.phase, PHASE.VOTE);
  assert.equal(g1.pieces.size, 3);
  assert.equal(g1.you.k, mine);
  assert.equal(g1.you.vote, -1);
  const hk = t.viewOf('h').you.k;
  t.game.intent({ type: 'vote', round: 0, k: hk }, 'g1');
  assert.equal(t.game.phase, PHASE.VOTE);
  t.game.intent({ type: 'vote', round: 0, k: mine }, 'h');
  assert.equal(t.game.phase, PHASE.REVEAL, 'the absent g2 is not waited for');
  // g2 comes back during the reveal and is caught up
  t.roster.find((p) => p.id === 'g2').connected = true;
  t.game.rosterChanged();
  t.game.sync('g2');
  const g2 = t.viewOf('g2');
  assert.equal(g2.state.phase, PHASE.REVEAL);
  assert.equal(g2.pieces.get(`0:${g2.you.k}`).blank, true);
  assert.equal(g2.state.result.pieces.length, 3);
});

test('players who leave for good are replaced by bots so three easels remain', () => {
  const t = table();
  t.game.intent({ type: 'settings', rounds: 3 }, 'h');
  t.game.intent({ type: 'start' }, 'h');
  t.until(PHASE.PAINT);
  // both guests leave (removed from the roster entirely)
  t.roster.splice(1, 2);
  t.game.rosterChanged();
  t.game.intent({ type: 'submit', round: 0, strokes: scribble() }, 'h');
  assert.equal(t.game.phase, PHASE.SHOW);
  assert.equal(t.state().count, 3, 'their unfinished canvases still hang this round');
  t.until(PHASE.VOTE);
  const own = t.viewOf('h').you.k;
  t.game.intent({ type: 'vote', round: 0, k: (own + 1) % 3 }, 'h');
  assert.equal(t.game.phase, PHASE.REVEAL, 'only the host could vote');
  t.until(PHASE.INTRO);
  assert.equal(t.roster.length, 3, 'two bots were seated');
  assert.equal(t.roster.filter((p) => p.bot).length, 2);
  const s = t.state();
  assert.equal(s.cast.length, 5, 'departed players keep their line in the ledger');
  assert.ok(['h', 'b1', 'b2'].includes(s.muse), 'the Muse is someone still here');
  t.until(PHASE.PAINT);
  t.game.intent({ type: 'submit', round: 1, strokes: scribble() }, 'h');
  assert.equal(t.state().count, 3);
});

test('the host can hurry the ceremony along; guests cannot', () => {
  const t = table();
  t.game.intent({ type: 'settings', rounds: 2 }, 'h');
  t.game.intent({ type: 'start' }, 'h');
  t.game.intent({ type: 'skip' }, 'h');
  assert.equal(t.game.phase, PHASE.INTRO, 'the intro is not skippable');
  t.until(PHASE.PAINT);
  t.game.intent({ type: 'skip' }, 'h');
  assert.equal(t.game.phase, PHASE.PAINT, 'nor is painting');
  for (const id of ['h', 'g1', 'g2']) t.game.intent({ type: 'submit', round: 0, strokes: scribble() }, id);
  t.game.intent({ type: 'skip' }, 'g1');
  assert.equal(t.game.phase, PHASE.SHOW);
  t.game.intent({ type: 'skip' }, 'h');
  assert.equal(t.game.phase, PHASE.VOTE);
  t.game.intent({ type: 'skip' }, 'h');
  assert.equal(t.game.phase, PHASE.VOTE, 'the vote runs to its deadline');
  t.until(PHASE.REVEAL, 30000);
  t.game.intent({ type: 'skip' }, 'h');
  assert.equal(t.game.phase, PHASE.LEDGER);
  t.game.intent({ type: 'skip' }, 'h');
  assert.equal(t.game.phase, PHASE.INTRO);
  assert.equal(t.state().round, 1);
});

test('phase timestamps are on the shared clock and the muse rotates through a big room', () => {
  const ids = ['h', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7'];
  const t = table({ humans: ids, seed: 9 });
  t.game.publish();
  const max = maxRoundsFor(8, 45);
  assert.equal(t.state().rounds, max, 'eight players are capped');
  t.game.intent({ type: 'start' }, 'h');
  const muses = [];
  for (let round = 0; round < max; round++) {
    const intro = t.state();
    assert.equal(intro.at, t.clock.t);
    assert.equal(intro.until, t.clock.t + TIMING.intro);
    muses.push(intro.muse);
    t.until(PHASE.PAINT);
    for (const id of ids) t.game.intent({ type: 'submit', round, strokes: scribble() }, id);
    const show = t.state();
    assert.equal(show.until - show.at, TIMING.showLead + 8 * TIMING.showEach + TIMING.showTail);
    t.until(PHASE.VOTE);
    for (const id of ids) {
      const own = t.viewOf(id).you.k;
      t.game.intent({ type: 'vote', round, k: (own + 1) % 8 }, id);
    }
    assert.equal(t.game.phase, PHASE.REVEAL);
    t.until(round + 1 < max ? PHASE.INTRO : PHASE.FINAL);
  }
  assert.equal(new Set(muses).size, max, 'no repeats before everyone has had a turn');
  const sizes = t.sent.map((m) => JSON.stringify(m.msg).length);
  assert.ok(Math.max(...sizes) < 20000, `largest message ${Math.max(...sizes)} bytes`);
  const states = t.sent.filter((m) => m.msg.t === 'state').map((m) => JSON.stringify(m.msg).length);
  assert.ok(Math.max(...states) < 4000, `largest state snapshot ${Math.max(...states)} bytes`);
});
