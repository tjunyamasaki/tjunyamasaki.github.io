// Page shell for games built on a pure reducer: nickname, create, join, invite
// link, rejoin after a refresh, presence and turn timeouts. The same game can run
// in an online room (liveRoom.js), a direct WebRTC room (rtcRoom.js) or on this
// device alone (localRoom.js). Anything that needs the network is loaded only
// when used, so local games work without a connection.
import { createLocalRoom, loadLocal } from "./localRoom.js";
import { createSessionStore } from "./sessionStore.js";

const LOCAL = "local"; // marks a local game where a room code would be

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
 * game: { app, reduce, isEmpty, createGame(), render(state, live), deadline(state),
 *         onClose(), t?, tick?, isMyTurn?, createMode?, localPlayer?, resume?, confirmLeave? }
 * `live` passed to render: { me, mode, online, act, send, now }.
 * `t(english, values)` may translate the messages shown here, including rule errors.
 * createMode() returns "online" or "direct"; localPlayer(state) enables local games.
 */
export function mountLiveApp(game) {
  const t = game.t || fill;
  const store = createSessionStore(game.app);
  const tabRoomKey = `${game.app}.room`;
  const configured = import("./config.js").then((m) => m.isFirebaseConfigured()).catch(() => false);
  let room = null;
  let mode = "";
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
      return mode === LOCAL && state ? game.localPlayer(state) : me;
    },
    get mode() {
      return mode;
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

  function tabRoom(value) {
    try {
      if (value === undefined) return sessionStorage.getItem(tabRoomKey) || "";
      if (value) sessionStorage.setItem(tabRoomKey, value);
      else sessionStorage.removeItem(tabRoomKey);
    } catch {
      /* private mode */
    }
    return "";
  }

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
    if (/dynamically imported|importing a module|loading.*module/i.test(text)) {
      return t("You're offline. Connect to the internet, then reload the page.");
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

  function makeRoom(kind, factory) {
    mode = kind;
    state = null;
    online = new Set();
    connected = true;
    // Ignore late events from a room this tab has already left.
    const current = (run) => (value) => made === room && run(value);
    const made = factory({
      app: game.app,
      reduce: game.reduce,
      actor: game.localPlayer,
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

  function setUrl(value) {
    const url = new URL(location.href);
    if (value) url.searchParams.set("room", value);
    else url.searchParams.delete("room");
    history.replaceState(null, "", url);
  }

  function showRoom() {
    if (mode !== LOCAL) {
      const name = nickname();
      store.saveNickname(name);
      store.saveGuestSession({ roomCode: code, name, playerId: me });
    }
    setUrl(code); // a local game has no code, which also clears an unused invite
    tabRoom(mode === LOCAL ? LOCAL : code);
    $("room-code").textContent = code;
    $("view-gate").classList.add("hidden");
    $("view-table").classList.remove("hidden");
    window.scrollTo(0, 0);
    gateStatus("");
    draw();
  }

  function closeRoom(message = "") {
    room?.close();
    room = null;
    state = null;
    mode = "";
    online = new Set();
    code = "";
    tabRoom("");
    setUrl("");
    $("view-table").classList.add("hidden");
    $("view-gate").classList.remove("hidden");
    gateStatus(message, Boolean(message));
    refreshRejoin();
    game.onClose?.(message);
  }

  function nickname() {
    return $("nickname").value.trim().slice(0, 18) || t("Player");
  }

  async function gated(work) {
    if (busy) return;
    busy = true;
    for (const id of ["btn-create", "btn-join", "btn-rejoin"]) $(id).disabled = true;
    try {
      if (navigator.onLine === false) throw new Error("You're offline. Connect to the internet, then reload the page.");
      if (!(await configured)) throw new Error("Firebase is not configured, so rooms can't be created here.");
      await work();
    } catch (err) {
      console.error(err);
      room?.close();
      room = null;
      state = null;
      mode = "";
      tabRoom("");
      gateStatus(readable(err), true);
    } finally {
      busy = false;
      for (const id of ["btn-create", "btn-join", "btn-rejoin"]) $(id).disabled = false;
    }
  }

  const firstState = (id, name) =>
    game.reduce(game.createGame(), { type: "join", by: id, name }, { now: Date.now(), random: Math.random });

  const create = () =>
    gated(async () => {
      gateStatus(t("Creating room…"));
      const kind = game.createMode?.() || "online";
      const factory =
        kind === "direct"
          ? (await import("./rtcRoom.js")).createRtcRoom
          : (await import("./liveRoom.js")).createLiveRoom;
      me = store.getOrCreatePlayerId();
      room = makeRoom(kind, factory);
      code = await room.create(firstState(me, nickname()), me);
      showRoom();
    });

  function keepSeat(id) {
    me = id;
    try {
      sessionStorage.setItem(`${game.app}.playerId.v1`, id);
    } catch {
      /* private mode */
    }
  }

  const join = (rawCode, { sameTab = false } = {}) =>
    gated(async () => {
      gateStatus(t("Joining…"));
      const { createLiveRoom } = await import("./liveRoom.js");
      const wanted = normalizeCode(rawCode);
      const rtc = game.createMode && (await import("./rtcRoom.js"));
      const hosted = rtc && (await rtc.takeHosting(game.app, wanted));
      if (hosted) {
        if (game.resume) hosted.state = game.resume(hosted.state, Date.now());
        room = makeRoom("direct", rtc.createRtcRoom);
        keepSeat(hosted.me);
        code = hosted.code;
        await room.resume(hosted);
        showRoom();
        return;
      }
      me = store.getOrCreatePlayerId();
      room = makeRoom("online", createLiveRoom);
      const found = await room.peek(wanted);
      const saved = store.loadGuestSession();
      // Reopened the browser: take the old seat back unless another tab holds it.
      const mine = !sameTab && saved?.roomCode === found.code ? saved.playerId : "";
      if (found.direct) {
        room.close();
        if (!rtc) throw new Error("That code belongs to a different game.");
        room = makeRoom("direct", rtc.createRtcRoom);
        if (mine && (await rtc.holdSeat(game.app, found.code, mine))) keepSeat(mine);
        else await rtc.holdSeat(game.app, found.code, me);
      } else if (mine && !found.online.has(mine)) keepSeat(mine);
      code = found.code;
      await room.open(code, me, nickname());
      await room.act({ type: "join", name: nickname() });
      showRoom();
    });

  /** Play on this device. Pass a saved state to continue it, or a new one to begin. */
  function playLocal(next) {
    if (busy || !next) return;
    room = makeRoom(LOCAL, createLocalRoom);
    room.open(game.resume ? game.resume(next, Date.now()) : next);
    showRoom();
  }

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
    if (game.confirmLeave && !(await game.confirmLeave(state, live))) return;
    if (leaving !== room) return;
    if (mode !== LOCAL) store.clearGuestSession();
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
    if (live.now() > deadline + 150 + (game.isMyTurn?.(state, live.me) ? 0 : Math.random() * 1200)) {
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

  $("nickname").value = store.loadNickname();
  refreshRejoin();

  const linked = normalizeCode(new URLSearchParams(location.search).get("room"));
  if (linked) $("join-code").value = linked;

  configured.then((ok) => {
    if (ok || game.localPlayer) return;
    $("config-error").classList.remove("hidden");
    $("config-error").textContent = t("Firebase is not configured, so rooms can't be created here.");
    for (const id of ["btn-create", "btn-join", "btn-rejoin"]) $(id).disabled = true;
  });

  const last = tabRoom();
  if (last === LOCAL && game.localPlayer && !linked) queueMicrotask(() => playLocal(loadLocal(game.app)));
  else if (last && last !== LOCAL && (!linked || linked === last)) join(last, { sameTab: true });
  else if (linked) $("nickname").focus();

  return {
    invite,
    playLocal,
    linked,
    savedLocal: () => loadLocal(game.app),
    refresh() {
      gateStatus("");
      refreshRejoin();
      draw();
    },
  };
}

function normalizeCode(value) {
  return String(value || "").trim().toUpperCase();
}
