# Bad Portraits

A drawing game about each other, set in a museum that takes itself far too seriously.
3 to 8 players; resident artists (bots) fill empty easels up to three seats, and all of them in solo.

## How to play

1. Each round one player is the **Muse**. The Muse changes every round.
2. Everyone gets the same card from the deck ("as a pirate", "after seeing the restaurant bill", ...) and
   has 30, 45 or 60 seconds to paint the Muse that way. The Muse paints a self-portrait to the same card.
3. **The exhibition**: each canvas is unveiled unsigned, with a pompous title, a medium and a critic's line.
   A blank canvas hangs anyway, stamped "Unfinished Masterpiece".
4. **The vote**: pick a favourite, never your own. The Muse's vote counts double.
5. **The verdict**: signatures appear. 100 points per vote, 200 for the Muse's, and the round winner takes a
   rosette worth 50. Ties go to the Muse's pick, then to the most voters.
6. After the last round the winners hang in the permanent collection and the podium is filled.

The host picks the number of rounds (capped so a match stays around ten minutes) and the painting time.

Painting: one finger or the mouse. Ten colours, three brushes, undo, and wipe (asks first).
Keyboard: `1`-`0` colours, `[` `]` brush, `Z` undo.

## How multiplayer works

Everything goes through `party/shared/net.mjs`; the host's browser is the referee (`game.mjs`) and guests
only send intents. Identity is always the transport's `fromId`.

**Everything is on the reliable channel. The fast channel is not used**: a stroke is drawn locally while the
finger moves, and a painting crosses the network once, when it is finished.

| Direction | Message | When |
| --- | --- | --- |
| guest to host | `settings`, `start`, `again`, `skip` | host only, checked by id |
| guest to host | `submit { strokes }` | once per round, at Done or when the clock runs out |
| guest to host | `vote { k }` | once per round, never for your own canvas |
| host to all | `state` | every phase change: phase, round, cast, scores, Muse, card, shared-clock deadlines |
| host to all | `piece` | one per canvas when the exhibition opens (strokes, title, review; no author) |
| host to one | `you` | which canvas is yours and what you voted, so a reload cannot vote twice |
| host to all | `wall` | the winning canvases, at the closing ceremony |

Paintings are vectors: every stroke is a short string (colour and brush in one character, points on a
4096 grid at four characters each), simplified while you draw and capped at 240 strokes, 160 points a
stroke and 2,400 points a painting. The worst case is about 10.6 KB, so the default 64 KB guest message cap
is kept. The host validates every submission and replays it at any size.

All timing is `room.now()` deadlines sent in `state`, so every screen counts down to the same instant.

**Late joins.** The room is locked while a match runs; a new guest is let in when it is back in the lobby.

**Drops and reloads.** A seat is kept. A guest who reloads rejoins on its own, gets a full snapshot
(state, the round's canvases, its own vote, the wall) and finds its half-finished painting restored from
session storage. Nobody waits for an absent player: the painting and voting deadlines carry on, and
whatever was handed in hangs (or the unfinished stamp does). If the Muse's turn falls on someone absent it
passes to the next player. A player removed for good keeps their line in the ledger, and a resident artist
is seated if fewer than three remain. If the host leaves, guests return to the menu with the reason shown.

## Tests

```
node --test party/portraits/tests/*.test.mjs
```

Covers the stroke codec and budget, the deck, the bot painter and bot voting, plaques, scoring, and the
whole match flow (settings, submissions, deadlines, drops, rejoin snapshots, play again) with a fake clock.

## Files

- `strokes.mjs`, `deck.mjs`, `bots.mjs`, `sitters.mjs`, `plaques.mjs`, `scoring.mjs`, `game.mjs`: pure rules, no DOM.
- `easel.mjs`, `paint.mjs`: the drawing tool and the stroke renderer.
- `decor.mjs`, `style.css`: frames, wallpaper, parquet, cameos and rosettes, all generated.
- `sound.mjs`: synthesised sounds. `main.mjs`: screens and wiring.
- `fonts/`: Playfair Display, self-hosted under the SIL Open Font License (`fonts/OFL.txt`).
