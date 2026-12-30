import * as THREE from 'three';
import { INPUT_DT, INTERP, B, WEAPONS, WLIST, CLIST, CLASSES, VEHICLES, FLAGS, BASES, PADS, TEAMS, EYE, RANKS, clamp, lerp, wrap, dirOf } from '/shared/config.js';
import { World } from '/shared/world.js';
import { newBody, stepSoldier, stepVehicle, newVehicleState, vpoint, cannonDir, seatGun, gunAim, newArms, stepArms, applySpread, spreadOf } from '/shared/sim.js';
import { encodeInputs, decodeSnapshot, F } from '/shared/protocol.js';
import { Gfx } from './gfx.js';
import { Soldier, Vehicle, GUNS, gunGeo, gunMat, viewArms, optic, chute } from './models.js';
import { Fx } from './fx.js';
import { Sfx } from './audio.js';
import { UI, $ } from './ui.js';
import { part } from './batch.js';
import { loadTextures } from './textures.js';

const Q = +(localStorage.q ?? 1), world = new World(), gfx = new Gfx(world, Q, await loadTextures(Q)), fx = new Fx(gfx.scene, world, Q), sfx = new Sfx(), ui = new UI();
const cam = gfx.cam, V3 = THREE.Vector3, FOV = 75;
ui.roster = new Map(); ui.click = () => sfx.ui('click'); ui.baseMap(gfx, world); fx.onImpact = (p, piece) => sfx.impact(p, !piece && [...vehicles.values()].some(r => r.v && Math.hypot(r.v.x - p[0], r.v.z - p[2]) < 4));
sfx.ground = ([x, y, z]) => gfx.road(x, z) < 5 || (y ?? G.b.y) > world.height(x, z) + 0.2 ? 'boots' : gfx.grassy(x, z) ? 'grass' : 'gravel';
ui.thumb = k => gfx.thumb(k); ui.buy = k => { send({ t: 'buy', k }); sfx.ui('buy'); }; ui.equip = (cls, k) => { send({ t: 'equip', cls, k }); sfx.ui('bolt'); };
const G = {
  ws: null, id: 0, team: 0, snaps: [], last: null, state: 0, off: null, ping: 0, seq: 0, pend: [], out: [], b: newBody(), prev: newBody(), err: new V3(), arms: newArms('assault'), cls: 'assault',
  yaw: 0, pitch: 0, slot: 0, dv: null, dvPrev: null, veh: 0, seat: 0, acc: 0, tpp: false, ads: 0, zoomI: 0, crouch: false, prone: false, eyeH: 1.65, kick: 0, bob: 0, shake: 0, breath: 1, deploying: false, lastFire: -9, sel: 0, playing: false, hurtA: 0, dirs: [], give: 0, vslot: 0, fly: false,
};
window.__game = { G, gfx, fx, world, ui, sfx, vm: () => vm };
const soldiers = new Map(), vehicles = new Map(), bodies = new Map(), bags = []; Object.assign(window.__game, { soldiers, vehicles, bodies });
let sens = +(localStorage.sens || 1); sfx.volume(+(localStorage.vol || 0.7)); $('sens').value = sens; $('vol').value = localStorage.vol || 0.7;

