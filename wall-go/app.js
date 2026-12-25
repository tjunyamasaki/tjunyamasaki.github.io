import { el, mountLiveApp } from "../js/liveApp.js";
import { SEATS, createBoard, token } from "./board.js";
import { LEVELS, chooseTurn } from "./bot.mjs";
import {
  CELLS, TIMERS, VARIANTS, createGame, destinations, isEmpty, mayPass, reduce, scores, wallSides,
} from "./rules.mjs";

const $ = (id) => document.getElementById(id);
const draw = createBoard($("board"));
const wanted = Number(new URLSearchParams(location.search).get("v")) === 2 ? 2 : 1;
const isActive = (state) => state.phase === "place" || state.phase === "play";
const isPerson = (p) => !p.bot && !p.gone;

// The half-made turn, kept on this device until the wall is chosen.
let pick = {};
let pickedAt = -1;
let kind = "round";
let shown = null;
let botTurn = -1; // moveNo of the bot turn this tab is already handling

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const plural = (n) => `${n} ${n === 1 ? "square" : "squares"}`;

/** Work out a bot's turn off the main thread, so the page stays responsive. */
let worker = null;
let workerJobs = 0;
function think(state, level) {
  return new Promise((resolve) => {
    const here = () => resolve(chooseTurn(state, level));
    try {
      worker ??= new Worker(new URL("./bot-worker.js", import.meta.url), { type: "module" });
    } catch {
      here();
      return;
    }
    const id = ++workerJobs;
    const done = (event) => {
      if (event.type === "message" && event.data.id !== id) return;
      worker?.removeEventListener("message", done);
      worker?.removeEventListener("error", done);
      if (event.type === "message") resolve(event.data.turn);
      else {
        worker = null;
        here();
      }
    };
    worker.addEventListener("message", done);
    worker.addEventListener("error", done);
    worker.postMessage({ id, state, level });
  });
}

const isBotTurn = (state) => isActive(state) && Boolean(state.players[state.turn].bot);

/**
 * There is no server, so an open tab plays for the bots: the first player who
 * is online, with the others stepping in if that tab goes quiet.
 */
async function driveBots(state, live) {
  if (!isBotTurn(state) || botTurn === state.moveNo) return;
  const { moveNo } = state;
  botTurn = moveNo;
  const current = () => shown?.state.moveNo === moveNo && botTurn === moveNo;
  const drivers = state.players.filter((p) => isPerson(p) && (!live.online.size || live.online.has(p.id)));
  const rank = drivers.findIndex((p) => p.id === live.me);
  await wait((rank < 0 ? drivers.length : rank) * 4000);
  if (!current()) return;
  const [turn] = await Promise.all([think(state, state.players[state.turn].bot), wait(800)]);
  if (!current()) return;
  try {
    await live.send({ type: "bot", moveNo, turn });
  } catch (err) {
    console.warn("bot turn", err);
    if (!current()) return;
    await wait(1500);
    if (current()) botTurn = -1; // the next tick tries again
  }
}

function redraw() {
  if (shown) render(shown.state, shown.live);
}
function setPick(next) {
  pick = next;
  redraw();
}

function choose(list) {
  const options = pick.options.filter((d) => d.to === list);
  if (options.length === 1) setPick({ ...pick, to: options[0].to, broken: options[0].broken });
  else setPick({ ...pick, via: list });
}

async function commit(action) {
  if (pick.sending) return;
  pick = { ...pick, sending: true };
  const ok = await shown.live.act(action);
  if (!ok) setPick({});
}

function boardView(state, seat) {
  const myTurn = seat >= 0 && state.turn === seat;
  const choosing = myTurn && state.phase === "play" && !pick.sending;
  const movable = new Set();
  if (choosing) state.pieces.forEach((p, i) => p.owner === seat && destinations(state, i).length && movable.add(i));
  const dests = new Map();
  if (choosing && pick.piece != null && pick.to == null) {
    for (const d of pick.options) if (pick.via == null || d.to === pick.via) dests.set(d.to, Boolean(d.broken));
  }
  return {
    placing: myTurn && state.phase === "place" && !pick.sending,
    movable,
    selected: pick.piece ?? -1,
    dests,
    target: pick.to ?? null,
    broken: pick.broken || "",
    sides: pick.to != null && !pick.sending ? wallSides(state, pick.to, pick.broken) : [],
    breakChoices: pick.via != null && pick.to == null ? pick.options.filter((d) => d.to === pick.via).map((d) => d.broken) : [],
    onCell: (cell) => commit({ type: "place", cell, piece: kind }),
    onPiece(i) {
      const stay = pick.piece === i && pick.options.some((d) => d.to === state.pieces[i].cell);
      if (stay) choose(state.pieces[i].cell);
      else if (pick.piece === i) setPick({});
      else setPick({ piece: i, options: destinations(state, i) });
    },
    onDest: choose,
    onBreak: (slot) => setPick({ ...pick, to: pick.via, broken: slot }),
    onSide: (wall) => commit({ type: "move", piece: pick.piece, to: pick.to, broken: pick.broken, wall }),
  };
}

