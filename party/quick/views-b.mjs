// Challenge scenes, part two: Who's Odd?, Egg Timer, Feed Gorb, Lasso, Cake Greed.
// Same contract as views-a.mjs.

import { rrect, ellipse } from './riso.mjs';
import { TAU, clamp01, lerp, easeOut, backOut, oval, rect, lump, burst, tri, seg, curve, knockOval, knockRect, eyes, EYES } from './draw.mjs';
import { CHALLENGES, circleScore } from './challenges.mjs';

// ───────────────────────── Who's Odd? ─────────────────────────

const HEAD_INKS = ['pink', 'yellow', 'blue'];

export function odd(env) {
  const { R, box, p, sfx } = env;
  const total = p.boards.length;
  const picks = [];
  let board = 0;
  let done = false;
  let lockUntil = 0;
  let wrongCell = -1;
  let wrongAt = -1e9;
  let boardAt = -400;
  let side = 3; let cell = 0; let ox = 0; let oy = 0;

  function layout() {
    side = p.boards[Math.min(board, total - 1)].side;
    cell = Math.min((box.w - 28) / side, (box.h - 30) / side);
    ox = box.x + (box.w - cell * side) / 2;
    oy = box.y + 22 + (box.h - 30 - cell * side) / 2;
  }

  function face(x, y, r, b, isOdd, t, i) {
    const ink = HEAD_INKS[b.ink];
    const tone = ink === 'blue' ? 2 : 0;
    const d = isOdd ? b.diff : -1;
    if (b.face === 1) { oval(R, ink, x - r * 0.62, y - r * 0.72, r * 0.3, r * 0.3, tone, true); oval(R, ink, x + r * 0.62, y - r * 0.72, r * 0.3, r * 0.3, tone, true); }
    if (b.face === 2) { seg(R, 'dark', 3, x, y - r * 0.8, x, y - r * 1.25); oval(R, 'pink', x, y - r * 1.3, r * 0.14, r * 0.14, 0, true); }
    if (b.face === 3) rect(R, ink, x - r * 0.92, y - r * 0.9, r * 1.84, r * 1.8, r * 0.4, tone, true);
    else lump(R, ink, x, y, r, r * 0.96, 0.03, i * 1.3, 4, tone);
    const look = d === 2 ? 0.9 : b.diff === 2 ? -0.9 : Math.sin(t / 500 + i) * 0.3;
    eyes(R, x, y - r * 0.18, r * 0.36, r * 0.2, look, 0, EYES.open);
    if (d === 1) { // a wink: one eye shut
      oval(R, ink, x + r * 0.36, y - r * 0.18, r * 0.24, r * 0.24, tone, true);
      seg(R, 'dark', Math.max(2, r * 0.09), x + r * 0.2, y - r * 0.16, x + r * 0.52, y - r * 0.16);
    }
    const w = Math.max(2.2, r * 0.1);
    if (d === 0) curve(R, 'dark', w, x - r * 0.3, y + r * 0.48, x, y + r * 0.2, x + r * 0.3, y + r * 0.48);
    else curve(R, 'dark', w, x - r * 0.3, y + r * 0.3, x, y + r * 0.6, x + r * 0.3, y + r * 0.3);
    if (d === 3) knockRect(R, x - r * 0.09, y + r * 0.42, r * 0.2, r * 0.22, 2);
    if (d === 4) { seg(R, 'dark', w, x - r * 0.56, y - r * 0.56, x - r * 0.18, y - r * 0.42); seg(R, 'dark', w, x + r * 0.56, y - r * 0.56, x + r * 0.18, y - r * 0.42); }
  }

  function finish(t) {
    if (done) return;
    done = true;
    const res = { picks: picks.slice(), ms: Math.round(Math.min(t, CHALLENGES.odd.duration)) };
    const o = CHALLENGES.odd.judge(p, res);
    env.stamp(o.label, o.bust ? 'bad' : 'good');
    if (o.perfect) sfx.great();
    env.report(res);
  }

  function pick(idx, t) {
    if (done || t < 0 || t < lockUntil || idx < 0 || picks.length >= 14) return;
    picks.push(idx);
    const b = p.boards[board];
    const x = ox + (idx % side + 0.5) * cell;
    const y = oy + (Math.floor(idx / side) + 0.5) * cell;
    if (idx === b.odd) {
      sfx.good(); env.buzz(20);
      R.burst(x, y, 'mix', 16, 380);
      board++;
      boardAt = t;
      env.progress(board / total);
      if (board >= total) finish(t);
    } else {
      wrongCell = idx; wrongAt = t; lockUntil = t + 600;
      sfx.bad(); env.buzz(70);
    }
  }

  return {
    frame(t) {
      layout();
      for (let i = 0; i < total; i++) {
        const px = box.x + box.w / 2 + (i - (total - 1) / 2) * 30;
        if (i < board) oval(R, 'dark', px, box.y + 10, 9, 9); else oval(R, 'blue', px, box.y + 10, 9, 9, 2);
      }
      if (board >= total) {
        const k = backOut((t - boardAt) / 300);
        burst(R, 'yellow', box.x + box.w / 2, box.y + box.h * 0.5, box.w * 0.4 * k, box.w * 0.27 * k, 14, t * 0.0005);
        return;
      }
      const b = p.boards[board];
      rect(R, 'yellow', ox - 8, oy - 8, cell * side + 16, cell * side + 16, 18, 1);
      for (let i = 0; i < side * side; i++) {
        const k = backOut((t - boardAt - i * 16) / 170);
        if (k <= 0) continue;
        let x = ox + (i % side + 0.5) * cell;
        const y = oy + (Math.floor(i / side) + 0.5) * cell;
        if (i === wrongCell && t - wrongAt < 500) x += Math.sin((t - wrongAt) * 0.07) * 6 * (1 - (t - wrongAt) / 500);
        face(x, y, cell * 0.36 * k, b, i === b.odd, t, i);
        if (i === wrongCell && t - wrongAt < 600) {
          seg(R, 'red', 7, x - cell * 0.28, y - cell * 0.28, x + cell * 0.28, y + cell * 0.28);
          seg(R, 'red', 7, x + cell * 0.28, y - cell * 0.28, x - cell * 0.28, y + cell * 0.28);
        }
      }
    },
    down(x, y, t) {
      layout();
      const cx = Math.floor((x - ox) / cell);
      const cy = Math.floor((y - oy) / cell);
      if (cx < 0 || cy < 0 || cx >= side || cy >= side) return;
      pick(cy * side + cx, t);
    },
    end() { finish(CHALLENGES.odd.duration); },
  };
}

