import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './helpers.mjs';
import { validTargets, assignSigils, MODS, MIN_SOLVE_MS, FLIGHT_MS, CATCH_GRACE_MS, ABANDON_MS, BOT_CAST, TAUNTS } from '../game.mjs';

const start = (h) => { h.game.intent({ type: 'start' }, 'h'); return h; };
const live = (h) => { h.until(() => h.s.ph === 'play'); h.advance(FLIGHT_MS + 50); return h; };

test('lobby: only the host changes settings, bots and starts', () => {
  const h = harness({ humans: 2 });
  h.game.intent({ type: 'set', lives: 4, pace: 'quick' }, 'g1');
  assert.deepEqual(h.s.set, { lives: 2, pace: 'normal' });
  h.game.intent({ type: 'set', lives: 4, pace: 'quick' }, 'h');
  assert.deepEqual(h.s.set, { lives: 4, pace: 'quick' });
  h.game.intent({ type: 'set', lives: 99, pace: 'warp' }, 'h');
  assert.deepEqual(h.s.set, { lives: 4, pace: 'quick' });
  h.game.intent({ type: 'bot', op: 'add' }, 'g1');
  assert.equal(h.roster.length, 2);
  h.game.intent({ type: 'bot', op: 'add' }, 'h');
  assert.equal(h.roster.length, 3);
  h.game.intent({ type: 'bot', op: 'del' }, 'h');
  assert.equal(h.roster.length, 2);
  h.game.intent({ type: 'start' }, 'g1');
  assert.equal(h.s.ph, 'lobby');
  h.game.intent({ type: 'start' }, 'nobody');
  assert.equal(h.s.ph, 'lobby');
});

test('start fills the ring to three with bots, locks the room, round one is plain', () => {
  const h = start(harness({ humans: 1 }));
  assert.equal(h.s.ph, 'intro');
  assert.equal(h.s.seats.length, 3);
  assert.equal(h.roster.filter((p) => p.bot).length, 2);
  assert.equal(h.locked, true);
  assert.equal(h.s.mod, 'plain');
  assert.equal(h.s.round, 1);
  for (const id of h.s.seats) assert.equal(h.s.pl[id].l, 2);
  const sig = Object.values(h.s.pl).map((p) => p.sg.join());
  assert.equal(new Set(sig).size, sig.length, 'sigils are distinct');
});

test('never more than eight seats, and bots stop at eight', () => {
  const h = harness({ humans: 1 });
  for (let i = 0; i < 12; i++) h.game.intent({ type: 'bot', op: 'add' }, 'h');
  assert.equal(h.roster.length, 8);
  start(h);
  assert.equal(h.s.seats.length, 8);
});

test('the fuse deadline never reaches a guest', () => {
  const h = live(start(harness({ humans: 3 })));
  const c = h.state().ch[0];
  assert.ok(c.deadline > h.t);
  for (const { m } of [...h.sent, ...h.direct]) {
    const text = JSON.stringify(m);
    assert.equal(text.includes('deadline'), false);
    assert.equal(text.includes(String(c.deadline)), false);
    assert.equal(text.includes('"fuse"'), false);
    assert.equal(text.includes('plan'), false);
  }
});

