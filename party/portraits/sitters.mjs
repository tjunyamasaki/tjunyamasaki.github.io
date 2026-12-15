// The cast of cameo avatars ("sitters"). Pure data plus an SVG string builder,
// so the bot painters can look at a sitter's hair and the UI can draw them.
// An avatar on the wire is { sitter: 0..11, back: 0..5 }.

export const SKINS = ['#f6d7ba', '#e8b48e', '#c98d62', '#9c653f', '#6d4428'];

// `paint` is the palette index (strokes.mjs) a bot reaches for to paint that hair.
export const HAIRS = [
  { hex: '#2a1f1a', paint: 0 },
  { hex: '#6f4326', paint: 1 },
  { hex: '#d9a53a', paint: 5 },
  { hex: '#b9482c', paint: 3 },
  { hex: '#dcd8cf', paint: 9 },
  { hex: '#3d62b3', paint: 7 },
  { hex: '#d96d96', paint: 4 },
];

export const HAIR_STYLES = ['bald', 'crop', 'long', 'curls', 'bun', 'bob', 'mohawk', 'pigtails'];

export const BACKS = ['#8a2331', '#1f5a43', '#22386f', '#7a5a1e', '#57306b', '#2a6673'];

export const SITTERS = [
  { skin: 1, hair: 1, style: 'crop', extra: 'glasses' },
  { skin: 0, hair: 3, style: 'long', extra: 'freckles' },
  { skin: 3, hair: 0, style: 'curls', extra: 'earrings' },
  { skin: 2, hair: 0, style: 'bun', extra: 'none' },
  { skin: 0, hair: 2, style: 'bob', extra: 'bow' },
  { skin: 4, hair: 0, style: 'crop', extra: 'beard' },
  { skin: 1, hair: 4, style: 'bald', extra: 'moustache' },
  { skin: 2, hair: 5, style: 'mohawk', extra: 'earrings' },
  { skin: 0, hair: 6, style: 'pigtails', extra: 'glasses' },
  { skin: 3, hair: 1, style: 'long', extra: 'none' },
  { skin: 1, hair: 0, style: 'curls', extra: 'monocle' },
  { skin: 4, hair: 4, style: 'bun', extra: 'glasses' },
];

export const cleanAvatar = (avatar) => {
  const sitter = Number.isInteger(avatar?.sitter) && avatar.sitter >= 0 && avatar.sitter < SITTERS.length ? avatar.sitter : 0;
  const back = Number.isInteger(avatar?.back) && avatar.back >= 0 && avatar.back < BACKS.length ? avatar.back : 0;
  return { sitter, back };
};

