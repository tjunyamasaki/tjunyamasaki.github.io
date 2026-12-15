import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, assignFlavours, encodeSnapshot, decodeBlobs, BLOB_FIELDS, COUNTDOWN_MS, ROUND_END_MS, STEP_MS, FLAVOUR_COUNT,
} from '../game.mjs';
import { mulberry32, EV } from '../sim.mjs';

/** A fake room: a roster, a clock, and everything the game published. */
function harness({ humans = 1, bots = 3, seed = 42, hazards = true } = {}) {
  const players = [{ id: 'h', name: 'Host', avatar: { f: 0 }, host: true, bot: false, connected: true }];
  for (let i = 1; i < humans; i++) players.push({ id: `g${i}`, name: `Guest ${i}`, avatar: { f: i }, host: false, bot: false, connected: true });
  for (let i = 0; i < bots; i++) players.push({ id: `b${i}`, name: `Bot ${i}`, avatar: { f: 0, b: i }, host: false, bot: true, connected: true });
  const h = { players, time: 1_000_000, states: [], snaps: [] };
  h.game = createGame({
    now: () => h.time,
    rand: mulberry32(seed),
    roster: () => h.players,
    publish: (state) => h.states.push(JSON.parse(JSON.stringify(state))),
    fast: (snap) => h.snaps.push(JSON.parse(JSON.stringify(snap))),
    hazards,
  });
  h.advance = (ms, each) => {
    const end = h.time + ms;
    while (h.time < end) { h.time += STEP_MS; h.game.tick(); each?.(); }
  };
  h.until = (predicate, limitMs = 120_000) => {
    const end = h.time + limitMs;
    while (!predicate() && h.time < end) { h.time += STEP_MS; h.game.tick(); }
    assert.ok(predicate(), 'condition reached in time');
  };
  h.state = h.game.state;
  return h;
}

test('flavours: preferences are honoured, clashes move on, kept seats stay put', () => {
  const players = [{ id: 'a', avatar: { f: 2 } }, { id: 'b', avatar: { f: 2 } }, { id: 'c', avatar: null }, { id: 'd', avatar: { f: 99 } }];
  const got = assignFlavours(players);
  assert.equal(got.a, 2);
  assert.equal(got.b, 3);
  assert.equal(got.c, 0);
  assert.equal(new Set(Object.values(got)).size, 4);
  assert.deepEqual(assignFlavours(players, { b: 2 }).b, 2, 'a kept seat wins over a newcomer');
  const eight = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, avatar: { f: 5 } }));
  assert.equal(new Set(Object.values(assignFlavours(eight))).size, FLAVOUR_COUNT);
});

test('only the host can configure and start, and only from the lobby', () => {
  const h = harness({ humans: 2, bots: 1 });
  h.game.intent({ t: 'cfg', target: 5 }, 'g1');
  assert.equal(h.state.target, 3);
  h.game.intent({ t: 'cfg', target: 5 }, 'h');
  assert.equal(h.state.target, 5);
  for (const bad of [0, 8, 2.5, '3', null]) h.game.intent({ t: 'cfg', target: bad }, 'h');
  assert.equal(h.state.target, 5);
  h.game.intent({ t: 'start' }, 'g1');
  h.game.intent({ t: 'start' }, 'stranger');
  assert.equal(h.state.phase, 'lobby');
  h.game.intent({ t: 'start' }, 'h');
  assert.equal(h.state.phase, 'countdown');
  assert.equal(h.state.seats.length, 3);
  assert.equal(new Set(h.state.seats.map((s) => s.f)).size, 3);
  h.game.intent({ t: 'cfg', target: 2 }, 'h');
  assert.equal(h.state.target, 5, 'no changes mid-match');
  h.game.intent({ t: 'start' }, 'h');
  assert.equal(h.state.round, 1, 'start is ignored once running');
});

test('a lone player cannot start', () => {
  const h = harness({ humans: 1, bots: 0 });
  h.game.intent({ t: 'start' }, 'h');
  assert.equal(h.state.phase, 'lobby');
});

