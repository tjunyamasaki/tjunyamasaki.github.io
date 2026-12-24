import { el, mountLiveApp } from "../js/liveApp.js";
import { PLACES } from "./places.mjs";
import { MAX_PLAYERS, MINUTES, MIN_PLAYERS, createGame, isEmpty, reduce, viewFor } from "./rules.mjs";

const stage = document.getElementById("stage");
// Kept on this device only.
let hidden = false;
let crossed = new Set();
let roundNo = -1;
let shown = null;

const redraw = () => shown && render(shown.state, shown.live);
const button = (text, onclick, props = {}) => el("button", { type: "button", onclick, ...props }, text);

function people(view, live, extra = () => null) {
  return el(
    "ul",
    { class: "people" },
    view.players.map((p) => {
      const away = live.online.size && !live.online.has(p.id);
      return el(
        "li",
        { class: away ? "is-away" : "" },
        el("span", { class: "who" }, p.name, p.id === live.me ? el("small", {}, " (you)") : null, away ? el("small", {}, " offline") : null),
        extra(p)
      );
    })
  );
}

function choice(legend, options, current, onpick) {
  return el(
    "fieldset",
    { class: "choice" },
    el("legend", {}, legend),
    el("div", {}, options.map(([value, text]) => button(text, () => onpick(value), { "aria-pressed": String(value === current) })))
  );
}

function lobby(view, live) {
  const set = (change) => live.act({ type: "settings", ...change });
  const missing = MIN_PLAYERS - view.players.length;
  return [
    el("h2", {}, missing > 0 ? `Waiting for ${missing} more` : "Ready when you are"),
    people(view, live, (p) => [
      view.roundNo ? el("strong", {}, String(p.score)) : null,
      p.id !== live.me ? button("Remove", () => live.act({ type: "kick", id: p.id }), { class: "quiet small", "aria-label": `Remove ${p.name}` }) : null,
    ]),
    el("div", { class: "actions" },
      button("Start round", () => live.act({ type: "start" }), { disabled: missing > 0 }),
      button("Invite players", () => document.getElementById("room-code").click(), { class: "quiet" })
    ),
    el("section", { class: "settings" },
      choice("Minutes per round", MINUTES.map((m) => [m, m ? String(m) : "Off"]), view.settings.minutes, (minutes) => set({ minutes })),
      choice("Give everyone a role", [[true, "Yes"], [false, "No"]], view.settings.roles, (roles) => set({ roles })),
      choice("A caught imposter may guess the real place", [[true, "Yes"], [false, "No"]], view.settings.lastGuess, (lastGuess) => set({ lastGuess }))
    ),
    el("p", { class: "hint" }, `Up to ${MAX_PLAYERS} players.`),
  ];
}

function card(view) {
  if (!view.card) return el("p", { class: "ticket is-hidden" }, "You’re in from the next round.");
  const place = PLACES[view.card.place];
  const toggle = () => {
    hidden = !hidden;
    redraw();
  };
  return el(
    "button",
    { type: "button", class: `ticket${hidden ? " is-hidden" : ""}`, onclick: toggle },
    hidden
      ? el("span", { class: "place" }, "Tap to see your place")
      : [
          el("span", { class: "icon", "aria-hidden": "true" }, place.icon),
          el("span", { class: "place" }, place.name),
          view.card.role ? el("span", { class: "role" }, view.card.role) : null,
          el("span", { class: "tip" }, "Tap to hide"),
        ]
  );
}

function placeList(view) {
  return el("section", { class: "places" },
    el("h3", {}, "All places"),
    el("p", { class: "hint" }, "Tap to cross one off. Only you see this."),
    el("div", { class: "place-grid" }, PLACES.map((p, i) =>
      button([el("span", { "aria-hidden": "true" }, p.icon), ` ${p.name}`], () => {
        if (!crossed.delete(i)) crossed.add(i);
        redraw();
      }, { "aria-pressed": String(crossed.has(i)) })
    ))
  );
}

function play(view, live) {
  const name = (id) => view.players.find((p) => p.id === id)?.name || "Someone";
  const ready = view.ready.includes(live.me);
  const need = Math.floor(view.ids.length / 2) + 1;
  const count = view.ready.filter((id) => view.ids.includes(id)).length;
  return [
    el("div", { class: "topline" },
      el("p", {}, view.starter === live.me ? "You ask the first question." : `${name(view.starter)} asks the first question.`),
      el("span", { id: "clock", class: "clock", "aria-hidden": "true" })
    ),
    card(view),
    view.inRound ? el("p", { class: "warn" }, "One player has a different place. It could be you.") : null,
    view.inRound
      ? el("div", { class: "actions" }, button(ready ? "Not ready yet" : "Ready to vote", () => live.act({ type: "ready", value: !ready }), { class: ready ? "quiet" : "" }), el("p", { class: "hint" }, `${count} of ${need} needed`))
      : null,
    people(view, live, (p) => (view.ready.includes(p.id) ? el("span", { class: "tag" }, "Ready") : !view.ids.includes(p.id) ? el("span", { class: "tag" }, "Next round") : null)),
    placeList(view),
  ];
}

