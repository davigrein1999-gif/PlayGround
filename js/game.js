// GTA VI: 10-Minute Vice Run — main loop, input, HUD & UI wiring.
import { buildWorld, LANDMARKS, surfaceAt, pointInWater, pointInWater as _piw, collidesSolids } from './world.js';
import { Renderer } from './render3d.js';
import { AudioEngine } from './audio.js';
import {
  START_TIME, FINAL_SECONDS, CHAPTERS, createPlayerCarStinger, resetIds,
} from './state.js';
import { CHARACTERS, characterDef } from './characters.js';
import { setupChapter, updateMission } from './missions.js';
import { systems } from './systems.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;

export function formatTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
function formatClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// =====================================================================
//  INPUT (keyboard + virtual touch)
// =====================================================================
const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'brake', KeyF: 'fire', KeyE: 'interact', ShiftLeft: 'sprint', ShiftRight: 'sprint',
  KeyP: 'pause', Escape: 'pause', KeyM: 'mute', KeyQ: 'switch', Tab: 'switch',
};

class Input {
  constructor(game) {
    this.game = game;
    this.keys = new Set(); this.virtual = new Set();
    this.pressed = new Set(); this.virtualPressed = new Set();
    this.stick = { x: 0, y: 0 };
    this.onClear = null;
    this.bind();
  }
  bind() {
    window.addEventListener('keydown', (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const act = KEYMAP[e.code];
      if (!act) return;
      e.preventDefault();
      if (e.repeat) return;
      if (act === 'pause') { this.game.togglePause(); return; }
      if (act === 'mute') { this.game.toggleMute(); return; }
      if (act === 'switch') { this.game.switchCharacter(); return; }
      this.keys.add(act); this.pressed.add(act);
    });
    window.addEventListener('keyup', (e) => {
      const act = KEYMAP[e.code];
      if (act) { this.keys.delete(act); if (act === 'fire') this.pressed.delete(act); }
    });
    const clearAll = () => { this.keys.clear(); this.virtual.clear(); this.virtualPressed.clear(); if (this.onClear) this.onClear(); };
    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearAll(); });
  }
  down(a) { return this.keys.has(a) || this.virtual.has(a); }
  consume(a) {
    if (this.pressed.has(a) || this.virtualPressed.has(a)) {
      this.pressed.delete(a); this.virtualPressed.delete(a); return true;
    }
    return false;
  }
  press(a) { this.pressed.add(a); }
  clearVirtual() {
    this.virtual.clear(); this.virtualPressed.clear();
    if (this.onClear) this.onClear();
  }
  clearPressed() { this.pressed.clear(); this.virtualPressed.clear(); }
}

// =====================================================================
//  UI / HUD
// =====================================================================
const $ = (id) => document.getElementById(id);