// ───────────────────────── Egg Timer ─────────────────────────

export function hold(env) {
  const { R, box, p, sfx } = env;
  let holdAt = -1;
  let held = -1;
  let releaseAt = 0;
  let diff = 0;
  let pointer = false;
  let ex = 0; let ey = 0; let er = 0; let esq = 1;
  const eggOut = (c) => ellipse(c, ex, ey, er * 0.8 + 4, er * esq + 4);
  const eggIn = (c) => ellipse(c, ex, ey, er * 0.8, er * esq);

  env.big((p.target / 1000).toFixed(1));
  env.hint('SECONDS. HOLD ANYWHERE, LET GO ON TIME');

  function press(t) {
    if (holdAt >= 0 || t < 0) return;
    holdAt = t;
    sfx.tap(); sfx.sizzle(true); env.buzz(15);
    env.hint('...');
  }
  function release(t) {
    if (holdAt < 0 || held >= 0) return;
    held = Math.max(1, t - holdAt);
    releaseAt = t;
    sfx.sizzle(false);
    const res = { ms: Math.round(held) };
    const o = CHALLENGES.hold.judge(p, res);
    diff = held - p.target;
    env.stamp(o.label, o.perfect ? 'good' : Math.abs(diff) < 400 ? '' : 'bad');
    (o.perfect ? sfx.great : Math.abs(diff) < 400 ? sfx.good : sfx.bad)();
    env.buzz(30);
    env.hint(`YOU HELD ${(held / 1000).toFixed(2)}S`);
    if (o.perfect) R.burst(box.x + box.w / 2, box.y + box.h * 0.36, 'mix', 24, 460);
    env.report(res);
  }

  function egg(x, y, r, squash, mode, look) {
    ex = x; ey = y; er = r; esq = squash * 1.12;
    R.solid('dark', eggOut);
    R.knock(eggIn);
    oval(R, 'yellow', x + r * 0.22, y + r * 0.2, r * 0.5, r * 0.72, 1);
    eyes(R, x, y - r * 0.1, r * 0.3, r * 0.15, look, 0, mode);
    oval(R, 'pink', x - r * 0.46, y + r * 0.2, r * 0.13, r * 0.09);
    oval(R, 'pink', x + r * 0.46, y + r * 0.2, r * 0.13, r * 0.09);
  }

  return {
    frame(t) {
      const W = box.w;
      const cx = box.x + W / 2;
      const stoveY = box.y + box.h * 0.9;
      const pw = Math.min(W * 0.6, box.h * 0.46);
      const ph = pw * 0.56;
      const potTop = stoveY - 26 - ph;
      const holding = holdAt >= 0 && held < 0;
      const r = pw * 0.2;

      oval(R, 'yellow', cx, potTop, W * 0.44, W * 0.44, 2);
      rect(R, 'dark', box.x + W * 0.08, stoveY - 8, W * 0.84, box.h, 12);
      rect(R, 'blue', box.x + W * 0.2, stoveY - 18, W * 0.6, 12, 6, 0, true);
      if (holding) {
        for (let i = 0; i < 6; i++) {
          const fx = cx + (i - 2.5) * pw * 0.14;
          const fh = 20 + Math.abs(Math.sin(t * (0.011 + i * 0.0037) + i * 2.1)) * 22;
          tri(R, 'pink', fx - 11, stoveY - 18, fx + 11, stoveY - 18, fx + Math.sin(t * 0.02 + i) * 4, stoveY - 18 - fh, 0, true);
          tri(R, 'yellow', fx - 5, stoveY - 18, fx + 5, stoveY - 18, fx, stoveY - 18 - fh * 0.5);
        }
        for (let i = 0; i < 4; i++) {
          const u = ((t / (700 + i * 173) + i * 0.29) % 1);
          oval(R, 'blue', cx + (i - 1.5) * pw * 0.2 + Math.sin(u * 7 + i) * 8, potTop - 14 - u * box.h * 0.22, 9 + u * 14, 9 + u * 14, 1);
        }
      }

      // egg behind the pot while it boils
      if (holding) egg(cx + Math.sin(t * 0.013) * 3, potTop + r * 0.1 + Math.sin(t * 0.017) * 3, r, 1, EYES.happy, 0);
      // the pot
      oval(R, 'blue', cx - pw * 0.56, potTop + ph * 0.3, pw * 0.1, ph * 0.12, 0, true);
      oval(R, 'blue', cx + pw * 0.56, potTop + ph * 0.3, pw * 0.1, ph * 0.12, 0, true);
      rect(R, 'blue', cx - pw / 2, potTop, pw, ph, 20, 0, true);
      rect(R, 'dark', cx + pw * 0.16, potTop + 12, pw * 0.26, ph - 24, 10, 1);
      rect(R, 'dark', cx - pw / 2 - 8, potTop - 6, pw + 16, 16, 8, 0, true);
      if (holdAt < 0) {
        // waiting on the rim, nervous
        const jit = t >= 0 ? Math.sin(t * 0.03) * 1.5 : 0;
        egg(cx + jit, potTop - r * 1.2 + Math.abs(Math.sin(t / 260)) * -5, r, 1, EYES.open, Math.sin(t / 600));
      } else if (held >= 0) {
        const u = (t - releaseAt) / 420;
        const k = backOut(u);
        const x = cx;
        const y = lerp(potTop, box.y + box.h * 0.36, k);
        const big = r * (1 + 0.5 * k);
        const perfect = Math.abs(diff) <= 80;
        if (perfect) burst(R, 'pink', x, y, big * 2.3 * k, big * 1.6 * k, 14, t * 0.0008, 2);
        if (!perfect && diff < 0) { // underdone: runny
          for (let i = 0; i < 3; i++) oval(R, 'yellow', x + (i - 1) * big * 0.5, y + big * 1.1 + ((t - releaseAt) * (0.05 + i * 0.02)) % 60, big * 0.16, big * 0.24, 0);
          lump(R, 'yellow', x, y + big * 0.9, big * 0.9, big * 0.4, 0.12, t / 300, 4, 0, false);
        }
        egg(x, y, big, 1 + Math.sin(clamp01(u) * Math.PI) * 0.1, perfect ? EYES.happy : diff < 0 ? EYES.shock : EYES.dead, 0);
        if (perfect) curve(R, 'dark', 4, x - big * 0.2, y + big * 0.3, x, y + big * 0.5, x + big * 0.2, y + big * 0.3);
        else oval(R, 'dark', x, y + big * 0.38, big * 0.1, big * 0.08);
        if (!perfect && diff > 0) { // overdone: scorched and smoking
          const burn = clamp01(diff / 1200);
          ex = x; ey = y; er = big; esq = 1.12;
          R.shape('dark', eggIn, burn > 0.5 ? 3 : 2);
          for (let i = 0; i < 3; i++) {
            const s = ((t / 900 + i / 3) % 1);
            oval(R, 'blue', x + Math.sin(s * 6 + i * 2) * 16, y - big * 1.2 - s * 70, 8 + s * 12, 8 + s * 12, 2);
          }
        }
      }
    },
    down(x, y, t) { if (!pointer) { pointer = true; press(t); } },
    up(x, y, t) { if (pointer) { pointer = false; release(t); } },
    key(code, isDown, t) { if (code === 'Space' || code === 'Enter') { if (isDown) press(t); else release(t); } },
    end() {
      if (holdAt >= 0 && held < 0) release(CHALLENGES.hold.duration);
      else if (holdAt < 0) { holdAt = 1e12; env.stamp('RAW!', 'bad'); }
      sfx.sizzle(false);
    },
  };
}

