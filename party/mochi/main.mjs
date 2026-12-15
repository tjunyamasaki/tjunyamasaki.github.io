// Mochi Bash: screens, input and wiring. The rules live in game.mjs (host
// only); every screen, the host's included, follows the reliable match state.
// The 3D stage is loaded after first paint so the menu shows at once.

import { createRoom, roomCodeFromUrl } from '../shared/net.mjs';
import { keepAwake, shareInvite, buzz, savedName } from '../shared/kit.mjs';
import { createGame, assignFlavours, TARGET_MIN, TARGET_MAX } from './game.mjs';
import { createView, viewFromSim, createFeed } from './view.mjs';
import { FLAVOURS, FACE, mochiCanvas, paintMochi } from './faces.mjs';
import { createAudio } from './audio.mjs';
import { PERSONAS } from './bots.mjs';
import { EV, MAX_BLOBS, arenaRadius } from './sim.mjs';

const $ = (id) => document.getElementById(id);
const app = $('app');
const play = $('play');
const audio = createAudio();
const room = createRoom({ game: 'mochi', maxPlayers: MAX_BLOBS });

let stage = null; // the 3D scene, once loaded
let game = null; // authoritative rules: host and solo only
let match = null; // latest reliable state from the host
let screen = 'menu';
let flavour = 0;
let busy = false;
let launches = 0; // how many times this player has flung, for the tutorial hint
let wakeOff = null;

const view = createView(); // what the stage draws during a match
const idle = createView(); // menu, lobby and podium dioramas
const feed = createFeed(onSimEvent); // guest side snapshot buffer
const aim = { on: false, a: 0, p: 0 };
const extras = { self: -1, aim, idle: true, drop: true, stagger: false, moods: new Int8Array(MAX_BLOBS), podium: false, festive: false, fit: undefined };
let hostRound = -1;
let lastEventId = 0;

// ───────────────────────── helpers ─────────────────────────

const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};
// A guest who reloads mid-game goes straight back to their seat: the room code
// is kept for this tab only (the transport keeps the seat token the same way).
const session = {
  get() { try { return JSON.parse(sessionStorage.getItem('mochi-session') || 'null'); } catch { return null; } },
  set(value) { try { if (value) sessionStorage.setItem('mochi-session', JSON.stringify(value)); else sessionStorage.removeItem('mochi-session'); } catch { /* ignore */ } },
};
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const person = (id) => room.players.find((p) => p.id === id);
const seatIndex = (id) => (match ? match.seats.findIndex((s) => s.id === id) : -1);
const selfSeat = () => seatIndex(room.selfId);
const nameOf = (id) => person(id)?.name || match?.seats.find((s) => s.id === id)?.name || 'Someone';
const inMatch = () => match && (match.phase === 'countdown' || match.phase === 'play' || match.phase === 'roundEnd');
const round2 = (v) => Math.round(v * 100) / 100;

function profile() {
  const typed = $('name').value.replace(/\s+/g, ' ').trim();
  if (typed) savedName.set(typed);
  return { name: typed || FLAVOURS[flavour].name, avatar: { f: flavour } };
}

function pips(score, target, tone, fresh = false) {
  const row = el('span', 'pips');
  row.style.setProperty('--tone', tone);
  for (let i = 0; i < target; i++) {
    const pip = el('i', i < score ? 'on' : '');
    if (fresh && i === score - 1) pip.classList.add('new');
    row.append(pip);
  }
  return row;
}

// ───────────────────────── screens ─────────────────────────

function showScreen(next) {
  if (screen !== next) {
    screen = next;
    app.dataset.screen = next;
    $('menu').hidden = next !== 'menu';
    $('lobby').hidden = next !== 'lobby';
    $('hud').hidden = next !== 'match';
    $('results').hidden = next !== 'results';
    endAim(false);
    stage?.resetCast();
    if (next !== 'menu' && !wakeOff) wakeOff = keepAwake();
    snapNext = true;
  }
  scheduleLayout();
}

// The dioramas are framed inside a gap in the DOM layout, so the stage is laid
// out after the DOM has been filled in, never mid-update.
let snapNext = true;
let layoutQueued = false;
function scheduleLayout() {
  if (layoutQueued) return;
  layoutQueued = true;
  queueMicrotask(() => { layoutQueued = false; layoutStage(snapNext); snapNext = false; });
}

function setError(text) { $('menu-error').textContent = text || ''; }

function setBusy(value, label) {
  busy = value;
  for (const id of ['btn-solo', 'btn-host', 'btn-join', 'btn-go']) $(id).disabled = value;
  $('btn-host').firstElementChild.textContent = value && label === 'host' ? 'Opening…' : 'Host a room';
  $('btn-go').firstElementChild.textContent = value && label === 'join' ? 'Joining…' : 'Join room';
}

