# Don't Wake Grumbo

A press-your-luck game of greed and blame for 2 to 8 players, in a cut-paper
storybook. Grumbo, a large and rumpled landlord of a monster, is asleep on his
hoard of jam tarts. Everybody wants them.

## How to play

- A game is 6, 8 or 10 rounds (the host picks; 8 by default, about three minutes).
- Each round everyone chooses **secretly and at the same time**: grab 1 to 5
  treats into your sack, or tiptoe **home** and bank the sack. You have about
  twelve seconds. If you choose nothing, you go home (the safe default).
- Then the page turns and the round plays out: hands sneak in one by one, the
  greediest last. Grabbing is noisy, and bigger grabs are louder than they are
  rewarding.
- You never see a number for how close Grumbo is to waking. You watch him:
  slow snores and a nose bubble, a twitching ear, a flicking tail, one eye
  cracking open.
- If the round's noise wakes him, the **greediest hand** that round (all of
  them, if tied) loses its whole sack. Banked treats are always safe. He
  grumbles and settles into a deeper sleep.
- Two tricks, each once per game, one per round, played along with your move:
  - **Lullaby**: soaks up some of this round's noise.
  - **Blame**: pin it on another thief. If he wakes this round, they lose their
    sack too, and you cannot be caught for greed. Wasted if they went home.
- The **last round is dawn**: everything is louder, and whoever still holds a
  sack when it ends gets away with it (it is banked). Until then, treats in a
  sack are worth nothing.
- Biggest bank wins. Ties share the crown.

Solo play fills the table with three bots. Bots have temperaments that show:
cautious ones bank early, greedy ones take five, vengeful ones blame whoever
got them caught, copycats do what the leader just did.

## Files

| file | what it is |
| --- | --- |
| `tuning.mjs` | every gameplay and pacing number, in one place |
| `rules.mjs` | pure rules: match state, validating choices, resolving a round |
| `bots.mjs` | bot temperaments and their choices |
| `script.mjs` | turns a resolved round into the ordered reveal script and captions |
| `game.mjs` | the host's controller: phases, deadlines, secrecy, snapshots |
| `sim.mjs` | headless simulator and tuning report |
| `paper.mjs`, `art.mjs` | the cut-paper toolkit and all the artwork (generated SVG) |
| `scene.mjs` | the cave: lays out the paper layers and plays reveal steps |
| `audio.mjs` | synthesised sound (WebAudio), no audio files |
| `main.mjs`, `index.html`, `style.css` | screens and wiring to `party/shared/net.mjs` |
| `fonts/` | Fraunces (SIL Open Font Licence, see `fonts/OFL.txt`), self-hosted |

Nothing is fetched from another host at runtime. There is no build step.

## How multiplayer works

The game uses the shared room layer (`party/shared/net.mjs`) and is
host-authoritative. Only the host's page runs `rules.mjs` / `game.mjs`; every
screen, the host's included, draws from what the host sends.

Everything travels on the **reliable** channel. Nothing in this game is
frequent enough to want the lossy one.

**Guest to host (intents)**

- `{type:'choose', round, grab, trick, target}`: your secret move. The host
  validates it (`cleanChoice`), stores it, and never rebroadcasts it. The
  sender is identified by the connection, not by anything in the message.
- `{type:'settings'|'start'|'again'|'lobby'}`: host-only controls, ignored from
  anybody else.

**Host to everyone (state)**

- One kind of message: a full snapshot `{t:'snap', phase, settings, seats,
  view, stats, ...}`. `view` is the public table (round, each sack and bank,
  which tricks are spent, Grumbo's mood 0 to 3). His hidden sleep depth is
  never in it.
- During the choosing phase the snapshot carries the deadline on the shared
  clock and the list of who has **locked in**, never what they chose.
- The reveal is one snapshot holding the complete ordered script (every step
  with its offset and duration, and the caption text) plus `startAt` on the
  shared clock (`room.now()`). Every phone plays the same script against the
  same clock, so they stay in step without any further messages.
- Results are part of the last snapshot.

**Host to one player**

- `{t:'mine', round, choice}`: your own locked-in move, echoed back only to
  you, so your screen can show it (and show it again after a reload).

**Late joins, reloads and drops**

- The room is locked while a match runs, so new people cannot join mid-match;
  they can join once the host is back in the lobby. Seats are capped at 8
  (humans plus bots).
- A guest who reloads or loses connection mid-match keeps their seat: the page
  remembers the room code for that tab (`sessionStorage`), rejoins, and the
  host sends the current snapshot. In the middle of a reveal the page jumps
  straight to the right step (`stateAt` in `script.mjs`) and carries on from
  there. In the choosing phase a move already locked in stays locked in.
- A guest who is gone is shown greyed out. Each round they simply go home (the
  safe default), and the round does not wait for them: once every connected
  human and every bot has locked in, the reveal starts early.
- If the host leaves, the room is over; guests land on the menu with the
  reason.
- When the tab is hidden, animations and sound pause; on return the page
  redraws from the latest snapshot and the shared clock.

## Tests and the simulator

```
node --test party/grumbo/tests/*.test.mjs
```

60 tests cover the rules, the reveal script, the bots, the host controller
(with a fake clock and fake network: secrecy, deadlines, drops, rejoin) and the
tuning targets.

The tuning targets are checked by playing thousands of bot games headlessly
(`tests/sim.test.mjs`) at 2, 3, 4, 5, 6 and 8 players:

- Grumbo wakes 2 to 4 times in a typical game;
- always grabbing five and always banking early both lose to the mixed table;
- the leader with two rounds to go usually does not have it sewn up.

For the full report:

```
node party/grumbo/sim.mjs            # every table size
node party/grumbo/sim.mjs 4000 4     # 4000 games, 4 players
```

To change how the game plays, edit `tuning.mjs`, then run the tests and read
the report.

## Trying multiplayer on one machine

Serve the repo root (`python3 -m http.server 8100 --bind 127.0.0.1`) and open
`http://127.0.0.1:8100/party/grumbo/?signal=local` in two or three tabs of the
same browser. `?signal=local` uses the shared layer's in-browser signalling, so
no server is needed. Host in one tab, join with the code in the others.
