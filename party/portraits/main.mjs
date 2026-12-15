// Bad Portraits: everything you can see. The rules live in game.mjs and run on
// the host only; this file renders whatever the host broadcasts and turns taps
// into intents. One code path for solo, host and guest.

import { createRoom, roomCodeFromUrl } from '../shared/net.mjs';
import { keepAwake, shareInvite, buzz, savedName } from '../shared/kit.mjs';
import { createGame, PHASE, TIMING } from './game.mjs';
import { PALETTE, SIZES, validatePainting } from './strokes.mjs';
import { decodeForPaint, drawStrokes, fitCanvas, createReplay } from './paint.mjs';
import { createEasel } from './easel.mjs';
import { createSound } from './sound.mjs';
import { installDecor, frameSvg, cameoSvg, rosetteSvg, ropeSvg, ICONS, FRAME_VARIANTS } from './decor.mjs';
import { SITTERS, BACKS, cleanAvatar } from './sitters.mjs';
import { BOT_CAST, paintPortrait } from './bots.mjs';
import { DECK } from './deck.mjs';
import { plaqueFor } from './plaques.mjs';
import { standings } from './scoring.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const store = {
  get(area, key) { try { return JSON.parse(globalThis[area].getItem(key)); } catch { return null; } },
  set(area, key, value) { try { globalThis[area].setItem(key, JSON.stringify(value)); } catch { /* private mode, sandboxed frame */ } },
  del(area, key) { try { globalThis[area].removeItem(key); } catch { /* ignore */ } },
};
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

installDecor();
const stage = $('stage');
const wallEl = $('wall');
const sound = createSound();
const room = createRoom({ game: 'portraits', maxPlayers: 8 });

let game = null; // authoritative rules: host and solo only
let hostTimer = 0;
let view = null; // latest public state from the host
let roster = [];
const gallery = new Map(); // "round:k" -> piece (strokes decoded once)
let mine = { round: -1, k: -1, vote: -1 };
let wallItems = [];
let current = 'menu';
let busy = false; // a host/join attempt is in flight

// ───────── scaling: root font-size follows the stage ─────────

function fitStage() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (!w || !h) return;
  let wide = false;
  try { wide = matchMedia('(orientation: landscape) and (max-height: 620px), (min-aspect-ratio: 13/10) and (min-width: 900px)').matches; } catch { /* keep portrait */ }
  const vw = document.documentElement.clientWidth || w;
  // wide rooms (a desktop window, a phone on its side) hang the art on the left and the words on the right
  const u = wide ? Math.max(0.7, Math.min(2.4, h / 480, vw / 760)) : Math.max(0.7, Math.min(1.25, w / 390, h / 780));
  document.documentElement.style.setProperty('--u', u.toFixed(3));
}
fitStage();
let resizeTimer = 0;
const onResize = () => {
  fitStage();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { for (const node of document.querySelectorAll('.framed')) paintFramed(node); }, 160);
};
if (typeof ResizeObserver === 'function') new ResizeObserver(onResize).observe(stage); else addEventListener('resize', onResize);

// ───────── one animation loop, running only while something needs it ─────────

const tasks = new Set();
let raf = 0;
function loop(ts) {
  raf = 0;
  if (document.hidden) return;
  const now = room.now();
  for (const task of tasks) if (task(now, ts) === false) tasks.delete(task);
  if (tasks.size) raf = requestAnimationFrame(loop);
}
function run(task) { tasks.add(task); if (!raf && !document.hidden) raf = requestAnimationFrame(loop); return task; }
function stop(task) { if (task) tasks.delete(task); }
document.addEventListener('visibilitychange', () => {
  sound.setHidden(document.hidden);
  if (!document.hidden && tasks.size && !raf) raf = requestAnimationFrame(loop);
});

/** Timed cues relative to a phase start on the shared clock; late ones catch up silently. */
function cueTask(startAt, cues, always) {
  const list = cues.slice().sort((a, b) => a.at - b.at);
  let next = 0;
  return (now) => {
    const elapsed = now - startAt;
    while (next < list.length && list[next].at <= elapsed) { const cue = list[next++]; cue.run(elapsed - cue.at < 450); }
    if (always) always(now, elapsed);
    return true;
  };
}

// ───────── people ─────────

const person = (id) => view?.cast?.find((c) => c.id === id) || roster.find((p) => p.id === id) || null;
const nameOf = (id) => person(id)?.name || 'Somebody';
const avatarOf = (id) => person(id)?.avatar || null;
const isHere = (id) => { const p = roster.find((r) => r.id === id); return Boolean(p && (p.bot || p.connected)); };
const setCameo = (node, avatar, label) => { node.innerHTML = cameoSvg(avatar, label); };

function subjectLine(node) {
  node.textContent = '';
  const who = el('b', '', view.muse === room.selfId ? 'You' : nameOf(view.muse));
  node.append(who, `, ${view.card?.text || ''}`);
}

// ───────── framed pictures ─────────

const variantOf = (k) => FRAME_VARIANTS[(k + (view?.round || 0) * 2) % FRAME_VARIANTS.length];

function framed(piece, { variant = 'gilt', signature = '' } = {}) {
  const node = el('div', 'framed');
  node.innerHTML = `${frameSvg(variant)}<div class="cloth"><canvas></canvas></div>`;
  const cloth = node.lastChild;
  if (piece.blank) { const stamp = el('p', 'unfinished'); stamp.append('Unfinished', el('br'), 'Masterpiece'); cloth.append(stamp); }
  if (signature) cloth.append(el('span', 'signature', signature));
  node.piece = piece;
  return node;
}

/** Render (or re-render) a framed picture at its current on-screen size. */
function paintFramed(node, upTo) {
  const cloth = node.querySelector('.cloth');
  const size = cloth?.clientWidth;
  if (!size || !node.piece) return 0;
  const ctx = fitCanvas(cloth.firstChild, size);
  ctx.clearRect(0, 0, size, size);
  if (upTo === 0) return size;
  drawStrokes(ctx, node.piece.decoded, size);
  return size;
}

