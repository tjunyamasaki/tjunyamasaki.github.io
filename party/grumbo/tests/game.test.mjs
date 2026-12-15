import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNING } from '../tuning.mjs';
import { makeRng } from '../rules.mjs';
import { stepAt } from '../script.mjs';
import { createHost, assignLooks, THIEF_COUNT } from '../game.mjs';

/** A fake room: roster, a manual clock, and a record of everything sent. */
function table({ humans = ['h', 'g1'], bots = [], seed = 1, solo = false } = {}) {
  let t = 1_000_000;
  let queue = [];
  const roster = [
    ...humans.map((id, i) => ({ id, name: `Human${i}`, avatar: { thief: i }, host: id === 'h', bot: false, connected: true })),
    ...bots.map((id, i) => ({ id, name: `Bot${i}`, avatar: { thief: 0 }, host: false, bot: true, connected: true })),
  ];
  const sent = []; // { to: 'all' | id, msg }
  const locks = [];
  const host = createHost({
    players: () => roster.map((p) => ({ ...p })),
    broadcast: (msg) => sent.push({ to: 'all', msg: JSON.parse(JSON.stringify(msg)) }),
    sendTo: (id, msg) => sent.push({ to: id, msg: JSON.parse(JSON.stringify(msg)) }),
    now: () => t,
    schedule: (fn, ms) => { const entry = { at: t + ms, fn, dead: false }; queue.push(entry); return () => { entry.dead = true; }; },
    rng: makeRng(seed),
    lock: (flag) => locks.push(flag),
    solo,
  });
  const advance = (ms) => {
    const end = t + ms;
    for (;;) {
      queue = queue.filter((e) => !e.dead);
      const next = queue.filter((e) => e.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      t = next.at; next.dead = true; next.fn();
    }
    t = end;
  };
  const last = () => [...sent].reverse().find((s) => s.to === 'all')?.msg;
  const advanceTo = (phase, limit = 60000) => { let spent = 0; while (host.phase !== phase && spent < limit) { advance(50); spent += 50; } assert.equal(host.phase, phase); };
  return { host, roster, sent, locks, advance, advanceTo, last, now: () => t, pending: () => queue.filter((e) => !e.dead).length };
}

const begin = (tb) => { tb.host.intent({ type: 'start' }, 'h'); tb.advanceTo('choose'); };

test('looks: everyone gets a distinct thief, keeping their pick when free', () => {
  const looks = assignLooks([{ id: 'a', avatar: { thief: 3 } }, { id: 'b', avatar: { thief: 3 } }, { id: 'c', avatar: null }, { id: 'd', avatar: { thief: 99 } }, { id: 'e', avatar: { thief: -1 } }]);
  assert.equal(looks.a, 3);
  assert.equal(looks.b, 4);
  assert.equal(looks.c, 0);
  assert.equal(new Set(Object.values(looks)).size, 5);
  for (const v of Object.values(looks)) assert.ok(v >= 0 && v < THIEF_COUNT);
  const full = assignLooks(Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, avatar: { thief: 2 } })));
  assert.equal(new Set(Object.values(full)).size, 8);
});

test('only the host can change settings or start, and only from the lobby', () => {
  const tb = table();
  tb.host.intent({ type: 'settings', rounds: 6 }, 'g1');
  assert.equal(tb.host.settings.rounds, 8);
  tb.host.intent({ type: 'settings', rounds: 6, sleeper: 'heavy' }, 'h');
  assert.deepEqual(tb.host.settings, { rounds: 6, sleeper: 'heavy' });
  tb.host.intent({ type: 'settings', rounds: 3, sleeper: 'x' }, 'h');
  assert.deepEqual(tb.host.settings, { rounds: 8, sleeper: 'normal' }, 'junk falls back to defaults');
  tb.host.intent({ type: 'start' }, 'g1');
  assert.equal(tb.host.phase, 'lobby');
  tb.host.intent({ type: 'start' }, 'nobody');
  tb.host.intent({ type: 'start', from: 'h' }, 'g1'); // a forged identity in the body is ignored
  assert.equal(tb.host.phase, 'lobby');
  tb.host.intent({ type: 'start' }, 'h');
  assert.equal(tb.host.phase, 'intro');
  assert.deepEqual(tb.locks, [true], 'room locked while the match runs');
  tb.host.intent({ type: 'settings', rounds: 10 }, 'h');
  assert.equal(tb.host.settings.rounds, 8, 'no changing the rules mid-match');
});