// The flavour picker.
function buildFlavours() {
  const wrap = $('flavours');
  FLAVOURS.forEach((f, i) => {
    const button = el('button', 'swatch');
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-label', f.name);
    button.style.setProperty('--tone', f.light);
    button.append(mochiCanvas(i, FACE.IDLE, 38));
    button.addEventListener('click', () => { audio.unlock(); pickFlavour(i, true); });
    wrap.append(button);
  });
}
function pickFlavour(index, byHand) {
  flavour = ((index % FLAVOURS.length) + FLAVOURS.length) % FLAVOURS.length;
  store.set('mochi-flavour', String(flavour));
  [...$('flavours').children].forEach((button, i) => {
    button.setAttribute('aria-checked', String(i === flavour));
    paintMochi(button.firstElementChild, i, i === flavour ? FACE.CHEER : FACE.IDLE, 38);
  });
  $('name').placeholder = FLAVOURS[flavour].name;
  if (byHand) { audio.play('tap'); stage?.poke(0); buzz(8); }
  if (screen === 'menu') layoutIdle();
}

// ───────────────────────── lobby ─────────────────────────

function botCount() { return room.players.filter((p) => p.bot).length; }

function addBot() {
  const players = room.players;
  if (players.length >= MAX_BLOBS) return;
  const usedNames = new Set(players.map((p) => String(p.name).trim().toLowerCase()));
  const usedFlavours = new Set(Object.values(assignFlavours(players)));
  let persona = PERSONAS.findIndex((p) => !usedNames.has(p.name.toLowerCase()));
  if (persona < 0) persona = Math.floor(Math.random() * PERSONAS.length);
  let f = Math.floor(Math.random() * FLAVOURS.length);
  for (let k = 0; k < FLAVOURS.length && usedFlavours.has(f); k++) f = (f + 1) % FLAVOURS.length;
  room.addBot({ name: PERSONAS[persona].name, avatar: { f, b: persona } });
}
function removeBot() {
  const bots = room.players.filter((p) => p.bot);
  if (bots.length) room.remove(bots[bots.length - 1].id);
}

function renderLobby() {
  if (screen !== 'lobby') return;
  const players = room.players;
  const flavours = assignFlavours(players);
  const solo = room.mode === 'solo';
  $('code-label').textContent = solo ? 'Practice table' : 'Room code';
  $('room-code').textContent = solo ? 'SOLO' : (room.code || '-----');
  $('btn-invite').hidden = solo;
  const list = $('roster');
  list.replaceChildren(...players.map((p) => {
    const li = el('li', `${p.id === room.selfId ? 'me' : ''} ${p.connected ? '' : 'off'}`);
    li.append(mochiCanvas(flavours[p.id], p.connected ? FACE.IDLE : FACE.BLINK, 40), el('span', 'who', p.name));
    if (p.host) li.append(el('span', 'tag', 'Host'));
    else if (p.bot) li.append(el('span', 'tag bot', 'Bot'));
    else if (!p.connected) li.append(el('span', 'tag zzz', 'Away'));
    if (room.isHost && !p.host) {
      const kick = el('button', 'kick');
      kick.type = 'button';
      kick.setAttribute('aria-label', `Remove ${p.name}`);
      kick.addEventListener('click', () => { audio.play('back'); room.remove(p.id); });
      li.append(kick);
    }
    return li;
  }));
  for (let i = players.length; i < Math.max(4, Math.min(MAX_BLOBS, Math.ceil(players.length / 4) * 4)); i++) list.append(el('li', 'empty'));
  $('host-controls').hidden = !room.isHost;
  $('guest-wait').hidden = room.isHost;
  if (!room.isHost) $('guest-wait').lastChild.textContent = `Waiting for the host · first to ${match?.target ?? 3}`;
  $('bots-count').textContent = String(botCount());
  $('bots-less').disabled = botCount() === 0;
  $('bots-more').disabled = players.length >= MAX_BLOBS;
  const target = match?.target ?? 3;
  $('wins-count').textContent = String(target);
  $('wins-less').disabled = target <= TARGET_MIN;
  $('wins-more').disabled = target >= TARGET_MAX;
  $('btn-start').disabled = players.length < 2;
  $('btn-start').firstElementChild.textContent = players.length < 2 ? 'Need 2 mochi' : 'Start the bash';
  layoutIdle();
}

// ───────────────────────── match HUD ─────────────────────────