class UI {
  constructor(game) {
    this.game = game;
    this.el = {};
    this.cache = new Map();
    this.screens = ['start', 'pause', 'fail', 'complete'];
    // comms
    this.commsQueue = []; this.commsCur = null;
    this.toastT = 0; this.bannerT = 0;
    this.buildStars();
    this.bindButtons();
    this.loadBest();
  }
  loadBest() {
    try {
      const best = JSON.parse(localStorage.getItem('vice-run-best') || 'null');
      const el = $('best-time');
      if (el) {
        if (best && typeof best.timeUsed === 'number') { el.textContent = `YOUR BEST: ${formatClock(best.timeUsed)} • RANK ${best.rank}`; el.classList.remove('hidden'); }
        else el.classList.add('hidden');
      }
    } catch (e) { /* ignore */ }
  }
  buildStars() {
    const wrap = $('stars'); if (!wrap) return;
    wrap.innerHTML = '';
    for (let i = 0; i < 5; i++) { const s = document.createElement('span'); s.className = 'star'; s.textContent = '★'; wrap.appendChild(s); }
  }
  bindButtons() {
    const g = this.game;
    const click = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', (e) => { e.preventDefault(); g.audio.init(); g.audio.resume(); g.audio.sfx('click'); fn(); }); };
    click('btn-start', () => g.startRun());
    click('btn-resume', () => g.togglePause());
    click('btn-retry', () => g.retryChapter());
    click('btn-restart', () => g.startRun());
    click('btn-pause-mute', () => g.toggleMute());
    click('btn-fail-retry', () => g.retryChapter());
    click('btn-fail-restart', () => g.startRun());
    click('btn-roam', () => g.startFreeRoam());
    click('btn-again', () => g.startRun());
    for (const id of Object.keys(CHARACTERS)) {
      const card = $(`char-option-${id}`);
      if (card) card.addEventListener('click', (e) => {
        e.preventDefault(); g.audio.init(); g.audio.resume(); g.audio.sfx('click');
        g.selectCharacter(id, { silent: true });
      });
    }
    const switchBtn = $('touch-switch');
    if (switchBtn) switchBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); g.audio.init(); g.audio.resume(); g.switchCharacter();
    });
    const pauseBtn = $('pause-btn'); if (pauseBtn) pauseBtn.addEventListener('click', (e) => { e.preventDefault(); g.togglePause(); });
    const muteBtn = $('mute-btn'); if (muteBtn) muteBtn.addEventListener('click', (e) => { e.preventDefault(); g.audio.init(); g.toggleMute(); });
  }
  syncCharacter() {
    const g = this.game;
    const def = g && g.character ? characterDef(g.character) : characterDef('lucia');
    const setColor = (el, prop, val) => { if (el) el.style.setProperty(prop, val); };
    const avatar = $('char-avatar');
    if (avatar) { avatar.textContent = def.name.slice(0, 1); avatar.style.background = `linear-gradient(140deg, ${def.color}, ${def.top})`; avatar.style.boxShadow = `0 0 22px ${def.color}77, inset 0 0 0 2px ${def.accent}`; }
    const nm = $('char-name'); if (nm) { nm.textContent = def.name; nm.style.color = def.color; }
    const rl = $('char-role'); if (rl) rl.textContent = def.role;
    const pk = $('char-perk'); if (pk) pk.textContent = def.perk;
    const card = $('hud-character');
    if (card) {
      card.style.setProperty('--char-color', def.color);
      card.style.setProperty('--char-accent', def.accent);
    }
    for (const id of Object.keys(CHARACTERS)) {
      const c = $(`char-option-${id}`);
      if (!c) continue;
      const d = CHARACTERS[id];
      c.classList.toggle('selected', id === def.id);
      c.setAttribute('aria-pressed', id === def.id ? 'true' : 'false');
      c.style.setProperty('--char-color', d.color);
      c.style.setProperty('--char-accent', d.accent);
      const a = c.querySelector('.char-avatar');
      if (a) { a.textContent = d.name.slice(0, 1); a.style.background = `linear-gradient(140deg, ${d.color}, ${d.top})`; }
      const t = c.querySelector('.char-tag'); if (t) t.textContent = d.tag;
      const p = c.querySelector('.char-perk'); if (p) p.textContent = d.perk;
    }
    void setColor;
  }
  show(name) {
    for (const s of this.screens) {
      const el = $(`${s}-screen`); if (!el) continue;
      el.classList.toggle('active', s === name);
      el.setAttribute('aria-hidden', s === name ? 'false' : 'true');
    }
    this.current = name;
    document.body.dataset.screen = name || 'game';
  }
  hideScreens() { this.show(null); }
  syncMute(muted) {
    for (const id of ['mute-btn', 'btn-pause-mute']) {
      const el = $(id); if (!el) continue;
      el.classList.toggle('muted', muted);
      el.setAttribute('aria-pressed', muted ? 'true' : 'false');
      const lab = el.querySelector('.mute-label');
      if (lab) lab.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
    }
    const mc = $('menu-sound-label'); if (mc) mc.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
    const topMute = $('mute-btn'); if (topMute) topMute.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
  }
  // ----- comms -----
  clearComms() {
    this.commsQueue = []; this.commsCur = null;
    const c = $('comms'); if (c) c.classList.remove('show');
  }
  comms(speaker, text, color) {
    if (this.commsQueue.length > 6) this.commsQueue.splice(0, this.commsQueue.length - 5);
    this.commsQueue.push({ speaker, text, color });
  }
  nextComms() {
    const c = $('comms');
    const next = this.commsQueue.shift();
    if (!next) { this.commsCur = null; if (c) c.classList.remove('show'); return; }
    this.commsCur = { ...next, shown: 0, hold: 0, started: false };
    $('comms-speaker').textContent = next.speaker;
    $('comms-speaker').style.color = next.color;
    $('comms-speaker').style.textShadow = `0 0 14px ${next.color}88`;
    $('comms-avatar').textContent = next.speaker.slice(0, 1);
    $('comms-avatar').style.background = `linear-gradient(135deg, ${next.color}, #2a1a55)`;
    $('comms-avatar').style.boxShadow = `0 0 18px ${next.color}66, inset 0 0 0 2px ${next.color}`;
    $('comms-text').textContent = '';
    if (c) c.classList.add('show');
  }
  tick(dt) {
    // comms typewriter
    if (!this.commsCur && this.commsQueue.length) this.nextComms();
    if (this.commsCur) {
      const cur = this.commsCur, text = cur.text, el = $('comms-text');
      if (cur.shown < text.length) {
        cur.shown = Math.min(text.length, cur.shown + dt * 62);
        el.textContent = text.slice(0, Math.floor(cur.shown));
      } else {
        cur.hold += dt;
        if (cur.hold > 4.8) { $('comms')?.classList.remove('show'); this.commsCur = null; }
      }
    }
    // toast
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) $('toast')?.classList.remove('show');
    }
    // banner
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) $('banner')?.classList.remove('show');
    }
  }
  toast(text, color) {
    const el = $('toast'); if (!el) return;
    el.textContent = text; el.style.color = color || '#ffd45a';
    el.style.borderColor = (color || '#ffd45a') + '66';
    el.style.boxShadow = `0 0 26px ${(color || '#ffd45a')}33, inset 0 0 18px rgba(0,0,0,.4)`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    this.toastT = 2.4;
  }
  showBanner(kicker, title, sub, duration = 3) {
    const el = $('banner'); if (!el) return;
    $('banner-kicker').textContent = kicker;
    $('banner-title').textContent = title;
    $('banner-sub').textContent = sub || '';
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    this.bannerT = duration;
  }
  fail(title, reason, timeLeft) {
    $('fail-title').textContent = title;
    $('fail-reason').textContent = reason;
    $('fail-time').textContent = `TIME LEFT ${formatTime(timeLeft)}`;
    const retry = $('btn-fail-retry'); if (retry) retry.classList.toggle('hidden', !!this.game.freeRoam);
    this.show('fail');
  }
  complete(stats) {
    $('stat-time').textContent = formatClock(stats.timeUsed);
    $('stat-left').textContent = formatTime(stats.timeLeft);
    $('stat-score').textContent = '$' + Math.floor(stats.money).toLocaleString('en-US');
    $('stat-kills').textContent = String(stats.kills);
    $('stat-wrecks').textContent = String(stats.wrecks);
    $('stat-rank').textContent = stats.rank;
    this.show('complete');
    this.loadBest();
  }
  setText(id, value) {
    if (this.cache.get(id) === value) return;
    this.cache.set(id, value);
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }
  setClass(id, cls, on) {
    const key = id + ':' + cls;
    if (this.cache.get(key) === on) return;
    this.cache.set(key, on);
    document.getElementById(id)?.classList.toggle(cls, on);
  }
  setWidth(id, pct) {
    const v = Math.round(clamp(pct, 0, 1) * 100);
    const key = id + ':w';
    if (this.cache.get(key) === v) return;
    this.cache.set(key, v);
    const el = document.getElementById(id);
    if (el) el.style.width = v + '%';
  }
  updateHUD(g) {
    if (!g.player) return;
    const hud = $('hud'); if (!hud) return;
    const pp = g.playerPos();
    const inCar = g.player.mode === 'car' && g.player.car;
    const foot = !inCar;
    // Chapter chip
    if (g.freeRoam) {
      this.setText('chapter-num', 'FREE');
      this.setText('chapter-name', 'VICE CITY');
      this.setText('chapter-place', 'NO RULES · NO CLOCK');
    } else {
      const ch = CHAPTERS[g.chapter];
      this.setText('chapter-num', ch.num);
      this.setText('chapter-name', ch.name);
      this.setText('chapter-place', ch.place.toUpperCase());
    }
    // Objective
    this.setText('objective-text', g.objective?.text || '');
    this.setText('objective-sub', g.objective?.sub || '');
    const t = g.objectiveTarget;
    if (t && !g.freeRoam && g.phase === 'play') {
      const d = Math.hypot(t.x - pp.x, t.y - pp.y);
      this.setText('objective-dist', `${Math.max(0, Math.round(d / 8))}m`);
      this.setClass('objective-dist', 'hidden', false);
    } else {
      this.setClass('objective-dist', 'hidden', true);
    }
    // timer
    if (g.freeRoam) {
      this.setText('timer', 'FREE');
      this.setText('timer-sub', 'ROAM MODE');
      this.setClass('timer-wrap', 'danger', false);
      this.setClass('timer-wrap', 'final', false);
    } else {
      this.setText('timer', formatTime(g.timeLeft));
      const isFinal = g.chapter === 5 && g.phase === 'play';
      if (isFinal) this.setText('timer-sub', `PLANE IN ${formatTime(Math.max(0, g.finalDeadline))}`);
      else if (g.phase === 'intermission') this.setText('timer-sub', 'PAUSED · CHAPTER CLEAR');
      else this.setText('timer-sub', 'TIME LEFT');
      this.setClass('timer-wrap', 'danger', g.timeLeft <= 60);
      this.setClass('timer-wrap', 'final', isFinal && g.finalDeadline <= 20);
    }
    // money
    this.setText('money', '$' + Math.floor(g.money).toLocaleString('en-US'));
    // active lead badge
    if (this.cache.get('char') !== g.character) { this.cache.set('char', g.character); this.syncCharacter(); }
    // wanted stars
    const stars = $('stars');
    if (stars) {
      const key = `stars:${g.wanted}`;
      if (this.cache.get(key) !== true) {
        this.cache.set(key, true);
        const nodes = stars.children;
        for (let i = 0; i < nodes.length; i++) nodes[i].classList.toggle('lit', i < g.wanted);
      }
      stars.classList.toggle('evading', g.wanted > 0 && !g.seenNow);
      stars.classList.toggle('none', g.wanted === 0);
    }
    let heat = 'LAYING LOW';
    if (g.wanted > 0) {
      if (g.seenNow) heat = 'IN PURSUIT';
      else if (g.evasion > 0.05) {
        const pct = Math.min(99, Math.round(g.evasion / (3.6 + g.wanted * 0.25) * 100));
        heat = `BREAKING LINE OF SIGHT · ${pct}%`;
      } else heat = 'SEARCHING…';
    } else if (g.freeRoam) heat = 'CRUISING';
    this.setText('heat-status', heat);
    this.setClass('heat-status', 'evading', g.wanted > 0 && !g.seenNow);
    this.setClass('heat-status', 'pursuit', g.wanted > 0 && g.seenNow);
    // vitals
    this.setWidth('health-fill', g.player.health / g.player.maxHealth);
    this.setText('health-num', String(Math.ceil(g.player.health)));
    this.setClass('health-fill', 'low', g.player.health < 30);
    this.setClass('car-row', 'hidden', foot);
    if (inCar) {
      const c = g.player.car;
      this.setWidth('car-fill', c.health / c.maxHealth);
      this.setText('car-name', c.name.toUpperCase());
      this.setClass('car-fill', 'low', c.health / c.maxHealth < 0.3);
    }
    // speedo
    let speed = 0, vname = 'ON FOOT';
    if (inCar) {
      speed = Math.round(Math.hypot(g.player.car.vx || 0, g.player.car.vy || 0) * 0.31);
      vname = g.player.car.name;
    }
    this.setText('speedo-num', String(speed).padStart(2, '0'));
    this.setText('speedo-unit', inCar ? 'MPH' : 'WALK');
    this.setText('speedo-vehicle', vname.toUpperCase());
    this.setClass('speedo', 'on-foot', foot);
    // progress + boss
    const prog = $('obj-progress');
    if (prog) {
      const show = !!g.progressInfo && g.phase === 'play';
      prog.classList.toggle('hidden', !show);
      if (show) {
        $('obj-progress-label').textContent = g.progressInfo.label;
        $('obj-progress-fill').style.width = Math.round(g.progressInfo.frac * 100) + '%';
      }
    }
    const boss = $('boss-bar');
    if (boss) {
      const show = !!g.bossInfo && g.phase === 'play';
      boss.classList.toggle('hidden', !show);
      if (show) {
        $('boss-name').textContent = g.bossInfo.label;
        $('boss-fill').style.width = Math.max(0, Math.round(g.bossInfo.frac * 100)) + '%';
      }
    }
    // interaction prompt
    const pr = g.prompt;
    const pe = $('interact-prompt');
    if (pe) {
      const show = !!pr && g.state === 'playing' && g.phase === 'play';
      pe.classList.toggle('show', show);
      pe.classList.toggle('disabled', !!pr && !pr.enabled);
      if (pr) {
        $('prompt-key').textContent = g.touchMode ? 'TAP' : 'E';
        $('prompt-text').textContent = pr.enabled ? pr.text : (pr.note || pr.text);
        $('prompt-key').style.display = pr.enabled ? '' : 'none';
      }
    }
    // touch interact button label
    const ti = $('touch-interact'); const tlabel = $('touch-interact-label');
    if (ti && tlabel) {
      let lab = 'USE';
      if (pr) {
        if (pr.type === 'pickup') lab = 'GRAB';
        else if (pr.type === 'finish') lab = 'GO';
        else if (pr.type === 'gauntlet') lab = 'STEAL';
        else if (pr.type === 'enter') lab = 'ENTER';
        else if (pr.type === 'exit') lab = 'EXIT';
        else if (pr.type === 'wait') lab = 'SLOW';
      }
      tlabel.textContent = lab;
      ti.classList.toggle('ready', !!pr && pr.enabled);
    }
    // radar
    const mm = $('minimap');
    if (mm) g.renderer.drawMinimap(mm, g);
    // target pointer
    this.updatePointer(g, pp, t);
    // touch controls visibility
    const tc = $('touch-controls');
    if (tc) {
      tc.classList.toggle('visible', g.state === 'playing' && g.touchMode);
      tc.classList.toggle('on-foot', g.player.mode === 'foot');
      tc.classList.toggle('intermission', g.phase !== 'play');
    }
    void hud;
  }
  updatePointer(g, pp, t) {
    const el = $('target-pointer'); if (!el) return;
    const show = !!t && g.state === 'playing' && g.phase === 'play' && !g.freeRoam;
    el.classList.toggle('show', show);
    if (!show) return;
    const w = window.innerWidth, h = window.innerHeight;
    const margin = g.touchMode ? 78 : 96;
    let sx, sy;
    if (g.renderer && g.renderer.is3D) {
      // 3D: project the world target to the screen; if it's on-screen and we're facing it, no edge arrow.
      const p = g.renderer.projectPoint(t.x, t.y, 22);
      if (p.inFront && p.x > 88 && p.x < w - 88 && p.y > 110 && p.y < h - (g.touchMode ? 190 : 150)) { el.classList.remove('show'); return; }
      const yaw = g.camYaw ?? 0;
      const fx = Math.cos(yaw), fz = Math.sin(yaw);
      const dx = t.x - pp.x, dy = t.y - pp.y;
      const fwd = dx * fx + dy * fz;
      const right = dx * -fz + dy * fx;
      // screen-space direction: +x right, +y down
      let dirX = right, dirY = -fwd;
      if (p.inFront) {
        dirX = p.x - w / 2; dirY = p.y - h / 2;
        if (Math.abs(dirX) + Math.abs(dirY) < 4) { dirX = right; dirY = -fwd; }
      } else if (Math.abs(dirX) + Math.abs(dirY) < 1) { dirX = 0; dirY = 1; }
      sx = w / 2 + dirX; sy = h / 2 + dirY;
    } else {
      const zoom = g.camera.zoom;
      const dx = (t.x - pp.x) * zoom, dy = (t.y - pp.y) * zoom;
      // if on screen, hide the edge pointer
      sx = w / 2 + dx; sy = h / 2 + dy;
      if (sx > 70 && sx < w - 70 && sy > 80 && sy < h - 90) { el.classList.remove('show'); return; }
      if (g.renderer && g.renderer.projectPoint) {
        const p = g.renderer.projectPoint(t.x, t.y, 22);
        sx = p.x; sy = p.y;
      }
    }
    const cx0 = w / 2, cy0 = h / 2;
    let vx = sx - cx0, vy = sy - cy0;
    if (!isFinite(vx) || !isFinite(vy) || (Math.abs(vx) < 0.01 && Math.abs(vy) < 0.01)) { vx = 0; vy = -1; }
    const ang = Math.atan2(vy, vx);
    const maxX = w / 2 - margin, maxY = h / 2 - margin - (g.touchMode ? 40 : 0);
    const scale = Math.min(maxX / Math.max(1e-3, Math.abs(Math.cos(ang))), maxY / Math.max(1e-3, Math.abs(Math.sin(ang))));
    const cx = cx0 + Math.cos(ang) * scale, cy = cy0 + Math.sin(ang) * scale;
    el.style.left = cx + 'px'; el.style.top = cy + 'px';
    el.style.setProperty('--rot', ang + 'rad');
    el.style.setProperty('--col', t.color || '#ffcf5a');
    const d = Math.hypot(t.x - pp.x, t.y - pp.y);
    $('target-distance').textContent = Math.max(0, Math.round(d / 8)) + 'm';
  }
}

