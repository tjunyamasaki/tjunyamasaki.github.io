import test from 'node:test';
import assert from 'node:assert/strict';
import { DECK, dealPrompts, shuffled } from '../deck.mjs';
import { paintPortrait, botVote, BOT_CAST, BOT_STYLES } from '../bots.mjs';
import { validatePainting, paintingStats, LIMITS } from '../strokes.mjs';
import { SITTERS, BACKS, cleanAvatar, cameoArt } from '../sitters.mjs';
import { plaqueFor, seeded } from '../plaques.mjs';

test('the deck is big, varied and well formed', () => {
  assert.ok(DECK.length >= 40, `${DECK.length} cards`);
  assert.equal(new Set(DECK.map((c) => c.text)).size, DECK.length, 'no duplicate prompts');
  assert.ok(new Set(DECK.map((c) => c.cat)).size >= 25, 'many categories');
  for (const card of DECK) {
    assert.match(card.text, /^[a-z0-9]/, `${card.text} continues the sentence "Paint X ..."`);
    assert.ok(card.text.length <= 44, card.text);
    assert.ok(card.plaque && card.plaque.length <= 30, card.plaque);
    assert.ok(card.cat);
  }
});

test('dealPrompts gives distinct cards and does not disturb the deck', () => {
  const before = JSON.stringify(DECK);
  const hand = dealPrompts(8, seeded(4));
  assert.equal(hand.length, 8);
  assert.equal(new Set(hand.map((c) => c.text)).size, 8);
  assert.equal(JSON.stringify(DECK), before);
  assert.notDeepEqual(dealPrompts(8, seeded(5)).map((c) => c.text), hand.map((c) => c.text));
  const all = shuffled([1, 2, 3, 4, 5], seeded(1));
  assert.deepEqual(all.slice().sort(), [1, 2, 3, 4, 5]);
});

test('bots paint a valid, non-blank picture for every card, style and sitter', () => {
  const random = seeded(99);
  let total = 0;
  let n = 0;
  for (const card of DECK) {
    for (const style of BOT_STYLES) {
      const sitter = n++ % SITTERS.length;
      const painting = paintPortrait({ card, muse: { sitter, back: 0 }, style, random });
      assert.ok(validatePainting(painting), `${card.cat}/${style} is valid`);
      const stats = paintingStats(painting);
      assert.ok(stats.strokes >= 8, `${card.cat}/${style} has ${stats.strokes} strokes`);
      assert.ok(stats.points <= LIMITS.points);
      assert.ok(stats.spread > 0.3, `${card.cat}/${style} fills some canvas`);
      total += JSON.stringify(painting).length;
    }
  }
  assert.ok(total / n < 6000, `average bot painting is ${Math.round(total / n)} bytes`);
});

test('bot portraits are all different, and reproducible from the seed', () => {
  const card = DECK[0];
  const a = paintPortrait({ card, muse: { sitter: 1 }, style: 'classic', random: seeded(1) });
  const again = paintPortrait({ card, muse: { sitter: 1 }, style: 'classic', random: seeded(1) });
  const b = paintPortrait({ card, muse: { sitter: 1 }, style: 'classic', random: seeded(2) });
  assert.deepEqual(a, again);
  assert.notDeepEqual(a, b);
  const random = seeded(7);
  const many = new Set();
  for (let i = 0; i < 30; i++) many.add(JSON.stringify(paintPortrait({ card, muse: { sitter: 3 }, style: 'nervous', random })));
  assert.equal(many.size, 30);
});

test('bots cope with a missing card, avatar or style', () => {
  const painting = paintPortrait({ card: undefined, muse: undefined, style: 'nonsense', random: seeded(3) });
  assert.ok(validatePainting(painting));
  assert.ok(painting.length > 5);
  assert.ok(validatePainting(paintPortrait({ card: { cat: 'not-a-category' }, muse: { sitter: 99 }, random: seeded(3) })));
});

test('a minimalist uses only black', () => {
  const random = seeded(11);
  for (const card of DECK.slice(0, 20)) {
    const stats = paintingStats(paintPortrait({ card, muse: { sitter: 2 }, style: 'minimal', random }));
    assert.ok(stats.colours <= 3, `${card.cat}: ${stats.colours} colours`);
  }
});