test('junk intents are ignored without throwing', () => {
  const h = harness({ humans: 2, bots: 1 });
  h.game.intent({ t: 'start' }, 'h');
  h.advance(COUNTDOWN_MS + 50);
  assert.equal(h.state.phase, 'play');
  const junk = [null, 7, 'go', [], {}, { t: 5 }, { t: 'go' }, { t: 'go', a: 'x', p: 1 }, { t: 'go', a: 0, p: 2 }, { t: 'go', a: 99, p: 1 },
    { t: 'go', a: NaN, p: 0.5 }, { t: 'aim', a: {}, p: [] }, { t: 'seed', x: '1', z: 2 }, { t: 'seed', x: Infinity, z: 0 }, { t: 'nope' }];
  for (const msg of junk) { h.game.intent(msg, 'g1'); h.game.intent(msg, 'h'); h.game.intent(msg, 'ghost'); }
  const blob = h.game.sim.blobs[1];
  assert.equal(Math.hypot(blob.vx, blob.vz), 0);
  h.game.intent({ t: 'seed', x: 0, z: 0 }, 'g1');
  assert.equal(h.game.sim.seeds.length, 0, 'alive players cannot throw seeds');
});

test('identity comes from the connection: a guest only ever moves their own mochi', () => {
  const h = harness({ humans: 3, bots: 0, hazards: false });
  h.game.intent({ t: 'start' }, 'h');
  h.game.intent({ t: 'go', a: 0, p: 1 }, 'g1');
  assert.equal(h.game.sim.blobs[1].vx, 0, 'no launching during the countdown');
  h.game.intent({ t: 'aim', a: 1, p: 0.5, id: 'h' }, 'g1');
  assert.equal(h.game.sim.blobs[1].aimP, 0.5, 'aiming during the countdown is fine');
  assert.equal(h.game.sim.blobs[0].aimP, 0);
  h.advance(COUNTDOWN_MS + 50);
  h.game.intent({ t: 'go', a: 0, p: 1, id: 'h', from: 'h' }, 'g1');
  const [host, g1, g2] = h.game.sim.blobs;
  assert.ok(Math.hypot(g1.vx, g1.vz) > 5);
  assert.equal(Math.hypot(host.vx, host.vz), 0);
  assert.equal(Math.hypot(g2.vx, g2.vz), 0);
  h.game.intent({ t: 'go', a: 0, p: 1 }, 'b0');
  h.game.intent({ t: 'go', a: 0, p: 1 }, 'nobody');
});

test('snapshots are small, regular and decode to what the sim holds', () => {
  const h = harness({ humans: 1, bots: 7 });
  h.game.intent({ t: 'start' }, 'h');
  assert.equal(h.snaps.length, 1, 'one straight away so guests can draw the drop-in');
  h.advance(COUNTDOWN_MS + 4000);
  const perSecond = h.snaps.length / ((COUNTDOWN_MS + 4000) / 1000);
  assert.ok(perSecond > 18 && perSecond < 22, `${perSecond} Hz`);
  const biggest = Math.max(...h.snaps.map((s) => JSON.stringify(s).length));
  assert.ok(biggest < 1000, `largest snapshot is ${biggest} bytes`);
  const sim = h.game.sim;
  const snap = encodeSnapshot(sim, 1, []);
  assert.equal(snap.b.length, 8 * BLOB_FIELDS);
  const blobs = decodeBlobs(snap.b);
  blobs.forEach((b, i) => {
    assert.ok(Math.abs(b.x - sim.blobs[i].x) <= 0.005 && Math.abs(b.z - sim.blobs[i].z) <= 0.005);
    assert.equal(b.alive, sim.blobs[i].alive);
  });
  assert.ok(h.snaps.some((s) => s.e?.some((e) => e[1] === EV.LAUNCH)), 'events ride along');
  const ks = h.snaps.map((s) => s.k);
  assert.ok(ks.every((k, i) => i === 0 || k > ks[i - 1]), 'step counter only goes up');
});