// ───────────────────────── Feed Gorb ─────────────────────────

export function mash(env) {
  const { R, box, p, sfx } = env;
  const C = CHALLENGES.mash;
  const N = 10;
  const sx = new Float32Array(N); const sy = new Float32Array(N); const st = new Float32Array(N).fill(-1e9);
  let next = 0;
  let taps = 0;
  let lastTap = -1e9;
  let chompAt = -1e9;
  let done = false;
  let burped = 0;
  let dx = 0; let dy = 0; let dr = 0; let drot = 0;
  const donut = (c) => { c.translate(dx, dy); c.rotate(drot); ellipse(c, 0, 0, dr, dr); ellipse(c, 0, 0, dr * 0.38, dr * 0.38); };
  const fish = (c) => { c.translate(dx, dy); c.rotate(drot); ellipse(c, 0, 0, dr * 1.1, dr * 0.6); c.moveTo(dr * 0.8, 0); c.lineTo(dr * 1.7, -dr * 0.6); c.lineTo(dr * 1.7, dr * 0.6); c.closePath(); };
  const cheese = (c) => { c.translate(dx, dy); c.rotate(drot); c.moveTo(-dr, dr * 0.7); c.lineTo(dr, dr * 0.7); c.lineTo(dr, -dr * 0.2); c.lineTo(-dr, -dr * 0.8); c.closePath(); };
  env.big('0');

  function tap(x, y, t) {
    if (done || t < 0 || t >= C.duration || t - lastTap < 62) return;
    lastTap = t;
    taps++;
    env.big(String(taps));
    sx[next] = x; sy[next] = y; st[next] = t;
    next = (next + 1) % N;
    sfx.chomp(taps); env.buzz(6);
    env.progress(taps / 60);
  }

  return {
    frame(t) {
      const W = box.w;
      const cx = box.x + W / 2;
      const grow = Math.min(taps, 70) * 0.0045;
      const chomp = Math.max(0, 1 - (t - chompAt) / 130);
      const rx = Math.min(W * 0.36, box.h * 0.34) * (1 + grow);
      const ry = rx * (0.92 - chomp * 0.06);
      const my = box.y + box.h - ry * 0.78;
      const mouthY = my - ry * 0.12;
      const open = ry * (0.2 + chomp * 0.16 + (done ? 0 : Math.sin(t / 110) * 0.02));

      oval(R, 'yellow', cx, my - ry * 0.3, W * 0.5, W * 0.5, 1);
      // horns, arms
      tri(R, 'yellow', cx - rx * 0.62, my - ry * 0.7, cx - rx * 0.8, my - ry * 1.3, cx - rx * 0.3, my - ry * 0.92, 0, true);
      tri(R, 'yellow', cx + rx * 0.62, my - ry * 0.7, cx + rx * 0.8, my - ry * 1.3, cx + rx * 0.3, my - ry * 0.92, 0, true);
      lump(R, 'pink', cx - rx * 1.02, my + ry * 0.1 - chomp * 10, rx * 0.22, rx * 0.3, 0.08, t / 200, 3);
      lump(R, 'pink', cx + rx * 1.02, my + ry * 0.1 - chomp * 10, rx * 0.22, rx * 0.3, 0.08, t / 230, 3);
      lump(R, 'pink', cx, my, rx, ry, 0.035, t / 500, 6);
      oval(R, 'dark', cx + rx * 0.42, my + ry * 0.2, rx * 0.5, ry * 0.7, 1);
      // mouth
      oval(R, 'dark', cx, mouthY, rx * 0.6, open, 0, true);
      oval(R, 'red', cx, mouthY + open * 0.55, rx * 0.34, open * 0.45, 0, true);
      for (let i = 0; i < 5; i++) {
        const tx = cx + (i - 2) * rx * 0.2;
        const edge = open * Math.sqrt(Math.max(0, 1 - ((i - 2) * 0.2 / 0.6) ** 2));
        tri(R, 'paper', tx - rx * 0.08, mouthY - edge, tx + rx * 0.08, mouthY - edge, tx, mouthY - edge + open * 0.5);
      }
      // eyes on top, following the last snack
      const last = (next + N - 1) % N;
      const lookX = taps ? Math.max(-1, Math.min(1, (sx[last] - cx) / 120)) : 0;
      eyes(R, cx, my - ry * 0.58, rx * 0.3, rx * 0.17, lookX, taps ? 0.6 : 0, chomp > 0.4 ? EYES.happy : EYES.open);

      // the buffet, hovering just out of reach
      const shelfY = my - ry * 1.3 - Math.min(box.h * 0.2, 130);
      for (let i = 0; i < 3; i++) {
        dx = cx + (i - 1) * W * 0.3;
        dy = shelfY + Math.sin(t / 260 + i * 1.7) * 7 + Math.abs(i - 1) * 12;
        dr = 15;
        drot = Math.sin(t / 700 + i * 2.1) * 0.5;
        const kind = (p.snack + i) % 3;
        if (kind === 0) R.shape('pink', donut, 0, 'evenodd'); else if (kind === 1) R.shape('blue', fish); else R.shape('yellow', cheese);
      }
      // snacks in flight
      for (let i = 0; i < N; i++) {
        const u = (t - st[i]) / 210;
        if (u < 0 || u > 1.2) continue;
        if (u >= 1) { st[i] = -1e9; chompAt = t; R.burst(cx, mouthY, 'yellow', 3, 240, 2.6); continue; }
        dx = lerp(sx[i], cx, u);
        dy = lerp(sy[i], mouthY, u) - Math.sin(u * Math.PI) * 60;
        dr = 17 * (1 - u * 0.4);
        drot = u * 5 + i;
        const kind = (p.snack + i) % 3;
        if (kind === 0) { R.shape('paper', donut, 0, 'evenodd'); R.shape('yellow', donut, 0, 'evenodd'); R.shape('pink', donut, 2, 'evenodd'); } else if (kind === 1) R.solid('blue', fish); else { R.solid('yellow', cheese); knockOval(R, dx, dy, 3, 3); }
      }
      if (done) {
        const u = clamp01((t - burped) / 700);
        oval(R, 'blue', cx + rx * 0.5 + u * 40, mouthY - 30 - u * 90, 14 + u * 30, 12 + u * 24, u < 0.6 ? 2 : 1);
      }
    },
    down(x, y, t) { tap(x, y, t); },
    key(code, isDown, t) { if (isDown) tap(box.x + box.w * (0.2 + Math.random() * 0.6), box.y + box.h * 0.2, t); },
    end() {
      if (done) return;
      done = true;
      burped = C.duration;
      const o = C.judge(p, { taps });
      env.stamp(o.label, o.bust ? 'bad' : 'good');
      (o.bust ? sfx.bad : sfx.good)();
      env.report({ taps });
    },
  };
}

