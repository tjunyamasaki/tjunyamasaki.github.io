// Direct rooms: the game runs in the host's browser and travels over WebRTC.
// Firebase only introduces the browsers to each other (js/signaling.js).
// Same interface as js/liveRoom.js.
import {
  get,
  runTransaction,
  set,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import {
  ICE_CONFIG,
  createIceBuffer,
  deleteGuest,
  deleteRoom,
  initFirebase,
  listenAnswer,
  listenIce,
  listenNewGuests,
  listenOffer,
  listenRejected,
  pushIce,
  randomId,
  randomRoomCode,
  registerGuest,
  rejectGuest,
  roomRef,
  writeAnswer,
  writeOffer,
} from "./signaling.js";

const CHANNEL = "direct-room-1";
const CONNECT_MS = 15000;
const RETRY_MS = 2000;
const PING_MS = 4000;
const SILENT_MS = 16000; // WebRTC often recovers from a short drop by itself
const MAX_PEERS = 16;
const MAX_MESSAGE = 8000;
const MAX_PER_SECOND = 40;

const hostKey = (app) => `${app}.hosting.v1`;
const quiet = (promise) => promise.catch(() => {});

const held = new Set();

/** Hold a name for as long as this tab is open. Resolves to false if another tab has it. */
export function holdTab(name) {
  if (!navigator.locks || held.has(name)) return Promise.resolve(true);
  return new Promise((resolve) => {
    navigator.locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (lock) held.add(name);
        resolve(Boolean(lock));
        return lock ? new Promise(() => {}) : undefined;
      })
      .catch(() => resolve(true));
  });
}

/** This browser's saved copy of a room it hosts, unless another tab is hosting it now. */
export async function takeHosting(app, code) {
  try {
    const saved = JSON.parse(localStorage.getItem(hostKey(app)));
    if (saved?.code !== code || !saved.state) return null;
    return (await holdTab(`${app}.host.${code}`)) ? saved : null;
  } catch {
    return null;
  }
}

export const holdSeat = (app, code, id) => holdTab(`${app}.seat.${code}.${id}`);

/** A secret that proves a returning guest is the same browser; only the host sees it. */
function browserToken(app) {
  const key = `${app}.token.v1`;
  try {
    const token = localStorage.getItem(key) || randomId();
    localStorage.setItem(key, token);
    return token;
  } catch {
    return randomId();
  }
}

