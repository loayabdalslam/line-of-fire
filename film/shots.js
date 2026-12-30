// Every shot of the film. City ground is y = 7.1 and flat inside 90 m; the low sun stands in the south (+z).
import { B, WEAPONS, VEHICLES, clamp, wrap, dirOf } from '/shared/config.js';
import { ease, lin, mix, add, yawTo, shake, path } from '/film/stage.js';
const Y = 7.1, S180 = Math.PI, E90 = -Math.PI / 2, W90 = Math.PI / 2; // yaw: 0 looks north (-z), PI south, -PI/2 east, PI/2 west
const cam = (p, l, fov = 50, roll = 0) => ({ p, l, fov, roll });
const walls = (g, i, fl = 0) => g.world.pieces.filter(p => p.b === i && p.k === 'wall' && p.fl === fl && p.alive);
// aim of a shooter at a point
const at = (s, x, y, z, eye = 1.5) => ({ yaw: yawTo(x - s.b.x, z - s.b.z), pitch: Math.atan2(y - s.b.y - eye, Math.hypot(x - s.b.x, z - s.b.z)) });
// short bursts instead of a constant stream
const burst = (t, on = 0.45, off = 0.5, o = 0) => ((t + o) % (on + off) + on + off) % (on + off) < on;
const shooter = (x, y, z, o = {}) => (s, t) => ({ ...at(s, x, y, z), btn: B.ADS | (o.crouch ? B.CROUCH : 0) | (t > (o.from ?? -1) && t < (o.to ?? 99) && burst(t, o.on, o.off, o.o) ? B.FIRE : 0), slot: o.slot || 0 });
// two squads exchanging fire across the middle of the city
function cityFight(c, n = 9) {
  for (let i = 0; i < n; i++) { c.man(0, -22 - (i % 3) * 5 + Math.random() * 3, -12 + i * 3.1, ['assault', 'support', 'medic'][i % 3]); c.man(1, 48 + (i % 3) * 5, -12 + i * 3.1, ['assault', 'support', 'engineer'][i % 3]); }
}
const smoke = (c, x, z, k = 1.6, y = Y + 0.6) => { if (Math.random() < 0.3) c.U.fx.burn(x, y, z, k); };

