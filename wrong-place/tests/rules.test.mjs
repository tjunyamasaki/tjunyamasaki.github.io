import test from "node:test";
import assert from "node:assert/strict";
import { MAX_PLAYERS, createGame, isEmpty, reduce, viewFor } from "../rules.mjs";
import { PLACES } from "../places.mjs";

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
const ctx = (extra = {}) => ({ now: 1000, random: rng(7), ...extra });
function room(n) {
  let state = createGame();
  for (let i = 0; i < n; i++) state = reduce(state, { type: "join", by: `p${i}`, name: `P${i}` }, ctx());
  return state;
}
const dealt = (n, c = ctx()) => reduce(room(n), { type: "start", by: "p0" }, c);
const others = (state) => state.round.ids.filter((id) => id !== state.round.imposter);
function voteAll(state, target) {
  let next = state;
  for (const id of state.round.ids) {
    const pick = id === target ? state.round.ids.find((x) => x !== target) : target;
    next = reduce(next, { type: "vote", by: id, id: pick }, ctx());
  }
  return next;
}
function toVote(state) {
  return reduce(state, { type: "timeout", by: "p0" }, ctx({ now: state.round.deadline }));
}

test("places are unique and have distinct roles", () => {
  assert.equal(new Set(PLACES.map((p) => p.name)).size, PLACES.length);
  for (const p of PLACES) assert.equal(new Set(p.roles).size, 7, p.name);
});

test("one player gets a different place; everyone else shares one", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { round } = dealt(3 + (seed % 10), ctx({ random: rng(seed * 104729) }));
    const places = round.ids.map((id) => round.cards[id].place);
    assert.equal(places.filter((p) => p === round.place).length, round.ids.length - 1);
    assert.equal(round.cards[round.imposter].place, round.wrong);
    assert.notEqual(round.wrong, round.place);
    for (const id of round.ids) assert.ok(PLACES[round.cards[id].place].roles[round.cards[id].role]);
  }
});

test("nothing a player sees before the reveal hints who the imposter is", () => {
  let state = dealt(5);
  for (const phase of ["play", "vote"]) {
    assert.equal(state.phase, phase);
    for (const id of state.round.ids) {
      const view = viewFor(state, id);
      for (const key of ["imposter", "wrong", "place", "result", "votes", "counts"]) assert.ok(!(key in view), `${phase}: ${key}`);
      assert.deepEqual(Object.keys(view.card), ["place", "role"]);
    }
    const [a, b] = [state.round.imposter, others(state)[0]].map((id) => viewFor(state, id));
    assert.deepEqual({ ...a, card: 0 }, { ...b, card: 0 }, "views differ only by card");
    if (phase === "play") state = toVote(state);
  }
});

test("caught imposter can steal the round by naming the real place", () => {
  const caught = voteAll(toVote(dealt(4)), dealt(4).round.imposter);
  assert.equal(caught.phase, "guess");
  const { imposter, place, wrong } = caught.round;
  assert.equal(viewFor(caught, imposter).place, null, "the guesser is not shown the answer");
  assert.equal(viewFor(caught, "stranger").place, null);
  assert.throws(() => reduce(caught, { type: "guess", by: others(caught)[0], place }, ctx()), /Only the imposter/);
  const stolen = reduce(caught, { type: "guess", by: imposter, place }, ctx());
  assert.equal(stolen.round.result.winner, "imposter");
  assert.equal(stolen.players.find((p) => p.id === imposter).score, 2);
  const missed = reduce(caught, { type: "guess", by: imposter, place: wrong }, ctx());
  assert.equal(missed.round.result.winner, "group");
  assert.deepEqual(missed.players.map((p) => p.score).sort(), [0, 1, 1, 1]);
});

test("without the last guess, a correct vote wins at once", () => {
  let state = reduce(room(4), { type: "settings", by: "p0", lastGuess: false }, ctx());
  state = toVote(reduce(state, { type: "start", by: "p0" }, ctx()));
  assert.deepEqual(voteAll(state, state.round.imposter).round.result, { winner: "group", reason: "caught" });
});

