import test from 'node:test';
import assert from 'node:assert/strict';
import { CHALLENGES, CHALLENGE_IDS, rankRound, circleScore, hatX, oddReplay, swipeExpected, swipeCorrect, NO_SHOW, RANK_POINTS, PERFECT_BONUS, SLACK } from '../challenges.mjs';
import { rngFrom, mulberry32 } from '../rng.mjs';

const SKILLS = [
  { speed: 0.1, steady: 0.1, focus: 0.1, nerve: 0.1, jumpy: 0.0 },
  { speed: 0.5, steady: 0.5, focus: 0.5, nerve: 0.5, jumpy: 0.3 },
  { speed: 1, steady: 1, focus: 1, nerve: 1, jumpy: 1 },
];

test('the pool has at least eight challenges with the common interface', () => {
  assert.ok(CHALLENGE_IDS.length >= 8);
  for (const id of CHALLENGE_IDS) {
    const c = CHALLENGES[id];
    assert.equal(c.id, id);
    for (const fn of ['setup', 'clean', 'judge', 'judgeAll', 'bot']) assert.equal(typeof c[fn], 'function', `${id}.${fn}`);
    assert.ok(c.title && c.say && ['pink', 'blue', 'yellow'].includes(c.ink), id);
    assert.ok(c.duration >= 5000 && c.duration <= 8500, `${id} lasts five to eight-ish seconds`);
    assert.ok(['reflex', 'nerve', 'judgement', 'precision'].includes(c.kind));
  }
  const brainy = CHALLENGE_IDS.filter((id) => ['nerve', 'judgement'].includes(CHALLENGES[id].kind));
  assert.ok(brainy.length >= 3, 'several challenges are about nerve or judgement');
});

test('setup is deterministic from the seed and survives JSON', () => {
  for (const id of CHALLENGE_IDS) {
    for (const seed of [1, 42, 0xdeadbeef, 4294967295]) {
      const a = CHALLENGES[id].setup(rngFrom(seed), { players: 4 });
      const b = CHALLENGES[id].setup(rngFrom(seed), { players: 4 });
      assert.deepEqual(a, b, id);
      assert.deepEqual(JSON.parse(JSON.stringify(a)), a, `${id} params are plain JSON`);
    }
    const one = JSON.stringify(CHALLENGES[id].setup(rngFrom(7), { players: 4 }));
    const differs = [8, 9, 10, 11, 12].some((seed) => JSON.stringify(CHALLENGES[id].setup(rngFrom(seed), { players: 4 })) !== one);
    assert.ok(differs, `${id} varies with the seed`);
  }
});

test('bots always produce a plausible, valid result that is reported inside the window', () => {
  for (const id of CHALLENGE_IDS) {
    const c = CHALLENGES[id];
    for (let seed = 1; seed <= 300; seed++) {
      const p = c.setup(rngFrom(seed), { players: 2 + (seed % 7) });
      for (const skill of SKILLS) {
        const r = rngFrom(mulberry32(seed * 977 + 13));
        const plan = c.bot(p, skill, r);
        assert.ok(plan.at >= 0 && plan.at <= c.duration, `${id} seed ${seed}: bot reports at ${plan.at}`);
        const cleaned = c.clean(p, plan.res, plan.at + 1);
        assert.ok(cleaned, `${id} seed ${seed}: bot result rejected ${JSON.stringify(plan.res)}`);
        const o = c.judge(p, cleaned);
        assert.equal(typeof o.label, 'string');
        assert.ok(Number.isFinite(o.v));
      }
    }
  }
});