test('a full match with bots: rounds resolve fast, scores add up, someone reaches the target', () => {
  for (const seed of [1, 2, 3]) {
    const h = harness({ humans: 0, bots: 0, seed });
    h.players = [{ id: 'h', name: 'Host', avatar: { f: 1 }, host: true, bot: true, connected: true }];
    for (let i = 0; i < 4; i++) h.players.push({ id: `b${i}`, name: `Bot ${i}`, avatar: { f: 0, b: i }, host: false, bot: true, connected: true });
    h.players[0].bot = false;
    h.game.intent({ t: 'start' }, 'h');
    h.players[0].connected = false; // host seat on autopilot so the whole table plays
    let rounds = 0;
    let roundStart = 0;
    let longest = 0;
    let previous = 'countdown';
    h.until(() => {
      const phase = h.state.phase;
      if (phase !== previous) {
        if (phase === 'play') roundStart = h.time;
        if (phase === 'roundEnd') { rounds++; longest = Math.max(longest, h.time - roundStart); assert.ok(h.state.winner); }
        previous = phase;
      }
      return phase === 'matchEnd';
    }, 10 * 60_000);
    assert.ok(longest < 50_000, `longest round ${longest} ms`);
    const { standings, scores, target } = h.state;
    assert.equal(standings.length, 5);
    assert.equal(standings[0].wins, target);
    assert.equal(Object.values(scores).reduce((a, b) => a + b, 0), rounds);
    assert.ok(standings.every((s, i) => i === 0 || s.wins <= standings[i - 1].wins));
    assert.ok(rounds >= target && rounds <= (target - 1) * 5 + 1);
    const final = h.states[h.states.length - 1];
    assert.equal(final.phase, 'matchEnd');
    assert.ok(h.states.every((s, i) => i === 0 || s.v > h.states[i - 1].v), 'state versions only go up');
    // Play again: back to a clean lobby, then a fresh match.
    h.players[0].connected = true;
    h.game.intent({ t: 'again' }, 'b0');
    assert.equal(h.state.phase, 'matchEnd');
    h.game.intent({ t: 'again' }, 'h');
    assert.equal(h.state.phase, 'lobby');
    assert.deepEqual(h.state.scores, {});
    h.game.intent({ t: 'start' }, 'h');
    assert.equal(h.state.round, 1);
  }
});

test('knockouts are published in order with the basher named', () => {
  const h = harness({ humans: 3, bots: 0, hazards: false });
  h.game.intent({ t: 'start' }, 'h');
  h.advance(COUNTDOWN_MS + 50);
  const sim = h.game.sim;
  const [a, b, c] = sim.blobs;
  a.x = 0; a.z = 0; c.x = 0; c.z = -1.5;
  b.x = 4; b.z = 0; a.x = 2.6;
  h.game.intent({ t: 'go', a: 0, p: 1 }, 'h');
  h.until(() => h.state.out.length === 1, 3000);
  assert.deepEqual(h.state.out[0], { id: 'g1', by: 'h' });
  assert.equal(h.state.bashes.h, 1);
  assert.equal(h.state.phase, 'play');
  // The knocked-out guest may now heckle; the others still cannot.
  h.advance(300);
  h.game.intent({ t: 'seed', x: 0, z: 0 }, 'g1');
  assert.equal(sim.seeds.length, 1);
  h.game.intent({ t: 'seed', x: 0, z: 0 }, 'g2');
  assert.equal(sim.seeds.length, 1);
  h.game.intent({ t: 'go', a: 0, p: 1 }, 'g1');
  assert.equal(Math.hypot(b.vx, b.vz) < 20, true);
  // Last one standing takes the round.
  c.x = 4.2; c.z = 0; c.vx = 9;
  h.until(() => h.state.phase === 'roundEnd', 3000);
  assert.equal(h.state.winner, 'h');
  assert.equal(h.state.scores.h, 1);
  assert.equal(h.state.out.length, 2);
  h.advance(ROUND_END_MS + 50);
  assert.equal(h.state.phase, 'countdown');
  assert.equal(h.state.round, 2);
  assert.deepEqual(h.state.out, []);
});

