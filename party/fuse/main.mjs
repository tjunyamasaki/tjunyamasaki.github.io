// Short Fuse: screens, room wiring and the frame loop. The rules live in
// game.mjs (host only); everything on screen renders from the host's snapshot.

import { createRoom, roomCodeFromUrl } from '../shared/net.mjs';
import { keepAwake, shareInvite, buzz, savedName } from '../shared/kit.mjs';
import { createGame, assignSigils, MODS, MAX_SEATS, MIN_SEATS, SHAKE_GAP_MS, TALLY_MS } from './game.mjs';
import { createStage } from './stage.mjs';
import { createAudio } from './audio.mjs';
import { SIGILS, sigilSvg } from './sigils.mjs';
import { LOCK_HINT } from './lockui.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* refused */ } },
};
const session = {
  get() { try { return JSON.parse(sessionStorage.getItem('fuse-session') || 'null'); } catch { return null; } },
  set(value) { try { if (value) sessionStorage.setItem('fuse-session', JSON.stringify(value)); else sessionStorage.removeItem('fuse-session'); } catch { /* refused */ } },
};
const reduced = (() => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } })();
const vibrate = (pattern) => { if (!reduced) buzz(pattern); };

const room = createRoom({ game: 'fuse', maxPlayers: MAX_SEATS });
const audio = createAudio();
let game = null; // host only
let tickTimer = 0;
let view = null; // latest public snapshot
let screen = 'menu';
let busy = false;
let stopAwake = null;

// ───────────────────────── identity ─────────────────────────

const avatar = { shape: 0, col: 1 };
try {
  const saved = JSON.parse(store.get('fuse-avatar') || 'null');
  if (saved && Number.isInteger(saved.shape) && Number.isInteger(saved.col)) { avatar.shape = ((saved.shape % 8) + 8) % 8; avatar.col = ((saved.col % 3) + 3) % 3; }
  else { avatar.shape = Math.floor(Math.random() * 8); avatar.col = Math.floor(Math.random() * 3); }
} catch { /* keep defaults */ }

function sigilMarkup(shape) {
  const d = sigilSvg(SIGILS[shape] || SIGILS[0]);
  return `<svg class="sg" viewBox="-1.35 -1.35 2.7 2.7" aria-hidden="true"><path d="${d}"/><path class="core" d="${d}"/></svg>`;
}
function sigilNode(sg, cls = 'ava') {
  const node = el('span', `${cls} c${sg[1]}`);
  node.innerHTML = sigilMarkup(sg[0]); // static path data, never player text
  return node;
}

function paintIdentity() {
  $('sigArt').innerHTML = sigilMarkup(avatar.shape);
  $('sigBtn').className = `sig-pick c${avatar.col}`;
  for (const sw of $('swatches').children) sw.setAttribute('aria-checked', String(Number(sw.dataset.col) === avatar.col));
}
function profile() {
  const name = $('name').value.trim() || 'Player';
  savedName.set(name);
  store.set('fuse-avatar', JSON.stringify(avatar));
  return { name, avatar: { ...avatar } };
}

// ───────────────────────── stage and loop ─────────────────────────

const stageEl = $('stage');
const stage = createStage({
  canvas: $('cv'),
  tagLayer: $('tags'),
  now: () => room.now(),
  send: (msg) => room.send(msg),
  audio,
  buzz: vibrate,
  onPrompt: setPrompt,
  reduced,
});

let raf = 0;
let frames = 0;
const visible = () => document.visibilityState === 'visible';
const wantsFrames = () => visible() && (!reduced || screen === 'match' || stage.busy);
function loop(tp) {
  raf = 0;
  frames++;
  stage.frame(tp);
  paintHeat();
  if (wantsFrames()) raf = requestAnimationFrame(loop);
}
function wake() { if (!raf && visible()) raf = requestAnimationFrame(loop); }
document.addEventListener('visibilitychange', () => { if (visible()) wake(); else { cancelAnimationFrame(raf); raf = 0; audio.fuse(-1); } });

