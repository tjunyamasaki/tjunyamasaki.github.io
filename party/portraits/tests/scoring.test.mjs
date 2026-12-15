import test from 'node:test';
import assert from 'node:assert/strict';
import { tally, standings, POINTS } from '../scoring.mjs';

const pieces = [{ k: 0, author: 'a' }, { k: 1, author: 'b' }, { k: 2, author: 'c' }, { k: 3, author: 'd' }];

test('each vote is worth 100, the Muse counts double, the winner gets a rosette bonus', () => {
  const r = tally({ pieces, votes: { a: 1, b: 2, c: 1, d: 2 }, museId: 'd' });
  const byK = Object.fromEntries(r.pieces.map((p) => [p.k, p]));
  assert.equal(byK[1].points, 2 * POINTS.vote);
  assert.equal(byK[2].points, POINTS.vote + POINTS.museVote + POINTS.rosette);
  assert.equal(byK[2].museLiked, true);
  assert.equal(byK[1].museLiked, false);
  assert.deepEqual(byK[1].voters.sort(), ['a', 'c']);
  assert.equal(r.winner, 2);
  assert.equal(r.acclaimed, true);
  assert.deepEqual(r.deltas, { a: 0, b: 200, c: 350, d: 0 });
});

test('votes for yourself or for a piece that does not exist are ignored', () => {
  const r = tally({ pieces, votes: { a: 0, b: 9, c: 3, x: 'nope' }, museId: 'a' });
  assert.equal(r.pieces.reduce((n, p) => n + p.voters.length, 0), 1);
  assert.equal(r.winner, 3);
  assert.equal(r.deltas.d, POINTS.vote + POINTS.rosette);
  assert.equal(r.deltas.a, 0);
});

test('ties: the Muse’s favourite wins, then more voters, then a finished canvas, then hanging order', () => {
  // 200 each: piece 0 by the Muse alone, piece 1 by two ordinary voters
  let r = tally({ pieces, votes: { d: 0, a: 1, c: 1 }, museId: 'd' });
  assert.equal(r.winner, 0);
  // no Muse vote: 1 voter each -> blank loses, then lower k
  r = tally({ pieces: [{ k: 0, author: 'a', blank: true }, { k: 1, author: 'b' }, { k: 2, author: 'c' }], votes: { b: 0, a: 2, c: 1 }, museId: 'zz' });
  assert.equal(r.winner, 1);
  r = tally({ pieces, votes: { a: 3, d: 2 }, museId: 'zz' });
  assert.equal(r.winner, 2);
});

test('nobody voted: a piece still hangs on the wall but no bonus is paid', () => {
  const r = tally({ pieces: [{ k: 0, author: 'a', blank: true }, { k: 1, author: 'b' }], votes: {}, museId: 'a' });
  assert.equal(r.acclaimed, false);
  assert.equal(r.winner, 1, 'the finished canvas is preferred');
  assert.deepEqual(r.deltas, { a: 0, b: 0 });
  assert.equal(tally({ pieces: [], votes: {}, museId: 'a' }).winner, null);
});

test('standings sort by score then rosettes and share ranks on ties', () => {
  const rows = standings({ a: 300, b: 500, c: 300, d: 0 }, { c: 1 });
  assert.deepEqual(rows.map((r) => r.id), ['b', 'c', 'a', 'd']);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4]);
  const tied = standings({ a: 100, b: 100, c: 50 });
  assert.deepEqual(tied.map((r) => r.rank), [1, 1, 3]);
});
