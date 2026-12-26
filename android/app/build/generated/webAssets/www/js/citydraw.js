// Static city renderer: everything here is painted once per lazy tile.
import {
  TAU, clamp, lerp, mulberry32, hash2, roundRect, rgba, shade,
} from './utils.js';
import {
  WORLD, LAND, PIER, VROADS, HROADS, GRID_X, GRID_Y, BLOCKS, ROAD_X0, ROAD_X1, ROAD_Y0, ROAD_Y1,
} from './city.js';

const SANS = "Lato, 'Avenir Next', 'Segoe UI', Arial, sans-serif";

function landPath(g) {
  roundRect(g, LAND.x, LAND.y, LAND.w, LAND.h, LAND.r);
}

function drawOcean(g, rng) {
  const grad = g.createLinearGradient(0, 0, WORLD.w, WORLD.h);
  grad.addColorStop(0, '#074a70');
  grad.addColorStop(0.3, '#0a6a92');
  grad.addColorStop(0.62, '#0e84a4');
  grad.addColorStop(1, '#0a5b86');
  g.fillStyle = grad;
  g.fillRect(0, 0, WORLD.w, WORLD.h);
  // Soft current bands.
  g.save();
  g.strokeStyle = 'rgba(120, 230, 240, 0.075)';
  g.lineWidth = 26;
  g.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const y = 120 + i * 235 + (i % 3) * 30;
    g.beginPath();
    for (let x = -100; x <= WORLD.w + 100; x += 80) {
      const yy = y + Math.sin(x * 0.004 + i * 1.7) * 22;
      x === -100 ? g.moveTo(x, yy) : g.lineTo(x, yy);
    }
    g.stroke();
  }
  g.restore();
  // Turquoise shallows around the island.
  g.save();
  g.lineJoin = 'round';
  landPath(g); g.strokeStyle = 'rgba(90, 224, 214, 0.16)'; g.lineWidth = 240; g.stroke();
  landPath(g); g.strokeStyle = 'rgba(134, 240, 224, 0.24)'; g.lineWidth = 130; g.stroke();
  landPath(g); g.strokeStyle = 'rgba(220, 252, 240, 0.28)'; g.lineWidth = 46; g.stroke();
  g.restore();
  // Sparkling water flecks.
  g.save();
  for (let i = 0; i < 130; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    if (x > 140 && x < 4960 && y > 110 && y < 3400) continue;
    const len = 8 + rng() * 30;
    g.strokeStyle = `rgba(200, 250, 255, ${0.05 + rng() * 0.16})`;
    g.lineWidth = 1.2 + rng() * 1.4;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y - 2 + rng() * 4); g.stroke();
  }
  g.restore();
}

function drawLandBase(g) {
  g.save();
  // Island shadow/foam rim.
  landPath(g); g.fillStyle = '#f4e3bf'; g.fill();
  const grd = g.createLinearGradient(LAND.x, LAND.y, LAND.x + LAND.w, LAND.y + LAND.h);
  grd.addColorStop(0, '#f2dba9'); grd.addColorStop(0.5, '#eccb92'); grd.addColorStop(1, '#e8c184');
  landPath(g); g.fillStyle = grd; g.fill();
  g.strokeStyle = 'rgba(255, 250, 234, 0.82)'; g.lineWidth = 3.5; g.stroke();
  g.restore();

  // Coastal park strips.
  g.save();
  // Top strip.
  const topGrad = g.createLinearGradient(0, 92, 0, 232);
  topGrad.addColorStop(0, '#70a65e'); topGrad.addColorStop(1, '#86b96e');
  roundRect(g, 205, 92, 4540, 138, 24); g.fillStyle = topGrad; g.fill();
  g.fillStyle = 'rgba(238, 224, 194, 0.6)'; roundRect(g, 230, 150, 4490, 22, 11); g.fill();
  // Bottom strip.
  roundRect(g, 205, 3324, 4540, 88, 22); g.fillStyle = topGrad; g.fill();
  g.fillStyle = 'rgba(238, 224, 194, 0.55)'; roundRect(g, 240, 3358, 4470, 20, 10); g.fill();
  // Left strip.
  roundRect(g, 104, 258, 92, 3080, 30); g.fillStyle = topGrad; g.fill();
  g.fillStyle = 'rgba(238, 224, 194, 0.55)'; roundRect(g, 139, 290, 22, 3010, 11); g.fill();
  g.restore();

  // Grass tufts / flowers on the coastal strips.
  const frng = mulberry32(5521);
  for (let i = 0; i < 230; i++) {
    let x, y;
    const z = frng();
    if (z < 0.45) { x = 225 + frng() * 4490; y = 102 + frng() * 44; }
    else if (z < 0.9) { x = 225 + frng() * 4490; y = 3332 + frng() * 68; }
    else { x = 112 + frng() * 30; y = 272 + frng() * 3040; }
    const c = ['#ff8cc6', '#ffe27a', '#ffffff', '#ffa25c'][i % 4];
    g.fillStyle = i % 3 === 0 ? c : 'rgba(40, 100, 54, 0.35)';
    g.beginPath(); g.arc(x, y, i % 3 === 0 ? 2.3 : 3.2, 0, TAU); g.fill();
  }

  // Beach boardwalk wood strip.
  g.save();
  const wood = g.createLinearGradient(4788, 0, 4838, 0);
  wood.addColorStop(0, '#b48a5e'); wood.addColorStop(0.5, '#cfa87a'); wood.addColorStop(1, '#a97d52');
  roundRect(g, 4788, 350, 46, 2975, 10); g.fillStyle = wood; g.fill();
  g.strokeStyle = 'rgba(60, 34, 18, 0.22)'; g.lineWidth = 1.2;
  for (let y = 360; y < 3320; y += 16) { g.beginPath(); g.moveTo(4788, y); g.lineTo(4834, y); g.stroke(); }
  g.strokeStyle = 'rgba(60, 34, 18, 0.32)'; g.lineWidth = 2; g.beginPath(); g.moveTo(4788, 350); g.lineTo(4788, 3325); g.moveTo(4834, 350); g.lineTo(4834, 3325); g.stroke();
  g.restore();

  // Sand ripples on the beach.
  const srng = mulberry32(808);
  g.save();
  for (let i = 0; i < 110; i++) {
    const x = 4850 + srng() * 345, y = 375 + srng() * 2900;
    if (y > 1660 && y < 1940) continue;
    g.strokeStyle = `rgba(180, 135, 80, ${0.1 + srng() * 0.12})`; g.lineWidth = 1.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 20, y - 7, x + 42 + srng() * 22, y + 2); g.stroke();
  }
  g.restore();
}

function blockFillColor(b) {
  switch (b.surface) {
    case 'grass': return '#7cb065';
    case 'plaza': return '#d7c6ab';
    case 'concrete': return '#c6beb2';
    case 'asphalt': return '#44475a';
    case 'park': return '#77ae60';
    default: return '#c9b28e';
  }
}

