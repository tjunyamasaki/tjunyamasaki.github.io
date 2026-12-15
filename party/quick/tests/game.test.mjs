import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, drawOrder, standings, botSkill, BOTS, LENGTHS, TIMING } from '../game.mjs';
import { CHALLENGES, CHALLENGE_IDS } from '../challenges.mjs';
import { rngFrom, mulberry32 } from '../rng.mjs';

// A fake room: a roster, a clock and a log of everything the host sent.
function harness({ humans = 1, bots = 3, seed = 1, forceOrder = null } = {}) {
  const roster = [{ id: 'h', name: 'Host', avatar: { f: 0, c: 0 }, host: true, bot: false, connected: true }];
  for (let i = 1; i < humans; i++) roster.push({ id: `g${i}`, name: `Guest ${i}`, avatar: { f: i, c: 1 }, host: false, bot: false, connected: true });
  for (let i = 0; i < bots; i++) roster.push({ id: `b${i}`, name: BOTS[i].name, avatar: { ...BOTS[i].avatar, bot: BOTS[i].key }, host: false, bot: true, connected: true });
  const clock = { t: 1_000_000 };
  const sent = [];
  const direct = [];
  const locks = [];
  const game = createGame({
    players: () => roster.map((p) => ({ ...p })),
    broadcast: (msg, opts) => sent.push({ msg: JSON.parse(JSON.stringify(msg)), fast: Boolean(opts?.fast) }),
    sendTo: (id, msg) => direct.push({ id, msg: JSON.parse(JSON.stringify(msg)) }),
    now: () => clock.t,
    random: mulberry32(seed),
    lock: (v) => locks.push(v),
    forceOrder,
  });
  const snap = () => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i].msg.t === 'S') return sent[i].msg; return null; };
  const advance = (ms, step = 50) => { for (let d = 0; d < ms; d += step) { clock.t += step; game.tick(); } };
  /** Run until the phase changes (or give up). */
  const until = (test_, limit = 60000) => { let spent = 0; while (!test_() && spent < limit) { advance(50); spent += 50; } assert.ok(test_(), 'timed out waiting'); };
  return { game, roster, clock, sent, direct, locks, snap, advance, until };
}

/** A good, valid result for a human to report, and the time they would send it. */
function humanPlay(id, params) {
  const c = CHALLENGES[id];
  const plan = c.bot(params, { speed: 0.6, steady: 0.7, focus: 0.9, nerve: 0.4, jumpy: 0 }, rngFrom(99));
  return plan;
}

test('drawOrder: distinct challenges, with nerve/judgement represented', () => {
  for (let seed = 1; seed <= 300; seed++) {
    for (const n of Object.values(LENGTHS)) {
      const order = drawOrder(rngFrom(seed), n);
      assert.equal(order.length, n);
      assert.equal(new Set(order).size, n);
      for (const id of order) assert.ok(CHALLENGES[id]);
      assert.ok(order.filter((id) => ['nerve', 'judgement'].includes(CHALLENGES[id].kind)).length >= 2);
    }
  }
  const firsts = new Set();
  for (let seed = 1; seed <= 200; seed++) firsts.add(drawOrder(rngFrom(seed), 5)[0]);
  assert.equal(firsts.size, CHALLENGE_IDS.length, 'every challenge can open a match');
});

test('standings: ties share a place', () => {
  assert.deepEqual(standings({ a: 5, b: 9, c: 5, d: 0 }, ['a', 'b', 'c', 'd']), [
    { id: 'b', total: 9, place: 1 }, { id: 'a', total: 5, place: 2 }, { id: 'c', total: 5, place: 2 }, { id: 'd', total: 0, place: 4 },
  ]);
});

