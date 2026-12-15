// Headless simulator: plays whole matches with bots (or fixed reference
// strategies) and reports the numbers the tuning is judged by. Used by
// tests/sim.test.mjs and handy from the command line:
//
//   node party/grumbo/sim.mjs [games] [players]

import { TEMPERAMENTS } from './tuning.mjs';
import { createMatch, resolveRound, publicView, isOver, winners, makeRng } from './rules.mjs';
import { createBotMemory, botChoose, botObserve } from './bots.mjs';

/** Fixed strategies used only to check that nothing simple-minded dominates. */
export const REFERENCE = {
  // Always grab the most, never go home.
  grabBig: () => ({ grab: 5, trick: null, target: null }),
  // Take two, go straight home, repeat.
  bankEarly: ({ me, view }) => (view.players[me].sack > 0 ? { grab: 0, trick: null, target: null } : { grab: 2, trick: null, target: null }),
  // Always the smallest hand: never the greediest unless everybody is.
  nibble: () => ({ grab: 1, trick: null, target: null }),
  // A steady three and never a trip home: hides behind anyone greedier.
  steady: () => ({ grab: 3, trick: null, target: null }),
};

/**
 * Play one match. `policies` is one entry per seat: a temperament name or a
 * REFERENCE key. Returns per-seat banks and a few facts about the match.
 */
export function playMatch({ policies, rounds = 8, sleeper = 'normal', seed = 1 }) {
  const rng = makeRng(seed);
  const ids = policies.map((_, i) => `p${i}`);
  const match = createMatch({ ids, rounds, sleeper, rng });
  const memories = policies.map((p) => (TEMPERAMENTS.includes(p) ? createBotMemory(p) : null));
  let leaderBeforeLastTwo = null;
  let closeBeforeLastTwo = false;
  let lostTreats = 0;
  const moodRounds = [0, 0, 0, 0];
  const moodWakes = [0, 0, 0, 0];
  while (!isOver(match)) {
    if (match.round === match.rounds - 2) {
      const totals = ids.map((id) => match.players[id].bank + match.players[id].sack).sort((a, b) => b - a);
      const best = Math.max(...ids.map((id) => match.players[id].bank + match.players[id].sack));
      const lead = ids.filter((id) => match.players[id].bank + match.players[id].sack === best);
      leaderBeforeLastTwo = lead.length === 1 ? lead[0] : null;
      closeBeforeLastTwo = totals[0] - totals[1] <= 5; // one good hand apart
    }
    const view = publicView(match);
    const choices = {};
    ids.forEach((id, i) => {
      choices[id] = memories[i]
        ? botChoose({ me: id, view, memory: memories[i], rng })
        : REFERENCE[policies[i]]({ me: id, view, rng });
    });
    const outcome = resolveRound(match, choices, rng);
    for (const l of outcome.losers) lostTreats += l.lost;
    moodRounds[outcome.moodBefore] += 1;
    if (outcome.woke) moodWakes[outcome.moodBefore] += 1;
    ids.forEach((id, i) => { if (memories[i]) botObserve(memories[i], id, outcome); });
  }
  const won = winners(match);
  return {
    banks: ids.map((id) => match.players[id].bank),
    winners: won.map((id) => ids.indexOf(id)),
    wakes: match.wakes,
    lostTreats,
    moodRounds,
    moodWakes,
    leaderHeld: leaderBeforeLastTwo !== null && won.length === 1 && won[0] === leaderBeforeLastTwo,
    hadLeader: leaderBeforeLastTwo !== null,
    closeBeforeLastTwo,
  };
}

/** Seats filled with a rotating mix of temperaments. */
export function mixedTable(players, offset = 0) {
  return Array.from({ length: players }, (_, i) => TEMPERAMENTS[(i + offset) % TEMPERAMENTS.length]);
}

/**
 * Play many matches and summarise. `table(gameIndex)` returns the policies for
 * that game so seats can be rotated.
 */