function drawBlockBase(g, b, rng) {
  g.save();
  // Sidewalk slab + soft drop.
  roundRect(g, b.x + 3, b.y + 5, b.w, b.h, 18); g.fillStyle = 'rgba(12, 9, 26, 0.20)'; g.fill();
  roundRect(g, b.x, b.y, b.w, b.h, 18); g.fillStyle = '#d5cdbc'; g.fill();
  g.strokeStyle = 'rgba(48, 38, 44, 0.42)'; g.lineWidth = 2.2; g.stroke();
  // Sidewalk seams.
  g.save();
  roundRect(g, b.x, b.y, b.w, b.h, 18); g.clip();
  g.strokeStyle = 'rgba(70, 60, 70, 0.1)'; g.lineWidth = 1.2;
  for (let x = b.x + 30; x < b.x + b.w; x += 64) { g.beginPath(); g.moveTo(x, b.y); g.lineTo(x, b.y + b.h); g.stroke(); }
  for (let y = b.y + 30; y < b.y + b.h; y += 54) { g.beginPath(); g.moveTo(b.x, y); g.lineTo(b.x + b.w, y); g.stroke(); }
  g.restore();
  // Inner lot.
  const col = blockFillColor(b);
  roundRect(g, b.ix, b.iy, b.iw, b.ih, 16);
  if (b.surface === 'grass' || b.surface === 'park') {
    const gr = g.createLinearGradient(b.ix, b.iy, b.ix + b.iw, b.iy + b.ih);
    gr.addColorStop(0, '#82b86b'); gr.addColorStop(0.55, '#77ad62'); gr.addColorStop(1, '#699f58');
    g.fillStyle = gr;
  } else if (b.surface === 'plaza') {
    const gr = g.createLinearGradient(b.ix, b.iy, b.ix + b.iw, b.iy + b.ih);
    gr.addColorStop(0, '#decbb0'); gr.addColorStop(1, '#cbb597');
    g.fillStyle = gr;
  } else if (b.surface === 'paved') {
    const gr = g.createLinearGradient(b.ix, b.iy, b.ix + b.iw, b.iy + b.ih);
    gr.addColorStop(0, '#d2ba94'); gr.addColorStop(1, '#c2a67e');
    g.fillStyle = gr;
  } else {
    g.fillStyle = col;
  }
  g.fill();
  g.strokeStyle = 'rgba(25, 18, 40, 0.25)'; g.lineWidth = 1.6; g.stroke();

  // Inside texture.
  g.save();
  roundRect(g, b.ix, b.iy, b.iw, b.ih, 16); g.clip();
  if (b.surface === 'grass' || b.surface === 'park') {
    for (let i = 0; i < 120; i++) {
      const x = b.ix + rng() * b.iw, y = b.iy + rng() * b.ih;
      g.fillStyle = rng() > 0.5 ? 'rgba(40, 96, 46, 0.22)' : 'rgba(200, 235, 150, 0.16)';
      g.beginPath(); g.ellipse(x, y, 3 + rng() * 7, 1.6 + rng() * 2.5, rng() * 3, 0, TAU); g.fill();
    }
  } else if (b.surface === 'plaza' || b.surface === 'paved') {
    const step = b.surface === 'plaza' ? 58 : 46;
    g.strokeStyle = 'rgba(80, 58, 50, 0.10)'; g.lineWidth = 1.3;
    for (let x = b.ix - b.ih; x < b.ix + b.iw + b.ih; x += step) {
      g.beginPath(); g.moveTo(x, b.iy); g.lineTo(x + b.ih, b.iy + b.ih); g.stroke();
      g.beginPath(); g.moveTo(x + b.ih, b.iy); g.lineTo(x, b.iy + b.ih); g.stroke();
    }
  } else {
    for (let i = 0; i < 70; i++) {
      g.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)';
      g.beginPath(); g.ellipse(b.ix + rng() * b.iw, b.iy + rng() * b.ih, 8 + rng() * 30, 3 + rng() * 9, rng() * 3, 0, TAU); g.fill();
    }
  }
  g.restore();
  g.restore();
}

function drawParkGround(g, b) {
  const cx = b.ix + b.iw / 2, cy = b.iy + b.ih / 2;
  g.save();
  roundRect(g, b.ix, b.iy, b.iw, b.ih, 16); g.clip();
  // Winding paths.
  g.strokeStyle = 'rgba(238, 221, 192, 0.9)'; g.lineWidth = 34; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(b.ix - 20, b.iy + 170);
  g.bezierCurveTo(b.ix + 160, b.iy + 130, cx - 250, cy - 170, cx - 60, cy - 100);
  g.stroke();
  g.beginPath();
  g.moveTo(cx + 40, cy + 88);
  g.bezierCurveTo(cx + 210, cy + 160, b.ix + b.iw - 200, b.iy + b.ih - 110, b.ix + b.iw + 20, b.iy + b.ih - 80);
  g.stroke();
  g.beginPath();
  g.moveTo(cx - 30, b.iy - 20);
  g.quadraticCurveTo(cx + 100, cy - 250, cx + 140, b.iy + 20);
  g.stroke();
  g.beginPath();
  g.moveTo(cx - 180, cy + 30);
  g.quadraticCurveTo(b.ix + 60, cy + 80, b.ix - 20, cy + 230);
  g.stroke();

  // Central pond.
  const pond = g.createRadialGradient(cx - 40, cy - 30, 20, cx, cy, 190);
  pond.addColorStop(0, '#6fe0e2'); pond.addColorStop(0.7, '#2fa9c9'); pond.addColorStop(1, '#1a7ca6');
  g.fillStyle = '#cdbb9f';
  g.beginPath(); g.ellipse(cx, cy, 185, 113, 0, 0, TAU); g.fill();
  g.fillStyle = pond;
  g.beginPath(); g.ellipse(cx, cy, 170, 98, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(255, 255, 255, 0.4)'; g.lineWidth = 2.5;
  g.beginPath(); g.ellipse(cx, cy, 170, 98, 0, 0, TAU); g.stroke();
  // Water ripples.
  g.strokeStyle = 'rgba(230, 255, 255, 0.45)'; g.lineWidth = 2.2; g.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const rx = cx - 100 + i * 32, ry = cy - 38 + (i % 3) * 46;
    g.beginPath(); g.moveTo(rx, ry); g.quadraticCurveTo(rx + 13, ry - 6, rx + 28, ry); g.stroke();
  }
  // Little island with palm.
  g.fillStyle = '#8ebf6b'; g.beginPath(); g.ellipse(cx + 36, cy - 8, 42, 24, -0.2, 0, TAU); g.fill();
  g.fillStyle = '#d8c59f'; g.beginPath(); g.ellipse(cx + 36, cy - 2, 45, 27, -0.2, 0, TAU); g.stroke();

  // South plaza with fountain ring.
  g.fillStyle = 'rgba(228, 210, 180, 0.95)';
  g.beginPath(); g.arc(cx, b.iy + b.ih - 42, 78, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.beginPath(); g.arc(cx, b.iy + b.ih - 42, 62, 0, TAU); g.stroke();
  g.fillStyle = '#55c6da'; g.beginPath(); g.arc(cx, b.iy + b.ih - 42, 38, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(230,255,255,0.7)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, b.iy + b.ih - 42, 16, 0, TAU); g.stroke();

  // Tennis court (north-east).
  const tx = b.ix + b.iw - 228, ty = b.iy + 66, tw = 192, th = 112;
  g.fillStyle = 'rgba(20, 32, 54, 0.22)'; roundRect(g, tx + 4, ty + 6, tw, th, 8); g.fill();
  const tc = g.createLinearGradient(tx, ty, tx + tw, ty + th);
  tc.addColorStop(0, '#2f7d8e'); tc.addColorStop(1, '#256b7c');
  roundRect(g, tx, ty, tw, th, 8); g.fillStyle = tc; g.fill();
  g.strokeStyle = '#eaf6f3'; g.lineWidth = 2.4; g.strokeRect(tx + 14, ty + 12, tw - 28, th - 24);
  g.lineWidth = 1.6; g.beginPath(); g.moveTo(tx + 14, ty + th / 2); g.lineTo(tx + tw - 14, ty + th / 2); g.stroke();
  g.beginPath(); g.moveTo(tx + tw / 2, ty + 12); g.lineTo(tx + tw / 2, ty + th - 12); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 2; g.beginPath(); g.moveTo(tx + 50, ty + 12); g.lineTo(tx + 50, ty + th - 12); g.moveTo(tx + tw - 50, ty + 12); g.lineTo(tx + tw - 50, ty + th - 12); g.stroke();
  // Net.
  g.strokeStyle = '#f8f4ea'; g.lineWidth = 3; g.beginPath(); g.moveTo(tx + tw / 2, ty + 8); g.lineTo(tx + tw / 2, ty + th - 8); g.stroke();

  // Bandstand / gazebo (north-west).
  const gx = b.ix + 124, gy = b.iy + 116;
  g.fillStyle = 'rgba(10, 8, 26, 0.25)'; g.beginPath(); g.arc(gx + 7, gy + 8, 58, 0, TAU); g.fill();
  g.fillStyle = 'rgba(238, 224, 202, 0.95)'; g.beginPath(); g.arc(gx, gy, 62, 0, TAU); g.fill();
  g.fillStyle = '#c77f8f'; g.beginPath(); g.arc(gx, gy, 48, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx + Math.cos(a) * 48, gy + Math.sin(a) * 48); g.stroke();
  }
  g.fillStyle = '#ffe1c4'; g.beginPath(); g.arc(gx, gy, 10, 0, TAU); g.fill();

  // Flower beds.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU, x = cx + Math.cos(a) * 230, y = cy + Math.sin(a) * 158;
    if (x < b.ix + 40 || x > b.ix + b.iw - 40 || y < b.iy + 40 || y > b.iy + b.ih - 40) continue;
    g.fillStyle = ['#ff8fbf', '#ffe27a', '#ff9b63', '#d3a8ff'][i % 4];
    g.beginPath(); g.arc(x, y, 3, 0, TAU); g.fill();
    g.fillStyle = 'rgba(42, 108, 52, 0.7)'; g.beginPath(); g.arc(x + 5, y + 4, 2.2, 0, TAU); g.fill();
  }
  g.restore();
}