test('crack and throw are validated: holder, timing, lock number, target', () => {
  const h = start(harness({ humans: 3 }));
  h.until(() => h.s.ph === 'play');
  const c = h.state().ch[0];
  const holder = c.h;
  const other = h.s.seats.find((id) => id !== holder);
  const third = h.s.seats.find((id) => id !== holder && id !== other);
  // still flying in from the centre: nothing counts yet
  h.game.intent({ type: 'crack', c: c.id, n: 1 }, holder);
  assert.equal(c.open, false);
  h.advance(FLIGHT_MS + 50);
  h.game.intent({ type: 'crack', c: c.id, n: 1 }, holder);
  assert.equal(c.open, false, 'faster than a human is ignored');
  h.advance(Math.max(...Object.values(MIN_SOLVE_MS)));
  h.game.intent({ type: 'throw', c: c.id, to: other }, holder);
  assert.equal(c.h, holder, 'cannot throw a locked charge');
  assert.deepEqual(h.direct.at(-1), { id: holder, m: { t: 'no', c: c.id } }, 'thrower is told to snap back');
  h.game.intent({ type: 'crack', c: c.id, n: 1 }, other);
  assert.equal(c.open, false, 'only the holder can crack');
  h.game.intent({ type: 'crack', c: c.id, n: 2 }, holder);
  assert.equal(c.open, false, 'stale lock number ignored');
  h.game.intent({ type: 'crack', c: c.id, n: 1 }, holder);
  assert.equal(c.open, true);
  assert.equal(h.events('crack').length, 1);
  h.game.intent({ type: 'throw', c: c.id, to: third }, other);
  assert.equal(c.h, holder, 'identity comes from the connection');
  h.game.intent({ type: 'throw', c: c.id, to: holder }, holder);
  assert.equal(c.h, holder, 'not to yourself');
  h.game.intent({ type: 'throw', c: c.id, to: 'ghost' }, holder);
  h.game.intent({ type: 'throw', c: c.id, to: { evil: 1 } }, holder);
  h.game.intent({ type: 'throw', c: 'x', to: other }, holder);
  h.game.intent(null, holder);
  h.game.intent('throw', holder);
  h.game.intent({ type: 42 }, holder);
  assert.equal(c.h, holder);
  const before = h.t;
  h.game.intent({ type: 'throw', c: c.id, to: other }, holder);
  assert.equal(c.h, other);
  assert.equal(c.f, holder);
  assert.equal(c.t0, before, 'flight is stamped on the shared clock');
  assert.equal(c.open, false);
  assert.equal(h.s.pl[holder].thr, 1);
  const ev = h.events('throw').at(-1);
  assert.deepEqual({ f: ev.f, to: ev.to }, { f: holder, to: other });
  // in the air: the new holder cannot act yet
  h.game.intent({ type: 'crack', c: c.id, n: 1 }, other);
  assert.equal(c.open, false);
});

test('whoever holds it when it blows loses a life; zero lives is out', () => {
  const h = live(start(harness({ humans: 3 })));
  const c = h.state().ch[0];
  const holder = c.h;
  h.until(() => h.s.ph === 'boom');
  assert.ok(h.t >= c.deadline);
  assert.equal(h.s.pl[holder].l, 1);
  assert.equal(h.s.pl[holder].hit, 1);
  assert.deepEqual(h.events('boom').at(-1), { k: 'boom', c: c.id, v: holder, by: null, out: false });
  h.until(() => h.s.ph === 'tally');
  h.until(() => h.s.ph === 'intro');
  assert.equal(h.s.round, 2);
  assert.notEqual(h.s.mod, 'plain');
  assert.notEqual(h.state().ch[0].h, holder, 'the victim does not start the next round');
});

test('a charge in the air does not blow until it has landed', () => {
  const h = live(start(harness({ humans: 3 })));
  const c = h.state().ch[0];
  const holder = c.h;
  const other = h.s.seats.find((id) => id !== holder);
  h.advance(1000);
  h.game.intent({ type: 'crack', c: c.id, n: 1 }, holder);
  c.deadline = h.t + 100; // about to blow
  h.game.intent({ type: 'throw', c: c.id, to: other }, holder);
  const thrown = h.t;
  h.until(() => h.s.ph === 'boom');
  assert.equal(h.s.last.v, other);
  assert.equal(h.s.last.by, holder);
  assert.ok(h.t >= thrown + FLIGHT_MS + CATCH_GRACE_MS);
  assert.equal(h.s.pl[holder].l, 2);
});

test('a late throw after the blast is refused', () => {
  const h = live(start(harness({ humans: 3 })));
  const c = h.state().ch[0];
  const holder = c.h;
  const other = h.s.seats.find((id) => id !== holder);
  h.advance(1000);
  h.game.intent({ type: 'crack', c: c.id, n: 1 }, holder);
  c.deadline = h.t + 10;
  h.advance(50);
  h.game.intent({ type: 'throw', c: c.id, to: other }, holder);
  assert.equal(h.s.ph, 'boom');
  assert.equal(h.s.last.v, holder);
});

