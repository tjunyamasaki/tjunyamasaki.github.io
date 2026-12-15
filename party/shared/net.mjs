// Party room transport shared by every game under /party/.
//
// Reuses the site's Firebase signaling (../../js/signaling.js: rooms, SDP, ICE)
// and keeps all game traffic on WebRTC data channels in a host-authoritative
// star. The host browser owns the rules; guests send intents and render state.
//
//   const room = createRoom({ game: 'my-game', maxPlayers: 8 });
//   room.solo(profile) | await room.host(profile) | await room.join(code, profile)
//
//   room.send(intent)            any player -> host   (host/solo: looped back locally)
//   room.on('intent', (msg, fromId) => {})            host/solo only
//   room.broadcast(state)        host -> everyone     (also delivered locally)
//   room.sendTo(id, state)       host -> one player   (private data)
//   room.on('state', msg => {})                       every player, host included
//
// Because the host receives its own intents and its own broadcasts, a game can
// be written once: authoritative logic listens to 'intent', every screen
// (host's too) renders from 'state'. See README.md beside this file.

const CODE_RE = /^[A-HJ-NP-Z2-9]{5}$/;
const HOST_ID = 'h';
const JOIN_TIMEOUT_MS = 25000;
const PING_MS = 2000;
const GUEST_STALE_MS = 15000;
const PEER_STALE_MS = 10000;
const RECONNECT_WINDOW_MS = 120000;
const FAST_BACKLOG_BYTES = 65536;
const CTL_BACKLOG_BYTES = 4 * 1024 * 1024;

const uid = () => globalThis.crypto?.randomUUID?.() ?? `id-${Math.random().toString(16).slice(2)}-${Date.now().toString(16)}`;

export function cleanName(value) {
  const name = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return [...name].slice(0, 16).join('') || 'Player';
}

