// Turns a round's outcome into the reveal: one ordered script that every phone
// plays against the shared clock. Pure: same outcome + rng -> same script.
//
// A step is { t, d, k, line, ... }: start offset and length in ms, a kind, and
// the caption the storybook shows while it plays.

import { BEATS } from './tuning.mjs';

const NUMBER = ['none', 'one', 'two', 'three', 'four', 'five'];
const pick = (rng, list) => list[Math.floor(rng() * list.length) % list.length];

function listNames(names) {
  if (names.length <= 1) return names[0] || '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const HUSH = [
  'Nobody breathed.',
  'The candles held still.',
  'Somewhere, a crumb fell.',
  'The cave went very quiet.',
  'Grumbo snored on.',
  'Not a floorboard creaked.',
];
const HUSH_BY_MOOD = [
  ['Grumbo slept like a boulder.', 'His snores shook the jam.'],
  ['Grumbo mumbled in his sleep.', 'His snoring skipped a beat.'],
  ['An ear twitched in the dark.', 'Grumbo was tossing and turning.'],
  ['One eye was open. Just a crack.', 'He was barely asleep at all.'],
];
const STILL_ASLEEP = [
  'He rolled over. Still asleep.',
  'A snore. Then another. Phew.',
  'Grumbo smacked his lips and slept on.',
  'He scratched his belly and did not wake.',
];
const STILL_ASLEEP_CLOSE = [
  'An eye flickered... and closed again.',
  'He grumbled. He did not wake. Just.',
  'His ear swivelled. Everyone froze. Nothing.',
];
const ROARS = [
  'WHO’S IN MY PANTRY?!',
  'MY TARTS! WHO TOUCHED MY TARTS?!',
  'I COUNTED THOSE!',
  'THIEVES! IN MY HOUSE!',
  'THAT’S COMING OUT OF YOUR DEPOSIT!',
];
const HUFFS = [
  'Hmph. He sank into a deeper sleep.',
  'He huffed, turned over, and slept harder than ever.',
  'Grumbling, he pulled his nightcap down and dozed off.',
];

/**
 * @param outcome  from rules.resolveRound
 * @param names    { id: display name }
 * @param rounds   total rounds in the match
 * @param rng      host randomness (captions are picked once, on the host)
 */
