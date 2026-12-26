// Shared game data + entity factories.
import { LANDMARKS, ROAD_XS, ROAD_YS, LANE } from './world.js';

export const START_TIME = 600; // 10:00 heist countdown
export const FINAL_SECONDS = 95;

export const CHAPTERS = [
  {
    num: '01', name: 'WAKE-UP CALL', place: 'Marina', reward: 10000,
    tag: 'A simple pickup. What could go wrong?',
    comms: [
      { speaker: 'ROSA', color: '#ff79b0', text: "Lucia, Jason — it's Rosa. My contact Mika has a briefcase for you at the marina. Take the Stinger and don't be late." },
      { speaker: 'DEX', color: '#3ff5ff', text: "And drive like you mean it. Tap [Q] to swap drivers whenever you need a different set of skills." },
    ],
  },
  {
    num: '02', name: 'NEON DROP', place: 'Neon Room', reward: 35000,
    tag: 'Lose the heat. Make the drop.',
    comms: [
      { speaker: 'ROSA', color: '#ff79b0', text: "The briefcase has a tracker! Every cop in Vice is on you two. Lose them, then bring it to the Neon Room on 9th." },
      { speaker: 'JASON', color: '#ffb347', text: "Let Lucia handle the wheel. I'll keep the cruisers off our bumper." },
    ],
  },
  {
    num: '03', name: 'RIDE OR DIE', place: 'Little Havana → Downtown', reward: 90000,
    tag: 'Steal the Gauntlet. Deliver it to Dex.',
    comms: [
      { speaker: 'ROSA', color: '#ff79b0', text: "El Rey's stash is in Little Havana. I want his armored Gauntlet — the black one with the orange stripes." },
      { speaker: 'DEX', color: '#3ff5ff', text: "That car's a tank. Bring it to my lock-up in Downtown in one piece." },
    ],
  },
  {
    num: '04', name: 'PIER PRESSURE', place: 'Ocean Drive', reward: 125000,
    tag: "Run Vasquez's Kuruma off the road.",
    comms: [
      { speaker: 'ROSA', color: '#ff79b0', text: "Vasquez — El Rey's right hand — just tore out in a black Kuruma. He's got the vault key on him." },
      { speaker: 'LUCIA', color: '#ff4fb0', text: "We'll run him down. Jason, keep that trigger steady — I'll put us right behind him." },
    ],
  },
  {
    num: '05', name: 'THE BIG SCORE', place: 'Vice First Bank', reward: 900000,
    tag: 'Crack the vault. Hold the line.',
    comms: [
      { speaker: 'ROSA', color: '#ff79b0', text: "This is the one, you two. El Rey's cash is in the vault under Vice First Bank in Downtown." },
      { speaker: 'DEX', color: '#3ff5ff', text: "Meet me out front. I'll bring the drill — you bring the firepower." },
    ],
  },
  {
    num: '06', name: 'LAST DEPARTURE', place: 'Marina', reward: 1250000,
    tag: 'Five stars. One seaplane. Go.',
    comms: [
      { speaker: 'ROSA', color: '#ff79b0', text: "Five-O everywhere! The seaplane is fueled and waiting at the marina pier." },
      { speaker: 'DEX', color: '#3ff5ff', text: "Ninety-five seconds, Lucia! Jason! Don't make me swim." },
    ],
  },
];

export const WANTED_TEXT = ['', 'WANTED', 'WANTED', 'WANTED', 'WANTED', 'WANTED'];

let nextId = 1;
export function resetIds() { nextId = 1; }
export function uid() { return nextId++; }

const TRAFFIC_COLORS = [
  '#f2c14e', '#42b8d8', '#e8564a', '#7bd389', '#d9d8e2', '#7e6bd6', '#f08a4b', '#4c6ca8', '#c85a9a',
  '#e8e1d0', '#59a99a', '#b03a48', '#e3a85c', '#6d7c95',
];
const carColor = (i) => TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];

const SPEC = {
  player: { len: 104, wid: 48 },
  traffic: { len: 92, wid: 46 },
  van: { len: 108, wid: 52 },
  cop: { len: 98, wid: 48 },
  gauntlet: { len: 112, wid: 56 },
  rival: { len: 108, wid: 50 },
  cartel: { len: 102, wid: 52 },
};

export function carSpec(kind) { return SPEC[kind] || SPEC.traffic; }

