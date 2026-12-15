import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSim, planRound, stopDistance, powerForDistance, launchSpeed, tileIndexAt, arenaRadius, ringsFor,
  EV, PICKUP, DT, BLOB_R, CORE_R, RING_W, TILE_COUNT, TILE_WARN, V_MAX, MALLET_WARN, SEED_FLIGHT,
} from '../sim.mjs';

const duel = (seed = 7) => {
  const plan = planRound(seed, 2);
  plan.spawn = [[-1, 0], [1, 0]];
  const sim = createSim({ plan, hazards: false });
  sim.live = true;
  return sim;
};
const run = (sim, seconds) => { for (let i = 0; i < Math.round(seconds / DT); i++) sim.step(); };

test('the round plan is deterministic and crumbles from the outside in', () => {
  const a = planRound(1234, 6);
  const b = planRound(1234, 6);
  assert.deepEqual(a, b);
  assert.equal(a.rings, 3);
  assert.equal(a.fallAt.length, TILE_COUNT);
  const ring = (lo, hi) => a.fallAt.slice(lo, hi);
  assert.ok(Math.max(...ring(20, 36)) < Math.min(...ring(8, 20)), 'outer ring goes before the middle ring');
  assert.ok(Math.max(...ring(8, 20)) < Math.min(...ring(0, 8)), 'middle ring goes before the inner ring');
  assert.ok(a.galeAt > Math.max(...a.fallAt));
  assert.ok(a.galeAt < 40, 'the gale arrives well inside a minute');
  assert.equal(a.spawn.length, 6);
  for (const [x, z] of a.spawn) assert.ok(Math.hypot(x, z) < arenaRadius(3) - 1);
  assert.notDeepEqual(planRound(1235, 6).fallAt, a.fallAt);
});

test('a small party gets a smaller table', () => {
  assert.equal(ringsFor(2), 2);
  assert.equal(ringsFor(8), 3);
  const plan = planRound(5, 2);
  assert.ok(plan.fallAt.slice(20).every((t) => t === 0), 'outer ring is not part of a two-ring arena');
  assert.equal(tileIndexAt(arenaRadius(2) + 0.1, 0, 2), -2);
  assert.equal(tileIndexAt(0.5, 0.5, 2), -1);
  assert.equal(tileIndexAt(CORE_R + 0.1, 0.01, 2), 0);
  assert.equal(tileIndexAt(CORE_R + RING_W + 0.1, 0.01, 3), 8);
});

test('slide distance matches the closed form and its inverse', () => {
  for (const power of [0.05, 0.3, 0.7, 1]) {
    const sim = duel();
    sim.blobs[1].x = 0; sim.blobs[1].z = 100; sim.blobs[1].alive = false; // out of the way
    const b = sim.blobs[0];
    b.x = -1.9; b.z = 0;
    sim.launch(0, 0, power);
    run(sim, 3);
    const travelled = b.x + 1.9;
    if (b.alive) {
      assert.ok(Math.abs(travelled - stopDistance(launchSpeed(power))) < 0.03, `power ${power}: ${travelled}`);
      assert.ok(Math.abs(powerForDistance(travelled) - power) < 0.05);
    }
  }
  assert.ok(stopDistance(V_MAX) < 2 * arenaRadius(3), 'a full launch cannot cross the whole table');
});

test('launch respects cooldown, buffers a slightly early tap and ignores nonsense', () => {
  const sim = duel();
  assert.equal(sim.launch(0, Math.PI, 0.2), true);
  const cd = sim.blobs[0].cd;
  assert.ok(cd > 0.3);
  assert.equal(sim.launch(0, 0, 1), false, 'still cooling down');
  run(sim, cd - 0.2);
  assert.equal(sim.launch(0, Math.PI / 2, 0.5), true, 'buffered');
  assert.ok(sim.blobs[0].queued);
  run(sim, 0.3);
  assert.equal(sim.blobs[0].queued, null);
  assert.ok(sim.blobs[0].vz > 1, 'the buffered launch fired');
  assert.equal(sim.launch(0, NaN, 1), false);
  assert.equal(sim.launch(9, 0, 1), false);
  assert.equal(sim.launch(1, 0, Infinity), false);
  const idle = createSim({ seed: 1, count: 2 });
  assert.equal(idle.launch(0, 0, 1), false, 'nothing launches during the countdown');
});

