// Bot brains for Mochi Bash. Pure logic: a brain looks at the sim and calls the
// same setAim/launch/throwSeed a human's intents would.
//
// Every bot telegraphs: it "charges" for a moment before it lets go, so a human
// can read it and step aside. Personalities differ in nerve, aim and greed.

import { powerForDistance, stopDistance, MALLET_WAVE } from './sim.mjs';

export const PERSONAS = [
  { name: 'Dango', think: [0.8, 1.7], noise: 0.22, greed: 0.14, caution: 0.9, aggro: 0.75, charge: [0.3, 0.6] },
  { name: 'Anko', think: [0.6, 1.3], noise: 0.34, greed: 0.3, caution: 0.5, aggro: 0.92, charge: [0.22, 0.45] }, // hothead
  { name: 'Warabi', think: [1.0, 2.0], noise: 0.13, greed: 0.05, caution: 1.3, aggro: 0.6, charge: [0.45, 0.8] }, // patient sniper
  { name: 'Suama', think: [0.7, 1.8], noise: 0.4, greed: 0.26, caution: 0.6, aggro: 0.8, charge: [0.25, 0.65] }, // klutz
  { name: 'Yuzu', think: [0.8, 1.6], noise: 0.2, greed: 0.1, caution: 1.1, aggro: 0.7, charge: [0.3, 0.55] },
  { name: 'Ohagi', think: [0.9, 1.9], noise: 0.26, greed: 0.2, caution: 0.75, aggro: 0.85, charge: [0.35, 0.7] },
  { name: 'Mitsu', think: [0.7, 1.5], noise: 0.18, greed: 0.18, caution: 0.85, aggro: 0.72, charge: [0.28, 0.5] },
  { name: 'Botan', think: [0.9, 1.7], noise: 0.3, greed: 0.22, caution: 1.0, aggro: 0.66, charge: [0.4, 0.75] }, // slow and heavy-handed
  { name: 'Daifuku', think: [0.65, 1.4], noise: 0.24, greed: 0.12, caution: 0.8, aggro: 0.88, charge: [0.25, 0.5] },
];

export const personaFor = (index) => PERSONAS[((index % PERSONAS.length) + PERSONAS.length) % PERSONAS.length];

const between = (rand, [lo, hi]) => lo + rand() * (hi - lo);
const gauss = (rand) => (rand() + rand() + rand() - 1.5) / 1.5; // roughly -1..1, peaked at 0

/**
 * @param persona one of PERSONAS (or a tweaked copy; `autopilot` plays a dropped human gently)
 * @param rand    () => 0..1
 */