test('a dropped player does not stall the round: their mochi goes on autopilot', () => {
  const h = harness({ humans: 2, bots: 0, seed: 9 });
  h.game.intent({ t: 'start' }, 'h');
  h.advance(COUNTDOWN_MS + 50);
  h.players[0].connected = false;
  h.players[1].connected = false; // both asleep: the table must still produce a winner
  h.until(() => h.state.phase === 'roundEnd', 60_000);
  assert.ok(h.state.winner);
  const launches = h.snaps.flatMap((s) => s.e || []).filter((e) => e[1] === EV.LAUNCH);
  assert.ok(launches.length > 0, 'autopilot actually played');
  // Back again: the human has the wheel, the autopilot lets go.
  h.players[1].connected = true;
  h.advance(ROUND_END_MS + COUNTDOWN_MS + 100);
  assert.equal(h.state.phase, 'play');
  h.game.intent({ t: 'go', a: 1, p: 0.6 }, 'g1');
  assert.ok(Math.hypot(h.game.sim.blobs[1].vx, h.game.sim.blobs[1].vz) > 3);
});

test('a player who leaves pops out of the round and out of the next one', () => {
  const h = harness({ humans: 3, bots: 0, hazards: false });
  h.game.intent({ t: 'start' }, 'h');
  h.advance(COUNTDOWN_MS + 50);
  h.players = h.players.filter((p) => p.id !== 'g1');
  h.game.rosterChanged();
  assert.equal(h.game.sim.blobs[1].alive, false);
  assert.equal(h.state.out[0].id, 'g1');
  assert.equal(h.state.phase, 'play', 'two are left, play on');
  h.players = h.players.filter((p) => p.id !== 'g2');
  h.game.rosterChanged();
  h.advance(100);
  assert.equal(h.state.phase, 'roundEnd');
  assert.equal(h.state.winner, 'h');
  h.advance(ROUND_END_MS + 50);
  assert.equal(h.state.phase, 'matchEnd', 'nobody left to play against');
  assert.equal(h.state.standings.length, 1);
});

test('a late joiner watches this round and is seated for the next', () => {
  const h = harness({ humans: 2, bots: 0, hazards: false });
  h.game.intent({ t: 'start' }, 'h');
  h.advance(COUNTDOWN_MS + 50);
  h.players.push({ id: 'g7', name: 'Late', avatar: { f: 0 }, host: false, bot: false, connected: true });
  h.game.rosterChanged();
  h.game.publishNow();
  assert.equal(h.state.seats.length, 2);
  h.game.intent({ t: 'go', a: 0, p: 1 }, 'g7');
  h.game.intent({ t: 'seed', x: 0, z: 0 }, 'g7');
  assert.equal(h.game.sim.seeds.length, 0);
  h.game.sim.blobs[1].x = 40; // off the table
  h.until(() => h.state.phase === 'roundEnd', 2000);
  h.advance(ROUND_END_MS + 50);
  assert.equal(h.state.seats.length, 3);
  assert.equal(h.state.seats[2].id, 'g7');
  assert.equal(h.state.scores.g7, 0);
  assert.equal(new Set(h.state.seats.map((s) => s.f)).size, 3);
  assert.equal(h.state.seats[0].f, 0, 'earlier seats keep their flavour');
});

test('the host can abandon a match back to the lobby; guests cannot', () => {
  const h = harness({ humans: 2, bots: 2 });
  h.game.intent({ t: 'start' }, 'h');
  h.advance(COUNTDOWN_MS + 500);
  h.game.intent({ t: 'quit' }, 'g1');
  assert.equal(h.state.phase, 'play');
  h.game.intent({ t: 'quit' }, 'h');
  assert.equal(h.state.phase, 'lobby');
  const snaps = h.snaps.length;
  h.advance(1000);
  assert.equal(h.snaps.length, snaps, 'nothing is simulated or sent in the lobby');
});

test('a stalled host slows the game down instead of teleporting it', () => {
  const h = harness({ humans: 1, bots: 3 });
  h.game.intent({ t: 'start' }, 'h');
  h.advance(COUNTDOWN_MS + 50);
  const before = h.game.sim.n;
  h.time += 5000; // tab was in the background
  h.game.tick();
  assert.ok(h.game.sim.n - before <= 15);
});