test('a match needs two thieves', () => {
  const tb = table({ humans: ['h'] });
  tb.host.intent({ type: 'start' }, 'h');
  assert.equal(tb.host.phase, 'lobby');
});

test('garbage intents are ignored without a fuss', () => {
  const tb = table();
  for (const junk of [null, undefined, 7, 'start', [], {}, { type: 5 }, { type: 'nope' }, { type: 'choose', grab: 2 }]) {
    tb.host.intent(junk, 'h');
    tb.host.intent(junk, 'g1');
  }
  assert.equal(tb.host.phase, 'lobby');
  assert.equal(tb.sent.length, 0);
});

test('intro leads into the first choice with a deadline on the shared clock', () => {
  const tb = table();
  tb.host.intent({ type: 'start' }, 'h');
  assert.equal(tb.last().phase, 'intro');
  assert.equal(tb.last().introUntil, tb.now() + TUNING.INTRO_MS);
  tb.advance(TUNING.INTRO_MS);
  const snap = tb.last();
  assert.equal(snap.phase, 'choose');
  assert.equal(snap.deadline, tb.now() + TUNING.CHOOSE_MS);
  assert.deepEqual(snap.locked, []);
  assert.deepEqual(snap.seats.map((s) => [s.id, s.look]), [['h', 0], ['g1', 1]]);
});

test('choices are secret: only lock-in flags are broadcast, the choice goes back to its owner alone', () => {
  const tb = table({ humans: ['h', 'g1', 'g2'] });
  begin(tb);
  const before = tb.sent.length;
  tb.host.intent({ type: 'choose', grab: 4, trick: 'blame', target: 'h' }, 'g1');
  const fresh = tb.sent.slice(before);
  const publics = fresh.filter((s) => s.to === 'all');
  const privates = fresh.filter((s) => s.to !== 'all');
  assert.equal(publics.length, 1);
  assert.deepEqual(publics[0].msg.locked, ['g1']);
  const text = JSON.stringify(publics[0].msg);
  assert.equal(text.includes('"grab"'), false);
  assert.equal(text.includes('target'), false);
  assert.equal(text.includes('depth'), false);
  assert.deepEqual(privates, [{ to: 'g1', msg: { t: 'mine', round: 0, choice: { grab: 4, trick: 'blame', target: 'h' } } }]);
  assert.equal(publics[0].msg.view.players.g1.blame, true, 'a spent trick only shows once the round is revealed');
});

test('a choice is final, must be valid, and only counts while choosing', () => {
  const tb = table({ humans: ['h', 'g1', 'g2'] });
  tb.host.intent({ type: 'start' }, 'h');
  tb.host.intent({ type: 'choose', grab: 2 }, 'g1'); // still the intro
  tb.advanceTo('choose');
  assert.deepEqual(tb.last().locked, []);
  tb.host.intent({ type: 'choose', grab: 9 }, 'g1');
  tb.host.intent({ type: 'choose', grab: 2, trick: 'blame', target: 'g1' }, 'g1');
  tb.host.intent({ type: 'choose', grab: 1 }, 'stranger');
  assert.deepEqual(tb.last().locked, []);
  tb.host.intent({ type: 'choose', grab: 2 }, 'g1');
  tb.host.intent({ type: 'choose', grab: 5 }, 'g1'); // too late to change
  tb.host.intent({ type: 'choose', grab: 1 }, 'h');
  tb.host.intent({ type: 'choose', grab: 1 }, 'g2');
  tb.advanceTo('reveal');
  const grabs = tb.last().reveal.script.steps.filter((s) => s.k === 'grab').map((s) => [s.id, s.n]);
  assert.deepEqual(grabs.find((g) => g[0] === 'g1'), ['g1', 2]);
});

