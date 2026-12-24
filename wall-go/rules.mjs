// Wall Go (The Devil's Plan, season 2) and Wall Go II (season 3).
// Pure rules: no DOM, no network. Cells are 0-48, row * 7 + column.
export const SIZE = 7;
export const CELLS = SIZE * SIZE;
export const UP = 0;
export const RIGHT = 1;
export const DOWN = 2;
export const LEFT = 3;
export const DIRS = [UP, RIGHT, DOWN, LEFT];
export const TIMERS = [0, 60, 90, 180];
export const VARIANTS = {
  1: { name: "Wall Go", min: 2, max: 4 },
  2: { name: "Wall Go II", min: 2, max: 3 },
};
const SEATS = 4;
const BOT_NAMES = { 1: "Easy bot", 2: "Medium bot", 3: "Hard bot" };
// First player's fixed pieces in a two-player game, then the second player's.
const PRESETS = [
  [8, 40],
  [12, 36],
];

const clone = (value) => JSON.parse(JSON.stringify(value));
const fail = (message) => {
  throw new Error(message);
};

export function step(cell, dir) {
  const r = Math.floor(cell / SIZE);
  const c = cell % SIZE;
  if (dir === UP) return r > 0 ? cell - SIZE : -1;
  if (dir === DOWN) return r < SIZE - 1 ? cell + SIZE : -1;
  if (dir === LEFT) return c > 0 ? cell - 1 : -1;
  return c < SIZE - 1 ? cell + 1 : -1;
}

/** Name of the wall slot on one side of a cell, or "" at the board edge. */
export function edge(cell, dir) {
  const other = step(cell, dir);
  if (other < 0) return "";
  const first = Math.min(cell, other);
  return (dir === UP || dir === DOWN ? "h" : "v") + first;
}

export function createGame({ variant = 1, timer = 90 } = {}) {
  return {
    phase: "lobby",
    variant: VARIANTS[variant] ? variant : 1,
    timer: TIMERS.includes(timer) ? timer : 90,
    players: [],
    moveNo: 0,
  };
}

function paths(variant, type) {
  const list = DIRS.map((d) => [d]);
  for (const a of DIRS) {
    for (const b of DIRS) {
      if ((a + 2) % 4 === b) continue; // straight back is "stay"
      if (variant === 2 && type === "square" && a !== b) continue;
      if (variant === 2 && type === "round" && a === b) continue;
      list.push([a, b]);
    }
  }
  return list;
}

/** Everywhere a piece may end: [{ to, broken }], broken = wall knocked down or "". */
export function destinations(state, pieceIndex, { allowBreak = true } = {}) {
  const piece = state.pieces[pieceIndex];
  if (!piece) return [];
  const occupied = new Set(state.pieces.map((p) => p.cell));
  const canBreak = allowBreak && state.breaks[piece.owner] > 0;
  const free = new Set();
  const viaBreak = new Map();
  for (const path of paths(state.variant, piece.type)) {
    let at = piece.cell;
    let broken = "";
    let ok = true;
    for (const dir of path) {
      const wall = edge(at, dir);
      const next = step(at, dir);
      if (next < 0 || occupied.has(next)) ok = false;
      else if (wall in state.walls) {
        if (broken || !canBreak) ok = false;
        broken = wall;
      }
      if (!ok) break;
      at = next;
    }
    if (!ok) continue;
    if (broken) viaBreak.set(`${at}|${broken}`, { to: at, broken });
    else free.add(at);
  }
  // Wall Go I lets a piece stay put, but only one that could have moved.
  const stay = state.variant === 1 && free.size > 0;
  const out = [...free].map((to) => ({ to, broken: "" }));
  if (stay) out.push({ to: piece.cell, broken: "" });
  for (const option of viaBreak.values()) if (!free.has(option.to)) out.push(option);
  return out;
}

