// Bot players for Wall Go. chooseTurn(state, level) returns a "place", "move"
// or "pass" action. Rules stay in rules.mjs; this file keeps a compact copy of
// the board so it can look at many positions quickly.
import { CELLS, destinations, edge, mayPass, step, wallSides } from "./rules.mjs";

export const LEVELS = { 1: "Easy", 2: "Medium", 3: "Hard" };
// How far off each level's judgement may be, in squares of territory.
const NOISE = { 1: 9, 2: 1.5, 3: 0 };
const BREAK_COST = 2.5; // a wall break is worth saving unless it gains this much
const WIN = 1000;
const WIDTH = 26; // replies examined per position when looking ahead

const STEP = new Int8Array(CELLS * 4);
for (let cell = 0; cell < CELLS; cell++) for (let d = 0; d < 4; d++) STEP[cell * 4 + d] = step(cell, d);

const slotDir = (cell, slot) => [0, 1, 2, 3].find((d) => edge(cell, d) === slot);

function compact(state) {
  const seats = state.players.length;
  const g = {
    variant: state.variant,
    seats,
    order: state.order.filter((s) => !state.players[s].gone),
    owner: state.pieces.map((p) => p.owner),
    square: state.pieces.map((p) => p.type === "square"),
    cell: state.pieces.map((p) => p.cell),
    blocked: new Uint8Array(CELLS * 4),
    taken: new Uint8Array(CELLS),
    // Scratch space reused by every evaluation.
    comp: new Int8Array(CELLS),
    queue: new Int8Array(CELLS),
    dist: new Int8Array(CELLS * seats),
    size: new Int16Array(CELLS),
    mask: new Uint8Array(CELLS),
    total: new Float64Array(seats),
    largest: new Float64Array(seats),
  };
  for (let i = 0; i < CELLS * 4; i++) if (STEP[i] < 0) g.blocked[i] = 1;
  for (const slot of Object.keys(state.walls)) {
    const cell = Number(slot.slice(1));
    setWall(g, cell, slot[0] === "h" ? 2 : 1, 1);
  }
  for (const cell of g.cell) g.taken[cell] = 1;
  return g;
}

function setWall(g, cell, dir, value) {
  g.blocked[cell * 4 + dir] = value;
  g.blocked[STEP[cell * 4 + dir] * 4 + ((dir + 2) & 3)] = value;
}

/** Number the areas that hold pieces, and note who is in each. */
function label(g) {
  const { comp, queue, size, mask, blocked } = g;
  comp.fill(-1);
  let count = 0;
  for (let i = 0; i < g.cell.length; i++) {
    const start = g.cell[i];
    if (comp[start] < 0) {
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      comp[start] = count;
      while (head < tail) {
        const at = queue[head++] * 4;
        for (let d = 0; d < 4; d++) {
          if (blocked[at + d]) continue;
          const next = STEP[at + d];
          if (comp[next] < 0) {
            comp[next] = count;
            queue[tail++] = next;
          }
        }
      }
      size[count] = tail;
      mask[count] = 0;
      count++;
    }
    mask[comp[start]] |= 1 << g.owner[i];
  }
  return count;
}

const shared = (mask) => (mask & (mask - 1)) !== 0;

function canMove(g, i) {
  const at = g.cell[i] * 4;
  for (let d = 0; d < 4; d++) if (!g.blocked[at + d] && !g.taken[STEP[at + d]]) return true;
  return false;
}

/** Next seat with a useful move, or -1 when the game is over. Needs label(). */
function nextSeat(g, seat) {
  const at = g.order.indexOf(seat);
  for (let k = 1; k <= g.order.length; k++) {
    const who = g.order[(at + k) % g.order.length];
    for (let i = 0; i < g.cell.length; i++) {
      if (g.owner[i] === who && shared(g.mask[g.comp[g.cell[i]]]) && canMove(g, i)) return who;
    }
  }
  return -1;
}

function lead(g, me) {
  let best = -1e9;
  let bestLargest = 0;
  for (const s of g.order) {
    if (s === me) continue;
    if (g.total[s] > best || (g.total[s] === best && g.largest[s] > bestLargest)) {
      best = g.total[s];
      bestLargest = g.largest[s];
    }
  }
  return (g.total[me] - best) + (g.largest[me] - bestLargest) * 0.01;
}

function credit(g, seat, amount) {
  g.total[seat] += amount;
  if (amount > g.largest[seat]) g.largest[seat] = amount;
}

