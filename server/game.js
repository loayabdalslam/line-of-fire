// Authoritative war simulation. Never stops: empty seats are filled by AI soldiers,
// and when one side runs out of tickets the next battle starts on the spot.
import {
  TICK, INPUT_DT, HALF, SNAP_EVERY, GRAV, B, WEAPONS, WLIST, CLASSES, CLIST, VEHICLES, PADS, FLAGS, FLAG_R, AID_R, BASES, TICKETS, SHOP, canCarry,
  BLEED_TIME, EYE, HEIGHT, clamp, wrap, dirOf, rankOf,
} from '../shared/config.js';
import { World } from '../shared/world.js';
import { newBody, stepSoldier, stepVehicle, settle, newVehicleState, vpoint, vlocal, cannonDir, seatGun, gunAim, newArms, stepArms, applySpread, spreadOf } from '../shared/sim.js';
import { encodeShared, encodeSnapshot } from '../shared/protocol.js';
import { BotBrain, botName } from './bots.js';
import { Nav } from './nav.js';

const DT = 1 / TICK, BIG = new Set(['sniper', 'hmg', 'barrett', 'yak']);
const PER_TEAM = Math.min(40, +(process.env.TEAM_SIZE || 32));
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;

const VSPAWNS = [];
BASES.forEach((b, t) => {
  const s = t ? -1 : 1;
  [['tank', 2, -8], ['tank', 2, 8], ['tank', 12, 0], ['jeep', 12, -22], ['jeep', 12, 22], ['jeep', 20, -12], ['jeep', 20, 12], ['truck', -4, 26], ['truck', 6, 29], ['amb', -4, -26], ['amb', 6, -29]].forEach(([type, x, z]) => VSPAWNS.push({ type, x: b.x + x * s, z: b.z + z * s, yaw: b.yaw, team: t }));
});
for (const [type, x, z, yaw] of [['jeep', -348, 316, 1.57], ['jeep', 348, -316, -1.57], ['truck', -412, -276, 1.57], ['truck', 412, 276, -1.57], ['amb', 9, 9, 0], ['tank', -9, -9, 0], ['jeep', -604, -6, 1.57], ['jeep', 604, 6, -1.57], ['tank', 14, -548, 0], ['tank', -14, 548, 3.14], ['jeep', -16, -546, 0], ['jeep', 16, 546, 3.14]]) VSPAWNS.push({ type, x, z, yaw, team: -1 });
for (const [type, x, z, yaw, team] of PADS) VSPAWNS.push({ type, x, z, yaw, team });

export class Game {
  constructor(store) {
    this.store = store;
    this.world = new World();
    this.nav = new Nav(this.world);
    this.time = store.data.time || 0;       // war clock: survives restarts
    this.tick = 0; this.ids = 1;
    this.soldiers = new Map(); this.bodies = []; this.bags = []; this.bullets = []; this.shells = []; this.ev = [];
    this.flags = FLAGS.map(f => ({ owner: -1, prog: 0, x: f.x, z: f.z, y: this.world.height(f.x, f.z) }));
    this.tickets = [TICKETS, TICKETS];
    this.battle = store.data.battle || 1; this.wins = store.data.wins || [0, 0]; this.battleStart = this.time; this.kills = store.data.kills || 0;
    this.pause = 0;
    this.vehicles = VSPAWNS.map((s, i) => {
      const v = newVehicleState(s.type, s.x, this.world.height(s.x, s.z), s.z, s.yaw); v.z = s.z;
      return Object.assign(v, { id: i + 1, sp: s });
    });
    for (const v of this.vehicles) this.resetVehicle(v);
    const sv = store.data.save; this.mapId = `${HALF}-${this.world.pieces.length}`;
    if (sv && sv.map === this.mapId) { // ruins only fit the map they were made on
      this.world.applyDead(sv.dead || []); this.tickets = sv.tickets; this.battleStart = sv.battleStart;
      sv.flags.forEach((f, i) => Object.assign(this.flags[i], f));
    }
    this.balance();
  }
  save() {
    Object.assign(this.store.data, {
      time: this.time, battle: this.battle, wins: this.wins, kills: this.kills,
      save: { map: this.mapId, dead: this.world.deadList(), tickets: this.tickets, battleStart: this.battleStart, flags: this.flags.map(f => ({ owner: f.owner, prog: f.prog })) },
    });
    this.store.save();
  }
  get aliveVehicles() { return this._av; }
  emit(...e) { this.ev.push(e); }
  send(s, m) { if (s.ws && s.ws.readyState === 1) s.ws.send(JSON.stringify(m)); }
  broadcast(m) { const t = JSON.stringify(m); for (const s of this.soldiers.values()) if (s.ws && s.ws.readyState === 1) s.ws.send(t); }

  // ---- roster ---------------------------------------------------------------
  makeSoldier(name, team, bot) {
    let id; do { id = this.ids = this.ids % 60000 + 1; } while (this.soldiers.has(id));
    const s = {
      id, name, team, bot, cls: 'assault', state: 0, hp: 0, b: newBody(), yaw: 0, pitch: 0, btn: 0, arms: newArms('assault'), wid: 0, ack: 0, queue: [], credit: 0.2, rewind: 0,
      hist: [], veh: null, seat: 0, carry: null, carriedBy: null, bleed: 0, respawn: 0, revive: 0, hurtT: -99, fireT: 0, usedEdge: false,
      score: 0, k: 0, d: 0, rv: 0, tr: 0,
    };
    this.soldiers.set(id, s);
    this.emit('j', id, name, team, bot ? 1 : 0, s.xp || 0);
    return s;
  }
  removeSoldier(s) {
    if (s.state) this.release(s);
    this.soldiers.delete(s.id); this.emit('l', s.id);
  }
  balance() {
    for (const t of [0, 1]) {
      const all = [...this.soldiers.values()].filter(s => s.team === t), bots = all.filter(s => s.bot);
      let n = all.length;
      while (n < PER_TEAM) { const s = this.makeSoldier(botName(t), t, true); s.brain = new BotBrain(this, s); s.respawn = this.time + Math.random() * 4; n++; }
      bots.sort((a, b) => a.state - b.state);
      while (n > PER_TEAM && bots.length) { this.removeSoldier(bots.shift()); n--; }
    }
  }
  join(ws, name, team, token) {
    const c = [0, 0]; for (const s of this.soldiers.values()) if (!s.bot) c[s.team]++;
    if (team !== 0 && team !== 1 || c[team] > c[1 - team] + 1) team = c[0] < c[1] ? 0 : c[1] < c[0] ? 1 : (this.tickets[0] <= this.tickets[1] ? 0 : 1);
    const s = this.makeSoldier(name, team, false);
    s.ws = ws; s.token = token; s.prof = this.store.profile(token, name); s.xp = s.prof.xp;
    this.ev[this.ev.length - 1][5] = s.xp;
    this.balance();
    this.send(s, {
      t: 'hi', id: s.id, team, time: this.time, dead: this.world.deadList(), battle: this.battle, wins: this.wins, kills: this.kills, start: this.battleStart, prof: s.prof,
      roster: [...this.soldiers.values()].map(o => [o.id, o.name, o.team, o.bot ? 1 : 0, o.xp || 0]), sb: this.board(),
    });
    this.broadcast({ t: 'msg', text: `${name} joined the front`, team });
    return s;
  }
  leave(s) { this.removeSoldier(s); this.balance(); }
  board() { return [...this.soldiers.values()].map(s => [s.id, s.score, s.k, s.d, s.rv + s.tr]); }
  award(s, n, why) {
    if (!s) return;
    s.score += n;
    if (s.prof) { const r = rankOf(s.prof.xp); s.prof.xp += n; s.prof.cash = (s.prof.cash || 0) + n; s.xp = s.prof.xp; this.send(s, { t: 'xp', n, why, xp: s.xp, cash: s.prof.cash }); if (rankOf(s.xp) > r) this.send(s, { t: 'rank', r: rankOf(s.xp) }); }
  }

