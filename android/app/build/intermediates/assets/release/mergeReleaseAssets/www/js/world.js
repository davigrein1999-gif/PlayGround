// World runtime: lazy-rendered static tiles, collisions, ray casts, dynamic signs and minimap.
import {
  TAU, clamp, dist, dist2, rgba, roundRect, circleRectResolve, segmentRect, mulberry32,
} from './utils.js';
import {
  WORLD, TILE_W, TILE_H, TILE_COLS, TILE_ROWS, PIER, LAND, BLOCKS, VROADS, HROADS,
  createCity, isWalkable, nearestWalkable, insideLand, insidePier,
} from './city.js';
import { drawGround } from './citydraw.js';

export class World {
  constructor() {
    this.city = createCity();
    this.solids = this.city.solids;
    this.tiles = new Map();
    this.tileOrder = [];
    this.signs = this.city.signs;
    this.lights = this.city.lights;
    this.maxTiles = 12;
    this.mini = null;
    this.buildMiniMap();
  }

  getTile(tx, ty) {
    const key = ty * TILE_COLS + tx;
    let tile = this.tiles.get(key);
    if (tile) return tile;
    const cv = document.createElement('canvas');
    cv.width = TILE_W; cv.height = TILE_H;
    const g = cv.getContext('2d');
    g.translate(-tx * TILE_W, -ty * TILE_H);
    drawGround(g, this.city, tx, ty);
    this.tiles.set(key, cv);
    this.tileOrder.push(key);
    while (this.tileOrder.length > this.maxTiles) {
      const old = this.tileOrder.shift();
      if (old !== key) this.tiles.delete(old);
    }
    return cv;
  }