// =====================================================================
//  GAME
// =====================================================================
class Game {
  constructor() {
    this.world = buildWorld();
    this.canvas = $('game-canvas');
    this.renderer = new Renderer(this.canvas, this.world);
    this.audio = new AudioEngine();
    this.input = new Input(this);
    this.character = 'lucia';
    try {
      const savedChar = localStorage.getItem('vice-run-character');
      if (savedChar && CHARACTERS[savedChar]) this.character = savedChar;
    } catch (e) { /* ignore */ }
    this.ui = new UI(this);
    this.ui.syncCharacter();
    this.touchMode = false;
    this.muted = false;
    try { this.muted = localStorage.getItem('vice-run-muted') === '1'; } catch (e) { /* ignore */ }
    this.audio.muted = this.muted;
    this.ui.syncMute(this.muted);
    this.runSeed = 0;
    this.visualTime = 0;
    this.attractT = 0;
    this.camera = { x: 1950, y: 1250, zoom: 0.9, shake: 0 };
    this.time = 0; this.elapsed = 0;
    this.initTouchControls();
    this.setupResize();
    this.resetForMenu();
    window.addEventListener('resize', () => this.setupResize());
    document.addEventListener('visibilitychange', () => { this.lastTs = 0; });
    this.lastTs = 0;
    requestAnimationFrame((ts) => this.frame(ts));
    // debugging / automated test hook
    window.__vice = this;
  }