// ---- input ----------------------------------------------------------------------
const keys = new Set(); let mouse = 0, wheel = 0;
const canvas = gfx.renderer.domElement, locked = () => document.pointerLockElement === canvas;
const free = () => !$('deploy').hidden || !$('title').hidden || !$('pause').hidden || !$('chatIn').hidden;
const lock = () => { sfx.start(); try { canvas.requestPointerLock({ unadjustedMovement: true })?.catch?.(() => canvas.requestPointerLock()?.catch?.(() => { })); } catch { } };
canvas.addEventListener('mousedown', e => { if (!G.playing || free()) return; if (!locked()) lock(); mouse |= e.button === 0 ? 1 : e.button === 2 ? 2 : 0; });
addEventListener('mouseup', e => { mouse &= ~(e.button === 0 ? 1 : e.button === 2 ? 2 : 0); }); addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => { if (!G.playing || free() || !(locked() || e.buttons)) return; const k = 0.0021 * sens * Math.tan(cam.fov * Math.PI / 360) / Math.tan(FOV * Math.PI / 360); G.yaw = wrap(G.yaw - clamp(e.movementX, -300, 300) * k); G.pitch = clamp(G.pitch - clamp(e.movementY, -300, 300) * k, -1.5, 1.5); });
addEventListener('wheel', e => { if (G.playing && !free()) wheel += Math.sign(e.deltaY); }, { passive: true });
document.addEventListener('pointerlockchange', () => { if (!locked()) { mouse = 0; keys.clear(); if (G.playing && G.state && !free()) $('pause').hidden = false; } });
addEventListener('blur', () => { keys.clear(); mouse = 0; });
addEventListener('keydown', e => {
  if (!G.playing) return;
  if (!$('chatIn').hidden) { if (e.key === 'Enter') { const t = $('chatIn').value.trim(); if (t) send({ t: 'chat', text: t }); } if (e.key === 'Enter' || e.key === 'Escape') { $('chatIn').value = ''; $('chatIn').hidden = true; $('chatIn').blur(); if (G.state) lock(); } return; }
  if (e.code === 'Tab' || e.code === 'Space' || e.ctrlKey && e.code !== 'KeyR') e.preventDefault(); if (e.repeat) return;
  if (e.code === 'Tab') { $('board').hidden = false; ui.board(G.id); return; }
  if (e.code === 'KeyT' || e.code === 'Enter' && $('deploy').hidden) { e.preventDefault(); keys.clear(); $('chatIn').hidden = false; $('chatIn').focus(); return; }
  if (free()) { if (e.code === 'Escape') $('shop').hidden = true; if (e.code === 'KeyM' && G.state && !$('deploy').hidden) closeMap(); return; }
  keys.add(e.code);
  if (e.code === 'KeyC' && !G.veh) { G.crouch = !G.crouch; G.prone = false; } if (e.code === 'KeyZ' && !G.veh) { G.prone = !G.prone; G.crouch = false; } if (e.code === 'Space' && (G.crouch || G.prone)) { G.crouch = G.prone = false; keys.delete('Space'); }
  if (e.code === 'KeyV') G.tpp = !G.tpp; if (e.code === 'KeyM') openDeploy(true); if (e.code === 'KeyR' && G.fly) swap(); if (e.code === 'KeyH') gfx.post.toggleGrade();
  const n = /^Digit([1-9])$/.exec(e.code)?.[1]; if (n) { if (G.veh) send({ t: 'seat', n: n - 1 }); else if (n <= 4) G.slot = n - 1; }
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Tab') $('board').hidden = true; });
function swap() { const S = mySeat(); if (S?.w2 && !crew(1)) { G.vslot ^= 1; sfx.ui('bolt'); } } // pilot: rockets <-> nose gun
const mySeat = () => G.veh ? VEHICLES[G.last?.vehicles.get(G.veh)?.type]?.seats[G.seat] : null, crew = n => [...G.last.soldiers.values()].some(s => s.veh === G.veh && s.seat === n && s.id !== G.id);
function buttons() {
  let b = 0; const k = c => keys.has(c); if (k('KeyW') || k('ArrowUp')) b |= B.F; if (k('KeyS') || k('ArrowDown')) b |= B.B; if (k('KeyA') || k('ArrowLeft')) b |= B.L; if (k('KeyD') || k('ArrowRight')) b |= B.R; if (k('Space')) b |= B.JUMP; if (k('ShiftLeft')) b |= B.SPRINT;
  if (k('KeyE')) b |= B.USE; if (k('KeyG')) b |= B.CARRY; if (k('KeyR')) b |= B.RELOAD; if (mouse & 1) b |= B.FIRE; if (mouse & 2) b |= B.ADS; if (!G.veh) { if (G.crouch) b |= B.CROUCH; if (G.prone) b |= B.PRONE; } else if (G.fly && k('KeyC')) b |= B.CROUCH; return b;
}

// ---- network ----------------------------------------------------------------------
const send = m => { if (G.ws?.readyState === 1) G.ws.send(JSON.stringify(m)); };
const now = () => performance.now() / 1000, serverNow = () => now() + (G.off ?? 0);
function connect(name, team) {
  $('err').textContent = ''; $('play').disabled = true; let token = localStorage.token; if (!token) localStorage.token = token = Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(16).padStart(2, '0')).join('');
  const ws = G.ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); ws.binaryType = 'arraybuffer';
  ws.onopen = () => { send({ t: 'join', name, team, token }); };
  ws.onmessage = e => { if (typeof e.data === 'string') message(JSON.parse(e.data)); else snapshot(decodeSnapshot(e.data)); };
  ws.onclose = () => { const was = G.playing; G.playing = false; G.state = 0; document.exitPointerLock?.(); $('hud').hidden = $('deploy').hidden = $('shop').hidden = $('pause').hidden = true; $('title').hidden = false; $('play').disabled = false; $('err').textContent ||= was ? 'Connection lost. Reconnecting…' : 'Could not reach the server. Try again.'; if (was) setTimeout(() => connect(name, G.team), 2500); };
}
setInterval(() => send({ t: 'ping', c: performance.now() }), 2000);
function message(m) {
  if (m.t === 'e') { for (const e of m.e) event(e); return; }
  if (m.t === 'pong') { const rtt = performance.now() - m.c; G.ping = G.ping ? lerp(G.ping, rtt, 0.3) : rtt; return; }
  if (m.t === 'full') { $('err').textContent = 'The server is full. Try again shortly.'; return; }
  if (m.t === 'hi') {
    Object.assign(G, { id: m.id, team: m.team, playing: true, snaps: [], last: null, off: null, pend: [], out: [], dv: null, state: 0, slot: 0 }); for (const o of [...soldiers.values(), ...vehicles.values(), ...bodies.values()]) gfx.scene.remove(o.m.g); soldiers.clear(); vehicles.clear(); bodies.clear();
    world.applyDead(m.dead); gfx.sync(); ui.baseMap(gfx, world); ui.roster = new Map(m.roster.map(([id, name, team, bot, xp]) => [id, { id, name, team, bot, xp }])); board(m.sb); ui.setTeam(m.team); ui.setShop({ cash: m.prof.cash || 0, own: m.prof.own || [], eq: m.prof.eq || {} }); $('title').hidden = true; $('hud').hidden = false; openDeploy();
    ui.chat('', 0, `Battle ${m.battle}. The war has been running for ${(m.time / 3600).toFixed(1)} hours. Your rank: ${RANKS[Math.min(11, Math.floor(Math.sqrt(m.prof.xp / 1500)))]}`); return;
  }
  if (m.t === 'spawn') { G.cls = m.cls; G.arms = newArms(m.cls, m.main); G.yaw = m.yaw; G.pitch = 0; G.slot = 0; G.crouch = G.prone = false; G.pend = []; G.out = []; G.fresh = true; G.err.set(0, 0, 0); setGun(null); $('deploy').hidden = $('shop').hidden = true; G.deploying = false; return; }
  if (m.t === 'hit') { const h = $('hitm'); h.style.transition = 'none'; h.style.opacity = 1; h.style.color = m.k ? '#ff5a3c' : m.head ? '#ffd15c' : '#fff'; h.style.transform = `scale(${m.k ? 1.5 : 1})`; requestAnimationFrame(() => { h.style.transition = 'opacity .35s'; h.style.opacity = 0; }); sfx.ui(m.k ? 'kill' : m.head ? 'head' : 'hit'); return; }
  if (m.t === 'fall') { ui.note('Helicopter going down! Press E to bail out', 'big', 5000); sfx.ui('lose'); G.shake += 1; return; }
  if (m.t === 'dmg') { G.hurtA = Math.min(1, G.hurtA + m.d / 60); G.shake += Math.min(0.5, m.d / 90); sfx.ui('hurt'); if (m.x !== null) G.dirs.push({ x: m.x, z: m.z, t: 1.4 }); return; }
  if (m.t === 'shop') { ui.setShop(m); return; } if (m.t === 'xp') { if (m.cash !== undefined) ui.setShop({ cash: m.cash }); ui.note(`+${m.n}  ${m.why}`, 'xp', 2300); sfx.ui('xp'); return; } if (m.t === 'rank') { ui.note(`Promoted: ${RANKS[m.r]}`, 'big', 4500); sfx.ui('rank'); return; }
  if (m.t === 'down') { ui.downBy = m.by; G.give = 0; return; } if (m.t === 'up') { ui.note(m.by ? `${m.by} revived you` : 'Back in the fight', 'big'); G.crouch = G.prone = false; return; }
  if (m.t === 'dead') { G.deadBy = m.by; $('deadTxt').textContent = m.by ? `Killed by ${m.by} (${WLIST[m.w]?.name || ''})` : 'Killed in action'; setTimeout(() => { if (!G.state) openDeploy(); }, 1600); return; }
  if (m.t === 'sb') { board(m.s); return; } if (m.t === 'chat') { ui.chat(m.name, m.team, m.text); return; } if (m.t === 'msg') { ui.chat('', 0, m.text); return; }
  if (m.t === 'win') { ui.win(m); sfx.ui(m.w === G.team ? 'rank' : 'lose'); return; }
  if (m.t === 'battle') { $('win').hidden = true; world.reset(); gfx.sync(); ui.baseMap(gfx, world); for (const id of [...fx.proj.keys()]) fx.endProj(id); $('deadTxt').textContent = ''; openDeploy(); ui.note(`Battle ${m.n} has begun`, 'big', 4000); }
}
const board = l => { for (const [id, s, k, d, r] of l) { const o = ui.roster.get(id); if (o) Object.assign(o, { s, k, d, r }); } if (!$('board').hidden) ui.board(G.id); };
function event(e) {
  const [t, ...a] = e;
  if (t === 's') {
    const [id, wid, x, y, z, dx, dy, dz] = a, w = WLIST[wid], o = [x, y, z], d = [dx, dy, dz], big = w.key === 'cannon'; if (id === G.id && !G.veh) return;
    let f = o; const r = soldiers.get(id); if (r && !r.e.veh && GUNS[w.key]) { const c = r.m.hand.children[0]; if (c) { const v = new V3(...GUNS[w.key].muzzle); r.m.hand.localToWorld(v); if (v.distanceTo(new V3(...o)) < 3) f = v.toArray(); r.m.kick = 0.06; } }
    fx.muzzle(...f, d, big); sfx.shot(w.snd, o); if (big) { const ve = r ? vehicles.get(r.e.veh) : id === G.id ? vehicles.get(G.veh) : null; if (ve?.m.gun) ve.m.gun.position.z += 0.5; const ds = cam.position.distanceTo(new V3(...o)); G.shake += clamp(1 - ds / 30, 0, 1) * 0.6; fx.light(...f, 260, 22); } else if (Math.random() < 0.5 && Q) fx.light(...f, 26, 9);
    if (w.kind === 'bullet') { const en = ui.roster.get(id)?.team; fx.shot(o, d, w, f, [...soldiers.values()].filter(s => ui.roster.get(s.id)?.team !== en).map(s => s.p)); if (en !== G.team && G.state === 1) { const v = cam.position.clone().sub(new V3(...o)), k = v.dot(new V3(...d)); if (k > 6 && v.lengthSq() - k * k < 5) { setTimeout(() => sfx.whiz(), k / w.speed * 1000); G.shake += 0.07; } } }
  } else if (t === 'p') { const [id, wid, by, x, y, z, vx, vy, vz] = a; fx.spawnProj(id, WLIST[wid], { x, y, z, vx, vy, vz }); if (WLIST[wid].kind === 'lob' && by !== G.id) sfx.shot('throw', [x, y, z]); }
  else if (t === 'x') { const [x, y, z, r, , pid] = a; fx.endProj(pid); fx.explosion(x, y, z, r); sfx.boom([x, y, z], r / 6); const d = cam.position.distanceTo(new V3(x, y, z)); G.shake += clamp(1 - d / (r * 9), 0, 1) * 1.1; }
  else if (t === 'd') { const p = world.pieces[a[0]]; if (p.alive) { world.kill(p); gfx.setPiece(p, false); if (cam.position.distanceToSquared(new V3(p.cx, p.cy, p.cz)) < 62500) { fx.breakPiece(p); sfx.crumble([p.cx, p.cy, p.cz]); } } }
  else if (t === 'c') { const b = world.buildings[a[0]]; world.collapse(b, a[1]); for (let i = b.first; i <= b.last; i++) gfx.setPiece(world.pieces[i], world.pieces[i].alive); fx.collapse(b, a[1]); const c = [(b.x0 + b.x1) / 2, b.y + 3, (b.z0 + b.z1) / 2]; sfx.crumble(c, true); G.shake += clamp(1 - cam.position.distanceTo(new V3(...c)) / 60, 0, 1) * 1.4; ui.baseMap(gfx, world); }
  else if (t === 'k') { ui.feed(a[0], a[1], a[2], a[3], a[4], G.id); const r = soldiers.get(a[1]); if (r && a[1] !== G.id) sfx.cry([r.p.x, r.p.y, r.p.z], true); }
  else if (t === 'f') { const [i, o, was] = a; if (o === G.team) { ui.note(`We captured ${FLAGS[i].name}`, 'big', 3200); sfx.ui('flag'); } else if (o >= 0) { ui.note(`The enemy captured ${FLAGS[i].name}`, 'big', 3200); sfx.ui('lose'); } else if (was === G.team) ui.note(`We are losing ${FLAGS[i].name}`, '', 3000); }
  else if (t === 'j') ui.roster.set(a[0], { id: a[0], name: a[1], team: a[2], bot: a[3], xp: a[4] }); else if (t === 'l') ui.roster.delete(a[0]); else if (t === 'b') ui.roster.get(a[2]);
  else if (t === 't') { const r = soldiers.get(a[0]); if (r) sfx.shot('throw', [r.p.x, r.p.y, r.p.z]); }
}
const solids = () => { const l = []; if (G.last) for (const v of G.last.vehicles.values()) if (v.alive) l.push(v); return l; };
const carryMul = me => me.carry ? (me.carryKind === 2 ? 0.5 : 0.62) : 1;
function snapshot(s) {
  const o = s.time - now(); G.off = G.off === null ? o : o > G.off ? lerp(G.off, o, 0.25) : lerp(G.off, o, 0.01); G.snaps.push(s); if (G.snaps.length > 40) G.snaps.shift(); G.last = s; const me = s.me;
  if (G.state && !me.state) { G.state = 0; G.veh = 0; G.dv = null; G.deadPos = cam.position.clone(); $('pause').hidden = true; document.exitPointerLock?.(); }
  G.state = me.state; G.me = me; if (!me.state) return;
  while (G.pend.length && G.pend[0].seq <= me.ack) G.pend.shift();
  if (me.veh !== G.veh) { G.dv = null; if (me.veh) { G.crouch = G.prone = false; if (!me.seat) { const v = s.vehicles.get(me.veh); if (v) { G.yaw = v.yaw; G.pitch = 0; } } } G.veh = me.veh; G.vslot = 0; G.fly = !!VEHICLES[s.vehicles.get(me.veh)?.type]?.fly; } if (me.seat !== G.seat) { G.dv = null; G.seat = me.seat; }
  const sl = solids();
  if (me.v) { // driving: replay unacknowledged inputs on top of the authoritative vehicle
    const v = Object.assign(newVehicleState(s.vehicles.get(me.veh).type, 0, 0, 0, 0), me.v), ot = sl.filter(x => x.id !== me.veh); for (const i of G.pend) stepVehicle(v, i.btn, i.yaw, i.pitch, INPUT_DT, world, ot, v);
    if (G.dv) { G.err.add(new V3(G.dv.x - v.x, G.dv.y - v.y, G.dv.z - v.z)); if (G.err.length() > 6) G.err.set(0, 0, 0); G.dv = Object.assign(G.dv, v); } else { G.dv = v; G.dvPrev = { ...v }; G.err.set(0, 0, 0); } return;
  }
  if (me.veh || me.state !== 1) { Object.assign(G.b, me.b); G.prev = { ...G.b }; G.err.set(0, 0, 0); return; }
  const b = { ...me.b, st: G.b.st }; for (const i of G.pend) stepSoldier(b, i.btn, i.yaw, INPUT_DT, world, sl, carryMul(me));
  if (!G.fresh) { G.err.add(new V3(G.b.x - b.x, G.b.y - b.y, G.b.z - b.z)); if (G.err.length() > 3) G.err.set(0, 0, 0); } else { G.fresh = false; G.prev = { ...b }; } const dx = b.x - G.b.x, dy = b.y - G.b.y, dz = b.z - G.b.z; G.prev.x += dx; G.prev.y += dy; G.prev.z += dz; Object.assign(G.b, b);
  if (now() - G.lastFire > 0.7 && !G.arms.rel) { G.arms.mag = me.mag.slice(); G.arms.res = me.res.slice(); }
}