test('bot results are spread out, and skill matters', () => {
  const mean = (id, skill) => {
    const c = CHALLENGES[id];
    let sum = 0; let n = 0; let busts = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const p = c.setup(rngFrom(seed), { players: 4 });
      const plan = c.bot(p, skill, rngFrom(seed + 5000));
      const o = c.judge(p, c.clean(p, plan.res, plan.at + 1));
      if (o.bust) busts++; else { sum += o.v; n++; }
    }
    return { mean: sum / Math.max(1, n), busts };
  };
  const good = { speed: 0.9, steady: 0.9, focus: 0.9, nerve: 0.6, jumpy: 0.05 };
  const poor = { speed: 0.15, steady: 0.15, focus: 0.15, nerve: 0.6, jumpy: 0.05 };
  for (const id of ['toast', 'hat', 'count', 'swipe', 'odd', 'hold', 'mash', 'circle']) {
    assert.ok(mean(id, good).mean > mean(id, poor).mean, `${id}: skilled bots do better`);
  }
  const jumpy = { ...good, jumpy: 1 };
  assert.ok(mean('toast', jumpy).busts > 40, 'jumpy bots false-start sometimes');
  assert.ok(mean('toast', jumpy).busts < 200, 'but not most of the time');
  const reckless = { ...good, nerve: 1 };
  const timid = { ...good, nerve: 0 };
  assert.ok(mean('puff', reckless).busts > mean('puff', timid).busts, 'reckless bots pop the fish more');
});

test('toast: reaction, false start, impossible reports', () => {
  const c = CHALLENGES.toast;
  const p = { delay: 3000, fakes: [] };
  assert.deepEqual(c.clean(p, { ms: 243.4 }, 3300), { ms: 243 });
  assert.deepEqual(c.clean(p, { early: true }, 900), { early: true });
  assert.deepEqual(c.clean(p, { ms: 20 }, 3100), { early: true }, 'faster than a human is an anticipation');
  assert.equal(c.clean(p, { ms: 240 }, 1000), null, 'cannot report a reaction before the pop');
  assert.equal(c.clean(p, { ms: -5 }, 3300), null);
  assert.equal(c.clean(p, { ms: 99999 }, 9000), null);
  assert.equal(c.clean(p, { ms: '240' }, 3300), null);
  assert.equal(c.clean(p, null, 3300), null);
  assert.equal(c.clean(p, [1], 3300), null);
  assert.ok(c.judge(p, { ms: 200 }).v > c.judge(p, { ms: 300 }).v);
  assert.ok(c.judge(p, { early: true }).bust);
  assert.ok(c.judge(p, { ms: 240 }).perfect);
  for (let seed = 1; seed < 200; seed++) {
    const q = c.setup(rngFrom(seed));
    assert.ok(q.delay >= 1500 && q.delay <= c.duration - 1500);
    for (const fake of q.fakes) assert.ok(fake < q.delay - 500, 'fake-outs come well before the pop');
  }
});

test('puff: pumps below the hidden limit rank by size, a pop is a bust', () => {
  const c = CHALLENGES.puff;
  const p = { limit: 20, tell: 0.7 };
  assert.deepEqual(c.clean(p, { pumps: 19 }, 6000), { pumps: 19 });
  assert.equal(c.clean(p, { pumps: 20 }, 6000), null, 'cannot hold the limit without popping');
  assert.equal(c.clean(p, { pumps: 19 }, 200), null, 'nobody taps that fast');
  assert.equal(c.clean(p, { pumps: 3.5 }, 6000), null);
  assert.deepEqual(c.clean(p, { popped: true }, 4000), { popped: true });
  assert.equal(c.clean(p, { popped: true }, 100), null);
  assert.ok(c.judge(p, { popped: true }).bust);
  assert.ok(c.judge(p, { pumps: 0 }).bust);
  assert.ok(c.judge(p, { pumps: 19 }).perfect);
  assert.ok(c.judge(p, { pumps: 15 }).v > c.judge(p, { pumps: 9 }).v);
});