/** The quick "being painted" animation. */
function replayFramed(node, ms = 1400, delay = 0) {
  const size = paintFramed(node, 0);
  if (!size) return;
  if (reducedMotion()) { paintFramed(node); return; }
  const ctx = node.querySelector('canvas').getContext('2d');
  const replay = createReplay(node.piece.decoded);
  let t0 = 0;
  run((now, ts) => {
    if (!node.isConnected) return false;
    if (!t0) t0 = ts + delay;
    if (ts < t0) return true;
    replay.advance(ctx, size, (replay.total * (ts - t0)) / ms);
    return !replay.finished;
  });
}

const readPiece = (msg) => ({ ...msg, strokes: undefined, decoded: decodeForPaint(validatePainting(msg.strokes) || []) });

// ───────── screens ─────────

const FLOOR = { menu: 1, lobby: 1, intro: 1, show: 2, ledger: 1 };
const SCREENS = ['menu', 'lobby', 'intro', 'paint', 'show', 'vote', 'reveal', 'ledger', 'final'];
let phaseTask = null;

function showScreen(name) {
  stop(phaseTask); phaseTask = null;
  current = name;
  for (const s of SCREENS) $(`s-${s}`).hidden = s !== name;
  stage.dataset.screen = name;
  if (FLOOR[name]) stage.dataset.floor = ''; else delete stage.dataset.floor;
  if (FLOOR[name] === 2) stage.dataset.rope = ''; else delete stage.dataset.rope;
  if (room.isHost) stage.dataset.host = ''; else delete stage.dataset.host;
  $('btn-leave').hidden = name === 'menu';
  const inMatch = view && !['menu', 'lobby', 'final'].includes(name);
  $('bar-title').textContent = inMatch ? `Gallery ${ROMAN[view.round + 1]} of ${ROMAN[view.rounds]}` : name === 'final' ? 'Closing ceremony' : name === 'lobby' ? 'Bad Portraits' : '';
  wallEl.dataset.wall = name === 'menu' || name === 'final' ? 'oxblood' : name === 'lobby' ? 'forest' : ['midnight', 'oxblood', 'forest'][(view?.round || 0) % 3];
  if (name !== 'paint') easel.setEnabled(false);
  $('leaves').textContent = '';
}

// clock widgets (paint and vote)
function clockWidget(node) {
  const arc = node.querySelector('.clock__arc');
  const label = node.querySelector('span');
  let lastSecs = -1; let lastStep = -1;
  return {
    reset() { lastSecs = -1; lastStep = -1; node.classList.remove('is-urgent'); },
    /** Returns the whole seconds left when that number has just changed, else -1. */
    set(remaining, total, urgentAt) {
      const secs = Math.max(0, Math.ceil(remaining / 1000));
      const step = Math.round(Math.max(0, Math.min(1, remaining / total)) * 200);
      if (step !== lastStep) { lastStep = step; arc.style.strokeDashoffset = String(100 - step / 2); }
      if (secs === lastSecs) return -1;
      lastSecs = secs;
      label.textContent = String(secs);
      node.classList.toggle('is-urgent', secs <= urgentAt);
      return secs;
    },
  };
}
const paintClock = clockWidget($('paint-clock'));
const voteClock = clockWidget($('vote-clock'));

// ── menu ──

let avatar = cleanAvatar(store.get('localStorage', 'portraits-avatar') || { sitter: Math.floor(Math.random() * SITTERS.length), back: Math.floor(Math.random() * BACKS.length) });
const inviteCode = roomCodeFromUrl();

function renderAvatar() { setCameo($('av-cameo'), avatar); store.set('localStorage', 'portraits-avatar', avatar); }
function profile() {
  const name = $('name').value.trim() || 'Anon';
  savedName.set(name);
  return { name, avatar };
}
function menuError(text) { const node = $('menu-error'); node.textContent = text || ''; node.hidden = !text; }

function hangHero() {
  const card = DECK[Math.floor(Math.random() * DECK.length)];
  const bot = BOT_CAST[Math.floor(Math.random() * BOT_CAST.length)];
  const sitter = Math.floor(Math.random() * SITTERS.length);
  const strokes = paintPortrait({ card, muse: { sitter }, style: bot.style, random: Math.random });
  const piece = readPiece({ strokes });
  const node = framed(piece, { variant: 'gilt' });
  const hero = $('hero');
  hero.replaceChildren(node);
  replayFramed(node, 1700, 250);
  const plaque = plaqueFor({ museName: BOT_CAST[Math.floor(Math.random() * BOT_CAST.length)].name, card, stats: { blank: false, strokes: 20, colours: 3, points: 300, spread: 1 }, seed: Math.floor(Math.random() * 1e9) });
  $('hero-plaque').textContent = plaque.title;
}

function enterMenu(reason) {
  view = null; gallery.clear(); wallItems = []; mine = { round: -1, k: -1, vote: -1 };
  showScreen('menu');
  menuError(reason || '');
  hangHero();
}

async function goSolo() {
  if (busy) return;
  sound.play('flourish');
  room.solo(profile());
  startHosting();
  for (let i = 0; i < 3; i++) seatBot();
}

async function goHost() {
  if (busy) return;
  busy = true; menuError('');
  $('btn-host').textContent = 'Opening…';
  try {
    await room.host(profile());
    startHosting();
    sound.play('chime');
  } catch (error) {
    menuError(error?.message || 'Could not open a room.');
  } finally { busy = false; $('btn-host').textContent = 'Host a room'; }
}

async function goJoin(code, { quiet = false } = {}) {
  if (busy) return false;
  busy = true; menuError('');
  const errorNode = $('join-error');
  errorNode.hidden = true;
  $('join-yes').textContent = 'Joining…'; $('btn-invited').disabled = true;
  try {
    const who = profile();
    await room.join(code, who);
    store.set('sessionStorage', 'portraits-seat', { code: room.code, name: who.name, avatar: who.avatar });
    closeDialogs();
    sound.play('chime');
    return true;
  } catch (error) {
    const text = error?.message || 'Could not join.';
    store.del('sessionStorage', 'portraits-seat');
    if (quiet || $('dlg-join').hidden) { closeDialogs(); menuError(text); } else { errorNode.textContent = text; errorNode.hidden = false; }
    return false;
  } finally { busy = false; $('join-yes').textContent = 'Join'; $('btn-invited').disabled = false; }
}

// ── hosting ──