export function createCar(opts) {
  const kind = opts.kind || 'traffic';
  const spec = carSpec(kind);
  const maxHealth = opts.maxHealth ?? (kind === 'gauntlet' ? 190 : kind === 'rival' ? 175 : kind === 'player' ? 130 : 80);
  return {
    id: uid(), kind, role: opts.role || 'traffic', name: opts.name || 'Vapid Sedan',
    x: opts.x, y: opts.y, angle: opts.angle || 0, vx: 0, vy: 0, speed: opts.speed || 0,
    len: spec.len, wid: spec.wid, color: opts.color || carColor(Math.floor(Math.random() * 20)),
    accent: opts.accent || '#fff3ea', health: opts.health ?? maxHealth, maxHealth,
    dead: false, deadT: 0, hitFlash: 0, seed: opts.seed ?? Math.random() * 10,
    underglow: opts.underglow ?? false, taxi: !!opts.taxi, id2: opts.id2 || '',
    waypoints: null, wp: 0, baseSpeed: opts.baseSpeed || 130, panic: 0, stunned: 0, spin: 0,
    think: 0, path: null, pathIdx: 0, fireCd: 1 + Math.random() * 1.5, retiring: false, retireT: 0,
    blockedT: 0, spawnT: 0, lastCrashT: -99, route: null, routeIdx: 0, isBoss: !!opts.isBoss,
    locked: !!opts.locked, supportsFire: opts.supportsFire || 0,
  };
}

export function createPlayerCarStinger() {
  const c = createCar({
    kind: 'player', role: 'player', name: 'Stinger GT', x: LANDMARKS.start.x, y: LANDMARKS.start.y, angle: LANDMARKS.start.angle,
    color: '#ff3d8e', accent: '#fff4ee', maxHealth: 130, health: 130, underglow: true,
  });
  c.vx = 0; c.vy = 0; c.speed = 0;
  return c;
}

export function serializeCar(c) {
  if (!c) return null;
  return {
    kind: c.kind, name: c.name, color: c.color, accent: c.accent, x: c.x, y: c.y, angle: c.angle,
    health: c.health, maxHealth: c.maxHealth, len: c.len, wid: c.wid, underglow: c.underglow, id2: c.id2,
    taxi: c.taxi, seed: c.seed,
  };
}

export function deserializeCar(s) {
  if (!s) return null;
  const c = createCar({ ...s, role: 'player' });
  c.vx = 0; c.vy = 0; c.speed = 0; c.dead = false;
  return c;
}

// Traffic route loops around a rectangle of road intersections, staying in the right-hand lane.
export function makeLoopRoute(ri, rj, spanI, spanJ, rng) {
  const xs = ROAD_XS, ys = ROAD_YS;
  const a = Math.max(0, Math.min(xs.length - 1 - spanI, ri));
  const c = Math.min(xs.length - 1, a + Math.max(1, spanI));
  const b = Math.max(0, Math.min(ys.length - 1 - spanJ, rj));
  const d = Math.min(ys.length - 1, b + Math.max(1, spanJ));
  const xa = xs[a], xc = xs[c], yb = ys[b], yd = ys[d];
  const p1 = { x: xc - LANE, y: yb + LANE };
  const p2 = { x: xc - LANE, y: yd - LANE };
  const p3 = { x: xa + LANE, y: yd - LANE };
  const p4 = { x: xa + LANE, y: yb + LANE };
  // legs: 0 east p4->p1, 1 south p1->p2, 2 west p2->p3, 3 north p3->p4
  const legs = [[p4, p1], [p1, p2], [p2, p3], [p3, p4]];
  const leg = Math.floor(rng() * 4) % 4;
  const t = 0.12 + rng() * 0.72;
  const [la, lb] = legs[leg];
  const start = { x: la.x + (lb.x - la.x) * t, y: la.y + (lb.y - la.y) * t };
  const corners = [p1, p2, p3, p4];
  const order = [];
  for (let k = 0; k < 4; k++) order.push(corners[(leg + k) % 4]);
  return [start, ...order];
}

export function makeStashGoonPoints() {
  return [{ x: 1356, y: 3260 }, { x: 1436, y: 3328 }, { x: 1352, y: 3608 }, { x: 1432, y: 3536 }];
}

export function bankGoonPoints() {
  return [
    { x: 2340, y: 1360 }, { x: 2735, y: 1352 }, { x: 2218, y: 1248 }, { x: 2860, y: 1272 },
    { x: 2528, y: 1432 }, { x: 2782, y: 1410 }, { x: 2400, y: 1436 }, { x: 2620, y: 1364 },
  ];
}

export function marinaGoonPoints() {
  return [{ x: 5285, y: 320 }, { x: 5038, y: 430 }, { x: 5352, y: 398 }];
}

export { LANDMARKS };