// ───────────────────────── Lasso ─────────────────────────

export function circle(env) {
  const { R, box, p, sfx } = env;
  const MAXP = 800;
  const px = new Float32Array(MAXP);
  const py = new Float32Array(MAXP);
  let n = 0;
  let length = 0;
  let drawing = false;
  let finished = false;
  let score = 0;
  let finishAt = 0;
  let fx = 0; let fy = 0; let fr = 0;
  const strokePath = (c) => { c.moveTo(px[0], py[0]); for (let i = 1; i < n; i++) c.lineTo(px[i], py[i]); };
  const idealPath = (c) => { c.moveTo(fx + fr, fy); c.arc(fx, fy, fr, 0, TAU); };
  env.hint('ONE STROKE, ALL THE WAY ROUND');

  function finish() {
    if (finished) return;
    finished = true;
    drawing = false;
    const S = Math.min(box.w, box.h);
    const x0 = box.x + box.w / 2 - S / 2;
    const y0 = box.y + box.h / 2 - S / 2;
    const pts = [];
    const take = Math.min(48, n);
    for (let k = 0; k < take; k++) {
      const i = take === 1 ? 0 : Math.round((k * (n - 1)) / (take - 1));
      pts.push(Math.round(clamp01((px[i] - x0) / S) * 1000), Math.round(clamp01((py[i] - y0) / S) * 1000));
    }
    if (pts.length < 4) { env.stamp('NO LASSO', 'bad'); return; }
    score = circleScore(pts);
    let mx = 0; let my = 0;
    for (let i = 0; i < n; i++) { mx += px[i]; my += py[i]; }
    fx = mx / n; fy = my / n;
    fr = 0;
    for (let i = 0; i < n; i++) fr += Math.hypot(px[i] - fx, py[i] - fy);
    fr /= n;
    const o = CHALLENGES.circle.judge(p, { pts });
    env.stamp(o.label, o.bust || score < 60 ? 'bad' : 'good');
    (o.perfect ? sfx.great : score >= 60 ? sfx.good : sfx.bad)();
    env.buzz(25);
    env.hint(o.perfect ? 'A THING OF BEAUTY' : score >= 75 ? 'PRETTY ROUND' : score >= 50 ? 'MORE OF A POTATO' : 'WHAT IS THAT');
    if (o.perfect) R.burst(fx, fy, 'mix', 24, 460);
    env.report({ pts });
  }

  return {
    frame(t) {
      const W = box.w;
      const cx = box.x + W / 2;
      const cy = box.y + box.h / 2;
      const S = Math.min(W, box.h);
      if (finished && !finishAt) finishAt = t;
      lump(R, 'yellow', cx, cy, S * 0.47, S * 0.43, 0.07, 0.6, 3, 0, false);
      lump(R, 'yellow', cx + S * 0.05, cy + S * 0.04, S * 0.36, S * 0.3, 0.09, 2, 4, 2, false);
      // the bug: a ladybird going about its day
      const walk = finished ? 0 : 1;
      const bx = cx + Math.sin(t / 900) * 14 * walk;
      const by = cy + Math.cos(t / 700) * 10 * walk - (finished ? Math.abs(Math.sin((t - finishAt) / 140)) * 14 * Math.exp(-(t - finishAt) / 500) : 0);
      const br = S * 0.075;
      for (let i = -1; i <= 1; i++) {
        const wig = Math.sin(t / 70 + i) * 4 * walk;
        seg(R, 'dark', 3, bx - br * 0.7, by + i * br * 0.5, bx - br * 1.4, by + i * br * 0.8 + wig);
        seg(R, 'dark', 3, bx + br * 0.7, by + i * br * 0.5, bx + br * 1.4, by + i * br * 0.8 - wig);
      }
      oval(R, 'dark', bx, by - br * 0.9, br * 0.6, br * 0.5, 0, true);
      oval(R, 'pink', bx, by, br, br * 1.05, 0, true);
      seg(R, 'dark', 2.5, bx, by - br, bx, by + br);
      oval(R, 'dark', bx - br * 0.45, by - br * 0.2, br * 0.2, br * 0.2);
      oval(R, 'dark', bx + br * 0.45, by - br * 0.2, br * 0.2, br * 0.2);
      oval(R, 'dark', bx - br * 0.4, by + br * 0.5, br * 0.16, br * 0.16);
      oval(R, 'dark', bx + br * 0.4, by + br * 0.5, br * 0.16, br * 0.16);
      knockOval(R, bx - br * 0.25, by - br * 1.0, br * 0.13, br * 0.13);
      knockOval(R, bx + br * 0.25, by - br * 1.0, br * 0.13, br * 0.13);

      if (finished && fr > 0) R.line('pink', 5, idealPath);
      if (n > 1) R.line('blue', 10, strokePath);
      if (!n && !finished && t >= 0) { // a nudge: dotted ring to aim for
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * TAU + t / 2600;
          oval(R, 'blue', cx + Math.cos(a) * S * 0.33, cy + Math.sin(a) * S * 0.33, 3.5, 3.5, 0);
        }
      }
    },
    down(x, y, t) {
      if (finished || drawing || t < 0) return;
      n = 0; length = 0;
      px[0] = x; py[0] = y; n = 1;
      drawing = true;
      sfx.tap();
    },
    move(x, y) {
      if (!drawing || n >= MAXP) return;
      const d = Math.hypot(x - px[n - 1], y - py[n - 1]);
      if (d < 2.5) return;
      px[n] = x; py[n] = y; n++;
      length += d;
    },
    up() {
      if (!drawing) return;
      if (n < 10 || length < 90) { drawing = false; n = 0; env.hint('BIGGER! ONE STROKE, ALL THE WAY ROUND'); return; }
      finish();
    },
    end() { if (!finished) { if (n >= 2) finish(); else { finished = true; env.stamp('NO LASSO', 'bad'); } } },
  };
}

