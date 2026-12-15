// The drawing tool. Two stacked canvases: `base` holds finished strokes, `live`
// holds the stroke under the finger and is redrawn straight from the pointer
// handler, so paint follows the finger with no frame of delay. Points go
// through the Sketch budget (strokes.mjs), which simplifies as it goes.

import { createSketch } from './strokes.mjs';
import { drawStroke, drawStrokes, fitCanvas } from './paint.mjs';

/**
 * @param {object} o
 * @param {HTMLCanvasElement} o.base
 * @param {HTMLCanvasElement} o.live
 * @param {() => void} [o.onChange]  a stroke was added, undone or cleared
 * @param {() => void} [o.onStart]   first contact of a stroke
 * @param {() => void} [o.onFull]    the painting budget is spent
 */
export function createEasel({ base, live, onChange = () => {}, onStart = () => {}, onFull = () => {} }) {
  const sketch = createSketch();
  let colour = 0;
  let size = 1;
  let enabled = false;
  let side = 0; // CSS px
  let baseCtx = null;
  let liveCtx = null;
  let pointer = null; // id of the finger that is painting
  let downAt = 0;
  let left = 0; let top = 0; let width = 1; let height = 1; // canvas box, read once per stroke

  function redrawBase() {
    if (!baseCtx) return;
    baseCtx.clearRect(0, 0, side, side);
    drawStrokes(baseCtx, sketch.strokes, side);
  }
  function redrawLive() {
    if (!liveCtx) return;
    liveCtx.clearRect(0, 0, side, side);
    if (sketch.live) drawStroke(liveCtx, sketch.live, side);
  }

  function resize() {
    const box = live.getBoundingClientRect();
    const next = Math.round(Math.min(box.width, box.height));
    if (next < 8 || next === side) return;
    side = next;
    baseCtx = fitCanvas(base, side);
    liveCtx = fitCanvas(live, side);
    redrawBase();
    redrawLive();
  }
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(live);

  function finish() {
    if (pointer === null) return;
    try { live.releasePointerCapture(pointer); } catch { /* already gone */ }
    pointer = null;
    const done = sketch.end();
    if (done && baseCtx) drawStroke(baseCtx, done, side);
    if (liveCtx) liveCtx.clearRect(0, 0, side, side);
    if (done) onChange();
  }

  function down(event) {
    if (!enabled || !side) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    if (pointer !== null) {
      // A second finger. If it lands right after the first one barely moved it
      // was a pinch or a palm, not paint: drop the speck. Otherwise ignore it.
      if (performance.now() - downAt < 140 && sketch.live && sketch.live.pts.length <= 4) {
        try { live.releasePointerCapture(pointer); } catch { /* ignore */ }
        pointer = null;
        sketch.cancel();
        redrawLive();
      }
      return;
    }
    const box = live.getBoundingClientRect();
    left = box.left; top = box.top; width = box.width || 1; height = box.height || 1;
    if (!sketch.begin(colour, size, (event.clientX - left) / width, (event.clientY - top) / height)) { onFull(); return; }
    pointer = event.pointerId;
    downAt = performance.now();
    try { live.setPointerCapture(pointer); } catch { /* not capturable */ }
    redrawLive();
    onStart();
  }

  function move(event) {
    if (event.pointerId !== pointer) return;
    event.preventDefault();
    const batch = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : null;
    let added = false;
    if (batch && batch.length) {
      for (let i = 0; i < batch.length; i++) added = sketch.extend((batch[i].clientX - left) / width, (batch[i].clientY - top) / height) || added;
    } else added = sketch.extend((event.clientX - left) / width, (event.clientY - top) / height);
    if (added) redrawLive();
    else if (sketch.full) { finish(); onFull(); }
  }

  function up(event) {
    if (event.pointerId !== pointer) return;
    if (event.type === 'pointerup') sketch.extend((event.clientX - left) / width, (event.clientY - top) / height);
    finish();
  }

  const stop = (event) => event.preventDefault();
  live.addEventListener('pointerdown', down);
  live.addEventListener('pointermove', move);
  live.addEventListener('pointerup', up);
  live.addEventListener('pointercancel', up);
  live.addEventListener('lostpointercapture', up);
  live.addEventListener('contextmenu', stop);
  live.addEventListener('touchstart', stop, { passive: false }); // belt and braces for older WebKit
  live.addEventListener('dragstart', stop);

  return {
    sketch,
    resize,
    get colour() { return colour; },
    get size() { return size; },
    get empty() { return sketch.strokes.length === 0 && !sketch.live; },
    setColour(index) { colour = index; },
    setSize(index) { size = index; },
    setEnabled(value) { enabled = Boolean(value); if (!enabled) finish(); },
    undo() { finish(); const gone = sketch.undo(); if (gone) { redrawBase(); onChange(); } return Boolean(gone); },
    clear() { finish(); sketch.clear(); redrawBase(); redrawLive(); onChange(); },
    load(painting) { finish(); sketch.load(painting); redrawBase(); redrawLive(); },
    /** Finish any stroke in progress and return the encoded painting. */
    painting() { finish(); return sketch.toPainting(); },
    destroy() { observer?.disconnect(); },
  };
}
