# Tessera

A tile-laying game in the spirit of the classic medieval-kingdom board game, played on a 3D board that comes alive as you build it.

Draw a tile, fit it to the kingdom, and send one of your seven followers to claim the town, road, abbey or meadow on the tile you just laid. Every tile grows its own little world when it lands: walls and towers rise around towns, houses fill the streets, farms, forests and orchards spread across the meadows, travellers walk the roads, sheep graze, smoke curls from chimneys and windmills turn.

## Playing

- **Lay a tile.** Every edge must match its neighbours: town to town, road to road, meadow to meadow. Tap a glowing spot, turn the tile with ↻ (or **R**, or right-click), then press **Place** (or **Enter**).
- **Send a follower** onto the new tile, if no one already holds that feature. Tap a glowing figure, press its number key, or choose **No follower**.
- **Score.**
  - A finished town scores 2 per tile and 2 per blue shield. Its owner's flags are raised on its towers.
  - A finished road scores 1 per tile.
  - An abbey scores 9 once all eight neighbours are filled.
  - Followers come home when their feature is finished. Whoever has the most followers in a feature takes the points, and ties share them.
- **At the end:**
  - An unfinished town scores 1 per tile and shield, and an unfinished road 1 per tile.
  - An unfinished abbey scores 1 plus each neighbour.
  - Meadow farmers score 3 for every finished town their meadow touches.

Up to five seats, each played by a person at this screen or by a bot (Easy, Steady or Cunning). Tap a seat's colour square to pick any colour for it. Colours too close to another seat's are turned down so pieces stay easy to tell apart. The turn order is drawn at random for each game. Everyone lays the same number of tiles: the few tiles that don't divide evenly stay in the box, and a tile that fits nowhere goes back under the bag. The game saves after every turn, so you can close the page and continue later.

## The River

Tick **The River** before you begin (or, online, the host ticks it in the lobby) to open with a river of twelve tiles:

- The spring is the first tile on the board. The other river tiles are drawn and laid first, and the lake is always the last of them. Then the rest of the land is drawn as usual, its usual starting tile shuffled in.
- Each river tile must carry the river on from where it ends, water against water. The river may not bend the same way twice in a row, so it can never turn back into itself.
- Nobody may stand in the water. The river splits meadows; a bridge carries a road across it. Towns, roads, the riverside abbey and meadows on river tiles score as usual.
- The river's tiles are ordinary turns. With equal turns, everyone still lays the same number of tiles over the whole game (river and land together).

The twelve tiles: spring, lake, two straight stretches, two bends, a bridge, a bend beside a road, towns on both banks, a bend round a town, a riverside abbey, and a riverside town.

## Playing online

Each player can use their own device.

- **Host a table.** Write your name and press **Host a table**. Share the five-letter code, or the invite link, with your friends. Add bots to fill empty seats, then press **Begin the kingdom**.
- **Colours.** In the lobby, tap your colour square to pick any colour. The host also picks the bots' colours.
- **Join a table.** Open the invite link, or type the code, write your name and press **Join**.
- **If someone drops out,** their seat waits for them. Reloading the page and joining again puts them back in their seat. The host can also let a bot play for them until they return.
- **If the host reloads,** they can press **Reopen your table** to carry on with the same code. Everyone else presses **Rejoin**.

## Looking around

- Drag to move.
- Right-drag, **Q / E** or two fingers to turn and tilt.
- Scroll or pinch to zoom.
- **V** cycles Tabletop, Map, Street and Cinematic views.
- **T** cycles the sky: day, golden hour, night (lit windows, lanterns and fireflies) or a full day–night cycle.
- **F** returns to the last tile.
- Clouds and birds can each be turned off on the title screen or in the ☰ menu, which also helps slower devices.

## Themes

Pick a look under **Theme** on the setup screen, or from the ☰ menu mid-game (the board redraws in place; online, only your own screen changes).

- **Kingdom**: green meadows, red roofs, a summer sea, sheep and fireflies, and the classic follower.
- **Frost**: deep snow, Falu-red houses under snowy roofs, frosted pine woods, frozen ponds with skaters, snowmen and reindeer, an icy sea with drifting floes, falling snow, the northern lights at night, and a hooded traveller for a follower.

## Code

Plain ES modules, no build step.

- `src/tiles.mjs`: the 72-tile land and the 12 river tiles. Each tile's towns, roads, abbey and water are described once. Meadows, ports, edges and follower spots are derived by rasterising those shapes, so the rules and the painted artwork can never disagree.
- `src/game.mjs`: the deterministic rules engine (union-find over features, scoring, final scoring). A seed and the action list replay a saved game exactly.
- `src/room.mjs`: the online table. The host's browser keeps the seats, the seed and the action list, checks each move with the rules engine and runs the bots. Everyone else rebuilds the same kingdom from the seed and the actions.
- `src/net.js`: connects `room.mjs` to the site's shared WebRTC star (`js/starGameHost.js`, `js/guest.js`). Firebase carries only the handshake. Moves go over WebRTC data channels.
- `src/ai.mjs`: the bots. They simulate every placement and follower choice, then value each player's likely final score.
- `src/world.js`, `src/life.js`, `src/camera.js`, `src/art.js`: the Three.js stage, the growing life on each tile, the orbit camera, and the procedural tile faces.
- `src/themes.mjs`: every theme's palette, sky keyframes, piece and effects. Add a theme here and it appears in both pickers.
- `tests/`: `node --test tessera/tests/*.test.mjs`

Three.js is included locally under its MIT license in `vendor/LICENSE`.
