// Challenge scenes, part one: Toast!, Big Puff, Hat Drop, Frog Count, Bossy Bird.
//
// A scene is created with an `env` and returns { frame, down, move, up, key, end }.
//   env.R        riso surface        env.box     live play rectangle { x, y, w, h } (css px)
//   env.p        challenge params    env.report  send the one result
//   env.progress live 0..1           env.stamp   big rubber-stamp verdict
//   env.big      giant counter       env.hint    one pinned line of help
//   env.choices  DOM answer buttons  env.sfx / env.buzz
// `t` is ms since the shared start (negative while the countdown runs).

import { rrect, ellipse, star, arrow } from './riso.mjs';
import { TAU, clamp01, lerp, easeOut, backOut, oval, rect, lump, burst, tri, seg, curve, knockOval, eyes, EYES } from './draw.mjs';
import { CHALLENGES, hatX, swipeExpected } from './challenges.mjs';

const DIRS = 'URDL';

// ───────────────────────── Toast! ─────────────────────────

function bread(c, x, top, w, h) {
  rrect(c, x - w / 2, top + h * 0.2, w, h * 0.8, w * 0.12);
  ellipse(c, x - w * 0.2, top + h * 0.25, w * 0.35, h * 0.25);
  ellipse(c, x + w * 0.2, top + h * 0.25, w * 0.35, h * 0.25);
}