test('botSkill: profiles, levels and Wobbles', () => {
  const r = rngFrom(1);
  const turbo = botSkill({ bot: 'turbo' }, 'chill', r);
  const nana = botSkill({ bot: 'nana' }, 'chill', r);
  assert.ok(turbo.speed > nana.speed && turbo.jumpy > nana.jumpy && nana.steady > turbo.steady);
  assert.ok(botSkill({ bot: 'nana' }, 'sharp', r).focus > nana.focus);
  const rolls = new Set();
  for (let i = 0; i < 10; i++) rolls.add(botSkill({ bot: 'wobbles' }, 'chill', r).speed);
  assert.ok(rolls.size > 5, 'Wobbles is different every round');
  for (const trait of Object.values(botSkill(null, 'chill', r))) assert.ok(trait >= 0 && trait <= 1);
  assert.equal(new Set(BOTS.map((b) => b.key)).size, BOTS.length);
});

test('only the host starts, only from the lobby, only with two or more players', () => {
  const lonely = harness({ humans: 1, bots: 0 });
  lonely.game.intent({ t: 'start' }, 'h');
  assert.equal(lonely.game.state.phase, 'lobby');

  const h = harness({ humans: 2, bots: 1 });
  h.game.intent({ t: 'start' }, 'g1');
  assert.equal(h.game.state.phase, 'lobby', 'a guest cannot start');
  h.game.intent({ t: 'start' }, 'stranger');
  h.game.intent({ t: 'start', from: 'h', id: 'h', host: true }, 'g1');
  assert.equal(h.game.state.phase, 'lobby', 'identity in the payload is ignored');
  h.game.intent(null, 'h'); h.game.intent('start', 'h'); h.game.intent([], 'h'); h.game.intent({ t: 'nope' }, 'h');
  h.game.intent({ t: 'set', length: 'long', bots: 'sharp' }, 'g1');
  assert.equal(h.game.state.settings.length, 'classic');
  h.game.intent({ t: 'set', length: 'bogus', bots: 7 }, 'h');
  assert.deepEqual(h.game.state.settings, { length: 'classic', bots: 'chill' });
  h.game.intent({ t: 'set', length: '__proto__' }, 'h');
  assert.equal(h.game.state.settings.length, 'classic');
  h.game.intent({ t: 'set', length: 'short', bots: 'sharp' }, 'h');
  assert.deepEqual(h.game.state.settings, { length: 'short', bots: 'sharp' });
  h.game.intent({ t: 'start' }, 'h');
  assert.equal(h.game.state.phase, 'round');
  assert.deepEqual(h.locks, [true], 'the room locks while a match runs');
  assert.equal(h.game.state.match.n, 5);
  const before = h.snap().match.round.seed;
  h.game.intent({ t: 'start' }, 'h');
  h.game.intent({ t: 'set', length: 'long' }, 'h');
  assert.equal(h.snap().match.round.seed, before, 'start and settings are ignored mid-match');
  assert.equal(h.game.state.settings.length, 'short');
});

test('a round is scheduled ahead on the shared clock with id, seed and params', () => {
  const h = harness({ humans: 2, bots: 2, seed: 5 });
  h.game.intent({ t: 'start' }, 'h');
  const s = h.snap();
  assert.equal(s.phase, 'round');
  const round = s.match.round;
  assert.equal(round.startAt, h.clock.t + TIMING.intro);
  assert.equal(round.endAt, round.startAt + CHALLENGES[round.id].duration);
  assert.ok(round.deadline > round.endAt);
  assert.deepEqual(round.params, CHALLENGES[round.id].setup(rngFrom(round.seed), { players: 4 }), 'params are reproducible from the seed');
  assert.deepEqual(s.match.seats.map((x) => x.id), ['h', 'g1', 'b0', 'b1']);
  assert.deepEqual(round.done, []);
});