/** Sides of a cell where a wall can go, as slot names. */
export function wallSides(state, cell, broken = "") {
  return DIRS.map((dir) => edge(cell, dir)).filter(
    (slot) => slot && (slot === broken || !(slot in state.walls))
  );
}

/** Areas separated by walls: [{ cells, pieces, owners }]. */
export function regions(state) {
  const seen = new Array(CELLS).fill(false);
  const list = [];
  for (let start = 0; start < CELLS; start++) {
    if (seen[start]) continue;
    seen[start] = true;
    const cells = [start];
    for (let i = 0; i < cells.length; i++) {
      for (const dir of DIRS) {
        const next = step(cells[i], dir);
        if (next < 0 || seen[next] || edge(cells[i], dir) in state.walls) continue;
        seen[next] = true;
        cells.push(next);
      }
    }
    const inside = new Set(cells);
    const pieces = state.pieces.flatMap((p, i) => (inside.has(p.cell) ? [i] : []));
    list.push({ cells, pieces, owners: [...new Set(pieces.map((i) => state.pieces[i].owner))] });
  }
  return list;
}

/** Territory per seat. `final` also gives pieces locked in a shared area their own square. */
export function scores(state, final = false) {
  const table = state.players.map(() => ({ total: 0, largest: 0 }));
  const add = (seat, size) => {
    table[seat].total += size;
    table[seat].largest = Math.max(table[seat].largest, size);
  };
  for (const region of regions(state)) {
    if (region.owners.length === 1) add(region.owners[0], region.cells.length);
    else if (final) region.pieces.forEach((i) => add(state.pieces[i].owner, 1));
  }
  return table;
}

function contested(state) {
  return regions(state).filter((region) => region.owners.length > 1);
}

/** What a seat can still do in contested areas: "move", "break" (only by breaking) or "". */
function options(state, seat, shared = contested(state)) {
  const mine = shared.flatMap((region) => region.pieces).filter((i) => state.pieces[i].owner === seat);
  if (mine.some((i) => destinations(state, i, { allowBreak: false }).length)) return "move";
  if (mine.some((i) => destinations(state, i).length)) return "break";
  return "";
}

/** True when the current player can only move by using their wall break, so may pass. */
export function mayPass(state) {
  return state.phase === "play" && options(state, state.turn) === "break";
}

function finish(state, reason) {
  const table = scores(state, true);
  const active = state.players.map((p, i) => i).filter((i) => !state.players[i].gone);
  let best = active;
  for (const key of ["total", "largest"]) {
    const top = Math.max(...best.map((i) => table[i][key]));
    best = best.filter((i) => table[i][key] === top);
  }
  if (reason === "left") best = active;
  state.phase = "done";
  state.deadline = 0;
  state.result = { reason, scores: table, winners: best };
  return state;
}

function setTurn(state, seat, now) {
  state.turn = seat;
  // Bots aren't timed: if every tab is closed, theirs waits instead of being random.
  state.deadline = state.timer && !state.players[seat].bot ? now + state.timer * 1000 : 0;
}

function advance(state, now) {
  const shared = contested(state);
  if (!shared.length) return finish(state, "sealed");
  const at = state.order.indexOf(state.turn);
  state.skipped = [];
  for (let i = 1; i <= state.order.length; i++) {
    const seat = state.order[(at + i) % state.order.length];
    if (state.players[seat].gone) continue;
    if (!state.passed.includes(seat) && options(state, seat, shared)) {
      setTurn(state, seat, now);
      return state;
    }
    state.skipped.push(seat);
  }
  return finish(state, "blocked");
}

