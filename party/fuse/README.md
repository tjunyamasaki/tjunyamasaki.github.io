# Short Fuse

Frantic hot potato for 3 to 8 players in one room, each on their own phone.
One player holds a live charge with a hidden fuse. To get rid of it you crack a
tiny lock that only you can see, then flick the charge at somebody else.
Whoever is holding it when it blows loses a life. Last one standing wins.

Open `party/fuse/` on the site. **Play solo** works offline against the house
bots; **Host** gives a five-character code and an invite link for everyone else.

## How to play

1. Everyone sits on a ring, you at the bottom. A roulette picks who starts.
2. When the charge lands on you a lock appears in the middle of the ring. There
   are five kinds and they rotate: tap the numbered nodes in order, trace a
   zigzag, stop a spinner in the gap, turn a wheel to its mark, flip the
   switches up. A wrong move jams the lock for half a second (and everyone sees
   it).
3. Lock open: drag from the charge toward a player and let go, or just tap
   them. Aim is a generous cone and the target lights up before you release.
   On a keyboard: arrows pick a target, Enter throws, Space stops the spinner,
   1-4 flip switches.
4. The fuse length is random and hidden. The hiss, the ticking and the sparks
   only track how long it has been burning. A charge in the air never blows:
   it goes off in the catcher's hands.
5. No lives left and you are out, but you can heckle: send a taunt or shake the
   ring (cosmetic, rate limited).

Each round announces one modifier before the countdown: Clean Run (round one),
No Return, Twin Charge, Hair Trigger, Masked, Carousel, Deadbolt, Close
Quarters. The host picks lives (1 to 4) and fuse length in the lobby and can add
or remove bots; the ring is always filled to at least three. Bots give up
their seats when people arrive, and everyone in the ring gets a different sigil
(you keep the one you picked unless someone earlier in the room has it).

## Files

| File | What it is |
| --- | --- |
| `game.mjs` | Authoritative rules, modifiers, bots. Pure: no DOM, time and randomness injected |
| `locks.mjs` | Lock generation from `(kind, seed)` and the lock state machines. Pure |
| `main.mjs` | Screens, room wiring, frame loop |
| `stage.mjs` | Canvas scene and input: ring, charges, locks, aiming, explosions |
| `lockui.mjs`, `gfx.mjs`, `vfont.mjs`, `sigils.mjs` | Lock art, glow/particle kit, stroke font, player sigils |
| `audio.mjs` | All sound, synthesised with WebAudio |
| `fonts/` | Oxanium (SIL Open Font License, see `fonts/OFL.txt`) |
| `tests/` | `node --test party/fuse/tests/*.test.mjs` |

## Multiplayer

Built on `party/shared/net.mjs`: the host's browser runs `game.mjs`; guests
send intents and render what the host publishes.

**Host owns:** who holds each charge, the fuse deadlines, lock assignments,
lives, the modifier and all timing. A fuse deadline is never sent to anyone
before it fires. What guests can see is only "how long has it been burning"
(`tL`, `span`).

**Reliable channel (everything that matters):**

- Host to all: `{ t: 's', s, ev }`. `s` is the full public snapshot (phase,
  seats, lives, charges with holder / thrower / flight start `t0` on the shared
  clock / lock kind and seed), `ev` lists what just happened (`intro`, `live`,
  `throw`, `crack`, `boom`, `tally`, `results`) for one-shot sound and effects.
  Events are sparse (a pass every second or two), so every message carries the
  whole state and a missed one can never desync a screen.
- Host to one player: `{ t: 'no', c }` when a throw is refused, so the
  thrower's optimistic launch snaps back.
- Player to host: `crack { c, n }`, `throw { c, to }`, `fumble { c }`,
  `taunt { g }`, `shake`, and for the host `start`, `again`, `set`, `bot`,
  `kick` (lobby only).

**Fast channel (cosmetic only, fine to lose):** `{ t: 'fx', k }` with `k` one
of `taunt`, `shake`, `fumble`, `flare`.

**Validation.** Identity is always the connection's id. A `crack` counts only
from the real holder, after the charge has landed, for the current lock number,
and not faster than a human could do it. A `throw` needs the lock open and a
target that is alive and allowed by the modifier (`validTargets` in `game.mjs`,
the same function the client uses to light up seats). The host stamps the
flight with `room.now()`; every screen draws the same arc from that timestamp.
The thrower starts the arc immediately and reconciles when the host answers.

**Late joins.** The room is locked while a match runs, so new players are
refused until the next lobby. Anyone seated gets the full snapshot on `join`
and `rejoin`.

**Reloads and drops.** A guest keeps `{ code, name, avatar }` in
`sessionStorage`; after a reload the page rejoins by itself and lands back in
its seat (the shared layer keeps the seat by a per-tab token). A dropped player
keeps their seat and lives. If they are holding a charge it keeps burning and
blows on them (capped at 3.5 s so the ring never waits long). An idle player
simply eats the blast. A player who leaves on purpose is out; a charge they held
drops to someone else. If that leaves one player, the match ends.
A match seats only the people connected when it starts; someone still shown as
lost in the lobby sits it out, and the host can remove them with the cross next
to their name.

**Host leaves.** The room closes; guests return to the menu with the reason
shown. There is no host migration.

## Tests

```
node --test party/fuse/tests/*.test.mjs
```

Covers lock generation and solving, intent validation, fuse secrecy, every
modifier, explosions and elimination, bots (timing, fumbles, spite), dropped
and departing players, heckle rate limits, and full simulated matches.

For browser checks, `globalThis.__fuse` exposes `{ room, stage, game, view,
screen, frames, running }` (`game` is only set on the host). Add `?signal=local` to play multiplayer between tabs of one
browser without Firebase.
