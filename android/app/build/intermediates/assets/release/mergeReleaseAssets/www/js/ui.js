// DOM HUD, phone, pause and notification layer.
import { formatMoney, formatDist, time24 } from './utils.js';

const $ = (id) => document.getElementById(id);

const WEAPON_ICONS = {
  pistol: '<svg viewBox="0 0 64 40"><path d="M4 11h40l8 4v8H30l-3 13H15l3-13H4z"/><path d="M41 23h7v4h-7z" opacity=".4"/></svg>',
  smg: '<svg viewBox="0 0 64 40"><path d="M3 10h43l5 4v8H38v5h-8v-5h-7l-2 11H10l2-11H3z"/><path d="M23 25h6v13h-6z"/><path d="M46 15h10v5H46z" opacity=".45"/><circle cx="51" cy="11" r="3"/></svg>',
  shotgun: '<svg viewBox="0 0 64 40"><path d="M2 13h34l4-3h23v6H40l-4 3H2z"/><path d="M13 19h23l-4 7H17z"/><path d="M20 26l-3 12h7l3-12z"/><path d="M35 13h10v3H35z" opacity=".4"/></svg>',
};

export class UI {
  constructor() {
    this.el = {};
    for (const id of [
      'start-screen', 'hud', 'btn-start', 'btn-new', 'vignette', 'district-name', 'time-day', 'wanted-stars',
      'cash-value', 'radio-chip', 'radio-name', 'objective-card', 'obj-kicker', 'obj-title', 'obj-text', 'obj-dist',
      'obj-progress', 'obj-progress-fill', 'health-fill', 'armor-fill', 'minimap', 'weapon-name', 'ammo-mag',
      'ammo-reserve', 'weapon-icon', 'weapon-slots', 'prompt', 'prompt-key', 'prompt-text', 'dialog', 'dialog-avatar',
      'dialog-speaker', 'dialog-text', 'toasts', 'phone-overlay', 'phone-close', 'mission-list', 'phone-time',
      'phone-cash', 'phone-tapes', 'phone-done', 'pause-overlay', 'btn-resume', 'btn-pause-phone', 'btn-audio2',
      'btn-restart', 'end-overlay', 'end-kicker', 'end-title', 'end-sub', 'end-fee', 'btn-respawn', 'btn-respawn-label',
      'finale-overlay', 'finale-cash', 'finale-tapes', 'btn-finale-continue',
    ]) this.el[id] = $(id);
    this.starsWrap = this.el['wanted-stars'];
    this.starsWrap.innerHTML = Array.from({ length: 5 }, () => '<span class="star">★</span>').join('');
    this.stars = [...this.starsWrap.querySelectorAll('.star')];
    this.toastTimers = new Set();
    this.dialogTimer = null;
    this.prev = {};
    this.on = {};
    this.el['mission-list'].addEventListener('click', (e) => {
      const btn = e.target.closest('.mc-start');
      if (!btn) return;
      const id = btn.dataset.id;
      if (id && this.on.startMission) this.on.startMission(id);
    });
  }

  bind(handlers) { this.on = { ...this.on, ...handlers }; }

  setHud(on) { this.el.hud.classList.toggle('hidden', !on); }
  hideStart() { this.el['start-screen'].classList.add('closing'); setTimeout(() => this.el['start-screen'].classList.add('hidden'), 600); }
  showStart() { this.el['start-screen'].classList.remove('hidden', 'closing'); }

