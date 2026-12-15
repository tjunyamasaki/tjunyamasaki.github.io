import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRID, PALETTE, SIZES, LIMITS, quantise, encodeStroke, decodeStroke, validatePainting, simplify, fitPoints,
  createSketch, paintingStats, paintingPoints, paintingBytes,
} from '../strokes.mjs';

test('palette and sizes fit in the one-character stroke header', () => {
  assert.ok(PALETTE.length * 4 <= 64);
  assert.ok(SIZES.length <= 4);
  assert.equal(new Set(PALETTE.map((p) => p.hex)).size, PALETTE.length);
});

test('quantise clamps to the grid', () => {
  assert.equal(quantise(-3), 0);
  assert.equal(quantise(0), 0);
  assert.equal(quantise(1), GRID - 1);
  assert.equal(quantise(7), GRID - 1);
  assert.equal(quantise(0.5), Math.round(0.5 * (GRID - 1)));
});

test('strokes round-trip through the codec for every colour and size', () => {
  for (let c = 0; c < PALETTE.length; c++) {
    for (let s = 0; s < SIZES.length; s++) {
      const stroke = { c, s, pts: [0, 0, 4095, 4095, 1, 4094, 2048, 63, 64, 65] };
      const text = encodeStroke(stroke);
      assert.equal(text.length, 1 + 5 * 4);
      assert.match(text, /^[A-Za-z0-9_-]+$/);
      assert.deepEqual(decodeStroke(text), stroke);
    }
  }
});

test('decodeStroke rejects malformed input', () => {
  const good = encodeStroke({ c: 1, s: 1, pts: [10, 10, 20, 20] });
  assert.ok(decodeStroke(good));
  assert.equal(decodeStroke(good.slice(0, -1)), null, 'truncated point');
  assert.equal(decodeStroke(good[0]), null, 'no points');
  assert.equal(decodeStroke(''), null);
  assert.equal(decodeStroke(null), null);
  assert.equal(decodeStroke(42), null);
  assert.equal(decodeStroke(`${good.slice(0, 3)}!${good.slice(4)}`), null, 'bad character');
  assert.equal(decodeStroke(`${good.slice(0, 3)}é${good.slice(4)}`), null, 'non-ascii');
  assert.equal(decodeStroke(`_${good.slice(1)}`), null, 'colour out of range');
  assert.equal(decodeStroke(`D${good.slice(1)}`), null, 'size index 3 does not exist');
  const long = encodeStroke({ c: 0, s: 0, pts: new Array((LIMITS.strokePoints + 1) * 2).fill(5) });
  assert.equal(decodeStroke(long), null, 'too many points');
});

test('validatePainting accepts clean work and refuses anything else', () => {
  const stroke = encodeStroke({ c: 3, s: 2, pts: [1, 2, 3, 4] });
  assert.deepEqual(validatePainting([]), []);
  assert.deepEqual(validatePainting([stroke, stroke]), [stroke, stroke]);
  assert.equal(validatePainting('nope'), null);
  assert.equal(validatePainting({ length: 1, 0: stroke }), null);
  assert.equal(validatePainting([stroke, 7]), null);
  assert.equal(validatePainting([stroke, { c: 1 }]), null);
  assert.equal(validatePainting(new Array(LIMITS.strokes + 1).fill(stroke)), null, 'too many strokes');
  const fatStroke = encodeStroke({ c: 0, s: 0, pts: new Array(LIMITS.strokePoints * 2).fill(9) });
  const count = Math.floor(LIMITS.points / LIMITS.strokePoints);
  assert.ok(validatePainting(new Array(count).fill(fatStroke)), 'exactly at the point budget');
  assert.equal(validatePainting(new Array(count + 1).fill(fatStroke)), null, 'over the point budget');
  const copy = validatePainting([stroke]);
  assert.notEqual(copy, null);
});

test('the worst legal painting fits comfortably in one 64 KB message', () => {
  const fatStroke = encodeStroke({ c: 9, s: 2, pts: new Array(LIMITS.strokePoints * 2).fill(4095) });
  const dot = encodeStroke({ c: 9, s: 2, pts: [4095, 4095] });
  const fat = Math.floor(LIMITS.points / LIMITS.strokePoints);
  const worst = [...new Array(fat).fill(fatStroke)];
  // and the other extreme: as many strokes as allowed
  const many = new Array(LIMITS.strokes).fill(dot);
  for (const painting of [worst, many]) {
    assert.ok(validatePainting(painting));
    const bytes = JSON.stringify({ k: 'i', d: { type: 'submit', round: 7, strokes: painting } }).length;
    assert.ok(bytes < 16000, `${bytes} bytes`);
    assert.ok(paintingBytes(painting) < 16000);
  }
  assert.equal(paintingPoints(worst), fat * LIMITS.strokePoints);
});