  drawStatic(ctx, cam, viewW, viewH, zoom, shakeX = 0, shakeY = 0) {
    const halfW = viewW / 2 / zoom, halfH = viewH / 2 / zoom;
    const x0 = clamp(Math.floor((cam.x - halfW - 80) / TILE_W), 0, TILE_COLS - 1);
    const x1 = clamp(Math.floor((cam.x + halfW + 80) / TILE_W), 0, TILE_COLS - 1);
    const y0 = clamp(Math.floor((cam.y - halfH - 80) / TILE_H), 0, TILE_ROWS - 1);
    const y1 = clamp(Math.floor((cam.y + halfH + 80) / TILE_H), 0, TILE_ROWS - 1);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const tile = this.getTile(tx, ty);
        ctx.drawImage(tile, tx * TILE_W, ty * TILE_H);
      }
    }
  }

  // ---------- Collision ----------
  resolveCircle(ent, radius) {
    let hit = null;
    if (!isWalkable(ent.x, ent.y)) {
      const nw = nearestWalkable(ent.x, ent.y);
      hit = { hit: true, nx: 0, ny: 0, depth: nw.dist, kind: 'water' };
      ent.x = nw.x; ent.y = nw.y;
    }
    const solids = this.solids;
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      if (ent.x + radius < s.x || ent.x - radius > s.x + s.w || ent.y + radius < s.y || ent.y - radius > s.y + s.h) continue;
      const res = circleRectResolve(ent.x, ent.y, radius, s);
      if (res) {
        ent.x += res.x * res.depth;
        ent.y += res.y * res.depth;
        hit = { hit: true, nx: res.x, ny: res.y, depth: res.depth, kind: s.kind, ref: s.ref };
      }
    }
    return hit;
  }

  // Does a circle collide at this position? (read-only; used by AI & spawn placement)
  blockedAt(x, y, radius) {
    if (!isWalkable(x, y)) return true;
    for (const s of this.solids) {
      if (x + radius < s.x || x - radius > s.x + s.w || y + radius < s.y || y - radius > s.y + s.h) continue;
      const nx = clamp(x, s.x, s.x + s.w), ny = clamp(y, s.y, s.y + s.h);
      if ((x - nx) ** 2 + (y - ny) ** 2 < radius * radius) return true;
    }
    return false;
  }

  rayBlocked(x1, y1, x2, y2) {
    for (const s of this.solids) {
      const minX = Math.min(x1, x2), maxX = Math.max(x1, x2), minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
      if (maxX < s.x || minX > s.x + s.w || maxY < s.y || minY > s.y + s.h) continue;
      if (segmentRect(x1, y1, x2, y2, s)) return true;
    }
    return false;
  }

  // Push a free-moving circle out of solids and water; returns collision info.
  slideCircle(ent, radius) {
    return this.resolveCircle(ent, radius);
  }

  // Find a free point near (x, y) for spawning.
  freeSpot(x, y, radius = 16, tries = 24) {
    if (!this.blockedAt(x, y, radius)) return { x, y };
    for (let i = 1; i <= tries; i++) {
      const a = i * 2.39996, d = i * 10;
      const nx = x + Math.cos(a) * d, ny = y + Math.sin(a) * d;
      if (!this.blockedAt(nx, ny, radius)) return { x: nx, y: ny };
    }
    return { x, y };
  }

  // ---------- Dynamic neon signs ----------
  drawSigns(ctx, view, night, textAlpha = 1) {
    const pad = 90;
    for (const s of this.signs) {
      if (s.x < view.x0 - pad || s.x > view.x1 + pad || s.y < view.y0 - pad || s.y > view.y1 + pad) continue;
      ctx.save();
      if (!s.tw) {
        ctx.font = `900 ${s.size}px Lato, 'Arial Black', sans-serif`;
        s.tw = ctx.measureText(s.text).width;
      }
      const tw = s.tw, ph = s.size + 8, px = s.x - tw / 2 - 8, py = s.y - s.size * 0.74;
      ctx.globalAlpha = textAlpha;
      roundRect(ctx, px, py, tw + 16, ph, 6);
      ctx.fillStyle = 'rgba(14, 8, 32, 0.78)'; ctx.fill();
      ctx.strokeStyle = rgba(s.color, 0.72); ctx.lineWidth = 1.4; ctx.stroke();
      ctx.font = `900 ${s.size}px Lato, 'Arial Black', sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = s.color; ctx.shadowBlur = 5 + night * 16;
      ctx.fillStyle = night > 0.35 ? '#ffffff' : '#fff2e6';
      ctx.fillText(s.text, s.x, s.y + 0.5);
      if (night > 0.2) {
        ctx.shadowBlur = 8 + night * 12; ctx.fillStyle = rgba(s.color, 0.55 + night * 0.25);
        ctx.fillText(s.text, s.x, s.y + 0.5);
      }
      ctx.restore();
    }
  }

  // ---------- Minimap ----------
  buildMiniMap() {
    const scale = 0.3;
    const cv = document.createElement('canvas');
    cv.width = Math.round(WORLD.w * scale); cv.height = Math.round(WORLD.h * scale);
    const g = cv.getContext('2d');
    g.scale(scale, scale);
    // Ocean.
    const og = g.createLinearGradient(0, 0, WORLD.w, WORLD.h);
    og.addColorStop(0, '#0c4d75'); og.addColorStop(0.5, '#126c92'); og.addColorStop(1, '#0a4a72');
    g.fillStyle = og; g.fillRect(0, 0, WORLD.w, WORLD.h);
    // Land.
    roundRect(g, LAND.x, LAND.y, LAND.w, LAND.h, LAND.r); g.fillStyle = '#d3bf97'; g.fill();
    roundRect(g, 205, 92, 4540, 138, 24); g.fillStyle = '#5f9461'; g.fill();
    roundRect(g, 205, 3324, 4540, 88, 22); g.fill();
    roundRect(g, 104, 258, 92, 3080, 30); g.fill();
    // Blocks.
    for (const b of BLOCKS) {
      roundRect(g, b.x, b.y, b.w, b.h, 18); g.fillStyle = b.surface === 'park' ? '#5b9d6c' : '#5c577c'; g.fill();
    }
    // Roads.
    g.fillStyle = '#e9def7';
    for (const v of VROADS) g.fillRect(v.c - v.w / 2, 240, v.w, 3075);
    for (const h of HROADS) g.fillRect(200, h.c - h.w / 2, h.w >= 100 ? 4775 - 200 : 4575, h.w);
    g.fillRect(4775, HROADS[2].c - HROADS[2].w / 2, PIER.x - 4775, HROADS[2].w);
    // Pier.
    roundRect(g, PIER.x, PIER.y, PIER.w, PIER.h, 14); g.fillStyle = '#b58c5b'; g.fill();
    // Building footprints.
    g.fillStyle = '#3e385b';
    for (const b of this.city.buildings) {
      g.fillRect(b.x - b.dx, b.y - b.dy, b.w + b.dx, b.h + b.dy);
    }
    // Park pond accent.
    g.fillStyle = '#3aa8c6'; g.beginPath(); g.ellipse(2740, 1430, 170, 98, 0, 0, TAU); g.fill();
    // Key spots.
    g.fillStyle = '#7fe8ff'; g.beginPath(); g.arc(2740, 3205, 16, 0, TAU); g.fill();
    this.mini = cv;
    this.miniScale = scale;
  }

  drawMinimap(ctx, size, px, py, heading, blips, radiusWorld, night = 0) {
    const R = size / 2;
    ctx.save();
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath(); ctx.arc(R, R, R - 1, 0, TAU); ctx.clip();
    ctx.fillStyle = '#0a4a72'; ctx.fillRect(0, 0, size, size);
    const s = this.miniScale;
    const sw = radiusWorld * 2 * s;
    const sx = clamp(px * s - sw / 2, 0, this.mini.width - sw);
    const sy = clamp(py * s - sw / 2, 0, this.mini.height - sw);
    ctx.drawImage(this.mini, sx, sy, sw, sw, 0, 0, size, size);
    // Slight tint at night.
    if (night > 0.05) { ctx.fillStyle = `rgba(14, 8, 46, ${night * 0.22})`; ctx.fillRect(0, 0, size, size); }
    const k = size / (radiusWorld * 2);
    // Blips (markers, cops, enemies, interactables).
    const t = performance.now() / 1000;
    for (const b of blips) {
      let dx = (b.x - (px - radiusWorld + (px - (sx / s + radiusWorld)))) * k;
      // Compute screen position from actual crop origin (so clamping near map border stays consistent).
      const originX = sx / s, originY = sy / s;
      let bx = (b.x - originX) * k, by = (b.y - originY) * k;
      if (bx < 6 || by < 6 || bx > size - 6 || by > size - 6) continue;
      const col = b.color || '#ff4fa3';
      if (b.type === 'way') {
        const pr = (b.size || 6) + Math.sin(t * 4) * 1.2;
        ctx.save(); ctx.translate(bx, by); ctx.rotate(Math.PI / 4);
        ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10;
        ctx.fillRect(-pr * 0.72, -pr * 0.72, pr * 1.44, pr * 1.44);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.shadowBlur = 0; ctx.strokeRect(-pr * 0.72, -pr * 0.72, pr * 1.44, pr * 1.44);
        ctx.restore();
      } else if (b.type === 'house') {
        ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(bx, by - 6); ctx.lineTo(bx + 6, by - 1); ctx.lineTo(bx + 4, by - 1); ctx.lineTo(bx + 4, by + 5); ctx.lineTo(bx - 4, by + 5); ctx.lineTo(bx - 4, by - 1); ctx.lineTo(bx - 6, by - 1); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else if (b.type === 'cop') {
        const flash = Math.sin(t * 10 + (b.phase || 0)) > 0;
        ctx.fillStyle = flash ? '#ff4b5c' : '#4d8dff'; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(bx, by, b.size || 3.4, 0, TAU); ctx.fill(); ctx.shadowBlur = 0;
      } else if (b.type === 'dot') {
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(bx, by, b.size || 3, 0, TAU); ctx.fill();
        if (b.ring) { ctx.strokeStyle = rgba(col, 0.5); ctx.lineWidth = 1.3; ctx.beginPath(); ctx.arc(bx, by, (b.size || 3) + 2.5, 0, TAU); ctx.stroke(); }
      } else if (b.type === 'label') {
        ctx.fillStyle = col; ctx.font = `900 ${b.size || 9}px Lato, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(b.text, bx, by);
      }
    }
    // Player arrow at the map center (clamped by crop near borders).
    const originX = sx / s, originY = sy / s;
    const cx = clamp((px - originX) * k, 10, size - 10), cy = clamp((py - originY) * k, 10, size - 10);
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(heading + Math.PI / 2);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#1a0b2e'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(0, -8.5); ctx.lineTo(6.5, 6.5); ctx.lineTo(0, 3.5); ctx.lineTo(-6.5, 6.5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // Edge fade + gloss.
    const vg = ctx.createRadialGradient(R, R, R * 0.62, R, R, R);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(5, 2, 14, 0.5)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }
}
