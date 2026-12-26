// Procedural synthwave radio, engine hum and arcade SFX using WebAudio (no audio files).
import { clamp } from './utils.js';

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export const STATIONS = [
  {
    name: 'VICE FM 98.6', tag: 'SYNTHWAVE SUNSETS', bpm: 102, drums: 'wave', pad: 'sawtooth',
    chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
    bass: [0, null, null, 0, null, 12, null, 0, 0, null, 0, null, 7, null, 12, null],
    arp: [0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 1, 2, 1, 0, 2],
    lead: [null, null, 2, null, null, 3, null, null, null, 3, null, 2, null, null, 1, null],
  },
  {
    name: 'FLASH 104.2', tag: 'NEON POP 24/7', bpm: 124, drums: 'pop', pad: 'triangle',
    chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
    bass: [0, null, 0, null, 12, null, 0, null, 0, null, 0, null, 7, null, 12, null],
    arp: [0, 2, 1, 2, 0, 2, 1, 2, 0, 2, 1, 2, 1, 2, 0, 2],
    lead: [null, 2, null, 1, null, 2, null, null, 3, null, 2, null, 1, null, null, 2],
  },
  {
    name: 'NIGHTWAVE 88.8', tag: 'CHILL DRIVE', bpm: 88, drums: 'chill', pad: 'sine',
    chords: [[50, 53, 57], [46, 50, 53], [41, 45, 48], [48, 52, 55]],
    bass: [0, null, null, null, null, null, 0, null, 7, null, null, null, null, null, 12, null],
    arp: [0, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2, 1, 2, 1, 0, 1],
    lead: [null, null, null, 2, null, null, 1, null, null, null, 3, null, null, 2, null, null],
  },
];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.delay = null;
    this.noiseBuffer = null;
    this.started = false;
    this.muted = false;
    this.station = 0;
    this.step = 0;
    this.timer = null;
    this.nextTime = 0;
    this.musicWanted = false;
    this.lastVolumeUpdate = 0;
    this.engine = null;
    this.siren = null;
    this.sirenTarget = 0;
    // Keep in sync with localStorage sound preference.
    try { this.muted = localStorage.getItem('gta-vi-muted') === '1'; } catch {}
  }

  init() {
    if (this.ctx) { this.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.85;
      this.master.connect(this.ctx.destination);

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.0001;
      this.musicBus.connect(this.master);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.9;
      this.sfxBus.connect(this.master);

      // Shared echo for arps and lead lines.
      this.delay = this.ctx.createDelay(0.8);
      this.delay.delayTime.value = 0.27;
      const fb = this.ctx.createGain(); fb.gain.value = 0.3;
      const wet = this.ctx.createGain(); wet.gain.value = 0.24;
      this.delay.connect(fb); fb.connect(this.delay);
      this.delay.connect(wet); wet.connect(this.musicBus);

      // White-noise buffer for drums and gunfire.
      const len = this.ctx.sampleRate * 1.2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;

      this.startScheduler();
      return true;
    } catch {
      this.ctx = null; return false;
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = !!m;
    try { localStorage.setItem('gta-vi-muted', this.muted ? '1' : '0'); } catch {}
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
    return this.muted;
  }
  toggleMute() { return this.setMuted(!this.muted); }

  setStation(i, show = true) {
    this.station = ((i % STATIONS.length) + STATIONS.length) % STATIONS.length;
    this.step = 0;
    this.nextTime = this.ctx ? this.ctx.currentTime + 0.08 : 0;
    return STATIONS[this.station];
  }
  nextStation() { return this.setStation(this.station + 1); }

  setRadioActive(on) {
    this.musicWanted = !!on;
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(on && !this.muted ? 0.5 : 0.0001, this.ctx.currentTime, 0.5);
    }
  }

  startScheduler() {
    if (this.timer) return;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 40);
  }

  schedule() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const st = STATIONS[this.station];
    const stepDur = 60 / st.bpm / 4;
    if (this.nextTime < c.currentTime - 0.25) this.nextTime = c.currentTime + 0.05;
    // Even at zero gain keep scheduling lightly; music volume fades in when in a vehicle.
    let guard = 0;
    while (this.nextTime < c.currentTime + 0.14 && guard++ < 8) {
      this.scheduleStep(st, this.step, this.nextTime, stepDur);
      this.step++;
      this.nextTime += stepDur;
    }
  }

  scheduleStep(st, step, t, stepDur) {
    const c = this.ctx;
    const s16 = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const chord = st.chords[bar];
    const root = chord[0] - 12;

    // Pad: one sustained chord per bar.
    if (s16 === 0) {
      chord.forEach((note, idx) => {
        for (let det = -1; det <= 1; det += 2) {
          const o = c.createOscillator();
          o.type = st.pad;
          o.frequency.value = midi(note + (idx === 0 ? 0 : 0)) * (1 + det * 0.004);
          const g = c.createGain();
          const vol = st.pad === 'sawtooth' ? 0.028 : 0.05;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(vol, t + 0.22);
          g.gain.setValueAtTime(vol, t + stepDur * 13.5);
          g.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 16.5);
          const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = st.pad === 'sawtooth' ? 900 : 1600; f.Q.value = 0.6;
          o.connect(f); f.connect(g); g.connect(this.musicBus);
          o.start(t); o.stop(t + stepDur * 17);
        }
      });
    }

    // Bass.
    const bv = st.bass[s16];
    if (bv !== null && bv !== undefined) {
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = midi(root + bv + (st.drums === 'chill' ? 0 : 12));
      const o2 = c.createOscillator(); o2.type = 'square';
      o2.frequency.value = midi(root + bv + (st.drums === 'chill' ? 0 : 12)) * 0.5;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(620, t); f.frequency.exponentialRampToValueAtTime(180, t + stepDur * 1.5); f.Q.value = 2;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 1.65);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicBus);
      const g2 = c.createGain(); g2.gain.value = 0.35; o2.connect(g2); g2.connect(f);
      o.start(t); o.stop(t + stepDur * 2); o2.start(t); o2.stop(t + stepDur * 2);
    }

    // Arp (8th or 16th feel).
    const av = st.arp[s16];
    if (av !== undefined && (st.drums !== 'chill' || s16 % 2 === 0)) {
      const note = chord[av % chord.length] + 12;
      const o = c.createOscillator(); o.type = st.drums === 'chill' ? 'sine' : 'triangle';
      o.frequency.value = midi(note);
      const g = c.createGain();
      const vol = st.drums === 'chill' ? 0.034 : 0.038;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 1.35);
      o.connect(g); g.connect(this.musicBus); g.connect(this.delay);
      o.start(t); o.stop(t + stepDur * 1.5);
    }

    // Lead / topline.
    const lv = st.lead[s16];
    if (lv !== undefined && lv !== null) {
      const note = chord[lv % chord.length] + 24;
      const o = c.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(midi(note) * 0.994, t);
      o.frequency.linearRampToValueAtTime(midi(note), t + 0.06);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1900; f.Q.value = 3;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.026, t + 0.03);
      g.gain.setValueAtTime(0.026, t + stepDur * 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 3.2);
      o.connect(f); f.connect(g); g.connect(this.musicBus); g.connect(this.delay);
      o.start(t); o.stop(t + stepDur * 3.5);
    }

    // Drums.
    const d = st.drums;
    const kickSteps = d === 'chill' ? [0, 7, 10] : [0, 4, 8, 12];
    if (kickSteps.includes(s16)) {
      const o = c.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(155, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
      const g = c.createGain();
      g.gain.setValueAtTime(d === 'chill' ? 0.36 : 0.46, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (d === 'chill' ? 0.3 : 0.22));
      o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.34);
    }
    if ((d !== 'chill' && (s16 === 4 || s16 === 12)) || (d === 'chill' && s16 === 8)) {
      this.noiseHit(t, 'bandpass', 1800, 0.7, d === 'chill' ? 0.1 : 0.16, 0.13, this.musicBus);
    }
    if ((d === 'pop' && s16 % 2 === 0) || (d === 'wave' && s16 % 2 === 0 && s16 % 4 !== 0) || (d === 'chill' && s16 % 4 === 2)) {
      this.noiseHit(t, 'highpass', 7600, 0.5, d === 'chill' ? 0.035 : 0.065, 0.035, this.musicBus);
    }
    if (d === 'pop' && (s16 === 3 || s16 === 11)) this.noiseHit(t, 'highpass', 8200, 0.5, 0.035, 0.03, this.musicBus);
  }

  noiseHit(t, type, freq, q, vol, dur, dest, sweepTo) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noiseBuffer;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest || this.sfxBus);
    src.start(t, Math.random() * 0.4, dur + 0.03);
  }

  // ---------- Engine / siren loops ----------
  startEngine() {
    if (!this.ctx || this.engine) return;
    const c = this.ctx;
    const o1 = c.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 55;
    const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 82;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; f.Q.value = 1.4;
    const g = c.createGain(); g.gain.value = 0.0001;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.sfxBus);
    o1.start(); o2.start();
    // Tire skid noise loop.
    const skid = c.createBufferSource(); skid.buffer = this.noiseBuffer; skid.loop = true;
    const sf = c.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1700; sf.Q.value = 1.1;
    const sg = c.createGain(); sg.gain.value = 0.0001;
    skid.connect(sf); sf.connect(sg); sg.connect(this.sfxBus); skid.start();
    this.engine = { o1, o2, f, g, skid, sg };
  }

  updateEngine(ratio, throttle, active, skidAmount = 0) {
    if (!this.ctx || !this.engine || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const e = this.engine;
    const r = clamp(ratio, 0, 1.4);
    e.o1.frequency.setTargetAtTime(46 + r * 115 + Math.abs(throttle) * 12, t, 0.06);
    e.o2.frequency.setTargetAtTime(70 + r * 190 + Math.abs(throttle) * 20, t, 0.06);
    e.f.frequency.setTargetAtTime(280 + r * 900, t, 0.08);
    e.g.gain.setTargetAtTime(active ? 0.035 + r * 0.055 : 0.0001, t, 0.1);
    e.sg.gain.setTargetAtTime(active ? clamp(skidAmount, 0, 1) * 0.11 : 0.0001, t, 0.05);
  }

  startSiren() {
    if (!this.ctx || this.siren) return;
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = 720;
    const lfo = c.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 0.9;
    const lg = c.createGain(); lg.gain.value = 170;
    lfo.connect(lg); lg.connect(o.frequency);
    const g = c.createGain(); g.gain.value = 0.0001;
    o.connect(g); g.connect(this.sfxBus); o.start(); lfo.start();
    this.siren = { o, lfo, g };
  }
  setSiren(amount) { this.sirenTarget = amount; if (this.ctx && this.siren) this.siren.g.gain.setTargetAtTime(clamp(amount, 0, 1) * 0.055, this.ctx.currentTime, 0.25); }
  stopSiren() { this.setSiren(0); }

  // ---------- One-shot SFX ----------
  tone(freq, dur = 0.12, type = 'sine', vol = 0.12, slideTo = null, delay = 0) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.sfxBus); o.start(t); o.stop(t + dur + 0.03);
  }

  noise(dur, vol, type, freq, q = 0.8, sweepTo = null, delay = 0) {
    const c = this.ctx; if (!c) return;
    this.noiseHit(c.currentTime + delay, type, freq, q, vol, dur, this.sfxBus, sweepTo);
  }

  sfx(name, param = 1) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    switch (name) {
      case 'ui': this.tone(620, 0.06, 'sine', 0.06, 880); break;
      case 'uiBig': this.tone(440, 0.09, 'triangle', 0.07, 660); this.tone(880, 0.12, 'sine', 0.05, 1320, 0.06); break;
      case 'pistol': this.noise(0.14, 0.3, 'bandpass', 1500, 0.6, 420); this.tone(160, 0.1, 'square', 0.1, 55); break;
      case 'smg': this.noise(0.08, 0.22, 'bandpass', 2100, 0.7, 700); this.tone(190, 0.06, 'square', 0.08, 70); break;
      case 'shotgun': this.noise(0.3, 0.42, 'lowpass', 1500, 0.8, 200); this.tone(110, 0.22, 'sawtooth', 0.16, 38); break;
      case 'reload': this.tone(360, 0.05, 'square', 0.04, 280); this.tone(520, 0.06, 'square', 0.04, 420, 0.14); break;
      case 'empty': this.tone(240, 0.04, 'square', 0.05, 180); break;
      case 'hit': this.noise(0.06, 0.12, 'bandpass', 800, 1.2); break;
      case 'hurt': this.tone(185, 0.18, 'sawtooth', 0.12, 95); this.noise(0.12, 0.1, 'lowpass', 500, 0.6); break;
      case 'crash': this.noise(0.2 * Math.min(1.5, 0.5 + param * 0.5), 0.12 + Math.min(0.28, param * 0.08), 'bandpass', 520, 0.7, 160); this.tone(95, 0.16, 'sawtooth', 0.08, 40); break;
      case 'explosion': this.noise(1.15, 0.55, 'lowpass', 1800, 0.6, 90); this.tone(92, 0.8, 'sine', 0.35, 28); this.tone(60, 0.5, 'sawtooth', 0.15, 22, 0.05); break;
      case 'pickup': this.tone(880, 0.1, 'sine', 0.08, 1100); this.tone(1320, 0.16, 'sine', 0.07, 1540, 0.08); break;
      case 'cash': this.tone(1046, 0.06, 'triangle', 0.06); this.tone(1318, 0.06, 'triangle', 0.06, null, 0.05); this.tone(1568, 0.1, 'triangle', 0.06, null, 0.1); break;
      case 'wanted': this.tone(280, 0.14, 'sawtooth', 0.08, 210); this.tone(240, 0.2, 'sawtooth', 0.08, 150, 0.14); break;
      case 'spray': this.noise(0.6, 0.2, 'highpass', 2500, 0.7, 5200); this.tone(300, 0.5, 'sine', 0.06, 900); break;
      case 'engineStart': this.tone(70, 0.25, 'sawtooth', 0.1, 160); break;
      case 'heist': this.tone(220, 0.25, 'sawtooth', 0.1, 440); this.tone(440, 0.3, 'square', 0.06, 880, 0.2); break;
      case 'pass': [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => this.tone(midi(60 + n), 0.28, 'triangle', 0.1, null, i * 0.085)); break;
      case 'fail': [12, 8, 5, 0].forEach((n, i) => this.tone(midi(55 + n), 0.3, 'sawtooth', 0.07, null, i * 0.13)); break;
      case 'tape': [0, 5, 9, 12, 17].forEach((n, i) => this.tone(midi(72 + n), 0.16, 'sine', 0.07, null, i * 0.055)); break;
      default: break;
    }
  }
}
