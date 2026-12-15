// Player stickers and UI icons, drawn as inline SVG so they stay sharp at any
// size. Flat cut shapes, a sliver of a second ink peeking out (misregistration)
// and halftone shading. `avatar` is { f: face 0..7, c: colour 0..5 }.

const DARK = '#2a198e';
const PAPER = '#f3ead8';

export const COLORS = [
  { name: 'pink', fill: '#ff4f9c', ghost: '#ffc51c', ink: DARK, cheek: '#ff3d17' },
  { name: 'blue', fill: '#2a50e8', ghost: '#ff4f9c', ink: PAPER, cheek: '#ff4f9c' },
  { name: 'yellow', fill: '#ffc51c', ghost: '#ff4f9c', ink: DARK, cheek: '#ff4f9c' },
  { name: 'red', fill: '#ff3d17', ghost: '#2a50e8', ink: DARK, cheek: '#ffc51c' },
  { name: 'indigo', fill: '#2a198e', ghost: '#ff4f9c', ink: PAPER, cheek: '#ff4f9c' },
  { name: 'sky', fill: '#9fb2f2', ghost: '#ffc51c', ink: DARK, cheek: '#ff4f9c' },
];

const BODIES = [
  // 0 Bloop: round with ears
  '<circle cx="50" cy="56" r="33"/><circle cx="24" cy="27" r="11"/><circle cx="76" cy="27" r="11"/>',
  // 1 Crumb: a slice of bread
  '<rect x="19" y="30" width="62" height="58" rx="13"/><circle cx="34" cy="30" r="16"/><circle cx="66" cy="30" r="16"/>',
  // 2 Zap: a starburst
  '<polygon points="50,8 59,24 76,15 74,34 92,38 79,52 92,66 74,69 76,88 59,79 50,94 41,79 24,88 26,69 8,66 21,52 8,38 26,34 24,15 41,24"/>',
  // 3 Egbert: an egg
  '<ellipse cx="50" cy="54" rx="30" ry="39"/>',
  // 4 Bean
  '<path d="M33 16C58 4 90 24 80 55C74 86 40 97 24 78C9 60 14 28 33 16Z"/>',
  // 5 Mog: a cat
  '<ellipse cx="50" cy="58" rx="35" ry="30"/><polygon points="17,44 20,10 46,32"/><polygon points="83,44 80,10 54,32"/>',
  // 6 Drip: a melting blob
  '<path d="M17 54A33 36 0 0 1 83 54L83 70A8 8 0 0 1 67 70L67 66A6 6 0 0 0 55 66L55 86A8 8 0 0 1 39 86L39 68A6 6 0 0 0 27 68L27 76A5 5 0 0 1 17 76Z"/>',
  // 7 Clops: a one-eyed flower
  '<circle cx="50" cy="52" r="27"/><circle cx="50" cy="17" r="12"/><circle cx="75" cy="27" r="12"/><circle cx="85" cy="52" r="12"/><circle cx="75" cy="77" r="12"/><circle cx="50" cy="87" r="12"/><circle cx="25" cy="77" r="12"/><circle cx="15" cy="52" r="12"/><circle cx="25" cy="27" r="12"/>',
];

export const FACE_NAMES = ['Bloop', 'Crumb', 'Zap', 'Egbert', 'Bean', 'Mog', 'Drip', 'Clops'];
export const FACE_COUNT = BODIES.length;

function eyes(x1, x2, y, r, ink, asleep) {
  if (asleep) {
    return `<path d="M${x1 - r} ${y}q${r} ${r * 0.9} ${r * 2} 0M${x2 - r} ${y}q${r} ${r * 0.9} ${r * 2} 0" fill="none" stroke="${ink}" stroke-width="3.4" stroke-linecap="round"/>`;
  }
  const pupil = ink === PAPER ? DARK : ink;
  return `<circle cx="${x1}" cy="${y}" r="${r}" fill="${PAPER}"/><circle cx="${x2}" cy="${y}" r="${r}" fill="${PAPER}"/>`
    + `<circle cx="${x1 + 1.5}" cy="${y + 1}" r="${r * 0.48}" fill="${pupil}"/><circle cx="${x2 + 1.5}" cy="${y + 1}" r="${r * 0.48}" fill="${pupil}"/>`;
}

