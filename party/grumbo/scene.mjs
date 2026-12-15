// The picture: Grumbo's pantry as a stack of paper layers. Every moving part is
// its own element so animation is transforms and opacity only; the art inside
// each is painted once. Positions are in design units (the world is 390 wide,
// 520 tall, anchored to the bottom of the scene) scaled by the CSS var --u.

import * as art from './art.mjs';
import { THIEVES } from './art.mjs';

const WORLD_W = 390;
const WORLD_H = 520;
const NEED_H = 500; // design height we would like to show before shrinking
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const U = (n) => `calc(var(--u) * ${n})`;

function piece(a, { x = 0, y = 0, w = a.w, cls = '', shadow = false, parent } = {}) {
  const el = document.createElement('div');
  el.className = `pc ${cls}`;
  const h = (w * a.h) / a.w;
  el.style.cssText = `left:${U(x)};top:${U(y)};width:${U(w)};height:${U(h)}`;
  el.innerHTML = `<svg viewBox="0 0 ${a.w} ${a.h}"${shadow ? ' class="dsh"' : ''}>${a.svg}</svg>`;
  parent?.appendChild(el);
  return el;
}
function box(cls, parent, style = '') {
  const el = document.createElement('div');
  el.className = cls;
  if (style) el.style.cssText = style;
  parent?.appendChild(el);
  return el;
}

