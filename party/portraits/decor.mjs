// The museum's fixtures, all generated as SVG strings: gilded frames with
// carved corners, the damask wallpaper tile, parquet, the velvet rope,
// rosettes, cameo mounts and the small icon set. No DOM access here except
// `installDecor`, which injects the shared <defs> once.

import { cameoArt } from './sitters.mjs';

const uri = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;

// ───────── frames ─────────

export const FRAME_VARIANTS = ['gilt', 'antique', 'ebony', 'walnut', 'pewter'];

const TONES = {
  gilt: { hi: '#fff6cf', light: '#f3da8c', mid: '#d6ae52', dark: '#a0772a', deep: '#5c4011', trim: '#fbeeb8', trimDeep: '#7a5a1c', leaf: '#ecd07c' },
  antique: { hi: '#f3e2b4', light: '#cfae66', mid: '#aa863b', dark: '#78591f', deep: '#3d2b0c', trim: '#ecd9a0', trimDeep: '#57400f', leaf: '#c8a65a' },
  ebony: { hi: '#77695d', light: '#42372f', mid: '#27201b', dark: '#15100d', deep: '#050403', trim: '#f3da8c', trimDeep: '#6b4e17', leaf: '#d6ae52' },
  walnut: { hi: '#c9966a', light: '#96603a', mid: '#6e4225', dark: '#482914', deep: '#241209', trim: '#f3da8c', trimDeep: '#6b4e17', leaf: '#d6ae52' },
  pewter: { hi: '#ffffff', light: '#d5dbde', mid: '#a7b0b5', dark: '#727b81', deep: '#353c40', trim: '#f4f7f8', trimDeep: '#525b61', leaf: '#c3cace' },
};

function frameDefs(name) {
  const t = TONES[name];
  // moulding profile from the outer edge (0) to the sight edge (1)
  const lit = [[0, t.mid], [0.05, t.hi], [0.12, t.light], [0.17, t.dark], [0.22, t.mid], [0.4, t.hi], [0.52, t.light], [0.7, t.dark], [0.8, t.mid], [0.88, t.hi], [0.94, t.light], [1, t.dark]];
  const shade = [[0, t.dark], [0.05, t.mid], [0.12, t.dark], [0.17, t.deep], [0.22, t.dark], [0.4, t.mid], [0.52, t.dark], [0.7, t.light], [0.8, t.mid], [0.88, t.dark], [0.94, t.deep], [1, t.deep]];
  const stops = (list) => list.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('');
  return `
<linearGradient id="fr-${name}-t" x1="0" y1="0" x2="0" y2="1">${stops(lit)}</linearGradient>
<linearGradient id="fr-${name}-l" x1="0" y1="0" x2="1" y2="0">${stops(lit)}</linearGradient>
<linearGradient id="fr-${name}-b" x1="0" y1="1" x2="0" y2="0">${stops(shade)}</linearGradient>
<linearGradient id="fr-${name}-r" x1="1" y1="0" x2="0" y2="0">${stops(shade)}</linearGradient>
<radialGradient id="fr-${name}-boss" cx=".36" cy=".3" r=".75"><stop offset="0" stop-color="${name === 'ebony' || name === 'walnut' ? '#fff6cf' : t.hi}"/><stop offset=".45" stop-color="${t.leaf}"/><stop offset="1" stop-color="${t.trimDeep}"/></radialGradient>
<linearGradient id="fr-${name}-leaf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${name === 'ebony' || name === 'walnut' ? '#fff0b8' : t.hi}"/><stop offset=".5" stop-color="${t.leaf}"/><stop offset="1" stop-color="${t.trimDeep}"/></linearGradient>`;
}

