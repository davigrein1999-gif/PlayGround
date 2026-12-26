// Chapter scripts: six jobs that make up the 10-minute heist.
import { LANDMARKS, FINAL_SECONDS } from './state.js';
import { pointInWater, collidesSolids, LANDMARKS as LM } from './world.js';
import {
  CHAPTERS, makeStashGoonPoints, bankGoonPoints, marinaGoonPoints, createCar, carSpec,
} from './state.js';

const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

function chapterHeal(game, amount = 20) {
  game.player.health = Math.min(100, game.player.health + amount);
  game.player.lastDamageT = 99;
  const c = game.player.car;
  if (c) { c.dead = false; c.health = c.maxHealth; c.hitFlash = 0; }
}

export function setupChapter(game, i, retry = false) {
  const ch = CHAPTERS[i];
  game.phase = 'play';
  game.phaseT = 0;
  game.boss = null;
  game.progress = null;
  game.hideBoss();
  game.hideProgress();
  if (!retry) {
    chapterHeal(game, i === 0 ? 0 : 20);
    if (game.audio) game.audio.intensity = 0.55;
  }
  game.player.fireCd = 0;
  game.player.mode = game.player.car ? 'car' : 'foot';
  game.mission = { chapter: i, step: '', elapsed: 0 };

  if (i === 0) {
    game.forceWanted(0);
    game.mission.step = 'toMarina';
    game.setObjective('Drive to the marina', 'Pick up the package from Rosa\'s contact.', { x: LM.marina.x, y: LM.marina.y, radius: 84, color: '#ffcf5a' });
  } else if (i === 1) {
    if (!retry) { game.wanted = 2; game.evasion = 0; game.heatHold = 0.4; game.spawnCopT = 0.2; }
    game.audio.intensity = 1;
    game.mission.step = 'loseCops';
    game.setObjective('Lose the cops', 'Break line of sight. Stars drain when nobody can see you.', null);
  } else if (i === 2) {
    game.forceWanted(0);
    game.mission.step = 'toStash';
    game.setObjective('Hit the cartel stash in Little Havana', 'Rosa traced the briefcase to El Rey\'s garage.', { x: 1318, y: 3420, radius: 86, color: '#ffcf5a' });
    const gauntlet = createCar({
      kind: 'gauntlet', role: 'special', name: 'Armored Gauntlet', x: 1392, y: 3420, angle: -Math.PI / 2,
      color: '#20222e', accent: '#ff8a3d', maxHealth: 190, health: 190, seed: 3.7,
    });
    gauntlet.locked = true;
    game.cars.push(gauntlet);
    game.mission.gauntletId = gauntlet.id;
  } else if (i === 3) {
    game.forceWanted(0);
    game.mission.step = 'chase';
    game.spawnBoss();
  } else if (i === 4) {
    game.forceWanted(0);
    game.mission.step = 'toBank';
    game.setObjective('Reach Vice First Bank', 'Dex is waiting in Downtown with a very big drill.', { x: LM.bank.x, y: LM.bank.y, radius: 84, color: '#ffcf5a' });
  } else if (i === 5) {
    if (!retry) { game.wanted = 5; game.evasion = 0; game.heatHold = 3; game.spawnCopT = 0.3; }
    game.audio.intensity = 1;
    game.finalDeadline = FINAL_SECONDS;
    game.mission.step = 'escape';
    game.mission.final = FINAL_SECONDS;
    game.setObjective('Reach the seaplane at the marina', `Plane leaves in ${FINAL_SECONDS}s.`, { x: LM.seaplane.x, y: LM.seaplane.y, radius: 88, color: '#5dff9f' });
  }
  void ch;
}

