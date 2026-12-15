# Mochi Bash

A real-time sumo brawl for 2 to 8 squishy rice cakes on a steamer-lid table floating in the sky.
The pack's one 3D game.

## How to play

- Touch anywhere, drag back, let go: your mochi flings the opposite way. A longer drag is a harder
  fling and a longer breather before the next one. (Keyboard: arrows or WASD to aim, hold Space to charge.)
- Bump the others off the table. Whoever hit a mochi last before it fell gets the bash.
- The table falls apart from the outside in (tiles blush and wobble before they drop). A mallet
  slams marked spots and flattens anyone under it. If the table is down to its centre and people are
  still on it, a wind picks up.
- Pickups: the strawberry makes you big and heavy for a few seconds, the wasabi swirl makes your flings hit harder.
- Out for the round? Tap the table to flick sesame seeds that nudge whoever is still in.
- Last mochi on the table takes the round. First to the host's number of rounds (1 to 7, default 3)
  takes the match.

Solo play is the same game against three bots.

## How multiplayer works

The host's device runs the whole game; everyone else sends what they want to do and draws what the
host says. Transport is `../shared/net.mjs` (see its README).

| Direction | Channel | Message | What |
|---|---|---|---|
| guest to host | reliable | `start`, `cfg`, `again` | host-only lobby and results controls |
| guest to host | reliable | `go {a, p}` | release a fling (angle, power 0..1) |
| guest to host | reliable | `seed {x, z}` | knocked-out player flicks a seed |
| guest to host | fast | `aim {a, p}` | where you are aiming, at most every 80 ms, so others see your wind-up |
| host to all | reliable | `{t:'m', ...}` | match state: phase, round, seats, scores, who is out, round plan, standings |
| host to all | fast | `{t:'s', ...}` | physics snapshot, 20 per second: 9 integers per mochi plus mallet, pickups, wind and recent events |

- The simulation (`sim.mjs`) is a fixed 60 Hz step on the host. Guests keep a short buffer of
  snapshots and draw about 100 ms behind, interpolating between them. Your own aim arrow and charge
  ring are drawn from your own finger immediately.
- Hits, knockouts and other moments ride along in the snapshots (each carries the last few, with ids)
  so a dropped packet does not lose them. Anything that changes the score also arrives in the reliable
  match state.
- The host never trusts a message: the sender comes from the transport, values are range-checked,
  cooldowns and "are you alive" are enforced in the simulation.

### Late joins and drops

- Join during a match: you get the current state at once and watch the round; you are seated at the
  start of the next round (eight mochi at most; a bot makes room for a person).
- Connection drops or the page reloads: your seat is kept. A cautious autopilot plays your mochi
  until you are back. A reload rejoins the same room and seat by itself (the room code is kept in
  session storage for that tab).
- A player who leaves for good is removed; their mochi pops out of the current round. If fewer than
  two are left at the start of a round, the match ends with the standings so far.
- The host leaving closes the room; everyone lands on the menu with a line saying why.

## Files

- `sim.mjs` physics and round rules, `bots.mjs` bot brains, `game.mjs` match state machine and
  message formats, `view.mjs` snapshot buffer and interpolation. These four have no DOM or Three.js.
- `scene.mjs` the 3D stage, `geo.mjs` meshes, `faces.mjs` flavours and faces, `audio.mjs` synth
  sounds, `main.mjs` screens, input and wiring.
- `three.mjs` is the only place Three.js is imported from.
- `fonts/` Fredoka (SIL Open Font Licence, see `fonts/OFL.txt`).

## Tests

```
node --test party/mochi/tests/*.test.mjs
```

Covers the physics, crumbling and hazards, bots, intent validation, scoring, a full match played by
bots, late joiners, dropped and leaving players, and the snapshot round trip.

To try multiplayer on one machine, serve the repo root and open `party/mochi/?signal=local` in
several tabs of the same browser.
