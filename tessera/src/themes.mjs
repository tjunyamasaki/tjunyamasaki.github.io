// Board themes. Everything that decides how the kingdom looks — painted tile
// faces, the life that grows on them, sky, sea, light, effects and the pieces —
// reads its palette and switches from the active theme here. The rules never do.

const KINGDOM = {
  id: 'kingdom',
  label: 'Kingdom',
  blurb: 'Green meadows, red roofs and a summer sea',
  art: {
    grassA: '#83b84f', grassB: '#5d9a3a', grassC: '#a3c962',
    road: '#dcbc85', roadEdge: '#a9875a', rut: '#c4a26f',
    stone: '#d9c49b', stoneB: '#c4aa7f', mortar: '#93795a', wall: '#7b664e',
    abbey: '#e8dfc6', abbeyLine: '#c9b994', plaza: '#d2b98d',
    flowers: ['#fff4d6', '#f6d24a', '#e889b5', '#b49cf0'],
    speck: 0.88, drifts: false,
    // The River: deep and shallow water, foam, banks and bridges.
    waterDeep: '#2f78a8', waterShallow: '#5fb4cf', foam: '#d9f2f4', bank: '#b9a46f', bankGrass: '#6f9a45',
    plank: '#9a6b43', plankB: '#7c5232', parapet: '#cdbb95',
  },
  life: {
    walls: ['#f1e6cc', '#ead6ad', '#e2c9a0', '#f5eddc', '#dcb994', '#e9dcc0'],
    roofs: ['#b4513a', '#c2643e', '#9c4531', '#a95c3b', '#7a5548', '#8d4a3c', '#5f6f86'],
    roofTone: '#5f6f86',
    leaves: ['#5c9a3b', '#4f8c36', '#6aa743', '#3f7a35', '#78ad49', '#8bb24a'],
    pines: ['#2f6a3c', '#3a7542', '#2a5e3a'],
    pineSnow: null,
    trunk: '#6e4b32', pineTrunk: '#6b4a33',
    crops: ['#e5c35a', '#d8b34b', '#9cc45a', '#b9cf63', '#a585cf', '#e0a94a'],
    flowers: ['#fff3d1', '#f7d34a', '#ef8fb9', '#b9a2f2', '#f08b5b'],
    tufts: ['#4f8f35', '#6aa846', '#5a9a3b'],
    stone: ['#b7a07c', '#ad9572', '#c2ab86'],
    towerCap: '#9c8768', towerRoofs: ['#5f6f86', '#a24a35', '#6b5d78'],
    keep: { wall: '#d9c7a2', ledge: '#a89070', tower: '#e3d3b1', roof: '#3e5aa5' },
    gate: { post: '#c8b28b', beam: '#bba57f', roof: '#a24a35' },
    abbey: { wall: '#efe6cf', roof: '#6a5f7a', apse: '#e6dcc2', tower: '#f3ecd9', spire: '#5a4f6c', gold: '#d8b25a' },
    hedge: '#4e8a3a', beds: ['#7a5a3c', '#8d6a45'],
    farmhouse: ['#a4473a', '#b55a3e', '#efe2c5'], farmRoof: '#5b4636',
    mill: { wall: '#efe7d6', roof: '#8d4a3c' },
    stack: '#e2bf55', apple: '#d9473a', rock: '#9a9488',
    well: '#a59072', water: '#4f88b3', crossWater: '#3f6d8f', crossRoof: '#9c4531',
    shrine: '#d7c8a6',
    lampPost: '#4b3a2c', lamp: '#5a4636', window: '#3b2a1c', chimney: '#6f5a4b',
    animal: 'sheep',
    clothes: ['#b5483d', '#3f6fb5', '#d7a933', '#5f8d4e', '#7d5aa6', '#c97b3b', '#e9e1cf', '#556070'],
    monk: '#6b4f3a', hat: null,
    smoke: { color: '#f4f2ee', emissive: '#55524c', opacity: 0.32 },
    reeds: ['#6f8f3a', '#86a24a', '#5c7d34'], frozenRiver: false,
    fireflies: true, snowmen: false, ponds: false,
  },
  world: {
    // Sky keyframes around a day: phase 0 is late morning.
    sky: [
      { p: 0.0, elev: 0.95, sun: '#fff4e0', sunI: 2.6, hemiS: '#cfe6ff', hemiG: '#5a6e3a', hemiI: 1.25, top: '#5e9ee0', hor: '#cfe4f2', night: 0, sea: '#3f93a8' },
      { p: 0.2, elev: 0.55, sun: '#ffe2b0', sunI: 2.4, hemiS: '#d8e4f5', hemiG: '#5e6a3c', hemiI: 1.1, top: '#6aa0d8', hor: '#f0dcc0', night: 0, sea: '#3b8ba0' },
      { p: 0.3, elev: 0.2, sun: '#ffb070', sunI: 2.1, hemiS: '#f2c9a8', hemiG: '#5a4a3a', hemiI: 0.85, top: '#5a74b8', hor: '#f6b27e', night: 0.25, sea: '#3a6f8a' },
      { p: 0.38, elev: 0.06, sun: '#ff8a5a', sunI: 1.2, hemiS: '#9a8ab8', hemiG: '#3a3040', hemiI: 0.6, top: '#2f3f78', hor: '#d98a74', night: 0.65, sea: '#2b4d6c' },
      { p: 0.48, elev: 0.75, sun: '#a9c4ff', sunI: 0.75, hemiS: '#6a80bb', hemiG: '#232a3a', hemiI: 0.7, top: '#0c1530', hor: '#26355e', night: 1, sea: '#15304a' },
      { p: 0.72, elev: 0.75, sun: '#a9c4ff', sunI: 0.75, hemiS: '#6a80bb', hemiG: '#232a3a', hemiI: 0.7, top: '#0c1530', hor: '#26355e', night: 1, sea: '#15304a' },
      { p: 0.84, elev: 0.12, sun: '#ffb4a0', sunI: 1.3, hemiS: '#b8a8d0', hemiG: '#40384a', hemiI: 0.7, top: '#4a5ea8', hor: '#f0b8a0', night: 0.45, sea: '#2f5a78' },
      { p: 0.93, elev: 0.5, sun: '#ffe9c8', sunI: 2.2, hemiS: '#d5e3f8', hemiG: '#566a3a', hemiI: 1.05, top: '#5f98d8', hor: '#e6e0d0', night: 0, sea: '#3b8ba0' },
    ],
    // Tile sides, from the turf at the top to the deep earth below.
    box: { turf: '#5d8a3b', top: '#7b6a49', mid: '#5d4c36', low: '#3a3026' },
    sea: { roughness: 0.32, metalness: 0.05, wave: 1 },
    floes: false, snow: false, aurora: false, exposure: 1.05,
  },
  piece: { shape: 'meeple', outline: '#fff6dc', roughness: 0.42, metalness: 0.05, glow: 0.12 },
  fx: {
    dust: ['#c9b48a', '#a68f68', '#e2d3b0'],
    sparkle: ['#fff6c8', '#d8ff9a', '#ffffff'],
    ring: '#fff2cc', cheer: '#fff3c4', home: '#fff6c8',
  },
};

