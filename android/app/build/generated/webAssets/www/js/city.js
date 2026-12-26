// City layout, building data and points of interest for Vice City.
import { clamp, dist2, mulberry32, hash2, roundRect, TAU } from './utils.js';

export const WORLD = { w: 6000, h: 3750 };
export const LAND = { x: 70, y: 50, w: 5160, h: 3380, r: 210 };
export const PIER = { x: 4970, y: 1705, w: 520, h: 190 };
export const TILE_W = 1500;
export const TILE_H = 1250;
export const TILE_COLS = 4;
export const TILE_ROWS = 3;

export const VROADS = [
  { c: 330, w: 130 }, { c: 1280, w: 120 }, { c: 2260, w: 160 },
  { c: 3200, w: 130 }, { c: 4090, w: 140 }, { c: 4720, w: 110 },
];
export const HROADS = [
  { c: 300, w: 120 }, { c: 1050, w: 130 }, { c: 1800, w: 130 },
  { c: 2550, w: 130 }, { c: 3260, w: 110 },
];
export const GRID_X = VROADS.map(v => v.c);
export const GRID_Y = HROADS.map(h => h.c);

const COLS = [
  { x: 395, w: 825 }, { x: 1340, w: 840 }, { x: 2340, w: 795 }, { x: 3265, w: 755 }, { x: 4160, w: 505 },
];
const ROWS = [
  { y: 360, h: 625 }, { y: 1115, h: 620 }, { y: 1865, h: 620 }, { y: 2615, h: 590 },
];
const BLOCK_META = [
  ['Little Havana', 'paved'], ['Financial District', 'plaza'], ['Downtown', 'plaza'], ['Design District', 'concrete'], ['Ocean Drive', 'plaza'],
  ['Vice Shores', 'grass'], ['Neon Strip', 'asphalt'], ['Vice Park', 'park'], ['Warehouse District', 'concrete'], ['Ocean Drive', 'plaza'],
  ['Coral Gardens', 'grass'], ['Calle Ocho', 'concrete'], ['Bayside', 'plaza'], ['Port of Vice', 'concrete'], ['Ocean Drive', 'plaza'],
  ['Wynwood', 'paved'], ['Little Havana', 'paved'], ['Civic Center', 'plaza'], ['Vice Docks', 'asphalt'], ['South Beach', 'plaza'],
];

export const BLOCKS = [];
for (let r = 0; r < 4; r++) {
  for (let c = 0; c < 5; c++) {
    const meta = BLOCK_META[r * 5 + c];
    BLOCKS.push({
      id: r * 5 + c, r, c, x: COLS[c].x, y: ROWS[r].y, w: COLS[c].w, h: ROWS[r].h,
      zone: meta[0], surface: meta[1], ix: COLS[c].x + 26, iy: ROWS[r].y + 26,
      iw: COLS[c].w - 52, ih: ROWS[r].h - 52,
    });
  }
}

// Road boundaries for placement helpers.
export const ROAD_X0 = 200;
export const ROAD_X1 = 4775;
export const ROAD_Y0 = 240;
export const ROAD_Y1 = 3315;

export const PAL = {
  pink: { wall: '#ee7fa8', roof: '#ffb7d0', accent: '#ff4fa3' },
  coral: { wall: '#f39270', roof: '#ffc7ad', accent: '#ff7a50' },
  mint: { wall: '#6fd3c2', roof: '#b4f1e6', accent: '#3fffe0' },
  aqua: { wall: '#5db9dc', roof: '#ade2f4', accent: '#5fe6ff' },
  lemon: { wall: '#efc65e', roof: '#ffe79b', accent: '#ffd44f' },
  lilac: { wall: '#a58bea', roof: '#d5c5ff', accent: '#b07cff' },
  cream: { wall: '#e4d0aa', roof: '#f5e8cd', accent: '#ffb86b' },
  peach: { wall: '#f4aa7e', roof: '#ffd0ae', accent: '#ff8d5c' },
  white: { wall: '#dedad2', roof: '#f6f2e9', accent: '#ff79c8' },
  glassBlue: { wall: '#416c9d', roof: '#6f9acd', accent: '#68e8ff' },
  glassTeal: { wall: '#2c7e8b', roof: '#6bbcc6', accent: '#5cffe8' },
  glassNight: { wall: '#3a3f7c', roof: '#6c71b3', accent: '#ff7bdc' },
  steel: { wall: '#77828f', roof: '#a6b0ba', accent: '#ffc857' },
  industrial: { wall: '#7f838e', roof: '#a2a6b2', accent: '#ffad4d' },
  industrialDark: { wall: '#5c6170', roof: '#858a99', accent: '#63e6ff' },
  brick: { wall: '#ad6450', roof: '#cf8d78', accent: '#ffcf7a' },
  dark: { wall: '#332d5e', roof: '#4e4587', accent: '#ff4fd8' },
  gold: { wall: '#b38a3c', roof: '#e7c16a', accent: '#ffe17a' },
};