test('validTargets: modifiers', () => {
  const pl = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((id) => [id, { l: 2, out: 0 }]));
  const base = { seats: ['a', 'b', 'c', 'd', 'e'], pl, ch: [{ id: 1, h: 'a', f: 'c' }] };
  assert.deepEqual(validTargets({ ...base, mod: 'plain' }, 1), ['b', 'c', 'd', 'e']);
  assert.deepEqual(validTargets({ ...base, mod: 'noreturn' }, 1), ['b', 'd', 'e']);
  assert.deepEqual(validTargets({ ...base, mod: 'close' }, 1), ['b', 'e']);
  assert.deepEqual(validTargets({ ...base, mod: 'plain' }, 99), []);
  // dead players are skipped, and they do not count as neighbours
  const dead = { ...pl, b: { l: 0, out: 1 } };
  assert.deepEqual(validTargets({ ...base, pl: dead, mod: 'close' }, 1), ['c', 'e']);
  // two alive: "no return" cannot leave the holder with nobody to throw to
  const two = { seats: ['a', 'c'], pl: { a: pl.a, c: pl.c }, ch: [{ id: 1, h: 'a', f: 'c' }], mod: 'noreturn' };
  assert.deepEqual(validTargets(two, 1), ['c']);
  // twin: the other charge's holder is off limits while anyone else is free
  const twin = { ...base, mod: 'twin', ch: [{ id: 1, h: 'a', f: null }, { id: 2, h: 'd', f: null }] };
  assert.deepEqual(validTargets(twin, 1), ['b', 'c', 'e']);
  assert.deepEqual(validTargets(twin, 2), ['b', 'c', 'e']);
});

test('modifier metadata: at least five, each one line', () => {
  const keys = Object.keys(MODS).filter((k) => k !== 'plain');
  assert.ok(keys.length >= 5);
  for (const k of Object.keys(MODS)) { assert.ok(MODS[k].name.length <= 16); assert.ok(MODS[k].line.length <= 50, MODS[k].line); }
});

test('assignSigils keeps choices when free and never duplicates', () => {
  const list = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, avatar: { shape: 2, col: 1 } }));
  const out = assignSigils(list);
  assert.deepEqual(out.p0, [2, 1]);
  assert.equal(new Set(Object.values(out).map((v) => v.join())).size, 8);
  assert.equal(new Set(Object.values(out).map((v) => v[0])).size, 8, 'eight seats, eight different shapes');
  const mixed = assignSigils([{ id: 'b1', bot: true, avatar: { shape: 5, col: 0 } }, { id: 'g1', avatar: { shape: 5, col: 2 } }]);
  assert.deepEqual(mixed.g1, [5, 2], 'a person keeps their pick ahead of a bot');
  assert.notEqual(mixed.b1[0], 5);
  const junk = assignSigils([{ id: 'x', avatar: { shape: 'a', col: -4 } }, { id: 'y', avatar: null }]);
  for (const [shape, col] of Object.values(junk)) { assert.ok(shape >= 0 && shape < 8); assert.ok(col >= 0 && col < 3); }
});

test('deadbolt: two locks before the throw', () => {
  const h = start(harness({ humans: 3 }));
  h.state().mod = 'deadbolt';
  for (const c of h.state().ch) c.lk.of = 2;
  live(h);
  const c = h.state().ch[0];
  c.deadline = h.t + 60000;
  const holder = c.h;
  h.advance(900);
  h.game.intent({ type: 'crack', c: c.id, n: 1 }, holder);
  assert.equal(c.open, false);
  assert.equal(c.lk.n, 2);
  assert.equal(h.events('crack').at(-1).more, true);
  h.game.intent({ type: 'crack', c: c.id, n: 2 }, holder);
  assert.equal(c.open, false, 'second lock also needs human time');
  h.advance(900);
  h.game.intent({ type: 'crack', c: c.id, n: 2 }, holder);
  assert.equal(c.open, true);
});

test('twin charge: two charges on two players, never stacked by a throw', () => {
  for (let seed = 1; seed < 30; seed++) {
    const h = start(harness({ humans: 1, seed }));
    for (let i = 0; i < 3; i++) h.game.intent({ type: 'bot', op: 'add' }, 'h');
    // force a twin round
    h.until(() => h.s.round === 2 && h.s.ph === 'intro', 120000);
    if (h.s.mod !== 'twin') continue;
    assert.equal(h.s.ch.length, 2);
    assert.notEqual(h.s.ch[0].h, h.s.ch[1].h);
    let stacked = false;
    h.until(() => { h.autoplay('h'); const ch = h.state().ch; if (ch.length === 2 && ch[0].h === ch[1].h) stacked = true; return h.s.ph !== 'play' && h.s.ph !== 'intro'; }, 120000);
    assert.equal(stacked, false);
    return;
  }
  assert.fail('no twin round found in 30 seeds');
});

