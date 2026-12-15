# Quick, Quick!

A rapid-fire gauntlet of tiny challenges for 2 to 8 players, each on their own phone, all at
the same moment. Grab the toast, drop the hat on the cat, count the frogs, do the opposite
of what the bossy bird says. Every challenge lasts five to eight seconds, then a ranking is
slapped down like a freshly printed league table and the next one starts. After the last
round (worth double) somebody gets a cheap trophy.

Static files, vanilla ES modules, no build step. Open `party/quick/` from any static server.

## How to play

1. Pick a name and a sticker, then **Play solo** (you against three bots), **Host a room** or
   **Join** with a five-letter code. An invite link (`?room=CODE`) goes straight to joining.
2. In the lobby the host can add bots, pick the match length (5, 7 or 9 rounds) and how sharp
   the bots are, then press Start.
3. Each round shows a title card with one line of instructions and a 3-2-1. Then everyone
   plays the same challenge at the same instant. One thumb is enough.
4. Best result takes 10 points, then 7, 5, 4, 3, 2, 1, 1. A perfect result earns +2. Bust
   (jump the gun, pop the fish, get bonked for greed) and you score nothing. The final round
   counts double.
5. Most points takes the trophy. The host can press Play again, which returns everyone to the
   lobby with the same people.

### The ten challenges

| id | name | what you do | best result |
| --- | --- | --- | --- |
| `toast` | TOAST! | Tap when the toast pops. Not before. | fastest reaction |
| `puff` | BIG PUFF | Tap to pump the pufferfish. It pops at a hidden size. | biggest without popping |
| `hat` | HAT DROP | Tap to drop the hat on the cat walking below. | closest to the head |
| `count` | FROG COUNT | Frogs hop past among other things. How many frogs? | right answer, then fastest |
| `swipe` | BOSSY BIRD | Swipe the way the bird points. If the sign is pink, swipe the opposite way. | most right, then fastest |
| `odd` | WHO'S ODD? | Tap the one sticker that is different. Three boards. | most right, then fastest |
| `hold` | EGG TIMER | Hold to boil the egg for exactly N seconds. There is no clock. | closest to the target |
| `mash` | FEED GORB | Mash. Gorb is hungry. | most taps |
| `circle` | LASSO | Draw a perfect circle round the bug. | roundest closed loop |
| `greedy` | CAKE GREED | Everyone picks a slice size. The biggest slice that nobody else picked wins. | unique and biggest |

On desktop: Space or Enter for tap and hold challenges, arrow keys for Bossy Bird, number
keys for Frog Count and Cake Greed, the mouse for everything.

## How multiplayer works

Networking is `party/shared/net.mjs`: one host, everyone else connects to the host over
WebRTC data channels. The host's page runs the only copy of the game (`game.mjs`); every
page, the host's own included, renders what the host broadcasts.

### Fairness

A challenge never streams gameplay. The host only *schedules* it:

- The host picks the challenge id and a 32-bit seed, generates the parameters from that seed
  and broadcasts them with a start time on the shared room clock (`room.now()`) about four
  seconds ahead.
- Every phone builds the same challenge from the same parameters, converts the start time to
  its own `performance.now()` and runs the whole thing locally. Input is measured on the
  phone's own clock (pointer event timestamps), so a slow connection costs nobody a
  millisecond of reaction time.
- When a player finishes, the phone reports the raw result once. The host checks it is
  plausible before accepting it: right round, a seated human, first report only, inside the
  time window, and every number in range for that challenge (reaction not faster than a
  human, tap count possible at 16 taps a second in the time elapsed, hold time not longer
  than the time that has actually passed, and so on). The host recomputes scores itself, for
  instance the lasso roundness is recalculated from the reported stroke.
- Bots are host-side: each has a skill profile (speed, steadiness, focus, nerve, jumpiness)
  and produces a human-looking result with variance, including the occasional false start.

Because each phone runs the challenge from its parameters, a determined cheat could read the
answer out of the message. This is a party game among friends; the host stops impossible
numbers, not clever liars.

### What travels on which channel

Reliable, ordered (the default channel):