export function createScene(root, { sfx = () => {} } = {}) {
  root.classList.add('scene');
  root.innerHTML = '';
  let u = 1; // px per design unit
  let seats = [];
  let thieves = new Map(); // id -> { el, look, x, y, k, sackEl, sackNum, bankNum, sack, bank, level }
  let mood = 0;
  let live = new Set(); // running one-shot animations, so a jump can cancel them

  // ── static stage ──
  const back = piece(art.caveBack(), { cls: 'cave-back', parent: root });
  back.style.cssText = `left:50%;bottom:0;width:${U(700)};height:${U(900)};margin-left:${U(-350)}`;
  back.firstChild.setAttribute('preserveAspectRatio', 'xMidYMax slice');
  box('cave-glow', root);
  const archFar = piece(art.caveArch(0), { cls: 'arch', shadow: true, parent: root });
  const floor = piece(art.caveFloor(), { cls: 'floor', shadow: true, parent: root });
  const world = box('world', root);
  const archNear = piece(art.caveArch(1), { cls: 'arch near', shadow: true, parent: root });
  for (const el of [archFar, archNear]) el.style.cssText = `left:50%;bottom:0;width:${U(700)};height:${U(900)};margin-left:${U(-350)}`;
  floor.style.cssText = `left:50%;bottom:0;width:max(100%, ${U(430)});height:${U(126)};transform:translateX(-50%)`;
  floor.firstChild.setAttribute('preserveAspectRatio', 'none');
  box('dawn-light', root);
  const lip = piece(art.caveLip(), { cls: 'lip', shadow: true, parent: root });
  lip.style.cssText = `left:50%;bottom:0;width:max(100%, ${U(430)});height:${U(82)};transform:translateX(-50%)`;
  lip.firstChild.setAttribute('preserveAspectRatio', 'none');
  const front = box('world world-front', root); // thieves and effects, in front of the cave mouth
  const flash = box('flash', root);

  // ── the world: back to front ──
  piece(art.notice(), { x: 242, y: 92, w: 72, cls: 'notice', shadow: true, parent: world });
  const lightPool = box('light-pool', world);
  const popup = box('popup', world);
  const pBurst = piece(art.burst(), { x: -25, y: -30, w: 440, cls: 'p-burst', parent: popup });
  const G = { x: 42, y: 136 };
  const grumbo = box('grumbo m0', world, `left:${U(G.x)};top:${U(G.y)};width:${U(310)};height:${U(240)}`);
  const gBody = piece(art.grumboBody(), { x: 0, y: 0, cls: 'g-body', shadow: true, parent: grumbo });
  const pTorso = piece(art.grumboTorso(), { x: 55, y: 96, w: 280, cls: 'p-torso', shadow: true, parent: popup });
  const pArmL = piece(art.grumboArm(), { x: 22, y: 70, w: 104, cls: 'p-arm p-arm-l', shadow: true, parent: popup });
  const pArmR = piece(art.grumboArm(), { x: 264, y: 70, w: 104, cls: 'p-arm p-arm-r', shadow: true, parent: popup });
  const pHead = box('p-head', popup, `left:${U(78)};top:${U(12)};width:${U(234)};height:${U(214)}`);
  piece(art.grumboEar(), { x: 4, y: 2, w: 58, cls: 'p-ear', shadow: true, parent: pHead });
  piece(art.grumboEar(), { x: 172, y: 2, w: 58, cls: 'p-ear flip', shadow: true, parent: pHead });
  piece(art.grumboHead('awake'), { x: 0, y: 0, w: 234, cls: 'p-face', shadow: true, parent: pHead });
  piece(art.grumboCap(), { x: 62, y: -58, w: 150, cls: 'p-cap', shadow: true, parent: pHead });

  const hoard = piece(art.hoard(), { x: 15, y: 286, w: 360, cls: 'hoard', shadow: true, parent: world });
  hoard.style.height = U(152);
  hoard.firstChild.setAttribute('preserveAspectRatio', 'none');
  // Parts of the sleeper that lie in front of the hoard.
  const gFront = box('grumbo g-front m0', world, `left:${U(G.x)};top:${U(G.y)};width:${U(310)};height:${U(240)}`);
  const gSlipper = piece(art.grumboSlipper(), { x: 258, y: 168, w: 66, cls: 'g-slipper', shadow: true, parent: gFront });
  const gTail = piece(art.grumboTail(), { x: 176, y: 152, w: 124, cls: 'g-tail', shadow: true, parent: gFront });
  const gPawR = piece(art.grumboPaw(), { x: 92, y: 204, w: 70, cls: 'g-paw', shadow: true, parent: gFront });
  const gHead = box('g-head', gFront, `left:${U(-14)};top:${U(62)};width:${U(184)};height:${U(168)}`);
  const gEarL = piece(art.grumboEar(), { x: 4, y: -4, w: 46, cls: 'g-ear g-ear-l', shadow: true, parent: gHead });
  const gEarR = piece(art.grumboEar(), { x: 134, y: -4, w: 46, cls: 'g-ear g-ear-r flip', shadow: true, parent: gHead });
  const gFace = piece(art.grumboHead('sleep'), { x: 0, y: 0, w: 184, cls: 'g-face', shadow: true, parent: gHead });
  const eyeArt = art.grumboEye();
  const HS = 184 / 220; // head art scale
  const gEye = box('g-eye', gHead, `position:absolute;left:${U((114 + 10) * HS)};top:${U((60 + 12) * HS)};width:${U(48 * HS)};height:${U(30 * HS)}`);
  gEye.innerHTML = ['white', 'iris', 'lid'].map((part) => `<svg class="g-${part}" viewBox="0 0 48 30">${eyeArt[part]}</svg>`).join('');
  const gCap = piece(art.grumboCap(), { x: 48, y: -50, w: 122, cls: 'g-cap', shadow: true, parent: gHead });
  const gPawL = piece(art.grumboPaw(), { x: -6, y: 202, w: 74, cls: 'g-paw g-paw-l', shadow: true, parent: gFront });
  const gBubble = piece(art.bubble(), { x: 30, y: 140, w: 38, cls: 'g-bubble', parent: gFront });
  const zs = box('g-zs', gFront, `left:${U(150)};top:${U(20)}`);
  zs.innerHTML = '<b>z</b><b>Z</b><b>Z</b>';
  const roar = box('roar', world, `left:${U(26)};top:${U(236)};width:${U(338)}`);
  roar.innerHTML = `${art.svg(art.roarBalloon())}<span></span>`;
  box('light-wash', world);
  box('dawn-beam', world);

  // candles stand on the floor, in front of everything but the thieves
  const candles = [];
  for (const [x, y, k] of [[4, 356, 0], [348, 364, 1]]) {
    const c = box(`candle c${k}`, front, `left:${U(x)};top:${U(y)};width:${U(36)}`);
    c.innerHTML = `<i class="halo"></i>${art.svg(art.flame(), 'flame')}${art.svg(art.candle(), 'wax dsh')}`;
    candles.push(c);
  }
  const thiefLayer = box('thieves', front);
  const fx = box('fx', front);

  // ── sizing ──
  function layout() {
    const w = root.clientWidth; const h = root.clientHeight;
    if (!w || !h) return;
    const base = Math.min(w / WORLD_W, 1.5);
    const fit = Math.max(0.74, Math.min(1, h / (NEED_H * base)));
    u = base * fit;
    root.style.setProperty('--u', `${u.toFixed(4)}px`);
  }
  const observer = new ResizeObserver(layout);
  observer.observe(root);
  layout();

  // ── one-shot animation helpers ──
  function run(el, frames, opts) {
    if (!el.animate) return { finished: Promise.resolve(), cancel() {} };
    const anim = el.animate(frames, { easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'none', ...opts });
    live.add(anim);
    const done = () => live.delete(anim);
    anim.finished.then(done, done);
    return anim;
  }
  const px = (n) => n * u;
  const after = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };
  let timers = new Set();
  function cancelAll() {
    for (const id of timers) clearTimeout(id);
    timers = new Set();
    for (const anim of live) { try { anim.cancel(); } catch { /* gone */ } }
    live = new Set();
    fx.innerHTML = '';
  }

  /** Throw a little piece of art along an arc between two points (design units). */
  function fly(a, from, to, { w = 22, dur = 420, delay = 0, lift = 46, spin = 200, grow = [1, 1], fade = true, cls = '' } = {}) {
    const el = piece(a, { x: -w / 2, y: (-w * a.h) / a.w / 2, w, cls: `fly ${cls}`, shadow: true, parent: fx });
    const frames = [];
    const n = 8;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t - Math.sin(Math.PI * t) * lift;
      const sc = grow[0] + (grow[1] - grow[0]) * t;
      frames.push({ transform: `translate(${px(x)}px, ${px(y)}px) rotate(${spin * t}deg) scale(${sc})`, opacity: fade && i === n ? 0.2 : 1, offset: t });
    }
    el.style.opacity = '0';
    const anim = run(el, frames, { duration: dur, delay, easing: 'linear', fill: 'forwards' });
    anim.finished.then(() => el.remove(), () => el.remove());
    return anim;
  }

  function puff(at, { count = 6, color = '#f7e9cb', size = 7, spread = 26, dur = 520, delay = 0 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random();
      const el = box('bit', fx, `left:${U(at.x)};top:${U(at.y)};width:${U(size)};height:${U(size)};background:${color}`);
      el.style.opacity = '0';
      const d = spread * (0.6 + Math.random() * 0.6);
      const anim = run(el, [
        { transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 1 },
        { transform: `translate(calc(-50% + ${px(Math.cos(a) * d)}px), calc(-50% + ${px(Math.sin(a) * d - 8)}px)) scale(1) rotate(${120 + Math.random() * 200}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(calc(-50% + ${px(Math.cos(a) * d * 1.15)}px), calc(-50% + ${px(Math.sin(a) * d + 10)}px)) scale(.2) rotate(${300 + Math.random() * 200}deg)`, opacity: 0 },
      ], { duration: dur, delay, fill: 'forwards' });
      anim.finished.then(() => el.remove(), () => el.remove());
    }
  }

  function ring(at, strength) {
    if (REDUCED) return;
    for (let i = 0; i < Math.min(3, 1 + Math.floor(strength / 2)); i++) {
      const el = box('noise-ring', fx, `left:${U(at.x)};top:${U(at.y)}`);
      const size = 26 + strength * 12;
      const anim = run(el, [
        { transform: 'translate(-50%,-50%) scale(.2)', opacity: 0.7 },
        { transform: `translate(-50%,-50%) scale(${size / 20})`, opacity: 0 },
      ], { duration: 520 + strength * 40, delay: i * 110, fill: 'forwards', easing: 'ease-out' });
      el.style.opacity = '0';
      anim.finished.then(() => el.remove(), () => el.remove());
    }
  }

  // ── thieves ──
  const sackLevel = (n) => (n <= 0 ? 0 : n <= 3 ? 1 : n <= 8 ? 2 : 3);

  function setSeats(list, selfId) {
    seats = list.map((s) => ({ ...s }));
    thiefLayer.innerHTML = '';
    thieves = new Map();
    const n = seats.length;
    const k = n <= 3 ? 1.22 : n <= 5 ? 1.1 : n <= 6 ? 1.02 : n === 7 ? 0.98 : 0.92;
    const spacing = Math.min(86, 372 / n);
    const x0 = WORLD_W / 2 - (spacing * (n - 1)) / 2;
    seats.forEach((seat, i) => {
      const cx = x0 + spacing * i;
      const w = 46 * k;
      const lift = Math.sin(((i + 0.5) / n) * Math.PI) * 5; // a gentle arc so the row is not a ruler line
      const el = box(`thief${seat.id === selfId ? ' me' : ''}`, thiefLayer, `left:${U(cx - w / 2)};bottom:${U(4 + lift)};width:${U(w)};--k:${k}`);
      el.innerHTML = `<div class="t-fig">${art.svg(art.thief(seat.look), 't-art dsh')}</div>`
        + `<div class="t-sack"><span class="t-sack-art"></span><b>0</b></div>`
        + '<div class="t-flag"></div>'
        + `<div class="t-name"></div><div class="t-bank">${art.icon('home')}<b>0</b></div><div class="t-role"></div>`;
      el.querySelector('.t-role').textContent = seat.role || '';
      el.querySelector('.t-name').textContent = seat.name;
      el.style.setProperty('--c', THIEVES[seat.look % THIEVES.length].col);
      el.style.setProperty('--cd', THIEVES[seat.look % THIEVES.length].dark);
      const figH = 64 * k;
      thieves.set(seat.id, {
        el, look: seat.look, x: cx, y: WORLD_H - (4 + lift) - 35 - figH * 0.72, k,
        footY: WORLD_H - (4 + lift) - 35,
        sackEl: el.querySelector('.t-sack'), sackArt: el.querySelector('.t-sack-art'), sackNum: el.querySelector('.t-sack b'),
        bankEl: el.querySelector('.t-bank'), bankNum: el.querySelector('.t-bank b'), flag: el.querySelector('.t-flag'),
        sack: -1, bank: -1, level: -1,
      });
    });
  }

  function showSack(t, n, pop = false) {
    if (t.sack === n) return;
    t.sack = n;
    t.sackNum.textContent = n;
    t.sackEl.classList.toggle('empty', n === 0);
    const level = sackLevel(n);
    if (level !== t.level) { t.level = level; t.sackArt.innerHTML = art.svg(art.sack(level), 'dsh'); }
    if (pop) run(t.sackEl, [{ transform: 'scale(1.32,.82)' }, { transform: 'scale(.92,1.12)' }, { transform: 'scale(1)' }], { duration: 260 });
  }
  function showBank(t, n, pop = false) {
    if (t.bank === n) return;
    t.bank = n;
    t.bankNum.textContent = n;
    if (pop) run(t.bankEl, [{ transform: 'scale(1.5)' }, { transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 380 });
  }

  /** Set every sack and bank at once, without ceremony. */
  function setTotals(totals) {
    for (const [id, t] of thieves) {
      const v = totals[id];
      if (!v) continue;
      showSack(t, v.sack);
      showBank(t, v.bank);
    }
  }

  function setFlags({ locked = [], away = [], thinking = false } = {}) {
    for (const [id, t] of thieves) {
      const isLocked = locked.includes(id);
      const was = t.el.classList.contains('locked');
      t.el.classList.toggle('locked', isLocked);
      t.el.classList.toggle('thinking', thinking && !isLocked && !away.includes(id));
      t.el.classList.toggle('away', away.includes(id));
      if (isLocked && !was) {
        t.flag.innerHTML = art.icon('check');
        run(t.flag, [{ transform: 'translateX(-50%) scale(0) rotate(-40deg)' }, { transform: 'translateX(-50%) scale(1.35) rotate(8deg)' }, { transform: 'translateX(-50%) scale(1) rotate(-6deg)' }], { duration: 300 });
        run(t.el.firstChild, [{ transform: 'translateY(0) scaleY(1)' }, { transform: `translateY(${px(-7)}px) scaleY(1.06)` }, { transform: 'translateY(0) scaleY(.94)' }, { transform: 'translateY(0) scaleY(1)' }], { duration: 320 });
      }
    }
  }
  function clearPoses() {
    for (const t of thieves.values()) t.el.classList.remove('home', 'caught', 'shock', 'reach', 'gone', 'blamed', 'singing', 'spared');
  }

  // ── Grumbo ──
  function setMood(m, { react = false } = {}) {
    const changed = m !== mood;
    mood = m;
    for (const el of [grumbo, gFront]) { el.classList.remove('m0', 'm1', 'm2', 'm3'); el.classList.add(`m${m}`); }
    if (react && changed && !REDUCED) {
      run(gHead, [{ transform: 'translateY(0) rotate(0)' }, { transform: `translateY(${px(-3)}px) rotate(${m >= 2 ? -3 : -1.5}deg)` }, { transform: 'translateY(0) rotate(0)' }], { duration: 420 });
    }
  }
  function twitch(strength = 1) {
    run(gEarL, [{ transform: 'rotate(0)' }, { transform: `rotate(${-14 - strength * 5}deg)` }, { transform: 'rotate(6deg)' }, { transform: `rotate(${-8 - strength * 3}deg)` }, { transform: 'rotate(0)' }], { duration: 380 + strength * 40 });
    if (strength >= 2) run(gTail, [{ transform: 'rotate(0)' }, { transform: 'rotate(-9deg)' }, { transform: 'rotate(4deg)' }, { transform: 'rotate(0)' }], { duration: 460 });
    if (strength >= 3) run(gCap, [{ transform: 'rotate(0)' }, { transform: 'rotate(7deg)' }, { transform: 'rotate(-3deg)' }, { transform: 'rotate(0)' }], { duration: 520 });
  }
  function setHold(on) { root.classList.toggle('hold', on); }
  function setDawn(on) { root.classList.toggle('dawn', on); }

  const hoardPoint = (t, n = 1) => ({ x: 195 + (t.x - 195) * 0.5, y: 384 - n * 9 });
  const GRUMBO_PAW = { x: 195, y: 140 };

  // ── the reveal, step by step ──
  function stepHush(step) {
    clearPoses();
    setHold(false);
    setMood(step.mood);
  }

  function stepLullaby(step) {
    sfx('lullaby');
    for (const id of step.ids) {
      const t = thieves.get(id);
      if (!t) continue;
      t.el.classList.add('singing');
      for (let i = 0; i < 4; i++) {
        const note = { w: 24, h: 24, svg: `<g style="color:${THIEVES[t.look % 8].col}">${art.icon('note').replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>` };
        fly(note, { x: t.x, y: t.y - 6 }, { x: 120 + i * 26, y: 250 - (i % 2) * 22 }, { w: 20, dur: 900, delay: i * 130, lift: 60 + i * 8, spin: i % 2 ? 24 : -24, grow: [0.7, 1.3] });
      }
    }
    run(gHead, [{ transform: 'translateY(0)' }, { transform: `translateY(${px(3)}px)` }, { transform: 'translateY(0)' }], { duration: 900, delay: 300, easing: 'ease-in-out' });
    after(350, () => setMood(Math.max(0, mood - 1)));
  }

  function bankSack(t, amount, delay = 0) {
    after(delay, () => {
      if (amount > 0) {
        sfx('bank');
        const kinds = Math.min(amount, 5);
        for (let i = 0; i < kinds; i++) fly(art.treat(i % 3), { x: t.x + 12 * t.k, y: t.footY - 20 }, { x: t.x, y: t.footY + 26 * t.k }, { w: 13, dur: 300, delay: i * 55, lift: 16, spin: 160, grow: [1, 0.6] });
        after(240, () => { showSack(t, 0, true); showBank(t, t.bank + amount, true); });
      }
    });
  }

  function stepHomes(step) {
    step.homes.forEach((h, i) => {
      const t = thieves.get(h.id);
      if (!t) return;
      after(i * 70, () => { t.el.classList.add('home'); if (i === 0) sfx('tiptoe'); });
      bankSack(t, h.banked, 150 + i * 70);
    });
  }

  function stepGrab(step) {
    const t = thieves.get(step.id);
    if (!t) return;
    const d = step.d;
    const target = hoardPoint(t, step.n);
    const start = { x: t.x, y: t.y + 8 };
    const len = Math.hypot(target.x - start.x, target.y - start.y);
    const angle = (Math.atan2(target.x - start.x, start.y - target.y) * 180) / Math.PI;
    const reachMs = Math.min(260, d * 0.34);
    const backMs = Math.min(200, d * 0.24);
    const holdMs = Math.max(60, d - reachMs - backMs - 40 - (step.last ? 220 : 0));
    const lead = step.last ? 220 : 0; // the greediest hand hovers first
    // the arm: a strip that stretches, with a mitt riding its end
    const arm = box('arm', fx, `left:${U(start.x)};top:${U(start.y)};height:${U(len)};background:${THIEVES[t.look % 8].col};transform:translate(-50%,-100%) rotate(${angle}deg) scaleY(0)`);
    const hand = piece(art.mitt(t.look), { x: start.x - 10, y: start.y - 24, w: 20, cls: 'hand', shadow: true, parent: fx });
    const dx = px(target.x - start.x); const dy = px(target.y - start.y);
    const total = lead + reachMs + holdMs + backMs;
    const o1 = lead / total; const o2 = (lead + reachMs) / total; const o3 = (lead + reachMs + holdMs) / total;
    const hover = 0.18;
    run(arm, [
      { transform: `translate(-50%,-100%) rotate(${angle}deg) scaleY(0)`, offset: 0 },
      { transform: `translate(-50%,-100%) rotate(${angle}deg) scaleY(${lead ? hover : 0})`, offset: o1 },
      { transform: `translate(-50%,-100%) rotate(${angle}deg) scaleY(1)`, offset: o2 },
      { transform: `translate(-50%,-100%) rotate(${angle}deg) scaleY(1)`, offset: o3 },
      { transform: `translate(-50%,-100%) rotate(${angle}deg) scaleY(0)`, offset: 1 },
    ], { duration: total, fill: 'forwards', easing: 'linear' }).finished.then(() => arm.remove(), () => arm.remove());
    const handAt = (f) => `translate(${dx * f}px, ${dy * f}px) rotate(${angle}deg)`;
    hand.style.transformOrigin = '50% 80%';
    run(hand, [
      { transform: handAt(0), offset: 0 },
      { transform: handAt(lead ? hover : 0), offset: o1 },
      { transform: handAt(1), offset: o2 },
      { transform: handAt(1), offset: o3 },
      { transform: handAt(0), offset: 1 },
    ], { duration: total, fill: 'forwards', easing: 'linear' }).finished.then(() => hand.remove(), () => hand.remove());
    t.el.classList.add('reach');
    sfx('sneak', step.n);
    // treats hop from the heap into the sack, one at a time
    const gap = Math.min(110, holdMs / Math.max(1, step.n));
    const sackAt = { x: t.x + 13 * t.k, y: t.footY - 22 * t.k };
    const from = step.sack - step.n;
    for (let i = 0; i < step.n; i++) {
      const at = lead + reachMs + i * gap;
      after(at, () => {
        sfx('pluck', i, step.n);
        fly(art.treat((i + t.look) % 3), { x: target.x + (i % 2 ? 5 : -5), y: target.y }, sackAt, { w: 17, dur: 300, lift: 30, spin: 220 });
        if (i === 0) puff(target, { count: 4, color: '#eac27c', size: 4, spread: 12, dur: 380 });
      });
      after(at + 270, () => showSack(t, from + i + 1, true));
    }
    // and he hears it
    after(lead + reachMs + 40, () => {
      ring(target, step.n);
      twitch(Math.min(3, Math.ceil(step.n / 2) + (step.mood >= 2 ? 1 : 0)));
      setMood(step.mood, { react: true });
      if (step.mood >= 2) sfx('stir', step.mood);
    });
    after(total, () => { t.el.classList.remove('reach'); showSack(t, step.sack); });
  }

  function stepHold(step) {
    setMood(step.mood);
    setHold(true);
    sfx('hold');
    for (const t of thieves.values()) if (!t.el.classList.contains('home')) t.el.classList.add('shock');
  }

  function stepSleep(step) {
    setHold(false);
    setMood(step.mood);
    sfx('phew');
    for (const t of thieves.values()) t.el.classList.remove('shock');
    run(gBody, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(1.07)' }, { transform: 'scaleY(1)' }], { duration: 900, easing: 'ease-in-out' });
    puff({ x: G.x + 66, y: G.y + 150 }, { count: 5, color: '#cfe9e2', size: 6, spread: 22, dur: 700 });
  }

  function takeSack(t, lost, delay) {
    after(delay, () => {
      sfx('snatch');
      t.el.classList.add('caught');
      t.el.classList.remove('shock');
      const level = Math.max(1, sackLevel(lost));
      fly(art.sack(level), { x: t.x + 13 * t.k, y: t.footY - 22 * t.k }, GRUMBO_PAW, { w: 30, dur: 520, lift: 70, spin: -300, grow: [1, 1.5] });
      showSack(t, 0);
      puff({ x: t.x, y: t.footY - 30 }, { count: 7, color: THIEVES[t.look % 8].col, size: 5, spread: 30 });
      const tag = box('lost-tag', fx, `left:${U(t.x)};top:${U(t.footY - 64 * t.k)}`);
      tag.textContent = `−${lost}`;
      const anim = run(tag, [
        { transform: 'translate(-50%,0) scale(.3) rotate(-10deg)', opacity: 0 },
        { transform: `translate(-50%,${px(-16)}px) scale(1.25) rotate(4deg)`, opacity: 1, offset: 0.25 },
        { transform: `translate(-50%,${px(-22)}px) scale(1) rotate(-3deg)`, opacity: 1, offset: 0.8 },
        { transform: `translate(-50%,${px(-34)}px) scale(.9)`, opacity: 0 },
      ], { duration: 1500, fill: 'forwards' });
      anim.finished.then(() => tag.remove(), () => tag.remove());
    });
  }

  function popUp(instant = false) {
    root.classList.add('awake');
    root.classList.toggle('awake-now', instant);
  }
  function foldDown() {
    root.classList.remove('awake', 'awake-now', 'roaring');
  }

  function stepWake(step) {
    setHold(false);
    setMood(3);
    roar.querySelector('span').textContent = step.roar;
    sfx('wake');
    popUp();
    if (!REDUCED) {
      run(root, [
        { transform: 'translate(0,0) rotate(0)' }, { transform: `translate(${px(-9)}px,${px(5)}px) rotate(-1.2deg)` },
        { transform: `translate(${px(8)}px,${px(-6)}px) rotate(1deg)` }, { transform: `translate(${px(-6)}px,${px(3)}px) rotate(-.7deg)` },
        { transform: `translate(${px(4)}px,${px(-2)}px) rotate(.4deg)` }, { transform: `translate(${px(-2)}px,${px(1)}px)` }, { transform: 'translate(0,0)' },
      ], { duration: 720, delay: 120, easing: 'linear' });
      run(flash, [{ opacity: 0 }, { opacity: 0.55, offset: 0.12 }, { opacity: 0 }], { duration: 520, delay: 100 });
      run(hoard, [{ transform: 'translateY(0) scaleY(1)' }, { transform: `translateY(${px(-10)}px) scaleY(1.05)`, offset: 0.3 }, { transform: 'translateY(0) scaleY(.96)', offset: 0.6 }, { transform: 'translateY(0) scaleY(1)' }], { duration: 520, delay: 140 });
      for (let i = 0; i < 9; i++) {
        const x = 60 + Math.random() * 270;
        fly(art.treat(i % 3), { x, y: 330 }, { x: x + (Math.random() - 0.5) * 120, y: 400 + Math.random() * 40 }, { w: 16 + Math.random() * 8, dur: 700 + Math.random() * 300, delay: 160 + Math.random() * 120, lift: 110 + Math.random() * 70, spin: (Math.random() - 0.5) * 900 });
      }
    }
    for (const t of thieves.values()) { if (!t.el.classList.contains('home')) t.el.classList.add('shock'); }
    after(430, () => root.classList.add('roaring'));
    const spared = new Set(step.spared);
    step.losers.forEach((l, i) => { const t = thieves.get(l.id); if (t) takeSack(t, l.lost, 1150 + i * 160); });
    for (const id of spared) thieves.get(id)?.el.classList.add('spared');
  }

  function stepBlame(step) {
    const from = thieves.get(step.by); const to = thieves.get(step.on);
    if (!from || !to) return;
    sfx('blame');
    const anim = fly(art.blameTag(), { x: from.x, y: from.y }, { x: to.x, y: to.y + 6 }, { w: 24, dur: 380, lift: 54, spin: 360, fade: false });
    anim.finished.then(() => {
      to.el.classList.add('blamed');
      to.flag.innerHTML = art.svg(art.blameTag());
      run(to.el.firstChild, [{ transform: 'rotate(0)' }, { transform: 'rotate(-9deg)' }, { transform: 'rotate(6deg)' }, { transform: 'rotate(0)' }], { duration: 300 });
    }, () => {});
    if (step.hit) takeSack(to, step.lost, 420);
  }

  function stepEscape(step) {
    sfx('escape');
    step.escaped.forEach((e, i) => {
      const t = thieves.get(e.id);
      if (!t) return;
      after(i * 90, () => t.el.classList.add('home'));
      bankSack(t, e.banked, 120 + i * 90);
    });
  }

  function stepSettle(step) {
    setHold(false);
    if (step.woke) {
      sfx('huff');
      root.classList.remove('roaring');
      after(380, () => {
        foldDown();
        puff({ x: G.x + 66, y: G.y + 150 }, { count: 8, color: '#e9dfe8', size: 8, spread: 34, dur: 800 });
      });
      after(520, () => setMood(step.mood));
    } else {
      setMood(step.mood);
    }
    for (const t of thieves.values()) t.el.classList.remove('shock');
  }

  const PLAY = { hush: stepHush, lullaby: stepLullaby, homes: stepHomes, grab: stepGrab, hold: stepHold, sleep: stepSleep, wake: stepWake, blame: stepBlame, escape: stepEscape, settle: stepSettle };

  /** Animate one step of the reveal script. */
  function play(step) { PLAY[step.k]?.(step); }

  /** Cut straight to a point in the story (script.stateAt): no animation. */
  function jump(state) {
    cancelAll();
    clearPoses();
    setHold(false);
    setTotals(state.totals);
    setMood(state.mood);
    if (state.awake) popUp(true); else foldDown();
    for (const id of state.home) thieves.get(id)?.el.classList.add('home');
    for (const id of state.caught) thieves.get(id)?.el.classList.add('caught');
  }

  /** Back to a calm table between rounds. */
  function rest(view) {
    cancelAll();
    clearPoses();
    setHold(false);
    foldDown();
    if (view) { setTotals(view.players); setMood(view.mood); }
  }

  function destroy() { cancelAll(); observer.disconnect(); root.innerHTML = ''; }

  return { el: root, layout, setSeats, setTotals, setFlags, setMood, setDawn, play, jump, rest, destroy, get mood() { return mood; }, thiefPoint: (id) => thieves.get(id) };
}