test('a disconnected holder does not freeze the ring: it burns down on them', () => {
  const h = live(start(harness({ humans: 3 })));
  const c = h.state().ch[0];
  c.deadline = h.t + 60000;
  const holder = c.h;
  h.setConnected(holder, false);
  const from = h.t;
  h.until(() => h.s.ph === 'boom', 20000);
  assert.equal(h.s.last.v, holder);
  assert.ok(h.t - from <= ABANDON_MS + 100, `took ${h.t - from}`);
  assert.equal(h.s.pl[holder].l, 1);
});

test('an idle but connected holder simply eats the blast', () => {
  const h = live(start(harness({ humans: 3 })));
  const c = h.state().ch[0];
  const holder = c.h;
  assert.equal(h.until(() => h.s.ph === 'boom', 40000), true);
  assert.equal(h.s.last.v, holder);
});

test('a player who leaves while holding: the charge drops to someone else', () => {
  const h = live(start(harness({ humans: 4 })));
  const c = h.state().ch[0];
  c.deadline = h.t + 60000;
  if (c.h === 'h') { // the host cannot leave: pass it to a guest first
    h.advance(1000);
    h.game.intent({ type: 'crack', c: c.id, n: 1 }, 'h');
    h.game.intent({ type: 'throw', c: c.id, to: 'g1' }, 'h');
    h.advance(FLIGHT_MS + 50);
  }
  const leaver = c.h;
  h.remove(leaver);
  assert.equal(h.s.pl[leaver].out > 0, true);
  assert.notEqual(c.h, leaver);
  assert.equal(h.s.pl[c.h].out, 0);
  assert.equal(h.events('throw').at(-1).drop, true);
  assert.equal(h.s.ph, 'play');
});

test('leaving down to one player ends the match with that player the winner', () => {
  const h = live(start(harness({ humans: 3 })));
  h.remove('g1');
  assert.equal(h.s.ph, 'play');
  h.remove('g2');
  assert.equal(h.s.ph, 'results');
  assert.equal(h.s.rank[0], 'h');
  assert.equal(h.locked, false);
});

test('hecklers: only out players taunt and shake, and they are rate limited', () => {
  const h = live(start(harness({ humans: 3 })));
  h.game.intent({ type: 'taunt', g: 0 }, 'g1');
  h.game.intent({ type: 'shake' }, 'g1');
  assert.equal(h.fx('taunt').length + h.fx('shake').length, 0);
  h.state().pl.g1.out = 1; h.state().pl.g1.l = 0;
  for (let i = 0; i < 10; i++) h.game.intent({ type: 'taunt', g: 1 }, 'g1');
  h.game.intent({ type: 'taunt', g: TAUNTS.length }, 'g1');
  h.game.intent({ type: 'taunt', g: 'x' }, 'g1');
  for (let i = 0; i < 5; i++) h.game.intent({ type: 'shake' }, 'g1');
  assert.equal(h.fx('taunt').length, 1);
  assert.equal(h.fx('shake').length, 1);
  assert.deepEqual(h.fx('taunt')[0], { t: 'fx', k: 'taunt', id: 'g1', g: 1 });
  assert.deepEqual(h.sent.find((x) => x.m.t === 'fx').o, { fast: true }, 'cosmetics ride the fast channel');
  h.advance(1000);
  h.game.intent({ type: 'taunt', g: 2 }, 'g1');
  assert.equal(h.fx('taunt').length, 2);
});

test('fumble reports only count from the real holder', () => {
  const h = live(start(harness({ humans: 3 })));
  const c = h.state().ch[0];
  const other = h.s.seats.find((id) => id !== c.h);
  h.game.intent({ type: 'fumble', c: c.id }, other);
  assert.equal(h.fx('fumble').length, 0);
  h.game.intent({ type: 'fumble', c: c.id }, c.h);
  h.game.intent({ type: 'fumble', c: c.id }, c.h);
  assert.equal(h.fx('fumble').length, 1);
  assert.equal(h.s.pl[c.h].fum, 1);
});

test('sync sends one player the full snapshot', () => {
  const h = live(start(harness({ humans: 3 })));
  h.game.sync('g2');
  const last = h.direct.at(-1);
  assert.equal(last.id, 'g2');
  assert.equal(last.m.t, 's');
  assert.deepEqual(last.m.s, h.s);
  assert.equal(last.m.s.ch.length, 1);
  assert.ok(last.m.s.ch[0].lk.seed >= 0);
});

test('bots: every profile is sane and names are unique', () => {
  assert.equal(new Set(BOT_CAST.map((b) => b.name)).size, BOT_CAST.length);
  assert.ok(BOT_CAST.length >= 7);
  for (const b of BOT_CAST) { assert.ok(b.fumble > 0 && b.fumble < 0.5); assert.ok(b.react[0] < b.react[1]); assert.ok(b.spite >= 0 && b.spite <= 1); }
});