test('a hit transfers momentum: the dasher stops short, the victim flies', () => {
  const sim = duel();
  const [a, b] = sim.blobs;
  sim.launch(0, 0, 0.8); // towards +x, where b sits
  let hit = null;
  for (let i = 0; i < 60 && !hit; i++) { sim.step(); hit = sim.drainEvents().find((e) => e.type === EV.HIT) || null; }
  assert.ok(hit, 'they collided');
  assert.ok(hit.c > 4, 'with some force');
  assert.ok(b.vx > a.vx * 2, 'victim carries most of the speed');
  assert.ok(b.vx > 5);
  assert.ok(b.cd > 0, 'victim is dazed for a moment');
  assert.equal(b.hitBy, 0);
});

test('harder launches hit harder', () => {
  const speedAfter = (power) => {
    const sim = duel();
    sim.launch(0, 0, power);
    for (let i = 0; i < 90; i++) { sim.step(); if (sim.drainEvents().some((e) => e.type === EV.HIT)) break; }
    return sim.blobs[1].vx;
  };
  assert.ok(speedAfter(1) > speedAfter(0.5) + 2);
  assert.ok(speedAfter(0.5) > speedAfter(0.1) + 1);
});

test('sliding off the edge is a knockout credited to the last basher', () => {
  const sim = duel();
  const [a, b] = sim.blobs;
  b.x = arenaRadius(2) - 1; a.x = b.x - 1.6;
  sim.launch(0, 0, 1);
  run(sim, 2);
  assert.equal(b.alive, false);
  assert.equal(b.koBy, 0);
  assert.equal(a.bashes, 1);
  const ko = sim.drainEvents().find((e) => e.type === EV.KO);
  assert.deepEqual([ko.a, ko.b], [1, 0]);
  assert.ok(b.y < -1, 'and it falls');
  assert.equal(sim.aliveCount(), 1);
  run(sim, 3);
  assert.equal(b.gone, true);
});

test('launching yourself off the table is your own fault', () => {
  const sim = duel();
  const a = sim.blobs[0];
  a.x = -(arenaRadius(2) - 1);
  sim.launch(0, Math.PI, 1);
  run(sim, 1.5);
  assert.equal(a.alive, false);
  assert.equal(a.koBy, -1);
});

test('a tile holds until its time, then drops whoever stands on it', () => {
  const sim = duel();
  const idx = tileIndexAt(CORE_R + RING_W * 1.5, 0.3, 2);
  const when = sim.fallAt[idx];
  assert.ok(when > TILE_WARN);
  const a = sim.blobs[0];
  a.x = CORE_R + RING_W * 1.5; a.z = 0.3;
  run(sim, when - 0.1);
  assert.equal(a.alive, true);
  assert.equal(sim.supported(a.x, a.z), true);
  assert.equal(sim.supported(a.x, a.z, 0.2), false, 'lookahead sees it coming');
  run(sim, 0.2);
  assert.equal(a.alive, false);
  assert.ok(sim.runway(0, 0, 1, 0) < CORE_R + RING_W + 0.01, 'the runway now ends at the gap');
});