function drawParkingLot(g, p) {
  g.save();
  // lot base
  roundRect(g, p.x - 8, p.y - 8, p.w + 16, p.h + 16, 8); g.fillStyle = 'rgba(32, 30, 46, 0.65)'; g.fill();
  g.fillStyle = p.color; roundRect(g, p.x, p.y, p.w, p.h, 4); g.fill();
  if (p.rows) {
    const rowH = p.h / p.rows;
    g.strokeStyle = 'rgba(245, 240, 225, 0.58)'; g.lineWidth = 3; g.lineCap = 'round';
    for (let i = 0; i < p.rows; i++) {
      const y = p.y + i * rowH + 7;
      g.beginPath(); g.moveTo(p.x + 12, y); g.lineTo(p.x + 48, y); g.stroke();
      g.beginPath(); g.moveTo(p.x + p.w - 48, y); g.lineTo(p.x + p.w - 12, y); g.stroke();
    }
    for (let i = 0; i <= p.rows; i++) {
      const y = p.y + i * rowH;
      g.globalAlpha = 0.5;
      g.beginPath(); g.moveTo(p.x + 4, y); g.lineTo(p.x + 52, y); g.moveTo(p.x + p.w - 52, y); g.lineTo(p.x + p.w - 4, y); g.stroke();
    }
    g.globalAlpha = 1;
    // Wheel stops and an arrow.
    g.fillStyle = 'rgba(255, 209, 102, 0.85)';
    for (let i = 0; i < p.rows; i++) {
      const y = p.y + (i + 0.5) * rowH;
      g.beginPath(); g.moveTo(p.x + p.w / 2 - 16, y + 34); g.lineTo(p.x + p.w / 2 + 16, y + 34); g.lineTo(p.x + p.w / 2 + 16, y + 28); g.lineTo(p.x + p.w / 2 + 26, y + 38); g.lineTo(p.x + p.w / 2 + 16, y + 48); g.lineTo(p.x + p.w / 2 + 16, y + 42); g.lineTo(p.x + p.w / 2 - 16, y + 42); g.closePath(); g.fill();
    }
  } else {
    g.strokeStyle = 'rgba(245, 240, 225, 0.6)'; g.lineWidth = 3;
    for (let x = p.x + 14; x < p.x + p.w - 8; x += 30) { g.beginPath(); g.moveTo(x, p.y + 12); g.lineTo(x, p.y + p.h - 12); g.stroke(); }
  }
  g.restore();
}

function drawRoads(g, rng) {
  g.save();
  const asphalt = '#3d4050';
  // Vertical roads.
  for (const v of VROADS) {
    g.fillStyle = asphalt;
    g.fillRect(v.c - v.w / 2, ROAD_Y0, v.w, ROAD_Y1 - ROAD_Y0);
    g.fillStyle = 'rgba(0,0,0,0.20)';
    g.fillRect(v.c - v.w / 2, ROAD_Y0, 3, ROAD_Y1 - ROAD_Y0);
    g.fillRect(v.c + v.w / 2 - 3, ROAD_Y0, 3, ROAD_Y1 - ROAD_Y0);
  }
  // Horizontal roads.
  for (let hi = 0; hi < HROADS.length; hi++) {
    const h = HROADS[hi];
    const xEnd = hi === 2 ? PIER.x + 20 : ROAD_X1;
    g.fillStyle = asphalt;
    g.fillRect(ROAD_X0, h.c - h.w / 2, xEnd - ROAD_X0, h.w);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(ROAD_X0, h.c - h.w / 2, xEnd - ROAD_X0, 3);
    g.fillRect(ROAD_X0, h.c + h.w / 2 - 3, xEnd - ROAD_X0, 3);
    // Road end caps at the west coast.
    g.fillStyle = '#2e3040';
    roundRect(g, ROAD_X0 - 10, h.c - h.w / 2 - 4, 16, h.w + 8, 5); g.fill();
  }
  // Asphalt texture: patches and cracks.
  for (let i = 0; i < 85; i++) {
    const onV = rng() > 0.5;
    let x, y;
    if (onV) { const v = VROADS[Math.floor(rng() * VROADS.length)]; x = v.c + (rng() - 0.5) * (v.w - 30); y = ROAD_Y0 + rng() * (ROAD_Y1 - ROAD_Y0); }
    else { const h = HROADS[Math.floor(rng() * HROADS.length)]; x = ROAD_X0 + rng() * (ROAD_X1 - ROAD_X0); y = h.c + (rng() - 0.5) * (h.w - 24); }
    g.fillStyle = rng() > 0.45 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.10)';
    g.beginPath(); g.ellipse(x, y, 12 + rng() * 42, 4 + rng() * 11, rng() * 3, 0, TAU); g.fill();
  }
  // A few road arrows.
  g.fillStyle = 'rgba(255, 244, 214, 0.3)';
  for (const v of VROADS) {
    for (const hy of [700, 1420, 2180, 2950]) {
      const dir = (Math.floor(hy) % 2) ? 1 : -1;
      const x = v.c + v.w * 0.23;
      g.save(); g.translate(x, hy); g.rotate(dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      g.beginPath(); g.moveTo(0, -20); g.lineTo(9, -4); g.lineTo(3, -4); g.lineTo(3, 18); g.lineTo(-3, 18); g.lineTo(-3, -4); g.lineTo(-9, -4); g.closePath(); g.fill();
      g.restore();
    }
  }
  g.restore();
  drawLaneMarkings(g);
}