let heatShown = -1;
function paintHeat() {
  let heat = 0;
  if (screen === 'match' && view && view.ph === 'play' && view.span) heat = Math.min(1, Math.max(0, (room.now() - view.tL) / view.span));
  const q = Math.round(heat * heat * 16);
  if (q === heatShown) return;
  heatShown = q;
  $('heat').style.opacity = (q / 16 * 0.85).toFixed(2);
}

// env() only resolves inside a real property, so measure the notch through one.
const safeProbe = el('div');
safeProbe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
stageEl.append(safeProbe);

function fit() {
  const w = stageEl.clientWidth;
  const h = stageEl.clientHeight;
  if (!w || !h) return;
  const safe = getComputedStyle(safeProbe);
  const safeT = parseFloat(safe.paddingTop) || 0;
  const safeB = parseFloat(safe.paddingBottom) || 0;
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const short = h < 540;
  stageEl.classList.toggle('short', short);
  stage.resize(w, h, dpr, (short ? 52 : 84) + safeT, (short ? 62 : 104) + safeB, safeT);
  stageEl.style.setProperty('--logo-h', `${Math.round(stage.menuTop)}px`);
  stageEl.style.setProperty('--res-top', `${Math.round(stage.resultsTop)}px`);
  stageEl.style.setProperty('--prompt-top', `${Math.round(stage.promptY)}px`);
  wake();
}
try { new ResizeObserver(fit).observe(stageEl); } catch { window.addEventListener('resize', fit); }
fit();

// ───────────────────────── screens ─────────────────────────

function show(next) {
  if (screen !== next) { audio.play(next === 'menu' ? 'back' : 'ui'); stageEl.classList.remove('boot'); }
  screen = next;
  for (const id of ['menu', 'lobby', 'match', 'results']) $(id).classList.toggle('on', id === next);
  stage.setMode(next);
  $('leave').hidden = next === 'menu';
  $('tally').hidden = true;
  if (next !== 'match') { $('heckle').hidden = true; $('prompt').textContent = ''; $('rule').textContent = ''; }
  paintBar();
  wake();
}

function paintBar() {
  const left = $('barLeft');
  left.replaceChildren();
  if (screen === 'match' && view) {
    left.append(el('span', 'round', `R${view.round}`), el('span', 'mod', MODS[view.mod]?.name || ''));
  } else if (screen === 'lobby') {
    left.append(el('span', 'round', room.mode === 'solo' ? 'SOLO SETUP' : 'LOBBY'));
  } else if (screen === 'results') {
    left.append(el('span', 'round', `MATCH OVER · ${view?.round || 0} ROUNDS`));
  }
}

function fail(message) {
  const box = $('err');
  box.textContent = message;
  box.hidden = !message;
  if (message) { box.style.animation = 'none'; void box.offsetWidth; box.style.animation = ''; audio.play('reject'); }
}

function setBusy(value, button, label) {
  busy = value;
  for (const id of ['solo', 'host', 'join', 'joinInvite']) $(id).disabled = value;
  if (button) { const span = button.querySelector('span'); if (!span.dataset.label) span.dataset.label = span.textContent; span.textContent = value ? label : span.dataset.label; }
}

// ───────────────────────── room lifecycle ─────────────────────────

function beginHosting() {
  game = createGame({
    players: () => room.players,
    broadcast: (msg, opts) => room.broadcast(msg, opts),
    sendTo: (id, msg) => room.sendTo(id, msg),
    now: () => room.now(),
    addBot: (p) => room.addBot(p),
    removeBot: (id) => room.remove(id),
    lock: (value) => room.lock(value),
  });
  clearInterval(tickTimer);
  tickTimer = setInterval(() => game?.tick(), 50);
  game.publishNow();
}

function enterRoom() {
  stopAwake?.();
  stopAwake = keepAwake();
  fail('');
}

function dropRoom() {
  clearInterval(tickTimer);
  tickTimer = 0;
  game = null;
  view = null;
  stage.setView(null, '');
  stopAwake?.();
  stopAwake = null;
  session.set(null);
  $('net').hidden = true;
  $('confirm').hidden = true;
}

async function playSolo() {
  if (busy) return;
  room.solo(profile());
  enterRoom();
  beginHosting();
  for (let i = 0; i < 3; i++) room.send({ type: 'bot', op: 'add' });
  room.send({ type: 'start' });
}