function vote(view, live) {
  const total = view.ids.length;
  const enough = view.voted.length * 2 > total;
  return [
    el("h2", {}, "Who’s in the wrong place?"),
    el("p", { class: "hint" }, view.inRound ? "Votes stay secret until everyone has voted. You can change yours." : "You’re in from the next round."),
    el("div", { class: "ballot" }, view.players.filter((p) => view.ids.includes(p.id) && p.id !== live.me).map((p) =>
      button(p.name, () => live.act({ type: "vote", id: p.id }), { "aria-pressed": String(view.myVote === p.id), disabled: !view.inRound })
    )),
    el("div", { class: "actions" },
      el("p", { class: "hint" }, `${view.voted.length} of ${total} voted`),
      view.inRound && enough ? button("Count votes now", () => live.act({ type: "countVotes" }), { class: "quiet" }) : null
    ),
    card(view),
  ];
}

function guess(view, live) {
  const imposter = view.players.find((p) => p.id === view.imposter);
  if (live.me === view.imposter) {
    return [
      el("h2", {}, "It was you!"),
      el("p", {}, `Everyone else was somewhere other than the ${PLACES[view.wrong].name.toLowerCase()}. Name the real place and you still win.`),
      el("div", { class: "place-grid" }, PLACES.map((p, i) =>
        i === view.wrong ? null : button([el("span", { "aria-hidden": "true" }, p.icon), ` ${p.name}`], () => live.act({ type: "guess", place: i }), { class: crossed.has(i) ? "is-crossed" : "" })
      )),
    ];
  }
  return [
    el("h2", {}, `Caught: ${imposter.name}`),
    el("p", {}, `They thought this was the ${PLACES[view.wrong].name.toLowerCase()}. They get one guess at the real place, so don’t say it out loud.`),
    view.inRound ? el("div", { class: "actions" }, button("Skip the guess", () => live.act({ type: "skipGuess" }), { class: "quiet" })) : null,
  ];
}

const REASONS = {
  caught: () => "The imposter was caught.",
  guessed: () => "The imposter was caught, but named the real place.",
  wrong: (name, view) => `The vote went to ${name(view.accused)}, who was in the right place.`,
  tie: () => "The vote was tied, so the imposter got away.",
  imposterLeft: () => "The imposter left, so nobody scores.",
  tooFew: () => "Too few players were left to finish.",
};

function result(view, live) {
  const known = new Map(view.players.map((p) => [p.id, p.name]));
  const name = (id) => known.get(id) || "a player who left";
  const { winner, reason } = view.result;
  const mine = live.me === view.imposter;
  const title = !winner ? "Round over" : winner === "group" ? (mine ? "You were caught" : view.inRound ? "You got them" : "Imposter caught") : mine ? "You got away with it" : "The imposter wins";
  const ticket = (index, caption, wrong) => el("div", { class: `ticket small${wrong ? " is-wrong" : ""}` },
    el("span", { class: "tip" }, caption),
    el("span", { class: "icon", "aria-hidden": "true" }, PLACES[index].icon),
    el("span", { class: "place" }, PLACES[index].name));
  const players = [...view.players].sort((a, b) => b.score - a.score);
  return [
    el("h2", {}, title),
    el("p", {}, REASONS[reason](name, view), view.guess != null && reason === "caught" ? ` Their guess was the ${PLACES[view.guess].name.toLowerCase()}.` : ""),
    el("div", { class: "pair" },
      ticket(view.place, "Everyone else"),
      ticket(view.wrong, mine ? "You" : known.get(view.imposter) || "The imposter", true)),
    el("div", { class: "actions" },
      button("Next round", () => live.act({ type: "start" }), { disabled: view.players.length < MIN_PLAYERS }),
      button("Lobby and settings", () => live.act({ type: "lobby" }), { class: "quiet" })),
    el("h3", {}, "Scores"),
    people({ ...view, players }, live, (p) => [
      view.votes[p.id] ? el("span", { class: "tag" }, `voted ${name(view.votes[p.id])}`) : null,
      el("strong", {}, String(p.score)),
    ]),
  ];
}

function renderClock(state, live) {
  const clock = document.getElementById("clock");
  if (!clock) return;
  const deadline = state.round?.deadline;
  const left = deadline ? Math.max(0, Math.ceil((deadline - live.now()) / 1000)) : 0;
  clock.textContent = deadline ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "";
  clock.classList.toggle("is-low", Boolean(deadline) && left <= 30);
}

function render(state, live) {
  shown = { state, live };
  const view = viewFor(state, live.me);
  if (view.roundNo !== roundNo) {
    roundNo = view.roundNo;
    hidden = false;
    crossed = new Set();
  }
  if (!view.players.some((p) => p.id === live.me)) {
    stage.replaceChildren(
      el("h2", {}, "You’re not in this room"),
      el("p", {}, "Another player removed you."),
      el("div", { class: "actions" }, button("Join again", () => live.act({ type: "join", name: document.getElementById("nickname").value })))
    );
    return;
  }
  // Rebuilding the page would drop keyboard focus, so put it back.
  const buttons = () => [...stage.querySelectorAll("button")];
  const focused = stage.dataset.phase === view.phase ? buttons().indexOf(document.activeElement) : -1;
  stage.dataset.phase = view.phase;
  const screen = { lobby, play, vote, guess, result }[view.phase];
  stage.replaceChildren(...screen(view, live).filter(Boolean));
  if (focused >= 0) buttons()[focused]?.focus({ preventScroll: true });
  renderClock(state, live);
}

mountLiveApp({
  app: "wrong-place",
  reduce,
  isEmpty,
  createGame,
  render,
  tick: renderClock,
  deadline: (state) => (state.phase === "play" ? state.round.deadline : 0),
  onClose() {
    shown = null;
    roundNo = -1;
  },
});
