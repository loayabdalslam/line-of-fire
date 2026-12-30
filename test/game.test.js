import test from 'node:test';
import assert from 'node:assert/strict';
process.env.TEAM_SIZE = '0';
const { Game } = await import('../server/game.js');
const { B, BASES, WEAPONS, INPUT_DT, FLAGS } = await import('../shared/config.js');
const { newVehicleState, stepVehicle, stepSoldier } = await import('../shared/sim.js');
const { encodeInputs, decodeInputs, encodeShared, encodeSnapshot, decodeSnapshot } = await import('../shared/protocol.js');
const store = () => ({ data: { profiles: {} }, save() { }, profile: () => ({ xp: 0, kills: 0, deaths: 0, revives: 0 }) });
const mk = () => { const g = new Game(store()); g.add = (team, x, z, cls = 'assault') => { const s = g.makeSoldier('t' + team, team, false); assert.ok(g.deploy(s, cls, -1)); Object.assign(s.b, { x, z, y: g.world.height(x, z) }); s.protect = 0; return s; }; g.run = n => { for (let i = 0; i < n; i++) g.step(); }; g.press = (s, btn, ticks = 1, o = {}) => { for (let i = 0; i < ticks; i++) { g.input(s, { btn, yaw: o.yaw ?? s.yaw, pitch: o.pitch ?? 0, slot: o.slot ?? 0 }, 1 / 30); g.step(); } }; return g; };
const X = BASES[0].x + 25, Z = BASES[0].z;

test('medic revives a downed teammate', () => {
  const g = mk(), a = g.add(0, X, Z, 'medic'), b = g.add(0, X + 1.5, Z), e = g.add(1, X + 20, Z);
  g.damage(b, 110, e, 'ar'); assert.equal(b.state, 2); const t = g.tickets[0];
  g.press(a, B.USE, 70); assert.equal(b.state, 1); assert.equal(g.tickets[0], t, 'a revive saves the ticket'); assert.ok(a.score >= 100);
});
test('wounded: carry, load in ambulance, unload at the hospital', () => {
  const g = mk(), v = g.vehicles.find(v => v.type === 'amb' && v.sp.team === 0), a = g.add(0, v.x + 2, v.z), b = g.add(0, v.x + 3, v.z), e = g.add(1, X + 60, Z);
  g.damage(b, 110, e, 'ar'); g.press(a, B.CARRY); assert.equal(a.carry, b); g.press(a, 0); g.press(a, B.USE); assert.equal(b.veh, v); assert.equal(a.carry, null);
  const bl = b.bleed; g.run(30); assert.ok(Math.abs(b.bleed - bl) < 1e-6, 'ambulance stops bleeding');
  v.x = BASES[0].aid[0] + 5; v.z = BASES[0].aid[1] - 6; g.run(20); assert.equal(b.state, 1); assert.equal(b.hp, 100); assert.equal(b.veh, null);
});
test('fallen: drag a body to the field hospital for a ticket', () => {
  const g = mk(), a = g.add(0, X, Z), b = g.add(0, X + 1, Z), e = g.add(1, X + 60, Z);
  g.damage(b, 400, e, 'nade'); assert.equal(b.state, 0); assert.equal(g.bodies.length, 1); const t = g.tickets[0];
  g.press(a, B.CARRY); assert.equal(a.carry, g.bodies[0]); g.press(a, B.F, 15); const c = g.bodies[0]; assert.ok(Math.hypot(c.x - a.b.x, c.z - a.b.z) < 1.3, 'body follows');
  a.b.x = BASES[0].aid[0]; a.b.z = BASES[0].aid[1] - 4; g.run(20); assert.equal(g.bodies.length, 0); assert.equal(g.tickets[0], t + 1);
});
test('sniper: real drop at range, headshot kills outright', () => {
  const g = mk(), z = -20 + BASES[0].z - 60, x = BASES[0].x + 35, a = g.add(0, x, z, 'recon'), b = g.add(1, x + 30, z);
  a.arms.sw = 0; const h = b.b.y + 1.67 - (a.b.y + 1.65), y = Math.atan2(-(30), 0); g.press(a, B.ADS, 20, { yaw: y, pitch: Math.atan2(h, 30) });
  for (let i = 0; i < 3 && b.state; i++) { g.press(a, B.ADS | B.FIRE, 1, { yaw: y, pitch: Math.atan2(h, 30) }); g.press(a, B.ADS, 50, { yaw: y, pitch: Math.atan2(h, 30) }); }
  assert.equal(b.state, 0);
  const q = { x: 0, y: 200, z: 0, vx: 830, vy: 0, vz: 0, s: a, w: WEAPONS.sniper, rew: 0, dist: 0, life: 1.6 }; g.bullets = [q]; for (let i = 0; i < 15; i++) g.stepBullets(); const drop = 200 - q.y; assert.ok(q.x > 400 && drop > 0.9 && drop < 1.5, `drop ${drop}`);
});
test('tank shells breach walls and bring a building down', () => {
  const g = mk(), a = g.add(0, X, Z), b = g.world.buildings.find(b => b.floors === 3), n = g.world.deadList().length;
  const walls = g.world.pieces.filter(p => p.b === b.i && p.k === 'wall' && p.fl === 0); let shots = 0;
  for (const p of walls) if (b.fallen > 0) { g.explode(p.cx, p.cy, p.cz, WEAPONS.cannon, a, null); shots++; }
  assert.equal(b.fallen, 0); assert.ok(b.rubble.alive); assert.ok(shots >= 2, 'takes more than one shell: ' + shots); assert.ok(g.world.deadList().length > n + 50);
  const w2 = new g.world.constructor(); w2.applyDead(g.world.deadList()); assert.deepEqual(w2.deadList(), g.world.deadList(), 'late joiners see the same ruins');
});
test('enter, drive and fire a tank; kill another vehicle', () => {
  const g = mk(), v = g.vehicles.find(v => v.type === 'tank' && v.sp.team === 0), a = g.add(0, v.x, v.z + 2.6), x0 = v.x, z0 = v.z; g.press(a, 0); g.press(a, B.USE); assert.equal(a.veh, v); assert.equal(a.seat, 0);
  g.press(a, B.F, 60, { yaw: v.yaw }); assert.ok(Math.hypot(v.x - x0, v.z - z0) > 4); g.press(a, B.FIRE, 1, { yaw: v.yaw }); assert.equal(g.shells.length, 1);
  const o = g.vehicles.find(v => v.type === 'jeep' && v.sp.team === 1); g.hurtVehicle(o, 9999, a, 'cannon'); assert.ok(o.wreck); g.seat(a, 1); assert.equal(a.seat, 1); g.press(a, 0); g.press(a, B.USE); assert.equal(a.veh, null);
});
test('stairs lead to the roof', () => {
  const g = mk(), b = g.world.buildings.find(b => b.w >= 4 && b.floors === 1 && b.mat === 'plaster'), p = g.world.pieces.find(p => p.b === b.i && p.k === 'stairs'), s = { x: p.bb[0] - 0.6, z: p.cz, y: b.y + 0.12, vx: 0, vy: 0, vz: 0, st: 0, grounded: true, stam: 1 };
  for (let i = 0; i < 200; i++) stepSoldier(s, B.F, -Math.PI / 2, INPUT_DT, g.world, []); assert.ok(s.y > b.y + b.H - 0.2, `y ${s.y - b.y}`);
});
test('capture, win, and an immediate next battle', () => {
  const g = mk(), a = g.add(0, FLAGS[2].x + 3, FLAGS[2].z + 3); g.run(30 * 36); assert.equal(g.flags[2].owner, 0); g.tickets[1] = 0; g.run(10); assert.equal(g.wins[0], 1); g.run(30 * 15); assert.equal(g.battle, 2); assert.equal(g.tickets[1], 500);
});
test('wire format round trip, bad packets rejected', () => {
  const l = [{ seq: 7, btn: 4097, yaw: 1.5, pitch: -0.3, slot: 2 }], d = decodeInputs(new DataView(encodeInputs(12.5, l))); assert.equal(d.list[0].btn, 4097); assert.equal(d.viewTime, 12.5); assert.equal(decodeInputs(new DataView(new ArrayBuffer(13))), null); l[0].yaw = NaN; assert.equal(decodeInputs(new DataView(encodeInputs(0, l))), null);
  const g = mk(), a = g.add(0, X, Z); g.run(4); const b = encodeSnapshot(g, a, encodeShared(g)), s = decodeSnapshot(b.buffer); assert.equal(s.me.state, 1); assert.ok(Math.abs(s.soldiers.get(a.id).x - a.b.x) < 0.04); assert.equal(s.vehicles.size, g.vehicles.length);
});
test('friendly fire is off', () => { const g = mk(), a = g.add(0, X, Z), b = g.add(0, X + 3, Z); g.damage(b, 90, a, 'ar'); assert.equal(b.hp, 100); });
test('snapshots work from every seat of every vehicle', () => {
  const g = mk(), a = g.add(0, X, Z); for (const v of g.vehicles) for (let i = 0; i < v.seats.length; i++) { a.veh && g.exitVehicle(a); g.enterVehicle(a, v, i); g.seatPos(a, v, i); const b = encodeSnapshot(g, a, encodeShared(g)), s = decodeSnapshot(b.buffer); assert.equal(s.me.veh, v.id); assert.equal(!!s.me.v, i === 0); if (i === 0) assert.ok(Math.abs(s.me.v.x - v.x) < 1e-3); }
});
test('leaving the server costs no ticket and leaves no body', () => { const g = mk(), a = g.add(0, X, Z), t = g.tickets[0]; g.removeSoldier(a); assert.equal(g.tickets[0], t); assert.equal(g.bodies.length, 0); });