// ---- Words ----

/** On a shared device with several people, nobody is "you". */
const passing = (state, live) => live.mode === "local" && state.players.filter(isPerson).length > 1;

function statusText(state, seat, live) {
  const shared = passing(state, live);
  const name = (i) => (i === seat && !shared ? "You" : state.players[i].name);
  if (state.phase === "lobby") {
    const missing = VARIANTS[state.variant].min - state.players.length;
    if (missing > 0) return ["Set up the game", live.mode === "local" ? "Add a player or a bot to start." : "Invite a friend or add a bot to start."];
    return ["Set up the game", seat < 0 ? "The players are getting ready." : "Ready when you are."];
  }
  if (state.phase === "done") {
    const { winners, reason, scores: table } = state.result;
    const title = winners.length > 1 ? "Shared win" : `${name(winners[0])} ${name(winners[0]) === "You" ? "win" : "wins"}`;
    if (reason === "left") return [title, "Everyone else left."];
    if (winners.length > 1) return [title, `${winners.map(name).join(" and ")} tied on both counts.`];
    const top = table[winners[0]];
    const tied = table.filter((s) => s.total === top.total).length > 1;
    return [title, tied ? `Tied on ${top.total}, won with the largest area (${top.largest}).` : `${plural(top.total)} sealed off.`];
  }
  const skipped = (state.skipped || []).filter((i) => !state.players[i].gone).map((i) => name(i).replace("You", "you"));
  const note = skipped.length ? `Skipped, no useful move: ${skipped.join(", ")}.` : "";
  const player = state.players[state.turn];
  if (state.turn !== seat) {
    return [`${player.name}’s turn`, note || (player.bot ? "Thinking…" : state.phase === "place" ? "Placing a piece." : seat < 0 ? "You’re watching." : "")];
  }
  const title = shared ? `${player.name}’s turn` : "Your turn";
  if (pick.sending) return [title, ""];
  if (state.phase === "place") return [title, "Tap a square to place a piece."];
  if (pick.piece == null) return [title, note || "Tap one of your pieces."];
  if (pick.to != null) return [title, "Tap a side to build your wall."];
  if (pick.via != null) return [title, "Tap the wall you want to break."];
  const canStay = pick.options.some((d) => d.to === state.pieces[pick.piece].cell);
  const breaks = pick.options.some((d) => d.broken);
  return [title, `Tap a square${canStay ? ", or the piece again to stay" : ""}.${breaks ? " Red uses your wall break." : ""}`];
}

// ---- Side panel ----

const button = (text, onclick, props = {}) => el("button", { type: "button", class: "secondary slim", onclick, ...props }, text);

function options(legend, list, current, onpick, disabled = false) {
  return el("fieldset", { class: "options" }, el("legend", {}, legend),
    el("div", {}, list.map(([value, text]) =>
      el("button", { type: "button", "aria-pressed": String(value === current), disabled, onclick: () => onpick(value) }, text))));
}

function closeIcon() {
  const box = document.createElement("template");
  box.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-close" /></svg>';
  return box.content.firstChild;
}

function lobbySeat(state, live, p, i, seat) {
  const local = live.mode === "local";
  const people = state.players.filter(isPerson).length;
  const away = !local && !p.bot && live.online.size && !live.online.has(p.id);
  const removable = seat >= 0 && (local ? p.bot || people > 1 : i !== seat);
  return el("li", { class: `player${away ? " is-away" : ""}` },
    token(p.color),
    local && !p.bot
      ? el("input", { type: "text", class: "who", value: p.name, maxlength: 18, "aria-label": `Name of player ${i + 1}`, oninput: (event) => live.act({ type: "join", as: p.id, name: event.target.value }) })
      : el("span", { class: "who" }, p.name, i === seat && !local ? el("small", {}, " you") : null, away ? el("small", {}, " offline") : null),
    removable ? el("button", { type: "button", class: "icon-button", "aria-label": `Remove ${p.name}`, onclick: () => live.act({ type: "kick", id: p.id }) }, closeIcon()) : null);
}

