// Development stand-in for ../../js/signaling.js, selected with ?signal=local.
//
// Same API, but rooms/SDP/ICE travel over a BroadcastChannel between tabs of one
// browser instead of Firebase. The peer connections and data channels are real,
// so two tabs (or two Playwright pages in one context) exercise the production
// transport without Firebase config or internet. Never used unless asked for.

export const ICE_CONFIG = { iceServers: [] };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const bus = new BroadcastChannel('party-local-signaling');
const mine = new Map(); // path -> JSON this tab authored (re-announced on request)
const seen = new Map(); // path -> JSON of everything known
const watchers = new Set();

function apply(path, text) {
  if (text === null) {
    let changed = false;
    for (const map of [mine, seen]) {
      for (const key of [...map.keys()]) {
        if (key === path || key.startsWith(`${path}/`)) { map.delete(key); changed = true; }
      }
    }
    if (!changed) return;
  } else {
    if (seen.get(path) === text) return;
    seen.set(path, text);
  }
  for (const watch of [...watchers]) watch(path, text === null ? null : JSON.parse(text));
}

bus.onmessage = ({ data }) => {
  if (data?.t === 'put') apply(data.path, data.text);
  else if (data?.t === 'sync') for (const [path, text] of mine) bus.postMessage({ t: 'put', path, text });
};
bus.postMessage({ t: 'sync' });

function put(path, value) {
  const text = value === null ? null : JSON.stringify(value);
  if (text !== null) mine.set(path, text);
  apply(path, text);
  bus.postMessage({ t: 'put', path, text });
}

function watch(test, onMatch) {
  const handler = (path, value) => { if (value !== null && test(path)) onMatch(path, value); };
  watchers.add(handler);
  for (const [path, text] of [...seen]) handler(path, JSON.parse(text));
  return () => watchers.delete(handler);
}

const guestPath = (code, guestId, ...rest) => ['rooms', code, 'guests', guestId, ...rest].join('/');
const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function initFirebase() {}

export function randomId() {
  return crypto.randomUUID?.() ?? `id-${Math.random().toString(16).slice(2)}-${Date.now()}`;
}

export function randomRoomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return [...bytes].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');
}

export async function createRoom(hostId, existingCode) {
  const code = existingCode || randomRoomCode();
  put(`rooms/${code}`, { hostId, createdAt: Date.now() });
  return code;
}

export async function roomExists(code) {
  if (seen.has(`rooms/${code}`)) return true;
  bus.postMessage({ t: 'sync' });
  await settle(250);
  return seen.has(`rooms/${code}`);
}

export async function registerGuest(code, guestId, name, playerId) {
  put(guestPath(code, guestId), { name, playerId: playerId || guestId, joinedAt: Date.now() });
}

export function listenNewGuests(code, onGuest) {
  const prefix = `rooms/${code}/guests/`;
  const known = new Set();
  return watch(
    (path) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'),
    (path, info) => {
      const key = path.slice(prefix.length);
      if (known.has(key)) return;
      known.add(key);
      const child = (name) => (seen.has(`${path}/${name}`) ? JSON.parse(seen.get(`${path}/${name}`)) : undefined);
      onGuest(key, { ...info, offer: child('offer'), rejected: child('rejected') });
    },
  );
}

export async function writeOffer(code, guestId, offer) {
  put(guestPath(code, guestId, 'offer'), { type: offer.type, sdp: offer.sdp });
}

export async function writeAnswer(code, guestId, answer) {
  put(guestPath(code, guestId, 'answer'), { type: answer.type, sdp: answer.sdp });
}

export async function rejectGuest(code, guestId, reason) {
  put(guestPath(code, guestId, 'rejected'), reason);
}

const listenValue = (path, callback) => watch((candidate) => candidate === path, (_, value) => callback(value));

export function listenOffer(code, guestId, onOffer) {
  return listenValue(guestPath(code, guestId, 'offer'), onOffer);
}

export function listenAnswer(code, guestId, onAnswer) {
  return listenValue(guestPath(code, guestId, 'answer'), onAnswer);
}

export function listenRejected(code, guestId, onRejected) {
  return listenValue(guestPath(code, guestId, 'rejected'), onRejected);
}

export async function pushIce(code, guestId, fromHost, candidate) {
  if (!candidate) return;
  put(guestPath(code, guestId, fromHost ? 'iceHost' : 'iceGuest', randomId()), {
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid,
    sdpMLineIndex: candidate.sdpMLineIndex,
  });
}

export function listenIce(code, guestId, fromHost, onCandidate) {
  const prefix = `${guestPath(code, guestId, fromHost ? 'iceHost' : 'iceGuest')}/`;
  return watch((path) => path.startsWith(prefix), (_, value) => onCandidate(value));
}

export async function deleteRoom(code) {
  put(`rooms/${code}`, null);
}

export async function deleteGuest(code, guestId) {
  put(guestPath(code, guestId), null);
}

export function createIceBuffer(pc) {
  const pending = [];
  let ready = false;
  return {
    async markRemoteSet() {
      ready = true;
      for (const ice of pending) await pc.addIceCandidate(ice);
      pending.length = 0;
    },
    async add(ice) {
      if (!ice?.candidate) return;
      if (ready) await pc.addIceCandidate(ice);
      else pending.push(ice);
    },
  };
}