  // ---- armoury ---------------------------------------------------------------
  // The client only asks; price, class and ownership are checked here.
  buy(s, k) {
    const w = SHOP.find(w => w.key === k), p = s.prof; if (!w || !p) return false; p.own ||= []; p.eq ||= {};
    if (p.own.includes(k) || (p.cash || 0) < w.price) { this.shop(s); return false; }
    p.cash -= w.price; p.own.push(k); this.shop(s); this.store.save(); return true;
  }
  equip(s, cls, k) { const p = s.prof; if (!p || !CLASSES[cls]) return false; p.eq ||= {}; if (!canCarry(cls, k, p.own)) return false; p.eq[cls] = k; this.shop(s); return true; }
  shop(s) { const p = s.prof; this.send(s, { t: 'shop', cash: p.cash || 0, own: p.own || [], eq: p.eq || {} }); }

  // ---- deployment -------------------------------------------------------------
  spawnPoint(team, where) {
    const f = this.flags[where];
    const c = f && f.owner === team ? f : BASES[team], rMin = c === f ? 13 : 3, rMax = c === f ? 34 : 14;
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * 6.283, r = rMin + Math.random() * (rMax - rMin), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      if (!this.world.free(x, z, x, z, 1)) continue;
      const h = this.world.height(x, z); let ok = Math.abs(this.world.ground(x, z, h + 3, 0.5, 0.5) - h) < 0.1;
      this.world.near(x, z, 1, e => { if (x > e.x0 - 0.6 && x < e.x1 + 0.6 && z > e.z0 - 0.6 && z < e.z1 + 0.6) ok = false; });
      if (ok) return { x, z, y: h };
    }
    return { x: BASES[team].x, z: BASES[team].z, y: this.world.height(BASES[team].x, BASES[team].z) };
  }
  deploy(s, cls, where) {
    if (s.state !== 0 || this.time < s.respawn || !CLASSES[cls]) return false;
    const p = this.spawnPoint(s.team, where);
    const pr = s.bot ? (Math.random() < 0.45 ? this.botGun(cls) : null) : s.prof?.eq?.[cls]; s.cls = cls; s.arms = newArms(cls, pr && (s.bot || canCarry(cls, pr, s.prof.own)) ? pr : undefined); s.b = Object.assign(newBody(), p); s.hp = 100; s.state = 1; s.veh = null; s.carry = s.carriedBy = null; s.btn = 0; s.queue.length = 0; s.hist.length = 0;
    s.protect = this.time + 3; s.revive = 0;
    let best = this.flags[0], bd = 1e9; for (const f of this.flags) { const d = Math.hypot(f.x - p.x, f.z - p.z) + (f.owner === s.team ? 200 : 0); if (d < bd) { bd = d; best = f; } }
    s.yaw = Math.atan2(-(best.x - p.x), -(best.z - p.z)); s.pitch = 0;
    this.emit('sp', s.id, CLASSES[cls].id);
    this.send(s, { t: 'spawn', cls, yaw: s.yaw, main: s.arms.load[0] });
    return true;
  }
  botGun(cls) { const l = SHOP.filter(w => w.for.includes(cls) && w.price < 4000); return l.length ? l[(Math.random() * l.length) | 0].key : null; }
  resetVehicle(v) {
    const s = v.sp;
    Object.assign(v, newVehicleState(s.type, s.x, this.world.height(s.x, s.z), s.z, s.yaw));
    Object.assign(v, { alive: true, wreck: false, hp: VEHICLES[s.type].hp, team: s.team, seats: VEHICLES[s.type].seats.map(() => null), cd: VEHICLES[s.type].seats.map(() => 0), idle: 0, lastBy: null, lastBy2: null, quiet: 0, impact: 0, impT: 0, touch: 0, ammo: VEHICLES[s.type].seats[0].w === 'hydra' ? WEAPONS.hydra.burst : 0, reT: 0, wk: null });
  }

  // ---- main loop ----------------------------------------------------------------
  step() {
    this.tick++; this.time += DT;
    this._av = this.vehicles.filter(v => v.alive || v.wreck);
    if (this.pause > 0 && (this.pause -= DT) <= 0) this.newBattle();
    for (const v of this.vehicles) { v.stepped = false; for (let i = 0; i < v.cd.length; i++) v.cd[i] -= DT; }
    for (const s of this.soldiers.values()) {
      if (s.bot) {
        const inp = s.brain.think(DT);
        if (inp && s.state === 1) this.input(s, inp, DT);
      } else {
        s.credit = Math.min(0.6, s.credit + DT * 1.03);
        while (s.queue.length && s.credit >= INPUT_DT) { const i = s.queue.shift(); s.credit -= INPUT_DT; s.ack = i.seq; this.input(s, i, INPUT_DT); }
        if (s.queue.length > 90) s.queue.splice(0, s.queue.length - 30);
      }
      this.upkeep(s);
    }
    for (const v of this.vehicles) this.stepVeh(v);
    this.stepBodies();
    for (const s of this.soldiers.values()) if (s.state) {
      if (s.veh) this.seatPos(s, s.veh, s.seat); else if (s.carriedBy) this.carryPos(s, s.carriedBy, false);
      s.hist.push({ t: this.time, x: s.b.x, y: s.b.y, z: s.b.z, st: s.state === 2 ? 2 : s.b.st }); if (s.hist.length > 20) s.hist.shift();
    }
    this.stepBullets(); this.stepShells();
    if (this.tick % 15 === 0) { this.stepBags(); this.stepAid(); }
    if (this.tick % 6 === 0) this.stepFlags(DT * 6);
    if (this.tick % 60 === 0) this.broadcast({ t: 'sb', s: this.board() });
    if (this.ev.length) { this.broadcast({ t: 'e', e: this.ev }); this.ev = []; }
    if (this.tick % SNAP_EVERY === 0) {
      let sh = null;
      for (const s of this.soldiers.values()) if (s.ws && s.ws.readyState === 1 && s.ws.bufferedAmount < 200000) s.ws.send(encodeSnapshot(this, s, sh ||= encodeShared(this)));
    }
  }

  // One input step of one soldier (human or AI)
  input(s, i, dt) {
    const prev = s.btn; s.btn = i.btn; s.yaw = i.yaw; s.pitch = i.pitch;
    if (s.state !== 1) return;
    const edge = s.btn & ~prev;
    if (edge & B.USE) this.use(s);
    if (edge & B.CARRY) this.toggleCarry(s);
    if (s.veh) {
      const v = s.veh, seat = VEHICLES[v.type].seats[s.seat];
      if (seat.role === 'driver') { v.on = 1; this.crush(v, stepVehicle(v, s.btn, s.yaw, s.pitch, dt, this.world, this._av, v), s); v.stepped = true; }
      if (seat.arc) { [v.gy, v.gp] = gunAim(v, seat, s.yaw, s.pitch); } else if (seat.gun) { v.gy = wrap(s.yaw); v.gp = clamp(s.pitch, -0.35, 0.8); }
      const wk = seatGun(seat, i.slot, v.seats[1]); s.wid = wk ? WEAPONS[wk].id : 255;
      if (wk && (s.btn & B.FIRE) && v.cd[s.seat] <= 0 && this.pause <= 0 && !v.fall) this.fireMounted(s, v, seat, wk);
      return;
    }
    const land = stepSoldier(s.b, s.btn, s.yaw, dt, this.world, this._av, s.carry ? (s.carry.corpse ? 0.5 : 0.62) : 1);
    if (land > 10) this.damage(s, (land - 10) * 14, null, 'fall');
    // hold to revive
    if ((s.btn & B.USE) && !s.used) {
      const t = this.nearestDown(s, 2.3);
      if (t) { t.reviver = s; t.revT = this.time + 0.15; t.revive += dt / (s.cls === 'medic' ? 1.7 : 5); if (t.revive >= 1) this.reviveUp(t, s, s.cls === 'medic' ? 80 : 45, 'Revived a teammate'); return; }
    }
    if (!(s.btn & B.USE)) s.used = false;
    const w = stepArms(s.arms, s.btn, i.slot, dt, !s.carry && this.pause <= 0);
    s.wid = WEAPONS[s.arms.load[s.arms.slot]].id;
    if (w) this.fire(s, w);
  }
  upkeep(s) {
    if (s.state === 1) {
      if (s.hp < 100 && this.time - s.hurtT > 9) s.hp = Math.min(100, s.hp + 7 * DT);
      if (s.carry && (s.carry.carriedBy !== s)) s.carry = null;
    } else if (s.state === 2) {
      if (!(s.revT > this.time)) s.revive = Math.max(0, s.revive - DT);
      const k = s.veh && VEHICLES[s.veh.type].medical ? 0 : s.veh || s.carriedBy ? 0.4 : s.revT > this.time ? 0 : 1;
      s.bleed -= DT * k;
      if (s.bleed <= 0) this.die(s, null, 'bleed');
      else if (!s.veh && !s.carriedBy) { s.b.vx = s.b.vz = 0; const g = this.world.ground(s.b.x, s.b.z, s.b.y); s.b.y = Math.max(g, s.b.y - 6 * DT); }
    }
  }

  // ---- interaction ------------------------------------------------------------
  nearestDown(s, r) {
    let best = null; for (const t of this.soldiers.values()) if (t.state === 2 && t.team === s.team && !t.carriedBy && !t.veh) { const d = Math.hypot(t.b.x - s.b.x, t.b.y - s.b.y, t.b.z - s.b.z); if (d < r) { r = d; best = t; } } return best;
  }
  nearestVehicle(s, pad) {
    let best = null, bd = 1e9;
    for (const v of this.vehicles) if (v.alive && !v.fall) {
      const T = VEHICLES[v.type], dx = s.b.x - v.x, dz = s.b.z - v.z, c = Math.cos(v.yaw), n = Math.sin(v.yaw);
      const d = Math.hypot(Math.max(0, Math.abs(c * dx - n * dz) - T.hw - (T.fly ? 1.5 : 0)), Math.max(0, Math.abs(n * dx + c * dz) - T.hl));
      if (d < pad && d < bd && Math.abs(s.b.y - v.y) < 2.5 && !v.seats.some(o => o && !o.corpse && o.team !== s.team)) { bd = d; best = v; }
    }
    return best;
  }
  use(s) {
    if (s.veh) { s.used = true; return this.exitVehicle(s); }
    if (s.carry) {
      const v = this.nearestVehicle(s, 2.4);
      if (v) { for (let i = v.seats.length - 1; i > 0; i--) if (!v.seats[i]) { const c = s.carry; s.carry = null; c.carriedBy = null; c.veh = v; c.seat = i; v.seats[i] = c; c.savior = s; s.used = true; this.award(s, 25, 'Loaded into vehicle'); return; } }
      return;
    }
    if (this.nearestDown(s, 2.3)) return;
    const v = this.nearestVehicle(s, 1.8);
    if (v) { const i = v.seats.indexOf(null); if (i >= 0) { s.used = true; this.enterVehicle(s, v, i); } }
  }
  enterVehicle(s, v, i) { v.seats[i] = s; v.team = s.team; v.lastBy = s; s.veh = v; s.seat = i; s.b.st = 0; s.b.vx = s.b.vy = s.b.vz = 0; s.arms.rel = 0; v.idle = 0; if (i && VEHICLES[v.type].seats[i].gun) { v.gy = s.yaw; } }
  seatPos(s, v, i) { const T = VEHICLES[v.type].seats[i], p = vpoint(v, ...T.p); s.b.x = p[0]; s.b.y = p[1]; s.b.z = p[2]; s.b.vx = s.b.vy = s.b.vz = 0; s.b.grounded = true; s.b.st = T.role === 'gunner' ? 0 : 1; }
  exitVehicle(o) {
    const v = o.veh, T = VEHICLES[v.type], b = o.corpse ? o : o.b; v.seats[o.seat] = null; o.veh = null;
    const opts = [[-T.hw - 0.7, 0], [T.hw + 0.7, 0], [0, T.hl + 0.8], [-T.hw - 0.7, T.hl * 0.6], [T.hw + 0.7, T.hl * 0.6], [0, -T.hl - 0.8]];
    if (o.corpse || o.state === 2) opts.unshift([(o.seat % 3 - 1) * 0.9, T.hl + 1]);
    if (T.fly && v.agl > 2.5) { // out of the side door: a canopy opens when there is room for it
      const q = vpoint(v, (o.seat & 1 ? 1 : -1) * (T.hw + 0.6), 0.6, 0.3); b.x = q[0]; b.y = q[1]; b.z = q[2];
      if (!o.corpse) { b.vx = v.vx; b.vy = Math.max(v.vy, -12); b.vz = v.vz; b.st = 0; b.grounded = false; b.para = o.state === 1 && v.agl > 6; }
      if (!v.seats.some(x => x)) v.team = v.sp.team; return;
    }
    let p = null;
    for (const [x, z] of opts) {
      const q = vpoint(v, x, 0.3, z), g = this.world.ground(q[0], q[2], v.y + 0.6, 0.6); let ok = Math.abs(g - v.y) < 2;
      this.world.near(q[0], q[2], 0.5, e => { if (!e.ramp && q[0] > e.x0 - 0.36 && q[0] < e.x1 + 0.36 && q[2] > e.z0 - 0.36 && q[2] < e.z1 + 0.36 && e.y1 > g + 0.5 && e.y0 < g + 1.7) ok = false; });
      p = [q[0], g, q[2]]; if (ok) break;
    }
    b.x = p[0]; b.y = p[1]; b.z = p[2]; if (!o.corpse) { b.vx = b.vy = b.vz = 0; b.st = 0; }
    if (!v.seats.some(x => x)) v.team = v.sp.team;
  }
  seat(s, n) { const v = s.veh; if (s.state !== 1 || !v || !Number.isInteger(n) || n < 0 || n >= v.seats.length || v.seats[n]) return; v.seats[s.seat] = null; v.seats[n] = s; s.seat = n; }
  toggleCarry(s) {
    if (s.veh) { for (const o of [...s.veh.seats]) if (o && (o.corpse || o.state === 2)) { o.savior = s; this.exitVehicle(o); } return; }
    if (s.carry) { const c = s.carry; s.carry = null; c.carriedBy = null; const b = c.corpse ? c : c.b; b.y = this.world.ground(b.x, b.z, s.b.y + 0.2); return; }
    let best = this.nearestDown(s, 2.4), bd = 2.6;
    if (!best) for (const c of this.bodies) if (!c.carriedBy && !c.veh) { const d = Math.hypot(c.x - s.b.x, c.y - s.b.y, c.z - s.b.z); if (d < bd) { bd = d; best = c; } }
    if (best) { s.carry = best; best.carriedBy = s; best.savior = s; s.arms.rel = 0; }
  }
  carryPos(o, s, drag) {
    const f = drag ? -1.0 : 0, b = o.corpse ? o : o.b; const x = s.b.x - Math.sin(s.yaw) * f, z = s.b.z - Math.cos(s.yaw) * f;
    b.x = x; b.z = z; b.y = drag ? this.world.ground(x, z, s.b.y + 0.3) : s.b.y + (s.b.st === 0 ? 1.35 : 0.8); if (o.corpse) o.yaw = s.yaw + Math.PI; else o.yaw = s.yaw;
  }
  reviveUp(t, by, hp, why) {
    if (t.veh) this.exitVehicle(t);
    if (t.carriedBy) { const c = t.carriedBy; t.carriedBy = null; c.carry = null; t.b.y = this.world.ground(t.b.x, t.b.z, c.b.y + 0.2); }
    t.state = 1; t.hp = hp; t.revive = 0; t.b.st = 0; t.b.vy = 0; t.btn = 0; t.hurtT = this.time; t.protect = this.time + 1;
    if (by && by !== t) { by.rv++; if (by.prof) by.prof.revives++; this.award(by, 100, why); }
    this.emit('r', t.id, by ? by.id : 0); this.send(t, { t: 'up', by: by ? by.name : '' });
  }
  // Delivering wounded / fallen to a field hospital (base, or any flag we hold)
  aidZone(team, x, z) {
    if (Math.hypot(x - BASES[team].aid[0], z - BASES[team].aid[1]) < AID_R) return true;
    return this.flags.some(f => f.owner === team && Math.hypot(x - f.x, z - f.z) < 9);
  }
  stepAid() {
    for (const t of this.soldiers.values()) if (t.state === 2 && (t.carriedBy || (t.veh && Math.abs(t.veh.speed) < 4 && t.veh.agl < 2)) && this.aidZone(t.team, t.b.x, t.b.z)) {
      const by = t.carriedBy || t.veh.seats[0] || t.savior; if (by) by.tr++; this.reviveUp(t, by && by.state === 1 ? by : t.savior, 100, 'Wounded taken to hospital'); if (by) this.award(by, 80, 'Medical evacuation');
    }
    for (const c of [...this.bodies]) if ((c.carriedBy || (c.veh && Math.abs(c.veh.speed) < 4 && c.veh.agl < 2)) && !c.done) {
      const by = c.carriedBy || (c.veh && c.veh.seats[0]) || c.savior;
      if (!by || by.corpse || by.state !== 1 || !this.aidZone(by.team, c.x, c.z)) continue;
      c.done = true; this.dropBody(c); by.tr++;
      if (c.team === by.team) { this.tickets[by.team]++; this.award(by, 120, 'Fallen comrade recovered, +1 ticket'); } else this.award(by, 60, 'Enemy body delivered');
    }
    for (const v of this.vehicles) if (v.alive && VEHICLES[v.type].medical && v.seats.some(o => o && !o.corpse && o.state === 1))
      for (const s of this.soldiers.values()) if (s.state === 1 && s.team === v.team && s.hp < 100 && Math.hypot(s.b.x - v.x, s.b.z - v.z) < 8) s.hp = Math.min(100, s.hp + 5);
  }
  dropBody(c) { if (c.veh) c.veh.seats[c.seat] = null; if (c.carriedBy) c.carriedBy.carry = null; c.veh = c.carriedBy = null; const i = this.bodies.indexOf(c); if (i >= 0) this.bodies.splice(i, 1); }
  stepBodies() {
    for (const c of [...this.bodies]) {
      if (c.veh) { const p = vpoint(c.veh, ...VEHICLES[c.veh.type].seats[c.seat].p); c.x = p[0]; c.y = p[1]; c.z = p[2]; c.yaw = c.veh.yaw; }
      else if (c.carriedBy) this.carryPos(c, c.carriedBy, true);
      else { const g = this.world.ground(c.x, c.z, c.y); c.y = Math.max(g, c.y - 6 * DT); if (this.time > c.until) this.dropBody(c); }
    }
  }
  stepBags() {
    this.bags = this.bags.filter(b => b.until > this.time);
    for (const b of this.bags) for (const s of this.soldiers.values()) if (s.state === 1 && s.team === b.team && !s.veh && Math.hypot(s.b.x - b.x, s.b.z - b.z) < 4.5 && Math.abs(s.b.y - b.y) < 3) {
      if (b.kind === 0) { if (s.hp < 100) { s.hp = Math.min(100, s.hp + 9); b.used = (b.used || 0) + 9; if (b.used > 60) { b.used = 0; if (b.by !== s) this.award(b.by, 20, 'Healed a teammate'); } } }
      else if (this.tick % 60 === 0) this.resupply(s, b.by);
    }
    if (this.tick % 60 === 0) for (const s of this.soldiers.values()) if (s.state === 1 && !s.veh && Math.hypot(s.b.x - BASES[s.team].x, s.b.z - BASES[s.team].z) < 40) this.resupply(s);
  }
  resupply(s, by) {
    let any = false; s.arms.load.forEach((k, i) => { const w = WEAPONS[k]; if (w.kind !== 'repair' && s.arms.res[i] < w.res) { s.arms.res[i] = Math.min(w.res, s.arms.res[i] + Math.max(1, w.mag > 1 ? w.mag : 1)); any = true; } });
    if (any && by && by !== s) this.award(by, 10, 'Ammo resupply');
  }

  // ---- shooting -----------------------------------------------------------------
  eye(s) { return [s.b.x, s.b.y + EYE[s.b.st], s.b.z]; }
  shotEv(s, w, o, d) { this.emit('s', s.id, w.id, r2(o[0]), r2(o[1]), r2(o[2]), r3(d[0]), r3(d[1]), r3(d[2])); s.fireT = this.time + 0.12; s.protect = 0; }
  fire(s, w) {
    const o = this.eye(s), d0 = dirOf(s.yaw, s.pitch);
    if (w.kind === 'bag') {
      const q = this.world.raycast(o[0], o[1], o[2], d0[0], 0, d0[2], 1.6), l = q ? q.t - 0.3 : 1.5, x = o[0] + d0[0] * l, z = o[2] + d0[2] * l;
      const mine = this.bags.filter(b => b.by === s && b.kind === w.bag); if (mine.length > 1) mine[0].until = 0;
      this.bags.push({ kind: w.bag, x, z, y: this.world.ground(x, z, s.b.y + 0.5), team: s.team, by: s, until: this.time + 50 }); this.emit('t', s.id); return;
    }
    if (w.kind === 'repair') {
      const v = this.nearestVehicle(s, 2.2); if (!v) return;
      const m = VEHICLES[v.type].hp; if (v.hp < m) { v.hp = Math.min(m, v.hp + 5); s.fixed = (s.fixed || 0) + 5; s.fireT = this.time + 0.2; if (s.fixed >= 150) { s.fixed = 0; this.award(s, 40, 'Vehicle repaired'); } } return;
    }
    const d = applySpread(d0, spreadOf(w, s.btn, s.b), Math.random);
    this.shotEv(s, w, o, d); this.launch(s, w, o, d);
  }
  fireMounted(s, v, seat, wk = seat.w) {
    const w = WEAPONS[wk]; let o, d; if (w.burst) { if (v.ammo <= 0) return; if (!--v.ammo) v.reT = this.time + w.reload; } v.cd[s.seat] = 60 / w.rpm;
    if (seat.fix || seat.arc) {
      const m = seat.fix ? (wk === seat.w2 ? seat.fix2 : seat.fix) : null, l = 1.2; d = dirOf(...gunAim(v, seat, s.yaw, s.pitch)); o = vpoint(v, ...(m ? m[v.side = ((v.side || 0) + 1) % m.length] : seat.gun)); o = [o[0] + d[0] * l, o[1] + d[1] * l, o[2] + d[2] * l];
    } else if (seat.w === 'cannon') { const c = cannonDir(v); o = c.o; d = c.d; } else { o = vpoint(v, ...seat.gun); d = dirOf(v.gy, v.gp); o = [o[0] + d[0] * 1.1, o[1] + d[1] * 1.1, o[2] + d[2] * 1.1]; }
    d = applySpread(d, seat.fix || seat.arc ? (s.btn & B.ADS ? w.ads : w.spread) : w.spread, Math.random); this.shotEv(s, w, o, d); this.launch(s, w, o, d, v);
  }
  launch(s, w, o, d, v) {
    if (w.kind === 'bullet') for (let i = w.pellets || 1; i--;) { if (w.pellets && i) { const e = applySpread(d, w.ads, Math.random); this.bullets.push({ x: o[0], y: o[1], z: o[2], vx: e[0] * w.speed, vy: e[1] * w.speed, vz: e[2] * w.speed, s, w, rew: s.bot ? 0 : s.rewind, dist: 0, life: 1.6 }); } else this.bullets.push({ x: o[0], y: o[1], z: o[2], vx: d[0] * w.speed, vy: d[1] * w.speed, vz: d[2] * w.speed, s, w, rew: s.bot ? 0 : s.rewind, dist: 0, life: 1.6 }); }
    else {
      const id = this.pid = (this.pid || 0) % 65000 + 1, up = w.key === 'nade' ? 3 : 0;
      const p = { id, x: o[0], y: o[1], z: o[2], vx: d[0] * w.speed + (v?.vx || 0), vy: d[1] * w.speed + up + (v?.vy || 0), vz: d[2] * w.speed + (v?.vz || 0), s, w, life: w.fuse || 7, rew: 0 };
      this.shells.push(p); this.emit('p', id, w.id, s.id, r2(p.x), r2(p.y), r2(p.z), r2(p.vx), r2(p.vy), r2(p.vz));
    }
  }
  // Nearest thing along a flight segment: {t (m), p|s|v, head}
  trace(q, len, dx, dy, dz) {
    let best = this.world.raycast(q.x, q.y, q.z, dx, dy, dz, len), t = best ? best.t : len, res = best;
    const at = this.time - q.rew;
    for (const v of this._av) {
      if ((v.x - q.x) ** 2 + (v.z - q.z) ** 2 > (len + (VEHICLES[v.type].fly ? 14 : 5)) ** 2 || q.s.veh === v) continue;
      const T = VEHICLES[v.type];
      if (T.fly) { // tilted hull: test its boxes in local space
        const lo = vlocal(v, q.x, q.y, q.z), ld = vlocal(v, dx, dy, dz, true);
        for (const m of T.boxes) { let a = 0, b = t; for (let i = 0; i < 3 && a <= b; i++) { const inv = 1 / (ld[i] || 1e-9), u = (m[i] - lo[i]) * inv, w = (m[i + 3] - lo[i]) * inv; a = Math.max(a, Math.min(u, w)); b = Math.min(b, Math.max(u, w)); } if (a <= b && b > 0 && a < t) { t = a; res = { t: a, v }; } }
        continue;
      }
      const c = Math.cos(v.yaw), n = Math.sin(v.yaw), ox = q.x - v.x, oz = q.z - v.z;
      const lo = [c * ox - n * oz, q.y - v.y, n * ox + c * oz], ld = [c * dx - n * dz, dy, n * dx + c * dz], mn = [-T.hw, 0.1, -T.hl], mx = [T.hw, T.h, T.hl]; let a = 0, b = t, ax = 1, sg = 1;
      for (let i = 0; i < 3; i++) { const inv = 1 / (ld[i] || 1e-9); let u = (mn[i] - lo[i]) * inv, w = (mx[i] - lo[i]) * inv; if (u > w) [u, w] = [w, u]; if (u > a) { a = u; ax = i; sg = Math.sign(ld[i]); } if (w < b) b = w; }
      if (a <= b && b > 0 && a < t) { t = a; res = { t: a, v, rear: ax === 2 && sg < 0 }; }
    }
    for (const s of this.soldiers.values()) {
      if (!s.state || s === q.s || s.team === q.s.team && s.state === 2) continue;
      if (s.veh && !(VEHICLES[s.veh.type].seats[s.seat].exposed)) continue;
      if (s.veh && s.veh === q.s.veh) continue;
      let h = s.hist[s.hist.length - 1]; if (!h) continue;
      if (q.rew > 0) for (let i = s.hist.length - 1; i >= 0; i--) { h = s.hist[i]; if (h.t <= at) break; }
      const ex = h.x - q.x, ey = h.y + 0.9 - q.y, ez = h.z - q.z, pr = clamp(ex * dx + ey * dy + ez * dz, 0, len);
      if ((ex - dx * pr) ** 2 + (ey - dy * pr) ** 2 + (ez - dz * pr) ** 2 > 2.2) continue;
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), ht = HEIGHT[h.st]; let hd, a, b;
      if (h.st === 2) { hd = [h.x + fx * 0.62, h.y + 0.28, h.z + fz * 0.62]; a = [h.x - fx * 0.8, h.y + 0.2, h.z - fz * 0.8]; b = [h.x + fx * 0.35, h.y + 0.22, h.z + fz * 0.35]; }
      else { hd = [h.x, h.y + ht - 0.15, h.z]; a = [h.x, h.y + 0.25, h.z]; b = [h.x, h.y + ht - 0.52, h.z]; }
      const lim = s.veh ? len : t, u = segHit(q, dx, dy, dz, lim, hd, hd, 0.17), w = segHit(q, dx, dy, dz, lim, a, b, 0.27);
      if (u >= 0 || w >= 0) { const head = u >= 0 && (w < 0 || u <= w + 0.15), tt = head ? u : w; if (tt <= lim) { t = Math.min(t, tt); res = { t: tt, s, head }; if (s.veh) break; } }
    }
    return res;
  }
  stepBullets() {
    let n = 0;
    for (const q of this.bullets) {
      const sp = Math.hypot(q.vx, q.vy, q.vz), len = sp * DT, dx = q.vx / sp, dy = q.vy / sp, dz = q.vz / sp, h = this.trace(q, len, dx, dy, dz);
      if (h) {
        const dist = q.dist + h.t, fall = BIG.has(q.w.key) ? 1 : q.w.pellets ? clamp(1.25 - dist / 45, 0.15, 1) : clamp(1.1 - dist / 420, 0.45, 1);
        if (h.s) this.damage(h.s, q.w.dmg * fall * (h.head ? q.w.head : 1), q.s, q.w.key, h.head, dist);
        else if (h.v) { const T = VEHICLES[h.v.type]; if (h.v.alive && h.v.team !== q.s.team) this.hurtVehicle(h.v, T.fly ? (q.w.veh ? q.w.veh * 2 : q.w.dmg * 1.28 * T.armor) : (q.w.veh || q.w.dmg * 0.8) * (T.armor || (q.w.veh ? 0.25 : 0)) * 1.6, q.s, q.w.key); }
        else if (h.p && h.p.hp !== Infinity && (h.p.mat === 'wood' || h.p.k === 'tank' || q.w.heavy)) this.hurtPiece(h.p, q.w.dmg * (h.p.mat === 'wood' || h.p.k === 'tank' ? 0.8 : 0.35), q.s);
        continue;
      }
      q.x += dx * len; q.y += dy * len; q.z += dz * len; q.vy -= GRAV * DT; q.dist += len; q.life -= DT;
      if (q.life > 0 && q.y > -20) this.bullets[n++] = q;
    }
    this.bullets.length = n;
  }
  stepShells() {
    const keep = [];
    for (const q of this.shells) {
      q.life -= DT;
      const sp = Math.hypot(q.vx, q.vy, q.vz); let boom = q.life <= 0;
      if (!boom && sp > 0.05) {
        const len = sp * DT, dx = q.vx / sp, dy = q.vy / sp, dz = q.vz / sp, h = this.trace(q, len + 0.05, dx, dy, dz);
        if (h) {
          const t = Math.max(0, h.t - 0.08); q.x += dx * t; q.y += dy * t; q.z += dz * t;
          if (q.w.kind !== 'lob' || q.w.contact) { boom = true; q.hit = h; }
          else { // bounce
            if (h.s || h.v || h.axis === undefined) { q.vx *= -0.2; q.vz *= -0.2; }
            else if (h.axis === 1) { q.vy = Math.abs(q.vy) > 1 ? -q.vy * 0.35 : 0; q.vx *= 0.6; q.vz *= 0.6; q.y += 0.06; } else if (h.axis === 0) { q.vx *= -0.4; } else q.vz *= -0.4;
          }
        } else { q.x += dx * len; q.y += dy * len; q.z += dz * len; }
        q.vy -= GRAV * (q.w.grav ?? 1) * DT;
      }
      if (boom) this.explode(q.x, q.y, q.z, q.w, q.s, q.hit, q.id); else keep.push(q);
    }
    this.shells = keep;
  }
  explode(x, y, z, w, by, hit, pid = 0) {
    const R = w.radius; this.emit('x', r2(x), r2(y), r2(z), R, w.id, pid);
    const dead = [];
    if (hit && hit.v && hit.v.alive && hit.v.team !== by.team) this.hurtVehicle(hit.v, w.veh * (hit.v.type === 'tank' ? (hit.rear ? 1.6 : 1) : 1.25), by, w.key);
    for (const v of this.vehicles) if (v.alive && v !== (hit && hit.v) && (v.team !== by.team || v === by.veh)) { const d = Math.hypot(v.x - x, v.z - z, v.y + 1 - y) - 2; if (d < R) this.hurtVehicle(v, w.veh * 0.5 * (1 - Math.max(0, d) / R), by, w.key); }
    for (const s of this.soldiers.values()) if (s.state && !(s.veh && !VEHICLES[s.veh.type].seats[s.seat].exposed)) {
      const cy = s.b.y + (s.b.st === 2 || s.state === 2 ? 0.3 : 0.9), d = Math.hypot(s.b.x - x, cy - y, s.b.z - z);
      if (d > R) continue;
      let k = Math.pow(1 - d / R, 0.8); if (d > 1 && !this.world.los(x, y + 0.35, z, s.b.x, cy, s.b.z)) k *= 0.25;
      if (s.veh) k *= 0.5; this.damage(s, w.dmg * k * 1.15, by, w.key, false, d);
    }
    const seen = new Set();
    this.world.near(x, z, R, e => {
      const p = e.p; if (seen.has(p) || p.hp === Infinity) return; seen.add(p); const m = p.bb;
      const d = Math.hypot(x - clamp(x, m[0], m[3]), y - clamp(y, m[1], m[4]), z - clamp(z, m[2], m[5])); if (d < R) dead.push([p, w.bld * (1 - d / R)]);
    });
    for (const [p, d] of dead) this.hurtPiece(p, d, by);
  }

  // ---- damage --------------------------------------------------------------------
  hurtPiece(p, d, by) {
    if (!p.alive || p.hp === Infinity) return; p.hp -= d; if (p.hp > 0) return;
    const fl = this.world.kill(p); this.emit('d', p.id);
    if (fl >= 0) {
      const b = this.world.buildings[p.b]; this.world.collapse(b, fl); this.emit('c', b.i, fl); this.award(by, 50, 'Building destroyed');
      for (const s of this.soldiers.values()) if (s.state && !s.veh && s.b.x > b.x0 && s.b.x < b.x1 && s.b.z > b.z0 && s.b.z < b.z1 && s.b.y >= b.y + (fl - 1) * b.H - 0.5) { this.damage(s, 160, by, 'ruin'); }
    }
  }
  crush(v, list, s) {
    for (const p of list) { this.hurtPiece(p, p.k === 'wall' ? 400 : 1e4, s); if (p.k === 'wall') this.hurtVehicle(v, 12, null, 'crash'); else if (VEHICLES[v.type].fly && v.agl > 0.5) this.hurtVehicle(v, 14, null, 'wreck'); }
  }
  damage(t, d, by, wk, head = false, dist = 0) {
    if (!t.state || this.pause > 0 && by || t.protect > this.time) return;
    if (by && by !== t && by.team === t.team) return;
    t.hp -= d; t.hurtT = this.time;
    if (by && by !== t) { this.send(by, { t: 'hit', head: head ? 1 : 0, k: t.hp <= 0 ? 1 : 0 }); t.lastBy = by; t.lastByT = this.time; if (t.brain) t.brain.hurt(by); }
    if (t.ws) this.send(t, { t: 'dmg', d: Math.round(d), x: by ? r2(by.b.x) : null, z: by ? r2(by.b.z) : null });
    if (t.hp > 0) return;
    if (t.state === 2) return this.die(t, by, wk, head);
    const instant = (head && BIG.has(wk)) || t.hp < -45 || t.veh || wk === 'ruin' || wk === 'crash' || wk === 'wreck';
    if (by && by !== t) { by.k++; this.kills++; if (by.prof) by.prof.kills++; this.award(by, 100 + (head ? 25 : 0), head ? 'Headshot' : 'Enemy down'); if (dist > 150) this.award(by, Math.round(dist / 5), `Long shot, ${Math.round(dist)} m`); }
    this.emit('k', by ? by.id : 0, t.id, WEAPONS[wk].id, head ? 1 : 0, Math.round(dist));
    if (instant) this.die(t, by, wk, head, true); else {
      this.release(t); t.state = 2; t.hp = 60; t.bleed = BLEED_TIME; t.revive = 0; t.btn = 0; t.killer = by;
      this.send(t, { t: 'down', by: by ? by.name : '', w: WEAPONS[wk].id });
    }
  }
  release(t) { if (t.carry) { const c = t.carry; t.carry = null; c.carriedBy = null; } if (t.carriedBy) { t.carriedBy.carry = null; t.carriedBy = null; } if (t.veh) this.exitVehicle(t); }
  die(t, by, wk, head, quiet) {
    const v = t.veh; this.release(t);
    t.state = 0; t.hp = 0; t.d++; if (t.prof) t.prof.deaths++; t.respawn = this.time + (t.bot ? 5 + Math.random() * 5 : 5); this.tickets[t.team]--;
    let id; do { id = this.ids = this.ids % 60000 + 1; } while (this.soldiers.has(id));
    if (!(v && !v.alive)) { this.bodies.push({ corpse: true, id, team: t.team, name: t.name, x: t.b.x, y: t.b.y, z: t.b.z, yaw: t.yaw, until: this.time + 90, veh: null, seat: 0, carriedBy: null }); this.emit('b', id, t.name, t.id); }
    if (this.bodies.length > 45) { const o = this.bodies.find(c => !c.carriedBy && !c.veh); if (o) this.dropBody(o); }
    this.send(t, { t: 'dead', by: by ? by.name : t.killer ? t.killer.name : '', w: WEAPONS[wk].id }); t.killer = null;
  }
  hurtVehicle(v, d, by, wk) {
    if (!v.alive || d <= 0) return; v.hp -= d; if (by) { v.lastBy2 = by; if (by.ws) this.send(by, { t: 'hit', v: 1, k: v.hp <= 0 ? 1 : 0 }); }
    if (v.hp > 0) return;
    if (VEHICLES[v.type].fly && !v.fall && v.agl > 3) { // shot down: it spins to the ground first, the crew may still jump
      v.fall = 1; v.touch = 0; v.fallT = this.time; v.hp = 260; v.wk = wk; this.emit('x', r2(v.x), r2(v.y + 2.5), r2(v.z), 4, 255, 0); this.emit('hd', v.id);
      for (const o of v.seats) if (o && !o.corpse) this.send(o, { t: 'fall' }); return;
    }
    if (v.fall && v.wk) wk = v.wk; const fire = VEHICLES[v.type].fly;
    v.alive = false; v.wreck = true; v.dead = this.time; v.speed = 0; by = by || v.lastBy2;
    this.emit('x', r2(v.x), r2(v.y + 1), r2(v.z), 8, 255, 0); this.emit('vk', by ? by.id : 0, v.id, wk ? WEAPONS[wk].id : 13);
    if (fire) { const who = by || v.seats.find(o => o && !o.corpse) || v.lastBy; if (who) this.explode(v.x, v.y + 1, v.z, WEAPONS.wreck, who, null); }
    for (const o of [...v.seats]) if (o) { if (o.corpse) this.dropBody(o); else if (o.state === 1) { if (by && by.team !== o.team) { by.k++; this.kills++; this.award(by, 100, 'Vehicle crew'); this.emit('k', by.id, o.id, WEAPONS[wk]?.id ?? 13, 0, 0); } this.die(o, by, wk || 'crash'); } else this.die(o, by, wk || 'crash'); }
    v.seats.fill(null); if (by && by.team !== v.team) this.award(by, v.type === 'tank' ? 300 : fire ? 350 : 175, `${VEHICLES[v.type].name} ${fire ? 'shot down' : 'destroyed'}`);
  }
  stepVeh(v) {
    if (!v.alive) {
      if (v.wreck && VEHICLES[v.type].fly) { v.vy -= GRAV * DT; v.y += v.vy * DT; if (v.y <= this.world.height(v.x, v.z) + 0.3) { v.vy = 0; settle(v, this.world, DT); } }
      if (v.wreck && this.time - v.dead > 22) v.wreck = false;
      if (!v.wreck && this.time - v.dead > (v.type === 'tank' || VEHICLES[v.type].fly ? 60 : 35)) { if (!this._av.some(o => o.alive && Math.hypot(o.x - v.sp.x, o.z - v.sp.z) < 7)) this.resetVehicle(v); }
      return;
    }
    const fly = VEHICLES[v.type].fly; v.quiet = v.stepped ? 0 : v.quiet + DT;
    if (!v.stepped) { const dr = v.seats[0]; if (!dr || dr.bot || dr.state !== 1 || fly && v.quiet > 0.7) { v.on = dr && dr.state === 1 ? 1 : 0; this.crush(v, stepVehicle(v, 0, fly ? v.yaw : v.yaw + v.ty, 0, DT, this.world, this._av, v), null); } }
    if (Math.abs(v.speed) > 4.5) { // run over
      const T = VEHICLES[v.type], c = Math.cos(v.yaw), n = Math.sin(v.yaw);
      for (const s of this.soldiers.values()) if (s.state && !s.veh && !s.carriedBy && s.team !== v.team && Math.abs(s.b.y - v.y) < 2) { const dx = s.b.x - v.x, dz = s.b.z - v.z; if (Math.abs(c * dx - n * dz) < T.hw + 0.5 && Math.abs(n * dx + c * dz) < T.hl + 0.7) this.damage(s, Math.abs(v.speed) * 14, v.seats[0] && !v.seats[0].corpse ? v.seats[0] : null, 'crash'); }
    }
    if (fly) {
      if (v.ammo <= 0 && v.reT && this.time >= v.reT) { v.ammo = WEAPONS.hydra.burst; v.reT = 0; }
      if (v.fall) { if (v.touch || this.time - v.fallT > 14) this.hurtVehicle(v, 9999, null, v.wk || 'wreck'); if (!v.alive) return; }
      else if (v.impact > 4.5 && this.time > v.impT) { v.impT = this.time + 0.4; this.hurtVehicle(v, (v.impact - 4.5) * 48, null, 'wreck'); } // hard landing, rotor strike or collision
      v.impact = 0; if (!v.alive) return;
    }
    if (v.impact > 11) this.hurtVehicle(v, (v.impact - 9) * 5, null, 'crash'); v.impact = 0;
    // abandoned far from its spawn: burn out and return to the pool
    if (v.seats.some(o => o)) v.idle = 0; else if (Math.hypot(v.x - v.sp.x, v.z - v.sp.z) > 12 && (v.idle += DT) > 90) { v.alive = false; v.dead = this.time; }
  }

  // ---- conquest ---------------------------------------------------------------------
  stepFlags(dt) {
    if (this.pause > 0) return;
    const own = [0, 0];
    this.flags.forEach((f, i) => {
      const n = [0, 0], in_ = [];
      for (const s of this.soldiers.values()) if (s.state === 1 && !(s.veh?.agl > 12) && Math.hypot(s.b.x - f.x, s.b.z - f.z) < FLAG_R) { n[s.team]++; in_.push(s); }
      const d = clamp(n[0] - n[1], -4, 4);
      if (d) {
        const was = f.owner; f.prog = clamp(f.prog - d * 3.2 * dt, -100, 100); // team 0 pushes to -100, team 1 to +100
        if (f.owner === 0 && f.prog >= 0 || f.owner === 1 && f.prog <= 0) f.owner = -1;
        if (f.prog <= -100) f.owner = 0; else if (f.prog >= 100) f.owner = 1;
        if (f.owner !== was) { this.emit('f', i, f.owner, was); if (f.owner >= 0) for (const s of in_) if (s.team === f.owner) this.award(s, 200, `Captured ${FLAGS[i].name}`); }
      }
      if (f.owner >= 0) own[f.owner]++;
    });
    if (own[0] !== own[1]) { const l = own[0] > own[1] ? 1 : 0; this.tickets[l] -= Math.abs(own[0] - own[1]) * 0.09 * dt; }
    if (this.tickets[0] <= 0 || this.tickets[1] <= 0) {
      const w = this.tickets[0] > this.tickets[1] ? 0 : 1; this.wins[w]++; this.pause = 14;
      for (const s of this.soldiers.values()) if (s.team === w) this.award(s, 500, 'Battle won');
      const top = [...this.soldiers.values()].sort((a, b) => b.score - a.score).slice(0, 5).map(s => [s.name, s.team, s.score, s.k, s.rv + s.tr]);
      this.broadcast({ t: 'win', w, wins: this.wins, top }); this.save();
    }
  }
  newBattle() {
    this.pause = 0; this.battle++; this.battleStart = this.time; this.world.reset(); this.tickets = [TICKETS, TICKETS];
    for (const f of this.flags) { f.owner = -1; f.prog = 0; }
    for (const c of [...this.bodies]) this.dropBody(c);
    for (const s of this.soldiers.values()) { s.carry = s.carriedBy = s.veh = null; s.state = 0; s.respawn = this.time + (s.bot ? Math.random() * 3 : 0); s.score = s.k = s.d = s.rv = s.tr = 0; }
    for (const v of this.vehicles) this.resetVehicle(v);
    this.bullets = []; this.shells = []; this.bags = [];
    this.broadcast({ t: 'battle', n: this.battle, wins: this.wins, start: this.time });
    this.save();
  }
}

// distance along a ray to a capsule a-b of radius r, or -1
function segHit(q, dx, dy, dz, len, a, b, r) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = q.x - a[0], wy = q.y - a[1], wz = q.z - a[2];
  const B_ = dx * ux + dy * uy + dz * uz, C = ux * ux + uy * uy + uz * uz, D = dx * wx + dy * wy + dz * wz, E = ux * wx + uy * wy + uz * wz, den = C - B_ * B_;
  let s = C < 1e-9 ? 0 : den < 1e-6 ? clamp(E / C, 0, 1) : clamp((E - B_ * D) / den, 0, 1);
  const t = clamp(B_ * s - D, 0, len); if (C > 1e-9) s = clamp((E + B_ * t) / C, 0, 1);
  const d = (wx + dx * t - ux * s) ** 2 + (wy + dy * t - uy * s) ** 2 + (wz + dz * t - uz * s) ** 2;
  return d <= r * r ? Math.max(0, t - Math.sqrt(r * r - d)) : -1;
}