/** Sealed land counts in full; open land goes to whoever can reach it first. */
function evaluate(g, me, count, over) {
  g.total.fill(0);
  g.largest.fill(0);
  let open = false;
  for (let c = 0; c < count; c++) {
    if (shared(g.mask[c])) open = true;
    else credit(g, 31 - Math.clz32(g.mask[c]), g.size[c]);
  }
  if (over || !open) {
    for (let i = 0; i < g.cell.length; i++) if (shared(g.mask[g.comp[g.cell[i]]])) credit(g, g.owner[i], 1);
    const margin = lead(g, me);
    return margin > 0 ? WIN + margin : margin < 0 ? margin - WIN : 0;
  }
  reach(g);
  for (let cell = 0; cell < CELLS; cell++) {
    if (g.comp[cell] < 0 || !shared(g.mask[g.comp[cell]])) continue;
    let best = 99;
    let who = -1;
    for (const s of g.order) {
      const d = g.dist[s * CELLS + cell];
      if (d < best) {
        best = d;
        who = s;
      } else if (d === best) who = -1;
    }
    if (who >= 0) g.total[who] += 1;
  }
  return lead(g, me);
}

function reach(g) {
  const { dist, queue, blocked } = g;
  dist.fill(99);
  for (const s of g.order) {
    const base = s * CELLS;
    let head = 0;
    let tail = 0;
    for (let i = 0; i < g.cell.length; i++) {
      if (g.owner[i] !== s) continue;
      dist[base + g.cell[i]] = 0;
      queue[tail++] = g.cell[i];
    }
    while (head < tail) {
      const cell = queue[head++];
      const d = dist[base + cell] + 1;
      for (let k = 0; k < 4; k++) {
        if (blocked[cell * 4 + k]) continue;
        const next = STEP[cell * 4 + k];
        if (dist[base + next] === 99) {
          dist[base + next] = d;
          queue[tail++] = next;
        }
      }
    }
  }
}

/** Every turn for a seat, without wall breaks: [piece, to, wall direction]. */
function turns(g, seat) {
  const out = [];
  const seen = new Uint8Array(CELLS);
  for (let i = 0; i < g.cell.length; i++) {
    if (g.owner[i] !== seat) continue;
    const from = g.cell[i];
    const ends = [];
    seen.fill(0);
    seen[from] = 1;
    for (let a = 0; a < 4; a++) {
      const mid = STEP[from * 4 + a];
      if (g.blocked[from * 4 + a] || g.taken[mid]) continue;
      if (!seen[mid]) {
        seen[mid] = 1;
        ends.push(mid);
      }
      for (let b = 0; b < 4; b++) {
        if (((a + 2) & 3) === b) continue;
        if (g.variant === 2 && g.square[i] !== (a === b)) continue;
        const end = STEP[mid * 4 + b];
        if (g.blocked[mid * 4 + b] || g.taken[end] || seen[end]) continue;
        seen[end] = 1;
        ends.push(end);
      }
    }
    if (g.variant === 1 && ends.length) ends.push(from);
    for (const to of ends) for (let d = 0; d < 4; d++) if (!g.blocked[to * 4 + d]) out.push([i, to, d]);
  }
  return out;
}

function apply(g, turn) {
  const [i, to, dir, brokenCell, brokenDir] = turn;
  const from = g.cell[i];
  if (brokenCell != null) setWall(g, brokenCell, brokenDir, 0);
  g.taken[from] = 0;
  g.taken[to] = 1;
  g.cell[i] = to;
  setWall(g, to, dir, 1);
  return from;
}

function revert(g, turn, from) {
  const [i, to, dir, brokenCell, brokenDir] = turn;
  setWall(g, to, dir, 0);
  if (brokenCell != null) setWall(g, brokenCell, brokenDir, 1);
  g.taken[to] = 0;
  g.taken[from] = 1;
  g.cell[i] = from;
}

const LATE = Symbol("out of time");

/** Play a turn and score it for `me`, looking `depth` further turns ahead. */
function look(g, turn, seat, me, depth, alpha, beta, clock) {
  const from = apply(g, turn);
  try {
    if ((++clock.nodes & 127) === 0 && clock.now() > clock.end) throw LATE;
    const count = label(g);
    const next = nextSeat(g, seat);
    if (next < 0 || depth === 0) return evaluate(g, me, count, next < 0);
    const max = next === me;
    let replies = turns(g, next);
    if (depth > 1) replies = ranked(g, replies, next, me, max).slice(0, WIDTH);
    let best = max ? -Infinity : Infinity;
    for (const reply of replies) {
      const value = look(g, reply, next, me, depth - 1, alpha, beta, clock);
      if (max) {
        if (value > best) best = value;
        if (best > alpha) alpha = best;
      } else {
        if (value < best) best = value;
        if (best < beta) beta = best;
      }
      if (alpha >= beta) break;
    }
    return best;
  } finally {
    revert(g, turn, from);
  }
}