// ───────────────────────── Cake Greed ─────────────────────────

const ICING = ['pink', 'blue', 'red'];

export function greedy(env) {
  const { R, box, p, sfx } = env;
  const k = p.slices;
  let pick = 0;
  let pickAt = 0;
  env.hint('CLASH WITH SOMEONE AND YOU BOTH GET NOTHING');

  const rowOf = (y) => {
    const row = Math.floor(((y - box.y) / box.h) * k);
    return row < 0 || row >= k ? 0 : k - row; // biggest slice at the top
  };

  function choose(size, t) {
    if (pick || t < 0 || size < 1 || size > k) return;
    pick = size; pickAt = t;
    sfx.stamp(); env.buzz(30);
    env.stamp(`SLICE ${size}: LOCKED IN`, '');
    R.burst(box.x + box.w * 0.6, box.y + (k - size + 0.5) * (box.h / k), 'mix', 14, 320);
    env.report({ pick: size });
  }

  return {
    frame(t) {
      const W = box.w;
      const rowH = box.h / k;
      const icing = ICING[p.flavour];
      for (let size = k; size >= 1; size--) {
        const row = k - size;
        const cy = box.y + (row + 0.5) * rowH;
        const mine = pick === size;
        const faded = pick && !mine;
        const tone = faded ? 1 : 0;
        const pop = mine ? 1 + Math.sin(clamp01((t - pickAt) / 300) * Math.PI) * 0.12 : 1;
        const bob = pick ? 0 : Math.sin(t / 300 + size) * 2.5;
        const w = W * (0.2 + 0.1 * size) * pop;
        const h = Math.min(rowH * 0.5, 70) * pop;
        const x = box.x + W * 0.6 - w / 2;
        const y = cy - h / 2 + bob + 4;
        if (row % 2 === 0 && !pick) rect(R, 'yellow', box.x + 8, cy - rowH / 2 + 4, W - 16, rowH - 8, 16, 1);
        if (mine) rect(R, 'yellow', box.x + 8, cy - rowH / 2 + 4, W - 16, rowH - 8, 16, 0);
        R.text(faded ? 'blue' : 'dark', String(size), box.x + W * 0.14, cy + 4, Math.min(rowH * 0.62, 84));
        oval(R, 'blue', x + w / 2, y + h + 4, w * 0.62, 9, tone || 2, false);
        rect(R, 'yellow', x, y + h * 0.25, w, h * 0.75, 6, tone, true);
        rect(R, 'red', x, y + h * 0.52, w, h * 0.14, 0, tone);
        rect(R, icing, x - 3, y, w + 6, h * 0.34, 9, tone, true);
        for (let d = 0; d < 2 + size; d++) oval(R, icing, x + (w * (d + 0.5)) / (2 + size), y + h * 0.34, w / (2 + size) * 0.34, h * (0.1 + ((d * 7 + size) % 3) * 0.05), tone, !tone);
        oval(R, 'red', x + w * 0.5, y - 7, 9, 9, tone, true);
        if (!faded) seg(R, 'dark', 2.5, x + w * 0.5, y - 14, x + w * 0.5 + 7, y - 24);
        if (mine) {
          const fx = x + w + 22;
          seg(R, 'dark', 4, fx, y + h, fx, y - 26);
          tri(R, 'pink', fx, y - 26, fx + 34, y - 16, fx, y - 6, 0, true);
        }
      }
    },
    down(x, y, t) { choose(rowOf(y), t); },
    key(code, isDown, t) {
      if (!isDown) return;
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(code);
      if (i >= 0) choose(i + 1, t);
    },
    end() { if (!pick) { pick = -1; env.stamp('TOO SLOW', 'bad'); } },
  };
}