export function toast(env) {
  const { R, box, p, sfx } = env;
  let result = null;
  let popped = false;
  let fakeIdx = 0;
  let shakeAt = -1e9;
  let grabAt = 0;
  let cx = 0; let top = 0; let bw = 0; let bh = 0; let shx = 0;
  const outer = (c) => bread(c, cx + shx * 0.5, top - 5, bw + 12, bh + 10);
  const inner = (c) => bread(c, cx + shx * 0.5, top, bw, bh);

  function grab(t) {
    if (result || t < 0) return;
    if (t < p.delay) {
      result = { early: true };
      sfx.bad(); env.buzz(60);
      env.stamp('TOO SOON!', 'bad');
    } else {
      result = { ms: Math.round(t - p.delay) };
      grabAt = t;
      const o = CHALLENGES.toast.judge(p, result.ms < 80 ? { early: true } : result);
      if (o.bust) { sfx.bad(); env.stamp('TOO SOON!', 'bad'); } else { (o.perfect ? sfx.great : sfx.good)(); env.stamp(o.label, 'good'); }
      env.buzz(25);
      R.burst(cx, top + bh * 0.4, 'pink', 14, 360);
    }
    env.report(result);
  }

  return {
    frame(t) {
      const W = box.w;
      cx = box.x + W / 2;
      const base = box.y + box.h * 0.72;
      const tw = Math.min(W * 0.72, box.h * 0.5);
      const th = tw * 0.6;
      bw = tw * 0.5; bh = tw * 0.56;
      const early = Boolean(result && result.early);
      while (fakeIdx < p.fakes.length && t >= p.fakes[fakeIdx]) {
        if (!result && t - p.fakes[fakeIdx] < 200) { shakeAt = t; sfx.tick(); }
        fakeIdx++;
      }
      if (!popped && t >= p.delay && !early) {
        popped = true;
        if (t - p.delay < 300) { sfx.pop(); env.buzz(18); R.burst(cx, base - th - 10, 'yellow', 12, 420, 1.5); }
      }
      const ds = t - shakeAt;
      shx = ds < 280 ? Math.sin(ds * 0.085) * 5 * (1 - ds / 280) : 0;
      const since = popped ? t - p.delay : 0;
      const rise = popped ? bh * 0.9 * (1 - Math.exp(-since / 60)) + Math.sin(since / 70) * 8 * Math.exp(-since / 260) : bh * 0.1;
      top = base - th - rise;

      oval(R, 'yellow', cx, base - th * 0.95, W * 0.47, W * 0.47, early ? 1 : 2);
      if (popped) {
        const k = backOut(since / 240);
        burst(R, 'yellow', cx, base - th * 1.25, W * 0.68 * k, W * 0.43 * k, 14, since * 0.0003);
      }
      if (result && !early) {
        const k = backOut((t - grabAt) / 220);
        burst(R, 'pink', cx, top + bh * 0.45, bw * 1.5 * k, bw * 1.05 * k, 12, -t * 0.0006, 2);
      }
      oval(R, 'blue', cx + 10, base + 9, tw * 0.62, 11, 2);
      rect(R, 'dark', cx - bw / 2 - 12 + shx, base - th - 8, bw + 24, 18, 8);

      // the toast: crust, crumb, a jammy face
      R.solid('red', outer);
      R.solid('yellow', inner);
      if (popped) {
        const fy = top + bh * 0.44;
        eyes(R, cx, fy, bw * 0.2, bw * 0.09, 0, 0, result && !early ? EYES.happy : EYES.shock);
        if (result && !early) curve(R, 'dark', 4, cx - bw * 0.13, fy + bh * 0.16, cx, fy + bh * 0.3, cx + bw * 0.13, fy + bh * 0.16);
        else oval(R, 'dark', cx, fy + bh * 0.2, bw * 0.06, bw * 0.08);
        oval(R, 'pink', cx - bw * 0.33, fy + bh * 0.13, bw * 0.08, bw * 0.055);
        oval(R, 'pink', cx + bw * 0.33, fy + bh * 0.13, bw * 0.08, bw * 0.055);
      }

      // the toaster, in front
      const bx = cx - tw / 2 + shx;
      rect(R, 'blue', bx, base - th, tw, th, 22, 0, true);
      rect(R, 'dark', bx + tw * 0.68, base - th + 10, tw * 0.25, th - 20, 12, 1);
      rect(R, 'dark', bx + tw * 0.12, base - 2, tw * 0.17, 10, 3);
      rect(R, 'dark', bx + tw * 0.71, base - 2, tw * 0.17, 10, 3);
      rect(R, 'pink', bx + tw - 6, base - th * 0.84 + (popped ? 0 : th * 0.36), 22, 28, 7, 0, true);
      oval(R, 'yellow', bx + tw * 0.8, base - th * 0.26, 12, 12, 0, true);
      seg(R, 'dark', 3, bx + tw * 0.8, base - th * 0.26, bx + tw * 0.8 + 6, base - th * 0.26 - 7);
      const fx = bx + tw * 0.36;
      const fy = base - th * 0.56;
      eyes(R, fx, fy, tw * 0.13, tw * 0.055, 0, popped ? -0.6 : 0.8, early || popped ? EYES.shock : EYES.open);
      if (!popped && !early) rect(R, 'blue', fx - tw * 0.22, fy - tw * 0.075, tw * 0.44, tw * 0.07, 0, 0, true); // sleepy lids
      if (early) {
        seg(R, 'paper', 4, fx - tw * 0.2, fy - tw * 0.11, fx - tw * 0.07, fy - tw * 0.07);
        seg(R, 'paper', 4, fx + tw * 0.2, fy - tw * 0.11, fx + tw * 0.07, fy - tw * 0.07);
        curve(R, 'paper', 4, fx - tw * 0.08, fy + tw * 0.14, fx, fy + tw * 0.09, fx + tw * 0.08, fy + tw * 0.14);
        for (let i = 0; i < 3; i++) {
          const u = ((t / 900 + i / 3) % 1);
          oval(R, 'blue', cx + Math.sin(u * 5 + i * 2) * 14, base - th - 14 - u * 90, 8 + u * 12, 8 + u * 12, 1);
        }
      } else if (popped) knockOval(R, fx, fy + tw * 0.13, tw * 0.035, tw * 0.045);
      else seg(R, 'paper', 4, fx - tw * 0.04, fy + tw * 0.12, fx + tw * 0.04, fy + tw * 0.12);
    },
    stampY: 0.2,
    down(x, y, t) { grab(t); },
    key(code, isDown, t) { if (isDown && (code === 'Space' || code === 'Enter')) grab(t); },
    end() { if (!result) { result = { none: true }; env.stamp('ASLEEP?', 'bad'); } },
  };
}

// ───────────────────────── Big Puff ─────────────────────────

