// World geometry, city generation, collision & path helpers for GTA VI: 10-Minute Vice Run.

export const WORLD = {
  w: 6400,
  h: 5000,
  roadXs: [360, 1230, 2100, 2970, 3840, 4710],
  roadYs: [360, 1230, 2100, 2970, 3840, 4500],
  roadHalf: 78,
  lane: 27,
  margin: 36,
};

export const ROAD_XS = WORLD.roadXs;
export const ROAD_YS = WORLD.roadYs;
export const ROAD_HALF = WORLD.roadHalf;
export const LANE = WORLD.lane;

export const LANDMARKS = {
  start: { x: 1430, y: 1262, angle: 0 },
  marina: { x: 5190, y: 372 },
  seaplane: { x: 5530, y: 374 },
  neonRoom: { x: 3420, y: 2926 },
  stash: { x: 1300, y: 3420, center: { x: 1392, y: 3420 } },
  lockup: { x: 3804, y: 760 },
  bank: { x: 2540, y: 1294 },
  bankPlaza: { x: 2540, y: 1392 },
};

export const DISTRICTS = [
  { name: 'LA COLINA', x: 0, y: 0, w: 2100, h: 2100, color: '#f5a25d' },
  { name: 'DOWNTOWN', x: 2100, y: 0, w: 2500, h: 1900, color: '#5de4ff' },
  { name: 'MARINA', x: 4600, y: 0, w: 1800, h: 1180, color: '#7cf5d5' },
  { name: 'LITTLE HAVANA', x: 0, y: 2100, w: 2100, h: 2000, color: '#ffb34d' },
  { name: 'NEON DISTRICT', x: 2100, y: 2100, w: 2500, h: 2000, color: '#ff6ad5' },
  { name: 'OCEAN DRIVE', x: 4610, y: 1180, w: 1790, h: 3200, color: '#ff9d7a' },
  { name: 'PORT VICE', x: 0, y: 4100, w: 3200, h: 900, color: '#9fb4ff' },
];

// ---------- deterministic RNG ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];

// ---------- water / surface ----------
function pierAt(x, y) {
  return x >= 4640 && x <= 5680 && Math.abs(y - 360) <= 88;
}

export function coastX(y) {
  return 5925 + Math.sin(y * 0.006) * 24 + Math.sin(y * 0.019 + 1.3) * 9;
}

export function pointInWater(x, y) {
  if (x < 20 || x > WORLD.w - 20 || y < 20 || y > WORLD.h - 20) return true;
  if (pierAt(x, y)) return false;
  if (y < 1180 && x > 4872) return true; // marina basin + ocean
  if (y > 4620 && x > 3260) return true; // southern bay
  if (y > 1180 && x > coastX(y)) return true; // ocean
  return false;
}

export function surfaceAt(x, y) {
  if (pointInWater(x, y)) return 'water';
  if (pierAt(x, y)) return 'pier';
  for (const rx of ROAD_XS) if (Math.abs(x - rx) <= ROAD_HALF) return 'road';
  for (const ry of ROAD_YS) if (Math.abs(y - ry) <= ROAD_HALF) return 'road';
  if (y >= 1150 && x >= 5300) return 'sand';
  return 'land';
}

// ---------- collision helpers ----------
export function circleRect(cx, cy, r, rc) {
  const nx = Math.max(rc.x, Math.min(cx, rc.x + rc.w));
  const ny = Math.max(rc.y, Math.min(cy, rc.y + rc.h));
  const dx = cx - nx, dy = cy - ny;
  return dx * dx + dy * dy < r * r;
}

export function collidesSolids(x, y, r, solids) {
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (x + r < s.x || x - r > s.x + s.w || y + r < s.y || y - r > s.y + s.h) continue;
    if (circleRect(x, y, r, s)) return s;
  }
  return null;
}

// Sample along a line; used for line-of-sight and bullet blocking.
export function rayBlocked(x1, y1, x2, y2, solids, step = 26) {
  const dx = x2 - x1, dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const n = Math.max(1, Math.ceil(dist / step));
  for (let i = 1; i < n; i++) {
    const px = x1 + dx * (i / n), py = y1 + dy * (i / n);
    for (let j = 0; j < solids.length; j++) {
      const s = solids[j];
      if (px > s.x && px < s.x + s.w && py > s.y && py < s.y + s.h) return true;
    }
  }
  return false;
}