function ranked(g, list, seat, me, max) {
  const clock = { nodes: 0, now: () => 0, end: 1 };
  const scored = list.map((turn) => [look(g, turn, seat, me, 0, -Infinity, Infinity, clock), turn]);
  scored.sort((a, b) => (max ? b[0] - a[0] : a[0] - b[0]));
  return scored.map(([, turn]) => turn);
}

function movingTurn(state, level, random, budget, now) {
  const g = compact(state);
  const me = state.turn;
  const passable = mayPass(state);
  const list = turns(g, me).map((turn) => ({ turn, cost: 0, broken: "" }));
  if (level > 1 && state.breaks[me] > 0) {
    state.pieces.forEach((piece, i) => {
      if (piece.owner !== me) return;
      for (const { to, broken } of destinations(state, i)) {
        if (!broken) continue;
        for (const slot of wallSides(state, to, broken)) {
          const turn = [i, to, slotDir(to, slot), Number(broken.slice(1)), broken[0] === "h" ? 2 : 1];
          list.push({ turn, cost: BREAK_COST, broken });
        }
      }
    });
  }
  const clock = { nodes: 0, now, end: now() + budget };
  for (const option of list) {
    option.score = look(g, option.turn, me, me, 0, -Infinity, Infinity, { nodes: 0, now: () => 0, end: 1 });
    option.score += (random() - 0.5) * 2 * NOISE[level] - option.cost + random() * 0.01;
  }
  list.sort((a, b) => b.score - a.score);

  if (level === 3) {
    // Look further ahead one turn at a time until the time is spent.
    for (let depth = 1; depth <= 8 && list.length > 1; depth++) {
      const scores = [];
      let alpha = -Infinity;
      try {
        for (const option of list) {
          const value = look(g, option.turn, me, me, depth, alpha + option.cost, Infinity, clock) - option.cost;
          scores.push([value, option]);
          if (value > alpha) alpha = value;
        }
      } catch (err) {
        if (err !== LATE) throw err;
        // An unfinished pass is still useful: its first entries were the best so far.
        if (scores.length) {
          const top = scores.reduce((a, b) => (b[0] > a[0] ? b : a));
          list.splice(list.indexOf(top[1]), 1);
          list.unshift(top[1]);
          list[0].score = top[0];
        }
        break;
      }
      scores.sort((a, b) => b[0] - a[0]);
      scores.forEach(([value, option], i) => {
        option.score = value;
        list[i] = option;
      });
      if (Math.abs(list[0].score) > WIN / 2) break; // decided either way
    }
  }

  const best = list[0];
  if (passable) {
    const count = label(g);
    if (!best || best.score <= evaluate(g, me, count, false)) return { type: "pass" };
  }
  if (!best) return null;
  const [piece, to, dir] = best.turn;
  return { type: "move", piece, to, broken: best.broken, wall: edge(to, dir) };
}

function placingTurn(state, level, random) {
  const g = compact(state);
  const me = state.turn;
  const next = state.queue[1];
  const kinds = Object.keys(state.hand[me]).filter((k) => state.hand[me][k] > 0);
  const piece = kinds[Math.floor(random() * kinds.length)];
  const open = [];
  for (let cell = 0; cell < CELLS; cell++) if (!g.taken[cell]) open.push(cell);
  const put = (owner, cell) => {
    g.owner.push(owner);
    g.cell.push(cell);
  };
  const lift = () => {
    g.owner.pop();
    g.cell.pop();
  };
  const judge = () => {
    // No walls yet, so this is purely who reaches each square first, plus a
    // little for being close to everything.
    reach(g);
    g.total.fill(0);
    let far = 0;
    for (let cell = 0; cell < CELLS; cell++) {
      let best = 99;
      let who = -1;
      for (const s of g.order) {
        const d = g.dist[s * CELLS + cell];
        if (d < best) [best, who] = [d, s];
        else if (d === best) who = -1;
      }
      if (who >= 0) g.total[who] += 1;
      far += g.dist[me * CELLS + cell];
    }
    g.largest.fill(0);
    return lead(g, me) - far * 0.03;
  };
  let best = null;
  for (const cell of open) {
    put(me, cell);
    let score = judge();
    if (level === 3 && next != null && next !== me) {
      for (const reply of open) {
        if (reply === cell) continue;
        put(next, reply);
        score = Math.min(score, judge());
        lift();
      }
    }
    lift();
    score += (random() - 0.5) * 2 * NOISE[level] + random() * 0.01;
    if (!best || score > best.score) best = { cell, score };
  }
  return { type: "place", cell: best.cell, piece };
}

export function chooseTurn(state, level, { random = Math.random, budget = 900, now = () => performance.now() } = {}) {
  if (state.phase === "place") return placingTurn(state, level, random);
  return movingTurn(state, level, random, budget, now);
}

export const _internals = { compact, turns, apply, label, nextSeat };
