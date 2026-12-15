// The tuning, checked by playing thousands of bot matches. If you change a
// number in tuning.mjs or a bot's style, this is what tells you whether the
// game still behaves. `node party/grumbo/sim.mjs` prints the full report.

import test from 'node:test';
import assert from 'node:assert/strict';
import { simulate, mixedTable, REFERENCE } from '../sim.mjs';

const GAMES = 2500;
const SIZES = [2, 3, 4, 5, 6, 8];
const bots = (players) => (g) => mixedTable(players, g);
const withGuest = (players, policy) => (g) => { const seats = mixedTable(players, g); seats[g % players] = policy; return seats; };

test('he wakes two to four times in a typical eight-round game, at every table size', () => {
  for (const players of SIZES) {
    const r = simulate({ games: GAMES, table: bots(players) });
    assert.ok(r.meanWakes >= 2.2 && r.meanWakes <= 3.6, `${players} players: mean wakes ${r.meanWakes.toFixed(2)}`);
    assert.ok(r.wakes2to4 >= 0.85, `${players} players: only ${(r.wakes2to4 * 100).toFixed(0)}% of games had 2-4 wakes`);
  }
});

test('his body language is honest: deep sleep is much safer than a twitching ear', () => {
  for (const players of SIZES) {
    const [deep, , restless, eye] = simulate({ games: GAMES, table: bots(players) }).wakeChanceByMood;
    assert.ok(deep < 0.2, `${players} players: wakes from deep sleep ${deep.toFixed(2)}`);
    assert.ok(restless > deep * 2 && eye > deep * 2, `${players} players: ${deep.toFixed(2)} / ${restless.toFixed(2)} / ${eye.toFixed(2)}`);
  }
});

test('always-grab-big does not dominate (it does terribly)', () => {
  for (const players of SIZES) {
    const r = simulate({ games: GAMES, table: withGuest(players, 'grabBig'), seed: 7 });
    assert.ok(r.perPolicy.grabBig.winRate < 0.6 / players, `${players} players: grabBig wins ${r.perPolicy.grabBig.winRate.toFixed(2)}`);
  }
});

test('always-bank-early does not dominate either', () => {
  for (const players of SIZES) {
    const r = simulate({ games: GAMES, table: withGuest(players, 'bankEarly'), seed: 7 });
    assert.ok(r.perPolicy.bankEarly.winRate < 0.6 / players, `${players} players: bankEarly wins ${r.perPolicy.bankEarly.winRate.toFixed(2)}`);
  }
});

test('no other simple-minded strategy beats an even share by much', () => {
  for (const players of SIZES) {
    for (const policy of Object.keys(REFERENCE)) {
      const r = simulate({ games: GAMES, table: withGuest(players, policy), seed: 13 });
      assert.ok(r.perPolicy[policy].winRate < 1.25 / players, `${players} players: ${policy} wins ${r.perPolicy[policy].winRate.toFixed(2)}`);
    }
  }
});

test('games are usually undecided going into the last two rounds', () => {
  for (const players of SIZES) {
    const r = simulate({ games: GAMES, table: bots(players) });
    // The front-runner with two rounds to go still loses a good share of the time...
    assert.ok(r.leaderHeldRate < 0.75, `${players} players: leader converts ${r.leaderHeldRate.toFixed(2)}`);
    // ...and most matches have the top two within one good hand of each other.
    assert.ok(r.closeRate > 0.5, `${players} players: close in ${r.closeRate.toFixed(2)}`);
  }
});

test('every temperament wins sometimes, none runs the table (four players)', () => {
  const r = simulate({ games: GAMES * 2, table: bots(4) });
  for (const [temper, v] of Object.entries(r.perPolicy)) {
    assert.ok(v.winRate > 0.08 && v.winRate < 0.5, `${temper} wins ${v.winRate.toFixed(2)}`);
  }
});

test('works at both ends: 2 and 8 players score, lose and bank sensibly', () => {
  for (const players of [2, 8]) {
    const r = simulate({ games: GAMES, table: bots(players) });
    assert.ok(r.meanWinningBank > 10 && r.meanWinningBank < 32, `${players}: winning bank ${r.meanWinningBank.toFixed(1)}`);
    assert.ok(r.meanLostPerGame > 5, `${players}: Grumbo took ${r.meanLostPerGame.toFixed(1)} a game`);
    assert.ok(r.sharedWinRate < 0.35, `${players}: shared wins ${r.sharedWinRate.toFixed(2)}`);
  }
});

test('the host settings do what they say', () => {
  const light = simulate({ games: 1500, table: bots(4), sleeper: 'light' }).meanWakes;
  const normal = simulate({ games: 1500, table: bots(4) }).meanWakes;
  const heavy = simulate({ games: 1500, table: bots(4), sleeper: 'heavy' }).meanWakes;
  assert.ok(light > normal && normal > heavy, `${light.toFixed(2)} > ${normal.toFixed(2)} > ${heavy.toFixed(2)}`);
  const six = simulate({ games: 1500, table: bots(4), rounds: 6 }).meanWakes;
  const ten = simulate({ games: 1500, table: bots(4), rounds: 10 }).meanWakes;
  assert.ok(six < normal && normal < ten, `${six.toFixed(2)} < ${normal.toFixed(2)} < ${ten.toFixed(2)}`);
  assert.ok(six >= 1.5 && ten <= 5, 'still a sensible number of wakes at 6 and 10 rounds');
});