| direction | message | when |
| --- | --- | --- |
| host to all | `{t:'S', phase, settings, match}` | the full snapshot. Sent on every phase change (lobby, round scheduled, results, podium), on a settings change, and directly to anyone who joins or rejoins. A page can rebuild its whole screen from this one message. |
| host to all | `{t:'done', r, id}` | player `id` has reported for round `r` (ticks them off in the rival strip) |
| player to host | `{t:'r', r, d}` | my result for round `r`, sent once |
| player to host | `{t:'start'}`, `{t:'set', length, bots}`, `{t:'again'}` | lobby and podium controls. Ignored unless they come from the host. |
| player to host | `{t:'sync'}` | "send me the snapshot again". A safety net: a guest that has joined but has not seen a snapshot within a second asks for one. Rate limited. |

Fast, unordered, lossy (`{fast: true}`):

| direction | message | when |
| --- | --- | --- |
| player to host | `{t:'p', r, v}` | live progress 0..1 during challenges that have a race feel (mash, puff, bossy bird, who's odd), about five a second |
| host to all | `{t:'prog', r, p}` | everyone's progress for the rival strip, at most four a second and only when it changed |

Losing a fast message only makes a rival's progress bar jump; nothing depends on it.

Player identity always comes from the room (`fromId`), never from a message body. Roster,
names, avatars and connection state come from the room's own roster.

### Late joins, reloads and drops

- The room is locked (`room.lock(true)`) while a match is running, so nobody new can walk in
  mid-match. It is unlocked again in the lobby. A locked room still accepts *re*joins.
- Reload or lose signal mid-match and you land back in your seat: the page remembers the room
  code and your name and sticker for the tab (`sessionStorage`), rejoins on load, and the
  host sends the full snapshot. If the challenge is still running and you had not reported
  yet you can still play what is left of it; if you had, you see "you're in" and wait.
- A player who does not report by the round deadline (challenge end plus 1.3 s) gets the
  worst result for that round. A dropped or closed phone therefore never stalls the match:
  the round ends early when everyone *connected* has reported, and otherwise at the deadline.
- A dropped player keeps their seat and their points, shown as away, and can come back.
- While the connection is being repaired a "reconnecting" banner is shown.
- If the host leaves, the room is gone: guests get the `close` event and land on the menu
  with the reason in plain words.

### Solo

Play solo uses `room.solo()` with three bots and never touches the network, so it works on
any copy of the site, offline and inside a sandboxed frame.

## Files

| file | what |
| --- | --- |
| `index.html`, `style.css` | screens and the risograph look (paper grain, three inks, halftones) |
| `main.mjs` | UI wiring, room events, the single animation loop, input |
| `game.mjs` | the host's state machine: lobby, round scheduling, report validation, bots, scoring. Pure: clock, randomness and transport are injected. |
| `challenges.mjs` | the ten challenges as data and pure functions: `setup(rng)`, `clean(params, raw, elapsed)`, `judge(params, result)`, `bot(params, skill, rng)`, plus `rankRound` |
| `views-a.mjs`, `views-b.mjs`, `views.mjs` | what each challenge looks like and how it reads input |
| `riso.mjs`, `draw.mjs` | the canvas print toolkit: multiply inks, cached halftone tiles, misregistration, particles |
| `stickers.mjs` | SVG avatars, icons, mascot, trophy |
| `audio.mjs` | synthesised sound effects (WebAudio), remembered mute |
| `rng.mjs` | seeded random numbers |
| `fonts/` | Anton and Space Mono Bold, self-hosted, with their OFL licence texts |
| `tests/` | unit tests |

## Tests

From the repo root, with Node 20 or newer and nothing installed:

```
node --test party/quick/tests/*.test.mjs
```

`challenges.test.mjs` covers seeded generation (same seed, same challenge; parameters in
range), result validation, judging and ranking for every challenge, ties, the perfect bonus
and the double final. `game.test.mjs` drives the host state machine with a fake clock and a
fake room: scheduling, one report per player, late and implausible reports, no-shows at the
deadline, dropped players, bots, rejoin snapshots, snapshot re-requests, host-only controls and
play again.

For a quick manual multiplayer check on one machine, open
`party/quick/?signal=local` in two or three tabs of the same browser.