function stepToMarinaAmbush(game) {
  const m = game.mission;
  m.step = 'kill';
  m.totalGoons = marinaGoonPoints().length;
  marinaGoonPoints().forEach((p, idx) => game.spawnGoon(p.x, p.y, { seed: 1.3 + idx * 2.1, role: 'ambush' }));
  const pos = game.playerPos();
  game.ringParticles(pos.x, pos.y, '#ff5577', 40);
  game.toast('AMBUSH!', '#ff5f7a');
  game.sfx('wanted');
  game.camera.shake = Math.max(game.camera.shake, 10);
  game.setObjective('Take out El Rey\'s welcome party', `Neutralized 0 / ${m.totalGoons}`, null);
  game.comms('ROSA', "It's a trap! Those are El Rey's men. Light 'em up — hold [F] to fire!", '#ff79b0');
}

function updateChapter1(game, dt) {
  const m = game.mission;
  const p = game.playerPos();
  if (m.step === 'toMarina') {
    if (dist(p.x, p.y, LM.marina.x, LM.marina.y) < 150) stepToMarinaAmbush(game);
    else if (dist(p.x, p.y, LM.marina.x, LM.marina.y) < 560 && !m.warned) {
      m.warned = true;
      game.comms('DEX', "Marina's just ahead. I've got a weird feeling about this.", '#3ff5ff');
    }
  } else if (m.step === 'kill') {
    const left = game.goons.filter(g => g.alive && g.role === 'ambush').length;
    const dead = m.totalGoons - left;
    if (left === 0) {
      m.step = 'briefcase';
      const pk = game.spawnPickup('briefcase', 5186, 384, '#ffcf5a', 'Grab the briefcase');
      game.setObjective('Grab the briefcase', 'Slow down beside it and press [E] to collect it.', pk);
      game.comms('ROSA', "That's all of them. Grab the case and get out of there.", '#ff79b0');
    } else {
      game.setObjective('Take out El Rey\'s welcome party', `Neutralized ${dead} / ${m.totalGoons}`, null);
    }
  }
  void dt;
}

function updateChapter2(game, dt) {
  const m = game.mission;
  const p = game.playerPos();
  if (m.step === 'loseCops') {
    if (game.wanted === 0) {
      m.step = 'drive';
      game.setObjective('Deliver the briefcase to the Neon Room', 'Pull up to the pink marker and press [E] to hand it off.', { x: LM.neonRoom.x, y: LM.neonRoom.y, radius: 86, color: '#ff6ad5' });
      game.comms('ROSA', "That's my wheelman. Neon Room, pink door. Don't scratch the briefcase.", '#ff79b0');
      game.sfx('clear');
    } else {
      const status = game.evasion > 0.05 ? `Laying low… ${Math.min(100, Math.round(game.evasion / (3.6 + game.wanted * 0.25) * 100))}%` : 'In pursuit — break line of sight!';
      game.setObjective('Lose the cops', status, null);
    }
  } else if (m.step === 'drive') {
    void dt; void p;
  }
}