export function puff(env) {
  const { R, box, p, sfx } = env;
  let pumps = 0;
  let popped = false;
  let done = false;
  let pulseAt = -1e9;
  let popAt = 0;
  let shown = 0; // eased radius
  let cx = 0; let cy = 0; let rad = 0; let spikeLen = 0;
  let fx = 0; let fy = 0; // where the fish is drawn this frame
  const SPIKES = 13;
  const spikePath = (c) => {
    for (let i = 0; i < SPIKES; i++) {
      const a = 0.2 + (i / SPIKES) * TAU;
      const w = 0.16;
      c.moveTo(fx + Math.cos(a - w) * rad * 0.94, fy + Math.sin(a - w) * rad * 0.94);
      c.lineTo(fx + Math.cos(a) * (rad + spikeLen), fy + Math.sin(a) * (rad + spikeLen));
      c.lineTo(fx + Math.cos(a + w) * rad * 0.94, fy + Math.sin(a + w) * rad * 0.94);
      c.closePath();
    }
  };

  function pump(t) {
    if (done || t < 0) return;
    pumps++;
    pulseAt = t;
    env.big(String(pumps));
    if (pumps >= p.limit) {
      popped = true; done = true; popAt = t;
      sfx.burst(); env.buzz([40, 30, 80]);
      R.burst(cx, cy, 'pink', 40, 620);
      R.burst(cx, cy, 'yellow', 12, 420);
      env.stamp('POP!', 'bad');
      env.report({ popped: true });
      return;
    }
    sfx.puff(pumps); env.buzz(8);
    env.progress(pumps / 32);
  }

  return {
    frame(t, dt) {
      const W = box.w;
      cx = box.x + W / 2;
      cy = box.y + box.h * 0.52;
      const ratio = pumps / p.limit;
      const r0 = Math.min(W, box.h) * 0.16;
      const r1 = Math.min(W * 0.4, box.h * 0.36);
      const target = lerp(r0, r1, ratio ** 0.85);
      shown += (target - shown) * Math.min(1, dt / 60);
      const pulse = Math.max(0, 1 - (t - pulseAt) / 140);
      const strain = clamp01((ratio - p.tell) / (1 - p.tell));
      const jx = strain ? Math.sin(t * 0.11) * strain * 4 : 0;
      const jy = strain ? Math.sin(t * 0.137 + 1) * strain * 3 : 0;
      const bob = Math.sin(t / 520) * 6;

      // water, with bubbles drifting up
      rect(R, 'blue', box.x, box.y + box.h * 0.58, W, box.h * 0.5, 0, 1);
      for (let i = 0; i < 7; i++) {
        const u = ((t / (2600 + i * 310) + i * 0.37) % 1 + 1) % 1;
        const bx = box.x + W * ((i * 0.171 + 0.08) % 1) + Math.sin(u * 9 + i) * 8;
        oval(R, 'blue', bx, box.y + box.h * (1 - u), 5 + (i % 3) * 3, 5 + (i % 3) * 3, 2);
      }
      oval(R, 'yellow', cx, cy, r1 * 1.34, r1 * 1.34, 1);

      if (popped) {
        // what is left: a small, embarrassed fish
        const since = t - popAt;
        const sy = cy + Math.min(box.h * 0.2, since * 0.12) + Math.sin(since / 160) * 4;
        const sx = cx + Math.sin(since / 300) * 16;
        lump(R, 'pink', sx, sy, r0 * 0.8, r0 * 0.62, 0.12, since / 90, 7);
        eyes(R, sx, sy - 4, r0 * 0.3, r0 * 0.17, 0, 0, EYES.dead);
        burst(R, 'pink', cx, cy, r1 * 1.5 * easeOut(since / 260), r1 * 0.9 * easeOut(since / 260), 16, 0.2, since < 500 ? 3 : 1);
        return;
      }

      rad = shown * (1 + pulse * 0.09);
      const x = cx + jx;
      const y = cy + bob + jy;
      const sway = Math.sin(t / 300) * 0.25;
      // tail and fins behind
      tri(R, 'yellow', x - rad * 0.8, y, x - rad * 1.5, y - rad * 0.5 + sway * 20, x - rad * 1.5, y + rad * 0.5 + sway * 20, 0, true);
      tri(R, 'yellow', x + rad * 0.2, y - rad * 0.8, x - rad * 0.3, y - rad * 1.35, x + rad * 0.5, y - rad * 1.2, 0, true);
      tri(R, 'yellow', x + rad * 0.1, y + rad * 0.9, x - rad * 0.4, y + rad * 1.3, x + rad * 0.45, y + rad * 1.2, 0, true);
      // spikes pop out as he fills
      fx = x; fy = y;
      spikeLen = rad * (0.08 + ratio * 0.32) * (1 + pulse * 0.3);
      R.shape('pink', spikePath);
      lump(R, 'pink', x, y, rad, rad * (1 - pulse * 0.07), 0.018 + strain * 0.02, t / 200, 6);
      oval(R, 'yellow', x + rad * 0.12, y + rad * 0.42, rad * 0.62, rad * 0.44, 0, true);
      oval(R, 'pink', x + rad * 0.12, y + rad * 0.42, rad * 0.62, rad * 0.44, 1);
      oval(R, 'dark', x - rad * 0.3, y + rad * 0.2, rad * 0.5, rad * 0.62, 1);
      // face: eyes bulge with the pressure
      const er = rad * (0.15 + ratio * 0.07);
      eyes(R, x + rad * 0.25, y - rad * 0.2, rad * 0.3, er, 0.4, strain > 0.5 ? -0.5 : 0.2, strain > 0.6 ? EYES.shock : EYES.open);
      oval(R, 'red', x - rad * 0.22, y + rad * 0.12, rad * 0.11, rad * 0.08);
      oval(R, 'red', x + rad * 0.74, y + rad * 0.12, rad * 0.11, rad * 0.08);
      if (strain > 0) curve(R, 'dark', 4, x + rad * 0.12, y + rad * 0.2, x + rad * 0.26, y + rad * 0.1 + Math.sin(t / 40) * 2, x + rad * 0.4, y + rad * 0.2);
      else oval(R, 'dark', x + rad * 0.26, y + rad * 0.16, rad * 0.07 + pulse * 3, rad * 0.09 + pulse * 3);
      if (strain > 0.3) {
        const u = (t / 500) % 1;
        oval(R, 'blue', x + rad * 0.95, y - rad * 0.7 + u * 26, 4, 6);
        oval(R, 'blue', x - rad * 0.6, y - rad * 0.95 + ((u + 0.5) % 1) * 26, 4, 6);
      }
    },
    down(x, y, t) { pump(t); },
    key(code, isDown, t) { if (isDown && (code === 'Space' || code === 'Enter')) pump(t); },
    end() {
      if (done) return;
      done = true;
      const o = CHALLENGES.puff.judge(p, { pumps });
      env.stamp(o.label, o.bust ? 'bad' : 'good');
      (o.bust ? sfx.bad : sfx.good)();
      env.report({ pumps });
    },
  };
}