function renderHud() {
  if (!match || screen !== 'match') return;
  const players = room.players;
  const out = new Set(match.out.map((o) => o.id));
  $('bar-label').replaceChildren(el('b', '', `Round ${match.round} · first to ${match.target}`));
  $('chips').replaceChildren(...match.seats.map((seat) => {
    const p = players.find((q) => q.id === seat.id);
    const away = !p || !p.connected;
    const won = match.phase === 'roundEnd' && match.winner === seat.id;
    const chip = el('div', `chip ${seat.id === room.selfId ? 'me' : ''} ${out.has(seat.id) ? 'out' : ''} ${away ? 'off' : ''} ${won ? 'won' : ''}`);
    const face = won ? FACE.CHEER : out.has(seat.id) ? FACE.FLAT : away ? FACE.BLINK : FACE.IDLE;
    chip.append(mochiCanvas(seat.f, face, 36), pips(match.scores[seat.id] || 0, match.target, FLAVOURS[seat.f].base, won));
    chip.title = seat.name;
    return chip;
  }));
  renderHint();
}

function renderHint() {
  const hint = $('hint');
  let text = '';
  const me = selfSeat();
  if (match && screen === 'match') {
    if (me < 0) text = 'You are in from the next round';
    else if (match.out.some((o) => o.id === room.selfId) && match.phase === 'play') text = 'Out! Tap the table to flick sesame seeds';
    else if (launches < 3 && match.phase !== 'roundEnd') text = 'Drag back anywhere, let go to fling';
  }
  hint.classList.toggle('show', Boolean(text));
  if (text && hint.dataset.text !== text) { hint.dataset.text = text; hint.replaceChildren(el('b', '', text)); }
}

function toast(outEntry) {
  const seat = match.seats.find((s) => s.id === outEntry.id);
  if (!seat) return;
  const node = el('div', 'toast');
  const by = outEntry.by ? match.seats.find((s) => s.id === outEntry.by) : null;
  if (by) node.append(mochiCanvas(by.f, FACE.SMUG, 26), el('span', '', by.id === room.selfId ? 'You' : by.name), el('em', '', 'bashed'), el('span', '', seat.id === room.selfId ? 'you' : seat.name), mochiCanvas(seat.f, FACE.DIZZY, 26));
  else node.append(mochiCanvas(seat.f, FACE.SCREAM, 26), el('span', '', seat.id === room.selfId ? 'You' : seat.name), el('em', '', outEntry.left ? 'left' : 'slipped off'));
  const wrap = $('toasts');
  wrap.append(node);
  while (wrap.children.length > 3) wrap.firstElementChild.remove();
  setTimeout(() => node.remove(), 2700);
}

function scoreRows(target, fresh) {
  const seats = [...match.seats].sort((a, b) => (match.scores[b.id] || 0) - (match.scores[a.id] || 0));
  return seats.map((seat, i) => {
    const li = el('li', seat.id === room.selfId ? 'me' : '');
    const who = el('span', 'who', seat.name);
    if (seat.id === room.selfId) who.append(el('small', '', 'you'));
    li.append(el('span', 'rank', String(i + 1)), mochiCanvas(seat.f, seat.id === fresh ? FACE.CHEER : FACE.IDLE, seats.length > 5 ? 28 : 34), who,
      pips(match.scores[seat.id] || 0, target, FLAVOURS[seat.f].base, seat.id === fresh));
    return li;
  });
}

function showScorecard() {
  const winner = match.seats.find((s) => s.id === match.winner);
  if (!winner) return;
  const mine = winner.id === room.selfId;
  $('score-pic').replaceChildren(mochiCanvas(winner.f, FACE.CHEER, 52));
  $('score-title').textContent = mine ? 'You take the round!' : `${winner.name} takes the round!`;
  const best = Math.max(...Object.values(match.scores));
  $('score-sub').textContent = match.decided ? 'That is the match!' : best === match.target - 1 ? 'Match point' : `First to ${match.target} wins`;
  const rows = $('score-rows');
  rows.classList.toggle('dense', match.seats.length > 5);
  rows.replaceChildren(...scoreRows(match.target, winner.id));
  const bar = $('score-timer');
  const left = Math.max(300, match.nextAt - room.now());
  bar.style.transition = 'none';
  bar.style.transform = 'scaleX(1)';
  void bar.offsetWidth;
  bar.style.transition = `transform ${left}ms linear`;
  bar.style.transform = 'scaleX(0)';
  $('scorecard').classList.add('show');
  $('hud').classList.add('scoring');
}

let bannerKey = '';
function updateBanner() {
  let key = '';
  if (match && screen === 'match' && (match.phase === 'countdown' || match.phase === 'play')) {
    const left = match.rs.goAt - room.now();
    if (left > 3000) key = 'intro';
    else if (left > 0) key = String(Math.ceil(left / 1000));
    else if (left > -900) key = 'go';
  }
  if (key === bannerKey) return;
  bannerKey = key;
  const banner = $('banner');
  const big = banner.lastElementChild;
  banner.classList.remove('tick', 'go');
  if (!key) { banner.classList.remove('show'); return; }
  const leader = Math.max(0, ...Object.values(match.scores));
  banner.firstElementChild.textContent = leader === match.target - 1 && match.target > 1 ? `Round ${match.round} · match point` : `Round ${match.round}`;
  banner.classList.add('show');
  if (key === 'intro') { big.textContent = ''; return; }
  big.textContent = key === 'go' ? 'Bash!' : key;
  void big.offsetWidth; // restart the pop
  banner.classList.add(key === 'go' ? 'go' : 'tick');
  audio.play(key === 'go' ? 'go' : 'count');
  if (key === 'go') { buzz(30); setTimeout(() => { if (bannerKey === 'go' || bannerKey === '') banner.classList.remove('show'); }, 900); }
}

