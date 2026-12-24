import test from "node:test";
import assert from "node:assert/strict";
import { createGame, destinations, isEmpty, mayPass, reduce, wallSides } from "../rules.mjs";
import { chooseTurn, _internals } from "../bot.mjs";

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
function table(levels, variant, random, timer = 0) {
  const ctx = { now: 1000, random };
  let state = reduce(createGame({ variant, timer }), { type: "join", by: "me", name: "Me" }, ctx);
  for (const level of levels) state = reduce(state, { type: "addBot", by: "me", level }, ctx);
  return state;
}
// Time is counted in positions examined, so results do not depend on the machine.
function ticks() {
  let n = 0;
  return () => n++;
}
/** A game between bots only: the person who set the table steps out first. */
export function botGame(levels, variant, seed, budget) {
  const random = rng(seed);
  const ctx = { now: 0, random };
  let state = table(levels.slice(1), variant, random);
  state = reduce(state, { type: "kick", by: "me", id: "me" }, ctx);
  state = reduce(state, { type: "addBot", by: "bot-1", level: levels[0] }, ctx);
  // "start" needs a seated player, so borrow a bot's id.
  state = reduce(state, { type: "start", by: state.players[0].id }, ctx);
  let turns = 0;
  while (state.phase !== "done") {
    assert.ok(++turns < 200, "game never ends");
    const turn = chooseTurn(state, state.players[state.turn].bot, { random, budget, now: ticks() });
    assert.ok(turn, "bot found nothing to do");
    if (turn.type === "pass") assert.ok(mayPass(state));
    const before = state.moveNo;
    state = reduce(state, { type: "bot", by: "watcher", moveNo: before, turn }, ctx);
    assert.equal(state.moveNo, before + 1);
    if (turn.type !== "pass") assert.equal(state.last.to, turn.type === "place" ? turn.cell : turn.to, "the chosen turn was played, not a random one");
  }
  return state.result.winners.map((i) => state.players[i].bot);
}

test("lobby: bots take seats, get distinct names, and can be removed", () => {
  const ctx = { now: 0, random: rng(1) };
  let state = table([1, 1, 3], 1, ctx.random);
  assert.deepEqual(state.players.map((p) => p.name), ["Me", "Easy bot", "Easy bot 2", "Hard bot"]);
  assert.equal(new Set(state.players.map((p) => p.id)).size, 4);
  assert.throws(() => reduce(state, { type: "addBot", by: "me", level: 1 }, ctx), /taken/);
  state = reduce(state, { type: "kick", by: "me", id: "bot-1" }, ctx);
  state = reduce(state, { type: "addBot", by: "me", level: 2 }, ctx);
  assert.equal(new Set(state.players.map((p) => p.id)).size, 4);
  assert.throws(() => reduce(state, { type: "addBot", by: "me", level: 9 }, ctx), /taken|level/);
  assert.equal(isEmpty(reduce(state, { type: "leave", by: "me" }, ctx)), true, "a room of bots is empty");
});

test("a bot turn counts once, only for a bot, and is never on the clock", () => {
  const ctx = { now: 0, random: () => 0.999 };
  let state = reduce(table([2], 1, ctx.random, 60), { type: "start", by: "me" }, ctx);
  assert.equal(state.turn, 0);
  assert.equal(reduce(state, { type: "bot", by: "me", moveNo: state.moveNo, turn: null }, ctx), state, "not a bot's turn");
  state = reduce(state, { type: "place", by: "me", cell: 0, piece: "round" }, ctx);
  assert.equal(state.players[state.turn].bot, 2);
  assert.equal(state.deadline, 0);
  const action = { type: "bot", by: "me", moveNo: state.moveNo, turn: { type: "place", cell: 1, piece: "round" } };
  const next = reduce(state, action, ctx);
  assert.equal(next.pieces.at(-1).cell, 1);
  assert.equal(reduce(next, action, ctx), next, "a second tab's copy is ignored");
  assert.equal(reduce(state, { ...action, turn: null }, ctx).pieces.length, next.pieces.length, "no answer falls back to a random turn");
});

test("the bot's fast board agrees with the rules", () => {
  for (const [players, variant] of [[2, 1], [3, 1], [2, 2], [3, 2]]) {
    for (let seed = 1; seed <= 6; seed++) {
      const random = rng(seed * 31337);
      const ctx = { now: 0, random };
      let state = reduce(table(Array(players - 1).fill(1), variant, random), { type: "start", by: "me" }, ctx);
      state.players[0].bot = 1;
      state.breaks = state.breaks.map(() => 0);
      while (state.phase !== "done") {
        const seat = state.turn;
        if (state.phase === "play") {
          const g = _internals.compact(state);
          const fast = _internals.turns(g, seat).map(([i, to, d]) => `${i}:${to}:${d}`).sort();
          const real = state.pieces.flatMap((p, i) => p.owner !== seat ? [] :
            destinations(state, i).flatMap(({ to }) => wallSides(state, to).map((slot) => `${i}:${to}:${slot}`)));
          assert.equal(fast.length, real.length);
          const turn = _internals.turns(g, seat)[0];
          _internals.apply(g, turn);
          _internals.label(g);
          const expected = _internals.nextSeat(g, seat);
          const [piece, to, dir] = turn;
          const cell = to;
          const slot = [cell - 7, cell, cell, cell - 1][dir];
          const after = reduce(state, { type: "bot", by: "me", moveNo: state.moveNo, turn: { type: "move", piece, to, wall: `${dir % 2 ? "v" : "h"}${slot}` } }, ctx);
          assert.equal(after.phase === "done" ? -1 : after.turn, expected);
        }
        state = reduce(state, { type: "bot", by: "me", moveNo: state.moveNo, turn: null }, ctx);
      }
    }
  }
});

test("every level finishes legal games in every format", () => {
  for (const [levels, variant] of [[[1, 2], 1], [[2, 3], 1], [[1, 2, 3], 1], [[1, 1, 2, 3], 1], [[2, 3], 2], [[1, 2, 3], 2]]) {
    for (const seed of [11, 12]) assert.ok(botGame(levels, variant, seed, 4).length >= 1);
  }
});

test("harder levels win more", () => {
  const wins = (strong, weak, games, budget) => {
    let n = 0;
    for (let i = 0; i < games; i++) {
      const winners = botGame(i % 2 ? [strong, weak] : [weak, strong], 1 + (i % 2), 1000 + i * 77, budget);
      if (winners.length === 1 && winners[0] === strong) n++;
    }
    return n / games;
  };
  assert.ok(wins(2, 1, 120, 0) > 0.65);
  assert.ok(wins(3, 2, 6, 100) > 0.6);
});