function seatBot() {
  const taken = new Set(room.players.map((p) => p.name));
  const free = BOT_CAST.filter((b) => !taken.has(b.name));
  if (!free.length || room.players.length >= 8) return null;
  const bot = free[Math.floor(Math.random() * free.length)];
  return room.addBot({ name: bot.name, avatar: { sitter: bot.sitter, back: bot.back, style: bot.style } });
}

function startHosting() {
  game = createGame({
    players: () => room.players,
    send: (msg, to) => (to === undefined ? room.broadcast(msg) : room.sendTo(to, msg)),
    now: () => room.now(),
    random: Math.random,
    addBot: seatBot,
    lock: (value) => room.lock(value),
  });
  clearInterval(hostTimer);
  hostTimer = setInterval(() => game?.tick(), 200);
  game.publish();
}

function stopHosting() { clearInterval(hostTimer); hostTimer = 0; game = null; }

// ── lobby ──

const seats = new Map();
function renderLobby() {
  if (!view && room.mode !== 'guest') return;
  const host = room.isHost;
  $('lobby-code').textContent = room.code;
  $('lobby-host').hidden = !host;
  $('lobby-guest').hidden = host;
  $('lobby-count').textContent = `Artists in residence · ${roster.length} of 8`;
  const list = $('roster');
  const wanted = new Set(roster.map((p) => p.id));
  for (const [id, node] of seats) if (!wanted.has(id)) { node.remove(); seats.delete(id); }
  let before = list.firstChild;
  for (const p of roster) {
    let node = seats.get(p.id);
    if (!node) {
      node = el('li', 'seat');
      node.append(el('div', 'seat__cameo'), el('span', 'seat__name'), el('span', 'seat__tag'));
      seats.set(p.id, node);
      node.key = '';
    }
    const key = JSON.stringify([p.name, p.avatar, p.connected, host]);
    if (node.key !== key) {
      node.key = key;
      setCameo(node.children[0], p.avatar, p.name);
      node.children[1].textContent = p.name;
      node.children[1].classList.toggle('is-long', p.name.length > 10);
      node.children[2].textContent = !p.connected ? 'Away' : p.id === room.selfId ? 'You' : p.host ? 'Curator' : p.bot ? 'Resident' : 'Guest';
      node.classList.toggle('is-away', !p.connected);
      node.classList.toggle('is-self', p.id === room.selfId);
      node.querySelector('.seat__kick')?.remove();
      if (host && !p.host) {
        const kick = el('button', 'seat__kick');
        kick.type = 'button';
        kick.setAttribute('aria-label', `Remove ${p.name}`);
        kick.innerHTML = `<i>${ICONS.close}</i>`;
        kick.addEventListener('click', () => { sound.play('undo'); room.remove(p.id); });
        node.append(kick);
      }
    }
    if (node !== before) list.insertBefore(node, before); else before = before.nextSibling;
  }
  let add = list.querySelector('.seat--empty');
  if (host && roster.length < 8) {
    if (!add) {
      add = el('li', 'seat seat--empty');
      const button = el('button', 'seat__cameo');
      button.type = 'button';
      button.setAttribute('aria-label', 'Add a resident artist');
      button.innerHTML = ICONS.plus;
      button.addEventListener('click', () => { if (seatBot()) sound.play('pop'); });
      add.append(button, el('span', 'seat__name', 'Add artist'));
    }
    list.append(add);
  } else add?.remove();
  if (view) {
    $('rounds-val').textContent = String(view.rounds);
    $('rounds-less').disabled = view.rounds <= 2;
    $('rounds-more').disabled = view.rounds >= view.maxRounds;
    for (const b of $('seg-time').children) b.setAttribute('aria-pressed', String(Number(b.dataset.v) === view.settings.paintSecs));
    $('lobby-summary').textContent = `${view.rounds} rounds · ${view.settings.paintSecs} seconds a painting`;
    $('btn-start').textContent = roster.length < 3 ? 'Open (residents fill in)' : 'Open the exhibition';
  }
}

// ── intro ──

function enterIntro() {
  showScreen('intro');
  const me = view.muse === room.selfId;
  $('intro-gallery').textContent = view.round + 1 >= view.rounds ? 'The final sitting' : 'Now sitting';
  $('intro-title').textContent = me ? 'You are the Muse' : 'Tonight’s Muse';
  setCameo($('intro-cameo'), avatarOf(view.muse), nameOf(view.muse));
  $('intro-name').textContent = nameOf(view.muse);
  const lead = $('intro-lead');
  lead.textContent = '';
  lead.append('Paint ', el('b', '', me ? 'yourself' : nameOf(view.muse)));
  $('intro-prompt').textContent = view.card.text;
  $('intro-role').textContent = me ? 'Everyone paints you. You paint a self-portrait.' : 'Flatter no one. The clock is merciless.';
  const count = $('intro-count');
  count.textContent = '';
  let shown = 0;
  sound.play('flourish');
  phaseTask = run((now) => {
    const left = Math.ceil((view.until - now) / 1000);
    if (left !== shown && left <= 3 && left >= 1) {
      shown = left;
      count.textContent = String(left);
      count.classList.remove('is-pop'); void count.offsetWidth; count.classList.add('is-pop');
      sound.play('tock');
    }
    return true;
  });
}

// ── paint ──

const easel = createEasel({
  base: $('cv-base'),
  live: $('cv-live'),
  onStart() { $('easel-hint').classList.add('is-gone'); },
  onChange() { syncTools(); saveDraft(); },
  onFull() { flashHint('The paint has run out. Undo to free some.'); buzz(30); },
});
let submitted = false;
let submitSentAt = 0;
let handedIn = null; // the strokes we submitted, kept to resend after a reconnect
let hintTimer = 0;
let draftTimer = 0;