// ---- local simulation -----------------------------------------------------------------
function aim() { // third person: converge the shot on what the camera centre sees
  if (G.fly && G.dv && third() && G.ads < 0.5) { const d = dirOf(G.yaw, G.pitch), c = cam.position, h = world.raycast(c.x, c.y, c.z, ...d, 500), t = Math.max(h ? h.t : 500, 70), x = c.x + d[0] * t - G.dv.x, y = c.y + d[1] * t - G.dv.y - 0.8, z = c.z + d[2] * t - G.dv.z; return [Math.atan2(-x, -z), Math.atan2(y, Math.hypot(x, z))]; }
  if (!G.tpp || G.veh || G.ads > 0.5 && WEAPONS[G.arms.load[G.arms.slot]].scope) return [G.yaw, G.pitch]; const d = dirOf(G.yaw, G.pitch), c = cam.position, h = world.raycast(c.x, c.y, c.z, ...d, 300), t = Math.max(h ? h.t : 300, 5), x = c.x + d[0] * t - G.b.x, y = c.y + d[1] * t - G.b.y - EYE[G.b.st], z = c.z + d[2] * t - G.b.z; return [Math.atan2(-x, -z), Math.atan2(y, Math.hypot(x, z))];
}
function tick() {
  const me = G.me; if (!me) return;
  if (G.state === 2) { if (keys.has('Space')) { if ((G.give += INPUT_DT) > 1.2) { G.give = -9; send({ t: 'giveup' }); } } else G.give = 0; return; } if (G.state !== 1) return;
  const [yaw, pitch] = aim(), i = { seq: ++G.seq, btn: free() ? 0 : buttons(), yaw, pitch, slot: G.veh ? G.vslot : G.slot }; if (!G.tpp && !G.veh && G.wobble) { i.yaw = wrap(i.yaw + G.wobble[0]); i.pitch += G.wobble[1]; } G.pend.push(i); G.out.push(i); if (G.pend.length > 120) G.pend.shift(); G.btn = i.btn;
  if (G.dv) { G.dvPrev = { ...G.dv }; stepVehicle(G.dv, i.btn, yaw, pitch, INPUT_DT, world, solids().filter(v => v.id !== G.veh), G.dv); }
  else if (!me.veh) {
    G.prev = { ...G.b }; const land = stepSoldier(G.b, i.btn, i.yaw, INPUT_DT, world, solids(), carryMul(me)); if (land > 4) { G.kick -= land * 0.004; sfx.step(null, true); }
    const a = G.arms, r0 = a.rel, w = stepArms(a, i.btn, i.slot, INPUT_DT, !me.carry); if (a.rel > 0 && !r0) sfx.reload(WEAPONS[a.load[a.slot]]); if (w) fire(w, i); else if ((i.btn & B.FIRE) && !a.mag[a.slot] && !a.res[a.slot] && !G.dry) { sfx.ui('dry'); G.dry = true; } if (!(i.btn & B.FIRE)) G.dry = false;
    const sp = Math.hypot(G.b.vx, G.b.vz); G.bob += sp * INPUT_DT; if (G.b.grounded && G.bob > (sp > 5 ? 2.5 : 1.9)) { G.bob = 0; if (G.b.st < 2) sfx.step(null, sp > 5); }
  }
  if (G.out.length >= 2) { if (G.ws?.readyState === 1) G.ws.send(encodeInputs(serverNow() - INTERP, G.out)); G.out = []; }
}
function fire(w, i) {
  G.lastFire = now(); if (w.kind === 'repair') { const v = nearVeh(2.2); if (v) { const p = vm.gun.localToWorld(new V3(0, 0.03, -0.3)); for (let k = 0; k < 2; k++) fx.fire.add(G.b.x + dirOf(G.yaw, G.pitch)[0] * 1.1, G.b.y + 1.35, G.b.z + dirOf(G.yaw, G.pitch)[2] * 1.1, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, 0.3, 0.03, 0.01, '#bfe3ff', 1, 9); sfx.shot('repair'); } return; }
  sfx.shot(w.snd); if (w.kind === 'bag' || w.key === 'nade') { G.vmKick = -0.12; return; }
  const c = G.b.st === 2 ? 0.55 : G.b.st === 1 ? 0.75 : 1; G.pitch = clamp(G.pitch + w.kick * c * (0.8 + Math.random() * 0.5), -1.5, 1.5); G.yaw = wrap(G.yaw + w.kick * c * (Math.random() - 0.5) * 0.9); G.vmKick = Math.min(0.09, (G.vmKick || 0) + 0.02 + w.kick * 1.4); G.shake += w.kick * 2; if (w.key === 'sniper' || w.key === 'shotgun') sfx.ui('bolt');
  const o = [G.b.x, G.b.y + EYE[G.b.st], G.b.z], d = applySpread(dirOf(i.yaw, i.pitch), spreadOf(w, i.btn, G.b), Math.random), m = muzzle(); gfx.vmFlash.intensity = 7; if (G.tpp) fx.muzzle(...m, d); else if (vm.flash) { vm.flash.visible = true; vm.flash.rotation.z = Math.random() * 6; vm.fT = 0.035; } if (Q) fx.light(...m, 30, 10);
  if (w.kind === 'bullet') fx.shot(o, d, w, m, [...soldiers.values()].filter(s => ui.roster.get(s.id)?.team !== G.team).map(s => s.p));
}
const muzzle = () => { const r = new V3(0.13 * (1 - G.ads), -0.1, -0.8).applyQuaternion(cam.quaternion); return G.tpp ? [G.b.x + r.x, G.b.y + EYE[G.b.st] - 0.2 + r.y, G.b.z + r.z] : r.add(cam.position).toArray(); };
function nearVeh(pad) { let best = null, bd = pad; for (const v of G.last?.vehicles.values() || []) { if (v.alive !== 1) continue; const T = VEHICLES[v.type], dx = G.b.x - v.x, dz = G.b.z - v.z, c = Math.cos(v.yaw), n = Math.sin(v.yaw), d = Math.hypot(Math.max(0, Math.abs(c * dx - n * dz) - T.hw - (T.fly ? 1.5 : 0)), Math.max(0, Math.abs(n * dx + c * dz) - T.hl)); if (d < bd && Math.abs(G.b.y - v.y) < 2.5) { bd = d; best = v; } } return best; }