// ---------- road graph helpers ----------
export function nearestNode(x, y) {
  let bi = 0, bj = 0, bd = Infinity;
  for (let i = 0; i < ROAD_XS.length; i++) {
    for (let j = 0; j < ROAD_YS.length; j++) {
      const d = (ROAD_XS[i] - x) ** 2 + (ROAD_YS[j] - y) ** 2;
      if (d < bd) { bd = d; bi = i; bj = j; }
    }
  }
  return { i: bi, j: bj };
}

const nodeId = (i, j) => j * ROAD_XS.length + i;

// Dijkstra over the road intersections. Cheap (36 nodes) and reliable.
export function roadPath(sx, sy, tx, ty) {
  const start = nearestNode(sx, sy), goal = nearestNode(tx, ty);
  const N = ROAD_XS.length * ROAD_YS.length;
  const dist = new Float32Array(N).fill(Infinity);
  const prev = new Int16Array(N).fill(-1);
  const done = new Uint8Array(N);
  const sId = nodeId(start.i, start.j), gId = nodeId(goal.i, goal.j);
  dist[sId] = 0;
  for (let k = 0; k < N; k++) {
    let u = -1, best = Infinity;
    for (let n = 0; n < N; n++) if (!done[n] && dist[n] < best) { best = dist[n]; u = n; }
    if (u < 0) break;
    done[u] = 1;
    if (u === gId) break;
    const ui = u % ROAD_XS.length, uj = Math.floor(u / ROAD_XS.length);
    const nbrs = [
      [ui + 1, uj], [ui - 1, uj], [ui, uj + 1], [ui, uj - 1],
    ];
    for (const [ni, nj] of nbrs) {
      if (ni < 0 || nj < 0 || ni >= ROAD_XS.length || nj >= ROAD_YS.length) continue;
      const v = nodeId(ni, nj);
      const w = Math.hypot(ROAD_XS[ni] - ROAD_XS[ui], ROAD_YS[nj] - ROAD_YS[uj]);
      if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
    }
  }
  const ids = [];
  let cur = gId;
  let guard = 0;
  while (cur !== -1 && guard++ < 80) {
    ids.push(cur);
    if (cur === sId) break;
    cur = prev[cur];
  }
  ids.reverse();
  return ids.map(id => ({ x: ROAD_XS[id % ROAD_XS.length], y: ROAD_YS[Math.floor(id / ROAD_XS.length)] }));
}

// ---------- world generation ----------
const ART_DECO = ['#ff7eb6', '#7cf5d5', '#ffd48a', '#c8a8ff', '#ff9a76', '#8fd8ff', '#f7f0e4'];
const CUBAN = ['#e8a25c', '#d96b4f', '#f2cf7a', '#58b7a5', '#e58aa0', '#90c97b', '#f4e1b8'];
const ROOF_DARK = ['#28243a', '#2e2940', '#30283c', '#23303d', '#3a2b3b'];
const GLASS = ['#172c4a', '#1b3457', '#232f55', '#16384a', '#312b56'];
const NEON = ['#ff3fb4', '#3ff5ff', '#ffd23f', '#ff6a3d', '#9d6bff', '#5dff9f'];

function blockBounds(ci, ri) {
  return {
    x1: ROAD_XS[ci] + ROAD_HALF,
    y1: ROAD_YS[ri] + ROAD_HALF,
    x2: ROAD_XS[ci + 1] - ROAD_HALF,
    y2: ROAD_YS[ri + 1] - ROAD_HALF,
  };
}

function addBuilding(world, rng, b) {
  const depth = b.depth ?? 18;
  const base = {
    x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h),
    depth, wall: b.wall, roof: b.roof, trim: b.trim || NEON[0], accent: b.accent || b.trim || NEON[0],
    style: b.style || 'deco', sign: b.sign || '', signColor: b.signColor || b.trim || NEON[0],
    signSide: b.signSide || 'south', roofType: b.roofType || 'flat', id: b.id || '',
    floor: b.floor || 0, neon: b.neon !== false, windows: b.windows || 'grid', labelSize: b.labelSize || 0,
  };
  world.buildings.push(base);
  world.solids.push({ x: base.x, y: base.y, w: base.w, h: base.h, building: true, id: base.id });
  return base;
}