export function simulate({ games = 2000, table, rounds = 8, sleeper = 'normal', seed = 1 }) {
  const wakeHist = {};
  const winsByPolicy = {};
  const seatsByPolicy = {};
  const bankByPolicy = {};
  const moodRounds = [0, 0, 0, 0];
  const moodWakes = [0, 0, 0, 0];
  let wakes = 0; let held = 0; let hadLeader = 0; let close = 0; let winBank = 0; let lost = 0; let shared = 0;
  for (let g = 0; g < games; g++) {
    const policies = table(g);
    const result = playMatch({ policies, rounds, sleeper, seed: seed * 100003 + g });
    wakes += result.wakes;
    wakeHist[result.wakes] = (wakeHist[result.wakes] || 0) + 1;
    if (result.hadLeader) hadLeader++;
    if (result.leaderHeld) held++;
    if (result.closeBeforeLastTwo) close++;
    if (result.winners.length > 1) shared++;
    lost += result.lostTreats;
    for (let m = 0; m < 4; m++) { moodRounds[m] += result.moodRounds[m]; moodWakes[m] += result.moodWakes[m]; }
    winBank += Math.max(...result.banks);
    policies.forEach((p, i) => {
      seatsByPolicy[p] = (seatsByPolicy[p] || 0) + 1;
      bankByPolicy[p] = (bankByPolicy[p] || 0) + result.banks[i];
      if (result.winners.includes(i)) winsByPolicy[p] = (winsByPolicy[p] || 0) + 1 / result.winners.length;
    });
  }
  const within = (lo, hi) => Object.entries(wakeHist).reduce((sum, [k, v]) => sum + (k >= lo && k <= hi ? v : 0), 0) / games;
  const perPolicy = {};
  for (const p of Object.keys(seatsByPolicy)) {
    perPolicy[p] = {
      winRate: (winsByPolicy[p] || 0) / seatsByPolicy[p], // per seat: 1 / players is an even share
      meanBank: bankByPolicy[p] / seatsByPolicy[p],
    };
  }
  return {
    games,
    meanWakes: wakes / games,
    wakes2to4: within(2, 4),
    wakes1to5: within(1, 5),
    wakeHist,
    leaderHeldRate: hadLeader ? held / hadLeader : 0, // how often the leader with two rounds left goes on to win alone
    closeRate: close / games, // top two within one good hand with two rounds left
    meanWinningBank: winBank / games,
    meanLostPerGame: lost / games,
    sharedWinRate: shared / games,
    wakeChanceByMood: moodRounds.map((n, m) => (n ? moodWakes[m] / n : 0)), // how honest his body language is
    moodShare: moodRounds.map((n) => n / (games * rounds)),
    perPolicy,
  };
}

// Command line report.
const invoked = typeof process !== 'undefined' && process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (invoked) {
  const games = Number(process.argv[2]) || 4000;
  const only = Number(process.argv[3]) || 0;
  const fmt = (n) => n.toFixed(2);
  for (const players of only ? [only] : [2, 3, 4, 5, 6, 8]) {
    const r = simulate({ games, table: (g) => mixedTable(players, g) });
    console.log(`\n${players} players, ${games} games of bots`);
    console.log(`  wakes mean ${fmt(r.meanWakes)}  in 2..4 ${fmt(r.wakes2to4)}  hist ${JSON.stringify(r.wakeHist)}`);
    console.log(`  leader with 2 rounds left wins ${fmt(r.leaderHeldRate)}  close ${fmt(r.closeRate)}  winning bank ${fmt(r.meanWinningBank)}  lost/game ${fmt(r.meanLostPerGame)}  shared ${fmt(r.sharedWinRate)}`);
    console.log(`  wake chance by mood ${r.wakeChanceByMood.map(fmt).join(' ')}  time in mood ${r.moodShare.map(fmt).join(' ')}`);
    console.log('  ' + Object.entries(r.perPolicy).map(([p, v]) => `${p} win ${fmt(v.winRate)} bank ${fmt(v.meanBank)}`).join(' | '));
    for (const ref of Object.keys(REFERENCE)) {
      const t = simulate({ games, table: (g) => { const seats = mixedTable(players, g); seats[g % players] = ref; return seats; }, seed: 7 });
      console.log(`  vs ${ref.padEnd(9)} win ${fmt(t.perPolicy[ref].winRate)} (even ${fmt(1 / players)}) bank ${fmt(t.perPolicy[ref].meanBank)}  wakes ${fmt(t.meanWakes)}`);
    }
  }
}
