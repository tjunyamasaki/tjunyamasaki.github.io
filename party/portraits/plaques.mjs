// The museum's paperwork: pompous titles, the medium line and a critic's
// one-line review for each piece. Pure and seeded, so the host writes the
// plaque once and every screen shows the same words.

/** Small seeded generator (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TITLES = [
  (m, p) => `${m}: ${p}`,
  (m, p) => `The Apotheosis of ${m} (${p})`,
  (m, p) => `${p}: A Study of ${m}`,
  (m, p) => `Portrait of ${m}, ${p}`,
  (m, p, n) => `${m}, ${p} (Study No. ${n})`,
  (m, p) => `Allegory of ${m}, ${p}`,
  (m, p) => `Untitled (${m}, ${p})`,
  (m, p) => `${p}, or The Trouble with ${m}`,
  (m, p) => `${m} Triumphant: ${p}`,
  (m, p) => `Lament for ${m} (${p})`,
  (m, p) => `${m} in Repose: ${p}`,
  (m, p) => `${p} (After ${m})`,
];

const BLANK_TITLES = [
  (m) => `Untitled (The Absence of ${m})`,
  (m) => `${m}, Seen from a Great Distance`,
  (m) => `White on Cream: ${m}`,
  (m) => `${m} Has Left the Room`,
  (m) => `Portrait of ${m} in Thick Fog`,
];

const MEDIA = [
  'Finger on glass', 'Thumb and regret on canvas', 'Mixed panic on canvas', 'Oil on borrowed time',
  'Tempera and tantrum', 'Gouache, hastily applied', 'Pigment and hope', 'Smudge on linen',
  'Seconds on canvas', 'Enthusiasm on board',
];
const BLANK_MEDIA = ['Nothing on canvas', 'Canvas on canvas', 'Intention on linen'];

const CRITICS = ['The Daily Easel', 'Gouache Quarterly', 'The Varnish Review', 'Brushwork Weekly', 'The Turpentine Times', 'Canvas & Country'];

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];

const REVIEWS = {
  blank: [
    'A daring meditation on doing nothing at all.',
    'The artist has captured the exact moment before starting.',
    'Minimalism taken to its logical, lazy conclusion.',
    'I have seen emptier canvases, but not many.',
  ],
  sparse: [
    (s) => `${WORDS[s.strokes] || 'Few'} stroke${s.strokes === 1 ? '' : 's'}. ${s.strokes === 1 ? 'A mistake' : 'Each one a mistake'}.`,
    'Economical to the point of rudeness.',
    'One senses the artist had a bus to catch.',
  ],
  busy: [
    'Not one square inch has been spared.',
    'More is more, and this is most.',
    'The artist did not know when to stop, and still does not.',
  ],
  mono: [
    'A fearless commitment to one single colour.',
    'Who needs a palette when one has confidence?',
  ],
  rainbow: [
    'Every colour in the box, and several that should have stayed there.',
    'A riot. The authorities have been informed.',
  ],
  tiny: [
    'Bring a magnifying glass, and low expectations.',
    'So much canvas, so little ambition.',
  ],
  any: [
    'The eyes follow you around the room. You will wish they did not.',
    'A likeness so striking that the sitter may wish to sue.',
    'Haunting. I have not slept since.',
    'One feels the sitter’s dignity quietly leaving the room.',
    'The nose alone is worth the price of admission.',
    'Bold. Brave. Wrong.',
    'It is certainly a face, and certainly somebody’s.',
    'I wept. The gallery asked me to leave.',
    'Technically a portrait.',
    'Ravishing, if viewed from the car park.',
    'The proportions are a matter for the courts.',
    'A triumph of enthusiasm over ability.',
    'My nephew could do this. He is a horse.',
    'Proof that anyone can paint, and that not everyone should.',
    'Sublime. I am told it is the right way up.',
    'There are no wrong answers in art. This comes closest.',
    'I looked at it for an hour. It looked back.',
    'Destined for a hallway of real importance.',
  ],
};

/**
 * @param {object} o
 * @param {string} o.museName
 * @param {{plaque: string}} o.card
 * @param {object} o.stats   paintingStats() of the piece
 * @param {number} o.seed
 */
export function plaqueFor({ museName, card, stats, seed }) {
  const random = seeded(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const m = museName || 'the Sitter';
  const p = card?.plaque || 'A Likeness';
  const study = 2 + Math.floor(random() * 38);
  let pool = REVIEWS.any;
  if (stats.blank) pool = REVIEWS.blank;
  else if (stats.strokes <= 5) pool = REVIEWS.sparse;
  else if (random() < 0.6) {
    if (stats.colours >= 6) pool = REVIEWS.rainbow;
    else if (stats.strokes >= 60 || stats.points >= 900) pool = REVIEWS.busy;
    else if (stats.colours === 1) pool = REVIEWS.mono;
    else if (stats.spread < 0.38) pool = REVIEWS.tiny;
  }
  const line = pick(pool);
  return {
    title: stats.blank ? pick(BLANK_TITLES)(m) : pick(TITLES)(m, p, study),
    medium: stats.blank ? pick(BLANK_MEDIA) : pick(MEDIA),
    review: typeof line === 'function' ? line(stats) : line,
    critic: pick(CRITICS),
  };
}