function makeSigns(rng, ci, ri) {
  const pool = [
    'HOTEL MIRAMAR', 'CASA ROSA', 'EL TROPICO', 'VICE LIQUOR', 'TABACO', 'CLUB MAMBO', 'LA PALMA',
    'THE TIDES', 'PALACE', 'MOTEL', 'CAFE CUBANO', 'SUNSET ARMS', 'NEON ROOM', 'VINYL', 'PARADISE',
    'STARDUST', 'COSTA DEL VICE', 'TIKI BAR', 'LAUNDROMAT', '24 HOURS', 'TROPICANA', 'RIVIERA',
    'VICE FIRST BANK', 'DEX LOCK-UP', 'EL REY IMPORTS', 'MARLIN', 'PINK PELICAN', 'FLAMINGO',
  ];
  return pool[Math.floor(rng() * pool.length)];
}

function generateBlock(world, rng, ci, ri) {
  const bb = blockBounds(ci, ri);
  const x1 = bb.x1, y1 = bb.y1, x2 = bb.x2, y2 = bb.y2;
  const downtown = ci >= 2 && ci <= 4 && ri <= 1;
  const cuban = ci <= 1 && ri >= 2;
  const west = ci <= 1 && ri <= 1;
  const east = ci === 5;
  world.blocks.push({ x1, y1, x2, y2, ci, ri, type: east ? 'east' : downtown ? 'downtown' : cuban ? 'cuban' : 'deco' });
  if (east) return; // east strip generated separately

  const pad = 22;
  const ix1 = x1 + pad, iy1 = y1 + pad, ix2 = x2 - pad, iy2 = y2 - pad;
  const iw = ix2 - ix1, ih = iy2 - iy1;
  const layout = rng();

  if (downtown && layout < 0.55) {
    // one large tower with a small plaza
    const side = rng() < 0.5;
    const tw = iw * (side ? 0.62 : 0.8), th = ih * 0.82;
    const bx = side ? ix2 - tw : ix1 + (iw - tw) / 2;
    addBuilding(world, rng, {
      x: bx, y: iy1 + (ih - th) * 0.4, w: tw, h: th, style: 'tower', depth: 30,
      wall: '#28344f', roof: pick(rng, GLASS), trim: pick(rng, ['#3ff5ff', '#ff3fb4', '#ffd23f']),
      sign: makeSigns(rng, ci, ri), roofType: ipick(world, rng, ['helipad', 'tower', 'pool']),
    });
    // low annex
    const aw = side ? iw - tw - 22 : iw * 0.34, ax = side ? ix1 : ix1 + iw - aw;
    if (aw > 70) addBuilding(world, rng, {
      x: ax, y: iy1 + ih * 0.25, w: aw, h: ih * 0.62, style: 'deco', depth: 16,
      wall: pick(rng, ART_DECO), roof: '#272940', trim: pick(rng, NEON), sign: makeSigns(rng, ci, ri),
    });
  } else if (cuban) {
    // 2 or 3 colorful low-rise blocks with a courtyard
    const cols = rng() < 0.5 ? 2 : 3;
    const gap = 18;
    const cw = (iw - gap * (cols - 1)) / cols;
    for (let c = 0; c < cols; c++) {
      const two = rng() < 0.45 && cols === 2;
      const rows = two ? 2 : 1;
      const rh = (ih - gap * (rows - 1)) / rows;
      for (let r = 0; r < rows; r++) {
        const jitter = 8 + rng() * 12;
        addBuilding(world, rng, {
          x: ix1 + c * (cw + gap) + jitter * 0.4, y: iy1 + r * (rh + gap) + jitter * 0.3,
          w: cw - jitter, h: rh - jitter, style: 'cuban', depth: 14,
          wall: pick(rng, CUBAN), roof: pick(rng, ['#7a3e32', '#6f3b3a', '#8c4b35', '#5e463a']),
          trim: pick(rng, ['#ff5d8f', '#ffd23f', '#4de0c4', '#ff8a3d']),
          sign: rng() < 0.55 ? makeSigns(rng, ci, ri) : '',
          roofType: rng() < 0.22 ? 'garden' : rng() < 0.25 ? 'pool' : 'flat',
        });
      }
    }
  } else {
    // Deco / mid-rise: two buildings with an alley, or one + parking lot.
    const split = rng() < 0.5;
    const c1 = iw * (0.38 + rng() * 0.18);
    const gap = 20;
    if (split) {
      addBuilding(world, rng, {
        x: ix1, y: iy1 + rng() * 12, w: c1, h: ih - rng() * 20, style: 'deco', depth: 18 + rng() * 8,
        wall: pick(rng, ART_DECO), roof: pick(rng, ROOF_DARK), trim: pick(rng, NEON),
        sign: makeSigns(rng, ci, ri), roofType: rng() < 0.35 ? 'pool' : 'flat',
      });
      addBuilding(world, rng, {
        x: ix1 + c1 + gap, y: iy1 + rng() * 18, w: iw - c1 - gap, h: ih * (0.72 + rng() * 0.24),
        style: 'deco', depth: 16 + rng() * 10, wall: pick(rng, ART_DECO), roof: pick(rng, ROOF_DARK),
        trim: pick(rng, NEON), sign: rng() < 0.65 ? makeSigns(rng, ci, ri) : '',
        roofType: rng() < 0.3 ? 'pool' : rng() < 0.18 ? 'garden' : 'flat',
      });
    } else {
      const bw = iw * 0.72, bh = ih * 0.74 + rng() * 20;
      const left = rng() < 0.5;
      addBuilding(world, rng, {
        x: left ? ix1 : ix2 - bw, y: iy1 + (ih - bh) / 2, w: bw, h: bh, style: 'deco',
        depth: 20 + rng() * 10, wall: pick(rng, ART_DECO), roof: pick(rng, ROOF_DARK),
        trim: pick(rng, NEON), sign: makeSigns(rng, ci, ri), roofType: rng() < 0.4 ? 'pool' : 'flat',
      });
      // parking lot / plaza on the free side
      world.lots.push({
        x: left ? ix1 + bw + 12 : ix1 + 8, y: iy1 + 20, w: iw - bw - 28, h: ih - 40,
      });
    }
  }
}

