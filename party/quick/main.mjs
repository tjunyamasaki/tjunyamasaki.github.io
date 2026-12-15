// Quick, Quick! — everything the player sees and touches.
//
// The host (or solo) owns a createGame() from game.mjs and feeds it intents;
// every screen, the host's included, renders from the snapshots it publishes.
// A challenge runs locally on each phone from the snapshot's seed/params and a
// start time on the shared clock, and reports its one result back.

import { createRoom, roomCodeFromUrl } from '../shared/net.mjs';
import { keepAwake, shareInvite, buzz as kitBuzz, savedName } from '../shared/kit.mjs';
import { createGame, standings, BOTS } from './game.mjs';
import { CHALLENGES } from './challenges.mjs';
import { createRiso, installTextures } from './riso.mjs';
import { sticker, stickerDefs, mascot, trophy, ICONS, COLORS, FACE_COUNT } from './stickers.mjs';
import { createAudio } from './audio.mjs';
import { VIEWS } from './views.mjs';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const COUNT_STEP = 500; // ms per 3-2-1 numeral
const ME_KEY = 'quick-me';
const REJOIN_KEY = 'quick-rejoin';

installTextures();
document.body.insertAdjacentHTML('afterbegin', stickerDefs());
document.fonts?.load?.('20px Anton').catch(() => {});

const audio = createAudio();
const sfx = audio.sfx;
const room = createRoom({ game: 'quick', maxPlayers: 8 });
const R = createRiso($('scene'), { reduced });
const buzz = (pattern) => { if (!reduced) kitBuzz(pattern); };
// In a frame that is not granted the wake lock, asking for it is refused with a console error (the promise rejection
// is caught by the kit, the browser's own log line is not). Where the browser can tell us, do not ask.
const wakeAllowed = () => { try { const policy = document.permissionsPolicy || document.featurePolicy; return !policy?.allowsFeature || policy.allowsFeature('screen-wake-lock'); } catch { return true; } };
if (wakeAllowed()) keepAwake();

let S = null; // latest snapshot from the host: the only thing screens render from
let game = null; // authoritative rules, host/solo only
let tickTimer = 0;
let cur = null; // the round this phone is playing
let raf = 0;
let lastPerf = 0;
let W = 0;
let H = 0;
let stageRect = { left: 0, top: 0 };
const box = { x: 0, y: 0, w: 0, h: 0 }; // live play rectangle handed to scenes
let activePointer = null;
let pod = null; // podium confetti schedule
let timers = []; // one-off UI timeouts, cleared on every screen change

// Hooks for tests and screenshots (window.__quick.order = ['toast', ...] scripts the next match).
const dev = { frames: 0, order: null, get running() { return raf !== 0; }, room, box, state: () => S, round: () => cur };
window.__quick = dev;

const later = (fn, ms) => { const id = setTimeout(fn, Math.max(0, ms)); timers.push(id); return id; };
const clearTimers = () => { for (const id of timers) clearTimeout(id); timers = []; };
const esc = (text) => String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const store = {
  get(area, key) { try { return JSON.parse(window[area].getItem(key) || 'null'); } catch { return null; } },
  set(area, key, value) { try { window[area].setItem(key, JSON.stringify(value)); } catch { /* storage refused */ } },
  del(area, key) { try { window[area].removeItem(key); } catch { /* storage refused */ } },
};

// ───────────────────────── profile ─────────────────────────

const me = { f: 0, c: 0 };
{
  const saved = store.get('localStorage', ME_KEY);
  me.f = Number.isInteger(saved?.f) ? saved.f % FACE_COUNT : Math.floor(Math.random() * FACE_COUNT);
  me.c = Number.isInteger(saved?.c) ? saved.c % COLORS.length : Math.floor(Math.random() * COLORS.length);
}
const profile = () => {
  const name = $('name').value.trim() || 'Player';
  savedName.set(name);
  return { name, avatar: { f: me.f, c: me.c } };
};