function renderPlayers(state, seat, live) {
  const list = $("players");
  const seats = `${state.phase} ${state.variant} ${state.players.map((p) => p.id)}`;
  if (state.phase === "lobby") {
    // Leave a name box alone while someone is typing in it.
    if (list.dataset.seats === seats && list.contains(document.activeElement)) return;
    list.dataset.seats = seats;
    const open = Math.max(0, VARIANTS[state.variant].max - state.players.length);
    $("players").replaceChildren(
      ...state.players.map((p, i) => lobbySeat(state, live, p, i, seat)),
      ...Array.from({ length: open }, () => el("li", { class: "player seat-open" }, el("span", { class: "hole" }), "Open seat")));
    return;
  }
  list.dataset.seats = seats;
  const table = state.phase === "done" ? state.result.scores : scores(state);
  const order = state.phase === "done" ? [...state.order].sort((a, b) => table[b].total - table[a].total || table[b].largest - table[a].largest) : state.order;
  const shared = passing(state, live);
  $("players").replaceChildren(...order.map((i) => {
    const p = state.players[i];
    const turn = isActive(state) && state.turn === i;
    const away = p.gone ? "left" : live.mode !== "local" && !p.bot && live.online.size && !live.online.has(p.id) ? "offline" : "";
    const notes = [i === seat && !shared ? "you" : "", away, state.breaks[i] && isActive(state) ? "1 wall break" : ""].filter(Boolean).join(", ");
    return el("li", { class: `player${turn ? " is-turn" : ""}${away ? " is-away" : ""}` },
      token(p.color),
      el("span", { class: "who" }, p.name, notes ? el("small", {}, ` ${notes}`) : null),
      el("strong", { title: "Squares sealed off" }, String(table[i].total)));
  }));
}

/** How the 49 squares are shared out so far. */
function renderLand(state) {
  if (state.phase === "lobby") return;
  const table = state.phase === "done" ? state.result.scores : scores(state);
  const bar = $("land");
  bar.classList.toggle("hidden", !table.some((s) => s.total));
  if (bar.children.length !== state.order.length) bar.replaceChildren(...state.order.map(() => el("i")));
  state.order.forEach((seat, i) => {
    bar.children[i].style.setProperty("--part", `${(table[seat].total / CELLS) * 100}%`);
    bar.children[i].style.setProperty("--seat", SEATS[state.players[seat].color].face);
  });
}

function lobbyPanel(state, seat, live) {
  const { min, max } = VARIANTS[state.variant];
  const local = live.mode === "local";
  const locked = seat < 0;
  const full = state.players.length >= max;
  const addPerson = () => {
    const n = [1, 2, 3, 4].find((i) => !state.players.some((p) => p.id === `local-${i}`));
    live.act({ type: "join", as: `local-${n}`, name: `Player ${n}` });
  };
  const list = [
    locked ? null : el("fieldset", { class: "options adds" }, el("legend", {}, local ? "Add a player or bot" : "Add a bot"),
      el("div", {},
        local ? el("button", { type: "button", disabled: full, onclick: addPerson }, "Player") : null,
        Object.entries(LEVELS).map(([level, text]) =>
          el("button", { type: "button", disabled: full, "aria-label": `Add ${text} bot`, onclick: () => live.act({ type: "addBot", level: Number(level) }) }, text)))),
    options("Version", [[1, "Wall Go"], [2, "Wall Go II"]], state.variant, (variant) => live.act({ type: "settings", variant }), locked),
    options("Time per turn", TIMERS.map((t) => [t, t ? `${t}s` : "Off"]), state.timer, (timer) => live.act({ type: "settings", timer }), locked),
  ];
  if (locked) {
    list.push(full
      ? el("p", { class: "hint" }, "All seats are taken. You can watch.")
      : button("Take a seat", () => live.act({ type: "join", name: $("nickname").value }), { class: "primary slim" }));
    return list;
  }
  if (state.players.length > max) list.push(el("p", { class: "hint" }, `Wall Go II is for up to ${max} players.`));
  if (live.mode === "direct" && state.players[0]?.id === live.me) list.push(el("p", { class: "hint" }, "You’re hosting. Keep this page open while you play."));
  if (!local) list.push(button("Invite", () => shell.invite()));
  list.push(button("Start game", () => live.act({ type: "start" }), { class: "primary slim", disabled: state.players.length < min || state.players.length > max }));
  return list;
}

