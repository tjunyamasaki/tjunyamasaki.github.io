// A room that lives only on this device: no network, saved in localStorage.
// Same interface as js/liveRoom.js and js/rtcRoom.js.
const keyFor = (app) => `${app}.local.v1`;

export function loadLocal(app) {
  try {
    return JSON.parse(localStorage.getItem(keyFor(app))) || null;
  } catch {
    return null;
  }
}

/** actor(state) says whose hands the device is in; an action may name another with `as`. */
export function createLocalRoom({ app, reduce, actor, onState }) {
  let state = null;
  let closed = false;

  function commit(next) {
    state = next;
    try {
      localStorage.setItem(keyFor(app), JSON.stringify(next));
    } catch {
      /* private mode: the game still works until the page closes */
    }
    onState(next);
  }

  return {
    open: commit,
    async act({ as, ...action }) {
      if (closed) throw new Error("No room.");
      const next = reduce(state, { ...action, by: as || actor(state) }, { now: Date.now(), random: Math.random });
      if (next !== state) commit(next);
      return next;
    },
    now: () => Date.now(),
    async leave() {
      closed = true;
    },
    close() {
      closed = true;
    },
  };
}