function features(f, col, asleep) {
  const ink = col.ink;
  const stroke = `fill="none" stroke="${ink}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"`;
  const cheeks = (y, dx = 24) => `<circle cx="${50 - dx}" cy="${y}" r="5.5" fill="${col.cheek}" opacity=".85"/><circle cx="${50 + dx}" cy="${y}" r="5.5" fill="${col.cheek}" opacity=".85"/>`;
  switch (f) {
    case 0: return `${eyes(38, 62, 50, 8, ink, asleep)}${cheeks(64)}<path d="M40 66q10 10 20 0" ${stroke}/><path d="M47 71q3 9 8 0z" fill="${col.cheek}"/>`;
    case 1: return `${eyes(37, 63, 50, 7.5, ink, asleep)}<path d="M33 64h34a17 14 0 0 1-34 0z" fill="${ink}"/><rect x="40" y="64" width="20" height="6" fill="${ink === PAPER ? col.fill : PAPER}"/>`;
    case 2: return `${eyes(40, 60, 46, 7, ink, asleep)}<path d="M36 62l6 6 6-6 6 6 6-6 6 6" ${stroke}/>`;
    case 3: return `${eyes(38, 62, 46, 7, ink, asleep)}<circle cx="38" cy="46" r="11" ${stroke}/><circle cx="62" cy="46" r="11" ${stroke}/><path d="M49 45h2" ${stroke}/><path d="M43 70q7 5 14 0" ${stroke}/>`;
    case 4: return `${eyes(40, 64, 42, 8, ink, asleep)}${cheeks(58, 22)}<path d="M38 64q13 12 26 0" ${stroke}/><rect x="48" y="66" width="7" height="8" rx="1.5" fill="${PAPER}" stroke="${ink}" stroke-width="2"/>`;
    case 5: return `${eyes(36, 64, 54, 7.5, ink, asleep)}<path d="M46 63h8l-4 5z" fill="${col.cheek}"/><path d="M40 70q5 6 10 0q5 6 10 0" ${stroke}/><path d="M12 60l14 3M12 70l14-2M88 60l-14 3M88 70l-14-2" ${stroke} stroke-width="2.4"/>`;
    case 6: return `${eyes(38, 62, 48, 8.5, ink, asleep)}${cheeks(62)}<ellipse cx="50" cy="67" rx="6" ry="7.5" fill="${ink}"/>`;
    default: return asleep
      ? `<path d="M36 50q14 12 28 0" ${stroke}/><path d="M42 66q8 6 16 0" ${stroke}/>`
      : `<circle cx="50" cy="48" r="15" fill="${PAPER}"/><circle cx="52" cy="50" r="7.5" fill="${ink === PAPER ? DARK : ink}"/><circle cx="55" cy="46" r="2.4" fill="${PAPER}"/><path d="M42 68q8 6 16 0" ${stroke}/>`;
  }
}

/** The shared <defs>: halftone patterns and one clip path per body. Insert once into the page. */
export function stickerDefs() {
  const dots = (id, color, r) => `<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="${r}" fill="${color}"/><circle cx="4.5" cy="4.5" r="${r}" fill="${color}"/></pattern>`;
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>`
    + dots('ht-dark', DARK, 1.05) + dots('ht-blue', '#2a50e8', 1.15) + dots('ht-pink', '#ff4f9c', 1.15) + dots('ht-paper', PAPER, 0.95)
    + BODIES.map((body, i) => `<clipPath id="stk-body-${i}">${body}</clipPath>`).join('')
    + `</defs></svg>`;
}

/** A player's sticker. `mood`: '' or 'asleep' (disconnected). */
export function sticker(avatar, { mood = '', shadow = true } = {}) {
  const f = Number.isInteger(avatar?.f) ? ((avatar.f % FACE_COUNT) + FACE_COUNT) % FACE_COUNT : 0;
  const col = COLORS[Number.isInteger(avatar?.c) ? ((avatar.c % COLORS.length) + COLORS.length) % COLORS.length : 0];
  const body = BODIES[f];
  const shade = col.ink === PAPER ? 'ht-paper' : 'ht-dark';
  return `<svg class="stk" viewBox="0 0 100 100" aria-hidden="true">`
    + (shadow ? `<ellipse cx="55" cy="93" rx="33" ry="5.5" fill="url(#ht-blue)"/>` : '')
    + `<g fill="${col.ghost}" transform="translate(-2.6 2.2)">${body}</g>`
    + `<g fill="${col.fill}">${body}</g>`
    + `<rect x="58" y="0" width="50" height="100" fill="url(#${shade})" opacity=".5" clip-path="url(#stk-body-${f})"/>`
    + features(f, col, mood === 'asleep')
    + `</svg>`;
}

// ───────────────────────── icons ─────────────────────────

const I = (body, view = '0 0 24 24') => `<svg class="ico" viewBox="${view}" aria-hidden="true">${body}</svg>`;
const S = 'fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"';

export const ICONS = {
  soundOn: I(`<path d="M3 9h4l6-5v16l-6-5H3z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 5.5a9 9 0 0 1 0 13" ${S}/>`),
  soundOff: I(`<path d="M3 9h4l6-5v16l-6-5H3z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6" ${S}/>`),
  leave: I(`<path d="M10 4H5v16h5" ${S}/><path d="M10 12h10M16 7l5 5-5 5" ${S}/>`),
  share: I(`<path d="M12 15V3M7 7l5-5 5 5" ${S}/><path d="M5 12v9h14v-9" ${S}/>`),
  plus: I(`<path d="M12 5v14M5 12h14" ${S}/>`),
  close: I(`<path d="M6 6l12 12M18 6L6 18" ${S}/>`),
  left: I(`<path d="M15 4l-8 8 8 8" ${S}/>`),
  right: I(`<path d="M9 4l8 8-8 8" ${S}/>`),
  check: I(`<path d="M4 13l5 5L20 6" ${S}/>`),
  crown: I(`<path d="M3 18l-1-11 6 5 4-8 4 8 6-5-1 11z" fill="currentColor"/>`),
  bot: I(`<rect x="4" y="8" width="16" height="12" rx="3" fill="currentColor"/><path d="M12 8V3" ${S}/><circle cx="12" cy="3" r="1.6" fill="currentColor"/>`),
  help: I(`<path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .6-1.5 1.2-1.5 2.3" ${S}/><circle cx="12" cy="18.6" r="1.5" fill="currentColor"/>`),
};

