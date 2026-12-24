import test from "node:test";
import assert from "node:assert/strict";
import {
  CELLS, DIRS, createGame, destinations, edge, isEmpty, mayPass, reduce, regions, scores, step, wallSides,
} from "../rules.mjs";

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const ctx = (extra = {}) => ({ now: 1000, random: () => 0.999, ...extra });
function lobby(n, variant = 1, timer = 0) {
  let state = createGame({ variant, timer });
  for (let i = 0; i < n; i++) state = reduce(state, { type: "join", by: `p${i}`, name: `P${i}` }, ctx());
  return state;
}
const started = (n, variant, timer, c = ctx()) => reduce(lobby(n, variant, timer), { type: "start", by: "p0" }, c);
/** A bare position; random 0.999 above keeps turn order equal to seat order. */
function position(pieces, walls = [], { variant = 1, breaks = 0, seats = 2 } = {}) {
  const state = started(seats, variant, 0);
  return {
    ...state, phase: "play", queue: [], turn: 0,
    pieces: pieces.map(([owner, cell, type = "round"]) => ({ owner, cell, type })),
    walls: Object.fromEntries(walls.map((w) => [w, 0])),
    breaks: state.players.map(() => breaks),
  };
}
const cellsOf = (list) => list.map((d) => d.to).sort((a, b) => a - b);
const around = (cell) => DIRS.map((d) => edge(cell, d)).filter(Boolean);

test("setup: two players start with fixed pieces and place 1-2-2-1", () => {
  const one = started(2, 1);
  assert.deepEqual(one.order, [0, 1]);
  assert.deepEqual(one.queue, [0, 1, 1, 0]);
  assert.deepEqual(one.pieces.map((p) => [p.owner, p.cell, p.type]), [[0, 8, "round"], [0, 40, "round"], [1, 12, "round"], [1, 36, "round"]]);
  assert.deepEqual(one.breaks, [0, 0]);
  assert.deepEqual(started(2, 2).hand[0], { round: 0, square: 2 });
});

test("setup: three players place 1-2-3-3-2-1 and get one wall break", () => {
  const one = started(3, 1);
  assert.deepEqual(one.queue, [0, 1, 2, 2, 1, 0]);
  assert.equal(one.pieces.length, 0);
  assert.deepEqual(one.breaks, [1, 1, 1]);
  assert.deepEqual(started(3, 2).hand[0], { round: 1, square: 1 });
  const four = reduce(lobby(4), { type: "settings", by: "p0", variant: 2 }, ctx());
  assert.throws(() => reduce(four, { type: "start", by: "p0" }, ctx()), /up to 3/);
  assert.throws(() => started(1, 1), /at least 2/);
});

test("Wall Go I: up to two steps, turning allowed, may stay, blocked by pieces", () => {
  const open = position([[0, 24], [1, 0]]);
  assert.equal(destinations(open, 0).length, 13);
  assert.ok(cellsOf(destinations(open, 0)).includes(24));
  const boxed = position([[0, 0], [1, 1], [1, 7]]);
  assert.deepEqual(destinations(boxed, 0), [], "a piece that cannot move cannot stay and build either");
});

test("Wall Go II: squares go straight, rounds turn, nobody stays", () => {
  const state = position([[0, 24, "square"], [0, 0, "round"], [1, 48]], [], { variant: 2 });
  assert.deepEqual(cellsOf(destinations(state, 0)), [10, 17, 22, 23, 25, 26, 31, 38]);
  assert.deepEqual(cellsOf(destinations(state, 1)), [1, 7, 8]);
});

test("walls block movement, and a wall break opens exactly one", () => {
  const walls = around(0);
  assert.deepEqual(destinations(position([[0, 0], [1, 48]], walls), 0), []);
  const state = position([[0, 0], [1, 48], [2, 40]], walls, { breaks: 1, seats: 3 });
  const options = destinations(state, 0);
  assert.ok(options.length && options.every((d) => d.broken));
  // Square 8 is reachable through either wall, so both choices are offered.
  assert.deepEqual(options.filter((d) => d.to === 8).map((d) => d.broken).sort(), [...walls].sort());
  const next = reduce(state, { type: "move", by: "p0", piece: 0, to: 1, broken: "v0", wall: "v1" }, ctx());
  assert.ok(!("v0" in next.walls) && "v1" in next.walls);
  assert.equal(next.breaks[0], 0);
});

