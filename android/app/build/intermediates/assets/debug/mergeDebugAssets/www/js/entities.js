// Vehicle specs, weapons, and vector-drawn characters/vehicles.
import { TAU, clamp, lerp, roundRect, shade, mulberry32 } from './utils.js';

export const WEAPONS = [
  { id: 'pistol', name: 'PISTOL', mag: 12, reserve: Infinity, reserveStart: Infinity, rate: 0.22, reload: 1.15, dmg: 26, spread: 0.035, speed: 1700, range: 780, pellets: 1, kick: 1.2, sfx: 'pistol' },
  { id: 'smg', name: 'MICRO SMG', mag: 30, reserveStart: 180, rate: 0.075, reload: 1.55, dmg: 15, spread: 0.075, speed: 1850, range: 720, pellets: 1, kick: 0.65, sfx: 'smg' },
  { id: 'shotgun', name: 'SHOTGUN', mag: 6, reserveStart: 36, rate: 0.72, reload: 1.9, dmg: 17, spread: 0.17, speed: 1500, range: 470, pellets: 7, kick: 3.4, sfx: 'shotgun' },
];

export const VEHICLE_SPECS = {
  sedan: { name: 'Sedan', w: 88, h: 44, accel: 350, max: 440, turn: 2.65, brake: 760, mass: 1.0, hp: 110 },
  sports: { name: 'Sports Coupe', w: 92, h: 44, accel: 450, max: 560, turn: 2.95, brake: 860, mass: 0.92, hp: 95 },
  super: { name: 'Vice GT', w: 96, h: 46, accel: 530, max: 665, turn: 3.15, brake: 900, mass: 0.88, hp: 88 },
  suv: { name: 'SUV', w: 100, h: 50, accel: 315, max: 425, turn: 2.35, brake: 760, mass: 1.3, hp: 145 },
  taxi: { name: 'Taxi', w: 90, h: 45, accel: 350, max: 450, turn: 2.65, brake: 760, mass: 1.0, hp: 110 },
  van: { name: 'Courier Van', w: 108, h: 52, accel: 280, max: 392, turn: 2.25, brake: 720, mass: 1.42, hp: 170 },
  pickup: { name: 'Pickup', w: 98, h: 48, accel: 325, max: 430, turn: 2.45, brake: 760, mass: 1.22, hp: 132 },
  police: { name: 'VCPD Cruiser', w: 96, h: 46, accel: 475, max: 590, turn: 3.05, brake: 900, mass: 1.18, hp: 150 },
};

export const CAR_COLORS = [
  '#ff4fa3', '#38e8e0', '#ffd23f', '#ff8b3d', '#9a6bff', '#9cf05a', '#ff4b5c',
  '#f4f1ea', '#3d8bff', '#1fc7b6', '#f5c451', '#b8bec9', '#ff7c6b', '#2c2b3d', '#ee6fa6',
];

let nextCarId = 1;
export function makeVehicle(type, x, y, angle = 0, color = null, extra = {}) {
  const spec = VEHICLE_SPECS[type] || VEHICLE_SPECS.sedan;
  return {
    id: nextCarId++, type, spec, x, y, angle, vx: 0, vy: 0, color: color || CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)],
    hp: spec.hp, maxHp: spec.hp, mode: 'parked', driver: null, wantedFor: null,
    throttle: 0, steer: 0, handbrake: false, brakeLight: false, wreck: false, siren: false,
    collisionCooldown: 0, stuck: 0, damageSmoke: 0, radio: Math.floor(Math.random() * 3), special: null,
    wheelSpin: 0, explodeTimer: 0, spawnGrace: 0, ...extra,
  };
}