test('armoury: price, class and ownership are enforced by the server', () => {
  const g = mk(), a = g.add(0, X, Z); a.prof = { xp: 0, cash: 1400, own: [], eq: {} };
  assert.equal(g.buy(a, 'hk'), false, 'too expensive'); assert.equal(g.buy(a, 'cannon'), false, 'not for sale'); assert.equal(g.equip(a, 'assault', 'shotgun'), false, 'not owned');
  assert.ok(g.buy(a, 'shotgun')); assert.equal(a.prof.cash, 200); assert.equal(g.buy(a, 'shotgun'), false, 'no double purchase'); assert.equal(a.prof.cash, 200);
  assert.equal(g.equip(a, 'recon', 'shotgun'), false, 'wrong class'); assert.ok(g.equip(a, 'assault', 'shotgun')); a.state = 0; a.respawn = 0; assert.ok(g.deploy(a, 'assault', -1)); assert.deepEqual(a.arms.load, ['shotgun', 'gl', 'nade', 'pistol']);
  a.arms.sw = 0; Object.assign(a.b, { x: -300, z: 120, y: g.world.height(-300, 120) }); /* open field: tents and parked aircraft stand around the spawn */ g.press(a, B.FIRE, 1, { pitch: 1.2 }); assert.equal(g.bullets.length, 8, 'eight pellets'); assert.equal(a.arms.mag[0], 6); a.prof.eq.assault = 'hk'; a.state = 0; g.deploy(a, 'assault', -1); assert.equal(a.arms.load[0], 'ar', 'forged loadout falls back to the issued rifle'); g.award(a, 100, 'x'); assert.equal(a.prof.cash, 300);
});