test('simplify keeps the ends, drops collinear points and respects eps', () => {
  const straight = [];
  for (let i = 0; i <= 50; i++) straight.push(i * 40, 1000);
  assert.deepEqual(simplify(straight, 2), [0, 1000, 2000, 1000]);
  const corner = [0, 0, 500, 0, 1000, 0, 1000, 500, 1000, 1000];
  assert.deepEqual(simplify(corner, 5), [0, 0, 1000, 0, 1000, 1000]);
  const loop = [100, 100, 600, 100, 600, 600, 100, 600, 100, 100];
  assert.equal(simplify(loop, 5).length, loop.length, 'a closed loop keeps its corners');
  assert.deepEqual(simplify([5, 5], 3), [5, 5]);
  assert.deepEqual(simplify([5, 5, 9, 9], 300), [5, 5, 9, 9]);
});

test('fitPoints always lands under the cap', () => {
  const wiggle = [];
  for (let i = 0; i < 600; i++) wiggle.push(Math.round(i * 6.8), Math.round(2000 + Math.sin(i * 0.9) * 900));
  const out = fitPoints(wiggle, 50);
  assert.ok(out.length / 2 <= 50);
  assert.deepEqual(out.slice(0, 2), wiggle.slice(0, 2));
  assert.deepEqual(out.slice(-2), wiggle.slice(-2));
});

test('a sketch drops jitter, keeps strokes under the cap and survives the codec', () => {
  const sketch = createSketch();
  assert.equal(sketch.begin(3, 1, 0.1, 0.1), true);
  assert.equal(sketch.extend(0.1001, 0.1001), false, 'closer than minStep');
  for (let i = 0; i < 2000; i++) sketch.extend(0.5 + Math.cos(i / 40) * 0.4, 0.5 + Math.sin(i / 23) * 0.4);
  assert.ok(sketch.live.pts.length / 2 <= LIMITS.strokePoints);
  sketch.end();
  assert.equal(sketch.strokes.length, 1);
  assert.ok(sketch.strokes[0].pts.length / 2 <= LIMITS.strokePoints);
  const painting = sketch.toPainting();
  assert.ok(validatePainting(painting));
  assert.equal(sketch.extend(0.3, 0.3), false, 'no live stroke');
});

test('a sketch never exceeds the painting budget, however long you scribble', () => {
  const sketch = createSketch();
  let seed = 5;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let refused = 0;
  for (let s = 0; s < 400; s++) {
    if (!sketch.begin(s % PALETTE.length, s % SIZES.length, rnd(), rnd())) { refused++; continue; }
    for (let i = 0; i < 120; i++) sketch.extend(rnd(), rnd());
    sketch.end();
    assert.ok(sketch.points <= LIMITS.points, `points ${sketch.points}`);
    assert.ok(sketch.strokes.length <= LIMITS.strokes);
  }
  assert.ok(refused > 0, 'eventually the paint runs out');
  assert.equal(sketch.full, true);
  const painting = sketch.toPainting();
  assert.ok(validatePainting(painting), 'still a valid painting');
  assert.ok(JSON.stringify(painting).length < 16000);
  // undo frees room again
  sketch.undo();
  assert.equal(sketch.full, false);
  assert.equal(sketch.begin(0, 0, 0.5, 0.5), true);
});

test('undo, clear and load', () => {
  const sketch = createSketch();
  sketch.begin(0, 0, 0.2, 0.2); sketch.extend(0.8, 0.8); sketch.end();
  sketch.begin(4, 2, 0.5, 0.5); sketch.end();
  assert.equal(sketch.strokes.length, 2);
  const saved = sketch.toPainting();
  assert.equal(sketch.undo().c, 4);
  assert.equal(sketch.strokes.length, 1);
  sketch.clear();
  assert.equal(sketch.strokes.length, 0);
  assert.equal(sketch.undo(), null);
  sketch.load(saved);
  assert.deepEqual(sketch.toPainting(), saved);
  sketch.load('garbage');
  assert.deepEqual(sketch.toPainting(), []);
});

test('begin while a stroke is live commits the old one (second finger, lost pointerup)', () => {
  const sketch = createSketch();
  sketch.begin(0, 0, 0.1, 0.1); sketch.extend(0.3, 0.3);
  sketch.begin(1, 1, 0.6, 0.6);
  assert.equal(sketch.strokes.length, 1);
  sketch.cancel();
  assert.equal(sketch.live, null);
  assert.equal(sketch.strokes.length, 1);
});

test('paintingStats describes a painting', () => {
  assert.deepEqual(paintingStats([]), { blank: true, strokes: 0, points: 0, colours: 0, coverage: 0, spread: 0, ink: 0 });
  const a = encodeStroke({ c: 0, s: 1, pts: [0, 0, 4095, 4095] });
  const b = encodeStroke({ c: 5, s: 0, pts: [100, 100] });
  const stats = paintingStats([a, b]);
  assert.equal(stats.blank, false);
  assert.equal(stats.strokes, 2);
  assert.equal(stats.points, 3);
  assert.equal(stats.colours, 2);
  assert.equal(stats.spread, 1);
  assert.ok(stats.coverage > 0 && stats.coverage <= 1);
  assert.ok(stats.ink > 0);
});