function drawLaneMarkings(g) {
  g.save();
  g.lineCap = 'butt';
  const yellow = '#f3c54d';
  // helper for double-yellow center + shoulder lines.
  function centerLines(x, y, len, horizontal) {
    const c = 3.4;
    g.strokeStyle = yellow; g.lineWidth = 2.6;
    g.beginPath();
    if (horizontal) { g.moveTo(x, y - c); g.lineTo(x + len, y - c); g.moveTo(x, y + c); g.lineTo(x + len, y + c); }
    else { g.moveTo(x - c, y); g.lineTo(x - c, y + len); g.moveTo(x + c, y); g.lineTo(x + c, y + len); }
    g.stroke();
  }
  function shoulderLines(x, y, len, horizontal, halfW) {
    g.strokeStyle = 'rgba(240, 240, 235, 0.42)'; g.lineWidth = 2.2;
    g.beginPath();
    if (horizontal) { g.moveTo(x, y - halfW + 13); g.lineTo(x + len, y - halfW + 13); g.moveTo(x, y + halfW - 13); g.lineTo(x + len, y + halfW - 13); }
    else { g.moveTo(x - halfW + 13, y); g.lineTo(x - halfW + 13, y + len); g.moveTo(x + halfW - 13, y); g.lineTo(x + halfW - 13, y + len); }
    g.stroke();
  }
  // Vertical roads between intersections.
  for (const v of VROADS) {
    for (let hi = 0; hi < HROADS.length - 1; hi++) {
      const y1 = HROADS[hi].c + HROADS[hi].w / 2 + 36;
      const y2 = HROADS[hi + 1].c - HROADS[hi + 1].w / 2 - 36;
      if (y2 - y1 < 20) continue;
      shoulderLines(v.c, y1, y2 - y1, false, v.w);
      centerLines(v.c, y1, y2 - y1, false);
      // white dashed lane divider on wider roads
      if (v.w >= 130) {
        g.strokeStyle = 'rgba(255,255,255,0.32)'; g.lineWidth = 2; g.setLineDash([16, 22]);
        for (const s of [-1, 1]) {
          g.beginPath(); g.moveTo(v.c + s * v.w * 0.235, y1); g.lineTo(v.c + s * v.w * 0.235, y2); g.stroke();
        }
        g.setLineDash([]);
      }
    }
  }
  // Horizontal roads between intersections.
  for (let hi = 0; hi < HROADS.length; hi++) {
    const h = HROADS[hi];
    const runs = [];
    runs.push([ROAD_X0 + 8, VROADS[0].c - VROADS[0].w / 2 - 36]);
    for (let vi = 0; vi < VROADS.length - 1; vi++) {
      runs.push([VROADS[vi].c + VROADS[vi].w / 2 + 36, VROADS[vi + 1].c - VROADS[vi + 1].w / 2 - 36]);
    }
    if (hi === 2) runs.push([VROADS[VROADS.length - 1].c + VROADS[VROADS.length - 1].w / 2 + 36, PIER.x - 6]);
    for (const [x1, x2] of runs) {
      if (x2 - x1 < 20) continue;
      shoulderLines(x1, h.c, x2 - x1, true, h.w);
      centerLines(x1, h.c, x2 - x1, true);
      if (h.w >= 130) {
        g.strokeStyle = 'rgba(255,255,255,0.32)'; g.lineWidth = 2; g.setLineDash([16, 22]);
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x1, h.c + s * h.w * 0.235); g.lineTo(x2, h.c + s * h.w * 0.235); g.stroke(); }
        g.setLineDash([]);
      }
    }
  }
  // Crosswalks around every intersection.
  g.fillStyle = 'rgba(244, 240, 228, 0.55)';
  for (let hi = 0; hi < HROADS.length; hi++) {
    for (let vi = 0; vi < VROADS.length; vi++) {
      const vx = GRID_X[vi], hy = GRID_Y[hi], vw = VROADS[vi].w / 2, hw = HROADS[hi].w / 2;
      // Across vertical roads (north/south approaches).
      if (hi > 0) for (let x = vx - vw + 9; x <= vx + vw - 17; x += 15) g.fillRect(x, hy - hw - 34, 8, 22);
      if (hi < HROADS.length - 1) for (let x = vx - vw + 9; x <= vx + vw - 17; x += 15) g.fillRect(x, hy + hw + 12, 8, 22);
      // Across horizontal roads (west/east approaches).
      if (vi > 0 || true) for (let y = hy - hw + 9; y <= hy + hw - 17; y += 15) g.fillRect(vx - vw - 34, y, 22, 8);
      if (hi === 2 || vi < VROADS.length - 1) for (let y = hy - hw + 9; y <= hy + hw - 17; y += 15) g.fillRect(vx + vw + 12, y, 22, 8);
    }
  }
  // Stop lines.
  g.fillStyle = 'rgba(244, 240, 228, 0.6)';
  for (let hi = 0; hi < HROADS.length; hi++) {
    for (let vi = 0; vi < VROADS.length; vi++) {
      const vx = GRID_X[vi], hy = GRID_Y[hi], vw = VROADS[vi].w / 2, hw = HROADS[hi].w / 2;
      // northbound (right lane is east half) stop line south of intersection
      if (hi < HROADS.length - 1) g.fillRect(vx + 5, hy + hw + 40, vw - 10, 5);
      // eastbound lane stop line west of intersection
      if (vi > 0) g.fillRect(vx - vw - 44, hy + 5, 5, hw - 10);
    }
  }
  g.restore();
}

