import { createGame, validTargets } from '../game.mjs';
import { rng32 } from '../locks.mjs';

/** A fake room around the rules: roster, clock, captured messages. */
export function harness({ humans = 1, seed = 1 } = {}) {
  let t = 1_000_000;
  let serial = 0;
  let locked = false;
  const roster = [];
  for (let i = 0; i < humans; i++) roster.push({ id: i === 0 ? 'h' : `g${i}`, name: `P${i}`, avatar: { shape: i % 8, col: i % 3 }, host: i === 0, bot: false, connected: true });
  const sent = [];
  const direct = [];
  const game = createGame({
    players: () => roster.map((p) => ({ ...p })),
    broadcast: (m, o) => sent.push({ m: JSON.parse(JSON.stringify(m)), o }),
    sendTo: (id, m) => direct.push({ id, m: JSON.parse(JSON.stringify(m)) }),
    now: () => t,
    rng: rng32(seed),
    addBot: (profile) => { const bot = { id: `b${++serial}`, name: profile.name, avatar: profile.avatar, host: false, bot: true, connected: true }; roster.push(bot); return { ...bot }; },
    removeBot: (id) => { const i = roster.findIndex((p) => p.id === id); if (i >= 0) roster.splice(i, 1); game.rosterChanged(); },
    lock: (v) => { locked = v; },
  });
  const h = {
    game, roster, sent, direct,
    get t() { return t; },
    get locked() { return locked; },
    get s() { return game.publicState(); },
    state: () => game._state,
    advance(ms, step = 50) { for (let done = 0; done < ms; done += step) { t += step; game.tick(); } },
    until(fn, limit = 600000, step = 50) { let spent = 0; while (!fn() && spent < limit) { t += step; spent += step; game.tick(); } return fn(); },
    events(kind) { return sent.flatMap((x) => x.m.ev || []).filter((e) => !kind || e.k === kind); },
    fx(kind) { return sent.filter((x) => x.m.t === 'fx' && (!kind || x.m.k === kind)).map((x) => x.m); },
    /** Play a human seat properly: crack after `solve` ms, throw `aim` ms later. */
    autoplay(id, { solve = 900, aim = 250, choose = (list) => list[0] } = {}) {
      const S = game._state;
      for (const c of S.ch) {
        if (c.h !== id || S.ph !== 'play' || t < c.t0 + c.dur) continue;
        if (!c.open) { if (t - c.lockAt >= solve) game.intent({ type: 'crack', c: c.id, n: c.lk.n }, id); }
        else if (!c._openAt) c._openAt = t;
        else if (t - c._openAt >= aim) { c._openAt = 0; game.intent({ type: 'throw', c: c.id, to: choose(validTargets(game.publicState(), c.id)) }, id); }
      }
    },
    remove(id) { const i = roster.findIndex((p) => p.id === id); if (i >= 0) roster.splice(i, 1); game.rosterChanged(); },
    setConnected(id, value) { roster.find((p) => p.id === id).connected = value; },
  };
  return h;
}
