// Serverless rooms: the whole game lives in Firebase Realtime Database, so no
// player's browser hosts it. Every move is a transaction run through a pure
// reducer. State is stored as one JSON string because the database drops empty
// arrays and nulls. Uses the same rooms/{CODE} location as js/signaling.js.
import {
  get,
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  runTransaction,
  set,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { initFirebase, randomRoomCode, roomRef } from "./signaling.js";

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{5}$/;

function normalizeCode(value) {
  return String(value || "").trim().toUpperCase();
}

/**
 * reduce(state, action, { now, random }) returns the next state, or the same
 * object for "no change", and throws an Error whose message is shown to the player.
 */
export function createLiveRoom({ app, reduce, onState, onPresence, onOnline, onGone }) {
  const db = initFirebase();
  let code = "";
  let playerId = "";
  let closed = false;
  let offset = 0;
  let presenceEntry = null;
  const unsubs = [];

  const now = () => Date.now() + offset;

  unsubs.push(
    onValue(ref(db, ".info/serverTimeOffset"), (snap) => {
      offset = Number(snap.val()) || 0;
    })
  );

  async function create(initialState, id) {
    playerId = id;
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = randomRoomCode();
      const result = await runTransaction(
        roomRef(candidate),
        (current) =>
          current === null
            ? {
                hostId: `${app}:${id}`,
                createdAt: Date.now(),
                app,
                state: JSON.stringify(initialState),
              }
            : undefined,
        { applyLocally: false }
      );
      if (result.committed) {
        code = candidate;
        listen();
        return code;
      }
    }
    throw new Error("Could not find a free room code. Try again.");
  }

  /** Look at a room before joining. Returns which player ids are online. */
  async function peek(rawCode) {
    const candidate = normalizeCode(rawCode);
    if (!CODE_PATTERN.test(candidate)) throw new Error("Enter the five-character room code.");
    const snap = await get(roomRef(candidate));
    if (!snap.exists()) throw new Error("Room not found. Check the code.");
    const room = snap.val();
    // Direct rooms (js/rtcRoom.js) keep no state here, only the host's tag.
    const direct = String(room.hostId || "").startsWith(`${app}-direct:`);
    if (!direct && (room.app !== app || typeof room.state !== "string")) {
      throw new Error("That code belongs to a different game.");
    }
    return { code: candidate, direct, online: new Set(Object.keys(room.presence || {})) };
  }

  function open(validCode, id) {
    code = validCode;
    playerId = id;
    listen();
  }

  function listen() {
    unsubs.push(
      onValue(
        roomRef(code, "state"),
        (snap) => {
          if (closed) return;
          if (!snap.exists()) onGone?.();
          else onState(JSON.parse(snap.val()));
        },
        (err) => onGone?.(err)
      )
    );
    unsubs.push(
      onValue(
        roomRef(code, "presence"),
        (snap) => !closed && onPresence?.(new Set(Object.keys(snap.val() || {}))),
        () => {}
      )
    );
    // One entry per connection, so a dropped socket that times out late cannot
    // mark a player who already reconnected as offline.
    unsubs.push(
      onValue(ref(db, ".info/connected"), async (snap) => {
        if (closed) return;
        onOnline?.(snap.val() === true);
        if (snap.val() !== true) return;
        try {
          const entry = push(roomRef(code, "presence", playerId));
          presenceEntry = entry;
          await onDisconnect(entry).remove();
          if (closed) return;
          await set(entry, true);
        } catch (err) {
          console.warn("presence", err);
        }
      })
    );
  }

  /** Apply an action. Resolves to the resulting state; rejects with a readable error. */
  async function act(action) {
    let failure = null;
    let latest = null;
    const result = await runTransaction(
      roomRef(code, "state"),
      (current) => {
        failure = null;
        // An uncached value reads as null first; returning null makes the
        // server answer with the real one and rerun this function.
        if (current === null) return null;
        const state = JSON.parse(current);
        latest = state;
        try {
          const next = reduce(state, { ...action, by: playerId }, { now: now(), random: Math.random });
          if (next === state) return undefined;
          latest = next;
          return JSON.stringify(next);
        } catch (err) {
          failure = err;
          return undefined;
        }
      },
      { applyLocally: false }
    );
    if (failure) throw failure;
    if (result.committed && !result.snapshot.exists()) throw new Error("This room has closed.");
    return latest;
  }

  function close() {
    if (closed) return;
    closed = true;
    unsubs.forEach((stop) => stop());
    if (presenceEntry) remove(presenceEntry).catch(() => {});
  }

  /** Give up the seat, and delete the room when nobody is left in it. */
  async function leave(isEmpty) {
    try {
      const state = await act({ type: "leave" });
      close();
      if (state && isEmpty(state)) await remove(roomRef(code));
    } catch (err) {
      console.warn("leave", err);
    } finally {
      close();
    }
  }

  return { create, peek, open, act, leave, close, now };
}
