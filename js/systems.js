// Gameplay systems mixed into the Game prototype (driving, AI, combat, wanted level, interactions).
import {
  WORLD, ROAD_XS, ROAD_YS, LANE, LANDMARKS, surfaceAt, pointInWater, collidesSolids, rayBlocked,
  roadPath, nearestNode, mulberry32, intersectionPoint,
} from './world.js';
import {
  CHAPTERS, START_TIME, FINAL_SECONDS, createCar, createPlayerCarStinger, makeLoopRoute, carSpec,
  makeStashGoonPoints, bankGoonPoints, marinaGoonPoints, serializeCar, deserializeCar,
} from './state.js';
import { characterStats, characterDef, nextCharacterId, CHARACTERS } from './characters.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const norm = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
// Distance from a point to a line segment (used for swept bullet collision so fast shots never tunnel).
const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
};
const rand = (a, b) => a + Math.random() * (b - a);

const TRAFFIC_NAMES = ['Vapid Sedan', 'Bravado Gauntlet', 'Declasse Sabre', 'Albany Emperor', 'Pfister Comet', 'Karin Intruder', 'Dinka Blista'];
const SHIRTS = ['#d6355a', '#9d3a52', '#b5503d', '#6f3a7d', '#c2414a'];
const SKINS = ['#c98e5a', '#a56c42', '#e1af7c', '#8b5a3a'];

function carBlockedAt(game, x, y, angle, car) {
  const off = (car.len || 92) * 0.27;
  const r = (car.wid || 46) * 0.4;
  const fx = Math.cos(angle), fy = Math.sin(angle);
  for (const o of [off, 0, -off]) {
    const px = x + fx * o, py = y + fy * o;
    if (pointInWater(px, py)) return true;
    if (collidesSolids(px, py, r, game.world.solids)) return true;
  }
  return false;
}

function trafficRng(game) {
  if (!game._trafficRng) game._trafficRng = mulberry32(90210 + game.runSeed * 13);
  return game._trafficRng;
}