function updateChapter3(game, dt) {
  const m = game.mission;
  const p = game.playerPos();
  if (m.step === 'toStash') {
    const gauntlet = game.cars.find(c => c.id === m.gauntletId);
    if (p.x < 1560 && p.y > 3140 && p.y < 3700 && dist(p.x, p.y, 1375, 3420) < 260) {
      m.step = 'guards';
      m.totalGoons = makeStashGoonPoints().length;
      makeStashGoonPoints().forEach((pt, idx) => game.spawnGoon(pt.x, pt.y, { seed: 4.2 + idx * 1.7, role: 'stash', hp: 55 }));
      game.sfx('alarm');
      game.toast('CARTEL STASH FOUND', '#ffb347');
      game.comms('DEX', "Four guards around the Gauntlet. Clear them out, then take the car.", '#3ff5ff');
      game.setObjective('Take out the guards', `Neutralized 0 / ${m.totalGoons}`, null);
    }
    void gauntlet;
  } else if (m.step === 'guards') {
    const left = game.goons.filter(g => g.alive && g.role === 'stash').length;
    const dead = m.totalGoons - left;
    if (left === 0) {
      m.step = 'steal';
      const g = game.cars.find(c => c.id === m.gauntletId);
      if (g) g.locked = false;
      if (g) game.setObjective('Steal the armored Gauntlet', 'Walk up to the black car and press [E] to take it.', { x: g.x, y: g.y, radius: 76, color: '#ffb347', follows: 'car', id: g.id });
      game.comms('ROSA', "Guards down. The Gauntlet is all yours — steal it!", '#ff79b0');
    } else {
      game.setObjective('Take out the guards', `Neutralized ${dead} / ${m.totalGoons}`, null);
    }
  } else if (m.step === 'steal') {
    const g = game.cars.find(c => c.id === m.gauntletId);
    if (!g) { m.step = 'deliver'; }
  } else if (m.step === 'deliver') {
    if (game.wanted < 2 && m.elapsed > 1.5) {
      // keep the pressure on until the drop is done
      game.wanted = 2; game.evasion = 0; game.heatHold = 2.0; game.spawnCopT = 0.2;
    }
    if (game.objectiveTarget && !game.objectiveTarget.id) {
      game.objectiveTarget = { x: LM.lockup.x, y: LM.lockup.y, radius: 86, color: '#5dff9f' };
    }
  }
  void dt;
}

function updateChapter4(game, dt) {
  const m = game.mission;
  const boss = game.boss;
  m.elapsed += dt;
  if (m.step === 'chase') {
    if (!m.cartelSpawned && m.elapsed > 6.5) {
      m.cartelSpawned = true;
      game.spawnCartel(1);
      game.comms('DEX', "Company! One of El Rey's Escalades just joined the party.", '#3ff5ff');
    }
    if (boss && !boss.dead) {
      game.objectiveTarget = { x: boss.x, y: boss.y, radius: 62, color: '#ff5577' };
      const d = dist(game.playerPos().x, game.playerPos().y, boss.x, boss.y);
      game.setObjective("Take down Vasquez's Kuruma", d < 450 ? 'Keep the pressure on! Ram it or hold [F] to fire.' : 'Chase him down along Ocean Drive.', game.objectiveTarget);
      if (boss.health / boss.maxHealth > 0.35) game.updateBoss('VASQUEZ — ARMORED KURUMA', boss.health / boss.maxHealth);
      else game.updateBoss('VASQUEZ — ENGINE FAILING', boss.health / boss.maxHealth);
    } else if (boss && boss.dead) {
      m.step = 'key';
      game.hideBoss();
      const pk = game.spawnPickup('key', boss.x, boss.y, '#ffd45a', 'Grab the vault key');
      game.setObjective('Grab the vault key', 'Stop by the wreck and press [E] to grab it.', pk);
      game.comms('ROSA', "Vasquez is toast! The key — grab it before the cops show.", '#ff79b0');
    }
  }
  void dt;
}

function triggerBankDefend(game) {
  const m = game.mission;
  m.step = 'defend';
  m.defend = 0;
  m.wave = 0;
  m.waveTimes = [0, 0, 3.4, 6.0, 8.2, 10.6, 12.8, 15.2];
  m.totalGoons = m.waveTimes.length;
  m.nextSpawn = 0;
  m.pausedWarned = false;
  game.sfx('alarm');
  game.toast('ALARM TRIPPED', '#ffb347');
  game.updateProgress('DRILLING THE VAULT', 0);
  game.setObjective('Defend Dex while he cracks the vault', 'Stay close to the bank. Leaving pauses the drill.', { x: LM.bank.x, y: LM.bank.y, radius: 170, color: '#3ff5ff' });
  game.comms('DEX', "Drill's running! They know we're here. Keep them off me for eighteen seconds!", '#3ff5ff');
  game.camera.shake = Math.max(game.camera.shake, 6);
}

