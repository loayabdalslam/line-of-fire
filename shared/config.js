// Shared constants: used by both the server and the browser.
export const TICK = 30;            // server simulation rate
export const INPUT_DT = 1 / 60;    // fixed step of one player input
export const SNAP_EVERY = 2;       // one snapshot each N ticks
export const INTERP = 0.13;        // seconds remote entities are rendered in the past
export const HALF = 1000;          // map half size (m)
export const GRAV = 9.81;
export const SEED = 77123;

export const B = {
  F: 1, B: 2, L: 4, R: 8, JUMP: 16, SPRINT: 32, CROUCH: 64, PRONE: 128,
  FIRE: 256, ADS: 512, RELOAD: 1024, USE: 2048, CARRY: 4096,
};

export const TEAMS = [
  { name: 'Falcon Forces', short: 'Falcon', color: '#5aa9e6' },
  { name: 'Scorpion Forces', short: 'Scorpion', color: '#e8663c' },
];

// kind: bullet | rocket | shell | lob (thrown / launched) | bag | repair
export const WEAPONS = {
  ar:     { id: 0, name: 'M4 Assault Rifle', kind: 'bullet', dmg: 27, head: 2, rpm: 750, speed: 850, mag: 30, res: 210, reload: 2.2, auto: true, spread: 0.022, ads: 0.0016, kick: 0.0085, zoom: 1.6, snd: 'rifle' },
  smg:    { id: 1, name: 'MP5 Submachine Gun', kind: 'bullet', dmg: 22, head: 1.9, rpm: 850, speed: 480, mag: 30, res: 240, reload: 1.9, auto: true, spread: 0.018, ads: 0.003, kick: 0.006, zoom: 1.35, snd: 'smg' },
  lmg:    { id: 2, name: 'M249 Machine Gun', kind: 'bullet', dmg: 25, head: 1.8, rpm: 720, speed: 880, mag: 100, res: 400, reload: 4.6, auto: true, spread: 0.032, ads: 0.0032, kick: 0.0075, zoom: 1.6, snd: 'lmg' },
  sniper: { id: 3, name: 'M24 Sniper Rifle', kind: 'bullet', dmg: 92, head: 3, rpm: 46, speed: 830, mag: 5, res: 45, reload: 3.2, auto: false, spread: 0.06, ads: 0.0001, kick: 0.035, zoom: 6, scope: [4, 8, 12], snd: 'sniper' },
  pistol: { id: 4, name: 'M9 Pistol', kind: 'bullet', dmg: 25, head: 2, rpm: 380, speed: 380, mag: 15, res: 75, reload: 1.5, auto: false, spread: 0.016, ads: 0.004, kick: 0.012, zoom: 1.2, snd: 'pistol' },
  rpg:    { id: 5, name: 'RPG-7 Launcher', kind: 'rocket', dmg: 130, veh: 330, bld: 420, radius: 5, rpm: 40, speed: 120, grav: 0.25, mag: 1, res: 5, reload: 3.4, auto: false, spread: 0.02, ads: 0.002, kick: 0.03, zoom: 1.8, snd: 'rocket' },
  gl:     { id: 6, name: 'M79 Grenade Launcher', kind: 'lob', dmg: 105, veh: 90, bld: 190, radius: 4.5, rpm: 60, speed: 74, grav: 1, contact: true, mag: 1, res: 6, reload: 2.6, auto: false, spread: 0.012, ads: 0.003, kick: 0.02, zoom: 1.3, snd: 'gl' },
  nade:   { id: 7, name: 'Grenade', kind: 'lob', dmg: 125, veh: 70, bld: 140, radius: 6.5, rpm: 50, speed: 19, grav: 1, fuse: 3.2, mag: 1, res: 3, reload: 0.9, auto: false, spread: 0, ads: 0, kick: 0, zoom: 1, snd: 'throw' },
  medbag: { id: 8, name: 'Medkit', kind: 'bag', bag: 0, rpm: 30, mag: 1, res: 3, reload: 3, auto: false, spread: 0, ads: 0, kick: 0, zoom: 1, snd: 'throw' },
  ammobag:{ id: 9, name: 'Ammo Box', kind: 'bag', bag: 1, rpm: 30, mag: 1, res: 3, reload: 3, auto: false, spread: 0, ads: 0, kick: 0, zoom: 1, snd: 'throw' },
  repair: { id: 10, name: 'Repair Kit', kind: 'repair', rpm: 600, mag: 1, res: 0, reload: 1, auto: true, spread: 0, ads: 0, kick: 0, zoom: 1, snd: 'repair' },
  cannon: { id: 11, name: '120 mm Cannon', kind: 'shell', dmg: 170, veh: 380, bld: 620, radius: 6.5, rpm: 17, speed: 330, grav: 1, auto: false, spread: 0.001, ads: 0.001, kick: 0, zoom: 3, snd: 'cannon' },
  hmg:    { id: 12, name: '.50 Heavy MG', kind: 'bullet', dmg: 38, veh: 7, head: 1.8, rpm: 520, speed: 880, auto: true, spread: 0.006, ads: 0.004, kick: 0, zoom: 1.8, snd: 'hmg' },
  crash:  { id: 13, name: 'Run over' },
  bleed:  { id: 14, name: 'Bled out' },
  fall:   { id: 15, name: 'Fall' },
  ruin:   { id: 16, name: 'Building collapse' },
  // bought in the armoury with field credit; `for` lists the classes that can carry it as a primary
  ak:     { id: 17, name: 'AK-47 Rifle', kind: 'bullet', dmg: 34, head: 2, rpm: 600, speed: 715, mag: 30, res: 180, reload: 2.5, auto: true, spread: 0.027, ads: 0.0024, kick: 0.0118, zoom: 1.5, snd: 'ak', price: 1500, for: ['assault', 'support'], info: 'More damage, stronger recoil' },
  g36:    { id: 18, name: 'G36C Carbine', kind: 'bullet', dmg: 26, head: 2, rpm: 750, speed: 720, mag: 30, res: 210, reload: 2.1, auto: true, spread: 0.017, ads: 0.0022, kick: 0.0075, zoom: 1.5, snd: 'rifle', price: 1800, for: ['assault', 'medic', 'engineer'], info: 'Light and balanced at close range' },
  hk:     { id: 19, name: 'HK416 Rifle', kind: 'bullet', dmg: 28, head: 2, rpm: 850, speed: 880, mag: 30, res: 210, reload: 2.1, auto: true, spread: 0.02, ads: 0.0013, kick: 0.008, zoom: 1.8, snd: 'rifle', price: 3000, for: ['assault'], info: 'The most accurate, fastest-firing assault rifle' },
  shotgun:{ id: 20, name: 'Remington 870 Shotgun', kind: 'bullet', dmg: 15, head: 1.5, pellets: 8, rpm: 68, speed: 400, mag: 7, res: 42, reload: 3.6, auto: false, spread: 0.045, ads: 0.032, kick: 0.035, zoom: 1.2, snd: 'shotgun', price: 1200, for: ['assault', 'medic', 'engineer'], info: 'Eight pellets, deadly indoors' },
  vss:    { id: 21, name: 'VSS Silenced Sniper', kind: 'bullet', dmg: 44, head: 2.4, rpm: 420, speed: 300, mag: 20, res: 100, reload: 2.6, auto: true, spread: 0.045, ads: 0.0009, kick: 0.012, zoom: 4, scope: [4, 6], snd: 'silenced', price: 2500, for: ['recon'], info: 'Nearly silent, more bullet drop' },
  barrett:{ id: 22, name: 'Barrett .50 Sniper', kind: 'bullet', dmg: 135, veh: 26, head: 3, rpm: 62, speed: 850, mag: 10, res: 30, reload: 4.2, auto: false, spread: 0.09, ads: 0.0002, kick: 0.06, zoom: 6, scope: [4, 8, 12], snd: 'sniper', price: 5000, for: ['recon'], info: 'Pierces light vehicles' },
};
Object.assign(WEAPONS, { // carried by helicopters; `burst` rounds, then `reload` seconds
  hydra:  { id: 23, name: 'S-8 Rockets', kind: 'rocket', dmg: 100, veh: 170, bld: 210, radius: 4.5, rpm: 300, speed: 190, grav: 0.15, spread: 0.008, ads: 0.006, zoom: 2, burst: 14, reload: 9, snd: 'rocket' },
  yak:    { id: 24, name: 'Yak-B Nose Cannon', kind: 'bullet', heavy: true, dmg: 42, veh: 13, head: 1.6, rpm: 900, speed: 860, auto: true, spread: 0.006, ads: 0.004, zoom: 2.4, snd: 'hmg' },
  mini:   { id: 25, name: 'M134 Minigun', kind: 'bullet', heavy: true, dmg: 24, veh: 6, head: 1.6, rpm: 1200, speed: 850, auto: true, spread: 0.01, ads: 0.007, zoom: 1.8, snd: 'lmg' },
  wreck:  { id: 26, name: 'Helicopter crash', dmg: 150, veh: 170, bld: 380, radius: 9 },
});
WEAPONS.hmg.heavy = true;
for (const k in WEAPONS) WEAPONS[k].key = k;
export const WLIST = Object.values(WEAPONS).sort((a, b) => a.id - b.id);

