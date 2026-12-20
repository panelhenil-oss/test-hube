// Weapon table. Every model is exported the same way: metres, barrel pointing to -Z, top to +Y,
// pistol grip at the origin. `vm` places it in front of the camera (x right, y up, z forward is -).
// dmg: body damage at close range · rps: shots per second · head/limb: multipliers
// near: target size (shoulder width / long side of the frame) at which damage is still full,
// minF: the least damage factor far away · spread: extra hit radius (fraction of the frame)
export const WEAPONS = [
  {
    id: 'deagle', name: 'Desert Eagle', type: 'Pištolj', file: 'models/deagle.glb',
    dmg: 34, rps: 3, auto: false, mag: 7, reload: 1.7, head: 2.0, near: 0.07, minF: 0.6, spread: 0.004,
    zoom: 1.35, sound: 'magnum', recoil: 1.25,
    vm: { pos: [0.13, -0.13, -0.34], rot: [0, 0.06, 0], ads: [0, -0.07, -0.3] },
    credit: { title: 'Desert Eagle', author: 'ELIZION', url: 'https://sketchfab.com/3d-models/desert-eagle-cabde59f5cf24effaf80536e35d04e95' }
  },
  {
    id: 'badger', name: 'Honey Badger', type: 'Automat', file: 'models/badger.glb',
    dmg: 12, rps: 11, auto: true, mag: 30, reload: 2.1, head: 1.5, near: 0.06, minF: 0.55, spread: 0.008,
    zoom: 1.4, sound: 'smg', recoil: 0.45,
    vm: { pos: [0.12, -0.14, -0.2], rot: [0, 0.05, 0], ads: [0, -0.085, -0.16] },
    credit: { title: 'Honey Badger', author: 'bagusmars', url: 'https://sketchfab.com/3d-models/honey-badger-0328770df6fb4496ace40192b9d3793f' }
  },
  {
    id: 'akm', name: 'AKM', type: 'Jurišna puška', file: 'models/akm.glb',
    dmg: 20, rps: 9, auto: true, mag: 30, reload: 2.5, head: 1.6, near: 0.05, minF: 0.75, spread: 0.004,
    zoom: 1.5, sound: 'rifle', recoil: 0.7,
    vm: { pos: [0.12, -0.15, -0.2], rot: [0, 0.05, 0], ads: [0, -0.09, -0.15] },
    credit: { title: 'AKM | Free Lowpoly', author: 'Vlasov Daniil', url: 'https://sketchfab.com/3d-models/akm-free-lowpoly-409c8845a8034f92b860fdff752dc2dc' }
  },
  {
    id: 'ar15', name: 'AR-15', type: 'Puška', file: 'models/ar15.glb',
    dmg: 30, rps: 5, auto: false, mag: 20, reload: 2.3, head: 1.7, near: 0.045, minF: 0.85, spread: 0.003,
    zoom: 1.8, sound: 'rifle', recoil: 0.8,
    vm: { pos: [0.13, -0.16, -0.26], rot: [0, 0.05, 0], ads: [0, -0.09, -0.15] },
    credit: { title: 'AR-15 style rifle', author: 'Mateusz Woliński', url: 'https://sketchfab.com/3d-models/ar-15-style-rifle-50d33435445e439c95e3b36e9d4bd798' }
  },
  {
    id: 'r870', name: 'Remington 870', type: 'Sačmarica', file: 'models/r870.glb',
    dmg: 70, rps: 1.1, auto: false, mag: 6, reload: 0.55, shells: true, head: 1.25, near: 0.12, minF: 0.2, spread: 0.07,
    zoom: 1.2, sound: 'shotgun', recoil: 1.6, pump: true,
    vm: { pos: [0.13, -0.15, -0.22], rot: [0, 0.05, 0], ads: [0, -0.09, -0.18] },
    credit: { title: 'Remington 870 Shotgun', author: 'Milin Andrei', url: 'https://sketchfab.com/3d-models/remington-870-shotgun-6db0ad4764d14eee8f063eea3600071b' }
  },
  {
    id: 'sniper', name: 'Snajper', type: 'Snajperska puška', file: 'models/sniper.glb',
    dmg: 90, rps: 0.75, auto: false, mag: 5, reload: 3.0, head: 2.0, near: 0, minF: 1, spread: 0,
    zoom: 3.5, scope: true, bolt: true, sound: 'sniper', recoil: 1.5,
    vm: { pos: [0.13, -0.17, -0.3], rot: [0, 0.05, 0], ads: [0, -0.06, -0.12] },
    credit: { title: 'Modern Sniper Rifle | Free Lowpoly', author: 'Vlasov Daniil', url: 'https://sketchfab.com/3d-models/modern-sniper-rifle-free-lowpoly-45c99509f1ee4c2a8c9c3336d3e2ff5a' }
  }
];
export const WPN = Object.fromEntries(WEAPONS.map(w => [w.id, w]));

// Damage factor from how big the target looks (shoulder width / long side of the frame).
export function falloff(w, size) {
  if (!w.near || !size) return 1;
  if (size >= w.near) return 1;
  const t = size / w.near;            // 1 at `near`, 0 when the target is tiny
  return Math.max(w.minF, w.minF + (1 - w.minF) * t * t);
}

export function damage(w, zone, size) {
  const z = zone === 'head' ? w.head : zone === 'limb' ? 0.75 : 1;
  return Math.max(1, Math.round(w.dmg * z * falloff(w, size)));
}

// For the stat bars on the weapon screen.
export function stats(w) {
  const dps = w.dmg * w.rps;
  return [
    ['Šteta', w.dmg / 90, String(w.dmg)],
    ['Brzina', w.rps / 11, w.rps + '/s'],
    ['DPS', dps / 230, String(Math.round(dps))],
    ['Domet', w.near ? 1 - w.near / 0.13 + 0.15 : 1, w.near ? (w.near >= 0.1 ? 'kratak' : w.near >= 0.06 ? 'srednji' : 'dug') : 'vrlo dug'],
    ['Okvir', w.mag / 30, String(w.mag)]
  ];
}
