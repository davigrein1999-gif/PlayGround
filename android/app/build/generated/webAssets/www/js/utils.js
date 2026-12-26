// Shared math, RNG and storage helpers for GTA VI: Afterglow.
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => clamp((v - a) / (b - a), 0, 1);
export const smoothstep = (a, b, v) => { const t = invLerp(a, b, v); return t * t * (3 - 2 * t); };
export const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
export const dist2 = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; };
export const len = (x, y) => Math.hypot(x, y);
export const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const chance = (p) => Math.random() < p;
export function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
export function approachAngle(a, b, maxStep) {
  const d = angleDiff(a, b);
  if (Math.abs(d) <= maxStep) return b;
  return a + Math.sign(d) * maxStep;
}
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}
export function angleLerp(a, b, lambda, dt) {
  return a + angleDiff(a, b) * (1 - Math.exp(-lambda * dt));
}
export function formatMoney(v) {
  return Math.round(v).toLocaleString('en-US');
}
export function formatDist(px) {
  const m = Math.max(0, Math.round(px / 5.5));
  return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m';
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
export function shade(hex, amt) {
  const [r, g, b] = hexToRgb(hex);
  const f = (v) => clamp(Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)), 0, 255);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
export function timeString(hours) {
  const h24 = ((hours % 24) + 24) % 24;
  const h = Math.floor(h24);
  const m = Math.floor((h24 - h) * 60);
  const ap = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${ap}`;
}
export function time24(hours) {
  const h24 = ((hours % 24) + 24) % 24;
  const h = Math.floor(h24);
  const m = Math.floor((h24 - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
export function pointInRect(px, py, r) {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}
export function circleRectResolve(px, py, radius, r) {
  // Returns push vector {x,y,depth} to move circle out of rectangle, or null.
  const nx = clamp(px, r.x, r.x + r.w);
  const ny = clamp(py, r.y, r.y + r.h);
  let dx = px - nx, dy = py - ny;
  let d2 = dx * dx + dy * dy;
  if (d2 >= radius * radius) return null;
  if (d2 > 0.0001) {
    const d = Math.sqrt(d2);
    return { x: dx / d, y: dy / d, depth: radius - d, nx, ny };
  }
  // Center is inside the rectangle: push out through nearest edge.
  const left = px - r.x, right = r.x + r.w - px, top = py - r.y, bottom = r.y + r.h - py;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { x: -1, y: 0, depth: left + radius, nx: r.x, ny: py };
  if (m === right) return { x: 1, y: 0, depth: right + radius, nx: r.x + r.w, ny: py };
  if (m === top) return { x: 0, y: -1, depth: top + radius, nx: px, ny: r.y };
  return { x: 0, y: 1, depth: bottom + radius, nx: px, ny: r.y + r.h };
}
export function segmentRect(x1, y1, x2, y2, r) {
  // Cheap ray/AABB slab test. Returns true if segment intersects rectangle.
  const dx = x2 - x1, dy = y2 - y1;
  let tmin = 0, tmax = 1;
  for (let i = 0; i < 2; i++) {
    const p = i === 0 ? x1 : y1, d = i === 0 ? dx : dy;
    const lo = i === 0 ? r.x : r.y, hi = i === 0 ? r.x + r.w : r.y + r.h;
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; }
    else {
      let t1 = (lo - p) / d, t2 = (hi - p) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
  }
  return true;
}

const SAVE_KEY = 'gta-vi-afterglow-save-v2';
export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || data.version !== 2) return null;
    return data;
  } catch { return null; }
}
export function writeSave(data) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ...data, version: 2, savedAt: Date.now() })); return true; }
  catch { return false; }
}
export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch {}
}
