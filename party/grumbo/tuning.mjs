// Every number that shapes how "Don't Wake Grumbo" plays lives here. The
// values were tuned with the headless simulator (sim.mjs, tests/sim.test.mjs),
// not by feel: change one, run the tests, read the report.

export const TUNING = Object.freeze({
  // ── table ────────────────────────────────────────────────────────────────
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 8,
  MAX_GRAB: 5,
  ROUNDS_DEFAULT: 8,
  ROUNDS_OPTIONS: Object.freeze([6, 8, 10]),

  // ── the wake model ───────────────────────────────────────────────────────
  // Grumbo has a hidden sleep depth. Every grab makes noise; a round's total
  // noise wears the depth down, and the round that takes it to zero wakes him.
  // Greed is louder than it is rewarding: five treats cost 6.2, not 5.
  NOISE: Object.freeze([0, 1, 2, 3.2, 4.6, 6.2]),
  NOISE_JITTER: 0.35, // each grab is this much louder or quieter, at random
  // Starting depth = (BASE + PER_PLAYER * players) * sleeper, then jittered so
  // nobody can count their way to the answer.
  DEPTH_BASE: 2.0,
  DEPTH_PER_PLAYER: 5.4,
  DEPTH_JITTER: 0.18,
  RESETTLE: 1.12, // after a wake he settles this much deeper than he started
  SETTLE_PER_PLAYER: 0.1, // every quiet round he sinks back a little
  DAWN_NOISE: 1.35, // final round: everything is louder at dawn
  LULLABY_PER_PLAYER: 1.6, // noise a lullaby soaks up this round
  LULLABY_BASE: 2.5,
  SLEEPER: Object.freeze({ light: 0.78, normal: 1, heavy: 1.3 }),

  // His mood is the only thing players ever see of the depth: the depth per
  // player at the table, cut into four bands.
  MOOD_AT: Object.freeze([5.2, 3.2, 1.3]), // above -> 0 deep, 1 dozing, 2 restless, else 3 one eye open

  // ── pacing (milliseconds on the shared clock) ────────────────────────────
  INTRO_MS: 3600,
  CHOOSE_MS: 12000,
  CHOOSE_FINAL_MS: 14000,
  ALL_LOCKED_MS: 650, // beat between the last lock-in and the reveal
  TALLY_MS: 3400, // scoreboard page between rounds
  BOT_LOCK_MIN_MS: 900,
  BOT_LOCK_MAX_MS: 5200,
  BOT_HURRY_MS: 450, // once every human is in, bots stop dawdling
});

export const TRICKS = Object.freeze(['lullaby', 'blame']);
export const TEMPERAMENTS = Object.freeze(['cautious', 'greedy', 'vengeful', 'copycat']);

// ── the reveal: how long each beat of the round's little play lasts (ms) ────
export const BEATS = Object.freeze({
  LEAD_IN: 350, // gap between "everyone is in" and the curtain, so every phone starts together
  HUSH: 650,
  LULLABY: 1000,
  HOMES: 800,
  GRABS_TOTAL: 3800, // shared out between the grabbers...
  GRAB_MIN: 430, // ...but never faster
  GRAB_MAX: 820, // or slower than this each
  LAST_GRAB_EXTRA: 320, // the greediest hand lingers
  HOLD: 800,
  SLEEP: 1150,
  WAKE: 2700, // the pop-up, the roar, the greediest sacks snatched
  BLAME: 950,
  HUFF: 1400, // he folds himself back down, grumbling
  ESCAPE: 1300,
  SETTLE: 700,
  RESULTS_PAUSE: 900,
});