function renderPanel(state, seat, live) {
  let list = [];
  if (state.phase === "lobby") list = lobbyPanel(state, seat, live);
  else if (state.phase === "done") {
    if (seat >= 0) {
      const enough = state.players.filter((p) => !p.gone).length >= 2;
      list = [
        button("Play again", () => live.act({ type: "start" }), { class: "primary slim", disabled: !enough }),
        button("Change setup", () => live.act({ type: "lobby" })),
      ];
    }
  } else if (seat >= 0 && state.turn === seat && !pick.sending) {
    const hand = state.hand[seat];
    if (state.phase === "place" && hand.round && hand.square) {
      list.push(options("Piece to place", [["round", "Round"], ["square", "Square"]], kind, (value) => { kind = value; redraw(); }));
    }
    if (pick.piece == null && mayPass(state)) {
      list.push(el("p", { class: "hint" }, "You can only move by breaking a wall."), button("Skip this turn", () => live.act({ type: "pass" })));
    }
  }
  $("panel").replaceChildren(...list.filter(Boolean));
}

function renderClock(state, live) {
  const clock = $("clock");
  if (!clock) return;
  const running = state.deadline && isActive(state);
  const left = running ? Math.max(0, Math.ceil((state.deadline - live.now()) / 1000)) : 0;
  clock.textContent = running ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "";
  clock.classList.toggle("is-low", Boolean(running) && left <= 10);
}

function render(state, live) {
  shown = { state, live };
  if (state.moveNo !== pickedAt) {
    pick = {};
    pickedAt = state.moveNo;
  }
  const seat = state.players.findIndex((p) => p.id === live.me && !p.gone);
  if (state.phase === "place" && seat >= 0 && !state.hand[seat][kind]) {
    kind = state.hand[seat].round ? "round" : "square";
  }
  const title = VARIANTS[state.variant].name;
  const mine = isActive(state) && state.turn === seat;
  $("title").textContent = title;
  document.title = mine && live.mode !== "local" ? `Your turn – ${title}` : title;
  $("room-code").classList.toggle("hidden", live.mode === "local");
  $("btn-leave").setAttribute("aria-label", live.mode === "local" ? "Back to menu" : "Leave");
  $("view-table").dataset.phase = state.phase;
  $("view-table").classList.toggle("my-turn", mine);
  const [heading, hint] = statusText(state, seat, live);
  $("status").replaceChildren(
    el("h2", {}, heading),
    el("span", { id: "clock", class: "clock", "aria-hidden": "true" }),
    el("p", {}, hint || "\u00a0"),
    ...(pick.piece != null && !pick.sending ? [button("Undo", () => setPick({}), { class: "secondary undo" })] : []));
  renderClock(state, live);
  renderPlayers(state, seat, live);
  renderLand(state);
  renderPanel(state, seat, live);
  draw(state, boardView(state, seat));
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && pick.piece != null && !pick.sending) setPick({});
});

// ---- Start screen ----

/** Bots play each other behind the menu. */
function startDemo() {
  const paint = createBoard($("demo"));
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const ctx = () => ({ now: 0, random: Math.random });
  let state = null;
  const turn = () => {
    const move = chooseTurn(state, 2, { budget: 0 });
    state = reduce(state, { type: "bot", moveNo: state.moveNo, turn: move }, ctx());
  };
  function deal() {
    state = createGame({ variant: wanted, timer: 0 });
    state = reduce(state, { type: "join", by: "demo", name: "Demo" }, ctx());
    for (const level of [2, 2]) state = reduce(state, { type: "addBot", by: "demo", level }, ctx());
    state.players.forEach((p) => (p.bot = 2));
    state = reduce(state, { type: "start", by: "demo" }, ctx());
    for (let i = 0; i < 18 && state.phase !== "done"; i++) turn();
  }
  let rest = 0;
  deal();
  paint(state);
  setInterval(() => {
    if (document.hidden || still.matches || $("view-gate").classList.contains("hidden")) return;
    if (state.phase !== "done") turn();
    else if (++rest > 3) {
      rest = 0;
      deal();
    } else return;
    paint(state);
  }, 1500);
}
startDemo();

function showPanel(name) {
  $("view-gate").dataset.panel = name;
  $("gate-status").textContent = "";
}

function refreshContinue() {
  const saved = shell?.savedLocal();
  const going = Boolean(saved && isActive(saved));
  $("btn-continue").classList.toggle("hidden", !going);
  $("btn-local").classList.toggle("primary", !going);
  $("btn-local").classList.toggle("secondary", going);
  $("btn-local").querySelector("b").textContent = going ? "New game on this device" : "Play on this device";
  if (going) $("continue-note").textContent = `${VARIANTS[saved.variant].name}: ${saved.players.map((p) => p.name).join(", ")}`;
}