function drawMe(swap = false) {
  const el = $('me-sticker');
  el.innerHTML = sticker(me);
  if (swap && !reduced) el.animate([{ transform: 'scale(0.6) rotate(-12deg)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.2,1.6,0.4,1)' });
  for (const b of $('colors').children) b.classList.toggle('on', Number(b.dataset.c) === me.c);
  store.set('localStorage', ME_KEY, me);
  if (room.mode !== 'idle') room.setProfile(profile());
}

// ───────────────────────── layout ─────────────────────────

function measure() {
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  W = r.width; H = r.height; stageRect = r;
  stage.style.setProperty('--u', `${W / 100}px`);
  stage.style.setProperty('--v', `${H / 100}px`);
  R.resize(W, H, window.devicePixelRatio || 1);
  layoutPlay();
}

/** Work out the free rectangle between the HUD and the rival strip. Called on resize and round start, never per frame. */
function layoutPlay() {
  if (stage.dataset.screen !== 'play') return;
  const hudBottom = $('hud').getBoundingClientRect().bottom - stageRect.top;
  const rivalsTop = $('rivals-wrap').getBoundingClientRect().top - stageRect.top;
  const bigEl = $('big');
  bigEl.style.top = `${hudBottom + 2}px`;
  const bigH = bigEl.textContent ? bigEl.offsetHeight : 0;
  const hintH = 34;
  $('hint').style.bottom = `${H - rivalsTop + 8}px`;
  $('choices').style.bottom = `${H - rivalsTop + hintH + 14}px`;
  box.x = 0; box.w = W;
  box.y = hudBottom + 8 + bigH;
  box.h = Math.max(140, rivalsTop - hintH - 8 - box.y);
}

new ResizeObserver(measure).observe(stage);
window.addEventListener('scroll', measure, { passive: true });

// ───────────────────────── screens ─────────────────────────

function show(name) {
  if (stage.dataset.screen === name) return;
  clearTimers();
  stage.dataset.screen = name;
  $('leave').hidden = name === 'menu';
  if (name !== 'play' && name !== 'podium') { stopLoop(); R.begin(0); R.clearParticles(); }
  sfx.slap();
}

function showError(text) {
  const el = $('menu-error');
  el.hidden = !text;
  el.textContent = text || '';
}

function busy(on, label = '') {
  for (const id of ['solo', 'host', 'join']) $(id).disabled = on;
  if (on) { showError(''); $('menu-error').hidden = false; $('menu-error').textContent = label; }
}

function render() {
  if (room.mode === 'idle' || room.mode === 'leaving') { endRound(); show('menu'); return; }
  $('podium').classList.toggle('guest', !room.isHost);
  if (!S) { endRound(); show('lobby'); renderLobby(); return; }
  switch (S.phase) {
    case 'round': enterRound(S.match.round); break;
    case 'results': endRound(); showResults(S.match); break;
    case 'podium': endRound(); showPodium(S.match); break;
    default:
      endRound();
      if (room.mode === 'solo') { room.send({ t: 'start' }); break; } // solo has no lobby: straight into a match
      show('lobby');
      renderLobby();
  }
}

// ───────────────────────── lobby ─────────────────────────

const seatEls = new Map();

function renderLobby() {
  if (stage.dataset.screen !== 'lobby') return;
  const hosting = room.isHost;
  const players = room.players;
  $('lobby').classList.toggle('guest', !hosting);
  $('room-code').textContent = room.code || '.....';
  $('invite').hidden = !room.code;
  const roster = $('roster');
  const seen = new Set();
  players.forEach((p, i) => {
    seen.add(p.id);
    let li = seatEls.get(p.id);
    if (!li) {
      li = document.createElement('li');
      li.className = 'seat';
      li.innerHTML = '<span class="who-s"></span><span class="txt"><b></b><em></em></span>';
      seatEls.set(p.id, li);
    }
    const key = `${JSON.stringify(p.avatar)}|${p.connected}`;
    if (li.dataset.key !== key) { li.dataset.key = key; li.firstChild.innerHTML = sticker(p.avatar, { mood: p.connected ? '' : 'asleep' }); }
    li.querySelector('b').textContent = p.name;
    const bot = p.bot ? BOTS.find((b) => b.key === p.avatar?.bot) : null;
    li.querySelector('em').textContent = !p.connected ? 'Reconnecting...' : p.bot ? (bot?.blurb || 'Bot') : p.host ? (p.id === room.selfId ? 'Host. That is you' : 'Host') : p.id === room.selfId ? 'That is you' : 'Ready';
    li.classList.toggle('me', p.id === room.selfId);
    li.classList.toggle('off', !p.connected);
    const kick = li.querySelector('.kick');
    if (hosting && p.bot && !kick) li.insertAdjacentHTML('beforeend', `<button type="button" class="kick" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">${ICONS.close}</button>`);
    if (roster.children[i] !== li) roster.insertBefore(li, roster.children[i] || null);
  });
  for (const [id, li] of seatEls) if (!seen.has(id)) { li.remove(); seatEls.delete(id); }
  for (const el of [...roster.querySelectorAll('.empty')]) el.remove();
  if (players.length < 8) roster.insertAdjacentHTML('beforeend', '<li class="seat empty">OPEN SEAT</li>');
  roster.style.setProperty('--rows', String(Math.max(2, Math.ceil(Math.min(8, players.length + 1) / 2))));
  const settings = S?.settings || { length: 'classic', bots: 'chill' };
  for (const b of $('set-length').children) b.classList.toggle('on', b.dataset.v === settings.length);
  for (const b of $('set-bots').children) b.classList.toggle('on', b.dataset.v === settings.bots);
  const used = new Set(players.map((p) => p.avatar?.bot).filter(Boolean));
  $('add-bot').disabled = players.length >= 8 || used.size >= BOTS.length;
  $('start').disabled = players.length < 2;
  $('start-note').textContent = players.length < 2 ? 'ADD A BOT OR INVITE SOMEONE TO START' : `${players.length} PLAYERS READY`;
  const rounds = { short: 5, classic: 7, long: 9 }[settings.length] || 7;
  $('lobby-wait').innerHTML = `WAITING FOR THE HOST TO HIT START<small>${rounds} ROUNDS${used.size ? ` · ${esc(settings.bots.toUpperCase())} BOTS` : ''}</small>`;
}

function addBot() {
  const used = new Set(room.players.map((p) => p.avatar?.bot).filter(Boolean));
  const bot = BOTS.find((b) => !used.has(b.key));
  if (!bot || room.players.length >= 8) return;
  room.addBot({ name: bot.name, avatar: { ...bot.avatar, bot: bot.key } });
  sfx.tap();
}

// ───────────────────────── a round on this phone ─────────────────────────

const seatOf = (id) => S?.match?.seats.find((s) => s.id === id);
const sayOf = (C, params) => (typeof C.say === 'function' ? C.say(params) : C.say);

function enterRound(round) {
  if (cur && cur.i === round.i && cur.seed === round.seed) {
    for (const id of round.done) markDone(id);
    if (cur.pending && !round.done.includes(room.selfId)) room.send(cur.pending); // our report was lost with the connection
    return;
  }
  endRound();
  const C = CHALLENGES[round.id];
  const match = S.match;
  const alreadyIn = round.done.includes(room.selfId);
  cur = {
    i: round.i, seed: round.seed, id: round.id, C, round, view: null,
    startPerf: null, started: false, ended: false, lastCount: 9,
    reported: alreadyIn, pending: null, prog: -1, sentProg: -1, lastProgSend: 0, cardOut: false,
  };
  const play = $('play');
  play.dataset.ink = C.ink;
  $('hud-round').textContent = `${round.i + 1}/${match.n}`;
  $('hud-title').textContent = C.title;
  $('hud-say').textContent = sayOf(C, round.params);
  $('timer').firstElementChild.style.transform = 'scaleX(1)';
  $('big').textContent = '';
  $('hint').textContent = '';
  $('stamp').className = '';
  $('count').textContent = '';
  setChoices(null);
  $('choices').classList.remove('on');
  buildRivals(match, round);
  setRivalsLabel(alreadyIn ? "YOU'RE IN. WAITING FOR THE REST" : 'GET READY');

  const card = $('card');
  const late = room.now() > round.startAt - COUNT_STEP * 3;
  $('card-kicker').textContent = round.final ? `FINAL ROUND` : `ROUND ${round.i + 1} OF ${match.n}`;
  $('card-title').innerHTML = C.title.split(' ').map((w) => `<span>${esc(w)}</span>`).join('');
  $('card-say').textContent = sayOf(C, round.params);
  card.className = late ? 'gone' : `in${round.final ? ' double' : ''}`;
  cur.cardOut = late;

  show('play');
  measure();
  const env = {
    R, box, p: round.params, sfx, buzz,
    report: reportResult,
    progress(v) { if (cur) cur.prog = Math.max(0, Math.min(1, v)); },
    stamp: showStamp,
    big: showBig,
    hint(text) { $('hint').textContent = text || ''; },
    choices: setChoices,
  };
  cur.view = VIEWS[round.id](env);
  layoutPlay(); // the scene may have claimed the big counter
  if (alreadyIn) showStamp('LOCKED IN', '');
  startLoop();
}

function endRound() {
  if (!cur) return;
  sfx.sizzle(false);
  cur = null;
  activePointer = null;
  $('card').className = 'gone';
  $('count').textContent = '';
  setChoices(null);
  $('choices').classList.remove('on');
}

function reportResult(res) {
  if (!cur || cur.reported) return;
  cur.reported = true;
  cur.pending = { t: 'r', r: cur.i, d: res };
  room.send(cur.pending);
  setRivalsLabel("YOU'RE IN. WAITING FOR THE REST");
}

function showStamp(text, tone = '') {
  const el = $('stamp');
  el.textContent = text;
  el.className = '';
  void el.offsetWidth; // restart the stamp animation (event-time only, never per frame)
  el.style.top = `${Math.round((cur?.view?.stampY ?? 0.31) * 100)}%`; // a scene can keep the stamp off its star's face
  el.className = `on ${tone}${text.length > 10 ? ' long' : ''}`;
  if (!tone) sfx.stamp();
}

function showBig(text) {
  const el = $('big');
  const was = el.textContent;
  el.textContent = text;
  if (!was && stage.dataset.screen === 'play') layoutPlay();
  if (was && !reduced) el.animate([{ transform: 'scale(1.22)' }, { transform: 'none' }], { duration: 110, easing: 'ease-out' });
}

let choiceCb = null;
function setChoices(list, cb) {
  const el = $('choices');
  choiceCb = cb || null;
  if (!list) { for (const b of el.children) if (!b.classList.contains('picked')) b.classList.add('dim'); return; }
  el.innerHTML = list.map((n) => `<button type="button" class="choice" data-n="${n}"><span>${n}</span></button>`).join('');
  el.classList.add('on');
}
$('choices').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('.choice');
  if (!b || !choiceCb || !cur) return;
  e.preventDefault();
  const cb = choiceCb;
  choiceCb = null;
  b.classList.add('picked');
  for (const other of $('choices').children) if (other !== b) other.classList.add('dim');
  cb(Number(b.dataset.n), timeOf(e));
});