  setupResize() {
    this.renderer.resize();
    const touch = window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0 || window.innerWidth <= 900;
    this.touchMode = touch;
    document.body.classList.toggle('touch-mode', touch);
  }
  targetZoom() {
    const w = window.innerWidth, h = window.innerHeight;
    if (this.touchMode) return clamp(Math.min(w / 820, h / 900), 0.5, 0.86);
    return clamp(Math.min(w / 1500, h / 840), 0.6, 1.05);
  }

  // ---------- touch controls ----------
  initTouchControls() {
    const input = this.input;
    const joy = $('joystick'), stick = $('stick');
    if (joy && stick) {
      let jid = null;
      const move = (e) => {
        const r = joy.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        let dx = e.clientX - cx, dy = e.clientY - cy;
        const max = r.width * 0.31, len = Math.hypot(dx, dy);
        if (len > max) { dx = dx / len * max; dy = dy / len * max; }
        input.stick.x = dx / max; input.stick.y = dy / max;
        stick.style.transform = `translate(${dx}px, ${dy}px)`;
      };
      joy.addEventListener('pointerdown', (e) => { e.preventDefault(); jid = e.pointerId; try { joy.setPointerCapture(jid); } catch (err) { /* ignore */ } move(e); });
      joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) { e.preventDefault(); move(e); } });
      const end = (e) => { if (jid !== null && e.pointerId === jid) { jid = null; input.stick.x = 0; input.stick.y = 0; stick.style.transform = 'translate(0px, 0px)'; } };
      joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end); joy.addEventListener('lostpointercapture', end);
    }
    const btns = document.querySelectorAll('[data-action]');
    for (const btn of btns) {
      const action = btn.dataset.action;
      const down = (e) => {
        e.preventDefault();
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        btn.classList.add('pressed');
        input.virtual.add(action);
        if (action === 'interact') { input.virtualPressed.add('interact'); this.audio.init(); this.audio.resume(); }
      };
      const up = (e) => { e.preventDefault(); btn.classList.remove('pressed'); input.virtual.delete(action); };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    input.onClear = () => {
      if (stick) stick.style.transform = 'translate(0px, 0px)';
      document.querySelectorAll('.touch-btn.pressed, .tbtn.pressed').forEach(b => b.classList.remove('pressed'));
    };
    // first touch anywhere enables touch UI even on hybrid devices
    window.addEventListener('touchstart', () => { if (!this.touchMode) { this.touchMode = true; document.body.classList.add('touch-mode'); } }, { passive: true });
    document.addEventListener('contextmenu', (e) => { if (this.touchMode) e.preventDefault(); });
  }

  // ---------- state resets ----------
  resetForMenu() {
    resetIds();
    this.state = 'menu';
    this.freeRoam = false; this.phase = 'idle';
    this.chapter = 0; this.timeLeft = START_TIME; this.money = 250;
    this.kills = 0; this.wrecks = 0; this.chaptersDone = 0;
    this.wanted = 0; this.evasion = 0; this.heatHold = 0; this.spawnCopT = 0; this.seenNow = false; this.sirenLevel = 0;
    this.boss = null; this.bossInfo = null; this.progressInfo = null; this.objective = { text: '', sub: '' };
    this.objectiveTarget = null; this.prompt = null; this.mission = null; this.intermission = null;
    this.cars = []; this.goons = []; this.bullets = []; this.pickups = []; this.particles = []; this.floaters = []; this.skids = [];
    this.checkpoints = []; this.failInfo = null; this.lastStats = null; this.crimeCooldown = 0; this.finalDeadline = 0;
    this.time = 0; this.elapsed = 0;
    this.player = { mode: 'car', car: createPlayerCarStinger(), x: LANDMARKS.start.x, y: LANDMARKS.start.y, angle: 0, health: 100, maxHealth: 100, lastDamageT: 99, fireCd: 0, throttle: 0, handbrake: false, skidT: 0, prevSkid: null };
    this.runSeed = 0; this.spawnTrafficAround(15, true);
    this.ui.clearComms(); this.ui.show('start');
    document.body.dataset.state = 'menu';
    this.ui.cache.clear();
    this.camera.x = 1900; this.camera.y = 1250; this.camera.shake = 0;
  }

  startRun() {
    this.runSeed++;
    resetIds();
    this.checkpoints = [];
    this.cars = []; this.goons = []; this.bullets = []; this.pickups = []; this.particles = []; this.floaters = []; this.skids = [];
    this.timeLeft = START_TIME; this.money = 250; this.kills = 0; this.wrecks = 0; this.chaptersDone = 0;
    this.chapter = 0; this.phase = 'play'; this.freeRoam = false; this.intermission = null; this.finalDeadline = 0;
    this.wanted = 0; this.evasion = 0; this.heatHold = 0; this.spawnCopT = 0; this.seenNow = false; this.sirenLevel = 0;
    this.boss = null; this.bossInfo = null; this.progressInfo = null; this.objectiveTarget = null; this.prompt = null; this.mission = null;
    this.objective = { text: '', sub: '' }; this.failInfo = null; this.lastStats = null; this.crimeCooldown = 0;
    this.time = 0; this.elapsed = 0;
    this.player = { mode: 'car', car: createPlayerCarStinger(), x: LANDMARKS.start.x, y: LANDMARKS.start.y, angle: 0, health: 100, maxHealth: 100, lastDamageT: 99, fireCd: 0, throttle: 0, handbrake: false, skidT: 0, prevSkid: null, moving: false };
    this._trafficRng = null; this.trafficT = 0;
    this.spawnTrafficAround(15, true);
    this.audio.init(); this.audio.resume();
    if (this.audio.master) this.audio.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.audio.ctx.currentTime, 0.02);
    this.audio.intensity = 0.55;
    this.state = 'playing'; this.phase = 'play';
    document.body.dataset.state = 'playing';
    this.ui.clearComms(); this.ui.hideScreens(); this.ui.cache.clear();
    this.input.clearVirtual(); this.input.clearPressed();
    this.camera.x = LANDMARKS.start.x; this.camera.y = LANDMARKS.start.y; this.camera.zoom = this.targetZoom(); this.camera.shake = 0;
    this.startChapter(0, { retry: false });
    this.ui.updateHUD(this);
  }

  startChapter(i, opts = {}) {
    const retry = !!opts.retry;
    this.chapter = i;
    this.clearTransient();
    this.phase = 'play'; this.phaseT = 0; this.intermission = null; this.finalDeadline = 0;
    if (!retry) {
      this.freeRoam = false;
      this.evasion = 0; this.heatHold = 0; this.wanted = 0; this.spawnCopT = 0.25; this.crimeCooldown = 0;
      if (i > 0) this.ensurePlayerCar();
    }
    setupChapter(this, i, retry);
    if (!retry) this.checkpoints[i] = this.makeCheckpoint(i);
    if (i === 5) this.finalDeadline = FINAL_SECONDS;
    const ch = CHAPTERS[i];
    this.ui.clearComms();
    this.ui.showBanner(`CHAPTER ${ch.num} / 06  ·  ${ch.place.toUpperCase()}`, ch.name, ch.tag, 3.1);
    for (const c of ch.comms) this.comms(c.speaker, c.text, c.color);
    this.player.lastDamageT = 99; this.player.fireCd = 0;
    this.objective = this.objective || { text: '', sub: '' };
  }

  retryChapter() {
    if (this.state !== 'failed' && this.state !== 'paused') return;
    const cp = this.checkpoints[this.chapter];
    if (!cp || this.freeRoam) return;
    this.clearTransient();
    this.restoreCheckpoint(cp);
    this.clearTransient();
    this.state = 'playing';
    document.body.dataset.state = 'playing';
    this.ui.hideScreens();
    this.input.clearVirtual(); this.input.clearPressed();
    this.audio.resume(); this.audio.intensity = 0.6;
    this.startChapter(this.chapter, { retry: true });
    const pp = this.playerPos();
    this.camera.x = pp.x; this.camera.y = pp.y; this.camera.shake = 0;
    this.ui.cache.clear();
    this.ui.updateHUD(this);
  }

  togglePause() {
    if (this.state === 'playing') {
      this.state = 'paused'; document.body.dataset.state = 'paused';
      const retry = $('btn-retry'); if (retry) retry.classList.toggle('hidden', !!this.freeRoam || !this.checkpoints[this.chapter]);
      this.audio.updateEngine(0, 0, false); this.audio.setSiren(0, false);
      this.input.clearVirtual(); this.input.clearPressed();
      this.ui.show('pause');
    } else if (this.state === 'paused') {
      this.state = 'playing'; document.body.dataset.state = 'playing';
      this.ui.hideScreens();
      this.input.clearVirtual(); this.input.clearPressed();
      this.audio.resume();
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.init(); this.audio.setMuted(this.muted);
    this.ui.syncMute(this.muted);
    try { localStorage.setItem('vice-run-muted', this.muted ? '1' : '0'); } catch (e) { /* ignore */ }
  }

  // ---------- main loop ----------
  frame(ts) {
    if (!this.lastTs) this.lastTs = ts;
    let dt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    if (!(dt > 0)) dt = 0.016;
    // Never let a slow frame (software GL, background tab catch-up) stall the heist clock:
    // advance the simulation in small fixed-ish substeps so game time tracks real time.
    dt = Math.min(dt, 0.35);
    this.ui.tick(this.state === 'paused' ? 0 : dt);
    const paused = this.state === 'paused';
    if (paused) {
      this.visualTime += dt;
      this.updateCamera(dt);
    } else {
      let remaining = dt;
      while (remaining > 0.0001) {
        const step = Math.min(remaining, 0.05);
        remaining -= step;
        this.visualTime += step;
        if (this.state === 'menu') this.updateMenu(step);
        else if (this.state === 'playing') this.updatePlaying(step);
        else break;
      }
      if (this.state !== 'playing' && this.state !== 'menu') this.visualTime += remaining;
      this.updateCamera(dt);
    }
    this.renderer.render(this, this.visualTime);
    if (this.state === 'playing' || this.state === 'paused') this.ui.updateHUD(this);
    else {
      const tc = $('touch-controls'); if (tc) tc.classList.remove('visible');
      const tp = $('target-pointer'); if (tp) tp.classList.remove('show');
      const pe = $('interact-prompt'); if (pe) pe.classList.remove('show');
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  updateMenu(dt) {
    this.attractT += dt;
    // Simulate only ambient traffic + stroll effects for the living title backdrop.
    for (const c of this.cars) {
      if (c.role !== 'traffic' || c.dead) continue;
      c.baseSpeed = Math.min(c.baseSpeed, 150);
      this.updateTraffic(c, dt);
    }
    this.topUpTraffic();
    for (const p of this.world.pedestrians) {
      if (p.beach) continue;
      p.t = (p.t + dt) % 1;
    }
  }

  updatePlaying(dt) {
    this.time += dt; this.elapsed += dt;
    const active = this.phase === 'play' && !this.freeRoam;
    if (active) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.failGame("TIME'S UP", 'The ten-minute window closed. El Rey is gone, and so is the score.');
        return;
      }
    } else if (this.freeRoam) {
      // no clock in free roam
    }

    this.updatePlayer(dt);
    this.updateAICars(dt);
    this.handleCarCollisions();
    this.updateWanted(dt);

    if (this.phase === 'play') {
      if (this.freeRoam) {
        // free roam: objective stays, crimes can draw heat
      } else {
        updateMission(this, dt);
        if (this.state !== 'playing') return;
      }
      if (this.phase === 'play') {
        this.updateGoons(dt);
        this.updateBullets(dt);
      }
    } else if (this.phase === 'intermission' && this.intermission) {
      this.phaseT += dt;
      this.intermission.t -= dt;
      if (this.intermission.t <= 0) {
        const next = this.intermission.next;
        this.intermission = null;
        this.startChapter(next, { retry: false });
        this.input.clearPressed();
      }
    }
    this.updateAmbient(dt);
    this.updateEffects(dt);
    this.computeInteraction();
    if (this.input.consume('interact')) {
      this.handleInteract();
      if (this.state !== 'playing') return;
      this.computeInteraction();
    }
    this.updateAudio(dt);
    if (this.player.mode === 'car' && this.player.car && this.player.car.dead) this.explodePlayerCar();
  }

  updateAudio(dt) {
    const active = this.state === 'playing' && this.player.mode === 'car' && this.player.car && !this.player.car.dead;
    if (active) {
      const speed = Math.hypot(this.player.car.vx || 0, this.player.car.vy || 0);
      this.audio.updateEngine(clamp(speed / 390, 0, 1.1), this.player.throttle || 0, true);
    } else this.audio.updateEngine(0, 0, false);
    const lvl = this.state === 'playing' && this.wanted > 0 && !this.freeRoam ? (this.sirenLevel || 0) : (this.freeRoam && this.wanted > 0 ? 0.4 : 0);
    this.audio.setSiren(lvl, lvl > 0.02);
    if (this.audio.ready && this.audio.siren) {
      const t = this.audio.ctx.currentTime;
      const target = Math.sin(this.visualTime * 7.5) > 0 ? 760 : 610;
      this.audio.siren.osc.frequency.setTargetAtTime(target, t, 0.025);
    }
    void dt;
  }

  // ---------- camera ----------
  updateCamera(dt) {
    const cam = this.camera;
    cam.shake = Math.max(0, (cam.shake || 0) - 34 * dt);
    cam.shake *= Math.exp(-3.6 * dt);
    if (this.renderer && this.renderer.is3D) return; // 3D camera lives in the renderer
    const z = this.targetZoom();
    this.attractT += 0;
    if (this.state === 'menu') {
      const w = window.innerWidth, h = window.innerHeight;
      const pts = [
        { x: 1750, y: 1220 }, { x: 3000, y: 2050 }, { x: 3550, y: 2560 }, { x: 4750, y: 3320 },
        { x: 5120, y: 1700 }, { x: 5260, y: 380 }, { x: 2600, y: 3150 }, { x: 1450, y: 1500 },
      ];
      const legDur = 6.4, total = pts.length * legDur;
      const tt = (this.attractT % total) / legDur;
      const i0 = Math.floor(tt) % pts.length, i1 = (i0 + 1) % pts.length;
      let f = tt - Math.floor(tt); f = f * f * (3 - 2 * f);
      const fx = pts[i0].x + (pts[i1].x - pts[i0].x) * f, fy = pts[i0].y + (pts[i1].y - pts[i0].y) * f;
      const zoom = z * 0.88;
      const shift = this.touchMode ? 0 : (w * 0.15) / zoom;
      const tx = fx - shift, ty = fy;
      const k = 1 - Math.exp(-2.5 * dt);
      cam.x += (tx - cam.x) * (dt > 0 ? k : 1); cam.y += (ty - cam.y) * (dt > 0 ? k : 1);
      cam.zoom += (zoom - cam.zoom) * (dt > 0 ? 1 - Math.exp(-3 * dt) : 1);
      cam.x = clamp(cam.x, w / 2 / cam.zoom, 6400 - w / 2 / cam.zoom);
      cam.y = clamp(cam.y, h / 2 / cam.zoom, 5000 - h / 2 / cam.zoom);
      cam.shake = 0;
      return;
    }
    if (!this.player) return;
    const pp = this.playerPos();
    const zoom = z;
    const vw = window.innerWidth / zoom, vh = window.innerHeight / zoom;
    let tx = pp.x + clamp((pp.vx || 0) * 0.22, -130, 130);
    let ty = pp.y + clamp((pp.vy || 0) * 0.22, -130, 130);
    tx = clamp(tx, Math.min(vw / 2, 3200), Math.max(6400 - vw / 2, 3200));
    ty = clamp(ty, Math.min(vh / 2, 2500), Math.max(5000 - vh / 2, 2500));
    if (dt <= 0) { cam.x = tx; cam.y = ty; cam.zoom = zoom; return; }
    const k = 1 - Math.exp(-5.2 * dt);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    cam.zoom += (zoom - cam.zoom) * (1 - Math.exp(-4 * dt));
    cam.shake = Math.max(0, (cam.shake || 0) - 34 * dt);
    cam.shake *= Math.exp(-3.6 * dt);
  }
}

Object.assign(Game.prototype, systems);

window.addEventListener('DOMContentLoaded', () => {
  try { new Game(); }
  catch (err) {
    console.error('Failed to boot game', err);
    const el = document.getElementById('boot-error');
    if (el) { el.textContent = 'Could not start the game: ' + (err && err.message ? err.message : err); el.classList.remove('hidden'); }
  }
});