test('hat: the host recomputes the miss from the tap time', () => {
  const c = CHALLENGES.hat;
  for (let seed = 1; seed < 300; seed++) {
    const p = c.setup(rngFrom(seed));
    let min = 1; let max = 0; let near = 1;
    for (let t = 0; t <= c.duration; t += 10) {
      const x = hatX(p, t);
      min = Math.min(min, x); max = Math.max(max, x);
      near = Math.min(near, Math.abs(x - p.cat));
    }
    assert.ok(min >= 0.05 && max <= 0.95, 'hat stays on the stage');
    assert.ok(near < 0.012, `seed ${seed}: the hat passes over the cat`);
  }
  const p = { speed: 2, phase: 0, cat: hatX({ speed: 2, phase: 0 }, 2000) };
  assert.ok(c.judge(p, { t: 2000 }).perfect);
  assert.ok(c.judge(p, { t: 2000 }).v > c.judge(p, { t: 2300 }).v);
  assert.equal(c.clean(p, { t: 5000 }, 1000), null, 'a tap cannot be reported before it happens');
  assert.equal(c.clean(p, { t: -1 }, 1000), null);
  assert.deepEqual(c.clean(p, { t: 2000.6 }, 2100), { t: 2001 });
});

test('count: right answers beat wrong ones, faster right answers beat slower', () => {
  const c = CHALLENGES.count;
  for (let seed = 1; seed < 200; seed++) {
    const p = c.setup(rngFrom(seed));
    assert.equal(p.events.filter((e) => e.k === 0).length, p.target);
    assert.ok(p.choices.includes(p.target));
    assert.equal(new Set(p.choices).size, 4);
    for (const e of p.events) assert.ok(e.at + e.dur <= c.showMs, 'everything has hopped past before the question');
  }
  const p = { target: 7, events: [], choices: [6, 7, 8, 9] };
  assert.equal(c.clean(p, { n: 5, ms: 500 }, 6000), null, 'not one of the choices');
  assert.equal(c.clean(p, { n: 7, ms: 500 }, 1000), null, 'answered before the question');
  const right = c.judge(p, c.clean(p, { n: 7, ms: 900 }, 6200));
  const rightSlow = c.judge(p, c.clean(p, { n: 7, ms: 2000 }, 7300));
  const close = c.judge(p, c.clean(p, { n: 8, ms: 300 }, 5600));
  const far = c.judge(p, c.clean(p, { n: 9, ms: 300 }, 5600));
  assert.ok(right.v > rightSlow.v && rightSlow.v > close.v && close.v > far.v);
  assert.ok(right.perfect && !close.perfect);
});

test('swipe: pink signs mean opposite, the host recounts the swipes', () => {
  const c = CHALLENGES.swipe;
  assert.equal(swipeExpected({ d: 0, opp: false }), 'U');
  assert.equal(swipeExpected({ d: 0, opp: true }), 'D');
  assert.equal(swipeExpected({ d: 1, opp: true }), 'L');
  for (let seed = 1; seed < 200; seed++) {
    const p = c.setup(rngFrom(seed));
    assert.equal(p.prompts.length, 7);
    assert.equal(p.prompts[0].opp, false, 'the first sign is always a plain one');
    const opps = p.prompts.filter((q) => q.opp).length;
    assert.ok(opps >= 2 && opps <= 5, `seed ${seed}: ${opps} opposites`);
  }
  const p = c.setup(rngFrom(3));
  const all = p.prompts.map(swipeExpected).join('');
  assert.equal(swipeCorrect(p, all), 7);
  assert.ok(c.judge(p, { seq: all, ms: 4000 }).perfect);
  assert.ok(c.judge(p, { seq: all, ms: 4000 }).v > c.judge(p, { seq: all, ms: 5000 }).v);
  assert.ok(c.judge(p, { seq: all.slice(0, 6), ms: 3000 }).v < c.judge(p, { seq: all, ms: 7900 }).v);
  assert.equal(c.clean(p, { seq: 'UUXX', ms: 3000 }, 3000), null);
  assert.equal(c.clean(p, { seq: all, ms: 100 }, 3000), null, 'seven swipes take longer than that');
  assert.equal(c.clean(p, { seq: all + 'U', ms: 3000 }, 3000), null);
});