export function createBot(persona, rand) {
  const brain = { persona, nextThink: 0.4 + rand() * 0.8, plan: null, nextSeed: 0, grudge: -1, frozenUntil: 0 };

  function recover(sim, me) {
    // Aim for the middle, hard enough to cancel the slide and get there.
    const toCentre = Math.hypot(me.x, me.z);
    const a = Math.atan2(-me.z, -me.x);
    const speed = Math.hypot(me.vx, me.vz);
    const want = Math.min(toCentre, 2.2 + rand() * 1.2);
    const power = Math.min(1, powerForDistance(want) + speed * 0.035);
    return { a: a + gauss(rand) * persona.noise * 0.5, p: Math.max(0.3, power), hold: 0.05 + rand() * 0.12 };
  }

  function attack(sim, me, index) {
    let best = null;
    let bestScore = -Infinity;
    for (const other of sim.blobs) {
      if (other.i === index || !other.alive) continue;
      const dx = other.x - me.x;
      const dz = other.z - me.z;
      const d = Math.hypot(dx, dz) || 0.001;
      // How little floor the rival has behind them, seen from me.
      const behind = sim.runway(other.x, other.z, dx / d, dz / d, 6);
      let score = -d * 0.9 - behind * 0.8 + rand() * 2.5;
      if (other.stun > 0) score += 2.5;
      if (other.i === brain.grudge) score += 1.5;
      if (score > bestScore) { bestScore = score; best = other; }
    }
    if (!best) return null;
    const lead = 0.22;
    const tx = best.x + best.vx * lead;
    const tz = best.z + best.vz * lead;
    const dx = tx - me.x;
    const dz = tz - me.z;
    const d = Math.hypot(dx, dz) || 0.001;
    const greedy = rand() < persona.greed;
    // A greedy shot is an excited one: all the power, half the care.
    const a = Math.atan2(dz, dx) + gauss(rand) * persona.noise * (greedy ? 2.2 : 1);
    // If the shot misses, how far can I slide before the floor runs out?
    const room = sim.runway(me.x, me.z, Math.cos(a), Math.sin(a), 14, 1.2);
    let power = 0.4 + rand() * 0.55;
    if (!greedy) {
      const safe = powerForDistance(Math.max(0, room - persona.caution));
      // Hitting the rival stops me short, so allow a little more than the safe slide.
      power = Math.min(power, safe + (d < room ? 0.12 : 0));
      if (power < 0.2) return null; // nothing safe in that direction: reposition instead
    } else {
      power = 1;
    }
    return { a, p: power, hold: between(rand, persona.charge), greedy };
  }

  function dodge(sim, me, mallet) {
    // Leave the shadow by the route with the most floor.
    const away = Math.atan2(me.z - mallet.z, me.x - mallet.x);
    let bestA = away;
    let bestRoom = -1;
    for (const off of [0, 0.7, -0.7, 1.4, -1.4]) {
      const a = away + off;
      const room = sim.runway(me.x, me.z, Math.cos(a), Math.sin(a), 6, 1.5);
      if (room > bestRoom + 0.3) { bestRoom = room; bestA = a; }
    }
    const power = powerForDistance(Math.max(1.2, Math.min(bestRoom - 0.8, 3)));
    return { a: bestA, p: Math.max(0.15, power), hold: 0.05 + rand() * 0.1 };
  }

  function wander(sim, me) {
    // Drift towards a pickup if one is near, else towards the middle.
    let tx = (rand() - 0.5) * 2;
    let tz = (rand() - 0.5) * 2;
    for (const p of sim.pickups) if (Math.hypot(p.x - me.x, p.z - me.z) < 4.5) { tx = p.x; tz = p.z; }
    const d = Math.hypot(tx - me.x, tz - me.z);
    if (d < 0.8) return null;
    return { a: Math.atan2(tz - me.z, tx - me.x) + gauss(rand) * persona.noise * 0.5, p: Math.max(0.1, powerForDistance(d * 0.85)), hold: 0.15 + rand() * 0.2 };
  }

  function think(sim, index) {
    const me = sim.blobs[index];
    if (!me || !sim.live || sim.over) return;
    const t = sim.t;

    if (!me.alive) {
      // Out for the round: heckle with sesame seeds.
      if (t >= brain.nextSeed) {
        brain.nextSeed = t + 1.4 + rand() * 3;
        const alive = sim.blobs.filter((b) => b.alive);
        if (alive.length && me.koAt >= 0 && t - me.koAt > 1.2) {
          const target = alive[Math.floor(rand() * alive.length)];
          sim.throwSeed(index, target.x + (rand() - 0.5) * 1.6, target.z + (rand() - 0.5) * 1.6);
        }
      }
      return;
    }
    if (me.hitBy >= 0 && t - me.hitAt < 0.1) brain.grudge = me.hitBy;

    const plan = brain.plan;
    if (plan) {
      if (me.stun > 0) { brain.plan = null; sim.setAim(index, 0, 0); return; }
      const ramp = Math.min(1, (t - plan.from) / Math.max(0.05, plan.hold));
      sim.setAim(index, plan.a, plan.p * (0.3 + 0.7 * ramp));
      if (t >= plan.from + plan.hold && me.cd <= 0) {
        sim.launch(index, plan.a, plan.p);
        // Having gone all in, a bot may just watch itself sail past the edge.
        if (plan.greedy && rand() < 0.55) brain.frozenUntil = t + 1.3;
        brain.plan = null;
        brain.nextThink = t + between(rand, persona.think);
      }
      return;
    }
    if (me.stun > 0 || me.cd > 0.12) return;

    // Emergencies skip the thinking pause.
    const speed = Math.hypot(me.vx, me.vz);
    let danger = false;
    if (speed > 1) {
      const room = sim.runway(me.x, me.z, me.vx / speed, me.vz / speed, 10, 0.6);
      if (stopDistance(speed) > room - 0.25) danger = true;
    }
    if (!danger && !sim.supported(me.x, me.z, 1.1)) danger = true; // my tile is about to go
    const r = Math.hypot(me.x, me.z);
    if (!danger && r > 0.5) {
      const edge = sim.runway(me.x, me.z, me.x / r, me.z / r, 4, 1.0);
      if (edge < 0.35 * persona.caution + (sim.wind.s > 0 ? 0.6 : 0)) danger = true;
    }
    if (danger) {
      // Nerve fails sometimes: a late or missing reaction is how bots fall off.
      if (t < brain.frozenUntil) return;
      if (rand() < 0.06 + persona.greed * 0.2) { brain.frozenUntil = t + 0.3 + rand() * 0.3; return; }
      brain.plan = { ...recover(sim, me), from: t };
      return;
    }
    const m = sim.mallet;
    if (m && !m.done && m.t1 - t < 1.1 && Math.hypot(me.x - m.x, me.z - m.z) < MALLET_WAVE * 0.75 && rand() < 0.5) {
      brain.plan = { ...dodge(sim, me, m), from: t };
      return;
    }
    if (sim.wind.s > 3) {
      // In the gale: keep hopping upwind towards the middle.
      if (t < brain.nextThink - 0.2) return;
      const a = Math.atan2(-me.z - Math.sin(sim.wind.a) * 1.2, -me.x - Math.cos(sim.wind.a) * 1.2);
      brain.plan = { a: a + gauss(rand) * persona.noise, p: Math.min(1, 0.35 + sim.wind.s * 0.04), hold: 0.08, from: t };
      return;
    }
    if (t < brain.nextThink) return;

    const next = rand() < persona.aggro ? attack(sim, me, index) : null;
    const chosen = next || wander(sim, me);
    if (chosen) brain.plan = { ...chosen, from: t };
    else brain.nextThink = t + between(rand, persona.think) * 0.6;
  }

  return { think, brain };
}