test('everyone locked in: the reveal starts early, as one message with a start time', () => {
  const tb = table();
  begin(tb);
  const t0 = tb.now();
  tb.host.intent({ type: 'choose', grab: 1 }, 'h');
  tb.host.intent({ type: 'choose', grab: 3 }, 'g1');
  assert.ok(tb.last().deadline <= tb.now() + TUNING.ALL_LOCKED_MS, 'the candle is snuffed for everyone');
  tb.advance(TUNING.ALL_LOCKED_MS);
  const snap = tb.last();
  assert.equal(snap.phase, 'reveal');
  assert.ok(tb.now() - t0 < 2000);
  const { startAt, endAt, nextAt, script } = snap.reveal;
  assert.ok(startAt > tb.now(), 'starts a beat in the future so every phone is ready');
  assert.equal(endAt, startAt + script.duration);
  assert.equal(nextAt, endAt + TUNING.TALLY_MS);
  assert.deepEqual(script.steps.filter((s) => s.k === 'grab').map((s) => [s.id, s.n]), [['h', 1], ['g1', 3]]);
  assert.deepEqual(script.after, { h: { sack: 1, bank: 0 }, g1: { sack: 3, bank: 0 } });
  assert.equal(snap.view.players.g1.sack, 3, 'totals are already final in the same message');
  // A phone that arrives late can find its place from the clock alone.
  assert.equal(stepAt(script, startAt - startAt), 0);
  assert.equal(stepAt(script, endAt - startAt + 1), script.steps.length);
  tb.advance(nextAt - tb.now());
  assert.equal(tb.last().phase, 'choose');
  assert.equal(tb.last().view.round, 1);
});

test('the clock runs out: whoever has not chosen tiptoes home', () => {
  const tb = table({ humans: ['h', 'g1', 'g2'] });
  begin(tb);
  tb.host.match.players.g2.sack = 5;
  tb.host.intent({ type: 'choose', grab: 2 }, 'h');
  tb.advance(TUNING.CHOOSE_MS - 1);
  assert.equal(tb.host.phase, 'choose');
  tb.advance(1);
  assert.equal(tb.host.phase, 'reveal');
  const homes = tb.last().reveal.script.steps.find((s) => s.k === 'homes').homes;
  assert.deepEqual(homes, [{ id: 'g1', banked: 0 }, { id: 'g2', banked: 5 }]);
  assert.equal(tb.last().view.players.g2.bank, 5);
});

test('a dropped phone never stalls the table', () => {
  const tb = table({ humans: ['h', 'g1', 'g2'] });
  begin(tb);
  tb.host.intent({ type: 'choose', grab: 2 }, 'h');
  tb.host.intent({ type: 'choose', grab: 2 }, 'g1');
  tb.advance(500);
  assert.equal(tb.host.phase, 'choose', 'still waiting for g2');
  tb.roster.find((p) => p.id === 'g2').connected = false;
  tb.host.rosterChanged();
  tb.advance(TUNING.ALL_LOCKED_MS);
  assert.equal(tb.host.phase, 'reveal', 'nobody waits for a phone that is gone');
  // Next round g2 is still away: the round ends as soon as the others are in.
  tb.advanceTo('choose');
  tb.host.intent({ type: 'choose', grab: 1 }, 'h');
  tb.host.intent({ type: 'choose', grab: 1 }, 'g1');
  tb.advance(TUNING.ALL_LOCKED_MS);
  assert.equal(tb.host.phase, 'reveal');
  // And when g2 comes back they are in their seat and can choose again.
  tb.roster.find((p) => p.id === 'g2').connected = true;
  tb.advanceTo('choose');
  tb.host.intent({ type: 'choose', grab: 3 }, 'g2');
  assert.deepEqual(tb.last().locked, ['g2']);
});