export const PAINTS = {
  pink: '#ff4fa3', cyan: '#38e8e0', yellow: '#ffd23f', orange: '#ff8b3d', purple: '#9a6bff',
  lime: '#9cf05a', red: '#ff4b5c', white: '#f4f1ea', black: '#23222c', blue: '#3d8bff',
  teal: '#1fc7b6', silver: '#b8bec9', coral: '#ff7c6b', gold: '#f5c451',
};

export function createCity() {
  const buildings = [];
  const solids = [];
  const signs = [];
  const lights = [];
  const pools = [];
  const parkings = [];
  const palms = [];
  const umbrellas = [];
  const towels = [];
  const benches = [];
  const boats = [];
  const lifeguards = [];
  const decals = [];

  const dxOf = (d) => d * 0.34, dyOf = (d) => d * 0.64;
  function addBuilding(x, y, w, h, pal, depth, kind = 'low', extra = {}) {
    const p = typeof pal === 'string' ? PAL[pal] : pal;
    const b = {
      x, y, w, h, depth, dx: dxOf(depth), dy: dyOf(depth), color: p.wall, roof: p.roof,
      accent: extra.accent || p.accent, kind, sign: extra.sign || '', signColor: extra.signColor || p.accent,
      roofPool: !!extra.roofPool, seed: buildings.length * 131 + 7, label: extra.label || '',
    };
    buildings.push(b);
    solids.push({ x: x - b.dx, y: y - b.dy, w: w + b.dx, h: h + b.dy, kind, ref: b });
    if (b.sign) {
      const sx = b.x + b.w / 2 - b.dx;
      const sy = b.y + b.h - b.dy - Math.min(18, b.dy * 0.62);
      signs.push({ x: sx, y: sy, text: b.sign, color: b.signColor, size: clamp(Math.floor(w / Math.max(5, b.sign.length) * 1.55), 11, 25), ref: b });
      lights.push({ x: sx, y: sy, color: b.signColor, radius: 78, kind: 'sign' });
    }
    return b;
  }
  function addPool(x, y, w, h, extra = {}) {
    pools.push({ x, y, w, h, ...extra });
    solids.push({ x, y, w, h, kind: 'pool' });
  }
  function addPalm(x, y, s = 1) { palms.push({ x, y, s, seed: palms.length * 53 + 11 }); }
  function addPalmRow(x1, y1, x2, y2, n, s = 1) {
    for (let i = 0; i < n; i++) { const t = n === 1 ? 0.5 : i / (n - 1); addPalm(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, s); }
  }
  function addPalmCluster(rng, cx, cy, rx, ry, n, s = 1) {
    for (let i = 0; i < n; i++) addPalm(cx + (rng() - 0.5) * 2 * rx, cy + (rng() - 0.5) * 2 * ry, s * (0.85 + rng() * 0.3));
  }
  function addContainer(x, y, w, h, color, label = '') {
    return addBuilding(x, y, w, h, { wall: color, roof: color, accent: '#ffffff' }, 7, 'container', { label });
  }

  // ============ ROW 0 ============
  // R0C0 — Little Havana
  addBuilding(435, 410, 210, 150, 'cream', 8, 'low', { sign: 'CAFE', signColor: '#ff8b5c' });
  addBuilding(680, 406, 200, 145, 'peach', 8, 'low', { sign: 'BODEGA', signColor: '#ffc04d' });
  addBuilding(915, 405, 260, 155, 'coral', 10, 'low', { sign: 'ESTRELLA', signColor: '#ff6a9e' });
  addBuilding(435, 620, 190, 175, 'pink', 9, 'low', { sign: 'SALSA', signColor: '#ff4fa3' });
  addBuilding(660, 610, 220, 190, 'lemon', 9, 'low', {});
  addPool(925, 625, 185, 115, { floats: true });
  addBuilding(918, 790, 250, 145, 'lilac', 9, 'low', { sign: 'MUSICA', signColor: '#b07cff' });
  addPalmRow(520, 592, 1100, 592, 5, 0.85);

  // R0C1 — Financial District
  addBuilding(1390, 420, 190, 210, 'glassBlue', 22, 'tower', { sign: 'AURELIA', signColor: '#68e8ff' });
  addBuilding(1615, 410, 210, 230, 'glassTeal', 26, 'tower', { sign: 'VICE BANK', signColor: '#7df9ff' });
  addBuilding(1860, 420, 260, 210, 'glassNight', 20, 'tower', { sign: 'MERIDIAN', signColor: '#ff7ad9' });
  addBuilding(1395, 700, 230, 220, 'glassBlue', 17, 'tower', {});
  addBuilding(1665, 705, 205, 205, 'white', 12, 'hotel', { sign: 'CLUB 88', signColor: '#ff4fa3', roofPool: false });
  addBuilding(1905, 690, 225, 220, 'glassTeal', 19, 'tower', { sign: 'HELIX', signColor: '#8cffcb' });
  addPalmCluster(mulberry32(411), 2075, 640, 40, 15, 2, 0.8);

  // R0C2 — Downtown
  addBuilding(2400, 420, 250, 210, 'glassBlue', 29, 'tower', { sign: 'VICE TOWER', signColor: '#ff5fc8' });
  addBuilding(2700, 410, 230, 200, 'glassTeal', 24, 'tower', { sign: 'SKYLINE', signColor: '#6fe9ff' });
  addBuilding(2960, 425, 140, 190, 'glassNight', 22, 'tower', { sign: 'ION', signColor: '#b07cff' });
  addBuilding(2400, 700, 250, 210, 'glassNight', 19, 'tower', { sign: 'ORBIT', signColor: '#ff8a5c' });
  addBuilding(2690, 690, 300, 220, 'gold', 20, 'bank', { sign: 'LEONIDA NATIONAL', signColor: '#ffd36e' });
  addPool(3035, 760, 62, 88, { small: true });
  addPalmCluster(mulberry32(412), 3055, 680, 30, 25, 2, 0.85);

  // R0C3 — Design District
  addBuilding(3315, 415, 310, 210, 'white', 13, 'mall', { sign: 'VICE MALL', signColor: '#ff69c6' });
  addBuilding(3670, 415, 280, 210, 'lilac', 17, 'tower', { sign: 'ATELIER', signColor: '#c59cff' });
  addBuilding(3315, 690, 260, 230, 'coral', 10, 'mall', { sign: 'GALLERY', signColor: '#ffb14d' });
  addBuilding(3625, 690, 325, 230, 'mint', 13, 'low', { sign: 'DESIGN CO.', signColor: '#5fffe0' });
  addPalmRow(3315, 955, 3950, 955, 5, 0.85);

  // R0C4 — Ocean Drive
  addBuilding(4200, 405, 190, 220, 'pink', 15, 'hotel', { sign: 'OCEAN', signColor: '#ff62c7', roofPool: true });
  addBuilding(4425, 405, 195, 220, 'mint', 15, 'hotel', { sign: 'PALMS', signColor: '#5fffe0', roofPool: true });
  addBuilding(4200, 665, 190, 245, 'lemon', 13, 'hotel', { sign: 'CORAL', signColor: '#ffb347' });
  addBuilding(4425, 660, 195, 250, 'lilac', 14, 'hotel', { sign: 'TIDES', signColor: '#c08cff', roofPool: true });
  addPalmRow(4188, 642, 4632, 642, 3, 0.85);

  // ============ ROW 1 ============
  // R1C0 — Vice Shores
  addBuilding(440, 1170, 220, 160, 'cream', 9, 'low', {});
  addBuilding(720, 1160, 200, 155, 'peach', 9, 'low', {});
  addPool(970, 1180, 170, 110, { floats: true });
  addBuilding(440, 1410, 190, 185, 'pink', 9, 'hotel', { sign: 'CASA ROSA', signColor: '#ff62b0' });
  addBuilding(690, 1395, 240, 190, 'mint', 10, 'hotel', { sign: 'CASA VICE', signColor: '#5fe6d6', roofPool: true });
  addPool(980, 1440, 160, 100, {});
  addPalmCluster(mulberry32(421), 620, 1695, 80, 12, 3, 0.85);
  addPalmRow(440, 1360, 1130, 1360, 4, 0.75);

  // R1C1 — Neon Strip
  addBuilding(1395, 1170, 300, 215, 'dark', 18, 'club', { sign: 'NEON CLUB', signColor: '#ff4fd8', accent: '#ff4fd8' });
  addBuilding(1750, 1165, 250, 200, 'pink', 16, 'hotel', { sign: 'MIRAGE', signColor: '#ff6fc0', roofPool: true });
  addBuilding(1395, 1460, 250, 185, 'aqua', 11, 'mall', { sign: 'ARCADE', signColor: '#4fffe1' });
  addBuilding(1695, 1455, 240, 185, 'coral', 11, 'low', { sign: 'DINER', signColor: '#ff7a59' });
  parkings.push({ x: 1970, y: 1185, w: 175, h: 455, rows: 5, color: '#41445a' });
  addPalmRow(1375, 1440, 1935, 1440, 3, 0.75);
  addPalmCluster(mulberry32(422), 1380, 1670, 40, 20, 2, 0.8);

  // R1C2 — Vice Park (see special ground drawing)
  maybeParkDeco();

  // R1C3 — Warehouse District
  addBuilding(3315, 1165, 310, 220, 'industrial', 15, 'warehouse', { sign: 'WAREHOUSE 7', signColor: '#ffb84d' });
  addBuilding(3680, 1165, 285, 220, 'brick', 13, 'warehouse', { sign: 'VICE FREIGHT', signColor: '#ff7d5a' });
  addBuilding(3315, 1445, 270, 210, 'industrialDark', 12, 'warehouse', { sign: 'NO. 12', signColor: '#63e6ff' });
  addBuilding(3650, 1445, 315, 210, 'steel', 14, 'warehouse', { sign: 'COLD STORAGE', signColor: '#65e6ff' });
  addPalmCluster(mulberry32(423), 3306, 1410, 8, 60, 2, 0.7);

  // R1C4 — Ocean Drive
  addBuilding(4200, 1160, 190, 215, 'aqua', 15, 'hotel', { sign: 'BREAKERS', signColor: '#5fe8ff', roofPool: true });
  addBuilding(4425, 1160, 195, 210, 'pink', 15, 'hotel', { sign: 'DELANO', signColor: '#ff6ccf', roofPool: true });
  addBuilding(4200, 1420, 190, 250, 'lemon', 13, 'hotel', { sign: 'SURF', signColor: '#ffd25e' });
  addBuilding(4425, 1415, 195, 255, 'mint', 14, 'hotel', { sign: 'PELICAN', signColor: '#62ffdc' });
  addPalmRow(4185, 1392, 4632, 1392, 3, 0.85);

  // ============ ROW 2 ============
  // R2C0 — Coral Gardens
  addBuilding(440, 1920, 230, 170, 'aqua', 12, 'hotel', { sign: 'MARINA PALMS', signColor: '#7fe9ff', roofPool: true });
  addBuilding(720, 1915, 215, 165, 'white', 10, 'low', {});
  addPool(985, 1925, 165, 105, { floats: true });
  addBuilding(440, 2150, 220, 255, 'glassBlue', 20, 'tower', { sign: 'THE CORAL', signColor: '#ff7ad9' });
  addBuilding(720, 2140, 235, 260, 'glassTeal', 18, 'tower', { sign: 'SOLARA', signColor: '#6fffe0' });
  addPool(995, 2200, 160, 95, {});
  addPalmCluster(mulberry32(431), 1080, 2360, 60, 45, 4, 0.85);
  addPalmRow(440, 2115, 1130, 2115, 4, 0.75);

  // R2C1 — Calle Ocho commercial
  addBuilding(1390, 1915, 280, 195, 'coral', 12, 'low', { sign: 'AMMU-NATION', signColor: '#ff6a4d' });
  addBuilding(1715, 1915, 230, 185, 'lemon', 10, 'low', { sign: 'PAWN', signColor: '#ffd359' });
  addBuilding(1985, 1915, 150, 185, 'mint', 9, 'low', { sign: 'LIQUOR', signColor: '#7cffc8' });
  addBuilding(1390, 2160, 250, 245, 'lilac', 13, 'low', { sign: 'GARAGE', signColor: '#b78cff' });
  addBuilding(1690, 2160, 240, 250, 'brick', 13, 'low', { sign: 'HOTEL OCHO', signColor: '#ff8a6a' });
  addBuilding(1975, 2150, 160, 250, 'white', 15, 'hotel', { sign: 'CASA', signColor: '#ff7ad1' });
  addPalmRow(1682, 2138, 1960, 2138, 2, 0.75);

  // R2C2 — Bayside
  addBuilding(2400, 1915, 270, 205, 'cream', 11, 'low', { sign: 'MERCADO', signColor: '#ffb14d' });
  addBuilding(2720, 1915, 360, 215, 'lilac', 17, 'mall', { sign: 'BAYSIDE', signColor: '#c59cff' });
  addBuilding(2400, 2180, 250, 235, 'pink', 13, 'hotel', { sign: 'CINEMA', signColor: '#ff62c7' });
  addBuilding(2700, 2175, 380, 245, 'mint', 15, 'mall', { sign: 'VICE CINEMA', signColor: '#5fffe0' });
  addPalmRow(2390, 2140, 3080, 2140, 4, 0.8);

  // R2C3 — Port of Vice
  addBuilding(3315, 1915, 300, 225, 'industrialDark', 14, 'warehouse', { sign: 'PORT 9', signColor: '#63e6ff' });
  addBuilding(3680, 1915, 280, 225, 'industrial', 14, 'warehouse', { sign: 'VICE CARGO', signColor: '#ffb84d' });
  addContainer(3330, 2230, 112, 38, '#e05a5a');
  addContainer(3330, 2280, 112, 38, '#3c86d9');
  addContainer(3330, 2330, 112, 38, '#e8b33c');
  addContainer(3460, 2230, 112, 38, '#38a88f');
  addContainer(3460, 2280, 112, 38, '#8f5bd6');
  addContainer(3460, 2330, 112, 38, '#d96a3b');
  addContainer(3730, 2240, 112, 38, '#e05a5a');
  addContainer(3730, 2300, 112, 38, '#2f9d8c');
  addContainer(3860, 2250, 112, 38, '#3c86d9');
  addContainer(3860, 2310, 112, 38, '#e8b33c');

  // R2C4 — Casino Strip
  addBuilding(4200, 1920, 200, 230, 'dark', 18, 'club', { sign: 'VICE CASINO', signColor: '#ff4fd8', accent: '#ff4fd8' });
  addBuilding(4430, 1920, 180, 220, 'gold', 15, 'hotel', { sign: "LUCKY'S", signColor: '#ffd36e', roofPool: true });
  addBuilding(4200, 2200, 200, 230, 'glassTeal', 17, 'hotel', { sign: 'NEON PALMS', signColor: '#5fffe0', roofPool: true });
  addBuilding(4430, 2190, 180, 250, 'pink', 14, 'hotel', { sign: 'STARLITE', signColor: '#ff62c7' });
  addPalmRow(4190, 2172, 4632, 2172, 3, 0.8);

  // ============ ROW 3 ============
  // R3C0 — Wynwood
  addBuilding(440, 2660, 230, 190, 'coral', 10, 'low', { sign: 'ART HAUS', signColor: '#ff8b3d' });
  addBuilding(705, 2660, 230, 180, 'lilac', 10, 'mall', { sign: 'STUDIO 6', signColor: '#c59cff' });
  addBuilding(440, 2900, 210, 250, 'peach', 13, 'low', {});
  addBuilding(690, 2900, 250, 250, 'aqua', 12, 'hotel', { sign: 'THE MURAL', signColor: '#5fe6ff', roofPool: true });
  addPalmRow(430, 2870, 950, 2870, 3, 0.8);

  // R3C1 — Little Havana south
  addBuilding(1390, 2660, 270, 200, 'lemon', 10, 'low', { sign: 'CAFE OCHO', signColor: '#ffd359' });
  addBuilding(1710, 2660, 240, 200, 'pink', 10, 'low', { sign: 'FLAMENCO', signColor: '#ff62b0' });
  addBuilding(1390, 2910, 240, 245, 'coral', 12, 'low', { sign: 'SALSA', signColor: '#ff7a59' });
  addBuilding(1680, 2910, 290, 245, 'lilac', 14, 'hotel', { sign: 'HOTEL HABANA', signColor: '#c59cff', roofPool: true });
  addPalmRow(1380, 2888, 1980, 2888, 4, 0.8);

  // R3C2 — Civic Center
  addBuilding(2400, 2660, 280, 210, 'white', 17, 'hospital', { sign: 'VICE GENERAL', signColor: '#ff5d70', accent: '#ff5d70' });
  addBuilding(2740, 2660, 340, 210, 'glassBlue', 18, 'police', { sign: 'VICE POLICE', signColor: '#5fa8ff', accent: '#5fa8ff' });
  addBuilding(2400, 2920, 260, 230, 'cream', 13, 'low', { sign: 'COURTHOUSE', signColor: '#ffd36e' });
  addBuilding(2730, 2920, 340, 230, 'lilac', 15, 'mall', { sign: 'MUSEUM', signColor: '#c59cff' });
  addPalmRow(2375, 2890, 3090, 2890, 4, 0.8);

  // R3C3 — Vice Docks
  addBuilding(3315, 2660, 300, 240, 'industrialDark', 15, 'warehouse', { sign: 'VICE DOCKS', signColor: '#63e6ff' });
  addBuilding(3690, 2660, 270, 240, 'brick', 13, 'warehouse', { sign: 'FISH CO.', signColor: '#ffb84d' });
  addContainer(3315, 2955, 112, 38, '#3c86d9');
  addContainer(3315, 3008, 112, 38, '#e8b33c');
  addContainer(3445, 2955, 112, 38, '#e05a5a');
  addContainer(3445, 3008, 112, 38, '#38a88f');
  addContainer(3315, 3085, 112, 38, '#8f5bd6');
  addContainer(3445, 3085, 112, 38, '#d96a3b');
  addContainer(3800, 2965, 112, 38, '#38a88f');
  addContainer(3800, 3020, 112, 38, '#e05a5a');
  addContainer(3800, 3075, 112, 38, '#3c86d9');
  addContainer(3800, 3130, 110, 34, '#e8b33c');

  // R3C4 — South Beach
  addBuilding(4200, 2670, 200, 220, 'aqua', 15, 'hotel', { sign: 'SOUTH BEACH', signColor: '#5fe8ff', roofPool: true });
  addBuilding(4430, 2670, 180, 220, 'pink', 14, 'hotel', { sign: 'FLAMINGO', signColor: '#ff62c7' });
  addBuilding(4200, 2940, 200, 210, 'lemon', 13, 'hotel', { sign: 'SUNSET', signColor: '#ffd25e' });
  addBuilding(4430, 2930, 180, 230, 'dark', 16, 'club', { sign: 'VICE BEACH CLUB', signColor: '#ff4fd8', accent: '#ff4fd8' });
  addPalmRow(4190, 2905, 4632, 2905, 3, 0.85);

  function maybeParkDeco() {
    addPalmCluster(mulberry32(4220), 2520, 1230, 95, 55, 6, 1.05);
    addPalmCluster(mulberry32(4221), 2960, 1220, 90, 50, 5, 1.0);
    addPalmCluster(mulberry32(4222), 2460, 1600, 75, 65, 5, 1.0);
    addPalmCluster(mulberry32(4223), 2990, 1610, 80, 55, 5, 0.95);
    addPalmCluster(mulberry32(4224), 2735, 1200, 120, 35, 4, 0.85);
    addPalmCluster(mulberry32(4225), 2600, 1660, 100, 30, 4, 0.9);
  }

  // ============ COASTAL + STREET PROPS ============
  // Top coastal park strip
  addPalmRow(300, 168, 4700, 168, 20, 1.05);
  // Bottom strip
  addPalmRow(320, 3372, 4650, 3372, 18, 1.05);
  // Left promenade
  addPalmRow(175, 330, 175, 3260, 12, 1.05);
  // Beachfront boardwalk palms
  addPalmRow(4860, 420, 4860, 3260, 13, 1.0);
  // Beach umbrellas & towels
  const urng = mulberry32(9001);
  const beachCols = ['#ff4f9a', '#38e8e0', '#ffd23f', '#9cf05a', '#ff8b3d', '#9a6bff', '#ff5b6e'];
  for (let i = 0; i < 34; i++) {
    const x = 4920 + urng() * 245;
    const y = 420 + urng() * 2800;
    if (y > 1660 && y < 1940) continue; // keep the pier clear
    const rot = urng() * TAU;
    umbrellas.push({ x, y, c1: beachCols[i % beachCols.length], c2: '#fff6ea', rot, s: 0.88 + urng() * 0.25 });
    towels.push({ x: x + 28 + urng() * 16, y: y + 12 + urng() * 16, c: beachCols[(i + 3) % beachCols.length], rot: rot * 0.4, w: 38, h: 22 });
    if (i % 3 === 0) towels.push({ x: x - 30, y: y + 25, c: '#fff6ea', rot: -rot * 0.3, w: 34, h: 20 });
  }
  lifeguards.push({ x: 5060, y: 760, c: '#ff8fb3' }, { x: 5085, y: 2420, c: '#6ee7d8' }, { x: 5025, y: 3080, c: '#ffd56a' }, { x: 5050, y: 1260, c: '#b79cff' });
  for (let i = 0; i < 16; i++) {
    const x = 4930 + urng() * 245, y = 400 + urng() * 2830;
    if (y > 1660 && y < 1940) continue;
    addPalm(x, y, 0.95 + urng() * 0.25);
  }
  // Yachts & boats off the beach / around the pier
  boats.push(
    { x: 5600, y: 1510, rot: -1.45, s: 1.5, c: '#ff4f9a' },
    { x: 5660, y: 2130, rot: 1.5, s: 1.7, c: '#38e8e0' },
    { x: 5460, y: 1990, rot: 0.2, s: 1.05, c: '#ffd23f' },
    { x: 5300, y: 2370, rot: 1.4, s: 1.25, c: '#f5f1e8' },
    { x: 4340, y: 78, rot: 0.1, s: 1.2, c: '#9a6bff' },
    { x: 3030, y: 28, rot: 0.05, s: 1.0, c: '#ff8b3d' },
    { x: 5640, y: 2640, rot: -1.3, s: 1.35, c: '#3d8bff' },
    { x: 1890, y: 30, rot: 0.08, s: 1.1, c: '#f5f1e8' },
  );
  // Park benches along the pond
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + 0.2;
    benches.push({ x: 2740 + Math.cos(a) * 190, y: 1430 + Math.sin(a) * 112, rot: a + Math.PI / 2 });
  }
  // Street lamps: sidewalks along every vertical and horizontal road.
  for (let vi = 0; vi < VROADS.length; vi++) {
    const v = VROADS[vi];
    for (let hi = 0; hi < HROADS.length - 1; hi++) {
      const y1 = HROADS[hi].c + HROADS[hi].w / 2 + 70;
      const y2 = HROADS[hi + 1].c - HROADS[hi + 1].w / 2 - 70;
      const n = Math.max(1, Math.round((y2 - y1) / 230));
      for (let k = 0; k <= n; k++) {
        const y = y1 + (y2 - y1) * (k / n);
        lights.push({ x: v.c - v.w / 2 - 8, y, color: '#ffd9a0', radius: 92, kind: 'lamp', side: -1, road: 'v' });
        lights.push({ x: v.c + v.w / 2 + 8, y: y + 60, color: '#ffd9a0', radius: 92, kind: 'lamp', side: 1, road: 'v' });
      }
    }
  }
  for (let hi = 0; hi < HROADS.length; hi++) {
    const h = HROADS[hi];
    for (let vi = 0; vi < VROADS.length - 1; vi++) {
      const x1 = VROADS[vi].c + VROADS[vi].w / 2 + 70;
      const x2 = VROADS[vi + 1].c - VROADS[vi + 1].w / 2 - 70;
      const n = Math.max(1, Math.round((x2 - x1) / 240));
      for (let k = 0; k <= n; k++) {
        const x = x1 + (x2 - x1) * (k / n);
        lights.push({ x, y: h.c - h.w / 2 - 8, color: '#ffd9a0', radius: 92, kind: 'lamp', side: -1, road: 'h' });
        lights.push({ x: x + 60, y: h.c + h.w / 2 + 8, color: '#ffd9a0', radius: 92, kind: 'lamp', side: 1, road: 'h' });
      }
    }
  }
  // Warm accent points of interest for night lighting.
  addPalmCluster(mulberry32(777), 520, 755, 210, 150, 9, 0.95); // Little Havana
  addPalmCluster(mulberry32(778), 520, 660, 55, 30, 2, 0.8);
  addPalmCluster(mulberry32(779), 880, 1760, 80, 25, 3, 0.85);
  addPalmCluster(mulberry32(780), 2920, 3130, 70, 45, 4, 0.85);
  addPalmCluster(mulberry32(781), 935, 3140, 75, 40, 4, 0.85);

  return {
    buildings, solids, signs, lights, pools, parkings, palms, umbrellas, towels,
    benches, boats, lifeguards, decals,
  };
}

