import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRng, createMatch, resolveRound } from '../rules.mjs';
import { buildReveal, stepAt, stateAt } from '../script.mjs';

const names = { a: 'Pip', b: 'Mo', c: 'Dot', d: 'Bram' };
const grab = (n, extra = {}) => ({ grab: n, trick: null, target: null, ...extra });
function round(setup, choices, seed = 2) {
  const m = createMatch({ ids: ['a', 'b', 'c', 'd'], rounds: 8, rng: makeRng(seed) });
  setup(m);
  const outcome = resolveRound(m, choices, makeRng(seed));
  return { outcome, script: buildReveal(outcome, { names, rounds: 8, rng: makeRng(seed) }) };
}

test('steps are contiguous and add up to the duration', () => {
  const { script } = round((m) => { m.depth = 1e6; }, { a: grab(2), b: grab(5), c: grab(0), d: grab(1) });
  let t = 0;
  for (const step of script.steps) { assert.equal(step.t, t); assert.ok(step.d > 0); t += step.d; }
  assert.equal(script.duration, t);
  assert.ok(script.duration > 4000 && script.duration < 9000, `quiet round lasts ${script.duration}`);
});

test('a quiet round: hush, homes, hands smallest first, hold, sleep, settle', () => {
  const { script } = round((m) => { m.depth = 1e6; m.players.c.sack = 4; }, { a: grab(2), b: grab(5), c: grab(0), d: grab(1) });
  assert.deepEqual(script.steps.map((s) => s.k), ['hush', 'homes', 'grab', 'grab', 'grab', 'hold', 'sleep', 'settle']);
  const grabs = script.steps.filter((s) => s.k === 'grab');
  assert.deepEqual(grabs.map((s) => [s.id, s.n]), [['d', 1], ['a', 2], ['b', 5]]);
  assert.equal(grabs.at(-1).last, true);
  assert.ok(grabs.at(-1).d > grabs[0].d, 'the greediest hand lingers');
  assert.match(script.steps[1].line, /Dot tiptoed home with 4/);
  assert.match(grabs.at(-1).line, /Then Mo took five/);
  assert.equal(script.woke, false);
  assert.deepEqual(script.after.c, { sack: 0, bank: 4 });
});

test('a wake carries who lost what, the roar and the blames', () => {
  const { script, outcome } = round(
    (m) => { m.depth = 0.01; m.players.c.sack = 6; },
    { a: grab(1, { trick: 'blame', target: 'c' }), b: grab(4), c: grab(2), d: grab(1, { trick: 'lullaby' }) },
  );
  assert.equal(outcome.woke, false, 'the lullaby saved them');
  const again = round(
    (m) => { m.depth = 0.01; m.players.c.sack = 6; },
    { a: grab(1, { trick: 'blame', target: 'c' }), b: grab(4), c: grab(2), d: grab(1) },
  ).script;
  assert.equal(again.woke, true);
  const wake = again.steps.find((s) => s.k === 'wake');
  assert.ok(wake.roar.length > 5);
  assert.deepEqual(wake.losers, [{ id: 'b', lost: 4, why: 'greedy' }]);
  const blame = again.steps.find((s) => s.k === 'blame');
  assert.deepEqual([blame.by, blame.on, blame.hit, blame.lost], ['a', 'c', true, 8]);
  assert.match(blame.line, /Pip pinned it on Dot, who lost 8/);
  assert.equal(again.steps.at(-1).k, 'settle');
  assert.equal(again.steps.at(-1).mood, 0);
  assert.ok(script.steps.some((s) => s.k === 'lullaby' && s.ids[0] === 'd'));
  assert.ok(script.steps.some((s) => s.k === 'blame' && s.hit === false), 'a blame that came to nothing is still shown');
});

test('the final round announces dawn and the escape', () => {
  const { script } = round((m) => { m.depth = 1e6; m.round = 7; m.players.a.sack = 3; }, { a: grab(2), b: grab(0), c: grab(1), d: grab(0) });
  assert.equal(script.final, true);
  assert.match(script.steps[0].line, /Dawn/);
  const escape = script.steps.find((s) => s.k === 'escape');
  assert.deepEqual(escape.escaped, [{ id: 'a', banked: 5 }, { id: 'c', banked: 1 }]);
});

test('everyone home is a short, sleepy script', () => {
  const { script } = round((m) => { m.depth = 0.01; }, {});
  assert.deepEqual(script.steps.map((s) => s.k), ['hush', 'homes', 'sleep', 'settle']);
});

test('same outcome and seed give the same script; stepAt finds the place', () => {
  const one = round((m) => { m.depth = 1e6; }, { a: grab(2), b: grab(3), c: grab(3), d: grab(1) }, 11).script;
  const two = round((m) => { m.depth = 1e6; }, { a: grab(2), b: grab(3), c: grab(3), d: grab(1) }, 11).script;
  assert.deepEqual(one, two);
  assert.equal(stepAt(one, -50), 0);
  assert.equal(stepAt(one, 0), 0);
  assert.equal(stepAt(one, one.steps[1].t), 1);
  assert.equal(stepAt(one, one.steps[3].t + 10), 3);
  assert.equal(stepAt(one, one.duration), one.steps.length);
  assert.equal(stepAt(one, one.duration + 99999), one.steps.length);
  assert.ok(JSON.stringify(one).length < 6000, 'fits easily in one reliable message');
});

test('stateAt replays the script to any point and always lands on the final totals', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = makeRng(seed);
    const m = createMatch({ ids: ['a', 'b', 'c', 'd'], rounds: 8, rng });
    for (const id of m.ids) m.players[id].sack = Math.floor(rng() * 8);
    m.depth = rng() < 0.5 ? 0.01 : 1e6;
    if (seed % 4 === 0) m.round = 7;
    const pick = (id) => ({ grab: Math.floor(rng() * 6), trick: rng() < 0.3 ? 'blame' : null, target: ['a', 'b', 'c', 'd'].find((x) => x !== id) });
    const outcome = resolveRound(m, { a: pick('a'), b: pick('b'), c: pick('c'), d: pick('d') }, rng);
    const script = buildReveal(outcome, { names, rounds: 8, rng });
    const start = stateAt(script, 0);
    assert.deepEqual(start.totals, script.before);
    assert.equal(start.mood, script.moodBefore);
    const end = stateAt(script, script.steps.length);
    assert.deepEqual(end.totals, script.after, `seed ${seed}`);
    assert.equal(end.mood, script.moodAfter);
    assert.equal(end.awake, false);
    // Replaying step by step gets to the same place without the final override.
    const last = stateAt(script, script.steps.length - 1);
    assert.deepEqual(last.totals, script.after, `seed ${seed} before settle`);
    if (script.woke) {
      const wakeIndex = script.steps.findIndex((s) => s.k === 'wake');
      assert.equal(stateAt(script, wakeIndex + 1).awake, true);
      assert.equal(stateAt(script, wakeIndex).awake, false);
    }
  }
});