test('reports: one per player, validated, in the window, never from the payload', () => {
  const h = harness({ humans: 3, bots: 0, forceOrder: ['mash', 'toast'] });
  h.game.intent({ t: 'start' }, 'h');
  const round = h.snap().match.round;
  // before the start: ignored
  h.game.intent({ t: 'r', r: 0, d: { taps: 10 } }, 'h');
  assert.deepEqual(h.game.state.match.round.done, []);
  h.clock.t = round.startAt + 5000;
  h.game.intent({ t: 'r', r: 1, d: { taps: 10 } }, 'h'); // wrong round
  h.game.intent({ t: 'r', r: 0, d: { taps: 9999 } }, 'h'); // impossible
  h.game.intent({ t: 'r', r: 0, d: 'lots' }, 'h');
  h.game.intent({ t: 'r', r: 0, d: { taps: 30 } }, 'nobody');
  assert.deepEqual(h.game.state.match.round.done, []);
  h.game.intent({ t: 'r', r: 0, d: { taps: 30 }, id: 'g1' }, 'h');
  assert.deepEqual(h.game.state.match.round.done, ['h'], 'credited to the sender, not the id in the payload');
  h.game.intent({ t: 'r', r: 0, d: { taps: 70 } }, 'h'); // second report ignored
  h.game.intent({ t: 'r', r: 0, d: { taps: 41 } }, 'g1');
  assert.deepEqual(h.sent.filter((m) => m.msg.t === 'done').map((m) => m.msg.id), ['h', 'g1']);
  assert.ok(h.sent.filter((m) => m.msg.t === 'done').every((m) => !m.fast), 'done notices go on the reliable channel');
  // g2 never reports: the deadline moves the match on regardless
  h.until(() => h.game.state.phase === 'results');
  assert.ok(h.clock.t >= round.deadline, 'waited for the deadline because g2 was still connected');
  const rows = h.snap().match.last.rows;
  assert.deepEqual(rows.map((r) => [r.id, r.rank, r.pts]), [['g1', 1, 10], ['h', 2, 7], ['g2', 3, 0]]);
  assert.equal(rows[0].res.taps, 41);
  assert.ok(rows[2].none);
  // a late report for the finished round does nothing
  h.game.intent({ t: 'r', r: 0, d: { taps: 50 } }, 'g2');
  assert.equal(h.game.state.match.totals.g2, 0);
});

test('when everyone has reported the round ends early', () => {
  const h = harness({ humans: 2, bots: 0, forceOrder: ['greedy', 'mash'] });
  h.game.intent({ t: 'start' }, 'h');
  const round = h.snap().match.round;
  h.clock.t = round.startAt + 1500;
  h.game.intent({ t: 'r', r: 0, d: { pick: 3 } }, 'h');
  h.game.intent({ t: 'r', r: 0, d: { pick: 2 } }, 'g1');
  h.advance(TIMING.early + 100);
  assert.equal(h.game.state.phase, 'results');
  assert.ok(h.clock.t < round.endAt, 'did not wait out the clock');
  assert.equal(h.game.state.match.totals.h, 12, 'biggest unique slice: 10 + perfect 2');
});

test('a dropped player never stalls a round and scores as a no-show', () => {
  const h = harness({ humans: 3, bots: 1, forceOrder: ['hold', 'mash', 'toast'] });
  h.game.intent({ t: 'start' }, 'h');
  h.roster.find((p) => p.id === 'g2').connected = false; // phone locked
  const round = h.snap().match.round;
  h.clock.t = round.startAt + 4000;
  h.game.intent({ t: 'r', r: 0, d: { ms: round.params.target + 30 } }, 'h');
  h.game.intent({ t: 'r', r: 0, d: { ms: round.params.target - 400 } }, 'g1');
  h.until(() => h.game.state.phase === 'results', 4000);
  assert.ok(h.clock.t < round.deadline, 'did not wait for the dropped phone');
  const rows = h.snap().match.last.rows;
  const gone = rows.find((r) => r.id === 'g2');
  assert.ok(gone.none && gone.pts === 0);
  assert.equal(rows[rows.length - 1].id, 'g2');
  // a player who leaves for good (removed from the roster) is also not waited for
  h.roster.splice(h.roster.findIndex((p) => p.id === 'g1'), 1);
  h.until(() => h.game.state.phase === 'round');
  const second = h.snap().match.round;
  h.clock.t = second.startAt + 5000;
  h.game.intent({ t: 'r', r: 1, d: { taps: 33 } }, 'h');
  h.game.intent({ t: 'r', r: 1, d: { taps: 60 } }, 'g1'); // no longer in the room: ignored
  h.until(() => h.game.state.phase === 'results', 3000);
  const rows2 = h.snap().match.last.rows;
  assert.ok(rows2.find((r) => r.id === 'g1').none, 'their seat stays on the table as a no-show');
  assert.equal(rows2.length, 4);
});

