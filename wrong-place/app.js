import { el, fill, mountLiveApp } from "../js/liveApp.js";
import { PT, pickLanguage } from "./i18n.mjs";
import { PLACES } from "./places.mjs";
import { PLACES_PT } from "./places.pt.mjs";
import { MAX_PLAYERS, MINUTES, MIN_PLAYERS, createGame, isEmpty, reduce, viewFor } from "./rules.mjs";

const stage = document.getElementById("stage");
// Kept on this device only.
let hidden = false;
let crossed = new Set();
let roundNo = -1;
let shown = null;

// Each player picks their own language; the room only stores place numbers.
const LANG_KEY = "wrong-place.lang";
let lang = "en";
try {
  lang = pickLanguage(localStorage.getItem(LANG_KEY), navigator.languages);
} catch {
  lang = pickLanguage("", navigator.languages);
}
const t = (text, values) => fill((lang === "pt" && PT[text]) || text, values);
const placeText = (i) => (lang === "pt" ? PLACES_PT[i] : PLACES[i]);
// English puts "the" before a place mid-sentence, so it reads better in lower case.
const inSentence = (i) => (lang === "pt" ? PLACES_PT[i].name : PLACES[i].name.toLowerCase());

function setLanguage(next) {
  lang = next;
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    /* private mode */
  }
  translatePage();
  shell?.refresh();
}

/** Text marked data-t in index.html, and labels marked data-t-label. */
function translatePage() {
  document.documentElement.lang = lang === "pt" ? "pt-BR" : "en";
  document.title = t("Wrong Place");
  for (const node of document.querySelectorAll("[data-t]")) {
    node.dataset.t ||= node.textContent.trim().replace(/\s+/g, " ");
    node.textContent = t(node.dataset.t);
  }
  for (const node of document.querySelectorAll("[data-t-label]")) {
    node.setAttribute("aria-label", t(node.dataset.tLabel));
    node.title = t(node.dataset.tLabel);
  }
  document.getElementById("gate-language").replaceChildren(languageChoice());
}

const languageChoice = () => choice(t("Language"), [["en", "English"], ["pt", "Português"]], lang, setLanguage);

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
        el("span", { class: "who" }, p.name, p.id === live.me ? el("small", {}, ` ${t("(you)")}`) : null, away ? el("small", {}, ` ${t("offline")}`) : null),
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
    el("h2", {}, missing <= 0 ? t("Ready when you are") : missing === 1 ? t("Waiting for 1 more") : t("Waiting for {n} more", { n: missing })),
    people(view, live, (p) => [
      view.roundNo ? el("strong", {}, String(p.score)) : null,
      p.id !== live.me ? button(t("Remove"), () => live.act({ type: "kick", id: p.id }), { class: "quiet small", "aria-label": t("Remove {name}", { name: p.name }) }) : null,
    ]),
    el("div", { class: "actions" },
      button(t("Start round"), () => live.act({ type: "start" }), { disabled: missing > 0 }),
      button(t("Invite players"), () => document.getElementById("room-code").click(), { class: "quiet" })
    ),
    el("section", { class: "settings" },
      choice(t("Minutes per round"), MINUTES.map((m) => [m, m ? String(m) : t("Off")]), view.settings.minutes, (minutes) => set({ minutes })),
      choice(t("Give everyone a role"), [[true, t("Yes")], [false, t("No")]], view.settings.roles, (roles) => set({ roles })),
      choice(t("A caught imposter may guess the real place"), [[true, t("Yes")], [false, t("No")]], view.settings.lastGuess, (lastGuess) => set({ lastGuess })),
      languageChoice()
    ),
    el("p", { class: "hint" }, t("Up to {n} players.", { n: MAX_PLAYERS })),
  ];
}

function card(view) {
  if (!view.card) return el("p", { class: "ticket is-hidden" }, t("You’re in from the next round."));
  const place = placeText(view.card.place);
  const toggle = () => {
    hidden = !hidden;
    redraw();
  };
  return el(
    "button",
    { type: "button", class: `ticket${hidden ? " is-hidden" : ""}`, onclick: toggle },
    hidden
      ? el("span", { class: "place" }, t("Tap to see your place"))
      : [
          el("span", { class: "icon", "aria-hidden": "true" }, PLACES[view.card.place].icon),
          el("span", { class: "place" }, place.name),
          view.card.role != null ? el("span", { class: "role" }, place.roles[view.card.role]) : null,
          el("span", { class: "tip" }, t("Tap to hide")),
        ]
  );
}

function placeList(view) {
  return el("section", { class: "places" },
    el("h3", {}, t("All places")),
    el("p", { class: "hint" }, t("Tap to cross one off. Only you see this.")),
    el("div", { class: "place-grid" }, PLACES.map((p, i) =>
      button([el("span", { "aria-hidden": "true" }, p.icon), ` ${placeText(i).name}`], () => {
        if (!crossed.delete(i)) crossed.add(i);
        redraw();
      }, { "aria-pressed": String(crossed.has(i)) })
    ))
  );
}