function frameSymbol(name) {
  const t = TONES[name];
  const leaf = `fill="url(#fr-${name}-leaf)" stroke="${t.deep}" stroke-opacity=".7" stroke-width=".7"`;
  // one carved corner (top-left); the other three are rotations of it
  const corner = `
<path d="M15 13C24 2.5 43 3 61 12.5C43 22 24 23.5 15 13Z" ${leaf}/>
<path d="M13 15C2.5 24 3 43 12.5 61C22 43 23.5 24 13 15Z" ${leaf}/>
<path d="M20 12.6C30 9 44 9.6 55 12.6M12.6 20C9 30 9.6 44 12.6 55" fill="none" stroke="${t.deep}" stroke-opacity=".45" stroke-width=".8"/>
<path d="M22 9.5C29 6.6 38 6.6 46 8.6M9.5 22C6.6 29 6.6 38 8.6 46" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width=".9" stroke-linecap="round"/>
<circle cx="13.5" cy="13.5" r="9.6" fill="${t.deep}" opacity=".55"/>
<circle cx="13" cy="13" r="9" fill="url(#fr-${name}-boss)" stroke="${t.deep}" stroke-opacity=".8" stroke-width=".7"/>
<circle cx="13" cy="13" r="5.2" fill="none" stroke="${t.deep}" stroke-opacity=".4" stroke-width=".8"/>
<circle cx="13" cy="13" r="2.2" fill="${t.trimDeep}" opacity=".7"/>`;
  // a small cartouche in the middle of each side
  const crest = `
<path d="M100 4L109 13L100 22L91 13Z" fill="url(#fr-${name}-boss)" stroke="${t.deep}" stroke-opacity=".7" stroke-width=".7"/>
<path d="M110 13C117 7.5 128 7.5 138 13C128 18.5 117 18.5 110 13ZM90 13C83 7.5 72 7.5 62 13C72 18.5 83 18.5 90 13Z" ${leaf}/>
<circle cx="100" cy="13" r="2.4" fill="${t.trimDeep}" opacity=".65"/>`;
  const turn = (inner) => [0, 90, 180, 270].map((a) => `<g transform="rotate(${a} 100 100)">${inner}</g>`).join('');
  return `<symbol id="frame-${name}" viewBox="0 0 200 200">
<polygon points="0,0 200,0 174,26 26,26" fill="url(#fr-${name}-t)"/>
<polygon points="0,0 26,26 26,174 0,200" fill="url(#fr-${name}-l)"/>
<polygon points="200,0 200,200 174,174 174,26" fill="url(#fr-${name}-r)"/>
<polygon points="0,200 26,174 174,174 200,200" fill="url(#fr-${name}-b)"/>
<path d="M0 0L26 26M200 0L174 26M0 200L26 174M200 200L174 174" stroke="${t.deep}" stroke-opacity=".55" stroke-width=".9"/>
<rect x="21.2" y="21.4" width="158" height="158" fill="none" stroke="${t.deep}" stroke-opacity=".7" stroke-width="3.6" stroke-dasharray="0 5.016" stroke-linecap="round"/>
<rect x="20.6" y="20.6" width="158" height="158" fill="none" stroke="${t.trim}" stroke-width="2.7" stroke-dasharray="0 5.016" stroke-linecap="round"/>
${turn(crest)}${turn(corner)}
<rect x=".5" y=".5" width="199" height="199" fill="none" stroke="${t.deep}" stroke-opacity=".7"/>
<path d="M1.5 198.5V1.5H198.5" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1"/>
<rect x="26" y="26" width="148" height="148" fill="none" stroke="${t.deep}" stroke-width="1.6"/>
</symbol>`;
}

/** Markup for one frame: an <svg> that <use>s the shared symbol. */
export const frameSvg = (variant = 'gilt') => `<svg class="frame" viewBox="0 0 200 200" aria-hidden="true"><use href="#frame-${FRAME_VARIANTS.includes(variant) ? variant : 'gilt'}"/></svg>`;

// ───────── cameo (avatar) ─────────

export const cameoSvg = (avatar, label = '') => `<svg class="cameo" viewBox="0 0 64 64" ${label ? `role="img" aria-label="${label.replace(/[^\w .-]/g, '')}"` : 'aria-hidden="true"'}><ellipse cx="32.6" cy="33.4" rx="29" ry="31" fill="#000" opacity=".35"/><g clip-path="url(#cameo-clip)">${cameoArt(avatar)}<ellipse cx="32" cy="32" rx="26" ry="29" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="5"/></g><ellipse cx="32" cy="32" rx="27.4" ry="30.4" fill="none" stroke="url(#gold-ring)" stroke-width="4.4"/><ellipse cx="32" cy="32" rx="29.7" ry="32.7" fill="none" stroke="#4a330c" stroke-width=".8"/><ellipse cx="32" cy="32" rx="25.2" ry="28.2" fill="none" stroke="#4a330c" stroke-width=".8"/><ellipse cx="32" cy="32" rx="27.4" ry="30.4" fill="none" stroke="#fff3c4" stroke-width="1" stroke-dasharray="0 3.02" stroke-linecap="round" opacity=".85"/></svg>`;

