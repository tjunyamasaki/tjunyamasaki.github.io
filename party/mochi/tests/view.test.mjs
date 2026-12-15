import test from 'node:test';
import assert from 'node:assert/strict';
import { createView, createFeed, viewFromSim, DELAY_STEPS } from '../view.mjs';
import { encodeSnapshot } from '../game.mjs';
import { createSim, planRound, EV } from '../sim.mjs';

const MS = 1000 / 60;

function runningSim() {
  const plan = planRound(5, 2);
  plan.spawn = [[-1.5, 0], [1.5, 1]];
  const sim = createSim({ plan, hazards: false });
  sim.live = true;
  return sim;
}

test('the host view mirrors the sim and blends the last step', () => {
  const sim = runningSim();
  sim.launch(0, 0, 0.5);
  sim.step();
  const view = viewFromSim(createView(), sim, 3, 0.5);
  const b = sim.blobs[0];
  assert.equal(view.count, 2);
  assert.equal(view.round, 3);
  assert.ok(Math.abs(view.blobs[0].x - (b.px + b.x) / 2) < 1e-9);
  assert.equal(view.blobs[0].dash, true);
  assert.ok(view.blobs[0].cd > 0.9);
});

test('a guest interpolates between snapshots, a fixed delay behind the host', () => {
  const sim = runningSim();
  const feed = createFeed();
  const view = createView();
  sim.launch(0, 0, 1);
  const truth = new Map();
  for (let step = 1; step <= 60; step++) {
    sim.step();
    truth.set(sim.n, sim.blobs[0].x);
    if (sim.n % 3 === 0) feed.push(JSON.parse(JSON.stringify(encodeSnapshot(sim, 1, []))), sim.n * MS + 20); // 20 ms latency
  }
  for (const drawnStep of [35, 46, 52.5]) {
    feed.sample(view, (drawnStep + DELAY_STEPS) * MS + 20);
    const lo = truth.get(Math.floor(drawnStep));
    const hi = truth.get(Math.ceil(drawnStep));
    const want = lo + (hi - lo) * (drawnStep % 1);
    assert.ok(Math.abs(view.blobs[0].x - want) < 0.04, `step ${drawnStep}: ${view.blobs[0].x} vs ${want}`);
    assert.ok(Math.abs(view.time - drawnStep / 60) < 0.02);
  }
});

test('a guest survives loss, reordering and a stalled stream', () => {
  const sim = runningSim();
  const feed = createFeed();
  const view = createView();
  sim.launch(0, 0, 0.6);
  const sent = [];
  for (let step = 1; step <= 90; step++) {
    sim.step();
    if (sim.n % 3 === 0) sent.push({ snap: JSON.parse(JSON.stringify(encodeSnapshot(sim, 1, []))), at: sim.n * MS + 15 });
  }
  // Drop every third packet and deliver two out of order.
  const delivered = sent.filter((_, i) => i % 3 !== 1);
  [delivered[4], delivered[5]] = [delivered[5], delivered[4]];
  for (const { snap, at } of delivered) feed.push(snap, at);
  feed.sample(view, 60 * MS);
  assert.ok(Number.isFinite(view.blobs[0].x));
  // The stream stops: drawing coasts briefly on velocity, then holds still.
  const last = sent[sent.length - 1];
  feed.sample(view, last.at + 5000);
  const held = view.blobs[0].x;
  feed.sample(view, last.at + 9000);
  assert.equal(view.blobs[0].x, held);
  assert.ok(Math.abs(held - sim.blobs[0].x) < 1.5);
  // Garbage is ignored.
  feed.push(null, 0); feed.push({ k: 'x', b: [] }, 0); feed.push({ r: 1, k: 1e9, b: [1, 2, 3] }, 0);
  feed.sample(view, last.at + 9000);
  assert.equal(view.blobs[0].x, held);
});

test('events ride in several snapshots but fire once, when the drawn time reaches them', () => {
  const sim = runningSim();
  const fired = [];
  const feed = createFeed((type, a, b) => fired.push([type, a, b]));
  const view = createView();
  const recent = [];
  sim.launch(0, 0, 0.7);
  for (let step = 1; step <= 30; step++) {
    sim.step();
    recent.push(...sim.drainEvents());
    if (sim.n % 3 === 0) feed.push(JSON.parse(JSON.stringify(encodeSnapshot(sim, 1, recent))), sim.n * MS);
  }
  assert.equal(fired.length, 0, 'nothing fires on arrival');
  feed.sample(view, 30 * MS);
  feed.sample(view, 31 * MS);
  assert.equal(fired.filter((e) => e[0] === EV.LAUNCH).length, 1);
  assert.deepEqual(fired[0].slice(0, 2), [EV.LAUNCH, 0]);
});

test('a new round clears the buffer', () => {
  const feed = createFeed();
  const view = createView();
  const sim = runningSim();
  sim.step(); sim.step(); sim.step();
  feed.push(encodeSnapshot(sim, 1, []), 100);
  const next = runningSim();
  next.step();
  feed.push(encodeSnapshot(next, 2, []), 200);
  assert.equal(feed.size, 1);
  assert.equal(feed.round, 2);
  feed.sample(view, 300);
  assert.equal(view.round, 2);
  feed.reset();
  feed.sample(view, 300);
  assert.equal(view.active, false);
});