function play(view, live) {
  const name = (id) => view.players.find((p) => p.id === id)?.name || t("Someone");
  const ready = view.ready.includes(live.me);
  const need = Math.floor(view.ids.length / 2) + 1;
  const count = view.ready.filter((id) => view.ids.includes(id)).length;
  return [
    el("div", { class: "topline" },
      el("p", {}, view.starter === live.me ? t("You ask the first question.") : t("{name} asks the first question.", { name: name(view.starter) })),
      el("span", { id: "clock", class: "clock", "aria-hidden": "true" })
    ),
    card(view),
    view.inRound ? el("p", { class: "warn" }, t("One player has a different place. It could be you.")) : null,
    view.inRound
      ? el("div", { class: "actions" }, button(ready ? t("Not ready yet") : t("Ready to vote"), () => live.act({ type: "ready", value: !ready }), { class: ready ? "quiet" : "" }), el("p", { class: "hint" }, t("{n} of {total} needed", { n: count, total: need })))
      : null,
    people(view, live, (p) => (view.ready.includes(p.id) ? el("span", { class: "tag" }, t("Ready")) : !view.ids.includes(p.id) ? el("span", { class: "tag" }, t("Next round")) : null)),
    placeList(view),
  ];
}

function vote(view, live) {
  const total = view.ids.length;
  const enough = view.voted.length * 2 > total;
  return [
    el("h2", {}, t("Who’s in the wrong place?")),
    el("p", { class: "hint" }, view.inRound ? t("Votes stay secret until everyone has voted. You can change yours.") : t("You’re in from the next round.")),
    el("div", { class: "ballot" }, view.players.filter((p) => view.ids.includes(p.id) && p.id !== live.me).map((p) =>
      button(p.name, () => live.act({ type: "vote", id: p.id }), { "aria-pressed": String(view.myVote === p.id), disabled: !view.inRound })
    )),
    el("div", { class: "actions" },
      el("p", { class: "hint" }, t("{n} of {total} voted", { n: view.voted.length, total })),
      view.inRound && enough ? button(t("Count votes now"), () => live.act({ type: "countVotes" }), { class: "quiet" }) : null
    ),
    card(view),
  ];
}

function guess(view, live) {
  const imposter = view.players.find((p) => p.id === view.imposter);
  if (live.me === view.imposter) {
    return [
      el("h2", {}, t("It was you!")),
      el("p", {}, t("Everyone else was somewhere other than the {place}. Name the real place and you still win.", { place: inSentence(view.wrong) })),
      el("div", { class: "place-grid" }, PLACES.map((p, i) =>
        i === view.wrong ? null : button([el("span", { "aria-hidden": "true" }, p.icon), ` ${placeText(i).name}`], () => live.act({ type: "guess", place: i }), { class: crossed.has(i) ? "is-crossed" : "" })
      )),
    ];
  }
  return [
    el("h2", {}, t("Caught: {name}", { name: imposter.name })),
    el("p", {}, t("They thought this was the {place}. They get one guess at the real place, so don’t say it out loud.", { place: inSentence(view.wrong) })),
    view.inRound ? el("div", { class: "actions" }, button(t("Skip the guess"), () => live.act({ type: "skipGuess" }), { class: "quiet" })) : null,
  ];
}

const REASONS = {
  caught: () => t("The imposter was caught."),
  guessed: () => t("The imposter was caught, but named the real place."),
  wrong: (name, view) => t("The vote went to {name}, who was in the right place.", { name: name(view.accused) }),
  tie: () => t("The vote was tied, so the imposter got away."),
  imposterLeft: () => t("The imposter left, so nobody scores."),
  tooFew: () => t("Too few players were left to finish."),
};

function result(view, live) {
  const known = new Map(view.players.map((p) => [p.id, p.name]));
  const name = (id) => known.get(id) || t("a player who left");
  const { winner, reason } = view.result;
  const mine = live.me === view.imposter;
  const title = !winner ? t("Round over") : winner === "group" ? (mine ? t("You were caught") : view.inRound ? t("You got them") : t("Imposter caught")) : mine ? t("You got away with it") : t("The imposter wins");
  const ticket = (index, caption, wrong) => el("div", { class: `ticket small${wrong ? " is-wrong" : ""}` },
    el("span", { class: "tip" }, caption),
    el("span", { class: "icon", "aria-hidden": "true" }, PLACES[index].icon),
    el("span", { class: "place" }, placeText(index).name));
  const players = [...view.players].sort((a, b) => b.score - a.score);
  return [
    el("h2", {}, title),
    el("p", {}, REASONS[reason](name, view), view.guess != null && reason === "caught" ? ` ${t("Their guess was the {place}.", { place: inSentence(view.guess) })}` : ""),
    el("div", { class: "pair" },
      ticket(view.place, t("Everyone else")),
      ticket(view.wrong, mine ? t("You") : known.get(view.imposter) || t("The imposter"), true)),
    el("div", { class: "actions" },
      button(t("Next round"), () => live.act({ type: "start" }), { disabled: view.players.length < MIN_PLAYERS }),
      button(t("Lobby and settings"), () => live.act({ type: "lobby" }), { class: "quiet" })),
    el("h3", {}, t("Scores")),
    people({ ...view, players }, live, (p) => [
      view.votes[p.id] ? el("span", { class: "tag" }, t("voted {name}", { name: name(view.votes[p.id]) })) : null,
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
      el("h2", {}, t("You’re not in this room")),
      el("p", {}, t("Another player removed you.")),
      el("div", { class: "actions" }, button(t("Join again"), () => live.act({ type: "join", name: document.getElementById("nickname").value })))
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

let shell = null;
translatePage();
shell = mountLiveApp({
  t,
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