test("illegal turns are refused", () => {
  const state = position([[0, 24], [1, 0]]);
  const move = { type: "move", by: "p0", piece: 0, to: 24, wall: "h24" };
  assert.throws(() => reduce(state, { ...move, by: "p1" }, ctx()), /not your turn/);
  assert.throws(() => reduce(state, { ...move, by: "zz" }, ctx()), /watching/);
  assert.throws(() => reduce(state, { ...move, piece: 1 }, ctx()), /own pieces/);
  assert.throws(() => reduce(state, { ...move, to: 48 }, ctx()), /can't move there/);
  assert.throws(() => reduce(state, { ...move, wall: "h0" }, ctx()), /can't go there/);
  assert.throws(() => reduce(state, { type: "pass", by: "p0" }, ctx()), /still have a move/);
  assert.equal(reduce(state, move, ctx()).turn, 1);
});

test("the game ends when every area has one owner; empty areas score nothing", () => {
  // A full wall between columns 2 and 3 except the last gap at row 6.
  const split = Array.from({ length: 6 }, (_, r) => `v${r * 7 + 2}`);
  const state = position([[0, 44], [1, 6]], [...split, ...around(0)]);
  const done = reduce(state, { type: "move", by: "p0", piece: 0, to: 44, wall: "v44" }, ctx());
  assert.equal(done.phase, "done");
  assert.deepEqual(done.result.scores, [{ total: 20, largest: 20 }, { total: 28, largest: 28 }]);
  assert.deepEqual(done.result.winners, [1]);
});

test("equal totals go to the larger single area, then to a shared win", () => {
  const base = position([[0, 0], [0, 2], [1, 47], [1, 48]]);
  base.walls = Object.fromEntries([...around(0), ...around(2), "h40", "h41", "v46"].map((w) => [w, 0]));
  assert.deepEqual(scores(base), [{ total: 2, largest: 1 }, { total: 2, largest: 2 }]);
});

test("pieces locked together score only their own square", () => {
  const state = position([[0, 0], [1, 1]], ["h0", "h1", "v1"]);
  assert.deepEqual(scores(state, true), [{ total: 1, largest: 1 }, { total: 1, largest: 1 }]);
  assert.deepEqual(scores(state, false).map((s) => s.total), [0, 0]);
});

test("a player who can only move by breaking a wall may pass", () => {
  const state = position([[0, 0], [1, 1], [2, 48], [1, 40]], ["h0", "h1", "v1"], { breaks: 1, seats: 3 });
  assert.equal(mayPass(state), true);
  const next = reduce(state, { type: "pass", by: "p0" }, ctx());
  assert.equal(next.turn, 1);
  assert.equal(next.breaks[0], 1, "passing keeps the break");
});

test("timer: nothing before the deadline, then a random legal turn", () => {
  let state = started(2, 1, 60);
  assert.equal(state.deadline, 61000);
  assert.equal(reduce(state, { type: "timeout", by: "p1" }, ctx()), state);
  const random = rng(5);
  for (let i = 0; i < 4; i++) state = reduce(state, { type: "timeout", by: "p1" }, { now: state.deadline, random });
  assert.equal(state.phase, "play");
  state = reduce(state, { type: "timeout", by: "p1" }, { now: state.deadline, random });
  assert.equal(Object.keys(state.walls).length, 1);
  assert.equal(state.last.auto, true);
});

test("leaving: a duel ends, a three-player game carries on", () => {
  const duel = reduce(started(2, 1), { type: "leave", by: "p0" }, ctx());
  assert.deepEqual([duel.phase, duel.result.reason, duel.result.winners], ["done", "left", [1]]);
  const trio = reduce(started(3, 1), { type: "leave", by: "p0" }, ctx());
  assert.equal(trio.phase, "place");
  assert.deepEqual(trio.queue, [1, 2, 2, 1]);
  const last = reduce(duel, { type: "leave", by: "p1" }, ctx());
  assert.equal(isEmpty(last), true);
});

test("lobby: extra players watch, rejoining keeps the seat, rematch drops leavers", () => {
  const full = lobby(4);
  assert.equal(reduce(full, { type: "join", by: "p9", name: "Late" }, ctx()), full);
  assert.equal(reduce(full, { type: "join", by: "p1", name: "P1" }, ctx()), full);
  let state = started(3, 2);
  state = { ...state, phase: "done" };
  state = reduce(state, { type: "leave", by: "p2" }, ctx());
  state = reduce(state, { type: "lobby", by: "p0" }, ctx());
  assert.deepEqual([state.phase, state.variant, state.players.length], ["lobby", 2, 2]);
});

test("random playouts always finish with consistent boards", () => {
  for (const [players, variant] of [[2, 1], [3, 1], [4, 1], [2, 2], [3, 2]]) {
    for (let seed = 1; seed <= 25; seed++) {
      const random = rng(seed * 7919);
      let now = 0;
      let state = started(players, variant, 60, { now, random });
      let turns = 0;
      while (state.phase !== "done") {
        assert.ok(++turns < 200, `stuck: ${players}p v${variant} seed ${seed}`);
        const by = state.players[state.turn].id;
        const breaking = state.phase === "play" && random() < 0.3
          ? state.pieces.flatMap((p, piece) => p.owner === state.turn ? destinations(state, piece).filter((d) => d.broken).map((d) => ({ piece, ...d })) : [])
          : [];
        if (breaking.length) state = reduce(state, { type: "move", by, ...breaking[0], wall: wallSides(state, breaking[0].to, breaking[0].broken)[0] }, { now, random });
        else if (state.phase === "play" && mayPass(state)) state = reduce(state, { type: "pass", by }, { now, random });
        else state = reduce(state, { type: "timeout", by }, { now: (now = state.deadline), random });
        assert.equal(new Set(state.pieces.map((p) => p.cell)).size, state.pieces.length, "no shared squares");
      }
      assert.equal(regions(state).reduce((n, r) => n + r.cells.length, 0), CELLS);
      assert.ok(state.result.winners.length >= 1);
      assert.ok(state.result.scores.reduce((n, s) => n + s.total, 0) <= CELLS);
    }
  }
});

test("step and edge agree from both sides", () => {
  for (let cell = 0; cell < CELLS; cell++) {
    for (const dir of DIRS) {
      const other = step(cell, dir);
      assert.equal(edge(cell, dir) === "", other < 0);
      if (other >= 0) assert.equal(edge(cell, dir), edge(other, (dir + 2) % 4));
    }
  }
});
