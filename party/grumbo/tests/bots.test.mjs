import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPERAMENTS } from '../tuning.mjs';
import { makeRng, createMatch, resolveRound, cleanChoice, publicView, isOver } from '../rules.mjs';
import { createBotMemory, botChoose, botObserve, dealTemperaments } from '../bots.mjs';
import { playMatch, mixedTable } from '../sim.mjs';

const ids = ['a', 'b', 'c', 'd'];

test('every choice a bot makes is a legal one, in every seat, all match long', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const rng = makeRng(seed);
    const n = 2 + (seed % 7);
    const seats = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].slice(0, n);
    const match = createMatch({ ids: seats, rounds: [6, 8, 10][seed % 3], rng });
    const memories = seats.map((_, i) => createBotMemory(TEMPERAMENTS[(i + seed) % 4]));
    const spent = Object.fromEntries(seats.map((id) => [id, { lullaby: 0, blame: 0 }]));
    while (!isOver(match)) {
      const view = publicView(match);
      const choices = {};
      seats.forEach((id, i) => {
        const raw = botChoose({ me: id, view, memory: memories[i], rng });
        const clean = cleanChoice(match, id, raw);
        assert.ok(clean, `seed ${seed} ${memories[i].temperament} offered ${JSON.stringify(raw)}`);
        assert.notEqual(clean.target, id);
        if (clean.trick) spent[id][clean.trick] += 1;
        choices[id] = clean;
      });
      const outcome = resolveRound(match, choices, rng);
      seats.forEach((id, i) => botObserve(memories[i], id, outcome));
    }
    for (const id of seats) { assert.ok(spent[id].lullaby <= 1); assert.ok(spent[id].blame <= 1); }
  }
});

test('temperaments show: greedy hands are bigger than cautious ones', () => {
  const mean = { cautious: [0, 0], greedy: [0, 0], vengeful: [0, 0], copycat: [0, 0] };
  for (let seed = 1; seed <= 300; seed++) {
    const rng = makeRng(seed);
    const match = createMatch({ ids, rounds: 8, rng });
    const memories = ids.map((_, i) => createBotMemory(TEMPERAMENTS[i]));
    while (!isOver(match)) {
      const view = publicView(match);
      const choices = {};
      ids.forEach((id, i) => {
        choices[id] = botChoose({ me: id, view, memory: memories[i], rng });
        if (choices[id].grab > 0) { mean[TEMPERAMENTS[i]][0] += choices[id].grab; mean[TEMPERAMENTS[i]][1] += 1; }
      });
      const outcome = resolveRound(match, choices, rng);
      ids.forEach((id, i) => botObserve(memories[i], id, outcome));
    }
  }
  const avg = (t) => mean[t][0] / mean[t][1];
  assert.ok(avg('greedy') > avg('vengeful') && avg('vengeful') > avg('cautious'), JSON.stringify(Object.fromEntries(TEMPERAMENTS.map((t) => [t, avg(t).toFixed(2)]))));
  assert.ok(avg('greedy') - avg('cautious') > 1);
});

test('cautious bots go home with a full sack when he stirs; greedy ones stay', () => {
  const match = createMatch({ ids, rounds: 8, rng: makeRng(1) });
  match.depth = 1; // one eye open
  match.round = 3;
  for (const id of ids) match.players[id].sack = 6;
  const view = publicView(match);
  assert.equal(view.mood, 3);
  let cautiousHome = 0; let greedyHome = 0;
  for (let seed = 1; seed <= 100; seed++) {
    if (botChoose({ me: 'a', view, memory: createBotMemory('cautious'), rng: makeRng(seed) }).grab === 0) cautiousHome++;
    if (botChoose({ me: 'a', view, memory: createBotMemory('greedy'), rng: makeRng(seed) }).grab === 0) greedyHome++;
  }
  assert.equal(cautiousHome, 100);
  assert.equal(greedyHome, 0);
});

test('vengeful bots pin the blame back on whoever framed them', () => {
  const match = createMatch({ ids, rounds: 8, rng: makeRng(1) });
  const memory = createBotMemory('vengeful');
  botObserve(memory, 'a', {
    homes: [], grabs: [{ id: 'a', n: 2 }, { id: 'c', n: 3 }], lullabies: [],
    blames: [{ by: 'c', on: 'a', hit: true }], losers: [{ id: 'a', lost: 6, why: 'blamed' }],
  });
  assert.ok(memory.grudge.c >= 5);
  match.depth = 8; // restless
  match.round = 2;
  match.players.c.sack = 5; match.players.b.sack = 9; match.players.a.sack = 1;
  const choice = botChoose({ me: 'a', view: publicView(match), memory, rng: makeRng(3) });
  assert.equal(choice.trick, 'blame');
  assert.equal(choice.target, 'c', 'the grudge beats the fatter sack');
  assert.ok(choice.grab >= 3, 'and it gets loud on purpose');
});

test('copycat bots do what the leader just did', () => {
  const match = createMatch({ ids, rounds: 8, rng: makeRng(1) });
  match.depth = 1e6; match.round = 2;
  match.players.b.bank = 12;
  for (const lead of [1, 3, 5]) {
    let same = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const memory = createBotMemory('copycat');
      botObserve(memory, 'a', { homes: [], grabs: [{ id: 'b', n: lead }, { id: 'c', n: 2 }], lullabies: [], blames: [], losers: [] });
      if (botChoose({ me: 'a', view: publicView(match), memory, rng: makeRng(seed) }).grab === lead) same++;
    }
    assert.ok(same >= 70, `copied a ${lead} only ${same}/100 times`);
  }
});

test('on the final round a thief with nothing to lose goes for it, a leader goes home', () => {
  const match = createMatch({ ids, rounds: 8, rng: makeRng(1) });
  match.round = 7;
  match.players.a.bank = 20; match.players.a.sack = 5;
  const view = publicView(match);
  assert.equal(botChoose({ me: 'a', view, memory: createBotMemory('cautious'), rng: makeRng(1) }).grab, 0);
  assert.ok(botChoose({ me: 'b', view, memory: createBotMemory('cautious'), rng: makeRng(1) }).grab >= 3);
});

test('dealt temperaments are a mix', () => {
  const dealt = dealTemperaments(7, makeRng(5));
  assert.equal(dealt.length, 7);
  assert.equal(new Set(dealt.slice(0, 4)).size, 4);
});

test('a simulated match is repeatable from its seed', () => {
  const a = playMatch({ policies: mixedTable(5), seed: 77 });
  const b = playMatch({ policies: mixedTable(5), seed: 77 });
  assert.deepEqual(a, b);
  assert.equal(a.banks.length, 5);
});
