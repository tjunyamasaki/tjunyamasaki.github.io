// Bot thieves. Each has a temperament that shows at the table:
//
//   cautious  small hands, goes home early, hums when he stirs
//   greedy    big hands, banks late, will happily frame the leader
//   vengeful  keeps a list. Whoever cost it a sack gets the blame pinned back
//   copycat   does whatever the current leader did last round
//
// Bots see exactly what a player sees (publicView + past reveals), nothing more.

import { TUNING, TEMPERAMENTS } from './tuning.mjs';

const STYLE = {
  //            grab by mood 0..3     bank when sack reaches (by mood)
  cautious: { grab: [4, 2, 2, 1], bankAt: [10, 8, 5, 3], wobble: 0.25, hides: [0, 1, 1, 1] },
  greedy: { grab: [5, 5, 4, 3], bankAt: [16, 14, 11, 8], wobble: 0.3, hides: [0, 0, 0, 0] },
  vengeful: { grab: [4, 3, 3, 2], bankAt: [11, 9, 6, 4], wobble: 0.35, hides: [0, 0, 0, 1] },
  copycat: { grab: [4, 3, 2, 1], bankAt: [9, 7, 5, 3], wobble: 0.2, hides: [0, 0, 0, 0] },
};

const clampGrab = (n) => Math.max(1, Math.min(TUNING.MAX_GRAB, Math.round(n)));

export function createBotMemory(temperament) {
  return {
    temperament: TEMPERAMENTS.includes(temperament) ? temperament : 'cautious',
    grudge: {}, // id -> how much this bot wants to get them back
    lastGrab: {}, // id -> what they did last round (0 = went home)
    sangLastRound: false,
    blamedLastRound: null, // who somebody pinned last round
  };
}

/** Let a bot watch a round's outcome so it can hold grudges and copy people. */
export function botObserve(memory, me, outcome) {
  memory.lastGrab = {};
  for (const h of outcome.homes) memory.lastGrab[h.id] = 0;
  for (const g of outcome.grabs) memory.lastGrab[g.id] = g.n;
  memory.sangLastRound = outcome.lullabies.length > 0;
  memory.blamedLastRound = outcome.blames.length ? outcome.blames[0].on : null;
  for (const b of outcome.blames) {
    if (b.on === me) memory.grudge[b.by] = (memory.grudge[b.by] || 0) + (b.hit ? 5 : 3);
  }
  const lostMine = outcome.losers.find((l) => l.id === me);
  if (lostMine && lostMine.lost > 0) {
    // Blame whoever made the most noise and walked away with it.
    const loudest = [...outcome.grabs].reverse().find((g) => g.id !== me && !outcome.losers.some((l) => l.id === g.id));
    if (loudest) memory.grudge[loudest.id] = (memory.grudge[loudest.id] || 0) + 2;
  }
}

function leaderOf(view, except) {
  let best = null;
  for (const id of view.ids) {
    if (id === except) continue;
    const p = view.players[id];
    const total = p.bank + p.sack * 0.6;
    if (!best || total > best.total) best = { id, total };
  }
  return best?.id ?? null;
}

function fattestSack(view, except) {
  let best = null;
  for (const id of view.ids) {
    if (id === except) continue;
    if (!best || view.players[id].sack > view.players[best].sack) best = id;
  }
  return best;
}

function grudgeTarget(memory, view, me) {
  let best = null;
  for (const [id, weight] of Object.entries(memory.grudge)) {
    if (id === me || !view.players[id] || weight <= 0) continue;
    if (!best || weight > memory.grudge[best]) best = id;
  }
  return best;
}

/**
 * One bot decision. `view` is rules.publicView(match). Returns a raw choice
 * that still goes through cleanChoice like anybody else's.
 */