  // Central per-frame sync. Writes only when values change.
  update(g) {
    const cashStr = formatMoney(g.cash);
    if (this.prev.cash !== cashStr) {
      this.el['cash-value'].textContent = cashStr;
      if (this.prev.cash !== undefined && g.cash > (this.prev.cashNum || 0)) {
        const row = this.el['cash-value'].parentElement;
        row.classList.remove('bump'); void row.offsetWidth; row.classList.add('bump');
      }
      this.prev.cash = cashStr; this.prev.cashNum = g.cash;
    }
    if (this.prev.stars !== g.wanted) {
      this.stars.forEach((s, i) => s.classList.toggle('on', i < g.wanted));
      if (g.wanted > (this.prev.stars || 0)) {
        this.starsWrap.classList.remove('flash'); void this.starsWrap.offsetWidth; this.starsWrap.classList.add('flash');
      }
      this.prev.stars = g.wanted;
    }
    const district = g.districtName || 'Vice City';
    if (this.prev.district !== district) { this.el['district-name'].textContent = district; this.prev.district = district; }
    const day = g.dayLabel + ' · ' + time24(g.clock);
    if (this.prev.day !== day) { this.el['time-day'].textContent = day; this.prev.day = day; }

    const hp = Math.round(g.player.health), ar = Math.round(g.player.armor);
    if (this.prev.hp !== hp) {
      this.el['health-fill'].style.width = Math.max(0, hp) + '%';
      this.el['health-fill'].parentElement.classList.toggle('low', hp <= 28);
      this.prev.hp = hp;
    }
    if (this.prev.ar !== ar) { this.el['armor-fill'].style.width = Math.max(0, ar) + '%'; this.prev.ar = ar; }

    // Radio chip.
    const inCar = !!g.player.car;
    if (this.prev.inCar !== inCar) { this.el['radio-chip'].classList.toggle('hidden', !inCar); this.prev.inCar = inCar; }
    if (inCar) {
      const stName = g.currentStationName();
      const radioHtml = `${stName}`;
      if (this.prev.radio !== radioHtml) { this.el['radio-name'].textContent = radioHtml; this.prev.radio = radioHtml; }
    }

    // Weapon HUD.
    const w = g.weapon;
    const mag = g.weaponState.mag, res = g.weaponState.reserve;
    const resStr = res === Infinity ? '∞' : String(res);
    const wkey = w.id + '|' + mag + '|' + resStr + '|' + g.weaponSlot + '|' + g.reloading;
    if (this.prev.weapon !== wkey) {
      this.el['weapon-name'].textContent = w.name;
      this.el['ammo-mag'].textContent = g.reloading ? '··' : mag;
      this.el['ammo-reserve'].textContent = resStr;
      const aw = this.el['ammo-reserve'].parentElement;
      aw.classList.toggle('empty', mag === 0 && !g.reloading);
      aw.classList.toggle('reloading', g.reloading);
      this.el['weapon-icon'].innerHTML = WEAPON_ICONS[w.id] || WEAPON_ICONS.pistol;
      for (const slot of this.el['weapon-slots'].querySelectorAll('.slot')) slot.classList.toggle('active', Number(slot.dataset.slot) === g.weaponSlot);
      this.prev.weapon = wkey;
    }

    // Objective card.
    const m = g.mission;
    if (!m) {
      if (this.prev.mission !== null) { this.el['objective-card'].classList.add('hidden'); this.prev.mission = null; }
    } else {
      const st = m.def.stages[m.stage];
      const key = m.def.id + '|' + m.stage + '|' + (m.progressText || '');
      if (this.prev.mission !== key) {
        this.el['objective-card'].classList.remove('hidden');
        this.el['obj-kicker'].textContent = `STORY JOB ${m.def.num} / 5`;
        this.el['obj-title'].textContent = m.def.title;
        this.el['obj-text'].textContent = st.text;
        this.prev.mission = key;
      }
      if (g.waypoint) {
        const ds = formatDist(Math.hypot(g.waypoint.x - g.player.x, g.waypoint.y - g.player.y));
        if (this.prev.dist !== ds) { this.el['obj-dist'].textContent = ds; this.prev.dist = ds; }
      } else if (this.prev.dist !== '—') { this.el['obj-dist'].textContent = '—'; this.prev.dist = '—'; }
      const prog = m.progress || 0;
      if (prog > 0 && prog < 1) {
        this.el['obj-progress'].classList.remove('hidden');
        this.el['obj-progress-fill'].style.width = Math.round(prog * 100) + '%';
      } else this.el['obj-progress'].classList.add('hidden');
    }
  }

  invalidate() { this.prev = {}; }

  prompt(show, key = 'F', text = '') {
    const el = this.el.prompt;
    if (!show) { if (!el.classList.contains('hidden')) el.classList.add('hidden'); this.prev.prompt = null; return; }
    const k = key + '|' + text;
    if (this.prev.prompt === k) return;
    this.prev.prompt = k;
    this.el['prompt-key'].textContent = key;
    this.el['prompt-text'].textContent = text;
    el.classList.remove('hidden');
  }

