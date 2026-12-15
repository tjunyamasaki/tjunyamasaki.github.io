// The challenge pool: pure rules for every micro-challenge. No DOM, no clock.
//
// Each challenge is one small object with the same interface:
//
//   title, say, ink, kind, duration          poster name, one-line instruction (text or params => text),
//                                            dominant ink, ms of play
//   setup(rng, { players })  -> params       deterministic from the seed; plain JSON
//   clean(params, raw, elapsedMs) -> result  validate one phone's report (null = not plausible, ignored)
//   judge(params, result)    -> outcome      { v (higher is better), bust, perfect, label }
//   judgeAll(params, results) -> outcomes    only where one result depends on the others (cake)
//   bot(params, skill, rng)  -> { res, at }  a human-looking result and the ms at which it is reported
//   progress(params, result) -> 0..1         optional, for the live rival strip
//
// The phone runs the challenge locally from `params`, measures against its own
// clock and reports one result. The host only checks plausibility and ranks, so
// network latency never decides a reaction game.

import { clamp } from './rng.mjs';

/** Clock disagreement (ms) tolerated when a report's timing is checked against arrival time. */
export const SLACK = 700;
/** Fastest believable tapping, taps per second. */
const MAX_TAP_RATE = 16;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const secs = (ms, digits = 1) => (ms / 1000).toFixed(digits);

export const NO_SHOW = Object.freeze({ v: -Infinity, bust: true, perfect: false, label: 'NO SHOW', none: true });
const bust = (label) => ({ v: -1e9, bust: true, perfect: false, label });

// ───────────────────────── shared geometry ─────────────────────────

/** Hat position (0..1 across the stage) at `t` ms into the Hat Drop challenge. */
export function hatX(p, t) {
  const s = (t / 1000) * p.speed;
  return 0.5 + 0.43 * (0.78 * Math.sin(p.phase + s) + 0.22 * Math.sin(p.phase * 1.7 + s * 2.3));
}

/**
 * How round is a stroke? `flat` is [x0, y0, x1, y1, ...] in any consistent
 * unit (the game uses a 0..1000 square). Returns 0..100.
 */