function ipick(world, rng, arr) { return arr[Math.floor(rng() * arr.length) % arr.length]; }

function generateEastStrip(world, rng) {
  // Ocean Drive hotels facing the beach, with pools and boardwalk gaps.
  const hotels = [
    { sign: 'HOTEL MIRAMAR', wall: '#ff8fbd', trim: '#3ff5ff' },
    { sign: 'THE TIDES', wall: '#8ee8d6', trim: '#ff3fb4' },
    { sign: 'PINK PELICAN', wall: '#ffb3c9', trim: '#ffd23f' },
    { sign: 'RIVIERA', wall: '#ffd79a', trim: '#ff6a3d' },
    { sign: 'FLAMINGO', wall: '#ff9b7a', trim: '#5dff9f' },
  ];
  let hi = 0;
  for (let ri = 1; ri <= 4; ri++) {
    const y1 = ROAD_YS[ri] + ROAD_HALF, y2 = ROAD_YS[ri + 1] - ROAD_HALF;
    const x1 = ROAD_XS[5] + ROAD_HALF, x2 = 5310;
    world.blocks.push({ x1, y1, x2, y2, ci: 5, ri, type: 'beachfront' });
    const h = hotels[hi % hotels.length]; hi++;
    const bh = (y2 - y1) * 0.74, by = y1 + 18;
    addBuilding(world, rng, {
      x: x1 + 32, y: by, w: 330, h: bh, style: 'hotel', depth: 26,
      wall: h.wall, roof: '#2e2a46', trim: h.trim, sign: h.sign, roofType: 'pool', signSide: 'south',
      labelSize: 21,
    });
    world.pools.push({ x: x1 + 382, y: by + 26, w: 92, h: 126, round: 20, color: '#37d6e8' });
    world.lots.push({ x: x1 + 382, y: by + 178, w: 96, h: Math.max(70, bh - 200), type: 'patio' });
    // boardwalk strip
    world.pools.push({ x: x2 + 10, y: y1, w: 86, h: y2 - y1, type: 'boardwalk' });
  }
  // Marina support buildings on the north-west corner of the east strip.
  addBuilding(world, rng, {
    x: 4810, y: 150, w: 0, h: 0, // placeholder never pushed (guard below)
  });
}