// ───────────────────────── results ─────────────────────────

function renderResults() {
  const standings = match?.standings || [];
  const champ = standings[0];
  $('champ-name').textContent = champ ? (champ.id === room.selfId ? 'You win!' : `${champ.name} wins!`) : 'Game over';
  const list = $('standings');
  list.classList.toggle('dense', standings.length > 4);
  list.replaceChildren(...standings.map((s, i) => {
    const li = el('li', s.id === room.selfId ? 'me' : '');
    const who = el('span', 'who', s.name);
    if (s.id === room.selfId) who.append(el('small', '', 'you'));
    const stat = el('span', 'stat');
    const wins = el('b', '', String(s.wins));
    const bashes = el('b', '', String(s.bashes));
    stat.append(wins, s.wins === 1 ? ' win · ' : ' wins · ', bashes, s.bashes === 1 ? ' bash' : ' bashes');
    li.append(el('span', 'rank', String(i + 1)), mochiCanvas(s.f, i === 0 ? FACE.CHEER : i === standings.length - 1 && standings.length > 2 ? FACE.DIZZY : FACE.IDLE, standings.length > 4 ? 28 : 34), who, stat);
    return li;
  }));
  $('btn-again').hidden = !room.isHost;
  $('results-wait').hidden = room.isHost;
  layoutIdle();
}

// ───────────────────────── the diorama behind menus ─────────────────────────

const PODIUM = [[0, 1.75, -0.25], [-2.3, 1.15, 0.15], [2.3, 0.75, 0.15]];

function place(i, x, y, z) {
  const b = idle.blobs[i];
  b.x = x; b.y = y; b.z = z; b.vx = 0; b.vz = 0;
  b.alive = true; b.falling = false; b.gone = false; b.stun = false; b.dash = false; b.big = false; b.hot = false; b.cd = 0; b.aimP = 0;
}

function layoutIdle() {
  if (!stage || screen === 'match') return;
  extras.moods.fill(0);
  let cast = [];
  if (screen === 'menu') {
    cast = [flavour, (flavour + 3) % 8, (flavour + 5) % 8];
    place(0, 0, 0, 0.55); place(1, -1.55, 0, -0.75); place(2, 1.55, 0, -0.75);
    idle.count = 3;
    extras.moods[0] = 1;
    stage.setArena(1);
  } else if (screen === 'lobby') {
    const players = room.players;
    const flavours = assignFlavours(players);
    cast = players.map((p) => flavours[p.id]);
    const n = players.length;
    const front = n <= 4 ? n : Math.ceil(n / 2);
    players.forEach((p, i) => {
      const row = i < front ? 0 : 1;
      const k = row ? i - front : i;
      const count = row ? n - front : front;
      place(i, (k - (count - 1) / 2) * 1.55, 0, n <= 4 ? 0.3 : (row ? -0.75 : 0.95));
    });
    idle.count = n;
    stage.setArena(1);
  } else if (screen === 'results') {
    const standings = match?.standings || [];
    cast = standings.map((s) => s.f);
    standings.slice(0, MAX_BLOBS).forEach((s, i) => {
      if (i < 3) place(i, PODIUM[i][0], PODIUM[i][1], PODIUM[i][2]);
      else { const rest = standings.length - 3; place(i, (i - 3 - (rest - 1) / 2) * 1.4, 0, 2.15); }
      extras.moods[i] = i === 0 ? 1 : i === standings.length - 1 && standings.length > 2 ? 3 : i === 1 ? 2 : 0;
    });
    idle.count = Math.min(MAX_BLOBS, standings.length);
    stage.setArena(1);
  }
  idle.round = -1;
  idle.time = 0;
  stage.setCast(cast);
}

// Must match the side-docked layout in style.css.
const sideways = matchMedia('(min-aspect-ratio: 5/4) and (max-height: 620px)');

