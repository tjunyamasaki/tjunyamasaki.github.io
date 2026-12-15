// Don't Wake Grumbo: the browser side. Wires the shared party transport to the
// host logic (game.mjs) and draws everything from the state the host sends.

import { createRoom, roomCodeFromUrl } from '../shared/net.mjs';
import { keepAwake, shareInvite, buzz, savedName } from '../shared/kit.mjs';
import { TUNING, TEMPERAMENTS } from './tuning.mjs';
import { createHost, assignLooks, THIEF_COUNT } from './game.mjs';
import { stepAt, stateAt } from './script.mjs';
import { makeRng } from './rules.mjs';
import { createScene } from './scene.mjs';
import { createAudio } from './audio.mjs';
import { makeGrain, cut, seeded, INK } from './paper.mjs';
import * as art from './art.mjs';
import { THIEVES } from './art.mjs';

const $ = (id) => document.getElementById(id);
const book = $('book');
const SEAT_KEY = 'grumbo-seat';
const LOOK_KEY = 'grumbo-look';
const store = {
  get(area, key) { try { return globalThis[area].getItem(key); } catch { return null; } },
  set(area, key, value) { try { globalThis[area].setItem(key, value); } catch { /* storage refused */ } },
  del(area, key) { try { globalThis[area].removeItem(key); } catch { /* storage refused */ } },
};
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NUMBER = ['no', 'one', 'two', 'three', 'four', 'five'];

// ───────────────────────── paper, picture, sound ─────────────────────────

const grain = makeGrain(256, 11);
document.documentElement.style.setProperty('--grain', `url(${grain})`);
$('gz-img').setAttribute('href', grain);
{
  // the torn top edge of the text page
  const rnd = seeded(5); const pts = [[0, 12]];
  for (let x = 0; x <= 400; x += 7 + rnd() * 9) pts.push([x, 2 + rnd() * 5 + (rnd() < 0.15 ? 3 : 0)]);
  pts.push([400, 12]);
  $('page-edge').innerHTML = `<svg viewBox="0 0 400 12" preserveAspectRatio="none"><path d="${cut(pts, 9, 0.6)}" fill="${INK.paper}"/><path d="${cut(pts, 9, 0.6)}" fill="url(#gz)"/></svg>`;
}

const audio = createAudio();
const scene = createScene($('scene'), { sfx: (name, ...args) => audio.play(name, ...args) });
const room = createRoom({ game: 'grumbo', maxPlayers: TUNING.MAX_PLAYERS });
keepAwake();

let host = null; // the rules, on the host's phone only
let snap = null; // the latest state from the host: the only thing drawn
let mine = null; // { round, choice }: my own locked-in choice, sent back to me alone
let screen = 'menu';
let look = Number(store.get('localStorage', LOOK_KEY)) || 0;
if (!(look >= 0 && look < THIEF_COUNT)) look = 0;
let draft = { grab: null, trick: null, target: null };
let seatsKey = '';
let chooseKey = '';
let playback = { key: 0, next: 0, timer: 0, tallyTimer: 0 };
let timerTick = 0;
let leafOpen = false;
let leafTimer = 0;
let toastTimer = 0;
let busy = false;

// ───────────────────────── small UI helpers ─────────────────────────

function setScreen(name) {
  if (screen === name) return;
  screen = name;
  book.dataset.screen = name;
  $('results').hidden = name !== 'results';
  scene.el.classList.toggle('lobby', name === 'lobby' || name === 'menu');
  if (name !== 'match') { $('sign').hidden = true; $('ribbon').hidden = true; scene.setDawn(false); }
}

function showPane(name) {
  for (const pane of document.querySelectorAll('.pane')) pane.hidden = pane.id !== `pane-${name}`;
}