function drawPier(g) {
  const { x, y, w, h } = PIER;
  g.save();
  // Pier shadow on the sea.
  roundRect(g, x + 10, y + 16, w, h, 16); g.fillStyle = 'rgba(4, 22, 38, 0.35)'; g.fill();
  // Deck.
  const wood = g.createLinearGradient(x, y, x, y + h);
  wood.addColorStop(0, '#b88c5e'); wood.addColorStop(0.5, '#d1a97a'); wood.addColorStop(1, '#ae8253');
  roundRect(g, x, y, w, h, 14); g.fillStyle = wood; g.fill();
  g.strokeStyle = 'rgba(62, 38, 20, 0.55)'; g.lineWidth = 3; g.stroke();
  // Planks.
  g.strokeStyle = 'rgba(70, 43, 22, 0.25)'; g.lineWidth = 1.3;
  for (let px = x + 16; px < x + w - 6; px += 17) { g.beginPath(); g.moveTo(px, y + 8); g.lineTo(px, y + h - 8); g.stroke(); }
  // Railings.
  g.strokeStyle = '#f3e4c8'; g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x + 12, y + 8); g.lineTo(x + w - 12, y + 8); g.moveTo(x + 12, y + h - 8); g.lineTo(x + w - 12, y + h - 8); g.stroke();
  g.strokeStyle = 'rgba(70, 43, 22, 0.5)'; g.lineWidth = 1.5;
  for (let px = x + 24; px < x + w - 10; px += 36) {
    g.beginPath(); g.moveTo(px, y + 3); g.lineTo(px, y + 14); g.moveTo(px, y + h - 14); g.lineTo(px, y + h - 3); g.stroke();
  }
  // Entrance sign arch at the shore end.
  g.fillStyle = '#26143c'; roundRect(g, x + 20, y - 8, 150, 36, 14); g.fill();
  g.strokeStyle = '#ff4fa3'; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = '#ffe7f5'; g.font = `900 17px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('VICE PIER', x + 95, y + 11);
  // String-light posts (glow handled dynamically).
  g.fillStyle = '#fff4d6';
  for (let px = x + 40; px < x + w - 20; px += 62) {
    g.beginPath(); g.arc(px, y + 16, 3.2, 0, TAU); g.fill();
    g.beginPath(); g.arc(px, y + h - 16, 3.2, 0, TAU); g.fill();
  }
  // Booths along the near end.
  drawPierBooth(g, x + 52, y + 36, 84, 46, '#ff7fb8');
  drawPierBooth(g, x + 52, y + 112, 84, 44, '#5fe6ff');
  drawPierBooth(g, x + 154, y + 40, 64, 38, '#ffd166');
  drawPierBooth(g, x + 154, y + 118, 64, 38, '#b78cff');
  // Ferris wheel at the far end.
  drawFerris(g, x + 382, y + h / 2, 70);
  // Entrance stairs/steps.
  g.strokeStyle = 'rgba(60,36,18,0.4)'; g.lineWidth = 2;
  for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(x + 220 + i * 9, y + 18); g.lineTo(x + 220 + i * 9, y + h - 18); g.stroke(); }
  g.restore();
}

function drawPierBooth(g, x, y, w, h, c) {
  g.save();
  g.fillStyle = 'rgba(15, 8, 26, 0.35)'; roundRect(g, x + 5, y + 6, w, h, 6); g.fill();
  g.fillStyle = '#f6ead4'; roundRect(g, x, y, w, h, 6); g.fill();
  if (h > w) { g.fillStyle = c; roundRect(g, x + 5, y + 5, w - 10, 16, 4); g.fill(); g.fillStyle = 'rgba(30,20,40,.72)'; roundRect(g, x + 10, y + 28, w - 20, h - 36, 4); g.fill(); }
  else { g.fillStyle = c; roundRect(g, x + 5, y + 5, w - 10, 12, 4); g.fill(); g.fillStyle = 'rgba(30,20,40,.72)'; roundRect(g, x + 9, y + 22, w - 18, h - 30, 4); g.fill(); g.fillStyle = 'rgba(255, 235, 190, 0.3)'; g.fillRect(x + 15, y + 26, w - 30, 4); }
  g.restore();
}

function drawFerris(g, cx, cy, r) {
  g.save();
  // shadow
  g.fillStyle = 'rgba(12, 6, 24, 0.32)'; g.beginPath(); g.ellipse(cx + 12, cy + 16, r * 1.02, r * 0.92, 0.25, 0, TAU); g.fill();
  // feet/base
  g.fillStyle = '#5e3f78'; roundRect(g, cx - 38, cy - 10, 76, 24, 8); g.fill();
  // outer ring
  g.strokeStyle = '#fff0d4'; g.lineWidth = 6; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
  g.strokeStyle = '#ff5eb8'; g.lineWidth = 2.4; g.beginPath(); g.arc(cx, cy, r - 8, 0, TAU); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2;
  const cols = ['#ff5eb8', '#5fe6ff', '#ffd166', '#9cf05a', '#ff8b3d', '#b78cff', '#ff5b6e', '#5fffe0', '#ffd166', '#ff5eb8', '#5fe6ff', '#b78cff'];
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU - Math.PI / 2;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1.8;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke();
    // gondola
    g.fillStyle = cols[i]; roundRect(g, x - 8, y - 7, 16, 14, 5); g.fill();
    g.strokeStyle = 'rgba(20, 10, 36, 0.55)'; g.lineWidth = 1.4; g.stroke();
  }
  g.fillStyle = '#fff4d6'; g.beginPath(); g.arc(cx, cy, 10, 0, TAU); g.fill();
  g.fillStyle = '#ff5eb8'; g.beginPath(); g.arc(cx, cy, 5, 0, TAU); g.fill();
  g.restore();
}

export function drawGround(g, city, tx, ty) {
  const seedBase = 1000 + tx * 911 + ty * 3571;
  const rng = mulberry32(seedBase);
  drawOcean(g, rng);
  drawLandBase(g);
  // Blocks.
  for (const b of BLOCKS) {
    drawBlockBase(g, b, rng);
    if (b.id === 7) drawParkGround(g, b);
  }
  for (const p of city.parkings) drawParkingLot(g, p);
  // Roads.
  drawRoads(g, rng);
  // Pools & their decks.
  for (const p of city.pools) drawPool(g, p);
  // Pier + boats.
  drawPier(g);
  for (const b of city.boats) drawBoat(g, b);
  // Buildings & containers.
  const sortedB = [...city.buildings].sort((a, b) => (a.y + a.h) - (b.y + b.h));
  for (const b of sortedB) drawBuilding(g, b, rng);
  // Small props.
  for (const b of city.benches) drawBench(g, b);
  for (const t of city.towels) drawTowel(g, t);
  for (const u of city.umbrellas) drawUmbrella(g, u);
  for (const lg of city.lifeguards) drawLifeguard(g, lg);
  for (const p of city.palms) drawPalm(g, p);
  // Street lamp posts (glow added dynamically).
  for (const l of city.lights) if (l.kind === 'lamp') drawLampPost(g, l);
  drawTileTexture(g, rng, tx, ty);
  drawDistrictLabels(g);
}

function drawPool(g, p) {
  g.save();
  roundRect(g, p.x - 9, p.y - 9, p.w + 18, p.h + 18, 18);
  g.fillStyle = '#d7c8ad'; g.fill();
  g.strokeStyle = 'rgba(70, 48, 34, 0.35)'; g.lineWidth = 2; g.stroke();
  const gr = g.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h);
  gr.addColorStop(0, '#8ef3ee'); gr.addColorStop(0.45, '#39c4dd'); gr.addColorStop(1, '#1687bd');
  roundRect(g, p.x - 2, p.y - 2, p.w + 4, p.h + 4, 12); g.fillStyle = gr; g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2.2; g.stroke();
  // Water ripples.
  g.strokeStyle = 'rgba(235, 255, 255, 0.42)'; g.lineWidth = 1.8; g.lineCap = 'round';
  const rows = Math.max(2, Math.floor(p.h / 34));
  for (let i = 0; i < rows; i++) {
    const y = p.y + 16 + i * (p.h - 30) / Math.max(1, rows - 1);
    const x = p.x + 14 + (i % 2) * 18;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 14, y - 5, x + 30 + (p.small ? 0 : 16), y); g.stroke();
  }
  if (p.floats) {
    g.fillStyle = '#ff5b85'; g.beginPath(); g.arc(p.x + p.w * 0.7, p.y + p.h * 0.36, 8, 0, TAU); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(p.x + p.w * 0.7, p.y + p.h * 0.36, 8, 0.2, 2.4); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.arc(p.x + p.w * 0.7, p.y + p.h * 0.36, 2.4, 0, TAU); g.fill();
  }
  g.restore();
}

function drawUmbrella(g, u) {
  g.save();
  g.translate(u.x, u.y);
  const s = u.s || 1;
  g.fillStyle = 'rgba(20, 12, 34, 0.28)'; g.beginPath(); g.ellipse(9, 11, 24 * s, 15 * s, 0.5, 0, TAU); g.fill();
  g.rotate(u.rot || 0);
  const R = 23 * s;
  for (let i = 0; i < 8; i++) {
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, (i / 8) * TAU, ((i + 1) / 8) * TAU); g.closePath();
    g.fillStyle = i % 2 ? u.c1 : u.c2; g.fill();
  }
  g.strokeStyle = 'rgba(30, 18, 40, 0.3)'; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(0, 0, 4 * s, 0, TAU); g.fill();
  g.restore();
}

function drawTowel(g, t) {
  g.save();
  g.translate(t.x, t.y); g.rotate(t.rot || 0);
  roundRect(g, -t.w / 2, -t.h / 2, t.w, t.h, 4); g.fillStyle = t.c; g.fill();
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillRect(-t.w / 2 + 3, -t.h / 2 + 3, t.w - 6, 3);
  g.fillRect(-t.w / 2 + 3, t.h / 2 - 6, t.w - 6, 3);
  g.fillStyle = 'rgba(30, 16, 44, 0.22)'; g.fillRect(t.w / 2 - 3, -t.h / 2 + 2, 3, t.h - 4);
  g.restore();
}

function drawLifeguard(g, l) {
  g.save();
  g.translate(l.x, l.y);
  g.fillStyle = 'rgba(20, 12, 34, 0.28)'; roundRect(g, 8, 10, 46, 40, 6); g.fill();
  g.fillStyle = '#f6ead4'; roundRect(g, 0, 0, 42, 38, 6); g.fill();
  g.fillStyle = l.c; roundRect(g, 4, 4, 34, 13, 4); g.fill();
  g.fillStyle = 'rgba(30, 20, 44, 0.68)'; roundRect(g, 7, 21, 28, 11, 3); g.fill();
  g.fillStyle = '#f6ead4'; g.fillRect(-4, 28, 50, 5);
  g.fillStyle = 'rgba(30, 20, 44, 0.35)'; roundRect(g, 20, 38, 6, 26, 3); g.fill();
  g.restore();
}

function drawBoat(g, b) {
  g.save();
  g.translate(b.x, b.y); g.rotate(b.rot || 0);
  const s = b.s || 1;
  // wake arcs
  g.strokeStyle = 'rgba(235, 252, 255, 0.4)'; g.lineWidth = 2.5; g.lineCap = 'round';
  for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-52 * s - i * 10, -18 * s - i * 8); g.quadraticCurveTo(-72 * s - i * 10, 0, -52 * s - i * 10, 18 * s + i * 8); g.stroke(); }
  // shadow / hull
  g.fillStyle = 'rgba(3, 22, 38, 0.35)'; g.beginPath(); g.ellipse(6, 8, 48 * s, 18 * s, 0, 0, TAU); g.fill();
  g.fillStyle = '#f7f3ea';
  g.beginPath(); g.moveTo(-44 * s, -15 * s); g.quadraticCurveTo(20 * s, -22 * s, 52 * s, 0); g.quadraticCurveTo(20 * s, 22 * s, -44 * s, 15 * s); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(24, 30, 48, 0.55)'; g.lineWidth = 2; g.stroke();
  g.fillStyle = b.c;
  g.beginPath(); g.moveTo(-44 * s, 6 * s); g.lineTo(47 * s, 4 * s); g.quadraticCurveTo(24 * s, 19 * s, -44 * s, 13 * s); g.closePath(); g.fill();
  // deck + cabin
  roundRect(g, -30 * s, -9 * s, 34 * s, 18 * s, 6 * s); g.fillStyle = '#efe3ce'; g.fill();
  roundRect(g, -22 * s, -6 * s, 13 * s, 12 * s, 4 * s); g.fillStyle = '#5c88aa'; g.fill();
  g.fillStyle = '#26314a'; roundRect(g, 8 * s, -7 * s, 20 * s, 14 * s, 5 * s); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.6)'; roundRect(g, 12 * s, -4 * s, 6 * s, 8 * s, 2 * s); g.fill();
  g.restore();
}

function drawBench(g, b) {
  g.save(); g.translate(b.x, b.y); g.rotate(b.rot || 0);
  g.fillStyle = 'rgba(15, 10, 28, 0.25)'; roundRect(g, -17, -2, 38, 13, 4); g.fill();
  g.fillStyle = '#8d5d3f'; roundRect(g, -18, -6, 36, 9, 3); g.fill();
  g.fillStyle = '#6b442e'; roundRect(g, -18, -10, 36, 5, 2); g.fill();
  g.restore();
}

function drawPalm(g, p) {
  const rng = mulberry32(p.seed);
  const s = p.s;
  g.save();
  // shadow
  g.fillStyle = 'rgba(18, 10, 38, 0.26)';
  g.beginPath(); g.ellipse(p.x + 12 * s, p.y + 13 * s, 25 * s, 16 * s, 0.6, 0, TAU); g.fill();
  // trunk nub
  g.fillStyle = '#8a5c35'; g.beginPath(); g.arc(p.x, p.y, 5.2 * s, 0, TAU); g.fill();
  g.fillStyle = '#b17a48'; g.beginPath(); g.arc(p.x - 1.3 * s, p.y - 1.3 * s, 2.6 * s, 0, TAU); g.fill();
  // fronds
  const n = 9;
  const greens = ['#2c8a4d', '#3fa35d', '#54b868', '#237a44', '#4aad62'];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng() * 0.35;
    const len = (24 + rng() * 12) * s;
    const bend = (rng() > 0.5 ? 1 : -1) * (9 + rng() * 6) * s;
    const tipX = p.x + Math.cos(a) * len + Math.cos(a + Math.PI / 2) * bend;
    const tipY = p.y + Math.sin(a) * len + Math.sin(a + Math.PI / 2) * bend;
    const mx = p.x + Math.cos(a) * len * 0.58 + Math.cos(a + Math.PI / 2) * bend * 0.85;
    const my = p.y + Math.sin(a) * len * 0.58 + Math.sin(a + Math.PI / 2) * bend * 0.85;
    const px = Math.cos(a + Math.PI / 2), py = Math.sin(a + Math.PI / 2);
    g.beginPath();
    g.moveTo(p.x, p.y);
    g.quadraticCurveTo(mx + px * 8 * s, my + py * 8 * s, tipX, tipY);
    g.quadraticCurveTo(mx - px * 7 * s, my - py * 7 * s, p.x, p.y);
    g.closePath();
    g.fillStyle = greens[(i + Math.floor(rng() * 3)) % greens.length]; g.fill();
    g.strokeStyle = 'rgba(16, 62, 34, 0.35)'; g.lineWidth = 1.1 * s; g.stroke();
    // central vein
    g.strokeStyle = 'rgba(210, 240, 170, 0.35)'; g.lineWidth = 1.3 * s;
    g.beginPath(); g.moveTo(p.x, p.y); g.quadraticCurveTo(mx, my, tipX, tipY); g.stroke();
  }
  g.fillStyle = '#7b4d2a'; g.beginPath(); g.arc(p.x, p.y, 4.2 * s, 0, TAU); g.fill();
  g.fillStyle = '#d9b37a'; g.beginPath(); g.arc(p.x - 1 * s, p.y - 1 * s, 1.8 * s, 0, TAU); g.fill();
  g.restore();
}

function drawLampPost(g, l) {
  g.save();
  g.fillStyle = 'rgba(12, 8, 24, 0.28)'; g.beginPath(); g.arc(l.x + 3, l.y + 4, 5, 0, TAU); g.fill();
  g.fillStyle = '#2c2d3d'; g.beginPath(); g.arc(l.x, l.y, 3.8, 0, TAU); g.fill();
  g.fillStyle = '#ffe8b8'; g.beginPath(); g.arc(l.x, l.y, 2.2, 0, TAU); g.fill();
  g.restore();
}

function roofAC(g, x, y, w = 16, h = 12) {
  g.fillStyle = 'rgba(20, 14, 34, 0.25)'; roundRect(g, x + 2, y + 3, w, h, 3); g.fill();
  g.fillStyle = '#d8dbe2'; roundRect(g, x, y, w, h, 3); g.fill();
  g.strokeStyle = 'rgba(40, 44, 62, 0.45)'; g.lineWidth = 1.2; g.stroke();
  g.fillStyle = '#7c8494'; g.beginPath(); g.arc(x + w * 0.35, y + h / 2, Math.min(w, h) * 0.24, 0, TAU); g.fill();
  g.beginPath(); g.arc(x + w * 0.72, y + h / 2, Math.min(w, h) * 0.17, 0, TAU); g.fill();
}
function roofVent(g, x, y) {
  g.fillStyle = 'rgba(20, 14, 34, 0.24)'; g.beginPath(); g.arc(x + 2, y + 2.5, 5, 0, TAU); g.fill();
  g.fillStyle = '#c9ced8'; g.beginPath(); g.arc(x, y, 4.5, 0, TAU); g.fill();
  g.fillStyle = '#6e7688'; g.beginPath(); g.arc(x, y, 2, 0, TAU); g.fill();
}
function roofHelipad(g, cx, cy, r, color = '#ffd36e') {
  g.fillStyle = 'rgba(12, 10, 28, 0.48)'; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
  g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, r - 3, 0, TAU); g.stroke();
  g.fillStyle = color; g.font = `900 ${Math.round(r * 1.05)}px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('H', cx, cy + 1);
}
function roofPool(g, x, y, w, h) {
  roundRect(g, x - 5, y - 5, w + 10, h + 10, 9); g.fillStyle = '#eadfca'; g.fill();
  g.strokeStyle = 'rgba(50, 36, 30, 0.3)'; g.lineWidth = 1.4; g.stroke();
  const gr = g.createLinearGradient(x, y, x + w, y + h);
  gr.addColorStop(0, '#92f4ee'); gr.addColorStop(0.5, '#35bfd9'); gr.addColorStop(1, '#1683b9');
  roundRect(g, x, y, w, h, 7); g.fillStyle = gr; g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 1.6; g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.42)'; g.lineWidth = 1.5; g.beginPath();
  g.moveTo(x + w * 0.18, y + h * 0.42); g.quadraticCurveTo(x + w * 0.34, y + h * 0.28, x + w * 0.5, y + h * 0.42);
  g.moveTo(x + w * 0.46, y + h * 0.7); g.quadraticCurveTo(x + w * 0.64, y + h * 0.54, x + w * 0.8, y + h * 0.68);
  g.stroke();
}
function roofPerugola(g, x, y, w, h) {
  g.fillStyle = 'rgba(30, 18, 40, 0.25)'; roundRect(g, x + 3, y + 4, w, h, 3); g.fill();
  g.fillStyle = '#f4ecdc'; roundRect(g, x, y, w, h, 3); g.fill();
  g.strokeStyle = 'rgba(110, 76, 54, 0.55)'; g.lineWidth = 1.3;
  for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(x + 3 + i * (w - 6) / 4, y + 2); g.lineTo(x + 3 + i * (w - 6) / 4, y + h - 2); g.stroke(); }
}