// ───────── rosette ─────────

function scallop(cx, cy, r1, r2, n) {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 0.5) / n) * Math.PI * 2;
    const a2 = ((i + 1) / n) * Math.PI * 2;
    const p = (a, r) => `${(cx + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)}`;
    d += `${i ? '' : `M${p(a0, r2)}`}Q${p(a1, r1 * 1.12)} ${p(a2, r2)}`;
  }
  return `${d}Z`;
}

export function rosetteSvg(label = '1st', tone = 'red') {
  const c = tone === 'blue' ? ['#3d62b3', '#22386f', '#6f92dd'] : ['#cf3a2b', '#8a1f17', '#ee7a63'];
  let pleats = '';
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    pleats += `M${(50 + Math.cos(a) * 21).toFixed(1)} ${(46 + Math.sin(a) * 21).toFixed(1)}L${(50 + Math.cos(a) * 41).toFixed(1)} ${(46 + Math.sin(a) * 41).toFixed(1)}`;
  }
  return `<svg class="rosette" viewBox="0 0 100 132" aria-hidden="true">
<path d="M38 70L24 128L38 117L47 130L52 72Z" fill="${c[1]}"/><path d="M62 70L76 128L62 117L53 130L48 72Z" fill="${c[0]}"/>
<path d="M38 70L24 128L38 117" fill="none" stroke="#000" stroke-opacity=".25"/>
<path d="${scallop(50, 46, 44, 40, 14)}" fill="${c[1]}"/>
<path d="${scallop(50, 46, 39, 35, 14)}" fill="${c[0]}"/>
<path d="${pleats}" stroke="${c[1]}" stroke-width="1.1" opacity=".7"/>
<path d="${scallop(50, 46, 28, 25, 14)}" fill="${c[2]}" opacity=".5"/>
<circle cx="50" cy="46" r="21" fill="url(#gold-disc)" stroke="#6b4e17" stroke-width="1"/>
<circle cx="50" cy="46" r="17.4" fill="none" stroke="#6b4e17" stroke-opacity=".55" stroke-width=".8" stroke-dasharray="1.2 1.6"/>
<text x="50" y="52.5" text-anchor="middle" font-family="'Playfair Display',Didot,serif" font-style="italic" font-weight="800" font-size="${label.length > 3 ? 11 : 17}" fill="#3a2607">${label}</text>
</svg>`;
}

// ───────── icons (stroke icons drawn for this game) ─────────