export function circleScore(flat) {
  if (!Array.isArray(flat)) return 0;
  const n = flat.length >> 1;
  if (n < 8) return 0;
  // Resample by arc length so a slow, dense part of the stroke does not drag the centre.
  let total = 0;
  const cum = [0];
  for (let i = 1; i < n; i++) {
    total += Math.hypot(flat[i * 2] - flat[i * 2 - 2], flat[i * 2 + 1] - flat[i * 2 - 1]);
    cum.push(total);
  }
  if (!(total > 0)) return 0;
  const M = 64;
  const xs = new Array(M);
  const ys = new Array(M);
  let seg = 1;
  for (let k = 0; k < M; k++) {
    const d = (total * k) / (M - 1);
    while (seg < n - 1 && cum[seg] < d) seg++;
    const span = cum[seg] - cum[seg - 1] || 1;
    const u = clamp((d - cum[seg - 1]) / span, 0, 1);
    xs[k] = flat[seg * 2 - 2] + (flat[seg * 2] - flat[seg * 2 - 2]) * u;
    ys[k] = flat[seg * 2 - 1] + (flat[seg * 2 + 1] - flat[seg * 2 - 1]) * u;
  }
  // Least-squares circle fit (Kasa), so an unfinished arc still finds its true centre.
  let mx = 0;
  let my = 0;
  for (let k = 0; k < M; k++) { mx += xs[k]; my += ys[k]; }
  mx /= M; my /= M;
  let suu = 0; let svv = 0; let suv = 0; let suuu = 0; let svvv = 0; let suvv = 0; let svuu = 0;
  for (let k = 0; k < M; k++) {
    const u = xs[k] - mx;
    const v = ys[k] - my;
    suu += u * u; svv += v * v; suv += u * v;
    suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (!(Math.abs(det) > 1e-6 * (suu + svv) * (suu + svv) + 1e-9)) return 0; // a straight line (or a dot)
  const bu = 0.5 * (suuu + suvv);
  const bv = 0.5 * (svvv + svuu);
  const cx = mx + (bu * svv - bv * suv) / det;
  const cy = my + (bv * suu - bu * suv) / det;
  let mean = 0;
  for (let k = 0; k < M; k++) mean += Math.hypot(xs[k] - cx, ys[k] - cy);
  mean /= M;
  if (!(mean > 0)) return 0;
  let variance = 0;
  let sweep = 0;
  let prev = Math.atan2(ys[0] - cy, xs[0] - cx);
  for (let k = 0; k < M; k++) {
    const r = Math.hypot(xs[k] - cx, ys[k] - cy);
    variance += (r - mean) * (r - mean);
    const a = Math.atan2(ys[k] - cy, xs[k] - cx);
    let da = a - prev;
    if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
    sweep += da;
    prev = a;
  }
  const rough = Math.sqrt(variance / M) / mean;
  const turn = Math.abs(sweep) / (Math.PI * 2);
  const cover = Math.min(1, turn / 0.97); // a hair's gap still counts as closed
  const over = Math.max(0, turn - 1.12);
  const size = clamp((mean - 50) / 90, 0, 1); // a tiny dot of a circle does not count
  const score = 100 * Math.max(0, 1 - rough * 3.4) * cover * cover * Math.max(0, 1 - over * 1.5) * size;
  return Math.round(clamp(score, 0, 100));
}

// ───────────────────────── the pool ─────────────────────────

const DIRS = 'URDL';

/** Replay taps on the odd-one-out boards. */
export function oddReplay(p, picks) {
  let board = 0;
  let found = 0;
  let wrong = 0;
  for (const pick of picks) {
    if (board >= p.boards.length) break;
    if (pick === p.boards[board].odd) { found++; board++; } else wrong++;
  }
  return { found, wrong };
}

export function swipeExpected(prompt) {
  return DIRS[prompt.opp ? (prompt.d + 2) % 4 : prompt.d];
}

export function swipeCorrect(p, seq) {
  let correct = 0;
  for (let i = 0; i < seq.length && i < p.prompts.length; i++) if (seq[i] === swipeExpected(p.prompts[i])) correct++;
  return correct;
}

export const CHALLENGES = {
  // Reflex: tap the instant the toast pops. A tap before the pop is a false start.
  toast: {
    title: 'TOAST!', say: 'Grab the toast the instant it pops', ink: 'yellow', kind: 'reflex', duration: 6500,
    setup(r) {
      const delay = Math.round(r.range(1600, 4700));
      const fakes = [];
      let t = r.range(500, 1300);
      while (t < delay - 650 && fakes.length < 2) { fakes.push(Math.round(t)); t += r.range(700, 1500); }
      return { delay, fakes };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw)) return null;
      if (raw.early === true) return { early: true };
      const ms = num(raw.ms);
      if (!(ms >= 0 && ms <= this.duration - p.delay + 250)) return null;
      if (elapsed < p.delay + ms - SLACK) return null; // reported before it could have happened
      if (ms < 80) return { early: true }; // nobody is that fast: an anticipation
      return { ms: Math.round(ms) };
    },
    judge(p, res) {
      if (res.early) return bust('JUMPED THE GUN');
      return { v: -res.ms, bust: false, perfect: res.ms <= 250, label: `${res.ms} MS` };
    },
    bot(p, s, r) {
      if (r.chance(0.03 + 0.22 * s.jumpy)) {
        const at = p.fakes.length ? r.pick(p.fakes) + r.range(170, 320) : r.range(500, Math.max(600, p.delay - 100));
        return { res: { early: true }, at };
      }
      const ms = Math.max(165, 440 - 200 * s.speed + r.gauss() * 38 + (r.chance(0.12) ? r.range(60, 260) : 0));
      return { res: { ms: Math.round(ms) }, at: p.delay + ms };
    },
  },

  // Nerve: every tap inflates the fish. It bursts at a hidden size.
  puff: {
    title: 'BIG PUFF', say: 'Pump up the pufferfish. Do NOT pop him', ink: 'pink', kind: 'nerve', duration: 6000,
    setup(r) {
      return { limit: r.int(13, 30), tell: Math.round(r.range(0.62, 0.8) * 100) / 100 };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw)) return null;
      const cap = (MAX_TAP_RATE * (Math.max(0, elapsed) + SLACK)) / 1000;
      if (raw.popped === true) return p.limit <= cap ? { popped: true } : null;
      const pumps = num(raw.pumps);
      if (!Number.isInteger(pumps) || pumps < 0 || pumps >= p.limit || pumps > cap) return null;
      return { pumps };
    },
    judge(p, res) {
      if (res.popped) return bust('POP!');
      if (res.pumps === 0) return bust('TOO SCARED');
      return { v: res.pumps, bust: false, perfect: res.pumps >= p.limit - 1, label: `${res.pumps} PUFFS` };
    },
    progress: (p, res) => (res.popped ? 1 : clamp(res.pumps / 32, 0, 1)),
    bot(p, s, r) {
      const rate = 5 + 4 * s.speed;
      const want = Math.round(p.limit * (0.5 + 0.42 * s.nerve + r.gauss() * 0.13));
      const pumps = clamp(want, 1, Math.floor((rate * this.duration) / 1000));
      if (pumps >= p.limit) return { res: { popped: true }, at: (p.limit / rate) * 1000 };
      return { res: { pumps }, at: this.duration };
    },
  },

  // Precision: a hat swings overhead; one tap drops it. Closest to the cat wins.
  hat: {
    title: 'HAT DROP', say: 'Drop the hat on the cat', ink: 'blue', kind: 'precision', duration: 6000,
    setup(r) {
      for (let tries = 0; tries < 40; tries++) {
        const p = { speed: Math.round(r.range(1.7, 2.6) * 100) / 100, phase: Math.round(r.range(0, 6.28) * 100) / 100, cat: 0 };
        const cat = hatX(p, r.range(1600, 4600)); // somewhere the hat really passes
        if (cat > 0.16 && cat < 0.84) return { ...p, cat: Math.round(cat * 1000) / 1000 };
      }
      return { speed: 2, phase: 0, cat: 0.5 };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw)) return null;
      const t = num(raw.t);
      if (!(t >= 0 && t <= this.duration) || elapsed < t - SLACK) return null;
      return { t: Math.round(t) };
    },
    judge(p, res) {
      const err = Math.abs(hatX(p, res.t) - p.cat);
      const cm = Math.round(err * 100);
      return { v: -err, bust: false, perfect: err < 0.025, label: err < 0.025 ? 'BULLSEYE' : `${Math.max(1, cm)} CM OFF` };
    },
    bot(p, s, r) {
      const want = p.cat + r.gauss() * (0.15 - 0.125 * s.steady);
      const from = r.range(900, 3200);
      let best = from;
      let bestErr = Infinity;
      for (let t = from; t < this.duration - 200; t += 12) {
        const err = Math.abs(hatX(p, t) - want);
        if (err < bestErr) { bestErr = err; best = t; }
        if (err < 0.012) break;
      }
      return { res: { t: Math.round(best) }, at: best };
    },
  },

  // Judgement: creatures hop past; count only the frogs, then pick the number.
  count: {
    title: 'FROG COUNT', say: 'Count the frogs. ONLY the frogs', ink: 'blue', kind: 'judgement', duration: 8200, showMs: 5200,
    setup(r) {
      const target = r.int(5, 11);
      const decoys = r.int(4, 8);
      const events = [];
      for (let i = 0; i < target + decoys; i++) {
        events.push({
          k: i < target ? 0 : 1,
          at: Math.round(r.range(150, 3700)),
          lane: r.int(0, 4),
          dir: r.chance(0.5) ? 1 : -1,
          dur: Math.round(r.range(950, 1450)),
          hops: r.int(2, 4),
        });
      }
      events.sort((a, b) => a.at - b.at);
      let base = target - r.int(0, 3);
      if (base < 1) base = 1;
      return { target, events, choices: [base, base + 1, base + 2, base + 3] };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw)) return null;
      const n = num(raw.n);
      const ms = num(raw.ms);
      if (!p.choices.includes(n) || !(ms >= 0 && ms <= this.duration - this.showMs + 250)) return null;
      if (elapsed < this.showMs + ms - SLACK) return null;
      return { n, ms: Math.round(ms) };
    },
    judge(p, res) {
      if (res.n === p.target) return { v: 10000 - res.ms, bust: false, perfect: true, label: `${res.n} IN ${secs(res.ms)}S` };
      return { v: -Math.abs(res.n - p.target) * 5000 - res.ms, bust: false, perfect: false, label: `SAID ${res.n}` };
    },
    bot(p, s, r) {
      let n = p.target;
      if (!r.chance(0.38 + 0.57 * s.focus)) {
        const others = p.choices.filter((c) => c !== p.target).sort((a, b) => Math.abs(a - p.target) - Math.abs(b - p.target));
        n = r.chance(0.75) ? others[0] : r.pick(others);
      }
      const ms = clamp(550 + (1 - s.speed) * 900 + Math.abs(r.gauss()) * 350, 300, this.duration - this.showMs - 150);
      return { res: { n, ms: Math.round(ms) }, at: this.showMs + ms };
    },
  },

  // Reflex + judgement: obey the blue signs, do the opposite of the pink ones.
  swipe: {
    title: 'BOSSY BIRD', say: 'Swipe where the sign points. PINK sign: go opposite', ink: 'pink', kind: 'reflex', duration: 8000,
    setup(r) {
      const prompts = [];
      for (let i = 0; i < 7; i++) {
        let d = r.int(0, 3);
        if (i > 0 && d === prompts[i - 1].d) d = (d + 1 + r.int(0, 2)) % 4;
        prompts.push({ d, opp: i > 0 && r.chance(0.42) });
      }
      const opps = prompts.filter((q) => q.opp).length;
      if (opps < 2) { prompts[3].opp = true; prompts[5].opp = true; }
      if (opps > 4) { prompts[2].opp = false; prompts[4].opp = false; }
      return { prompts };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw) || typeof raw.seq !== 'string' || !/^[URDL]{0,7}$/.test(raw.seq)) return null;
      const ms = num(raw.ms);
      if (!(ms >= 0 && ms <= this.duration + 250)) return null;
      if (ms < raw.seq.length * 110 || elapsed < ms - SLACK) return null;
      return { seq: raw.seq, ms: Math.round(Math.min(ms, this.duration)) };
    },
    judge(p, res) {
      const correct = swipeCorrect(p, res.seq);
      if (correct === 0) return bust('0 RIGHT');
      const total = p.prompts.length;
      return { v: correct * 100000 - res.ms, bust: false, perfect: correct === total, label: `${correct}/${total} IN ${secs(res.ms)}S` };
    },
    progress: (p, res) => clamp(res.seq.length / p.prompts.length, 0, 1),
    bot(p, s, r) {
      let t = 250;
      let seq = '';
      for (const prompt of p.prompts) {
        const think = 430 + (1 - s.speed) * 430 + Math.abs(r.gauss()) * 90 + (prompt.opp ? 220 : 0);
        if (t + think > this.duration - 50) break;
        t += think;
        const right = swipeExpected(prompt);
        const slip = r.chance((prompt.opp ? 0.34 : 0.05) * (1.35 - s.focus));
        seq += slip ? DIRS[(DIRS.indexOf(right) + 2) % 4] : right;
        if (slip) t += 450;
      }
      return { res: { seq, ms: Math.round(Math.min(t, this.duration)) }, at: Math.min(t, this.duration) };
    },
  },

  // Judgement: three boards of faces, one is different each time.
  odd: {
    title: "WHO'S ODD?", say: 'Tap the odd one out. Three times', ink: 'yellow', kind: 'judgement', duration: 8000,
    setup(r) {
      const sides = [3, 4, 4];
      const kinds = r.shuffle([0, 1, 2, 3, 4]);
      return {
        boards: sides.map((side, i) => ({ side, odd: r.int(0, side * side - 1), face: r.int(0, 3), diff: kinds[i], ink: r.int(0, 2) })),
      };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw) || !Array.isArray(raw.picks) || raw.picks.length > 14) return null;
      if (!raw.picks.every((c) => Number.isInteger(c) && c >= 0 && c < 16)) return null;
      const ms = num(raw.ms);
      if (!(ms >= 0 && ms <= this.duration + 250)) return null;
      if (ms < raw.picks.length * 110 || elapsed < ms - SLACK) return null;
      return { picks: raw.picks.slice(), ms: Math.round(Math.min(ms, this.duration)) };
    },
    judge(p, res) {
      const { found, wrong } = oddReplay(p, res.picks);
      if (found === 0) return bust('FOUND NONE');
      const total = p.boards.length;
      return { v: found * 100000 - res.ms - wrong * 500, bust: false, perfect: found === total && wrong === 0, label: `${found}/${total} IN ${secs(res.ms)}S` };
    },
    progress: (p, res) => clamp(oddReplay(p, res.picks).found / p.boards.length, 0, 1),
    bot(p, s, r) {
      let t = 200;
      const picks = [];
      for (const board of p.boards) {
        if (r.chance(0.22 * (1.1 - s.focus))) {
          t += 500 + Math.abs(r.gauss()) * 300;
          if (t > this.duration - 100) break;
          picks.push((board.odd + 1 + r.int(0, board.side * board.side - 2)) % (board.side * board.side));
          t += 600;
        }
        t += 520 + (1 - s.focus) * 1100 * (board.side / 4) + (1 - s.speed) * 380 + Math.abs(r.gauss()) * 380;
        if (t > this.duration - 50) break;
        picks.push(board.odd);
      }
      const ms = Math.min(t, this.duration);
      return { res: { picks, ms: Math.round(ms) }, at: ms };
    },
  },

  // Judgement: hold for exactly N seconds with no clock on screen.
  hold: {
    title: 'EGG TIMER', say: (p) => `Hold to boil the egg for EXACTLY ${secs(p.target)} seconds`, ink: 'yellow', kind: 'judgement', duration: 7500,
    setup(r) {
      return { target: r.pick([2000, 2500, 3000, 3500, 4000]) };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw)) return null;
      const ms = num(raw.ms);
      if (!(ms > 0 && ms <= this.duration) || elapsed < ms - SLACK) return null;
      return { ms: Math.round(ms) };
    },
    judge(p, res) {
      const diff = res.ms - p.target;
      const err = Math.abs(diff);
      if (err <= 80) return { v: -err, bust: false, perfect: true, label: 'SPOT ON' };
      return { v: -err, bust: false, perfect: false, label: `${diff > 0 ? '+' : '-'}${secs(err, 2)}S` };
    },
    bot(p, s, r) {
      const start = r.range(350, 950);
      const ms = clamp(p.target + r.gauss() * (480 - 400 * s.steady) - 130 * s.jumpy, 300, this.duration - start - 100);
      return { res: { ms: Math.round(ms) }, at: start + ms };
    },
  },

  // Speed: tap as fast as you can.
  mash: {
    title: 'FEED GORB', say: 'MASH! Stuff snacks into the monster', ink: 'pink', kind: 'reflex', duration: 5000,
    setup(r) {
      return { snack: r.int(0, 2) };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw)) return null;
      const taps = num(raw.taps);
      const cap = (MAX_TAP_RATE * (Math.min(this.duration, Math.max(0, elapsed)) + SLACK)) / 1000;
      if (!Number.isInteger(taps) || taps < 0 || taps > cap) return null;
      return { taps };
    },
    judge(p, res) {
      if (res.taps === 0) return bust('NO SNACKS');
      return { v: res.taps, bust: false, perfect: false, label: `${res.taps} SNACKS` };
    },
    progress: (p, res) => clamp(res.taps / 60, 0, 1),
    bot(p, s, r) {
      const rate = clamp(5.2 + 4.3 * s.speed + r.gauss() * 0.5, 2, 12);
      return { res: { taps: Math.round((rate * this.duration) / 1000) }, at: this.duration };
    },
  },

  // Precision: one stroke, as round as you can.
  circle: {
    title: 'LASSO', say: 'Draw a PERFECT circle round the bug', ink: 'blue', kind: 'precision', duration: 6500,
    setup(r) {
      return { bug: r.int(0, 2) };
    },
    clean(p, raw, elapsed) {
      if (!isObj(raw) || !Array.isArray(raw.pts) || raw.pts.length < 4 || raw.pts.length > 128 || raw.pts.length % 2) return null;
      if (!raw.pts.every((c) => Number.isInteger(c) && c >= 0 && c <= 1000)) return null;
      if (elapsed < 150) return null;
      return { pts: raw.pts.slice() };
    },
    judge(p, res) {
      const score = circleScore(res.pts);
      if (score < 5) return bust('SCRIBBLE');
      return { v: score, bust: false, perfect: score >= 90, label: `${score}% ROUND` };
    },
    bot(p, s, r) {
      const wobble = 0.02 + 0.1 * (1 - s.steady) + Math.abs(r.gauss()) * 0.015;
      const sweep = Math.PI * 2 * (0.98 + r.gauss() * 0.045 * (1.4 - s.steady));
      const radius = r.range(230, 330);
      const cx = 500 + r.range(-50, 50);
      const cy = 500 + r.range(-50, 50);
      const start = r.range(0, Math.PI * 2);
      const dir = r.chance(0.5) ? 1 : -1;
      const ph2 = r.range(0, 6.28);
      const ph3 = r.range(0, 6.28);
      const squash = 1 + r.gauss() * wobble * 0.7;
      const pts = [];
      for (let i = 0; i < 40; i++) {
        const th = start + (dir * sweep * i) / 39;
        const rad = radius * (1 + wobble * (0.7 * Math.sin(2 * th + ph2) + 0.45 * Math.sin(3 * th + ph3)) + r.gauss() * wobble * 0.1);
        pts.push(Math.round(clamp(cx + rad * Math.cos(th) * squash, 0, 1000)), Math.round(clamp(cy + (rad * Math.sin(th)) / squash, 0, 1000)));
      }
      return { res: { pts }, at: clamp(1500 + (1 - s.speed) * 1500 + r.gauss() * 300, 900, this.duration - 300) };
    },
  },

  // Nerve + mind games: the biggest slice that nobody else picked wins. Clash and you both get nothing.
  greedy: {
    title: 'CAKE GREED', say: 'Grab the BIGGEST slice nobody else grabs', ink: 'pink', kind: 'nerve', duration: 5500,
    setup(r, { players = 4 } = {}) {
      return { slices: clamp(players, 3, 5), flavour: r.int(0, 2) };
    },
    clean(p, raw) {
      if (!isObj(raw)) return null;
      const pick = num(raw.pick);
      if (!Number.isInteger(pick) || pick < 1 || pick > p.slices) return null;
      return { pick };
    },
    judge(p, res) {
      return { v: res.pick, bust: false, perfect: res.pick === p.slices, label: `SLICE ${res.pick}` };
    },
    judgeAll(p, results) {
      const counts = new Map();
      for (const res of results.values()) if (res) counts.set(res.pick, (counts.get(res.pick) || 0) + 1);
      const out = new Map();
      for (const [id, res] of results) {
        if (!res) out.set(id, NO_SHOW);
        else if (counts.get(res.pick) > 1) out.set(id, bust(`BONK! (${res.pick})`));
        else out.set(id, this.judge(p, res));
      }
      return out;
    },
    bot(p, s, r) {
      const mu = p.slices - (1 - s.nerve) * 2.2;
      const weights = [];
      let total = 0;
      for (let k = 1; k <= p.slices; k++) { const w = Math.exp(-((k - mu) ** 2) / 1.6) + 0.06; weights.push(w); total += w; }
      let roll = r.f() * total;
      let pick = 1;
      for (let k = 0; k < weights.length; k++) { roll -= weights[k]; if (roll <= 0) { pick = k + 1; break; } pick = k + 1; }
      return { res: { pick }, at: r.range(900, 3600) };
    },
  },
};