function drawBuilding(g, b, rng) {
  const { x, y, w, h, depth, dx, dy, roof, color, accent, kind } = b;
  const rx = x - dx, ry = y - dy;
  const br = mulberry32(b.seed + 17);
  const isContainer = kind === 'container';
  const roofBottom = ry + h;
  g.save();
  // Cast shadow: silhouette of the whole projected volume shifted down-right.
  const shx = dx * 1.35 + (isContainer ? 7 : 11), shy = dy * 1.25 + (isContainer ? 6 : 13);
  g.fillStyle = 'rgba(12, 8, 32, 0.25)';
  roundRect(g, rx + shx, ry + shy, w + dx, h + dy, isContainer ? 5 : 10); g.fill();

  // Bottom wall.
  const bw = g.createLinearGradient(0, roofBottom, 0, y + h);
  bw.addColorStop(0, shade(color, 0.04)); bw.addColorStop(0.5, shade(color, -0.12)); bw.addColorStop(1, shade(color, -0.3));
  g.fillStyle = bw;
  g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w, y + h); g.lineTo(x + w - dx, roofBottom); g.lineTo(x - dx, roofBottom); g.closePath(); g.fill();
  // Right wall.
  const rw = g.createLinearGradient(rx + w, 0, x + w, 0);
  rw.addColorStop(0, shade(color, -0.1)); rw.addColorStop(1, shade(color, -0.36));
  g.fillStyle = rw;
  g.beginPath(); g.moveTo(x + w, y); g.lineTo(x + w, y + h); g.lineTo(x + w - dx, roofBottom); g.lineTo(x + w - dx, y - dy); g.closePath(); g.fill();

  if (kind === 'warehouse' || kind === 'container') {
    // Loading doors on the south face.
    if (kind === 'warehouse' && dy > 7) {
      const doors = w > 280 ? 2 : 1;
      for (let i = 0; i < doors; i++) {
        const dw = Math.min(54, w / (doors + 1.4));
        const cx = rx + w * ((i + 0.5) / doors) + (i === 0 ? w * 0.04 : -w * 0.04);
        g.fillStyle = shade(color, -0.36); g.fillRect(cx - dw / 2, roofBottom + 1.5, dw, dy - 2);
        g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1;
        for (let yy = roofBottom + 3; yy < y + h - 1; yy += 3.2) { g.beginPath(); g.moveTo(cx - dw / 2 + 2, yy); g.lineTo(cx + dw / 2 - 2, yy); g.stroke(); }
        g.fillStyle = accent; g.fillRect(cx - dw / 2 - 2, roofBottom - 1.5, dw + 4, 3);
      }
    }
    if (kind === 'warehouse') {
      // generous east-face windows
      const rows = Math.max(2, Math.floor(h / 46));
      for (let r = 0; r < rows; r++) {
        const yc = ry + (r + 0.5) * h / rows;
        for (let c = 0; c < Math.max(1, Math.floor(dx / 8)); c++) {
          const xc = rx + w + (c + 0.5) * dx / Math.max(1, Math.floor(dx / 8));
          const lit = hash2(r, c, b.seed) > 0.55;
          g.fillStyle = lit ? 'rgba(255, 214, 138, 0.75)' : 'rgba(18, 24, 48, 0.48)';
          g.fillRect(xc - Math.min(4, dx * 0.25), yc - 6, Math.min(7, dx * 0.42), 11);
        }
      }
    }
  } else if (!isContainer) {
    // Window grids on bottom and right walls.
    const cols = Math.max(3, Math.round(w / 29));
    const rowsB = dy >= 12 ? 2 : 1;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rowsB; r++) {
        const xc = rx + (c + 0.5) * w / cols;
        const yc = roofBottom + (r + 0.56) / (rowsB + 0.25) * dy;
        const ww = Math.min(11, w / cols * 0.44), wh = Math.max(3.6, dy / rowsB * 0.3);
        const hv = hash2(c + 31, r + 7, b.seed);
        if (hv > 0.44) {
          g.fillStyle = hv > 0.82 ? 'rgba(255, 238, 194, 0.92)' : hv > 0.62 ? 'rgba(255, 202, 118, 0.86)' : 'rgba(255, 167, 196, 0.72)';
        } else g.fillStyle = 'rgba(16, 24, 54, 0.55)';
        g.fillRect(xc - ww / 2, yc - wh / 2, ww, wh);
      }
    }
    const rowsR = Math.max(2, Math.round(h / 38));
    const colsR = dx >= 16 ? 2 : 1;
    for (let r = 0; r < rowsR; r++) {
      for (let c = 0; c < colsR; c++) {
        const xc = rx + w + (c + 0.5) / colsR * dx;
        const yc = ry + (r + 0.5) * h / rowsR;
        const ww = Math.max(2.6, dx / colsR * 0.34), wh = Math.min(9, h / rowsR * 0.36);
        const hv = hash2(r + 11, c + 53, b.seed);
        if (hv > 0.5) g.fillStyle = hv > 0.8 ? 'rgba(255, 232, 180, 0.86)' : hv > 0.65 ? 'rgba(255, 192, 106, 0.78)' : 'rgba(255, 156, 190, 0.62)';
        else g.fillStyle = 'rgba(14, 20, 46, 0.52)';
        g.fillRect(xc - ww / 2, yc - wh / 2, ww, wh);
      }
    }
  }

  // Roof slab.
  const rg = g.createLinearGradient(rx, ry, rx + w, ry + h);
  rg.addColorStop(0, shade(roof, 0.12)); rg.addColorStop(0.55, roof); rg.addColorStop(1, shade(roof, -0.1));
  roundRect(g, rx, ry, w, h, isContainer ? 3 : 5); g.fillStyle = rg; g.fill();
  g.strokeStyle = 'rgba(12, 10, 28, 0.42)'; g.lineWidth = isContainer ? 1.6 : 2; g.stroke();
  if (!isContainer) {
    roundRect(g, rx + 5, ry + 5, w - 10, h - 10, 3); g.strokeStyle = 'rgba(255, 255, 255, 0.26)'; g.lineWidth = 1.2; g.stroke();
  }

  // Rooftop dressing by type.
  if (kind === 'tower') {
    g.fillStyle = accent; g.globalAlpha = 0.92; g.fillRect(rx + 11, ry + 8, w - 22, 3); g.globalAlpha = 1;
    g.fillStyle = 'rgba(255, 255, 255, 0.12)';
    g.fillRect(rx + 12, ry + 20, w - 24, 8); g.fillRect(rx + 12, ry + 34, w - 24, 5);
    const hx = rx + w * 0.5, hy = ry + h * 0.55;
    if (w >= 205 && h >= 185) roofHelipad(g, hx, hy, Math.min(w, h) * 0.19, '#ffd36e');
    else { g.fillStyle = 'rgba(15, 20, 48, 0.35)'; roundRect(g, rx + w * 0.26, ry + h * 0.42, w * 0.48, h * 0.26, 5); g.fill(); g.strokeStyle = accent; g.lineWidth = 1.5; g.stroke(); }
    roofAC(g, rx + 16, ry + h - 48, 19, 14); roofAC(g, rx + 40, ry + h - 44, 15, 12);
    roofVent(g, rx + w - 24, ry + 38);
  } else if (kind === 'bank') {
    g.strokeStyle = '#ffe18a'; g.lineWidth = 3; roundRect(g, rx + 9, ry + 9, w - 18, h - 18, 4); g.stroke();
    g.strokeStyle = 'rgba(255, 245, 210, 0.55)'; g.lineWidth = 1.2; roundRect(g, rx + 15, ry + 15, w - 30, h - 30, 3); g.stroke();
    // Classical pediment + gold vault emblem.
    g.fillStyle = 'rgba(30, 20, 30, 0.36)'; g.beginPath(); g.moveTo(rx + w * 0.24, ry + h * 0.48); g.lineTo(rx + w * 0.5, ry + h * 0.25); g.lineTo(rx + w * 0.76, ry + h * 0.48); g.closePath(); g.fill();
    g.strokeStyle = '#ffe18a'; g.lineWidth = 2.2; g.stroke();
    g.fillStyle = '#ffe18a'; g.font = `900 24px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', rx + w * 0.5, ry + h * 0.4);
    roofAC(g, rx + 18, ry + h - 42, 17, 12); roofVent(g, rx + w - 24, ry + h - 26);
  } else if (kind === 'warehouse') {
    g.strokeStyle = 'rgba(20, 24, 44, 0.18)'; g.lineWidth = 1.6;
    for (let px = rx + 12; px < rx + w - 6; px += 13) { g.beginPath(); g.moveTo(px, ry + 7); g.lineTo(px, ry + h - 7); g.stroke(); }
    g.fillStyle = 'rgba(140, 225, 255, 0.36)'; g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1.4;
    const sk = Math.min(2, Math.floor(w / 150));
    for (let i = 0; i < Math.max(1, sk); i++) {
      const sx = rx + 22 + i * (w * 0.42), sw = Math.min(64, w * 0.32);
      roundRect(g, sx, ry + 22, sw, 22, 3); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.32)'; g.beginPath(); g.moveTo(sx + 4, ry + 27); g.lineTo(sx + sw * 0.6, ry + 27); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.45)';
    }
    g.fillStyle = accent; g.fillRect(rx + 10, ry + h - 18, Math.min(60, w * 0.26), 5);
    roofAC(g, rx + w - 52, ry + 26, 20, 14); roofVent(g, rx + w - 34, ry + h - 50); roofVent(g, rx + w - 22, ry + h - 36);
  } else if (kind === 'mall') {
    g.fillStyle = accent; g.globalAlpha = 0.85; g.fillRect(rx + 11, ry + 8, w - 22, 3.5); g.globalAlpha = 1;
    const sx = rx + w * 0.1, sy = ry + h * 0.2, sw = w * 0.52, sh = h * 0.44;
    const cols = Math.max(2, Math.round(sw / 44)), rows = Math.max(2, Math.round(sh / 34));
    g.fillStyle = 'rgba(10, 14, 34, 0.32)'; roundRect(g, sx - 4, sy - 4, sw + 8, sh + 8, 6); g.fill();
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      const px = sx + c * sw / cols + 2, py = sy + r * sh / rows + 2, pw = sw / cols - 4, ph = sh / rows - 4;
      g.fillStyle = (c + r) % 2 ? 'rgba(150, 228, 255, 0.62)' : 'rgba(112, 198, 236, 0.56)';
      g.fillRect(px, py, pw, ph);
      g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(px + 2, py + 2, pw * 0.55, 2.4);
    }
    roofAC(g, rx + w - 44, ry + h - 64, 20, 15); roofVent(g, rx + w - 26, ry + h - 34);
  } else if (kind === 'club') {
    g.save();
    g.strokeStyle = accent; g.shadowColor = accent; g.shadowBlur = 14; g.lineWidth = 2.4;
    roundRect(g, rx + 10, ry + 10, w - 20, h - 20, 4); g.stroke();
    g.beginPath(); g.arc(rx + w * 0.5, ry + h * 0.44, Math.min(w, h) * 0.18, 0, TAU); g.stroke();
    g.restore();
    g.fillStyle = 'rgba(255, 255, 255, 0.1)'; g.beginPath(); g.arc(rx + w * 0.5, ry + h * 0.44, Math.min(w, h) * 0.11, 0, TAU); g.fill();
    g.fillStyle = accent; g.beginPath(); g.arc(rx + w * 0.5, ry + h * 0.44, 3.5, 0, TAU); g.fill();
    roofAC(g, rx + 18, ry + h - 42, 18, 13); roofVent(g, rx + w - 24, ry + h - 22);
  } else if (kind === 'hotel') {
    if (b.roofPool && w >= 170) {
      const pw = Math.min(76, w * 0.36), ph = Math.min(46, h * 0.22);
      roofPool(g, rx + w * 0.57, ry + h * 0.22, pw, ph);
      roofPerugola(g, rx + 16, ry + h * 0.2, Math.min(56, w * 0.26), Math.min(28, h * 0.14));
    } else {
      roofPerugola(g, rx + 18, ry + h * 0.22, Math.min(62, w * 0.3), Math.min(30, h * 0.15));
      const pw = Math.min(60, w * 0.28), ph = Math.min(34, h * 0.18);
      roofPool(g, rx + w - pw - 20, ry + h * 0.22, pw, ph);
    }
    g.fillStyle = accent; g.globalAlpha = 0.75; g.fillRect(rx + 12, ry + 9, w - 24, 2.6); g.globalAlpha = 1;
    roofAC(g, rx + 20, ry + h - 44, 17, 12);
  } else if (kind === 'hospital') {
    // White roof + red cross.
    g.fillStyle = 'rgba(255, 80, 104, 0.95)';
    const cx = rx + w * 0.5, cy = ry + h * 0.42, a = 16, b = 46;
    g.fillRect(cx - a / 2, cy - b / 2, a, b); g.fillRect(cx - b / 2, cy - a / 2, b, a);
    g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(cx - 4, cy - 18, 8, 10);
    roofAC(g, rx + 22, ry + h - 44, 19, 14); roofVent(g, rx + w - 30, ry + 28);
  } else if (kind === 'police') {
    const cx = rx + w * 0.5, cy = ry + h * 0.4;
    g.fillStyle = 'rgba(10, 22, 56, 0.42)'; g.beginPath(); g.arc(cx, cy, 31, 0, TAU); g.fill();
    g.strokeStyle = '#ffe18a'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 27, 0, TAU); g.stroke();
    g.fillStyle = '#ffe18a'; g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 6 : 14; const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr; i ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.closePath(); g.fill();
    g.fillStyle = '#4a8cff'; g.fillRect(rx + 16, ry + h - 42, 8, 20); g.fillRect(rx + 26, ry + h - 42, 8, 20);
    roofAC(g, rx + w - 54, ry + h - 50, 20, 14);
  } else if (isContainer) {
    g.strokeStyle = 'rgba(20, 16, 40, 0.28)'; g.lineWidth = 1.3;
    for (let px = rx + 6; px < rx + w - 3; px += 7) { g.beginPath(); g.moveTo(px, ry + 3); g.lineTo(px, ry + h - 3); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(rx + 4, ry + 4, w - 8, 2);
  } else {
    // Low-rise roof clutter.
    const n = 1 + Math.floor(br() * 3);
    for (let i = 0; i < n; i++) {
      const ax = rx + 14 + br() * Math.max(10, w - 66), ay = ry + 16 + br() * Math.max(8, h - 68);
      roofAC(g, ax, ay, 14 + br() * 10, 10 + br() * 6);
    }
    if (w > 170) {
      const sx = rx + w * 0.52, sy = ry + h * 0.2, sw = Math.min(56, w * 0.27), sh = Math.min(26, h * 0.16);
      g.fillStyle = 'rgba(170, 230, 250, 0.42)'; roundRect(g, sx, sy, sw, sh, 3); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1.3; g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.38)'; g.beginPath(); g.moveTo(sx + 5, sy + sh * 0.66); g.lineTo(sx + sw - 8, sy + sh * 0.66); g.stroke();
    }
    roofVent(g, rx + w - 25, ry + h - 24);
    g.fillStyle = accent; g.globalAlpha = 0.55; g.fillRect(rx + 10, ry + 8, w - 20, 2.2); g.globalAlpha = 1;
  }
  g.restore();
}

function drawDistrictLabels(g) {
  g.save();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 10px ${SANS}`;
  for (const b of BLOCKS) {
    const label = b.zone.toUpperCase();
    g.fillStyle = 'rgba(46, 30, 58, 0.40)';
    const x = b.x + b.w / 2, y = b.y + b.h - 9;
    if ('letterSpacing' in g) g.letterSpacing = '2.5px';
    g.fillText(label, x, y);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
  }
  // Beach & road names.
  g.save();
  g.translate(4852, 880); g.rotate(Math.PI / 2);
  g.fillStyle = 'rgba(100, 64, 38, 0.42)'; g.font = `900 19px ${SANS}`;
  if ('letterSpacing' in g) g.letterSpacing = '8px';
  g.fillText('VICE BEACH', 0, 0);
  g.restore();
  g.restore();
}

function drawTileTexture(g, rng, tx, ty) {
  // A soft grain across everything gives the baked tiles some tooth.
  g.save();
  const x0 = tx * 1500, y0 = ty * 1250;
  for (let i = 0; i < 1500; i++) {
    const x = x0 + rng() * 1500, y = y0 + rng() * 1250;
    g.fillStyle = rng() > 0.5 ? 'rgba(255, 255, 255, 0.028)' : 'rgba(0, 0, 0, 0.04)';
    const s = 1 + rng() * 2.2;
    g.fillRect(x, y, s, s);
  }
  g.restore();
}

export { drawBuilding, drawPalm, drawDistrictLabels, drawTileTexture };