function flashHint(text) {
  const hint = $('easel-hint');
  hint.textContent = text;
  hint.classList.remove('is-gone');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hint.classList.add('is-gone'), 1700);
}
function syncTools() {
  $('btn-undo').disabled = easel.empty;
  $('btn-clear').disabled = easel.empty;
}
function saveDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { if (view?.phase === PHASE.PAINT && !submitted) store.set('sessionStorage', 'portraits-draft', { code: room.code, round: view.round, at: view.at, strokes: easel.sketch.toPainting() }); }, 350);
}
function pickColour(index, quiet) {
  easel.setColour(index);
  for (const pan of $('pans').children) pan.setAttribute('aria-pressed', String(Number(pan.dataset.c) === index));
  $('sizes').style.setProperty('--dab', PALETTE[index].hex);
  if (!quiet) sound.play('pop');
}
function pickSize(index, quiet) {
  easel.setSize(index);
  for (const b of $('sizes').children) b.setAttribute('aria-pressed', String(Number(b.dataset.s) === index));
  if (!quiet) sound.play('tap');
}
function buildTools() {
  $('pans').append(...PALETTE.map((p, i) => {
    const pan = el('button', 'pan');
    pan.type = 'button'; pan.dataset.c = String(i); pan.style.setProperty('--c', p.hex);
    pan.setAttribute('aria-label', p.name);
    pan.addEventListener('click', () => pickColour(i));
    return pan;
  }));
  $('sizes').append(...SIZES.map((s, i) => {
    const b = el('button', 'tool');
    b.type = 'button'; b.dataset.s = String(i);
    b.setAttribute('aria-label', ['Fine brush', 'Medium brush', 'Broad brush'][i]);
    const dab = el('i');
    dab.style.width = dab.style.height = `${[0.36, 0.8, 1.45][i]}rem`;
    b.append(dab);
    b.addEventListener('click', () => pickSize(i));
    return b;
  }));
  $('btn-undo').innerHTML = ICONS.undo;
  $('btn-clear').innerHTML = ICONS.clear;
  $('btn-undo').addEventListener('click', () => { if (easel.undo()) sound.play('undo'); });
  $('btn-clear').addEventListener('click', () => { if (!easel.empty) ask('Wipe the whole canvas?', 'Keep it', 'Wipe it', () => { easel.clear(); sound.play('wipe'); }); });
  $('btn-done').addEventListener('click', () => {
    if (submitted) return;
    if (easel.empty) ask('Hand in a blank canvas?', 'Keep painting', 'Hand it in', () => submitPainting());
    else submitPainting();
  });
}

let askYes = null;
function ask(text, noLabel, yesLabel, onYes) {
  const box = $('clear-confirm');
  box.firstElementChild.textContent = text;
  $('clear-no').textContent = noLabel;
  $('clear-yes').textContent = yesLabel;
  askYes = onYes;
  box.hidden = false;
  easel.setEnabled(false);
}
function closeAsk(yes) {
  $('clear-confirm').hidden = true;
  const fn = askYes; askYes = null;
  if (view?.phase === PHASE.PAINT && !submitted) easel.setEnabled(true);
  if (yes && fn) fn();
}

function submitPainting() {
  if (submitted || view?.phase !== PHASE.PAINT) return;
  submitted = true;
  $('clear-confirm').hidden = true; askYes = null;
  handedIn = easel.painting();
  easel.setEnabled(false);
  submitSentAt = performance.now();
  room.send({ type: 'submit', round: view.round, strokes: handedIn });
  store.del('sessionStorage', 'portraits-draft');
  sound.play('stamp'); buzz(18);
  renderPaintDone();
}

function renderPaintDone() {
  const playing = view.cast.some((c) => c.id === room.selfId);
  $('s-paint').classList.toggle('is-done', submitted || !playing);
  $('paint-done').hidden = !(submitted || !playing);
  if ($('paint-done').hidden) return;
  $('paint-done-title').textContent = playing ? 'Handed in' : 'Just visiting';
  const waiting = view.cast.filter((c) => roster.some((p) => p.id === c.id) && !view.done.includes(c.id));
  $('paint-done-sub').textContent = waiting.length ? 'The others are still at their easels' : 'Hanging the exhibition';
  $('paint-chips').replaceChildren(...view.cast.filter((c) => roster.some((p) => p.id === c.id)).map((c) => {
    const chip = el('li', `chip${view.done.includes(c.id) ? ' is-done' : ''}${isHere(c.id) ? '' : ' is-away'}`, c.name);
    return chip;
  }));
}

function enterPaint() {
  showScreen('paint');
  const me = view.muse === room.selfId;
  setCameo($('paint-cameo'), avatarOf(view.muse), nameOf(view.muse));
  $('paint-lead').textContent = me ? 'A self-portrait: you' : `Paint ${nameOf(view.muse)}`;
  $('paint-prompt').textContent = view.card.text;
  $('paint-bell').hidden = true;
  $('clear-confirm').hidden = true; askYes = null;
  const hint = $('easel-hint');
  hint.textContent = 'Paint here with your finger';
  submitted = view.done.includes(room.selfId);
  handedIn = null;
  easel.clear();
  const draft = store.get('sessionStorage', 'portraits-draft');
  if (!submitted && draft && draft.code === room.code && draft.round === view.round && draft.at === view.at) easel.load(draft.strokes);
  hint.classList.toggle('is-gone', !easel.empty || submitted);
  syncTools();
  pickColour(0, true); pickSize(1, true);
  const playing = view.cast.some((c) => c.id === room.selfId);
  easel.setEnabled(playing && !submitted);
  renderPaintDone();
  paintClock.reset();
  requestAnimationFrame(() => easel.resize());
  let belled = false;
  phaseTask = run((now) => {
    const remaining = view.until - now;
    const secs = paintClock.set(remaining, view.until - view.at, 10);
    if (secs > 0 && secs <= 10 && !submitted) sound.play(secs <= 3 ? 'tock' : 'tick');
    if (remaining <= 120 && !belled) {
      belled = true;
      if (!submitted && playing) { $('paint-bell').hidden = false; sound.play('bell'); buzz([30, 40, 30]); submitPainting(); }
    }
    // a submission that was sent while the link was down goes again once it is back
    if (submitted && handedIn && !view.done.includes(room.selfId) && performance.now() - submitSentAt > 1500) {
      submitSentAt = performance.now();
      room.send({ type: 'submit', round: view.round, strokes: handedIn });
    }
    return true;
  });
}

// ── exhibition ──