  dialog(speaker, text, color = '#ff4fa3', duration = 5600) {
    const el = this.el.dialog;
    this.el['dialog-speaker'].textContent = speaker;
    this.el['dialog-text'].textContent = text;
    this.el['dialog-speaker'].style.color = color;
    this.el['dialog-avatar'].textContent = speaker.trim()[0] || 'V';
    this.el['dialog-avatar'].style.background = `linear-gradient(140deg, #ffd166, ${color})`;
    el.classList.remove('hidden');
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    clearTimeout(this.dialogTimer);
    this.dialogTimer = setTimeout(() => el.classList.add('hidden'), duration);
  }
  hideDialog() { clearTimeout(this.dialogTimer); this.el.dialog.classList.add('hidden'); }

  toast(text, cls = '', icon = '') {
    const wrap = this.el.toasts;
    while (wrap.children.length >= 4) wrap.removeChild(wrap.firstElementChild);
    const div = document.createElement('div');
    div.className = 'toast ' + cls;
    div.innerHTML = (icon ? `<span>${icon}</span>` : '') + `<span>${text}</span>`;
    wrap.appendChild(div);
    const t = setTimeout(() => { div.classList.add('out'); setTimeout(() => div.remove(), 320); this.toastTimers.delete(t); }, 3200);
    this.toastTimers.add(t);
  }

  banner(small, big, reward) {
    const div = document.createElement('div');
    div.className = 'mission-banner';
    div.innerHTML = `<div class="small">${small}</div><div class="big">${big}</div>${reward ? `<div class="reward">${reward}</div>` : ''}`;
    document.body.appendChild(div);
    setTimeout(() => div.remove(), 4100);
  }

  // ---------- Phone ----------
  openPhone(g) {
    this.refreshPhone(g);
    this.el['phone-overlay'].classList.remove('hidden');
  }
  closePhone() { this.el['phone-overlay'].classList.add('hidden'); }
  refreshPhone(g) {
    this.el['phone-time'].textContent = time24(g.clock);
    this.el['phone-cash'].textContent = '$' + formatMoney(g.cash);
    this.el['phone-tapes'].textContent = `${g.tapes.size} / 12`;
    this.el['phone-done'].textContent = `${g.completed.size} / 5`;
    const list = this.el['mission-list'];
    list.innerHTML = g.missions.map(def => {
      const done = g.completed.has(def.id);
      const active = g.mission && g.mission.def.id === def.id;
      const tag = active ? '<span class="mc-tag active">ACTIVE</span>' : done ? '<span class="mc-tag done">DONE</span>' : `<span class="mc-tag">${def.tag}</span>`;
      const btnLabel = active ? 'RESTART' : done ? 'REPLAY' : 'START JOB';
      return `<div class="mission-card ${active ? 'active' : ''} ${done ? 'done' : ''}">
        <div class="mc-num">${def.num}</div>
        <div class="mc-body">
          <div class="mc-top"><div class="mc-title">${def.title}</div>${tag}</div>
          <div class="mc-desc">${def.desc}</div>
          <div class="mc-foot">
            <span class="mc-reward">REWARD $${formatMoney(def.reward)}</span>
            <button class="mc-start" type="button" data-id="${def.id}">${btnLabel}</button>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  // ---------- End / pause / finale ----------
  showPause(show) { this.el['pause-overlay'].classList.toggle('hidden', !show); }
  showEnd(kind, fee) {
    const busted = kind === 'busted';
    this.el['end-overlay'].classList.toggle('busted', busted);
    this.el['end-overlay'].classList.remove('hidden');
    this.el['end-kicker'].textContent = busted ? 'VICE CITY JUSTICE' : 'VICE CITY EMERGENCY';
    this.el['end-title'].textContent = busted ? 'BUSTED' : 'WASTED';
    this.el['end-sub'].textContent = busted ? 'Lola\'s lawyer is already on the phone.' : 'The city always wins. Get back out there.';
    this.el['end-fee'].innerHTML = `${busted ? 'BAIL' : 'MEDICAL BILLS'} <b>−$${formatMoney(fee)}</b>`;
    this.el['btn-respawn-label'].textContent = busted ? 'WALK FREE' : 'RESPAWN';
  }
  hideEnd() { this.el['end-overlay'].classList.add('hidden'); }
  showFinale(g) {
    this.el['finale-cash'].textContent = '$' + formatMoney(g.cash);
    this.el['finale-tapes'].textContent = `${g.tapes.size}/12`;
    this.el['finale-overlay'].classList.remove('hidden');
  }
  hideFinale() { this.el['finale-overlay'].classList.add('hidden'); }
  setAudioLabels(muted) { this.el['btn-audio2'].textContent = `AUDIO: ${muted ? 'OFF' : 'ON'}`; }
}