for (const [id, challenge] of Object.entries(CHALLENGES)) {
  challenge.id = id;
  if (!challenge.judgeAll) {
    challenge.judgeAll = function judgeAll(p, results) {
      const out = new Map();
      for (const [pid, res] of results) out.set(pid, res ? this.judge(p, res) : NO_SHOW);
      return out;
    };
  }
}

export const CHALLENGE_IDS = Object.keys(CHALLENGES);

// ───────────────────────── ranking and points ─────────────────────────

/** Points for finishing 1st, 2nd, ... in one challenge. */
export const RANK_POINTS = [10, 7, 5, 4, 3, 2, 1, 1];
export const PERFECT_BONUS = 2;
export const FINAL_MULTIPLIER = 2;

/**
 * Rank one challenge. `results` is a Map of player id -> cleaned result (or
 * null for a player who never reported). Returns rows, best first:
 * { id, rank, pts, label, bust, perfect, none, res }. Equal values share a
 * rank; busts and no-shows share last place and score nothing.
 */
export function rankRound(id, params, results, { final = false } = {}) {
  const challenge = CHALLENGES[id];
  const outcomes = challenge.judgeAll(params, results);
  const rows = [...results.keys()].map((pid, seat) => ({ pid, seat, o: outcomes.get(pid) || NO_SHOW }));
  rows.sort((a, b) => (a.o.bust - b.o.bust) || (a.o.bust ? (Boolean(a.o.none) - Boolean(b.o.none)) : b.o.v - a.o.v) || a.seat - b.seat);
  const valid = rows.filter((row) => !row.o.bust).length;
  let rank = 0;
  return rows.map((row, i) => {
    if (row.o.bust) rank = valid + 1;
    else if (i === 0 || rows[i - 1].o.v !== row.o.v) rank = i + 1;
    const base = row.o.bust ? 0 : (RANK_POINTS[rank - 1] ?? 1) + (row.o.perfect ? PERFECT_BONUS : 0);
    return {
      id: row.pid,
      rank,
      pts: base * (final ? FINAL_MULTIPLIER : 1),
      label: row.o.label,
      bust: row.o.bust,
      perfect: Boolean(row.o.perfect),
      none: Boolean(row.o.none),
      res: results.get(row.pid) ?? null,
    };
  });
}