// Curated landmark buildings replace a few generated ones for map identity.
function addLandmarks(world, rng) {
  // Starfish Motel (north of start)
  addBuilding(world, rng, {
    id: 'motel', x: 1400, y: 610, w: 500, h: 480, style: 'motel', depth: 22,
    wall: '#ff9ec4', roof: '#2c2743', trim: '#3ff5ff', sign: 'STARFISH MOTEL', signColor: '#ff4fb0',
    roofType: 'pool', labelSize: 24,
  });
  world.pools.push({ x: 1580, y: 640, w: 170, h: 110, round: 26, color: '#3ad7ea', onRoof: true });
  // Neon Room club
  addBuilding(world, rng, {
    id: 'neon', x: 3200, y: 2240, w: 440, h: 540, style: 'club', depth: 28,
    wall: '#2a1f4d', roof: '#191530', trim: '#ff3fb4', sign: 'NEON ROOM', signColor: '#ff4fc8',
    roofType: 'club', labelSize: 38,
  });
  world.pools.push({ x: 3290, y: 2320, w: 260, h: 120, round: 10, color: '#ff3fb4', onRoof: true, glow: true });
  // Little Havana stash garage
  addBuilding(world, rng, {
    id: 'stash', x: 1470, y: 3130, w: 500, h: 500, style: 'garage', depth: 20,
    wall: '#b37a4e', roof: '#2e2a35', trim: '#ffb23f', sign: 'EL REY IMPORTS', signColor: '#ffb23f',
    roofType: 'industrial', labelSize: 22,
  });
  world.lots.push({ x: 1338, y: 3120, w: 118, h: 520, type: 'asphalt' });
  // Dex's lock-up
  addBuilding(world, rng, {
    id: 'lockup', x: 4010, y: 560, w: 560, h: 500, style: 'industrial', depth: 22,
    wall: '#57617e', roof: '#222638', trim: '#5dff9f', sign: 'DEX LOCK-UP', signColor: '#5dff9f',
    roofType: 'industrial', labelSize: 26,
  });
  // Vice First Bank
  addBuilding(world, rng, {
    id: 'bank', x: 2300, y: 1510, w: 500, h: 440, style: 'bank', depth: 36,
    wall: '#9aa8be', roof: '#1d2640', trim: '#ffd23f', sign: 'VICE FIRST BANK', signColor: '#ffd23f',
    roofType: 'tower', labelSize: 29,
  });
  world.lots.push({ x: 2210, y: 1322, w: 660, h: 176, type: 'plaza' });
}

function addPalms(world, rng) {
  const add = (x, y, size = 1) => {
    if (pointInWater(x, y)) return;
    world.palms.push({ x, y, size, seed: rng() * 10, hue: rng() });
  };
  // Sidewalk palms around blocks and along Ocean Drive / beach.
  for (let ci = 0; ci < 5; ci++) {
    for (let ri = 0; ri < 5; ri++) {
      const bb = blockBounds(ci, ri);
      for (let k = 0; k < 2; k++) {
        if (rng() < 0.75) add(bb.x1 + 20 + rng() * 18, bb.y1 + 30 + rng() * (bb.y2 - bb.y1 - 60), 0.9 + rng() * 0.35);
        if (rng() < 0.6) add(bb.x2 - 20 - rng() * 18, bb.y1 + 30 + rng() * (bb.y2 - bb.y1 - 60), 0.9 + rng() * 0.35);
      }
    }
  }
  // Beach palms + vegetation.
  for (let i = 0; i < 58; i++) {
    const y = 1230 + rng() * 3350;
    const x = 5360 + rng() * 520;
    if (x < coastX(y) - 40) add(x, y, 1.05 + rng() * 0.6);
  }
  // Boardwalk row.
  for (let i = 0; i < 22; i++) {
    const y = 1240 + i * 150 + rng() * 30;
    add(5322 - rng() * 10, y, 0.95 + rng() * 0.3);
  }
  // Downtown / plaza feature palms.
  [[2550, 1360], [2690, 1438], [2360, 1440], [2880, 1250], [1500, 1170], [1300, 3540], [1880, 3040]].forEach(([x, y]) => add(x, y, 1.05));
}