export const CLASSES = {
  assault: { id: 0, name: 'Assault', desc: 'Assault rifle and grenade launcher to breach walls', load: ['ar', 'gl', 'nade', 'pistol'] },
  medic:   { id: 1, name: 'Medic', desc: 'Revives 3x faster and carries medkits', load: ['smg', 'medbag', 'nade', 'pistol'] },
  engineer:{ id: 2, name: 'Engineer', desc: 'RPG against armor, repairs vehicles', load: ['smg', 'rpg', 'repair', 'pistol'] },
  support: { id: 3, name: 'Support', desc: 'M249 machine gun and ammo boxes', load: ['lmg', 'ammobag', 'nade', 'pistol'] },
  recon:   { id: 4, name: 'Sniper', desc: '4x / 8x / 12x scope with real bullet drop', load: ['sniper', 'nade', 'ammobag', 'pistol'] },
};
export const CLIST = Object.keys(CLASSES);
export const SHOP = WLIST.filter(w => w.price);
export const START_CASH = 800;
// A class may carry its issued primary, or a bought weapon made for it.
export const canCarry = (cls, k, own = []) => k === CLASSES[cls].load[0] || !!WEAPONS[k]?.for?.includes(cls) && own.includes(k);

// Seats: p = local position (x right, y up, -z forward)
export const VEHICLES = {
  tank: {
    id: 0, name: 'Tank', hp: 1200, armor: 0, crush: 2, track: true, maxF: 12, maxR: 6, acc: 5, steer: 0.85, hl: 3.7, hw: 1.8, h: 2.5,
    turretRate: 0.75, pMin: -0.12, pMax: 0.35, muzzle: [0, 1.8, -5.5], turret: [0, 1.75, 0.2],
    seats: [{ p: [0, 1.0, 0.2], role: 'driver', w: 'cannon' }, { p: [0.55, 1.45, 0.55], role: 'gunner', w: 'hmg', exposed: true, gun: [0.55, 2.95, 0] }],
  },
  jeep: {
    id: 1, name: 'Humvee', hp: 420, armor: 0.12, crush: 1, maxF: 25, maxR: 9, acc: 9, steer: 1.5, hl: 2.4, hw: 1.1, h: 1.9,
    seats: [
      { p: [-0.55, 0.62, -0.15], role: 'driver' },
      { p: [0, 1.15, 0.45], role: 'gunner', w: 'hmg', exposed: true, gun: [0, 2.35, 0.1] },
      { p: [0.55, 0.62, -0.15], role: 'pass' }, { p: [0.5, 0.62, 1.0], role: 'pass' }],
  },
  truck: {
    id: 2, name: 'Troop Truck', hp: 520, armor: 0.15, crush: 1, maxF: 19, maxR: 7, acc: 6, steer: 1.15, hl: 3.9, hw: 1.3, h: 2.6,
    seats: [
      { p: [-0.5, 1.1, -1.1], role: 'driver' }, { p: [0.5, 1.1, -1.1], role: 'pass' },
      ...[0.6, 1.5, 2.4, 3.3].flatMap(z => [{ p: [-0.85, 1.2, z], role: 'pass', exposed: true, face: -1 }, { p: [0.85, 1.2, z], role: 'pass', exposed: true, face: 1 }])],
  },
  amb: {
    id: 3, name: 'Ambulance', hp: 460, armor: 0.12, crush: 1, maxF: 23, maxR: 8, acc: 8, steer: 1.35, hl: 3.0, hw: 1.2, h: 2.5, medical: true,
    seats: [
      { p: [-0.5, 0.8, -0.65], role: 'driver' }, { p: [0.5, 0.8, -0.65], role: 'pass' },
      { p: [-0.6, 0.8, 0.6], role: 'pass' }, { p: [0.6, 0.8, 0.6], role: 'pass' }, { p: [-0.6, 0.8, 2.0], role: 'pass' }, { p: [0.6, 0.8, 2.0], role: 'pass' }],
  },
};
// Helicopters. rotor = [x, y, z, radius] of the main disc; boxes = hit volumes in local space.
// Seats: arc = [centre, half width] of the gun's traverse from the nose, el = its elevation limits,
// fix = muzzles that point where the nose points, w2 = second weapon while nobody sits in seat 1.
Object.assign(VEHICLES, {
  hind: {
    id: 4, name: 'Attack Helicopter', fly: true, hp: 820, armor: 0.07, crush: 1, clear: 1, maxF: 49, maxR: 20, climb: 9, sink: 9, tilt: 0.42, turn: 1.25, drag: 1, hl: 5.6, hw: 1.5, h: 3.4,
    rotor: [0, 4.25, 0.8, 8.4], boxes: [[-1.1, 0.5, -6.1, 1.1, 3.4, 4], [-0.45, 1.6, 4, 0.45, 2.9, 11.5], [-3.6, 0.6, -1, 3.6, 1.7, 1.6]],
    seats: [
      { p: [0, 1.3, -3], role: 'driver', w: 'hydra', w2: 'yak', fix: [[-2.3, 0.8, -0.8], [2.3, 0.8, -0.8]], fix2: [[0, 0.8, -6]], eye: [0, 3.15, -4.3], hide: true },
      { p: [0, 0.9, -4.6], role: 'gunner', w: 'yak', gun: [0, 0.95, -4.95], arc: [0, 1.3], el: [-1.1, 0.3], eye: [0, 0.75, -6.5], hide: true },
      ...[-0.6, 0.6].flatMap(z => [{ p: [-0.45, 1, z], role: 'pass', hide: true }, { p: [0.45, 1, z], role: 'pass', hide: true }])],
  },
  uh60: {
    id: 5, name: 'Black Hawk', fly: true, hp: 720, armor: 0.09, crush: 1, clear: 1, maxF: 46, maxR: 20, climb: 10, sink: 9, tilt: 0.42, turn: 1.45, drag: 1.1, hl: 5, hw: 1.4, h: 3.2,
    rotor: [0, 3.75, 0.76, 8], boxes: [[-1.15, 0.5, -4.2, 1.15, 3.1, 4], [-0.45, 1.3, 4, 0.45, 2.6, 11]],
    seats: [
      { p: [-0.55, 0.98, -2.4], role: 'driver', w: 'mini', fix: [[-1.2, 1, -3.4], [1.2, 1, -3.4]], eye: [0, 2.25, -3.9] },
      { p: [-0.6, 0.86, 0.35], role: 'gunner', w: 'mini', exposed: true, gun: [-1.2, 2.05, 0.35], eye: [-1.42, 2.36, 0.35], arc: [Math.PI / 2, 1.25], el: [-1.1, 0.25] },
      { p: [0.6, 0.86, 0.35], role: 'gunner', w: 'mini', exposed: true, gun: [1.2, 2.05, 0.35], eye: [1.42, 2.36, 0.35], arc: [-Math.PI / 2, 1.25], el: [-1.1, 0.25] },
      { p: [0.55, 0.98, -2.4], role: 'pass' },
      ...[-0.7, 1.5].flatMap(z => [{ p: [-0.5, 0.98, z], role: 'pass' }, { p: [0.5, 0.98, z], role: 'pass' }])],
  },
});
export const VLIST = Object.keys(VEHICLES);
// Landing pads: [type, x, z, yaw, team]; team -1 is free for whoever gets there first.
export const PADS = [
  ['hind', -858, 168, -Math.PI / 2, 0], ['uh60', -878, 168, -Math.PI / 2, 0], ['hind', -838, 169, -Math.PI / 2, 0],
  ['hind', 858, -168, Math.PI / 2, 1], ['uh60', 878, -168, Math.PI / 2, 1], ['hind', 838, -169, Math.PI / 2, 1],
  ['uh60', -40, -508, 0, -1], ['uh60', -40, 508, Math.PI, -1],
];