// ---- first-person weapon ----------------------------------------------------------------
const vm = { root: new THREE.Group(), key: null }; gfx.vm.add(vm.root);
const flashTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.translate(64, 64); for (let i = 0; i < 7; i++) { g.rotate(0.9 + Math.random() * 0.2); const k = g.createLinearGradient(0, 0, 0, 60); k.addColorStop(0, '#fff6d8'); k.addColorStop(0.4, 'rgba(255,180,80,.8)'); k.addColorStop(1, 'rgba(255,120,30,0)'); g.fillStyle = k; g.beginPath(); g.moveTo(-9, 0); g.lineTo(0, 30 + Math.random() * 32); g.lineTo(9, 0); g.fill(); } return new THREE.CanvasTexture(c); })();
function setGun(k) {
  if (vm.key === k) return; vm.key = k; vm.root.clear(); if (!k) return; vm.gun = new THREE.Mesh(gunGeo(k), gunMat(k, true)); vm.root.add(vm.gun, viewArms(G.team, k)); vm.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: flashTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); vm.flash.position.set(...GUNS[k].muzzle); vm.flash.position.z -= 0.05; vm.flash.visible = false; vm.root.add(vm.flash);
  vm.dot = null; if (GUNS[k].dot) { const d = vm.dot = new THREE.Mesh(new THREE.CircleGeometry(0.0009, 12), new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false, depthTest: false })); d.position.set(0, GUNS[k].sight, -0.12); d.renderOrder = 9; vm.root.add(d); }
}
function viewmodel(dt, w) {
  const a = G.arms, show = G.state === 1 && !G.veh && !G.tpp && !G.me.carry && !(w.scope && G.ads > 0.85); vm.root.visible = show; gfx.vmFlash.intensity *= Math.exp(-dt * 40); if (vm.fT > 0 && (vm.fT -= dt) <= 0) vm.flash.visible = false; if (!show) return; setGun(w.key);
  const g = GUNS[w.key], ads = G.ads, sp = Math.hypot(G.b.vx, G.b.vz), t = now(), m = Math.min(1, sp / 4) * (1 - ads * 0.9), run = (G.btn & B.SPRINT) && sp > 5 ? 1 : 0; vm.run = lerp(vm.run || 0, run, Math.min(1, dt * 9)); G.vmKick = (G.vmKick || 0) * Math.exp(-dt * 13);
  const rl = a.rel > 0 ? Math.sin(Math.min(1, 1 - a.rel / w.reload) * Math.PI) : 0; vm.rl = lerp(vm.rl || 0, rl, Math.min(1, dt * 12)); const sw = Math.min(1, a.sw / 0.35), ph = t * (sp > 5 ? 11 : 8);
  vm.root.scale.setScalar(g.vs || 1); vm.root.position.set(lerp(0.17, g.sx || 0, ads) + Math.sin(ph) * 0.009 * m - vm.run * 0.05, lerp(-0.2, -g.sight, ads) - Math.abs(Math.cos(ph)) * 0.011 * m - sw * 0.3 - vm.rl * 0.09 + Math.sin(t * 1.4) * 0.0018 * (1 - ads), lerp(-0.42, w.key === 'pistol' ? -0.42 : -0.24, ads) + G.vmKick); vm.root.rotation.set(G.vmKick * 0.9 * (1 - ads * 0.7) - vm.rl * 0.35 - sw * 0.6 - vm.run * 0.25, vm.run * 0.75 + vm.rl * 0.25, vm.rl * 0.5 + vm.run * 0.15); optic.value = ads > 0.8 ? g.cut || 0 : 0; if (vm.dot) vm.dot.visible = ads > 0.8; gfx.vmCam.fov = lerp(55, 42, ads); gfx.vmCam.updateProjectionMatrix();
}