// ───────────────────────── Hat Drop ─────────────────────────

export function hat(env) {
  const { R, box, p, sfx } = env;
  let dropT = -1;
  let dropX = 0;
  let landed = false;
  let hx = 0; let hy = 0; let hrot = 0; let hs = 1;
  const hatBody = (c) => { c.translate(hx, hy); c.rotate(hrot); c.scale(hs, hs); rrect(c, -30, -58, 60, 56, 7); rrect(c, -48, -8, 96, 14, 7); };
  const hatBand = (c) => { c.translate(hx, hy); c.rotate(hrot); c.scale(hs, hs); c.rect(-30, -24, 60, 12); };
  let catX = 0; let floorY = 0; let cs = 1;
  const ears = (c) => {
    c.moveTo(catX - 40 * cs, floorY - 104 * cs); c.lineTo(catX - 36 * cs, floorY - 146 * cs); c.lineTo(catX - 8 * cs, floorY - 124 * cs); c.closePath();
    c.moveTo(catX + 40 * cs, floorY - 104 * cs); c.lineTo(catX + 36 * cs, floorY - 146 * cs); c.lineTo(catX + 8 * cs, floorY - 124 * cs); c.closePath();
  };

  function drop(t) {
    if (dropT >= 0 || t < 0) return;
    dropT = t;
    dropX = hatX(p, t);
    sfx.drop(); env.buzz(12);
    env.report({ t: Math.round(t) });
  }

  return {
    frame(t) {
      const W = box.w;
      const X = (v) => box.x + 40 + v * (W - 80);
      const railY = box.y + 18;
      const hangY = box.y + box.h * 0.26;
      floorY = box.y + box.h * 0.9;
      cs = Math.min(1.15, box.h / 520, W / 360);
      catX = X(p.cat);
      const headTop = floorY - 134 * cs;
      const live = dropT < 0;
      const x01 = live ? hatX(p, Math.max(0, t)) : dropX;
      hx = X(x01);
      const miss = Math.abs(hx - catX);
      const onHead = miss < 34 * cs;

      // room: wall, floor
      rect(R, 'blue', box.x, box.y, W, floorY - box.y - 24, 0, 1);
      rect(R, 'yellow', box.x, floorY - 26, W, box.h, 0, 0, true);
      rect(R, 'pink', box.x, floorY - 26, W, 8, 0, 2);
      // rail and trolley
      seg(R, 'dark', 6, box.x + 14, railY, box.x + W - 14, railY);
      oval(R, 'blue', catX + 8, floorY + 4, 62 * cs, 10 * cs, 2);

      // cat
      const look = Math.max(-1, Math.min(1, (hx - catX) / 80));
      const happy = landed && onHead;
      curve(R, 'blue', 12 * cs, catX + 34 * cs, floorY - 14 * cs, catX + 86 * cs, floorY - 10 * cs, catX + 70 * cs, floorY - 62 * cs + Math.sin(t / 260) * 8);
      lump(R, 'blue', catX, floorY - 36 * cs, 46 * cs, 40 * cs, 0.03, 1, 4);
      oval(R, 'paper', catX, floorY - 26 * cs, 24 * cs, 26 * cs);
      oval(R, 'yellow', catX, floorY - 26 * cs, 24 * cs, 26 * cs, 2);
      R.solid('blue', ears);
      lump(R, 'blue', catX, floorY - 98 * cs, 44 * cs, 36 * cs, 0.025, 2, 4);
      eyes(R, catX, floorY - 102 * cs, 17 * cs, 9 * cs, look, live ? -0.7 : 0.3, happy ? EYES.happy : EYES.open, happy ? 'paper' : 'dark');
      tri(R, 'pink', catX - 5 * cs, floorY - 88 * cs, catX + 5 * cs, floorY - 88 * cs, catX, floorY - 82 * cs, 0, true);
      seg(R, 'paper', 2.5, catX - 14 * cs, floorY - 84 * cs, catX - 40 * cs, floorY - 90 * cs);
      seg(R, 'paper', 2.5, catX - 14 * cs, floorY - 80 * cs, catX - 40 * cs, floorY - 76 * cs);
      seg(R, 'paper', 2.5, catX + 14 * cs, floorY - 84 * cs, catX + 40 * cs, floorY - 90 * cs);
      seg(R, 'paper', 2.5, catX + 14 * cs, floorY - 80 * cs, catX + 40 * cs, floorY - 76 * cs);
      if (landed && !onHead) { // unimpressed
        seg(R, 'paper', 4, catX - 26 * cs, floorY - 116 * cs, catX - 8 * cs, floorY - 112 * cs);
        seg(R, 'paper', 4, catX + 26 * cs, floorY - 116 * cs, catX + 8 * cs, floorY - 112 * cs);
      }

      // hat
      hs = cs;
      if (live) {
        hy = hangY + Math.sin(t / 130) * 3;
        hrot = Math.cos(t / 1000 * p.speed + p.phase) * 0.18;
        seg(R, 'dark', 3, hx, railY, hx, hy - 56 * cs);
        rect(R, 'dark', hx - 14, railY - 8, 28, 16, 5);
      } else {
        const u = clamp01((t - dropT) / 380);
        const landY = onHead ? headTop + 8 * cs : floorY - 20;
        hy = lerp(hangY, landY, u * u);
        hrot = onHead ? ((hx - catX) / (34 * cs)) * 0.35 * u : u * (hx > catX ? 1 : -1) * 0.5;
        if (u >= 1 && !landed) {
          landed = true;
          const o = CHALLENGES.hat.judge(p, { t: dropT });
          env.stamp(o.label, o.perfect || onHead ? 'good' : 'bad');
          if (onHead) { (o.perfect ? sfx.great : sfx.good)(); R.burst(hx, hy - 30, 'mix', 16, 380); } else { sfx.stamp(); R.burst(hx, floorY - 20, 'yellow', 8, 200, 2.4); }
          env.buzz(onHead ? 30 : 12);
        }
        if (landed) hy += Math.sin(Math.min(1, (t - dropT - 380) / 160) * Math.PI) * -6;
        rect(R, 'dark', X(x01) - 14, railY - 8, 28, 16, 5);
      }
      R.solid('pink', hatBody);
      R.solid('yellow', hatBand);
    },
    down(x, y, t) { drop(t); },
    key(code, isDown, t) { if (isDown && (code === 'Space' || code === 'Enter')) drop(t); },
    end() { if (dropT < 0) { dropT = 1e12; landed = true; env.stamp('TOO SLOW', 'bad'); } },
  };
}