function enterShow() {
  showScreen('show');
  setCameo($('show-cameo'), avatarOf(view.muse), nameOf(view.muse));
  subjectLine($('show-subject'));
  const pieceBox = $('show-piece');
  const label = $('show-label');
  const spot = $('show-spot');
  pieceBox.replaceChildren(); pieceBox.className = 'show__piece';
  label.className = 'show__label';
  $('show-title').textContent = ''; $('show-sub').textContent = ''; $('show-review').textContent = '';
  const pips = $('show-pips');
  pips.replaceChildren(...Array.from({ length: view.count }, () => el('i')));
  sound.play('doors');
  const round = view.round;
  const each = TIMING.showEach;
  const elapsed0 = room.now() - view.at;
  const first = Math.max(0, Math.min(view.count - 1, Math.floor((elapsed0 - TIMING.showLead) / each)));
  const cues = [];
  for (let i = first; i < view.count; i++) {
    const base = TIMING.showLead + i * each;
    const piece = gallery.get(`${round}:${i}`);
    if (!piece) continue;
    let sheet = null;
    cues.push({ at: base, run: () => {
      const node = framed(piece, { variant: variantOf(i) });
      sheet = el('div', 'dustsheet');
      node.append(sheet);
      for (let p = 0; p < 6; p++) { const puff = el('i', 'puff'); puff.style.setProperty('--dx', `${(Math.random() - 0.5) * 14}rem`); puff.style.setProperty('--dy', `${-2 - Math.random() * 7}rem`); puff.style.left = `${15 + Math.random() * 70}%`; puff.style.top = `${10 + Math.random() * 40}%`; node.append(puff); }
      pieceBox.className = 'show__piece is-in';
      pieceBox.replaceChildren(node);
      paintFramed(node);
      label.className = 'show__label';
      $('show-title').textContent = piece.title;
      $('show-sub').textContent = `Artist unknown · ${piece.medium}`;
      const review = $('show-review');
      review.textContent = `“${piece.review}”`;
      review.append(el('cite', '', piece.critic));
      [...pips.children].forEach((pip, n) => { pip.className = n === i ? 'is-on' : n < i ? 'is-seen' : ''; });
      spot.classList.remove('is-swing'); void spot.offsetWidth; spot.classList.add('is-swing');
    } });
    cues.push({ at: base + 750, run: (live) => {
      sheet?.classList.add('is-off');
      for (const puff of pieceBox.querySelectorAll('.puff')) puff.classList.add('is-go');
      if (live) { sound.play('whoosh'); setTimeout(() => sound.play(piece.blank ? 'sad' : 'tada'), 260); }
    } });
    cues.push({ at: base + 1500, run: () => label.classList.add('is-titled') });
    cues.push({ at: base + 2300, run: () => label.classList.add('is-reviewed') });
    if (i < view.count - 1) cues.push({ at: base + each - 380, run: () => { pieceBox.className = 'show__piece is-out'; } });
  }
  phaseTask = run(cueTask(view.at, cues));
}

// ── vote ──

let picked = -1;
let voteSent = false;
function enterVote() {
  showScreen('vote');
  setCameo($('vote-cameo'), avatarOf(view.muse), nameOf(view.muse));
  subjectLine($('vote-subject'));
  voteSent = mine.round === view.round && mine.vote >= 0;
  const round = view.round;
  const thumbs = $('vote-thumbs');
  const nodes = [];
  for (let k = 0; k < view.count; k++) {
    const piece = gallery.get(`${round}:${k}`);
    if (!piece) continue;
    const button = el('button', 'thumb');
    button.type = 'button'; button.dataset.k = String(k);
    button.setAttribute('aria-label', piece.title);
    button.append(framed(piece, { variant: variantOf(k) }));
    button.addEventListener('click', () => { pickPiece(k); sound.play('tap'); });
    nodes.push(button);
  }
  thumbs.replaceChildren(...nodes);
  for (const node of nodes) paintFramed(node.firstChild);
  const own = mine.round === round ? mine.k : -1;
  picked = -1;
  pickPiece(voteSent ? mine.vote : [...Array(view.count).keys()].find((k) => k !== own) ?? 0);
  voteClock.reset();
  phaseTask = run((now) => {
    const secs = voteClock.set(view.until - now, view.until - view.at, 5);
    if (secs > 0 && secs <= 5 && !voteSent) sound.play('tick');
    return true;
  });
}

function pickPiece(k) {
  const piece = gallery.get(`${view.round}:${k}`);
  if (!piece) return;
  const changed = picked !== k;
  picked = k;
  if (changed) {
    const box = $('vote-piece');
    const node = framed(piece, { variant: variantOf(k) });
    box.replaceChildren(node);
    paintFramed(node);
    box.classList.remove('is-swap'); void box.offsetWidth; box.classList.add('is-swap');
    $('vote-title').textContent = piece.title;
    $('vote-sub').textContent = `Artist unknown · ${piece.medium}`;
  }
  renderVote();
}

function renderVote() {
  if (current !== 'vote') return;
  const own = mine.round === view.round ? mine.k : -1;
  const myVote = mine.round === view.round ? mine.vote : -1;
  const playing = view.cast.some((c) => c.id === room.selfId) && own >= 0;
  for (const button of $('vote-thumbs').children) {
    const k = Number(button.dataset.k);
    button.setAttribute('aria-pressed', String(k === picked));
    button.classList.toggle('is-mine', k === own);
    button.classList.toggle('is-voted', voteSent && k === (myVote >= 0 ? myVote : picked));
    button.querySelector('.thumb__tag')?.remove();
    if (k === own) button.append(el('span', 'thumb__tag', 'Yours'));
    else if (voteSent && k === (myVote >= 0 ? myVote : picked)) button.append(el('span', 'thumb__tag', 'Your vote'));
  }
  const button = $('btn-vote');
  button.disabled = voteSent || picked === own || !playing;
  button.textContent = !playing ? 'Watching this round' : voteSent ? 'Vote cast' : picked === own ? 'That one is yours' : 'Vote for this one';
  const waiting = view.cast.filter((c) => isHere(c.id) && !view.voted.includes(c.id)).length;
  $('vote-hint').textContent = voteSent
    ? (waiting ? `Waiting for ${waiting} more ${waiting === 1 ? 'vote' : 'votes'}` : 'Counting the votes')
    : view.muse === room.selfId ? 'You are the Muse: your vote counts double.' : 'The Muse’s vote counts double.';
}

function castVote() {
  if (voteSent || view?.phase !== PHASE.VOTE) return;
  const own = mine.round === view.round ? mine.k : -1;
  if (picked < 0 || picked === own) return;
  if (!room.send({ type: 'vote', round: view.round, k: picked })) return;
  voteSent = true;
  sound.play('stamp'); buzz(18);
  renderVote();
}

// ── reveal ──