function layoutStage(snap = false) {
  if (!stage) return;
  const w = app.clientWidth;
  const h = app.clientHeight;
  stage.resize(w, h);
  if (screen === 'match') {
    const top = Math.min(126, h * 0.19);
    // Between rounds the scoreboard slides up: lift the table clear of it.
    const card = $('scorecard');
    const foot = Math.min(70, h * 0.1);
    if (match?.phase === 'roundEnd' && sideways.matches) {
      // Wide screens dock the scoreboard on the right: keep the table beside it.
      stage.setFrame({ x: 0, y: top, w: w - card.offsetWidth - 24, h: h - top - foot }, 5, { top: 2.4, bottom: 1.1, snap });
      return;
    }
    const sheet = match?.phase === 'roundEnd' ? Math.min(h * 0.45, card.offsetHeight + 6) : 0;
    stage.setFrame({ x: 0, y: top, w, h: h - top - Math.max(sheet, foot) }, 5, { top: sheet ? 3.3 : 2.4, bottom: sheet ? 0.6 : 1.1, snap });
    return;
  }
  const win = $(`${screen}-window`);
  let rect = win.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) {
    // Side-by-side layouts hide the window: use the space beside the panel.
    const col = win.parentElement.getBoundingClientRect();
    rect = { left: 0, top: screen === 'menu' ? 78 : 56, width: Math.max(80, col.left - 8), height: h - (screen === 'menu' ? 92 : 70) };
  }
  const radius = screen === 'menu' ? 2.15 : screen === 'lobby' ? (room.players.length > 4 ? 3.1 : 2.9) : 3.5;
  stage.setFrame({ x: rect.left, y: rect.top, w: rect.width, h: rect.height }, radius, { top: screen === 'results' ? 3.4 : 2.0, bottom: screen === 'results' ? 1.6 : 0.4, snap });
  layoutIdle();
}

// ───────────────────────── match state from the host ─────────────────────────

function applyMatch(next) {
  const prev = match;
  match = next;
  if (room.mode === 'solo' && next.phase === 'lobby') { room.send({ t: 'start' }); return; }
  const wasInMatch = prev && (prev.phase === 'countdown' || prev.phase === 'play' || prev.phase === 'roundEnd');
  if (next.phase === 'lobby') {
    showScreen('lobby');
    renderLobby();
    return;
  }
  if (next.phase === 'matchEnd') {
    $('scorecard').classList.remove('show'); $('hud').classList.remove('scoring');
    showScreen('results');
    renderResults();
    if (prev?.phase !== 'matchEnd') { audio.play('fanfare'); buzz([30, 60, 30, 60, 80]); }
    return;
  }
  const newRound = !wasInMatch || prev.round !== next.round || screen !== 'match';
  if (newRound) {
    showScreen('match');
    stage?.setArena(next.rs.rings, next.rs.fallAt);
    stage?.setCast(next.seats.map((s) => s.f));
    stage?.resetCast();
    extras.drop = next.phase === 'countdown';
    $('toasts').replaceChildren();
    $('scorecard').classList.remove('show'); $('hud').classList.remove('scoring');
    lastEventId = 0;
    hostRound = next.round;
  }
  if (next.phase === 'play') extras.drop = false;
  // Knockouts since the last state.
  const before = !newRound && prev ? prev.out.length : (next.phase === 'countdown' ? 0 : next.out.length);
  for (let i = before; i < next.out.length; i++) {
    toast(next.out[i]);
    if (next.out[i].id === room.selfId) { buzz([40, 40, 80]); endAim(false); }
  }
  if (next.phase === 'roundEnd' && prev?.phase !== 'roundEnd') {
    showScorecard();
    scheduleLayout();
    audio.play(next.winner === room.selfId ? 'roundWin' : 'roundLose');
    const w = seatIndex(next.winner);
    setTimeout(() => stage?.cheerBurst(w), 200);
    endAim(false);
  }
  renderHud();
}

function onSimEvent(type, a, b, c, d, e) {
  stage?.event(type, a, b, c, d, e);
  const me = selfSeat();
  if (me < 0) return;
  if (type === EV.HIT && (d === me || e === me)) buzz(Math.min(30, 6 + c * 2));
  else if (type === EV.LAUNCH && a === me) { launches++; if (launches === 3) renderHint(); }
  else if (type === EV.SLAM) buzz(45);
}

// ───────────────────────── input: the slingshot ─────────────────────────

let aimPointer = null;
let originX = 0;
let originY = 0;
let lastAimSent = 0;
let aimShared = false;
let keyCharge = -1; // keyboard charge, -1 when space is up
const DEAD = 10;
const thumb = $('thumb');
const maxDrag = () => Math.max(72, Math.min(118, Math.min(app.clientWidth, app.clientHeight) * 0.27));

function canAim() {
  const me = selfSeat();
  return match && screen === 'match' && me >= 0 && me < view.count && view.blobs[me].alive && (match.phase === 'countdown' || match.phase === 'play');
}

function shareAim(force) {
  if (room.mode === 'solo') return;
  const now = performance.now();
  if (!force && now - lastAimSent < 80) return;
  lastAimSent = now;
  aimShared = aim.on;
  room.send({ t: 'aim', a: round2(aim.a), p: aim.on ? round2(aim.p) : 0 }, { fast: aim.on });
}