const icon = (body) => `<svg viewBox="0 0 24 24" class="icon" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const ICONS = {
  soundOn: icon('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" fill="currentColor" stroke-width="1.2"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>'),
  soundOff: icon('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" fill="currentColor" stroke-width="1.2"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  leave: icon('<path d="M10 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h4"/><path d="M14 8l4 4-4 4M18 12H9.5"/>'),
  undo: icon('<path d="M8 5.5L4 9.5l4 4"/><path d="M4.5 9.5H14a5 5 0 0 1 0 10H9"/>'),
  clear: icon('<path d="M5 7h14M9.5 7V4.8h5V7M7 7l.8 12h8.4L17 7M10.3 10.5v5.5M13.7 10.5v5.5"/>'),
  check: icon('<path d="M4.5 12.5l5 5L19.5 6.5" stroke-width="2.6"/>'),
  share: icon('<path d="M12 15V4M8 7.5L12 3.5l4 4"/><path d="M6 11.5v7.5h12v-7.5"/>'),
  plus: icon('<path d="M12 5v14M5 12h14" stroke-width="2.4"/>'),
  minus: icon('<path d="M5 12h14" stroke-width="2.4"/>'),
  close: icon('<path d="M6 6l12 12M18 6L6 18" stroke-width="2.2"/>'),
  prev: icon('<path d="M14.5 5.5L8 12l6.5 6.5" stroke-width="2.4"/>'),
  next: icon('<path d="M9.5 5.5L16 12l-6.5 6.5" stroke-width="2.4"/>'),
  brush: icon('<path d="M19.5 3.5c-3 1.6-7.6 6.3-9.3 9.4l2.4 2.4c3.1-1.7 7.8-6.3 9.4-9.3Z" fill="currentColor" stroke-width="1"/><path d="M8.6 14.4c-2.4.2-3.4 1.8-3.6 3.6-.1 1-.6 1.6-1.5 2 2.8.9 6.9.3 7.3-3.4Z" fill="currentColor" stroke-width="1"/>'),
  crown: icon('<path d="M4 17.5L3 8l5 4 4-6.5L16 12l5-4-1 9.5Z" fill="currentColor" stroke-width="1"/>'),
};

// ───────── wallpaper, parquet, rope ─────────

/** Tone-on-tone damask: an ogee lattice with a palmette in every cell. */
export function damaskTile() {
  const W = 96; const H = 144;
  const ogee = (cx, cy) => {
    const x0 = cx - W / 2; const x1 = cx + W / 2; const y0 = cy - H / 2; const y1 = cy + H / 2;
    return `M${cx} ${y0}C${cx} ${y0 + H / 5} ${x1} ${cy - H / 5} ${x1} ${cy}C${x1} ${cy + H / 5} ${cx} ${y1 - H / 5} ${cx} ${y1}C${cx} ${y1 - H / 5} ${x0} ${cy + H / 5} ${x0} ${cy}C${x0} ${cy - H / 5} ${cx} ${y0 + H / 5} ${cx} ${y0}Z`;
  };
  const palmette = `
<path d="M0-40C9-27 9-13 0-3C-9-13-9-27 0-40Z"/>
<path d="M3-2C13-9 22-15 23-29C30-15 21-1 5 4Z"/><path d="M-3-2C-13-9-22-15-23-29C-30-15-21-1-5 4Z"/>
<path d="M4 7C16 3 27 5 33-5C34 10 20 17 4 13Z"/><path d="M-4 7C-16 3-27 5-33-5C-34 10-20 17-4 13Z"/>
<path d="M3 16C12 18 18 25 16 33C10 30 5 24 3 16Z"/><path d="M-3 16C-12 18-18 25-16 33C-10 30-5 24-3 16Z"/>
<path d="M0 15C5 23 5 33 0 42C-5 33-5 23 0 15Z"/>
<circle cx="0" cy="-47" r="2.6"/><circle cx="0" cy="49" r="2.2"/>`;
  const flower = `
<path d="M0-13C5-7 5-3 0 0C-5-3-5-7 0-13Z"/><path d="M0 13C5 7 5 3 0 0C-5 3-5 7 0 13Z"/>
<path d="M-13 0C-7-5-3-5 0 0C-3 5-7 5-13 0Z"/><path d="M13 0C7-5 3-5 0 0C3 5 7 5 13 0Z"/>`;
  const at = (x, y, body, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${body}</g>`;
  const corners = [[0, 0], [W, 0], [0, H], [W, H]];
  const motifs = at(W / 2, H / 2, palmette, 0.82) + corners.map(([x, y]) => at(x, y, palmette, 0.82)).join('')
    + [[W / 2, 0], [W / 2, H], [0, H / 2], [W, H / 2]].map(([x, y]) => at(x, y, flower, 0.7)).join('');
  const lattice = `${ogee(W / 2, H / 2)}${corners.map(([x, y]) => ogee(x, y)).join('')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<g fill="#000" opacity=".16" transform="translate(.9 1.3)">${motifs}</g>
<g fill="#fff" opacity=".075">${motifs}</g>
<path d="${lattice}" fill="none" stroke="#000" stroke-opacity=".14" stroke-width="5"/>
<path d="${lattice}" fill="none" stroke="#fff" stroke-opacity=".07" stroke-width="1.4" stroke-dasharray="1 3.4" stroke-linecap="round"/>
</svg>`;
}

