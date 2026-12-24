import { el, mountLiveApp } from "../js/liveApp.js";
import { createBoard } from "./board.js";
import { LEVELS, chooseTurn } from "./bot.mjs";
import {
  TIMERS, VARIANTS, createGame, destinations, isEmpty, mayPass, reduce, scores, wallSides,
} from "./rules.mjs";

const COLORS = ["#e5484d", "#2f6fed", "#1f9d61", "#8a4fd8"];
const $ = (id) => document.getElementById(id);
const draw = createBoard($("board"));
const wanted = Number(new URLSearchParams(location.search).get("v")) === 2 ? 2 : 1;

// The half-made turn, kept on this device until the wall is chosen.
let pick = {};
let pickedAt = -1;
let kind = "round";
let shown = null;
let botTurn = -1; // moveNo of the bot turn this tab is already handling

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

const isBotTurn = (state) =>
  (state.phase === "place" || state.phase === "play") && Boolean(state.players[state.turn].bot);

/**
 * There is no server, so an open tab plays for the bots: the first player who
 * is online, with the others stepping in if that tab goes quiet.
 */
async function driveBots(state, live) {
  if (!isBotTurn(state) || botTurn === state.moveNo) return;
  const { moveNo } = state;
  botTurn = moveNo;
  const current = () => shown?.state.moveNo === moveNo && botTurn === moveNo;
  const drivers = state.players.filter((p) => !p.bot && !p.gone && (!live.online.size || live.online.has(p.id)));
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

const plural = (n) => `${n} ${n === 1 ? "square" : "squares"}`;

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
    colors: state.players.map((p) => COLORS[p.color]),
    names: state.players.map((p) => [...p.name][0].toUpperCase()),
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

function statusText(state, seat) {
  const name = (i) => (i === seat ? "You" : state.players[i].name);
  if (state.phase === "lobby") {
    const { min, name: title } = VARIANTS[state.variant];
    const missing = min - state.players.length;
    return [title, missing > 0 ? `Waiting for ${missing} more ${missing === 1 ? "player" : "players"}` : "Ready to start"];
  }
  if (state.phase === "done") {
    const { winners, reason } = state.result;
    const title = winners.length > 1 ? "Shared win" : `${name(winners[0])} ${winners[0] === seat ? "win" : "wins"}`;
    if (reason === "left") return [title, "Everyone else left."];
    if (winners.length > 1) return [title, `${winners.map(name).join(" and ")} tied on both counts.`];
    const top = state.result.scores[winners[0]];
    const tied = state.result.scores.filter((s) => s.total === top.total).length > 1;
    return [title, tied ? `Tied on ${top.total}, won with the largest area (${top.largest}).` : `${plural(top.total)} of territory.`];
  }
  const skipped = (state.skipped || []).filter((i) => !state.players[i].gone).map((i) => (i === seat ? "you" : state.players[i].name));
  const note = skipped.length ? `Skipped, no useful move: ${skipped.join(", ")}.` : "";
  if (state.turn !== seat) {
    const who = state.players[state.turn].name;
    return [`${who}’s turn`, note || (state.players[state.turn].bot ? "Thinking…" : "") || (state.phase === "place" ? "Placing a piece." : seat < 0 ? "You’re watching." : "")];
  }
  if (state.phase === "place") return ["Your turn", "Tap a square to place a piece."];
  if (pick.sending) return ["Your turn", ""];
  if (pick.piece == null) return ["Your turn", note || "Tap one of your pieces."];
  if (pick.to != null) return ["Your turn", "Tap a side to build your wall."];
  if (pick.via != null) return ["Your turn", "Tap the wall you want to break."];
  const canStay = pick.options.some((d) => d.to === state.pieces[pick.piece].cell);
  const breaks = pick.options.some((d) => d.broken);
  return ["Your turn", `Tap where to move${canStay ? ", or tap the piece again to stay" : ""}.${breaks ? " Red uses your wall break." : ""}`];
}

function renderPlayers(state, seat, live) {
  const table = state.phase === "done" ? state.result.scores : state.phase === "play" ? scores(state) : null;
  const order = state.order || state.players.map((_, i) => i);
  $("players").replaceChildren(
    ...order.filter((i) => state.players[i]).map((i) => {
      const p = state.players[i];
      const turn = state.turn === i && (state.phase === "place" || state.phase === "play");
      const away = p.gone ? "left" : !p.bot && live.online.size && !live.online.has(p.id) ? "offline" : "";
      return el(
        "li",
        { class: `player${turn ? " is-turn" : ""}${away ? " is-away" : ""}`, style: `--seat:${COLORS[p.color]}` },
        el("span", { class: "dot", "aria-hidden": "true" }),
        el("span", { class: "who" }, p.name, i === seat ? el("small", {}, " (you)") : null, away ? el("small", {}, ` ${away}`) : null),
        state.breaks?.[i] && state.phase !== "done" ? el("span", { class: "tag" }, "1 break") : null,
        table ? el("strong", { title: "Squares sealed off so far" }, String(table[i].total)) : null,
        state.phase === "lobby" && seat >= 0 && i !== seat
          ? el("button", { type: "button", class: "quiet remove", "aria-label": `Remove ${p.name}`, onclick: () => live.act({ type: "kick", id: p.id }) }, "Remove")
          : null
      );
    })
  );
}

function segmented(legend, options, current, onpick, disabled) {
  return el(
    "fieldset",
    { class: "segmented" },
    el("legend", {}, legend),
    el("div", {}, options.map(([value, text]) =>
      el("button", { type: "button", "aria-pressed": String(value === current), disabled, onclick: () => onpick(value) }, text)
    ))
  );
}

function renderPanel(state, seat, live) {
  const panel = [];
  if (state.phase === "lobby") {
    const { min, max } = VARIANTS[state.variant];
    const locked = seat < 0;
    panel.push(
      segmented("Version", [[1, "Wall Go"], [2, "Wall Go II"]], state.variant, (variant) => live.act({ type: "settings", variant }), locked),
      segmented("Time per turn", TIMERS.map((t) => [t, t ? `${t}s` : "Off"]), state.timer, (timer) => live.act({ type: "settings", timer }), locked)
    );
    if (locked) {
      const open = state.players.length < max;
      panel.push(open
        ? el("button", { type: "button", onclick: () => live.act({ type: "join", name: $("nickname").value }) }, "Take a seat")
        : el("p", { class: "hint" }, "All seats are taken. You can watch."));
    } else {
      panel.push(
        el(
          "fieldset",
          { class: "add-bot" },
          el("legend", {}, "Add a bot"),
          el("div", {}, Object.entries(LEVELS).map(([level, text]) =>
            el("button", { type: "button", class: "quiet", disabled: state.players.length >= max, onclick: () => live.act({ type: "addBot", level: Number(level) }) }, text)
          ))
        ),
        el("button", { type: "button", disabled: state.players.length < min || state.players.length > max, onclick: () => live.act({ type: "start" }) }, "Start game"),
        el("button", { type: "button", class: "quiet", onclick: () => $("room-code").click() }, "Invite players"),
        state.players.length > max ? el("p", { class: "hint" }, `Wall Go II is for up to ${max} players.`) : null
      );
    }
  } else if (state.phase === "done") {
    if (seat >= 0) {
      const enough = state.players.filter((p) => !p.gone).length >= 2;
      panel.push(
        el("button", { type: "button", disabled: !enough, onclick: () => live.act({ type: "start" }) }, "Play again"),
        el("button", { type: "button", class: "quiet", onclick: () => live.act({ type: "lobby" }) }, "Back to lobby")
      );
    }
  } else if (seat >= 0 && state.turn === seat) {
    const hand = state.hand[seat];
    if (state.phase === "place" && hand.round && hand.square) {
      panel.push(segmented("Piece to place", [["round", "Round"], ["square", "Square"]], kind, (value) => { kind = value; redraw(); }));
    }
    if (pick.piece != null && !pick.sending) {
      panel.push(el("button", { type: "button", class: "quiet", onclick: () => setPick({}) }, "Undo"));
    } else if (mayPass(state)) {
      panel.push(
        el("p", { class: "hint" }, "You can only move by breaking a wall."),
        el("button", { type: "button", class: "quiet", onclick: () => live.act({ type: "pass" }) }, "Skip this turn")
      );
    }
  }
  $("panel").replaceChildren(...panel.filter(Boolean));
}

function renderClock(state, live) {
  const clock = $("clock");
  if (!clock) return;
  const running = state.deadline && (state.phase === "place" || state.phase === "play");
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
  $("title").textContent = VARIANTS[state.variant].name;
  document.title = VARIANTS[state.variant].name;
  const active = state.phase === "place" || state.phase === "play";
  $("view-table").dataset.phase = state.phase;
  $("view-table").classList.toggle("my-turn", active && state.turn === seat);
  const [title, hint] = statusText(state, seat);
  const tint = active ? COLORS[state.players[state.turn].color] : "";
  $("status").replaceChildren(
    el("h2", { style: tint ? `--seat:${tint}` : "", class: tint ? "is-turn" : "" }, title),
    el("span", { id: "clock", class: "clock", "aria-hidden": "true" }),
    el("p", {}, hint || "\u00a0")
  );
  renderClock(state, live);
  renderPlayers(state, seat, live);
  renderPanel(state, seat, live);
  draw(state, boardView(state, seat));
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && pick.piece != null && !pick.sending) setPick({});
});

mountLiveApp({
  app: "wall-go",
  reduce,
  isEmpty,
  createGame: () => createGame({ variant: wanted }),
  render,
  tick(state, live) {
    renderClock(state, live);
    driveBots(state, live);
  },
  deadline: (state) => (state.phase === "place" || state.phase === "play" ? state.deadline : 0),
  isMyTurn: (state, me) => state.players[state.turn]?.id === me,
  onClose() {
    shown = null;
    pick = {};
    pickedAt = -1;
    botTurn = -1;
    document.title = "Wall Go";
  },
});