function voterDots(voters) {
  const box = el('div', 'voters');
  const sorted = voters.slice().sort((a) => (a === view.muse ? -1 : 1));
  for (const id of sorted) {
    const dot = el('span', `voter${id === view.muse ? ' is-muse' : ''}`);
    dot.title = nameOf(id);
    setCameo(dot, avatarOf(id), nameOf(id));
    box.append(dot);
  }
  return box;
}

function enterReveal() {
  showScreen('reveal');
  setCameo($('reveal-cameo'), avatarOf(view.muse), nameOf(view.muse));
  subjectLine($('reveal-subject'));
  const result = view.result;
  const round = view.round;
  const rows = result.pieces.slice().sort((a, b) => a.points - b.points || b.k - a.k);
  const winRow = rows.find((r) => r.k === result.winner);
  const rest = rows.filter((r) => r !== winRow);
  const others = $('reveal-others');
  const cues = [];
  const otherNodes = rest.map((row, i) => {
    const piece = gallery.get(`${round}:${row.k}`);
    const li = el('li', 'other');
    if (piece) li.append(framed(piece, { variant: variantOf(row.k) }));
    li.append(el('span', 'other__name', nameOf(row.author)), el('span', 'points', row.points ? `+${row.points}` : '–'), voterDots(row.voters));
    cues.push({ at: 500 + i * TIMING.revealEach, run: (live) => { li.classList.add('is-live'); if (live) sound.play('sign'); } });
    return li;
  });
  others.replaceChildren(...otherNodes);
  for (const li of otherNodes) if (li.firstChild.piece) paintFramed(li.firstChild);
  const winner = $('reveal-winner');
  winner.className = 'winner';
  winner.replaceChildren();
  if (winRow) {
    const piece = gallery.get(`${round}:${winRow.k}`);
    const holder = el('div', 'winner__piece');
    if (piece) holder.append(framed(piece, { variant: variantOf(winRow.k), signature: nameOf(winRow.author) }));
    const rosette = el('div', 'winner__rosette');
    rosette.innerHTML = result.acclaimed ? rosetteSvg('1st') : rosetteSvg('Pick', 'blue');
    holder.append(rosette);
    const plaque = el('p', 'plaque plaque--label');
    const by = el('span', 'plaque__by');
    by.append(result.acclaimed ? 'by ' : 'curator’s pick: ', el('b', '', nameOf(winRow.author)), ' ', el('span', 'points', winRow.points ? `+${winRow.points}` : ''));
    plaque.append(el('span', 'plaque__title', piece?.title || ''), by);
    winner.append(holder, plaque, voterDots(winRow.voters));
    if (piece) paintFramed(holder.firstChild);
    const at = 500 + rest.length * TIMING.revealEach + 350;
    cues.push({ at, run: () => winner.classList.add('is-live') });
    cues.push({ at: at + 750, run: (live) => {
      winner.classList.add('is-stamped');
      if (live) { sound.play('gavel'); setTimeout(() => sound.play('applause'), 350); if (winRow.author === room.selfId) buzz([40, 60, 40]); }
    } });
  }
  phaseTask = run(cueTask(view.at, cues));
}

// ── ledger ──

function enterLedger() {
  showScreen('ledger');
  const last = view.round + 1 >= view.rounds;
  $('ledger-kicker').textContent = `After gallery ${ROMAN[view.round + 1]} of ${ROMAN[view.rounds]}`;
  $('ledger-next').textContent = last ? 'And now, the closing ceremony' : `Next: Gallery ${ROMAN[view.round + 2]}`;
  const deltas = view.result?.deltas || {};
  const rows = standings(view.scores, view.rosettes);
  const totals = [];
  $('ledger').replaceChildren(...rows.map((row, i) => {
    const li = el('li', `ledger__row${row.id === room.selfId ? ' is-self' : ''}`);
    li.style.animationDelay = `${i * 70}ms`;
    const cameo = el('div', 'ledger__cameo');
    setCameo(cameo, avatarOf(row.id), nameOf(row.id));
    const who = el('div', 'ledger__who');
    const medals = el('div', 'ledger__medals');
    medals.innerHTML = rosetteSvg('').repeat(Math.min(8, row.rosettes));
    who.append(el('span', 'ledger__name', nameOf(row.id)), medals);
    const score = el('div', 'ledger__score');
    const total = el('span', 'ledger__total', String(row.score - (deltas[row.id] || 0)));
    score.append(total, el('span', 'ledger__delta', deltas[row.id] ? `+${deltas[row.id]}` : ''));
    totals.push({ node: total, from: row.score - (deltas[row.id] || 0), to: row.score, shown: -1 });
    li.append(el('span', 'ledger__rank', String(row.rank)), cameo, who, score);
    return li;
  }));
  sound.play('chime');
  const t0 = performance.now() + 600;
  phaseTask = run((now, ts) => {
    const p = Math.max(0, Math.min(1, (ts - t0) / 900));
    const eased = 1 - (1 - p) ** 3;
    for (const t of totals) {
      const value = Math.round((t.from + (t.to - t.from) * eased) / 10) * 10;
      if (value !== t.shown) { t.shown = value; t.node.textContent = String(value); }
    }
    return p < 1;
  });
}

// ── final ──