test('bots hold for a human-ish time, fumble sometimes, and show spite', () => {
  let holds = 0; let total = 0; let fumbles = 0; let back = 0; let chances = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const h = harness({ humans: 1, seed });
    for (let i = 0; i < 3; i++) h.game.intent({ type: 'bot', op: 'add' }, 'h');
    start(h);
    let seen = 0;
    h.until(() => {
      h.autoplay('h');
      const evs = h.events('throw');
      for (; seen < evs.length; seen++) {
        const e = evs[seen];
        if (e.drop || !h.s.pl[e.f].bot) continue;
        const prev = evs.slice(0, seen).findLast((x) => x.c === e.c);
        if (prev && !prev.drop) { chances++; if (prev.f === e.to) back++; }
      }
      return h.s.ph === 'results';
    }, 900000);
    assert.equal(h.s.ph, 'results', `seed ${seed} finished`);
    fumbles += h.fx('fumble').length;
    for (const id of h.s.seats) if (h.s.pl[id].bot) { holds += h.s.pl[id].thr; }
    total += h.events('throw').length;
  }
  assert.ok(holds > 50, 'bots threw plenty');
  assert.ok(fumbles > 5, `bots fumble sometimes (${fumbles})`);
  assert.ok(back / chances > 0.3, `bots throw it straight back often (${back}/${chances})`);
  assert.ok(back / chances < 0.9, 'but not always');
  assert.ok(total > 0);
});

test('bot hold times are between half a second and six seconds', () => {
  const h = harness({ humans: 1, seed: 5 });
  for (let i = 0; i < 4; i++) h.game.intent({ type: 'bot', op: 'add' }, 'h');
  start(h);
  h.until(() => { h.autoplay('h'); return h.s.ph === 'results'; }, 900000, 25);
  const landedAt = new Map(); // charge id -> when its current holder caught it
  const times = [];
  for (const { m } of h.sent) {
    if (m.t !== 's') continue;
    for (const e of m.ev || []) {
      if (e.k === 'intro') for (const c of m.s.ch) landedAt.set(c.id, c.t0 + c.dur);
      if (e.k !== 'throw') continue;
      const c = m.s.ch.find((x) => x.id === e.c);
      if (!e.drop && m.s.pl[e.f].bot) times.push(c.t0 - landedAt.get(c.id));
      landedAt.set(c.id, c.t0 + c.dur);
    }
  }
  assert.ok(times.length > 10);
  assert.ok(Math.min(...times) >= 500, `fastest ${Math.min(...times)}`);
  assert.ok(Math.max(...times) <= 6000, `slowest ${Math.max(...times)}`);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  assert.ok(mean > 1200 && mean < 3200, `mean ${mean}`);
});

test('full match with bots only around one idle human: ends with a single winner', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const h = harness({ humans: 1, seed });
    for (let i = 0; i < (seed % 6); i++) h.game.intent({ type: 'bot', op: 'add' }, 'h');
    h.game.intent({ type: 'set', lives: 1 + (seed % 3) }, 'h');
    start(h);
    const done = h.until(() => { if (seed % 2) h.autoplay('h'); return h.s.ph === 'results'; }, 1800000);
    assert.equal(done, true, `seed ${seed} did not finish`);
    const s = h.s;
    const aliveNow = s.seats.filter((id) => !s.pl[id].out);
    assert.equal(aliveNow.length, 1);
    assert.equal(s.rank[0], aliveNow[0]);
    assert.equal(s.rank.length, s.seats.length);
    assert.equal(new Set(s.rank).size, s.seats.length);
    assert.equal(s.pl[s.rank.at(-1)].out > 0, true);
    for (const id of s.seats) assert.ok(s.pl[id].l >= 0);
    assert.equal(h.locked, false);
    const totalHits = s.seats.reduce((a, id) => a + s.pl[id].hit, 0);
    assert.equal(totalHits, h.events('boom').length);
    // modifiers vary and respect their minimum player counts
    assert.equal(h.events('intro').length, s.round);
    // play again goes back to an unlocked lobby with everyone still there
    h.game.intent({ type: 'again' }, 'b1');
    assert.equal(h.s.ph, 'results');
    h.game.intent({ type: 'again' }, 'h');
    assert.equal(h.s.ph, 'lobby');
    start(h);
    assert.equal(h.s.ph, 'intro');
    assert.equal(h.s.round, 1);
    for (const id of h.s.seats) assert.equal(h.s.pl[id].out, 0);
  }
});

