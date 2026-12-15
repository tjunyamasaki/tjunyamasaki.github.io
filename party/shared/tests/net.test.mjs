import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, cleanName } from '../net.mjs';

// In-memory signaling and data-channel pair: both production endpoints run for
// real, only Firebase and ICE are faked. Real WebRTC is covered by the browser
// smoke test described in ../README.md.
function harness() {
  const rooms = new Map(), events = new Map(), pcs = new Map();
  let serial = 0;
  const key = (...parts) => parts.join('/');
  const listen = (k, cb) => { if (!events.has(k)) events.set(k, new Set()); events.get(k).add(cb); return () => events.get(k).delete(cb); };
  const emit = (k, data) => { for (const cb of events.get(k) || []) queueMicrotask(() => cb(data)); };
  class Channel {
    constructor(label) { this.label = label; this.readyState = 'connecting'; this.bufferedAmount = 0; }
    send(data) { if (this.readyState !== 'open') throw Error('closed'); queueMicrotask(() => this.other.onmessage?.({ data })); }
    close() { if (this.readyState === 'closed') return; this.readyState = 'closed'; this.onclose?.(); if (this.other?.readyState !== 'closed') { this.other.readyState = 'closed'; this.other.onclose?.(); } }
  }
  class PC {
    constructor() { this.id = String(++serial); pcs.set(this.id, this); this.channels = []; this.connectionState = 'new'; }
    createDataChannel(label) { const c = new Channel(label); this.channels.push(c); return c; }
    async createOffer() { return { type: 'offer', sdp: this.id }; }
    async createAnswer() { return { type: 'answer', sdp: this.id }; }
    async setLocalDescription(d) { this.localDescription = d; }
    async setRemoteDescription(d) {
      this.currentRemoteDescription = d;
      if (d.type !== 'answer') return;
      const peer = pcs.get(d.sdp);
      for (const channel of this.channels) {
        const other = new Channel(channel.label);
        channel.other = other; other.other = channel; peer.channels.push(other);
        peer.ondatachannel?.({ channel: other });
        channel.readyState = other.readyState = 'open';
        queueMicrotask(() => { channel.onopen?.(); other.onopen?.(); });
      }
      this.connectionState = peer.connectionState = 'connected';
    }
    close() { if (this.connectionState === 'closed') return; this.connectionState = 'closed'; for (const c of this.channels) c.close(); this.onconnectionstatechange?.(); }
  }
  const signal = {
    ICE_CONFIG: {}, initFirebase() {},
    async createRoom(hostId) { rooms.set('ABCDE', { hostId }); return 'ABCDE'; },
    async roomExists(code) { return rooms.has(code); },
    listenNewGuests(code, cb) { return listen(key(code, 'new'), (v) => cb(v.id, v.info)); },
    async registerGuest(code, id, name) { emit(key(code, 'new'), { id, info: { name } }); },
    listenAnswer(c, id, cb) { return listen(key(c, id, 'answer'), cb); },
    listenOffer(c, id, cb) { return listen(key(c, id, 'offer'), cb); },
    listenRejected(c, id, cb) { return listen(key(c, id, 'reject'), cb); },
    async writeOffer(c, id, d) { emit(key(c, id, 'offer'), d); },
    async writeAnswer(c, id, d) { emit(key(c, id, 'answer'), d); },
    async rejectGuest(c, id, d) { emit(key(c, id, 'reject'), d); },
    listenIce() { return () => {}; }, async pushIce() {},
    createIceBuffer() { return { async add() {}, async markRemoteSet() {} }; },
    async deleteRoom(c) { rooms.delete(c); }, async deleteGuest() {},
  };
  return { signal, PC, rooms, events, pcs };
}
const flush = async (rounds = 3) => { for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve)); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const make = (h, extra = {}) => createRoom({ game: 'test', signaling: h.signal, PeerConnection: h.PC, retryDelay: 5, ...extra });