export const sitterOf = (avatar) => SITTERS[cleanAvatar(avatar).sitter];

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + (amount < 0 ? v : 255 - v) * amount)));
  const r = f(n >> 16); const g = f((n >> 8) & 255); const b = f(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/**
 * Inner artwork of a cameo, for a 64 x 64 viewBox. The caller wraps it in an
 * <svg> and gives it the oval gilt mount (see decor.mjs).
 */
export function cameoArt(avatar) {
  const { sitter, back } = cleanAvatar(avatar);
  const s = SITTERS[sitter];
  const skin = SKINS[s.skin];
  const skinDark = shade(skin, -0.16);
  const hair = HAIRS[s.hair].hex;
  const hairLight = shade(hair, 0.22);
  const bg = BACKS[back];
  const coat = shade(bg, -0.45);
  const ink = '#2a1d16';
  const p = [];
  p.push(`<rect width="64" height="64" fill="${bg}"/>`);
  p.push(`<ellipse cx="32" cy="24" rx="30" ry="26" fill="${shade(bg, 0.22)}" opacity=".55"/>`);
  // hair that sits behind the head
  if (s.style === 'long') p.push(`<path d="M18.5 31C16 11 48 11 45.5 31L48 54H16Z" fill="${hair}"/>`);
  if (s.style === 'bob') p.push(`<path d="M18 29C17 11 47 11 46 29V37C46 42 41 43 38 43H26C23 43 18 42 18 37Z" fill="${hair}"/>`);
  if (s.style === 'pigtails') p.push(`<ellipse cx="16.5" cy="33" rx="4.6" ry="6.4" fill="${hair}"/><ellipse cx="47.5" cy="33" rx="4.6" ry="6.4" fill="${hair}"/>`);
  if (s.style === 'bun') p.push(`<circle cx="32" cy="12.5" r="5.6" fill="${hair}"/>`);
  if (s.style === 'curls') p.push([[20, 26], [20.5, 19], [25, 14], [32, 12.5], [39, 14], [43.5, 19], [44, 26]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5.4" fill="${hair}"/>`).join(''));
  // shoulders, neck, head
  p.push(`<path d="M7 66C7 52 19 49 26 47.5H38C45 49 57 52 57 66Z" fill="${coat}"/>`);
  p.push(`<path d="M26 47.5L32 55L38 47.5Z" fill="${shade(bg, 0.75)}"/>`);
  p.push(`<rect x="28" y="39" width="8" height="10" rx="2" fill="${skinDark}"/>`);
  p.push(`<ellipse cx="21" cy="31.5" rx="2" ry="3" fill="${skinDark}"/><ellipse cx="43" cy="31.5" rx="2" ry="3" fill="${skinDark}"/>`);
  p.push(`<ellipse cx="32" cy="30" rx="11" ry="13" fill="${skin}"/>`);
  // hair in front
  if (s.style === 'crop' || s.style === 'bun' || s.style === 'pigtails' || s.style === 'long') {
    p.push(`<path d="M20.6 29C18.5 14 45.5 14 43.4 29C41 23 37 21 32 21C27 21 23 23 20.6 29Z" fill="${hair}"/>`);
  }
  if (s.style === 'bob') p.push(`<path d="M20.4 30C19 15 45 15 43.6 30L43 24.5H21Z" fill="${hair}"/>`);
  if (s.style === 'curls') p.push([[24, 19.5], [29.5, 17.5], [35, 17.5], [40, 19.5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.2" fill="${hairLight}"/>`).join(''));
  if (s.style === 'mohawk') p.push(`<path d="M28 21L27 9L30 14L32 6L34 14L37 9L36 21Z" fill="${hair}"/>`);
  if (s.style === 'bald') p.push(`<path d="M25 21Q28 18.5 31 18.5" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.2" stroke-linecap="round"/>`);
  // face
  p.push(`<circle cx="25" cy="35" r="2.6" fill="#e2779a" opacity=".35"/><circle cx="39" cy="35" r="2.6" fill="#e2779a" opacity=".35"/>`);
  p.push(`<circle cx="27.4" cy="30.5" r="1.45" fill="${ink}"/><circle cx="36.6" cy="30.5" r="1.45" fill="${ink}"/>`);
  p.push(`<path d="M28 36.4Q32 39.6 36 36.4" fill="none" stroke="${ink}" stroke-width="1.2" stroke-linecap="round"/>`);
  if (s.extra === 'glasses') p.push(`<g fill="none" stroke="${ink}" stroke-width="1"><circle cx="27.2" cy="30.5" r="3.7"/><circle cx="36.8" cy="30.5" r="3.7"/><path d="M30.9 30.2h2.2"/></g>`);
  if (s.extra === 'monocle') p.push(`<g fill="none" stroke="#d9a53a" stroke-width="1"><circle cx="36.8" cy="30.5" r="3.9"/><path d="M40 33.5Q42 40 40.5 46" stroke-width=".7"/></g>`);
  if (s.extra === 'moustache') p.push(`<path d="M32 34.2C29 32.6 25.5 33.6 24.6 36C27.5 36.6 30.5 36.4 32 35.2C33.5 36.4 36.5 36.6 39.4 36C38.5 33.6 35 32.6 32 34.2Z" fill="${hair}"/>`);
  if (s.extra === 'beard') p.push(`<path d="M21.4 32C21.5 40 26 44.2 32 44.2C38 44.2 42.5 40 42.6 32C40.5 36.5 37 34.6 32 34.6C27 34.6 23.5 36.5 21.4 32Z" fill="${hair}"/><path d="M28.6 37.6Q32 39.6 35.4 37.6" fill="none" stroke="${skin}" stroke-width="1.1" stroke-linecap="round"/>`);
  if (s.extra === 'bow') p.push(`<path d="M32 49.5L26.5 46.2V52.8ZM32 49.5L37.5 46.2V52.8Z" fill="#e3a81f"/><circle cx="32" cy="49.5" r="1.3" fill="#b9801a"/>`);
  if (s.extra === 'earrings') p.push(`<circle cx="20.8" cy="35.4" r="1.3" fill="#e9bd4d"/><circle cx="43.2" cy="35.4" r="1.3" fill="#e9bd4d"/>`);
  if (s.extra === 'freckles') p.push(`<g fill="#b0683f" opacity=".7"><circle cx="25" cy="33.6" r=".55"/><circle cx="26.8" cy="34.6" r=".55"/><circle cx="23.8" cy="35.2" r=".55"/><circle cx="39" cy="33.6" r=".55"/><circle cx="37.2" cy="34.6" r=".55"/><circle cx="40.2" cy="35.2" r=".55"/></g>`);
  return p.join('');
}