function addBeachProps(world, rng) {
  const colors = ['#ff4f8b', '#3fd6e8', '#ffd23f', '#ff8a3d', '#a06bff', '#5dff9f', '#ffffff'];
  for (let i = 0; i < 38; i++) {
    const y = 1260 + rng() * 3300;
    const x = 5390 + rng() * 480;
    if (x > coastX(y) - 70) continue;
    world.beachProps.push({ x, y, type: i % 4 === 0 ? 'lifeguard' : 'umbrella', color: pick(rng, colors), seed: rng() * 10 });
  }
  // Marina boats & ocean yachts
  world.boats.push(
    { x: 5940, y: 340, len: 210, wid: 70, angle: -0.12, color: '#f6f2e9', trim: '#ff5a8f' },
    { x: 5030, y: 720, len: 150, wid: 52, angle: 0.2, color: '#f2efe8', trim: '#3fd6e8' },
    { x: 5260, y: 900, len: 180, wid: 58, angle: -0.05, color: '#f6f2e9', trim: '#ffd23f' },
    { x: 6050, y: 2120, len: 130, wid: 44, angle: 0.3, color: '#fff7ec', trim: '#ff8a3d' },
    { x: 5980, y: 3300, len: 160, wid: 52, angle: -0.2, color: '#ece8df', trim: '#a06bff' },
    { x: 3700, y: 4810, len: 180, wid: 56, angle: 0.08, color: '#f5f1e8', trim: '#ff4f8b' },
  );
}

function addStaticScenery(world, rng) {
  // Streetlights / neon poles on corners (purely decorative)
  for (const x of ROAD_XS) {
    for (const y of ROAD_YS) {
      world.lamps.push({ x: x + 96, y: y + 92, color: '#ffd89a' });
      world.lamps.push({ x: x - 96, y: y - 92, color: '#ffd89a' });
    }
  }
  // Graffiti / neon accents on building sides are generated at render time.
  void rng;
}