/** Chevron parquet tile (the floor element adds the perspective and polish). */
export function parquetTile() {
  const planks = [];
  const tones = ['#8d5c30', '#7d4f27', '#97663a', '#74481f'];
  for (let i = -1; i < 3; i++) {
    const y = i * 12;
    planks.push(`<polygon points="0,${y + 12} 24,${y} 24,${y + 12} 0,${y + 24}" fill="${tones[(i + 4) % 2]}"/>`);
    planks.push(`<polygon points="24,${y} 48,${y + 12} 48,${y + 24} 24,${y + 12}" fill="${tones[2 + ((i + 4) % 2)]}"/>`);
  }
  let seams = '';
  for (let i = -1; i < 3; i++) seams += `M0 ${i * 12 + 12}L24 ${i * 12}L48 ${i * 12 + 12}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="24" viewBox="0 0 48 24">${planks.join('')}<path d="${seams}M24 0V24M0 0V24" fill="none" stroke="#2b1708" stroke-opacity=".55" stroke-width=".8"/><path d="${seams}" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width=".5" transform="translate(0 .9)"/></svg>`;
}

/** Velvet rope between two brass stanchions, stretched to the element's width. */
export function ropeSvg() {
  const post = (x) => `
<ellipse cx="${x}" cy="93" rx="15" ry="4.5" fill="#000" opacity=".4"/>
<path d="M${x - 13} 92c0-5 26-5 26 0v2h-26Z" fill="url(#brass-v)" stroke="#4a330c" stroke-width=".6"/>
<rect x="${x - 3.2}" y="20" width="6.4" height="70" fill="url(#brass-h)" stroke="#4a330c" stroke-width=".5"/>
<rect x="${x - 5.5}" y="24" width="11" height="4" rx="1.5" fill="url(#brass-h)" stroke="#4a330c" stroke-width=".5"/>
<circle cx="${x}" cy="14" r="7.5" fill="url(#gold-disc)" stroke="#4a330c" stroke-width=".6"/>`;
  return `<svg class="rope" viewBox="0 0 390 100" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
<path d="M34 30Q195 92 356 30" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="9" transform="translate(0 4)"/>
<path d="M34 30Q195 92 356 30" fill="none" stroke="#7d1420" stroke-width="8.5" stroke-linecap="round"/>
<path d="M34 30Q195 92 356 30" fill="none" stroke="#c4374a" stroke-width="3" stroke-linecap="round" stroke-dasharray="7 5" transform="translate(0 -1.6)" opacity=".8"/>
<path d="M34 30Q195 92 356 30" fill="none" stroke="#3d060e" stroke-width="2" stroke-linecap="round" transform="translate(0 3)" opacity=".7"/>
${post(30)}${post(360)}
<circle cx="36" cy="30" r="4" fill="url(#gold-disc)" stroke="#4a330c" stroke-width=".6"/><circle cx="354" cy="30" r="4" fill="url(#gold-disc)" stroke="#4a330c" stroke-width=".6"/>
</svg>`;
}

/** Inject shared gradients and frame symbols, and set the generated CSS images. */
export function installDecor(doc = document) {
  const holder = doc.createElement('div');
  holder.innerHTML = `<svg class="defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
<linearGradient id="gold-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".35" stop-color="#d9b55a"/><stop offset=".65" stop-color="#9c7426"/><stop offset="1" stop-color="#e8c873"/></linearGradient>
<radialGradient id="gold-disc" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff6cf"/><stop offset=".5" stop-color="#deb85c"/><stop offset="1" stop-color="#8a651f"/></radialGradient>
<linearGradient id="brass-h" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a651f"/><stop offset=".35" stop-color="#fbe9ae"/><stop offset=".6" stop-color="#cfa548"/><stop offset="1" stop-color="#6b4e17"/></linearGradient>
<linearGradient id="brass-v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbe9ae"/><stop offset="1" stop-color="#8a651f"/></linearGradient>
<clipPath id="cameo-clip"><ellipse cx="32" cy="32" rx="26.4" ry="29.4"/></clipPath>
${FRAME_VARIANTS.map(frameDefs).join('')}
</defs>${FRAME_VARIANTS.map(frameSymbol).join('')}</svg>`;
  doc.body.append(holder.firstChild);
  const root = doc.documentElement.style;
  root.setProperty('--damask', uri(damaskTile()));
  root.setProperty('--parquet', uri(parquetTile()));
}