function updateChapter5(game, dt) {
  const m = game.mission;
  const p = game.playerPos();
  if (m.step === 'toBank') {
    if (dist(p.x, p.y, LM.bank.x, LM.bank.y) < 150) triggerBankDefend(game);
  } else if (m.step === 'defend') {
    const pts = bankGoonPoints();
    while (m.nextSpawn < m.waveTimes.length && m.defend >= m.waveTimes[m.nextSpawn]) {
      const pt = pts[m.nextSpawn % pts.length];
      // nudge spawn if inside wall/water
      let sx = pt.x, sy = pt.y, tries = 0;
      while ((collidesSolids(sx, sy, 18, game.world.solids) || pointInWater(sx, sy)) && tries++ < 8) { sx += 24; sy -= 12; }
      const g = game.spawnGoon(sx, sy, { seed: 8.2 + m.nextSpawn * 1.31, role: 'bank', hp: 48 });
      game.ringParticles(g.x, g.y, '#ff5577', 26);
      m.nextSpawn++;
    }
    const dBank = dist(p.x, p.y, LM.bank.x, LM.bank.y);
    if (dBank < 250) {
      m.defend = Math.min(18, m.defend + dt);
      m.pausedWarned = false;
    } else if (!m.pausedWarned) {
      m.pausedWarned = true;
      game.toast('GET BACK TO THE BANK!', '#ff5f7a');
    }
    game.updateProgress('DRILLING THE VAULT', m.defend / 18);
    const left = game.goons.filter(g => g.alive).length;
    const sub = dBank < 250
      ? `${Math.max(0, 18 - m.defend).toFixed(1)}s remaining • ${left} hostile${left === 1 ? '' : 's'} active`
      : 'Return to the bank! The drill is paused.';
    game.setObjective('Defend Dex while he cracks the vault', sub, game.objectiveTarget);
    if (m.defend >= 18 && dBank < 250) {
      m.step = 'cash';
      game.hideProgress();
      // Clear the remaining triggermen so the getaway starts cleanly.
      for (const g of game.goons) if (g.alive) game.killGoon(g, true);
      game.bullets = game.bullets.filter(b => b.from !== 'enemy');
      const pk = game.spawnPickup('cash', 2540, 1378, '#ffd45a', 'Grab the cash');
      game.setObjective('Grab the cash', 'Press [E] to grab El Rey\'s duffel bag.', pk);
      game.sfx('cash');
      game.toast('VAULT CRACKED!', '#7dffb2');
      game.comms('DEX', "Vault's open! Grab the cash. I'll meet you at the plane!", '#3ff5ff');
    }
  }
}

function updateChapter6(game, dt) {
  const m = game.mission;
  if (m.step !== 'escape') return;
  m.final -= dt;
  game.finalDeadline = Math.max(0, m.final);
  const secs = Math.max(0, Math.ceil(m.final));
  if (m.final <= 0) {
    game.failGame('THE PLANE LEFT', 'You missed the last flight out of Vice City.');
    return;
  }
  if (game.wanted < 2) {
    game.wanted = 2; game.evasion = 0; game.heatHold = 2.5; game.spawnCopT = 0.2;
  }
  const d = dist(game.playerPos().x, game.playerPos().y, LM.seaplane.x, LM.seaplane.y);
  game.setObjective('Reach the seaplane at the marina', d < 700 ? `Board in ${secs}s — stop in the ring and press [E]!` : `Plane leaves in ${secs}s. Lose the heat or outrun it.`, game.objectiveTarget);
}

export function updateMission(game, dt) {
  if (!game.mission || game.phase !== 'play') return;
  game.mission.elapsed += dt;
  switch (game.chapter) {
    case 0: updateChapter1(game, dt); break;
    case 1: updateChapter2(game, dt); break;
    case 2: updateChapter3(game, dt); break;
    case 3: updateChapter4(game, dt); break;
    case 4: updateChapter5(game, dt); break;
    case 5: updateChapter6(game, dt); break;
    default: break;
  }
}

export { CHAPTERS };
