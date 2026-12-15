import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNING } from '../tuning.mjs';
import {
  makeRng, createMatch, cleanChoice, cleanSettings, resolveRound, moodOf, standings, winners, publicView, isOver, isFinalRound, startingDepth,
} from '../rules.mjs';

const grab = (n, extra = {}) => ({ grab: n, trick: null, target: null, ...extra });
const table = (n = 4, opts = {}) => createMatch({ ids: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, n), rounds: 8, rng: makeRng(3), ...opts });
const asleep = (m) => { m.depth = 1e6; return m; }; // he will not wake
const onEdge = (m) => { m.depth = 0.01; return m; }; // anything wakes him

test('rng is repeatable and in range', () => {
  const a = makeRng(42); const b = makeRng(42);
  for (let i = 0; i < 100; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
  assert.notEqual(makeRng(1)(), makeRng(2)());
});

test('a new match seats everyone with empty sacks and both tricks', () => {
  const m = table(3);
  assert.deepEqual(m.ids, ['a', 'b', 'c']);
  for (const id of m.ids) assert.deepEqual(m.players[id], { sack: 0, bank: 0, lullaby: true, blame: true });
  assert.equal(m.round, 0);
  assert.ok(m.depth > 0);
});

test('settings are cleaned to known values', () => {
  assert.deepEqual(cleanSettings({ rounds: 6, sleeper: 'heavy' }), { rounds: 6, sleeper: 'heavy' });
  assert.deepEqual(cleanSettings({ rounds: 7, sleeper: 'coma' }), { rounds: TUNING.ROUNDS_DEFAULT, sleeper: 'normal' });
  assert.deepEqual(cleanSettings({ rounds: '8', sleeper: 'toString' }), { rounds: 8, sleeper: 'normal' });
  assert.ok(startingDepth(4, 'heavy') > startingDepth(4, 'normal'));
  assert.ok(startingDepth(4, 'light') < startingDepth(4, 'normal'));
  assert.ok(startingDepth(8) > startingDepth(2));
});

test('choices are validated: type, range, tricks, targets', () => {
  const m = table(3);
  assert.deepEqual(cleanChoice(m, 'a', { grab: 3 }), grab(3));
  assert.deepEqual(cleanChoice(m, 'a', { grab: 0, extra: 'ignored' }), grab(0));
  for (const bad of [null, undefined, 5, 'x', [], { grab: 6 }, { grab: -1 }, { grab: 2.5 }, { grab: '3' }, { grab: NaN }, {}]) {
    assert.equal(cleanChoice(m, 'a', bad), null, JSON.stringify(bad));
  }
  assert.equal(cleanChoice(m, 'zz', { grab: 1 }), null, 'unknown seat');
  assert.deepEqual(cleanChoice(m, 'a', { grab: 2, trick: 'lullaby', target: 'b' }), grab(2, { trick: 'lullaby' }), 'lullaby ignores targets');
  assert.deepEqual(cleanChoice(m, 'a', { grab: 2, trick: 'blame', target: 'b' }), grab(2, { trick: 'blame', target: 'b' }));
  assert.equal(cleanChoice(m, 'a', { grab: 2, trick: 'blame' }), null, 'blame needs a target');
  assert.equal(cleanChoice(m, 'a', { grab: 2, trick: 'blame', target: 'a' }), null, 'cannot blame yourself');
  assert.equal(cleanChoice(m, 'a', { grab: 2, trick: 'blame', target: 'zz' }), null, 'target must be seated');
  assert.equal(cleanChoice(m, 'a', { grab: 2, trick: 'sack' }), null, 'not a trick');
  assert.equal(cleanChoice(m, 'a', { grab: 2, trick: 'constructor' }), null, 'not a trick');
  m.players.a.blame = false;
  assert.equal(cleanChoice(m, 'a', { grab: 2, trick: 'blame', target: 'b' }), null, 'already spent');
  m.round = m.rounds;
  assert.equal(cleanChoice(m, 'a', { grab: 1 }), null, 'match is over');
});

test('grabs fill sacks, going home banks, and he sleeps through a quiet round', () => {
  const m = asleep(table(3));
  let out = resolveRound(m, { a: grab(2), b: grab(5), c: grab(1) }, makeRng(1));
  assert.equal(out.woke, false);
  assert.deepEqual(out.after, { a: { sack: 2, bank: 0 }, b: { sack: 5, bank: 0 }, c: { sack: 1, bank: 0 } });
  assert.deepEqual(out.grabs.map((g) => g.id), ['c', 'a', 'b'], 'smallest hand first, greediest last');
  assert.deepEqual(out.greediest, ['b']);
  out = resolveRound(m, { a: grab(0), b: grab(1), c: grab(1) }, makeRng(1));
  assert.deepEqual(out.homes, [{ id: 'a', banked: 2 }]);
  assert.deepEqual(m.players.a, { sack: 0, bank: 2, lullaby: true, blame: true });
  assert.equal(m.players.b.sack, 6);
  assert.equal(m.round, 2);
});

test('missing or invalid choices tiptoe home (the safe default)', () => {
  const m = onEdge(table(3));
  m.players.a.sack = 4; m.players.b.sack = 3;
  const out = resolveRound(m, { b: { grab: 99 } }, makeRng(1));
  assert.equal(out.woke, false, 'nobody grabbed, so nothing to hear');
  assert.equal(m.players.a.bank, 4);
  assert.equal(m.players.b.bank, 3);
  assert.equal(out.homes.length, 3);
});

test('when he wakes the greediest lose their sacks and banks are safe', () => {
  const m = onEdge(table(4));
  m.players.b.sack = 6; m.players.b.bank = 9; m.players.a.sack = 2; m.players.d.sack = 7;
  const out = resolveRound(m, { a: grab(1), b: grab(4), c: grab(3), d: grab(0) }, makeRng(1));
  assert.equal(out.woke, true);
  assert.deepEqual(out.losers, [{ id: 'b', lost: 10, why: 'greedy' }]);
  assert.deepEqual(m.players.b, { sack: 0, bank: 9, lullaby: true, blame: true });
  assert.equal(m.players.a.sack, 3, 'smaller hands keep what they took');
  assert.equal(m.players.c.sack, 3);
  assert.equal(m.players.d.bank, 7, 'went home before the noise');
  assert.equal(m.wakes, 1);
  assert.equal(moodOf(m), 0, 'he settles back into a deep sleep');
  assert.ok(m.depth > m.base * 0.9);
});

test('tied greediest hands all lose', () => {
  const m = onEdge(table(3));
  const out = resolveRound(m, { a: grab(3), b: grab(3), c: grab(2) }, makeRng(1));
  assert.deepEqual(out.greediest.sort(), ['a', 'b']);
  assert.deepEqual(out.losers.map((l) => l.id), ['a', 'b']);
  assert.equal(m.players.c.sack, 2);
});

test('a lone grabber is the greediest', () => {
  const m = onEdge(table(2));
  m.players.b.sack = 5;
  const out = resolveRound(m, { a: grab(1), b: grab(0) }, makeRng(1));
  assert.equal(out.woke, true);
  assert.deepEqual(out.losers, [{ id: 'a', lost: 1, why: 'greedy' }]);
  assert.equal(m.players.b.bank, 5);
});

test('noise adds up across rounds until it wakes him', () => {
  const m = table(4);
  m.depth = 30;
  let woke = 0; let rounds = 0;
  const rng = makeRng(9);
  while (!woke && rounds < 8) { woke = resolveRound(m, { a: grab(3), b: grab(3), c: grab(3), d: grab(3) }, rng).woke ? 1 : 0; rounds++; }
  assert.equal(woke, 1);
  assert.ok(rounds >= 2 && rounds <= 4, `took ${rounds} rounds`);
});

test('blame: the framed player loses their sack as well', () => {
  const m = onEdge(table(4));
  m.players.c.sack = 8;
  const out = resolveRound(m, { a: grab(1, { trick: 'blame', target: 'c' }), b: grab(5), c: grab(2), d: grab(1) }, makeRng(1));
  assert.deepEqual(out.losers, [{ id: 'b', lost: 5, why: 'greedy' }, { id: 'c', lost: 10, why: 'blamed' }]);
  assert.deepEqual(out.blames, [{ by: 'a', on: 'c', hit: true }]);
  assert.equal(m.players.a.blame, false, 'spent');
  assert.equal(m.players.a.sack, 1);
});

test('blame: the framer cannot be caught for greed that round', () => {
  const m = onEdge(table(3));
  m.players.a.sack = 9; m.players.c.sack = 4;
  const out = resolveRound(m, { a: grab(5, { trick: 'blame', target: 'c' }), b: grab(5), c: grab(1) }, makeRng(1));
  assert.deepEqual(out.spared, ['a']);
  assert.deepEqual(out.losers, [{ id: 'b', lost: 5, why: 'greedy' }, { id: 'c', lost: 5, why: 'blamed' }]);
  assert.equal(m.players.a.sack, 14);
});

test('blame: wasted on someone who went home, spent even if he sleeps, and framers can be framed', () => {
  let m = onEdge(table(3));
  m.players.c.sack = 6;
  let out = resolveRound(m, { a: grab(2, { trick: 'blame', target: 'c' }), b: grab(1), c: grab(0) }, makeRng(1));
  assert.deepEqual(out.blames, [{ by: 'a', on: 'c', hit: false }]);
  assert.deepEqual(out.losers, [], 'a was shielded and c was already home');
  assert.equal(m.players.c.bank, 6);

  m = asleep(table(3));
  out = resolveRound(m, { a: grab(2, { trick: 'blame', target: 'b' }), b: grab(1), c: grab(1) }, makeRng(1));
  assert.equal(out.woke, false);
  assert.equal(m.players.a.blame, false);
  assert.equal(cleanChoice(m, 'a', { grab: 1, trick: 'blame', target: 'b' }), null);

  m = onEdge(table(2));
  out = resolveRound(m, { a: grab(5, { trick: 'blame', target: 'b' }), b: grab(5, { trick: 'blame', target: 'a' }) }, makeRng(1));
  assert.deepEqual(out.losers.map((l) => [l.id, l.why]), [['a', 'blamed'], ['b', 'blamed']]);
});

test('lullaby soaks up noise for the round and is spent', () => {
  const quiet = table(4); quiet.depth = 6;
  const loud = table(4); loud.depth = 6;
  const picks = { a: grab(2), b: grab(2), c: grab(2), d: grab(2) };
  assert.equal(resolveRound(loud, picks, makeRng(4)).woke, true);
  const out = resolveRound(quiet, { ...picks, a: grab(2, { trick: 'lullaby' }) }, makeRng(4));
  assert.equal(out.woke, false);
  assert.deepEqual(out.lullabies, ['a']);
  assert.equal(quiet.players.a.lullaby, false);
});

test('final round: louder, and surviving sacks are carried home', () => {
  const m = asleep(table(3));
  m.round = m.rounds - 1;
  m.players.a.sack = 3; m.players.b.sack = 4; m.players.c.bank = 2;
  assert.equal(isFinalRound(m), true);
  const out = resolveRound(m, { a: grab(2), b: grab(0), c: grab(4) }, makeRng(1));
  assert.equal(out.final, true);
  assert.deepEqual(out.escaped, [{ id: 'a', banked: 5 }, { id: 'c', banked: 4 }]);
  assert.deepEqual(out.after, { a: { sack: 0, bank: 5 }, b: { sack: 0, bank: 4 }, c: { sack: 0, bank: 6 } });
  assert.equal(isOver(m), true);
  assert.throws(() => resolveRound(m, {}, makeRng(1)));

  const dawn = onEdge(table(3));
  dawn.round = dawn.rounds - 1;
  dawn.players.a.sack = 6;
  const caught = resolveRound(dawn, { a: grab(3), b: grab(1), c: grab(0) }, makeRng(1));
  assert.deepEqual(caught.losers, [{ id: 'a', lost: 9, why: 'greedy' }]);
  assert.deepEqual(caught.after.a, { sack: 0, bank: 0 });
  assert.deepEqual(caught.after.b, { sack: 0, bank: 1 });
});

test('mood bands only ever show 0..3 and follow the depth', () => {
  const m = table(4);
  const seen = [100, 5.3 * 4, 4 * 4, 2 * 4, 1 * 4, 0].map((d) => moodOf(m, d));
  assert.deepEqual(seen, [0, 0, 1, 2, 3, 3]);
});

test('standings share ranks on equal banks, winners can tie', () => {
  const m = table(4);
  m.players.a.bank = 5; m.players.b.bank = 9; m.players.c.bank = 9; m.players.d.bank = 1;
  assert.deepEqual(standings(m).map((r) => [r.id, r.rank]), [['b', 1], ['c', 1], ['a', 3], ['d', 4]]);
  assert.deepEqual(winners(m), ['b', 'c']);
});

test('the public view never carries the depth', () => {
  const m = table(3);
  const view = publicView(m);
  assert.equal(JSON.stringify(view).includes('depth'), false);
  assert.equal('base' in view, false);
  assert.deepEqual(Object.keys(view.players), ['a', 'b', 'c']);
  view.players.a.bank = 99;
  assert.equal(m.players.a.bank, 0, 'a copy, not the live match');
});