// ── the rival strip: who is done, who is still going ──
let rivalEls = new Map();
function buildRivals(match, round) {
  const online = new Map(room.players.map((p) => [p.id, p.connected]));
  rivalEls = new Map();
  const ul = $('rivals');
  ul.innerHTML = '';
  ul.classList.toggle('live', Boolean(CHALLENGES[round.id].progress));
  for (const seat of match.seats) {
    const li = document.createElement('li');
    li.className = `rival${seat.id === room.selfId ? ' me' : ''}${round.done.includes(seat.id) ? ' done' : ''}${online.get(seat.id) === false || !online.has(seat.id) ? ' off' : ''}`;
    li.innerHTML = `<span class="who-s">${sticker(seat.avatar, { shadow: false })}</span><span class="bar"><i></i></span><span class="tick">${ICONS.check}</span>`;
    ul.appendChild(li);
    rivalEls.set(seat.id, { li, bar: li.querySelector('i'), v: -1 });
  }
}
function markDone(id) {
  const r = rivalEls.get(id);
  if (!r || r.li.classList.contains('done')) return;
  r.li.classList.add('done');
  if (id !== room.selfId) sfx.tick();
  if (id === room.selfId && cur) cur.pending = null;
}
function setProgress(map) {
  for (const id in map) {
    const r = rivalEls.get(id);
    if (!r || r.v === map[id]) continue;
    r.v = map[id];
    r.bar.style.transform = `scaleX(${map[id]})`;
  }
}
function setRivalsLabel(text) { $('rivals-label').textContent = text; }

