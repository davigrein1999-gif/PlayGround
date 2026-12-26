// GTA VI: Afterglow — central game runtime: input, simulation, rendering, missions and HUD glue.
import {
  TAU, clamp, lerp, angleDiff, approachAngle, damp, rand, randInt, pick, chance,
  formatMoney, formatDist, smoothstep, loadSave, writeSave, clearSave, roundRect, rgba, mulberry32,
} from './utils.js';
import {
  WORLD, BLOCKS, VROADS, HROADS, PLACES, TAPE_SPOTS, PICKUP_SPOTS, getDistrict, isWalkable, insideLand,
} from './city.js';
import { World } from './world.js';
import {
  WEAPONS, makeVehicle, drawVehicle, drawVehicleShadow, drawPerson, randomPedLook,
} from './entities.js';
import { MISSIONS } from './missions.js';
import { SoundEngine, STATIONS } from './audio.js';
import { UI } from './ui.js';

const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const HOUR_SECONDS = 70; // one in-game hour lasts 70 real seconds
const G = 9.5; // unused gravity placeholder for readability of constants

const ZERO = { x: 0, y: 0, mag: 0 };
const carRadius = (car) => car.spec.h * 0.58;

// Optional native haptics (the Android wrapper exposes window.AndroidApp.vibrate).
// Silently does nothing in a desktop or mobile browser.
function haptic(ms) {
  try {
    const app = window.AndroidApp;
    if (app && typeof app.vibrate === 'function') app.vibrate(ms | 0);
  } catch (err) { /* haptics are best-effort */ }
}

function segCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((cx - x1) * dx + (cy - y1) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  const px = x1 + dx * t, py = y1 + dy * t;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy) <= r * r ? t : -1;
}

function loopLen(b) {
  const W = b.w + 72, H = b.h + 72, R = 42;
  return 2 * (W - 2 * R) + 2 * (H - 2 * R) + TAU * R;
}
function loopPose(b, s, dir) {
  const x0 = b.x - 36, y0 = b.y - 36, x1 = b.x + b.w + 36, y1 = b.y + b.h + 36;
  const W = x1 - x0, H = y1 - y0, R = 42, arc = Math.PI * R / 2, L = loopLen(b);
  const lw = W - 2 * R, lh = H - 2 * R;
  let t = ((dir > 0 ? s : L - s) % L + L) % L;
  let x, y, a;
  if (t < lw) { x = x0 + R + t; y = y0; a = 0; }
  else if ((t -= lw) < arc) { const th = -Math.PI / 2 + t / R; x = x1 - R + Math.cos(th) * R; y = y0 + R + Math.sin(th) * R; a = th + Math.PI / 2; }
  else if ((t -= arc) < lh) { x = x1; y = y0 + R + t; a = Math.PI / 2; }
  else if ((t -= lh) < arc) { const th = t / R; x = x1 - R + Math.cos(th) * R; y = y1 - R + Math.sin(th) * R; a = th + Math.PI / 2; }
  else if ((t -= arc) < lw) { x = x1 - R - t; y = y1; a = Math.PI; }
  else if ((t -= lw) < arc) { const th = Math.PI / 2 + t / R; x = x0 + R + Math.cos(th) * R; y = y1 - R + Math.sin(th) * R; a = th + Math.PI / 2; }
  else if ((t -= arc) < lh) { x = x0; y = y1 - R - t; a = -Math.PI / 2; }
  else { t -= lh; const th = Math.PI + t / R; x = x0 + R + Math.cos(th) * R; y = y0 + R + Math.sin(th) * R; a = th + Math.PI / 2; }
  if (dir < 0) a += Math.PI;
  return { x, y, a };
}

function timePhase(h) {
  let night, sunset = 0, dawn = 0;
  if (h >= 12) {
    night = smoothstep(18.0, 20.4, h);
    sunset = smoothstep(16.4, 18.1, h) * (1 - smoothstep(19.2, 20.5, h));
  } else {
    night = 1 - smoothstep(4.7, 6.6, h);
    dawn = smoothstep(4.3, 5.5, h) * (1 - smoothstep(5.9, 7.1, h));
  }
  return { night, sunset, dawn, light: clamp(night * 0.95 + sunset * 0.38 + dawn * 0.32, 0, 1) };
}

const PAINTS = ['#ff4fa3', '#38e8e0', '#ffd23f', '#ff8b3d', '#9a6bff', '#9cf05a', '#ff4b5c', '#f4f1ea', '#3d8bff', '#1fc7b6', '#f5c451', '#b8bec9'];
const SPRAY_COST = 120;
const AMMO_COST = 250;
const HEAL_COST = 100;
const TRAFFIC_TYPES = ['sedan', 'sedan', 'taxi', 'suv', 'pickup', 'sports', 'sedan', 'sports'];
const PARKED_SPOTS = [
  // starter ride beside Ocean Drive, steps from the player spawn
  [4738, 1645, -Math.PI / 2, 'sports', '#38e8e0'],
  [4738, 1990, Math.PI / 2, 'suv', '#f4f1ea'],
  [4738, 730, Math.PI / 2, 'taxi', '#ffd23f'],
  [4738, 2860, -Math.PI / 2, 'sports', '#ff8b3d'],
  [4738, 1150, Math.PI / 2, 'van', '#38e8e0'],
  [4738, 2250, Math.PI / 2, 'sedan', '#ff4fa3'],
  // Neon Strip parking lot
  [1998, 1238, Math.PI / 2, 'sedan', '#9a6bff'],
  [1998, 1326, Math.PI / 2, 'suv', '#ffd23f'],
  [1998, 1502, Math.PI / 2, 'taxi', '#ffd23f'],
  [2108, 1240, -Math.PI / 2, 'pickup', '#b8bec9'],
  [2108, 1592, -Math.PI / 2, 'sedan', '#38e8e0'],
  // Calle Ocho / Neon Club
  [1780, 1852, 0, 'sports', '#ff4b5c'],
  [1600, 1735, Math.PI / 2, 'sedan', '#f4f1ea'],
  // roadside parking on the avenues
  [1234, 780, -Math.PI / 2, 'sedan', '#ff4fa3'],
  [1234, 560, -Math.PI / 2, 'van', '#f4f1ea'],
  [1326, 2200, Math.PI / 2, 'taxi', '#ffd23f'],
  [1326, 2380, Math.PI / 2, 'suv', '#3d8bff'],
  [2214, 720, -Math.PI / 2, 'sports', '#f5c451'],
  [2306, 640, Math.PI / 2, 'sedan', '#b8bec9'],
  [2214, 3000, -Math.PI / 2, 'sedan', '#ff4fa3'],
  [3150, 800, -Math.PI / 2, 'suv', '#38e8e0'],
  [3238, 620, Math.PI / 2, 'sports', '#ff4b5c'],
  [3150, 2440, -Math.PI / 2, 'pickup', '#9cf05a'],
  [4036, 700, -Math.PI / 2, 'taxi', '#ffd23f'],
  [4144, 820, Math.PI / 2, 'sedan', '#ff8b3d'],
  [4036, 2380, -Math.PI / 2, 'sports', '#3d8bff'],
  [4144, 3000, Math.PI / 2, 'suv', '#f4f1ea'],
  [286, 760, -Math.PI / 2, 'pickup', '#b8bec9'],
  [378, 1260, Math.PI / 2, 'sedan', '#ff4fa3'],
  [286, 2050, -Math.PI / 2, 'taxi', '#ffd23f'],
  [378, 3060, Math.PI / 2, 'suv', '#38e8e0'],
  [900, 1064, 0, 'sedan', '#9a6bff'],
  [2450, 1064, 0, 'taxi', '#ffd23f'],
  [3600, 1064, 0, 'sports', '#ff4fa3'],
  [4320, 1064, 0, 'sedan', '#38e8e0'],
  [880, 1826, Math.PI, 'suv', '#f4f1ea'],
  [2400, 1826, Math.PI, 'sedan', '#ff8b3d'],
  [3600, 1826, Math.PI, 'van', '#3d8bff'],
  [880, 2576, 0, 'sedan', '#ff4fa3'],
  [1860, 2576, 0, 'sports', '#9cf05a'],
  [3600, 2576, 0, 'pickup', '#ffd23f'],
  [4320, 2576, 0, 'taxi', '#ffd23f'],
  [900, 3236, Math.PI, 'sedan', '#b8bec9'],
  [2450, 3236, Math.PI, 'suv', '#9a6bff'],
  [3560, 3236, Math.PI, 'sports', '#ff4fa3'],
  [4380, 3236, Math.PI, 'sedan', '#38e8e0'],
  [760, 326, 0, 'sedan', '#ff8b3d'],
  [3600, 326, 0, 'taxi', '#ffd23f'],
];