test('the mallet warns, then flattens the middle and shoves the rest outward', () => {
  const plan = planRound(3, 4);
  plan.spawn = [[0.2, 0], [2.2, 0], [-2.2, 0], [0, 5]];
  const sim = createSim({ plan });
  sim.live = true;
  sim.nextPickup = Infinity;
  sim.nextMallet = 0.1;
  let warn = null;
  for (let i = 0; i < 30 && !warn; i++) { sim.step(); warn = sim.drainEvents().find((e) => e.type === EV.WARN) || null; }
  assert.ok(warn);
  const m = sim.mallet;
  assert.ok(Math.abs(m.t1 - m.t0 - MALLET_WARN) < 1e-9);
  m.x = 0; m.z = 0; // pin it for the assertion
  sim.nextMallet = Infinity;
  run(sim, MALLET_WARN + 0.05);
  assert.ok(sim.drainEvents().some((e) => e.type === EV.SLAM));
  assert.ok(sim.blobs[0].stun > 0.5, 'flattened');
  assert.equal(sim.launch(0, 0, 1), false, 'flattened mochi cannot launch');
  assert.ok(sim.blobs[1].vx > 3 && sim.blobs[2].vx < -3, 'shockwave pushes outward');
  assert.ok(Math.hypot(sim.blobs[3].vx, sim.blobs[3].vz) < 0.01, 'far away is untouched');
});

test('pickups: strawberry makes you big and heavy, wasabi powers the next launch', () => {
  const sim = duel();
  const [a, b] = sim.blobs;
  sim.pickups.push({ id: 1, type: PICKUP.BIG, x: a.x, z: a.z, born: 0 });
  sim.pickups.push({ id: 2, type: PICKUP.HOT, x: b.x, z: b.z, born: 0 });
  sim.step();
  assert.equal(sim.pickups.length, 0);
  assert.ok(a.big > 0 && b.hot > 0);
  assert.equal(sim.drainEvents().filter((e) => e.type === EV.PICKUP).length, 2);
  run(sim, 0.5);
  assert.ok(a.r > BLOB_R * 1.3);
  a.z = 3; // out of b's way
  sim.launch(1, Math.PI / 2, 0.5);
  assert.ok(Math.hypot(b.vx, b.vz) > launchSpeed(0.5) * 1.3);
  assert.equal(b.hot, 0, 'one use');
  run(sim, 8);
  assert.equal(a.big, 0);
});

test('only the knocked-out throw seeds, on a cooldown, and a seed is a small nudge', () => {
  const sim = duel();
  const [a, b] = sim.blobs;
  assert.equal(sim.throwSeed(0, 0, 0), false, 'alive players cannot');
  a.alive = false; a.gone = true; a.koAt = 0;
  b.x = 0; b.z = 0;
  assert.equal(sim.throwSeed(0, 0.5, 0), true);
  assert.equal(sim.throwSeed(0, 0.5, 0), false, 'cooldown');
  assert.equal(sim.throwSeed(0, NaN, 0), false);
  run(sim, SEED_FLIGHT + 0.05);
  const events = sim.drainEvents();
  assert.ok(events.some((e) => e.type === EV.SEED) && events.some((e) => e.type === EV.SEEDHIT));
  assert.ok(b.vx < -1 && b.vx > -4, `nudged away: ${b.vx}`);
  run(sim, 1);
  assert.equal(b.alive, true, 'harmless in the middle of the table');
  assert.equal(sim.throwSeed(0, 500, 0), true, 'far targets are clamped, not refused');
  assert.ok(Math.hypot(sim.seeds[0].x, sim.seeds[0].z) <= arenaRadius(2) + 1.001);
});

test('the gale guarantees an ending even if nobody moves', () => {
  const plan = planRound(11, 3);
  plan.spawn = [[0.7, 0], [-0.7, 0], [0, 0.9]];
  const sim = createSim({ plan, hazards: false });
  sim.live = true;
  while (sim.aliveCount() > 1 && sim.t < 60) sim.step();
  assert.ok(sim.aliveCount() <= 1);
  assert.ok(sim.t < 50, `resolved at ${sim.t.toFixed(1)}s`);
  assert.ok(sim.t > plan.galeAt);
});

test('settling a round freezes round time and keeps the winner on the table', () => {
  const sim = duel();
  const a = sim.blobs[0];
  sim.blobs[1].alive = false;
  sim.settle(0);
  const t = sim.t;
  a.vx = 30; // even a silly shove cannot take the win away
  run(sim, 3);
  assert.equal(a.alive, true);
  assert.equal(sim.t, t);
  assert.equal(sim.launch(0, 0, 1), false);
  assert.ok(sim.n > 100, 'the step counter keeps running for snapshots');
});
