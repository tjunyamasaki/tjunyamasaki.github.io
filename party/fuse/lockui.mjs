// Draws a live lock (see locks.mjs) as vector art around the ring centre.
// Geometry is in lock units scaled by R; all strokes are additive glow lines.

import { glow, faint, vtext, drawBlob, CYAN, YELLOW, MAGENTA, WHITE } from './gfx.mjs';
import { SWITCH_COUNT, SWITCH_GAP, wrapAngle } from './locks.mjs';

const TAU = Math.PI * 2;
const DASH = [5, 9];
const DASH_FINE = [2, 6];
const SOLID = [];

/** One-line instruction per lock, shown as DOM text under the ring. */
export const LOCK_HINT = {
  seq: 'TAP 1 · 2 · 3 · 4 IN ORDER',
  trace: 'TRACE THE ZIGZAG',
  notch: 'STOP IT IN THE GAP',
  dial: 'TURN TO THE MARK, LET GO',
  switch: 'FLIP THEM ALL UP',
};

export function drawLock(ctx, L, cx, cy, R, t, appear) {
  const spec = L.spec;
  const jam = t < L.jamUntil ? (L.jamUntil - t) / 550 : 0;
  if (jam > 0) cx += Math.sin(t * 0.09) * 7 * jam;
  const base = jam > 0 ? MAGENTA : CYAN;
  const a = Math.min(1, appear);
  const sinceTick = t - L.lastTick;
  // Decorative motion runs on time since the lock appeared: the room clock is
  // epoch milliseconds, far too large for the float maths inside arc() and
  // dash offsets, which would smear the angles.
  const ta = t - L.t0;
  const flash = sinceTick < 160 ? 1 - sinceTick / 160 : 0;

  // cage
  ctx.setLineDash(DASH);
  ctx.lineDashOffset = -ta * 0.02;
  ctx.beginPath();
  ctx.arc(cx, cy, R * (1.02 + (1 - a) * 0.5), 0, TAU);
  glow(ctx, base, 1.3, 0.7 * a, false);
  ctx.setLineDash(SOLID);

  if (L.kind === 'seq') {
    const nr = R * 0.2;
    // wire between the nodes already lit
    if (L.step > 1) {
      ctx.beginPath();
      for (let n = 0; n < L.step; n++) {
        const p = spec.nodes[spec.order[n]];
        if (n === 0) ctx.moveTo(cx + p.x * R, cy + p.y * R); else ctx.lineTo(cx + p.x * R, cy + p.y * R);
      }
      glow(ctx, YELLOW, 1.4, 0.7);
    }
    for (let i = 0; i < spec.nodes.length; i++) {
      const p = spec.nodes[i];
      const x = cx + p.x * R;
      const y = cy + p.y * R;
      const n = spec.order.indexOf(i);
      if (n < 0) {
        ctx.beginPath(); ctx.arc(x, y, nr * 0.45, 0, TAU);
        faint(ctx, base, 1.1, 0.4 * a);
        continue;
      }
      const done = n < L.step;
      const next = n === L.step && jam === 0;
      const pulse = next ? 1.12 + Math.sin(t * 0.016) * 0.08 : 1;
      drawBlob(ctx, done ? YELLOW : base, x, y, nr * (next ? 2.9 : 2.2) * pulse, (done ? 0.55 : next ? 0.6 : 0.3) * a);
      ctx.beginPath(); ctx.arc(x, y, nr * pulse, 0, TAU);
      glow(ctx, done ? YELLOW : base, next ? 2.4 : 1.7, a);
      if (next) {
        ctx.beginPath();
        for (let q = 0; q < 3; q++) { const g = ((ta * 0.006) % TAU) + (q * TAU) / 3; ctx.moveTo(x + Math.cos(g) * nr * 1.5, y + Math.sin(g) * nr * 1.5); ctx.arc(x, y, nr * 1.5, g, g + 0.7); }
        glow(ctx, WHITE, 1.3, 0.9 * a, false);
      }
      vtext(ctx, String(n + 1), x, y, nr * 0.95, done ? YELLOW : next ? WHITE : base, a);
    }
  } else if (L.kind === 'trace') {
    const pts = spec.pts;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) { if (i === 0) ctx.moveTo(cx + pts[i].x * R, cy + pts[i].y * R); else ctx.lineTo(cx + pts[i].x * R, cy + pts[i].y * R); }
    ctx.strokeStyle = jam > 0 ? '#ff2ad4' : '#20f3ff';
    ctx.globalAlpha = 0.13 * a; ctx.lineWidth = R * 0.34; ctx.stroke();
    ctx.setLineDash(DASH_FINE); ctx.lineDashOffset = -ta * 0.03;
    glow(ctx, base, 1.5, 0.95 * a, false);
    ctx.setLineDash(SOLID);
    // progress
    if (L.step > 0) {
      ctx.beginPath();
      ctx.moveTo(cx + pts[0].x * R, cy + pts[0].y * R);
      for (let i = 1; i < L.step && i < pts.length; i++) ctx.lineTo(cx + pts[i].x * R, cy + pts[i].y * R);
      if (L.active) ctx.lineTo(cx + L.px * R, cy + L.py * R);
      glow(ctx, YELLOW, 2.6, 1);
      if (L.active) drawBlob(ctx, YELLOW, cx + L.px * R, cy + L.py * R, R * 0.3, 0.8);
    }
    for (let i = 0; i < pts.length; i++) {
      const x = cx + pts[i].x * R;
      const y = cy + pts[i].y * R;
      const done = i < L.step;
      const start = i === 0 && L.step === 0 && jam === 0;
      const r = R * (start ? 0.16 + Math.sin(t * 0.014) * 0.03 : 0.09);
      if (start) drawBlob(ctx, WHITE, x, y, r * 3.4, 0.6 * a);
      ctx.beginPath();
      ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      glow(ctx, done ? YELLOW : start ? WHITE : base, start ? 2.2 : 1.5, (done || start ? 1 : 0.8) * a);
    }
    // arrow head at the far end
    const e = pts[pts.length - 1];
    const d = pts[pts.length - 2];
    const ang = Math.atan2(e.y - d.y, e.x - d.x);
    const ex = cx + e.x * R + Math.cos(ang) * R * 0.2;
    const ey = cy + e.y * R + Math.sin(ang) * R * 0.2;
    ctx.beginPath();
    ctx.moveTo(ex - Math.cos(ang - 0.6) * R * 0.14, ey - Math.sin(ang - 0.6) * R * 0.14);
    ctx.lineTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang + 0.6) * R * 0.14, ey - Math.sin(ang + 0.6) * R * 0.14);
    glow(ctx, base, 1.6, a);
  } else if (L.kind === 'notch') {
    const tr = R * 0.8;
    ctx.beginPath(); ctx.arc(cx, cy, tr, 0, TAU);
    glow(ctx, base, 1.4, 0.75 * a, false);
    const ang = L.spinnerAngle(t);
    const inside = Math.abs(wrapAngle(ang - L.notch)) <= spec.half;
    // the gap
    ctx.beginPath(); ctx.arc(cx, cy, tr, L.notch - spec.half, L.notch + spec.half);
    glow(ctx, inside ? WHITE : YELLOW, inside ? 5 : 4, a);
    for (let s = -1; s <= 1; s += 2) {
      const e = L.notch + s * spec.half;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(e) * tr * 0.84, cy + Math.sin(e) * tr * 0.84);
      ctx.lineTo(cx + Math.cos(e) * tr * 1.18, cy + Math.sin(e) * tr * 1.18);
      glow(ctx, YELLOW, 1.6, a);
    }
    // phosphor fan behind the pointer
    const dir = Math.sign(spec.speed);
    for (let k = 5; k >= 1; k--) {
      const g = ang - dir * k * 0.075;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(g) * R * 0.22, cy + Math.sin(g) * R * 0.22);
      ctx.lineTo(cx + Math.cos(g) * tr * 1.08, cy + Math.sin(g) * tr * 1.08);
      ctx.strokeStyle = jam > 0 ? '#ff2ad4' : '#20f3ff';
      ctx.globalAlpha = 0.3 * (1 - k / 6) * a; ctx.lineWidth = 2.4; ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * R * 0.22, cy + Math.sin(ang) * R * 0.22);
    ctx.lineTo(cx + Math.cos(ang) * tr * 1.1, cy + Math.sin(ang) * tr * 1.1);
    glow(ctx, inside ? YELLOW : base, 2.4, a);
    drawBlob(ctx, inside ? YELLOW : CYAN, cx + Math.cos(ang) * tr, cy + Math.sin(ang) * tr, R * 0.2, 0.9 * a);
  } else if (L.kind === 'dial') {
    const inside = Math.abs(L.dialError()) <= spec.tol;
    const col = inside ? YELLOW : base;
    const dr = R * 0.66;
    // fixed mark: a socket on the outer rail that the tooth has to meet
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.9, spec.target + spec.tol, spec.target - spec.tol + TAU);
    glow(ctx, base, 1.3, 0.6 * a, false);
    const tx = Math.cos(spec.target);
    const ty = Math.sin(spec.target);
    ctx.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      const g = spec.target + side * spec.tol;
      ctx.moveTo(cx + Math.cos(g) * R * 0.9, cy + Math.sin(g) * R * 0.9);
      ctx.lineTo(cx + Math.cos(g) * R * 1.16, cy + Math.sin(g) * R * 1.16);
    }
    ctx.moveTo(cx + Math.cos(spec.target - spec.tol) * R * 1.16, cy + Math.sin(spec.target - spec.tol) * R * 1.16);
    ctx.arc(cx, cy, R * 1.16, spec.target - spec.tol, spec.target + spec.tol);
    glow(ctx, inside ? WHITE : YELLOW, 2.4, a);
    drawBlob(ctx, YELLOW, cx + tx * R * 1.03, cy + ty * R * 1.03, R * 0.34, (0.5 + Math.sin(t * 0.012) * 0.2) * a);
    // which way to turn
    if (!inside) {
      const err = L.dialError();
      const dir = err > 0 ? -1 : 1;
      ctx.setLineDash(DASH_FINE); ctx.lineDashOffset = -dir * ta * 0.04;
      ctx.beginPath();
      if (dir > 0) ctx.arc(cx, cy, R * 0.79, L.angle + 0.3, spec.target - 0.1);
      else ctx.arc(cx, cy, R * 0.79, spec.target + 0.1, L.angle - 0.3);
      faint(ctx, YELLOW, 1.6, 0.85 * a);
      ctx.setLineDash(SOLID);
    }
    // the wheel
    ctx.beginPath(); ctx.arc(cx, cy, dr, L.angle + 0.22, L.angle - 0.22 + TAU);
    glow(ctx, col, L.grab ? 2.6 : 2, a);
    for (let k = 1; k < 6; k++) {
      const g = L.angle + (k * TAU) / 6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(g) * dr * 0.8, cy + Math.sin(g) * dr * 0.8);
      ctx.lineTo(cx + Math.cos(g) * dr, cy + Math.sin(g) * dr);
      faint(ctx, col, 1.3, 0.7 * a);
    }
    // the tooth that must meet the mark
    const ax = Math.cos(L.angle);
    const ay = Math.sin(L.angle);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(L.angle - 0.22) * dr, cy + Math.sin(L.angle - 0.22) * dr);
    ctx.lineTo(cx + ax * R * 0.88, cy + ay * R * 0.88);
    ctx.lineTo(cx + Math.cos(L.angle + 0.22) * dr, cy + Math.sin(L.angle + 0.22) * dr);
    glow(ctx, inside ? WHITE : col, 2.6, a);
    ctx.beginPath(); ctx.moveTo(cx + ax * R * 0.25, cy + ay * R * 0.25); ctx.lineTo(cx + ax * dr * 0.92, cy + ay * dr * 0.92);
    faint(ctx, col, 1.3, 0.6 * a);
    if (inside) drawBlob(ctx, WHITE, cx + ax * R * 0.95, cy + ay * R * 0.95, R * 0.5, 0.9);
  } else if (L.kind === 'switch') {
    const gap = SWITCH_GAP * R;
    const x0 = cx - (SWITCH_COUNT * gap) / 2 + gap / 2;
    const travel = R * 0.36;
    for (let i = 0; i < SWITCH_COUNT; i++) {
      const x = x0 + i * gap;
      const up = L.bits[i];
      const ky = cy + (up ? -travel : travel);
      ctx.beginPath();
      ctx.moveTo(x - gap * 0.3, cy - travel - R * 0.17); ctx.lineTo(x + gap * 0.3, cy - travel - R * 0.17);
      ctx.lineTo(x + gap * 0.3, cy + travel + R * 0.17); ctx.lineTo(x - gap * 0.3, cy + travel + R * 0.17); ctx.closePath();
      glow(ctx, up ? YELLOW : base, 1.3, (up ? 0.9 : 0.8) * a, false);
      ctx.beginPath(); ctx.moveTo(x, cy - travel); ctx.lineTo(x, cy + travel);
      faint(ctx, up ? YELLOW : base, 1, 0.4 * a);
      const kr = gap * 0.24;
      drawBlob(ctx, up ? YELLOW : base, x, ky, kr * (up ? 2.4 : 2 + Math.sin(t * 0.014 + i) * 0.3), (up ? 0.6 : 0.4) * a);
      ctx.beginPath();
      ctx.moveTo(x - kr, ky - kr * 0.6); ctx.lineTo(x + kr, ky - kr * 0.6); ctx.lineTo(x + kr, ky + kr * 0.6); ctx.lineTo(x - kr, ky + kr * 0.6); ctx.closePath();
      glow(ctx, up ? YELLOW : WHITE, 2.2, a);
      if (!up && jam === 0) {
        // chevron: push me up
        const bob = Math.sin(t * 0.012 + i) * 3;
        ctx.beginPath();
        ctx.moveTo(x - kr * 0.7, cy - travel + kr * 0.5 + bob); ctx.lineTo(x, cy - travel - kr * 0.3 + bob); ctx.lineTo(x + kr * 0.7, cy - travel + kr * 0.5 + bob);
        glow(ctx, WHITE, 1.4, 0.9 * a, false);
      }
    }
  }

  if (flash > 0) drawBlob(ctx, YELLOW, cx, cy, R * (0.6 + (1 - flash) * 0.8), flash * 0.25);
  if (jam > 0) vtext(ctx, 'JAM', cx, cy - R * 1.24, R * 0.2, MAGENTA, Math.min(1, jam * 2), 1.5);
  ctx.globalAlpha = 1;
}
