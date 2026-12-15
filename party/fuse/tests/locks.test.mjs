import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCK_KINDS, makeLock, createLock, idealInput, JAM_MS, rng32 } from '../locks.mjs';

function run(spec, steps, t0 = 1000) {
  const lock = createLock(spec, t0);
  let t = t0;
  const results = [];
  for (const s of steps) { t += s.dt; results.push(lock[s.type](s.x, s.y, t)); }
  return { lock, results, t };
}

test('locks are deterministic from kind and seed', () => {
  for (const kind of LOCK_KINDS) {
    assert.deepEqual(makeLock(kind, 1234), makeLock(kind, 1234));
    assert.notDeepEqual(makeLock(kind, 1), makeLock(kind, 2));
  }
});

test('every lock is solvable by clean input, for many seeds', () => {
  for (const kind of LOCK_KINDS) {
    for (let seed = 1; seed <= 300; seed++) {
      const spec = makeLock(kind, seed * 7919);
      const { lock, results, t } = run(spec, idealInput(spec));
      assert.equal(lock.solved, true, `${kind} seed ${seed}`);
      assert.equal(results.at(-1) === 'solved' || results.includes('solved'), true);
      assert.equal(lock.fumbles, 0, `${kind} seed ${seed} fumbled`);
      assert.ok(t - 1000 < 3200, `${kind} takes too long: ${t - 1000}`);
    }
  }
});

test('clean solves take roughly one to two seconds', () => {
  for (const kind of LOCK_KINDS) {
    let total = 0;
    for (let seed = 1; seed <= 100; seed++) total += idealInput(makeLock(kind, seed)).reduce((a, s) => a + s.dt, 0);
    const mean = total / 100;
    assert.ok(mean > 350 && mean < 2000, `${kind} mean ${mean}`);
  }
});

test('seq: a wrong node fumbles, resets progress and jams input', () => {
  const spec = makeLock('seq', 5);
  const lock = createLock(spec, 0);
  const node = (i) => spec.nodes[i];
  assert.equal(lock.down(node(spec.order[0]).x, node(spec.order[0]).y, 100), 'tick');
  const wrong = [0, 1, 2, 3, 4, 5].find((i) => !spec.order.includes(i));
  assert.equal(lock.down(node(wrong).x, node(wrong).y, 200), 'fumble');
  assert.equal(lock.step, 0);
  assert.equal(lock.down(node(spec.order[0]).x, node(spec.order[0]).y, 200 + JAM_MS - 1), null, 'jammed');
  assert.equal(lock.down(node(spec.order[0]).x, node(spec.order[0]).y, 200 + JAM_MS + 1), 'tick');
  assert.equal(lock.down(5, 5, 2000), null, 'a tap on nothing is ignored');
});

test('trace: lifting early or straying fumbles', () => {
  const spec = makeLock('trace', 9);
  let lock = createLock(spec, 0);
  assert.equal(lock.down(spec.pts[0].x, spec.pts[0].y, 10), 'tick');
  assert.equal(lock.up(spec.pts[0].x, spec.pts[0].y, 50), 'fumble');
  lock = createLock(spec, 0);
  lock.down(spec.pts[0].x, spec.pts[0].y, 10);
  assert.equal(lock.move(spec.pts[0].x + 3, spec.pts[0].y + 3, 60), 'fumble');
  assert.equal(lock.solved, false);
});

test('notch: only a tap inside the notch opens it, a miss moves the notch', () => {
  const spec = makeLock('notch', 77);
  const lock = createLock(spec, 0);
  const before = lock.notch;
  assert.equal(lock.down(0, 0, 1), 'fumble'); // the notch always starts well ahead of the pointer
  assert.notEqual(lock.notch, before);
  assert.equal(lock.fumbles, 1);
});

test('dial: releasing off target fumbles, on target solves', () => {
  const spec = makeLock('dial', 3);
  const lock = createLock(spec, 0);
  lock.down(0.8, 0, 10);
  lock.move(Math.cos(0.5) * 0.8, Math.sin(0.5) * 0.8, 40);
  const expected = Math.abs(lock.dialError()) <= spec.tol ? 'solved' : 'fumble';
  assert.equal(lock.up(0, 0, 60), expected);
});

test('switch: flipping one that is already up knocks it down again', () => {
  const spec = makeLock('switch', 11);
  const lock = createLock(spec, 0);
  const up = spec.bits.indexOf(true);
  const x = (up + 0.5) * 0.45 - 0.9;
  assert.equal(lock.down(x, 0, 10), 'fumble');
  assert.equal(lock.bits[up], false);
});

test('rng32 is stable', () => {
  const a = rng32(42); const b = rng32(42);
  for (let i = 0; i < 5; i++) assert.equal(a(), b());
});