function shuffle(list, random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function freeSeat(players) {
  for (let i = 0; i < SEATS; i++) if (!players.some((p) => p.color === i)) return i;
  return 0;
}

function start(state, { now, random }) {
  const players = state.players.filter((p) => !p.gone);
  const { name, min, max } = VARIANTS[state.variant];
  if (players.length < min) fail(`You need at least ${min} players.`);
  if (players.length > max) fail(`${name} is for up to ${max} players.`);
  const order = shuffle(players.map((_, i) => i), random);
  const duel = players.length === 2;
  const next = {
    phase: "place",
    variant: state.variant,
    timer: state.timer,
    players,
    moveNo: state.moveNo + 1,
    order,
    pieces: [],
    walls: {},
    breaks: players.map(() => (duel ? 0 : 1)),
    hand: players.map(() => {
      if (state.variant === 1) return { round: 2, square: 0 };
      return duel ? { round: 0, square: 2 } : { round: 1, square: 1 };
    }),
    queue: [...order, ...order.slice().reverse()],
    passed: [],
    skipped: [],
    last: null,
  };
  if (duel) {
    order.forEach((seat, i) =>
      PRESETS[i].forEach((cell) => next.pieces.push({ owner: seat, type: "round", cell }))
    );
  }
  setTurn(next, next.queue[0], now);
  return next;
}

function place(state, { cell, piece }, now) {
  if (!Number.isInteger(cell) || cell < 0 || cell >= CELLS) fail("Pick a square on the board.");
  if (state.pieces.some((p) => p.cell === cell)) fail("That square is taken.");
  if (!(state.hand[state.turn][piece] > 0)) fail("You have no piece of that kind left.");
  state.hand[state.turn][piece] -= 1;
  state.pieces.push({ owner: state.turn, type: piece, cell });
  state.last = { kind: "place", seat: state.turn, to: cell };
  state.queue.shift();
  return nextPlacement(state, now);
}

function nextPlacement(state, now) {
  if (state.queue.length) setTurn(state, state.queue[0], now);
  else {
    state.phase = "play";
    setTurn(state, state.order.find((seat) => !state.players[seat].gone), now);
  }
  return state;
}

function move(state, { piece, to, broken = "", wall }, now) {
  const mover = state.pieces[piece];
  if (!mover || mover.owner !== state.turn) fail("Pick one of your own pieces.");
  if (!destinations(state, piece).some((d) => d.to === to && d.broken === broken)) {
    fail("That piece can't move there.");
  }
  if (!wallSides(state, to, broken).includes(wall)) fail("A wall can't go there.");
  if (broken) {
    delete state.walls[broken];
    state.breaks[state.turn] -= 1;
  }
  state.last = { kind: "move", seat: state.turn, from: mover.cell, to, wall, broken };
  mover.cell = to;
  state.walls[wall] = state.turn;
  state.passed = [];
  return advance(state, now);
}

function randomTurn(state, { now, random }) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  if (state.phase === "place") {
    const taken = new Set(state.pieces.map((p) => p.cell));
    const empty = Array.from({ length: CELLS }, (_, i) => i).filter((i) => !taken.has(i));
    const kinds = Object.keys(state.hand[state.turn]).filter((k) => state.hand[state.turn][k] > 0);
    return place(state, { cell: pick(empty), piece: pick(kinds) }, now);
  }
  const moves = state.pieces.flatMap((p, piece) =>
    p.owner === state.turn
      ? destinations(state, piece, { allowBreak: false }).map((d) => ({ piece, ...d }))
      : []
  );
  if (!moves.length) return pass(state, now);
  const chosen = pick(moves);
  return move(state, { ...chosen, wall: pick(wallSides(state, chosen.to)) }, now);
}

function pass(state, now) {
  state.last = { kind: "pass", seat: state.turn };
  state.passed.push(state.turn);
  return advance(state, now);
}

function leave(state, seat, now) {
  if (seat < 0) return state;
  if (state.phase === "lobby") {
    state.players.splice(seat, 1);
    return state;
  }
  state.players[seat].gone = true;
  if (state.phase === "done") return state;
  state.moveNo += 1;
  state.pieces = state.pieces.filter((p) => p.owner !== seat);
  if (state.players.filter((p) => !p.gone).length < 2) return finish(state, "left");
  if (state.phase === "place") {
    const wasTurn = state.turn === seat;
    state.queue = state.queue.filter((s) => s !== seat);
    return wasTurn ? nextPlacement(state, now) : state;
  }
  if (state.turn === seat || !contested(state).length) return advance(state, now);
  return state;
}