const rndCol = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const PED_SHIRTS = ['#ff6ca8', '#54d7cf', '#ffd166', '#f2eee4', '#b58cff', '#ff8d5c', '#7ee081', '#5e9cff', '#ff5b6e', '#e7c6a5', '#f7b7dd', '#2d2a45'];
export const PED_PANTS = ['#2d3142', '#3c4a68', '#6c5c4d', '#e8dcc8', '#352c52', '#1f2a36', '#857a6e', '#2f4d5c'];
export const PED_SKINS = ['#f2c7a5', '#d99a6c', '#9c6a48', '#6f4a32', '#f7d7bd', '#b77c55', '#e3b18a'];
export const PED_HAIRS = ['#211a1d', '#433026', '#8a5a30', '#d9b56b', '#6d6a7c', '#1b1725', '#c0413f'];

export function drawVehicleShadow(ctx, car) {
  const { w, h } = car.spec;
  ctx.save();
  ctx.translate(car.x + 7, car.y + 9); ctx.rotate(car.angle);
  roundRect(ctx, -w / 2, -h / 2, w, h, 14);
  ctx.fillStyle = 'rgba(8, 5, 20, 0.34)'; ctx.fill();
  ctx.restore();
}

export function drawVehicle(ctx, car, time) {
  const { w, h } = car.spec;
  const c = car.color;
  ctx.save();
  ctx.translate(car.x, car.y); ctx.rotate(car.angle);
  const wreck = car.wreck;

  // Wheels.
  const wheelCol = '#14131c';
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ctx.save();
      ctx.translate(sx * w * 0.29, sy * (h / 2 - 1.5));
      if (sx > 0) ctx.rotate((car.steer || 0) * 0.45);
      roundRect(ctx, -9, -4.2, 18, 8.4, 3.2); ctx.fillStyle = wheelCol; ctx.fill();
      ctx.fillStyle = '#3c3b4a'; ctx.fillRect(-3, -4.2, 5, 8.4);
      ctx.restore();
    }
  }

  // Lower chassis / bumpers.
  roundRect(ctx, -w / 2 - 2, -h / 2 + 2, w + 4, h - 4, 10); ctx.fillStyle = wreck ? '#1b1a21' : '#1f1e2a'; ctx.fill();

  // Body.
  if (wreck) {
    roundRect(ctx, -w / 2, -h / 2, w, h, 13); ctx.fillStyle = '#2a2830'; ctx.fill();
    ctx.strokeStyle = '#121117'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = 'rgba(120, 114, 130, 0.4)';
    ctx.beginPath(); ctx.ellipse(-w * 0.1, 0, w * 0.2, h * 0.28, 0.2, 0, TAU); ctx.fill();
    ctx.restore(); return;
  }
  const bodyGrad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  bodyGrad.addColorStop(0, shade(c, 0.28)); bodyGrad.addColorStop(0.32, c); bodyGrad.addColorStop(0.75, shade(c, -0.08)); bodyGrad.addColorStop(1, shade(c, -0.32));
  roundRect(ctx, -w / 2, -h / 2, w, h, 13); ctx.fillStyle = bodyGrad; ctx.fill();
  ctx.strokeStyle = 'rgba(18, 10, 30, 0.62)'; ctx.lineWidth = 1.8; ctx.stroke();

  // Hood / trunk panel lines.
  ctx.strokeStyle = 'rgba(18, 10, 30, 0.28)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(w * 0.22, -h * 0.36); ctx.lineTo(w * 0.22, h * 0.36); ctx.moveTo(-w * 0.27, -h * 0.38); ctx.lineTo(-w * 0.27, h * 0.38); ctx.stroke();

  // Gloss highlight strip.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  roundRect(ctx, -w * 0.38, -h / 2 + 3.5, w * 0.55, 3.2, 2); ctx.fill();

  // Type-specific body work.
  if (car.type === 'super' || car.type === 'sports') {
    // Racing stripes.
    ctx.fillStyle = car.type === 'super' ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.42)';
    if (car.type === 'super') {
      ctx.fillRect(-w / 2 + 2, -h * 0.18, w - 4, 3.4); ctx.fillRect(-w / 2 + 2, h * 0.18 - 3.4, w - 4, 3.4);
    } else {
      ctx.fillRect(w * 0.2, -h * 0.09, w * 0.29, h * 0.18);
    }
    // Rear wing.
    ctx.fillStyle = shade(c, -0.42);
    roundRect(ctx, -w / 2 - 4, -h / 2 + 3, 9, h - 6, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.2; ctx.stroke();
    // Side intakes.
    ctx.fillStyle = 'rgba(14, 12, 26, 0.55)';
    roundRect(ctx, -w * 0.22, -h / 2 + 2, w * 0.12, 4, 2); ctx.fill();
    roundRect(ctx, -w * 0.22, h / 2 - 6, w * 0.12, 4, 2); ctx.fill();
  } else if (car.type === 'taxi') {
    ctx.fillStyle = 'rgba(20, 16, 30, 0.72)';
    ctx.save(); ctx.translate(-2, -h / 2 + 1); roundRect(ctx, -15, -4, 30, 8, 3); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(-w / 2 + 3, 0, 10, 4);
    // checker strip.
    for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#1a1822' : '#fff'; ctx.fillRect(-w * 0.15 + i * 5, -h / 2 + 4, 5, 3); }
  } else if (car.type === 'police') {
    ctx.fillStyle = '#f3f1ec'; roundRect(ctx, w * 0.2, -h / 2 + 2.2, w * 0.2, h - 4.4, 4); ctx.fill();
    ctx.fillStyle = '#f3f1ec'; roundRect(ctx, -w / 2 + 1.5, -h / 2 + 2.2, w * 0.13, h - 4.4, 4); ctx.fill();
    ctx.fillStyle = '#2c5fbf'; ctx.fillRect(-w * 0.25, -h / 2 + 2, 5, h - 4);
    // Light bar.
    const t = time * 12;
    const onA = Math.floor(t) % 2 === 0;
    roundRect(ctx, -10, -h * 0.37, 22, h * 0.74, 4); ctx.fillStyle = '#151522'; ctx.fill();
    ctx.save(); ctx.shadowBlur = 14;
    ctx.fillStyle = onA ? '#ff3b55' : '#4d7dff'; ctx.shadowColor = ctx.fillStyle;
    roundRect(ctx, -8, -h * 0.35, 9, h * 0.34, 2); ctx.fill();
    ctx.fillStyle = onA ? '#4d7dff' : '#ff3b55'; ctx.shadowColor = ctx.fillStyle;
    roundRect(ctx, -8, h * 0.01, 9, h * 0.34, 2); ctx.fill();
    ctx.restore();
  } else if (car.type === 'van') {
    // Cargo panel seams and roof rack.
    ctx.strokeStyle = 'rgba(15, 10, 28, 0.32)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-w * 0.08, -h * 0.42); ctx.lineTo(-w * 0.08, h * 0.42); ctx.moveTo(w * 0.17, -h * 0.4); ctx.lineTo(w * 0.17, h * 0.4); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; roundRect(ctx, -w * 0.38, -h * 0.24, w * 0.23, 4, 2); ctx.fill();
    if (car.special === 'courier') {
      ctx.fillStyle = '#fff6e8'; ctx.font = "900 9px Lato, Arial, sans-serif"; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.save(); ctx.rotate(Math.PI / 2); ctx.fillText('VICE POST', 0, -w * 0.24); ctx.restore();
    }
  } else if (car.type === 'pickup') {
    ctx.fillStyle = 'rgba(16, 14, 26, 0.66)';
    roundRect(ctx, -w * 0.46, -h / 2 + 5, w * 0.32, h - 10, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.2;
    for (let i = 1; i < 4; i++) { const x = -w * 0.46 + i * w * 0.32 / 4; ctx.beginPath(); ctx.moveTo(x, -h / 2 + 6); ctx.lineTo(x, h / 2 - 6); ctx.stroke(); }
  } else if (car.type === 'suv') {
    // Roof rails.
    ctx.fillStyle = '#25242f'; roundRect(ctx, -w * 0.23, -h * 0.38, w * 0.36, 4, 2); ctx.fill(); roundRect(ctx, -w * 0.23, h * 0.38 - 4, w * 0.36, 4, 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; roundRect(ctx, -w * 0.2, -h * 0.2, w * 0.3, 3, 1.5); ctx.fill();
  }

  // Cabin / glass.
  const cabX = car.type === 'van' ? w * 0.23 : car.type === 'pickup' ? w * 0.1 : -w * 0.035;
  const cabW = car.type === 'van' ? w * 0.22 : car.type === 'pickup' ? w * 0.28 : w * 0.37;
  // Glass greenhouse.
  ctx.fillStyle = '#1a2940';
  ctx.beginPath();
  ctx.moveTo(cabX - cabW / 2 - 5, -h * 0.36); ctx.lineTo(cabX + cabW / 2 + 6, -h * 0.3);
  ctx.lineTo(cabX + cabW / 2 + 6, h * 0.3); ctx.lineTo(cabX - cabW / 2 - 5, h * 0.36); ctx.closePath(); ctx.fill();
  // Windshield / rear glass reflections.
  const glassGrad = ctx.createLinearGradient(cabX, -h / 2, cabX + cabW, h / 2);
  glassGrad.addColorStop(0, '#8fd7ef'); glassGrad.addColorStop(0.35, '#2c4a6e'); glassGrad.addColorStop(0.7, '#16253d'); glassGrad.addColorStop(1, '#3b6a90');
  roundRect(ctx, cabX - cabW / 2 + 1, -h * 0.29, cabW - 2, h * 0.58, 5); ctx.fillStyle = glassGrad; ctx.fill();
  // Roof panel.
  roundRect(ctx, cabX - cabW * 0.26, -h * 0.25, cabW * 0.55, h * 0.5, 4);
  ctx.fillStyle = car.type === 'taxi' ? '#f7c531' : car.type === 'police' ? '#f2f0eb' : shade(c, 0.12); ctx.fill();
  ctx.strokeStyle = 'rgba(12, 8, 24, 0.4)'; ctx.lineWidth = 1.2; ctx.stroke();
  // Windshield shine.
  ctx.strokeStyle = 'rgba(210, 244, 255, 0.5)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(cabX + cabW * 0.34, -h * 0.23); ctx.lineTo(cabX + cabW * 0.24, h * 0.08); ctx.stroke();

  // Side mirrors.
  ctx.fillStyle = shade(c, -0.2);
  roundRect(ctx, cabX + cabW * 0.3, -h / 2 - 3.5, 7, 4.5, 2); ctx.fill();
  roundRect(ctx, cabX + cabW * 0.3, h / 2 - 1, 7, 4.5, 2); ctx.fill();

  // Lights.
  ctx.fillStyle = '#fff6c9';
  roundRect(ctx, w / 2 - 5, -h / 2 + 5, 5.5, 9, 2.5); ctx.fill();
  roundRect(ctx, w / 2 - 5, h / 2 - 14, 5.5, 9, 2.5); ctx.fill();
  ctx.fillStyle = car.brakeLight ? '#ff3648' : '#b3202f';
  roundRect(ctx, -w / 2 - 0.5, -h / 2 + 5, 4.5, 9, 2); ctx.fill();
  roundRect(ctx, -w / 2 - 0.5, h / 2 - 14, 4.5, 9, 2); ctx.fill();
  if (car.brakeLight) {
    ctx.save(); ctx.shadowColor = '#ff3648'; ctx.shadowBlur = 10; ctx.fillStyle = '#ff6a76';
    ctx.fillRect(-w / 2, -h / 2 + 6, 3, 7); ctx.fillRect(-w / 2, h / 2 - 13, 3, 7); ctx.restore();
  }

  // Damage tint.
  if (car.hp < car.maxHp * 0.45) {
    ctx.fillStyle = 'rgba(20, 14, 26, 0.22)'; roundRect(ctx, -w / 2, -h / 2, w, h, 13); ctx.fill();
  }
  ctx.restore();
}

// Human figure drawn from above / slight 3/4. Facing along +X.
export function drawPerson(ctx, p) {
  const kind = p.kind || 'ped';
  const s = p.scale || 1;
  const a = p.walk || 0;
  const moving = p.movingAmt === undefined ? 1 : p.movingAmt;
  const swing = Math.sin(a) * 4.2 * moving;
  let shirt = p.shirt, pants = p.pants, skin = p.skin, hair = p.hair;
  if (kind === 'player') { shirt = '#f2f0ea'; pants = '#252438'; skin = '#d99a6c'; hair = '#22171c'; }
  if (kind === 'cop') { shirt = '#263868'; pants = '#1b2746'; skin = p.skin || '#e3b18a'; hair = '#20222c'; }
  if (kind === 'enemy') { shirt = p.shirt || '#5a1f33'; pants = '#1c1a22'; skin = p.skin || '#9c6a48'; hair = '#16131a'; }
  ctx.save();
  ctx.translate(p.x, p.y);
  // Shadow (in world orientation, offset down-right).
  ctx.fillStyle = 'rgba(8, 5, 20, 0.32)';
  ctx.beginPath(); ctx.ellipse(5 * s, 6 * s, 13 * s, 9 * s, 0.2, 0, TAU); ctx.fill();
  ctx.rotate(p.angle);

  // Legs / feet (visible under torso from above, slightly behind).
  ctx.fillStyle = shade(pants, -0.25);
  roundRect(ctx, -9 * s + swing * 0.7, -7.2 * s, 12 * s, 5.2 * s, 2.6 * s); ctx.fill();
  roundRect(ctx, -9 * s - swing * 0.7, 2 * s, 12 * s, 5.2 * s, 2.6 * s); ctx.fill();
  ctx.fillStyle = '#ece9e4';
  roundRect(ctx, 2 * s + swing * 0.7, -7 * s, 4.6 * s, 4.8 * s, 2 * s); ctx.fill();
  roundRect(ctx, 2 * s - swing * 0.7, 2 * s, 4.6 * s, 4.8 * s, 2 * s); ctx.fill();

  // Back arm / free arm.
  const armAng = kind === 'player' || kind === 'cop' || kind === 'enemy' ? 0.22 : swing * 0.09;
  // Torso: shoulders wide across Y, depth along X.
  const torsoGrad = ctx.createLinearGradient(-9 * s, -12 * s, 9 * s, 12 * s);
  torsoGrad.addColorStop(0, shade(shirt, 0.22)); torsoGrad.addColorStop(0.55, shirt); torsoGrad.addColorStop(1, shade(shirt, -0.28));
  roundRect(ctx, -9 * s, -12.5 * s, 20 * s, 25 * s, 9 * s); ctx.fillStyle = torsoGrad; ctx.fill();
  ctx.strokeStyle = 'rgba(10, 8, 22, 0.45)'; ctx.lineWidth = 1.4; ctx.stroke();

  if (kind === 'player') {
    // Varsity jacket trim: pink/teal stripes and collar.
    ctx.fillStyle = '#ff4fa3'; roundRect(ctx, -1 * s, -12.5 * s, 4.2 * s, 25 * s, 2 * s); ctx.fill();
    ctx.fillStyle = '#5ff5e3'; roundRect(ctx, -7.5 * s, -11.5 * s, 2.4 * s, 23 * s, 1.2 * s); ctx.fill();
    ctx.fillStyle = '#1d1b2c'; roundRect(ctx, 3 * s, -3.4 * s, 7 * s, 6.8 * s, 2.2 * s); ctx.fill();
  } else if (kind === 'cop') {
    ctx.fillStyle = '#f6d34e'; roundRect(ctx, 2 * s, -11 * s, 2.8 * s, 6 * s, 1 * s); ctx.fill();
    ctx.fillStyle = '#0f1a36'; roundRect(ctx, -5 * s, -11.5 * s, 5 * s, 23 * s, 2 * s); ctx.fill();
    ctx.fillStyle = '#8fd0ff'; roundRect(ctx, -2 * s, -2 * s, 2.6 * s, 4 * s, 1 * s); ctx.fill();
  } else if (kind === 'enemy') {
    ctx.fillStyle = '#ffb347'; roundRect(ctx, 2.2 * s, -11 * s, 2.6 * s, 22 * s, 1.2 * s); ctx.fill();
    ctx.fillStyle = '#2a0f19'; roundRect(ctx, -5 * s, -10 * s, 9 * s, 20 * s, 3 * s); ctx.fill();
  } else {
    // Casual outfits: dress or tee.
    if (p.dress) { ctx.fillStyle = shade(p.shirt, -0.1); roundRect(ctx, -11 * s, -11 * s, 23 * s, 22 * s, 11 * s); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; roundRect(ctx, -6 * s, -9 * s, 3.5 * s, 18 * s, 1.5 * s); ctx.fill();
  }

  // Arms.
  ctx.fillStyle = shirt;
  roundRect(ctx, 1 * s, -15.5 * s, 12 * s, 5.2 * s, 2.6 * s); ctx.fill();
  roundRect(ctx, 1 * s, 10.3 * s, 12 * s, 5.2 * s, 2.6 * s); ctx.fill();
  // Hands.
  ctx.fillStyle = skin;
  roundRect(ctx, 11.5 * s, -15 * s, 4.4 * s, 4.4 * s, 2 * s); ctx.fill();
  roundRect(ctx, 11.5 * s, 10.6 * s, 4.4 * s, 4.4 * s, 2 * s); ctx.fill();

  // Weapon in forward arm (except casual pedestrians).
  if (kind === 'player' || kind === 'cop' || kind === 'enemy') {
    ctx.fillStyle = '#15141d';
    roundRect(ctx, 11 * s, -1.2 * s, 17 * s, 4 * s, 1.6 * s); ctx.fill();
    ctx.fillStyle = '#38384a'; ctx.fillRect(15 * s, -1.4 * s, 7 * s, 1.2 * s);
    ctx.fillStyle = '#0e0d14'; roundRect(ctx, 12.5 * s, 1.8 * s, 6 * s, 3 * s, 1 * s); ctx.fill();
  }

  // Head (slightly forward, hair cap + face nub).
  ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(4.2 * s, 0, 7.4 * s, 0, TAU); ctx.fill();
  ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(2.7 * s, 0, 7.3 * s, 0, TAU); ctx.fill();
  if (kind === 'cop') {
    ctx.fillStyle = '#162447'; ctx.beginPath(); ctx.arc(2.8 * s, 0, 7.6 * s, 0, TAU); ctx.fill();
    ctx.fillStyle = '#f6d34e'; ctx.beginPath(); ctx.arc(2.2 * s, 0, 2 * s, 0, TAU); ctx.fill();
  } else if (kind === 'player') {
    ctx.fillStyle = '#22171c'; ctx.beginPath(); ctx.ellipse(1.6 * s, 0, 6.6 * s, 8 * s, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff4fa3'; roundRect(ctx, -4.5 * s, -7.6 * s, 3.6 * s, 15.2 * s, 1.5 * s); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.beginPath(); ctx.arc(4.8 * s, 0, 2.6 * s, 0, TAU); ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.arc(3.2 * s, -2 * s, 2.6 * s, 0, TAU); ctx.fill();
  }
  if (p.flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,255,255,${clamp(p.flash, 0, 1) * 0.7})`;
    ctx.beginPath(); ctx.arc(2 * s, 0, 15 * s, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

export function randomPedLook() {
  return {
    shirt: rndCol(PED_SHIRTS), pants: rndCol(PED_PANTS), skin: rndCol(PED_SKINS), hair: rndCol(PED_HAIRS),
    dress: Math.random() < 0.35, scale: 0.86 + Math.random() * 0.22,
  };
}