test('a player removed from the room mid-match leaves a seat that plays safe', () => {
  const tb = table({ humans: ['h', 'g1', 'g2'] });
  begin(tb);
  tb.roster.splice(2, 1); // g2 left for good
  tb.host.rosterChanged();
  tb.host.intent({ type: 'choose', grab: 1 }, 'g2'); // and cannot act any more
  tb.host.intent({ type: 'choose', grab: 1 }, 'h');
  tb.host.intent({ type: 'choose', grab: 1 }, 'g1');
  tb.advance(TUNING.ALL_LOCKED_MS);
  assert.equal(tb.host.phase, 'reveal');
  assert.equal(tb.last().seats.length, 3, 'the seat stays in the story');
});

test('rejoining mid-round gets the whole state and your own secret back', () => {
  const tb = table({ humans: ['h', 'g1', 'g2'] });
  begin(tb);
  tb.host.intent({ type: 'choose', grab: 4, trick: 'lullaby' }, 'g1');
  const before = tb.sent.length;
  tb.host.sync('g1');
  const mine = tb.sent.slice(before);
  assert.deepEqual(mine.map((s) => [s.to, s.msg.t]), [['g1', 'snap'], ['g1', 'mine']]);
  assert.equal(mine[0].msg.phase, 'choose');
  assert.deepEqual(mine[1].msg.choice, { grab: 4, trick: 'lullaby', target: null });
  tb.host.sync('g2');
  assert.deepEqual(tb.sent.slice(before + 2).map((s) => s.msg.t), ['snap'], 'someone who has not chosen has no secret to get back');
  // During the reveal a late phone gets the script and its start time.
  tb.advanceTo('reveal');
  tb.sent.length = 0;
  tb.host.sync('g2');
  assert.ok(tb.sent[0].msg.reveal.script.steps.length > 2);
  assert.ok(Number.isFinite(tb.sent[0].msg.reveal.startAt));
});

test('bots lock in one by one, hurry once the humans are in, and play their temperament', () => {
  const tb = table({ humans: ['h'], bots: ['b1', 'b2', 'b3'], solo: true });
  begin(tb);
  const snap = tb.last();
  assert.deepEqual(snap.seats.filter((s) => s.bot).map((s) => typeof s.temper), ['string', 'string', 'string']);
  assert.equal(new Set(snap.seats.filter((s) => s.bot).map((s) => s.temper)).size, 3);
  tb.host.intent({ type: 'choose', grab: 2 }, 'h');
  const t0 = tb.now();
  tb.advanceTo('reveal');
  assert.ok(tb.now() - t0 < 2500, `bots kept the human waiting ${tb.now() - t0}ms`);
  assert.equal(tb.last().reveal.script.steps.filter((s) => s.k === 'grab' || s.k === 'homes').length >= 1, true);
});

test('bots alone still finish the round on the deadline if the human never chooses', () => {
  const tb = table({ humans: ['h'], bots: ['b1', 'b2'] });
  begin(tb);
  tb.advance(TUNING.BOT_LOCK_MAX_MS + 10);
  assert.deepEqual(tb.last().locked.sort(), ['b1', 'b2']);
  assert.equal(tb.host.phase, 'choose');
  tb.advance(TUNING.CHOOSE_MS);
  assert.equal(tb.host.phase, 'reveal');
});

