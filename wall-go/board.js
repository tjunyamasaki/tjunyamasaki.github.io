// SVG board. Pieces are kept between renders so they slide; the rest is redrawn.
import { CELLS, DIRS, SIZE, edge, regions } from "./rules.mjs";

const NS = "http://www.w3.org/2000/svg";
const CELL = 100;
const GAP = 16;
const PITCH = CELL + GAP;
const PAD = 16;
const EXTENT = PAD * 2 + SIZE * CELL + (SIZE - 1) * GAP;

const at = (cell) => ({
  x: PAD + (cell % SIZE) * PITCH,
  y: PAD + Math.floor(cell / SIZE) * PITCH,
});

function make(tag, attrs, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent?.append(node);
  return node;
}

function wallRect(slot) {
  const { x, y } = at(Number(slot.slice(1)));
  return slot[0] === "h"
    ? { x: x - 5, y: y + CELL + 1, width: CELL + 10, height: GAP - 2 }
    : { x: x + CELL + 1, y: y - 5, width: GAP - 2, height: CELL + 10 };
}

const place = (cell) => `row ${Math.floor(cell / SIZE) + 1}, column ${(cell % SIZE) + 1}`;
const SIDE = ["above", "to the right", "below", "to the left"];

export function createBoard(svg) {
  svg.setAttribute("viewBox", `0 0 ${EXTENT} ${EXTENT}`);
  const layers = {};
  for (const name of ["cells", "walls", "targets", "pieces", "taps"]) {
    layers[name] = make("g", { class: `layer-${name}` }, svg);
  }
  let pieceNodes = [];
  let pieceKey = "";

  function tappable(node, label, run) {
    node.setAttribute("role", "button");
    node.setAttribute("tabindex", "0");
    node.setAttribute("aria-label", label);
    node.addEventListener("click", run);
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      run();
    });
  }

  /**
   * view: { colors, names, placing, movable, selected, dests, target, sides,
   *         breakChoices } and callbacks onCell, onPiece, onDest, onSide, onBreak.
   */
  return function draw(state, view) {
    const owner = new Array(CELLS).fill(-1);
    if (state.phase === "play" || state.phase === "done") {
      for (const region of regions(state)) {
        if (region.owners.length === 1) region.cells.forEach((c) => (owner[c] = region.owners[0]));
      }
    }
    for (const name of ["cells", "walls", "targets", "taps"]) layers[name].replaceChildren();

    for (let cell = 0; cell < CELLS; cell++) {
      make("rect", { ...at(cell), width: CELL, height: CELL, rx: 7, class: "cell" }, layers.cells);
      if (owner[cell] >= 0) {
        make("rect", { ...at(cell), width: CELL, height: CELL, rx: 7, class: "owned", fill: view.colors[owner[cell]] }, layers.cells);
      }
    }

    const last = state.last;
    if (last && last.to != null) {
      const { x, y } = at(last.from ?? last.to);
      make("rect", { x: x + 5, y: y + 5, width: CELL - 10, height: CELL - 10, rx: 5, class: "trail" }, layers.cells);
    }
    for (const [slot, seat] of Object.entries(state.walls || {})) {
      if (slot === view.broken) continue;
      const fresh = last?.wall === slot;
      make("rect", { ...wallRect(slot), rx: 5, class: fresh ? "wall fresh" : "wall", fill: view.colors[seat] }, layers.walls);
    }

    const pieces = state.pieces || [];
    const key = pieces.map((p) => `${p.owner}${p.type}`).join();
    if (key !== pieceKey) {
      pieceKey = key;
      layers.pieces.replaceChildren();
      pieceNodes = pieces.map((piece) => {
        const node = make("g", { class: "piece" }, layers.pieces);
        const body =
          piece.type === "square"
            ? make("rect", { x: 19, y: 19, width: 62, height: 62, rx: 9 }, node)
            : make("circle", { cx: 50, cy: 50, r: 34 }, node);
        body.setAttribute("fill", view.colors[piece.owner]);
        body.setAttribute("class", "body");
        make("text", { x: 50, y: 62, "text-anchor": "middle" }, node).textContent = view.names[piece.owner];
        return node;
      });
    }
    pieces.forEach((piece, i) => {
      const cell = i === view.selected && view.target != null ? view.target : piece.cell;
      const { x, y } = at(cell);
      pieceNodes[i].style.transform = `translate(${x}px, ${y}px)`;
      pieceNodes[i].classList.toggle("is-movable", view.movable.has(i));
      pieceNodes[i].classList.toggle("is-selected", i === view.selected);
      if (view.movable.has(i) && view.target == null) {
        const hit = make("rect", { ...at(piece.cell), width: CELL, height: CELL, rx: 7, class: "hit" }, layers.taps);
        tappable(hit, `Your ${state.variant === 2 ? `${piece.type} ` : ""}piece, ${place(piece.cell)}`, () => view.onPiece(i));
      }
    });

    if (view.placing) {
      const taken = new Set(pieces.map((p) => p.cell));
      for (let cell = 0; cell < CELLS; cell++) {
        if (taken.has(cell)) continue;
        const hit = make("rect", { ...at(cell), width: CELL, height: CELL, rx: 7, class: "hit placeable" }, layers.taps);
        tappable(hit, `Place on ${place(cell)}`, () => view.onCell(cell));
      }
    }

    for (const [cell, needsBreak] of view.dests) {
      const { x, y } = at(cell);
      make("circle", { cx: x + 50, cy: y + 50, r: 17, class: needsBreak ? "dest breaks" : "dest" }, layers.targets);
      if (pieces[view.selected]?.cell === cell) continue; // tapping the piece itself handles "stay"
      const hit = make("rect", { x, y, width: CELL, height: CELL, rx: 7, class: "hit" }, layers.taps);
      tappable(hit, `Move to ${place(cell)}${needsBreak ? ", breaking a wall" : ""}`, () => view.onDest(cell));
    }

    for (const slot of view.breakChoices) {
      make("rect", { ...wallRect(slot), rx: 5, class: "choice" }, layers.targets);
      const box = wallRect(slot);
      const hit = make("rect", { x: box.x - 18, y: box.y - 18, width: box.width + 36, height: box.height + 36, class: "hit" }, layers.taps);
      tappable(hit, "Break this wall", () => view.onBreak(slot));
    }

    if (view.target != null) {
      for (const dir of DIRS) {
        const slot = edge(view.target, dir);
        if (!view.sides.includes(slot)) continue;
        make("rect", { ...wallRect(slot), rx: 5, class: "slot", stroke: view.colors[state.turn], fill: view.colors[state.turn] }, layers.targets);
        // Generous touch area: the wall plus most of the neighbouring square.
        const { x, y } = at(view.target);
        const box = [
          { x: x - 5, y: y - 88, width: 110, height: 104 },
          { x: x + 84, y: y - 5, width: 104, height: 110 },
          { x: x - 5, y: y + 84, width: 110, height: 104 },
          { x: x - 88, y: y - 5, width: 104, height: 110 },
        ][dir];
        tappable(make("rect", { ...box, class: "hit" }, layers.taps), `Build the wall ${SIDE[dir]}`, () => view.onSide(slot));
      }
    }
  };
}