function endAim(fire) {
  const was = aim.on;
  if (fire && was && aim.p >= 0.04 && match?.phase === 'play' && room.now() >= match.rs.goAt) {
    const me = selfSeat();
    if (view.blobs[me].cd < 0.45 && !view.blobs[me].stun) {
      room.send({ t: 'go', a: round2(aim.a), p: round2(aim.p) });
      stage?.predictLaunch(me, aim.p);
      audio.play('launch', aim.p, me);
      buzz(10);
      aimShared = false; // the host clears the aim when it fires
    } else audio.play('fizz');
  }
  aim.on = false;
  aim.p = 0;
  aimPointer = null;
  keyCharge = -1;
  thumb.classList.remove('show');
  if (aimShared) shareAim(true);
}

play.addEventListener('pointerdown', (event) => {
  audio.unlock();
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (!match || screen !== 'match') return;
  const me = selfSeat();
  if (me < 0 || me >= view.count) return;
  if (canAim()) {
    if (aimPointer !== null) return; // a second finger does nothing
    aimPointer = event.pointerId;
    originX = event.clientX;
    originY = event.clientY;
    try { play.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    thumb.style.transform = `translate3d(${originX}px, ${originY}px, 0)`;
    thumb.lastElementChild.style.transform = 'translate3d(0, 0, 0)';
    thumb.classList.add('show');
  } else if (!view.blobs[me].alive && match.phase === 'play' && stage) {
    const point = stage.groundPoint(event.clientX, event.clientY);
    if (point) room.send({ t: 'seed', x: round2(point.x), z: round2(point.z) });
  }
});
play.addEventListener('pointermove', (event) => {
  if (event.pointerId !== aimPointer || !stage) return;
  const dx = event.clientX - originX;
  const dy = event.clientY - originY;
  const dist = Math.hypot(dx, dy);
  const max = maxDrag();
  if (dist > DEAD && canAim()) {
    aim.on = true;
    aim.a = stage.aimAngle(dx, dy);
    aim.p = Math.min(1, (dist - DEAD) / (max - DEAD));
    shareAim(false);
  } else if (aim.on) {
    aim.on = false;
    shareAim(true);
  }
  const k = dist > max ? max / dist : 1;
  thumb.lastElementChild.style.transform = `translate3d(${dx * k}px, ${dy * k}px, 0)`;
});
const release = (event) => {
  if (event.pointerId !== aimPointer) return;
  endAim(event.type === 'pointerup');
};
play.addEventListener('pointerup', release);
play.addEventListener('pointercancel', release);
play.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('gesturestart', (event) => event.preventDefault());
document.addEventListener('dblclick', (event) => event.preventDefault());

// Keyboard: arrows or WASD to point, hold space to charge, release to fling.
const keys = new Set();
let keyDirX = 0;
let keyDirY = -1;
const KEY_DIRS = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (event.code === 'Escape') { closeDialogs(); return; }
  if (screen !== 'match' || event.repeat) { if (screen === 'match' && (event.code === 'Space' || event.code in KEY_DIRS)) event.preventDefault(); return; }
  if (event.code in KEY_DIRS) { keys.add(event.code); event.preventDefault(); } else if (event.code === 'Space') {
    event.preventDefault();
    audio.unlock();
    if (canAim() && aimPointer === null) keyCharge = 0;
  }
});
addEventListener('keyup', (event) => {
  keys.delete(event.code);
  if (event.code === 'Space' && keyCharge >= 0) endAim(true);
});
function updateKeys(dt) {
  let x = 0;
  let y = 0;
  for (const code of keys) { x += KEY_DIRS[code][0]; y += KEY_DIRS[code][1]; }
  if (x || y) { keyDirX = x; keyDirY = y; }
  if (keyCharge < 0 || !stage) return;
  if (!canAim()) { endAim(false); return; }
  keyCharge = Math.min(1, keyCharge + dt * 1.5);
  aim.on = true;
  aim.a = stage.aimAngle(-keyDirX, -keyDirY);
  aim.p = Math.max(0.08, keyCharge);
  shareAim(false);
}

// ───────────────────────── frame loop ─────────────────────────

let raf = 0;
let lastFrame = 0;
let frames = 0;