function enterFinal() {
  showScreen('final');
  const rows = standings(view.scores, view.rosettes).filter((r) => view.cast.some((c) => c.id === r.id));
  const champions = rows.filter((r) => r.rank === 1);
  $('final-title').textContent = champions.length > 1 ? 'A tie at the very top' : `${nameOf(rows[0]?.id)} takes the laurels`;
  const podium = $('podium');
  const top = rows.slice(0, 3);
  const order = [top[1], top[0], top[2]].filter(Boolean);
  podium.replaceChildren(...order.map((row) => {
    const place = top.indexOf(row) + 1;
    const plinth = el('div', `plinth plinth--${place}`);
    plinth.style.animationDelay = `${(3 - place) * 380 + 200}ms`;
    const bust = el('div', 'plinth__bust');
    setCameo(bust, avatarOf(row.id), nameOf(row.id));
    if (row.rank === 1) { const r = el('div', 'plinth__rosette'); r.innerHTML = rosetteSvg('1st'); bust.append(r); }
    const block = el('div', 'plinth__block');
    block.append(el('span', 'plinth__rank', ROMAN[row.rank]), el('span', 'plinth__score', String(row.score)));
    plinth.append(bust, el('span', 'plinth__name', nameOf(row.id)), block);
    return plinth;
  }));
  podium.nextElementSibling?.classList.contains('alsoran') && podium.nextElementSibling.remove();
  if (rows.length > 3) {
    const also = el('p', 'alsoran');
    for (const row of rows.slice(3)) { const item = el('span'); item.append(`${row.rank}. ${nameOf(row.id)} `, el('b', '', String(row.score))); also.append(item); }
    podium.after(also);
  }
  renderCollection();
  sound.play('fanfare');
  setTimeout(() => { if (current === 'final') sound.play('applause'); }, 1500);
  if (!reducedMotion()) {
    const leaves = $('leaves');
    for (let i = 0; i < 26; i++) {
      const leaf = el('i');
      leaf.style.left = `${Math.random() * 100}%`;
      leaf.style.setProperty('--drift', `${(Math.random() - 0.5) * 9}rem`);
      leaf.style.setProperty('--spin', `${(Math.random() - 0.5) * 900}deg`);
      leaf.style.animationDuration = `${3.2 + Math.random() * 2.6}s`;
      leaf.style.animationDelay = `${1.2 + Math.random() * 2.2}s`;
      leaves.append(leaf);
    }
    setTimeout(() => { if (current === 'final') leaves.textContent = ''; }, 9500);
  }
}

function renderCollection() {
  if (current !== 'final') return;
  const box = $('collection');
  box.classList.toggle('is-many', wallItems.length > 2 && wallItems.length !== 4);
  const nodes = wallItems.map((item, i) => {
    const hung = el('div', 'hung');
    hung.style.animationDelay = `${600 + i * 160}ms`;
    const node = framed(item, { variant: FRAME_VARIANTS[i % FRAME_VARIANTS.length] });
    const rosette = el('div', 'hung__rosette');
    rosette.innerHTML = rosetteSvg(ROMAN[item.round + 1] || '');
    const plaque = el('p', 'plaque');
    const by = el('span', 'plaque__by');
    by.append('by ', el('b', '', nameOf(item.author)));
    plaque.append(el('span', 'plaque__title', item.title), by);
    hung.append(node, rosette, plaque);
    return hung;
  });
  box.replaceChildren(...nodes);
  nodes.forEach((hung, i) => replayFramed(hung.firstChild, 1300, 900 + i * 300));
}

// ───────── routing: state in, screens out ─────────

const ENTER = { lobby: () => { showScreen('lobby'); renderLobby(); }, intro: enterIntro, paint: enterPaint, show: enterShow, vote: enterVote, reveal: enterReveal, ledger: enterLedger, final: enterFinal };

function onState(next) {
  const prev = view;
  view = next;
  if (room.mode === 'solo' && next.phase === PHASE.LOBBY) { room.send({ type: 'start' }); return; }
  const changed = !prev || prev.phase !== next.phase || prev.round !== next.round || current === 'menu' || current !== next.phase;
  if (changed) { ENTER[next.phase]?.(); return; }
  if (next.phase === PHASE.LOBBY) renderLobby();
  else if (next.phase === PHASE.PAINT) renderPaintDone();
  else if (next.phase === PHASE.VOTE) renderVote();
}

room.on('state', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'state') onState(msg);
  else if (msg.t === 'piece') gallery.set(`${msg.round}:${msg.k}`, readPiece(msg));
  else if (msg.t === 'you') { mine = { round: msg.round, k: msg.k, vote: msg.vote }; if (current === 'vote') { if (msg.vote >= 0) voteSent = true; renderVote(); } }
  else if (msg.t === 'wall') { wallItems = (Array.isArray(msg.items) ? msg.items : []).map(readPiece); renderCollection(); }
});
room.on('intent', (msg, from) => game?.intent(msg, from));
room.on('join', (player) => game?.sync(player.id));
room.on('rejoin', (player) => game?.sync(player.id));
room.on('roster', (players) => {
  if (current === 'lobby' && players.length > roster.length) sound.play('chime');
  roster = players;
  game?.rosterChanged();
  if (current === 'lobby') renderLobby();
  else if (current === 'paint' && view) renderPaintDone();
  else if (current === 'vote' && view) renderVote();
});
room.on('status', (state, text) => {
  const net = $('net');
  if (state === 'reconnecting') { net.textContent = 'Reconnecting…'; net.hidden = false; } else if (state === 'connected' && !net.hidden) {
    net.textContent = 'Reconnected';
    setTimeout(() => { if (net.textContent === 'Reconnected') net.hidden = true; }, 1200);
  } else if (state !== 'connecting') net.hidden = true;
  void text;
});
room.on('close', (reason) => {
  stopHosting();
  store.del('sessionStorage', 'portraits-seat');
  closeDialogs();
  $('net').hidden = true;
  enterMenu(reason || 'The room has closed.');
});

// ───────── dialogs ─────────

function openDialog(id) {
  for (const sheet of $('veil').children) sheet.hidden = sheet.id !== id;
  $('veil').hidden = false;
}
function closeDialogs() { $('veil').hidden = true; }

async function leave() {
  closeDialogs();
  stopHosting();
  store.del('sessionStorage', 'portraits-seat');
  store.del('sessionStorage', 'portraits-draft');
  try { await room.leave(); } catch { /* already gone */ }
  $('net').hidden = true;
  enterMenu('');
}

// ───────── wiring ─────────

function renderSound() {
  const button = $('btn-sound');
  button.innerHTML = sound.on ? ICONS.soundOn : ICONS.soundOff;
  button.setAttribute('aria-pressed', String(sound.on));
  button.setAttribute('aria-label', sound.on ? 'Sound on' : 'Sound off');
}

