import test from 'node:test';
import assert from 'node:assert/strict';
process.env.TEAM_SIZE = '0';
const { Game } = await import('../server/game.js');
const { B, BASES, WEAPONS, VEHICLES, FLAGS } = await import('../shared/config.js');
const { encodeShared, encodeSnapshot, decodeSnapshot } = await import('../shared/protocol.js');
const store = () => ({ data: { profiles: {} }, save() { }, profile: () => ({ xp: 0, kills: 0, deaths: 0, revives: 0 }) });
const mk = (type = 'hind') => {
  const g = new Game(store()), sent = []; g.send = (s, m) => sent.push([s, m]);
  g.add = (team, x, z) => { const s = g.makeSoldier('t' + team, team, false); assert.ok(g.deploy(s, 'assault', -1)); Object.assign(s.b, { x, z, y: g.world.height(x, z) }); s.protect = 0; return s; };
  g.press = (s, btn, ticks = 1, o = {}) => { for (let i = 0; i < ticks; i++) { if (s.state === 1) g.input(s, { btn, yaw: o.yaw ?? s.yaw, pitch: o.pitch ?? 0, slot: o.slot ?? 0 }, 1 / 30); if (s.veh) s.veh.quiet = 0; g.step(); } }; // quiet: the real server reads inputs inside step()
  const v = g.vehicles.find(v => v.type === type && v.sp.team === 0), a = g.add(0, v.x, v.z + 3); a.yaw = v.yaw;
  g.enterVehicle(a, v, 0); return { g, v, a, sent, agl: () => v.y - g.world.height(v.x, v.z), max: VEHICLES[type].hp };
};