export function createRtcRoom({ app, reduce, onState, onPresence, onOnline, onGone }) {
  initFirebase();
  const hostTag = (id) => `${app}-direct:${id}`;
  let code = "";
  let me = "";
  let hosting = false;
  let closed = false;
  const parse = (data) => {
    if (typeof data !== "string") return null;
    try {
      const msg = JSON.parse(data);
      return msg && typeof msg === "object" ? msg : null;
    } catch {
      return null;
    }
  };
  const send = (channel, msg) => {
    try {
      if (channel?.readyState === "open") channel.send(JSON.stringify(msg));
    } catch {
      /* the connection watcher deals with it */
    }
  };

  // ---- Host ----
  let state = null;
  let tokens = {};
  let stopGuests = () => {};
  let hostTimer = 0;
  const peers = new Map(); // signaling id -> { pc, channel, player, stops, heard }

  const connected = () => [me, ...[...peers.values()].filter((p) => p.player).map((p) => p.player)];

  function saveHosting() {
    try {
      localStorage.setItem(hostKey(app), JSON.stringify({ code, me, state, tokens }));
    } catch {
      /* private mode: a refresh ends the room */
    }
  }

  const stateMessage = () => ({ t: "state", state, now: Date.now() });

  function toAll(msg) {
    for (const peer of peers.values()) if (peer.player) send(peer.channel, msg);
  }

  function presence() {
    const ids = connected();
    onPresence?.(new Set(ids));
    toAll({ t: "online", ids });
  }

  function apply(action, by) {
    const next = reduce(state, { ...action, by }, { now: Date.now(), random: Math.random });
    if (next !== state) {
      state = next;
      saveHosting();
      toAll(stateMessage());
      onState(state);
    }
    return state;
  }

  function dropPeer(id) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    clearTimeout(peer.timer);
    peer.stops.forEach((stop) => stop());
    peer.pc.onconnectionstatechange = null;
    if (peer.channel) peer.channel.onclose = null;
    peer.pc.close();
    quiet(deleteGuest(code, id));
    if (peer.player && !closed) presence();
  }

  function fromGuest(id, peer, data) {
    if (data.length > MAX_MESSAGE) return;
    const now = Date.now();
    if (now - peer.windowStart > 1000) {
      peer.windowStart = now;
      peer.count = 0;
    }
    if (++peer.count > MAX_PER_SECOND) return;
    const msg = parse(data);
    if (!msg) return;
    peer.heard = now;
    if (msg.t === "hello" && !peer.player) {
      const { player, token } = msg;
      const known = typeof player === "string" && Object.hasOwn(tokens, player) ? tokens[player] : "";
      const valid = typeof player === "string" && /^[\w-]{8,64}$/.test(player) && typeof token === "string" && token.length < 100;
      // Player ids are visible to the whole room, so an id alone never gives access to a seat.
      if (!valid || player === me || (known && known !== token)) {
        send(peer.channel, { t: "gone", error: "That seat belongs to another player." });
        setTimeout(() => dropPeer(id), 300);
        return;
      }
      tokens[player] = token;
      for (const [otherId, other] of peers) if (otherId !== id && other.player === player) dropPeer(otherId);
      peer.player = player;
      clearTimeout(peer.timer);
      send(peer.channel, { t: "welcome" });
      send(peer.channel, stateMessage());
      presence();
      return;
    }
    if (!peer.player) return;
    if (msg.t === "ping") send(peer.channel, { t: "pong" });
    if (msg.t === "act" && msg.action && typeof msg.action === "object") {
      let error = "";
      try {
        apply(msg.action, peer.player);
      } catch (err) {
        error = String(err.message || err);
      }
      send(peer.channel, { t: "done", n: msg.n, error });
    }
  }

  async function attach(id, info) {
    if (closed || peers.has(id) || info.offer || info.rejected) return;
    if (peers.size >= MAX_PEERS) {
      await rejectGuest(code, id, "This room is full.");
      return;
    }
    const pc = new RTCPeerConnection(ICE_CONFIG);
    const ice = createIceBuffer(pc);
    const channel = pc.createDataChannel(CHANNEL);
    const peer = { pc, channel, player: "", stops: [], heard: Date.now(), windowStart: 0, count: 0 };
    peers.set(id, peer);
    peer.timer = setTimeout(() => dropPeer(id), CONNECT_MS);
    pc.onicecandidate = (event) => event.candidate && quiet(pushIce(code, id, true, event.candidate));
    pc.onconnectionstatechange = () => ["failed", "closed"].includes(pc.connectionState) && dropPeer(id);
    channel.onclose = () => dropPeer(id);
    channel.onmessage = (event) => typeof event.data === "string" && fromGuest(id, peer, event.data);
    peer.stops.push(
      listenAnswer(code, id, async (answer) => {
        try {
          if (pc.currentRemoteDescription) return;
          await pc.setRemoteDescription(answer);
          await ice.markRemoteSet();
        } catch {
          dropPeer(id);
        }
      }),
      listenIce(code, id, false, (candidate) => quiet(ice.add(candidate)))
    );
    await pc.setLocalDescription(await pc.createOffer());
    if (peers.has(id)) await writeOffer(code, id, pc.localDescription);
  }

  function serve() {
    hosting = true;
    holdSeat(app, code, me); // a second tab of this browser gets a seat of its own
    tokens[me] ||= randomId();
    saveHosting();
    stopGuests = listenNewGuests(code, (id, info) => {
      attach(id, info).catch((err) => {
        console.warn("direct room", err);
        dropPeer(id);
      });
    });
    hostTimer = setInterval(() => {
      for (const [id, peer] of peers) if (peer.player && Date.now() - peer.heard > SILENT_MS) dropPeer(id);
    }, PING_MS);
    onOnline?.(true);
    onState(state);
    presence();
  }

  const record = () => ({ hostId: hostTag(me), createdAt: Date.now(), app });

  async function create(initialState, id) {
    me = id;
    state = initialState;
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = randomRoomCode();
      const result = await runTransaction(
        roomRef(candidate),
        (current) => (current === null ? record() : undefined),
        { applyLocally: false }
      );
      if (!result.committed) continue;
      code = candidate;
      await holdTab(`${app}.host.${code}`);
      serve();
      return code;
    }
    throw new Error("Could not find a free room code. Try again.");
  }

  /** Carry on hosting after a refresh. Guests already asking to come back are kept. */
  async function resume(saved) {
    code = saved.code;
    me = saved.me;
    state = saved.state;
    tokens = saved.tokens || {};
    const snap = await get(roomRef(code));
    if (snap.exists() && snap.val().hostId !== hostTag(me)) {
      localStorage.removeItem(hostKey(app));
      throw new Error("This room has closed.");
    }
    if (!snap.exists()) await set(roomRef(code), record());
    for (const [id, guest] of Object.entries(snap.val()?.guests || {})) {
      // These were talking to the page before the refresh, so they must start over.
      if (guest.offer) quiet(rejectGuest(code, id, "The host is back. Reconnecting…"));
    }
    serve();
  }

  // ---- Guest ----
  let link = null; // { pc, channel, id, stops }
  let offset = 0;
  let calls = 0;
  let guestTimer = 0;
  let heard = 0;
  let retrying = false;
  const waiting = new Map();

  function dropLink() {
    const old = link;
    link = null;
    if (!old) return;
    old.stops.forEach((stop) => stop());
    old.pc.onconnectionstatechange = null;
    if (old.channel) old.channel.onclose = null;
    old.pc.close();
    quiet(deleteGuest(code, old.id));
    for (const { reject } of waiting.values()) reject(new Error("The connection dropped. Try that again."));
    waiting.clear();
  }

  function connect(name) {
    dropLink();
    return new Promise((resolve, reject) => {
      const id = randomId();
      const pc = new RTCPeerConnection(ICE_CONFIG);
      const ice = createIceBuffer(pc);
      const mine = { pc, channel: null, id, stops: [] };
      link = mine;
      let welcomed = false;
      let answered = false;
      const timer = setTimeout(
        () => lost(new Error("Couldn't connect to the host. Ask them to keep the game open, or use an online room.")),
        CONNECT_MS
      );
      function lost(err) {
        clearTimeout(timer);
        if (link !== mine) return;
        dropLink();
        if (welcomed) reconnect(name);
        else reject(err || new Error("The connection dropped. Try that again."));
      }
      pc.onicecandidate = (event) => event.candidate && quiet(pushIce(code, id, false, event.candidate));
      pc.onconnectionstatechange = () => ["failed", "closed"].includes(pc.connectionState) && lost();
      pc.ondatachannel = ({ channel }) => {
        if (channel.label !== CHANNEL) {
          lost(new Error("The host has a different version. Refresh the page."));
          return;
        }
        mine.channel = channel;
        channel.onopen = () => send(channel, { t: "hello", player: me, token: browserToken(app) });
        channel.onclose = () => lost();
        channel.onmessage = (event) => {
          const msg = parse(event.data);
          if (!msg || closed) return;
          heard = Date.now();
          if (msg.t === "welcome") {
            welcomed = true;
            clearTimeout(timer);
            mine.stops.forEach((stop) => stop()); // introductions are over
            mine.stops = [];
            onOnline?.(true);
            resolve();
          } else if (msg.t === "gone") {
            if (welcomed) finish(new Error(msg.error));
            else lost(new Error(msg.error));
          } else if (msg.t === "state") {
            offset = msg.now - Date.now();
            state = msg.state;
            onState(state);
          } else if (msg.t === "online") onPresence?.(new Set(msg.ids));
          else if (msg.t === "done") {
            const call = waiting.get(msg.n);
            waiting.delete(msg.n);
            if (msg.error) call?.reject(new Error(msg.error));
            else call?.resolve(state);
          }
        };
      };
      mine.stops.push(
        listenOffer(code, id, async (offer) => {
          if (answered) return;
          answered = true;
          try {
            await pc.setRemoteDescription(offer);
            await ice.markRemoteSet();
            await pc.setLocalDescription(await pc.createAnswer());
            await writeAnswer(code, id, pc.localDescription);
          } catch (err) {
            lost(err);
          }
        }),
        listenIce(code, id, true, (candidate) => quiet(ice.add(candidate))),
        listenRejected(code, id, (reason) => lost(new Error(String(reason))))
      );
      registerGuest(code, id, name, me).catch(lost);
    });
  }

  function finish(err) {
    if (closed) return;
    close();
    onGone?.(err);
  }

  /** Keep trying until the host is back, or the room itself is gone. */
  async function reconnect(name) {
    if (closed || retrying) return;
    retrying = true;
    onOnline?.(false);
    while (!closed) {
      try {
        if (!(await get(roomRef(code, "hostId"))).exists()) {
          finish(new Error("The host closed the room."));
          break;
        }
        await connect(name);
        break;
      } catch (err) {
        console.warn("reconnect", err);
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
    retrying = false;
  }

  async function open(validCode, id, name) {
    code = validCode;
    me = id;
    await connect(name);
    guestTimer = setInterval(() => {
      if (!link?.channel) return;
      if (Date.now() - heard > SILENT_MS) {
        dropLink();
        reconnect(name);
      } else send(link.channel, { t: "ping" });
    }, PING_MS);
  }

  // ---- Both ----
  async function act(action) {
    if (closed) throw new Error("No room.");
    if (hosting) return apply(action, me);
    if (link?.channel?.readyState !== "open") throw new Error("Reconnecting to the host…");
    const n = ++calls;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(n);
        reject(new Error("The host didn't answer. Try that again."));
      }, 8000);
      const settle = (run) => (value) => {
        clearTimeout(timer);
        run(value);
      };
      waiting.set(n, { resolve: settle(resolve), reject: settle(reject) });
      send(link.channel, { t: "act", n, action });
    });
  }

  function close() {
    if (closed) return;
    closed = true;
    clearInterval(hostTimer);
    clearInterval(guestTimer);
    stopGuests();
    for (const id of [...peers.keys()]) dropPeer(id);
    dropLink();
  }

  async function leave() {
    if (hosting) {
      toAll({ t: "gone", error: "The host closed the room." });
      try {
        localStorage.removeItem(hostKey(app));
      } catch {
        /* private mode */
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      close();
      await quiet(deleteRoom(code));
      return;
    }
    await quiet(act({ type: "leave" }));
    close();
  }

  return { create, resume, open, act, leave, close, now: () => Date.now() + offset };
}