function frame(t) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (t - lastFrame) / 1000 || 0.016);
  lastFrame = t;
  frames++;
  if (game) game.tick();
  if (!stage) return;
  if (screen === 'match' && match) {
    updateKeys(dt);
    extras.idle = false;
    extras.podium = false;
    extras.festive = false;
    extras.stagger = true;
    extras.self = selfSeat();
    extras.moods.fill(0);
    if (match.phase === 'roundEnd') { const w = seatIndex(match.winner); if (w >= 0) extras.moods[w] = 1; }
    if (game) {
      if (game.sim && game.state.round === match.round) {
        viewFromSim(view, game.sim, match.round, game.alpha());
        if (hostRound !== match.round) { hostRound = match.round; lastEventId = 0; }
        const recent = game.recent;
        for (let i = 0; i < recent.length; i++) {
          const e = recent[i];
          if (e.id > lastEventId) { lastEventId = e.id; onSimEvent(e.type, e.a, e.b, e.c, e.d, e.e); }
        }
      } else view.count = 0;
    } else {
      feed.sample(view, performance.now());
      if (!view.active || view.round !== match.round) view.count = 0;
    }
    if (aim.on && !canAim()) endAim(false);
    stage.render(view, dt, extras);
    updateBanner();
  } else {
    extras.idle = true;
    extras.drop = true;
    extras.stagger = screen !== 'lobby';
    extras.self = -1;
    extras.podium = screen === 'results';
    extras.festive = screen === 'results';
    stage.render(idle, dt, extras);
    if (bannerKey) updateBanner();
  }
}

function startLoop() { if (!raf && !document.hidden) { lastFrame = performance.now(); raf = requestAnimationFrame(frame); } }
function stopLoop() { cancelAnimationFrame(raf); raf = 0; }
document.addEventListener('visibilitychange', () => { if (document.hidden) stopLoop(); else startLoop(); });
// A hidden host tab gets no animation frames: keep the rules ticking (coarsely) so guests are not frozen.
setInterval(() => { if (game && document.hidden) game.tick(90); }, 250);

// ───────────────────────── room wiring ─────────────────────────

function beginHosting() {
  game = createGame({
    now: () => room.now(),
    roster: () => room.players,
    publish: (state) => room.broadcast(state),
    // Snapshots go to guests only: the host draws straight from its own sim.
    fast: (snap) => { if (room.mode === 'host') room.broadcast(snap, { fast: true, except: room.selfId }); },
  });
  hostRound = -1;
  game.publishNow();
}

async function leaveRoom(message) {
  session.set(null);
  game = null;
  match = null;
  feed.reset();
  launches = 0;
  closeDialogs();
  await room.leave();
  $('net-pill').hidden = true;
  showScreen('menu');
  setError(message || '');
  setBusy(false);
}

room.on('intent', (msg, from) => game?.intent(msg, from));
room.on('state', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 's') feed.push(msg, performance.now());
  else if (msg.t === 'm') applyMatch(msg);
});
room.on('join', () => {
  // Bots make room for people: at most eight mochi on the table.
  const players = room.players;
  if (players.length > MAX_BLOBS) removeBot();
  audio.play('join');
  game?.publishNow();
});
room.on('rejoin', () => game?.publishNow());
room.on('leave', () => audio.play('leave'));
room.on('roster', () => {
  game?.rosterChanged();
  if (screen === 'lobby') renderLobby();
  else if (screen === 'match') renderHud();
});
room.on('status', (state) => { $('net-pill').hidden = state !== 'reconnecting'; });
room.on('close', (reason) => {
  session.set(null);
  $('menu-main').hidden = false;
  $('join-form').hidden = true;
  game = null; match = null; feed.reset();
  closeDialogs();
  $('net-pill').hidden = true;
  showScreen('menu');
  setError(reason || 'The room closed.');
  setBusy(false);
});

// ───────────────────────── buttons ─────────────────────────

const press = (id, fn) => $(id).addEventListener('click', (event) => { audio.unlock(); audio.play('tap'); fn(event); });