export function buildReveal(outcome, { names, rounds, rng }) {
  const name = (id) => names[id] || 'Somebody';
  const steps = [];
  let t = 0;
  const add = (k, d, line, extra = {}) => { steps.push({ t, d, k, line, ...extra }); t += d; };

  // Opening hush.
  let opening;
  if (outcome.final) opening = 'Dawn crept under the door. Last chance.';
  else if (outcome.round === 0) opening = 'Once upon a midnight, Grumbo slept.';
  else opening = rng() < 0.5 ? pick(rng, HUSH) : pick(rng, HUSH_BY_MOOD[outcome.moodBefore]);
  add('hush', BEATS.HUSH, opening, { mood: outcome.moodBefore });

  if (outcome.lullabies.length) {
    const who = listNames(outcome.lullabies.map(name));
    add('lullaby', BEATS.LULLABY, `${who} hummed a lullaby.`, { ids: [...outcome.lullabies] });
  }

  const homes = outcome.homes;
  if (homes.length) {
    const full = homes.filter((h) => h.banked > 0);
    let line;
    if (outcome.grabs.length === 0) line = 'Everybody tiptoed home. Not a crumb was touched.';
    else if (full.length === 0) line = `${listNames(homes.map((h) => name(h.id)))} stayed home.`;
    else if (full.length === 1) line = `${name(full[0].id)} tiptoed home with ${full[0].banked}.`;
    else line = `${listNames(full.map((h) => name(h.id)))} tiptoed home, sacks full.`;
    add('homes', BEATS.HOMES, line, { homes: homes.map((h) => ({ ...h })) });
  }

  // Hands in, smallest first.
  const grabs = outcome.grabs;
  const each = grabs.length ? Math.max(BEATS.GRAB_MIN, Math.min(BEATS.GRAB_MAX, BEATS.GRABS_TOTAL / grabs.length)) : 0;
  grabs.forEach((g, i) => {
    const last = i === grabs.length - 1;
    const same = i > 0 && grabs[i - 1].n === g.n;
    const count = NUMBER[g.n];
    let line;
    if (grabs.length === 1) line = `Only ${name(g.id)} crept in, and took ${count}.`;
    else if (i === 0) line = `${name(g.id)} took ${count}.`;
    else if (same) line = pick(rng, [`So did ${name(g.id)}.`, `${name(g.id)} took ${count} too.`]);
    else if (last) line = `Then ${name(g.id)} took ${count}.`;
    else line = pick(rng, [`${name(g.id)} took ${count}.`, `${name(g.id)} reached for ${count}.`]);
    add('grab', each + (last ? BEATS.LAST_GRAB_EXTRA : 0), line, {
      id: g.id, n: g.n, mood: g.mood, last, sack: outcome.before[g.id].sack + g.n,
    });
  });

  // The held breath, then the verdict.
  if (grabs.length) {
    const worst = grabs[grabs.length - 1].mood;
    add('hold', BEATS.HOLD, worst >= 3 || outcome.woke ? 'Grumbo stopped snoring.' : 'Everyone held very still.', { mood: outcome.woke ? 3 : worst });
  }

  const blames = outcome.blames.map((b) => ({ ...b }));
  if (outcome.woke) {
    const greedy = outcome.losers.filter((l) => l.why === 'greedy');
    let verdict;
    if (greedy.length === 0) verdict = 'He looked for the greediest paw';
    else if (greedy.length === 1) verdict = `He took all ${greedy[0].lost} from ${name(greedy[0].id)}`;
    else verdict = `He emptied the sacks of ${listNames(greedy.map((l) => name(l.id)))}`;
    add('wake', BEATS.WAKE, `${verdict}.`, {
      roar: pick(rng, ROARS),
      greediest: [...outcome.greediest],
      losers: outcome.losers.filter((l) => l.why === 'greedy').map((l) => ({ ...l })),
      spared: [...outcome.spared],
    });
    for (const b of blames) {
      const framed = outcome.losers.find((l) => l.id === b.on && l.why === 'blamed');
      let line;
      if (framed) line = `${name(b.by)} pinned it on ${name(b.on)}, who lost ${framed.lost}!`;
      else if (b.hit) line = `${name(b.by)} pinned it on ${name(b.on)} as well. Cold.`;
      else line = `${name(b.by)} blamed ${name(b.on)}, whose sack was empty.`;
      add('blame', BEATS.BLAME, line, { by: b.by, on: b.on, hit: Boolean(framed), lost: framed?.lost ?? 0, shielded: outcome.spared.includes(b.by) });
    }
  } else {
    const close = outcome.moodAfter >= 3 && grabs.length > 0;
    const line = grabs.length === 0 ? 'Grumbo slept on, none the wiser.' : pick(rng, close ? STILL_ASLEEP_CLOSE : STILL_ASLEEP);
    add('sleep', BEATS.SLEEP, line, { mood: outcome.moodAfter });
    for (const b of blames) {
      add('blame', BEATS.BLAME, `${name(b.by)} had pinned the blame on ${name(b.on)}. For nothing.`, { by: b.by, on: b.on, hit: false, lost: 0, shielded: false });
    }
  }

  if (outcome.final && outcome.escaped.length) {
    const line = outcome.escaped.length === 1
      ? `${name(outcome.escaped[0].id)} ran for it with ${outcome.escaped[0].banked}!`
      : 'The rest ran for it, sacks bouncing.';
    add('escape', BEATS.ESCAPE, line, { escaped: outcome.escaped.map((e) => ({ ...e })) });
  }

  add('settle', outcome.woke ? BEATS.HUFF : BEATS.SETTLE, outcome.woke ? pick(rng, HUFFS) : (outcome.final ? 'And that was the end of the night.' : ''), { mood: outcome.moodAfter, woke: outcome.woke });

  return {
    round: outcome.round,
    rounds,
    final: outcome.final,
    woke: outcome.woke,
    moodBefore: outcome.moodBefore,
    moodAfter: outcome.moodAfter,
    before: outcome.before,
    after: outcome.after,
    steps,
    duration: t,
  };
}

/**
 * Where a phone that is `elapsed` ms into the script should be: the index of
 * the step now playing (steps before it are done), or steps.length when over.
 */
export function stepAt(script, elapsed) {
  let i = 0;
  while (i < script.steps.length && elapsed >= script.steps[i].t + script.steps[i].d) i++;
  return i;
}

/**
 * The table as it stands once the first `index` steps have played: used by a
 * phone that reloads or arrives mid-reveal to jump straight to the right
 * picture instead of replaying from the top.
 */
export function stateAt(script, index) {
  const totals = {};
  for (const [id, t] of Object.entries(script.before)) totals[id] = { ...t };
  const state = { totals, mood: script.moodBefore, awake: false, home: [], caught: [], line: '' };
  const steps = script.steps.slice(0, Math.max(0, Math.min(index, script.steps.length)));
  for (const step of steps) {
    if (step.line) state.line = step.line;
    if (Number.isInteger(step.mood)) state.mood = step.mood;
    switch (step.k) {
      case 'homes':
        for (const h of step.homes) { totals[h.id].bank += totals[h.id].sack; totals[h.id].sack = 0; state.home.push(h.id); }
        break;
      case 'grab':
        totals[step.id].sack = step.sack;
        break;
      case 'wake':
        state.awake = true; state.mood = 3;
        for (const l of step.losers) { totals[l.id].sack = 0; state.caught.push(l.id); }
        break;
      case 'blame':
        if (step.hit) { totals[step.on].sack = 0; state.caught.push(step.on); }
        break;
      case 'escape':
        for (const e of step.escaped) { totals[e.id].bank += totals[e.id].sack; totals[e.id].sack = 0; }
        break;
      case 'settle':
        state.awake = false;
        break;
      default:
    }
  }
  if (index >= script.steps.length) { state.mood = script.moodAfter; for (const [id, t] of Object.entries(script.after)) totals[id] = { ...t }; }
  return state;
}