test('solo loops intents and state back through the same handlers a networked game uses', async () => {
  const room = createRoom({ game: 'test' });
  const intents = [], states = [];
  room.on('intent', (msg, from) => intents.push([msg, from]));
  room.on('state', (msg) => states.push(msg));
  room.solo({ name: '  Ada\u0007  Lovelace the Very Long ', avatar: { hue: 3 } });
  assert.equal(room.isHost, true);
  assert.equal(room.selfId, 'h');
  assert.deepEqual(room.players.map((p) => [p.id, p.name, p.host]), [['h', 'Ada Lovelace the', true]]);
  const payload = { type: 'tap', n: 1 };
  room.send(payload); payload.n = 99;
  room.broadcast({ type: 'score', value: 5 });
  room.sendTo('h', { type: 'secret' });
  assert.equal(intents.length, 0, 'local delivery is asynchronous');
  await flush();
  assert.deepEqual(intents, [[{ type: 'tap', n: 1 }, 'h']]);
  assert.deepEqual(states, [{ type: 'score', value: 5 }, { type: 'secret' }]);
  const bot = room.addBot({ name: 'Botty' });
  assert.equal(room.players.length, 2);
  assert.equal(room.players[1].bot, true);
  room.removeBot(bot.id);
  assert.equal(room.players.length, 1);
  await room.leave();
  assert.equal(room.mode, 'idle');
});

test('host and guests share a roster, intents carry the sender, state reaches everyone', async () => {
  const h = harness(), host = make(h), a = make(h), b = make(h);
  const intents = [], seen = { host: [], a: [], b: [] }, joined = [];
  host.on('intent', (msg, from) => intents.push([msg.type, from]));
  host.on('join', (p) => joined.push(p.name));
  host.on('state', (m) => seen.host.push(m)); a.on('state', (m) => seen.a.push(m)); b.on('state', (m) => seen.b.push(m));
  try {
    const code = await host.host({ name: 'Host' });
    assert.equal(code, 'ABCDE');
    assert.match(h.rooms.get('ABCDE').hostId, /^party-test-v1:/);
    await a.join(code.toLowerCase(), { name: 'Ann', avatar: 4 });
    await b.join(code, { name: 'Bob' });
    await flush();
    assert.deepEqual(joined, ['Ann', 'Bob']);
    for (const room of [host, a, b]) assert.deepEqual(room.players.map((p) => p.name), ['Host', 'Ann', 'Bob']);
    assert.equal(a.players[1].avatar, 4);
    assert.equal(a.isHost, false);
    assert.notEqual(a.selfId, b.selfId);
    a.send({ type: 'go', id: 'h', from: 'h' }); host.send({ type: 'mine' });
    await flush();
    assert.deepEqual(intents.sort(), [['go', a.selfId], ['mine', 'h']].sort());
    host.broadcast({ type: 'all' }); host.sendTo(b.selfId, { type: 'only-b' }); host.broadcast({ type: 'fast' }, { fast: true, except: a.selfId });
    await flush();
    assert.deepEqual(seen.host.map((m) => m.type), ['all', 'fast']);
    assert.deepEqual(seen.a.map((m) => m.type), ['all']);
    assert.deepEqual(seen.b.map((m) => m.type), ['all', 'only-b', 'fast']);
    assert.ok(Math.abs(a.now() - Date.now()) < 200);
    b.setProfile({ name: 'Bobby', avatar: 9 });
    await flush();
    assert.equal(a.players[2].name, 'Bobby');
    const bot = host.addBot({ name: 'Bot' });
    await flush();
    assert.equal(b.players.at(-1).bot, true);
    host.remove(bot.id);
    await flush();
    assert.equal(b.players.length, 3);
  } finally { await a.leave(); await b.leave(); await host.leave(); }
  assert.equal(h.rooms.size, 0);
  for (const set of h.events.values()) assert.equal(set.size, 0);
});