press('btn-solo', () => {
  if (busy) return;
  setError('');
  launches = 0;
  room.solo(profile());
  for (let i = 0; i < 3; i++) addBot();
  beginHosting();
});
press('btn-host', async () => {
  if (busy) return;
  setError('');
  setBusy(true, 'host');
  try {
    await room.host(profile());
    setBusy(false);
    beginHosting();
  } catch (error) {
    setBusy(false);
    setError(error?.message || 'Could not open a room.');
  }
});
press('btn-join', () => {
  setError('');
  $('menu-main').hidden = true;
  $('join-form').hidden = false;
  $('code').focus({ preventScroll: true });
});
press('btn-join-back', () => { $('menu-main').hidden = false; $('join-form').hidden = true; setError(''); });
$('code').addEventListener('input', () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
async function joinRoom(code, who) {
  if (busy) return;
  setError('');
  setBusy(true, 'join');
  try {
    await room.join(code, who);
    session.set({ code: room.code, name: who.name, f: who.avatar.f });
    setBusy(false);
    $('code').blur();
    if (!match) { showScreen('lobby'); renderLobby(); }
  } catch (error) {
    session.set(null);
    setBusy(false);
    setError(error?.message || 'Could not join that room.');
  }
}
$('join-form').addEventListener('submit', (event) => {
  event.preventDefault();
  audio.unlock();
  joinRoom($('code').value, profile());
});
$('name').addEventListener('change', () => { const v = $('name').value.trim(); if (v) savedName.set(v); });
$('name').addEventListener('keydown', (event) => { if (event.key === 'Enter') $('name').blur(); });

press('btn-invite', async () => {
  const label = $('btn-invite').firstElementChild;
  const result = await shareInvite({ url: room.inviteUrl(), title: 'Mochi Bash', text: `Join my Mochi Bash table: ${room.code}` });
  label.textContent = result === 'copied' ? 'Link copied!' : result === 'shared' ? 'Sent!' : 'Share the code';
  setTimeout(() => { label.textContent = 'Invite'; }, 1800);
});
press('bots-more', () => addBot());
press('bots-less', () => removeBot());
press('wins-more', () => room.send({ t: 'cfg', target: (match?.target ?? 3) + 1 }));
press('wins-less', () => room.send({ t: 'cfg', target: (match?.target ?? 3) - 1 }));
press('btn-start', () => room.send({ t: 'start' }));
press('btn-again', () => room.send({ t: 'again' }));
press('btn-quit', () => leaveRoom());

function closeDialogs() { $('dlg-leave').hidden = true; $('dlg-how').hidden = true; }
press('btn-leave', () => {
  if (screen === 'menu') return;
  $('leave-text').textContent = room.mode === 'host' ? 'You are the host: this closes the room for everyone.' : 'Your mochi will roll away.';
  $('dlg-leave').hidden = false;
});
press('leave-no', closeDialogs);
press('leave-yes', () => leaveRoom());
press('btn-how', () => {
  const pics = { drag: [0, FACE.STRAIN], bash: [3, FACE.SHOUT], crumble: [1, FACE.PANIC], seed: [6, FACE.POUT] };
  for (const node of document.querySelectorAll('.how-pic')) {
    if (!node.firstChild) { const [f, face] = pics[node.dataset.pic]; node.append(mochiCanvas(f, face, 44, { ghost: node.dataset.pic === 'seed' })); }
  }
  $('dlg-how').hidden = false;
});
press('how-ok', closeDialogs);
for (const dialog of document.querySelectorAll('.dialog')) dialog.addEventListener('click', (event) => { if (event.target === dialog) closeDialogs(); });

function syncSound() {
  $('btn-sound').setAttribute('aria-pressed', String(audio.enabled));
  $('btn-sound').setAttribute('aria-label', audio.enabled ? 'Sound on' : 'Sound off');
}
$('btn-sound').addEventListener('click', () => { audio.setEnabled(!audio.enabled); syncSound(); audio.play('tap'); });
addEventListener('pointerdown', () => audio.unlock(), { passive: true });

// ───────────────────────── boot ─────────────────────────

buildFlavours();
const storedFlavour = Number.parseInt(store.get('mochi-flavour') ?? '', 10);
pickFlavour(Number.isInteger(storedFlavour) ? storedFlavour : Math.floor(Math.random() * FLAVOURS.length), false);
$('name').value = savedName.get();
syncSound();

const invited = roomCodeFromUrl();
const resume = session.get();
if (resume && typeof resume.code === 'string' && (!invited || invited === resume.code)) {
  // This tab was in a room a moment ago (a reload, most likely): walk back in.
  if (Number.isInteger(resume.f)) pickFlavour(resume.f, false);
  $('code').value = resume.code;
  $('menu-main').hidden = true;
  $('join-form').hidden = false;
  joinRoom(resume.code, { name: String(resume.name || ''), avatar: { f: flavour } });
} else if (invited) {
  $('code').value = invited;
  $('menu-main').hidden = true;
  $('join-form').hidden = false;
  $('btn-join-back').textContent = 'Play solo or host instead';
}

const resizes = new ResizeObserver(scheduleLayout);
resizes.observe(app);
for (const id of ['menu-window', 'lobby-window', 'results-window']) resizes.observe($(id));

import('./scene.mjs').then(({ createStage }) => {
  stage = createStage($('stage'), { sound: (name, a, b) => audio.play(name, a, b) });
  layoutStage(true);
  if (inMatch()) {
    stage.setArena(match.rs.rings, match.rs.fallAt);
    stage.setCast(match.seats.map((s) => s.f));
  }
  startLoop();
  requestAnimationFrame(() => app.classList.add('stage-ready'));
}).catch((error) => {
  console.error(error);
  setError('This device could not start the 3D view (WebGL is needed).');
});

// A small handle for tests and tuning; harmless in play.
globalThis.__mochi = {
  room,
  get game() { return game; },
  get match() { return match; },
  get view() { return view; },
  get stage() { return stage; },
  get frames() { return frames; },
  get running() { return raf !== 0; },
  get screen() { return screen; },
};