test('odd: replaying the taps finds boards in order and counts mistakes', () => {
  const c = CHALLENGES.odd;
  const p = c.setup(rngFrom(11));
  assert.equal(p.boards.length, 3);
  for (const b of p.boards) assert.ok(b.odd >= 0 && b.odd < b.side * b.side);
  const perfect = p.boards.map((b) => b.odd);
  assert.deepEqual(oddReplay(p, perfect), { found: 3, wrong: 0 });
  const wrongCell = (p.boards[0].odd + 1) % 9;
  assert.deepEqual(oddReplay(p, [wrongCell, ...perfect]), { found: 3, wrong: 1 });
  assert.ok(c.judge(p, { picks: perfect, ms: 4000 }).perfect);
  assert.ok(!c.judge(p, { picks: [wrongCell, ...perfect], ms: 4000 }).perfect);
  assert.ok(c.judge(p, { picks: [wrongCell], ms: 4000 }).bust);
  assert.equal(c.clean(p, { picks: [99], ms: 500 }, 600), null);
  assert.equal(c.clean(p, { picks: new Array(20).fill(1), ms: 5000 }, 5000), null);
  assert.equal(c.clean(p, { picks: perfect, ms: 50 }, 5000), null);
});

test('hold: closest to the target wins, either side', () => {
  const c = CHALLENGES.hold;
  const p = { target: 3000 };
  assert.ok(c.judge(p, { ms: 3050 }).perfect);
  assert.equal(c.judge(p, { ms: 3050 }).label, 'SPOT ON');
  assert.equal(c.judge(p, { ms: 3400 }).label, '+0.40S');
  assert.equal(c.judge(p, { ms: 2500 }).label, '-0.50S');
  assert.ok(c.judge(p, { ms: 2900 }).v > c.judge(p, { ms: 3400 }).v);
  assert.equal(c.clean(p, { ms: 3000 }, 1000), null, 'cannot have held longer than the round has run');
  assert.equal(c.clean(p, { ms: 0 }, 1000), null);
  assert.equal(typeof c.say, 'function');
  assert.match(c.say(p), /3\.0 seconds/);
});

test('mash: tap counts are capped at a believable rate', () => {
  const c = CHALLENGES.mash;
  const p = c.setup(rngFrom(1));
  assert.deepEqual(c.clean(p, { taps: 44 }, 5000), { taps: 44 });
  assert.equal(c.clean(p, { taps: 400 }, 5000), null);
  assert.equal(c.clean(p, { taps: 400 }, 999999), null, 'waiting longer does not raise the cap');
  assert.equal(c.clean(p, { taps: -1 }, 5000), null);
  assert.ok(c.judge(p, { taps: 0 }).bust);
  assert.ok(c.judge(p, { taps: 40 }).v > c.judge(p, { taps: 30 }).v);
});

test('circleScore rewards round, closed strokes', () => {
  const ring = (n, fn) => {
    const pts = [];
    for (let i = 0; i < n; i++) { const [x, y] = fn((i / (n - 1)) * Math.PI * 2); pts.push(Math.round(x), Math.round(y)); }
    return pts;
  };
  const perfect = circleScore(ring(48, (a) => [500 + 300 * Math.cos(a), 500 + 300 * Math.sin(a)]));
  const egg = circleScore(ring(48, (a) => [500 + 300 * Math.cos(a), 500 + 200 * Math.sin(a)]));
  const half = circleScore(ring(48, (a) => [500 + 300 * Math.cos(a / 2), 500 + 300 * Math.sin(a / 2)]));
  const square = circleScore([200, 200, 350, 200, 500, 200, 650, 200, 800, 200, 800, 350, 800, 500, 800, 650, 800, 800, 650, 800, 500, 800, 350, 800, 200, 800, 200, 650, 200, 500, 200, 350, 200, 200]);
  const line = circleScore(ring(48, (a) => [100 + a * 120, 500]));
  const tiny = circleScore(ring(48, (a) => [500 + 20 * Math.cos(a), 500 + 20 * Math.sin(a)]));
  const twice = circleScore(ring(64, (a) => [500 + 300 * Math.cos(a * 2), 500 + 300 * Math.sin(a * 2)]));
  assert.ok(perfect >= 97, `perfect ${perfect}`);
  assert.ok(egg < perfect - 25, `egg ${egg}`);
  assert.ok(half < 40, `half ${half}`);
  assert.ok(square < perfect - 15 && square > 30, `square ${square}`);
  assert.ok(line < 10, `line ${line}`);
  assert.equal(tiny, 0);
  assert.ok(twice < 20, `scribbling round twice ${twice}`);
  assert.equal(circleScore([]), 0);
  assert.equal(circleScore('nope'), 0);
  assert.equal(circleScore([5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]), 0);
  const c = CHALLENGES.circle;
  assert.equal(c.clean({}, { pts: [1, 2, 3] }, 3000), null);
  assert.equal(c.clean({}, { pts: [1, 2, 3, 2000] }, 3000), null);
  assert.equal(c.clean({}, { pts: new Array(200).fill(5) }, 3000), null);
});