function cleanAvatar(value) {
  if (value === undefined || value === null) return null;
  try {
    const text = JSON.stringify(value);
    return text.length <= 4096 ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Room code from an invite link (?room=ABCDE), or '' when absent/invalid. */
export function roomCodeFromUrl(loc = globalThis.location) {
  try {
    const code = (new URLSearchParams(loc.search).get('room') || '').trim().toUpperCase();
    return CODE_RE.test(code) ? code : '';
  } catch {
    return '';
  }
}

async function defaultSignaling() {
  let local = false;
  try {
    local = new URLSearchParams(globalThis.location?.search || '').get('signal') === 'local';
  } catch { /* no location (tests) */ }
  if (local) return import('./local-signaling.mjs');
  return import('../../js/signaling.js');
}

export function createRoom({
  game,
  maxPlayers = 8,
  maxMessageBytes = 65536,
  retryDelay = 1500,
  signaling,
  PeerConnection = globalThis.RTCPeerConnection,
} = {}) {
  if (!/^[a-z0-9-]{1,24}$/.test(game || '')) throw new Error('createRoom needs a short lowercase game id');
  const PROTOCOL = `party-${game}-v1`;
  const PID_KEY = `party-pid-${game}`;

  const listeners = new Map();
  const on = (event, fn) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  };
  const emit = (event, ...args) => {
    for (const fn of [...(listeners.get(event) || [])]) {
      try { fn(...args); } catch (error) { console.error(`[party] ${event} listener failed`, error); }
    }
  };

  let signal = signaling;
  let mode = 'idle'; // idle | solo | host | guest | leaving
  let epoch = 0; // bumped on every reset so stale async work can tell it is stale
  let code = '';
  let selfId = '';
  let locked = false;
  let players = new Map(); // id -> { id, name, avatar, host, bot, connected }
  let serial = 0;

  // host
  let peersByKey = new Map(); // signaling key -> peer
  let peerOf = new Map(); // player id -> peer
  let pids = new Map(); // private rejoin token -> player id
  let unsubGuests = () => {};
  let sweepTimer = 0;

  // guest
  let me = null; // { name, avatar, pid }
  let link = null; // current connection attempt
  let welcomed = false;
  let lostAt = 0;
  let retryTimer = 0;
  let pingTimer = 0;
  let clockOffset = 0;
  let bestRtt = Infinity;
  let rtt = 0;
  let lastHeard = 0;

  const roster = () => [...players.values()].map((p) => ({ ...p }));
  const status = (state, text = '') => emit('status', state, text);

  async function ensureSignaling() {
    if (!signal) {
      try {
        signal = await defaultSignaling();
      } catch {
        throw new Error('Online play is not set up on this copy of the site. Solo still works.');
      }
    }
    signal.initFirebase?.();
  }

  function rawSend(channel, text, fast) {
    if (!channel || channel.readyState !== 'open') return false;
    if (channel.bufferedAmount > (fast ? FAST_BACKLOG_BYTES : CTL_BACKLOG_BYTES)) return false;
    try { channel.send(text); return true; } catch { return false; }
  }
  const pack = (k, d) => JSON.stringify(d === undefined ? { k } : { k, d });

  function readPid() {
    try {
      const store = globalThis.sessionStorage;
      let pid = store?.getItem(PID_KEY);
      if (!pid) { pid = uid(); store?.setItem(PID_KEY, pid); }
      return pid;
    } catch {
      return uid();
    }
  }

  function reset() {
    epoch++;
    clearInterval(sweepTimer); clearInterval(pingTimer); clearTimeout(retryTimer);
    sweepTimer = pingTimer = retryTimer = 0;
    try { unsubGuests(); } catch { /* ignore */ }
    unsubGuests = () => {};
    for (const peer of [...peersByKey.values()]) closePeer(peer, true);
    peersByKey = new Map(); peerOf = new Map(); pids = new Map();
    if (link) closeLink(link);
    link = null; me = null; welcomed = false; lostAt = 0;
    clockOffset = 0; bestRtt = Infinity; rtt = 0;
    players = new Map(); code = ''; selfId = ''; locked = false; mode = 'idle'; serial = 0;
  }

  // ───────────────────────── local / solo ─────────────────────────

  function addSelfAsHost(profile) {
    selfId = HOST_ID;
    players.set(HOST_ID, { id: HOST_ID, name: cleanName(profile?.name), avatar: cleanAvatar(profile?.avatar), host: true, bot: false, connected: true });
  }

  function solo(profile) {
    reset();
    mode = 'solo';
    addSelfAsHost(profile);
    emitRoster();
    status('solo');
  }

  // ───────────────────────── host ─────────────────────────

  function emitRoster() {
    const list = roster();
    if (mode === 'host') {
      const text = pack('roster', list);
      for (const peer of peerOf.values()) rawSend(peer.ctl, text, false);
    }
    emit('roster', list);
  }

  async function host(profile) {
    reset();
    const mine = epoch;
    mode = 'host';
    addSelfAsHost(profile);
    try {
      await ensureSignaling();
      const created = await signal.createRoom(`${PROTOCOL}:${uid()}`);
      if (mine !== epoch) { signal.deleteRoom(created).catch(() => {}); return ''; }
      code = created;
    } catch (error) {
      if (mine === epoch) reset();
      throw error instanceof Error ? error : new Error('Could not open a room. Check your connection.');
    }
    unsubGuests = signal.listenNewGuests(code, (key, info) => {
      attach(key, info || {}).catch(() => { const peer = peersByKey.get(key); if (peer) closePeer(peer); });
    });
    sweepTimer = setInterval(sweep, PING_MS);
    sweepTimer.unref?.();
    emitRoster();
    status('hosting');
    return code;
  }

  async function attach(key, info) {
    if (mode !== 'host' || peersByKey.has(key) || info.offer || info.rejected) return;
    const mine = epoch;
    const pc = new PeerConnection(signal.ICE_CONFIG);
    const ice = signal.createIceBuffer(pc);
    const ctl = pc.createDataChannel(PROTOCOL);
    const fast = pc.createDataChannel(`${PROTOCOL}-fast`, { ordered: false, maxRetransmits: 0 });
    const peer = { key, pc, ctl, fast, id: '', unsubs: [], lastSeen: performance.now(), windowStart: 0, count: 0, timer: 0 };
    peersByKey.set(key, peer);
    peer.timer = setTimeout(() => { if (!peer.id) closePeer(peer); }, JOIN_TIMEOUT_MS);
    peer.unsubs.push(signal.listenAnswer(code, key, async (answer) => {
      try {
        if (!pc.currentRemoteDescription) { await pc.setRemoteDescription(answer); await ice.markRemoteSet(); }
      } catch { closePeer(peer); }
    }));
    peer.unsubs.push(signal.listenIce(code, key, false, (candidate) => ice.add(candidate).catch(() => {})));
    pc.onicecandidate = (event) => { if (event.candidate) signal.pushIce(code, key, true, event.candidate).catch(() => {}); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) closePeer(peer); };
    ctl.onclose = () => closePeer(peer);
    ctl.onmessage = (event) => fromGuest(peer, event.data);
    fast.onmessage = (event) => fromGuest(peer, event.data);
    await pc.setLocalDescription(await pc.createOffer());
    if (mine === epoch && peersByKey.get(key) === peer) await signal.writeOffer(code, key, pc.localDescription);
  }

  function closePeer(peer, silent = false) {
    if (peer.closed) return;
    peer.closed = true;
    clearTimeout(peer.timer);
    for (const off of peer.unsubs) { try { off(); } catch { /* ignore */ } }
    peer.pc.onconnectionstatechange = null;
    peer.ctl.onclose = null;
    try { peer.pc.close(); } catch { /* ignore */ }
    if (peersByKey.get(peer.key) === peer) peersByKey.delete(peer.key);
    if (code) signal?.deleteGuest?.(code, peer.key)?.catch?.(() => {});
    if (peer.id && peerOf.get(peer.id) === peer) {
      peerOf.delete(peer.id);
      const player = players.get(peer.id);
      if (player && !silent) {
        player.connected = false;
        emit('drop', { ...player });
        emitRoster();
      }
    }
  }

  function sweep() {
    const now = performance.now();
    for (const peer of [...peerOf.values()]) if (now - peer.lastSeen > PEER_STALE_MS) closePeer(peer);
  }

  function refuse(peer, reason) {
    peer.muted = true;
    rawSend(peer.ctl, pack('reject', reason), false);
    setTimeout(() => closePeer(peer, true), 250);
  }

  function fromGuest(peer, data) {
    if (peer.closed || peer.muted || typeof data !== 'string' || data.length > maxMessageBytes) return;
    const now = performance.now();
    if (now - peer.windowStart > 1000) { peer.windowStart = now; peer.count = 0; }
    if (++peer.count > 240) return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    peer.lastSeen = now;
    if (msg.k === 'hello') {
      if (peer.id || msg.d?.protocol !== PROTOCOL) return;
      const pid = typeof msg.d.pid === 'string' ? msg.d.pid.slice(0, 80) : '';
      if (!pid) return;
      const name = cleanName(msg.d.name);
      const avatar = cleanAvatar(msg.d.avatar);
      let id = pids.get(pid);
      let returning = false;
      if (id && players.has(id)) {
        returning = true;
        const old = peerOf.get(id);
        if (old && old !== peer) { rawSend(old.ctl, pack('bye', 'You joined from another tab.'), false); closePeer(old, true); }
        Object.assign(players.get(id), { name, avatar, connected: true });
      } else {
        if (locked) { refuse(peer, 'This game already started. Ask the host to let you in next round.'); return; }
        if ([...players.values()].filter((p) => !p.bot).length >= maxPlayers) { refuse(peer, `This room is full (${maxPlayers} players).`); return; }
        id = `g${++serial}`;
        pids.set(pid, id);
        players.set(id, { id, name, avatar, host: false, bot: false, connected: true });
      }
      peer.id = id;
      peerOf.set(id, peer);
      clearTimeout(peer.timer);
      rawSend(peer.ctl, pack('welcome', { protocol: PROTOCOL, id, players: roster(), now: Date.now() }), false);
      emit(returning ? 'rejoin' : 'join', { ...players.get(id) });
      emitRoster();
      return;
    }
    if (!peer.id) return;
    if (msg.k === 'i') emit('intent', msg.d, peer.id);
    else if (msg.k === 'ping') rawSend(peer.ctl, pack('pong', { at: msg.d, now: Date.now() }), false);
    else if (msg.k === 'profile') {
      const player = players.get(peer.id);
      if (!player) return;
      player.name = cleanName(msg.d?.name);
      player.avatar = cleanAvatar(msg.d?.avatar);
      emitRoster();
    } else if (msg.k === 'bye') {
      const id = peer.id;
      closePeer(peer, true);
      dropPlayer(id);
    }
  }

  function dropPlayer(id) {
    const player = players.get(id);
    if (!player || player.host) return;
    players.delete(id);
    for (const [pid, known] of pids) if (known === id) pids.delete(pid);
    emit('leave', { ...player });
    emitRoster();
  }

  /** Host: remove a player (or bot) from the room for good. */
  function remove(id) {
    if (mode !== 'host' && mode !== 'solo') return;
    const peer = peerOf.get(id);
    if (peer) { peer.muted = true; rawSend(peer.ctl, pack('bye', 'The host removed you from the room.'), false); setTimeout(() => closePeer(peer, true), 250); peerOf.delete(id); }
    dropPlayer(id);
  }

  function addBot(profile) {
    if (mode !== 'host' && mode !== 'solo') return null;
    const id = `b${++serial}`;
    const bot = { id, name: cleanName(profile?.name), avatar: cleanAvatar(profile?.avatar), host: false, bot: true, connected: true };
    players.set(id, bot);
    emitRoster();
    return { ...bot };
  }

  function lock(value = true) { locked = Boolean(value); }

  function broadcast(msg, { fast = false, except } = {}) {
    if (mode !== 'host' && mode !== 'solo') return;
    const text = pack('s', msg);
    if (mode === 'host') {
      for (const [id, peer] of peerOf) if (id !== except) rawSend(fast ? peer.fast : peer.ctl, text, fast);
    }
    if (except !== selfId) deliverLocal('state', text);
  }

  function sendTo(id, msg, { fast = false } = {}) {
    if (mode !== 'host' && mode !== 'solo') return false;
    const text = pack('s', msg);
    if (id === selfId) { deliverLocal('state', text); return true; }
    const peer = peerOf.get(id);
    return peer ? rawSend(fast ? peer.fast : peer.ctl, text, fast) : false;
  }

  // Local delivery goes through JSON and a microtask so the host sees exactly
  // what a guest would: a detached copy, never re-entrant.
  function deliverLocal(event, text) {
    const mine = epoch;
    queueMicrotask(() => {
      if (mine !== epoch) return;
      const { d } = JSON.parse(text);
      if (event === 'intent') emit('intent', d, selfId);
      else emit('state', d);
    });
  }

  // ───────────────────────── guest ─────────────────────────

  async function join(roomCode, profile) {
    reset();
    const mine = epoch;
    mode = 'guest';
    const wanted = String(roomCode || '').trim().toUpperCase();
    try {
      if (!CODE_RE.test(wanted)) throw new Error('Enter the five-character room code.');
      await ensureSignaling();
      if (!(await signal.roomExists(wanted))) throw new Error('Room not found. Ask the host for a fresh code.');
    } catch (error) {
      if (mine === epoch) reset();
      throw error;
    }
    if (mine !== epoch) throw new Error('Cancelled.');
    code = wanted;
    me = { name: cleanName(profile?.name), avatar: cleanAvatar(profile?.avatar), pid: readPid() };
    status('connecting');
    try {
      await connect();
    } catch (error) {
      if (mine === epoch) reset();
      throw error;
    }
    return code;
  }

  function closeLink(target) {
    if (target.closed) return;
    target.closed = true;
    clearTimeout(target.timer);
    for (const off of target.unsubs) { try { off(); } catch { /* ignore */ } }
    target.pc.onconnectionstatechange = null;
    if (target.ctl) target.ctl.onclose = null;
    try { target.pc.close(); } catch { /* ignore */ }
    if (code) signal?.deleteGuest?.(code, target.key)?.catch?.(() => {});
  }

  function connect() {
    const mine = epoch;
    return new Promise((resolve, reject) => {
      const pc = new PeerConnection(signal.ICE_CONFIG);
      const ice = signal.createIceBuffer(pc);
      const current = { key: uid(), pc, unsubs: [], ctl: null, fast: null, timer: 0, closed: false, done: false };
      link = current;
      const fail = (reason, final = false) => {
        if (current.done || mine !== epoch) return;
        current.done = true;
        closeLink(current);
        reject(Object.assign(new Error(reason), { final }));
      };
      current.fail = fail;
      current.timer = setTimeout(() => fail('Could not connect. Check the code or try another network.'), JOIN_TIMEOUT_MS);
      let offerHandled = false;
      pc.onicecandidate = (event) => { if (event.candidate) signal.pushIce(code, current.key, false, event.candidate).catch(() => {}); };
      pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) lost(current, 'Connection lost.'); };
      pc.ondatachannel = ({ channel }) => {
        if (channel.label === PROTOCOL) {
          current.ctl = channel;
          const hello = () => rawSend(channel, pack('hello', { protocol: PROTOCOL, pid: me.pid, name: me.name, avatar: me.avatar }), false);
          if (channel.readyState === 'open') hello(); else channel.onopen = hello;
          channel.onclose = () => lost(current, 'Connection lost.');
        } else if (channel.label === `${PROTOCOL}-fast`) {
          current.fast = channel;
        } else {
          fail('That room belongs to a different game.', true);
          return;
        }
        channel.onmessage = (event) => fromHost(current, event.data, resolve);
      };
      current.unsubs.push(signal.listenOffer(code, current.key, async (offer) => {
        if (offerHandled || current.closed) return;
        offerHandled = true;
        try {
          await pc.setRemoteDescription(offer);
          await ice.markRemoteSet();
          await pc.setLocalDescription(await pc.createAnswer());
          if (!current.closed) await signal.writeAnswer(code, current.key, pc.localDescription);
        } catch { fail('Unable to establish the connection.'); }
      }));
      current.unsubs.push(signal.listenIce(code, current.key, true, (candidate) => ice.add(candidate).catch(() => {})));
      current.unsubs.push(signal.listenRejected(code, current.key, (reason) => fail(String(reason), true)));
      signal.registerGuest(code, current.key, me.name, current.key).catch(() => fail('Could not reach the room.'));
    });
  }

  function fromHost(current, data, resolve) {
    if (current.closed || typeof data !== 'string') return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    lastHeard = performance.now();
    if (msg.k === 'welcome') {
      if (current.done || msg.d?.protocol !== PROTOCOL) return;
      current.done = true;
      clearTimeout(current.timer);
      selfId = msg.d.id;
      setPlayers(msg.d.players);
      clockOffset = Number(msg.d.now) - Date.now() || 0;
      bestRtt = Infinity;
      const returning = welcomed;
      welcomed = true;
      lostAt = 0;
      clearInterval(pingTimer);
      pingTimer = setInterval(heartbeat, PING_MS);
      pingTimer.unref?.();
      heartbeat();
      resolve();
      emit('roster', roster());
      status('connected', returning ? 'Reconnected' : '');
      return;
    }
    if (msg.k === 'reject') { current.fail?.(String(msg.d || 'The host turned the connection down.'), true); return; }
    if (!current.done) return;
    if (msg.k === 's') emit('state', msg.d);
    else if (msg.k === 'roster') { setPlayers(msg.d); emit('roster', roster()); }
    else if (msg.k === 'pong') {
      const sample = Date.now() - Number(msg.d?.at);
      if (!(sample >= 0 && sample < 10000)) return;
      rtt = sample;
      if (sample <= bestRtt + 15) { bestRtt = Math.min(bestRtt, sample); clockOffset = Number(msg.d.now) + sample / 2 - Date.now(); }
    } else if (msg.k === 'bye') {
      const reason = String(msg.d || 'The host ended the room.');
      end(reason);
    }
  }

  function setPlayers(list) {
    players = new Map();
    if (!Array.isArray(list)) return;
    for (const p of list) {
      if (!p || typeof p.id !== 'string') continue;
      players.set(p.id, { id: p.id, name: cleanName(p.name), avatar: p.avatar ?? null, host: Boolean(p.host), bot: Boolean(p.bot), connected: p.connected !== false });
    }
  }

  function heartbeat() {
    if (mode !== 'guest' || !link || link.closed) return;
    if (performance.now() - lastHeard > GUEST_STALE_MS) { lost(link, 'The host stopped responding.'); return; }
    rawSend(link.ctl, pack('ping', Date.now()), false);
  }

  // A connection that drops after we were welcomed is retried for a while
  // (phones lock, networks hiccup). The host keeps our seat via the pid.
  function lost(current, reason) {
    if (current !== link || current.closed || mode !== 'guest') return;
    if (!current.done) { current.fail?.(reason); return; }
    closeLink(current);
    clearInterval(pingTimer);
    if (!welcomed) return;
    if (!lostAt) lostAt = Date.now();
    status('reconnecting', reason);
    scheduleRetry();
  }

  function scheduleRetry() {
    const mine = epoch;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(async () => {
      if (mine !== epoch) return;
      if (Date.now() - lostAt > RECONNECT_WINDOW_MS) { end('Lost the connection to the host.'); return; }
      try {
        if (!(await signal.roomExists(code))) { if (mine === epoch) end('The host ended the room.'); return; }
        if (mine !== epoch) return;
        await connect();
      } catch (error) {
        if (mine !== epoch) return;
        if (error?.final) end(error.message); else scheduleRetry();
      }
    }, retryDelay);
    retryTimer.unref?.();
  }

  function end(reason) {
    if (mode === 'idle') return;
    reset();
    status('closed', reason);
    emit('close', reason);
  }

  // ───────────────────────── shared surface ─────────────────────────

  function send(msg, { fast = false } = {}) {
    if (mode === 'host' || mode === 'solo') { deliverLocal('intent', pack('i', msg)); return true; }
    if (mode !== 'guest' || !link?.done || link.closed) return false;
    return rawSend(fast ? link.fast : link.ctl, pack('i', msg), fast);
  }

  function setProfile(profile) {
    const name = cleanName(profile?.name);
    const avatar = cleanAvatar(profile?.avatar);
    if (mode === 'host' || mode === 'solo') {
      Object.assign(players.get(selfId), { name, avatar });
      emitRoster();
    } else if (mode === 'guest' && me) {
      me.name = name; me.avatar = avatar;
      if (link?.done) rawSend(link.ctl, pack('profile', { name, avatar }), false);
    }
  }

  async function leave() {
    if (mode === 'idle' || mode === 'leaving') return;
    const was = mode;
    const oldCode = code;
    if (was === 'host') {
      const text = pack('bye', 'The host ended the room.');
      for (const peer of peerOf.values()) rawSend(peer.ctl, text, false);
    } else if (was === 'guest' && link?.done) {
      rawSend(link.ctl, pack('bye'), false);
    }
    // Give the goodbye a moment to leave the buffer before closing sockets.
    // 'leaving' stops a guest from treating the host's hang-up as a drop to retry.
    if (was !== 'solo') {
      const mine = epoch;
      mode = 'leaving';
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (mine !== epoch) return;
    }
    reset();
    if (was === 'host' && oldCode) { try { await signal.deleteRoom(oldCode); } catch { /* best effort */ } }
    status('closed', '');
  }

  function inviteUrl() {
    if (!code || !globalThis.location) return '';
    const url = new URL(globalThis.location.href);
    const keepLocal = url.searchParams.get('signal') === 'local';
    url.search = '';
    url.hash = '';
    if (keepLocal) url.searchParams.set('signal', 'local');
    url.searchParams.set('room', code);
    return url.href;
  }

  return {
    on, solo, host, join, leave, send, broadcast, sendTo, setProfile,
    addBot, remove, removeBot: remove, lock, inviteUrl,
    /** Host clock in ms (Date.now() on the host; estimated on guests). Use it for shared countdowns. */
    now: () => Date.now() + (mode === 'guest' ? clockOffset : 0),
    get mode() { return mode; },
    get isHost() { return mode === 'host' || mode === 'solo'; },
    get selfId() { return selfId; },
    get code() { return code; },
    get players() { return roster(); },
    get locked() { return locked; },
    get ping() { return mode === 'guest' ? Math.round(rtt) : 0; },
    get maxPlayers() { return maxPlayers; },
  };
}