async function hostRoom() {
  if (busy) return;
  setBusy(true, $('host'), 'Opening');
  fail('');
  try {
    await room.host(profile());
    enterRoom();
    beginHosting();
  } catch (error) {
    fail(error?.message || 'Could not open a room.');
  }
  setBusy(false, $('host'));
}

async function joinRoom(code, button, quiet) {
  if (busy) return;
  const wanted = String(code || '').trim().toUpperCase();
  setBusy(true, button, 'Joining');
  if (!quiet) fail('');
  const me = profile();
  try {
    await room.join(wanted, me);
    session.set({ code: wanted, name: me.name, avatar: me.avatar });
    enterRoom();
    // The host's snapshot is right behind the welcome; only fall back to a
    // bare lobby if it somehow is not.
    await new Promise((resolve) => setTimeout(resolve, 350));
    if (!view && room.mode === 'guest') { show('lobby'); paintLobby(); }
  } catch (error) {
    session.set(null);
    fail(error?.message || 'Could not join.');
  }
  setBusy(false, button);
}

async function leaveRoom() {
  dropRoom();
  show('menu');
  await room.leave();
}

room.on('intent', (msg, from) => game?.intent(msg, from));
room.on('join', (p) => game?.sync(p.id));
room.on('rejoin', (p) => game?.sync(p.id));
room.on('roster', () => { game?.rosterChanged(); if (screen === 'lobby') paintLobby(); });
room.on('state', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 's' && msg.s) applyView(msg.s, Array.isArray(msg.ev) ? msg.ev : []);
  else if (msg.t === 'fx') stage.fx(msg);
  else if (msg.t === 'no') stage.rejected(msg.c);
});
room.on('status', (state) => { $('net').hidden = state !== 'reconnecting'; });
room.on('close', (reason) => {
  dropRoom();
  show('menu');
  fail(reason || 'The room closed.');
});
// A host tab that goes away takes the room with it: tell the guests on the way out.
window.addEventListener('pagehide', () => { if (room.mode === 'host') room.leave(); });

// ───────────────────────── rendering the snapshot ─────────────────────────

const nameOf = (id) => (id === room.selfId ? 'You' : view?.pl[id]?.n || '???');

function applyView(s, events) {
  const prev = view;
  view = s;
  const next = s.ph === 'lobby' ? 'lobby' : s.ph === 'results' ? 'results' : 'match';
  if (screen !== next) show(next);
  stage.setView(s, room.selfId);
  for (const ev of events) stage.event(ev, s);
  if (next === 'lobby') paintLobby();
  else if (next === 'results') { if (prev?.ph !== 'results') paintResults(); }
  else paintMatch(prev, events);
  paintBar();
  wake();
}

function paintLobby() {
  const solo = room.mode === 'solo';
  const players = room.players;
  const sig = assignSigils(players);
  $('codeLbl').textContent = solo ? 'No network needed' : 'Room code';
  const code = $('roomCode');
  code.textContent = solo ? 'SOLO' : room.code || '-----';
  code.classList.toggle('solo', solo);
  $('invite').hidden = solo || !room.code;
  $('count').textContent = `${players.length} / ${MAX_SEATS}`;
  const list = $('roster');
  list.replaceChildren(...players.map((p) => {
    const li = el('li', `c${sig[p.id][1]}${p.connected ? '' : ' off'}`);
    li.append(sigilNode(sig[p.id]), el('span', 'nm', p.name));
    const tag = !p.connected ? 'LOST' : p.id === room.selfId ? 'YOU' : p.host ? 'HOST' : p.bot ? 'BOT' : '';
    if (tag) li.append(el('span', 'tg', tag));
    if (room.isHost && !p.host && !p.bot) {
      const kick = el('button', 'kick', '×');
      kick.type = 'button';
      kick.setAttribute('aria-label', `Remove ${p.name}`);
      kick.addEventListener('click', () => { audio.play('back'); room.send({ type: 'kick', id: p.id }); });
      li.append(kick);
    }
    return li;
  }));
  for (let i = players.length; i < Math.min(MAX_SEATS, Math.max(4, players.length + (players.length % 2))); i++) {
    const li = el('li', 'empty');
    li.append(el('span', 'nm', 'open seat'));
    list.append(li);
  }
  const isHost = room.isHost;
  $('hostCtl').hidden = !isHost;
  $('start').hidden = !isHost;
  $('guestCtl').hidden = isHost;
  const set = view?.set || { lives: 2, pace: 'normal' };
  const bots = players.filter((p) => p.bot).length;
  $('botN').textContent = String(bots);
  $('botAdd').disabled = players.length >= MAX_SEATS;
  $('botDel').disabled = bots === 0;
  for (const b of $('livesSeg').children) b.setAttribute('aria-pressed', String(Number(b.dataset.v) === set.lives));
  for (const b of $('paceSeg').children) b.setAttribute('aria-pressed', String(b.dataset.v === set.pace));
  const missing = Math.max(0, MIN_SEATS - players.length);
  $('startNote').textContent = missing ? `+${missing} bot${missing > 1 ? 's' : ''} to fill the ring` : `${players.length} in the ring`;
  $('guestSet').textContent = `${set.lives} ${set.lives === 1 ? 'life' : 'lives'} · ${set.pace} fuse`;
}