export function buildWorld() {
  const rng = mulberry32(19861);
  const world = {
    buildings: [], solids: [], blocks: [], lots: [], pools: [], palms: [], beachProps: [],
    boats: [], lamps: [], pedestrians: [],
  };
  for (let ci = 0; ci < 5; ci++) {
    for (let ri = 0; ri < 5; ri++) {
      // Skip blocks reserved for landmark structures.
      if ((ci === 1 && ri === 0)) { // motel block: just sidewalk with small annex
        const bb = blockBounds(ci, ri);
        world.blocks.push({ x1: bb.x1, y1: bb.y1, x2: bb.x2, y2: bb.y2, ci, ri, type: 'motel' });
        continue;
      }
      if (ci === 3 && ri === 2) { // Neon Room block
        const bb = blockBounds(ci, ri);
        world.blocks.push({ x1: bb.x1, y1: bb.y1, x2: bb.x2, y2: bb.y2, ci, ri, type: 'club' });
        world.lots.push({ x: bb.x1 + 30, y: 2792, w: bb.x2 - bb.x1 - 60, h: 36, type: 'plaza' });
        continue;
      }
      if (ci === 1 && ri === 3) { // stash block
        const bb = blockBounds(ci, ri);
        world.blocks.push({ x1: bb.x1, y1: bb.y1, x2: bb.x2, y2: bb.y2, ci, ri, type: 'garage' });
        continue;
      }
      if (ci === 4 && ri === 0) { // lock-up block
        const bb = blockBounds(ci, ri);
        world.blocks.push({ x1: bb.x1, y1: bb.y1, x2: bb.x2, y2: bb.y2, ci, ri, type: 'industrial' });
        continue;
      }
      if (ci === 2 && ri === 1) { // bank block
        const bb = blockBounds(ci, ri);
        world.blocks.push({ x1: bb.x1, y1: bb.y1, x2: bb.x2, y2: bb.y2, ci, ri, type: 'bank' });
        continue;
      }
      generateBlock(world, rng, ci, ri);
    }
  }
  generateEastStrip(world, rng);
  addLandmarks(world, rng);
  addPalms(world, rng);
  addBeachProps(world, rng);
  addStaticScenery(world, rng);

  // Sidewalk strollers (cosmetic). Each walks a loop around one city block.
  const shirt = ['#ff6b9d', '#4dd6e8', '#ffd23f', '#ff8a3d', '#b388ff', '#6ee7a8', '#f2f2f2', '#ff5a5a'];
  for (let i = 0; i < 42; i++) {
    const ci = i % 5, ri = Math.floor(rng() * 5);
    const bb = blockBounds(ci, ri);
    const inset = 12 + rng() * 10;
    const pts = [
      { x: bb.x1 + inset, y: bb.y1 + inset }, { x: bb.x2 - inset, y: bb.y1 + inset },
      { x: bb.x2 - inset, y: bb.y2 - inset }, { x: bb.x1 + inset, y: bb.y2 - inset },
    ];
    const start = Math.floor(rng() * 4);
    world.pedestrians.push({
      cx: (bb.x1 + bb.x2) / 2, cy: (bb.y1 + bb.y2) / 2,
      x1: bb.x1 + inset, y1: bb.y1 + inset, x2: bb.x2 - inset, y2: bb.y2 - inset,
      t: rng(), speed: 0.035 + rng() * 0.03, dir: rng() < 0.5 ? 1 : -1,
      color: pick(rng, shirt), pants: pick(rng, ['#22243a', '#3a2f4a', '#2b3d4f', '#5b4636']),
      skin: pick(rng, ['#f1c27d', '#c68642', '#8d5524', '#e0ac69', '#ffdbac']), seed: rng() * 10,
      start, pts, scale: 0.9 + rng() * 0.2, flip: rng() < 0.5,
    });
  }
  // Extra beach-goers
  for (let i = 0; i < 18; i++) {
    const y = 1300 + rng() * 3200, x = 5380 + rng() * 470;
    if (x > coastX(y) - 90) continue;
    world.pedestrians.push({
      beach: true, x, y, x1: x, y1: y, x2: x, y2: y, color: pick(rng, shirt), pants: pick(rng, shirt),
      skin: pick(rng, ['#f1c27d', '#c68642', '#8d5524', '#e0ac69']), seed: rng() * 10, scale: 0.95, flip: rng() < 0.5,
    });
  }
  return world;
}

export function pedPosition(ped, time) {
  if (ped.beach) return { x: ped.x, y: ped.y, moving: false, angle: 0 };
  // Travel around perimeter rectangle of block, counter/clockwise.
  const w = ped.x2 - ped.x1, h = ped.y2 - ped.y1, per = 2 * (w + h);
  let d = ((ped.t % 1) + 1) % 1 * per;
  if (ped.dir < 0) d = per - d;
  d = (d + (ped.start / 4) * per) % per;
  let x, y, ang;
  if (d < w) { x = ped.x1 + d; y = ped.y1; ang = 0; }
  else if (d < w + h) { x = ped.x2; y = ped.y1 + (d - w); ang = Math.PI / 2; }
  else if (d < 2 * w + h) { x = ped.x2 - (d - w - h); y = ped.y2; ang = Math.PI; }
  else { x = ped.x1; y = ped.y2 - (d - 2 * w - h); ang = -Math.PI / 2; }
  return { x, y, moving: true, angle: ang + (ped.dir < 0 ? Math.PI : 0), bob: Math.sin(time * 6 + ped.seed) };
}

// Keep traffic / police spawns on valid asphalt.
export function intersectionPoint(i, j) {
  return { x: ROAD_XS[i], y: ROAD_YS[j] };
}