function toast(text, { calm = false, ms = 0 } = {}) {
  clearTimeout(toastTimer);
  const el = $('toast');
  if (!text) { el.hidden = true; return; }
  el.textContent = text;
  el.classList.toggle('calm', calm);
  el.hidden = false;
  if (ms) toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

function dialog(html, wire) {
  const veil = $('veil');
  $('dialog').innerHTML = html;
  veil.hidden = false;
  const close = () => { veil.hidden = true; $('dialog').innerHTML = ''; };
  wire?.($('dialog'), close);
  return close;
}
$('veil').addEventListener('pointerdown', (event) => { if (event.target === $('veil')) $('veil').hidden = true; });

function leafShow(html, { sound = true } = {}) {
  clearTimeout(leafTimer);
  const turn = $('turn'); const leaf = $('leaf');
  $('leaf-body').innerHTML = html;
  turn.hidden = false;
  leaf.classList.remove('out');
  if (!leafOpen) {
    leaf.classList.remove('in');
    void leaf.offsetWidth;
    leaf.classList.add('in');
    if (sound) audio.play('page');
  }
  leafOpen = true;
}
function leafHide() {
  if (!leafOpen) return;
  leafOpen = false;
  const leaf = $('leaf');
  leaf.classList.remove('in');
  leaf.classList.add('out');
  audio.play('page');
  clearTimeout(leafTimer);
  leafTimer = setTimeout(() => { if (!leafOpen) { $('turn').hidden = true; leaf.classList.remove('out'); } }, 560);
}

const bust = (lookIndex) => art.svg(art.thief(lookIndex));
const seatOf = (id) => snap?.seats?.find((s) => s.id === id);
const nameOf = (id) => seatOf(id)?.name ?? room.players.find((p) => p.id === id)?.name ?? 'Somebody';
const amSeated = () => Boolean(seatOf(room.selfId));

// ───────────────────────── menu ─────────────────────────

function renderLook(hop = false) {
  const el = $('look-bust');
  el.innerHTML = bust(look);
  if (hop) { el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap'); }
  if (screen === 'menu') showMenuThief();
}
function showMenuThief() {
  const name = $('name').value.trim() || THIEVES[look].name;
  scene.setSeats([{ id: 'me', name, look, role: 'that’s you' }], 'me');
  seatsKey = '';
}
function profile() {
  const name = $('name').value.trim() || THIEVES[look].name;
  savedName.set(name);
  store.set('localStorage', LOOK_KEY, String(look));
  return { name, avatar: { thief: look } };
}
function menuError(text) {
  $('menu-error').textContent = text || '';
  if (text) audio.play('error');
}
function setBusy(on, note = '') {
  busy = on;
  $('pane-menu').classList.toggle('busy', on);
  if (on && note) $('menu-error').textContent = note;
}

function goMenu(reason = '', { keepSeat = false } = {}) {
  host?.stop();
  host = null; snap = null; mine = null;
  stopPlayback();
  clearInterval(timerTick);
  if (!keepSeat) store.del('sessionStorage', SEAT_KEY);
  leafOpen = false; $('turn').hidden = true; $('leaf').classList.remove('in', 'out');
  $('veil').hidden = true;
  toast('');
  setScreen('menu');
  showPane('menu');
  scene.rest();
  scene.setMood(0);
  scene.setFlags({});
  showMenuThief();
  audio.setSnore(0);
  setBusy(false);
  menuError(reason);
  const invited = roomCodeFromUrl();
  $('menu-invite').hidden = !invited || menuOwn;
  $('menu-actions').hidden = Boolean(invited) && !menuOwn;
  $('invite-code').textContent = invited;
}
let menuOwn = false;

function becomeHost(solo) {
  let serial = 0;
  host = createHost({
    players: () => room.players,
    broadcast: (msg) => room.broadcast(msg),
    sendTo: (id, msg) => room.sendTo(id, msg),
    now: () => room.now(),
    schedule: (fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); },
    rng: makeRng((Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0),
    lock: (flag) => room.lock(flag),
    solo,
  });
  host.botOffset = Math.floor(Math.random() * TEMPERAMENTS.length) + serial;
}

function addBot() {
  if (!room.isHost || room.players.length >= TUNING.MAX_PLAYERS) return;
  const used = new Set(Object.values(assignLooks(room.players)));
  let pick = 0;
  const start = Math.floor(Math.random() * THIEF_COUNT);
  for (let i = 0; i < THIEF_COUNT; i++) { const k = (start + i) % THIEF_COUNT; if (!used.has(k)) { pick = k; break; } }
  const bots = room.players.filter((p) => p.bot).length;
  const temper = TEMPERAMENTS[(bots + (host?.botOffset || 0)) % TEMPERAMENTS.length];
  room.addBot({ name: THIEVES[pick].name, avatar: { thief: pick, temper } });
}
function removeBot() {
  const bots = room.players.filter((p) => p.bot);
  if (bots.length) room.remove(bots[bots.length - 1].id);
}

function playSolo() {
  if (busy) return;
  audio.unlock();
  menuError('');
  room.solo(profile());
  becomeHost(true);
  for (let i = 0; i < 3; i++) addBot();
  room.send({ type: 'start' });
}

async function hostRoom() {
  if (busy) return;
  audio.unlock();
  setBusy(true, 'Opening a room…');
  try {
    await room.host(profile());
    becomeHost(false);
    setBusy(false);
    menuError('');
    host.publishNow();
  } catch (error) {
    setBusy(false);
    menuError(error?.message || 'Could not open a room.');
  }
}

async function joinRoom(code, { quiet = false } = {}) {
  if (busy) return;
  if (!quiet) audio.unlock();   // a reload has no tap behind it: the first touch unlocks sound instead
  const wanted = String(code || '').trim().toUpperCase();
  setBusy(true, quiet ? `Finding your seat in ${wanted}…` : `Knocking on ${wanted || 'the door'}…`);
  try {
    const me = profile();
    await room.join(wanted, me);
    store.set('sessionStorage', SEAT_KEY, JSON.stringify({ code: room.code, name: me.name, look }));
    setBusy(false);
    menuError('');
    audio.play('join');
    if (!snap) { setScreen('lobby'); showPane('lobby'); renderLobby(); }
  } catch (error) {
    setBusy(false);
    store.del('sessionStorage', SEAT_KEY);
    menuError(error?.message || 'Could not join that room.');
  }
}

function leaveRoom() {
  const hosting = room.mode === 'host';
  const text = room.mode === 'solo' ? 'Your bots will be heartbroken.' : hosting ? 'You are the host: this ends the room for everyone.' : 'Your seat stays empty for the rest of this match.';
  dialog(`<h2>Sneak out?</h2><p>${text}</p><div class="row"><button class="cut plain" data-a="stay"><span>Stay</span></button><button class="cut warn" data-a="go"><span>Leave</span></button></div>`, (el, close) => {
    el.querySelector('[data-a="stay"]').onclick = () => { audio.play('tap'); close(); };
    el.querySelector('[data-a="go"]').onclick = async () => {
      close();
      host?.stop(); host = null;
      await room.leave();
      goMenu('');
    };
  });
}

function howToPlay() {
  audio.play('page');
  dialog(`<h2>How to play</h2><ol class="rules">
    <li><span class="ic n">1</span><span>Each round everyone <b>secretly</b> picks: grab <b>1 to 5</b> treats, or <b>go home</b> and bank the sack.</span></li>
    <li><span class="ic">${art.icon('zzz')}</span><span>Grabbing is noisy. Watch Grumbo: snores, a twitching ear, one eye cracking open.</span></li>
    <li><span class="ic">${art.icon('eye')}</span><span>If he wakes, the <b>greediest hand</b> that round loses its whole sack. Banked treats are safe.</span></li>
    <li><span class="ic">${art.icon('note')}</span><span><b>Lullaby</b>, once a game: soaks up this round’s noise.</span></li>
    <li><span class="ic">${art.icon('pin')}</span><span><b>Blame</b>, once a game: pin it on someone. If he wakes, they lose their sack and you can’t be caught.</span></li>
    <li><span class="ic">${art.icon('home')}</span><span>Last round is dawn: whatever you carry out counts. <b>Biggest bank wins.</b></span></li>
  </ol><button class="cut go" data-a="ok"><span>Got it</span></button>`, (el, close) => {
    el.querySelector('[data-a="ok"]').onclick = () => { audio.play('tap'); close(); };
  });
}

// ───────────────────────── lobby ─────────────────────────

const SLEEPERS = [['light', 'Light'], ['normal', 'Sound'], ['heavy', 'Heavy']];
$('set-rounds').innerHTML = TUNING.ROUNDS_OPTIONS.map((n) => `<button type="button" data-v="${n}">${n}</button>`).join('');
$('set-sleeper').innerHTML = SLEEPERS.map(([v, label]) => `<button type="button" data-v="${v}">${label}</button>`).join('');
$('bot-less').innerHTML = `<svg class="icon" viewBox="0 0 24 24"><path d="M4 10.5h16v3.4H4z" fill="currentColor"/></svg>`;
$('bot-more').innerHTML = art.icon('plus');
$('set-rounds').onclick = (event) => { const v = event.target.closest('button')?.dataset.v; if (v) { audio.play('tap'); room.send({ type: 'settings', rounds: Number(v) }); } };
$('set-sleeper').onclick = (event) => { const v = event.target.closest('button')?.dataset.v; if (v) { audio.play('tap'); room.send({ type: 'settings', sleeper: v }); } };
$('bot-more').onclick = () => { audio.play('join'); addBot(); };
$('bot-less').onclick = () => { audio.play('tap'); removeBot(); };
$('btn-start').onclick = () => { audio.play('lock'); buzz(15); room.send({ type: 'start' }); };
$('btn-invite').onclick = async () => {
  audio.play('tap');
  const result = await shareInvite({ url: room.inviteUrl(), title: 'Don’t Wake Grumbo', text: 'Help me rob a sleeping monster.' });
  const label = $('btn-invite').querySelector('span');
  label.textContent = result === 'copied' ? 'Link copied' : result === 'shared' ? 'Sent' : `Code: ${room.code}`;
  setTimeout(() => { label.textContent = 'Invite'; }, 2200);
};

function renderLobby() {
  if (screen !== 'lobby') return;
  const players = room.players;
  const looks = assignLooks(players);
  const settings = snap?.settings || { rounds: TUNING.ROUNDS_DEFAULT, sleeper: 'normal' };
  const key = `L${JSON.stringify(players.map((p) => [p.id, p.name, looks[p.id]]))}`;
  if (key !== seatsKey) {
    seatsKey = key;
    scene.setSeats(players.map((p) => ({ id: p.id, name: p.name, look: looks[p.id], role: p.id === room.selfId ? 'you' : p.host ? 'host' : p.bot ? (p.avatar?.temper || 'bot') : '' })), room.selfId);
  }
  scene.setFlags({ away: players.filter((p) => !p.connected).map((p) => p.id) });
  scene.setMood(0);
  $('lobby-code').textContent = room.code || '—';
  const isHost = room.isHost;
  $('host-controls').hidden = !isHost;
  $('guest-wait').hidden = isHost;
  for (const b of $('set-rounds').children) b.classList.toggle('on', Number(b.dataset.v) === settings.rounds);
  for (const b of $('set-sleeper').children) b.classList.toggle('on', b.dataset.v === settings.sleeper);
  const ready = players.filter((p) => p.bot || p.connected).length;
  const bots = players.filter((p) => p.bot).length;
  $('bot-count').textContent = bots;
  $('bot-less').disabled = bots === 0;
  $('bot-more').disabled = players.length >= TUNING.MAX_PLAYERS;
  $('btn-start').disabled = ready < TUNING.MIN_PLAYERS;
  $('start-note').textContent = ready < TUNING.MIN_PLAYERS ? 'needs two thieves: invite one or add a bot' : `${ready} thieves, ${settings.rounds} rounds`;
  const hostName = players.find((p) => p.host)?.name || 'the host';
  const sleeper = SLEEPERS.find(([v]) => v === settings.sleeper)?.[1].toLowerCase();
  $('guest-wait').textContent = `${settings.rounds} rounds, ${sleeper} sleeper. Waiting for ${hostName} to start`;
}

// ───────────────────────── the match ─────────────────────────

function syncSeats() {
  const key = `M${JSON.stringify(snap.seats.map((s) => [s.id, s.name, s.look]))}`;
  if (key === seatsKey) return false;
  seatsKey = key;
  scene.setSeats(snap.seats, room.selfId);
  return true;
}
const awayIds = () => snap.seats.filter((s) => !s.bot && !room.players.some((p) => p.id === s.id && p.connected)).map((s) => s.id);

function setSign() {
  const view = snap.view;
  const sign = $('sign');
  sign.hidden = false;
  const round = Math.min(view.round + (snap.phase === 'reveal' ? 0 : 1), view.rounds);
  const final = snap.phase === 'reveal' ? snap.reveal.script.final : view.final;
  sign.classList.toggle('final', final);
  $('sign-text').innerHTML = final ? '<small>dawn</small>Last round' : `<small>round</small>${round} of ${view.rounds}`;
  scene.setDawn(final);
}

function castHtml() {
  return `<div class="cast">${snap.seats.map((s, i) => `<span style="animation-delay:${0.25 + i * 0.08}s">${bust(s.look).replace('<svg', `<svg style="animation-delay:${0.25 + i * 0.08}s"`)}</span>`).join('')}</div>`;
}

function renderIntro() {
  setScreen('match');
  syncSeats();
  scene.rest(snap.view);
  scene.setFlags({ away: awayIds() });
  setSign();
  showPane('story');
  setLine('', '');
  audio.setSnore(snap.view.mood);
  const n = snap.seats.length;
  leafShow(`<p class="chapter">Chapter one</p><h2>In which ${NUMBER[n] || n} thieves visit a pantry</h2>${castHtml()}
    <p class="story">Grab treats. Bank them before he wakes.</p>
    <p class="hint">${snap.view.rounds} rounds. If Grumbo wakes, the greediest hand loses its sack.</p>`);
}

// ── choosing ──

function buildChoices() {
  const el = $('choices');
  let html = `<button type="button" class="pick home" data-g="0">${art.icon('home')}<small></small></button>`;
  for (let n = 1; n <= TUNING.MAX_GRAB; n++) html += `<button type="button" class="pick" data-g="${n}"><b>${n}</b><span class="dots">${'<i></i>'.repeat(n)}</span></button>`;
  el.innerHTML = html;
  el.onclick = (event) => {
    const button = event.target.closest('.pick');
    if (!button) return;
    draft.grab = Number(button.dataset.g);
    audio.play('pick', draft.grab);
    buzz(8);
    renderDraft();
  };
  $('trick-lullaby').innerHTML = `${art.icon('note')}<span><b>Lullaby</b><small>hush this round</small></span>`;
  $('trick-blame').innerHTML = `${art.icon('pin')}<span><b>Blame</b><small>pin it on someone</small></span>`;
  $('trick-lullaby').onclick = () => { draft.trick = draft.trick === 'lullaby' ? null : 'lullaby'; draft.target = null; audio.play('trick'); renderDraft(); };
  $('trick-blame').onclick = () => { draft.trick = draft.trick === 'blame' ? null : 'blame'; draft.target = null; audio.play('trick'); renderDraft(); };
  $('targets').onclick = (event) => {
    const chip = event.target.closest('[data-id]');
    if (chip) { draft.target = chip.dataset.id; audio.play('pick', 2); renderDraft(); return; }
    if (event.target.closest('.chip-x')) { draft.trick = null; draft.target = null; audio.play('tap'); renderDraft(); }
  };
  $('btn-lock').onclick = lockIn;
}

function renderDraft() {
  const me = snap?.view?.players?.[room.selfId];
  if (!me) return;
  for (const b of $('choices').children) b.classList.toggle('on', Number(b.dataset.g) === draft.grab);
  const home = $('choices').firstChild.querySelector('small');
  home.textContent = snap.view.final ? (me.sack ? `safe: +${me.sack}` : 'stay out') : (me.sack ? `bank ${me.sack}` : 'go home');
  const lullaby = $('trick-lullaby'); const blame = $('trick-blame');
  lullaby.disabled = !me.lullaby; blame.disabled = !me.blame;
  lullaby.classList.toggle('on', draft.trick === 'lullaby');
  blame.classList.toggle('on', draft.trick === 'blame');
  const picking = draft.trick === 'blame';
  $('tricks').hidden = picking;
  $('targets').hidden = !picking;
  if (picking) {
    $('targets').innerHTML = `<span class="who-label">Pin it on…</span><span class="chips">${snap.seats.filter((s) => s.id !== room.selfId).map((s) => `<button type="button" class="chip${draft.target === s.id ? ' on' : ''}" data-id="${esc(s.id)}">${bust(s.look)}<small>${esc(s.name)}</small></button>`).join('')}</span><button type="button" class="chip-x" aria-label="Never mind">${art.icon('cross')}</button>`;
  }
  const label = $('lock-label'); const lock = $('btn-lock');
  let ready = draft.grab !== null;
  let text = 'Pick a move';
  if (draft.grab !== null) {
    text = draft.grab === 0 ? (me.sack ? `Go home with ${me.sack}` : 'Stay home') : `Grab ${NUMBER[draft.grab]}`;
    if (draft.trick === 'lullaby') text += ' + lullaby';
    if (draft.trick === 'blame') { if (draft.target) text += `, blame ${nameOf(draft.target)}`; else { text = 'Who gets the blame?'; ready = false; } }
  } else if (draft.trick === 'blame' && !draft.target) text = 'Who gets the blame?';
  label.textContent = text;
  lock.disabled = !ready;
}

function lockIn() {
  if (draft.grab === null || (draft.trick === 'blame' && !draft.target)) return;
  const sent = room.send({ type: 'choose', grab: draft.grab, trick: draft.trick, target: draft.target });
  if (!sent) { toast('Not connected: hang on…', { ms: 1600 }); return; }
  audio.play('lock');
  buzz([10, 40, 16]);
  mine = { round: snap.view.round, choice: { ...draft }, pending: true };
  renderChoose();
}

function describe(choice) {
  if (!choice) return '';
  const me = snap.view.players[room.selfId];
  let text = choice.grab === 0 ? (me?.sack ? `Tiptoe home with ${me.sack}` : 'Stay safely at home') : `Grab ${NUMBER[choice.grab]}`;
  if (choice.trick === 'lullaby') text += ', humming a lullaby';
  if (choice.trick === 'blame') text += `, and pin it on ${nameOf(choice.target)}`;
  return `${text}.`;
}

function startTimer() {
  clearInterval(timerTick);
  const timer = $('timer'); const wax = timer.querySelector('.twax'); const flame = timer.querySelector('.tflame');
  const total = snap.deadline - snap.chooseFrom;
  const set = () => {
    const left = Math.max(0, snap.deadline - room.now());
    const f = Math.max(0, Math.min(1, left / total));
    for (const el of [wax, flame]) el.style.transition = 'none';
    wax.style.transform = `scaleY(${0.2 + 0.8 * f})`;
    flame.style.translate = `0 ${(1 - f) * 22.4}px`;
    void wax.offsetWidth;
    for (const el of [wax, flame]) el.style.transition = `transform ${left}ms linear, translate ${left}ms linear`;
    wax.style.transform = 'scaleY(.2)';
    flame.style.translate = '0 22.4px';
  };
  set();
  let lastShown = -1;
  const tick = () => {
    if (!snap || snap.phase !== 'choose') { clearInterval(timerTick); return; }
    const left = Math.max(0, snap.deadline - room.now());
    const secs = Math.ceil(left / 1000);
    if (secs !== lastShown) {
      lastShown = secs;
      $('timer-num').textContent = secs;
      const low = secs <= 3;
      timer.classList.toggle('low', low && secs > 0);
      timer.classList.toggle('out', secs === 0);
      if (low && secs > 0 && !snap.locked.includes(room.selfId) && amSeated()) { audio.play('tick', secs === 1); buzz(6); }
    }
  };
  tick();
  timerTick = setInterval(tick, 200);
  return set;
}

let lastDeadline = 0;
let lastLocked = 0;
function renderChoose() {
  setScreen('match');
  const fresh = syncSeats();
  const key = `${snap.view.round}:${snap.chooseFrom}`;
  const newRound = key !== chooseKey;
  if (newRound) {
    chooseKey = key;
    stopPlayback();
    draft = { grab: null, trick: null, target: null };
    if (mine && mine.round !== snap.view.round) mine = null;
    scene.rest(snap.view);
    lastLocked = 0;
    if (snap.view.final) {
      const ribbon = $('ribbon');
      ribbon.hidden = false;
      ribbon.innerHTML = '<span>Last round!<small>dawn is coming: grab and run, or get out now</small></span>';
      setTimeout(() => { ribbon.hidden = true; }, 2500);
      setTimeout(() => audio.play('dawn'), 500);
    }
  } else if (fresh) scene.setTotals(snap.view.players);
  if (leafOpen) leafHide();
  setSign();
  audio.setSnore(snap.view.mood);
  scene.setMood(snap.view.mood);
  scene.setFlags({ locked: snap.locked, away: awayIds(), thinking: true });
  if (snap.locked.length > lastLocked && !newRound) audio.play('locked');
  lastLocked = snap.locked.length;
  if (newRound || snap.deadline !== lastDeadline) { lastDeadline = snap.deadline; startTimer(); }

  const seated = amSeated();
  const locked = snap.locked.includes(room.selfId) || (mine?.pending && mine.round === snap.view.round);
  if (!seated) {
    showPane('wait');
    $('pane-wait').querySelector('.chapter').textContent = 'Watching';
    $('wait-mine').textContent = 'You’ll be dealt in next match.';
    $('wait-others').textContent = '';
  } else if (locked) {
    showPane('wait');
    $('pane-wait').querySelector('.chapter').textContent = 'Locked in';
    $('wait-mine').textContent = describe(mine?.round === snap.view.round ? mine.choice : null) || 'Your move is in.';
    const slow = snap.seats.filter((s) => !snap.locked.includes(s.id) && s.id !== room.selfId && !awayIds().includes(s.id)).map((s) => s.name);
    $('wait-others').textContent = slow.length === 0 ? 'Everyone’s in. Shh…' : slow.length <= 3 ? `Still dithering: ${slow.join(', ')}.` : `Still dithering: ${slow.slice(0, 2).join(', ')} and ${slow.length - 2} more.`;
  } else {
    showPane('choose');
    const me = snap.view.players[room.selfId];
    const mood = ['He’s sound asleep.', 'He’s dozing.', 'He’s restless…', 'One eye is open!'][snap.view.mood];
    $('ask').innerHTML = snap.view.final
      ? '<b>Dawn!</b> Grab and run, or go home safe.'
      : `${esc(mood)} ${me.sack ? `You’re carrying <b>${me.sack}</b>.` : 'Your sack is empty.'}`;
    renderDraft();
  }
}

// ── the reveal ──

function setLine(text, old, { loud = false } = {}) {
  const now = $('line-now'); const before = $('line-old');
  if (old !== undefined) before.textContent = old;
  if (now.textContent === text) return;
  if (old === undefined && now.textContent) before.textContent = now.textContent;
  now.textContent = text;
  now.classList.toggle('loud', loud);
  now.classList.remove('in');
  void now.offsetWidth;
  now.classList.add('in');
}

function stopPlayback() {
  clearTimeout(playback.timer);
  clearTimeout(playback.tallyTimer);
  playback = { key: 0, next: 0, timer: 0, tallyTimer: 0 };
}

function tallyHtml() {
  const { script } = snap.reveal;
  const lost = {};
  for (const step of script.steps) {
    if (step.k === 'wake') for (const l of step.losers) lost[l.id] = l.lost;
    if (step.k === 'blame' && step.hit) lost[step.on] = step.lost;
  }
  const rows = snap.seats.map((s, i) => ({ ...s, i, ...script.after[s.id], was: script.before[s.id] }));
  rows.sort((a, b) => b.bank - a.bank || b.sack - a.sack || a.i - b.i);
  let rank = 0;
  const items = rows.map((row, i) => {
    if (i === 0 || row.bank !== rows[i - 1].bank) rank = i + 1;
    const banked = row.bank - row.was.bank;
    const note = lost[row.id] ? `<span class="sk lost">lost ${lost[row.id]}</span>` : row.sack ? `<span class="sk">${row.sack} in sack</span>` : banked > 0 ? `<span class="sk">banked ${banked}</span>` : '<span class="sk"></span>';
    return `<li class="${row.id === room.selfId ? 'me' : ''}" style="animation-delay:${0.12 + i * 0.05}s"><span class="rk">${rank}</span><span class="bust">${bust(row.look)}</span><span class="nm">${esc(row.name)}</span>${note}<span class="bk">${row.bank}</span></li>`;
  }).join('');
  const nextRound = script.round + 2;
  const next = nextRound === script.rounds ? 'Next: the last round. Dawn is coming.' : `Next: round ${nextRound} of ${script.rounds}.`;
  return `<div class="spot">${art.svg(art.grumboPortrait(script.woke ? 'awake' : 'sleep'))}</div><p class="chapter">Round ${script.round + 1} of ${script.rounds}</p><h2 class="${script.woke ? 'woke' : ''}">${script.woke ? 'He woke up!' : 'He slept through it'}</h2><ol class="tally">${items}</ol><p class="hint">${next}</p>`;
}

function showStep(step, instant) {
  if (step.k === 'wake') {
    setLine(`“${step.roar}”`, undefined, { loud: true });
    if (!instant) {
      buzz([30, 40, 120]);
      const line = step.line;
      playback.lineTimer = setTimeout(() => { if (snap?.phase === 'reveal') setLine(line); }, 1250);
    } else setLine(step.line);
  } else if (step.line) setLine(step.line);
}

function tickReveal() {
  if (!snap || snap.phase !== 'reveal') return;
  const { startAt, endAt, script } = snap.reveal;
  const elapsed = room.now() - startAt;
  clearTimeout(playback.timer);
  if (elapsed < 0) { playback.timer = setTimeout(tickReveal, -elapsed + 4); return; }
  const steps = script.steps;
  const idx = stepAt(script, elapsed);
  if (idx > playback.next) {
    // Late (a reload, a slow phone, a tab that was asleep): cut to the right picture.
    clearTimeout(playback.lineTimer);
    const state = stateAt(script, idx);
    scene.jump(state);
    setLine(state.line, '');
    playback.next = idx;
  }
  if (idx < steps.length && idx === playback.next) {
    const step = steps[idx];
    const into = elapsed - step.t;
    if (into <= Math.max(260, step.d * 0.42)) {
      scene.play(step);
      showStep(step, false);
    } else {
      scene.jump(stateAt(script, idx + 1));
      showStep(step, true);
    }
    playback.next = idx + 1;
  }
  if (playback.next < steps.length) {
    playback.timer = setTimeout(tickReveal, Math.max(4, steps[playback.next].t - (room.now() - startAt)));
  } else if (!script.final) {
    clearTimeout(playback.tallyTimer);
    playback.tallyTimer = setTimeout(() => {
      if (snap?.phase === 'reveal' && snap.reveal.startAt === startAt) { scene.jump(stateAt(script, steps.length)); leafShow(tallyHtml()); }
    }, Math.max(0, endAt - room.now()));
  }
}

function renderReveal() {
  setScreen('match');
  syncSeats();
  clearInterval(timerTick);
  showPane('story');
  setSign();
  scene.setFlags({ away: awayIds() });
  const { startAt, script } = snap.reveal;
  if (playback.key !== startAt) {
    stopPlayback();
    playback.key = startAt;
    if (leafOpen) leafHide();
    const elapsed = room.now() - startAt;
    const idx = elapsed < 0 ? 0 : stepAt(script, elapsed);
    const state = stateAt(script, idx);
    scene.jump(state);
    setLine(idx === 0 ? '' : state.line, '');
    playback.next = idx;
    audio.setSnore(-1);
  }
  tickReveal();
}

// ── results ──

function renderResults() {
  if (screen === 'results' && $('results').dataset.key === String(snap.serial)) return;
  stopPlayback();
  clearInterval(timerTick);
  const first = screen !== 'results';
  setScreen('results');
  syncSeats();
  scene.rest(snap.view);
  audio.setSnore(-1);
  if (leafOpen) leafHide();
  const rows = snap.results.standings.map((r) => ({ ...r, ...seatOf(r.id), stat: snap.stats[r.id] }));
  const champs = rows.filter((r) => r.rank === 1);
  const iWon = champs.some((r) => r.id === room.selfId);
  const names = champs.map((r) => r.name);
  $('res-title').textContent = champs.length > 1
    ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} share the loot`
    : iWon ? 'You got away with it!' : `${names[0]} got away with it`;
  const taken = rows.reduce((sum, r) => sum + r.stat.lost, 0);
  const wakes = snap.results.wakes;
  $('res-sub').textContent = wakes === 0 ? 'Grumbo never woke. He will be furious in the morning.' : `Grumbo woke ${wakes === 1 ? 'once' : wakes === 2 ? 'twice' : `${NUMBER[wakes] || wakes} times`} and ${taken === 0 ? 'found every sack empty' : `took back ${taken} treat${taken === 1 ? '' : 's'}`}.`;
  const quip = (r) => (r.stat.caught === 0 ? 'never caught' : `lost ${r.stat.lost} to Grumbo`);
  const top = rows.slice(0, 3);
  $('podium').innerHTML = top.map((r, i) => `<div class="step p${i + 1}"><div class="who">${r.rank === 1 ? art.svg(art.crown(), 'crown') : ''}${bust(r.look)}</div><div class="block"><b>${r.bank}</b><span class="nm">${esc(r.name)}</span><small>${quip(r)}</small></div></div>`).join('');
  $('res-list').innerHTML = rows.slice(3).map((r) => `<li class="${r.id === room.selfId ? 'me' : ''}"><span class="rk">${r.rank}</span><span class="bust">${bust(r.look)}</span><span class="nm">${esc(r.name)}</span><span class="sk">${quip(r)}</span><span class="bk">${r.bank}</span></li>`).join('');
  document.querySelector('.res-grumbo').innerHTML = art.svg(art.grumboPortrait('sleep'));
  $('btn-again').hidden = !room.isHost;
  $('res-wait').hidden = room.isHost;
  $('results').dataset.key = String(snap.serial);
  if (first) {
    audio.play('fanfare');
    for (const old of $('results').querySelectorAll('.confetti')) old.remove();
    for (let i = 0; i < 16; i++) {
      const bit = document.createElement('div');
      bit.className = 'confetti';
      bit.style.cssText = `left:${4 + Math.random() * 88}%;animation-duration:${2.2 + Math.random() * 2.2}s;animation-delay:${0.9 + Math.random() * 1.6}s;--spin:${(Math.random() - 0.5) * 900}deg`;
      bit.innerHTML = art.svg(art.treat(i % 3));
      $('results').appendChild(bit);
      bit.addEventListener('animationend', () => bit.remove());
    }
  }
}
$('btn-again').onclick = () => { audio.play('lock'); room.send({ type: 'again' }); };

// ───────────────────────── drawing from state ─────────────────────────

function render() {
  if (!snap) return;
  switch (snap.phase) {
    case 'lobby':
      stopPlayback();
      clearInterval(timerTick);
      if (leafOpen) leafHide();
      setScreen('lobby');
      showPane('lobby');
      scene.rest();
      audio.setSnore(0);
      renderLobby();
      break;
    case 'intro': renderIntro(); break;
    case 'choose': renderChoose(); break;
    case 'reveal': renderReveal(); break;
    case 'results': renderResults(); break;
    default:
  }
}

room.on('intent', (msg, from) => host?.intent(msg, from));
room.on('join', (player) => { host?.sync(player.id); audio.play('join'); });
room.on('rejoin', (player) => host?.sync(player.id));
room.on('roster', () => {
  host?.rosterChanged();
  if (screen === 'lobby') renderLobby();
  else if (snap && (snap.phase === 'choose')) renderChoose();
  else if (snap && snap.seats) scene.setFlags({ away: awayIds() });
});
room.on('state', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'mine') { mine = { round: msg.round, choice: msg.choice }; if (snap?.phase === 'choose') renderChoose(); return; }
  if (msg.t !== 'snap') return;
  if (snap && msg.serial < snap.serial && msg.phase === snap.phase) return;
  snap = msg;
  render();
});
room.on('status', (state, text) => {
  if (state === 'reconnecting') toast('Lost the host. Knocking again…');
  else if (state === 'connected') toast(text ? 'Back in the pantry.' : '', { calm: true, ms: 1500 });
});
room.on('close', (reason) => { goMenu(reason || 'The room closed.'); });

// ───────────────────────── wiring ─────────────────────────

$('btn-leave').innerHTML = art.icon('leave');
function paintSound() { $('btn-sound').innerHTML = art.icon(audio.enabled ? 'sound' : 'mute'); $('btn-sound').setAttribute('aria-pressed', String(audio.enabled)); }
paintSound();
$('btn-sound').onclick = () => { audio.setEnabled(!audio.enabled); paintSound(); audio.play('tap'); };
$('btn-leave').onclick = () => { audio.play('tap'); leaveRoom(); };
$('btn-how').onclick = howToPlay;
$('btn-solo').onclick = playSolo;
$('btn-host').onclick = hostRoom;
$('btn-join').onclick = () => joinRoom($('code').value);
$('btn-join-invite').onclick = () => joinRoom(roomCodeFromUrl());
$('btn-own').onclick = () => { menuOwn = true; goMenu(''); };
$('code').addEventListener('input', () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
$('code').addEventListener('keydown', (event) => { if (event.key === 'Enter') { $('code').blur(); joinRoom($('code').value); } });
$('name').addEventListener('input', () => { if (screen === 'menu') showMenuThief(); });
$('name').addEventListener('keydown', (event) => { if (event.key === 'Enter') $('name').blur(); });
$('look-prev').onclick = () => { look = (look + THIEF_COUNT - 1) % THIEF_COUNT; audio.play('pick', look % 6); renderLook(true); };
$('look-next').onclick = () => { look = (look + 1) % THIEF_COUNT; audio.play('pick', look % 6); renderLook(true); };

document.addEventListener('pointerdown', () => audio.unlock(), { passive: true });
document.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (snap?.phase === 'choose' && !$('pane-choose').hidden) {
    if (event.key >= '0' && event.key <= '5') { draft.grab = Number(event.key); audio.play('pick', draft.grab); renderDraft(); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); lockIn(); }
  }
  if (event.key === 'Escape') $('veil').hidden = true;
});
document.addEventListener('visibilitychange', () => {
  const hidden = document.visibilityState !== 'visible';
  book.classList.toggle('paused', hidden);
  if (hidden) audio.pause(); else { audio.resume(); render(); }
});
// Squat windows get the upright page, scaled down (see #book.squat in style.css).
function fit() {
  const w = window.innerWidth; const h = window.innerHeight;
  const squat = h < 540 && h > 0;
  book.classList.toggle('squat', squat);
  if (!squat) return;
  const scale = h / 640;
  book.style.setProperty('--fit', scale.toFixed(4));
  book.style.setProperty('--fit-w', `${Math.round(Math.min(400, w / scale))}px`);
}
window.addEventListener('resize', fit);
fit();

// No pinch or double-tap zoom, no rubber-banding, no context menu mid-heist.
document.addEventListener('gesturestart', (event) => event.preventDefault());
document.addEventListener('contextmenu', (event) => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault(); });
document.addEventListener('touchmove', (event) => { if (!event.target.closest?.('.sheet')) event.preventDefault(); }, { passive: false });

// Thieves blink now and then (one class flip, not a running animation each).
setInterval(() => {
  if (document.visibilityState !== 'visible') return;
  const all = scene.el.querySelectorAll('.thief');
  const one = all[Math.floor(Math.random() * all.length)];
  if (!one) return;
  one.classList.add('blink');
  setTimeout(() => one.classList.remove('blink'), 130);
}, 1100);

buildChoices();
$('name').value = savedName.get();
renderLook();
setScreen('lobby'); // force the first setScreen('menu') to apply
goMenu('', { keepSeat: true });

// A guest who reloads mid-game goes straight back to their seat.
{
  let seat = null;
  try { seat = JSON.parse(store.get('sessionStorage', SEAT_KEY) || 'null'); } catch { seat = null; }
  const invited = roomCodeFromUrl();
  if (seat && typeof seat.code === 'string' && (!invited || invited === seat.code)) {
    if (typeof seat.name === 'string') $('name').value = seat.name;
    if (seat.look >= 0 && seat.look < THIEF_COUNT) { look = seat.look; renderLook(); }
    joinRoom(seat.code, { quiet: true });
  }
}

// A small handle for automated checks; the game itself never reads it.
globalThis.__grumbo = { room, scene, get snap() { return snap; }, get host() { return host; } };