export function botChoose({ me, view, memory, rng }) {
  const style = STYLE[memory.temperament];
  const self = view.players[me];
  const mood = view.mood;
  const left = view.rounds - view.round - 1; // rounds after this one
  const leader = leaderOf(view, me);
  const leaderTotal = leader ? view.players[leader].bank + view.players[leader].sack : 0;
  const myTotal = self.bank + self.sack;
  const temper = memory.temperament;

  let grab = style.grab[mood];
  if (temper === 'copycat') {
    const copied = leader != null ? memory.lastGrab[leader] : undefined;
    if (copied !== undefined) grab = copied; // 0 means the leader went home: so do we, if there is anything to bank
  }
  if (rng() < style.wobble) grab += rng() < 0.5 ? -1 : 1;
  // Only the greediest hand gets caught, so a careful thief keeps one treat
  // under whatever the loudest neighbour took last round.
  const others = view.ids.filter((id) => id !== me).map((id) => memory.lastGrab[id]).filter((n) => n !== undefined);
  const cover = others.length ? Math.max(...others) : 3;
  if (style.hides[mood] && cover >= 2) grab = Math.min(grab, cover - 1);
  // Running out of rounds and well behind: even a careful thief reaches further.
  const trailing = leader != null ? leaderTotal - myTotal : 0;
  if (left <= 3 && trailing >= 5 && temper !== 'greedy') grab += trailing >= 9 ? 2 : 1;
  const exposed = grab >= cover;
  let trick = null;
  let target = null;

  // A sack is worth walking home when it is big and we would be the one caught,
  // or when it is big enough to get the blame pinned on it.
  const wantsHome = () => self.sack > 0
    && (grab <= 0 || self.sack >= style.bankAt[mood] + (exposed ? 0 : 3));

  if (view.final) {
    // Dawn. Nothing to lose with an empty sack; plenty to lose with a full one.
    const behind = leaderTotal - myTotal;
    if (self.sack === 0) {
      grab = temper === 'cautious' ? 3 : temper === 'greedy' ? 5 : 4;
    } else if (behind > 0) {
      grab = clampGrab(behind + 1); // only a grab can still win it
    } else if (temper === 'greedy') {
      grab = 3;
    } else if (temper === 'vengeful' && self.blame) {
      grab = 3;
    } else {
      return { grab: 0, trick: null, target: null };
    }
    if (self.blame && self.sack + grab >= 4 && (temper !== 'cautious' || behind > 0)) {
      trick = 'blame';
      target = grudgeTarget(memory, view, me) ?? fattestSack(view, me) ?? leader;
      if (temper === 'greedy' || behind > 2) grab = Math.max(grab, 4);
    } else if (self.lullaby && self.sack > 0) {
      trick = 'lullaby';
    }
    return { grab: clampGrab(grab), trick, target };
  }

  if (wantsHome()) return { grab: 0, trick: null, target: null };
  // Bank ahead of the dawn scramble if the sack is worth protecting.
  if (left === 1 && self.sack >= Math.max(3, style.bankAt[mood] - 3) && temper !== 'greedy') {
    return { grab: 0, trick: null, target: null };
  }
  grab = clampGrab(grab);

  // Tricks.
  if (temper === 'vengeful' && self.blame) {
    const enemy = grudgeTarget(memory, view, me);
    if (enemy && view.players[enemy].sack >= 3 && mood >= 2) {
      trick = 'blame'; target = enemy; grab = clampGrab(grab + 2); // safe behind the frame: be loud on purpose
    }
  }
  if (!trick && temper === 'greedy' && self.blame && mood >= 3 && self.sack >= 5) {
    trick = 'blame'; target = fattestSack(view, me) ?? leader; grab = 4;
  }
  if (!trick && temper === 'copycat' && self.blame && memory.blamedLastRound && mood >= 2
    && memory.blamedLastRound !== me && view.players[memory.blamedLastRound]?.sack >= 3) {
    trick = 'blame'; target = memory.blamedLastRound;
  }
  if (!trick && self.lullaby) {
    if (temper === 'cautious' && mood >= 2 && self.sack >= 2) trick = 'lullaby';
    else if (temper === 'greedy' && mood >= 2 && self.sack >= 3) { trick = 'lullaby'; grab = 5; }
    else if (temper === 'vengeful' && mood >= 3 && self.sack >= 4) trick = 'lullaby';
    else if (temper === 'copycat' && memory.sangLastRound && mood >= 2) trick = 'lullaby';
  }
  if (trick === 'blame' && !target) trick = null;
  return { grab, trick, target };
}

/** Deal temperaments so a table of bots is a mix, starting somewhere random. */
export function dealTemperaments(count, rng) {
  const start = Math.floor(rng() * TEMPERAMENTS.length);
  return Array.from({ length: count }, (_, i) => TEMPERAMENTS[(start + i) % TEMPERAMENTS.length]);
}
