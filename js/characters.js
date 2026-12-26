// The two playable leads of Vice Run: Lucia and Jason.
// Each has an original stylised 3D look and a gameplay passive.

export const CHARACTER_IDS = ['lucia', 'jason'];

export const CHARACTERS = {
  lucia: {
    id: 'lucia',
    name: 'LUCIA',
    role: 'THE WHEELWOMAN',
    tag: 'Streetsmart, sharp, never lifts off the gas.',
    perk: '+10% top speed · sharper grip · +15% on-foot pace',
    shortPerk: 'WHEELWOMAN',
    color: '#ff4fb0',
    accent: '#ffd23f',
    // 3D look
    skin: '#b97a52',
    hair: '#1b1018',
    hairStyle: 'bob',
    top: '#ff3d8e',
    topAccent: '#ffe3f0',
    sleeve: '#ff3d8e',
    pants: '#232a4d',
    shoes: '#f6efe9',
    accentColor: '#ffd23f',
    build: 'slim',
    // passives
    stats: { topSpeed: 1.10, grip: 1.14, footSpeed: 1.15, fireRate: 1.0, damage: 1.0, carArmor: 1.0 },
  },
  jason: {
    id: 'jason',
    name: 'JASON',
    role: 'THE TRIGGER',
    tag: 'Steady hands, heavy foot, loyal to the end.',
    perk: '+25% damage · faster fire rate · tougher rides',
    shortPerk: 'THE TRIGGER',
    color: '#ffb347',
    accent: '#3ff5ff',
    // 3D look
    skin: '#d79a6b',
    hair: '#3b2416',
    hairStyle: 'short',
    top: '#efe7da',
    topAccent: '#ff8a3d',
    sleeve: '#ff8a3d',
    pants: '#2c3b52',
    shoes: '#2a1f1c',
    accentColor: '#3ff5ff',
    build: 'medium',
    // passives
    stats: { topSpeed: 1.0, grip: 1.0, footSpeed: 1.0, fireRate: 1.28, damage: 1.25, carArmor: 0.8 },
  },
};

export const BASE_STATS = { topSpeed: 1, grip: 1, footSpeed: 1, fireRate: 1, damage: 1, carArmor: 1 };

export function characterDef(id) {
  return CHARACTERS[id] || CHARACTERS.lucia;
}

export function characterStats(id) {
  return (CHARACTERS[id] || CHARACTERS.lucia).stats;
}

export function nextCharacterId(id) {
  return id === 'lucia' ? 'jason' : 'lucia';
}