export const SHOTS = {
  // 1. Cold open: a gunship comes straight down the street, rockets first
  open: {
    dur: 4, seed: 11, warm: 0, roll: 2,
    set(c) { c.quiet(); c.bare(); c.g.flags[2].owner = 0; const v = c.v = c.veh('hind', 1); c.put(v, 1, 168, 0, 13, 28); c.crew(v, 1, 0, c.pilot(v, [[-2, 1, 168, 13, 0], [0, 1, 116, 15, 0], [3.5, 2, 8, 12, 0], [5, 3, -60, 18, 0]], (s, t) => ({ fire: t > 0.25 && t < 2.3, yaw: 0, pitch: -0.24 }))); c.crew(v, 1, 1);
      for (let i = 0; i < 6; i++) c.man(0, -5 + i * 2, 40 - (i % 3) * 3, 'assault', c.runner([[-7 + i * 3.2, -30]], { from: -0.4 })); },
    cam: (c, t) => { const v = c.V(c.v), k = ease(lin(t, 0.2, 2.6)); return cam(add([2.4, Y + 1.05, 14], shake(t, 1 + 2 * k)), [v.x, mix([Y + 9], [Math.max(Y + 4, v.y + 0.5)], k)[0], Math.max(v.z, 19)], 48); },
  },
  // 2. A tank round brings a building down
  fall: {
    dur: 4, seed: 4, warm: 0, roll: 1,
    set(c) { c.quiet(); c.bare(); c.g.flags[2].owner = 0; const v = c.v = c.veh('tank', 0); c.put(v, -12, 1.5, E90 - 0.35); const P = [29, Y + 1.6, 21]; c.crew(v, 0, 0, (s, t) => ({ ...at(s, ...P, 2.2), pitch: Math.atan2(P[1] - v.y - 2.2, 45), btn: t > 0.45 && t < 0.6 ? B.FIRE : 0 })); const w = walls(c.g, 19); w.forEach((p, i) => { if (p.cz > 25 || i % 3 === 0) p.hp = Math.min(p.hp, 60); }); },
    rate: t => t < 0.75 ? 1 : 0.62,
    game(c, t) { const blow = fl => { let n = 0; for (const p of walls(c.g, 19, fl)) { if (n++ % 4 === 0) c.g.explode(p.cx, p.cy, p.cz, WEAPONS.cannon, c.v.seats[0], null); if (p.alive) c.g.hurtPiece(p, 1e4, c.v.seats[0]); } c.log.push([+t.toFixed(2), 'fallen', c.g.world.buildings[19].fallen]); };
      c.once('a', t, 0.66, () => blow(2)); c.once('b', t, 1.45, () => blow(1)); c.once('c', t, 1.75, () => blow(0)); },
    cam: (c, t) => { const k = lin(t, 0, 4); return cam(add([-16.5 + k * 1.5, Y + 2.7 + k * 0.4, -6.5], shake(t, 1 + 3 * Math.exp(-Math.abs(t - 0.9) * 2))), [24, Y + 6.4 - 2.2 * ease(lin(t, 1.2, 3.4)), 20.5], 38 - 3 * ease(lin(t, 0, 3.6))); },
  },
  // 3. Wide, for the name
  wide: {
    dur: 6, seed: 5, warm: 0, roll: 5,
    set(c) { c.quiet(); cityFight(c, 11); const v = c.v = c.veh('hind', 0); c.put(v, -140, 90, E90, 42, 30); c.crew(v, 0, 0, c.pilot(v, [[-1, -140, 90, 42], [7, 120, 70, 36]])); const t = c.veh('tank', 0); c.put(t, -6, -70, S180); c.crew(t, 0, 0, c.driver(t, [[0, -20], [0, 40]], 5)); for (const [i, x, z] of [[3, 0, 25], [4, 24, 2]]) { const q = c.veh('jeep', 0, i - 3); c.put(q, x, z, i); c.g.hurtVehicle(q, 9999, null, 'rpg'); } },
    tick(c) { smoke(c, -27, 27, 2.4, Y + 13); smoke(c, 56, 56, 2.4, Y + 10); smoke(c, 28, -57, 2, Y + 4); },
    cam: (c, t) => path([[0, [-8, Y + 15, -96], [2, Y + 6, 20], 46], [6, [-3, Y + 19, -76], [3, Y + 8, 40], 46]], t),
  },
  // 4. The charge: infantry, armour and air in one direction
  charge: {
    dur: 5.4, seed: 8, warm: 0, roll: 2, rolling: true,
    set(c) { c.quiet(); c.bare(); c.g.flags[2].owner = 0; for (let i = 0; i < 30; i++) { const x = -84 + (i % 6) * 5.5 + Math.random() * 3, z = [-6.5, -4.2, 2.6, 5, 7, 14][i / 5 | 0] + Math.random() * 1.4; c.man(0, x, z, ['assault', 'medic', 'support', 'engineer'][i % 4], c.runner([[70, z * 0.8]], {}), E90); }
      [[-92, -0.8], [-84, 10.5]].forEach(([x, z], i) => { const v = c.veh('tank', 0, i); c.put(v, x, z, E90); c.crew(v, 0, 0, c.driver(v, [[70, z]], 6.4, (s, t) => ({ yaw: E90 + 0.12, pitch: 0.03, fire: t > 1.5 + i * 1.3 && t < 1.7 + i * 1.3 }))); c.crew(v, 0, 1, (s, t) => ({ yaw: E90 + 0.1, pitch: 0.03, btn: burst(t, 0.6, 0.6, i) ? B.FIRE : 0 })); });
      const h = c.v = c.veh('hind', 0); c.put(h, -185, 3, E90, 15, 24); c.crew(h, 0, 0, c.pilot(h, [[-2, -185, 3, 15], [1, -112, 3, 13], [5.5, 14, 3, 13]])); },
    cam: (c, t) => path([[0, [-34, Y + 1.15, 2.6], [-70, Y + 2.4, 1.5], 38], [3, [-29, Y + 1.25, 2.8], [-60, Y + 3.2, 2], 40], [5.4, [-24, Y + 1.5, 3], [-44, Y + 4.4, 3], 46]], t),
  },
  // 5. On foot, first person, with the real HUD
  foot: {
    dur: 5.4, seed: 21, warm: 0, roll: 1, hud: true, team: 0, eq: { assault: 'hk' }, own: ['hk'],
    play: { cls: 'assault', x: -2, z: -38, yaw: S180 },
    set(c) { c.quiet(); c.foe = [[1.6, -13, 1.4], [-5.5, -9, 2.6], [2.6, -3, 3.8]].map(([x, z, t0]) => c.man(1, x, z, 'assault', (s, t) => ({ yaw: yawTo(-2 - x, -24 - z), pitch: 0, btn: (t > 0.4 && burst(t, 0.25, 0.9, x) ? B.FIRE : 0) }))); for (const f of c.foe) f.hp = 60;
      for (let i = 0; i < 4; i++) c.man(0, 7 + (i % 2) * 2.5, -36 + i * 4, 'assault', c.runner([[8, 4 + i * 3]], { from: 0, act: (s, t) => ({ btn: 0 }) }), S180); const v = c.veh('tank', 0); c.put(v, -8, -52, S180); c.crew(v, 0, 0, c.driver(v, [[-6, 20]], 6)); },
    tick(c, t) { const G = c.U.G; if (t < 0) return; c.hold([['KeyW', 0, 1.2], ['ShiftLeft', 0, 0.95], ['KeyW', 1.9, 2.3], ['KeyD', 2.95, 3.3], ['ads', 1.15, 5.2], ['fire', 1.45, 1.85], ['fire', 2.5, 2.95], ['fire', 3.75, 4.2]], t);
      const f = c.foe[t < 2.05 ? 0 : t < 3.25 ? 1 : 2]; if (t < 0.9) { c.look(S180 + Math.sin(t * 3) * 0.03, -0.02, 0.1); return; } const p = c.P(f), a = c.aim(p.x, p.y + (f.state === 1 ? 1.3 : 0.7), p.z); c.look(a[0], a[1], 0.2); },
  },
  // 6. Sniper on the roof
  snipe: {
    dur: 5.2, seed: 9, warm: 0, roll: 1, hud: true, team: 0,
    play: { cls: 'recon', x: -20.6, z: 31.3, y: Y + 12.95, yaw: S180 },
    set(c) { c.quiet(); c.foe = c.man(1, 3, 98, 'assault', (s, t) => ({ yaw: 0.25, pitch: 0, btn: t > 0 && t < 1.8 ? B.F : 0 })); c.man(1, 8, 104, 'support', (s, t) => ({ yaw: 0.6, pitch: 0, btn: 0 })); },
    tick(c, t) { const p = c.P(c.foe), G = c.U.G, d = Math.hypot(p.x - G.b.x, p.z - G.b.z), a = c.aim(p.x, p.y + (c.foe.state === 1 ? 1.62 : 1.2) + 4.9 * (d / 830) ** 2, p.z); if (t < 0) { G.yaw = a[0] + 0.07; G.pitch = a[1] - 0.03; return; } c.once('w', t, 1.0, () => dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }))); c.once('w2', t, 1.7, () => dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }))); c.hold([['ads', 0.35, 5.2], ['ShiftLeft', 1.3, 4], ['fire', 2.75, 2.85]], t); if (t > 0.5 && t < 2.9) c.look(a[0] - (G.wobble?.[0] || 0) * 0.9, a[1] - (G.wobble?.[1] || 0) * 0.9, t < 1.8 ? 0.06 : 0.3); },
  },
  // 6b. The shooter himself
  q_aim: { dur: 2, seed: 46, warm: 0, roll: 1, set(c) { c.quiet(); c.m = c.man(0, -21.4, 31.2, 'recon', (s, t) => ({ yaw: S180 - 0.35, pitch: -0.12, btn: B.ADS }), S180, Y + 12.95); }, tick(c) { smoke(c, -56, 26, 2, Y + 3.4); }, cam: (c, t) => cam(add([-18.4 - t * 0.25, Y + 14.35, 34.4], shake(t, 0.5)), [-22, Y + 14.35, 30.4], 40) },
  // 7. Rocket through a wall, then through the hole
  breach: {
    dur: 4.2, seed: 13, warm: 0, roll: 1,
    set(c) { c.quiet(); c.rpg = c.man(0, 6.5, -20, 'engineer', (s, t) => { const a = at(s, 27, Y + 1.5, -21, 1.6); return { ...a, slot: 1, btn: B.ADS | (t > 0.55 && t < 0.75 ? B.FIRE : 0) }; }, E90);
      [[4.5, -25.5], [3.5, -17.5], [2, -22.5], [1.5, -27.5]].forEach(([x, z], i) => c.man(0, x, z, 'assault', c.runner([[17, -22 + i * 0.7], [27, -24 + i * 2.5]], { from: 1.15 + i * 0.22, wait: B.CROUCH }), E90)); },
    game(c, t) { c.once('b', t, 0.86, () => { for (const p of walls(c.g, 18)) if (p.cx < 21 && Math.abs(p.cz + 22) < 4.5) c.g.hurtPiece(p, 1e4, c.rpg); }); },
    cam: (c, t) => path([[0, [-1.5, Y + 1.7, -14.5], [19, Y + 1.9, -23], 44], [1.2, [0, Y + 1.6, -15], [19, Y + 2, -23], 44], [4.2, [8.5, Y + 1.5, -17.8], [22, Y + 1.6, -23.5], 48]], t),
  },
  // 8. The medic gets there in time
  revive: {
    dur: 5.4, seed: 17, warm: 0, roll: 1,
    set(c) { c.quiet(); const x = 0, z = 33; c.bare(40); c.g.flags[2].owner = 0; c.a = c.man(0, x, z, 'assault', null, 2.4); c.foe = c.man(1, 60, 60, 'recon', () => ({})); c.g.damage(c.a, 110, c.foe, 'ar'); c.a.bleed = 30; c.m = c.man(0, x + 1.5, z - 17, 'medic', c.runner([[x + 0.2, z - 1.35]], { from: -0.2, act: (s, t, end) => end ? { yaw: yawTo(x - s.b.x, z - s.b.z), pitch: -0.7, btn: B.USE | B.CROUCH } : {} }), S180);
      for (let i = 0; i < 3; i++) c.man(0, 3.6 + i * 1.1, 21 + i * 5, 'support', shooter(4 + i * 2, Y + 1.4, 90, { crouch: true, on: 0.5, off: 0.6, o: i * 0.4, from: -1 }), S180); for (let i = 0; i < 3; i++) c.man(1, -6 + i * 5, 86, 'assault', shooter(7, Y + 3.4, 10, { on: 0.3, off: 0.8, o: i * 0.5 }), 0); },
    game(c, t) { for (const s of c.g.soldiers.values()) if (s.state === 1 && s !== c.a) s.hp = 100; for (const p of [[-12, 22, 0.7], [12, 12, 2.9]]) c.once('x' + p[0], t, p[2], () => c.g.explode(p[0], Y + 0.3, p[1], { ...WEAPONS.nade, dmg: 1 }, c.foe, null)); },
    cam: (c, t) => path([[0, [-3.7, Y + 0.8, 37.6], [0.6, Y + 0.95, 26], 42], [2.4, [-3.4, Y + 0.85, 36.9], [0.1, Y + 0.8, 32], 42], [5.4, [-2.9, Y + 1, 36.2], [0.1, Y + 1, 32.4], 40]], t),
  },
  // 9. Carry the wounded to the ambulance
  carry: {
    dur: 5, seed: 18, warm: 0, roll: 2,
    set(c) { c.quiet(); c.bare(40); c.g.flags[2].owner = 0; const v = c.v = c.veh('amb', 0), X = 1.3, Z = 26.2; c.put(v, 3.4, 29, S180 - 0.12); c.foe = c.man(1, 60, 60, 'recon', () => ({})); c.w = c.man(0, -2.8, 8.8, 'assault', null, 0); c.g.damage(c.w, 110, c.foe, 'ar'); c.w.bleed = 38; let st = 0; const run = c.runner([[-2, 19], [X, Z]], { from: -1.6 });
      c.m = c.man(0, -2.8, 7.8, 'medic', (s, t) => { if (!s.carry && st < 1) { st = 0.5; return { btn: Math.random() < 0.5 ? B.CARRY : 0, yaw: S180 }; } if (s.carry && st < 1) st = 1; if (st === 1 && !s.carry) st = 2; const face = yawTo(3.4 - s.b.x, 29 - s.b.z); if (st === 2) return { yaw: face, btn: 0 }; if (Math.hypot(s.b.x - X, s.b.z - Z) < 1.2 || t > 4) return { btn: Math.random() < 0.5 ? B.USE : 0, yaw: face }; return run(s, t); }, S180);
      c.crew(v, 0, 0, (s, t) => ({ yaw: v.yaw, btn: st === 2 && (c.go ??= t) + 0.45 < t ? B.F : 0 })); },
    game(c) { c.log = [[+c.t.toFixed(1), !!c.m.carry, c.w.veh?.type || 0, +c.m.b.x.toFixed(1), +c.m.b.z.toFixed(1)]]; },
    cam: (c, t) => { const p = c.P(c.m), k = ease(lin(t, 2.9, 4.2)); return cam(add([-4.6 - 0.5 * k, Y + 1.35, 27.4 + 1.6 * k], shake(t, 0.7)), mix([p.x + 0.7, Y + 1.15, p.z + 0.4], [1.4, Y + 1.25, 27.6], k), 46 + 4 * k); },
  },
  // 10. Bring back the fallen
  drag: {
    dur: 3.4, seed: 19, warm: 0, roll: 2,
    set(c) { c.quiet(); c.bare(); c.foe = c.man(1, 60, 60, 'recon', () => ({})); c.w = c.man(0, 1, -34, 'assault', null, 0); c.g.damage(c.w, 400, c.foe, 'nade'); let n = 0; c.m = c.man(0, 1.2, -35, 'support', (s, t) => s.carry ? { yaw: 0.08, btn: B.F } : { yaw: 0, btn: (n++ % 4) < 2 ? B.CARRY : 0 }, 0); for (const [i, x, z] of [[0, -5, -16], [1, 6, -20]]) { const q = c.veh('jeep', 0, i); c.put(q, x, z, i + 0.5); c.g.hurtVehicle(q, 9999, null, 'rpg'); } },
    cam: (c, t) => { const p = c.P(c.m); return cam(add([p.x - 2.9 + t * 0.2, Y + 0.75, p.z - 4.2], shake(t, 0.7)), [p.x + 0.3, Y + 0.95, p.z + 1.4], 42); },
  },
  // 11. Armour column out of the dust
  tanks: {
    dur: 5.2, seed: 23, warm: 0, roll: 3, rolling: true,
    set(c) { c.quiet(); c.bare(); [[-1.5, 55], [4.5, 72], [-4.5, 88]].forEach(([x, z], i) => { const v = c.veh('tank', 0, i); c.put(v, x, z, 0); (c.k ||= []).push(v); c.crew(v, 0, 0, c.driver(v, [[x, -60]], 8.5, (s, t) => ({ yaw: i === 0 ? 0.35 * ease(lin(t, 0, 1.2)) : i === 1 ? -0.25 : 0.1, pitch: 0.03, fire: t > [1.5, 2.9, 3.9][i] && t < [1.7, 3.1, 4.1][i] }))); c.crew(v, 0, 1, (s, t) => ({ yaw: 0.2 - i * 0.3, pitch: 0.02, btn: burst(t, 0.5, 0.7, i * 0.5) ? B.FIRE : 0 })); }); },
    cam: (c, t) => { const v = c.V(c.k[0]); return cam(add([-5.2 + 0.25 * t, Y + 0.75, 8 - 1.2 * t], shake(t, 1.6 * Math.max(0.5, 1.6 - Math.abs(v.z - 8) / 20))), [v.x * 0.6 + 0.8, Y + 1.9, Math.max(v.z, 9 - t) + 6], 38); },
  },
  // 12. Jeep at full speed, gunner working
  jeep: {
    dur: 4, seed: 24, warm: 0, roll: 4, rolling: true,
    set(c) { c.quiet(); const v = c.v = c.veh('jeep', 0); c.put(v, -84, 1.5, E90); c.crew(v, 0, 0, c.driver(v, [[-40, 0.5], [40, -0.5], [110, 0]], 21)); c.crew(v, 0, 1, (s, t) => ({ yaw: E90 + 0.5, pitch: 0.03, btn: burst(t, 0.8, 0.35) ? B.FIRE : 0 })); const q = c.veh('truck', 0); c.put(q, -104, -1, E90); c.crew(q, 0, 0, c.driver(q, [[100, -1.5]], 17)); for (let i = 1; i < 7; i++) c.crew(q, 0, i); },
    cam: (c, t) => { const v = c.V(c.v), a = -0.9 + t * 0.32; return cam(add([v.x + Math.cos(a) * 6.8, v.y + 1.5, v.z + Math.sin(a) * 6.4], shake(t, 1.6)), [v.x - 0.6, v.y + 1.35, v.z], 50, 0.03); },
  },
  // 13. Two helicopters lift off
  lift: {
    dur: 5.4, seed: 26, warm: 0, roll: 4,
    set(c) { c.quiet(); const k = c.k = [c.veh('hind', 0, 0), c.veh('uh60', 0, 0)]; k.forEach((v, i) => { c.put(v, v.sp.x, v.sp.z, v.sp.yaw); c.crew(v, 0, 0, (s, t) => ({ yaw: v.sp.yaw - (t > 2.4 ? 0.45 : 0), btn: (v.y - c.H(v.x, v.z) < [0.4 + Math.max(0, t - 0.3) * 1.5, Math.max(0, t - 0.9) * 1.7][i] ? B.JUMP : 0) | (t > 2.8 + i * 0.4 ? B.F : 0) })); c.crew(v, 0, 1); }); c.crew(k[1], 0, 2); },
    cam: (c, t) => { const v = c.V(c.k[0]), g = c.H(v.sp?.x ?? -858, 168), k = ease(lin(t, 1, 5)); return cam(add([-843.5, g + 1.1, 158.5], shake(t, 1.2)), [v.x + 1 - 5 * (1 - k), Math.max(g + 2.4, v.y + 1.8), v.z + 0.5], 50); },
  },
  // 14. Rocket run, pilot's third-person view with the real HUD
  rockets: {
    dur: 5.4, seed: 27, warm: 0, roll: 0.5, hud: true, team: 0,
    set(c) { c.quiet(); const foe = [[-430, -240, 'tank', 0], [-408, -288, 'jeep', 0], [-440, -292, 'truck', 0], [-424, -236, 'jeep', 1]]; c.t2 = foe.map(([x, z, t, n]) => { const v = c.veh(t, 1, n); c.put(v, x, z, 1); c.crew(v, 1, 0, (s, q) => ({ yaw: v.yaw, btn: 0 })); return v; }); for (let i = 0; i < 9; i++) c.man(1, -445 + i * 5, -285 + (i % 3) * 4, 'assault'); },
    play: { cls: 'engineer', x: -430, z: -80, enter(c) { const v = c.v = c.veh('hind', 0); c.put(v, -430, -60, 0, 34); v.vz = -30; c.g.enterVehicle(c.hero, v, 0); }, yaw: 0, pitch: -0.12 },
    tick(c, t) { const G = c.U.G; if (t < 0) { G.yaw = 0; G.pitch = -0.16; c.key('KeyW'); return; } c.hold([['KeyW', 0, 5.4], ['fire', 0.8, 2.7], ['Space', 2.9, 5.4], ['KeyD', 3.1, 5]], t); const v = c.V(c.v), i = t < 1.7 ? 0 : 1, p = c.t2[i], d = Math.hypot(p.x - v.x, p.z - v.z); if (t < 2.8) c.look(yawTo(p.x - v.x, p.z - v.z), Math.atan2(p.y + 1 + d * 0.012 - v.y, d), 0.12); else c.look(G.yaw - 0.02, 0.05, 0.04); },
  },
  // 15. Door gunner
  door: {
    dur: 4.2, seed: 28, warm: 0, roll: 1, hud: true, team: 0,
    set(c) { c.quiet(); c.bare(); for (let i = 0; i < 10; i++) c.man(1, -9 + (i % 4) * 3, 2 - (i / 4 | 0) * 7, 'assault', c.runner([[-30 - (i % 3) * 5, -4 + i]], { from: 0.6 + i * 0.2 })); c.j = c.veh('truck', 1); c.put(c.j, -4, 24, 0); c.crew(c.j, 1, 0, c.driver(c.j, [[-3, -10], [0, -90]], 11)); },
    play: { cls: 'support', x: -40, z: -70, enter(c) { const v = c.v = c.veh('uh60', 0); c.put(v, 15, 52, 0, 18, 13); c.crew(v, 0, 0, c.pilot(v, [[-1, 15, 52, 18, 0], [0, 15, 39, 18, 0], [5, 15, -26, 17, 0]])); c.g.enterVehicle(c.hero, v, 1); }, yaw: W90, pitch: -0.6 },
    tick(c, t) { const v = c.V(c.v), p = c.V(c.j), o = [v.x - 1.4, v.y + 2.3, v.z], G = c.U.G, yw = yawTo(p.x - o[0], p.z - o[2]), pt = Math.atan2(p.y + 1.2 - o[1], Math.hypot(p.x - o[0], p.z - o[2])); if (t < 0) { G.yaw = yw; G.pitch = pt; return; } c.look(yw + Math.sin(t * 2.3) * 0.03, pt, 0.2); c.hold([['fire', 0.35, 1.7], ['fire', 2, 3.9]], t); },
  },
  // 16. Hit, spinning, down
  crash: {
    dur: 6.6, seed: 29, warm: 0, roll: 1.5,
    set(c) { c.quiet(); c.bare(); c.g.flags[2].owner = 0; const v = c.v = c.veh('hind', 1); c.put(v, 4, 118, 0, 40, 14); c.crew(v, 1, 0, c.pilot(v, [[-1.5, 4, 118, 40, 0], [6, 0, 10, 38, 0]])); c.crew(v, 1, 1); c.pax = [2, 3].map(i => c.crew(v, 1, i)); c.rpg = c.man(0, -6, -2, 'engineer', (s, t) => ({ ...at(s, v.x, v.y + 1.8, v.z - 6, 1.6), slot: 1, btn: B.ADS | (t > 0.25 && t < 0.4 ? B.FIRE : 0) }), S180); },
    game(c, t) { c.once('hit', t, 1.15, () => { c.g.hurtVehicle(c.v, 9999, c.rpg, 'rpg'); }); c.once('b1', t, 1.75, () => c.pax[0].veh && c.g.exitVehicle(c.pax[0])); c.once('b2', t, 2.1, () => c.pax[1].veh && c.g.exitVehicle(c.pax[1])); c.log = [[+t.toFixed(1), c.v.alive, +c.v.y.toFixed(0), +c.v.x.toFixed(0), +c.v.z.toFixed(0)]]; },
    cam: (c, t) => { const v = c.V(c.v), k = ease(lin(t, 0, 0.9)); c.lk = c.lk ? mix(c.lk, [v.x, v.y + 1.5, v.z], 0.16) : [v.x, v.y, v.z]; return cam(add([-3.6, Y + 1.5, -15], shake(t, 1.4)), mix([-3, Y + 4, 20], c.lk, k), 46 - 8 * k); },
  },
  // 17. Under the canopy, above the war
  chute: {
    dur: 4.2, seed: 30, warm: 0, roll: 2,
    set(c) { c.quiet(); cityFight(c, 9); c.m = [[0, 0, -40, 60], [0, 9, -22, 57], [0, -9, -12, 63]].map(([t, x, z, h]) => { const s = c.man(t, x, z, 'assault', () => ({ yaw: S180, btn: 0 }), S180, Y + h); s.b.grounded = false; s.b.para = true; return s; }); },
    tick(c) { smoke(c, -27, 27, 2.4, Y + 13); smoke(c, 56, 28, 2.4, Y + 7); },
    game(c) { for (const s of c.m) s.hp = 100; },
    cam: (c, t) => { const p = c.P(c.m[0]), a = -0.5 + t * 0.07; return cam([p.x + Math.sin(a) * 9.5, p.y + 5.2, p.z - Math.cos(a) * 9.5], [p.x + 1.2, p.y + 1.6, p.z + 3], 56); },
  },
  // 18. The armoury
  store: {
    dur: 5, seed: 31, warm: 20, roll: 0.5, hud: true, cash: 7400, own: ['shotgun', 'g36'], css: '#hud{display:none!important}#shop{zoom:1.7}',
    begin(c) { const $ = i => document.getElementById(i); $('openShop').click(); },
    tick(c, t) { if (t < 0) return; const $ = i => document.getElementById(i), s = $('shop'); const cards = [...document.querySelectorAll('#guns article')], k = cards.find(a => /Barrett/.test(a.textContent)); s.scrollTop = ease(lin(t, 0.5, 2.3)) * (s.scrollHeight - s.clientHeight); if (k) { k.style.outlineOffset = '0'; k.style.borderColor = t > 2.3 ? '#e2a33c' : ''; const b = [...k.querySelectorAll('button')][0]; if (b) b.style.filter = t > 2.8 && t < 3.1 ? 'brightness(1.6)' : ''; c.once('buy', t, 3, () => { const b = [...k.querySelectorAll('button')].find(b => /buy/i.test(b.textContent)) || k.querySelector('button'); c.log.push(b?.textContent); b?.click(); }); } },
  },
  // 19. The whole map
  map: {
    dur: 4.2, seed: 32, warm: 240, roll: 0.5, hud: true, css: '#hud{display:none!important}#deploy{zoom:1.3}',
    tick(c, t) { if (t < 0) return; c.once('c', t, 1.4, () => document.querySelector('#classes button[data-c=medic]')?.click()); c.once('d', t, 2.2, () => document.querySelector('#classes button[data-c=recon]')?.click()); },
  },
  // 20. Taking a point
  flag: {
    dur: 4.2, seed: 33, warm: 0, roll: 1.5,
    set(c) { c.quiet(); c.bare(); const f = c.g.flags[2]; for (let i = 0; i < 9; i++) c.man(0, -9 + (i % 3) * 4, -13 - (i / 3 | 0) * 3.5, ['assault', 'medic', 'support'][i % 3], c.runner([[-5 + (i % 3) * 5, 3 + (i / 3 | 0) * 4]], { from: -1, yaw: S180 - 0.6 + i * 0.15 }), S180); f.owner = -1; f.prog = -60; },
    cam: (c, t) => path([[0, [-6, Y + 1.2, -11], [0, Y + 7.5, 4], 48], [4.2, [-7.6, Y + 1.5, -8.6], [0, Y + 8.6, 3], 46]], t),
  },
  // Quick cuts
  q_hmg: { dur: 2, seed: 41, warm: 0, roll: 2, set(c) { c.quiet(); const v = c.v = c.veh('jeep', 0); c.put(v, 2, 4, S180); c.crew(v, 0, 1, (s, t) => ({ yaw: S180 - 0.15 + t * 0.1, pitch: 0.02, btn: B.FIRE })); c.crew(v, 0, 0); }, cam: (c, t) => cam(add([-0.4, Y + 2.35, 0.9 - t * 0.2], shake(t, 1.6)), [3.6, Y + 2.7, 14], 42) },
  q_nade: { dur: 2, seed: 42, warm: 0, roll: 1, set(c) { c.quiet(); for (let i = 0; i < 6; i++) c.man(1, 3 + (i % 3) * 2.4, 13 + (i / 3 | 0) * 3, 'assault', c.runner([[-6 + i * 3, 40]], { from: -0.3 + i * 0.08 }), S180); }, game(c, t) { [[0.35, 5, 15], [0.8, 1.5, 21], [1.25, 8, 20]].forEach(([q, x, z], i) => c.once(i, t, q, () => c.g.explode(x, Y + 0.3, z, WEAPONS.nade, c.hero, null))); }, cam: (c, t) => cam(add([-3, Y + 0.7, 4 + t * 0.6], shake(t, 2.5)), [4.5, Y + 2.1, 18], 44) },
  q_low: { dur: 2, seed: 43, warm: 0, roll: 2, set(c) { c.quiet(); const v = c.v = c.veh('uh60', 0); c.put(v, 0, 130, 0, 11, 30); c.crew(v, 0, 0, c.pilot(v, [[-2, 0, 130, 11, 0], [0, 1, 66, 10, 0], [2.4, 2, -34, 11, 0]])); c.crew(v, 0, 1, (s, t) => ({ yaw: W90 * 0.8, pitch: -0.25, btn: B.FIRE })); c.crew(v, 0, 2); }, cam: (c, t) => { const v = c.V(c.v); return cam(add([-7, Y + 1.5, 2], shake(t, 2.4)), [v.x, v.y + 1.4, v.z], 50); } },
  q_gun: { dur: 2, seed: 44, warm: 0, roll: 2, set(c) { c.quiet(); const v = c.v = c.veh('tank', 0); c.put(v, 1, 14, 0.5); c.crew(v, 0, 0, (s, t) => ({ yaw: 0.75, pitch: 0.04, btn: t > 0.45 ? B.FIRE : 0 })); }, cam: (c, t) => cam(add([-6.4, Y + 1.5, 6.2], shake(t, 1.2)), [-0.6, Y + 2.1, 12.4], 40) },
  q_run: { dur: 2, seed: 45, warm: 0, roll: 1.5, set(c) { c.quiet(); c.foe = c.man(1, 60, 60, 'recon', () => ({})); for (let i = 0; i < 8; i++) c.man(0, -3 + (i % 2) * 3.4, 34 + i * 2.6, ['assault', 'support', 'medic'][i % 3], c.runner([[-2 + (i % 2) * 3.2, -40]], {}), 0); }, game(c, t) { [[0.3, 8, 46], [0.8, -9, 40], [1.3, 7, 33]].forEach(([q, x, z], i) => c.once(i, t, q, () => c.g.explode(x, Y + 0.3, z, { ...WEAPONS.nade, dmg: 1 }, c.foe, null))); }, cam: (c, t) => { const p = c.P([...c.g.soldiers.values()].filter(s => s.state === 1 && s.team === 0)[1]); return cam(add([p.x - 2.4, Y + 1.1, p.z - 5.4], shake(t, 3)), [p.x + 0.6, Y + 1.4, p.z + 3], 50); } },
  // 21. Last image
  end: {
    dur: 9, seed: 50, warm: 0, roll: 2,
    set(c) { c.quiet(); c.bare(); c.g.flags[2].owner = 0; c.m = [[-2.2, -29], [0.5, -27.4], [2.9, -29.6], [-4.6, -26], [4.9, -25]].map(([x, z], i) => c.man(0, x, z, ['assault', 'support', 'medic', 'recon', 'engineer'][i], c.runner([[x, 90]], { walk: true, from: -0.6 }), S180)); [[-20, 0], [15, 1]].forEach(([x, i]) => { const v = c.veh('hind', 0, i); c.put(v, x, -150 - i * 26, S180, 22, 27); c.crew(v, 0, 0, c.pilot(v, [[-2, x, -150 - i * 26, 22, S180], [0.8, x, -72 - i * 26, 22, S180], [9, x * 1.6, 170 - i * 26, 30, S180]])); }); for (const [i, x, z] of [[0, -9, 16], [1, 8, 34]]) { const q = c.veh('jeep', 0, i); c.put(q, x, z, i + 0.5); c.g.hurtVehicle(q, 9999, null, 'rpg'); } },
    tick(c) { smoke(c, 56, 56, 2.4, Y + 10); smoke(c, -27, 55, 2.4, Y + 10); },
    game(c, t) { for (const v of c.g.vehicles) if (v.wreck) v.dead = c.g.time; },
    cam: (c, t) => path([[0, [0.6, Y + 0.9, -33], [0.2, Y + 2.6, -10], 44], [9, [0.6, Y + 2.2, -29.5], [0.2, Y + 5.2, 10], 44]], t),
  },
  // 22. Straight from the browser
  join: {
    dur: 4.2, seed: 51, warm: 40, roll: 1, title: true, hud: true, css: '#title{zoom:1.35}',
    ready(c) { const n = document.getElementById('name'); n.value = ''; },
    tick(c, t) { const n = document.getElementById('name'), b = document.getElementById('play'), w = 'Ghost'; if (t < 0) return; n.value = w.slice(0, clamp(Math.floor((t - 0.7) / 0.13), 0, 5)); b.style.filter = t > 2.2 && t < 2.45 ? 'brightness(1.5)' : ''; for (let i = 0; i < 5; i++) c.once('k' + i, t, 0.83 + i * 0.13, () => c.U.sfx.ui('click')); c.once('go', t, 2.35, () => c.U.sfx.ui('bolt')); },
  },
};