/** The menu mascot: Tick, a stopwatch in a hurry. */
export function mascot() {
  return `<svg class="mascot" viewBox="0 0 200 200" aria-hidden="true">
    <ellipse cx="108" cy="186" rx="62" ry="9" fill="url(#ht-blue)"/>
    <g fill="#ffc51c" transform="translate(-4 3)"><circle cx="100" cy="108" r="64"/></g>
    <rect x="86" y="18" width="28" height="26" rx="5" fill="${DARK}"/>
    <rect x="74" y="8" width="52" height="16" rx="8" fill="#2a50e8"/>
    <rect x="146" y="40" width="20" height="26" rx="5" fill="${DARK}" transform="rotate(42 156 53)"/>
    <circle cx="100" cy="108" r="64" fill="#ff4f9c"/>
    <circle cx="100" cy="108" r="50" fill="${PAPER}"/>
    <path d="M100 58a50 50 0 0 1 50 50h-50z" fill="url(#ht-pink)"/>
    <g stroke="${DARK}" stroke-width="5" stroke-linecap="round"><path d="M100 64v9M100 143v9M56 108h9M135 108h9"/></g>
    <circle cx="82" cy="98" r="11" fill="${DARK}"/><circle cx="118" cy="98" r="11" fill="${DARK}"/>
    <circle cx="86" cy="94" r="4" fill="${PAPER}"/><circle cx="122" cy="94" r="4" fill="${PAPER}"/>
    <path d="M80 122q20 20 40 0z" fill="${DARK}"/><path d="M92 131q8 8 16 0z" fill="#ff4f9c"/>
    <path d="M36 150l-22 14M40 162l-16 18" stroke="#2a50e8" stroke-width="7" stroke-linecap="round"/>
    <path d="M150 162l14 22h16M70 168l-8 20h-16" stroke="${DARK}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  </svg>`;
}

/** The cheap trophy for the podium poster. */
export function trophy() {
  return `<svg class="trophy" viewBox="0 0 200 220" aria-hidden="true">
    <g fill="#ff4f9c" transform="translate(5 -3)"><path d="M52 20h96v46a48 48 0 0 1-96 0z"/></g>
    <path d="M52 34H22c0 34 14 52 40 54M148 34h30c0 34-14 52-40 54" fill="none" stroke="#2a50e8" stroke-width="12" stroke-linecap="round"/>
    <path d="M52 20h96v46a48 48 0 0 1-96 0z" fill="#ffc51c"/>
    <path d="M110 20h38v46a48 48 0 0 1-38 47z" fill="url(#ht-pink)"/>
    <rect x="90" y="110" width="20" height="40" fill="#ffc51c"/><rect x="100" y="110" width="10" height="40" fill="url(#ht-pink)"/>
    <rect x="58" y="148" width="84" height="20" rx="4" fill="#2a50e8"/>
    <rect x="44" y="166" width="112" height="34" rx="5" fill="${DARK}"/>
    <polygon points="100,34 107,54 128,54 111,66 118,87 100,74 82,87 89,66 72,54 93,54" fill="${PAPER}"/>
  </svg>`;
}