test('bots never vote for themselves and prefer effort to a blank canvas', () => {
  const random = seeded(21);
  const good = paintingStats(paintPortrait({ card: DECK[3], muse: { sitter: 0 }, style: 'colourist', random }));
  const blank = paintingStats([]);
  const pieces = [{ k: 0, stats: good }, { k: 1, stats: blank }, { k: 2, stats: good }];
  const counts = [0, 0, 0];
  for (let i = 0; i < 300; i++) {
    const k = botVote({ pieces, own: 0, random });
    assert.notEqual(k, 0);
    counts[k]++;
  }
  assert.ok(counts[2] > counts[1] * 3, `effort ${counts[2]} vs blank ${counts[1]}`);
  assert.equal(botVote({ pieces: [{ k: 4, stats: good }], own: 4, random }), null, 'nothing to vote for');
  assert.equal(botVote({ pieces: [{ k: 4, stats: good }, { k: 5, stats: blank }], own: 4, random }), 5, 'only one choice');
});

test('the resident artists are well formed', () => {
  assert.ok(BOT_CAST.length >= 7, 'enough bots to fill a room of eight');
  assert.equal(new Set(BOT_CAST.map((b) => b.name)).size, BOT_CAST.length);
  for (const bot of BOT_CAST) {
    assert.ok(bot.name.length <= 16, bot.name);
    assert.ok(BOT_STYLES.includes(bot.style));
    assert.ok(bot.sitter < SITTERS.length && bot.back < BACKS.length);
  }
});

test('avatars are cleaned and always drawable', () => {
  assert.deepEqual(cleanAvatar(null), { sitter: 0, back: 0 });
  assert.deepEqual(cleanAvatar({ sitter: 500, back: -1 }), { sitter: 0, back: 0 });
  assert.deepEqual(cleanAvatar({ sitter: 3, back: 2, style: 'bold' }), { sitter: 3, back: 2 });
  for (let i = 0; i < SITTERS.length; i++) {
    const art = cameoArt({ sitter: i, back: i % BACKS.length });
    assert.ok(art.startsWith('<rect'));
    assert.ok(!art.includes('undefined') && !art.includes('NaN'));
  }
  assert.ok(!cameoArt('<script>').includes('script'));
});

test('plaques are deterministic, pompous and aware of the painting', () => {
  const card = DECK[0];
  const stats = paintingStats(paintPortrait({ card, muse: { sitter: 0 }, style: 'classic', random: seeded(1) }));
  const a = plaqueFor({ museName: 'Aki', card, stats, seed: 12 });
  assert.deepEqual(a, plaqueFor({ museName: 'Aki', card, stats, seed: 12 }));
  assert.ok(a.title.includes('Aki'));
  assert.ok(a.medium && a.review && a.critic);
  const titles = new Set();
  for (let seed = 0; seed < 60; seed++) titles.add(plaqueFor({ museName: 'Aki', card, stats, seed }).title);
  assert.ok(titles.size >= 8, 'titles vary');
  const blank = plaqueFor({ museName: 'Aki', card, stats: paintingStats([]), seed: 3 });
  assert.match(blank.medium, /canvas|linen/i);
  assert.ok(blank.title.includes('Aki'));
  const sparse = plaqueFor({ museName: 'Aki', card, stats: { ...stats, strokes: 2 }, seed: 1 });
  assert.ok(sparse.review.length > 5);
  for (let seed = 0; seed < 200; seed++) {
    for (const st of [stats, paintingStats([]), { ...stats, strokes: 1 }, { ...stats, strokes: 3 }, { ...stats, colours: 1 }, { ...stats, colours: 8 }]) {
      const p = plaqueFor({ museName: 'A Sixteen Chr Name', card: DECK[seed % DECK.length], stats: st, seed });
      assert.equal(typeof p.review, 'string');
      assert.ok(!/undefined|NaN|\[object/.test(p.title + p.review + p.medium + p.critic));
      assert.ok(p.title.length <= 80, p.title);
    }
  }
  assert.ok(plaqueFor({ museName: '', card: null, stats, seed: 1 }).title.length > 3);
});