for (const type of ['hind', 'uh60']) test(`${type}: take off, fly forward, hover and land without damage`, () => {
  const { g, v, a, agl, max } = mk(type); g.press(a, B.JUMP, 30); assert.ok(agl() < 0.5, 'the rotor needs time to spin up');
  g.press(a, B.JUMP, 270); assert.ok(agl() > 25, 'climbs: ' + agl()); const x = v.x, z = v.z;
  g.press(a, B.F, 210); assert.ok(Math.hypot(v.x - x, v.z - z) > 40, 'moves'); assert.ok(v.pitch < -0.2, 'nose down');
  g.press(a, 0, 240); const y = v.y; g.press(a, 0, 60); assert.ok(Math.abs(v.y - y) < 1, 'holds height'); assert.ok(Math.hypot(v.vx, v.vz) < 3, 'brakes by itself');
  g.press(a, B.CROUCH, 600); assert.ok(agl() < 1, 'on the ground: ' + agl()); assert.ok(v.alive); assert.ok(max - v.hp <= 28 && (max - v.hp) % 14 === 0, 'only a clipped tree (14 each) may cost health: ' + v.hp);
});
test('a helicopter without a pilot falls and is wrecked', () => {
  const { g, v, a } = mk(); g.press(a, B.JUMP, 420); g.seat(a, 2); for (let i = 0; i < 600 && v.alive; i++) g.step(); assert.equal(v.alive, false); assert.equal(a.state, 0);
});
test('shot down: warns the crew, spins to the ground, explodes and kills them', () => {
  const { g, v, a, sent } = mk(), e = g.add(1, BASES[0].x + 200, BASES[0].z); g.press(a, B.JUMP, 420); const y = v.y;
  g.hurtVehicle(v, 9999, e, 'rpg'); assert.ok(v.alive && v.fall, 'still in the air'); assert.ok(sent.some(([s, m]) => s === a && m.t === 'fall'));
  const s = decodeSnapshot(encodeSnapshot(g, a, encodeShared(g)).buffer); assert.equal(s.vehicles.get(v.id).alive, 3); assert.equal(!!s.me.v.fall, true);
  let n = 0; while (v.alive && n++ < 600) g.press(a, B.JUMP); assert.equal(v.alive, false); assert.ok(n > 30, 'the fall takes time'); assert.ok(v.y < y - 20); assert.equal(a.state, 0); assert.equal(e.k, 1, 'credited to the shooter');
});
test('bail out of a falling helicopter and land alive under a parachute', () => {
  const { g, v, a } = mk(), e = g.add(1, BASES[0].x + 200, BASES[0].z); g.press(a, B.JUMP, 600); g.press(a, B.F, 60); g.hurtVehicle(v, 9999, e, 'rpg');
  g.press(a, B.USE); assert.equal(a.veh, null); assert.ok(a.b.para);
  const s = decodeSnapshot(encodeSnapshot(g, a, encodeShared(g)).buffer); assert.ok(s.me.b.para);
  let n = 0; while (a.b.para && n++ < 1500) g.press(a, 0); g.press(a, 0, 5); assert.ok(a.b.grounded); assert.equal(a.state, 1); assert.equal(a.hp, 100);
});
test('rockets leave both pods, run out and reload; the nose cannon is the second weapon', () => {
  const { g, v, a } = mk(); g.press(a, B.JUMP, 300); const side = new Set(); let n = 0;
  for (let i = 0; i < 150 && v.ammo; i++) { const k = g.pid || 0; g.press(a, B.FIRE); if ((g.pid || 0) !== k) { n++; side.add(v.side); } }
  assert.equal(n, WEAPONS.hydra.burst); assert.equal(side.size, 2); const k = g.pid; g.press(a, B.FIRE, 30); assert.equal(g.pid, k, 'empty'); g.press(a, 0, WEAPONS.hydra.reload * 30); assert.equal(v.ammo, WEAPONS.hydra.burst);
  g.press(a, B.FIRE, 6, { slot: 1 }); assert.ok(g.bullets.some(b => b.w.key === 'yak')); assert.equal(v.ammo, WEAPONS.hydra.burst);
  const b = g.add(0, v.x, v.z); g.enterVehicle(b, v, 1); g.press(a, 0, 60); g.bullets.length = 0; g.press(a, B.FIRE, 3, { slot: 1 }); assert.ok(!g.bullets.some(q => q.w.key === 'yak'), 'the gunner owns the cannon');
});
test('a door gunner only covers their own side', () => {
  const { g, v, a } = mk('uh60'); g.press(a, B.JUMP, 300); const s = g.add(0, v.x, v.z); g.enterVehicle(s, v, 1);
  for (const off of [Math.PI / 2, -Math.PI / 2, Math.PI]) {
    g.bullets.length = 0; for (let i = 0; i < 4; i++) { g.input(s, { btn: B.FIRE, yaw: v.yaw + off, pitch: -0.2, slot: 0 }, 1 / 30); g.press(a, 0); }
    const q = g.bullets.find(b => b.s === s); assert.ok(q, 'fires'); const left = -(Math.cos(v.yaw) * (q.vx - v.vx) - Math.sin(v.yaw) * (q.vz - v.vz)); assert.ok(left > 0, 'tracer leaves on the left side');
  }
});
test('a helicopter high above a flag does not capture it', () => {
  const { g, v, a } = mk(), f = g.flags[2]; g.press(a, B.JUMP, 600); f.owner = -1; v.x = FLAGS[2].x; v.z = FLAGS[2].z; v.vx = v.vz = 0; v.y = g.world.height(v.x, v.z) + 60;
  g.press(a, 0, 30 * 20); assert.ok(v.alive); assert.notEqual(f.owner, 0);
});
test('a destroyed helicopter returns to its pad', () => {
  const { g, v, a } = mk(); g.exitVehicle(a); a.b.x += 60; g.hurtVehicle(v, 9999, null, 'rpg'); assert.equal(v.alive, false); for (let i = 0; i < 30 * 63; i++) g.step(); assert.ok(v.alive); assert.equal(v.hp, VEHICLES.hind.hp); assert.ok(Math.hypot(v.x - v.sp.x, v.z - v.sp.z) < 1);
});