test('a full match with bots runs to the podium, doubles the final and can be replayed', () => {
  for (const length of ['short', 'classic', 'long']) {
    const h = harness({ humans: 1, bots: 3, seed: 7 + LENGTHS[length] });
    h.game.intent({ t: 'set', length }, 'h');
    h.game.intent({ t: 'start' }, 'h');
    const n = LENGTHS[length];
    const seenIds = [];
    let checked = 0;
    for (let i = 0; i < n; i++) {
      h.until(() => h.game.state.phase === 'round' && h.game.state.match.round.i === i);
      const round = h.snap().match.round;
      seenIds.push(round.id);
      assert.equal(round.final, i === n - 1);
      const play = humanPlay(round.id, round.params);
      h.until(() => h.clock.t >= round.startAt + play.at);
      h.game.intent({ t: 'r', r: i, d: play.res }, 'h');
      h.until(() => h.game.state.phase !== 'round');
      const last = h.snap().match.last;
      assert.equal(last.i, i);
      assert.equal(last.rows.length, 4);
      assert.ok(h.clock.t <= round.deadline + 100);
      assert.ok(last.rows.some((r) => r.id === 'h' && !r.none), 'the human result was accepted');
      for (const row of last.rows.filter((r) => r.id !== 'h')) assert.ok(!row.none, `${round.id}: bot ${row.id} reported`);
      for (let k = 1; k < last.rows.length; k++) assert.ok(last.rows[k].rank >= last.rows[k - 1].rank);
      if (round.final) assert.ok(last.rows.filter((r) => !r.bust).every((r) => r.pts % 2 === 0), 'final round is worth double');
      assert.ok(last.until > last.at && last.tableAt > last.at);
      checked++;
    }
    assert.equal(checked, n);
    assert.equal(new Set(seenIds).size, n, 'no challenge repeats');
    h.until(() => h.game.state.phase === 'podium');
    const s = h.snap();
    assert.equal(s.phase, 'podium');
    const sum = Object.values(s.match.totals).reduce((a, b) => a + b, 0);
    assert.ok(sum > 0);
    assert.ok(Object.values(s.match.totals).every((v) => Number.isInteger(v) && v >= 0));
    // play again: guests cannot, the host can; back to an unlocked lobby
    h.game.intent({ t: 'again' }, 'b0');
    assert.equal(h.game.state.phase, 'podium');
    h.game.intent({ t: 'again' }, 'h');
    assert.equal(h.game.state.phase, 'lobby');
    assert.equal(h.snap().match, null);
    assert.equal(h.locks.at(-1), false);
    h.game.intent({ t: 'start' }, 'h');
    assert.equal(h.game.state.phase, 'round');
    assert.equal(h.game.state.match.round.i, 0);
  }
});

test('bots carry a whole match on their own when the humans vanish', () => {
  const h = harness({ humans: 2, bots: 2, seed: 3 });
  h.game.intent({ t: 'start' }, 'h');
  h.roster.find((p) => p.id === 'g1').connected = false;
  h.roster.find((p) => p.id === 'h').connected = false; // (cannot really happen to the host; proves nothing waits on humans)
  h.until(() => h.game.state.phase === 'podium', 400000);
  const totals = h.snap().match.totals;
  assert.equal(totals.h, 0);
  assert.equal(totals.g1, 0);
  assert.ok(totals.b0 + totals.b1 > 0);
});