// ───────────────────────── Frog Count ─────────────────────────

export function count(env) {
  const { R, box, p, sfx } = env;
  const C = CHALLENGES.count;
  let asked = false;
  let answered = false;
  let seenTo = 0;

  function frog(x, y, s, squash, dir) {
    const ry = 20 * s * squash;
    oval(R, 'blue', x - 20 * s, y + 14 * s, 11 * s, 7 * s, 0, true);
    oval(R, 'blue', x + 20 * s, y + 14 * s, 11 * s, 7 * s, 0, true);
    oval(R, 'yellow', x - 13 * s, y - ry * 0.9, 10 * s, 10 * s, 0, true);
    oval(R, 'yellow', x + 13 * s, y - ry * 0.9, 10 * s, 10 * s, 0, true);
    oval(R, 'yellow', x, y, 27 * s, ry, 0, true);
    oval(R, 'blue', x - 13 * s, y - ry * 0.9, 10 * s, 10 * s, 3);
    oval(R, 'blue', x + 13 * s, y - ry * 0.9, 10 * s, 10 * s, 3);
    oval(R, 'blue', x, y, 27 * s, ry, 3);
    oval(R, 'paper', x, y + ry * 0.35, 15 * s, ry * 0.45);
    oval(R, 'yellow', x, y + ry * 0.35, 15 * s, ry * 0.45);
    eyes(R, x, y - ry * 0.95, 13 * s, 6 * s, dir * 0.8, 0);
    curve(R, 'dark', 3 * s, x - 12 * s, y + 2 * s, x, y + 10 * s, x + 12 * s, y + 2 * s);
  }
  function bunny(x, y, s, squash, dir) {
    oval(R, 'pink', x - 8 * s, y - 34 * s, 7 * s, 19 * s, 0, true);
    oval(R, 'pink', x + 8 * s, y - 34 * s, 7 * s, 19 * s, 0, true);
    oval(R, 'pink', x, y, 23 * s, 21 * s * squash, 0, true);
    oval(R, 'paper', x - dir * 22 * s, y + 6 * s, 7 * s, 7 * s);
    eyes(R, x + dir * 5 * s, y - 5 * s, 9 * s, 3 * s, 0, 0, EYES.open);
    oval(R, 'dark', x + dir * 5 * s, y + 4 * s, 3 * s, 2.4 * s);
  }
  function duck(x, y, s, squash, dir) {
    tri(R, 'red', x + dir * 26 * s, y - 24 * s, x + dir * 42 * s, y - 19 * s, x + dir * 26 * s, y - 13 * s, 0, true);
    oval(R, 'yellow', x, y, 26 * s, 18 * s * squash, 0, true);
    oval(R, 'yellow', x + dir * 15 * s, y - 20 * s, 14 * s, 14 * s, 0, true);
    oval(R, 'pink', x - dir * 5 * s, y, 13 * s, 9 * s, 2);
    oval(R, 'dark', x + dir * 19 * s, y - 23 * s, 3 * s, 3 * s);
  }

  function answer(n, t) {
    if (answered || !asked) return;
    answered = true;
    const ms = Math.max(0, t - C.showMs);
    const ok = n === p.target;
    (ok ? sfx.great : sfx.bad)();
    env.buzz(ok ? 25 : 60);
    env.stamp(ok ? `YES! ${n}` : `IT WAS ${p.target}`, ok ? 'good' : 'bad');
    env.report({ n, ms: Math.round(ms) });
  }

  return {
    frame(t) {
      const W = box.w;
      const s = Math.min(1.35, (W / 390) * 1.3, box.h / 430);
      if (t < C.showMs) {
        for (let lane = 0; lane < 5; lane++) rect(R, 'blue', box.x - 10, box.y + box.h * (0.2 + lane * 0.17) + 18 * s, W + 20, 9, 4, 1);
        for (let i = 0; i < p.events.length; i++) {
          const e = p.events[i];
          if (t < e.at || t > e.at + e.dur) continue;
          if (i >= seenTo) { seenTo = i + 1; sfx.blip(e.k === 0 ? 0 : 7); }
          const u = (t - e.at) / e.dur;
          const x = e.dir > 0 ? box.x - 44 + u * (W + 88) : box.x + W + 44 - u * (W + 88);
          const hop = Math.abs(Math.sin(u * Math.PI * e.hops));
          const y = box.y + box.h * (0.2 + e.lane * 0.17) - hop * 36 * s;
          const squash = 0.85 + hop * 0.25;
          if (e.k === 0) frog(x, y, s, squash, e.dir);
          else if ((e.lane + e.hops) % 2) bunny(x, y, s, squash, e.dir);
          else duck(x, y, s, squash, e.dir);
        }
        return;
      }
      if (!asked) {
        asked = true;
        sfx.slap();
        env.hint('HOW MANY FROGS?');
        env.choices(p.choices, (n, when) => answer(n, when));
      }
      const k = backOut((t - C.showMs) / 260);
      const cx = box.x + W / 2;
      const cy = box.y + box.h * 0.27;
      burst(R, 'yellow', cx, cy, W * 0.36 * k, W * 0.27 * k, 12, t * 0.0002);
      frog(cx, cy + 10, 1.9 * s * k, 1 + Math.sin(t / 200) * 0.04, Math.sin(t / 400));
    },
    key(code, isDown, t) {
      if (!isDown) return;
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(code);
      if (i >= 0) answer(p.choices[i], t);
    },
    end() { if (!answered) { answered = true; env.stamp(`IT WAS ${p.target}`, 'bad'); env.choices(null); } },
  };
}

