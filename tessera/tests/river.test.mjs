import test from 'node:test';
import assert from 'node:assert/strict';
import { TILE_TYPES, TYPE_BY_ID, DX, DY, edgeAt } from '../src/tiles.mjs';
import { createGame, restoreGame, placeTile, placeFollower, legalPlacements, followerOptions, riverStep, canPlace, tileAt } from '../src/game.mjs';
import { chooseMove } from '../src/ai.mjs';
import { createRng } from '../src/rng.mjs';

const players = n => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, color: '#fff' }));
const isRiver = t => TILE_TYPES[t].river;

function playOut(g, rng, onTurn = () => {}) {
  let guard = 0;
  while (g.phase !== 'over' && guard++ < 200) {
    onTurn(g);
    const m = chooseMove(g, 'easy', rng);
    placeTile(g, m.x, m.y, m.rot);
    placeFollower(g, m.feature);
  }
  return g;
}

test('the spring opens the game, the river is laid first and the lake last', () => {
  const g = createGame({ players: players(3), seed: 12, river: true });
  assert.equal(TILE_TYPES[g.tiles[0].type].id, 'RS');
  const drawn = [];
  playOut(g, createRng(12), g => drawn.push(g.tile));
  assert.ok(drawn.slice(0, 11).every(isRiver), 'eleven river tiles come first');
  assert.equal(TILE_TYPES[drawn[10]].id, 'RL');
  assert.ok(drawn.slice(11).every(t => !isRiver(t)), 'then only the land');
  assert.equal(drawn.filter(t => TILE_TYPES[t].id === 'D').length, 4, 'the usual starting tile is shuffled into the land');
  assert.equal(g.tiles.length, 84);
});

test('without the river nothing changes', () => {
  const a = createGame({ players: players(2), seed: 5 });
  const b = createGame({ players: players(2), seed: 5, river: false });
  assert.deepEqual(a.deck, b.deck);
  assert.equal(TILE_TYPES[a.tiles[0].type].id, 'D');
  assert.equal(a.flow, null);
});

test('river tiles go only at the open end of the river, water to water', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = createGame({ players: players(2), seed, river: true });
    while (g.flow) {
      const moves = legalPlacements(g);
      assert.ok(moves.length > 0, `seed ${seed}: the river never stalls`);
      for (const m of moves) {
        assert.equal(m.x, g.flow.x); assert.equal(m.y, g.flow.y);
        assert.equal(edgeAt(TILE_TYPES[g.tile], m.rot, g.flow.back), 'W');
      }
      const m = moves[seed % moves.length];
      placeTile(g, m.x, m.y, m.rot);
      placeFollower(g, null);
    }
    // Every water edge on the board meets water: the river is whole, from spring to lake.
    for (const t of g.tiles) {
      for (let side = 0; side < 4; side++) {
        if (edgeAt(TILE_TYPES[t.type], t.rot, side) !== 'W') continue;
        const n = tileAt(g, t.x + DX[side], t.y + DY[side]);
        assert.ok(n && edgeAt(TILE_TYPES[n.type], n.rot, (side + 2) % 4) === 'W', `seed ${seed}: open water at ${t.x},${t.y}`);
      }
    }
  }
});

test('the river never bends the same way twice in a row, so it cannot turn back on itself', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const g = createGame({ players: players(2), seed, river: true });
    const turns = [];
    while (g.flow) {
      const moves = legalPlacements(g);
      const m = moves[(seed * 7) % moves.length];
      const step = riverStep(g, g.tile, m.x, m.y, m.rot);
      if (step.turn) turns.push(step.turn);
      placeTile(g, m.x, m.y, m.rot);
      placeFollower(g, null);
    }
    for (let i = 1; i < turns.length; i++) assert.notEqual(turns[i], turns[i - 1], `seed ${seed}: ${turns}`);
    // A staircase river: no two river tiles touch unless they follow each other.
    const river = g.tiles.filter(t => isRiver(t.type));
    river.forEach((a, i) => river.forEach((b, j) => {
      if (Math.abs(i - j) > 1) assert.ok(Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 1, `seed ${seed}: river tiles ${i} and ${j} touch`);
    }));
  }
});

test('a bend that would turn back is refused, the other way round is allowed', () => {
  const g = createGame({ players: players(2), seed: 3, river: true });
  g.tile = TYPE_BY_ID.RB.index;
  g.flow = { ...g.flow, bend: 1 };
  const rights = [0, 1, 2, 3].filter(rot => riverStep(g, g.tile, g.flow.x, g.flow.y, rot)?.turn === 1);
  const lefts = [0, 1, 2, 3].filter(rot => riverStep(g, g.tile, g.flow.x, g.flow.y, rot)?.turn === 3);
  assert.equal(rights.length, 0);
  assert.equal(lefts.length, 1);
  assert.equal(canPlace(g, g.tile, g.flow.x, g.flow.y, lefts[0]), true);
  assert.throws(() => placeTile(g, g.flow.x + 1, g.flow.y, 0), /does not fit/);
});

test('nobody may stand in the river, but its towns, roads, abbey and banks are claimable', () => {
  const g = createGame({ players: players(2), seed: 4, river: true });
  for (const id of ['RC', 'RE', 'RG', 'RH']) {
    const type = TYPE_BY_ID[id];
    g.tile = type.index;
    const [m] = legalPlacements(g);
    if (!m) continue;
    const probe = restoreGame({ players: players(2), seed: 4, river: true }, g.actions);
    probe.tile = type.index;
    placeTile(probe, m.x, m.y, m.rot);
    const kinds = followerOptions(probe).map(o => o.type);
    assert.ok(!kinds.includes('water'), id);
    assert.ok(kinds.length >= 2, `${id}: ${kinds}`);
  }
});

test('with equal turns, river tiles count as turns and everyone lays the same number', () => {
  for (const n of [2, 3, 4, 5]) {
    for (const meadows of [true, false]) {
      const seed = n * 10 + (meadows ? 1 : 2);
      const g = createGame({ players: players(n), seed, river: true, even: true, meadows });
      assert.equal(g.setAside, 83 % n);
      playOut(g, createRng(seed));
      assert.equal(g.phase, 'over');
      const laid = g.players.map(p => g.tiles.filter(t => t.player === p.id).length);
      assert.equal(new Set(laid).size, 1, `${n} players: ${laid}`);
      assert.equal(laid[0] * n, 83 - (83 % n));
    }
  }
});

test('bots finish river games for 2 to 5 players, and the actions replay exactly', () => {
  for (const n of [2, 3, 4, 5]) {
    const options = { players: players(n), seed: 100 + n, river: true, even: n % 2 === 0 };
    const g = playOut(createGame(options), createRng(n));
    assert.equal(g.phase, 'over');
    assert.equal(g.flow, null);
    const copy = restoreGame(options, g.actions);
    assert.deepEqual(copy.players.map(p => p.score), g.players.map(p => p.score));
    assert.equal(copy.tiles.length, g.tiles.length);
  }
});