test('progress goes out on the fast channel, small and self-contained; snapshots sync a rejoiner', () => {
  const h = harness({ humans: 2, bots: 2, forceOrder: ['mash', 'hold'] });
  h.game.intent({ t: 'start' }, 'h');
  const round = h.snap().match.round;
  h.clock.t = round.startAt + 10;
  h.game.intent({ t: 'p', r: 0, v: 0.4 }, 'g1');
  h.game.intent({ t: 'p', r: 0, v: 7 }, 'h'); // out of range
  h.game.intent({ t: 'p', r: 3, v: 0.5 }, 'h'); // wrong round
  h.game.intent({ t: 'p', r: 0, v: 0.5 }, 'b0'); // bots do not send
  h.advance(2000);
  const prog = h.sent.filter((m) => m.msg.t === 'prog');
  assert.ok(prog.length >= 3);
  assert.ok(prog.every((m) => m.fast));
  assert.ok(prog.every((m) => JSON.stringify(m.msg).length < 400));
  const latest = prog.at(-1).msg;
  assert.equal(latest.r, 0);
  assert.equal(latest.p.g1, 0.4);
  assert.equal(latest.p.h, undefined);
  assert.ok(latest.p.b0 > 0 && latest.p.b0 < 1, 'bots show simulated progress');
  // a rejoiner gets the whole state, including who is already done
  h.clock.t = round.startAt + 5000;
  h.game.intent({ t: 'r', r: 0, d: { taps: 30 } }, 'g1');
  h.game.sync('g1');
  const sync = h.direct.at(-1);
  assert.equal(sync.id, 'g1');
  assert.equal(sync.msg.t, 'S');
  assert.equal(sync.msg.phase, 'round');
  assert.ok(sync.msg.match.round.done.includes('g1'));
  assert.equal(sync.msg.match.round.startAt, round.startAt);
  assert.ok(JSON.stringify(sync.msg).length < 8000);
});

test('bots are beatable and beat each other: no one personality wins everything', () => {
  const wins = {};
  const matches = 60;
  for (let seed = 1; seed <= matches; seed++) {
    const h = harness({ humans: 1, bots: 6, seed });
    h.roster.find((p) => p.id === 'h').connected = false;
    h.game.intent({ t: 'start' }, 'h');
    h.until(() => h.game.state.phase === 'podium', 400000);
    const s = h.snap();
    const top = standings(s.match.totals, s.match.seats.map((x) => x.id))[0];
    const name = s.match.seats.find((x) => x.id === top.id).name;
    wins[name] = (wins[name] || 0) + 1;
  }
  assert.ok(Object.keys(wins).length >= 4, `at least four different bots win matches: ${JSON.stringify(wins)}`);
  assert.ok(Math.max(...Object.values(wins)) <= matches * 0.6, `nobody dominates: ${JSON.stringify(wins)}`);
});

test('sync: anyone seated can ask for the snapshot again, strangers cannot, and it is rate limited', () => {
  const h = harness({ humans: 2, bots: 1 });
  h.game.intent({ t: 'sync' }, 'g1');
  assert.equal(h.direct.length, 1);
  assert.equal(h.direct[0].id, 'g1');
  assert.equal(h.direct[0].msg.t, 'S');
  assert.equal(h.direct[0].msg.phase, 'lobby');
  h.game.intent({ t: 'sync' }, 'g1'); // too soon
  h.game.intent({ t: 'sync' }, 'nobody');
  assert.equal(h.direct.length, 1);
  h.clock.t += 500;
  h.game.intent({ t: 'sync' }, 'g1');
  assert.equal(h.direct.length, 2);
  // mid-round the reply is the scheduled round, complete
  h.game.intent({ t: 'start' }, 'h');
  h.clock.t += 500;
  h.game.intent({ t: 'sync' }, 'g1');
  const last = h.direct.at(-1).msg;
  assert.equal(last.phase, 'round');
  assert.ok(last.match.round.startAt > h.clock.t);
  assert.ok(last.match.round.params);
});
