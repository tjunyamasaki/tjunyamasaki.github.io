// SVG board and pieces. Light always comes from the top left. Pieces are kept
// between renders so they slide; everything else is redrawn.
import { CELLS, DIRS, SIZE, edge, regions } from "./rules.mjs";

const NS = "http://www.w3.org/2000/svg";
const CELL = 100;
const GAP = 18;
const PITCH = CELL + GAP;
const PAD = 40;
const EXTENT = PAD * 2 + SIZE * CELL + (SIZE - 1) * GAP;

// Seat colours: lit edge, face, shaded side, and the engraved mark.
export const SEATS = [
  { light: "#ff8a73", face: "#df3d2b", side: "#8e1d12", mark: "#fff1ec" },
  { light: "#7fb0ff", face: "#2468dc", side: "#123f8f", mark: "#eef4ff" },
  { light: "#ffdd7a", face: "#f0ab12", side: "#9a6500", mark: "#3a2500" },
  { light: "#6b7280", face: "#2b2f38", side: "#0c0e12", mark: "#f3f4f6" },
];
// A shape as well as a colour, so seats can be told apart without colour vision.
const MARKS = [
  "M50 38a12 12 0 1 0 .01 0z",
  "M36 50H64",
  "M50 36L63 60H37z",
  "M39 39L61 61M61 39L39 61",
];

let uid = 0;
const place = (cell) => `row ${Math.floor(cell / SIZE) + 1}, column ${(cell % SIZE) + 1}`;
const SIDE = ["above", "to the right", "below", "to the left"];
const at = (cell) => ({ x: PAD + (cell % SIZE) * PITCH, y: PAD + Math.floor(cell / SIZE) * PITCH });

function make(tag, attrs, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent?.append(node);
  return node;
}

function drawToken(parent, seat, type) {
  const { light, face, side, mark } = SEATS[seat];
  if (type === "square") {
    make("rect", { x: 23, y: 27, width: 66, height: 64, rx: 12, class: "cast" }, parent);
    make("rect", { x: 18, y: 19, width: 64, height: 68, rx: 12, fill: side }, parent);
    make("rect", { x: 18, y: 16, width: 64, height: 63, rx: 12, fill: light }, parent);
    make("rect", { x: 20.5, y: 19, width: 61.5, height: 60, rx: 10.5, fill: face }, parent);
    make("rect", { x: 28, y: 25.5, width: 45, height: 45, rx: 6, class: "rim", stroke: light }, parent);
  } else {
    make("ellipse", { cx: 57, cy: 60, rx: 35, ry: 33, class: "cast" }, parent);
    make("circle", { cx: 50, cy: 54, r: 35, fill: side }, parent);
    make("circle", { cx: 50, cy: 47, r: 35, fill: light }, parent);
    make("circle", { cx: 51, cy: 48.4, r: 33.8, fill: face }, parent);
    make("circle", { cx: 50.5, cy: 48, r: 25.5, class: "rim", stroke: light }, parent);
  }
  make("path", { d: MARKS[seat], class: "mark", stroke: mark, transform: "translate(0.5 -2)" }, parent);
}

/** A piece on its own, for lists. */
export function token(seat, type = "round") {
  const svg = make("svg", { viewBox: "8 6 88 88", class: "token", "aria-hidden": "true" });
  drawToken(svg, seat, type);
  return svg;
}

function slotRect(slot) {
  const { x, y } = at(Number(slot.slice(1)));
  return slot[0] === "h"
    ? { x: x - 7, y: y + CELL + 1, width: CELL + 14, height: GAP - 2 }
    : { x: x + CELL + 1, y: y - 7, width: GAP - 2, height: CELL + 14 };
}

