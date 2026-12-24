// Page shell shared by the games that run on js/liveRoom.js: nickname, create,
// join, invite link, rejoin after a refresh, presence and turn timeouts.
import { isFirebaseConfigured } from "./config.js";
import { createSessionStore } from "./sessionStore.js";
import { createLiveRoom, normalizeCode } from "./liveRoom.js";

const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "style") node.style.cssText = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false));
  return node;
}

/** Fill {name} slots in a message. */
export function fill(text, values = {}) {
  return text.replace(/\{(\w+)\}/g, (slot, key) => values[key] ?? slot);
}

/**
 * game: { app, reduce, isEmpty, createGame(), render(state, live), onClose(), t? }
 * `live` passed to render: { me, online, act, now }. `t(english, values)` may
 * translate the messages shown here, including errors thrown by the rules.
 * Returns { refresh } to redraw after a language change.
 */
export function mountLiveApp(game) {
  const t = game.t || fill;
  const store = createSessionStore(game.app);
  const tabRoomKey = `${game.app}.room`;
  let room = null;
  let state = null;
  let online = new Set();
  let connected = true;
  let me = "";
  let code = "";
  let busy = false;
  let timedOut = 0;
  let toastTimer = 0;

  const live = {
    get me() {
      return me;
    },
    get online() {
      return online;
    },
    now: () => (room ? room.now() : Date.now()),
    act,
    /** Like act, but silent, unlocked, and rejecting on failure. For automatic turns. */
    send: (action) => (room ? room.act(action) : Promise.reject(new Error("No room."))),
    toast,
  };

  function toast(text, error = false) {
    clearTimeout(toastTimer);
    const box = $("toast");
    box.textContent = text;
    box.classList.toggle("is-error", error);
    box.classList.toggle("hidden", !text);
    if (text) toastTimer = setTimeout(() => toast(""), 3200);
  }

  function gateStatus(text, error = false) {
    $("gate-status").textContent = text;
    $("gate-status").classList.toggle("is-error", error);
  }

  function readable(err) {
    const text = String(err?.message || err);
    if (/permission[_ ]denied/i.test(text)) {
      return t("Firebase refused this room. The database rules need to allow it.");
    }
    return t(text);
  }

  async function act(action) {
    if (!room || busy) return false;
    busy = true;
    try {
      await room.act(action);
      return true;
    } catch (err) {
      toast(readable(err), true);
      return false;
    } finally {
      busy = false;
    }
  }

  function draw() {
    if (!room || !state) return;
    $("offline").classList.toggle("hidden", connected);
    game.render(state, live);
  }

  function makeRoom() {
    state = null;
    online = new Set();
    // Ignore late events from a room this tab has already left.
    const current = (run) => (value) => made === room && run(value);
    const made = createLiveRoom({
      app: game.app,
      reduce: game.reduce,
      onState: current((next) => {
        state = next;
        draw();
      }),
      onPresence: current((ids) => {
        online = ids;
        draw();
      }),
      onOnline: current((value) => {
        connected = value;
        draw();
      }),
      onGone: current((err) => {
        closeRoom(err ? readable(err) : t("This room has closed."));
      }),
    });
    return made;
  }

  function showRoom() {
    const name = nickname();
    store.saveNickname(name);
    store.saveGuestSession({ roomCode: code, name, playerId: me });
    try {
      sessionStorage.setItem(tabRoomKey, code);
    } catch {
      /* private mode */
    }
    const url = new URL(location.href);
    url.searchParams.set("room", code);
    history.replaceState(null, "", url);
    $("room-code").textContent = code;
    $("view-gate").classList.add("hidden");
    $("view-table").classList.remove("hidden");
    gateStatus("");
    draw();
  }

  function closeRoom(message = "") {
    room?.close();
    room = null;
    state = null;
    online = new Set();
    code = "";
    try {
      sessionStorage.removeItem(tabRoomKey);
    } catch {
      /* private mode */
    }
    const url = new URL(location.href);
    url.searchParams.delete("room");
    history.replaceState(null, "", url);
    $("view-table").classList.add("hidden");
    $("view-gate").classList.remove("hidden");
    gateStatus(message, Boolean(message));
    refreshRejoin();
    game.onClose?.();
  }

  function nickname() {
    return $("nickname").value.trim().slice(0, 18) || t("Player");
  }

  async function gated(work) {
    if (busy) return;
    busy = true;
    for (const id of ["btn-create", "btn-join", "btn-rejoin"]) $(id).disabled = true;
    try {
      await work();
    } catch (err) {
      console.error(err);
      room?.close();
      room = null;
      state = null;
      gateStatus(readable(err), true);
    } finally {
      busy = false;
      for (const id of ["btn-create", "btn-join", "btn-rejoin"]) $(id).disabled = false;
    }
  }

  const create = () =>
    gated(async () => {
      gateStatus(t("Creating room…"));
      me = store.getOrCreatePlayerId();
      room = makeRoom();
      const first = game.reduce(
        game.createGame(),
        { type: "join", by: me, name: nickname() },
        { now: Date.now(), random: Math.random }
      );
      code = await room.create(first, me);
      showRoom();
    });

  const join = (rawCode, { sameTab = false } = {}) =>
    gated(async () => {
      gateStatus(t("Joining…"));
      me = store.getOrCreatePlayerId();
      room = makeRoom();
      const found = await room.peek(rawCode);
      const saved = store.loadGuestSession();
      // Reopened the browser: take the old seat back unless another tab holds it.
      if (!sameTab && saved?.roomCode === found.code && !found.online.has(saved.playerId)) {
        me = saved.playerId;
        try {
          sessionStorage.setItem(`${game.app}.playerId.v1`, me);
        } catch {
          /* private mode */
        }
      }
      code = found.code;
      room.open(code, me);
      await room.act({ type: "join", name: nickname() });
      showRoom();
    });

  function refreshRejoin() {
    const saved = store.loadGuestSession();
    $("rejoin-row").classList.toggle("hidden", !saved);
    if (saved) $("btn-rejoin").textContent = t("Rejoin room {code}", { code: saved.roomCode });
  }

  async function invite() {
    const url = new URL(location.href);
    url.search = `?room=${code}`;
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: document.title, url: url.href });
      } else {
        await navigator.clipboard.writeText(url.href);
        toast(t("Invite link copied"));
      }
    } catch (err) {
      if (err?.name !== "AbortError") toast(t("Room code: {code}", { code }));
    }
  }

  async function leave() {
    const leaving = room;
    if (!leaving) return;
    store.clearGuestSession();
    room = null;
    closeRoom();
    await leaving.leave(game.isEmpty);
  }

  // Any open tab can end an expired turn; the reducer ignores repeats. The
  // small wait keeps everyone from asking in the same instant.
  setInterval(() => {
    if (!room || !state) return;
    game.tick?.(state, live);
    const deadline = game.deadline(state);
    if (!deadline || deadline === timedOut) return;
    if (live.now() > deadline + 150 + (game.isMyTurn?.(state, me) ? 0 : Math.random() * 1200)) {
      timedOut = deadline;
      room.act({ type: "timeout" }).catch((err) => {
        timedOut = 0;
        console.warn("timeout", err);
      });
    }
  }, 250);

  $("btn-create").addEventListener("click", create);
  $("join-form").addEventListener("submit", (event) => {
    event.preventDefault();
    join($("join-code").value);
  });
  $("btn-rejoin").addEventListener("click", () => join(store.loadGuestSession()?.roomCode));
  $("btn-leave").addEventListener("click", leave);
  $("room-code").addEventListener("click", invite);
  $("btn-invite")?.addEventListener("click", invite);

  $("nickname").value = store.loadNickname();
  refreshRejoin();

  if (!isFirebaseConfigured()) {
    $("config-error").classList.remove("hidden");
    $("config-error").textContent = t("Firebase is not configured, so rooms can't be created here.");
    for (const id of ["btn-create", "btn-join", "btn-rejoin"]) $(id).disabled = true;
    return { refresh };
  }

  const linked = normalizeCode(new URLSearchParams(location.search).get("room"));
  let tabRoom = "";
  try {
    tabRoom = sessionStorage.getItem(tabRoomKey) || "";
  } catch {
    /* private mode */
  }
  if (linked) $("join-code").value = linked;
  if (tabRoom && (!linked || linked === tabRoom)) join(tabRoom, { sameTab: true });
  else if (linked) $("nickname").focus();
  return { refresh };

  function refresh() {
    gateStatus("");
    refreshRejoin();
    draw();
  }
}