function paintMatch(prev, events) {
  $('rule').textContent = MODS[view.mod]?.line || '';
  const me = view.pl[room.selfId];
  const out = Boolean(me && me.out);
  $('heckle').hidden = !(out && view.ph !== 'tally');
  const tally = $('tally');
  if (view.ph === 'tally') {
    if (tally.hidden || prev?.ph !== 'tally') paintTally();
  } else tally.hidden = true;
  if (events.some((e) => e.k === 'boom' && e.v === room.selfId && e.out)) $('heckle').hidden = false;
}

function paintTally() {
  const last = view.last;
  const head = $('tallyHead');
  head.replaceChildren(el('small', '', `Round ${view.round}`));
  if (last) head.append(document.createTextNode(last.v === room.selfId ? (last.out ? 'You are out' : 'You took the blast') : `${nameOf(last.v)} ${last.out ? 'is out' : 'took the blast'}`));
  $('tallyList').replaceChildren(...view.seats.map((id) => {
    const p = view.pl[id];
    const hit = last && last.v === id;
    const li = el('li', `c${p.sg[1]}${hit ? ' hit' : ''}${p.out && !hit ? ' dead' : ''}`);
    li.append(sigilNode(p.sg), el('span', 'nm', id === room.selfId ? `${p.n} (you)` : p.n));
    if (p.out) li.append(el('span', 'st', 'OUT'));
    const pips = el('span', 'pips');
    for (let i = 0; i < view.set.lives; i++) pips.append(el('i', `pip${i < p.l ? '' : hit && i === p.l ? ' lost' : ' gone'}`));
    li.append(pips);
    return li;
  }));
  const bar = $('tallyBar');
  bar.style.animation = 'none';
  void bar.offsetWidth;
  bar.style.animation = `drain ${Math.max(0.3, (view.tN - room.now()) / 1000 || TALLY_MS / 1000)}s linear forwards`;
  $('tally').hidden = false;
  audio.play('tally');
}

