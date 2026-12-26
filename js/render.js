// Canvas renderer: dusk-lit top-down Vice City, detailed cars, neon signs, palms, particles & minimap.

import {
  WORLD, ROAD_XS, ROAD_YS, ROAD_HALF, LANE, LANDMARKS, DISTRICTS, pointInWater, coastX, pedPosition, mulberry32,
} from './world.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function hexToRgb(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex, amt) {
  const [r, g, b] = hexToRgb(hex);
  const f = (c) => Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function hash(a, b) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

const CAR_SPECS = {
  player: { len: 104, wid: 48 },
  traffic: { len: 92, wid: 46 },
  van: { len: 108, wid: 52 },
  police: { len: 98, wid: 48 },
  gauntlet: { len: 112, wid: 56 },
  rival: { len: 108, wid: 50 },
  cartel: { len: 102, wid: 52 },
};

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.world = world;
    this.w = 0; this.h = 0; this.dpr = 1;
    this.buildWaterPath();
    this.buildStaticDetails();
    this.makeMapImage();
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.w > 900 ? 2 : 1.6);
    const w = window.innerWidth, h = window.innerHeight;
    if (this.w === w && this.h === h && this.dpr === dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
  }

  buildWaterPath() {
    const p = new Path2D();
    // East ocean + marina basin
    p.moveTo(4872, 0); p.lineTo(WORLD.w, 0); p.lineTo(WORLD.w, 4620);
    for (let y = 4620; y >= 1180; y -= 30) p.lineTo(coastX(y), y);
    p.lineTo(4872, 1180); p.closePath();
    // South bay
    p.moveTo(3260, 4620); p.lineTo(WORLD.w, 4620); p.lineTo(WORLD.w, WORLD.h); p.lineTo(3260, WORLD.h); p.closePath();
    this.waterPath = p;
  }

  buildStaticDetails() {
    const rng = mulberry32(77123);
    this.sandMarks = [];
    for (let i = 0; i < 420; i++) {
      const y = 1180 + rng() * 3420;
      const x = 5330 + rng() * 590;
      if (x > coastX(y) - 16) continue;
      this.sandMarks.push({ x, y, r: 0.8 + rng() * 1.8, a: 0.12 + rng() * 0.18 });
    }
    this.roadFlecks = [];
    for (let i = 0; i < 130; i++) {
      const vert = rng() < 0.5;
      const x = vert ? ROAD_XS[Math.floor(rng() * ROAD_XS.length)] + (rng() - 0.5) * 130 : rng() * 5300;
      const y = vert ? rng() * 4620 : ROAD_YS[Math.floor(rng() * ROAD_YS.length)] + (rng() - 0.5) * 130;
      if (pointInWater(x, y)) continue;
      this.roadFlecks.push({ x, y, rx: 8 + rng() * 28, ry: 3 + rng() * 8, hue: rng() < 0.5 ? '#ff5bbd' : '#58d9ff', a: 0.05 + rng() * 0.08 });
    }
    // building hashes
    for (const b of this.world.buildings) if (!b.w || !b.h) b.hidden = true;
    this.world.buildings = this.world.buildings.filter(b => !b.hidden);
    this.world.solids = this.world.solids.filter(s => !(s.building && (s.w <= 0 || s.h <= 0)));
  }

  makeMapImage() {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 500;
    const g = c.getContext('2d');
    const s = 0.1;
    g.fillStyle = '#151426'; g.fillRect(0, 0, 640, 500);
    // water
    g.fillStyle = '#0d3d61';
    const wp = new Path2D();
    wp.moveTo(4872 * s, 0); wp.lineTo(640, 0); wp.lineTo(640, 462); wp.lineTo(326, 462); wp.lineTo(326, 500); wp.lineTo(640, 500); wp.closePath();
    // rebuild east polygon properly
    const w2 = new Path2D();
    w2.moveTo(4872 * s, 0); w2.lineTo(640, 0); w2.lineTo(640, 500); w2.lineTo(326, 500); w2.lineTo(326, 462); w2.lineTo(640, 462);
    for (let y = 462; y >= 118; y -= 3) w2.lineTo(coastX(y / s) * s, y);
    w2.lineTo(4872 * s, 118); w2.closePath();
    g.fill(w2);
    // sand
    g.fillStyle = '#b78763';
    g.fillRect(5320 * s, 1160 * s, 62, 346);
    // roads
    g.strokeStyle = '#6e6987'; g.lineCap = 'butt';
    g.lineWidth = ROAD_HALF * 2 * s;
    for (const x of ROAD_XS) { g.beginPath(); g.moveTo(x * s, 0); g.lineTo(x * s, 462); g.stroke(); }
    for (const y of ROAD_YS) { g.beginPath(); g.moveTo(0, y * s); g.lineTo(500, y * s); g.stroke(); }
    g.beginPath(); g.moveTo(471, 36); g.lineTo(568, 36); g.stroke();
    // lane accents
    g.strokeStyle = 'rgba(255,220,150,.45)'; g.lineWidth = 0.8; g.setLineDash([2.5, 2.2]);
    for (const x of ROAD_XS) { g.beginPath(); g.moveTo(x * s, 8); g.lineTo(x * s, 458); g.stroke(); }
    for (const y of ROAD_YS) { g.beginPath(); g.moveTo(0, y * s); g.lineTo(500, y * s); g.stroke(); }
    g.setLineDash([]);
    // buildings
    for (const b of this.world.buildings) {
      if (!b.w || !b.h) continue;
      g.fillStyle = b.signColor ? '#4a3b60' : '#2f2a48';
      g.fillRect(b.x * s, b.y * s, b.w * s, b.h * s);
    }
    // district glows / landmarks
    const marks = [
      [LANDMARKS.start.x, 850, '#ff4fb0'], [LANDMARKS.marina.x, 360, '#5de4ff'], [LANDMARKS.neonRoom.x, 2510, '#ff4fb0'],
      [LANDMARKS.bank.x, 1730, '#ffd23f'], [LANDMARKS.lockup.x, 800, '#5dff9f'], [LANDMARKS.stash.x + 90, 3420, '#ffb23f'],
    ];
    for (const [x, y, col] of marks) {
      g.fillStyle = col; g.globalAlpha = 0.22; g.beginPath(); g.arc(x * s, y * s, 7, 0, TAU); g.fill();
      g.globalAlpha = 1; g.beginPath(); g.arc(x * s, y * s, 2.2, 0, TAU); g.fill();
    }
    // palms dots on beach
    g.fillStyle = 'rgba(56,150,104,.75)';
    for (const p of this.world.palms) if (p.x > 5300) { g.fillRect(p.x * s - 0.6, p.y * s - 0.6, 1.2, 1.2); }
    this.mapCanvas = c;
  }

  // =====================================================================
  //  MAIN RENDER
  // =====================================================================
  render(game, time) {
    const ctx = this.ctx;
    this.resize();
    const { w, h, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0d0b1c'; ctx.fillRect(0, 0, w, h);

    const cam = game.camera;
    const zoom = cam.zoom;
    const shakeX = (cam.shake || 0) * (Math.sin(time * 97) * 0.6 + Math.sin(time * 53) * 0.4);
    const shakeY = (cam.shake || 0) * (Math.cos(time * 83) * 0.6 + Math.sin(time * 61) * 0.4);
    const view = {
      x1: cam.x - w / 2 / zoom - 140, x2: cam.x + w / 2 / zoom + 140,
      y1: cam.y - h / 2 / zoom - 160, y2: cam.y + h / 2 / zoom + 160,
    };
    this.view = view;

    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cam.x + shakeX, -cam.y + shakeY);

    this.drawSea(ctx, time, view);
    this.drawBeach(ctx, time, view);
    this.drawRoadBase(ctx, view);
    this.drawBlocksAndLots(ctx, time, view);
    this.drawRoadMarkings(ctx, view);
    this.drawSkids(ctx, game);
    this.drawPalmShadows(ctx, view);
    this.drawBuildings(ctx, time, view);
    this.drawMarkers(ctx, game, time);
    this.drawPeds(ctx, game, time, view);
    this.drawPickups(ctx, game, time);
    this.drawEntities(ctx, game, time);
    this.drawPalmCanopies(ctx, time, view);
    this.drawBullets(ctx, game);
    this.drawParticles(ctx, game);
    this.drawFloaters(ctx, game);
    this.drawVignette(ctx, w, h, zoom);
    ctx.restore();
  }

  drawVignette(ctx, w, h, zoom) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.46, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(5,2,18,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    void zoom;
  }

  // ---------- water, beach, ground ----------
  drawSea(ctx, time, view) {
    if (view.x2 < 4800 || (view.x1 > 5680 && view.y2 < 260)) return;
    const g = ctx.createLinearGradient(5000, 0, 6400, 5000);
    g.addColorStop(0, '#0a4667'); g.addColorStop(0.45, '#0c4d78'); g.addColorStop(1, '#122c58');
    ctx.fillStyle = g;
    ctx.fill(this.waterPath);
    ctx.save();
    ctx.clip(this.waterPath);
    // sun-glitter bands
    const gl = ctx.createLinearGradient(5300, 0, 6400, 500);
    gl.addColorStop(0, 'rgba(255,160,120,0.0)'); gl.addColorStop(0.55, 'rgba(255,172,120,0.20)'); gl.addColorStop(1, 'rgba(255,210,160,0.04)');
    ctx.fillStyle = gl; ctx.fillRect(5200, 0, 1200, 5000);
    // moving wave lines
    ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    const startY = Math.max(0, Math.floor(view.y1 / 44) * 44);
    const endY = Math.min(WORLD.h, view.y2);
    ctx.strokeStyle = 'rgba(190,236,255,0.14)';
    ctx.beginPath();
    for (let y = startY; y < endY; y += 44) {
      const off = Math.sin(time * 0.9 + y * 0.025) * 22;
      const len = 46 + Math.sin(y * 0.07 + time * 0.5) * 18;
      const stepX = 110;
      const sx = Math.max(4880, Math.floor(view.x1 / stepX) * stepX);
      for (let x = sx; x < view.x2; x += stepX) {
        const px = x + ((y / 44) % 2) * 55 + off;
        ctx.moveTo(px, y); ctx.quadraticCurveTo(px + len * 0.5, y - 7, px + len, y);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,210,170,0.16)';
    ctx.beginPath();
    for (let y = startY + 20; y < endY; y += 132) {
      const off = Math.cos(time * 0.7 + y * 0.02) * 28;
      for (let x = 5150; x < 6250; x += 70) {
        if (x + off < 5400 + (y % 90)) continue;
        ctx.moveTo(x + off, y + Math.sin(time * 1.2 + x) * 6);
        ctx.lineTo(x + off + 20 + Math.sin(x) * 12, y + Math.cos(time * 1.2 + x) * 6);
      }
    }
    ctx.stroke();
    ctx.restore();

    // foam along ocean / bay coastline
    ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(235,250,255,0.55)';
    ctx.beginPath();
    for (let y = Math.max(1190, Math.floor(view.y1 / 22) * 22); y < Math.min(4610, view.y2); y += 22) {
      const fx = coastX(y) + 5 + Math.sin(y * 0.05 + time * 1.5) * 9;
      if (y === Math.max(1190, Math.floor(view.y1 / 22) * 22)) ctx.moveTo(fx, y); else ctx.lineTo(fx, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(235,250,255,0.28)'; ctx.lineWidth = 9;
    ctx.beginPath();
    for (let y = Math.max(1190, Math.floor(view.y1 / 22) * 22); y < Math.min(4610, view.y2); y += 22) {
      const fx = coastX(y) - 8 + Math.sin(y * 0.05 + time * 1.5 + 1) * 12;
      if (y === Math.max(1190, Math.floor(view.y1 / 22) * 22)) ctx.moveTo(fx, y); else ctx.lineTo(fx, y);
    }
    ctx.stroke();
    if (view.y2 > 4610 && view.x2 > 3200) {
      ctx.strokeStyle = 'rgba(235,250,255,0.45)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(3260, 4626); ctx.lineTo(Math.min(view.x2, 6400), 4626); ctx.stroke();
    }
    // boats (bobbing)
    for (const b of this.world.boats) {
      if (b.x < view.x1 - 200 || b.x > view.x2 + 200 || b.y < view.y1 - 200 || b.y > view.y2 + 200) continue;
      this.drawBoat(ctx, b, time);
    }
    // marina docks
    this.drawDocks(ctx, view, time);
  }

  drawBoat(ctx, b, time) {
    const bob = Math.sin(time * 1.4 + b.x * 0.01) * 3;
    ctx.save();
    ctx.translate(b.x, b.y + bob); ctx.rotate(b.angle);
    ctx.fillStyle = 'rgba(0,10,20,0.25)'; rr(ctx, -b.len / 2 + 8, -b.wid / 2 + 10, b.len, b.wid, b.wid / 2); ctx.fill();
    ctx.fillStyle = b.color;
    ctx.beginPath(); ctx.moveTo(b.len / 2 + 16, 0); ctx.quadraticCurveTo(b.len / 2 - 10, -b.wid / 2, -b.len / 2 + 16, -b.wid / 2);
    ctx.lineTo(-b.len / 2, 0); ctx.lineTo(-b.len / 2 + 16, b.wid / 2); ctx.quadraticCurveTo(b.len / 2 - 10, b.wid / 2, b.len / 2 + 16, 0); ctx.fill();
    ctx.fillStyle = b.trim; ctx.fillRect(-b.len * 0.38, -b.wid * 0.32, b.len * 0.72, 3); ctx.fillRect(-b.len * 0.38, b.wid * 0.32, b.len * 0.72, 3);
    ctx.fillStyle = '#f4f1e9'; rr(ctx, -b.len * 0.22, -b.wid * 0.28, b.len * 0.32, b.wid * 0.56, 7); ctx.fill();
    ctx.fillStyle = '#22314d'; rr(ctx, -b.len * 0.15, -b.wid * 0.2, b.len * 0.18, b.wid * 0.4, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-b.len / 2 - 30, -b.wid / 2 - 2); ctx.lineTo(b.len / 2 - 2, -b.wid / 2 - 2); ctx.stroke();
    ctx.restore();
  }

  drawDocks(ctx, view, time) {
    // Wooden piers around the marina (drawn above water, below pier road).
    ctx.fillStyle = '#6a4a3a';
    const docks = [
      { x: 4970, y: 610, w: 420, h: 28 }, { x: 5200, y: 610, w: 28, h: 190 }, { x: 5370, y: 610, w: 28, h: 150 },
      { x: 4790, y: 880, w: 360, h: 24 }, { x: 4930, y: 785, w: 24, h: 120 },
    ];
    for (const d of docks) {
      if (d.x + d.w < view.x1 || d.x > view.x2 || d.y + d.h < view.y1 || d.y > view.y2) continue;
      ctx.fillStyle = 'rgba(0,10,20,0.32)'; ctx.fillRect(d.x + 7, d.y + 8, d.w, d.h);
      ctx.fillStyle = '#775341'; ctx.fillRect(d.x, d.y, d.w, d.h);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      if (d.w > d.h) { for (let x = d.x + 8; x < d.x + d.w; x += 26) ctx.fillRect(x, d.y, 3, d.h); }
      else { for (let y = d.y + 8; y < d.y + d.h; y += 26) ctx.fillRect(d.x, y, d.w, 3); }
      ctx.fillStyle = 'rgba(255,220,150,0.14)'; ctx.fillRect(d.x, d.y, d.w, 3);
      void time;
    }
  }

  drawBeach(ctx, time, view) {
    if (view.x2 < 5280 || view.y2 < 1150) return;
    const y1 = Math.max(1150, view.y1), y2 = Math.min(4620, view.y2);
    if (y2 <= y1) return;
    ctx.beginPath();
    ctx.moveTo(5280, y1);
    for (let y = y1; y <= y2; y += 30) ctx.lineTo(coastX(y), y);
    ctx.lineTo(coastX(y2), y2); ctx.lineTo(5330, y2); ctx.lineTo(5330, y1); ctx.closePath();
    const g = ctx.createLinearGradient(5330, 0, 5960, 0);
    g.addColorStop(0, '#e3b07e'); g.addColorStop(0.55, '#d59c70'); g.addColorStop(0.86, '#c78a63'); g.addColorStop(1, '#a8735c');
    ctx.fillStyle = g; ctx.fill();
    // wet-sand strip
    ctx.strokeStyle = 'rgba(90,62,72,0.30)'; ctx.lineWidth = 26;
    ctx.beginPath();
    for (let y = Math.floor(y1 / 30) * 30; y <= y2; y += 30) {
      const x = coastX(y) - 12 + Math.sin(time * 0.7 + y * 0.02) * 6;
      if (y <= y1 + 30) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // sun-bleached ripples
    ctx.strokeStyle = 'rgba(255,236,200,0.10)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let y = Math.max(1200, Math.floor(view.y1 / 180) * 180); y < view.y2; y += 180) {
      const off = Math.sin(y * 0.02) * 60;
      ctx.moveTo(5420 + off, y); ctx.quadraticCurveTo(5590, y - 28, 5760 + off * 0.4, y + 4);
    }
    ctx.stroke();
    ctx.fillStyle = '#8e654f';
    for (const m of this.sandMarks) {
      if (m.x < view.x1 || m.x > view.x2 || m.y < view.y1 || m.y > view.y2) continue;
      ctx.globalAlpha = m.a; ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // beach props
    const colors = ['#ff4f8b', '#3fd6e8', '#ffd23f', '#ff8a3d', '#a06bff', '#5dff9f'];
    for (const p of this.world.beachProps) {
      if (p.x < view.x1 - 80 || p.x > view.x2 + 80 || p.y < view.y1 - 80 || p.y > view.y2 + 80) continue;
      if (p.type === 'lifeguard') this.drawLifeguard(ctx, p, time);
      else this.drawUmbrella(ctx, p, time);
    }
    void colors;
  }

  drawUmbrella(ctx, p, time) {
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.fillStyle = 'rgba(40,20,30,0.25)'; ctx.beginPath(); ctx.ellipse(7, 9, 30, 22, 0.3, 0, TAU); ctx.fill();
    // towel
    ctx.save(); ctx.rotate(p.seed);
    ctx.fillStyle = p.seed > 5 ? '#f7f1e6' : '#ff7a9c'; ctx.fillRect(-32, -17, 46, 21);
    ctx.fillStyle = p.seed > 5 ? '#ffbf47' : '#40c9d8'; ctx.fillRect(-32, -8, 46, 5); ctx.restore();
    // canopy
    ctx.rotate(p.seed * 0.7 + Math.sin(time + p.seed) * 0.02);
    const seg = 8;
    for (let i = 0; i < seg; i++) {
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.arc(0, 0, 33, (i / seg) * TAU, ((i + 1) / seg) * TAU); ctx.closePath();
      ctx.fillStyle = i % 2 ? p.color : '#fff4e6'; ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.arc(-9, -10, 12, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3a2b30'; ctx.beginPath(); ctx.arc(0, 0, 3, 0, TAU); ctx.fill();
    ctx.restore();
  }

  drawLifeguard(ctx, p, time) {
    ctx.save(); ctx.translate(p.x, p.y);
    ctx.fillStyle = 'rgba(30,15,25,0.3)'; ctx.fillRect(-22, -14, 60, 46);
    ctx.fillStyle = p.color; ctx.fillRect(-28, -22, 52, 40);
    ctx.fillStyle = '#fff3df'; ctx.fillRect(-28, -22, 52, 9);
    ctx.fillStyle = '#f6ead8'; ctx.beginPath(); ctx.moveTo(-35, -22); ctx.lineTo(31, -22); ctx.lineTo(22, -37); ctx.lineTo(-26, -37); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ff4f8b'; ctx.fillRect(-26, -37, 48, 6);
    ctx.fillStyle = '#26334c'; ctx.fillRect(-12, -8, 20, 12);
    ctx.fillStyle = '#c23a3a'; ctx.fillRect(-36, 18, 68, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.ellipse(0, 6, 42 + Math.sin(time * 1.3 + p.seed) * 5, 9, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  drawRoadBase(ctx, view) {
    // Subtle asphalt sheen + puddles with neon reflections on the visible road corridors.
    ctx.fillStyle = 'rgba(8,7,18,0.22)';
    for (const rx of ROAD_XS) {
      if (rx + ROAD_HALF < view.x1 || rx - ROAD_HALF > view.x2) continue;
      ctx.fillRect(rx - ROAD_HALF, Math.max(view.y1, 0), ROAD_HALF * 2, Math.min(view.y2, WORLD.h) - Math.max(view.y1, 0));
    }
    for (const ry of ROAD_YS) {
      if (ry + ROAD_HALF < view.y1 || ry - ROAD_HALF > view.y2) continue;
      ctx.fillRect(Math.max(view.x1, 0), ry - ROAD_HALF, Math.min(view.x2, 5300) - Math.max(view.x1, 0), ROAD_HALF * 2);
    }
    for (const f of this.roadFlecks) {
      if (f.x < view.x1 - 40 || f.x > view.x2 + 40 || f.y < view.y1 - 40 || f.y > view.y2 + 40) continue;
      ctx.fillStyle = f.hue; ctx.globalAlpha = f.a;
      ctx.beginPath(); ctx.ellipse(f.x, f.y, f.rx, f.ry, 0, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawBlocksAndLots(ctx, time, view) {
    // Sidewalk slabs
    for (const b of this.world.blocks) {
      if (b.x2 < view.x1 || b.x1 > view.x2 || b.y2 < view.y1 || b.y1 > view.y2) continue;
      const x = b.x1 - 8, y = b.y1 - 8, w = b.x2 - b.x1 + 16, h = b.y2 - b.y1 + 16;
      ctx.fillStyle = 'rgba(4,4,14,0.35)'; rr(ctx, x + 6, y + 8, w, h, 12); ctx.fill();
      ctx.fillStyle = b.type === 'beachfront' ? '#b08362' : b.type === 'downtown' || b.type === 'bank' ? '#3d3b50' : '#3a3648';
      rr(ctx, x, y, w, h, 11); ctx.fill();
      // inner lot
      const inset = 21;
      ctx.fillStyle = b.type === 'beachfront' ? '#c79a70' : b.type === 'motel' ? '#393248' : b.type === 'bank' ? '#2e2e42' : '#242232';
      rr(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, 5); ctx.fill();
      // paving grid lines
      ctx.strokeStyle = 'rgba(255,255,255,0.035)'; ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let gx = x + 26; gx < x + w - 12; gx += 38) { ctx.moveTo(gx, y + 6); ctx.lineTo(gx, y + inset); ctx.moveTo(gx, y + h - inset); ctx.lineTo(gx, y + h - 6); }
      for (let gy = y + 26; gy < y + h - 12; gy += 38) { ctx.moveTo(x + 6, gy); ctx.lineTo(x + inset, gy); ctx.moveTo(x + w - inset, gy); ctx.lineTo(x + w - 6, gy); }
      ctx.stroke();
      if (b.type === 'beachfront') {
        // wooden boardwalk hatch on the beach side
        ctx.strokeStyle = 'rgba(70,42,32,0.28)'; ctx.lineWidth = 2; ctx.beginPath();
        for (let gy = b.y1; gy < b.y2; gy += 14) { ctx.moveTo(5396, gy); ctx.lineTo(5432, gy); }
        ctx.stroke();
      }
    }
    // Pools, plazas, parking lots and patios
    for (const l of this.world.lots) {
      if (l.x + l.w < view.x1 || l.x > view.x2 || l.y + l.h < view.y1 || l.y > view.y2) continue;
      if (l.type === 'plaza') {
        ctx.fillStyle = '#514354'; rr(ctx, l.x, l.y, l.w, l.h, 8); ctx.fill();
        ctx.strokeStyle = 'rgba(255,210,150,0.22)'; ctx.lineWidth = 2;
        ctx.strokeRect(l.x + 24, l.y + 24, l.w - 48, l.h - 48);
        ctx.strokeStyle = 'rgba(255,210,150,0.12)';
        for (let gx = l.x + 70; gx < l.x + l.w - 30; gx += 60) { ctx.beginPath(); ctx.moveTo(gx, l.y + 26); ctx.lineTo(gx, l.y + l.h - 26); ctx.stroke(); }
        // fountain
        ctx.fillStyle = '#3b334a'; ctx.beginPath(); ctx.arc(l.x + l.w / 2, l.y + l.h - 42, 24, 0, TAU); ctx.fill();
        ctx.fillStyle = '#3acbe0'; ctx.beginPath(); ctx.arc(l.x + l.w / 2, l.y + l.h - 42, 16, 0, TAU); ctx.fill();
      } else if (l.type === 'asphalt') {
        ctx.fillStyle = '#2a2a3a'; rr(ctx, l.x, l.y, l.w, l.h, 6); ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,130,0.38)'; ctx.lineWidth = 2.4;
        for (let gy = l.y + 22; gy < l.y + l.h - 12; gy += 48) {
          ctx.beginPath(); ctx.moveTo(l.x + 10, gy); ctx.lineTo(l.x + 34, gy); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(l.x + l.w - 34, gy); ctx.lineTo(l.x + l.w - 10, gy); ctx.stroke();
        }
      } else if (l.type === 'patio') {
        ctx.fillStyle = '#a5785f'; rr(ctx, l.x, l.y, l.w, l.h, 8); ctx.fill();
        for (let k = 0; k < 4; k++) {
          ctx.fillStyle = ['#ff6b9d', '#4dd6e8', '#ffd23f', '#a06bff'][k % 4];
          ctx.beginPath(); ctx.arc(l.x + 24 + (k % 2) * 44, l.y + 24 + Math.floor(k / 2) * 38, 10, 0, TAU); ctx.fill();
        }
      }
    }
    for (const p of this.world.pools) {
      if (p.onRoof) continue;
      if (p.x + p.w < view.x1 || p.x > view.x2 || p.y + p.h < view.y1 || p.y > view.y2) continue;
      if (p.type === 'boardwalk') {
        ctx.fillStyle = '#5c4337'; rr(ctx, p.x, p.y, p.w, p.h, 6); ctx.fill();
        ctx.strokeStyle = 'rgba(30,18,18,0.35)'; ctx.lineWidth = 2; ctx.beginPath();
        for (let gy = p.y + 8; gy < p.y + p.h; gy += 13) { ctx.moveTo(p.x + 4, gy); ctx.lineTo(p.x + p.w - 4, gy); }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,205,150,0.16)';
        ctx.beginPath();
        for (let gy = p.y + 13; gy < p.y + p.h; gy += 39) { ctx.moveTo(p.x + 6, gy); ctx.lineTo(p.x + p.w - 6, gy); }
        ctx.stroke();
        continue;
      }
      const grad = ctx.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h);
      grad.addColorStop(0, '#66eff5'); grad.addColorStop(1, '#1b9bd0');
      ctx.fillStyle = '#e9dfd2'; rr(ctx, p.x - 7, p.y - 7, p.w + 14, p.h + 14, (p.round || 18) + 5); ctx.fill();
      ctx.fillStyle = grad; rr(ctx, p.x, p.y, p.w, p.h, p.round || 18); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const wy = p.y + 14 + ((k * 31 + Math.sin(time * 1.5 + k) * 8) % Math.max(20, p.h - 28));
        ctx.moveTo(p.x + 12, wy); ctx.quadraticCurveTo(p.x + p.w * 0.45, wy - 7, p.x + p.w - 12, wy);
      }
      ctx.stroke();
    }
  }

  drawRoadMarkings(ctx, view) {
    ctx.lineCap = 'butt';
    // center lines between blocks
    for (const rx of ROAD_XS) {
      if (rx < view.x1 - 20 || rx > view.x2 + 20) continue;
      for (let j = 0; j < ROAD_YS.length - 1; j++) {
        const a = ROAD_YS[j] + ROAD_HALF + 28, b = ROAD_YS[j + 1] - ROAD_HALF - 28;
        if (b < view.y1 || a > view.y2) continue;
        ctx.strokeStyle = 'rgba(255,205,115,0.48)'; ctx.lineWidth = 3.4; ctx.setLineDash([24, 22]);
        ctx.beginPath(); ctx.moveTo(rx, a); ctx.lineTo(rx, b); ctx.stroke();
      }
    }
    for (const ry of ROAD_YS) {
      if (ry < view.y1 - 20 || ry > view.y2 + 20) continue;
      const xEnd = ry === ROAD_YS[0] ? 5680 : 5310;
      for (let i = 0; i < ROAD_XS.length - 1; i++) {
        const a = ROAD_XS[i] + ROAD_HALF + 28, b = ROAD_XS[i + 1] - ROAD_HALF - 28;
        if (b < view.x1 || a > view.x2) continue;
        ctx.strokeStyle = 'rgba(255,205,115,0.48)'; ctx.lineWidth = 3.4; ctx.setLineDash([24, 22]);
        ctx.beginPath(); ctx.moveTo(a, ry); ctx.lineTo(b, ry); ctx.stroke();
      }
      if (ry === ROAD_YS[0]) {
        const a = ROAD_XS[5] + ROAD_HALF + 32, b = 5640;
        if (view.x2 > a) {
          ctx.strokeStyle = 'rgba(255,205,115,0.48)'; ctx.lineWidth = 3.4; ctx.setLineDash([24, 22]);
          ctx.beginPath(); ctx.moveTo(a, ry); ctx.lineTo(b, ry); ctx.stroke();
        }
      }
    }
    ctx.setLineDash([]);
    // crosswalks + stop bars around intersections
    for (const rx of ROAD_XS) {
      for (const ry of ROAD_YS) {
        if (rx < view.x1 - 150 || rx > view.x2 + 150 || ry < view.y1 - 150 || ry > view.y2 + 150) continue;
        ctx.fillStyle = 'rgba(238,230,220,0.34)';
        // north & south crosswalk bars (crossing the vertical road)
        for (let k = -ROAD_HALF + 18; k < ROAD_HALF - 12; k += 20) {
          ctx.fillRect(rx + k, ry - ROAD_HALF + 10, 10, 28);
          ctx.fillRect(rx + k, ry + ROAD_HALF - 38, 10, 28);
        }
        // east & west crosswalk bars (crossing the horizontal road)
        for (let k = -ROAD_HALF + 18; k < ROAD_HALF - 12; k += 20) {
          ctx.fillRect(rx - ROAD_HALF + 10, ry + k, 28, 10);
          ctx.fillRect(rx + ROAD_HALF - 38, ry + k, 28, 10);
        }
        // corner curb reflectors
        ctx.fillStyle = 'rgba(255,210,130,0.5)';
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          ctx.fillRect(rx + sx * (ROAD_HALF - 12) - 3, ry + sy * (ROAD_HALF - 12) - 3, 6, 6);
        }
      }
    }
    // Pier lane edges
    if (view.y2 > 250 && view.x2 > 4700) {
      ctx.fillStyle = 'rgba(235,225,215,0.30)';
      ctx.fillRect(4788, 292, 880, 5); ctx.fillRect(4788, 424, 880, 5);
      ctx.fillStyle = 'rgba(255,90,90,0.35)';
      for (let x = 4820; x < 5660; x += 80) ctx.fillRect(x, 272, 40, 4);
    }
    // Palm-lined median accent on east spur
    if (view.y2 > 250 && view.x2 > 4800) {
      ctx.fillStyle = 'rgba(15,30,45,0.55)'; rr(ctx, 4788, 446, 880, 10, 4); ctx.fill();
    }
  }

  drawSkids(ctx, game) {
    if (!game.skids || !game.skids.length) return;
    ctx.lineCap = 'round';
    for (const s of game.skids) {
      if (s.x < this.view.x1 || s.x > this.view.x2 || s.y < this.view.y1 || s.y > this.view.y2) continue;
      ctx.globalAlpha = clamp(s.life / 3.4, 0, 1) * 0.42;
      ctx.strokeStyle = '#07060d'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- palms ----------
  drawPalmShadows(ctx, view) {
    ctx.fillStyle = 'rgba(6,3,18,0.27)';
    for (const p of this.world.palms) {
      if (p.x < view.x1 - 80 || p.x > view.x2 + 80 || p.y < view.y1 - 80 || p.y > view.y2 + 80) continue;
      const r = 40 * p.size;
      ctx.beginPath(); ctx.ellipse(p.x + 28 * p.size, p.y + 34 * p.size, r, r * 0.72, 0.5, 0, TAU); ctx.fill();
    }
  }

  drawPalmCanopies(ctx, time, view) {
    for (const p of this.world.palms) {
      if (p.x < view.x1 - 80 || p.x > view.x2 + 80 || p.y < view.y1 - 80 || p.y > view.y2 + 80) continue;
      const s = p.size, sway = Math.sin(time * 1.1 + p.seed) * 0.055;
      ctx.save(); ctx.translate(p.x, p.y);
      // short trunk hint
      ctx.fillStyle = '#5e4134'; ctx.beginPath(); ctx.arc(0, 0, 5.5 * s, 0, TAU); ctx.fill();
      const fronds = 9;
      for (let i = 0; i < fronds; i++) {
        const a = (i / fronds) * TAU + p.seed * 0.7 + sway;
        const len = (33 + (i % 3) * 8) * s;
        const bend = Math.sin(i * 2.3 + p.seed) * 0.5;
        const ex = Math.cos(a + bend * 0.35) * len, ey = Math.sin(a + bend * 0.35) * len;
        const cx = Math.cos(a) * len * 0.55 - Math.sin(a) * bend * 22;
        const cy = Math.sin(a) * len * 0.55 + Math.cos(a) * bend * 22;
        ctx.strokeStyle = i % 2 ? '#1d6b4f' : '#23805a';
        ctx.lineWidth = 8.5 * s; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.stroke();
        ctx.strokeStyle = i % 2 ? '#3ba36b' : '#4cb877';
        ctx.lineWidth = 3.2 * s;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(cx, cy, ex, ey); ctx.stroke();
      }
      ctx.fillStyle = '#6d8f4c'; ctx.beginPath(); ctx.arc(0, 0, 5 * s, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  // ---------- buildings ----------
  drawBuildings(ctx, time, view) {
    const list = this.world.buildings;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const d = b.depth || 18;
      if (!b.w || !b.h) continue;
      if (b.x + b.w + d + 40 < view.x1 || b.x - 40 > view.x2 || b.y + b.h + d + 50 < view.y1 || b.y - 40 > view.y2) continue;
      this.drawBuilding(ctx, b, time);
    }
  }

  drawRoofDetail(ctx, b, rng) {
    const { x, y, w, h } = b;
    const type = b.roofType;
    if (type === 'helipad') {
      const cx = x + w * 0.5, cy = y + h * 0.44, r = Math.min(w, h) * 0.27;
      ctx.fillStyle = '#242b3f'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = b.trim; ctx.lineWidth = 4; ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.arc(cx, cy, r - 6, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.strokeStyle = '#f3f0e3'; ctx.lineWidth = Math.max(4, r * 0.14); ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(cx - r * 0.34, cy - r * 0.42); ctx.lineTo(cx - r * 0.34, cy + r * 0.42); ctx.moveTo(cx + r * 0.34, cy - r * 0.42); ctx.lineTo(cx + r * 0.34, cy + r * 0.42); ctx.moveTo(cx - r * 0.34, cy); ctx.lineTo(cx + r * 0.34, cy); ctx.stroke();
    } else if (type === 'pool' && !b.id) {
      const pw = Math.min(w * 0.4, 150), ph = Math.min(h * 0.28, 96);
      const px = x + w * 0.5 - pw / 2, py = y + h * 0.36;
      ctx.fillStyle = '#e9dfd0'; rr(ctx, px - 7, py - 7, pw + 14, ph + 14, 12); ctx.fill();
      const g = ctx.createLinearGradient(px, py, px + pw, py + ph); g.addColorStop(0, '#65e8f4'); g.addColorStop(1, '#1e9ed4');
      ctx.fillStyle = g; rr(ctx, px, py, pw, ph, 9); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px + 12, py + ph * 0.45); ctx.quadraticCurveTo(px + pw * 0.5, py + ph * 0.3, px + pw - 12, py + ph * 0.5); ctx.stroke();
    } else if (type === 'garden') {
      for (let i = 0; i < 6; i++) {
        const gx = x + w * (0.16 + 0.68 * rng()), gy = y + h * (0.2 + 0.5 * rng());
        const r = 14 + rng() * 16;
        ctx.fillStyle = i % 2 ? '#245b46' : '#2d7452'; ctx.beginPath(); ctx.arc(gx, gy, r, 0, TAU); ctx.fill();
        ctx.fillStyle = rng() < 0.35 ? '#ff6aa8' : '#5fa86e'; ctx.beginPath(); ctx.arc(gx - r * 0.25, gy - r * 0.25, r * 0.42, 0, TAU); ctx.fill();
      }
    } else if (type === 'club') {
      // roof skylights, neon strips, AC
      ctx.fillStyle = '#211b3f';
      for (let i = 0; i < 5; i++) {
        const sx = x + 36 + i * ((w - 72) / 5), sy = y + 34;
        ctx.fillStyle = i % 2 ? 'rgba(255,63,180,0.28)' : 'rgba(63,245,255,0.22)';
        rr(ctx, sx, sy, (w - 72) / 5 - 10, 56, 6); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.strokeRect(sx, sy, (w - 72) / 5 - 10, 56);
      }
      ctx.strokeStyle = 'rgba(255,63,180,0.5)'; ctx.lineWidth = 3; ctx.beginPath();
      ctx.moveTo(x + 24, y + h - 20); ctx.lineTo(x + w - 24, y + h - 20); ctx.stroke();
      ctx.fillStyle = '#2c2748'; rr(ctx, x + w * 0.3, y + 110, 86, 52, 6); ctx.fill();
      ctx.fillStyle = 'rgba(63,245,255,0.6)'; ctx.beginPath(); ctx.arc(x + w * 0.3 + 20, y + 136, 13, 0, TAU); ctx.fill();
    } else if (type === 'industrial') {
      ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 3; ctx.beginPath();
      for (let gy = y + 18; gy < y + h - 16; gy += 18) { ctx.moveTo(x + 14, gy); ctx.lineTo(x + w - 14, gy); }
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        const vx = x + 34 + rng() * (w - 68), vy = y + 34 + rng() * (h * 0.5);
        ctx.fillStyle = '#394058'; rr(ctx, vx, vy, 38 + rng() * 26, 24 + rng() * 14, 5); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.arc(vx + 12, vy + 11, 7, 0, TAU); ctx.fill();
      }
    } else if (type === 'tower') {
      ctx.strokeStyle = 'rgba(120,220,255,0.13)'; ctx.lineWidth = 1.6; ctx.beginPath();
      for (let gx = x + 30; gx < x + w - 10; gx += 34) { ctx.moveTo(gx, y + 8); ctx.lineTo(gx, y + h - 8); }
      for (let gy = y + 28; gy < y + h - 8; gy += 34) { ctx.moveTo(x + 8, gy); ctx.lineTo(x + w - 8, gy); }
      ctx.stroke();
      // glowing core
      const cx = x + w * 0.5, cy = y + h * 0.45;
      const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 80);
      g.addColorStop(0, rgba(b.trim, 0.3)); g.addColorStop(1, rgba(b.trim, 0));
      ctx.fillStyle = g; ctx.fillRect(cx - 90, cy - 90, 180, 180);
      ctx.fillStyle = '#1d2740'; rr(ctx, cx - 34, cy - 34, 68, 68, 8); ctx.fill();
      ctx.strokeStyle = b.trim; ctx.lineWidth = 2.5; ctx.strokeRect(cx - 26, cy - 26, 52, 52);
      ctx.fillStyle = rgba(b.trim, 0.8); ctx.beginPath(); ctx.arc(cx, cy, 7, 0, TAU); ctx.fill();
      // antenna
      ctx.strokeStyle = '#d9e9ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + w - 32, y + 32); ctx.lineTo(x + w - 32, y - 16); ctx.stroke();
      ctx.fillStyle = '#ff5f7a'; ctx.beginPath(); ctx.arc(x + w - 32, y - 18, 4 + Math.sin(performance.now() * 0.004) * 1.5, 0, TAU); ctx.fill();
    } else if (type === 'bank') {
      ctx.strokeStyle = 'rgba(255,215,120,0.22)'; ctx.lineWidth = 2; ctx.beginPath();
      for (let gx = x + 34; gx < x + w - 10; gx += 44) { ctx.moveTo(gx, y + 10); ctx.lineTo(gx, y + h - 10); }
      for (let gy = y + 32; gy < y + h - 10; gy += 38) { ctx.moveTo(x + 10, gy); ctx.lineTo(x + w - 10, gy); }
      ctx.stroke();
      // central skylight
      const cx = x + w * 0.5, cy = y + h * 0.44;
      ctx.fillStyle = 'rgba(70,200,240,0.28)'; rr(ctx, cx - 78, cy - 58, 156, 116, 14); ctx.fill();
      ctx.strokeStyle = '#ffd78a'; ctx.lineWidth = 4; rr(ctx, cx - 78, cy - 58, 156, 116, 14); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,215,120,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy - 58); ctx.lineTo(cx, cy + 58); ctx.moveTo(cx - 78, cy); ctx.lineTo(cx + 78, cy); ctx.stroke();
      // gold corner caps
      ctx.fillStyle = '#e8bd63';
      for (const [sx, sy] of [[x + 14, y + 14], [x + w - 26, y + 14], [x + 14, y + h - 36], [x + w - 26, y + h - 36]]) ctx.fillRect(sx, sy, 12, 12);
    }
    // Generic AC units & vents
    if (['flat', 'hotel', 'deco', 'tower', 'cuban', 'bank', 'motel'].includes(type) || !type) {
      const n = 2 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) {
        const aw = 26 + rng() * 26, ah = 20 + rng() * 22;
        const ax = x + 18 + rng() * Math.max(10, w - aw - 36);
        const ay = y + h - 62 - rng() * Math.max(10, h * 0.36);
        if (b.sign && ay > y + h - 50) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; rr(ctx, ax + 3, ay + 4, aw, ah, 4); ctx.fill();
        ctx.fillStyle = '#434b63'; rr(ctx, ax, ay, aw, ah, 4); ctx.fill();
        ctx.fillStyle = 'rgba(200,225,255,0.15)'; ctx.beginPath(); ctx.arc(ax + aw * 0.4, ay + ah * 0.45, Math.min(aw, ah) * 0.26, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(ax + aw * 0.4, ay + ah * 0.45, Math.min(aw, ah) * 0.2, 0, TAU); ctx.stroke();
      }
    }
  }

  drawBuilding(ctx, b, time) {
    const { x, y, w, h, depth: d } = b;
    const rng = mulberry32((Math.imul(b.x + 7, 73856093) ^ Math.imul(b.y + 13, 19349663) ^ Math.imul(w, 83492791)) >>> 0);
    // drop shadow
    ctx.fillStyle = 'rgba(4,2,16,0.34)'; rr(ctx, x + d * 0.85 + 8, y + d * 0.95 + 12, w, h, 7); ctx.fill();
    // extrusion walls (south + east)
    const southGrad = ctx.createLinearGradient(0, y + h, 0, y + h + d);
    southGrad.addColorStop(0, shade(b.wall, -0.16)); southGrad.addColorStop(1, shade(b.wall, -0.58));
    ctx.fillStyle = southGrad; ctx.fillRect(x, y + h, w, d);
    const eastGrad = ctx.createLinearGradient(x + w, 0, x + w + d, 0);
    eastGrad.addColorStop(0, shade(b.wall, -0.34)); eastGrad.addColorStop(1, shade(b.wall, -0.7));
    ctx.fillStyle = eastGrad; ctx.fillRect(x + w, y + 3, d, h + d - 3);
    // wall windows
    if (['tower', 'bank', 'deco', 'hotel', 'club', 'motel'].includes(b.style)) {
      const cols = Math.max(2, Math.floor(w / 30));
      for (let i = 0; i < cols; i++) {
        const lit = rng() < (b.style === 'bank' || b.style === 'tower' ? 0.62 : 0.5);
        ctx.fillStyle = lit ? (rng() < 0.28 ? 'rgba(120,235,255,0.62)' : 'rgba(255,205,130,0.68)') : 'rgba(12,14,30,0.5)';
        ctx.fillRect(x + 8 + i * ((w - 16) / cols), y + h + 5, Math.max(5, (w - 16) / cols - 8), Math.max(4, d - 11));
      }
      const rows = Math.max(1, Math.floor(h / 34));
      for (let i = 0; i < rows; i++) {
        const lit = rng() < 0.55;
        ctx.fillStyle = lit ? 'rgba(255,200,130,0.5)' : 'rgba(12,14,30,0.45)';
        ctx.fillRect(x + w + 5, y + 8 + i * ((h - 16) / rows), Math.max(4, d - 11), Math.max(5, (h - 16) / rows - 8));
      }
    } else if (b.style === 'industrial' || b.style === 'garage') {
      ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 2; ctx.beginPath();
      for (let sx = x + 9; sx < x + w; sx += 14) { ctx.moveTo(sx, y + h + 2); ctx.lineTo(sx, y + h + d - 2); }
      ctx.stroke();
      // roller door
      const dw = Math.min(110, w * 0.3), dx = x + w * 0.5 - dw / 2;
      ctx.fillStyle = 'rgba(10,12,24,0.68)'; ctx.fillRect(dx, y + h + 2, dw, d - 5);
      ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1.5; ctx.beginPath();
      for (let ly = y + h + 5; ly < y + h + d - 3; ly += 4) { ctx.moveTo(dx + 2, ly); ctx.lineTo(dx + dw - 2, ly); }
      ctx.stroke();
    }
    // roof base
    const rg = ctx.createLinearGradient(x, y, x + w, y + h);
    rg.addColorStop(0, shade(b.roof, 0.14)); rg.addColorStop(0.55, b.roof); rg.addColorStop(1, shade(b.roof, -0.28));
    ctx.fillStyle = rg; rr(ctx, x, y, w, h, 4); ctx.fill();
    // roof edge highlight & trim
    ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 2; rr(ctx, x + 2, y + 2, w - 4, h - 4, 3); ctx.stroke();
    ctx.strokeStyle = b.trim; ctx.globalAlpha = 0.8; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.moveTo(x + 4, y + h + 1); ctx.lineTo(x + w - 4, y + h + 1); ctx.stroke();
    ctx.globalAlpha = 1;
    // style details & roof props
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    if (b.id === 'motel' || b.id === 'neon' || b.id === 'bank') {
      // kinematic landmark roofs still get generic details except custom neon
      if (b.id !== 'neon') this.drawRoofDetail(ctx, b, rng);
      else this.drawRoofDetail(ctx, b, rng);
    } else {
      this.drawRoofDetail(ctx, { ...b, roofType: b.roofType === 'pool' && (b.style === 'hotel' || b.style === 'motel') ? 'flat' : b.roofType }, rng);
    }
    // roof top-edge sunlight wash
    const sun = ctx.createLinearGradient(x, y, x + w * 0.7, y + h);
    sun.addColorStop(0, 'rgba(255,160,120,0.16)'); sun.addColorStop(0.45, 'rgba(255,160,120,0)'); sun.addColorStop(1, 'rgba(20,10,50,0.18)');
    ctx.fillStyle = sun; ctx.fillRect(x, y, w, h);
    ctx.restore();

    // Roof pools attached to hotels / motel
    for (const p of this.world.pools) {
      if (!p.onRoof || p.x < x - 10 || p.x > x + w + 10 || p.y < y - 10 || p.y > y + h + 10) continue;
      if (p.glow) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const gg = ctx.createRadialGradient(p.x + p.w / 2, p.y + p.h / 2, 5, p.x + p.w / 2, p.y + p.h / 2, p.w * 0.7);
        gg.addColorStop(0, 'rgba(255,63,180,0.5)'); gg.addColorStop(1, 'rgba(255,63,180,0)');
        ctx.fillStyle = gg; ctx.fillRect(p.x - 80, p.y - 80, p.w + 160, p.h + 160); ctx.restore();
        ctx.fillStyle = '#ff8bd8'; rr(ctx, p.x, p.y, p.w, p.h, 14); ctx.fill();
        ctx.fillStyle = 'rgba(40,10,70,0.5)'; rr(ctx, p.x - 8, p.y - 8, p.w + 16, p.h + 16, 20); ctx.fill();
        ctx.fillStyle = '#ff8bd8'; rr(ctx, p.x, p.y, p.w, p.h, 14); ctx.fill();
      } else {
        ctx.fillStyle = '#ece1d2'; rr(ctx, p.x - 8, p.y - 8, p.w + 16, p.h + 16, (p.round || 16) + 6); ctx.fill();
        const pg = ctx.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h);
        pg.addColorStop(0, '#73eff8'); pg.addColorStop(1, '#1f9dd4');
        ctx.fillStyle = pg; rr(ctx, p.x, p.y, p.w, p.h, p.round || 16); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2.5; ctx.beginPath();
        ctx.moveTo(p.x + 14, p.y + p.h * 0.35); ctx.quadraticCurveTo(p.x + p.w * 0.5, p.y + p.h * 0.18, p.x + p.w - 14, p.y + p.h * 0.4); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.65)'; rr(ctx, p.x + 14, p.y + p.h - 22, 36, 9, 4); ctx.fill();
      }
    }

    // giant landmark signs on the roof
    if (b.id === 'neon') {
      ctx.save();
      const cx = x + w / 2, cy = y + h - 66;
      ctx.translate(cx, cy); ctx.rotate(-0.035);
      ctx.fillStyle = 'rgba(10,6,24,0.85)'; rr(ctx, -w * 0.43, -42, w * 0.86, 84, 10); ctx.fill();
      ctx.strokeStyle = '#ff4fc8'; ctx.lineWidth = 4; ctx.shadowColor = '#ff3fb4'; ctx.shadowBlur = 22;
      rr(ctx, -w * 0.43, -42, w * 0.86, 84, 10); ctx.stroke();
      ctx.fillStyle = '#ffe6fa'; ctx.font = '900 italic 48px "Arial Black", Impact, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowBlur = 26; ctx.fillText('NEON ROOM', 0, 2, w * 0.78);
      ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillText('NEON ROOM', 0, 2, w * 0.78);
      ctx.restore();
    } else if (b.id === 'bank') {
      ctx.save();
      ctx.strokeStyle = '#ffd98a'; ctx.fillStyle = '#ffe4a3';
      ctx.font = '900 italic 30px "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = '#ffbf3f'; ctx.shadowBlur = 14;
      ctx.fillText('VICE FIRST BANK', x + w / 2, y + 34, w - 50);
      ctx.restore();
    } else if (b.id === 'motel') {
      ctx.save();
      ctx.fillStyle = 'rgba(12,8,28,0.82)'; rr(ctx, x + 34, y + 22, w - 68, 62, 9); ctx.fill();
      ctx.strokeStyle = '#3ff5ff'; ctx.lineWidth = 3; ctx.shadowColor = '#ff4fb0'; ctx.shadowBlur = 18; rr(ctx, x + 34, y + 22, w - 68, 62, 9); ctx.stroke();
      ctx.fillStyle = '#ffe4f3'; ctx.font = '900 italic 36px "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('STARFISH MOTEL', x + w / 2, y + 55, w - 92);
      ctx.restore();
    } else if (b.sign && (b.id || b.style === 'hotel' || w > 250 || rng() < 0.6)) {
      const size = Math.round(b.labelSize || clamp(w * 0.075, 15, 25));
      const bandH = size + 18;
      const sw = Math.min(w - 22, b.sign.length * size * 0.66 + 28);
      const sx = x + (w - sw) / 2, sy = y + h - bandH - 6;
      ctx.fillStyle = 'rgba(9,7,22,0.8)'; rr(ctx, sx, sy, sw, bandH, 6); ctx.fill();
      ctx.strokeStyle = rgba(b.signColor, 0.75); ctx.lineWidth = 1.8; rr(ctx, sx, sy, sw, bandH, 6); ctx.stroke();
      ctx.font = `900 italic ${size}px "Arial Black", Impact, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = b.signColor; ctx.shadowBlur = 14;
      ctx.fillStyle = '#fff6fb'; ctx.fillText(b.sign, x + w / 2, sy + bandH / 2 + 1, sw - 16);
      ctx.shadowBlur = 0; ctx.fillStyle = rgba(b.signColor, 0.55);
      ctx.fillText(b.sign, x + w / 2, sy + bandH / 2 + 1, sw - 16);
    }
    // vertical blade sign for eye-catching hotels
    if (b.style === 'hotel' && b.sign) {
      const word = b.sign.split(' ')[0];
      const bx = x + w - 26, by = y + 18;
      ctx.fillStyle = 'rgba(8,6,20,0.82)'; rr(ctx, bx - 14, by, 28, word.length * 17 + 16, 6); ctx.fill();
      ctx.strokeStyle = b.trim; ctx.lineWidth = 2; ctx.shadowColor = b.trim; ctx.shadowBlur = 10; rr(ctx, bx - 14, by, 28, word.length * 17 + 16, 6); ctx.stroke();
      ctx.shadowBlur = 5; ctx.fillStyle = '#fff0d0'; ctx.font = '900 15px "Arial Black", Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < word.length; i++) ctx.fillText(word[i], bx, by + 18 + i * 17);
      ctx.shadowBlur = 0;
    }
    void time;
  }

  // ---------- markers, pickups, peds, entities ----------
  drawMarkers(ctx, game, time) {
    const t = game.objectiveTarget;
    if (!t || game.state === 'complete') return;
    const col = t.color || '#ffcf5a';
    const r = t.radius || 74;
    const p = (time * 0.75) % 1;
    ctx.save();
    // soft ground fill
    const g = ctx.createRadialGradient(t.x, t.y, r * 0.1, t.x, t.y, r * 1.25);
    g.addColorStop(0, rgba(col, 0.16)); g.addColorStop(0.7, rgba(col, 0.07)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(t.x, t.y, r * 1.3, 0, TAU); ctx.fill();
    // pulsing outside ring
    ctx.strokeStyle = rgba(col, 0.65 * (1 - p)); ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(t.x, t.y, r * (0.9 + p * 0.75), 0, TAU); ctx.stroke();
    // rotating dashed ring
    ctx.strokeStyle = rgba(col, 0.95); ctx.lineWidth = 4; ctx.setLineDash([16, 12]);
    ctx.lineDashOffset = -time * 26;
    ctx.beginPath(); ctx.arc(t.x, t.y, r * 0.74, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    // inner disc + arrow chevron
    ctx.fillStyle = rgba(col, 0.12); ctx.beginPath(); ctx.arc(t.x, t.y, r * 0.56, 0, TAU); ctx.fill();
    const bob = Math.sin(time * 3.1) * 5;
    ctx.fillStyle = rgba(col, 0.95);
    ctx.beginPath();
    ctx.moveTo(t.x, t.y - 22 + bob); ctx.lineTo(t.x + 15, t.y + 10 + bob); ctx.lineTo(t.x, t.y + 3 + bob); ctx.lineTo(t.x - 15, t.y + 10 + bob); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  drawPickups(ctx, game, time) {
    for (const p of game.pickups || []) {
      const bob = Math.sin(time * 3 + (p.seed || 0)) * 4;
      const col = p.color || '#ffd45a';
      ctx.save(); ctx.translate(p.x, p.y);
      // glow
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(0, -12, 2, 0, -12, 76);
      g.addColorStop(0, rgba(col, 0.38)); g.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -12, 76, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.translate(0, -8 + bob);
      if (p.type === 'briefcase') {
        ctx.strokeStyle = '#ffe2a0'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, -13, 9, Math.PI, 0); ctx.stroke();
        ctx.fillStyle = '#9a6437'; rr(ctx, -20, -12, 40, 28, 6); ctx.fill();
        ctx.strokeStyle = '#ffcf66'; ctx.lineWidth = 2.5; rr(ctx, -20, -12, 40, 28, 6); ctx.stroke();
        ctx.fillStyle = '#ffd76a'; ctx.fillRect(-4, -4, 8, 9);
      } else if (p.type === 'key') {
        ctx.rotate(-0.5);
        ctx.strokeStyle = '#ffe17a'; ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.shadowColor = '#ffbf3f'; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.arc(-10, 0, 11, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(28, 0); ctx.moveTo(18, 0); ctx.lineTo(18, 10); ctx.moveTo(26, 0); ctx.lineTo(26, 8); ctx.stroke();
      } else if (p.type === 'cash') {
        ctx.fillStyle = '#2b6b52'; rr(ctx, -26, -17, 52, 34, 6); ctx.fill();
        ctx.strokeStyle = '#8ff0b6'; ctx.lineWidth = 2.5; rr(ctx, -26, -17, 52, 34, 6); ctx.stroke();
        ctx.fillStyle = '#bfe8a0'; ctx.font = '900 18px "Arial Black", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('$', 0, 1);
        ctx.fillStyle = '#d7f5c4'; rr(ctx, -32, -10, 7, 20, 3); ctx.fill(); rr(ctx, 25, -10, 7, 20, 3); ctx.fill();
      } else if (p.type === 'health') {
        ctx.fillStyle = '#f4f7f2'; rr(ctx, -17, -17, 34, 34, 8); ctx.fill();
        ctx.fillStyle = '#31d67c'; ctx.fillRect(-5, -12, 10, 24); ctx.fillRect(-12, -5, 24, 10);
      }
      ctx.restore();
    }
  }

  drawPeds(ctx, game, time, view) {
    void game;
    for (const p of this.world.pedestrians) {
      const pos = pedPosition(p, time);
      if (pos.x < view.x1 - 30 || pos.x > view.x2 + 30 || pos.y < view.y1 - 30 || pos.y > view.y2 + 30) continue;
      const ang = pos.moving ? pos.angle : (p.beach ? p.seed : 0);
      this.drawPerson(ctx, pos.x, pos.y, ang, {
        shirt: p.color, pants: p.pants, skin: p.skin, hair: p.flip ? '#2a1b16' : '#3a2620',
        stride: pos.moving ? Math.sin(time * 9 + p.seed) : 0, scale: p.scale, arms: false, shadow: true,
      });
    }
  }

  drawPerson(ctx, x, y, angle, o, time, ent) {
    const s = o.scale || 1;
    ctx.save();
    ctx.translate(x, y);
    if (o.shadow !== false) {
      ctx.fillStyle = 'rgba(4,3,14,0.34)'; ctx.beginPath(); ctx.ellipse(5, 8, 17 * s, 10 * s, 0.25, 0, TAU); ctx.fill();
    }
    ctx.rotate(angle);
    // legs
    const stride = (o.stride || 0) * 6;
    ctx.strokeStyle = o.pants || '#252840'; ctx.lineWidth = 6.5 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-2, -5 * s); ctx.lineTo(-5 + stride, -8 * s); ctx.moveTo(-2, 5 * s); ctx.lineTo(-5 - stride, 8 * s); ctx.stroke();
    // arms
    ctx.fillStyle = o.skin || '#e0ac69';
    if (o.arms) {
      ctx.beginPath(); ctx.arc(3 * s, -13 * s, 4.4 * s, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(3 * s, 13 * s, 4.4 * s, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#12131c'; ctx.lineWidth = 5 * s; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(4 * s, 10 * s); ctx.lineTo(21 * s, 7 * s); ctx.stroke();
      ctx.fillStyle = '#59627d'; ctx.fillRect(18 * s, 4 * s, 12 * s, 6 * s);
    } else {
      ctx.beginPath(); ctx.arc(0, -13 * s, 4 * s, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(0, 13 * s, 4 * s, 0, TAU); ctx.fill();
    }
    // torso
    const grad = ctx.createLinearGradient(0, -12 * s, 0, 12 * s);
    grad.addColorStop(0, shade(o.shirt || '#ff5f9d', 0.18)); grad.addColorStop(1, shade(o.shirt || '#ff5f9d', -0.22));
    ctx.fillStyle = grad; rr(ctx, -10 * s, -12 * s, 22 * s, 24 * s, 8 * s); ctx.fill();
    if (o.jacket) {
      ctx.strokeStyle = o.jacket; ctx.lineWidth = 3 * s; ctx.beginPath(); ctx.moveTo(-7 * s, -8 * s); ctx.lineTo(5 * s, -4 * s); ctx.moveTo(-7 * s, 8 * s); ctx.lineTo(5 * s, 4 * s); ctx.stroke();
    }
    // head
    ctx.fillStyle = o.skin || '#e0ac69'; ctx.beginPath(); ctx.arc(2 * s, 0, 7.8 * s, 0, TAU); ctx.fill();
    ctx.fillStyle = o.hair || '#231a22';
    ctx.beginPath(); ctx.arc(0.2 * s, 0, 7.7 * s, Math.PI * 0.55, Math.PI * 1.45); ctx.lineTo(2 * s, -5.6 * s); ctx.quadraticCurveTo(5 * s, 0, 2 * s, 5.6 * s); ctx.closePath(); ctx.fill();
    if (o.glasses) { ctx.fillStyle = '#0c0d16'; ctx.fillRect(6 * s, -5.5 * s, 3.6 * s, 4 * s); ctx.fillRect(6 * s, 1.5 * s, 3.6 * s, 4 * s); }
    ctx.restore();

    if (ent && ent.hp !== undefined && ent.maxHp && ent.hp < ent.maxHp && ent.hp > 0) {
      const bw = 34, bx = x - bw / 2, by = y - 34;
      ctx.fillStyle = 'rgba(5,4,12,0.75)'; rr(ctx, bx - 1, by - 1, bw + 2, 7, 3); ctx.fill();
      ctx.fillStyle = '#ff4d6e'; rr(ctx, bx, by, bw * clamp(ent.hp / ent.maxHp, 0, 1), 5, 2); ctx.fill();
    }
    void time;
  }

  drawEntities(ctx, game, time) {
    const drawables = [];
    for (const c of game.cars) {
      if (c.x < this.view.x1 - 130 || c.x > this.view.x2 + 130 || c.y < this.view.y1 - 130 || c.y > this.view.y2 + 130) continue;
      drawables.push({ y: c.y, kind: 'car', ref: c });
    }
    const pc = game.player.car;
    if (pc) drawables.push({ y: pc.y, kind: 'car', ref: pc, player: true });
    for (const g of game.goons) {
      if (g.x < this.view.x1 - 40 || g.x > this.view.x2 + 40 || g.y < this.view.y1 - 40 || g.y > this.view.y2 + 40) continue;
      drawables.push({ y: g.y, kind: 'goon', ref: g });
    }
    if (game.player.mode === 'foot') drawables.push({ y: game.player.y, kind: 'player' });
    drawables.sort((a, b) => a.y - b.y);
    for (const d of drawables) {
      if (d.kind === 'car') {
        const c = d.ref;
        const speed = Math.hypot(c.vx || 0, c.vy || 0);
        this.drawCar(ctx, c, time, { player: d.player, speed });
      } else if (d.kind === 'goon') {
        const g = d.ref;
        const bob = Math.sin(time * 12 + g.seed) * (g.moving ? 3 : 0.5);
        this.drawPerson(ctx, g.x, g.y, g.angle, {
          shirt: g.shirt || '#d6355a', pants: '#1e2133', skin: g.skin || '#c98e5a', hair: '#1b161d',
          stride: g.moving ? bob : 0, arms: true, scale: 1.16, shadow: true, jacket: '#ffb347',
        }, time, g);
      } else {
        const p = game.player;
        this.drawPerson(ctx, p.x, p.y, p.angle, {
          shirt: '#f8f3ea', pants: '#2b3556', skin: '#e6b17e', hair: '#231821', jacket: '#37dbe8',
          stride: p.moving ? Math.sin(time * 12) : 0, arms: true, scale: 1.22, shadow: true, glasses: true,
        }, time, null);
        // faint player ring
        ctx.strokeStyle = 'rgba(63,235,255,0.55)'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 5, 22, 13, 0, 0, TAU); ctx.stroke();
      }
    }
  }

  drawCar(ctx, car, time, opts = {}) {
    const spec = CAR_SPECS[car.kind] || CAR_SPECS.traffic;
    const len = car.len || spec.len, wid = car.wid || spec.wid;
    const isPlayer = opts.player;
    const dead = car.dead;
    const body = dead ? '#211e28' : (car.color || '#e84a8a');
    const accent = car.accent || '#ffe9f4';

    // headlight cones + cop lights on the ground
    if (!dead && (isPlayer || ['cop', 'rival', 'cartel'].includes(car.role))) {
      ctx.save(); ctx.translate(car.x, car.y); ctx.rotate(car.angle);
      ctx.globalCompositeOperation = 'lighter';
      const L = isPlayer ? 300 : 230;
      const lg = ctx.createLinearGradient(len * 0.35, 0, L, 0);
      const coneCol = car.role === 'cop' ? '120,180,255' : '255,208,130';
      lg.addColorStop(0, `rgba(${coneCol},${isPlayer ? 0.25 : 0.16})`); lg.addColorStop(1, `rgba(${coneCol},0)`);
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.moveTo(len * 0.42, -wid * 0.3); ctx.lineTo(L, -120); ctx.lineTo(L, 120); ctx.lineTo(len * 0.42, wid * 0.3); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    if (!dead && car.role === 'cop') {
      const flash = Math.sin(time * 16 + (car.seed || 0) * 6);
      ctx.save(); ctx.translate(car.x, car.y); ctx.globalCompositeOperation = 'lighter';
      for (const [side, col] of [[-1, '255,50,80'], [1, '60,130,255']]) {
        const on = (side < 0 ? flash : -flash) > 0;
        if (!on) continue;
        const g = ctx.createRadialGradient(0, side * 14, 2, 0, side * 14, 95);
        g.addColorStop(0, `rgba(${col},0.42)`); g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, side * 14, 95, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
    // player underglow
    if (isPlayer && !dead && car.underglow !== false) {
      ctx.save(); ctx.translate(car.x, car.y); ctx.rotate(car.angle);
      ctx.globalCompositeOperation = 'lighter';
      const ug = ctx.createRadialGradient(0, 0, 8, 0, 0, len * 0.62);
      ug.addColorStop(0, 'rgba(50,225,255,0.30)'); ug.addColorStop(0.55, 'rgba(255,60,180,0.13)'); ug.addColorStop(1, 'rgba(255,60,180,0)');
      ctx.fillStyle = ug; ctx.beginPath(); ctx.ellipse(0, 0, len * 0.66, wid * 0.86, 0, 0, TAU); ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(car.x, car.y); ctx.rotate(car.angle);
    // shadow
    ctx.fillStyle = 'rgba(3,2,12,0.4)'; rr(ctx, -len / 2 + 7, -wid / 2 + 10, len, wid, wid * 0.28); ctx.fill();
    // wheels
    ctx.fillStyle = '#0b0b13';
    for (const sx of [1, -1]) for (const sy of [1, -1]) {
      rr(ctx, sx * len * 0.29 - 10, sy * (wid / 2) - 4, 20, 8, 3); ctx.fill();
    }
    // body
    const grad = ctx.createLinearGradient(0, -wid / 2, 0, wid / 2);
    grad.addColorStop(0, shade(body, 0.34)); grad.addColorStop(0.35, body); grad.addColorStop(0.75, shade(body, -0.12)); grad.addColorStop(1, shade(body, -0.46));
    const r = car.kind === 'van' || car.kind === 'gauntlet' ? 10 : 14;
    // body shape: tapered nose polygon clipped under rounded rect
    ctx.fillStyle = grad; rr(ctx, -len / 2, -wid / 2, len, wid, r); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.6; rr(ctx, -len / 2 + 1.5, -wid / 2 + 1.5, len - 3, wid - 3, r - 1); ctx.stroke();
    // specular sweep
    const sp = ctx.createLinearGradient(-len / 2, -wid / 2, len / 2, wid / 2);
    sp.addColorStop(0, 'rgba(255,255,255,0.16)'); sp.addColorStop(0.35, 'rgba(255,255,255,0)'); sp.addColorStop(0.7, 'rgba(255,120,190,0.10)'); sp.addColorStop(1, 'rgba(80,220,255,0.08)');
    ctx.fillStyle = sp; rr(ctx, -len / 2, -wid / 2, len, wid, r); ctx.fill();

    if (!dead) {
      // racing stripes / livery
      if (isPlayer || car.kind === 'rival' || car.kind === 'gauntlet') {
        const col = car.kind === 'rival' ? '#b44dff' : car.kind === 'gauntlet' ? '#ff8a3d' : '#fff4ee';
        ctx.fillStyle = rgba(col, isPlayer ? 0.9 : 0.72);
        ctx.fillRect(-len / 2 + 5, -5, len - 10, 3.2); ctx.fillRect(-len / 2 + 5, 1.8, len - 10, 3.2);
      }
      if (car.role === 'traffic' && car.taxi) {
        ctx.fillStyle = '#20212e'; ctx.fillRect(-len * 0.14, -wid * 0.27, len * 0.24, wid * 0.54);
      }
      if (car.role === 'cop') {
        // black & white livery panels
        ctx.fillStyle = '#141827'; rr(ctx, -len * 0.5 + 2, -wid * 0.25, len * 0.26, wid * 0.5, 6); ctx.fill();
        rr(ctx, len * 0.5 - len * 0.22, -wid * 0.25, len * 0.22, wid * 0.5, 6); ctx.fill();
        ctx.fillStyle = '#ffd23f'; ctx.fillRect(-len * 0.2, -wid * 0.3, 5, wid * 0.6);
      }
      // cabin / windows / roof
      const windLen = len * 0.19, roofStart = len * 0.09, rearStart = -len * 0.3, rearEnd = -len * 0.14;
      ctx.fillStyle = 'rgba(12,17,36,0.9)';
      rr(ctx, roofStart, -wid * 0.39, windLen, wid * 0.78, 5); ctx.fill();
      rr(ctx, rearStart, -wid * 0.37, rearEnd - rearStart, wid * 0.74, 5); ctx.fill();
      // glass reflections
      const gl = ctx.createLinearGradient(roofStart, -wid * 0.4, roofStart + windLen, wid * 0.4);
      gl.addColorStop(0, 'rgba(120,210,255,0.34)'); gl.addColorStop(0.5, 'rgba(120,210,255,0.05)'); gl.addColorStop(1, 'rgba(255,150,200,0.15)');
      ctx.fillStyle = gl; rr(ctx, roofStart, -wid * 0.39, windLen, wid * 0.78, 5); ctx.fill();
      // roof
      ctx.fillStyle = shade(body, 0.05); rr(ctx, rearEnd, -wid * 0.33, roofStart - rearEnd, wid * 0.66, 6); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.10)'; rr(ctx, rearEnd + 3, -wid * 0.29, roofStart - rearEnd - 6, wid * 0.22, 4); ctx.fill();
      if (car.kind === 'van') {
        ctx.fillStyle = shade(body, -0.1); rr(ctx, -len * 0.48, -wid * 0.36, len * 0.2, wid * 0.72, 4); ctx.fill();
      }
      // side mirrors
      ctx.fillStyle = shade(body, 0.12);
      ctx.fillRect(len * 0.12, -wid / 2 - 4, 9, 5); ctx.fillRect(len * 0.12, wid / 2 - 1, 9, 5);
      // spoiler
      if (isPlayer || car.kind === 'rival') {
        ctx.fillStyle = shade(body, -0.55); rr(ctx, -len / 2 - 2, -wid * 0.42, 8, wid * 0.84, 3); ctx.fill();
      }
      // headlights
      ctx.fillStyle = '#fff3c6'; ctx.shadowColor = '#ffe4a0'; ctx.shadowBlur = 10;
      rr(ctx, len / 2 - 9, -wid / 2 + 7, 6, 11, 3); ctx.fill(); rr(ctx, len / 2 - 9, wid / 2 - 18, 6, 11, 3); ctx.fill();
      ctx.shadowBlur = 0;
      // tail lights
      ctx.fillStyle = '#ff3b5c'; ctx.shadowColor = '#ff2f58'; ctx.shadowBlur = 9;
      rr(ctx, -len / 2 + 2, -wid / 2 + 6, 5, 12, 2); ctx.fill(); rr(ctx, -len / 2 + 2, wid / 2 - 18, 5, 12, 2); ctx.fill();
      ctx.shadowBlur = 0;
      // police light bar
      if (car.role === 'cop') {
        const flash = Math.sin(time * 16 + (car.seed || 0) * 6);
        ctx.fillStyle = '#1a1c28'; rr(ctx, -8, -wid * 0.3, 12, wid * 0.6, 3); ctx.fill();
        ctx.fillStyle = flash > 0 ? '#ff3d5e' : '#5a1a2a'; rr(ctx, -7, -wid * 0.29, 10, wid * 0.28, 2); ctx.fill();
        ctx.fillStyle = flash < 0 ? '#4b9bff' : '#1b2f59'; rr(ctx, -7, 1, 10, wid * 0.28, 2); ctx.fill();
      }
      // driver indicator for player
      if (isPlayer) {
        ctx.fillStyle = 'rgba(20,26,44,0.9)'; ctx.beginPath(); ctx.arc(-1, -wid * 0.18, 6, 0, TAU); ctx.fill();
        ctx.fillStyle = '#e8b07c'; ctx.beginPath(); ctx.arc(-0.5, -wid * 0.18, 4, 0, TAU); ctx.fill();
      }
    } else {
      // burnt wreck
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; rr(ctx, -len * 0.34, -wid * 0.36, len * 0.5, wid * 0.72, 8); ctx.fill();
      ctx.fillStyle = 'rgba(255,90,40,0.35)'; rr(ctx, -len * 0.2, -wid * 0.2, len * 0.18, wid * 0.4, 5); ctx.fill();
    }
    // brake-light glow for player under braking is skipped; damage smoke handled by particles
    ctx.restore();
    void accent;
  }

  // ---------- bullets, particles, floaters ----------
  drawBullets(ctx, game) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const b of game.bullets) {
      const col = b.from === 'player' ? '255,225,120' : '255,90,90';
      ctx.strokeStyle = `rgba(${col},0.9)`; ctx.shadowColor = `rgb(${col})`; ctx.shadowBlur = 10; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 0.034, b.y - b.vy * 0.034); ctx.stroke();
      ctx.fillStyle = '#fffbe6'; ctx.beginPath(); ctx.arc(b.x, b.y, 2.4, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  drawParticles(ctx, game) {
    for (const p of game.particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      if (p.type === 'spark' || p.type === 'glow') {
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a; ctx.fillStyle = p.color;
        if (p.type === 'glow') { ctx.shadowColor = p.color; ctx.shadowBlur = p.size * 2.4; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (p.type === 'glow' ? 0.6 + (1 - a) * 0.9 : a), 0, TAU); ctx.fill();
        ctx.restore();
      } else if (p.type === 'smoke') {
        ctx.fillStyle = p.color || 'rgba(40,36,52,1)';
        ctx.globalAlpha = a * 0.6;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
      } else if (p.type === 'debris') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0); ctx.globalAlpha = a;
        ctx.fillStyle = p.color || '#2a2633'; ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2); ctx.restore();
      } else if (p.type === 'ring') {
        ctx.strokeStyle = p.color || '#fff'; ctx.globalAlpha = a * 0.8; ctx.lineWidth = 5 * a + 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.15 - a * 0.85), 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
      }
    }
  }

  drawFloaters(ctx, game) {
    ctx.save();
    ctx.font = '900 italic 24px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const f of game.floaters || []) {
      const a = clamp(f.life / f.maxLife, 0, 1);
      ctx.globalAlpha = Math.min(1, a * 2.5);
      ctx.fillStyle = 'rgba(5,4,14,0.7)'; ctx.fillText(f.text, f.x + 2, f.y - (1 - a) * 42 + 2);
      ctx.fillStyle = f.color || '#ffe27a'; ctx.fillText(f.text, f.x, f.y - (1 - a) * 42);
    }
    ctx.restore();
  }

  // ---------- radar / minimap ----------
  drawMinimap(canvas, game) {
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 4, 0, TAU); ctx.clip();
    ctx.fillStyle = '#0d3b5a'; ctx.fillRect(0, 0, size, size);
    const focus = game.player.mode === 'foot' ? game.player : game.player.car;
    const fx = focus ? focus.x : game.camera.x, fy = focus ? focus.y : game.camera.y;
    const radar = 1080; // world units from center to edge
    const ms = 0.1; // map image scale
    const srcHalf = radar * ms;
    const srcX = fx * ms - srcHalf, srcY = fy * ms - srcHalf;
    const srcW = srcHalf * 2, srcH = srcHalf * 2;
    // intersection with map bounds
    const ix1 = Math.max(0, srcX), iy1 = Math.max(0, srcY), ix2 = Math.min(this.mapCanvas.width, srcX + srcW), iy2 = Math.min(this.mapCanvas.height, srcY + srcH);
    if (ix2 > ix1 && iy2 > iy1) {
      const dx = (ix1 - srcX) / srcW * size, dy = (iy1 - srcY) / srcH * size;
      const dw = (ix2 - ix1) / srcW * size, dh = (iy2 - iy1) / srcH * size;
      ctx.drawImage(this.mapCanvas, ix1, iy1, ix2 - ix1, iy2 - iy1, dx, dy, dw, dh);
    }
    // tint for readability
    ctx.fillStyle = 'rgba(10,6,30,0.16)'; ctx.fillRect(0, 0, size, size);
    const px = (wx) => size / 2 + (wx - fx) / radar * (size / 2);
    const py = (wy) => size / 2 + (wy - fy) / radar * (size / 2);
    // traffic dots
    ctx.fillStyle = 'rgba(220,220,240,0.55)';
    for (const c of game.cars) {
      if (c.role !== 'traffic') continue;
      const dx = c.x - fx, dy = c.y - fy;
      if (dx * dx + dy * dy > radar * radar) continue;
      ctx.beginPath(); ctx.arc(px(c.x), py(c.y), size * 0.011, 0, TAU); ctx.fill();
    }
    // hostiles
    for (const c of game.cars) {
      if (c.role === 'cop') {
        ctx.fillStyle = Math.sin(game.time * 14 + c.seed * 6) > 0 ? '#ff4d6e' : '#54a8ff';
        ctx.beginPath(); ctx.arc(px(c.x), py(c.y), size * 0.021, 0, TAU); ctx.fill();
      } else if (c.role === 'cartel' || c.role === 'rival') {
        ctx.fillStyle = '#ff524d'; ctx.beginPath(); ctx.arc(px(c.x), py(c.y), size * 0.023, 0, TAU); ctx.fill();
      }
    }
    for (const g of game.goons) {
      ctx.fillStyle = '#ff524d'; ctx.beginPath(); ctx.arc(px(g.x), py(g.y), size * 0.017, 0, TAU); ctx.fill();
    }
    // objective (clamped to rim)
    const t = game.objectiveTarget;
    if (t) {
      let dx = (t.x - fx) / radar, dy = (t.y - fy) / radar;
      const d = Math.hypot(dx, dy), maxD = 0.82;
      if (d > maxD) { dx = dx / d * maxD; dy = dy / d * maxD; }
      const mx = size / 2 + dx * size / 2, my = size / 2 + dy * size / 2;
      const pulse = 1 + Math.sin(game.time * 6) * 0.14;
      ctx.fillStyle = 'rgba(5,4,14,0.7)'; ctx.beginPath(); ctx.arc(mx, my, size * 0.045 * pulse + 3, 0, TAU); ctx.fill();
      ctx.fillStyle = t.color || '#ffcf5a'; ctx.beginPath(); ctx.arc(mx, my, size * 0.038 * pulse, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1a1024'; ctx.beginPath(); ctx.arc(mx, my, size * 0.013, 0, TAU); ctx.fill();
    }
    // player arrow
    const ang = focus ? focus.angle || 0 : 0;
    ctx.save(); ctx.translate(size / 2, size / 2); ctx.rotate(ang + Math.PI / 2);
    ctx.shadowColor = '#3ff5ff'; ctx.shadowBlur = size * 0.045;
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(0, -size * 0.05); ctx.lineTo(size * 0.035, size * 0.04); ctx.lineTo(0, size * 0.02); ctx.lineTo(-size * 0.035, size * 0.04); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#3ff5ff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    ctx.restore();
  }
}
