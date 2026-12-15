// The stage: one canvas that draws every screen's art (attract mode, the ring,
// the locks, the blast) and turns pointer input into lock moves and flicks.
// It renders from the host's public snapshot plus a little local, optimistic
// state (the lock being solved, a throw the host has not confirmed yet).

import {
  PAL, MAGENTA, CYAN, YELLOW, WHITE, setBase, makeCanvas, freeze, drawBlob, sigilSprite, drawSprite, clearSprites, glow, faint, vtext, textWidth,
  spark, burst, debris, shockwave, pop, stepFx, drawFx, clearFx, arcPath, fxBusy,
} from './gfx.mjs';
import { SIGILS, MASK } from './sigils.mjs';
import { makeLock, createLock, SWITCH_GAP, SWITCH_COUNT } from './locks.mjs';
import { drawLock } from './lockui.mjs';
import { validTargets, MODS, TAUNTS } from './game.mjs';

const TAU = Math.PI * 2;
const DASH_TRACK = [2, 9];
const DASH_AIM = [3, 7];
const DASH_CAGE = [4, 5];
const SOLID = [];
const TRAIL = 22;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

export function createStage({ canvas, tagLayer, now, send, audio, buzz, onPrompt, reduced }) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let W = 1; let H = 1; let dpr = 1;
  let cx = 0; let cy = 0; let rx = 100; let ry = 100; let seatR = 26; let lockR = 90;
  let insetTop = 64; let insetBottom = 104; let promptY = 500; let safeTop = 0;

  let mode = 'menu';
  let view = null;
  let selfId = '';
  let n = 0;
  let selfIdx = 0;
  const index = new Map();
  const seatX = new Float32Array(8);
  const seatY = new Float32Array(8);
  const valid = new Uint8Array(8);
  const aliveIdx = new Int8Array(8);
  let aliveCount = 0;
  let amOut = false;
  let spectating = false;

  let time = 0; // seconds of animation time
  let lastFrame = 0;
  let rot = 0;
  let wobble = 0;
  let flash = 0;
  let shake = 0;
  let boomAt = -10;
  let goAt = -10;
  let lastCount = 0;
  let lastRoulette = -1;
  let gridPhase = 0;
  let menuFuse = 0;
  let fireworkAt = 0;
  let winner = null; // { shape, col }
  let promptCode = -1;

  // my charge
  let mine = null;
  let lock = null;
  let lockC = 0; let lockN = 0; let lockSeed = -1;
  let lockShown = 0;
  let crackSentAt = 0;
  let crackTries = 0;
  let pointerOnLock = false;
  let openAt = 0;
  const aim = { on: false, sx: 0, sy: 0, x: 0, y: 0, target: -1, kb: -1 };
  let optim = null; // { c, to, t0, confirmed }
  const landed = new Map(); // charge id -> t0 of the flight already announced
  const trails = [0, 1].map(() => ({ x: new Float32Array(TRAIL), y: new Float32Array(TRAIL), head: 0, count: 0 }));
  const sparkAcc = [0, 0];
  const pos = { x: 0, y: 0, fly: 0 };

  const tagEls = [];
  for (let i = 0; i < 8; i++) {
    const el = document.createElement('div');
    el.className = 'tag';
    el.hidden = true;
    tagLayer.appendChild(el);
    tagEls.push(el);
  }

  // ───────────────────────── layout ─────────────────────────

  function resize(w, h, ratio, top, bottom, safe = 0) {
    W = Math.max(1, w); H = Math.max(1, h); dpr = ratio;
    insetTop = top; insetBottom = bottom; safeTop = safe;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    cx = W / 2;
    // The ring and the prompt under it sit as one block between the top bar
    // and the bottom edge, so tall phones do not leave the prompt stranded.
    const avail = Math.max(160, H - insetTop - insetBottom);
    seatR = clamp(W * 0.074, 22, 34);
    if (avail < 380) seatR = Math.max(20, seatR * 0.78);
    rx = Math.min(W / 2 - seatR - 10, 220);
    ry = clamp(Math.min(avail / 2 - seatR - 18, rx * 1.42), 60, 400);
    const block = 2 * ry + 2 * seatR + 36;
    cy = insetTop + Math.max(0, avail - block) * 0.45 + seatR + ry;
    promptY = cy + ry + seatR + 36;
    lockR = clamp(Math.min(rx, ry) - seatR - 16, 40, 122);
    clearSprites();
    buildRing();
    logoMetrics();
    seatPositions(0);
    placeTags(true);
  }

  // The dotted ring track is static for a given layout, so it is rendered
  // once (with real blur) into two cached layers: cyan, and the magenta that
  // fades in over it as the fuse burns.
  const ringLayer = [null, null];
  const RING_PAD = 16;
  function buildRing() {
    const w = (rx + RING_PAD) * 2;
    const h = (ry + RING_PAD) * 2;
    [CYAN, MAGENTA].forEach((col, i) => {
      ringLayer[i]?.close?.();
      const c = makeCanvas(w * dpr, h * dpr);
      const g = c.getContext('2d');
      g.scale(dpr, dpr);
      g.lineCap = 'round';
      g.setLineDash(DASH_TRACK);
      g.beginPath();
      g.ellipse(w / 2, h / 2, rx, ry, 0, 0, TAU);
      g.strokeStyle = PAL[col];
      g.shadowColor = PAL[col];
      g.shadowBlur = 9;
      g.lineWidth = 1.7;
      g.stroke();
      g.shadowBlur = 3;
      g.stroke();
      ringLayer[i] = freeze(c);
    });
  }

  function drawRing(heat) {
    const w = (rx + RING_PAD) * 2;
    const h = (ry + RING_PAD) * 2;
    ctx.globalAlpha = 0.8;
    ctx.drawImage(ringLayer[0], cx - w / 2, cy - h / 2, w, h);
    if (heat > 0.04) {
      ctx.globalAlpha = Math.min(1, heat * 1.1) * (0.65 + Math.sin(time * (6 + heat * 30)) * 0.35);
      ctx.drawImage(ringLayer[1], cx - w / 2, cy - h / 2, w, h);
    }
    // current running round the track, faster as the fuse burns
    ringPhase += (0.35 + heat * 2.6) * (lastDt || 0.016);
    for (let k = 0; k < 3; k++) {
      const a = ringPhase + (k * TAU) / 3;
      drawBlob(ctx, heat > 0.55 ? MAGENTA : CYAN, cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, 9 + heat * 6, 0.75);
    }
  }
  let ringPhase = 0;
  let lastDt = 0.016;

  function seatPositions(t) {
    const w = wobble > 0 ? wobble / 0.7 : 0;
    for (let i = 0; i < n; i++) {
      const k = (i - selfIdx + n) % n;
      const a = Math.PI / 2 + (k * TAU) / n + rot;
      seatX[i] = cx + Math.cos(a) * rx + (w ? Math.sin(time * 41 + i * 1.7) * 9 * w : 0);
      seatY[i] = cy + Math.sin(a) * ry + (w ? Math.cos(time * 37 + i * 2.3) * 9 * w : 0);
    }
    void t;
  }

  let tagsMoving = false;
  function placeTags(force) {
    const moving = rot !== 0 || wobble > 0;
    if (!force && !moving && !tagsMoving) return;
    tagsMoving = moving;
    for (let i = 0; i < n; i++) {
      tagEls[i].style.transform = `translate3d(${seatX[i].toFixed(1)}px,${(seatY[i] + seatR + 13).toFixed(1)}px,0) translateX(-50%)`;
    }
  }

  function refreshTags() {
    const show = mode === 'match' && view && n > 0;
    for (let i = 0; i < 8; i++) {
      const el = tagEls[i];
      if (!show || i >= n) { el.hidden = true; continue; }
      const id = view.seats[i];
      const p = view.pl[id];
      const masked = view.mod === 'masked' && view.ph !== 'tally';
      const text = id === selfId ? 'YOU' : masked ? '?????' : p.n;
      if (el.textContent !== text) el.textContent = text;
      el.className = `tag c${masked && id !== selfId ? 3 : p.sg[1]}${id === selfId ? ' me' : ''}${p.out ? ' out' : ''}`;
      el.hidden = false;
    }
  }

  // ───────────────────────── state in ─────────────────────────

  function setMode(next) {
    if (mode === next) return;
    mode = next;
    clearFx();
    flash = 0; shake = 0; boomAt = -10; goAt = -10;
    if (mode !== 'match') { audio.fuse(-1); resetLocal(); }
    fireworkAt = time + 0.4;
    promptCode = -1;
    refreshTags();
  }

  function resetLocal() {
    mine = null; lock = null; lockSeed = -1; optim = null; aim.on = false; aim.kb = -1; pointerOnLock = false;
    landed.clear();
    trails[0].count = trails[1].count = 0;
  }

  function setView(s, self) {
    const hadView = Boolean(view);
    view = s;
    selfId = self;
    if (!s || !s.seats) { n = 0; refreshTags(); return; }
    n = s.seats.length;
    index.clear();
    for (let i = 0; i < n; i++) index.set(s.seats[i], i);
    spectating = !index.has(selfId);
    selfIdx = spectating ? 0 : index.get(selfId);
    aliveCount = 0;
    for (let i = 0; i < n; i++) if (!s.pl[s.seats[i]].out) aliveIdx[aliveCount++] = i;
    amOut = spectating || Boolean(s.pl[selfId]?.out);
    if (optim) {
      const c = s.ch.find((x) => x.id === optim.c);
      if (!c) optim = null;
      else if (c.f === selfId && c.h === optim.to) optim.confirmed = true;
      else if (optim.confirmed) optim = null;
    }
    if (s.ph === 'results' && s.rank.length) {
      const p = s.pl[s.rank[0]];
      winner = p ? { shape: p.sg[0], col: p.sg[1] } : null;
    }
    if (!hadView) {
      // Joined mid-match: do not replay landings that already happened.
      const t = now();
      for (const c of s.ch) if (t >= c.t0 + c.dur) landed.set(c.id, c.t0);
    }
    seatPositions(now());
    refreshTags();
    placeTags(true);
    refreshTargets();
  }

  function refreshTargets() {
    valid.fill(0);
    if (!view || !mine) return;
    for (const id of validTargets(view, mine.id)) { const i = index.get(id); if (i !== undefined) valid[i] = 1; }
  }

  const seatOf = (id) => { const i = index.get(id); return i === undefined ? -1 : i; };

  function innerPoint(i, out) {
    const dx = cx - seatX[i];
    const dy = cy - seatY[i];
    const d = Math.hypot(dx, dy) || 1;
    out.x = seatX[i] + (dx / d) * (seatR + 17);
    out.y = seatY[i] + (dy / d) * (seatR + 17);
  }

  const tmpA = { x: 0, y: 0 };
  const tmpB = { x: 0, y: 0 };
  /** Where a charge is drawn right now. Fills `pos`; pos.fly is 0..1 in the air, else -1. */
  function chargePos(c, t, slot) {
    let to = c.h;
    let from = c.f;
    let t0 = c.t0;
    const dur = c.dur;
    if (optim && optim.c === c.id && (!optim.confirmed || c.h === optim.to)) { to = optim.to; from = selfId; t0 = optim.t0; }
    const ti = seatOf(to);
    if (to === selfId && !spectating) { tmpB.x = cx; tmpB.y = cy; } else if (ti >= 0) innerPoint(ti, tmpB); else { tmpB.x = cx; tmpB.y = cy; }
    const u = (t - t0) / dur;
    if (u >= 1) { pos.x = tmpB.x; pos.y = tmpB.y; pos.fly = -1; return; }
    const fi = from ? seatOf(from) : -1;
    if (!from || (from === selfId && !spectating) || fi < 0) {
      tmpA.x = cx + (from ? 0 : (slot ? 18 : view.ch.length > 1 ? -18 : 0)); tmpA.y = cy;
    } else innerPoint(fi, tmpA);
    if (u <= 0) { pos.x = tmpA.x; pos.y = tmpA.y; pos.fly = -1; return; }
    // Same arc on every screen: bow sideways and lean through the middle.
    const e = u * u * (3 - 2 * u);
    const mx = (tmpA.x + tmpB.x) / 2;
    const my = (tmpA.y + tmpB.y) / 2;
    const dx = tmpB.x - tmpA.x;
    const dy = tmpB.y - tmpA.y;
    const qx = mx + (cx - mx) * 0.35 - dy * 0.22;
    const qy = my + (cy - my) * 0.35 + dx * 0.22;
    const v = 1 - e;
    pos.x = v * v * tmpA.x + 2 * v * e * qx + e * e * tmpB.x;
    pos.y = v * v * tmpA.y + 2 * v * e * qy + e * e * tmpB.y;
    pos.fly = u;
  }

  function findMine(t) {
    mine = null;
    if (!view || view.ph !== 'play' || amOut) return;
    for (const c of view.ch) {
      if (c.h !== selfId || t < c.t0 + c.dur) continue;
      if (optim && optim.c === c.id) continue;
      mine = c;
      return;
    }
  }

  const lockFits = () => lock && mine && lockC === mine.id && lockN === mine.lk.n && lockSeed === mine.lk.seed;
  const canAim = () => Boolean(mine && (mine.open || (lockFits() && lock.solved && mine.lk.n >= mine.lk.of)));

  // ───────────────────────── host events ─────────────────────────

  function explodeAt(x, y) {
    const big = Math.max(W, H);
    shockwave(x, y, big * 0.95, 0.75, WHITE, 0, 4);
    shockwave(x, y, big * 0.7, 0.95, MAGENTA, 0.07, 3);
    shockwave(x, y, big * 0.5, 1.15, YELLOW, 0.15, 2.4);
    shockwave(x, y, big * 0.32, 1.3, CYAN, 0.26, 2);
    debris(x, y, 130, 560, 1.7, -1);
    burst(x, y, 110, 700, 1.0, -1);
    flash = reduced ? 0.25 : 1;
    shake = reduced ? 0 : 18;
    boomAt = time;
  }

  function event(ev, s) {
    if (mode !== 'match') return;
    const t = now();
    if (ev.k === 'intro') {
      resetLocal();
      lastCount = 0; lastRoulette = -1;
      audio.play('card');
    } else if (ev.k === 'live') {
      goAt = time;
      audio.play('go');
    } else if (ev.k === 'throw') {
      const mineThrow = ev.f === selfId && optim && optim.c === ev.c;
      if (!mineThrow) {
        audio.play('zap');
        const fi = seatOf(ev.f);
        if (fi >= 0) { innerPoint(fi, tmpA); burst(tmpA.x, tmpA.y, 14, 260, 0.4, YELLOW); }
      }
      if (ev.drop) { const fi = seatOf(ev.f); if (fi >= 0) pop('DROP', seatX[fi], seatY[fi] - seatR - 14, 11, MAGENTA); }
    } else if (ev.k === 'crack') {
      if (ev.id !== selfId) {
        audio.play('openFar');
        const i = seatOf(ev.id);
        if (i >= 0) { innerPoint(i, tmpA); shockwave(tmpA.x, tmpA.y, seatR * 1.6, 0.35, ev.more ? CYAN : YELLOW, 0, 1.6); }
      }
    } else if (ev.k === 'boom') {
      const vi = seatOf(ev.v);
      let x = cx; let y = cy;
      if (ev.v !== selfId && vi >= 0) { innerPoint(vi, tmpA); x = tmpA.x; y = tmpA.y; }
      explodeAt(x, y);
      audio.play('boom');
      buzz(ev.v === selfId ? [60, 40, 160] : 50);
      if (vi >= 0) pop(ev.out ? 'OUT' : '-1', seatX[vi], seatY[vi] - seatR - 16, ev.out ? 16 : 18, MAGENTA, 1.6, -20);
      if (ev.v === selfId) { audio.play(ev.out ? 'out' : 'lose'); resetLocal(); }
      if (optim && optim.c === ev.c) optim = null;
    }
    void s; void t;
  }

  function fx(msg) {
    if (mode !== 'match' || !view) return;
    const i = seatOf(msg.id);
    if (msg.k === 'fumble') {
      if (msg.id === selfId || i < 0) return;
      innerPoint(i, tmpA);
      pop('JAM', seatX[i], seatY[i] - seatR - 14, 11, MAGENTA, 0.8);
      burst(tmpA.x, tmpA.y, 10, 200, 0.35, MAGENTA);
      audio.play('jamFar');
    } else if (msg.k === 'taunt') {
      if (i < 0) return;
      const col = view.pl[msg.id]?.sg[1] ?? CYAN;
      pop(TAUNTS[msg.g] || 'HA', seatX[i] + (Math.random() - 0.5) * 16, seatY[i] - seatR - 12, 14, col, 1.3, -34);
      burst(seatX[i], seatY[i] - seatR, 6, 120, 0.4, col);
      audio.play('taunt');
    } else if (msg.k === 'shake') {
      wobble = 0.7;
      audio.play('shake');
      buzz(25);
      if (i >= 0) pop('QUAKE', seatX[i], seatY[i] - seatR - 12, 11, view.pl[msg.id]?.sg[1] ?? CYAN, 0.9);
    } else if (msg.k === 'flare') {
      const slot = view.ch.findIndex((c) => c.id === msg.c);
      if (slot < 0) return;
      chargePos(view.ch[slot], now(), slot);
      burst(pos.x, pos.y, 46, 420, 0.55, YELLOW);
      shockwave(pos.x, pos.y, seatR * 2.6, 0.4, WHITE, 0, 2);
      flash = Math.max(flash, reduced ? 0.08 : 0.22);
      audio.play('flare');
    }
  }

  function rejected(chargeId) {
    if (!optim || optim.c !== chargeId || optim.confirmed) return;
    optim = null;
    audio.play('reject');
    pop('NOPE', cx, cy - lockR * 0.7, 13, MAGENTA, 0.8);
  }

  // ───────────────────────── input ─────────────────────────

  function seatAt(x, y, reach, onlyValid) {
    let best = -1;
    let bestD = reach;
    for (let i = 0; i < n; i++) {
      if (onlyValid && !valid[i]) continue;
      const d = Math.hypot(x - seatX[i], y - seatY[i]);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function aimTarget() {
    const near = seatAt(aim.x, aim.y, seatR + 22, true);
    if (near >= 0) return near;
    const dx = aim.x - aim.sx;
    const dy = aim.y - aim.sy;
    if (Math.hypot(dx, dy) < 18) return seatAt(aim.sx, aim.sy, seatR + 22, true);
    const ang = Math.atan2(dy, dx);
    let best = -1;
    let bestD = 0.95; // a generous cone: about 54 degrees either side
    for (let i = 0; i < n; i++) {
      if (!valid[i]) continue;
      const d = Math.abs(wrap(ang - Math.atan2(seatY[i] - cy, seatX[i] - cx)));
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function lockResult(result, x, y) {
    if (!result) return;
    if (result === 'tick') {
      audio.play('tick', lock.kind === 'seq' || lock.kind === 'trace' ? lock.step : lock.bits.filter(Boolean).length);
      burst(x, y, 6, 140, 0.3, YELLOW);
      buzz(8);
    } else if (result === 'fumble') {
      audio.play('jam');
      buzz([30, 30, 30]);
      burst(cx, cy, 18, 300, 0.4, MAGENTA);
      if (!reduced) shake = Math.max(shake, 5);
      send({ type: 'fumble', c: mine.id });
    } else if (result === 'solved') {
      audio.play('open');
      buzz(20);
      shockwave(cx, cy, lockR * 1.5, 0.4, YELLOW, 0, 2.4);
      burst(cx, cy, 26, 360, 0.5, YELLOW);
      debris(cx, cy, 14, 240, 0.6, CYAN);
      send({ type: 'crack', c: mine.id, n: mine.lk.n });
      crackSentAt = now(); crackTries = 1; openAt = time;
      pointerOnLock = false;
      refreshTargets();
    }
  }

  function pointerDown(x, y) {
    if (mode !== 'match' || !view || view.ph !== 'play') return;
    const t = now();
    findMine(t);
    if (!mine) return;
    if (lockFits() && !lock.solved) {
      pointerOnLock = true;
      lockResult(lock.down((x - cx) / lockR, (y - cy) / lockR, t), x, y);
      return;
    }
    if (canAim()) {
      refreshTargets();
      aim.on = true; aim.sx = x; aim.sy = y; aim.x = x; aim.y = y; aim.kb = -1;
      aim.target = aimTarget();
    }
  }

  function pointerMove(x, y) {
    if (pointerOnLock && lockFits() && !lock.solved) { lockResult(lock.move((x - cx) / lockR, (y - cy) / lockR, now()), x, y); return; }
    if (aim.on) { aim.x = x; aim.y = y; aim.target = aimTarget(); }
  }

  function pointerUp(x, y, cancelled) {
    if (pointerOnLock) {
      pointerOnLock = false;
      if (lockFits() && !lock.solved) lockResult(lock.up((x - cx) / lockR, (y - cy) / lockR, now()), x, y);
      return;
    }
    if (!aim.on) return;
    aim.on = false;
    if (cancelled) return;
    aim.x = x; aim.y = y;
    const target = aimTarget();
    if (target >= 0) throwAt(target);
    else {
      const any = seatAt(x, y, seatR + 16, false);
      if (any >= 0 && any !== selfIdx && Math.hypot(x - aim.sx, y - aim.sy) < 18) {
        pop(view.pl[view.seats[any]].out ? 'OUT' : 'NO', seatX[any], seatY[any] - seatR - 12, 12, MAGENTA, 0.7);
        audio.play('reject');
      }
    }
  }

  function throwAt(i) {
    findMine(now());
    if (!mine || !canAim() || !valid[i]) return;
    const to = view.seats[i];
    optim = { c: mine.id, to, t0: now(), confirmed: false };
    send({ type: 'throw', c: mine.id, to });
    audio.play('zap');
    buzz(15);
    burst(cx, cy, 22, 380, 0.45, YELLOW, 1.4, Math.atan2(seatY[i] - cy, seatX[i] - cx) + Math.PI);
    aim.kb = -1;
    mine = null;
    lock = null; lockSeed = -1;
  }

  function key(code) {
    if (mode !== 'match' || !view || view.ph !== 'play') return false;
    const t = now();
    findMine(t);
    if (!mine) return false;
    if (lockFits() && !lock.solved) {
      if (lock.kind === 'notch' && (code === 'Space' || code === 'Enter')) { lockResult(lock.down(0, 0, t), cx, cy); return true; }
      if (lock.kind === 'switch' && /^Digit[1-4]$/.test(code)) {
        const i = Number(code.slice(5)) - 1;
        const x = (i + 0.5) * SWITCH_GAP - (SWITCH_COUNT * SWITCH_GAP) / 2;
        lockResult(lock.down(x, 0, t), cx + x * lockR, cy);
        return true;
      }
      return false;
    }
    if (!canAim()) return false;
    refreshTargets();
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      const step = code === 'ArrowRight' ? -1 : 1; // seats run clockwise from the bottom
      let i = aim.kb < 0 ? selfIdx : aim.kb;
      for (let k = 0; k < n; k++) { i = (i + step + n) % n; if (valid[i]) { aim.kb = i; audio.play('ui'); break; } }
      return true;
    }
    if ((code === 'Space' || code === 'Enter') && aim.kb >= 0) { throwAt(aim.kb); return true; }
    return false;
  }

  // ───────────────────────── drawing ─────────────────────────

  function drawGrid(alpha, speed, dt) {
    gridPhase = (gridPhase + dt * speed) % 1;
    const y0 = H * 0.6;
    const depth = H - y0;
    // rays to the vanishing point, drawn in three bands that brighten towards
    // the viewer (no gradient: gradient strokes are slow to rasterise)
    for (let band = 0; band < 3; band++) {
      const f0 = band === 0 ? 0 : band === 1 ? 0.16 : 0.42;
      const f1 = band === 0 ? 0.16 : band === 1 ? 0.42 : 1.02;
      ctx.beginPath();
      for (let k = -8; k <= 8; k++) {
        const xt = cx + k * W * 0.02;
        const xb = cx + k * W * 0.24;
        ctx.moveTo(xt + (xb - xt) * f0, y0 + depth * f0);
        ctx.lineTo(xt + (xb - xt) * f1, y0 + depth * f1);
      }
      faint(ctx, MAGENTA, 1, alpha * (band === 0 ? 0.18 : band === 1 ? 0.5 : 1));
    }
    // cross lines rolling towards the viewer, each bowed by the tube's curvature
    for (let j = 0; j < 9; j++) {
      const f = (j + gridPhase) / 9;
      const y = y0 + depth * f * f * (0.35 + 0.65 * f);
      const bow = 2 + 7 * f;
      ctx.beginPath();
      ctx.moveTo(-4, y + bow);
      ctx.quadraticCurveTo(cx, y - bow, W + 4, y + bow);
      faint(ctx, MAGENTA, 1, alpha * Math.min(1, 0.12 + f * 1.5));
    }
    ctx.beginPath();
    ctx.moveTo(-4, y0 + 4);
    ctx.quadraticCurveTo(cx, y0 - 4, W + 4, y0 + 4);
    faint(ctx, MAGENTA, 1.2, alpha * 1.6);
  }

  function drawCharge(x, y, size, heat, slot, dt, caged) {
    const t = time;
    const pulse = 1 + Math.sin(t * (9 + heat * 34)) * (0.07 + heat * 0.13);
    drawBlob(ctx, MAGENTA, x, y, size * 3.4 * pulse, 0.3 + heat * 0.35);
    drawBlob(ctx, YELLOW, x, y, size * 2.1 * pulse, 0.85);
    drawBlob(ctx, WHITE, x, y, size * 1.05, 1);
    const arcs = 3 + Math.floor(heat * 6);
    ctx.beginPath();
    for (let i = 0; i < arcs; i++) {
      const a = Math.random() * TAU;
      const r1 = size * (1.1 + Math.random() * (0.9 + heat * 1.6));
      arcPath(ctx, x + Math.cos(a) * size * 0.45, y + Math.sin(a) * size * 0.45, x + Math.cos(a) * r1, y + Math.sin(a) * r1, size * 0.4, 4);
    }
    glow(ctx, YELLOW, 1.1, 0.9);
    // the casing: a small spinning octagon
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const a = t * 3.1 + (i * TAU) / 8;
      const px = x + Math.cos(a) * size * 0.62;
      const py = y + Math.sin(a) * size * 0.62;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    glow(ctx, WHITE, 1.2, 0.9, false);
    if (caged) {
      ctx.setLineDash(DASH_CAGE);
      ctx.lineDashOffset = t * 22;
      ctx.beginPath(); ctx.arc(x, y, size * 1.75, 0, TAU);
      faint(ctx, CYAN, 1.5, 0.9);
      ctx.setLineDash(SOLID);
    }
    sparkAcc[slot] += (8 + heat * heat * 95) * dt;
    while (sparkAcc[slot] >= 1) {
      sparkAcc[slot] -= 1;
      const a = Math.random() * TAU;
      const v = 60 + Math.random() * (120 + heat * 260);
      spark(x, y, Math.cos(a) * v, Math.sin(a) * v - 30, 0.25 + Math.random() * 0.45, Math.random() < 0.7 ? YELLOW : WHITE);
    }
  }

  function drawTrail(tr) {
    if (tr.count < 2) return;
    ctx.beginPath();
    for (let k = 0; k < tr.count; k++) {
      const i = (tr.head - 1 - k + TRAIL * 2) % TRAIL;
      if (k === 0) ctx.moveTo(tr.x[i], tr.y[i]); else ctx.lineTo(tr.x[i], tr.y[i]);
    }
    glow(ctx, YELLOW, 2.2, 0.8);
    for (let k = 0; k < tr.count; k += 2) {
      const i = (tr.head - 1 - k + TRAIL * 2) % TRAIL;
      const f = 1 - k / TRAIL;
      drawBlob(ctx, k < 6 ? YELLOW : MAGENTA, tr.x[i], tr.y[i], seatR * (0.3 + f * 0.6), f * 0.5);
    }
  }

  function drawBrackets(x, y, r, col, alpha, spin) {
    ctx.beginPath();
    for (let q = 0; q < 4; q++) {
      const a = spin + (q * TAU) / 4;
      ctx.moveTo(x + Math.cos(a - 0.42) * r, y + Math.sin(a - 0.42) * r);
      ctx.arc(x, y, r, a - 0.42, a + 0.42);
    }
    glow(ctx, col, 1.8, alpha);
  }

  function drawSeats(t, heat, aiming) {
    const masked = view.mod === 'masked' && view.ph !== 'tally';
    const hot = aim.on ? aim.target : aim.kb;
    for (let i = 0; i < n; i++) {
      const id = view.seats[i];
      const p = view.pl[id];
      const x = seatX[i];
      const y = seatY[i];
      const out = Boolean(p.out);
      const isMe = id === selfId;
      const hide = masked && !isMe;
      const sig = hide ? MASK : SIGILS[p.sg[0]] || SIGILS[0];
      const col = hide ? WHITE : p.sg[1];
      const dim = out || (aiming && !valid[i] && !isMe);
      const sprite = sigilSprite(sig, col, seatR * 0.82, dpr, out);
      const spin = out ? 0.3 : sig.wobble ? Math.sin(time * 2.2 + i) * sig.wobble : time * sig.spin + i;
      let scale = 1;
      if (i === hot && aiming) scale = 1.22 + Math.sin(time * 18) * 0.04;
      if (!out) drawBlob(ctx, col, x, y, seatR * 1.9, (dim ? 0.08 : 0.2) + (i === hot && aiming ? 0.35 : 0));
      drawSprite(ctx, sprite, x, y, spin, scale, dim && !out ? 0.4 : 1);
      // lives
      if (!hide && !out) {
        ctx.beginPath();
        for (let l = 0; l < p.l; l++) {
          const px = x + (l - (p.l - 1) / 2) * 9;
          const py = y + seatR + 6;
          ctx.moveTo(px, py - 3); ctx.lineTo(px + 3, py); ctx.lineTo(px, py + 3); ctx.lineTo(px - 3, py); ctx.closePath();
        }
        faint(ctx, col, 1.3, dim ? 0.4 : 1);
      }
      if (isMe && !out) {
        ctx.beginPath();
        ctx.moveTo(x - seatR * 1.25, y + seatR * 0.3); ctx.lineTo(x - seatR * 1.25, y + seatR * 1.0); ctx.lineTo(x - seatR * 0.6, y + seatR * 1.0);
        ctx.moveTo(x + seatR * 1.25, y + seatR * 0.3); ctx.lineTo(x + seatR * 1.25, y + seatR * 1.0); ctx.lineTo(x + seatR * 0.6, y + seatR * 1.0);
        faint(ctx, col, 1.2, 0.7);
      }
      if (aiming && valid[i]) {
        const on = i === hot;
        drawBrackets(x, y, seatR * (on ? 1.3 : 1.42 + Math.sin(time * 6 + i) * 0.06), on ? WHITE : YELLOW, on ? 1 : 0.7, time * (on ? 5 : 1.2));
      }
    }
    void t; void heat;
  }

  function drawIntro(t, dt) {
    const left = view.tL - t;
    const since = t - view.tI;
    const mod = MODS[view.mod] || MODS.plain;
    if (left > 2150) {
      // the round card
      const inT = clamp(since / 260, 0, 1);
      const punch = 1 + (1 - inT) * (1 - inT) * 0.9;
      const flick = since < 420 && Math.sin(since * 0.09) > 0.3 ? 0.35 : 1;
      const outT = clamp((left - 2150) / 200, 0, 1);
      const a = flick * outT;
      // one or two stacked lines, sized to stay inside the ring of seats
      const maxW = Math.max(120, rx * 2 - seatR * 2 - 22);
      const cut = mod.name.indexOf(' ');
      const l1 = cut < 0 ? mod.name : mod.name.slice(0, cut);
      const l2 = cut < 0 ? '' : mod.name.slice(cut + 1);
      const h = Math.min(38, (maxW * 34) / Math.max(textWidth(l1, 34), textWidth(l2, 34)));
      const y1 = l2 ? cy - h * 0.72 : cy;
      vtext(ctx, `ROUND ${view.round}`, cx, y1 - h * 0.5 - 24, 12, CYAN, a * inT);
      vtext(ctx, l1, cx, y1, h * punch, YELLOW, a, 2.5 + (1 - inT) * 6, -0.12);
      if (l2) vtext(ctx, l2, cx, cy + h * 0.72, h * punch, YELLOW, a, 2.5 + (1 - inT) * 6, -0.12);
      const uy = (l2 ? cy + h * 0.72 : cy) + h * 0.5 + 14;
      const uw = maxW * 0.5 * inT;
      ctx.beginPath(); ctx.moveTo(cx - uw, uy); ctx.lineTo(cx + uw, uy);
      glow(ctx, MAGENTA, 1.6, a);
      lastCount = 0;
      return;
    }
    if (left > 0) {
      const count = Math.ceil(left / 700);
      if (count !== lastCount && count <= 3) { lastCount = count; audio.play('count'); if (count === 3) buzz(10); }
      const f = 1 - (left - (count - 1) * 700) / 700; // 0..1 inside this beat
      const scale = 1.7 - Math.min(1, f * 4) * 0.7;
      const h = lockR * 0.95 * scale;
      vtext(ctx, String(count), cx, cy, h, WHITE, f > 0.75 ? (1 - f) / 0.25 : 1, 3 + (1 - Math.min(1, f * 4)) * 8);
      // roulette: who gets it?
      for (let s = 0; s < view.ch.length; s++) {
        const c = view.ch[s];
        let hi = -1;
        const seat = seatOf(c.h);
        for (let k = 0; k < aliveCount; k++) if (aliveIdx[k] === seat) hi = k;
        if (hi < 0) continue;
        const hops = Math.ceil(Math.pow(left / 1000, 1.7) * 5.5);
        const i = aliveIdx[(hi + hops * (s ? -1 : 1) + aliveCount * 64) % aliveCount];
        if (s === 0 && hops !== lastRoulette) { lastRoulette = hops; audio.play('tick', hops % 6); }
        drawBrackets(seatX[i], seatY[i], seatR * 1.4, s ? MAGENTA : YELLOW, 1, time * 3);
        drawBlob(ctx, s ? MAGENTA : YELLOW, seatX[i], seatY[i], seatR * 2.2, 0.35);
      }
    }
    void dt;
  }

  function prompt(code, kind, a, b) {
    if (code === promptCode) return;
    promptCode = code;
    onPrompt(kind, a, b);
  }

  function drawMatch(t, dt) {
    const s = view;
    // ring rotation: the carousel turns it, otherwise it settles home
    if (s.spin && (s.ph === 'intro' || s.ph === 'play')) rot = s.spin * (t - s.tI);
    else if (rot !== 0) { rot = wrap(rot) * Math.exp(-dt * 5); if (Math.abs(rot) < 0.002) rot = 0; }
    if (wobble > 0) wobble = Math.max(0, wobble - dt);
    seatPositions(t);
    placeTags(false);

    const playing = s.ph === 'play';
    const heat = playing ? clamp((t - s.tL) / s.span, 0, 1) : 0;
    findMine(t);

    // my lock
    if (mine && !mine.open) {
      if (!lockFits()) {
        lock = createLock(makeLock(mine.lk.k, mine.lk.seed), mine.lockAt);
        lockC = mine.id; lockN = mine.lk.n; lockSeed = mine.lk.seed;
        lockShown = time;
        pointerOnLock = false;
        aim.on = false;
      } else if (lock.solved && t - crackSentAt > 450 && crackTries < 6) {
        // the host has not answered: say it again (a lost race with the clock)
        send({ type: 'crack', c: mine.id, n: mine.lk.n });
        crackSentAt = t; crackTries++;
      }
    }
    const aiming = canAim();
    if (aiming && !valid[0] && !valid[1] && !valid[2] && !valid[3] && !valid[4] && !valid[5] && !valid[6] && !valid[7]) refreshTargets();
    if (!aiming) { aim.on = false; aim.kb = -1; }

    // a throw the host never confirmed snaps back
    if (optim && !optim.confirmed && t - optim.t0 > 1100) rejected(optim.c);
    if (optim && optim.confirmed) {
      const c = s.ch.find((x) => x.id === optim.c);
      if (!c || t >= c.t0 + c.dur) optim = null;
    }

    drawGrid(0.3 + heat * 0.2, 0.12 + heat * 0.9, dt);

    lastDt = dt;
    drawRing(heat);

    drawSeats(t, heat, aiming);

    // charges
    let holderSeat = -1;
    let incoming = false;
    let urgent = false;
    const showCharges = s.ph === 'play' || (s.ph === 'intro' && s.tL - t <= 2150);
    if (showCharges) {
      for (let slot = 0; slot < s.ch.length && slot < 2; slot++) {
        const c = s.ch[slot];
        chargePos(c, t, slot);
        const tr = trails[slot];
        const flying = pos.fly >= 0;
        if (flying) {
          tr.x[tr.head] = pos.x; tr.y[tr.head] = pos.y;
          tr.head = (tr.head + 1) % TRAIL;
          if (tr.count < TRAIL) tr.count++;
        } else if (tr.count > 0) tr.count = Math.max(0, tr.count - 2);
        drawTrail(tr);
        const optimistic = optim && optim.c === c.id;
        const atMe = !optimistic && c.h === selfId && !spectating;
        if (atMe && flying) incoming = true;
        // landings: sound and a thump, once per flight
        if (playing && !flying && t >= c.t0 + c.dur && landed.get(c.id) !== c.t0) {
          landed.set(c.id, c.t0);
          if (c.h === selfId && !spectating) { audio.play('mine'); buzz([20, 30, 40]); if (!reduced) shake = Math.max(shake, 6); flash = Math.max(flash, reduced ? 0.05 : 0.18); }
          else audio.play('land');
          shockwave(pos.x, pos.y, seatR * 2.2, 0.35, MAGENTA, 0, 2);
          burst(pos.x, pos.y, 16, 240, 0.4, YELLOW);
        }
        let size = seatR * 0.42;
        let x = pos.x; let y = pos.y;
        const isMine = mine === c;
        if (s.ph === 'intro') size *= 0.5 + 0.5 * clamp(1 - (s.tL - t) / 2150, 0, 1);
        else if (isMine && !aiming) size = lockR * 0.13; // caged inside the lock
        else if (isMine) {
          size = seatR * (0.62 + Math.sin(time * 14) * 0.05);
          if (aim.on) { // pull it like a sling
            const dx = aim.x - aim.sx; const dy = aim.y - aim.sy;
            const d = Math.hypot(dx, dy) || 1;
            const pull = Math.min(26, d * 0.3);
            x += (dx / d) * pull; y += (dy / d) * pull;
          }
        }
        if (!flying && !isMine && playing && c.h !== selfId) holderSeat = seatOf(c.h);
        if (isMine) urgent = true;
        drawCharge(x, y, size, heat, slot, dt, !flying && playing && !c.open && !isMine && !optimistic && t >= c.t0 + c.dur);
      }
    } else { trails[0].count = trails[1].count = 0; }

    // my lock, or my aim
    if (mine && lockFits() && !aiming) {
      drawLock(ctx, lock, cx, cy, lockR, t, (time - lockShown) * 9);
      if (mine.lk.of > 1) vtext(ctx, `LOCK ${mine.lk.n}/${mine.lk.of}`, cx, cy + lockR * 1.22, 9, CYAN, 0.9);
    } else if (aiming && mine) {
      const target = aim.on ? aim.target : aim.kb;
      const since = time - openAt;
      if (since < 0.5) { ctx.beginPath(); ctx.arc(cx, cy, lockR * (1 + since * 1.6), 0, TAU); faint(ctx, YELLOW, 1.5, 1 - since * 2); }
      if (target >= 0) {
        ctx.setLineDash(DASH_AIM); ctx.lineDashOffset = -time * 60;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(seatX[target], seatY[target]);
        glow(ctx, YELLOW, 1.8, 0.95);
        ctx.setLineDash(SOLID);
      } else if (aim.on) {
        const dx = aim.x - aim.sx; const dy = aim.y - aim.sy;
        const d = Math.hypot(dx, dy);
        if (d > 6) {
          ctx.setLineDash(DASH_AIM);
          ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + (dx / d) * lockR * 0.9, cy + (dy / d) * lockR * 0.9);
          faint(ctx, WHITE, 1.4, 0.6);
          ctx.setLineDash(SOLID);
        }
      } else {
        // idle invitation: arrows breathing outwards
        const r0 = seatR * 1.1 + ((time * 40) % 18);
        for (let i = 0; i < n; i++) {
          if (!valid[i]) continue;
          const a = Math.atan2(seatY[i] - cy, seatX[i] - cx);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a - 0.22) * r0, cy + Math.sin(a - 0.22) * r0);
          ctx.lineTo(cx + Math.cos(a) * (r0 + 9), cy + Math.sin(a) * (r0 + 9));
          ctx.lineTo(cx + Math.cos(a + 0.22) * r0, cy + Math.sin(a + 0.22) * r0);
          faint(ctx, YELLOW, 1.4, 0.8 - ((time * 40) % 18) / 30);
        }
      }
    }

    if (s.ph === 'intro') drawIntro(t, dt);
    if (time - goAt < 0.45) {
      const f = (time - goAt) / 0.45;
      vtext(ctx, 'GO', cx, cy, lockR * (0.6 + f * 0.7), YELLOW, (1 - f) * (1 - f), 4 * (1 - f) + 1);
    }
    if (time - boomAt < 1.1) {
      const f = (time - boomAt) / 1.1;
      const sc = f < 0.12 ? 0.4 + (f / 0.12) * 0.8 : 1.2 - Math.min(1, (f - 0.12) * 3) * 0.2;
      const jx = reduced ? 0 : (Math.random() - 0.5) * 6 * (1 - f);
      vtext(ctx, 'BOOM', cx + jx, cy, Math.min(W * 0.2, 86) * sc, WHITE, f > 0.7 ? (1 - f) / 0.3 : 1, 6 * (1 - f) + 1.5, -0.1);
    }

    audio.fuse(playing && s.ch.length ? heat : -1, urgent);

    // tell the DOM what to say under the ring
    if (s.ph === 'intro') prompt(100 + s.round, 'mod', s.mod);
    else if (s.ph === 'boom') prompt(200 + s.round * 10 + (s.last ? seatOf(s.last.v) : 9), 'boom', s.last);
    else if (s.ph === 'tally') prompt(300, 'tally');
    else if (playing) {
      if (amOut) prompt(400, 'heckle');
      else if (mine) {
        if (aiming) prompt(500 + mine.id * 10, 'flick');
        else if (lockFits() && lock.solved) prompt(550, 'wait');
        else prompt(600 + mine.lk.seed % 100000, 'lock', mine.lk.k, mine.lk);
      } else if (incoming) prompt(700, 'incoming');
      else if (s.ch.length > 1) prompt(800, 'twin');
      else if (holderSeat >= 0) prompt(900 + holderSeat, 'holds', s.seats[holderSeat]);
      else prompt(990, 'air');
    }
  }

  // Logo block metrics, shared with the DOM so the menu starts right under it.
  const logo = { h1: 50, y1: 60, h2: 70, y2: 140, fy: 200 };
  function logoMetrics() {
    logo.h1 = Math.min(W * 0.15, 62, H * 0.085);
    logo.y1 = Math.max(50, H * 0.1) + safeTop;
    logo.h2 = logo.h1 * 1.42;
    logo.y2 = logo.y1 + logo.h1 * 0.5 + logo.h2 * 0.5 + logo.h1 * 0.34;
    logo.fy = logo.y2 + logo.h2 * 0.5 + logo.h1 * 0.52;
  }
  const winnerR = () => Math.min(W * 0.13, 56, H * 0.06);

  function drawMenu(dt) {
    drawGrid(0.42, 0.16, dt);
    const { h1, y1, h2, y2 } = logo;
    menuFuse += dt / 5.2;
    const cycle = menuFuse % 1;
    const lit = cycle > 0.9; // the logo flares when the fuse gets there
    const flick = Math.sin(time * 31) > 0.92 ? 0.7 : 1;
    vtext(ctx, 'SHORT', cx, y1, h1, CYAN, flick, lit ? 3 : 1.2, -0.14);
    vtext(ctx, 'FUSE', cx, y2, h2, lit ? WHITE : YELLOW, 1, lit ? 5 : 2, -0.14);
    // the fuse: a wire under the logo with a spark eating along it
    const fy = logo.fy;
    const x0 = cx - textWidth('FUSE', h2) / 2;
    const x1 = cx + textWidth('FUSE', h2) / 2;
    const burn = clamp(cycle / 0.9, 0, 1);
    const sx = x1 - (x1 - x0) * burn;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const f = i / 24;
      const x = x0 + (sx - x0) * f;
      const y = fy + Math.sin(x * 0.07) * 5;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    faint(ctx, MAGENTA, 1.6, 0.9);
    const sy = fy + Math.sin(sx * 0.07) * 5;
    if (!lit) {
      drawBlob(ctx, YELLOW, sx, sy, 16 + Math.sin(time * 40) * 3, 1);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) { const a = Math.random() * TAU; arcPath(ctx, sx, sy, sx + Math.cos(a) * 14, sy + Math.sin(a) * 14, 5, 3); }
      glow(ctx, YELLOW, 1, 0.9);
      if (!reduced && Math.random() < 0.5) spark(sx, sy, (Math.random() - 0.3) * 160, -Math.random() * 120, 0.4, Math.random() < 0.6 ? YELLOW : WHITE);
    } else if (cycle - dt / 5.2 <= 0.9 && !reduced) {
      burst(x0, fy, 50, 420, 0.7, -1);
      debris(x0, fy, 26, 300, 0.9, -1);
      shockwave(x0, fy, W * 0.5, 0.6, WHITE, 0, 2);
    }
    // the charge it is crawling towards
    ctx.beginPath(); ctx.arc(x0 - 9, fy + Math.sin(x0 * 0.07) * 5, 8, 0, TAU);
    glow(ctx, lit ? WHITE : MAGENTA, 1.6, 1);
  }

  function drawResults(dt) {
    drawGrid(0.42, 0.2, dt);
    if (!winner) return;
    const r = winnerR();
    const y = safeTop + 52 + r * 2;
    const sig = SIGILS[winner.shape] || SIGILS[0];
    drawBlob(ctx, winner.col, cx, y, r * 3.2, 0.4 + Math.sin(time * 3) * 0.08);
    drawSprite(ctx, sigilSprite(sig, winner.col, r, dpr, false), cx, y, sig.wobble ? Math.sin(time * 2.2) * sig.wobble : time * sig.spin * 1.5, 1 + Math.sin(time * 4) * 0.03, 1);
    for (let k = 0; k < 12; k++) {
      const a = time * 0.4 + (k * TAU) / 12;
      const r0 = r * (1.75 + Math.sin(time * 2 + k) * 0.08);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, y + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * (r0 + r * 0.35), y + Math.sin(a) * (r0 + r * 0.35));
      faint(ctx, k % 2 ? YELLOW : winner.col, 1.6, 0.9);
    }
    if (!reduced && time >= fireworkAt) {
      fireworkAt = time + 0.5 + Math.random() * 0.8;
      const fx0 = W * (0.12 + Math.random() * 0.76);
      const fy0 = safeTop + 60 + Math.random() * H * 0.3;
      const col = (Math.random() * 3) | 0;
      debris(fx0, fy0, 22, 260, 1.0, col);
      burst(fx0, fy0, 26, 300, 0.7, col);
      shockwave(fx0, fy0, 60 + Math.random() * 50, 0.5, col, 0, 1.6);
    }
  }

  function frame(tp) {
    const dt = Math.min(0.05, Math.max(0.001, (tp - lastFrame) / 1000));
    lastFrame = tp;
    time += dt;
    // clear on the raw pixel grid, then set scale + shake for the frame
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let ox = 0; let oy = 0;
    if (shake > 0.3) {
      ox = (Math.random() - 0.5) * 2 * shake;
      oy = (Math.random() - 0.5) * 2 * shake;
      shake *= Math.exp(-dt * 7);
      tagLayer.style.transform = `translate3d(${ox.toFixed(1)}px,${oy.toFixed(1)}px,0)`;
    } else if (shake !== 0) { shake = 0; tagLayer.style.transform = ''; }
    setBase(ctx, dpr, ox * dpr, oy * dpr);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    stepFx(dt);
    if (mode === 'match' && view && n > 0 && view.ph !== 'lobby' && view.ph !== 'results') drawMatch(now(), dt);
    else if (mode === 'menu') drawMenu(dt);
    else if (mode === 'results') drawResults(dt);
    else drawGrid(0.42, 0.16, dt);
    drawFx(ctx);

    if (flash > 0.01) {
      ctx.globalAlpha = flash * 0.6;
      ctx.fillStyle = '#fff';
      ctx.fillRect(-30, -30, W + 60, H + 60);
      flash *= Math.exp(-dt * 9);
    } else flash = 0;
    ctx.globalAlpha = 1;
  }

  return {
    resize, setMode, setView, event, fx, rejected, pointerDown, pointerMove, pointerUp, key, frame,
    /** Seat centre in stage pixels (for tests and screenshots). */
    seat: (id) => { const i = seatOf(id); return i < 0 ? null : { x: seatX[i], y: seatY[i] }; },
    get promptY() { return promptY; },
    get menuTop() { return logo.fy + 26 - safeTop; },
    get resultsTop() { return 52 + winnerR() * 4.1; },
    get center() { return { x: cx, y: cy, lockR, seatR }; },
    get busy() { return fxBusy() || shake > 0 || flash > 0; },
    /** What the local player can do right now (for tests). */
    get local() {
      findMine(now());
      const aiming = canAim();
      if (aiming) refreshTargets();
      return { mine: mine ? mine.id : 0, aiming, lock: lockFits() && !lock.solved ? lock : null, optimistic: Boolean(optim), targets: aiming ? view.seats.filter((id, i) => valid[i]) : [] };
    },
  };
}
