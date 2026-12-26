// Tiny Web Audio synth: procedural synthwave radio, engine, siren and SFX. No external assets.

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.musicOn = true;
    this.step = 0;
    this.nextNoteTime = 0;
    this.timer = null;
    this.noiseBuf = null;
    this.engine = null;
    this.siren = null;
    this.sirenPhase = 0;
    this.sirenNeeded = false;
    this.intensity = 0; // 0 menu/chill, 1 chase
    this.bpm = 104;
  }

  init() {
    if (this.ready) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.9;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 22; comp.ratio.value = 5; comp.attack.value = 0.005; comp.release.value = 0.2;
      this.master.connect(comp); comp.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = 0.5; this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = 0.72; this.sfxBus.connect(this.master);
      // noise buffer
      const len = this.ctx.sampleRate * 1.2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.buildEngine();
      this.buildSiren();
      this.ready = true;
      this.nextNoteTime = this.ctx.currentTime + 0.08;
      this.timer = setInterval(() => this.schedule(), 25);
    } catch (err) {
      console.warn('Audio unavailable', err);
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03);
  }

  buildEngine() {
    const c = this.ctx;
    const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 60;
    const osc2 = c.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 30;
    const filt = c.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 260; filt.Q.value = 3;
    const g = c.createGain(); g.gain.value = 0;
    const g2 = c.createGain(); g2.gain.value = 0.35;
    osc.connect(filt); osc2.connect(g2); g2.connect(filt); filt.connect(g); g.connect(this.sfxBus);
    osc.start(); osc2.start();
    this.engine = { osc, osc2, filt, g };
  }

  updateEngine(speedNorm, throttle, active) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const e = this.engine;
    const target = active ? 0.045 + Math.abs(speedNorm) * 0.05 + Math.abs(throttle) * 0.025 : 0;
    e.g.gain.setTargetAtTime(target, t, 0.08);
    const rpm = 48 + Math.abs(speedNorm) * 95 + Math.abs(throttle) * 10;
    e.osc.frequency.setTargetAtTime(rpm, t, 0.06);
    e.osc2.frequency.setTargetAtTime(rpm * 0.5, t, 0.06);
    e.filt.frequency.setTargetAtTime(220 + Math.abs(speedNorm) * 900 + Math.abs(throttle) * 260, t, 0.07);
  }

  buildSiren() {
    const c = this.ctx;
    const osc = c.createOscillator(); osc.type = 'triangle'; osc.frequency.value = 680;
    const filt = c.createBiquadFilter(); filt.type = 'bandpass'; filt.frequency.value = 900; filt.Q.value = 1.4;
    const g = c.createGain(); g.gain.value = 0;
    osc.connect(filt); filt.connect(g); g.connect(this.sfxBus); osc.start();
    this.siren = { osc, g };
  }

  setSiren(level, playing) {
    this.sirenNeeded = playing && level > 0.01;
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.siren.g.gain.setTargetAtTime(this.sirenNeeded ? Math.min(0.055, level * 0.07) : 0, t, 0.09);
  }

  // ---------- music sequencer ----------
  schedule() {
    if (!this.ready || !this.musicOn) return;
    const c = this.ctx;
    const stepDur = 60 / this.bpm / 4; // 16th notes
    while (this.nextNoteTime < c.currentTime + 0.12) {
      this.playStep(this.step, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.step = (this.step + 1) % 256; // 16 bars
    }
  }

  // A minor synthwave progression: Am - F - C - G, then Am - F - Dm - E (8 bars, each 16 steps)
  playStep(step, t, sd) {
    const c = this.ctx;
    const bar = Math.floor(step / 16) % 8;
    const s = step % 16;
    const prog = [
      { root: 45, chord: [57, 60, 64, 69] }, // Am
      { root: 41, chord: [53, 57, 60, 65] }, // F
      { root: 48, chord: [60, 64, 67, 72] }, // C
      { root: 43, chord: [55, 59, 62, 67] }, // G
      { root: 45, chord: [57, 60, 64, 69] }, // Am
      { root: 41, chord: [53, 57, 60, 65] }, // F
      { root: 38, chord: [50, 53, 57, 62, 65] }, // Dm
      { root: 40, chord: [52, 56, 59, 64] }, // E
    ];
    const p = prog[bar];
    const intense = this.intensity;
    const m = this.musicBus;

    // Kick: four on the floor
    if (s % 4 === 0) this.kick(t, s === 0 ? 0.5 : 0.42, m);
    // Snare / clap on 2 & 4
    if (s === 4 || s === 12) this.snare(t, 0.23, m);
    // Hats on every 8th, open on offbeat in intense sections
    if (s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.055 : 0.028, m, s % 8 === 6);
    if (intense > 0.5 && s % 2 === 1) this.hat(t, 0.016, m, false);

    // Bass: driving eighth notes with octave accents
    if (s % 2 === 0) {
      const pattern = [0, 0, 12, 0, 0, 12, 0, 7];
      const n = p.root - 12 + pattern[(s / 2) % 8];
      this.bass(t, NOTE(n), sd * 1.8, m, intense);
    }

    // Pad chord at the start of each bar (re-trigger every bar)
    if (s === 0) this.pad(t, p.chord, sd * 16, m);

    // Arp: 16th-note plucks (sparser in chill mode)
    const arpOn = intense > 0.25 ? true : (s % 2 === 0);
    if (arpOn) {
      const order = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2];
      const n = p.chord[order[s] % p.chord.length] + 12;
      this.pluck(t, NOTE(n), sd * 0.9, m, 0.095 + intense * 0.04, (s % 4 === 0));
    }
    // Sparkle lead each 2 bars, second half
    if (bar === 3 || bar === 7) {
      const lead = bar === 3 ? [76, 79, 81, 79, 76, 72, 74, 76] : [80, 83, 86, 83, 80, 76, 78, 80];
      if (s % 4 === 0) this.lead(t, NOTE(lead[(s / 4) % 8]), sd * 3.2, m);
    }
    // Fill at end of 8-bar phrase
    if (step % 128 >= 124) this.snare(t, 0.12 + (step % 4) * 0.03, m);
  }

  kick(t, vol, bus) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.28);
  }

  snare(t, vol, bus) {
    const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noiseBuf; f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.8;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    src.connect(f); f.connect(g); g.connect(bus); src.start(t, Math.random() * 0.4); src.stop(t + 0.2);
  }

  hat(t, vol, bus, open) {
    const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noiseBuf; f.type = 'highpass'; f.frequency.value = 7400;
    const dur = open ? 0.13 : 0.045;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(bus); src.start(t, Math.random() * 0.3); src.stop(t + dur + 0.02);
  }

  bass(t, freq, dur, bus, intense) {
    const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; o.frequency.value = freq; o2.frequency.value = freq * 0.5;
    f.type = 'lowpass'; f.Q.value = 5; f.frequency.setValueAtTime(intense > 0.5 ? 700 : 430, t);
    f.frequency.exponentialRampToValueAtTime(190, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.19, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = c.createGain(); g2.gain.value = 0.35;
    o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(bus);
    o.start(t); o2.start(t); o.stop(t + dur + 0.03); o2.stop(t + dur + 0.03);
  }

  pad(t, chord, dur, bus) {
    const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.setValueAtTime(650, t); f.frequency.linearRampToValueAtTime(1250, t + dur * 0.6); f.Q.value = 1.2;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06, t + 0.45);
    g.gain.setValueAtTime(0.06, t + dur - 0.4); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.35);
    chord.forEach((n, idx) => {
      for (let det = -1; det <= 1; det += 2) {
        const o = c.createOscillator(); o.type = idx === 3 ? 'triangle' : 'sawtooth';
        o.frequency.value = NOTE(n); o.detune.value = det * 8;
        const og = c.createGain(); og.gain.value = 0.18;
        o.connect(og); og.connect(f); o.start(t); o.stop(t + dur + 0.4);
      }
    });
    f.connect(g); g.connect(bus);
  }

  pluck(t, freq, dur, bus, vol, accent) {
    const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = accent ? 'square' : 'triangle'; o.frequency.value = freq;
    f.type = 'lowpass'; f.frequency.setValueAtTime(accent ? 2800 : 1800, t); f.frequency.exponentialRampToValueAtTime(600, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.02);
  }

  lead(t, freq, dur, bus) {
    const c = this.ctx, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(freq, t);
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 5.5; lg.gain.value = 5;
    lfo.connect(lg); lg.connect(o.detune); lfo.start(t); lfo.stop(t + dur + 0.1);
    f.type = 'lowpass'; f.frequency.value = 2300; f.Q.value = 2;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.085, t + 0.04);
    g.gain.setValueAtTime(0.08, t + dur * 0.65); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.1);
  }

  // ---------- SFX ----------
  tone({ freq = 440, freq2, dur = 0.15, type = 'sine', vol = 0.2, delay = 0, bus = null }) {
    if (!this.ready || this.muted) return;
    try {
      const c = this.ctx, t = c.currentTime + delay;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      if (freq2) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(bus || this.sfxBus); o.start(t); o.stop(t + dur + 0.03);
    } catch (e) { /* ignore */ }
  }

  noise({ dur = 0.15, vol = 0.2, freq = 1200, type = 'lowpass', q = 0.8, delay = 0 }) {
    if (!this.ready || this.muted) return;
    try {
      const c = this.ctx, t = c.currentTime + delay;
      const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      src.buffer = this.noiseBuf; f.type = type; f.frequency.setValueAtTime(freq, t);
      if (type === 'lowpass') f.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.2), t + dur);
      f.Q.value = q;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(this.sfxBus); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.03);
    } catch (e) { /* ignore */ }
  }

  sfx(name) {
    if (!this.ready) return;
    switch (name) {
      case 'shoot':
        this.noise({ dur: 0.085, vol: 0.26, freq: 3600, type: 'bandpass', q: 1.2 });
        this.tone({ freq: 190, freq2: 60, dur: 0.09, type: 'square', vol: 0.12 });
        break;
      case 'enemyShoot':
        this.noise({ dur: 0.07, vol: 0.11, freq: 2200, type: 'bandpass', q: 1.3 });
        this.tone({ freq: 150, freq2: 55, dur: 0.07, type: 'square', vol: 0.07 });
        break;
      case 'hit':
        this.noise({ dur: 0.05, vol: 0.14, freq: 3000, type: 'highpass' });
        this.tone({ freq: 440, freq2: 260, dur: 0.06, type: 'square', vol: 0.06 });
        break;
      case 'crash':
        this.noise({ dur: 0.24, vol: 0.32, freq: 900, type: 'lowpass', q: 1 });
        this.tone({ freq: 120, freq2: 38, dur: 0.22, type: 'sine', vol: 0.3 });
        break;
      case 'explosion':
        this.noise({ dur: 0.85, vol: 0.55, freq: 700, type: 'lowpass', q: 0.7 });
        this.tone({ freq: 95, freq2: 24, dur: 0.7, type: 'sawtooth', vol: 0.3 });
        this.noise({ dur: 0.5, vol: 0.22, freq: 2800, type: 'bandpass', q: 0.6, delay: 0.04 });
        break;
      case 'pickup':
        [0, 4, 7, 12].forEach((n, i) => this.tone({ freq: NOTE(72 + n), dur: 0.18, type: 'triangle', vol: 0.18, delay: i * 0.07 }));
        break;
      case 'cash':
        this.noise({ dur: 0.05, vol: 0.15, freq: 5200, type: 'highpass', delay: 0.0 });
        [0, 7, 12, 16].forEach((n, i) => this.tone({ freq: NOTE(76 + n), dur: 0.22, type: 'triangle', vol: 0.14, delay: i * 0.06 }));
        break;
      case 'wanted':
        this.tone({ freq: 520, dur: 0.16, type: 'sawtooth', vol: 0.1 });
        this.tone({ freq: 390, dur: 0.24, type: 'sawtooth', vol: 0.1, delay: 0.16 });
        break;
      case 'clear':
        [0, 3, 7].forEach((n, i) => this.tone({ freq: NOTE(69 + n), dur: 0.28, type: 'triangle', vol: 0.14, delay: i * 0.09 }));
        break;
      case 'chapter':
        [0, 4, 7, 12, 16, 19].forEach((n, i) => this.tone({ freq: NOTE(67 + n), dur: 0.45, type: 'triangle', vol: 0.15, delay: i * 0.085 }));
        this.noise({ dur: 0.5, vol: 0.08, freq: 6000, type: 'highpass', delay: 0.05 });
        break;
      case 'win':
        [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => this.tone({ freq: NOTE(65 + n), dur: 0.7, type: 'triangle', vol: 0.16, delay: i * 0.11 }));
        [45, 52, 57, 64].forEach((n) => this.tone({ freq: NOTE(n), dur: 2.2, type: 'sawtooth', vol: 0.06, delay: 0.25 }));
        break;
      case 'fail':
        this.tone({ freq: 220, freq2: 110, dur: 0.6, type: 'sawtooth', vol: 0.16 });
        this.tone({ freq: 165, freq2: 82, dur: 0.9, type: 'sawtooth', vol: 0.14, delay: 0.3 });
        break;
      case 'click':
        this.tone({ freq: 620, dur: 0.06, type: 'triangle', vol: 0.09 });
        break;
      case 'interact':
        this.tone({ freq: 380, freq2: 620, dur: 0.1, type: 'triangle', vol: 0.12 });
        break;
      case 'alarm':
        for (let i = 0; i < 3; i++) {
          this.tone({ freq: 740, dur: 0.12, type: 'square', vol: 0.07, delay: i * 0.24 });
          this.tone({ freq: 560, dur: 0.12, type: 'square', vol: 0.07, delay: i * 0.24 + 0.12 });
        }
        break;
      case 'whoosh':
        this.noise({ dur: 0.35, vol: 0.13, freq: 600, type: 'bandpass', q: 0.8 });
        break;
      default: break;
    }
  }
}