export const FLAGS = [
  { id: 0, name: 'Factory', l: 'A', x: -430, z: -290, kind: 'factory' },
  { id: 1, name: 'Village', l: 'B', x: -330, z: 300, kind: 'village' },
  { id: 2, name: 'City Center', l: 'C', x: 0, z: 0, kind: 'city' },
  { id: 3, name: 'Market', l: 'D', x: 330, z: -300, kind: 'village' },
  { id: 4, name: 'Dry Port', l: 'E', x: 430, z: 290, kind: 'factory' },
  { id: 5, name: 'Military Airfield', l: 'F', x: 0, z: -560, kind: 'airfield' },
  { id: 6, name: 'Rail Station', l: 'G', x: 0, z: 560, kind: 'airfield' },
  { id: 7, name: 'Old Town', l: 'H', x: -620, z: -20, kind: 'village' },
  { id: 8, name: 'Olive Hill', l: 'I', x: 620, z: 20, kind: 'village' },
];
export const FLAG_R = 22;
export const AID_R = 13;
export const BASES = [
  { x: -860, z: 120, yaw: -Math.PI / 2, aid: [-847, 144] },
  { x: 860, z: -120, yaw: Math.PI / 2, aid: [847, -144] },
];
export const TICKETS = 500;
export const BLEED_TIME = 40;
export const EYE = [1.65, 1.12, 0.36];
export const HEIGHT = [1.82, 1.28, 0.55];

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
export const rng32 = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const dirOf = (yaw, pitch) => { const c = Math.cos(pitch); return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c]; };
export const RANKS = ['Private', 'Corporal', 'Sergeant', 'Lieutenant', 'Captain', 'Major', 'Lt. Colonel', 'Colonel', 'Brigadier', 'Major General', 'Lt. General', 'Field Marshal'];
export const rankOf = xp => Math.min(RANKS.length - 1, Math.floor(Math.sqrt(xp / 1500)));