export function isEmpty(state) {
  return state.players.every((p) => p.gone || p.bot);
}

export function reduce(current, action, ctx) {
  const state = clone(current);
  const { now } = ctx;
  const seat = state.players.findIndex((p) => p.id === action.by && !p.gone);
  const playing = state.phase === "place" || state.phase === "play";

  switch (action.type) {
    case "join": {
      const name = String(action.name || "").trim().slice(0, 18) || "Player";
      if (seat >= 0) {
        if (state.players[seat].name === name) return current;
        state.players[seat].name = name;
        return state;
      }
      // Late or extra arrivals watch.
      if (state.phase !== "lobby" || state.players.length >= VARIANTS[state.variant].max) return current;
      state.players.push({ id: action.by, name, color: freeSeat(state.players) });
      return state;
    }
    case "leave":
      return seat < 0 ? current : leave(state, seat, now);
    case "timeout":
      if (!playing || !state.deadline || now < state.deadline) return current;
      state.moveNo += 1;
      randomTurn(state, ctx);
      if (state.last) state.last.auto = true;
      return state;
    case "bot": {
      // Any open tab may play a bot's turn (see bot.mjs); moveNo lets only one count.
      if (!playing || !state.players[state.turn].bot || action.moveNo !== state.moveNo) return current;
      const { turn } = action;
      state.moveNo += 1;
      if (turn?.type === "place" && state.phase === "place") return place(state, turn, now);
      if (turn?.type === "move" && state.phase === "play") return move(state, turn, now);
      if (turn?.type === "pass" && mayPass(state)) return pass(state, now);
      return randomTurn(state, ctx);
    }
    default:
  }

  if (seat < 0) fail("You're watching this game.");
  switch (action.type) {
    case "kick": {
      if (state.phase !== "lobby") fail("Players can only be removed in the lobby.");
      state.players = state.players.filter((p) => p.id !== action.id);
      return state;
    }
    case "addBot": {
      if (state.phase !== "lobby") fail("Bots can only be added in the lobby.");
      if (state.players.length >= VARIANTS[state.variant].max) fail("All seats are taken.");
      const base = BOT_NAMES[action.level];
      if (!base) fail("Pick a bot level.");
      const free = (test) => [1, 2, 3, 4].find((n) => !state.players.some((p) => test(p, n)));
      const n = free((p, i) => p.name === (i === 1 ? base : `${base} ${i}`));
      state.players.push({
        id: `bot-${free((p, i) => p.id === `bot-${i}`)}`,
        name: n === 1 ? base : `${base} ${n}`,
        color: freeSeat(state.players),
        bot: action.level,
      });
      return state;
    }
    case "settings":
      if (state.phase !== "lobby") fail("Settings can only change in the lobby.");
      if (VARIANTS[action.variant]) state.variant = action.variant;
      if (TIMERS.includes(action.timer)) state.timer = action.timer;
      return state;
    case "start":
      if (playing) fail("The game has already started.");
      return start(state, ctx);
    case "lobby":
      if (state.phase !== "done") fail("Finish this game first.");
      return {
        ...createGame(state),
        players: state.players.filter((p) => !p.gone),
        moveNo: state.moveNo + 1,
      };
    case "place":
    case "move":
    case "pass":
      if (state.phase !== (action.type === "place" ? "place" : "play")) fail("Not right now.");
      if (state.turn !== seat) fail("It's not your turn.");
      state.moveNo += 1;
      if (action.type === "place") return place(state, action, now);
      if (action.type === "move") return move(state, action, now);
      if (options(state, seat) !== "break") fail("You still have a move.");
      return pass(state, now);
    default:
      return fail("Unknown action.");
  }
}