test('modifiers rotate without immediate repeats and obey player minimums', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const h = harness({ humans: 1, seed });
    for (let i = 0; i < 5; i++) h.game.intent({ type: 'bot', op: 'add' }, 'h');
    h.game.intent({ type: 'set', lives: 3 }, 'h');
    start(h);
    let prev = '';
    let round = 0;
    h.until(() => {
      const s = h.s;
      if (s.round !== round && s.ph === 'intro') {
        round = s.round;
        const aliveCount = s.seats.filter((id) => !s.pl[id].out).length;
        assert.ok(aliveCount >= MODS[s.mod].min, `${s.mod} with ${aliveCount}`);
        if (prev && s.mod !== 'plain') assert.notEqual(s.mod, prev);
        assert.equal(s.ch.length, s.mod === 'twin' ? 2 : 1);
        assert.equal(s.ch[0].lk.of, s.mod === 'deadbolt' ? 2 : 1);
        assert.equal(s.spin !== 0, s.mod === 'carousel');
        prev = s.mod;
        seen.add(s.mod);
      }
      return s.ph === 'results';
    }, 1800000);
  }
  assert.equal(seen.size, Object.keys(MODS).length, [...seen].join());
});

test('results carry the closest call and per-player stats', () => {
  const h = harness({ humans: 1, seed: 3 });
  for (let i = 0; i < 3; i++) h.game.intent({ type: 'bot', op: 'add' }, 'h');
  start(h);
  h.until(() => { h.autoplay('h'); return h.s.ph === 'results'; }, 900000);
  const s = h.s;
  assert.ok(s.best && s.best.ms > 0 && s.pl[s.best.id]);
  assert.ok(s.seats.some((id) => s.pl[id].thr > 0));
});

test('a player who is disconnected at the start sits the match out', () => {
  const h = harness({ humans: 3 });
  h.setConnected('g2', false);
  start(h);
  assert.equal(h.s.seats.includes('g2'), false);
  assert.equal(h.s.seats.length, 3, 'a bot fills the ring back to three');
  assert.equal(h.roster.filter((p) => p.bot).length, 1);
  // they cannot act or heckle while not seated
  h.until(() => h.s.ph === 'play');
  h.game.intent({ type: 'taunt', g: 0 }, 'g2');
  h.game.intent({ type: 'throw', c: h.s.ch[0].id, to: 'h' }, 'g2');
  assert.equal(h.fx('taunt').length, 0);
});

test('kick: host only, lobby only, never the host', () => {
  const h = harness({ humans: 3 });
  h.game.intent({ type: 'kick', id: 'g2' }, 'g1');
  assert.equal(h.roster.length, 3);
  h.game.intent({ type: 'kick', id: 'h' }, 'h');
  h.game.intent({ type: 'kick', id: 7 }, 'h');
  assert.equal(h.roster.length, 3);
  h.game.intent({ type: 'kick', id: 'g2' }, 'h');
  assert.deepEqual(h.roster.map((p) => p.id), ['h', 'g1']);
  start(h);
  h.game.intent({ type: 'kick', id: 'g1' }, 'h');
  assert.equal(h.roster.some((p) => p.id === 'g1'), true, 'not during a match');
});

test('a full house pushes bots out, never people', () => {
  const h = harness({ humans: 2 });
  for (let i = 0; i < 6; i++) h.game.intent({ type: 'bot', op: 'add' }, 'h');
  assert.equal(h.roster.length, 8);
  // six more people arrive on top of the bots
  for (let i = 2; i < 8; i++) {
    h.roster.push({ id: `g${i}`, name: `P${i}`, avatar: { shape: i, col: 0 }, host: false, bot: false, connected: true });
    h.game.rosterChanged();
  }
  assert.equal(h.roster.length, 8, 'one bot leaves for each arrival');
  assert.equal(h.roster.filter((p) => p.bot).length, 0);
  // and if a bot is still on the roster at the start, the seats go to people
  h.roster.unshift({ id: 'b99', name: 'VOLT', avatar: null, host: false, bot: true, connected: true });
  h.game.intent({ type: 'start' }, 'h');
  assert.equal(h.s.seats.length, 8);
  assert.ok(!h.s.seats.includes('b99'));
});