function paintResults() {
  const s = view;
  const winner = s.rank[0];
  $('winName').textContent = winner === room.selfId ? 'You win' : s.pl[winner]?.n || '';
  $('rank').replaceChildren(...s.rank.map((id, i) => {
    const p = s.pl[id];
    const li = el('li', `c${p.sg[1]}`);
    li.style.animationDelay = `${0.25 + i * 0.07}s`;
    li.append(el('span', 'pl', String(i + 1)), sigilNode(p.sg), el('span', 'nm', id === room.selfId ? `${p.n} (you)` : p.n));
    li.append(el('span', 'st', `${p.thr} thrown · ${p.hit} hit`));
    return li;
  }));
  const awards = [];
  if (s.best && s.pl[s.best.id]) awards.push(['Closest call', s.pl[s.best.id].n, `${(s.best.ms / 1000).toFixed(2)}s to spare`]);
  const butter = s.seats.map((id) => s.pl[id]).sort((a, b) => b.fum - a.fum)[0];
  if (butter && butter.fum > 0) awards.push(['Butterfingers', butter.n, `${butter.fum} jammed lock${butter.fum > 1 ? 's' : ''}`]);
  if (awards.length < 2) {
    const hot = s.seats.map((id) => s.pl[id]).sort((a, b) => b.thr - a.thr)[0];
    if (hot && hot.thr > 0) awards.push(['Hot hands', hot.n, `${hot.thr} throws`]);
  }
  $('awards').replaceChildren(...awards.slice(0, 2).map(([title, name, note]) => {
    const box = el('div', 'award');
    box.append(el('span', 'lbl', title), el('b', '', name), el('span', '', note));
    return box;
  }));
  const isHost = room.isHost;
  $('resHost').hidden = !isHost;
  $('resGuest').hidden = isHost;
  $('again').querySelector('span').textContent = room.mode === 'solo' ? 'Rematch' : 'Play again';
  $('setup').hidden = room.mode !== 'solo';
  audio.play(winner === room.selfId ? 'win' : s.pl[room.selfId] ? 'sad' : 'win');
  $('results').scrollTop = 0;
}

// The line under the ring. The stage decides what is going on; this words it.
function setPrompt(kind, a, b) {
  const p = $('prompt');
  let text = '';
  let cls = '';
  let sub = '';
  if (kind === 'mod') { text = MODS[a]?.line || 'Get ready'; cls = 'rules'; }
  else if (kind === 'boom') {
    const last = a;
    if (last) { text = last.v === room.selfId ? (last.out ? 'You are out!' : 'You got blasted') : `${nameOf(last.v)} ${last.out ? 'is out!' : 'got blasted'}`; cls = 'bad'; }
  } else if (kind === 'heckle') { text = view?.pl[room.selfId] ? 'You are out. Heckle them' : 'Watching. You are in next match'; cls = 'soft'; }
  else if (kind === 'flick') { text = 'Flick it!'; cls = 'hot'; sub = 'drag toward a player, or tap one'; }
  else if (kind === 'wait') { text = 'Next lock'; }
  else if (kind === 'lock') { text = LOCK_HINT[a] || 'Crack it'; cls = 'pop'; if (b && b.of > 1) sub = `lock ${b.n} of ${b.of}`; }
  else if (kind === 'incoming') { text = 'Incoming!'; cls = 'bad pop'; }
  else if (kind === 'twin') { text = 'Two charges live'; cls = 'soft'; }
  else if (kind === 'holds') { text = view?.mod === 'masked' ? 'Someone has it' : `${nameOf(a)} has it`; cls = 'soft'; }
  p.className = `prompt ${cls}`;
  p.replaceChildren(document.createTextNode(text));
  if (sub) p.append(el('small', '', sub));
}

// ───────────────────────── input ─────────────────────────

const cv = $('cv');
let pointerId = null;
const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.addEventListener('pointerdown', (e) => {
  if (pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
  pointerId = e.pointerId;
  try { cv.setPointerCapture(e.pointerId); } catch { /* fine */ }
  const [x, y] = local(e);
  stage.pointerDown(x, y);
  e.preventDefault();
});
cv.addEventListener('pointermove', (e) => { if (e.pointerId === pointerId) { const [x, y] = local(e); stage.pointerMove(x, y); } });
const release = (e, cancelled) => {
  if (e.pointerId !== pointerId) return;
  pointerId = null;
  const [x, y] = local(e);
  stage.pointerUp(x, y, cancelled);
};
cv.addEventListener('pointerup', (e) => release(e, false));
cv.addEventListener('pointercancel', (e) => release(e, true));
cv.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
window.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
window.addEventListener('keydown', (e) => {
  audio.unlock();
  if (e.target instanceof HTMLInputElement) return;
  if (stage.key(e.code)) e.preventDefault();
  else if (e.code === 'Escape' && screen !== 'menu') askLeave();
});

const tap = (id, fn) => $(id).addEventListener('click', (e) => { audio.unlock(); fn(e); });

tap('sigBtn', () => { avatar.shape = (avatar.shape + 1) % 8; paintIdentity(); audio.play('tick', avatar.shape); });
$('swatches').addEventListener('click', (e) => {
  const sw = e.target.closest('.sw');
  if (!sw) return;
  avatar.col = Number(sw.dataset.col);
  paintIdentity();
  audio.play('ui');
});
tap('solo', playSolo);
tap('host', hostRoom);
tap('join', () => joinRoom($('code').value, $('join')));
tap('joinInvite', () => joinRoom(inviteCode, $('joinInvite')));
tap('notNow', () => { inviteCode = ''; paintMenuMode(); });
$('code').addEventListener('input', () => { const box = $('code'); box.value = box.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('code').blur(); joinRoom($('code').value, $('join')); } });
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('name').blur(); });
tap('howBtn', () => { $('how').hidden = false; audio.play('ui'); });
tap('howClose', () => { $('how').hidden = true; audio.play('back'); });
$('how').addEventListener('click', (e) => { if (e.target === $('how')) $('how').hidden = true; });