export class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    // Set by bootGame() when WebGL reports a software rasterizer (llvmpipe/SwiftShader).
    this.lowfx = document.documentElement.classList.contains('lowfx');
    this.mini = document.getElementById('minimap');
    this.miniCtx = this.mini.getContext('2d');
    this.world = new World();
    this.audio = new SoundEngine();
    this.ui = new UI();

    // Persistent-ish state containers (reset by resetGame).
    this.vehicles = []; this.peds = []; this.enemies = []; this.cops = [];
    this.bullets = []; this.particles = []; this.pickups = [];
    this.missionCars = {};
    this.completed = new Set(); this.tapes = new Set();
    this.missions = MISSIONS;
    this.player = { x: PLACES.playerStart.x, y: PLACES.playerStart.y, angle: PLACES.playerStart.angle };

    this.cam = { x: 3300, y: 1450, zoom: 1, shake: 0, sx: 0, sy: 0, w: 1280, h: 720 };
    this.view = { x0: 0, y0: 0, x1: 0, y1: 0, w: 1280, h: 720 };
    this.vignette = document.getElementById('vignette');

    this.started = false; this.paused = false; this.phoneOpen = false; this.ended = false; this.finaleOpen = false;
    this.touchMode = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    this.keys = new Set();
    this.mouse = { x: 640, y: 360, down: false };
    this.stickMove = { id: null, x: 0, y: 0, mag: 0, cx: 0, cy: 0 };
    this.stickAim = { id: null, x: 0, y: 0, mag: 0, cx: 0, cy: 0 };
    this.aimAngle = 0; this.aimWorld = null; this.wantFire = false;
    this.time = 0; this.attractT = 0; this.hurtFlash = 0; this.screenFlash = 0;
    this.glows = new Map();

    this.resetGame();
    this.bindInput();
    this.bindUI();
    this.resize();
    // Give the title screen time to paint and accept input before the (possibly
    // slow, on software rasterizers) poster frame is rendered behind it. If the
    // player starts before then, the poster is skipped entirely.
    this.posterAt = performance.now() + 1500;
    this.last = performance.now();
    this.raf = this.raf.bind(this);
    requestAnimationFrame(this.raf);
    window.__GAME__ = this;
  }

  // ======================================================================
  //  STATE SETUP / SAVE
  // ======================================================================
  resetGame() {
    const p = this.player;
    p.x = PLACES.playerStart.x; p.y = PLACES.playerStart.y; p.angle = PLACES.playerStart.angle;
    p.vx = 0; p.vy = 0; p.kind = 'player'; p.health = 100; p.armor = 0; p.car = null;
    p.walk = 0; p.movingAmt = 0; p.flash = 0; p.radius = 13; p.scale = 1; p.dead = false;

    this.cash = 500; this.clock = 18.35; this.clock = 18.0 + 21 / 60; this.day = 1; this.weekday = 5;
    this.wanted = 0; this.wantedPeak = 0; this.heatTimer = 0; this.copSpawnCd = 0; this.bustedTimer = 0;
    this.spawnGrace = 0; this.crimeLock = 0;

    this.weaponSlot = 0;
    this.weaponStates = WEAPONS.map((w) => ({ mag: w.mag, reserve: w.reserveStart }));
    this.weaponState = this.weaponStates[0]; this.weapon = WEAPONS[0];
    this.reloading = false; this.reloadTimer = 0; this.fireCooldown = 0;

    this.vehicles.length = 0; this.peds.length = 0; this.enemies.length = 0; this.cops.length = 0;
    this.bullets.length = 0; this.particles.length = 0; this.missionCars = {};
    this.completed = new Set(); this.tapes = new Set();
    this.mission = null; this.waypoint = null; this.missionPrompt = null; this.missionNote = null;
    this.holdTime = 0; this.tapeBonus = false; this.finaleShown = false; this.pendingFinale = 0;
    this.pendingIntro = 0; this.endFee = 0; this.trafficTimer = 0; this.pedTimer = 0;
    this.ended = false; this.endKind = 'wasted'; this.paused = false; this.phoneOpen = false; this.finaleOpen = false;

    this.pickups = PICKUP_SPOTS.map((s, i) => ({ ...s, taken: false, timer: 0, phase: i * 1.7 }));
    this.stats = { kills: 0, carsStolen: 0, distance: 0, shots: 0, busted: 0, wasted: 0, tapes: 0 };
    this.trafficTarget = 12; this.pedTarget = 26;

    this.spawnParkedCars();
    for (let i = 0; i < this.trafficTarget; i++) this.spawnTrafficCar();
    for (let i = 0; i < this.pedTarget; i++) this.spawnPed();
    this.spawnStarterPickups();

    this.audio.setRadioActive(false);
  }

  spawnStarterPickups() {
    // A couple of pickups within easy reach of the first beach steps.
    this.pickups.push({ x: 4905, y: 1565, type: 'ammo', taken: false, timer: 0, phase: 2.2, extra: true });
  }

  applySave(s) {
    if (!s || typeof s !== 'object') return;
    if (typeof s.cash === 'number') this.cash = Math.max(0, s.cash);
    if (typeof s.clock === 'number') this.clock = ((s.clock % 24) + 24) % 24;
    if (typeof s.day === 'number') this.day = s.day;
    if (typeof s.weekday === 'number') this.weekday = ((s.weekday % 7) + 7) % 7;
    if (Array.isArray(s.completed)) this.completed = new Set(s.completed.filter((id) => MISSIONS.some((m) => m.id === id)));
    if (Array.isArray(s.tapes)) this.tapes = new Set(s.tapes.filter((i) => Number.isInteger(i) && i >= 0 && i < TAPE_SPOTS.length));
    this.finaleShown = this.completed.size >= MISSIONS.length;
    if (s.player) {
      const pos = this.world.freeSpot(Number(s.player.x) || this.player.x, Number(s.player.y) || this.player.y, 13);
      this.player.x = pos.x; this.player.y = pos.y;
      this.player.health = clamp(Number(s.player.health) || 100, 20, 100);
      this.player.armor = clamp(Number(s.player.armor) || 0, 0, 100);
      this.player.angle = Number(s.player.angle) || 0;
    }
    if (Array.isArray(s.weaponStates)) {
      s.weaponStates.forEach((st, i) => {
        if (!st || !this.weaponStates[i]) return;
        const spec = WEAPONS[i];
        this.weaponStates[i].mag = clamp(Number(st.mag) || 0, 0, spec.mag);
        this.weaponStates[i].reserve = spec.reserveStart === Infinity ? Infinity
          : clamp(Number(st.reserve == null ? spec.reserveStart : st.reserve) || 0, 0, 9999);
      });
    }
    this.setWeaponSlot(clamp(Number(s.weaponSlot) || 0, 0, WEAPONS.length - 1), true);
    if (s.stats && typeof s.stats === 'object') Object.assign(this.stats, s.stats);
    if (typeof s.station === 'number') { this.audio.setStation(s.station); }
    this.tapeBonus = this.tapes.size >= TAPE_SPOTS.length;
  }

  saveGame(announce = false) {
    if (!this.started) return false;
    const p = this.player;
    const ok = writeSave({
      cash: Math.max(0, Math.round(this.cash)), clock: this.clock, day: this.day, weekday: this.weekday,
      completed: [...this.completed], tapes: [...this.tapes],
      player: { x: p.x, y: p.y, health: p.health, armor: p.armor, angle: p.angle },
      weaponSlot: this.weaponSlot,
      weaponStates: this.weaponStates.map((s) => ({ mag: s.mag, reserve: s.reserve === Infinity ? null : s.reserve })),
      stats: this.stats, station: this.audio.station,
    });
    if (ok && announce) this.ui.toast('Game saved', 'green', '💾');
    return ok;
  }

  begin(newGame = false) {
    if (this.started) return;
    const saved = newGame ? null : loadSave();
    if (newGame) clearSave();
    this.resetGame();
    if (saved) this.applySave(saved);
    this.started = true; this.paused = false; this.phoneOpen = false; this.ended = false; this.finaleOpen = false;
    this.audio.init();
    if (!saved) { this.audio.setStation(0); }
    this.audio.setRadioActive(false);
    this.ui.setAudioLabels(this.audio.muted);
    this.ui.hideStart();
    this.ui.setHud(true);
    this.ui.invalidate();
    this.cam.x = this.player.x; this.cam.y = this.player.y;
    this.cam.zoom = clamp(Math.hypot(this.w, this.h) / 1560, 0.52, 1.15);
    this.audio.setRadioActive(false);
    this.pendingIntro = 0; this.pendingFinale = 0;
    this.last = performance.now();
    if (!saved) {
      this.pendingIntro = 0.8;
    } else {
      this.ui.toast(`Welcome back — $${formatMoney(this.cash)}`, 'cyan', '🌴');
    }
    this.saveGame(false);
  }

  showIntro() {
    this.ui.dialog('LOLA CRUZ', "Fresh off the plane, huh? Good. Vice City runs on favours and nerve. Tap P or Tab to open your phone and pick a job — or just take the wheels outside for a spin.", '#ff4fa3', 8200);
    this.ui.toast('Press P / Tab for story jobs', 'cyan', '📱');
  }

  // ======================================================================
  //  INPUT
  // ======================================================================
  bindInput() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (this.started && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'KeyF', 'KeyE', 'KeyQ', 'KeyR', 'KeyP'].includes(code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(code);
      this.onKeyPress(code, e);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = false; });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        this.mouse.x = e.clientX; this.mouse.y = e.clientY;
        if (this.touchMode && this.stickMove.id === null && this.stickAim.id === null) {
          this.touchMode = false; document.body.classList.remove('touch-ui');
        }
      }
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button === 0) {
        this.touchMode = false; document.body.classList.remove('touch-ui');
        this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.down = true;
        e.preventDefault();
      }
    });
    window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && e.button === 0) this.mouse.down = false; });
    window.addEventListener('contextmenu', (e) => { if (this.started) e.preventDefault(); });
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.started && !this.ended && !this.finaleOpen) {
        this.keys.clear(); this.mouse.down = false;
        if (!this.paused && !this.phoneOpen) this.setPaused(true);
        this.saveGame(false);
      }
    });

    this.bindStick(document.getElementById('stick-move'), this.stickMove);
    this.bindStick(document.getElementById('stick-aim'), this.stickAim);
  }

  bindStick(el, state) {
    if (!el) return;
    const knob = el.querySelector('.stick-knob');
    const place = (e) => {
      const r = Math.max(26, el.clientWidth * 0.32);
      const dx = e.clientX - state.cx, dy = e.clientY - state.cy;
      const len = Math.hypot(dx, dy);
      const cl = len > 0 ? Math.min(1, len / r) : 0;
      state.x = len > 0 ? dx / len * cl : 0;
      state.y = len > 0 ? dy / len * cl : 0;
      state.mag = cl;
      knob.style.transform = `translate(${state.x * r}px, ${state.y * r}px)`;
    };
    el.addEventListener('pointerdown', (e) => {
      if (state.id !== null) return;
      state.id = e.pointerId;
      const rect = el.getBoundingClientRect();
      state.cx = rect.left + rect.width / 2; state.cy = rect.top + rect.height / 2;
      try { el.setPointerCapture(e.pointerId); } catch {}
      this.touchMode = true; document.body.classList.add('touch-ui');
      place(e); e.preventDefault(); e.stopPropagation();
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== state.id) return;
      place(e); e.preventDefault();
    });
    const end = (e) => {
      if (e.pointerId !== state.id) return;
      state.id = null; state.x = 0; state.y = 0; state.mag = 0;
      knob.style.transform = 'translate(0px, 0px)';
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  onKeyPress(code, e) {
    if (!this.started) {
      if (code === 'Enter' || code === 'NumpadEnter') { const b = loadSave() ? document.getElementById('btn-start') : document.getElementById('btn-new'); if (b) b.click(); }
      return;
    }
    if (this.ended) { if (code === 'Enter' || code === 'NumpadEnter') this.respawn(); return; }
    if (this.finaleOpen) { if (code === 'Enter' || code === 'NumpadEnter') this.closeFinale(); return; }
    if (this.phoneOpen) {
      if (code === 'Escape' || code === 'KeyP' || code === 'Tab') this.closePhone();
      return;
    }
    if (this.paused) {
      if (code === 'Escape') this.setPaused(false);
      return;
    }
    switch (code) {
      case 'Escape': this.setPaused(true); break;
      case 'KeyP': case 'Tab': this.openPhone(); break;
      case 'KeyF': this.toggleVehicle(); break;
      case 'KeyE': this.interact(); break;
      case 'KeyR': this.startReload(); break;
      case 'KeyQ': this.cycleRadio(); break;
      case 'Digit1': case 'Numpad1': this.setWeaponSlot(0); break;
      case 'Digit2': case 'Numpad2': this.setWeaponSlot(1); break;
      case 'Digit3': case 'Numpad3': this.setWeaponSlot(2); break;
      case 'KeyM': this.toggleMute(); break;
      default: break;
    }
  }

  bindUI() {
    const $ = (id) => document.getElementById(id);
    $('btn-start').addEventListener('click', () => { this.audio.init(); this.audio.sfx('uiBig'); this.begin(false); });
    $('btn-new').addEventListener('click', () => { this.audio.init(); this.audio.sfx('uiBig'); this.begin(true); });
    $('phone-close').addEventListener('click', () => this.closePhone());
    $('phone-overlay').addEventListener('pointerdown', (e) => { if (e.target === $('phone-overlay')) this.closePhone(); });
    $('btn-resume').addEventListener('click', () => this.setPaused(false));
    $('btn-pause-phone').addEventListener('click', () => { this.setPaused(false); this.openPhone(); });
    $('btn-audio2').addEventListener('click', () => this.toggleMute());
    $('btn-restart').addEventListener('click', () => this.restartFromSave());
    $('btn-respawn').addEventListener('click', () => this.respawn());
    $('btn-finale-continue').addEventListener('click', () => this.closeFinale());
    $('weapon-card').addEventListener('click', () => this.cycleWeapon());
    const pauseBtn = $('btn-pause-hud');
    if (pauseBtn) pauseBtn.addEventListener('click', () => this.setPaused(true));
    const tap = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', () => { this.touchMode = true; fn(); }); };
    tap('tbtn-use', () => { if (this.started && !this.paused && !this.phoneOpen && !this.ended) this.interact(); });
    tap('tbtn-car', () => { if (this.started && !this.paused && !this.phoneOpen && !this.ended) this.toggleVehicle(); });
    tap('tbtn-reload', () => { if (this.started && !this.paused && !this.phoneOpen && !this.ended) this.startReload(); });
    tap('tbtn-phone', () => { if (this.started) this.openPhone(); });
    tap('tbtn-radio', () => { if (this.started && !this.paused && !this.phoneOpen && !this.ended) this.cycleRadio(); });
    // Weapon slots are direct-select buttons on the HUD card.
    for (const slot of document.querySelectorAll('#weapon-slots .slot')) {
      slot.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.started || this.ended || this.paused || this.phoneOpen) return;
        this.setWeaponSlot(Number(slot.dataset.slot));
      });
    }
    // Never leave keyboard focus parked on a HUD/menu button (Enter/Space would re-trigger it in play).
    document.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (btn) btn.blur();
    });
    this.ui.bind({ startMission: (id) => this.startMission(id) });
    if (this.touchMode) document.body.classList.add('touch-ui');
  }

  moveInput() {
    const k = this.keys;
    let kx = ((k.has('KeyD') || k.has('ArrowRight')) ? 1 : 0) - ((k.has('KeyA') || k.has('ArrowLeft')) ? 1 : 0);
    let ky = ((k.has('KeyS') || k.has('ArrowDown')) ? 1 : 0) - ((k.has('KeyW') || k.has('ArrowUp')) ? 1 : 0);
    const km = Math.hypot(kx, ky);
    if (km > 1) { kx /= km; ky /= km; }
    if (this.stickMove.mag > 0.12) {
      return { x: this.stickMove.x, y: this.stickMove.y, mag: this.stickMove.mag, sprint: this.stickMove.mag > 0.92 };
    }
    return { x: kx, y: ky, mag: Math.min(1, km), sprint: k.has('ShiftLeft') || k.has('ShiftRight') };
  }

  // ======================================================================
  //  SPAWNING
  // ======================================================================
  vehicleNear(x, y, min, exclude = null) {
    for (const v of this.vehicles) {
      if (v === exclude) continue;
      if (Math.hypot(v.x - x, v.y - y) < min) return true;
    }
    return false;
  }

  spawnParkedCars() {
    for (const [x, y, angle, type, color] of PARKED_SPOTS) {
      if (this.world.blockedAt(x, y, 21) || this.vehicleNear(x, y, 62)) continue;
      const car = makeVehicle(type, x, y, angle, color, { mode: 'parked', parked: true });
      car.brakeLight = false;
      this.vehicles.push(car);
    }
  }

  loopCarCount() {
    let n = 0;
    for (const v of this.vehicles) if (v.mode === 'traffic') n++;
    return n;
  }

  spawnTrafficCar(nearX, nearY) {
    for (let attempt = 0; attempt < 22; attempt++) {
      const b = BLOCKS[randInt(0, BLOCKS.length - 1)];
      const L = loopLen(b);
      const s = rand(L), dir = chance(0.5) ? 1 : -1;
      const pose = loopPose(b, s, dir);
      if (nearX !== undefined) {
        const d = Math.hypot(pose.x - nearX, pose.y - nearY);
        if (d < 560 || d > 1280) continue;
      }
      if (this.world.blockedAt(pose.x, pose.y, 22) || this.vehicleNear(pose.x, pose.y, 110)) continue;
      const type = pick(TRAFFIC_TYPES);
      const car = makeVehicle(type, pose.x, pose.y, pose.a, pick(PAINTS), { mode: 'traffic' });
      const speed = rand(150, 230);
      car.loop = { block: b.id, dir, s, speed, cruise: speed };
      car.vx = Math.cos(pose.a) * speed; car.vy = Math.sin(pose.a) * speed;
      car.brakeLight = false;
      this.vehicles.push(car);
      return car;
    }
    return null;
  }

  spawnPed(nearX, nearY) {
    for (let attempt = 0; attempt < 32; attempt++) {
      const b = pick(BLOCKS);
      const side = randInt(0, 3), t = Math.random();
      let x, y;
      if (side === 0) { x = b.x + 20 + t * (b.w - 40); y = b.y + 20; }
      else if (side === 1) { x = b.x + b.w - 20; y = b.y + 20 + t * (b.h - 40); }
      else if (side === 2) { x = b.x + 20 + t * (b.w - 40); y = b.y + b.h - 20; }
      else { x = b.x + 20; y = b.y + 20 + t * (b.h - 40); }
      if (nearX !== undefined) {
        const d = Math.hypot(x - nearX, y - nearY);
        if (d < 520 || d > 1220) continue;
      }
      if (this.world.blockedAt(x, y, 12)) continue;
      const look = randomPedLook();
      const ped = {
        x, y, angle: rand(TAU), vx: 0, vy: 0, walk: rand(TAU), movingAmt: 0, speed: rand(42, 74),
        health: 42, maxHealth: 42, kind: 'ped', panic: 0, dir: rand(TAU), dirTimer: rand(0.4, 3),
        hitCd: 0, flash: 0, seed: rand(10), ...look,
      };
      this.peds.push(ped);
      return ped;
    }
    return null;
  }

  spawnEnemies(list) {
    for (const s of list) {
      const pos = this.world.freeSpot(s.x, s.y, 12);
      const look = randomPedLook();
      this.enemies.push({
        x: pos.x, y: pos.y, hx: pos.x, hy: pos.y, angle: rand(TAU), vx: 0, vy: 0,
        walk: rand(TAU), movingAmt: 0, speed: rand(95, 120), health: 60, maxHealth: 60, kind: 'enemy',
        shirt: pick(['#5a1f33', '#4b2233', '#3d2547', '#5e2a1d']), skin: look.skin, scale: 1,
        shootCd: rand(0.5, 1.3), flash: 0, seed: rand(100), strafe: chance(0.5) ? 1 : -1,
      });
    }
  }

  spawnCopAt(x, y) {
    const pos = this.world.freeSpot(x + rand(-16, 16), y + rand(-16, 16), 12);
    const look = randomPedLook();
    this.cops.push({
      x: pos.x, y: pos.y, angle: rand(TAU), vx: 0, vy: 0, walk: rand(TAU), movingAmt: 0,
      speed: 128 + this.wanted * 5, health: 58, maxHealth: 58, kind: 'cop', skin: look.skin,
      shootCd: rand(0.5, 1.1), flash: 0, seed: rand(100), provoked: false, strafe: chance(0.5) ? 1 : -1,
    });
  }

  copTargets() {
    const w = this.wanted;
    return {
      foot: w <= 0 ? 0 : Math.min(5, w + (w >= 4 ? 1 : 0)),
      cars: w >= 2 ? Math.min(3, w - 1) : 0,
    };
  }

  copCarCount() {
    let n = 0;
    for (const v of this.vehicles) if (v.mode === 'cop' && !v.wreck) n++;
    return n;
  }

  spawnNearRoad(minD, maxD) {
    for (let i = 0; i < 28; i++) {
      const d = rand(minD, maxD), a = rand(TAU);
      const x = clamp(this.player.x + Math.cos(a) * d, 230, WORLD.w - 230);
      const y = clamp(this.player.y + Math.sin(a) * d, 230, WORLD.h - 230);
      let best = null, bd = 1e9;
      for (const v of VROADS) { const dd = Math.abs(x - v.c); if (dd < bd) { bd = dd; best = { x: v.c + (chance(0.5) ? 1 : -1) * v.w * 0.22, y, a: Math.PI / 2 }; } }
      for (const h of HROADS) { const dd = Math.abs(y - h.c); if (dd < bd) { bd = dd; best = { x, y: h.c + (chance(0.5) ? 1 : -1) * h.w * 0.22, a: 0 }; } }
      if (Math.hypot(best.x - this.player.x, best.y - this.player.y) < minD * 0.72) continue;
      if (!isWalkable(best.x, best.y) || this.world.blockedAt(best.x, best.y, 24)) continue;
      if (this.vehicleNear(best.x, best.y, 96)) continue;
      return best;
    }
    return null;
  }

  spawnCopCar() {
    const pt = this.spawnNearRoad(540, 860);
    if (!pt) return null;
    const car = makeVehicle('police', pt.x, pt.y, pt.a + (chance(0.5) ? 0 : Math.PI), '#2c5fbf', { mode: 'cop', driver: 'cop', siren: true, wantedFor: 'wanted' });
    car.brakeLight = false;
    this.vehicles.push(car);
    return car;
  }

  spawnFootCopNear() {
    for (let i = 0; i < 24; i++) {
      const a = rand(TAU), d = rand(420, 760);
      const x = clamp(this.player.x + Math.cos(a) * d, 200, WORLD.w - 200);
      const y = clamp(this.player.y + Math.sin(a) * d, 200, WORLD.h - 200);
      if (!isWalkable(x, y) || this.world.blockedAt(x, y, 12)) continue;
      this.spawnCopAt(x, y);
      return true;
    }
    return false;
  }

  // ======================================================================
  //  FRAME LOOP
  // ======================================================================
  resize() {
    // Software rasterizers (llvmpipe / SwiftShader / Android emulator) render the
    // canvas on the CPU, so cap the backing store at 1x there. Real GPUs stay at 2x.
    const dpr = Math.min(window.devicePixelRatio || 1, this.lowfx ? 1 : 2);
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    this.cam.w = this.w; this.cam.h = this.h;
    if (!this.started) this.posterDirty = true;
  }

  raf(now) {
    const dt = Math.min(0.033, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    // Before the player starts, paint one poster frame behind the title screen and
    // stop rendering. Software WebGL (SwiftShader) takes seconds per city frame,
    // which would otherwise starve the title screen's buttons on slower machines.
    if (!this.started) {
      if (this.posterDirty && now >= this.posterAt) {
        this.posterDirty = false;
        try {
          this.poseAttract();
          this.updateAttract(dt);
          this.render();
        } catch (err) {
          console.error('render error', err);
        }
      }
      requestAnimationFrame(this.raf);
      return;
    }
    try {
      this.update(dt);
    } catch (err) {
      console.error('update error', err);
    }
    try {
      this.render();
    } catch (err) {
      console.error('render error', err);
    }
    requestAnimationFrame(this.raf);
  }

  poseAttract() {
    this.cam.x = 2330;
    this.cam.y = 1420;
    this.cam.zoom = clamp(Math.hypot(this.w, this.h) / 1560, 0.52, 1.15) * 0.92;
    this.cam.shake = 0;
  }

  update(dt) {
    this.time += dt;
    if (!this.started) {
      this.updateAttract(dt);
      this.updateParticles(dt);
      return;
    }
    if (this.paused || this.phoneOpen || this.ended || this.finaleOpen) return;

    this.clock += dt / HOUR_SECONDS;
    if (this.clock >= 24) { this.clock -= 24; this.day++; this.weekday = (this.weekday + 1) % 7; }
    if (this.spawnGrace > 0) this.spawnGrace -= dt;
    if (this.crimeLock > 0) this.crimeLock -= dt;
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.4);
    if (this.pendingIntro > 0) { this.pendingIntro -= dt; if (this.pendingIntro <= 0) this.showIntro(); }

    const mv = this.moveInput();
    this.computeAim(mv);
    this.updatePlayer(dt, mv);
    this.updateWeapons(dt);
    this.updateVehicles(dt, mv);
    this.updateCarCollisions(dt);
    if (this.player.car) { this.player.x = this.player.car.x; this.player.y = this.player.car.y; }
    this.updateHostiles(dt);
    this.updatePeds(dt);
    this.updateBullets(dt);
    this.updatePickups(dt);
    this.updateWanted(dt);
    this.updateMission(dt);
    this.updateParticles(dt);
    this.updateCamera(dt);
    this.updateAudio(dt, mv);
    this.updateHud();

    if (this.pendingFinale > 0) {
      this.pendingFinale -= dt;
      if (this.pendingFinale <= 0 && !this.finaleOpen) this.openFinale();
    }
  }

  updateAttract(dt) {
    this.attractT += dt;
    for (const car of this.vehicles) {
      if (car.mode === 'traffic' && car.loop) {
        const b = BLOCKS[car.loop.block];
        const L = loopLen(b);
        car.loop.s = ((car.loop.s + car.loop.dir * car.loop.speed * dt) % L + L) % L;
        const pose = loopPose(b, car.loop.s, car.loop.dir);
        car.x = pose.x; car.y = pose.y; car.angle = pose.a;
        car.vx = Math.cos(pose.a) * car.loop.speed * car.loop.dir;
        car.vy = Math.sin(pose.a) * car.loop.speed * car.loop.dir;
      } else if ((car.mode === 'parked' || car.mode === 'wreck') && Math.abs(car.vx) + Math.abs(car.vy) > 2) {
        this.settleParkedCar(car, dt);
      }
    }
    this.updatePeds(dt);
    if (!this.started) {
      const tx = 3480 - Math.cos(this.attractT * 0.032) * 1150;
      const ty = 1420 + Math.sin(this.attractT * 0.047) * 520;
      this.cam.x = damp(this.cam.x, tx, 0.8, dt);
      this.cam.y = damp(this.cam.y, ty, 0.8, dt);
      const base = clamp(Math.hypot(this.w, this.h) / 1560, 0.52, 1.15);
      this.cam.zoom = damp(this.cam.zoom, base * 0.92, 1.5, dt);
      this.cam.shake = 0;
    }
  }

  updateCamera(dt) {
    const p = this.player, car = p.car;
    let tx = p.x, ty = p.y;
    if (car) { tx += car.vx * 0.2; ty += car.vy * 0.2; }
    const base = clamp(Math.hypot(this.w, this.h) / 1560, 0.52, 1.15);
    const tz = base * (car ? 0.88 : 1.0);
    this.cam.zoom = damp(this.cam.zoom, tz, 3.2, dt);
    this.cam.x = damp(this.cam.x, tx, car ? 5.2 : 7.5, dt);
    this.cam.y = damp(this.cam.y, ty, car ? 5.2 : 7.5, dt);
    const hw = this.w / 2 / this.cam.zoom, hh = this.h / 2 / this.cam.zoom;
    if (WORLD.w > hw * 2) this.cam.x = clamp(this.cam.x, hw, WORLD.w - hw); else this.cam.x = WORLD.w / 2;
    if (WORLD.h > hh * 2) this.cam.y = clamp(this.cam.y, hh, WORLD.h - hh); else this.cam.y = WORLD.h / 2;
    this.cam.shake = Math.max(0, this.cam.shake - this.cam.shake * 8 * dt - 3 * dt);
  }

  computeAim(mv) {
    const p = this.player;
    let angle = this.aimAngle, hasAim = false;
    if (this.touchMode) {
      if (this.stickAim.mag > 0.22) {
        angle = Math.atan2(this.stickAim.y, this.stickAim.x); hasAim = true; this.aimWorld = null;
      } else if (mv.mag > 0.2 && !p.car) {
        angle = Math.atan2(mv.y, mv.x); hasAim = true; this.aimWorld = null;
      } else if (p.car) {
        angle = p.car.angle; this.aimWorld = null;
      }
    } else {
      const wx = this.cam.x + (this.mouse.x - this.w / 2) / this.cam.zoom;
      const wy = this.cam.y + (this.mouse.y - this.h / 2) / this.cam.zoom;
      this.aimWorld = { x: wx, y: wy };
      const ox = p.car ? p.car.x : p.x, oy = p.car ? p.car.y : p.y;
      angle = Math.atan2(wy - oy, wx - ox);
      hasAim = true;
    }
    if (hasAim) this.aimAngle = angle;
    this.wantFire = this.touchMode ? this.stickAim.mag > 0.55 : this.mouse.down;
  }

  updatePlayer(dt, mv) {
    const p = this.player;
    if (p.car) {
      const car = p.car;
      const input = {
        throttle: Math.abs(mv.y) > 0.08 ? -mv.y : 0,
        steer: Math.abs(mv.x) > 0.08 ? mv.x : 0,
        handbrake: this.keys.has('Space'),
      };
      this.driveCarPhysics(car, input, dt, { smoke: true });
      p.x = car.x; p.y = car.y; p.angle = car.angle; p.vx = car.vx; p.vy = car.vy;
      p.walk += Math.hypot(car.vx, car.vy) * dt * 0.04;
      if (this.audio.ctx && !this.audio.musicWanted) this.audio.setRadioActive(true);
      // traffic cars colliding with the player car are handled in updateCarCollisions
      return;
    }
    const spd = mv.sprint ? 265 : 170;
    const moving = mv.mag > 0.04;
    const tvx = moving ? mv.x * spd : 0, tvy = moving ? mv.y * spd : 0;
    p.vx = damp(p.vx, tvx, moving ? 11 : 15, dt);
    p.vy = damp(p.vy, tvy, moving ? 11 : 15, dt);
    p.x += p.vx * dt; p.y += p.vy * dt;
    const hit = this.world.resolveCircle(p, p.radius);
    if (hit) {
      const vn = p.vx * hit.nx + p.vy * hit.ny;
      if (vn < 0) { p.vx -= vn * hit.nx; p.vy -= vn * hit.ny; }
    }
    p.x = clamp(p.x, 30, WORLD.w - 30); p.y = clamp(p.y, 30, WORLD.h - 30);
    const sp = Math.hypot(p.vx, p.vy);
    p.walk += sp * dt * 0.082;
    p.movingAmt = damp(p.movingAmt, clamp(sp / 170, 0, 1.45), 10, dt);
    p.angle = approachAngle(p.angle, this.aimAngle, 26 * dt);
    if (this.hurtFlash > 0.02 && sp < 40) { /* keep control while stunned */ }
  }

  // ======================================================================
  //  WEAPONS
  // ======================================================================
  syncWeapon() {
    this.weapon = WEAPONS[this.weaponSlot];
    this.weaponState = this.weaponStates[this.weaponSlot];
  }
  setWeaponSlot(i, silent = false) {
    i = clamp(i | 0, 0, WEAPONS.length - 1);
    this.weaponSlot = i; this.syncWeapon();
    if (this.reloading) { this.reloading = false; this.reloadTimer = 0; }
    this.fireCooldown = Math.max(this.fireCooldown, 0.12);
    if (!silent) { this.audio.sfx('ui'); this.ui.invalidate(); }
  }
  cycleWeapon() {
    if (this.ended || this.paused || this.phoneOpen) return;
    this.setWeaponSlot((this.weaponSlot + 1) % WEAPONS.length);
  }
  giveAmmo(slot, amount) {
    const st = this.weaponStates[slot]; if (!st) return;
    const spec = WEAPONS[slot];
    if (st.reserve === Infinity) return;
    st.reserve = clamp(st.reserve + amount, 0, 999);
    this.ui.invalidate();
  }
  startReload() {
    if (!this.started || this.ended || this.paused || this.phoneOpen) return;
    if (this.reloading) return;
    const st = this.weaponState, w = this.weapon;
    if (st.mag >= w.mag) return;
    if (st.reserve <= 0) { this.ui.toast('Out of ammo', 'red', '✖'); this.audio.sfx('empty'); return; }
    this.reloading = true; this.reloadTimer = w.reload;
    this.audio.sfx('reload'); this.ui.invalidate();
  }
  finishReload() {
    const st = this.weaponState, w = this.weapon;
    const need = w.mag - st.mag;
    if (st.reserve === Infinity) { st.mag = w.mag; }
    else { const take = Math.min(need, st.reserve); st.mag += take; st.reserve -= take; }
    this.reloading = false; this.reloadTimer = 0; this.ui.invalidate();
  }
  updateWeapons(dt) {
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) this.finishReload();
    }
    if (this.wantFire && this.fireCooldown <= 0) this.tryFire(this.aimAngle);
  }
  tryFire(aim) {
    if (this.reloading || this.ended) return;
    const p = this.player, w = this.weapon, st = this.weaponState;
    if (st.mag <= 0) {
      this.fireCooldown = 0.25; this.audio.sfx('empty');
      if (st.reserve > 0) this.startReload();
      return;
    }
    st.mag--; this.fireCooldown = w.rate; this.stats.shots++;
    let ox, oy;
    if (p.car) {
      const s = p.car.spec;
      ox = p.car.x + Math.cos(aim) * s.w * 0.46; oy = p.car.y + Math.sin(aim) * s.w * 0.46;
    } else {
      ox = p.x + Math.cos(aim) * 18; oy = p.y + Math.sin(aim) * 18;
    }
    for (let i = 0; i < w.pellets; i++) {
      const a = aim + (Math.random() * 2 - 1) * w.spread;
      this.bullets.push({
        x: ox, y: oy, px: ox, py: oy, vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed,
        life: (w.range + rand(-30, 40)) / w.speed, dmg: w.dmg, fromPlayer: true, kick: w.kick, color: '#fff1c2',
      });
    }
    this.particles.push({ type: 'flash', x: ox, y: oy, life: 0.07, maxLife: 0.07, size: 26 + w.kick * 8, color: '#ffe9a8', vx: 0, vy: 0 });
    this.audio.sfx(w.sfx);
    this.cam.shake = Math.max(this.cam.shake, w.kick * 1.7);
    this.pedsPanic(ox, oy, 340);
    this.ui.invalidate();
  }

  // ======================================================================
  //  CAR PHYSICS
  // ======================================================================
  driveCarPhysics(car, input, dt, opts = {}) {
    const s = car.spec;
    const thr = clamp(input.throttle || 0, -1, 1);
    const steer = clamp(input.steer || 0, -1, 1);
    const hb = !!input.handbrake;
    let fx = Math.cos(car.angle), fy = Math.sin(car.angle);
    const startFwd = car.vx * fx + car.vy * fy;
    const maxF = s.max * (opts.maxMul || 1), maxR = s.max * 0.42;
    // Steering rotates heading first.
    const sr = clamp(Math.abs(startFwd) / s.max, 0, 1);
    const assist = 0.34 + 0.66 * clamp(Math.abs(startFwd) / 140, 0, 1);
    const turn = steer * s.turn * (1 - sr * 0.44) * assist * (hb ? 1.3 : 1) * (startFwd >= 0 ? 1 : -1);
    car.angle += turn * dt;
    const nfx = Math.cos(car.angle), nfy = Math.sin(car.angle);
    let vf = car.vx * nfx + car.vy * nfy;
    let vl = -car.vx * nfy + car.vy * nfx;

    if (thr > 0.05) {
      if (vf < -8) vf += s.brake * thr * dt;
      else vf += s.accel * thr * (1 - clamp(vf / maxF, 0, 1) * 0.6) * dt;
    } else if (thr < -0.05) {
      if (vf > 8) vf += s.brake * thr * dt;
      else vf += s.accel * 0.64 * thr * (1 - clamp(-vf / maxR, 0, 1) * 0.55) * dt;
    } else {
      vf *= Math.exp(-0.55 * dt);
      if (Math.abs(vf) < 3) vf = 0;
    }
    if (hb) vf *= Math.exp(-2.7 * dt);
    vf = clamp(vf, -maxR, maxF);

    const grip = (hb ? 1.75 : 8.4) * (opts.grip || 1) * (1 - sr * 0.24);
    const latBefore = vl;
    vl *= Math.exp(-grip * dt);

    car.vx = nfx * vf - nfy * vl;
    car.vy = nfy * vf + nfx * vl;
    car.x += car.vx * dt; car.y += car.vy * dt;
    car.throttle = thr; car.steer = steer; car.handbrake = hb;
    car.brakeLight = thr < -0.05 || hb;
    car.wheelSpin += vf * dt * 0.045;
    car.skid = (hb || Math.abs(latBefore) > 110) && Math.abs(vf) > 90;
    if (car.mode === 'player') this.stats.distance += Math.hypot(car.vx, car.vy) * dt;
    if (opts.smoke && car.skid && Math.random() < dt * 34) {
      const bx = car.x - nfx * s.w * 0.3, by = car.y - nfy * s.w * 0.3;
      this.addSmoke(bx + rand(-12, 12), by + rand(-12, 12), rand(-16, 16), rand(-16, 16), rand(0.45, 0.9), rand(8, 15), '#d8d2e6');
    }
    this.resolveCarWorld(car);
  }

  resolveCarWorld(car) {
    const s = car.spec;
    const fx = Math.cos(car.angle), fy = Math.sin(car.angle);
    const r = s.h * 0.56;
    let hitAny = null;
    for (const off of [s.w * 0.27, -s.w * 0.27]) {
      const probe = { x: car.x + fx * off, y: car.y + fy * off };
      const px = probe.x, py = probe.y;
      const hit = this.world.resolveCircle(probe, r);
      if (!hit) continue;
      const dx = probe.x - px, dy = probe.y - py;
      car.x += dx; car.y += dy;
      const dn = Math.hypot(dx, dy);
      const ux = dn > 1e-4 ? dx / dn : hit.nx, uy = dn > 1e-4 ? dy / dn : hit.ny;
      if (ux === 0 && uy === 0) continue;
      const vn = car.vx * ux + car.vy * uy;
      if (vn < 0) {
        car.vx -= vn * ux * 1.12; car.vy -= vn * uy * 1.12;
        const impact = -vn;
        if (impact > 135 && car.collisionCooldown <= 0) {
          car.collisionCooldown = 0.32;
          this.vehicleImpact(car, impact, car.x + fx * off, car.y + fy * off, hit);
        }
      }
      hitAny = hit;
    }
    car.x = clamp(car.x, 24, WORLD.w - 24); car.y = clamp(car.y, 24, WORLD.h - 24);
    return hitAny;
  }

  settleParkedCar(car, dt) {
    const speed = Math.hypot(car.vx, car.vy);
    if (speed < 3) { car.vx = 0; car.vy = 0; return; }
    const f = Math.exp(-(car.mode === 'wreck' ? 3.6 : 2.4) * dt);
    car.vx *= f; car.vy *= f;
    car.x += car.vx * dt; car.y += car.vy * dt;
    this.resolveCarWorld(car);
  }

  vehicleImpact(car, impact, x, y, hit) {
    const dmg = Math.max(0, (impact - 130) * 0.052);
    this.audio.sfx('crash', clamp(impact / 560, 0.15, 1.5));
    if (dmg > 0.4) this.damageCar(car, dmg, x, y, false);
    for (let i = 0; i < 4; i++) {
      this.particles.push({ type: 'spark', x, y, vx: rand(-90, 90), vy: rand(-90, 90), life: rand(0.15, 0.35), maxLife: 0.35, size: rand(1.2, 2.4), color: '#ffd98a', drag: 3 });
    }
    if (car.mode === 'player') this.cam.shake = Math.max(this.cam.shake, Math.min(13, impact / 42));
  }

  damageCar(car, amount, x = car.x, y = car.y, byPlayer = false) {
    if (car.wreck || amount <= 0) return;
    car.hp -= amount;
    if (car.mode === 'player') {
      this.cam.shake = Math.max(this.cam.shake, Math.min(8, amount * 0.6));
      if (Math.random() < 0.4) this.addSmoke(x + rand(-10, 10), y + rand(-10, 10), rand(-20, 20), rand(-24, 4), rand(0.4, 0.8), rand(8, 14), '#3a3550');
    }
    if (car.mode === 'cop' && byPlayer) {
      for (const c of this.cops) c.provoked = true;
      if (this.wanted < 2) this.addWanted(2, 'ASSAULTING AN OFFICER');
    }
    if (car.hp <= 0) this.explodeCar(car, byPlayer);
  }

  explodeCar(car, byPlayer = false) {
    if (car.wreck) return;
    car.wreck = true; car.hp = 0; car.brakeLight = false; car.skid = false;
    car.driver = null; car.throttle = 0; car.steer = 0;
    const cx = car.x, cy = car.y;
    const wasPlayer = this.player.car === car;
    const wasCop = car.mode === 'cop';
    car.mode = 'wreck'; car.vx = 0; car.vy = 0; car.wreckTimer = 32;
    if (wasPlayer) {
      this.player.car = null; this.audio.setRadioActive(false);
      const spot = this.world.freeSpot(cx + rand(-1, 1) * 58, cy + rand(-1, 1) * 58, 13);
      const p = this.player; p.x = spot.x; p.y = spot.y; p.vx = 0; p.vy = 0;
      p.health = Math.max(1, p.health - 42);
      this.hurtFlash = 1;
    }
    if (wasCop) {
      for (let i = 0; i < 2; i++) this.spawnCopAt(cx + rand(-40, 40), cy + rand(-40, 40));
      this.cops.forEach((c) => { c.provoked = true; });
    }
    this.explodeAt(cx, cy, 138, 58, byPlayer);
  }

  explodeAt(x, y, radius, dmg, byPlayer = false) {
    this.audio.sfx('explosion');
    this.cam.shake = Math.max(this.cam.shake, 16);
    this.particles.push({ type: 'flash', x, y, life: 0.16, maxLife: 0.16, size: radius * 0.9, color: '#fff1bc', vx: 0, vy: 0 });
    this.particles.push({ type: 'ring', x, y, life: 0.5, maxLife: 0.5, size: 24, grow: radius * 1.25, color: '#ffd166', vx: 0, vy: 0 });
    for (let i = 0; i < 18; i++) {
      const a = rand(TAU), sp = rand(70, 340);
      this.particles.push({ type: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.25, 0.65), maxLife: 0.65, size: rand(1.4, 3.4), color: pick(['#ffd166', '#ff8b3d', '#ff4fa3', '#fff6d6']), drag: 2.4 });
    }
    for (let i = 0; i < 14; i++) {
      const a = rand(TAU), sp = rand(16, 105);
      this.particles.push({ type: 'smoke', x: x + rand(-16, 16), y: y + rand(-16, 16), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 14, life: rand(0.9, 2.0), maxLife: 2.0, size: rand(14, 30), grow: rand(20, 44), color: pick(['#3a3450', '#4a4360', '#2a2540']), drag: 1.3 });
    }
    this.pedsPanic(x, y, radius + 160);
    const fall = (d) => 1 - clamp(d / (radius + 12), 0, 1) * 0.68;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]; const d = Math.hypot(e.x - x, e.y - y);
      if (d > radius + 10) continue;
      e.health -= dmg * fall(d); e.flash = 0.2;
      const a = Math.atan2(e.y - y, e.x - x) || rand(TAU); e.vx += Math.cos(a) * 280; e.vy += Math.sin(a) * 280;
      if (e.health <= 0) { this.enemies.splice(i, 1); this.onEnemyKilled(e); }
    }
    for (let i = this.cops.length - 1; i >= 0; i--) {
      const c = this.cops[i]; const d = Math.hypot(c.x - x, c.y - y);
      if (d > radius + 10) continue;
      c.health -= dmg * fall(d); c.flash = 0.2; c.provoked = true;
      const a = Math.atan2(c.y - y, c.x - x) || rand(TAU); c.vx += Math.cos(a) * 280; c.vy += Math.sin(a) * 280;
      if (c.health <= 0) { this.cops.splice(i, 1); this.onCopDown(c); }
    }
    let killedPeds = 0;
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i]; const d = Math.hypot(p.x - x, p.y - y);
      if (d > radius + 8) continue;
      p.health -= dmg * fall(d); p.flash = 0.2; p.panic = 4;
      const a = Math.atan2(p.y - y, p.x - x) || rand(TAU); p.vx += Math.cos(a) * 300; p.vy += Math.sin(a) * 300;
      if (p.health <= 0) { this.peds.splice(i, 1); killedPeds++; }
    }
    if (byPlayer && killedPeds > 0) this.reportCrime('explosion');
    for (const v of this.vehicles) {
      if (v.wreck) continue;
      const d = Math.hypot(v.x - x, v.y - y);
      if (d > radius + 36) continue;
      this.damageCar(v, dmg * fall(d) * 0.9, v.x, v.y, byPlayer);
    }
    const pl = this.player;
    if (!pl.car) {
      const d = Math.hypot(pl.x - x, pl.y - y);
      if (d < radius) this.damagePlayer(dmg * fall(d) * 0.85, 'explosion');
    }
  }

  addSmoke(x, y, vx, vy, life, size, color = '#3a3550', grow = 22) {
    if (this.particles.length > 420) return;
    this.particles.push({ type: 'smoke', x, y, vx, vy, life, maxLife: life, size, grow, color, drag: 1.2 });
  }

  updateParticles(dt) {
    const arr = this.particles;
    for (let i = arr.length - 1; i >= 0; i--) {
      const p = arr[i];
      p.life -= dt;
      if (p.life <= 0) { arr.splice(i, 1); continue; }
      if (p.type === 'ring') { p.size += ((p.grow || 80) - p.size) * Math.min(1, dt * 7); continue; }
      if (p.type === 'flash') continue;
      p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt;
      const drag = p.drag || 0;
      if (drag) { const f = Math.exp(-drag * dt); p.vx *= f; p.vy *= f; }
      if (p.type === 'smoke') { p.size += (p.grow || 20) * dt; p.vy -= 6 * dt; }
    }
  }

  damagePlayer(amount, cause = 'hit') {
    if (this.ended || amount <= 0) return;
    const p = this.player;
    if (p.armor > 0) {
      const a = Math.min(p.armor, amount * 0.65);
      p.armor -= a; amount -= a;
    }
    p.health = Math.max(0, p.health - amount);
    this.hurtFlash = Math.min(1, this.hurtFlash + 0.45);
    this.cam.shake = Math.max(this.cam.shake, 4 + Math.min(9, amount * 0.2));
    haptic(24);
    this.audio.sfx('hurt');
    this.ui.invalidate();
    if (p.health <= 0) this.triggerEnded('wasted');
  }

  // ======================================================================
  //  VEHICLES
  // ======================================================================
  knockTraffic(car) {
    if (car.mode !== 'traffic') return;
    car.mode = 'parked'; car.loop = null; car.driver = null; car.brakeLight = false;
    car.throttle = 0; car.steer = 0; car.skid = false; car.bumped = true;
  }

  carMass(car) {
    return car.spec.mass * ((car.mode === 'parked' || car.mode === 'wreck' || car.mode === 'traffic') ? 2.3 : 1);
  }

  updateCopCar(car, dt) {
    const p = this.player;
    const tx = p.car ? p.car.x : p.x, ty = p.car ? p.car.y : p.y;
    const dx = tx - car.x, dy = ty - car.y, d = Math.hypot(dx, dy) || 1;
    const desired = Math.atan2(dy, dx);
    const diff = angleDiff(car.angle, desired);
    const speed = Math.hypot(car.vx, car.vy);
    let throttle = 1, steer = clamp(diff * 1.8, -1, 1), handbrake = false;
    if (d < 200) {
      if (!p.car) {
        if (d < 150 && speed < 135) {
          car.mode = 'parked'; car.driver = null; car.siren = false;
          car.throttle = 0; car.steer = 0; car.brakeLight = false; car.brakeLight = false;
          const need = Math.max(1, this.copTargets().foot - this.cops.length);
          for (let i = 0; i < Math.min(2, need); i++) this.spawnCopAt(car.x + rand(-36, 36), car.y + rand(-30, 30));
          return;
        }
        throttle = speed > 130 ? -0.7 : 0.1;
      } else {
        throttle = d < 130 ? 0.1 : 0.5;
      }
    }
    if (Math.abs(diff) > 1.9 && speed > 250) { handbrake = true; throttle = 0.15; }
    if (Math.abs(diff) > 2.45) { throttle = -0.55; steer = -steer; }
    if (car.reverseT > 0) {
      car.reverseT -= dt; throttle = -1; steer = -Math.sign(diff || 1);
    } else if (throttle > 0 && speed < 22) {
      car.stuck = (car.stuck || 0) + dt;
      if (car.stuck > 1.1) { car.reverseT = 1.0; car.stuck = 0; }
    } else car.stuck = 0;
    this.driveCarPhysics(car, { throttle, steer, handbrake }, dt, { maxMul: 0.94, grip: 1.05, smoke: true });
  }

  updateVehicles(dt, mv) {
    const playerCar = this.player.car;
    let trafficCount = 0;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const car = this.vehicles[i];
      if (car.collisionCooldown > 0) car.collisionCooldown -= dt;
      if (car === playerCar) continue;

      if (car.mode === 'traffic' && car.loop) {
        const b = BLOCKS[car.loop.block];
        const L = loopLen(b);
        let target = car.loop.cruise;
        const ahead = 104 + car.spec.w * 0.55;
        const probe = loopPose(b, car.loop.s + car.loop.dir * ahead, car.loop.dir);
        const dpf = Math.hypot(probe.x - this.player.x, probe.y - this.player.y);
        if (dpf < 52) target = 0;
        if (target > 0 && this.vehicleNear(probe.x, probe.y, 58, car)) {
          // check the vehicle is actually ahead along our path
          target = 0;
        }
        const acc = target < car.loop.speed ? 560 : 95;
        car.loop.speed += clamp(target - car.loop.speed, -acc * dt, acc * dt);
        car.brakeLight = (target < car.loop.speed - 4) || car.loop.speed < 6;
        car.loop.s = ((car.loop.s + car.loop.dir * car.loop.speed * dt) % L + L) % L;
        const np = loopPose(b, car.loop.s, car.loop.dir);
        car.x = np.x; car.y = np.y; car.angle = np.a;
        car.vx = Math.cos(np.a) * car.loop.speed;
        car.vy = Math.sin(np.a) * car.loop.speed;
        car.wheelSpin += car.loop.speed * dt * 0.045;
        car.skid = false; car.throttle = car.loop.speed > 10 ? 1 : 0; car.steer = 0; car.handbrake = false;
        trafficCount++;
        if (Math.hypot(car.x - this.player.x, car.y - this.player.y) > 2300) { this.vehicles.splice(i, 1); continue; }
      } else if (car.mode === 'cop' && !car.wreck) {
        this.updateCopCar(car, dt);
      } else if (car.wreck) {
        if (car.hp < 0) car.hp = 0;
        if (car.wreckTimer > 0) {
          car.wreckTimer -= dt;
          if (car.wreckTimer <= 0 && Math.hypot(car.x - this.player.x, car.y - this.player.y) > 480) {
            this.vehicles.splice(i, 1); continue;
          }
        }
        if (Math.abs(car.vx) + Math.abs(car.vy) > 2) this.settleParkedCar(car, dt);
      } else if (Math.abs(car.vx) + Math.abs(car.vy) > 2) {
        this.settleParkedCar(car, dt);
      }

      // Ambient damage smoke / wreck smoke.
      const nearPlayer = Math.abs(car.x - this.player.x) < 1100 && Math.abs(car.y - this.player.y) < 900;
      if (nearPlayer) {
        if (car.wreck && Math.random() < dt * 3.0) {
          this.addSmoke(car.x + rand(-8, 8), car.y + rand(-8, 8), rand(-12, 12), rand(-36, -14), rand(1, 2.1), rand(12, 22), '#3a3550', 26);
        } else if (!car.wreck && car.hp < car.maxHp * 0.42 && Math.random() < dt * 4.5) {
          const fx = Math.cos(car.angle), fy = Math.sin(car.angle);
          this.addSmoke(car.x + fx * car.spec.w * 0.34, car.y + fy * car.spec.w * 0.34, rand(-10, 10), rand(-22, -8), rand(0.6, 1.3), rand(7, 12), '#4a4360', 20);
        }
      }
    }

    // Keep ambient traffic topped up around the player.
    this.trafficTimer = (this.trafficTimer || 0) - dt;
    if (this.started && trafficCount < this.trafficTarget && this.trafficTimer <= 0) {
      this.spawnTrafficCar(this.player.x, this.player.y);
      this.trafficTimer = 0.7;
    }
  }

  updateCarCollisions(dt) {
    const list = this.vehicles;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const aDyn = a.mode === 'player' || a.mode === 'cop' || a.mode === 'traffic';
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const bDyn = b.mode === 'player' || b.mode === 'cop' || b.mode === 'traffic';
        if (!aDyn && !bDyn && Math.abs(a.vx) + Math.abs(a.vy) + Math.abs(b.vx) + Math.abs(b.vy) < 6) continue;
        const ra = carRadius(a), rb = carRadius(b);
        const dx = b.x - a.x, dy = b.y - a.y;
        const minD = ra + rb;
        if (Math.abs(dx) > minD || Math.abs(dy) > minD) continue;
        const d = Math.hypot(dx, dy);
        if (d >= minD || d < 0.001) continue;
        this.knockTraffic(a); this.knockTraffic(b);
        const nx = dx / d, ny = dy / d;
        const overlap = minD - d;
        const ma = this.carMass(a), mb = this.carMass(b);
        const wa = mb / (ma + mb), wb = ma / (ma + mb);
        a.x -= nx * overlap * wa; a.y -= ny * overlap * wa;
        b.x += nx * overlap * wb; b.y += ny * overlap * wb;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const jimp = -(1 + 0.22) * vn / (1 / ma + 1 / mb);
          if (a.mode !== 'wreck') { a.vx -= nx * jimp / ma; a.vy -= ny * jimp / ma; }
          if (b.mode !== 'wreck') { b.vx += nx * jimp / mb; b.vy += ny * jimp / mb; }
          const impact = -vn;
          if (impact > 125 && (a.collisionCooldown || 0) <= 0 && (b.collisionCooldown || 0) <= 0) {
            a.collisionCooldown = 0.32; b.collisionCooldown = 0.32;
            const hx = a.x + nx * ra, hy = a.y + ny * ra;
            const involvesPlayer = a.mode === 'player' || b.mode === 'player';
            this.audio.sfx('crash', clamp(impact / 500, 0.2, 1.5));
            if (involvesPlayer) this.cam.shake = Math.max(this.cam.shake, Math.min(14, impact / 42));
            for (let k = 0; k < 4; k++) this.particles.push({ type: 'spark', x: hx, y: hy, vx: rand(-100, 100), vy: rand(-100, 100), life: rand(0.15, 0.32), maxLife: 0.32, size: rand(1.2, 2.4), color: '#ffd98a', drag: 3.2 });
            const dmg = (impact - 100) * 0.045;
            if (a.mode !== 'wreck') this.damageCar(a, dmg, hx, hy, false);
            if (b.mode !== 'wreck') this.damageCar(b, dmg * 0.85, hx, hy, false);
          }
        }
      }
    }
  }

  // ======================================================================
  //  HOSTILES / PEDS
  // ======================================================================
  integrateShooter(h, dt) {
    h.x += h.vx * dt; h.y += h.vy * dt;
    const hit = this.world.resolveCircle(h, 12);
    if (hit) {
      const vn = h.vx * hit.nx + h.vy * hit.ny;
      if (vn < 0) { h.vx -= vn * hit.nx; h.vy -= vn * hit.ny; }
    }
    h.x = clamp(h.x, 26, WORLD.w - 26); h.y = clamp(h.y, 26, WORLD.h - 26);
    const sp = Math.hypot(h.vx, h.vy);
    h.walk = (h.walk || 0) + sp * dt * 0.082;
    h.movingAmt = damp(h.movingAmt || 0, clamp(sp / 115, 0, 1.4), 9, dt);
  }

  updateHostiles(dt) {
    const p = this.player;
    const px = p.car ? p.car.x : p.x, py = p.car ? p.car.y : p.y;
    const all = [this.enemies, this.cops];
    for (const arr of all) {
      for (let i = 0; i < arr.length; i++) {
        const h = arr[i];
        const kind = h.kind;
        if (h.flash > 0) h.flash = Math.max(0, h.flash - dt);
        if (h.hitCd > 0) h.hitCd -= dt;
        h.shootCd -= dt;
        const dx = px - h.x, dy = py - h.y, d = Math.hypot(dx, dy) || 1;
        const targetAng = Math.atan2(dy, dx);

        if (kind === 'enemy' && d > 540) {
          // Return to guard post when the player is far away.
          const hx = h.hx - h.x, hy = h.hy - h.y, hd = Math.hypot(hx, hy);
          if (hd > 26) {
            const ang = Math.atan2(hy, hx);
            const hspeed = 66;
            h.vx = damp(h.vx, Math.cos(ang) * hspeed, 5, dt); h.vy = damp(h.vy, Math.sin(ang) * hspeed, 5, dt);
            h.angle = approachAngle(h.angle, ang, 7 * dt);
          } else { h.vx = damp(h.vx, 0, 8, dt); h.vy = damp(h.vy, 0, 8, dt); }
          this.integrateShooter(h, dt);
          continue;
        }

        h.angle = approachAngle(h.angle, targetAng, 7 * dt);
        let wantDist, speed, shootRange, dmg, canShoot;
        if (kind === 'enemy') {
          wantDist = 195; speed = h.speed; shootRange = 440; dmg = 9; canShoot = true;
        } else {
          wantDist = (this.wanted <= 2 && !p.car) ? 48 : 178;
          speed = h.speed; shootRange = 335; dmg = 8;
          canShoot = h.provoked || this.wanted >= 3 || (this.wanted >= 2 && d < shootRange);
        }
        let mv = 0;
        if (d > wantDist + 26) mv = 1; else if (d < wantDist - 26) mv = -0.55;
        const strafe = (d < 380 && d > 70) ? Math.sin(this.time * 1.45 + h.seed) * 0.42 * (h.strafe || 1) : 0;
        const ca = Math.cos(targetAng), sa = Math.sin(targetAng);
        const tvx = (ca * mv - sa * strafe) * speed;
        const tvy = (sa * mv + ca * strafe) * speed;
        h.vx = damp(h.vx, tvx, 6, dt); h.vy = damp(h.vy, tvy, 6, dt);
        this.integrateShooter(h, dt);

        if (canShoot && d < shootRange && h.shootCd <= 0 && !p.dead) {
          const losOK = !this.world.rayBlocked(h.x, h.y, px, py);
          if (losOK) {
            h.shootCd = kind === 'enemy' ? rand(0.85, 1.55) : rand(0.8, 1.4);
            const a = targetAng + rand(-0.085, 0.085);
            const ox = h.x + Math.cos(a) * 20, oy = h.y + Math.sin(a) * 20;
            this.bullets.push({
              x: ox, y: oy, px: ox, py: oy, vx: Math.cos(a) * 1380, vy: Math.sin(a) * 1380,
              life: 0.65, dmg, fromPlayer: false, color: kind === 'cop' ? '#8fd0ff' : '#ff9b8f',
            });
            h.flash = 0.09;
            this.particles.push({ type: 'flash', x: ox, y: oy, life: 0.06, maxLife: 0.06, size: 20, color: '#ffe1b0', vx: 0, vy: 0 });
            if (d < 1000) this.audio.sfx('pistol');
          }
        }
      }
    }
  }

  pedsPanic(x, y, r) {
    for (const ped of this.peds) {
      if (Math.hypot(ped.x - x, ped.y - y) < r) {
        ped.panic = Math.max(ped.panic, rand(2.4, 4.2));
        ped.dir = Math.atan2(ped.y - y, ped.x - x) + rand(-0.5, 0.5);
      }
    }
  }

  updatePeds(dt) {
    const p = this.player;
    this.pedTimer = (this.pedTimer || 0) - dt;
    if (this.started && this.peds.length < this.pedTarget && this.pedTimer <= 0) {
      this.spawnPed(p.x, p.y);
      this.pedTimer = 0.4;
    }
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const ped = this.peds[i];
      if (ped.flash > 0) ped.flash = Math.max(0, ped.flash - dt);
      if (ped.hitCd > 0) ped.hitCd -= dt;
      if (ped.panic > 0) ped.panic -= dt;
      const dp = Math.hypot(ped.x - p.x, ped.y - p.y);
      let dx, dy, spd;
      if (ped.panic > 0) {
        const a = Math.atan2(ped.y - p.y, ped.x - p.x);
        dx = Math.cos(a); dy = Math.sin(a); spd = ped.speed * 2.05;
        if (this.world.blockedAt(ped.x + dx * 22, ped.y + dy * 22, 10) || !isWalkable(ped.x + dx * 28, ped.y + dy * 28)) {
          const na = a + (ped.seed > 5 ? 1.05 : -1.05);
          dx = Math.cos(na); dy = Math.sin(na);
        }
      } else {
        ped.dirTimer -= dt;
        if (ped.dirTimer <= 0) { ped.dirTimer = rand(1.6, 4.6); ped.dir = rand(TAU); }
        dx = Math.cos(ped.dir); dy = Math.sin(ped.dir); spd = ped.speed;
        if (this.world.blockedAt(ped.x + dx * 24, ped.y + dy * 24, 10)) {
          ped.dir = ped.dir + Math.PI + rand(-0.9, 0.9);
          dx = Math.cos(ped.dir); dy = Math.sin(ped.dir);
        } else if (!isWalkable(ped.x + dx * 32, ped.y + dy * 32)) {
          ped.dir += Math.PI * 0.75; dx = Math.cos(ped.dir); dy = Math.sin(ped.dir);
        }
      }
      ped.vx = damp(ped.vx, dx * spd, 5, dt); ped.vy = damp(ped.vy, dy * spd, 5, dt);
      ped.x += ped.vx * dt; ped.y += ped.vy * dt;
      const hit = this.world.resolveCircle(ped, 11);
      if (hit && ped.panic <= 0) {
        ped.dir = Math.atan2(ped.y - p.y, ped.x - p.x) + rand(-1.5, 1.5);
        ped.dirTimer = rand(0.8, 2.2);
        if (hit.kind === 'water') ped.y -= 2;
      }
      const sp = Math.hypot(ped.vx, ped.vy);
      if (sp > 6) ped.angle = approachAngle(ped.angle, Math.atan2(ped.vy, ped.vx), 9 * dt);
      ped.walk += sp * dt * 0.082;
      ped.movingAmt = damp(ped.movingAmt || 0, clamp(sp / 70, 0, 1.35), 9, dt);
      if (dp > 1950) { this.peds.splice(i, 1); continue; }

      const pc = p.car;
      if (pc && ped.hitCd <= 0) {
        const d = Math.hypot(pc.x - ped.x, pc.y - ped.y);
        const cs = Math.hypot(pc.vx, pc.vy);
        if (d < 34 && cs > 70) {
          ped.hitCd = 0.9; ped.panic = 4; ped.health -= cs * 0.16;
          const a = Math.atan2(ped.y - pc.y, ped.x - pc.x) || rand(TAU);
          ped.x += Math.cos(a) * 28; ped.y += Math.sin(a) * 28;
          this.audio.sfx('hit');
          if (ped.health <= 0) {
            this.peds.splice(i, 1);
            if (cs > 130) this.reportCrime('hitrun');
          } else if (cs > 160) this.reportCrime('hitrun');
        }
      }
    }
  }

  // ======================================================================
  //  BULLETS
  // ======================================================================
  spawnBulletHit(x, y, b) {
    for (let k = 0; k < 3; k++) {
      this.particles.push({ type: 'spark', x, y, vx: rand(-75, 75), vy: rand(-75, 75), life: rand(0.12, 0.28), maxLife: 0.28, size: rand(1, 2.2), color: '#ffe3a8', drag: 4 });
    }
  }

  updateBullets(dt) {
    const p = this.player;
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;
      if (b.life <= 0) { this.bullets.splice(i, 1); continue; }
      b.px = b.x; b.py = b.y;
      const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
      if (!isWalkable(nx, ny) || this.world.rayBlocked(b.px, b.py, nx, ny)) {
        this.spawnBulletHit(nx, ny, b);
        this.bullets.splice(i, 1); continue;
      }
      let best = null, bestT = 2;
      const consider = (arr, kind, radius) => {
        for (const e of arr) {
          const t = segCircle(b.px, b.py, nx, ny, e.x, e.y, radius);
          if (t >= 0 && t < bestT) { bestT = t; best = { e, kind }; }
        }
      };
      if (b.fromPlayer) {
        consider(this.enemies, 'enemy', 15);
        consider(this.cops, 'cop', 15);
        consider(this.peds, 'ped', 13);
        for (const v of this.vehicles) {
          if (v === p.car) continue;
          const r = v.spec.h * 0.6;
          const fx = Math.cos(v.angle) * v.spec.w * 0.24, fy = Math.sin(v.angle) * v.spec.w * 0.24;
          let t = segCircle(b.px, b.py, nx, ny, v.x + fx, v.y + fy, r);
          if (t < 0) t = segCircle(b.px, b.py, nx, ny, v.x - fx, v.y - fy, r);
          if (t >= 0 && t < bestT) { bestT = t; best = { e: v, kind: 'vehicle' }; }
        }
      } else if (p.car) {
        const v = p.car, r = v.spec.h * 0.62;
        let t = segCircle(b.px, b.py, nx, ny, v.x, v.y, r);
        if (t < 0) { const fx = Math.cos(v.angle) * v.spec.w * 0.24, fy = Math.sin(v.angle) * v.spec.w * 0.24; t = Math.min(segCircle(b.px, b.py, nx, ny, v.x + fx, v.y + fy, r), segCircle(b.px, b.py, nx, ny, v.x - fx, v.y - fy, r)); }
        if (t >= 0) { bestT = t; best = { e: v, kind: 'playercar' }; }
      } else {
        const t = segCircle(b.px, b.py, nx, ny, p.x, p.y, 14);
        if (t >= 0) { bestT = t; best = { e: p, kind: 'player' }; }
      }
      if (best) {
        const hx = b.px + (nx - b.px) * bestT, hy = b.py + (ny - b.py) * bestT;
        this.resolveBulletHit(best, b, hx, hy);
        this.bullets.splice(i, 1); continue;
      }
      b.x = nx; b.y = ny;
    }
  }

  resolveBulletHit(best, b, hx, hy) {
    const kind = best.kind, e = best.e;
    this.spawnBulletHit(hx, hy, b);
    if (kind === 'enemy') {
      e.health -= b.dmg; e.flash = 0.16; this.audio.sfx('hit');
      const ang = Math.atan2(e.y - b.py, e.x - b.px);
      e.vx += Math.cos(ang) * 95; e.vy += Math.sin(ang) * 95;
      if (e.health <= 0) {
        const idx = this.enemies.indexOf(e);
        if (idx >= 0) { this.enemies.splice(idx, 1); this.onEnemyKilled(e); }
      }
    } else if (kind === 'cop') {
      e.health -= b.dmg; e.flash = 0.16; e.provoked = true; this.audio.sfx('hit');
      const ang = Math.atan2(e.y - b.py, e.x - b.px);
      e.vx += Math.cos(ang) * 85; e.vy += Math.sin(ang) * 85;
      if (this.wanted < 2) this.addWanted(2, 'ASSAULTING AN OFFICER');
      else { this.heatTimer = 0; this.crimeLock = 0.6; }
      for (const c of this.cops) c.provoked = true;
      if (e.health <= 0) {
        const idx = this.cops.indexOf(e);
        if (idx >= 0) { this.cops.splice(idx, 1); this.onCopDown(e); }
      }
    } else if (kind === 'ped') {
      e.health -= b.dmg; e.flash = 0.16; e.panic = 4; this.audio.sfx('hit');
      const ang = Math.atan2(e.y - b.py, e.x - b.px);
      e.vx += Math.cos(ang) * 130; e.vy += Math.sin(ang) * 130;
      if (e.health <= 0) {
        const idx = this.peds.indexOf(e);
        if (idx >= 0) this.peds.splice(idx, 1);
        this.reportCrime('pedKill');
      } else this.reportCrime('pedHit');
    } else if (kind === 'vehicle') {
      this.damageCar(e, b.dmg, hx, hy, true);
      this.audio.sfx('hit');
    } else if (kind === 'playercar') {
      this.damageCar(e, b.dmg, hx, hy, false);
      this.audio.sfx('hit');
      if (e.mode === 'player') this.cam.shake = Math.max(this.cam.shake, 1.4);
    } else if (kind === 'player') {
      this.damagePlayer(b.dmg, 'shot');
      for (let k = 0; k < 4; k++) this.particles.push({ type: 'spark', x: hx, y: hy, vx: rand(-90, 90), vy: rand(-90, 90), life: 0.28, maxLife: 0.28, size: 2, color: '#ff6a8a', drag: 3 });
    }
  }

  onEnemyKilled(e) {
    this.stats.kills++;
    const drop = randInt(20, 70);
    this.cash += drop;
    this.audio.sfx('cash');
    this.ui.toast(`+$${drop} cartel cash`, 'green', '💵');
    this.pedsPanic(e.x, e.y, 180);
  }

  onCopDown(e) {
    this.stats.kills++;
    this.crimeLock = 0;
    this.addWanted(3, 'OFFICER DOWN — HEAT RISING');
    this.heatTimer = 0; this.crimeLock = 0.4;
    for (const c of this.cops) c.provoked = true;
    this.ui.toast('OFFICER DOWN', 'red', '🚨');
  }

  // ======================================================================
  //  WANTED / HEAT
  // ======================================================================
  addWanted(n, reason = '') {
    const before = this.wanted;
    this.wanted = clamp(Math.max(this.wanted, n), 0, 5);
    this.heatTimer = 0;
    if (this.wanted > before) {
      this.wantedPeak = Math.max(this.wantedPeak || 0, this.wanted);
      this.audio.sfx('wanted');
      if (this.audio.ctx) { this.audio.startSiren(); this.audio.setSiren(clamp(this.wanted / 3, 0.35, 1)); }
      if (reason) this.ui.toast(reason, 'red', '🚨');
      this.ui.invalidate();
      if (this.spawnGrace > 0.7) this.spawnGrace = 0.7;
    }
  }

  clearHeat(silent = false) {
    const had = this.wanted > 0;
    this.wanted = 0; this.heatTimer = 0; this.bustedTimer = 0;
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      if (this.vehicles[i].mode === 'cop' && !this.vehicles[i].wreck) this.vehicles.splice(i, 1);
    }
    this.cops.length = 0;
    if (this.audio.siren) this.audio.setSiren(0);
    if (had && !silent) this.ui.toast("Heat cleared — you're ghost", 'cyan', '🌴');
    this.ui.invalidate();
  }

  reportCrime(kind) {
    if (this.crimeLock > 0) return;
    let level = 0, reason = '', lock = 0.4;
    if (kind === 'pedHit') { level = 1; reason = 'ASSAULT'; lock = 0.9; }
    else if (kind === 'pedKill') { level = 2; reason = 'CIVILIAN DOWN — HEAT RISING'; }
    else if (kind === 'hitrun') { level = 1; reason = 'HIT AND RUN'; lock = 0.9; }
    else if (kind === 'explosion') { level = 2; reason = 'RECKLESS EXPLOSION'; }
    else if (kind === 'cop') { level = 2; reason = 'ASSAULTING AN OFFICER'; }
    else if (kind === 'copKill') { level = 3; reason = 'OFFICER DOWN — HEAT RISING'; }
    if (level <= 0) return;
    this.crimeLock = lock;
    if (this.wanted < level) this.addWanted(level, reason);
    else this.heatTimer = 0;
  }

  updateWanted(dt) {
    const tgt = this.copTargets();
    if (this.wanted <= 0) {
      if (this.audio.siren) this.audio.setSiren(0);
      this.bustedTimer = Math.max(0, this.bustedTimer - dt * 2);
      if (this.cops.length) this.cops.length = 0;
      return;
    }
    if (this.spawnGrace > 0) return;

    if (this.audio.ctx) {
      this.audio.startSiren();
      this.audio.setSiren(clamp(this.wanted / 3, 0.35, 1) * (this.touchMode ? 1 : 1));
    }

    // Reinforcements.
    this.copSpawnCd = (this.copSpawnCd || 0) - dt;
    if (this.copSpawnCd <= 0) {
      if (this.copCarCount() < tgt.cars) {
        this.copSpawnCd = 1.25;
        if (!this.spawnCopCar()) this.spawnFootCopNear();
      } else if (this.cops.length < tgt.foot) {
        this.copSpawnCd = 0.95;
        this.spawnFootCopNear();
      }
    }

    // Heat cooldown requires breaking line of sight.
    let seen = false;
    const px = this.player.x, py = this.player.y;
    for (const c of this.cops) {
      if (Math.hypot(c.x - px, c.y - py) < 700 && !this.world.rayBlocked(c.x, c.y, px, py)) { seen = true; break; }
    }
    if (!seen) {
      for (const v of this.vehicles) {
        if (v.mode !== 'cop' || v.wreck) continue;
        if (Math.hypot(v.x - px, v.y - py) < 760 && !this.world.rayBlocked(v.x, v.y, px, py)) { seen = true; break; }
      }
    }
    if (!seen && this.crimeLock <= 0) {
      this.heatTimer += dt;
      const need = 11 + this.wanted * 2;
      if (this.heatTimer >= need) {
        this.heatTimer = 0;
        if (this.wanted > 1) {
          this.wanted--;
          this.ui.toast(`Heat dropping — ${this.wanted} star${this.wanted > 1 ? 's' : ''}`, 'cyan', '🚨');
          let removed = false;
          for (let i = this.vehicles.length - 1; i >= 0 && !removed; i--) {
            if (this.vehicles[i].mode === 'cop' && !this.vehicles[i].wreck) { this.vehicles.splice(i, 1); removed = true; }
          }
          this.copSpawnCd = 3.5;
          if (!removed && this.cops.length) { this.cops.pop(); this.copSpawnCd = 3.5; }
          this.ui.invalidate();
        } else {
          this.clearHeat(false);
          return;
        }
      }
    } else this.heatTimer = 0;

    // Busted: an officer gets hands on a suspect on foot.
    if (!this.player.car) {
      let close = false;
      for (const c of this.cops) {
        if (c.health > 0 && Math.hypot(c.x - px, c.y - py) < 46) { close = true; break; }
      }
      if (close) {
        this.bustedTimer += dt;
        if (this.bustedTimer > 1.25) { this.bustedTimer = 0; this.triggerEnded('busted'); }
      } else this.bustedTimer = Math.max(0, this.bustedTimer - dt * 2.2);
    } else this.bustedTimer = 0;
  }

  // ======================================================================
  //  MISSIONS
  // ======================================================================
  ensureMissionCar(kind) {
    const existing = this.missionCars[kind];
    if (existing && !existing.wreck) return existing;
    if (existing) {
      const idx = this.vehicles.indexOf(existing);
      if (idx >= 0) this.vehicles.splice(idx, 1);
      if (this.player.car === existing) this.player.car = null;
      delete this.missionCars[kind];
    }
    const def = kind === 'van'
      ? { x: PLACES.van.x, y: PLACES.van.y, angle: PLACES.van.angle, type: 'van', color: '#38e8e0', special: 'courier' }
      : { x: PLACES.repoCar.x, y: PLACES.repoCar.y, angle: PLACES.repoCar.angle, type: 'super', color: '#f5c451', special: 'repo' };
    const pos = this.world.freeSpot(def.x, def.y, 24);
    const car = makeVehicle(def.type, pos.x, pos.y, def.angle, def.color, { mode: 'parked', parked: true, special: def.special, mission: kind });
    car.brakeLight = false;
    this.vehicles.push(car);
    this.missionCars[kind] = car;
    return car;
  }

  // Removes job-spawned actors. A mission car the player is sitting in simply becomes a normal ride.
  cleanupMission() {
    for (const k of Object.keys(this.missionCars)) {
      const car = this.missionCars[k];
      if (!car) continue;
      if (this.player.car === car) { car.special = null; car.mission = null; continue; }
      const idx = this.vehicles.indexOf(car);
      if (idx >= 0) this.vehicles.splice(idx, 1);
    }
    this.missionCars = {};
    this.enemies.length = 0;
    this.holdTime = 0;
    this.missionPrompt = null;
    this.missionNote = null;
  }

  startMission(id) {
    if (!this.started || this.ended || this.finaleOpen) return;
    const def = this.missions.find((d) => d.id === id);
    if (!def) return;
    if (this.phoneOpen) this.closePhone();
    this.ui.hideDialog();
    this.mission = null;
    this.waypoint = null;
    this.cleanupMission();
    this.mission = { def, stage: 0, progress: 0, progressText: '', wp: null, lastNote: null, wantHeist: false, startedAt: this.time };
    const st = def.stages[0];
    if (st.enter) st.enter(this);
    if (def.intro) this.ui.dialog(def.intro.speaker, def.intro.text, def.intro.color || '#ff4fa3', 8600);
    this.audio.sfx('uiBig');
    this.ui.toast(`New job: ${def.title} — ${st.text}`, 'gold', '📱');
    this.ui.invalidate();
    this.saveGame(false);
  }

  advanceMission() {
    const m = this.mission;
    if (!m) return;
    const def = m.def;
    if (m.stage + 1 >= def.stages.length) { this.completeMission(); return; }
    m.stage++;
    m.progress = 0; m.progressText = ''; m.wantHeist = false; m.lastNote = null;
    this.holdTime = 0; this.missionPrompt = null; this.missionNote = null;
    const st = def.stages[m.stage];
    this.audio.sfx('ui');
    this.ui.toast(`Objective: ${st.text}`, 'cyan', '🎯');
    if (st.enter) st.enter(this);
    this.ui.invalidate();
  }

  completeMission() {
    const m = this.mission;
    if (!m) return;
    const def = m.def;
    this.mission = null; this.waypoint = null;
    this.cleanupMission();
    this.completed.add(def.id);
    this.cash += def.reward;
    haptic(45);
    this.audio.sfx('pass');
    this.ui.banner('JOB COMPLETE', def.title, `+$${formatMoney(def.reward)}`);
    this.ui.toast(`${def.title} passed — +$${formatMoney(def.reward)}`, 'gold', '🏆');
    if (def.outro) this.ui.dialog(def.outro.speaker, def.outro.text, def.outro.color || '#ff4fa3', 9000);
    if (!this.finaleShown && MISSIONS.every((d) => this.completed.has(d.id))) {
      this.finaleShown = true; this.pendingFinale = 2.4;
    }
    this.ui.invalidate();
    this.saveGame(false);
  }

  failMission(reason) {
    const m = this.mission;
    if (!m) return;
    this.mission = null; this.waypoint = null;
    this.cleanupMission();
    this.audio.sfx('fail');
    this.ui.toast(`Job failed — ${reason}`, 'red', '✖');
    this.ui.dialog('LOLA CRUZ', "That wasn't part of the plan. Shake it off and pick the job again from your phone.", '#ff4fa3', 6200);
    this.ui.invalidate();
    this.saveGame(false);
  }

  updateMission(dt) {
    this.missionPrompt = null;
    this.missionNote = null;
    const m = this.mission;
    if (!m) { this.waypoint = null; this.holdTime = 0; return; }
    const def = m.def;
    const st = def.stages[m.stage];
    if (!st) { this.mission = null; this.waypoint = null; return; }
    m.wp = null; m.progress = 0; m.progressText = '';
    if (st.update) st.update(this, m, dt);
    if (this.mission !== m) return; // stage completed or failed inside its own update
    if (this.missionNote) {
      if (m.lastNote !== this.missionNote) {
        m.lastNote = this.missionNote;
        this.ui.toast(this.missionNote, 'cyan', 'ℹ️');
      }
      if (!this.missionPrompt) this.missionPrompt = { key: '!', text: this.missionNote };
    } else m.lastNote = null;
    this.waypoint = m.wp ? { x: m.wp.x, y: m.wp.y, r: m.wp.r || 60, color: m.wp.color || '#ffd166' } : null;
  }

  // ======================================================================
  //  VEHICLE ENTRY / EXIT, RADIO, PHONE, PAUSE, END STATES
  // ======================================================================
  nearestEnterableCar(maxDist = 86) {
    const p = this.player;
    let best = null, bd = maxDist;
    for (const v of this.vehicles) {
      if (v.wreck) continue;
      if (v.mode === 'cop' && v.driver === 'cop') continue; // patrol cruiser with an officer aboard
      const d = Math.hypot(v.x - p.x, v.y - p.y);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  enterCar(car) {
    if (!car || car.wreck) return;
    const p = this.player;
    const wasTraffic = car.mode === 'traffic';
    car.mode = 'player'; car.loop = null; car.parked = false; car.siren = false; car.driver = 'player';
    car.handbrake = false; car.throttle = 0; car.steer = 0; car.brakeLight = false; car.skid = false; car.stuck = 0; car.reverseT = 0;
    p.car = car; p.x = car.x; p.y = car.y; p.vx = car.vx; p.vy = car.vy; p.angle = car.angle;
    this.aimAngle = car.angle;
    this.stats.carsStolen = (this.stats.carsStolen || 0) + 1;
    this.audio.sfx('engineStart');
    if (this.audio.ctx) { this.audio.startEngine(); this.audio.setRadioActive(true); }
    if (wasTraffic) this.addWanted(1, 'GRAND THEFT AUTO');
    this.ui.toast(`Wheels: ${car.spec.name}`, 'cyan', '🚗');
    this.ui.invalidate();
  }

  exitCar() {
    const p = this.player, car = p.car;
    if (!car) return;
    const speed = Math.hypot(car.vx, car.vy);
    if (speed > 230) { this.ui.toast('Slow down to bail out', 'cyan', '🚗'); return; }
    const side = this.exitSide || (this.exitSide = chance(0.5) ? 1 : -1);
    const a = car.angle + side * Math.PI / 2;
    const reach = car.spec.h * 0.5 + 21;
    let pos = this.world.freeSpot(car.x + Math.cos(a) * reach, car.y + Math.sin(a) * reach, 13);
    if (this.world.blockedAt(pos.x, pos.y, 13)) {
      this.exitSide = -side;
      const b = car.angle - side * Math.PI / 2;
      pos = this.world.freeSpot(car.x + Math.cos(b) * reach, car.y + Math.sin(b) * reach, 13);
    }
    car.mode = 'parked'; car.loop = null; car.driver = null;
    car.handbrake = true; car.throttle = 0; car.steer = 0; car.brakeLight = false; car.skid = false;
    p.car = null; p.x = pos.x; p.y = pos.y; p.vx = 0; p.vy = 0; p.angle = car.angle;
    this.aimAngle = car.angle;
    this.audio.setRadioActive(false);
    this.audio.updateEngine(0, 0, false, 0);
    this.ui.invalidate();
  }

  toggleVehicle() {
    if (!this.started || this.ended || this.paused || this.phoneOpen || this.finaleOpen) return;
    const p = this.player;
    if (p.car) { this.exitCar(); return; }
    const car = this.nearestEnterableCar(86);
    if (car) this.enterCar(car);
  }

  currentStationName() {
    return (STATIONS[this.audio.station] || STATIONS[0]).name;
  }

  cycleRadio() {
    if (!this.started || this.ended || this.paused || this.phoneOpen || this.finaleOpen) return;
    this.audio.init();
    const st = this.audio.nextStation();
    this.audio.setRadioActive(!!this.player.car);
    this.audio.sfx('ui');
    this.ui.toast(`${st.name} — ${st.tag}`, 'cyan', '📻');
    this.ui.invalidate();
  }

  toggleMute() {
    this.audio.init();
    const muted = this.audio.toggleMute();
    this.ui.setAudioLabels(muted);
    this.ui.toast(muted ? 'Audio muted' : 'Audio on', muted ? 'cyan' : 'green', muted ? '🔇' : '🔊');
  }

  silenceAudio() {
    this.audio.setRadioActive(false);
    this.audio.updateEngine(0, 0, false, 0);
    this.audio.setSiren(0);
  }

  resumeAudio() {
    this.audio.resume();
    if (!this.audio.ctx) return;
    this.audio.startEngine();
    this.audio.setRadioActive(!!this.player.car);
    if (this.wanted > 0) { this.audio.startSiren(); this.audio.setSiren(clamp(this.wanted / 3, 0.35, 1)); }
  }

  setPaused(show) {
    if (!this.started || this.finaleOpen) return;
    if (show) {
      if (this.ended || this.paused) return;
      if (this.phoneOpen) this.closePhone();
      this.paused = true; this.keys.clear(); this.mouse.down = false;
      this.silenceAudio();
      this.ui.showPause(true);
    } else {
      if (!this.paused) { this.ui.showPause(false); return; }
      this.paused = false; this.ui.showPause(false);
      this.last = performance.now(); this.resumeAudio();
    }
  }

  openPhone() {
    if (!this.started || this.ended || this.finaleOpen || this.phoneOpen || this.paused) return;
    this.phoneOpen = true; this.keys.clear(); this.mouse.down = false;
    this.silenceAudio();
    this.ui.openPhone(this);
  }

  closePhone() {
    if (!this.phoneOpen) return;
    this.phoneOpen = false;
    this.ui.closePhone();
    this.last = performance.now();
    this.resumeAudio();
  }

  openFinale() {
    if (!this.started || this.finaleOpen || this.ended) return;
    this.finaleOpen = true; this.pendingFinale = 0;
    this.keys.clear(); this.mouse.down = false;
    this.silenceAudio();
    this.ui.showFinale(this);
    this.saveGame(false);
  }

  closeFinale() {
    if (!this.finaleOpen) return;
    this.finaleOpen = false;
    this.ui.hideFinale();
    this.last = performance.now();
    this.resumeAudio();
    this.saveGame(false);
  }

  triggerEnded(kind) {
    if (this.ended || !this.started) return;
    const busted = kind === 'busted';
    this.endKind = busted ? 'busted' : 'wasted';
    this.ended = true; this.paused = false; this.phoneOpen = false; this.finaleOpen = false; this.pendingFinale = 0;
    this.keys.clear(); this.mouse.down = false;
    this.ui.showPause(false); this.ui.closePhone(); this.ui.hideFinale(); this.ui.hideDialog();
    if (this.mission) {
      this.mission = null; this.waypoint = null; this.missionPrompt = null; this.missionNote = null;
      this.cleanupMission();
      this.ui.toast(busted ? 'Job failed — you got busted' : 'Job failed — you were wasted', 'red', '✖');
    }
    const p = this.player;
    if (p.car) {
      const car = p.car;
      p.x = car.x; p.y = car.y; p.car = null;
      car.mode = 'parked'; car.loop = null; car.driver = null; car.throttle = 0; car.steer = 0; car.brakeLight = false;
    }
    const rawFee = busted ? 150 + this.wanted * 30 : 200;
    const fee = Math.min(Math.max(0, Math.round(this.cash)), rawFee);
    this.cash -= fee; this.endFee = fee;
    this.silenceAudio();
    if (busted) this.audio.sfx('wanted'); else this.audio.sfx('fail');
    this.ui.showEnd(this.endKind, fee);
    haptic(90);
    this.ui.invalidate();
  }

  respawn() {
    if (!this.started || !this.ended) return;
    const busted = this.endKind === 'busted';
    this.ended = false; this.endKind = 'wasted';
    this.ui.hideEnd(); this.ui.showPause(false);
    this.paused = false; this.phoneOpen = false; this.finaleOpen = false;
    const p = this.player;
    p.car = null; p.vx = 0; p.vy = 0; p.health = 100; p.armor = 0;
    const org = busted ? PLACES.police : PLACES.hospital;
    const spot = this.world.freeSpot(org.x, org.y - 14, 14);
    p.x = spot.x; p.y = spot.y; p.angle = Math.PI / 2;
    this.aimAngle = Math.PI / 2;
    this.clearHeat(true);
    this.wanted = 0; this.wantedPeak = 0; this.bustedTimer = 0; this.heatTimer = 0;
    this.crimeLock = 2.5; this.spawnGrace = 2.5;
    this.holdTime = 0; this.pendingIntro = 0; this.pendingFinale = 0; this.hurtFlash = 0;
    this.reloading = false; this.reloadTimer = 0; this.fireCooldown = 0.25;
    this.keys.clear(); this.mouse.down = false;
    this.cam.x = p.x; this.cam.y = p.y; this.cam.shake = 0;
    this.last = performance.now();
    this.resumeAudio();
    this.ui.invalidate();
    this.ui.toast(busted ? 'Bailed out at Vice PD — charges dropped' : 'Patched up at Vice General — back on the street', busted ? 'cyan' : 'green', busted ? '⚖️' : '🏥');
    this.saveGame(false);
  }

  restartFromSave() {
    if (!this.started) return;
    this.ui.showPause(false);
    const saved = loadSave();
    this.resetGame();
    if (saved) this.applySave(saved);
    this.started = true; this.paused = false; this.phoneOpen = false; this.ended = false; this.finaleOpen = false;
    this.ui.closePhone(); this.ui.hideEnd(); this.ui.hideFinale(); this.ui.showPause(false); this.ui.hideDialog();
    this.ui.setHud(true); this.ui.invalidate();
    this.cam.x = this.player.x; this.cam.y = this.player.y;
    this.cam.zoom = clamp(Math.hypot(this.w, this.h) / 1560, 0.52, 1.15);
    this.cam.shake = 0;
    this.last = performance.now();
    this.resumeAudio();
    this.ui.toast(saved ? 'Back to your last save' : 'No save found — fresh start', saved ? 'cyan' : 'gold', '💾');
    this.saveGame(false);
  }

  // ======================================================================
  //  PICKUPS, TAPES & INTERACTION
  // ======================================================================
  collectPickup(pk) {
    const p = this.player;
    if (pk.type === 'health') {
      if (p.health >= 100) return false;
      p.health = Math.min(100, p.health + 45);
      this.ui.toast('+45 health', 'green', '✚');
    } else if (pk.type === 'armor') {
      if (p.armor >= 100) return false;
      p.armor = Math.min(100, p.armor + 50);
      this.ui.toast('+50 armor', 'cyan', '◆');
    } else if (pk.type === 'ammo') {
      const s1 = this.weaponStates[1], s2 = this.weaponStates[2];
      if (s1.reserve >= 999 && s2.reserve >= 999) return false;
      this.giveAmmo(1, 42); this.giveAmmo(2, 9);
      this.ui.toast('Ammo +42 SMG · +9 Shotgun', 'gold', '🔫');
    }
    pk.taken = true; pk.timer = 42;
    this.audio.sfx('pickup');
    const col = pk.type === 'health' ? '#6ef2a2' : pk.type === 'armor' ? '#6fb5ff' : '#ffd166';
    this.particles.push({ type: 'ring', x: pk.x, y: pk.y, life: 0.45, maxLife: 0.45, size: 10, grow: 56, color: col, vx: 0, vy: 0 });
    this.particles.push({ type: 'flash', x: pk.x, y: pk.y, life: 0.22, maxLife: 0.22, size: 42, color: col, vx: 0, vy: 0 });
    this.ui.invalidate();
    return true;
  }

  collectTape(i) {
    const s = TAPE_SPOTS[i];
    this.tapes.add(i);
    this.stats.tapes = Math.max(this.stats.tapes || 0, this.tapes.size);
    this.audio.sfx('tape');
    let gain = 150;
    this.ui.toast(`Neon Tape ${this.tapes.size}/12 — ${s.hint} · +$150`, 'gold', '📼');
    if (this.tapes.size >= TAPE_SPOTS.length && !this.tapeBonus) {
      this.tapeBonus = true; gain += 2500; this.audio.sfx('pass');
      this.ui.toast('All 12 Neon Tapes! Collector bonus +$2,500', 'gold', '🏆');
    }
    this.cash += gain;
    this.particles.push({ type: 'ring', x: s.x, y: s.y, life: 0.55, maxLife: 0.55, size: 10, grow: 74, color: '#ff4fa3', vx: 0, vy: 0 });
    this.particles.push({ type: 'flash', x: s.x, y: s.y, life: 0.28, maxLife: 0.28, size: 52, color: '#ff7ad1', vx: 0, vy: 0 });
    this.saveGame(false);
    this.ui.invalidate();
  }

  updatePickups(dt) {
    const p = this.player;
    const px = p.car ? p.car.x : p.x, py = p.car ? p.car.y : p.y;
    for (const pk of this.pickups) {
      if (pk.taken) { pk.timer -= dt; if (pk.timer <= 0) { pk.taken = false; pk.timer = 0; } }
    }
    if (!p.car) {
      for (const pk of this.pickups) {
        if (pk.taken) continue;
        if (Math.hypot(p.x - pk.x, p.y - pk.y) < 30) this.collectPickup(pk);
      }
    }
    // Neon tapes can be grabbed on foot or from behind the wheel.
    for (let i = 0; i < TAPE_SPOTS.length; i++) {
      if (this.tapes.has(i)) continue;
      const s = TAPE_SPOTS[i];
      if (Math.hypot(px - s.x, py - s.y) < 34) this.collectTape(i);
    }
  }

  nearPlace(place, extra = 0) {
    const p = this.player;
    const x = p.car ? p.car.x : p.x, y = p.car ? p.car.y : p.y;
    return Math.hypot(x - place.x, y - place.y) <= place.r + extra;
  }

  getInteraction() {
    const p = this.player, car = p.car;
    if (this.nearPlace(PLACES.spray, car ? 26 : 6)) {
      return { type: 'spray', key: 'E', text: car ? `Repair & respray — $${SPRAY_COST}` : "Pay 'n' Spray — drive a car in" };
    }
    if (car) return { type: 'exit', key: 'F', text: `Exit ${car.spec.name}` };
    if (this.nearPlace(PLACES.safehouse)) return { type: 'save', key: 'E', text: 'Save game at the safehouse' };
    if (this.nearPlace(PLACES.ammo)) return { type: 'ammo', key: 'E', text: `Stock up on ammo — $${AMMO_COST}` };
    if (p.health < 100 && this.nearPlace(PLACES.hospital)) return { type: 'heal', key: 'E', text: `Patch up at Vice General — $${HEAL_COST}` };
    const ride = this.nearestEnterableCar(86);
    if (ride) return { type: 'car', car: ride, key: 'F', text: `Get in the ${ride.spec.name}` };
    return null;
  }

  interact() {
    if (!this.started || this.ended || this.paused || this.phoneOpen || this.finaleOpen) return;
    const m = this.mission;
    if (m && m.def.onInteract && m.def.onInteract(this, m)) return;
    const it = this.getInteraction();
    if (!it) return;
    const p = this.player;
    if (it.type === 'car') { this.enterCar(it.car); return; }
    if (it.type === 'exit') { this.exitCar(); return; }
    if (it.type === 'spray') {
      const car = p.car;
      if (!car) { this.ui.toast("Pay 'n' Spray only works on wheels — bring a car", 'cyan', '🎨'); return; }
      if (this.cash < SPRAY_COST) { this.audio.sfx('empty'); this.ui.toast(`A respray costs $${SPRAY_COST}`, 'red', '💸'); return; }
      this.cash -= SPRAY_COST;
      car.hp = car.maxHp; car.brakeLight = false; car.vx = 0; car.vy = 0;
      let col = car.color;
      while (col === car.color) col = pick(PAINTS);
      car.color = col;
      const hadHeat = this.wanted > 0;
      if (hadHeat) this.clearHeat(true);
      this.audio.sfx('spray');
      this.ui.toast(hadHeat ? 'Resprayed — new paint, clean record' : 'Resprayed — good as new', 'green', '🎨');
      this.ui.invalidate();
      this.saveGame(false);
      return;
    }
    if (it.type === 'save') {
      const ok = this.saveGame(false);
      this.audio.sfx('pickup');
      this.ui.toast(ok ? 'Game saved at the safehouse' : 'Could not save — storage is blocked', ok ? 'green' : 'red', '💾');
      return;
    }
    if (it.type === 'ammo') {
      if (this.cash < AMMO_COST) { this.audio.sfx('empty'); this.ui.toast(`An ammo run costs $${AMMO_COST}`, 'red', '💸'); return; }
      this.cash -= AMMO_COST;
      this.giveAmmo(1, 90); this.giveAmmo(2, 18);
      this.audio.sfx('cash');
      this.ui.toast('Ammo restocked — SMG +90, Shotgun +18', 'gold', '🔫');
      this.ui.invalidate();
      this.saveGame(false);
      return;
    }
    if (it.type === 'heal') {
      if (p.health >= 100) return;
      if (this.cash < HEAL_COST) { this.audio.sfx('empty'); this.ui.toast(`Treatment costs $${HEAL_COST}`, 'red', '💸'); return; }
      this.cash -= HEAL_COST; p.health = 100; this.hurtFlash = 0;
      this.audio.sfx('pickup');
      this.ui.toast('Patched up at Vice General', 'green', '🏥');
      this.ui.invalidate();
      this.saveGame(false);
    }
  }

  // ======================================================================
  //  HUD / AUDIO UPDATE
  // ======================================================================
  updateAudio(dt, mv) {
    const car = this.player.car;
    if (car) {
      const sp = Math.hypot(car.vx, car.vy);
      const ratio = clamp(sp / car.spec.max, 0, 1.25);
      const gearSpan = car.spec.max / 4.2;
      const gear = Math.min(3, Math.floor(Math.min(ratio, 0.999) * 4.2));
      let rpm = clamp((sp - gear * gearSpan) / gearSpan, 0, 1);
      rpm = 0.24 + rpm * 0.58 + ratio * 0.2;
      if (Math.abs(car.throttle || 0) > 0.1 && sp < 80) rpm = Math.max(rpm, 0.38 + Math.abs(car.throttle) * 0.18);
      this.audio.updateEngine(rpm, car.throttle || 0, true, car.skid ? 0.9 : 0);
      if (!this.audio.musicWanted) this.audio.setRadioActive(true);
    } else {
      this.audio.updateEngine(0, 0, false, 0);
    }
    if (this.wanted > 0) { this.audio.startSiren(); this.audio.setSiren(clamp(this.wanted / 3, 0.35, 1)); }
    else this.audio.setSiren(0);
  }

  updateHud() {
    const p = this.player;
    this.districtName = getDistrict(p.x, p.y);
    this.dayLabel = DAY_NAMES[this.weekday] || 'MON';
    this.ui.update(this);
    const pr = this.missionPrompt || this.getInteraction();
    if (pr) this.ui.prompt(true, pr.key, pr.text); else this.ui.prompt(false);
    this.drawMinimap(timePhase(this.clock).night);
  }

  drawMinimap(night) {
    if (!this.miniCtx) return;
    const p = this.player;
    const heading = p.car ? p.car.angle : p.angle;
    const blips = [];
    const wp = this.waypoint;
    if (wp) blips.push({ x: wp.x, y: wp.y, type: 'way', color: wp.color || '#ffd166', size: 7 });
    for (const k of Object.keys(this.missionCars)) {
      const c = this.missionCars[k];
      if (c && !c.wreck) blips.push({ x: c.x, y: c.y, type: 'dot', color: '#5ff5e3', size: 4.2, ring: true });
    }
    blips.push({ x: PLACES.safehouse.x, y: PLACES.safehouse.y, type: 'house', color: '#6ef2a2' });
    blips.push({ x: PLACES.spray.x, y: PLACES.spray.y, type: 'dot', color: '#c59cff', size: 3 });
    blips.push({ x: PLACES.ammo.x, y: PLACES.ammo.y, type: 'dot', color: '#ffd166', size: 3 });
    for (const pk of this.pickups) {
      if (!pk.taken) blips.push({ x: pk.x, y: pk.y, type: 'dot', color: '#ffffff', size: 1.8 });
    }
    let ci = 0;
    for (const c of this.cops) blips.push({ x: c.x, y: c.y, type: 'cop', size: 3.6, phase: ci++ * 1.3 });
    for (const v of this.vehicles) {
      if (v.mode === 'cop' && !v.wreck) blips.push({ x: v.x, y: v.y, type: 'cop', size: 4.8, phase: ci++ * 1.3 });
    }
    for (const e of this.enemies) blips.push({ x: e.x, y: e.y, type: 'dot', color: '#ff5b6e', size: 3.4, ring: true });
    this.world.drawMinimap(this.miniCtx, this.mini.width, p.x, p.y, heading, blips, 430, night);
  }

  // ======================================================================
  //  RENDERING
  // ======================================================================
  glowSprite(color) {
    let cv = this.glows.get(color);
    if (cv) return cv;
    cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
    const g = cv.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, rgba(color, 0.92));
    gr.addColorStop(0.28, rgba(color, 0.42));
    gr.addColorStop(0.62, rgba(color, 0.13));
    gr.addColorStop(1, rgba(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    this.glows.set(color, cv);
    return cv;
  }

  render() {
    if (!this.w || !this.h) return;
    const ctx = this.ctx;
    const w = this.w, h = this.h, dpr = this.dpr || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#0a5b86'; ctx.fillRect(0, 0, w, h);
    const z = this.cam.zoom, sh = this.cam.shake;
    const shakeX = sh > 0.05 ? (Math.random() * 2 - 1) * sh : 0;
    const shakeY = sh > 0.05 ? (Math.random() * 2 - 1) * sh : 0;
    const cx = this.cam.x + shakeX / z, cy = this.cam.y + shakeY / z;
    const halfW = w / 2 / z, halfH = h / 2 / z;
    const view = this.view = { x0: cx - halfW, y0: cy - halfH, x1: cx + halfW, y1: cy + halfH, w, h, z };
    const phase = timePhase(this.clock);
    ctx.save();
    ctx.translate(w / 2, h / 2); ctx.scale(z, z); ctx.translate(-cx, -cy);
    this.world.drawStatic(ctx, { x: cx, y: cy }, w, h, z);
    this.drawDynamics(ctx, view);
    if (this.started) {
      this.drawWorldMarkers(ctx, view);
      this.drawBullets(ctx);
    }
    this.drawParticles(ctx);
    this.drawLights(ctx, view, phase);
    ctx.restore();
    this.drawScreenFx(ctx, phase);
  }

  drawDynamics(ctx, view) {
    const vis = (x, y, p = 120) => x > view.x0 - p && x < view.x1 + p && y > view.y0 - p && y < view.y1 + p;
    const p = this.player;
    const list = [];
    for (const v of this.vehicles) if (vis(v.x, v.y, 130)) list.push({ y: v.y, k: 0, e: v });
    for (const e of this.enemies) if (vis(e.x, e.y, 70)) list.push({ y: e.y, k: 1, e });
    for (const c of this.cops) if (vis(c.x, c.y, 70)) list.push({ y: c.y, k: 1, e: c });
    for (const ped of this.peds) if (vis(ped.x, ped.y, 70)) list.push({ y: ped.y, k: 1, e: ped });
    if (this.started && !p.car) list.push({ y: p.y, k: 1, e: p });
    for (const it of list) if (it.k === 0 && !it.e.wreck) drawVehicleShadow(ctx, it.e);
    list.sort((a, b) => a.y - b.y);
    for (const it of list) {
      if (it.k === 0) drawVehicle(ctx, it.e, this.time);
      else drawPerson(ctx, it.e);
    }
  }

  drawWorldMarkers(ctx, view) {
    const t = this.time;
    const vis = (x, y, p = 80) => x > view.x0 - p && x < view.x1 + p && y > view.y0 - p && y < view.y1 + p;
    // Mission waypoint.
    const m = this.mission, wp = m && m.wp;
    if (wp && vis(wp.x, wp.y, 170)) {
      const col = wp.color || '#ffd166';
      const R = clamp(wp.r * 0.62, 34, 78);
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.4 + pulse * 0.2;
      const G = R * 2.6;
      ctx.drawImage(this.glowSprite(col), wp.x - G, wp.y - G, G * 2, G * 2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = col; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.arc(wp.x, wp.y, R, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.55; ctx.lineWidth = 2;
      ctx.setLineDash([12, 10]); ctx.lineDashOffset = -t * 28;
      ctx.beginPath(); ctx.arc(wp.x, wp.y, R * 0.74, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.95;
      ctx.translate(wp.x, wp.y - R * 0.25 - 30 - pulse * 6);
      ctx.rotate(Math.PI / 4 + Math.sin(t * 1.8) * 0.12);
      ctx.shadowColor = col; ctx.shadowBlur = 16;
      ctx.fillStyle = col; ctx.fillRect(-8.5, -8.5, 17, 17);
      ctx.shadowBlur = 0; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.strokeRect(-8.5, -8.5, 17, 17);
      ctx.restore();
    }
    // Uncollected Neon Tapes.
    for (let i = 0; i < TAPE_SPOTS.length; i++) {
      if (this.tapes.has(i)) continue;
      const s = TAPE_SPOTS[i];
      if (!vis(s.x, s.y, 60)) continue;
      const bob = Math.sin(t * 2.4 + i * 1.37);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55 + bob * 0.12;
      const G = 40; ctx.drawImage(this.glowSprite('#ff4fa3'), s.x - G, s.y - G, G * 2, G * 2);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.8;
      ctx.strokeStyle = '#ff7ad1'; ctx.lineWidth = 2; ctx.setLineDash([5, 6]); ctx.lineDashOffset = t * 14;
      ctx.beginPath(); ctx.ellipse(s.x, s.y + 4, 18, 10, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      ctx.translate(s.x, s.y - 18 - bob * 4);
      ctx.fillStyle = '#2a1240'; ctx.strokeStyle = '#ff8fdc'; ctx.lineWidth = 2;
      roundRect(ctx, -12, -8, 24, 16, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffe9fb'; roundRect(ctx, -8, -5, 16, 5, 2); ctx.fill();
      ctx.fillStyle = '#ff8fdc'; ctx.beginPath(); ctx.arc(-5.5, 4.2, 2.4, 0, TAU); ctx.arc(5.5, 4.2, 2.4, 0, TAU); ctx.fill();
      ctx.restore();
    }
    // Pickups.
    for (const pk of this.pickups) {
      if (pk.taken || !vis(pk.x, pk.y, 60)) continue;
      const col = pk.type === 'health' ? '#6ef2a2' : pk.type === 'armor' ? '#6fb5ff' : '#ffd166';
      const bob = Math.sin(t * 2.7 + (pk.phase || 0));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.5 + bob * 0.12;
      const G = 40; ctx.drawImage(this.glowSprite(col), pk.x - G, pk.y - G, G * 2, G * 2);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 0.85;
      ctx.strokeStyle = col; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(pk.x, pk.y + 4, 17, 10, 0, 0, TAU); ctx.stroke();
      ctx.translate(pk.x, pk.y - 16 - bob * 4);
      ctx.fillStyle = col; ctx.strokeStyle = 'rgba(12,8,26,0.85)'; ctx.lineWidth = 2.2;
      if (pk.type === 'health') {
        roundRect(ctx, -8.5, -3, 17, 6, 2); ctx.fill(); ctx.stroke();
        roundRect(ctx, -3, -8.5, 6, 17, 2); ctx.fill(); ctx.stroke();
      } else if (pk.type === 'armor') {
        ctx.beginPath(); ctx.moveTo(0, -9.5); ctx.lineTo(8.5, -4.5); ctx.lineTo(8.5, 3); ctx.lineTo(0, 9.5); ctx.lineTo(-8.5, 3); ctx.lineTo(-8.5, -4.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      } else {
        for (let k = -1; k <= 1; k++) { roundRect(ctx, -7.5, k * 5 - 2.2, 15, 4.4, 2); ctx.fill(); ctx.stroke(); }
      }
      ctx.restore();
    }
  }

  drawBullets(ctx) {
    if (!this.bullets.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const b of this.bullets) {
      const tx = b.x - b.vx * 0.014, ty = b.y - b.vy * 0.014;
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = b.fromPlayer ? '#fff0b8' : (b.color || '#ff9b8f');
      ctx.lineWidth = b.fromPlayer ? 2.2 : 2.0;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(b.x, b.y, 1.5, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  drawParticles(ctx) {
    const arr = this.particles;
    if (!arr.length) return;
    // Smoke: normal blending so it reads as dark haze over the city.
    ctx.save();
    for (const p of arr) {
      if (p.type !== 'smoke') continue;
      const a = clamp(p.life / (p.maxLife || 1), 0, 1);
      ctx.globalAlpha = a * 0.38;
      ctx.fillStyle = p.color || '#3a3550';
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1, p.size), 0, TAU); ctx.fill();
    }
    ctx.restore();
    // Additive glow layer: flashes, rings, sparks.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of arr) {
      const a = clamp(p.life / (p.maxLife || p.life || 1), 0, 1);
      if (p.type === 'flash') {
        ctx.globalAlpha = a * 0.95;
        ctx.drawImage(this.glowSprite(p.color || '#ffe1a8'), p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      } else if (p.type === 'ring') {
        ctx.globalAlpha = a * 0.8; ctx.strokeStyle = p.color || '#ffd166'; ctx.lineWidth = 4 * a + 1.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1, p.size), 0, TAU); ctx.stroke();
      } else if (p.type === 'spark') {
        ctx.globalAlpha = a; ctx.strokeStyle = p.color || '#ffd98a'; ctx.lineCap = 'round'; ctx.lineWidth = p.size || 2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - (p.vx || 0) * 0.045, p.y - (p.vy || 0) * 0.045); ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawLights(ctx, view, phase) {
    const vis = (x, y, p) => x > view.x0 - p && x < view.x1 + p && y > view.y0 - p && y < view.y1 + p;
    const night = phase.night, warm = phase.sunset * 0.42 + phase.dawn * 0.25;
    const lampA = clamp(night * 0.62 + warm, 0, 0.85);
    const t = this.time;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // Street lamps and neon signs.
    if (lampA > 0.02) {
      for (const L of this.world.lights) {
        if (!vis(L.x, L.y, L.radius * 1.6)) continue;
        const sign = L.kind === 'sign';
        const R = L.radius * (this.lowfx ? 1.15 : 1.52);
        ctx.globalAlpha = lampA * (sign ? 0.7 : 0.34);
        ctx.drawImage(this.glowSprite(L.color || '#ffd9a0'), L.x - R, L.y - R, R * 2, R * 2);
      }
    }
    // Big neon washes for the landmarks after dark.
    if (night > 0.15 && !this.lowfx) {
      const pulse = 0.55 + 0.45 * Math.sin(t * 2.2);
      const spots = [
        [PLACES.club.x, PLACES.club.y, '#ff3fa4'], [PLACES.casino.x, PLACES.casino.y, '#ff4fd8'],
        [PLACES.bank.x, PLACES.bank.y, '#ffd36e'], [PLACES.docks.x, PLACES.docks.y, '#63e6ff'],
      ];
      for (const [sx, sy, col] of spots) {
        if (!vis(sx, sy, 190)) continue;
        ctx.globalAlpha = night * (0.16 + pulse * 0.11);
        const R = 160; ctx.drawImage(this.glowSprite(col), sx - R, sy - R, R * 2, R * 2);
      }
    }
    // Vehicle lights: headlights, brake lights, sirens.
    const headA = clamp(night * 0.5 + 0.12, 0, 0.62);
    for (const v of this.vehicles) {
      if (v.wreck || !vis(v.x, v.y, 200)) continue;
      const fx = Math.cos(v.angle), fy = Math.sin(v.angle);
      const s = v.spec;
      if (v.mode === 'player' || v.mode === 'cop' || v.mode === 'traffic') {
        const fwd = s.w * 0.52, side = s.h * 0.28;
        for (const sd of [-1, 1]) {
          const lx = v.x + fx * fwd - fy * side * sd, ly = v.y + fy * fwd + fx * side * sd;
          ctx.globalAlpha = headA;
          const R = this.lowfx ? 40 : 64; ctx.drawImage(this.glowSprite('#fff0c2'), lx - R, ly - R, R * 2, R * 2);
          if (this.lowfx) continue;
          ctx.globalAlpha = headA * 0.42;
          const R2 = 128; ctx.drawImage(this.glowSprite('#ffe6a8'), lx + fx * 62 - R2, ly + fy * 62 - R2, R2 * 2, R2 * 2);
        }
      }
      if (v.brakeLight) {
        const bx = v.x - fx * s.w * 0.52, by = v.y - fy * s.w * 0.52;
        ctx.globalAlpha = 0.56; const R = 36;
        ctx.drawImage(this.glowSprite('#ff3648'), bx - R, by - R, R * 2, R * 2);
      }
      if (v.siren && v.mode === 'cop') {
        const on = Math.floor(t * 9 + v.id) % 2 === 0;
        ctx.globalAlpha = 0.62; const R = 74;
        ctx.drawImage(this.glowSprite(on ? '#ff3b55' : '#4d7dff'), v.x - R, v.y - R, R * 2, R * 2);
      }
    }
    ctx.restore();
  }

  drawScreenFx(ctx, phase) {
    const w = this.w, h = this.h, z = this.cam.zoom;
    const warm = Math.max(phase.sunset, phase.dawn * 0.8);
    if (warm > 0.02) {
      if (this.lowfx) {
        // Cheap warm wash for software rasterizers: plain alpha instead of soft-light blending.
        ctx.save();
        ctx.fillStyle = `rgba(255, 132, 92, ${warm * 0.13})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      } else {
        ctx.save(); ctx.globalCompositeOperation = 'soft-light';
        const gr = ctx.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, `rgba(255, 118, 112, ${warm * 0.85})`);
        gr.addColorStop(0.5, `rgba(255, 158, 92, ${warm * 0.42})`);
        gr.addColorStop(1, `rgba(122, 46, 170, ${warm * 0.5})`);
        ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h); ctx.restore();
      }
    }
    if (phase.night > 0.02) {
      ctx.save(); ctx.fillStyle = `rgba(16, 8, 56, ${phase.night * 0.1})`; ctx.fillRect(0, 0, w, h); ctx.restore();
    }
    if (!this.started) return;
    const p = this.player;
    if (this.ended) return;
    const low = p.health <= 30 ? 0.22 + 0.14 * Math.sin(this.time * 6.2) : 0;
    const pulse = clamp(this.hurtFlash * 0.55 + low, 0, 0.82);
    if (pulse > 0.01) {
      const gr = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.56);
      gr.addColorStop(0, 'rgba(255, 30, 70, 0)'); gr.addColorStop(1, `rgba(255, 26, 68, ${pulse})`);
      ctx.save(); ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h); ctx.restore();
    }
    if (this.wanted > 0 && !this.finaleOpen) {
      const a = 0.05 + 0.045 * Math.sin(this.time * 6.5);
      const gr = ctx.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, `rgba(255, 46, 86, ${a})`); gr.addColorStop(0.16, 'rgba(255, 46, 86, 0)');
      gr.addColorStop(0.84, 'rgba(66, 116, 255, 0)'); gr.addColorStop(1, `rgba(66, 116, 255, ${a})`);
      ctx.save(); ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h); ctx.restore();
    }
    this.drawWaypointArrow(ctx, z);
  }

  drawWaypointArrow(ctx, z) {
    const wp = this.waypoint;
    if (!wp || this.phoneOpen || this.finaleOpen) return;
    const w = this.w, h = this.h;
    const sx = (wp.x - this.cam.x) * z + w / 2, sy = (wp.y - this.cam.y) * z + h / 2;
    const touch = this.touchMode;
    const ml = touch ? 58 : 64, mr = touch ? 58 : 64, mt = touch ? 178 : 92, mb = touch ? 196 : 132;
    if (sx > ml && sx < w - mr && sy > mt && sy < h - mb) return;
    const cx = w / 2, cy = h / 2, dx = sx - cx, dy = sy - cy;
    const tx = dx > 0 ? (w - mr - cx) / dx : dx < 0 ? (ml - cx) / dx : Infinity;
    const ty = dy > 0 ? (h - mb - cy) / dy : dy < 0 ? (mt - cy) / dy : Infinity;
    const k = clamp(Math.min(tx, ty), 0, 1);
    const ax = clamp(cx + dx * k, ml, w - mr), ay = clamp(cy + dy * k, mt, h - mb);
    const col = wp.color || '#ffd166';
    const d = formatDist(Math.hypot(wp.x - this.player.x, wp.y - this.player.y));
    const wob = Math.sin(this.time * 2.6) * 0.15;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.globalAlpha = 0.7; ctx.drawImage(this.glowSprite(col), -46, -46, 92, 92); ctx.globalAlpha = 1;
    ctx.rotate(Math.PI / 4 + wob);
    ctx.shadowColor = col; ctx.shadowBlur = 14;
    ctx.fillStyle = col; ctx.fillRect(-9, -9, 18, 18);
    ctx.shadowBlur = 0; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.strokeRect(-9, -9, 18, 18);
    ctx.rotate(-Math.PI / 4 - wob);
    ctx.font = '900 11px Lato, Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8,5,20,0.88)'; ctx.strokeText(d, 0, 25);
    ctx.fillStyle = '#fff'; ctx.fillText(d, 0, 25);
    ctx.restore();
  }
}

// Software GL (llvmpipe, SwiftShader, etc.) chokes on backdrop-filter, blend modes and
// big drop-shadow filters. Detect it before boot and switch to the lightweight UI mode.
function detectSoftwareRenderer() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|lavapipe|softpipe|software|basic render/i.test(name);
  } catch (err) {
    return false;
  }
}

function bootGame() {
  if (window.__GAME__) return;
  try {
    if (detectSoftwareRenderer()) document.documentElement.classList.add('lowfx');
    window.__GAME__ = new Game();
  } catch (err) { console.error('Failed to boot GTA VI: Afterglow', err); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootGame, { once: true });
else bootGame();