function newLocalGame() {
  const ctx = { now: Date.now(), random: Math.random };
  const name = $("nickname").value.trim() || "Player 1";
  let state = createGame({ variant: wanted, timer: 0 });
  state = reduce(state, { type: "join", by: "local-1", name }, ctx);
  state = reduce(state, { type: "addBot", by: "local-1", level: 2 }, ctx);
  shell.playLocal(state);
}

$("btn-local").addEventListener("click", newLocalGame);
$("btn-continue").addEventListener("click", () => shell.playLocal(shell.savedLocal()));
$("btn-online").addEventListener("click", () => {
  showPanel("online");
  $("nickname").focus();
});
$("btn-back").addEventListener("click", () => {
  $("view-gate").classList.remove("invited");
  $("online-title").textContent = "Play online";
  showPanel("home");
});

// ---- Rules and confirmations ----

const LESSONS = (() => {
  const players = [{ color: 0 }, { color: 1 }];
  const base = { phase: "play", variant: 1, players, turn: 0, breaks: [0, 0] };
  const piece = (owner, cell) => ({ owner, cell, type: "round" });
  const pieces = [piece(0, 24), piece(1, 12), piece(1, 36)];
  const moving = { ...base, pieces, walls: { h10: 1, v30: 0 } };
  return [
    [moving, { selected: 0, dests: new Map(destinations(moving, 0).map((d) => [d.to, false])) }],
    [{ ...moving, last: { from: 24, to: 26, wall: "v26" }, pieces: [piece(0, 26), pieces[1], pieces[2]], walls: { ...moving.walls, v26: 0 } }, {}],
    [{ ...base, phase: "done", pieces: [piece(0, 23), piece(0, 36), piece(1, 19), piece(1, 47)], walls: Object.fromEntries([3, 10, 17, 24, 31, 38, 45].map((c, i) => [`v${c}`, i % 2])) }, {}],
  ];
})();
let taught = false;
document.addEventListener("click", (event) => {
  if (event.target.closest("[data-open-rules]")) {
    if (!taught) {
      taught = true;
      for (const svg of document.querySelectorAll("[data-lesson]")) createBoard(svg)(...LESSONS[svg.dataset.lesson]);
    }
    $("rules").showModal();
  }
  if (event.target.closest("[data-close]") || event.target === $("rules")) $("rules").close();
});

function confirmLeave(state, live) {
  const seated = state.players.some((p) => p.id === live.me && !p.gone);
  const hosting = live.mode === "direct" && state.players.find(isPerson)?.id === live.me;
  if (live.mode === "local" || !seated || (!isActive(state) && !hosting)) return true;
  $("confirm-title").textContent = hosting ? "Close the room?" : "Leave the game?";
  $("confirm-text").textContent = hosting
    ? "The game runs on your device, so it ends for everyone."
    : "Your pieces come off the board and you can’t take your seat back. To pause instead, just close the page.";
  $("confirm").returnValue = "stay";
  $("confirm").showModal();
  return new Promise((resolve) => {
    $("confirm").addEventListener("close", () => resolve($("confirm").returnValue === "leave"), { once: true });
  });
}

let shell = null;
shell = mountLiveApp({
  app: "wall-go",
  reduce,
  isEmpty,
  createGame: () => createGame({ variant: wanted }),
  createMode: () => document.querySelector('[name="connection"]:checked').value,
  /** On one shared device, whoever's turn it is holds it. */
  localPlayer(state) {
    const current = isActive(state) && state.players[state.turn];
    return (current && !current.bot ? current : state.players.find(isPerson))?.id;
  },
  /** Coming back to a saved game shouldn't cost someone their turn. */
  resume: (state, now) => (state.deadline ? { ...state, deadline: now + state.timer * 1000 } : state),
  render,
  confirmLeave,
  tick(state, live) {
    renderClock(state, live);
    driveBots(state, live);
  },
  deadline: (state) => (isActive(state) ? state.deadline : 0),
  isMyTurn: (state, me) => state.players[state.turn]?.id === me,
  onClose(message) {
    shown = null;
    pick = {};
    pickedAt = -1;
    botTurn = -1;
    document.title = "Wall Go";
    if ($("rules").open) $("rules").close();
    if ($("confirm").open) $("confirm").close();
    if (!message) showPanel("home");
    refreshContinue();
  },
});
refreshContinue();
if (shell.linked) {
  showPanel("online");
  $("view-gate").classList.add("invited");
  $("online-title").textContent = "Join the game";
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((err) => console.warn("offline support", err));
}