function boot() {
  $('btn-leave').innerHTML = ICONS.leave;
  $('av-prev').innerHTML = ICONS.prev; $('av-next').innerHTML = ICONS.next;
  $('rounds-less').innerHTML = ICONS.minus; $('rounds-more').innerHTML = ICONS.plus;
  $('btn-invite').innerHTML = `${ICONS.share}<span>Invite guests</span>`;
  $('rope').innerHTML = ropeSvg();
  $('btn-done').insertAdjacentHTML('afterbegin', ICONS.check);
  buildTools();
  renderSound();
  renderAvatar();
  $('name').value = savedName.get();

  addEventListener('pointerdown', () => sound.unlock(), { capture: true });
  addEventListener('keydown', () => sound.unlock(), { capture: true });
  document.addEventListener('contextmenu', (event) => { if (!event.target.closest?.('input')) event.preventDefault(); });
  document.addEventListener('gesturestart', (event) => event.preventDefault());

  $('btn-sound').addEventListener('click', () => { sound.toggle(); renderSound(); });
  $('btn-leave').addEventListener('click', () => {
    sound.play('tap');
    $('dlg-leave-text').textContent = room.mode === 'host' ? 'You are the host: leaving closes the room for everyone.' : room.mode === 'solo' ? 'This exhibition will be taken down.' : 'Your easel will be left unattended.';
    openDialog('dlg-leave');
  });
  $('leave-no').addEventListener('click', closeDialogs);
  $('leave-yes').addEventListener('click', leave);

  $('av-prev').addEventListener('click', () => { avatar = { ...avatar, sitter: (avatar.sitter + SITTERS.length - 1) % SITTERS.length }; renderAvatar(); sound.play('tap'); });
  $('av-next').addEventListener('click', () => { avatar = { ...avatar, sitter: (avatar.sitter + 1) % SITTERS.length }; renderAvatar(); sound.play('tap'); });
  $('av-cameo').addEventListener('click', () => { avatar = { ...avatar, back: (avatar.back + 1) % BACKS.length }; renderAvatar(); sound.play('pop'); });
  $('hero').addEventListener('click', () => { hangHero(); sound.play('tada'); });
  $('name').addEventListener('keydown', (event) => { if (event.key === 'Enter') event.target.blur(); });

  $('btn-solo').addEventListener('click', goSolo);
  $('btn-host').addEventListener('click', goHost);
  $('btn-join').addEventListener('click', () => { sound.play('tap'); $('join-error').hidden = true; openDialog('dlg-join'); $('join-code').value = inviteCode; try { $('join-code').focus({ preventScroll: true }); } catch { /* ignore */ } });
  $('join-no').addEventListener('click', closeDialogs);
  $('join-yes').addEventListener('click', () => goJoin($('join-code').value));
  $('join-code').addEventListener('input', (event) => { event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
  $('join-code').addEventListener('keydown', (event) => { if (event.key === 'Enter') goJoin($('join-code').value); });
  $('btn-invited').addEventListener('click', () => goJoin(inviteCode, { quiet: true }));
  $('btn-how').addEventListener('click', () => { sound.play('tap'); openDialog('dlg-how'); });
  $('how-ok').addEventListener('click', closeDialogs);
  $('veil').addEventListener('click', (event) => { if (event.target === $('veil') && !busy) closeDialogs(); });

  $('btn-invite').addEventListener('click', async () => {
    const result = await shareInvite({ url: room.inviteUrl(), title: 'Bad Portraits', text: 'Come and be painted, badly.' });
    const label = $('btn-invite').lastChild;
    label.textContent = result === 'copied' ? 'Link copied' : result === 'shared' ? 'Invitation sent' : `Share the code ${room.code}`;
    setTimeout(() => { label.textContent = 'Invite guests'; }, 2200);
  });
  $('rounds-less').addEventListener('click', () => { if (view) { room.send({ type: 'settings', rounds: Math.max(2, view.rounds - 1) }); sound.play('tap'); } });
  $('rounds-more').addEventListener('click', () => { if (view) { room.send({ type: 'settings', rounds: Math.min(view.maxRounds, view.rounds + 1) }); sound.play('tap'); } });
  for (const b of $('seg-time').children) b.addEventListener('click', () => { room.send({ type: 'settings', paintSecs: Number(b.dataset.v) }); sound.play('tap'); });
  $('btn-start').addEventListener('click', () => { room.send({ type: 'start' }); });

  $('clear-no').addEventListener('click', () => closeAsk(false));
  $('clear-yes').addEventListener('click', () => closeAsk(true));
  $('btn-vote').addEventListener('click', castVote);
  for (const id of ['show-skip', 'reveal-skip', 'ledger-skip']) $(id).addEventListener('click', () => { room.send({ type: 'skip' }); sound.play('tap'); });
  $('btn-again').addEventListener('click', () => { room.send({ type: 'again' }); sound.play('flourish'); });

  // desktop niceties while painting
  addEventListener('keydown', (event) => {
    if (current !== 'paint' || submitted || event.target.closest?.('input')) return;
    if ((event.key === 'z' || event.key === 'Z')) { if (easel.undo()) sound.play('undo'); event.preventDefault(); } else if (/^[0-9]$/.test(event.key)) pickColour((Number(event.key) + 9) % 10);
    else if (event.key === '[') pickSize(Math.max(0, easel.size - 1));
    else if (event.key === ']') pickSize(Math.min(SIZES.length - 1, easel.size + 1));
  });
  addEventListener('keydown', (event) => { if (event.key === 'Escape' && !$('veil').hidden && !busy) closeDialogs(); });

  // Asking for a wake lock where the embedding page forbids it logs an error that cannot be caught.
  const policy = document.permissionsPolicy || document.featurePolicy;
  if (!policy?.allowsFeature || policy.allowsFeature('screen-wake-lock')) keepAwake();
  enterMenu('');

  // An invite link goes straight to "enter your name and join".
  if (inviteCode) {
    const note = $('invite-note');
    note.textContent = 'You are invited to room ';
    note.append(el('b', '', inviteCode));
    note.hidden = false;
    $('btn-invited').textContent = `Join room ${inviteCode}`;
    $('btn-invited').hidden = false;
    $('btn-solo').classList.remove('btn--gold');
    $('btn-join').hidden = true;
  }
  // A guest who reloads mid-game goes straight back to their seat.
  const seat = store.get('sessionStorage', 'portraits-seat');
  if (seat && typeof seat.code === 'string' && (!inviteCode || inviteCode === seat.code)) {
    $('name').value = seat.name || $('name').value;
    avatar = cleanAvatar(seat.avatar); renderAvatar();
    menuError('');
    const net = $('net');
    net.textContent = 'Returning to your easel…'; net.hidden = false;
    goJoin(seat.code, { quiet: true }).then(() => { if (net.textContent.startsWith('Returning')) net.hidden = true; });
  }
}

boot();