test("accusing the wrong player or tying lets the imposter win", () => {
  const state = toVote(dealt(4));
  assert.equal(voteAll(state, others(state)[0]).round.result.reason, "wrong");
  let tie = state;
  const [a, b, c, d] = state.round.ids;
  for (const [by, id] of [[a, b], [b, a], [c, a], [d, b]]) tie = reduce(tie, { type: "vote", by, id }, ctx());
  assert.deepEqual(tie.round.result, { winner: "imposter", reason: "tie" });
});

test("voting opens when more than half are ready, or on time", () => {
  let state = dealt(4);
  assert.equal(reduce(state, { type: "timeout", by: "p0" }, ctx()), state);
  for (const by of ["p0", "p1"]) state = reduce(state, { type: "ready", by, value: true }, ctx());
  assert.equal(state.phase, "play");
  state = reduce(state, { type: "ready", by: "p1", value: false }, ctx());
  assert.deepEqual(state.round.ready, ["p0"]);
  for (const by of ["p1", "p2"]) state = reduce(state, { type: "ready", by, value: true }, ctx());
  assert.equal(state.phase, "vote");
});

test("votes: not yourself, changeable, and countable once most are in", () => {
  let state = toVote(dealt(5));
  assert.throws(() => reduce(state, { type: "vote", by: "p0", id: "p0" }, ctx()), /yourself/);
  for (const by of ["p0", "p1"]) state = reduce(state, { type: "vote", by, id: "p3" }, ctx());
  state = reduce(state, { type: "vote", by: "p0", id: "p2" }, ctx());
  assert.equal(viewFor(state, "p0").myVote, "p2");
  assert.throws(() => reduce(state, { type: "countVotes", by: "p0" }, ctx()), /More than half/);
  state = reduce(state, { type: "vote", by: "p4", id: "p3" }, ctx());
  assert.notEqual(reduce(state, { type: "countVotes", by: "p0" }, ctx()).phase, "vote");
});

test("latecomers wait for the next round and see no card", () => {
  const state = reduce(dealt(3), { type: "join", by: "late", name: "Late" }, ctx());
  const view = viewFor(state, "late");
  assert.equal(view.inRound, false);
  assert.equal(view.card, undefined);
  assert.throws(() => reduce(state, { type: "ready", by: "late", value: true }, ctx()), /next round/);
});

test("leaving: imposter ends the round, too few ends it, an absent voter doesn't block", () => {
  const state = toVote(dealt(5));
  const gone = reduce(state, { type: "leave", by: state.round.imposter }, ctx());
  assert.deepEqual([gone.phase, gone.round.result.reason], ["result", "imposterLeft"]);
  const small = dealt(3);
  assert.equal(reduce(small, { type: "leave", by: others(small)[0] }, ctx()).round.result.reason, "tooFew");
  const [absent, ...voters] = others(state);
  let next = state;
  for (const by of [...voters, state.round.imposter]) {
    next = reduce(next, { type: "vote", by, id: by === voters[0] ? voters[1] : voters[0] }, ctx());
  }
  assert.equal(next.phase, "vote");
  assert.notEqual(reduce(next, { type: "leave", by: absent }, ctx()).phase, "vote");
});

test("places don't repeat until all have been used; scores carry over", () => {
  let state = room(3);
  const random = rng(99);
  const seen = [];
  for (let i = 0; i < PLACES.length; i++) {
    state = reduce(state, { type: "start", by: "p0" }, ctx({ random }));
    seen.push(state.round.place);
    state = voteAll(toVote(state), others(state)[0]);
  }
  assert.equal(new Set(seen).size, PLACES.length);
  assert.equal(state.players.reduce((n, p) => n + p.score, 0), 2 * PLACES.length);
  assert.equal(reduce(state, { type: "start", by: "p0" }, ctx({ random })).phase, "play");
});

test("room limits", () => {
  const full = room(MAX_PLAYERS);
  assert.throws(() => reduce(full, { type: "join", by: "x", name: "X" }, ctx()), /full/);
  assert.throws(() => reduce(room(2), { type: "start", by: "p0" }, ctx()), /at least 3/);
  let state = room(2);
  for (const by of ["p0", "p1"]) state = reduce(state, { type: "leave", by }, ctx());
  assert.equal(isEmpty(state), true);
});