// ---- remote entities ---------------------------------------------------------------------
function sample() { // snapshots surrounding the interpolation time
  const t = serverNow() - INTERP, s = G.snaps; let i = s.length - 1; while (i > 0 && s[i].time > t) i--; const a = s[i], b = s[i + 1] || a; return { a, b, k: b === a ? 0 : clamp((t - a.time) / (b.time - a.time), 0, 1) };
}
const mix = (a, b, k, ang, lin) => { const o = { ...b }; if (!a) return o; for (const f of lin) o[f] = lerp(a[f], b[f], k); for (const f of ang) o[f] = a[f] + wrap(b[f] - a[f]) * k; if (Math.abs(a.x - b.x) + Math.abs(a.z - b.z) > 12) { o.x = b.x; o.y = b.y; o.z = b.z; } return o; };
function entities(dt) {
  const { a, b, k } = sample(), me = G.me; G.view = { s: b, veh: new Map() };
  for (const [id, e] of b.vehicles) {
    let r = vehicles.get(id); const gone = !e.alive; if (r && (gone || (r.dead && e.alive === 1) || r.type !== e.type)) { gfx.scene.remove(r.m.g); vehicles.delete(id); r = null; } if (gone) continue; if (!r) { r = { m: new Vehicle(e.type, FLEET(id)), type: e.type, id }; vehicles.set(id, r); gfx.scene.add(r.m.g); }
    let v = mix(a.vehicles.get(id), e, k, ['yaw', 'pitch', 'roll', 'ty', 'tp', 'gy', 'gp'], ['x', 'y', 'z', 'speed']); if (id === G.veh && G.dv) { const f = clamp(G.acc / INPUT_DT, 0, 1), d = mix(G.dvPrev, G.dv, f, ['yaw', 'pitch', 'roll', 'ty', 'tp'], ['x', 'y', 'z', 'speed']); v = Object.assign(v, d, { x: d.x + G.err.x, y: d.y + G.err.y, z: d.z + G.err.z }); } const T = VEHICLES[e.type]; if (T.fly) { v.guns = []; for (const q of b.soldiers.values()) if (q.veh === id && T.seats[q.seat].arc) v.guns[q.seat] = q.id === G.id ? gunAim(v, T.seats[q.seat], G.yaw, G.pitch) : gunAim(v, T.seats[q.seat], q.yaw, q.pitch); }
    else if (id === G.veh && T.seats[G.seat].gun) { v.gy = G.yaw; v.gp = clamp(G.pitch, -0.35, 0.8); }
    if (e.alive === 2 && !r.dead) { r.dead = true; r.m.burnt(); } r.v = v; r.m.update(v, dt, id === G.veh && G.dv ? (G.btn & B.L ? 1 : 0) - (G.btn & B.R ? 1 : 0) : 0); G.view.veh.set(id, v);
    const hpk = e.hp / VEHICLES[e.type].hp; if (r.dead ? Math.random() < dt * 25 : hpk < 0.35 && Math.random() < dt * 9) fx.burn(v.x, v.y + (T.fly ? 2.6 : 1.4), v.z, r.dead ? 1.5 : 0.6); if (e.alive === 3) for (let i = 0; i < 2; i++) if (Math.random() < dt * 40) fx.burn(...vpoint(v, 0, 2.8, i * 3), 1.1);
    if (T.fly) { // downwash and running lights
      const h = v.y - world.height(v.x, v.z), lit = !r.dead && v.tp > 0.3, near = (v.x - cam.position.x) ** 2 + (v.z - cam.position.z) ** 2 < 40000; if (lit && near && h < 16 && Math.random() < dt * 60 * v.tp * (1 - h / 18)) fx.wash(v.x, v.y - h, v.z, T.rotor[3] * 0.55, v.tp * (1 - h / 20));
      if (lit) { r.bl = (r.bl || Math.random()) + dt; if (r.bl > 1.1) { r.bl = 0; fx.fire.add(...vpoint(v, 0, T.boxes[1][4] + 0.35, T.boxes[1][5] - 1), v.vx || 0, 0, v.vz || 0, 0.16, 0.3, 0.15, '#ff3a20', 1); } }
    } else if (Math.abs(v.speed) > 3 && Math.random() < dt * Math.abs(v.speed) * 1.3) { const p = vpoint(v, (Math.random() < 0.5 ? -1 : 1) * VEHICLES[e.type].hw * 0.85, 0, VEHICLES[e.type].hl * 0.9); fx.dust(...p, clamp(Math.abs(v.speed) / 13, 0.4, 1.3)); }
  }
  for (const [id, r] of vehicles) if (!b.vehicles.has(id)) { gfx.scene.remove(r.m.g); vehicles.delete(id); }
  const carriers = new Map(); for (const e of b.soldiers.values()) if (e.by) carriers.set(e.by, 1); for (const c of b.bodies.values()) if (c.by) carriers.set(c.by, 2);
  for (const [id, e] of b.soldiers) {
    const info = ui.roster.get(id); if (!info) continue; let r = soldiers.get(id); if (!r) { r = { id, m: new Soldier(info.team), p: { x: e.x, y: e.y, z: e.z } }; soldiers.set(id, r); gfx.scene.add(r.m.g); r.st = 0; } r.e = e; const p = mix(a.soldiers.get(id), e, k, ['yaw'], ['x', 'y', 'z', 'pitch']); let speed = Math.hypot(p.x - r.p.x, p.z - r.p.z) / Math.max(dt, 0.001); const own = id === G.id; r.p = p;
    if (own && G.state === 1 && !G.veh) { const f = clamp(G.acc / INPUT_DT, 0, 1); p.x = lerp(G.prev.x, G.b.x, f) + G.err.x; p.y = lerp(G.prev.y, G.b.y, f) + G.err.y; p.z = lerp(G.prev.z, G.b.z, f) + G.err.z; p.yaw = G.yaw; p.pitch = G.pitch; speed = Math.hypot(G.b.vx, G.b.vz); }
    let seat = null; if (e.veh) { const v = G.view.veh.get(e.veh); if (v && v.type) { const S = VEHICLES[v.type].seats[e.seat], q = vpoint(v, ...S.p); p.x = q[0]; p.y = q[1] - (S.role === 'gunner' ? 0 : 0.12); p.z = q[2]; seat = S.role === 'driver' ? 'drive' : S.role === 'gunner' ? 'gun' : 'sit'; p.yaw = S.role === 'gunner' ? v.guns?.[e.seat]?.[0] ?? v.gy : v.yaw + (S.face ? S.face * Math.PI / 2 : 0); if (S.face) p.x += 0; speed = 0; r.hide = S.hide || v.type === 'tank' && e.seat === 0; r.m.g.rotation.order = 'YXZ'; const lean = VEHICLES[v.type].fly && S.role !== 'gunner'; r.m.g.rotation.x = lean ? v.pitch : 0; r.m.g.rotation.z = lean ? v.roll : 0; } } else { r.hide = false; r.m.g.rotation.x = r.m.g.rotation.z = 0; if (e.para && !r.m.chute) r.m.g.add(r.m.chute = chute()); if (r.m.chute) r.m.chute.visible = !!e.para; }
    const g = r.m.g; g.visible = !(own && G.state === 1 && !third()) && !r.hide; g.position.set(p.x, p.y, p.z); g.rotation.y = p.yaw; const ds = g.position.distanceToSquared(cam.position); if (!g.visible || ds > 160000) continue;
    const key = WLIST[e.wid]?.key; r.m.weapon(e.veh && seat !== 'sit' ? null : GUNS[key] ? key : seat === 'sit' ? null : r.m.wid || null); if (e.by) { const c = soldiers.get(e.by); if (c) { g.position.copy(c.m.g.position); g.rotation.y = c.m.g.rotation.y; } }
    if (ds < 14400 || (r.sk = !r.sk)) r.m.pose({ speed: Math.min(8, speed), st: own && G.state === 1 ? G.b.st : e.st, down: e.down, carried: !!e.by, seat: e.down ? null : seat, pitch: p.pitch, ads: e.f & F.ADS, carry: carriers.get(id) === 1, air: e.f & F.AIR && !e.veh }, dt);
    if (!own && speed > 1.5 && !e.veh && !e.down) { r.st += speed * dt; if (r.st > 2.2) { r.st = 0; if (ds < 700) sfx.step([p.x, p.y, p.z], speed > 5); } }
  }
  for (const [id, r] of soldiers) if (!b.soldiers.has(id)) { gfx.scene.remove(r.m.g); soldiers.delete(id); }
  for (const [id, e] of b.bodies) {
    let r = bodies.get(id); if (!r) { r = { m: new Soldier(e.team), id }; bodies.set(id, r); gfx.scene.add(r.m.g); r.m.lie = 0; } const p = mix(a.bodies.get(id), e, k, ['yaw'], ['x', 'y', 'z']); r.p = p; r.e = e; if (e.veh) { const v = G.view.veh.get(e.veh); if (v) { const q = vpoint(v, ...VEHICLES[v.type].seats[e.seat].p); p.x = q[0]; p.y = q[1]; p.z = q[2]; p.yaw = v.yaw; } } r.m.g.position.set(p.x, p.y, p.z); r.m.g.rotation.y = p.yaw; if (Math.abs(r.m.lie + 1) > 0.01) r.m.pose({ speed: 0, st: 0, dead: true, pitch: 0 }, dt);
  } for (const [id, r] of bodies) if (!b.bodies.has(id)) { gfx.scene.remove(r.m.g); bodies.delete(id); }
  b.bags.forEach((e, i) => { const k2 = e.kind ? 'ammobag' : 'medbag'; let m = bags[i]; if (!m) { m = bags[i] = part(gunGeo(k2), gunMat(k2)); m.scale.setScalar(1.6); } m.bg = gunGeo(k2); m.bm = gunMat(k2); m.visible = true; m.visible = true; m.position.set(e.x, e.y + 0.18, e.z); }); for (let i = b.bags.length; i < bags.length; i++) bags[i].visible = false;
  sfx.engines([...vehicles.values()].filter(r => !r.dead && (r.m.fly ? r.v.tp > 0.04 : [...b.soldiers.values()].some(s => s.veh === r.id && !s.seat))).map(r => ({ id: r.id, p: [r.v.x, r.v.y, r.v.z], speed: r.v.speed, tank: r.type === 'tank', rpm: r.m.fly ? r.v.tp : 0, inside: r.id === G.veh, v: r.id === G.veh || !r.m.fly ? null : (r.pv ||= [r.v.x, r.v.y, r.v.z], r.vel = r.pv.map((q, i) => lerp(r.vel?.[i] || 0, clamp(([r.v.x, r.v.y, r.v.z][i] - q) / Math.max(dt, 0.001), -60, 60), 0.15)), r.pv = [r.v.x, r.v.y, r.v.z], r.vel) })));
}
const FLEET = id => id > 34 ? PADS[id - 35]?.[4] ?? -1 : id <= 11 ? 0 : id <= 22 ? 1 : -1; // paint scheme by motor pool
const third = () => { if (!G.veh) return G.tpp; const S = VEHICLES[G.view?.veh.get(G.veh)?.type]?.seats[G.seat]; return G.tpp !== (S?.role === 'driver' || !!S?.hide && !S.w); };