export const PLACES = {
  playerStart: { x: 4850, y: 1605, angle: Math.PI * 0.15 },
  safehouse: { x: 660, y: 1694, r: 52, label: 'Vice Shores Safehouse' },
  spray: { x: 1515, y: 2448, r: 58, label: "Pay 'n' Spray" },
  ammo: { x: 1530, y: 1892, r: 58, label: 'Ammu-Nation' },
  hospital: { x: 2540, y: 2638, r: 48, label: 'Vice General Hospital' },
  police: { x: 2912, y: 2638, r: 48, label: 'Vice PD Headquarters' },
  van: { x: 4900, y: 2040, angle: -Math.PI / 2, label: 'Courier van' },
  repoCar: { x: 2048, y: 1395, angle: 0, label: 'Vice GT' },
  beachFight: { x: 4985, y: 2860, r: 170, label: 'South Beach' },
  club: { x: 1550, y: 1705, r: 58, label: 'Neon Club' },
  bank: { x: 2865, y: 958, r: 62, label: 'Leonida National' },
  docks: { x: 3665, y: 3045, r: 78, label: 'Vice Docks' },
  casino: { x: 4315, y: 1890, r: 50, label: 'Vice Casino' },
};

export const TAPE_SPOTS = [
  { x: 1160, y: 1290, hint: 'Vice Shores poolside' },
  { x: 2700, y: 1620, hint: 'Vice Park pond' },
  { x: 3978, y: 2436, hint: 'Port of Vice yard' },
  { x: 1990, y: 1605, hint: 'Neon Strip parking' },
  { x: 4352, y: 1694, hint: 'Ocean Drive alley' },
  { x: 4925, y: 1470, hint: 'Vice Beach north' },
  { x: 5270, y: 1858, hint: 'Vice Pier' },
  { x: 5050, y: 2760, hint: 'South Beach sand' },
  { x: 1125, y: 2395, hint: 'Coral Gardens' },
  { x: 3665, y: 2190, hint: 'Port container yard' },
  { x: 3650, y: 3172, hint: 'Vice Docks aisle' },
  { x: 2570, y: 3175, hint: 'Civic Center south' },
];