// ───────────────────────── the one frame loop ─────────────────────────

function startLoop() {
  if (raf || document.hidden) return;
  lastPerf = performance.now();
  raf = requestAnimationFrame(frame);
}
function stopLoop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(50, now - lastPerf);
  lastPerf = now;
  dev.frames++;
  const screen = stage.dataset.screen;
  if (screen === 'play' && cur) {
    // Until the start, keep re-reading the shared clock (the estimate sharpens); then freeze it.
    if (!cur.started) cur.startPerf = now + (cur.round.startAt - room.now());
    const t = now - cur.startPerf;
    const duration = cur.C.duration;
    if (t < 0) {
      const n = Math.ceil(-t / COUNT_STEP);
      if (n <= 3 && n !== cur.lastCount) {
        cur.lastCount = n;
        if (!cur.cardOut) { cur.cardOut = true; $('card').className = 'out'; }
        const el = $('count');
        el.className = '';
        el.innerHTML = `<span>${n}</span>`;
        sfx.count(n);
      }
    } else if (!cur.started) {
      cur.started = true;
      if (!cur.cardOut) { cur.cardOut = true; $('card').className = 'gone'; }
      if (t < 400) {
        const el = $('count');
        el.className = 'go';
        el.innerHTML = '<span>GO!</span>';
        sfx.count(0);
        buzz(20);
      } else $('count').textContent = '';
      if (!cur.reported) setRivalsLabel('GO GO GO');
    }
    if (cur.started && !cur.ended) {
      timerBar.style.transform = `scaleX(${Math.max(0, 1 - t / duration)})`;
      if (t >= duration) {
        cur.ended = true;
        cur.view.end?.();
        if (!cur.reported) setRivalsLabel("TIME'S UP!");
      }
    }
    if (cur.prog !== cur.sentProg && now - cur.lastProgSend > 200 && !cur.reported) {
      cur.sentProg = cur.prog; cur.lastProgSend = now;
      room.send({ t: 'p', r: cur.i, v: cur.prog }, { fast: true });
    }
    R.begin(now);
    cur.view.frame(t, dt);
    R.particles(dt);
  } else if (screen === 'podium' && pod) {
    if (now < pod.until && now >= pod.next) {
      pod.next = now + 200;
      R.burst(W * (0.1 + Math.random() * 0.8), -10, 'mix', 9, 260, 1.4, Math.PI / 2);
    }
    R.begin(now);
    R.particles(dt);
    if (now >= pod.until && !R.busy) { pod = null; stopLoop(); }
  } else stopLoop();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopLoop();
  else if ((stage.dataset.screen === 'play' && cur) || (stage.dataset.screen === 'podium' && pod)) startLoop();
});

// ───────────────────────── input ─────────────────────────

function timeOf(e) {
  if (!cur || cur.startPerf === null) return -1;
  const now = performance.now();
  const stamp = e && e.timeStamp > 0 && Math.abs(now - e.timeStamp) < 250 ? e.timeStamp : now;
  return stamp - cur.startPerf;
}
const live = () => Boolean(cur && cur.view && cur.started && !cur.ended);