function drawWall(parent, slot, seat, fresh) {
  const box = slotRect(slot);
  const { light, face, side } = SEATS[seat];
  const g = make("g", { class: `wall ${slot[0]}${fresh ? " fresh" : ""}` }, parent);
  make("rect", { ...box, x: box.x + 6, y: box.y + 8, rx: 4, class: "cast" }, g);
  make("rect", { ...box, y: box.y + 2, rx: 4, fill: side }, g);
  make("rect", { ...box, y: box.y - 5, rx: 4, fill: light }, g);
  make("rect", { x: box.x + 1.6, y: box.y - 3, width: box.width - 1.6, height: box.height - 2, rx: 3.2, fill: face }, g);
}

export function createBoard(svg) {
  const id = `b${++uid}`;
  svg.setAttribute("viewBox", `0 0 ${EXTENT} ${EXTENT}`);
  const defs = make("defs", {}, svg);
  const gradient = (name, from, to) => {
    const g = make("linearGradient", { id: `${id}-${name}`, x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    make("stop", { offset: 0, "stop-color": from }, g);
    make("stop", { offset: 1, "stop-color": to }, g);
  };
  gradient("frame", "#4a2a24", "#2a1412");
  gradient("bed", "#8d8377", "#a1978a");
  make("rect", { width: EXTENT, height: EXTENT, rx: 26, fill: `url(#${id}-frame)` }, svg);
  make("rect", { x: 1.5, y: 1.5, width: EXTENT - 3, height: EXTENT - 3, rx: 25, class: "frame-edge" }, svg);
  make("rect", { x: PAD - 16, y: PAD - 16, width: EXTENT - PAD * 2 + 32, height: EXTENT - PAD * 2 + 32, rx: 12, fill: "#1a0a09" }, svg);
  make("rect", { x: PAD - 13, y: PAD - 13, width: EXTENT - PAD * 2 + 26, height: EXTENT - PAD * 2 + 26, rx: 10, fill: `url(#${id}-bed)` }, svg);
  const tiles = make("g", {}, svg);
  for (let cell = 0; cell < CELLS; cell++) {
    const { x, y } = at(cell);
    make("rect", { x, y: y + 3, width: CELL, height: CELL, rx: 7, fill: "#6f665b" }, tiles);
    make("rect", { x, y, width: CELL, height: CELL, rx: 7, fill: "#fffdf8" }, tiles);
    // Slightly different stones, always the same ones.
    make("rect", { x: x + 1.5, y: y + 1.5, width: CELL - 1.5, height: CELL - 1.5, rx: 6, fill: ["#e6e0d6", "#e2dbd0", "#e9e4db"][(cell * 7 + (cell >> 2)) % 3] }, tiles);
  }
  const layers = {};
  for (const name of ["land", "targets", "walls", "pieces", "choices", "taps"]) {
    layers[name] = make("g", { class: `layer-${name}` }, svg);
  }
  let nodes = [];
  let pieceKey = "";

  function tap(box, label, run, extra = "") {
    const node = make("rect", { ...box, class: `hit ${extra}`, role: "button", tabindex: 0, "aria-label": label }, layers.taps);
    node.addEventListener("click", run);
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      run();
    });
  }
  const full = (cell) => ({ ...at(cell), width: CELL, height: CELL, rx: 7 });

  /**
   * view (all optional): { placing, movable, selected, dests, target, broken, sides,
   * breakChoices } with callbacks onCell, onPiece, onDest, onSide, onBreak.
   */
  return function draw(state, view = {}) {
    const { movable = new Set(), selected = -1, dests = new Map(), target = null, sides = [], breakChoices = [] } = view;
    const color = (seat) => state.players[seat].color;
    for (const name of ["land", "targets", "walls", "choices", "taps"]) layers[name].replaceChildren();

    const done = state.phase === "done";
    layers.land.classList.toggle("reveal", done);
    if (state.phase === "play" || done) {
      for (const region of regions(state)) {
        if (region.owners.length !== 1) continue;
        const fill = SEATS[color(region.owners[0])].face;
        region.cells.forEach((cell, i) => {
          const node = make("rect", { ...full(cell), fill, class: "owned" }, layers.land);
          if (done) node.style.animationDelay = `${i * 22}ms`;
        });
      }
    }

    const last = state.last;
    if (last?.from != null && last.from !== last.to) {
      const { x, y } = at(last.from);
      make("circle", { cx: x + 50, cy: y + 50, r: 30, class: "trail" }, layers.targets);
    }
    for (const [slot, seat] of Object.entries(state.walls || {})) {
      if (slot !== view.broken) drawWall(layers.walls, slot, color(seat), last?.wall === slot);
    }

    const pieces = state.pieces || [];
    const key = pieces.map((p) => `${color(p.owner)}${p.type}`).join();
    if (key !== pieceKey) {
      const old = nodes;
      const grew = pieceKey && key.startsWith(pieceKey);
      pieceKey = key;
      nodes = pieces.map((piece, i) => {
        if (grew && old[i]) return old[i];
        const node = make("g", { class: "piece" }, null);
        const ring = piece.type === "square" ? ["rect", { x: 11, y: 9, width: 78, height: 84, rx: 18 }] : ["ellipse", { cx: 50, cy: 50.5, rx: 42, ry: 44 }];
        make(ring[0], { ...ring[1], class: "halo" }, node);
        const body = make("g", { class: "body" }, node);
        drawToken(body, color(piece.owner), piece.type);
        return node;
      });
      layers.pieces.replaceChildren(...nodes);
    }
    pieces.forEach((piece, i) => {
      const { x, y } = at(i === selected && target != null ? target : piece.cell);
      nodes[i].style.transform = `translate(${x}px, ${y}px)`;
      nodes[i].classList.toggle("is-movable", movable.has(i) && selected < 0);
      nodes[i].classList.toggle("is-selected", i === selected);
      if (movable.has(i) && target == null) {
        tap(full(piece.cell), `Your ${state.variant === 2 ? `${piece.type} ` : ""}piece, ${place(piece.cell)}`, () => view.onPiece(i));
      }
    });

    if (view.placing) {
      const taken = new Set(pieces.map((p) => p.cell));
      for (let cell = 0; cell < CELLS; cell++) {
        if (!taken.has(cell)) tap(full(cell), `Place on ${place(cell)}`, () => view.onCell(cell), "placeable");
      }
    }

    for (const [cell, needsBreak] of dests) {
      if (pieces[selected]?.cell === cell) continue; // tapping the piece itself means "stay"
      make("rect", { ...full(cell), class: needsBreak ? "dest breaks" : "dest" }, layers.targets);
      const { x, y } = at(cell);
      make("circle", { cx: x + 50, cy: y + 50, r: 13, class: needsBreak ? "pip breaks" : "pip" }, layers.targets);
      tap(full(cell), `Move to ${place(cell)}${needsBreak ? ", breaking a wall" : ""}`, () => view.onDest(cell));
    }

    for (const slot of breakChoices) {
      const box = slotRect(slot);
      make("rect", { x: box.x - 4, y: box.y - 9, width: box.width + 8, height: box.height + 14, rx: 8, class: "choice" }, layers.choices);
      tap({ x: box.x - 18, y: box.y - 18, width: box.width + 36, height: box.height + 36 }, "Break this wall", () => view.onBreak(slot));
    }

    if (target != null) {
      for (const dir of DIRS) {
        const slot = edge(target, dir);
        if (!sides.includes(slot)) continue;
        const { face, side } = SEATS[color(state.turn)];
        make("rect", { ...slotRect(slot), rx: 4, class: "slot", fill: face, stroke: side }, layers.choices);
        // Generous touch area: the wall plus most of the neighbouring square.
        const { x, y } = at(target);
        const box = [
          { x: x - 7, y: y - 90, width: 114, height: 106 },
          { x: x + 84, y: y - 7, width: 106, height: 114 },
          { x: x - 7, y: y + 84, width: 114, height: 106 },
          { x: x - 90, y: y - 7, width: 106, height: 114 },
        ][dir];
        tap(box, `Build the wall ${SIDE[dir]}`, () => view.onSide(slot));
      }
    }
  };
}