export const PICKUP_SPOTS = [
  { x: 700, y: 1672, type: 'health' },
  { x: 2540, y: 2632, type: 'health' },
  { x: 5008, y: 2598, type: 'health' },
  { x: 2928, y: 2632, type: 'armor' },
  { x: 3625, y: 2200, type: 'armor' },
  { x: 1560, y: 1890, type: 'ammo' },
];

// Land / pier geometry helpers.
export function insideLand(x, y) {
  const cx = clamp(x, LAND.x + LAND.r, LAND.x + LAND.w - LAND.r);
  const cy = clamp(y, LAND.y + LAND.r, LAND.y + LAND.h - LAND.r);
  return dist2(x, y, cx, cy) <= LAND.r * LAND.r;
}
export function insidePier(x, y) {
  return x >= PIER.x && x <= PIER.x + PIER.w && y >= PIER.y && y <= PIER.y + PIER.h;
}
export function isWalkable(x, y) { return insideLand(x, y) || insidePier(x, y); }
export function nearestWalkable(x, y) {
  if (isWalkable(x, y)) return { x, y, dist: 0 };
  const cx = clamp(x, LAND.x + LAND.r, LAND.x + LAND.w - LAND.r);
  const cy = clamp(y, LAND.y + LAND.r, LAND.y + LAND.h - LAND.r);
  let dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
  let lx, ly, ld;
  if (d <= LAND.r) { lx = x; ly = y; ld = 0; }
  else { lx = cx + dx / d * LAND.r; ly = cy + dy / d * LAND.r; ld = d - LAND.r; }
  const px = clamp(x, PIER.x, PIER.x + PIER.w), py = clamp(y, PIER.y, PIER.y + PIER.h);
  const pd = Math.hypot(x - px, y - py);
  if (pd < ld) { return { x: px, y: py, dist: pd }; }
  return { x: lx, y: ly, dist: ld };
}
export function getDistrict(x, y) {
  if (insidePier(x, y) && x > LAND.x + LAND.w - 40) return 'Vice Pier';
  for (const b of BLOCKS) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.zone;
  }
  if (x > 4790 && insideLand(x, y)) return 'Vice Beach';
  if (x > ROAD_X1 && y > 1650 && y < 1950) return 'Vice Pier';
  const vx = [330, 1280, 2260, 3200, 4090, 4720];
  const idx = vx.reduce((best, v, i) => Math.abs(v - x) < Math.abs(vx[best] - x) ? i : best, 0);
  if (x > 4620 && y > 350 && y < 3230) return 'Ocean Drive';
  return ['Westside', 'Little Havana', 'Midtown', 'Neon Strip', 'Ocean Drive'][idx] || 'Vice City';
}