test('a full match: eight rounds, a final round, results, and back to the lobby', () => {
  const tb = table({ humans: ['h', 'g1'], bots: ['b1', 'b2'], seed: 5 });
  tb.host.intent({ type: 'settings', rounds: 6 }, 'h');
  begin(tb);
  let rounds = 0; let sawFinal = false; let wakes = 0;
  const t0 = tb.now();
  while (tb.host.phase !== 'results') {
    assert.equal(tb.host.phase, 'choose');
    const snap = tb.last();
    assert.equal(snap.view.round, rounds);
    if (snap.view.final) { sawFinal = true; assert.equal(snap.deadline - snap.chooseFrom, TUNING.CHOOSE_FINAL_MS); }
    tb.host.intent({ type: 'choose', grab: snap.view.final ? 0 : 2 }, 'h');
    tb.host.intent({ type: 'choose', grab: rounds % 3 === 2 ? 0 : 3 }, 'g1');
    tb.advanceTo('reveal');
    const reveal = tb.last().reveal;
    if (reveal.script.woke) wakes++;
    assert.ok(reveal.script.duration < 16000);
    rounds++;
    tb.advance(reveal.nextAt - tb.now());
  }
  assert.equal(rounds, 6);
  assert.equal(sawFinal, true);
  const final = tb.last();
  assert.equal(final.results.standings.length, 4);
  assert.equal(final.results.standings[0].rank, 1);
  assert.equal(final.results.wakes, wakes);
  for (const row of final.results.standings) assert.equal(row.sack, 0, 'nothing is left in a sack at the end');
  const banked = final.results.standings.reduce((sum, r) => sum + r.bank, 0);
  const grabbed = Object.values(final.stats).reduce((sum, s) => sum + s.grabbed, 0);
  const lost = Object.values(final.stats).reduce((sum, s) => sum + s.lost, 0);
  assert.equal(banked, grabbed - lost, 'every treat is accounted for');
  assert.ok((tb.now() - t0) / 1000 < 6 * 25, 'a brisk table finishes well inside the time budget');
  assert.equal(tb.pending(), 0, 'no timers left running on the results screen');

  tb.host.intent({ type: 'again' }, 'g1');
  assert.equal(tb.host.phase, 'results', 'only the host can restart');
  tb.host.intent({ type: 'again' }, 'h');
  assert.equal(tb.host.phase, 'lobby');
  assert.deepEqual(tb.locks, [true, false]);
  assert.equal(tb.host.settings.rounds, 6, 'settings survive for the next match');
  tb.host.intent({ type: 'start' }, 'h');
  assert.equal(tb.host.phase, 'intro');
  assert.equal(tb.last().view.round, 0);
  assert.deepEqual(tb.last().view.players.h, { sack: 0, bank: 0, lullaby: true, blame: true });
});

test('solo: play again goes straight into a new match', () => {
  const tb = table({ humans: ['h'], bots: ['b1', 'b2', 'b3'], solo: true });
  tb.host.intent({ type: 'settings', rounds: 6 }, 'h');
  begin(tb);
  while (tb.host.phase !== 'results') {
    if (tb.host.phase === 'choose' && !tb.last().locked.includes('h')) tb.host.intent({ type: 'choose', grab: 1 }, 'h');
    tb.advance(100);
  }
  tb.host.intent({ type: 'again' }, 'h');
  assert.equal(tb.host.phase, 'intro');
});

test('the host can abandon a match back to the lobby, and stop() clears every timer', () => {
  const tb = table();
  begin(tb);
  tb.host.intent({ type: 'lobby' }, 'g1');
  assert.equal(tb.host.phase, 'choose');
  tb.host.intent({ type: 'lobby' }, 'h');
  assert.equal(tb.host.phase, 'lobby');
  assert.equal(tb.pending(), 0);
  begin(tb);
  assert.ok(tb.pending() > 0);
  tb.host.stop();
  assert.equal(tb.pending(), 0);
});

test('eight seats at most, bots included', () => {
  const tb = table({ humans: ['h', 'g1', 'g2'], bots: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'] });
  begin(tb);
  assert.equal(tb.last().seats.length, 8);
  assert.equal(new Set(tb.last().seats.map((s) => s.look)).size, 8);
});