test('greedy: the biggest unique slice wins, clashes bonk', () => {
  const c = CHALLENGES.greedy;
  assert.equal(c.setup(rngFrom(1), { players: 2 }).slices, 3);
  assert.equal(c.setup(rngFrom(1), { players: 4 }).slices, 4);
  assert.equal(c.setup(rngFrom(1), { players: 8 }).slices, 5);
  const p = { slices: 5, flavour: 0 };
  assert.equal(c.clean(p, { pick: 6 }, 1000), null);
  assert.equal(c.clean(p, { pick: 0 }, 1000), null);
  assert.equal(c.clean(p, { pick: 2.5 }, 1000), null);
  const results = new Map([['a', { pick: 5 }], ['b', { pick: 5 }], ['c', { pick: 3 }], ['d', { pick: 4 }], ['e', null]]);
  const rows = rankRound('greedy', p, results);
  assert.deepEqual(rows.map((r) => r.id), ['d', 'c', 'a', 'b', 'e']);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 3, 3]);
  assert.deepEqual(rows.map((r) => r.pts), [10, 7, 0, 0, 0]);
  assert.ok(rows[2].bust && /BONK/.test(rows[2].label));
  assert.ok(rows[4].none);
  const solo = rankRound('greedy', p, new Map([['a', { pick: 5 }], ['b', { pick: 2 }]]));
  assert.equal(solo[0].pts, RANK_POINTS[0] + PERFECT_BONUS, 'taking the big one unopposed is a perfect');
});

test('rankRound: ties share a rank, busts and no-shows score nothing, the final doubles', () => {
  const p = { delay: 2000, fakes: [] };
  const results = new Map([
    ['a', { ms: 300 }], ['b', { ms: 240 }], ['c', { early: true }], ['d', null], ['e', { ms: 300 }], ['f', { ms: 410 }],
  ]);
  const rows = rankRound('toast', p, results);
  assert.deepEqual(rows.map((r) => r.id), ['b', 'a', 'e', 'f', 'c', 'd']);
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 2, 4, 5, 5]);
  assert.deepEqual(rows.map((r) => r.pts), [RANK_POINTS[0] + PERFECT_BONUS, RANK_POINTS[1], RANK_POINTS[1], RANK_POINTS[3], 0, 0]);
  assert.equal(rows[4].label, 'JUMPED THE GUN');
  assert.equal(rows[5].label, NO_SHOW.label);
  assert.ok(rows[5].none && !rows[4].none);
  const doubled = rankRound('toast', p, results, { final: true });
  assert.deepEqual(doubled.map((r) => r.pts), rows.map((r) => r.pts * 2));
  assert.deepEqual(JSON.parse(JSON.stringify(rows)), rows, 'rows are plain JSON for the wire');
  const nobody = rankRound('toast', p, new Map([['a', null], ['b', null]]));
  assert.deepEqual(nobody.map((r) => r.pts), [0, 0]);
  assert.ok(SLACK > 0);
});