// ---- camera --------------------------------------------------------------------------------
function camera(dt, w) {
  const e = G.err, k = Math.exp(-dt * 11); e.multiplyScalar(k); G.shake = Math.min(1.6, G.shake) * Math.exp(-dt * 6); G.kick *= Math.exp(-dt * 9); let zoom = 1; const t = now(), me = G.me; G.wobble = null;
  const wantAds = G.state === 1 && (G.btn & B.ADS) && !free(); const canAds = G.veh ? VEHICLES[G.last.vehicles.get(G.veh)?.type]?.seats[G.seat].w : !me.carry && !G.arms.rel && !(G.arms.sw > 0) && w.zoom > 1; G.ads = clamp(G.ads + (wantAds && canAds ? dt : -dt) * (w.scope ? 4.2 : 6.5), 0, 1);
  let ry = G.yaw, rp = G.pitch, rz = 0;
  if (G.state === 1 && G.veh) {
    const v = G.view.veh.get(G.veh); if (!v) return; const T = VEHICLES[v.type], S = T.seats[G.seat], d = dirOf(G.yaw, G.pitch); if (S.w) zoom = lerp(1, WEAPONS[seatGun(S, G.vslot, false)].zoom, G.ads);
    if (third() && G.ads < 0.5) { const R = T.fly ? 18 : v.type === 'tank' ? 10.5 : v.type === 'truck' ? 11 : 8, p = [v.x, v.y + T.h + (T.fly ? 3.4 : 0.9), v.z], h = world.raycast(...p, -d[0], -d[1], -d[2], R), l = h ? Math.max(1, h.t - 0.4) : R; cam.position.set(p[0] - d[0] * l, Math.max(p[1] - d[1] * l, world.height(p[0] - d[0] * l, p[2] - d[2] * l) + 0.5), p[2] - d[2] * l); }
    else { let q; if (S.eye) q = vpoint(v, ...S.eye); else if (S.gun) q = [vpoint(v, S.gun[0], S.gun[1], S.gun[2])].map(p => [p[0] - d[0] * 0.75, p[1] + 0.2 - d[1] * 0.75, p[2] - d[2] * 0.75])[0]; else if (v.type === 'tank') q = vpoint(v, 0, 2.75, -0.4); else q = vpoint(v, S.p[0], S.p[1] + 0.95, S.p[2] - 0.12); cam.position.set(...q); if (T.fly) rz = v.roll * 0.6; }
  } else if (G.state === 1) {
    G.eyeH = lerp(G.eyeH, EYE[G.b.st], Math.min(1, dt * 10)); const f = clamp(G.acc / INPUT_DT, 0, 1), x = lerp(G.prev.x, G.b.x, f) + e.x, y = lerp(G.prev.y, G.b.y, f) + e.y + G.eyeH, z = lerp(G.prev.z, G.b.z, f) + e.z; zoom = lerp(1, w.scope ? w.scope[G.zoomI] : w.zoom, G.ads * G.ads);
    if (G.tpp && !(w.scope && G.ads > 0.5)) { const d = dirOf(G.yaw, G.pitch), R = lerp(3.1, 1.6, G.ads), s = 0.62, ox = Math.cos(G.yaw) * s, oz = -Math.sin(G.yaw) * s, hs = world.raycast(x, y + 0.1, z, ox / s, 0, oz / s, s + 0.2), sc = hs ? Math.max(0, hs.t - 0.25) / s : 1, px = x + ox * sc, pz = z + oz * sc, h = world.raycast(px, y + 0.15, pz, -d[0], -d[1], -d[2], R + 0.3), l = h ? Math.max(0.2, h.t - 0.3) : R; cam.position.set(px - d[0] * l, y + 0.15 - d[1] * l, pz - d[2] * l); }
    else { const sp = Math.hypot(G.b.vx, G.b.vz) * (1 - G.ads), ph = t * (sp > 5 ? 11 : 8); cam.position.set(x, y + Math.abs(Math.sin(ph)) * 0.011 * Math.min(sp, 6) * 0.6, z); }
    if (w.scope && G.ads > 0.6) { // scope sway; Shift holds breath while stamina lasts
      const hold = keys.has('ShiftLeft') && G.breath > 0; G.breath = clamp(G.breath + (hold ? -dt / 5 : dt / 6), hold ? 0 : -0.3, 1); const a = (hold ? 0.12 : 1) * (G.b.st === 2 ? 0.35 : G.b.st === 1 ? 0.65 : 1) * 0.0038; G.wobble = [Math.sin(t * 0.9) * a + Math.sin(t * 2.3) * a * 0.3, Math.sin(t * 1.3 + 1) * a * 0.8]; ry += G.wobble[0]; rp += G.wobble[1];
    } else G.breath = Math.min(1, G.breath + dt / 6);
  } else if (G.state === 2) { const r = soldiers.get(G.id), p = r?.p || G.b; const d = dirOf(G.yaw, clamp(G.pitch, -1.2, -0.25)), h = world.raycast(p.x, p.y + 0.9, p.z, -d[0], -d[1], -d[2], 3.4), l = h ? Math.max(0.4, h.t - 0.3) : 3.4; cam.position.set(p.x - d[0] * l, p.y + 0.9 - d[1] * l, p.z - d[2] * l); rp = clamp(G.pitch, -1.2, -0.25); }
  else { const c = G.deadPos || new V3(BASES[G.team].x, 12, 0); ry = G.yaw + t * 0.05; rp = -0.35; const d = dirOf(ry, rp); cam.position.set(c.x - d[0] * 9, Math.max(c.y + 5, world.height(c.x - d[0] * 9, c.z - d[2] * 9) + 2), c.z - d[2] * 9); }
  const sh = G.shake * G.shake * 0.05 / zoom; cam.rotation.set(rp + G.kick + (Math.random() - 0.5) * sh, ry + (Math.random() - 0.5) * sh, rz + (Math.random() - 0.5) * sh); const fv = 2 * Math.atan(Math.tan(FOV * Math.PI / 360) / zoom) * 180 / Math.PI; if (Math.abs(fv - cam.fov) > 0.01) { cam.fov = fv; cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
}

// ---- overlay: names, objectives, wounded, gun reticle ---------------------------------------
const P = new V3();
function overlay(dt) {
  const g = ui.ov, W = innerWidth, H = innerHeight; g.setTransform(ui.k, 0, 0, ui.k, 0, 0); g.clearRect(0, 0, W, H); if (!G.last || !G.playing || !$('deploy').hidden) return; g.textAlign = 'center'; g.shadowColor = '#000'; g.shadowBlur = 4;
  const pj = (x, y, z) => { P.set(x, y, z).project(cam); return P.z > 1 ? null : [(P.x + 1) / 2 * W, (1 - P.y) / 2 * H]; }, me = cam.position, sc = !$('scope').hidden;
  if (!sc) FLAGS.forEach((f, i) => { const o = G.last.flags[i].owner, d = Math.hypot(f.x - me.x, f.z - me.z), q = pj(f.x, world.height(f.x, f.z) + 11, f.z); if (!q || q[0] < 0 || q[0] > W) return; g.globalAlpha = 0.85; g.fillStyle = o < 0 ? '#e4decd' : TEAMS[o].color; g.fillRect(q[0] - 11, q[1] - 11, 22, 22); g.shadowBlur = 0; g.fillStyle = '#14150f'; g.font = '900 15px Cairo'; g.fillText(f.l, q[0], q[1] + 5); g.shadowBlur = 4; g.fillStyle = '#fff'; g.font = '600 12px Cairo'; g.fillText(Math.round(d) + ' m', q[0], q[1] + 27); });
  g.globalAlpha = 1; for (const r of soldiers.values()) {
    if (r.id === G.id || !r.e) continue; const i = ui.roster.get(r.id); if (!i || i.team !== G.team) continue; const d = Math.hypot(r.p.x - me.x, r.p.z - me.z); if (d > (r.e.down ? 130 : 90) || (r.e.veh && r.e.seat)) continue; const q = pj(r.p.x, r.p.y + (r.e.down ? 0.9 : r.e.st ? 1.6 : 2.1), r.p.z); if (!q) continue;
    if (r.e.down) { const s = 9 + Math.sin(now() * 6) * 1.5; g.fillStyle = '#ff6a4d'; g.fillRect(q[0] - s, q[1] - s / 3, s * 2, s / 1.5); g.fillRect(q[0] - s / 3, q[1] - s, s / 1.5, s * 2); g.fillStyle = '#fff'; g.font = '600 12px Cairo'; g.fillText(`${i.name} ${Math.round(d)} m`, q[0], q[1] + 24); }
    else { g.fillStyle = TEAMS[G.team].color; if (d < 45) { g.font = '600 12.5px Cairo'; g.fillText(i.name, q[0], q[1]); } else { g.beginPath(); g.moveTo(q[0] - 4, q[1] - 6); g.lineTo(q[0] + 4, q[1] - 6); g.lineTo(q[0], q[1]); g.fill(); } }
  }
  const v = G.veh && G.view.veh.get(G.veh); if (v && v.type === 'tank' && !G.seat && G.state === 1) { const c = cannonDir(v), h = world.raycast(...c.o, ...c.d, 400), t = h ? h.t : 400, q = pj(c.o[0] + c.d[0] * t, c.o[1] + c.d[1] * t, c.o[2] + c.d[2] * t); if (q) { g.strokeStyle = G.me.vcd > 0 ? '#ff8a5c' : '#b9f07c'; g.lineWidth = 2; g.beginPath(); g.arc(q[0], q[1], 13, 0, 7); g.moveTo(q[0] - 20, q[1]); g.lineTo(q[0] - 7, q[1]); g.moveTo(q[0] + 7, q[1]); g.lineTo(q[0] + 20, q[1]); g.stroke(); g.fillStyle = '#fff'; g.font = '600 13px Cairo'; g.fillText(Math.round(t) + ' m', q[0], q[1] + 32); } }
  const HS = v && VEHICLES[v.type].fly && G.state === 1 ? VEHICLES[v.type].seats[G.seat] : null;
  if (HS?.w) { // where the helicopter's gun really points, with the drop of its rounds
    const w = WEAPONS[seatGun(HS, G.vslot, crew(1))], a = gunAim(v, HS, ...(G.seat ? [G.yaw, G.pitch] : aim())), d = dirOf(...a), o = HS.fix ? [v.x, v.y + 0.8, v.z] : vpoint(v, ...HS.gun), h = world.raycast(...o, ...d, 600), t = h ? h.t : 600, q = pj(o[0] + d[0] * t, o[1] + d[1] * t - 4.9 * (w.grav ?? 1) * (t / w.speed) ** 2, o[2] + d[2] * t);
    if (q) { const R = w.kind === 'rocket' ? 17 : 11; g.strokeStyle = G.me.vcd > 0.25 && w.burst ? '#ff8a5c' : '#b9f07c'; g.lineWidth = 2; g.beginPath(); g.arc(q[0], q[1], R, 0, 7); for (const s of [-1, 1]) { g.moveTo(q[0] + s * (R + 8), q[1]); g.lineTo(q[0] + s * (R - 4), q[1]); } g.stroke(); g.fillStyle = '#fff'; g.font = '600 13px Cairo'; g.fillText((h ? Math.round(t) : '600+') + ' m', q[0], q[1] + R + 19); }
  }
  G.dirs = G.dirs.filter(q => (q.t -= dt) > 0); for (const q of G.dirs) { const a = wrap(Math.atan2(-(q.x - me.x), -(q.z - me.z)) - G.yaw); g.save(); g.translate(W / 2, H / 2); g.rotate(-a); g.globalAlpha = Math.min(1, q.t); g.strokeStyle = '#ff4a2e'; g.lineWidth = 7; g.beginPath(); g.arc(0, 0, 120, -Math.PI / 2 - 0.3, -Math.PI / 2 + 0.3); g.stroke(); g.restore(); }
}
function prompts() {
  const l = [], me = G.me, b = G.b; if (G.state !== 1) return [l, 0]; if (G.veh) { const f = G.fly && G.view?.veh.get(G.veh), hi = f ? f.y - world.height(f.x, f.z) : 0; if (f && !G.seat && hi < 3) l.push(['Space', 'Climb'], ['C', 'Descend'], ['W A S D', 'Tilt, the nose follows the mouse']); l.push(['E', hi > 6 ? 'Bail out with a parachute' : 'Get out']); if (f && G.last.vehicles.get(G.veh)?.alive === 3) return [[['E', 'Bail out!']], 0]; const any = [...G.last.soldiers.values()].some(s => s.veh === G.veh && s.down) || [...G.last.bodies.values()].some(s => s.veh === G.veh); if (any) l.push(['G', 'Unload wounded and bodies'], ['✚', 'Drive to the field hospital or a point we hold']); return [G.last.vehicles.get(G.veh)?.speed > 9 ? [] : l, 0]; }
  if (me.carry) { const v = nearVeh(2.4); if (v) l.push(['E', `Load into ${VEHICLES[v.type].name}`]); l.push(['G', me.carryKind === 2 ? 'Drop body' : 'Put down wounded']); return [l, 0]; }
  let d = null, bd = 2.3; for (const s of G.last.soldiers.values()) if (s.down && !s.by && !s.veh && ui.roster.get(s.id)?.team === G.team) { const q = Math.hypot(s.x - b.x, s.y - b.y, s.z - b.z); if (q < bd) { bd = q; d = s; } } if (d) { l.push(['E', `Hold to revive ${ui.roster.get(d.id).name}`], ['G', 'Carry wounded']); if (keys.has('KeyE')) { G.rv = (G.rv || 0) + 1 / 60 / (G.cls === 'medic' ? 1.7 : 5); } else G.rv = 0; return [l, G.rv]; } G.rv = 0;
  for (const c of G.last.bodies.values()) if (!c.by && !c.veh && Math.hypot(c.x - b.x, c.y - b.y, c.z - b.z) < 2.6) { l.push(['G', 'Drag body']); break; }
  const v = nearVeh(1.8); if (v && !(v.team === 1 - G.team && [...G.last.soldiers.values()].some(s => s.veh === v.id))) l.push(['E', `Enter ${VEHICLES[v.type].name}`]); return [l, 0];
}
function openDeploy(alive) { G.deploying = true; $('deploy').hidden = false; $('win').hidden = $('win').hidden; document.exitPointerLock?.(); keys.clear(); mouse = 0; if (alive) $('deadTxt').textContent = ''; }
function closeMap() { $('deploy').hidden = $('shop').hidden = true; G.deploying = false; lock(); }
$('go').onclick = () => { if (G.state) return closeMap(); send({ t: 'deploy', cls: ui.cls, at: ui.at }); lock(); };
$('resume').onclick = () => { $('pause').hidden = true; lock(); }; $('redeploy').onclick = () => { $('pause').hidden = true; send({ t: 'giveup', force: 1 }); };
$('sens').oninput = e => { sens = localStorage.sens = +e.target.value; }; $('vol').oninput = e => { localStorage.vol = e.target.value; sfx.volume(+e.target.value); };
$('name').value = localStorage.name || ''; document.querySelector(`[name=q][value="${Q}"]`).checked = true; for (const r of document.querySelectorAll('[name=q]')) r.onchange = () => { localStorage.q = r.value; localStorage.name = $('name').value; location.reload(); };
$('join').onsubmit = e => { e.preventDefault(); sfx.start(); localStorage.name = $('name').value.trim(); connect($('name').value.trim(), +document.querySelector('[name=team]:checked').value); };
const live = async () => { if (G.playing) return; try { const s = await (await fetch('/api/status')).json(); $('live').textContent = `Battle ${s.battle} is under way. Soldiers at the front: ${s.soldiers}, real players: ${s.humans}. Tickets: Falcon ${s.tickets[0]}, Scorpion ${s.tickets[1]}.`; } catch { $('live').textContent = 'The server is unavailable right now.'; } }; live(); setInterval(live, 5000);

function cockpit(v) { // weapon, ammunition and flight data for the vehicle panel
  if (!v || !VEHICLES[v.type].fly) return { vcd: G.me.vcd }; const S = VEHICLES[v.type].seats[G.seat], vw = seatGun(S, G.vslot, crew(1)), q = G.view?.veh.get(G.veh) || v;
  return { vw: vw || null, vcd: WEAPONS[vw]?.burst ? G.me.vcd : 0, ammo: G.me.ammo, fly: `${Math.round(Math.abs(q.speed) * 3.6)} km/h  ALT ${Math.max(0, Math.round(q.y - world.height(q.x, q.z)))} m` };
}
// ---- frame ------------------------------------------------------------------------------------
let lastT = now(), fps = 60, uiT = 0;
function frame() {
  requestAnimationFrame(frame); const t = now(), dt = Math.min(0.1, t - lastT); fps = lerp(fps, 1 / Math.max(t - lastT, 0.001), 0.05); lastT = t; const ready = G.playing && G.last;
  if (ready) {
    G.acc += dt; let n = 0; while (G.acc >= INPUT_DT && n++ < 8) { G.acc -= INPUT_DT; tick(); } if (n >= 8) G.acc = 0; const w = WEAPONS[G.arms.load[G.arms.slot]];
    if (wheel) { if (w.scope && G.ads > 0.4) G.zoomI = clamp(G.zoomI - Math.sign(wheel), 0, w.scope.length - 1); else if (G.fly) swap(); else if (!G.veh) G.slot = (G.slot + Math.sign(wheel) + 4) % 4; wheel = 0; }
    entities(dt); camera(dt, w); if (window.__game.view) { const [p, l] = window.__game.view; cam.position.set(...p); cam.lookAt(...l); cam.updateMatrixWorld(); } viewmodel(dt, w); const scope = !!w.scope && G.ads > 0.85 && G.state === 1 && !G.veh; $('scope').hidden = !scope;
    if ((uiT += dt) > 0.033) {
      const u = uiT; uiT = 0; const s = G.last, [pr, pg] = prompts(), v = G.veh && s.vehicles.get(G.veh); ui.hud({ s, me: G.me, arms: G.arms, veh: v, seat: G.seat, st: G.b.st, ...cockpit(v), spread: v ? 0.01 : spreadOf(w, G.btn || 0, G.b), prompts: pr, prog: pg, cross: G.state === 1 && !scope && (v ? VEHICLES[v.type].seats[G.seat].w : G.tpp || G.ads < 0.5) });
      const mp = v ? { id: G.id, x: v.x, z: v.z } : { id: G.id, x: cam.position.x, z: cam.position.z }; ui.mini(s, mp, G.yaw); ui.compass(G.yaw); if (!$('deploy').hidden) { ui.big(s, mp, t); const b = $('go'); b.disabled = !G.state && G.me.respawn > 0; b.textContent = G.state ? 'Back to the fight' : G.me.respawn > 0 ? `Deploying in ${G.me.respawn}` : 'Deploy now'; } overlay(u);
      G.hurtA = Math.max(0, G.hurtA - u * 0.7); $('hurt').style.opacity = Math.max(G.hurtA, G.state === 2 ? 0.75 : G.state === 1 && G.me.hp < 35 ? 0.3 : 0); if (G.state && (G.me.hp < 30 || G.state === 2) && t - (G.hb || 0) > 0.95) { G.hb = t; sfx.ui('heart'); }
      $('netinfo').textContent = `${Math.round(fps)} FPS  ${Math.round(G.ping)} ms`; if (scope) { const d = dirOf(G.yaw + (G.wobble?.[0] || 0), G.pitch + (G.wobble?.[1] || 0)), h = world.raycast(cam.position.x, cam.position.y, cam.position.z, ...d, 800); $('scopeInfo').textContent = `${w.scope[G.zoomI]}x  ${h ? Math.round(h.t) + ' m' : '---'}`; }
    }
  } else { const a = t * 0.03, x = Math.cos(a) * 95, z = Math.sin(a) * 95; cam.position.set(x, 27, z); cam.lookAt(0, 6, 0); cam.fov = 60; cam.updateProjectionMatrix(); vm.root.visible = false; ui.ov.clearRect(0, 0, 9999, 9999); if (Math.random() < dt * 14) { const b = world.buildings[(t / 9 | 0) % 5 * 5]; fx.burn((b.x0 + b.x1) / 2, b.y + b.H * b.floors, (b.z0 + b.z1) / 2, 2.4); } }
  sfx.pos = cam.position; sfx.yaw = cam.rotation.y; gfx.updateFlags(G.last?.flags, t); fx.step(dt); gfx.follow(cam.position); cam.updateMatrixWorld(); gfx.gather(vehicles.values(), soldiers.values(), bodies.values(), bags); gfx.draw(vm.root.visible);
}
$('play').disabled = false; $('play').textContent = 'Join the war';
frame();