const FROST = {
  id: 'frost',
  label: 'Frost',
  blurb: 'Deep snow, red timber houses, a frozen sea and the northern lights',
  art: {
    // Snowfields: bright drifts with cold blue shadows.
    grassA: '#f4f8fc', grassB: '#d3e0ec', grassC: '#ffffff',
    // Roads are trodden snow between banks, with dark wheel ruts.
    road: '#c8c2bd', roadEdge: '#f1f5f9', rut: '#9c938c',
    // Town cobbles under a dusting of snow.
    stone: '#dfe5ec', stoneB: '#c2ccd7', mortar: '#8f99a6', wall: '#56606d',
    abbey: '#eef2f6', abbeyLine: '#bcc7d3', plaza: '#d3dae2',
    flowers: ['#8a95a3', '#6d7886', '#b7dcf5', '#c2303a'],
    speck: 0.95, drifts: true,
    // The river freezes: blue ice with white cracks, between snowy banks.
    waterDeep: '#86bcd8', waterShallow: '#bfe0ef', foam: '#f4fbfe', bank: '#cfd9e3', bankGrass: '#e3ebf3',
    plank: '#6e5040', plankB: '#55392b', parapet: '#dde3ea',
  },
  life: {
    // Falu-red, ochre and tarred timber houses under thick snow.
    walls: ['#9b3a2e', '#b0452f', '#c9a15c', '#5a4334', '#e9e2d6', '#7f3328', '#6b7c8c'],
    roofs: ['#f6f9fc', '#eef3f8', '#e4ecf4', '#f6f9fc', '#e9f0f7'],
    roofTone: '#4c5868',
    leaves: ['#eef3f8', '#9fb5a9', '#d3dee8', '#7f9a8b', '#e4ebf2'],
    pines: ['#1f4a3a', '#25543f', '#1b4234'],
    pineSnow: '#f3f7fb',
    trunk: '#efeae2', pineTrunk: '#4e3b2e',
    crops: ['#e6edf4', '#d9e3ed', '#cfdbe7'],
    flowers: ['#c41e2e', '#e0353b', '#f4f7fb', '#9fd0ff'],
    tufts: ['#c9d8e6', '#e4edf5', '#b4c6d8'],
    stone: ['#a9b3bf', '#9aa4b2', '#b7c0cb'],
    towerCap: '#8c96a3', towerRoofs: ['#f3f7fb', '#eef4fa', '#e6eef6'],
    keep: { wall: '#dfe6ee', ledge: '#9aa6b4', tower: '#eef2f6', roof: '#3e5aa5' },
    gate: { post: '#b9c2cd', beam: '#a7b1bd', roof: '#f3f7fb' },
    abbey: { wall: '#eef1f4', roof: '#f4f8fb', apse: '#e3e9ef', tower: '#f5f7fa', spire: '#4f5d73', gold: '#e3c46a' },
    hedge: '#dbe6f0', beds: ['#5a4a3e', '#4c3f35'],
    farmhouse: ['#9b3a2e', '#b0452f', '#5a4334'], farmRoof: '#f3f7fb',
    mill: { wall: '#8a3a2e', roof: '#f3f7fb' },
    stack: '#6e5038', apple: '#c41e2e', rock: '#7d8794',
    well: '#a7b1bd', water: '#cfeaf7', crossWater: '#cfeaf7', crossRoof: '#f3f7fb',
    shrine: '#e3e9ef',
    lampPost: '#2f3338', lamp: '#3a3f46', window: '#3b2a1c', chimney: '#4a4448',
    animal: 'reindeer',
    clothes: ['#8b2a2a', '#2e4f7a', '#e7e3da', '#3e5d4a', '#6a4a7a', '#c56a2a', '#1f2f45', '#b22a3a'],
    monk: '#3a4250', hat: ['#c8323a', '#f4f7fb'],
    smoke: { color: '#f7f8fa', emissive: '#6a6f78', opacity: 0.5 },
    reeds: ['#c9b48a', '#b39d72', '#e6eef5'], frozenRiver: true,
    fireflies: false, snowmen: true, ponds: true,
  },
  world: {
    sky: [
      { p: 0.0, elev: 0.9, sun: '#fff6ea', sunI: 2.2, hemiS: '#dcecff', hemiG: '#c4d3e3', hemiI: 1.3, top: '#7fa9d6', hor: '#e6eff7', night: 0, sea: '#6aa5c4' },
      { p: 0.2, elev: 0.55, sun: '#ffe8cc', sunI: 2.0, hemiS: '#e4ecf8', hemiG: '#b8c8da', hemiI: 1.15, top: '#86a8d6', hor: '#f2e6dc', night: 0, sea: '#68a0bf' },
      { p: 0.3, elev: 0.2, sun: '#ffb98a', sunI: 1.8, hemiS: '#f0d2c6', hemiG: '#98a3b8', hemiI: 0.9, top: '#6f7fbf', hor: '#f4c0a0', night: 0.25, sea: '#6688b0' },
      { p: 0.38, elev: 0.06, sun: '#ff9a7a', sunI: 1.05, hemiS: '#a89ac8', hemiG: '#4a4a66', hemiI: 0.65, top: '#2c3a78', hor: '#c98aa0', night: 0.65, sea: '#5a6f92' },
      { p: 0.48, elev: 0.75, sun: '#b8d0ff', sunI: 0.8, hemiS: '#7088c8', hemiG: '#3a4866', hemiI: 0.78, top: '#06102a', hor: '#1b2f55', night: 1, sea: '#2a3f5a' },
      { p: 0.72, elev: 0.75, sun: '#b8d0ff', sunI: 0.8, hemiS: '#7088c8', hemiG: '#3a4866', hemiI: 0.78, top: '#06102a', hor: '#1b2f55', night: 1, sea: '#2a3f5a' },
      { p: 0.84, elev: 0.12, sun: '#ffc0b0', sunI: 1.15, hemiS: '#c0b4dc', hemiG: '#5a5872', hemiI: 0.75, top: '#4a5aa8', hor: '#f0c0c0', night: 0.45, sea: '#6f86a8' },
      { p: 0.93, elev: 0.5, sun: '#fff0dc', sunI: 1.95, hemiS: '#dfe9fa', hemiG: '#bdccdd', hemiI: 1.12, top: '#7aa2d4', hor: '#eae8ea', night: 0, sea: '#69a3c2' },
    ],
    box: { turf: '#eef4fa', top: '#8a8794', mid: '#5f5c69', low: '#3a3842' },
    sea: { roughness: 0.2, metalness: 0.12, wave: 0.25 },
    floes: true, snow: true, aurora: true, exposure: 0.98,
  },
  // A hooded traveller in glazed enamel, outlined in frost.
  piece: { shape: 'hooded', outline: '#e6f4ff', roughness: 0.28, metalness: 0.08, glow: 0.16 },
  fx: {
    dust: ['#ffffff', '#e3f0fb', '#c9dcef'],
    sparkle: ['#ffffff', '#c6ecff', '#e8f8ff'],
    ring: '#dff2ff', cheer: '#e6f6ff', home: '#e8f6ff',
  },
};

export const THEMES = { kingdom: KINGDOM, frost: FROST };
export const THEME_IDS = Object.keys(THEMES);

let current = KINGDOM;
/** The theme the board is drawn in right now. */
export const activeTheme = () => current;
export function setActiveTheme(id) {
  current = THEMES[id] || KINGDOM;
  return current;
}