test('a dropped guest keeps their seat and identity when they reconnect', async () => {
  const h = harness(), host = make(h), guest = make(h);
  const log = [], statuses = [];
  for (const event of ['join', 'drop', 'rejoin', 'leave']) host.on(event, (p) => log.push(`${event}:${p.name}`));
  guest.on('status', (state) => statuses.push(state));
  try {
    await host.host({ name: 'Host' });
    await guest.join('ABCDE', { name: 'Gia' });
    await flush();
    const id = guest.selfId;
    // Sever the guest's connection without a goodbye.
    [...h.pcs.values()].at(-1).close();
    await flush();
    assert.equal(host.players[1].connected, false);
    await wait(60); await flush();
    assert.equal(guest.selfId, id);
    assert.equal(host.players.length, 2);
    assert.equal(host.players[1].connected, true);
    assert.deepEqual(log, ['join:Gia', 'drop:Gia', 'rejoin:Gia']);
    assert.deepEqual(statuses, ['connecting', 'connected', 'reconnecting', 'connected']);
    let got;
    guest.on('state', (m) => { got = m; });
    host.sendTo(id, { ok: true });
    await flush();
    assert.deepEqual(got, { ok: true });
    await guest.leave(); await flush();
    assert.deepEqual(host.players.map((p) => p.name), ['Host']);
    assert.equal(log.at(-1), 'leave:Gia');
  } finally { await guest.leave(); await host.leave(); }
});

test('full and locked rooms turn newcomers away with a reason; bad codes never connect', async () => {
  const h = harness(), host = make(h, { maxPlayers: 2 }), a = make(h), b = make(h), c = make(h);
  try {
    await assert.rejects(a.join('nope', { name: 'x' }), /five-character/);
    await assert.rejects(a.join('ABCDE', { name: 'x' }), /not found/i);
    assert.equal(a.mode, 'idle');
    await host.host({ name: 'Host' });
    await a.join('ABCDE', { name: 'Ann' });
    await assert.rejects(b.join('ABCDE', { name: 'Bob' }), /full/);
    assert.equal(b.mode, 'idle');
    await a.leave(); await flush();
    host.lock();
    await assert.rejects(c.join('ABCDE', { name: 'Cy' }), /already started/);
    host.lock(false);
    await c.join('ABCDE', { name: 'Cy' });
    assert.deepEqual(host.players.map((p) => p.name), ['Host', 'Cy']);
  } finally { await a.leave(); await b.leave(); await c.leave(); await host.leave(); }
});

test('guests learn when the host ends the room or removes them', async () => {
  const h = harness(), host = make(h), a = make(h), b = make(h);
  const closed = {};
  a.on('close', (reason) => { closed.a = reason; }); b.on('close', (reason) => { closed.b = reason; });
  try {
    await host.host({ name: 'Host' });
    await a.join('ABCDE', { name: 'Ann' }); await b.join('ABCDE', { name: 'Bob' });
    host.remove(a.selfId);
    await flush();
    assert.match(closed.a, /removed/);
    assert.equal(a.mode, 'idle');
    assert.deepEqual(host.players.map((p) => p.name), ['Host', 'Bob']);
    await host.leave(); await flush();
    assert.match(closed.b, /ended/);
  } finally { await a.leave(); await b.leave(); await host.leave(); }
});

test('a room for one game refuses another game\'s host', async () => {
  const h = harness(), host = make(h), stranger = createRoom({ game: 'other', signaling: h.signal, PeerConnection: h.PC });
  try {
    await host.host({ name: 'Host' });
    await assert.rejects(stranger.join('ABCDE', { name: 'Zed' }), /different game/);
    await flush();
    assert.equal(host.players.length, 1);
  } finally { await stranger.leave(); await host.leave(); }
});

test('names are trimmed, bounded and never empty', () => {
  assert.equal(cleanName('   '), 'Player');
  assert.equal(cleanName('a\nb'), 'ab');
  assert.equal([...cleanName('😀'.repeat(40))].length, 16);
});
