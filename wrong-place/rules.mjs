// Wrong Place: Spyfall, except the imposter is dealt a different place and is
// never told. (The word-based relative is Undercover / Who Is the Spy.)
// Pure rules: no DOM, no network. The UI must only render viewFor().
import { PLACES } from "./places.mjs";

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;
export const MINUTES = [0, 3, 5, 8, 10];

const clone = (value) => JSON.parse(JSON.stringify(value));
const fail = (message) => {
  throw new Error(message);
};

export function createGame() {
  return {
    phase: "lobby",
    players: [],
    settings: { minutes: 8, roles: true, lastGuess: true },
    used: [],
    round: null,
    roundNo: 0,
  };
}

export function isEmpty(state) {
  return state.players.length === 0;
}

function shuffle(list, random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function freeColor(players) {
  for (let i = 0; i < MAX_PLAYERS; i++) if (!players.some((p) => p.color === i)) return i;
  return 0;
}

function deal(state, { now, random }) {
  if (state.players.length < MIN_PLAYERS) fail(`You need at least ${MIN_PLAYERS} players.`);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const all = PLACES.map((_, i) => i);
  let fresh = all.filter((i) => !state.used.includes(i));
  if (!fresh.length) {
    fresh = all;
    state.used = [];
  }
  const place = pick(fresh);
  const wrong = pick(all.filter((i) => i !== place));
  const ids = state.players.map((p) => p.id);
  const imposter = pick(ids);
  const seven = PLACES[place].roles.map((_, i) => i);
  const roles = shuffle(seven, random);
  const cards = {};
  let n = 0;
  for (const id of ids) {
    cards[id] =
      id === imposter
        ? { place: wrong, role: pick(seven) }
        : { place, role: roles[n++ % roles.length] };
  }
  state.used.push(place);
  state.roundNo += 1;
  state.phase = "play";
  state.round = {
    ids,
    place,
    wrong,
    imposter,
    cards,
    starter: pick(ids),
    ready: [],
    votes: {},
    deadline: state.settings.minutes ? now + state.settings.minutes * 60000 : 0,
    result: null,
  };
  return state;
}

function present(state) {
  return state.round.ids.filter((id) => state.players.some((p) => p.id === id));
}

function openVote(state) {
  state.phase = "vote";
  state.round.deadline = 0;
  return state;
}

function checkReady(state) {
  const here = present(state);
  const ready = state.round.ready.filter((id) => here.includes(id));
  return ready.length * 2 > here.length ? openVote(state) : state;
}

function end(state, winner, reason) {
  const { imposter, ids } = state.round;
  state.phase = "result";
  state.round.deadline = 0;
  state.round.result = { winner, reason };
  for (const player of state.players) {
    if (!ids.includes(player.id)) continue;
    if (winner === "imposter" && player.id === imposter) player.score += 2;
    if (winner === "group" && player.id !== imposter) player.score += 1;
  }
  return state;
}

export function tally(round) {
  const counts = {};
  for (const target of Object.values(round.votes)) counts[target] = (counts[target] || 0) + 1;
  return counts;
}

function resolveVote(state) {
  const counts = tally(state.round);
  const top = Math.max(0, ...Object.values(counts));
  const leaders = Object.keys(counts).filter((id) => counts[id] === top);
  state.round.accused = leaders.length === 1 ? leaders[0] : "";
  if (state.round.accused !== state.round.imposter) {
    return end(state, "imposter", state.round.accused ? "wrong" : "tie");
  }
  if (!state.settings.lastGuess) return end(state, "group", "caught");
  state.phase = "guess";
  return state;
}

function leave(state, id) {
  state.players = state.players.filter((p) => p.id !== id);
  const round = state.round;
  if (!round || !round.ids.includes(id)) return state;
  if (!["play", "vote", "guess"].includes(state.phase)) return state;
  delete round.votes[id];
  for (const voter of Object.keys(round.votes)) if (round.votes[voter] === id) delete round.votes[voter];
  if (id === round.imposter) return end(state, "", "imposterLeft");
  if (present(state).length < MIN_PLAYERS) return end(state, "", "tooFew");
  if (state.phase === "play") return checkReady(state);
  if (state.phase === "vote" && present(state).every((p) => round.votes[p])) return resolveVote(state);
  return state;
}

export function reduce(current, action, ctx) {
  const state = clone(current);
  const { round } = state;
  const me = state.players.find((p) => p.id === action.by);
  const inRound = Boolean(round && me && round.ids.includes(action.by));
  const active = ["play", "vote", "guess"].includes(state.phase);

  switch (action.type) {
    case "join": {
      const name = String(action.name || "").trim().slice(0, 18) || "Player";
      if (me) {
        if (me.name === name) return current;
        me.name = name;
        return state;
      }
      if (state.players.length >= MAX_PLAYERS) fail(`This room is full (${MAX_PLAYERS} players).`);
      state.players.push({ id: action.by, name, color: freeColor(state.players), score: 0 });
      return state;
    }
    case "leave":
      return me ? leave(state, action.by) : current;
    case "timeout":
      if (state.phase !== "play" || !round.deadline || ctx.now < round.deadline) return current;
      return openVote(state);
    default:
  }

  if (!me) fail("You're not in this room.");
  switch (action.type) {
    case "kick":
      if (!state.players.some((p) => p.id === action.id)) return current;
      return leave(state, action.id);
    case "settings":
      if (active) fail("Settings can only change between rounds.");
      if (MINUTES.includes(action.minutes)) state.settings.minutes = action.minutes;
      for (const key of ["roles", "lastGuess"]) {
        if (typeof action[key] === "boolean") state.settings[key] = action[key];
      }
      return state;
    case "start":
      if (active) fail("The round has already started.");
      return deal(state, ctx);
    case "lobby":
      if (state.phase !== "result") fail("Finish this round first.");
      state.phase = "lobby";
      state.round = null;
      return state;
    default:
  }

  if (!inRound) fail("You're in from the next round.");
  switch (action.type) {
    case "ready":
      if (state.phase !== "play") return current;
      round.ready = action.value
        ? [...new Set([...round.ready, action.by])]
        : round.ready.filter((id) => id !== action.by);
      return checkReady(state);
    case "vote":
      if (state.phase !== "vote") fail("Voting is closed.");
      if (action.id === action.by) fail("You can't vote for yourself.");
      if (!present(state).includes(action.id)) fail("Pick a player in this round.");
      round.votes[action.by] = action.id;
      return present(state).every((id) => round.votes[id]) ? resolveVote(state) : state;
    case "countVotes":
      if (state.phase !== "vote") return current;
      if (Object.keys(round.votes).length * 2 <= present(state).length) {
        fail("More than half the players need to vote first.");
      }
      return resolveVote(state);
    case "guess":
      if (state.phase !== "guess") fail("There's nothing to guess now.");
      if (action.by !== round.imposter) fail("Only the imposter guesses.");
      if (!PLACES[action.place]) fail("Pick a place.");
      round.guess = action.place;
      return action.place === round.place ? end(state, "imposter", "guessed") : end(state, "group", "caught");
    case "skipGuess":
      if (state.phase !== "guess") return current;
      return end(state, "group", "caught");
    default:
      return fail("Unknown action.");
  }
}

/**
 * What one player may see. Before the vote is settled this never says who the
 * imposter is, that cards differ, or anything that varies between the two sides.
 */
export function viewFor(state, id) {
  const { round } = state;
  const view = {
    phase: state.phase,
    players: state.players,
    settings: state.settings,
    roundNo: state.roundNo,
    inRound: Boolean(round?.ids.includes(id)),
  };
  if (!round) return view;
  const card = round.cards[id];
  view.card = card && { place: card.place, role: state.settings.roles ? card.role : null };
  view.ids = present(state);
  view.starter = round.starter;
  view.deadline = round.deadline;
  view.ready = round.ready;
  view.voted = Object.keys(round.votes);
  view.myVote = round.votes[id] || "";
  if (state.phase === "guess") {
    view.imposter = round.imposter;
    view.wrong = round.wrong;
    // The imposter must not see the real place while guessing; neither may a
    // latecomer's screen show it.
    view.place = view.inRound && id !== round.imposter ? round.place : null;
  }
  if (state.phase === "result") {
    Object.assign(view, {
      imposter: round.imposter,
      wrong: round.wrong,
      place: round.place,
      accused: round.accused || "",
      guess: round.guess ?? null,
      result: round.result,
      counts: tally(round),
      votes: round.votes,
    });
  }
  return view;
}