const pad = $('pad');
const timerBar = $('timer').firstElementChild;
pad.addEventListener('pointerdown', (e) => {
  audio.unlock();
  e.preventDefault();
  if (!live()) return;
  if (activePointer === null) {
    activePointer = e.pointerId;
    try { pad.setPointerCapture(e.pointerId); } catch { /* fine */ }
  } else if (cur.id !== 'mash') return; // extra fingers only count when mashing
  cur.view.down?.(e.clientX - stageRect.left, e.clientY - stageRect.top, timeOf(e));
});
pad.addEventListener('pointermove', (e) => {
  if (e.pointerId !== activePointer || !live()) return;
  cur.view.move?.(e.clientX - stageRect.left, e.clientY - stageRect.top, timeOf(e));
});
const lift = (e) => {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  if (cur?.view) cur.view.up?.(e.clientX - stageRect.left, e.clientY - stageRect.top, timeOf(e));
};
pad.addEventListener('pointerup', lift);
pad.addEventListener('pointercancel', lift);

window.addEventListener('keydown', (e) => {
  if (stage.dataset.screen !== 'play' || !live() || e.repeat || !$('dialog').hidden) return;
  if (['Space', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  cur.view.key?.(e.code, true, timeOf(e));
});
window.addEventListener('keyup', (e) => {
  if (stage.dataset.screen !== 'play' || !cur?.view) return;
  cur.view.key?.(e.code, false, timeOf(e));
});
for (const type of ['contextmenu', 'dblclick', 'gesturestart', 'selectstart']) {
  stage.addEventListener(type, (e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); });
}
document.addEventListener('touchmove', (e) => { if (!e.target.closest?.('.sheet')) e.preventDefault(); }, { passive: false });
document.addEventListener('pointerdown', () => audio.unlock(), { passive: true });
document.addEventListener('keydown', () => audio.unlock(), { passive: true });

// ───────────────────────── results ─────────────────────────

let resKey = '';
let resMode = '';

function showResults(match) {
  const last = match.last;
  const key = `${last.i}:${last.at}`;
  if (resKey !== key) { resKey = key; resMode = ''; }
  const isLast = last.i === match.n - 1;
  const wantTable = !isLast && room.now() >= last.tableAt;
  if (!wantTable && resMode !== 'flash') {
    resMode = 'flash';
    show('results');
    buildFlash(match);
    if (!isLast) later(() => { if (S?.phase === 'results' && resKey === key && resMode === 'flash') { resMode = 'table'; buildTable(S.match); } }, last.tableAt - room.now());
  } else if (wantTable && resMode !== 'table') {
    resMode = 'table';
    show('results');
    buildTable(match);
  }
}

function doodle(pts) {
  let d = '';
  for (let i = 0; i < pts.length; i += 2) d += `${i ? 'L' : 'M'}${pts[i]} ${pts[i + 1]}`;
  return `<svg class="doodle" viewBox="0 0 1000 1000" aria-hidden="true"><path d="${d}" fill="none" stroke="#2a50e8" stroke-width="80" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function buildFlash(match) {
  const last = match.last;
  const C = CHALLENGES[last.id];
  $('res-kicker').textContent = `${last.final ? 'FINAL ROUND, DOUBLE POINTS' : `ROUND ${last.i + 1} OF ${match.n}`} · RESULTS`;
  $('res-title').textContent = C.title;
  const rows = last.rows;
  $('res-rows').innerHTML = rows.map((row, i) => {
    const seat = seatOf(row.id) || { name: '?', avatar: null };
    const delay = reduced ? 0 : (rows.length - 1 - i) * 150 + 200;
    const cls = `row in${row.id === room.selfId ? ' me' : ''}${row.bust ? ' bust' : ''}${row.perfect && !row.bust ? ' perfect' : ''}`;
    const extra = last.id === 'circle' && row.res?.pts ? doodle(row.res.pts) : '';
    return `<li class="${cls}" style="animation-delay:${delay}ms">`
      + `<span class="rank">${row.bust ? 'X' : row.rank}</span>`
      + `<span class="who-s">${sticker(seat.avatar, { mood: row.none ? 'asleep' : '', shadow: false })}</span>`
      + `<span class="txt"><b>${esc(seat.name)}</b><em>${extra}${esc(row.label)}</em></span>`
      + `<span class="pts">${row.pts ? `+${row.pts}` : '0'}<small>PTS</small></span></li>`;
  }).join('');
  rows.forEach((row, i) => later(() => { if (i === 0) { sfx.stamp(); buzz(25); } else sfx.row(rows.length - i); }, reduced ? 0 : (rows.length - 1 - i) * 150 + 200));
  const mine = rows.find((row) => row.id === room.selfId);
  if (mine) later(() => { if (mine.rank === 1 && !mine.bust) sfx.great(); else if (mine.bust) sfx.bad(); }, rows.length * 150 + 420);
  $('res-foot').textContent = last.i === match.n - 1 ? 'AND THE WINNER IS...' : 'LEAGUE TABLE NEXT';
  const top = rows[0];
  const winners = rows.filter((row) => !row.bust && row.rank === 1);
  let hero = '<p><b>NOBODY</b>SCORES. YIKES.</p>';
  if (winners.length > 1) hero = `<p><b>${winners.length}-WAY TIE</b>FOR FIRST</p>`;
  else if (winners.length === 1) {
    const seat = seatOf(top.id) || { name: '?', avatar: null };
    hero = `<span class="who-s">${sticker(seat.avatar)}</span><p><b>${top.id === room.selfId ? 'YOU' : esc(seat.name.toUpperCase())}</b>${top.id === room.selfId ? 'TAKE' : 'TAKES'} THE ROUND<small>${esc(top.label)}${top.perfect ? ' · PERFECT' : ''}</small></p>`;
  }
  $('res-hero').innerHTML = `<div class="hero" style="animation-delay:${reduced ? 0 : rows.length * 150 + 350}ms">${hero}</div>`;
}

function buildTable(match) {
  const last = match.last;
  const ids = match.seats.map((s) => s.id);
  const table = standings(match.totals, ids);
  const gained = new Map(last.rows.map((row) => [row.id, row.pts]));
  const oldOrder = ids.map((id, seat) => ({ id, seat, place: last.before[id] || 99 })).sort((a, b) => a.place - b.place || a.seat - b.seat).map((x) => x.id);
  $('res-kicker').textContent = `AFTER ROUND ${last.i + 1} OF ${match.n}`;
  $('res-title').textContent = 'LEAGUE TABLE';
  const ol = $('res-rows');
  ol.innerHTML = table.map((row) => {
    const seat = seatOf(row.id) || { name: '?', avatar: null };
    const moved = last.i === 0 ? 0 : (last.before[row.id] || row.place) - row.place;
    const move = moved > 0 ? `<span class="move up">UP ${moved}</span>` : moved < 0 ? `<span class="move down">DOWN ${-moved}</span>` : '';
    return `<li class="row${row.id === room.selfId ? ' me' : ''}" data-id="${esc(row.id)}">`
      + `<span class="rank">${row.place}</span>`
      + `<span class="who-s">${sticker(seat.avatar, { shadow: false })}</span>`
      + `<span class="txt"><b>${esc(seat.name)}</b><em>+${gained.get(row.id) || 0} THIS ROUND ${move}</em></span>`
      + `<span class="pts">${row.total}<small>PTS</small></span></li>`;
  }).join('');
  sfx.slap();
  if (!reduced && ol.firstElementChild) { // FLIP: start every row where it stood before this round, then let go
    const rowH = ol.firstElementChild.offsetHeight;
    const items = [...ol.children];
    items.forEach((li, i) => { li.style.transform = `translateY(${(oldOrder.indexOf(li.dataset.id) - i) * rowH}px)`; });
    void ol.offsetWidth;
    later(() => { for (const li of items) { li.classList.add('flip'); li.style.transform = ''; } sfx.swish(); }, 380);
  }
  $('res-foot').textContent = last.i + 2 === match.n ? 'FINAL ROUND NEXT: DOUBLE POINTS!' : `ROUND ${last.i + 2} COMING UP`;
  const lead = table[0];
  const tied = table.filter((row) => row.place === 1).length;
  const seat = seatOf(lead.id) || { name: '?', avatar: null };
  const gap = table[1] ? lead.total - table[1].total : 0;
  const left = match.n - last.i - 1;
  $('res-hero').innerHTML = `<div class="hero" style="animation-delay:${reduced ? 0 : 700}ms">${tied > 1
    ? `<p><b>DEAD HEAT</b>AT THE TOP<small>${left} ROUND${left === 1 ? '' : 'S'} TO GO</small></p>`
    : `<span class="who-s">${sticker(seat.avatar)}</span><p><b>${lead.id === room.selfId ? 'YOU' : esc(seat.name.toUpperCase())}</b>${lead.id === room.selfId ? 'LEAD' : 'LEADS'} BY ${gap}<small>${left} ROUND${left === 1 ? '' : 'S'} TO GO</small></p>`}</div>`;
}

// ───────────────────────── podium ─────────────────────────

let podKey = 0;

function showPodium(match) {
  if (podKey === match.podiumAt && stage.dataset.screen === 'podium') return;
  podKey = match.podiumAt;
  const ids = match.seats.map((s) => s.id);
  const table = standings(match.totals, ids);
  const step = (row, cls) => {
    if (!row) return '<div class="step"></div>';
    const seat = seatOf(row.id) || { name: '?', avatar: null };
    return `<div class="step ${cls}">${cls === 'first' ? `<div class="cup">${trophy()}</div>` : ''}<div class="who-s">${sticker(seat.avatar)}</div><b>${esc(seat.name)}</b>`
      + `<div class="block"><div><span>${row.place}</span><small>${row.total} PTS</small></div></div></div>`;
  };
  $('pod-top').innerHTML = step(table[1], 'second') + step(table[0], 'first') + step(table[2], 'third');
  $('pod-rest').innerHTML = table.slice(3).map((row) => {
    const seat = seatOf(row.id) || { name: '?', avatar: null };
    return `<li><span>${row.place}.</span><span class="who-s">${sticker(seat.avatar, { shadow: false })}</span><b>${esc(seat.name)}</b><i>${row.total}</i></li>`;
  }).join('');
  const tied = table[1]?.place === 1;
  const title = tied ? 'DEAD HEAT' : table[0]?.id === room.selfId ? 'YOU WIN!' : 'CHAMPION';
  document.querySelector('.pod-title').classList.toggle('long', title.length > 8);
  document.querySelector('.pod-title').textContent = title;
  document.querySelector('.pod-title').dataset.t = title;
  $('pod-wait').textContent = 'WAITING FOR THE HOST TO GO AGAIN';
  show('podium');
  sfx.fanfare();
  buzz([30, 60, 30, 60, 120]);
  if (!reduced) { pod = { until: performance.now() + 3600, next: 0 }; startLoop(); }
}

// ───────────────────────── hosting, joining, leaving ─────────────────────────

function startHosting() {
  game = createGame({
    players: () => room.players,
    broadcast: (msg, opts) => room.broadcast(msg, opts),
    sendTo: (id, msg) => room.sendTo(id, msg),
    now: () => room.now(),
    lock: (v) => room.lock(v),
    forceOrder: () => dev.order,
  });
  clearInterval(tickTimer);
  tickTimer = setInterval(() => game?.tick(), 50);
  game.publish();
}

function stopHosting() {
  clearInterval(tickTimer);
  tickTimer = 0;
  game = null;
}

function playSolo() {
  audio.unlock();
  showError('');
  S = null;
  room.solo(profile());
  for (const bot of BOTS.slice(0, 3)) room.addBot({ name: bot.name, avatar: { ...bot.avatar, bot: bot.key } });
  startHosting();
}

async function hostRoom() {
  audio.unlock();
  busy(true, 'OPENING A ROOM...');
  try {
    S = null;
    await room.host(profile());
    showError('');
    startHosting();
    render();
  } catch (error) {
    showError(error?.message || 'Could not open a room.');
  } finally { busy(false); }
}

/** Safety net: the host sends a snapshot to every joiner, but if that one message is missed, ask for it. */
function askForState(n) {
  setTimeout(() => {
    if (S || room.mode !== 'guest') return;
    room.send({ t: 'sync' });
    if (n < 6) askForState(n + 1);
  }, 900 + n * 600);
}

async function joinRoom(code, auto = false) {
  if (!auto) audio.unlock(); // (an automatic rejoin is not a user gesture)
  busy(true, auto ? `REJOINING ROOM ${code}...` : `JOINING ROOM ${String(code).toUpperCase()}...`);
  try {
    S = null;
    const who = profile();
    await room.join(code, who);
    // Remember the seat's identity for this tab, so a reload comes back as the same player.
    store.set('sessionStorage', REJOIN_KEY, { code: room.code, name: who.name, f: me.f, c: me.c });
    showError('');
    render();
    askForState(0);
  } catch (error) {
    store.del('sessionStorage', REJOIN_KEY);
    busy(false);
    showError(error?.message || 'Could not join that room.');
    return;
  }
  busy(false);
}

async function leaveRoom() {
  stopHosting();
  store.del('sessionStorage', REJOIN_KEY);
  S = null;
  $('net').hidden = true;
  endRound();
  show('menu');
  await room.leave();
  render();
}

room.on('intent', (msg, from) => game?.intent(msg, from));
room.on('join', (player) => game?.sync(player.id));
room.on('rejoin', (player) => game?.sync(player.id));
room.on('roster', () => {
  renderLobby();
  if (cur) { // connection state on the rival strip
    const online = new Map(room.players.map((p) => [p.id, p.connected]));
    for (const [id, r] of rivalEls) r.li.classList.toggle('off', online.get(id) !== true);
  }
});
room.on('state', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'S') { S = msg; render(); }
  else if (msg.t === 'done') {
    const round = S?.match?.round;
    if (!round || msg.r !== round.i) return;
    if (!round.done.includes(msg.id)) round.done.push(msg.id);
    markDone(msg.id);
  } else if (msg.t === 'prog') {
    if (cur && msg.r === cur.i && msg.p && typeof msg.p === 'object') setProgress(msg.p);
  }
});
room.on('status', (state, text) => {
  const el = $('net');
  if (state === 'reconnecting') { el.hidden = false; el.textContent = 'RECONNECTING...'; } else if (state !== 'connecting') el.hidden = true;
  if (state === 'connected' && text) sfx.good();
});
room.on('close', (reason) => {
  stopHosting();
  store.del('sessionStorage', REJOIN_KEY);
  S = null;
  $('net').hidden = true;
  closeDialog();
  render();
  showError(reason || 'The room closed.');
});

// ───────────────────────── dialogs ─────────────────────────

function openDialog(title, bodyHtml, actions) {
  $('dialog-title').textContent = title;
  $('dialog-body').innerHTML = bodyHtml;
  const wrap = $('dialog-actions');
  wrap.innerHTML = '';
  for (const action of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${action.ink}`;
    b.innerHTML = `<span>${esc(action.label)}</span>`;
    b.addEventListener('click', () => { closeDialog(); action.run?.(); });
    wrap.appendChild(b);
  }
  $('dialog').hidden = false;
  sfx.slap();
}
function closeDialog() { $('dialog').hidden = true; }
$('dialog').addEventListener('pointerdown', (e) => { if (e.target === $('dialog')) closeDialog(); });