tap('snd', () => {
  audio.setOn(!audio.on);
  $('snd').setAttribute('aria-pressed', String(audio.on));
  audio.play('ui');
});
function askLeave() {
  $('confirmNote').textContent = room.mode === 'host' ? 'You are the host. Leaving ends the room for everyone.' : room.mode === 'solo' ? 'This ends the match.' : 'Your seat will be given up.';
  $('confirm').hidden = false;
  audio.play('ui');
}
tap('leave', askLeave);
tap('stay', () => { $('confirm').hidden = true; audio.play('back'); });
tap('go', leaveRoom);

tap('invite', async () => {
  const span = $('invite').querySelector('span');
  const result = await shareInvite({ url: room.inviteUrl(), title: 'Short Fuse', text: `Join my Short Fuse room ${room.code}` });
  span.textContent = result === 'copied' ? 'Link copied' : result === 'shared' ? 'Sent' : 'Share the code';
  setTimeout(() => { span.textContent = 'Invite link'; }, 1800);
});
tap('botAdd', () => room.send({ type: 'bot', op: 'add' }));
tap('botDel', () => room.send({ type: 'bot', op: 'del' }));
$('livesSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { room.send({ type: 'set', lives: Number(b.dataset.v) }); audio.play('ui'); } });
$('paceSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { room.send({ type: 'set', pace: b.dataset.v }); audio.play('ui'); } });
tap('start', () => room.send({ type: 'start' }));
tap('again', () => { room.send({ type: 'again' }); if (room.mode === 'solo') room.send({ type: 'start' }); });
tap('setup', () => room.send({ type: 'again' }));

$('heckle').addEventListener('click', (e) => {
  const b = e.target.closest('.hk');
  if (!b) return;
  audio.unlock();
  if (b.id === 'quake') {
    room.send({ type: 'shake' });
    b.classList.add('cool');
    setTimeout(() => b.classList.remove('cool'), SHAKE_GAP_MS);
  } else room.send({ type: 'taunt', g: Number(b.dataset.g) });
  vibrate(10);
});

// ───────────────────────── boot ─────────────────────────

let inviteCode = roomCodeFromUrl();
function paintMenuMode() {
  $('menuMain').hidden = Boolean(inviteCode);
  $('menuInvite').hidden = !inviteCode;
  $('inviteCode').textContent = inviteCode;
}

$('name').value = savedName.get();
$('snd').setAttribute('aria-pressed', String(audio.on));
paintIdentity();
paintMenuMode();
show('menu');

// A guest who reloads mid-game goes straight back to their seat.
const resume = session.get();
if (resume && typeof resume.code === 'string' && (!inviteCode || inviteCode === resume.code)) {
  if (typeof resume.name === 'string') $('name').value = resume.name;
  if (resume.avatar && Number.isInteger(resume.avatar.shape) && Number.isInteger(resume.avatar.col)) { avatar.shape = resume.avatar.shape; avatar.col = resume.avatar.col; paintIdentity(); }
  joinRoom(resume.code, inviteCode ? $('joinInvite') : $('join'), true);
}

// Handle for the Playwright checks in the README; not used by the game.
globalThis.__fuse = { room, stage, get game() { return game; }, get view() { return view; }, get frames() { return frames; }, get running() { return raf !== 0; }, get screen() { return screen; } };