export const systems = {
  // =====================================================================
  //  POSITION HELPERS
  // =====================================================================
  playerPos() {
    const c = this.player.car;
    if (this.player.mode === 'car' && c) return { x: c.x, y: c.y, vx: c.vx || 0, vy: c.vy || 0, angle: c.angle };
    return { x: this.player.x, y: this.player.y, vx: 0, vy: 0, angle: this.player.angle };
  },
  playerCarSpeed() {
    const c = this.player.car;
    return c ? Math.hypot(c.vx || 0, c.vy || 0) : 0;
  },

  // =====================================================================
  //  PLAYABLE LEADS — LUCIA & JASON
  // =====================================================================
  activeCharacter() {
    if (!this.character || !CHARACTERS[this.character]) this.character = 'lucia';
    return CHARACTERS[this.character];
  },
  charStats() {
    return characterStats(this.activeCharacter().id);
  },
  selectCharacter(id, opts = {}) {
    if (!CHARACTERS[id]) return;
    this.character = id;
    try { localStorage.setItem('vice-run-character', id); } catch (e) { /* ignore */ }
    if (this.ui) this.ui.syncCharacter();
    if (!opts.silent && this.state === 'playing') this.switchCharacter(id);
  },
  switchCharacter(forceId) {
    if (this.state !== 'playing' && this.state !== 'paused') return false;
    const next = forceId || nextCharacterId(this.activeCharacter().id);
    if (next === this.character) return false;
    const from = this.activeCharacter();
    this.character = next;
    const to = this.activeCharacter();
    try { localStorage.setItem('vice-run-character', next); } catch (e) { /* ignore */ }
    const pp = this.playerPos();
    this.ringParticles(pp.x, pp.y, to.color, 64);
    this.sparkBurst(pp.x, pp.y, 12, to.color, 190);
    this.addFloater(pp.x, pp.y - 50, `${to.name} TAKES OVER`, to.color);
    this.audio.sfx('interact');
    this.toast(`${to.name} · ${to.role} — ${to.perk}`, to.color);
    if (this.ui) this.ui.syncCharacter();
    // brief flavour line from the lead stepping in
    if (this.state === 'playing' && this.phase === 'play') {
      const lines = {
        lucia: ["I've got the wheel. Keep up.", "My turn — hold on tight.", "Lucia's driving now. Watch the paint."],
        jason: ["I'm up. Let's make it loud.", "Jason's got it from here.", "Hands steady. Trigger's mine."],
      };
      const arr = lines[to.id] || lines.lucia;
      this.comms(to.name, arr[Math.floor(Math.random() * arr.length)], to.color);
    }
    void from;
    return true;
  },

  // =====================================================================
  //  SETUP / CHAPTER LIFECYCLE
  // =====================================================================
  forceWanted(n, opts = {}) {
    n = clamp(Math.round(n), 0, 5);
    const prev = this.wanted;
    this.wanted = n;
    if (n === 0) { this.evasion = 0; this.heatHold = 0; this.retireAllCops(); }
    else if (n > prev) {
      this.heatHold = opts.hold ?? 1.0; this.evasion = 0;
      if (!opts.silent) {
        this.sfx('wanted');
        this.toast(`WANTED LEVEL ${'★'.repeat(n)}`, '#ff6a86');
      }
    }
  },
  retireAllCops() {
    for (const c of this.cars) if (c.role === 'cop') { c.retiring = true; c.fireCd = 99; }
  },
  setObjective(text, sub, target) {
    this.objective = { text, sub: sub || '' };
    if (target !== undefined) this.objectiveTarget = target;
  },
  comms(speaker, text, color) { this.ui.comms(speaker, text, color || '#ff79b0'); },
  toast(text, color) { this.ui.toast(text, color || '#ffd45a'); },
  sfx(name) { this.audio.sfx(name); },
  updateBoss(label, frac) { this.bossInfo = { label, frac: clamp(frac, 0, 1) }; },
  hideBoss() { this.bossInfo = null; },
  updateProgress(label, frac) { this.progressInfo = { label, frac: clamp(frac, 0, 1) }; },
  hideProgress() { this.progressInfo = null; },

  ensurePlayerCar() {
    if (this.player.car) return;
    // The valet brought a replacement to the nearest intersection (used between chapters).
    const p = this.playerPos();
    const node = nearestNode(p.x, p.y);
    const c = createPlayerCarStinger();
    c.x = ROAD_XS[node.i] + LANE; c.y = ROAD_YS[node.j] + (ROAD_YS[node.j] > p.y ? -LANE : LANE) * 0;
    c.y = ROAD_YS[node.j];
    if (carBlockedAt(this, c.x, c.y, 0, c)) { c.x = ROAD_XS[node.i]; c.y = ROAD_YS[node.j]; }
    c.angle = Math.atan2(p.y - c.y, p.x - c.x) || 0;
    this.player.car = c; this.player.mode = 'car';
    this.player.x = c.x; this.player.y = c.y;
    this.spawnTrafficAround(4, true);
  },

  clearTransient() {
    this.cars = this.cars.filter(c => c.role === 'traffic');
    this.goons = []; this.bullets = []; this.pickups = [];
    this.objectiveTarget = null; this.objective = { text: '', sub: '' };
    this.boss = null; this.bossInfo = null; this.progressInfo = null;
    this.sirenLevel = 0;
  },

  makeCheckpoint(i) {
    return {
      chapter: i, timeLeft: this.timeLeft, money: this.money, wanted: this.wanted,
      health: this.player.health, mode: this.player.mode, px: this.player.x, py: this.player.y, pAngle: this.player.angle,
      car: this.player.mode === 'car' ? serializeCar(this.player.car) : null,
      kills: this.kills, wrecks: this.wrecks, chaptersDone: this.chaptersDone,
    };
  },
  restoreCheckpoint(cp) {
    this.timeLeft = cp.timeLeft; this.money = cp.money; this.wanted = cp.wanted;
    this.player.health = cp.health; this.player.mode = cp.mode;
    this.player.x = cp.px; this.player.y = cp.py; this.player.angle = cp.pAngle;
    this.player.car = cp.car ? deserializeCar(cp.car) : null;
    this.kills = cp.kills; this.wrecks = cp.wrecks; this.chaptersDone = cp.chaptersDone;
    this.evasion = 0; this.heatHold = 0; this.finalDeadline = 0;
    this.player.lastDamageT = 99; this.player.fireCd = 0;
    this.spawnCopT = 0.2; this.boss = null; this.bossInfo = null; this.progressInfo = null;
  },

  // =====================================================================
  //  TRAFFIC CREATION & UPDATES
  // =====================================================================
  spawnTraffic(force = false, awayFrom = 700) {
    const rng = trafficRng(this);
    for (let tries = 0; tries < 24; tries++) {
      const spanI = 1 + Math.floor(rng() * 2), spanJ = 1 + Math.floor(rng() * 2);
      const a = Math.floor(rng() * (ROAD_XS.length - spanI));
      const b = Math.floor(rng() * (ROAD_YS.length - spanJ));
      const route = makeLoopRoute(a, b, spanI, spanJ, rng);
      const start = route[0], next = route[1];
      const p = this.playerPos();
      // Never drop traffic on top of the player; keep a clear bubble around the camera/hero car.
      if (dist(start.x, start.y, p.x, p.y) < (force ? 280 : awayFrom)) continue;
      if (!force && this.copsCloseTo(start.x, start.y, 220)) continue;
      const angle = Math.atan2(next.y - start.y, next.x - start.x);
      if (carBlockedAt(this, start.x, start.y, angle, { len: 92, wid: 46 })) continue;
      const r = rng();
      const kind = r < 0.14 ? 'van' : 'traffic';
      const spec = carSpec(kind);
      const taxi = kind === 'traffic' && rng() < 0.12;
      const c = createCar({
        kind, role: 'traffic', name: taxi ? 'Vice Cab' : TRAFFIC_NAMES[Math.floor(rng() * TRAFFIC_NAMES.length)],
        x: start.x, y: start.y, angle, color: taxi ? '#ffc83d' : undefined, seed: rng() * 10,
        maxHealth: 65, health: 65, baseSpeed: 98 + rng() * 52, taxi,
      });
      c.len = spec.len; c.wid = spec.wid;
      c.waypoints = route; c.wp = 1; c.speed = c.baseSpeed * 0.7; c.vx = Math.cos(angle) * c.speed; c.vy = Math.sin(angle) * c.speed;
      this.cars.push(c);
      return c;
    }
    return null;
  },
  spawnTrafficAround(n, force = false, awayFrom = 520) {
    for (let k = 0; k < n; k++) this.spawnTraffic(force, awayFrom);
  },
  copsCloseTo(x, y, r) {
    for (const c of this.cars) if (c.role === 'cop' && !c.dead && dist(c.x, c.y, x, y) < r) return true;
    return false;
  },
  topUpTraffic() {
    let count = 0;
    for (const c of this.cars) if (c.role === 'traffic' && !c.dead) count++;
    if (count < 15) this.spawnTraffic(false, 720);
  },

  // =====================================================================
  //  PLAYER MOVEMENT (CAR + ON FOOT)
  // =====================================================================
  updatePlayerCar(dt) {
    const c = this.player.car; if (!c) return;
    const input = this.input;
    let throttle = (input.down('up') ? 1 : 0) - (input.down('down') ? 1 : 0);
    let steer = (input.down('right') ? 1 : 0) - (input.down('left') ? 1 : 0);
    steer += input.stick.x; throttle += -input.stick.y;
    steer = clamp(steer, -1, 1);
    throttle = clamp(throttle, -1, 1);
    const hand = input.down('brake');
    const stats = this.charStats();
    const surf = surfaceAt(c.x, c.y);
    const surfMul = surf === 'road' || surf === 'pier' ? 1 : surf === 'sand' ? 0.68 : 0.84;
    const gripMul = (surf === 'road' || surf === 'pier' ? 1 : surf === 'sand' ? 0.72 : 0.9) * stats.grip;
    const topSpeed = 388 * surfMul * stats.topSpeed * (c.kind === 'gauntlet' ? 0.94 : c.kind === 'van' ? 0.88 : 1);
    const accel = 590 * surfMul * (0.94 + stats.grip * 0.06);

    let fx = Math.cos(c.angle), fy = Math.sin(c.angle);
    let rx = -fy, ry = fx;
    let vf = (c.vx || 0) * fx + (c.vy || 0) * fy;
    let vl = (c.vx || 0) * rx + (c.vy || 0) * ry;
    const prevVf = vf;

    if (throttle > 0) {
      if (vf < -20) vf += 900 * dt;
      else vf += accel * (1 - clamp(vf / topSpeed, 0, 1) * 0.8) * throttle * dt;
    } else if (throttle < 0) {
      if (vf > 20) vf -= 930 * dt;
      else vf += accel * 0.6 * throttle * dt;
    }
    if (hand) vf *= Math.exp(-2.1 * dt);
    vf *= Math.exp(-(throttle === 0 && !hand ? 0.9 : 0.16) * dt);
    vf = clamp(vf, -150, topSpeed);
    vl *= Math.exp(-(hand ? 1.35 : 7.2 * gripMul) * dt);
    if (hand) vl += steer * Math.abs(vf) * 0.42 * dt;

    const speedFactor = clamp(Math.abs(vf) / 120, 0, 1);
    const highSpeedDamp = 1 - 0.3 * clamp(Math.abs(vf) / topSpeed, 0, 1);
    const turn = steer * (hand ? 3.35 : 2.7) * speedFactor * highSpeedDamp * (vf < 0 ? -1 : 1);
    c.angle += turn * dt;

    fx = Math.cos(c.angle); fy = Math.sin(c.angle); rx = -fy; ry = fx;
    c.vx = fx * vf + rx * vl; c.vy = fy * vf + ry * vl;

    let hit = false;
    const nx = c.x + c.vx * dt;
    if (carBlockedAt(this, nx, c.y, c.angle, c)) { hit = true; c.vx *= -0.28; } else c.x = nx;
    const ny = c.y + c.vy * dt;
    if (carBlockedAt(this, c.x, ny, c.angle, c)) { hit = true; c.vy *= -0.28; } else c.y = ny;

    if (hit) {
      const impact = Math.abs(prevVf);
      c.vx *= 0.55; c.vy *= 0.55;
      if (impact > 85 && this.time - c.lastCrashT > 0.32) {
        c.lastCrashT = this.time;
        this.camera.shake = Math.max(this.camera.shake, Math.min(16, impact * 0.035));
        this.audio.sfx('crash');
        this.damagePlayerCar(Math.min(14, (impact - 60) * 0.04), true);
        const noseX = c.x + fx * c.len * 0.45, noseY = c.y + fy * c.len * 0.45;
        this.sparkBurst(noseX, noseY, 9, '#ffd27a', 220);
      }
    }
    c.speed = Math.hypot(c.vx, c.vy);
    this.player.throttle = throttle;
    this.player.handbrake = hand;

    // Skid marks + tyre smoke while drifting / handbraking
    this.player.skidT = (this.player.skidT || 0) - dt;
    const drifting = (hand && Math.abs(vf) > 95) || (Math.abs(vl) > 70 && Math.abs(vf) > 80);
    if (drifting && this.player.skidT <= 0) {
      this.player.skidT = 0.035;
      const sxp = c.x - fx * c.len * 0.3 + rx * (Math.random() < 0.5 ? 12 : -12);
      const syp = c.y - fy * c.len * 0.3 + ry * (Math.random() < 0.5 ? 12 : -12);
      if (this.player.prevSkid) {
        const p = this.player.prevSkid;
        if (dist(p.x, p.y, sxp, syp) < 90) this.skids.push({ x1: p.x, y1: p.y, x2: sxp, y2: syp, life: 3.6, x: sxp, y: syp });
      }
      this.player.prevSkid = { x: sxp, y: syp };
      this.puffSmoke(sxp, syp, 1, 0.55);
      if (this.skids.length > 170) this.skids.splice(0, 20);
    } else { this.player.prevSkid = null; }
  },

  updatePlayerFoot(dt) {
    const p = this.player, input = this.input;
    let mx = (input.down('right') ? 1 : 0) - (input.down('left') ? 1 : 0) + input.stick.x;
    let my = (input.down('down') ? 1 : 0) - (input.down('up') ? 1 : 0) + input.stick.y;
    const mag = Math.hypot(mx, my);
    if (mag > 1) { mx /= mag; my /= mag; }
    p.moving = mag > 0.12;
    if (p.moving) {
      const sprint = input.down('sprint') ? 1.35 : 1;
      const speed = 218 * sprint * this.charStats().footSpeed;
      const ox = p.x, oy = p.y;
      let nx = p.x + mx * speed * dt;
      if (pointInWater(nx, p.y) || collidesSolids(nx, p.y, 13, this.world.solids)) nx = p.x;
      let ny = p.y + my * speed * dt;
      if (pointInWater(nx, ny) || collidesSolids(nx, ny, 13, this.world.solids)) ny = p.y;
      p.x = nx; p.y = ny;
      if (p.x !== ox || p.y !== oy) p.angle = Math.atan2(my, mx);
    }
  },

  updatePlayer(dt) {
    const p = this.player;
    if (p.mode === 'car' && p.car) this.updatePlayerCar(dt);
    else if (p.mode === 'foot') this.updatePlayerFoot(dt);
    // slow health regen up to 55 when not hit for a while
    p.lastDamageT += dt;
    if (p.health < 55 && p.lastDamageT > 6) p.health = Math.min(55, p.health + 5.5 * dt);
    p.fireCd = Math.max(0, (p.fireCd || 0) - dt);
    if (this.input.down('fire')) this.firePlayer();
  },

  // =====================================================================
  //  AI TRAFFIC + POLICE + RIVALS
  // =====================================================================
  aiCarBlocked(c, x, y, angle) { return carBlockedAt(this, x, y, angle, c); },

  moveAICar(c, dt) {
    const fx = Math.cos(c.angle) * c.speed * dt, fy = Math.sin(c.angle) * c.speed * dt;
    let hit = false;
    if (!this.aiCarBlocked(c, c.x + fx, c.y, c.angle)) c.x += fx; else hit = true;
    if (!this.aiCarBlocked(c, c.x, c.y + fy, c.angle)) c.y += fy; else hit = true;
    c.vx = Math.cos(c.angle) * c.speed; c.vy = Math.sin(c.angle) * c.speed;
    if (hit) {
      c.speed *= 0.5; c.blockedT = (c.blockedT || 0) + dt;
      if (c.blockedT > 1.2) { c.angle += 1.3 * dt; c.speed = 85; c.blockedT = 0.7; }
    } else c.blockedT = Math.max(0, (c.blockedT || 0) - dt * 2);
    return !hit;
  },

  updateTraffic(c, dt) {
    if (c.stunned > 0) {
      c.stunned -= dt;
      const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
      if (!carBlockedAt(this, nx, ny, c.angle, c)) { c.x = nx; c.y = ny; }
      else { c.vx *= -0.2; c.vy *= -0.2; c.stunned = 0; }
      c.vx *= Math.exp(-2.2 * dt); c.vy *= Math.exp(-2.2 * dt);
      c.angle += (c.spin || 0) * dt; c.spin = (c.spin || 0) * Math.exp(-2 * dt);
      c.speed = Math.hypot(c.vx, c.vy);
      if (c.stunned <= 0) {
        c.stunned = 0; c.vx = 0; c.vy = 0;
        if (c.waypoints) {
          let best = 1, bd = 1e9;
          for (let k = 1; k < c.waypoints.length; k++) { const d = dist(c.x, c.y, c.waypoints[k].x, c.waypoints[k].y); if (d < bd) { bd = d; best = k; } }
          c.wp = best;
          const t = c.waypoints[c.wp]; c.angle = Math.atan2(t.y - c.y, t.x - c.x);
          c.speed = c.baseSpeed * 0.5;
        }
      }
      return;
    }
    const route = c.waypoints;
    if (!route || !route.length) return;
    let target = route[c.wp % route.length];
    if (dist(c.x, c.y, target.x, target.y) < 44) { c.wp = (c.wp + 1) % route.length; target = route[c.wp % route.length]; }
    const desired = Math.atan2(target.y - c.y, target.x - c.x);
    const diff = norm(desired - c.angle);
    const turnRate = 3.1;
    c.angle += clamp(diff, -turnRate * dt, turnRate * dt);
    let targetSpeed = c.baseSpeed * (c.panic > 0 ? 1.45 : 1) * (Math.abs(diff) > 0.75 ? 0.42 : Math.abs(diff) > 0.32 ? 0.7 : 1);
    const pc = this.player.car;
    if (pc && this.player.mode === 'car') {
      const dx = pc.x - c.x, dy = pc.y - c.y, dp = Math.hypot(dx, dy);
      const ahead = dx * Math.cos(c.angle) + dy * Math.sin(c.angle);
      if (dp < 135 && ahead > 10) targetSpeed = Math.min(targetSpeed, Math.max(0, (dp - 62) * 2.6));
    }
    c.speed += clamp(targetSpeed - c.speed, -300 * dt, 170 * dt);
    if (c.speed < 2) c.speed = 0;
    this.moveAICar(c, dt);
  },

  updatePursuer(c, dt, cfg) {
    const p = this.playerPos();
    const d = dist(c.x, c.y, p.x, p.y);
    c.think -= dt;
    if (c.think <= 0) {
      c.path = roadPath(c.x, c.y, p.x, p.y);
      c.pathIdx = 1; c.think = 0.85 + Math.random() * 0.45;
    }
    let target = p;
    const seen = d < 540 && !rayBlocked(c.x, c.y, p.x, p.y, this.world.solids, 36);
    if (!seen && c.path && c.path.length) {
      while (c.pathIdx < c.path.length - 1 && dist(c.x, c.y, c.path[c.pathIdx].x, c.path[c.pathIdx].y) < 78) c.pathIdx++;
      const wp = c.path[Math.min(c.pathIdx, c.path.length - 1)];
      target = wp;
    }
    const desired = Math.atan2(target.y - c.y, target.x - c.x);
    const diff = norm(desired - c.angle);
    const turnRate = cfg.turnRate || 2.95;
    c.angle += clamp(diff, -turnRate * dt, turnRate * dt);
    let targetSpeed = cfg.maxSpeed * (Math.abs(diff) > 1.15 ? 0.38 : Math.abs(diff) > 0.55 ? 0.66 : 1);
    if (d < 95) targetSpeed = Math.min(targetSpeed, 75);
    // stuck recovery: back out
    if (c.blockedT > 1.4) { c.angle += 1.5 * dt; targetSpeed = 95; }
    c.speed += clamp(targetSpeed - c.speed, -cfg.accel * 2.2 * dt, cfg.accel * dt);
    this.moveAICar(c, dt);
    // fire when facing player with a clear shot
    if (c.fireCd <= 0 && d > 55 && d < (cfg.fireRange || 460)) {
      const aim = norm(Math.atan2(p.y - c.y, p.x - c.x) - c.angle);
      if (Math.abs(aim) < 0.55 && !rayBlocked(c.x, c.y, p.x, p.y, this.world.solids, 42)) {
        this.enemyFire(c.x + Math.cos(c.angle) * 42, c.y + Math.sin(c.angle) * 42, p, cfg.spread ?? 0.1, cfg.bulletSpeed ?? 580, cfg.damage ?? 5.5);
        c.fireCd = (cfg.fireDelay ?? 1.35) + Math.random() * 0.65;
      } else c.fireCd = 0.25;
    }
  },

  updateRival(c, dt) {
    if (!c.route) return;
    if (c.stunned > 0) { c.stunned -= dt; return; }
    let target = c.route[c.routeIdx % c.route.length];
    if (dist(c.x, c.y, target.x, target.y) < 62) { c.routeIdx = (c.routeIdx + 1) % c.route.length; target = c.route[c.routeIdx]; }
    const desired = Math.atan2(target.y - c.y, target.x - c.x);
    const diff = norm(desired - c.angle);
    c.angle += clamp(diff, -2.9 * dt, 2.9 * dt);
    const p = this.playerPos();
    const d = dist(c.x, c.y, p.x, p.y);
    // Rubber band so the chase stays exciting but never impossible to catch.
    let targetSpeed = d > 1250 ? 92 : d > 780 ? 178 : d < 470 ? 284 : 236;
    targetSpeed *= Math.abs(diff) > 0.95 ? 0.42 : Math.abs(diff) > 0.5 ? 0.7 : 1;
    c.speed += clamp(targetSpeed - c.speed, -280 * dt, 250 * dt);
    this.moveAICar(c, dt);
    if (c.fireCd <= 0 && d > 70 && d < 560 && !rayBlocked(c.x, c.y, p.x, p.y, this.world.solids, 42)) {
      this.enemyFire(c.x - Math.cos(c.angle) * 40, c.y - Math.sin(c.angle) * 40, p, 0.13, 560, 5.5);
      c.fireCd = 1.35 + Math.random() * 0.75;
    }
  },

  updateRetiringCop(c, dt) {
    c.retireT += dt;
    c.speed += clamp(170 - c.speed, -300 * dt, 200 * dt);
    const ok = this.moveAICar(c, dt);
    const p = this.playerPos();
    if (!ok || c.retireT > 6.5 || dist(c.x, c.y, p.x, p.y) > 1050) c.removed = true;
  },

  updateAICars(dt) {
    const playerZx = this.player.mode === 'car' && this.player.car ? this.player.car.x : this.player.x;
    const playerZy = this.player.mode === 'car' && this.player.car ? this.player.car.y : this.player.y;
    let remove = false;
    for (const c of this.cars) {
      if (Math.abs(c.x - playerZx) > 1900 || Math.abs(c.y - playerZy) > 1900) {
        if (c.role === 'traffic') {
          // Recycle far-away traffic so the city always feels alive around the player.
          c._recycle = (c._recycle || 0) + dt;
          if (c._recycle > 3) { c.removed = true; remove = true; }
          continue;
        }
      } else c._recycle = 0;
      if (c.dead) {
        c.deadT += dt;
        if (c.deadT > 2.2) c.removed = true;
        c.smokeT = (c.smokeT || 0) - dt;
        if (c.deadT < 1.9 && c.smokeT <= 0) { c.smokeT = 0.09; this.puffSmoke(c.x + rand(-16, 16), c.y + rand(-16, 16), 1, 1.25); }
        continue;
      }
      c.hitFlash = Math.max(0, (c.hitFlash || 0) - dt);
      c.fireCd -= dt; c.panic -= dt; c.spawnT = (c.spawnT || 0) + dt;
      if (c.role === 'traffic') this.updateTraffic(c, dt);
      else if (c.role === 'cop') {
        if (c.retiring) this.updateRetiringCop(c, dt);
        else this.updatePursuer(c, dt, { maxSpeed: 238 + this.wanted * 11, accel: 290, turnRate: 3.0, fireDelay: Math.max(0.85, 1.7 - this.wanted * 0.12), damage: 5 + Math.min(3, this.wanted * 0.4), fireRange: 450 });
      } else if (c.role === 'cartel') this.updatePursuer(c, dt, { maxSpeed: 296, accel: 310, turnRate: 3.0, fireDelay: 1.35, damage: 6.5, fireRange: 470, spread: 0.12 });
      else if (c.role === 'rival') this.updateRival(c, dt);
    }
    if (this.cars.some(c => c.removed)) {
      this.cars = this.cars.filter(c => !c.removed);
      remove = true;
    }
    void remove;
  },

  // =====================================================================
  //  COLLISIONS (PLAYER CAR vs AI CARS)
  // =====================================================================
  handleCarCollisions() {
    const pc = this.player.car;
    if (!pc || this.player.mode !== 'car') return;
    const pr = (pc.len * 0.34);
    for (const c of this.cars) {
      if (c.dead) continue;
      const cr = (c.len || 92) * 0.36;
      const dx = c.x - pc.x, dy = c.y - pc.y;
      const d = Math.hypot(dx, dy);
      const minD = pr + cr - 8;
      if (d >= minD || d < 0.01) continue;
      const nx = dx / d, ny = dy / d, overlap = minD - d;
      const pSpeed = Math.hypot(pc.vx || 0, pc.vy || 0), cSpeed = Math.hypot(c.vx || 0, c.vy || 0);
      const rvx = (pc.vx || 0) - (c.vx || 0), rvy = (pc.vy || 0) - (c.vy || 0);
      const relN = rvx * nx + rvy * ny;
      const movable = c.role === 'traffic' && c.stunned <= 0;
      // positional correction
      if (movable) { pc.x -= nx * overlap * 0.55; pc.y -= ny * overlap * 0.55; c.x += nx * overlap * 0.45; c.y += ny * overlap * 0.45; }
      else { pc.x -= nx * overlap * 0.85; pc.y -= ny * overlap * 0.85; if (c.role === 'parked' || c.role === 'special') { c.x += nx * overlap * 0.15; c.y += ny * overlap * 0.15; } }
      if (relN < 0) {
        const impact = -relN;
        // impulse
        if (movable) {
          c.vx = (c.vx || 0) - nx * relN * 0.62; c.vy = (c.vy || 0) - ny * relN * 0.62;
          const cs = Math.hypot(c.vx, c.vy);
          c.stunned = clamp(cs / 150, 0.45, 1.6); c.spin = (Math.random() - 0.5) * 4 * clamp(cs / 300, 0.4, 1.6);
          c.panic = 12; c.wp = Math.max(1, c.wp || 1);
        }
        pc.vx = (pc.vx || 0) - nx * relN * 0.48; pc.vy = (pc.vy || 0) - ny * relN * 0.48;
        if (impact > 65) {
          const cx = pc.x + nx * pr, cy = pc.y + ny * pr;
          this.sparkBurst(cx, cy, Math.min(14, 4 + Math.floor(impact / 40)), '#ffd27a', 200);
          if (this.time - (pc.lastCrashT || -9) > 0.3) {
            pc.lastCrashT = this.time;
            this.camera.shake = Math.max(this.camera.shake, Math.min(15, impact * 0.04));
            this.audio.sfx('crash');
            this.damagePlayerCar(Math.min(20, impact * 0.055));
          }
          if (c.role === 'cop' || c.role === 'rival' || c.role === 'cartel') {
            const dmg = Math.min(26, impact * 0.085);
            this.damageAICar(c, dmg, 'ram');
            if (c.role === 'rival') { this.addFloater(c.x, c.y - 35, `${Math.round(dmg)} HIT`, '#ffd45a'); }
          }
          if (this.freeRoam && c.role === 'traffic' && impact > 120 && this.wanted === 0 && (this.crimeCooldown || 0) <= 0) {
            this.crimeCooldown = 7; this.forceWanted(1); this.addFloater(pc.x, pc.y - 46, 'RECKLESS DRIVING', '#ff8a9b');
          }
        }
      }
      void pSpeed; void cSpeed;
    }
  },

  // =====================================================================
  //  WANTED LEVEL & COPS
  // =====================================================================
  spawnCop() {
    const p = this.playerPos();
    const cands = [];
    for (let i = 0; i < ROAD_XS.length; i++) for (let j = 0; j < ROAD_YS.length; j++) {
      const pt = intersectionPoint(i, j);
      const d = dist(pt.x, pt.y, p.x, p.y);
      if (d < 640 || d > 1900) continue;
      if (this.wanted >= 2 && dist(pt.x, pt.y, p.x, p.y) < 820 && this.copsCloseTo(pt.x, pt.y, 500)) continue;
      let occupied = false;
      for (const c of this.cars) if (c.role === 'cop' && dist(c.x, c.y, pt.x, pt.y) < 130) occupied = true;
      if (occupied) continue;
      cands.push({ x: pt.x, y: pt.y, d });
    }
    if (!cands.length) return null;
    cands.sort((a, b) => Math.abs(a.d - 940) - Math.abs(b.d - 940));
    const pick = cands[Math.floor(Math.random() * Math.min(4, cands.length))];
    const ang = Math.atan2(p.y - pick.y, p.x - pick.x);
    const c = createCar({
      kind: 'cop', role: 'cop', name: 'VCPD Cruiser', x: pick.x, y: pick.y, angle: ang,
      color: '#f3efe8', accent: '#1a233a', maxHealth: 80 + this.wanted * 5, health: 80 + this.wanted * 5,
      seed: Math.random() * 10, speed: 90,
    });
    c.vx = Math.cos(ang) * 90; c.vy = Math.sin(ang) * 90;
    c.think = 0.1; c.fireCd = 0.9 + Math.random() * 0.6;
    this.cars.push(c);
    this.ringParticles(pick.x, pick.y, '#5aa8ff', 18);
    return c;
  },

  updateWanted(dt) {
    this.crimeCooldown = Math.max(0, (this.crimeCooldown || 0) - dt);
    if (this.wanted <= 0) {
      this.evasion = 0; this.seenNow = false;
      this.audio.setSiren(0, false);
      return;
    }
    this.spawnCopT -= dt;
    if (this.spawnCopT <= 0) {
      let active = 0;
      for (const c of this.cars) if (c.role === 'cop' && !c.dead && !c.retiring) active++;
      const target = Math.min(6, this.wanted + 1);
      if (active < target) this.spawnCop();
      this.spawnCopT = active < target ? 0.75 : 1.2;
    }
    const p = this.playerPos();
    let seen = false, siren = 0;
    for (const c of this.cars) {
      if (c.role !== 'cop' || c.dead || c.retiring) continue;
      const d = dist(c.x, c.y, p.x, p.y);
      if (d < 1050) siren = Math.max(siren, 1 - d / 1050);
      if (d < 640 && !rayBlocked(c.x, c.y, p.x, p.y, this.world.solids, 42)) seen = true;
    }
    this.sirenLevel = siren;
    this.seenNow = seen;
    if (seen) { this.evasion = 0; return; }
    if (this.heatHold > 0) { this.heatHold -= dt; return; }
    this.evasion += dt;
    const thresh = 3.6 + this.wanted * 0.25;
    if (this.evasion >= thresh) {
      const prev = this.wanted;
      this.wanted = Math.max(0, this.wanted - 1);
      this.evasion = 0; this.heatHold = 1.35;
      if (this.wanted === 0) {
        this.retireAllCops();
        this.sfx('clear');
        this.toast('COPS LOST', '#7dffb2');
      } else {
        this.sfx('click');
        this.toast(`HEAT DROPPING — ${'★'.repeat(this.wanted)}`, '#ffd45a');
      }
      void prev;
    }
  },

  spawnCartel(count = 1) {
    const p = this.playerPos();
    for (let n = 0; n < count; n++) {
      const cands = [];
      for (let i = 0; i < ROAD_XS.length; i++) for (let j = 0; j < ROAD_YS.length; j++) {
        const pt = intersectionPoint(i, j);
        const d = dist(pt.x, pt.y, p.x, p.y);
        if (d > 760 && d < 1700) cands.push({ x: pt.x, y: pt.y, d });
      }
      if (!cands.length) continue;
      cands.sort((a, b) => a.d - b.d);
      const pick = cands[Math.min(cands.length - 1, Math.floor(Math.random() * 3))];
      const ang = Math.atan2(p.y - pick.y, p.x - pick.x);
      const c = createCar({
        kind: 'cartel', role: 'cartel', name: 'Cartel Escalade', x: pick.x, y: pick.y, angle: ang,
        color: '#26222e', accent: '#ff5a3d', maxHealth: 95, health: 95, seed: Math.random() * 10, speed: 120,
      });
      c.vx = Math.cos(ang) * 120; c.vy = Math.sin(ang) * 120; c.think = 0.1; c.fireCd = 1.0 + Math.random() * 0.5;
      this.cars.push(c);
      this.ringParticles(pick.x, pick.y, '#ff5a3d', 20);
    }
  },

  spawnBoss() {
    const route = [
      { x: 4683, y: 1540 }, { x: 4683, y: 3813 }, { x: 2943, y: 3813 }, { x: 2943, y: 4473 },
      { x: 2127, y: 4473 }, { x: 2127, y: 2997 }, { x: 3867, y: 2997 }, { x: 3867, y: 2127 },
      { x: 4737, y: 2127 }, { x: 4737, y: 360 }, { x: 4683, y: 360 },
    ];
    const c = createCar({
      kind: 'rival', role: 'rival', name: "Vasquez's Kuruma", x: 4683, y: 1150, angle: Math.PI / 2,
      color: '#17151f', accent: '#b44dff', maxHealth: 168, health: 168, seed: 0.37, speed: 130,
    });
    c.route = route; c.routeIdx = 1; c.fireCd = 1.6; c.isBoss = true;
    c.vx = 0; c.vy = 130;
    this.cars.push(c);
    this.boss = c;
    return c;
  },

  // =====================================================================
  //  GOONS
  // =====================================================================
  spawnGoon(x, y, opts = {}) {
    let sx = x, sy = y, tries = 0;
    while ((pointInWater(sx, sy) || collidesSolids(sx, sy, 16, this.world.solids)) && tries++ < 12) { sx += 22; sy += 9; }
    const g = {
      x: sx, y: sy, angle: Math.random() * TAU, hp: opts.hp || 50, maxHp: opts.hp || 50,
      role: opts.role || 'thug', seed: opts.seed ?? Math.random() * 10, fireCd: 0.7 + Math.random() * 1.1,
      hitT: 0, moving: false, alive: true, shirt: SHIRTS[Math.floor(Math.random() * SHIRTS.length)], skin: SKINS[Math.floor(Math.random() * SKINS.length)],
      flash: 0.25,
    };
    this.goons.push(g);
    return g;
  },

  updateGoons(dt) {
    const pp = this.playerPos();
    const pSpeed = this.playerCarSpeed();
    for (const g of this.goons) {
      if (!g.alive) continue;
      g.hitT = Math.max(0, g.hitT - dt);
      g.flash = Math.max(0, g.flash - dt);
      g.fireCd -= dt;
      const dx = pp.x - g.x, dy = pp.y - g.y, d = Math.hypot(dx, dy);
      g.angle = Math.atan2(dy, dx);
      let vx = 0, vy = 0;
      // Keep some distance and strafe around the player.
      if (d < 520 && d > 0.01) {
        const nx = dx / d, ny = dy / d;
        const radial = d > 270 ? 1 : d < 150 ? -1 : 0;
        const strafe = Math.sin(this.time * 1.3 + g.seed * 3) * 0.75;
        vx = nx * radial * 62 + (-ny) * strafe * 42;
        vy = ny * radial * 62 + (nx) * strafe * 42;
      }
      if (g.flash > 0) { vx = 0; vy = 0; }
      g.moving = Math.hypot(vx, vy) > 5;
      if (g.moving) {
        const nx = g.x + vx * dt;
        if (!pointInWater(nx, g.y) && !collidesSolids(nx, g.y, 13, this.world.solids)) g.x = nx;
        const ny = g.y + vy * dt;
        if (!pointInWater(g.x, ny) && !collidesSolids(g.x, ny, 13, this.world.solids)) g.y = ny;
      }
      // run-over check
      if (this.player.mode === 'car' && this.player.car && d < 46 && pSpeed > 85) {
        this.damageGoon(g, 200, 'runover');
        continue;
      }
      // shooting
      if (g.fireCd <= 0 && d < 560 && d > 35 && this.phase === 'play' && !g.disarmed) {
        if (!rayBlocked(g.x, g.y, pp.x, pp.y, this.world.solids, 40)) {
          this.enemyFire(g.x + Math.cos(g.angle) * 20, g.y + Math.sin(g.angle) * 20, pp, 0.1, 590, 5.5);
          g.fireCd = 1.25 + Math.random() * 0.95;
        } else g.fireCd = 0.3;
      }
    }
    // compact dead goons after a moment
    if (this.goons.length > 0) {
      for (const g of this.goons) if (!g.alive) g.deadT = (g.deadT || 0) + dt;
      this.goons = this.goons.filter(g => g.alive || g.deadT < 2.2);
    }
  },

  killGoon(g, silent = false) {
    if (!g.alive) return;
    g.alive = false; g.deadT = 0;
    this.popAt(g.x, g.y, '#ff7a5a');
    if (!silent) {
      this.kills++;
      this.money += 500;
      this.addFloater(g.x, g.y - 22, '+$500', '#9dffc0');
      this.audio.sfx('explosion');
      this.camera.shake = Math.max(this.camera.shake, 4);
    }
  },

  damageGoon(g, dmg, cause) {
    if (!g.alive) return;
    g.hp -= dmg; g.hitT = 0.12;
    this.sparkBurst(g.x, g.y, 4, '#ffd27a', 150);
    if (g.hp <= 0) {
      if (cause === 'runover') this.addFloater(g.x, g.y - 22, 'ROADKILL', '#ffb347');
      this.killGoon(g, false);
    } else {
      g.flash = 0.1;
      this.audio.sfx('hit');
    }
  },

  // =====================================================================
  //  BULLETS / SHOOTING
  // =====================================================================
  findAutoTarget() {
    const pp = this.playerPos();
    const range = this.player.mode === 'car' ? 660 : 570;
    let best = null, bd = 1e9;
    for (const g of this.goons) {
      if (!g.alive) continue;
      const d = dist(pp.x, pp.y, g.x, g.y);
      if (d < range && d < bd) { bd = d; best = { x: g.x, y: g.y, ref: g, kind: 'goon' }; }
    }
    if (best) return best;
    for (const c of this.cars) {
      if (c.dead) continue;
      if (!['cop', 'rival', 'cartel'].includes(c.role)) continue;
      const d = dist(pp.x, pp.y, c.x, c.y);
      if (d < range + 30 && d < bd) { bd = d; best = { x: c.x, y: c.y, ref: c, kind: 'car' }; }
    }
    return best;
  },

  firePlayer() {
    const p = this.player;
    if (p.fireCd > 0 || this.phase !== 'play') return;
    const inCar = p.mode === 'car' && p.car;
    const origin = this.playerPos();
    const target = this.findAutoTarget();
    const baseAngle = target ? Math.atan2(target.y - origin.y, target.x - origin.x) : origin.angle;
    const spread = (Math.random() - 0.5) * (inCar ? 0.055 : 0.04);
    const ang = baseAngle + spread;
    let ox = origin.x, oy = origin.y;
    if (inCar) { ox += Math.cos(ang) * 24; oy += Math.sin(ang) * 24; }
    else { ox += Math.cos(ang) * 20; oy += Math.sin(ang) * 20; }
    const speed = 1180;
    const stats = this.charStats();
    this.bullets.push({
      x: ox, y: oy, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, life: 0.66, from: 'player',
      damage: (inCar ? 19 : 26) * stats.damage, homing: target ? target.ref : null, homingKind: target ? target.kind : null,
    });
    p.fireCd = (inCar ? 0.15 : 0.2) / stats.fireRate;
    this.muzzleFlash(ox, oy, ang, '#ffe38a');
    this.audio.sfx('shoot');
    this.camera.shake = Math.max(this.camera.shake, 2.2);
  },

  enemyFire(x, y, target, spread, speed, damage) {
    const lead = 0.18;
    const tx = target.x + (target.vx || 0) * lead, ty = target.y + (target.vy || 0) * lead;
    const ang = Math.atan2(ty - y, tx - x) + (Math.random() - 0.5) * spread;
    this.bullets.push({
      x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, life: 1.05, from: 'enemy', damage,
    });
    this.muzzleFlash(x, y, ang, '#ff9a6e');
    this.audio.sfx('enemyShoot');
  },

  updateBullets(dt) {
    const solids = this.world.solids;
    const pp = this.playerPos();
    for (const b of this.bullets) {
      // player shots curve toward the auto-aimed target
      if (b.from === 'player' && b.homing) {
        let tx, ty, alive = true;
        if (b.homingKind === 'goon') { if (b.homing.alive) { tx = b.homing.x; ty = b.homing.y; } else alive = false; }
        else { if (!b.homing.dead) { tx = b.homing.x; ty = b.homing.y; } else alive = false; }
        if (alive) {
          const cur = Math.atan2(b.vy, b.vx), want = Math.atan2(ty - b.y, tx - b.x);
          const diff = norm(want - cur), maxTurn = 6.5 * dt;
          const na = cur + clamp(diff, -maxTurn, maxTurn);
          const sp = Math.hypot(b.vx, b.vy);
          b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
        }
      }
      const px0 = b.x, py0 = b.y;
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0) { b.dead = true; continue; }
      // buildings block bullets
      let inSolid = false;
      for (const s of solids) if (b.x > s.x && b.x < s.x + s.w && b.y > s.y && b.y < s.y + s.h) { inSolid = true; break; }
      if (inSolid) { b.dead = true; this.sparkBurst(b.x, b.y, 3, '#ffe0a0', 110); continue; }
      if (b.from === 'player') {
        let hit = false;
        for (const g of this.goons) {
          if (g.alive && segDist(g.x, g.y, px0, py0, b.x, b.y) < 22) { this.damageGoon(g, b.damage, 'bullet'); hit = true; break; }
        }
        if (!hit) {
          for (const c of this.cars) {
            if (c.dead || !['cop', 'rival', 'cartel'].includes(c.role)) continue;
            const rr = (c.len || 98) * 0.37;
            if (segDist(c.x, c.y, px0, py0, b.x, b.y) < rr) {
              this.damageAICar(c, b.damage, 'bullet');
              this.sparkBurst(b.x, b.y, 4, '#ffe0a0', 170); hit = true; break;
            }
          }
        }
        if (hit) b.dead = true;
      } else {
        if (this.player.mode === 'car' && this.player.car) {
          const c = this.player.car;
          if (segDist(c.x, c.y, px0, py0, b.x, b.y) < (c.len || 104) * 0.37) {
            this.sparkBurst(b.x, b.y, 4, '#ffcf8a', 160);
            this.damagePlayerCar(b.damage, false); b.dead = true;
          }
        } else if (segDist(this.player.x, this.player.y, px0, py0, b.x, b.y) < 19) {
          this.damagePlayer(b.damage); b.dead = true;
        }
      }
    }
    this.bullets = this.bullets.filter(b => !b.dead);
    void pp;
  },

  // =====================================================================
  //  DAMAGE / DESTRUCTION
  // =====================================================================
  damagePlayer(amount) {
    if (this.state !== 'playing') return;
    this.player.health = Math.max(0, this.player.health - amount);
    this.player.lastDamageT = 0;
    this.camera.shake = Math.max(this.camera.shake, 6);
    if (this.player.health <= 0) {
      this.audio.sfx('crash');
      this.failGame('WASTED', `${this.activeCharacter().name} took one too many hits. The streets of Vice City don't forgive.`);
    }
  },

  damagePlayerCar(amount, silent = false) {
    const c = this.player.car;
    if (!c || c.dead) return;
    amount *= this.charStats().carArmor;
    c.health = Math.max(0, c.health - amount);
    this.player.lastDamageT = Math.min(this.player.lastDamageT, 2.5);
    if (!silent && amount > 3) this.camera.shake = Math.max(this.camera.shake, Math.min(10, amount * 0.45));
    if (c.health <= 0) this.explodePlayerCar();
  },

  explodePlayerCar() {
    const c = this.player.car;
    if (!c || c.dead) return;
    c.dead = true; c.health = 0;
    this.explodeAt(c.x, c.y, 1.0);
    const ch = this.chapter;
    const isGauntletJob = ch === 2 && this.mission && ['steal', 'deliver'].includes(this.mission.step) && c.kind === 'gauntlet';
    // eject driver to the side
    const side = c.angle + Math.PI / 2;
    let ex = c.x + Math.cos(side) * 42, ey = c.y + Math.sin(side) * 42;
    if (pointInWater(ex, ey) || collidesSolids(ex, ey, 14, this.world.solids)) { ex = c.x - Math.cos(side) * 42; ey = c.y - Math.sin(side) * 42; }
    if (pointInWater(ex, ey) || collidesSolids(ex, ey, 14, this.world.solids)) { ex = c.x; ey = c.y; }
    const wreck = c; wreck.role = 'wreck'; wreck.deadT = 0; wreck.vx = 0; wreck.vy = 0; wreck.speed = 0;
    this.cars.push(wreck);
    this.player.car = null; this.player.mode = 'foot'; this.player.x = ex; this.player.y = ey; this.player.angle = c.angle;
    this.wrecks++;
    this.toast('RIDE WRECKED', '#ff8a9a');
    if (isGauntletJob) {
      this.failGame('THE GAUNTLET IS TOAST', 'Dex needed that armored car in one piece.');
      return;
    }
    this.damagePlayer(24);
    if (this.player.mode === 'foot') this.comms('ROSA', "You okay?! Find new wheels — any car, just move!", '#ff79b0');
  },

  damageAICar(c, amount, source) {
    if (!c || c.dead) return;
    if (c.role === 'rival') {
      // scale down ramming so it takes several solid hits / sustained fire
      if (source === 'ram') amount *= 0.85;
    }
    c.health -= amount; c.hitFlash = 0.14;
    if (c.health <= 0) this.destroyAICar(c, source);
  },

  destroyAICar(c, source) {
    if (c.dead) return;
    c.dead = true; c.health = 0; c.deadT = 0; c.vx = 0; c.vy = 0; c.speed = 0;
    this.explodeAt(c.x, c.y, c.role === 'rival' ? 1.15 : 1.0);
    this.wrecks++;
    const blow = (x, y, radius, dmg) => {
      if (this.player.mode === 'car' && this.player.car) {
        const d = dist(x, y, this.player.car.x, this.player.car.y);
        if (d < radius) this.damagePlayerCar(dmg * (1 - d / radius));
      } else if (this.player.mode === 'foot') {
        const d = dist(x, y, this.player.x, this.player.y);
        if (d < radius) this.damagePlayer(dmg * 0.7 * (1 - d / radius));
      }
    };
    if (c.role === 'cop') {
      const n = Math.max(2, Math.min(5, Math.max(this.wanted, 1) + 1));
      this.forceWanted(n, { hold: 2.4 });
      this.addFloater(c.x, c.y - 40, 'COP CAR DOWN', '#ff9aae');
      blow(c.x, c.y, 140, 26);
    } else if (c.role === 'cartel') {
      this.money += 1000;
      this.addFloater(c.x, c.y - 36, '+$1,000', '#9dffc0');
      blow(c.x, c.y, 140, 24);
    } else if (c.role === 'rival') {
      this.addFloater(c.x, c.y - 42, 'KURUMA TOTALED', '#ffd45a');
      blow(c.x, c.y, 150, 22);
    }
    source && void source;
  },

  // =====================================================================
  //  PARTICLES / FLOATERS
  // =====================================================================
  addParticle(p) {
    if (this.particles.length > 520) this.particles.splice(0, 60);
    p.maxLife = p.maxLife || p.life;
    p.rot = p.rot || Math.random() * TAU;
    this.particles.push(p);
  },
  addFloater(x, y, text, color) { this.floaters.push({ x, y, text, color, life: 1.35, maxLife: 1.35 }); if (this.floaters.length > 22) this.floaters.shift(); },
  ringParticles(x, y, color, size = 90) { this.addParticle({ type: 'ring', x, y, vx: 0, vy: 0, life: 0.55, size, color }); },
  sparkBurst(x, y, count, color = '#ffd27a', speed = 200) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU, v = speed * (0.35 + Math.random() * 0.8);
      this.addParticle({ type: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.28 + Math.random() * 0.28, size: 2.2 + Math.random() * 2.4, color, drag: 2.6 });
    }
  },
  puffSmoke(x, y, count = 1, scale = 1) {
    for (let i = 0; i < count; i++) {
      this.addParticle({ type: 'smoke', x: x + rand(-7, 7), y: y + rand(-7, 7), vx: rand(-22, 22), vy: rand(-34, -10) * scale, life: 0.55 + Math.random() * 0.45, size: (7 + Math.random() * 8) * scale, color: Math.random() < 0.4 ? 'rgba(110,100,128,1)' : 'rgba(48,44,62,1)', drag: 1.2 });
    }
  },
  muzzleFlash(x, y, angle, color = '#ffe38a') {
    this.addParticle({ type: 'glow', x: x + Math.cos(angle) * 8, y: y + Math.sin(angle) * 8, vx: 0, vy: 0, life: 0.07, size: 15, color });
    for (let i = 0; i < 2; i++) {
      const a = angle + rand(-0.35, 0.35), v = rand(140, 260);
      this.addParticle({ type: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.12, size: 2.2, color, drag: 3 });
    }
  },
  explodeAt(x, y, strength = 1) {
    this.addParticle({ type: 'ring', x, y, vx: 0, vy: 0, life: 0.48, size: 150 * strength, color: '#ffd27a' });
    for (let i = 0; i < 3; i++) this.addParticle({ type: 'glow', x: x + rand(-16, 16), y: y + rand(-16, 16), vx: rand(-30, 30), vy: rand(-40, 20), life: 0.22 + i * 0.06, size: 54 * strength + i * 18, color: i === 0 ? '#fff0b8' : '#ff8a3d', drag: 1.2 });
    this.sparkBurst(x, y, Math.round(20 * strength), '#ffd36a', 330 * strength);
    this.sparkBurst(x, y, Math.round(10 * strength), '#ff6a3d', 240 * strength);
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * TAU, v = rand(35, 110);
      this.addParticle({ type: 'smoke', x: x + rand(-18, 18), y: y + rand(-18, 18), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, life: 0.8 + Math.random() * 0.9, size: (16 + Math.random() * 16) * strength, color: Math.random() < 0.4 ? 'rgba(92,82,110,1)' : 'rgba(36,32,48,1)', drag: 1.4 });
    }
    for (let i = 0; i < 9; i++) {
      const a = Math.random() * TAU, v = rand(110, 330);
      this.addParticle({ type: 'debris', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.5, size: 3 + Math.random() * 4, color: Math.random() < 0.5 ? '#2a2532' : '#ff8a4d', drag: 2.0, spin: rand(-8, 8) });
    }
    this.camera.shake = Math.max(this.camera.shake, 15 * strength);
    this.audio.sfx('explosion');
  },
  popAt(x, y, color = '#ffb35a') {
    this.ringParticles(x, y, color, 58);
    this.sparkBurst(x, y, 7, color, 170);
    this.puffSmoke(x, y, 3, 0.8);
    this.addParticle({ type: 'glow', x, y, vx: 0, vy: 0, life: 0.18, size: 34, color: '#ffd08a' });
  },

  // =====================================================================
  //  WORLD FX UPDATE
  // =====================================================================
  updateEffects(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt;
      if (p.drag) { const f = Math.exp(-p.drag * dt); p.vx *= f; p.vy *= f; }
      if (p.spin) p.rot += p.spin * dt;
      if (p.type === 'smoke') p.size += 12 * dt;
    }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const f of this.floaters) { f.life -= dt; f.y -= 20 * dt; }
    this.floaters = this.floaters.filter(f => f.life > 0);
    for (const s of this.skids) s.life -= dt;
    this.skids = this.skids.filter(s => s.life > 0);
    // pedestrians stroll (and scatter when a car rushes past)
    const pp = this.playerPos();
    const carSpeed = this.playerCarSpeed();
    for (const p of this.world.pedestrians) {
      if (p.beach) continue;
      p.fear = Math.max(0, (p.fear || 0) - dt);
      if (this.player.mode === 'car' && carSpeed > 110 && dist(p.x1, p.y1, pp.x, pp.y) < 180) p.fear = 1.2;
      p.t = (p.t + dt * (p.fear > 0 ? 3.4 : 1)) % 1;
    }
  },

  // =====================================================================
  //  PICKUPS, INTERACTION & VEHICLE ENTRY / EXIT
  // =====================================================================
  spawnPickup(type, x, y, color = '#ffd45a', prompt = 'Grab') {
    let px = x, py = y, tries = 0;
    while ((pointInWater(px, py) || collidesSolids(px, py, 12, this.world.solids)) && tries++ < 16) { px += 30; py -= 22; }
    const p = { type, x: px, y: py, color, prompt, seed: Math.random() * 6, radius: 66, age: 0 };
    this.pickups.push(p);
    return p;
  },

  updateAmbient(dt) {
    this.trafficT = (this.trafficT || 0) - dt;
    if (this.trafficT <= 0) { this.trafficT = 1.4; this.topUpTraffic(); }
    for (const p of this.pickups) p.age += dt;
    const t = this.objectiveTarget;
    if (t && t.follows === 'car') {
      const c = this.cars.find(c => c.id === t.id);
      if (c) { t.x = c.x; t.y = c.y; }
    }
  },

  computeInteraction() {
    if (this.state !== 'playing' || this.phase !== 'play' || this.freeRoam) { this.prompt = null; return; }
    const pp = this.playerPos();
    const speed = this.player.mode === 'car' ? Math.hypot(this.player.car.vx || 0, this.player.car.vy || 0) : 0;
    const inCar = this.player.mode === 'car' && this.player.car;
    let pr = null;
    // 1) pickups
    for (const p of this.pickups) {
      const d = dist(pp.x, pp.y, p.x, p.y);
      if (d < 98) {
        if (speed > 125) pr = { type: 'wait', text: p.prompt, note: 'Slow down to grab', enabled: false };
        else pr = { type: 'pickup', pickup: p, text: p.prompt, enabled: true };
        break;
      }
    }
    // 2) special mission actions
    if (!pr && this.chapter === 2 && this.mission) {
      if (this.mission.step === 'steal') {
        const g = this.cars.find(c => c.id === this.mission.gauntletId && !c.dead);
        // You have to get out and walk up to the Gauntlet; while seated, offer the exit prompt instead.
        if (!inCar && g && dist(pp.x, pp.y, g.x, g.y) < 110) pr = { type: 'gauntlet', car: g, text: 'Steal the Gauntlet', enabled: true };
      } else if (this.mission.step === 'deliver') {
        const d = dist(pp.x, pp.y, LANDMARKS.lockup.x, LANDMARKS.lockup.y);
        if (d < 112) {
          if (speed > 135) pr = { type: 'wait', text: 'Drop off the Gauntlet', note: 'Slow down to drop off', enabled: false };
          else pr = { type: 'finish', text: 'Drop off the Gauntlet', enabled: true };
        }
      }
    }
    if (!pr && this.chapter === 1 && this.mission && this.mission.step === 'drive') {
      const d = dist(pp.x, pp.y, LANDMARKS.neonRoom.x, LANDMARKS.neonRoom.y);
      if (d < 112) {
        if (speed > 135) pr = { type: 'wait', text: 'Drop the briefcase', note: 'Slow down to drop off', enabled: false };
        else pr = { type: 'finish', text: 'Drop the briefcase', enabled: true };
      }
    }
    if (!pr && this.chapter === 5 && this.mission && this.mission.step === 'escape') {
      const d = dist(pp.x, pp.y, LANDMARKS.seaplane.x, LANDMARKS.seaplane.y);
      if (d < 118) {
        if (speed > 140) pr = { type: 'wait', text: 'Board the seaplane', note: 'Stop to board', enabled: false };
        else pr = { type: 'finish', text: 'Board the seaplane', enabled: true };
      }
    }
    // 3) vehicle entry / exit
    if (!pr) {
      if (inCar) {
        if (speed < 75) pr = { type: 'exit', text: 'Exit vehicle', enabled: true };
      } else {
        let best = null, bd = 110;
        for (const c of this.cars) {
          if (c.dead) continue;
          if (!['traffic', 'parked', 'special'].includes(c.role)) continue;
          if (c.role === 'special' && c.locked) continue;
          const d = dist(this.player.x, this.player.y, c.x, c.y);
          if (d < bd) { bd = d; best = c; }
        }
        if (best) pr = { type: 'enter', car: best, text: best.role === 'traffic' ? `Hotwire ${best.name}` : `Enter ${best.name}`, enabled: true };
      }
    }
    this.prompt = pr;
  },

  handleInteract() {
    this.computeInteraction();
    const pr = this.prompt;
    if (!pr || !pr.enabled) return false;
    this.audio.sfx('interact');
    switch (pr.type) {
      case 'pickup': {
        const p = pr.pickup;
        this.pickups = this.pickups.filter(x => x !== p);
        this.ringParticles(p.x, p.y, p.color, 70);
        if (p.type === 'cash') { this.audio.sfx('cash'); this.toast('DUFFEL BAG SECURED', '#9dffc0'); }
        else { this.audio.sfx('pickup'); }
        this.finishChapter();
        return true;
      }
      case 'finish': this.finishChapter(); return true;
      case 'gauntlet': this.stealGauntlet(pr.car); return true;
      case 'enter': this.enterCar(pr.car); return true;
      case 'exit': this.exitCar(); return true;
      default: return false;
    }
  },

  enterCar(car) {
    if (this.player.mode !== 'foot' || !car || car.dead) return;
    const wasTraffic = car.role === 'traffic';
    this.cars = this.cars.filter(c => c !== car);
    car.waypoints = null; car.role = 'player'; car.parkedByPlayer = false;
    car.underglow = true; car.speed = 0; car.vx = 0; car.vy = 0; car.stunned = 0; car.panic = 0;
    car.fireCd = 0; car.think = 0; car.path = null; car.retiring = false; car.isBoss = false;
    if (wasTraffic) {
      car.name = car.taxi ? 'Hotwired Cab' : `Hotwired ${car.name.replace('Hotwired ', '')}`;
      car.maxHealth = Math.max(car.maxHealth, 95); car.health = Math.min(car.maxHealth, Math.max(car.health, 72));
    }
    this.player.car = car; this.player.mode = 'car';
    this.player.x = car.x; this.player.y = car.y; this.player.angle = car.angle;
    this.prompt = null;
    this.toast(wasTraffic ? 'NEW WHEELS' : 'BACK IN THE DRIVER SEAT', '#3ff5ff');
  },

  exitCar() {
    const c = this.player.car;
    if (!c) return;
    const speed = Math.hypot(c.vx || 0, c.vy || 0);
    if (speed > 82) return;
    let ex = c.x + Math.cos(c.angle + Math.PI / 2) * 39, ey = c.y + Math.sin(c.angle + Math.PI / 2) * 39;
    if (pointInWater(ex, ey) || collidesSolids(ex, ey, 13, this.world.solids)) { ex = c.x - Math.cos(c.angle + Math.PI / 2) * 39; ey = c.y - Math.sin(c.angle + Math.PI / 2) * 39; }
    if (pointInWater(ex, ey) || collidesSolids(ex, ey, 13, this.world.solids)) { ex = c.x - Math.cos(c.angle) * (c.len * 0.7); ey = c.y - Math.sin(c.angle) * (c.len * 0.7); }
    if (pointInWater(ex, ey) || collidesSolids(ex, ey, 13, this.world.solids)) { ex = c.x; ey = c.y; }
    c.vx = 0; c.vy = 0; c.speed = 0; c.role = 'parked'; c.underglow = false;
    this.player.mode = 'foot'; this.player.x = ex; this.player.y = ey; this.player.angle = c.angle;
    this.player.car = null;
    this.cars.push(c);
    this.prompt = null;
  },

  stealGauntlet(car) {
    if (!car || this.player.mode !== 'foot') return;
    const old = this.player.car;
    this.cars = this.cars.filter(c => c !== car);
    car.role = 'player'; car.locked = false; car.underglow = true; car.speed = 0; car.vx = 0; car.vy = 0;
    car.name = 'Armored Gauntlet'; car.health = car.maxHealth;
    if (old) { old.role = 'parked'; old.underglow = false; this.cars.push(old); }
    this.player.car = car; this.player.mode = 'car';
    this.player.x = car.x; this.player.y = car.y;
    this.audio.sfx('alarm');
    this.ringParticles(car.x, car.y, '#ffb347', 80);
    this.toast('GAUNTLET STOLEN', '#ffb347');
    this.mission.step = 'deliver';
    this.forceWanted(2, { hold: 2.0 });
    this.spawnCopT = 0.15;
    this.setObjective('Deliver the Gauntlet to Dex\'s lock-up', 'Armor up. Shake the cops, then meet Dex in Downtown.', { x: LANDMARKS.lockup.x, y: LANDMARKS.lockup.y, radius: 86, color: '#5dff9f' });
  },

  // =====================================================================
  //  CHAPTER COMPLETION / FAIL / CAMPAIGN COMPLETE
  // =====================================================================
  finishChapter() {
    if (this.state !== 'playing' || this.phase !== 'play' || !this.mission) return;
    const i = this.chapter;
    const ch = CHAPTERS[i];
    this.money += ch.reward;
    this.chaptersDone = Math.max(this.chaptersDone, i + 1);
    const pp = this.playerPos();
    this.addFloater(pp.x, pp.y - 46, `+$${ch.reward.toLocaleString()}`, '#9dffc0');
    this.cleanupAfterChapter();
    this.audio.sfx('chapter');
    if (i === CHAPTERS.length - 1) {
      this.completeCampaign();
      return;
    }
    const next = CHAPTERS[i + 1];
    this.phase = 'intermission'; this.phaseT = 0; this.intermission = { t: 3.6, next: i + 1 };
    this.progressInfo = null; this.bossInfo = null;
    this.ui.showBanner('CHAPTER COMPLETE', ch.name, `+$${ch.reward.toLocaleString()}  •  NEXT: ${next.name}`, 3.2);
    this.player.lastDamageT = 99;
    this.audio.intensity = 0.35;
  },

  cleanupAfterChapter() {
    this.cars = this.cars.filter(c => c.role === 'traffic' && !c.dead);
    for (const c of this.cars) { c.retiring = false; c.fireCd = 3; }
    this.goons = [];
    this.bullets = [];
    this.pickups = [];
    this.objectiveTarget = null;
    this.prompt = null;
    this.boss = null; this.bossInfo = null; this.progressInfo = null;
    this.wanted = 0; this.evasion = 0; this.heatHold = 0; this.sirenLevel = 0;
    this.audio.setSiren(0, false);
    this.input.clearVirtual();
  },

  failGame(title, reason) {
    if (this.state !== 'playing') return;
    this.state = 'failed';
    this.failInfo = { title, reason };
    this.audio.sfx('fail');
    this.audio.setSiren(0, false);
    this.audio.updateEngine(0, 0, false);
    this.input.clearVirtual();
    this.ui.fail(title, reason, this.timeLeft);
  },

  completeCampaign() {
    this.cleanupAfterChapter();
    this.phase = 'done';
    this.state = 'complete';
    this.freeRoam = false;
    this.audio.sfx('win');
    this.audio.updateEngine(0, 0, false);
    this.audio.setSiren(0, false);
    this.audio.intensity = 0.25;
    this.input.clearVirtual();
    const used = Math.max(0, START_TIME - this.timeLeft);
    let rank = 'C';
    if (this.timeLeft >= 230) rank = 'S';
    else if (this.timeLeft >= 140) rank = 'A';
    else if (this.timeLeft >= 60) rank = 'B';
    const stats = { timeUsed: used, timeLeft: this.timeLeft, money: this.money, kills: this.kills, wrecks: this.wrecks, rank, chapters: this.chaptersDone };
    this.lastStats = stats;
    try {
      const prev = JSON.parse(localStorage.getItem('vice-run-best') || 'null');
      if (!prev || used < prev.timeUsed) localStorage.setItem('vice-run-best', JSON.stringify({ timeUsed: used, money: this.money, rank }));
    } catch (e) { /* storage can be unavailable */ }
    this.ui.complete(stats);
  },

  startFreeRoam() {
    this.cleanupAfterChapter();
    this.state = 'playing'; this.phase = 'play'; this.freeRoam = true; this.mission = null;
    this.objective = { text: 'Free roam Vice City', sub: 'Cruise the strip, listen to the radio, or hit traffic to draw heat.' };
    this.objectiveTarget = null;
    this.finalDeadline = 0;
    this.player.health = Math.min(100, this.player.health + 30);
    if (this.player.car) { this.player.car.dead = false; this.player.car.health = this.player.car.maxHealth; }
    this.audio.intensity = 0.4;
    this.ui.hideScreens();
    this.ui.showBanner('FREE ROAM', 'VICE CITY IS YOURS', 'No timer. No rules. Just neon and horsepower.', 2.6);
    this.player.lastDamageT = 99;
  },
};