function howTo() {
  openDialog('HOW TO PLAY', `<ol>
    <li><b>1</b>Every round is one silly challenge. Everyone plays it at the same moment, each on their own phone.</li>
    <li><b>2</b>You get one line of instructions and about seven seconds. One thumb is enough.</li>
    <li><b>3</b>Best result takes 10 points, then 7, 5, 4... A perfect earns +2. Jump the gun or pop the fish and you get nothing.</li>
    <li><b>4</b>The last round is worth double. Most points takes the trophy.</li>
  </ol>`, [{ label: 'GOT IT', ink: 'ink-yellow' }]);
}

function confirmLeave() {
  const hosting = room.mode === 'host';
  openDialog('LEAVE?', `<p>${hosting ? 'You are the host. Leaving ends the room for everyone.' : room.mode === 'solo' ? 'This ends your solo match.' : 'You can come back with the same code while the room is open.'}</p>`, [
    { label: 'STAY', ink: 'ink-yellow' },
    { label: 'LEAVE', ink: 'ink-pink', run: leaveRoom },
  ]);
}

// ───────────────────────── wiring ─────────────────────────

$('mascot').innerHTML = mascot();
$('face-prev').innerHTML = ICONS.left;
$('face-next').innerHTML = ICONS.right;
$('leave').innerHTML = ICONS.leave;
const drawSound = () => { $('sound').innerHTML = audio.enabled ? ICONS.soundOn : ICONS.soundOff; $('sound').setAttribute('aria-pressed', String(audio.enabled)); };
drawSound();
$('colors').innerHTML = COLORS.map((c, i) => `<button type="button" data-c="${i}" aria-label="${c.name}"><i style="--c:${c.fill}"></i></button>`).join('');

