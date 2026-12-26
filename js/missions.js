// Five story jobs, each built from small update-driven stages.
import { PLACES } from './city.js';

const beachSquad = [
  { x: 4950, y: 2815 }, { x: 5032, y: 2832 }, { x: 4932, y: 2896 },
  { x: 5052, y: 2920 }, { x: 4992, y: 2968 },
];
const clubSquad = [
  { x: 1552, y: 1694 }, { x: 1862, y: 1690 }, { x: 1972, y: 1652 },
  { x: 2042, y: 1620 }, { x: 2124, y: 1236 }, { x: 1396, y: 1696 },
];

export const MISSIONS = [
  {
    id: 'sunset-run', num: 1, title: 'Sunset Run', tag: 'STARTER', reward: 500,
    desc: 'Lola needs a courier van moved from Vice Beach to the docks. The keys are in it. What could go wrong?',
    intro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "Fresh off the plane and already on my payroll. The courier van is parked down the beach. Boost it and bring it to the docks — and try not to wreck it." },
    outro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "Clean delivery. Five hundred just hit your account. Keep your phone close — this city runs on favours." },
    stages: [
      {
        text: 'Steal the courier van on Vice Beach',
        enter(g) { g.ensureMissionCar('van'); },
        update(g, m) {
          const van = g.missionCars.van;
          if (!van || van.wreck) { g.failMission('The courier van was destroyed.'); return; }
          m.wp = { x: van.x, y: van.y, r: 62, color: '#ffd166' };
          if (g.player.car === van) g.advanceMission();
        },
      },
      {
        text: 'Deliver the van to the Vice Docks',
        update(g, m) {
          const van = g.missionCars.van;
          if (!van || van.wreck) { g.failMission('The courier van was destroyed.'); return; }
          const d = PLACES.docks;
          m.wp = { x: d.x, y: d.y, r: d.r, color: '#ff4fa3' };
          if (g.player.car === van && Math.hypot(van.x - d.x, van.y - d.y) < d.r + 34) g.completeMission();
          else if (g.player.car !== van) g.missionNote = 'You need the courier van';
        },
      },
    ],
  },
  {
    id: 'beach-cleanup', num: 2, title: 'Beach Cleanup', tag: 'COMBAT', reward: 900,
    desc: 'A cartel crew is muscling in on Lola’s beach turf. Take the SMG and clear South Beach.',
    intro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "Cartel boys are stinking up South Beach. Five of them. Take the SMG — aim with the mouse, R to reload, and leave the sand cleaner than you found it." },
    outro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "South Beach is breathing again. Here's your cut — and a little extra ammo for your trouble." },
    stages: [
      {
        text: 'Eliminate the cartel crew on South Beach',
        enter(g) {
          g.giveAmmo(1, 90);
          g.spawnEnemies(beachSquad);
        },
        update(g, m) {
          const p = PLACES.beachFight;
          m.wp = { x: p.x, y: p.y, r: 120, color: '#ff5b6e' };
          m.progress = 1 - g.enemies.length / 5;
          if (g.enemies.length === 0) g.completeMission();
        },
      },
    ],
  },
  {
    id: 'repo-men', num: 3, title: 'Repo Men', tag: 'DRIVING', reward: 1800,
    desc: 'The Vice GT is sitting pretty on the Neon Strip. Lift it, lose the heat, and drop it at the docks.',
    intro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "There's a gold Vice GT in the Neon Strip parking lot. Client wants it at the docks, and the owner has friends at VCPD. Once you're in it, expect sirens." },
    outro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "One very expensive car, delivered. The heat's been wiped. You're a natural at this." },
    stages: [
      {
        text: 'Steal the gold Vice GT from the Neon Strip',
        enter(g) { g.ensureMissionCar('repo'); },
        update(g, m) {
          const car = g.missionCars.repo;
          if (!car || car.wreck) { g.failMission('The Vice GT was destroyed.'); return; }
          m.wp = { x: car.x, y: car.y, r: 62, color: '#5ff5e3' };
          if (g.player.car === car) g.advanceMission();
        },
      },
      {
        text: 'Deliver the Vice GT to the Vice Docks — lose the cops',
        enter(g) { g.addWanted(2, 'GRAND THEFT AUTO: VICE GT'); },
        update(g, m) {
          const car = g.missionCars.repo;
          if (!car || car.wreck) { g.failMission('The Vice GT was destroyed.'); return; }
          const d = PLACES.docks;
          m.wp = { x: d.x, y: d.y, r: d.r, color: '#5ff5e3' };
          if (g.player.car === car && Math.hypot(car.x - d.x, car.y - d.y) < d.r + 36) {
            g.clearHeat(true);
            g.completeMission();
          } else if (g.player.car !== car) g.missionNote = 'Get back in the Vice GT';
        },
      },
    ],
  },
  {
    id: 'payback', num: 4, title: 'Payback', tag: 'COMBAT', reward: 2400,
    desc: 'The Neon Club got hit by cartel enforcers. Return the favour — six of them are loitering outside.',
    intro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "They wrecked my club. Six enforcers are loitering around the Neon Strip. I left you a shotgun in your kit — get close, make it count." },
    outro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "Now that's what I call customer service. The Neon Club is back in business — and you just made partner." },
    stages: [
      {
        text: 'Take out the six enforcers on the Neon Strip',
        enter(g) {
          g.giveAmmo(2, 28);
          g.spawnEnemies(clubSquad);
        },
        update(g, m) {
          const p = PLACES.club;
          m.wp = { x: p.x, y: p.y, r: 80, color: '#ff5b6e' };
          m.progress = 1 - g.enemies.length / 6;
          if (g.enemies.length === 0) g.completeMission();
        },
      },
    ],
  },
  {
    id: 'the-big-score', num: 5, title: 'The Big Score', tag: 'FINALE', reward: 7500,
    desc: 'Leonida National’s vault is fat with cartel money. Hit the bank, hold the lobby, and run for the marina.',
    intro: { speaker: 'LOLA CRUZ', color: '#ff4fa3', text: "This is the one. Leonida National, Downtown. Get to the bank, press E at the doors, and hold the lobby while I crack the vault. Then run for the docks." },
    outro: { speaker: 'LOLA CRUZ', color: '#4fffe1', text: "Vice City is ours. Seven and a half large, a clean getaway, and a partner who actually delivers. Go enjoy your city." },
    onInteract(g, m) {
      if (m.stage !== 0) return false;
      const b = PLACES.bank;
      if (Math.hypot(g.player.x - b.x, g.player.y - b.y) < b.r + 18) { m.wantHeist = true; return true; }
      return false;
    },
    stages: [
      {
        text: 'Reach Leonida National in Downtown',
        update(g, m) {
          const b = PLACES.bank;
          m.wp = { x: b.x, y: b.y, r: b.r, color: '#ffd166' };
          const d = Math.hypot(g.player.x - b.x, g.player.y - b.y);
          if (d < b.r + 14) g.missionPrompt = { key: 'E', text: 'Start the heist' };
          if (m.wantHeist) { m.wantHeist = false; g.advanceMission(); }
        },
      },
      {
        text: 'Hold the bank lobby while Lola cracks the vault',
        enter(g) {
          g.holdTime = 0;
          g.addWanted(3, 'BANK HEIST IN PROGRESS');
          // Give the crew a head start before units converge on the lobby.
          g.spawnGrace = 5.6; g.copSpawnCd = 0.2;
          g.audio.sfx('heist');
          g.ui.dialog('LOLA CRUZ', "Alarm's live! Hold the lobby while I crack the vault. Ten seconds — stay close!", '#ff4fa3', 4200);
        },
        update(g, m, dt) {
          const b = PLACES.bank;
          m.wp = { x: b.x, y: b.y, r: b.r, color: '#ffd166' };
          const d = Math.hypot(g.player.x - b.x, g.player.y - b.y);
          if (d < b.r + 95) g.holdTime += dt;
          m.progress = Math.min(1, g.holdTime / 10);
          if (g.holdTime >= 10) { g.advanceMission(); }
        },
      },
      {
        text: 'Escape with the cash — reach the getaway marker at the docks',
        enter(g) {
          g.addWanted(1, 'HEAT RISING');
          g.audio.sfx('cash');
          g.ui.toast('Vault cracked — grab the cash and run!', 'gold', '💰');
        },
        update(g, m) {
          const d = PLACES.docks;
          m.wp = { x: d.x, y: d.y, r: d.r + 22, color: '#6ef2a2' };
          if (Math.hypot(g.player.x - d.x, g.player.y - d.y) < d.r + 22) {
            g.clearHeat(true);
            g.completeMission();
          }
        },
      },
    ],
  },
];