// ───────────────────────── Bossy Bird ─────────────────────────

export function swipe(env) {
  const { R, box, p, sfx } = env;
  const total = p.prompts.length;
  let seq = '';
  let marks = ''; // 1 right, 0 wrong, per swipe
  let done = false;
  let lockUntil = 0;
  let changeAt = -1e9; // when the current sign appeared
  let outDir = -1; // direction the previous sign flew off in
  let outAt = -1e9;
  let outWas = null;
  let wrongAt = -1e9;
  let sx = 0; let sy = 0; let ss = 0; let srot = 0;
  let startX = 0; let startY = 0; let tracking = false;
  const signSquare = (c) => { c.translate(sx, sy); c.rotate(srot); rrect(c, -ss / 2, -ss / 2, ss, ss, ss * 0.16); };
  const signSpiky = (c) => { c.translate(sx, sy); c.rotate(srot); star(c, 0, 0, ss * 0.62, ss * 0.5, 14, 0.1); };
  let arrowDir = 0;
  const arrowPath = (c) => { c.translate(sx, sy); c.rotate(srot + arrowDir * Math.PI / 2); arrow(c, ss * 0.62); };

  function drawSign(prompt) {
    R.solid(prompt.opp ? 'pink' : 'blue', prompt.opp ? signSpiky : signSquare);
    arrowDir = prompt.d;
    R.knock(arrowPath);
  }

  function go(dir, t) {
    if (done || t < 0 || t < lockUntil || seq.length >= total) return;
    const prompt = p.prompts[seq.length];
    const right = swipeExpected(prompt) === DIRS[dir];
    outWas = prompt; outDir = dir; outAt = t; changeAt = t;
    seq += DIRS[dir];
    marks += right ? '1' : '0';
    if (right) { sfx.blip(seq.length * 2); env.buzz(10); } else { sfx.bad(); env.buzz(70); wrongAt = t; lockUntil = t + 450; }
    env.progress(seq.length / total);
    if (seq.length >= total) finish(t);
  }

  function finish(t) {
    if (done) return;
    done = true;
    const res = { seq, ms: Math.round(Math.min(t, CHALLENGES.swipe.duration)) };
    const o = CHALLENGES.swipe.judge(p, res);
    env.stamp(o.label, o.bust ? 'bad' : 'good');
    if (o.perfect) sfx.great();
    env.report(res);
  }

  return {
    frame(t) {
      const W = box.w;
      const cx = box.x + W / 2;
      const s = Math.min(1.1, W / 390, box.h / 560);
      const by = box.y + box.h * 0.74;
      const wrong = clamp01(1 - (t - wrongAt) / 400);
      const shake = wrong ? Math.sin(t * 0.08) * 8 * wrong : 0;
      const signY = box.y + box.h * 0.3;
      ss = Math.min(W * 0.5, box.h * 0.36);

      oval(R, 'pink', cx, signY, W * 0.5, W * 0.5, 1);
      // progress pips
      for (let i = 0; i < total; i++) {
        const px = cx + (i - (total - 1) / 2) * 26;
        if (i < marks.length) oval(R, marks[i] === '1' ? 'dark' : 'pink', px, box.y + 14, 8, 8);
        else oval(R, 'blue', px, box.y + 14, 8, 8, 2);
      }
      // the bird, holding the pole
      const bx = cx + shake;
      oval(R, 'blue', bx + 8, by + 76 * s, 70 * s, 10 * s, 2);
      seg(R, 'dark', 7, bx + 46 * s, by, cx, signY + ss * 0.4);
      seg(R, 'red', 6, bx - 18 * s, by + 56 * s, bx - 22 * s, by + 76 * s);
      seg(R, 'red', 6, bx + 18 * s, by + 56 * s, bx + 22 * s, by + 76 * s);
      lump(R, 'blue', bx, by, 60 * s, 64 * s, 0.03, t / 400, 5);
      oval(R, 'yellow', bx - 6 * s, by + 22 * s, 36 * s, 34 * s, 0, true);
      oval(R, 'pink', bx - 6 * s, by + 22 * s, 36 * s, 34 * s, 1);
      lump(R, 'dark', bx + 48 * s, by + 4 * s, 16 * s, 28 * s, 0.05, 1, 3, 0, false);
      tri(R, 'yellow', bx - 16 * s, by - 26 * s, bx + 6 * s, by - 26 * s, bx - 5 * s, by - 6 * s, 0, true);
      eyes(R, bx - 5 * s, by - 36 * s, 16 * s, 9 * s, 0, wrong ? 0.8 : -0.6, wrong ? EYES.shock : EYES.open);
      seg(R, 'paper', 5, bx - 32 * s, by - 54 * s, bx - 10 * s, by - 46 * s); // bossy brows
      seg(R, 'paper', 5, bx + 22 * s, by - 54 * s, bx, by - 46 * s);
      tri(R, 'pink', bx - 10 * s, by - 66 * s, bx, by - 84 * s, bx + 8 * s, by - 64 * s, 0, true);

      // the sign that just flew off
      const outU = (t - outAt) / 170;
      if (outWas && outU < 1) {
        const d = outU * W * 0.9;
        sx = cx + (outDir === 1 ? d : outDir === 3 ? -d : 0);
        sy = signY + (outDir === 2 ? d : outDir === 0 ? -d : 0);
        srot = outU * 0.5;
        drawSign(outWas);
      }
      // the current sign slaps in
      if (seq.length < total && !done) {
        const k = t < 0 ? 1 : backOut((t - changeAt) / 150);
        sx = cx; sy = signY; srot = (1 - k) * -0.3 + Math.sin(t / 300) * 0.02;
        const keep = ss;
        ss = keep * (0.6 + 0.4 * k);
        const prompt = p.prompts[seq.length];
        drawSign(prompt);
        ss = keep;
        R.text(prompt.opp ? 'pink' : 'blue', prompt.opp ? 'OPPOSITE!' : 'THIS WAY', cx, signY + ss * 0.5 + 34 * s, 30 * s);
      }
      if (wrong) {
        seg(R, 'red', 12, cx - 40, signY - 40, cx + 40, signY + 40);
        seg(R, 'red', 12, cx + 40, signY - 40, cx - 40, signY + 40);
      }
    },
    down(x, y) { startX = x; startY = y; tracking = true; },
    move(x, y, t) {
      if (!tracking) return;
      const dx = x - startX;
      const dy = y - startY;
      if (dx * dx + dy * dy < 26 * 26) return;
      tracking = false;
      go(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0), t);
    },
    up() { tracking = false; },
    key(code, isDown, t) {
      if (!isDown) return;
      const i = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].indexOf(code);
      if (i >= 0) go(i, t);
    },
    end() { finish(CHALLENGES.swipe.duration); },
  };
}