$('name').value = savedName.get();
$('name').addEventListener('change', () => { if (room.mode !== 'idle') room.setProfile(profile()); else savedName.set($('name').value.trim()); });
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
$('face-prev').addEventListener('click', () => { me.f = (me.f + FACE_COUNT - 1) % FACE_COUNT; sfx.tap(); drawMe(true); });
$('face-next').addEventListener('click', () => { me.f = (me.f + 1) % FACE_COUNT; sfx.tap(); drawMe(true); });
$('me-sticker').addEventListener('click', () => { me.f = (me.f + 1) % FACE_COUNT; sfx.tap(); drawMe(true); });
$('colors').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; me.c = Number(b.dataset.c); sfx.tap(); drawMe(true); });
$('solo').addEventListener('click', playSolo);
$('host').addEventListener('click', hostRoom);
$('join').addEventListener('click', () => joinRoom($('code').value));
$('code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); });
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); joinRoom(e.target.value); } });
$('how').addEventListener('click', howTo);
$('sound').addEventListener('click', () => { audio.toggle(); drawSound(); sfx.tap(); });
$('leave').addEventListener('click', confirmLeave);
$('invite').addEventListener('click', async () => {
  const outcome = await shareInvite({ url: room.inviteUrl(), title: 'Quick, Quick!', text: `Join my game: room ${room.code}` });
  $('invite-label').textContent = outcome === 'copied' ? 'LINK COPIED' : outcome === 'shared' ? 'SENT!' : 'SHARE THE CODE';
  later(() => { $('invite-label').textContent = 'INVITE'; }, 1800);
});
$('add-bot').addEventListener('click', addBot);
$('roster').addEventListener('click', (e) => { const b = e.target.closest('.kick'); if (b && room.isHost) { room.remove(b.dataset.id); sfx.tap(); } });
$('set-length').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { room.send({ t: 'set', length: b.dataset.v }); sfx.tap(); } });
$('set-bots').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { room.send({ t: 'set', bots: b.dataset.v }); sfx.tap(); } });
$('start').addEventListener('click', () => room.send({ t: 'start' }));
$('again').addEventListener('click', () => room.send({ t: 'again' }));

drawMe();
measure();

// An invite link drops you straight at "type your name and join"; a reload mid-game puts you back in your seat.
const invited = roomCodeFromUrl();
const rejoin = store.get('sessionStorage', REJOIN_KEY);
if (rejoin?.code && (!invited || invited === rejoin.code)) {
  $('code').value = rejoin.code;
  if (typeof rejoin.name === 'string' && rejoin.name) $('name').value = rejoin.name;
  if (Number.isInteger(rejoin.f) && Number.isInteger(rejoin.c)) { me.f = rejoin.f % FACE_COUNT; me.c = rejoin.c % COLORS.length; drawMe(); }
  joinRoom(rejoin.code, true);
} else if (invited) {
  $('code').value = invited;
  $('menu').classList.add('invited');
  $('invite-note').hidden = false;
  $('invite-note').querySelector('b').textContent = invited;
}
$('show-all').addEventListener('click', () => { $('menu').classList.remove('invited'); $('invite-note').hidden = true; });
