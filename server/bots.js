// AI soldiers. A brain only produces the same inputs a human would (buttons + aim),
// so bots obey exactly the same movement, ammo and ballistics rules.
import { gunAim } from '../shared/sim.js';
import { B, WEAPONS, VEHICLES, CLIST, FLAGS, BASES, EYE, GRAV, clamp, wrap } from '../shared/config.js';

const NAMES = [
  ['Seif', 'Hamza', 'Tarek', 'Yassin', 'Karim', 'Omar', 'Ziad', 'Marwan', 'Fares', 'Anas', 'Ramy', 'Haitham', 'Basel', 'Nader', 'Khaled', 'Walid', 'Shady', 'Adam'],
  ['Yazan', 'Laith', 'Ghaith', 'Jasser', 'Malek', 'Hazem', 'Taim', 'Rayan', 'Qusay', 'Moaz', 'Uday', 'Nidal', 'Saqr', 'Badr', 'Samer', 'Eyad', 'Fahd', 'Jawad'],
];
const cnt = [0, 0];
export const botName = t => `${NAMES[t][cnt[t]++ % NAMES[t].length]} ${100 + (Math.random() * 899 | 0)}`;
const R = Math.random;
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

export class BotBrain {
  constructor(g, s) { this.g = g; this.s = s; this.skill = 0.6 + R() * 0.8; this.reset(); }
  reset() {
    Object.assign(this, { target: null, seen: 0, scan: R() * 0.4, obj: -1, objT: 0, yaw: this.s.yaw, pitch: 0, ex: 0, ey: 0, burst: 0, pause: 0, strafe: 1, strafeT: 0, stuck: 0, px: 0, pz: 0, pt: 0, slot: 0, goVeh: null, goT: 0, help: null, helpT: 0, unst: 0, crouch: 0, rev: 0, use: false, off: R() * 6.28, vt: null, sky: null, aa: R() < 0.4, brk: 0, brkYaw: 0, alt: 26 + R() * 16, nadeT: 6 + R() * 15 });
  }
  hurt(by) { if (!this.target || R() < 0.3) { if (by.state === 1) { this.target = by; this.seen = this.g.time; this.lock = Math.min(this.lock || 0, 0.2); } } }
  chooseObjective() {
    const g = this.g, s = this.s; let best = 0, bs = -1e9;
    g.flags.forEach((f, i) => {
      const d = Math.hypot(f.x - s.b.x, f.z - s.b.z);
      const contested = f.owner === s.team && Math.abs(f.prog) < 95;
      const v = -d * 0.5 + (f.owner !== s.team ? 190 : contested ? 170 : 0) + R() * 150; if (v > bs) { bs = v; best = i; }
    });
    this.obj = best; this.objT = g.time + 25 + R() * 30; this.off = R() * 6.28;
  }
  think(dt) {
    const g = this.g, s = this.s;
    if (s.state === 0) {
      if (g.time >= s.respawn && g.pause <= 0) {
        const r = R(), cls = r < 0.34 ? 'assault' : r < 0.54 ? 'medic' : r < 0.74 ? 'engineer' : r < 0.9 ? 'support' : 'recon';
        let where = -1; const own = g.flags.map((f, i) => i).filter(i => g.flags[i].owner === s.team);
        if (own.length && R() < 0.72) where = own[(R() * own.length) | 0];
        g.deploy(s, cls, where); this.reset(); this.chooseObjective(); if (where < 0) this.pickVehicle();
      }
      return null;
    }
    if (s.state !== 1) return null;
    this.t = g.time;
    if (this.t > this.objT || this.obj < 0) this.chooseObjective();
    if ((this.scan -= dt) <= 0) { this.scan = 0.3 + R() * 0.25; this.look(); }
    const btn = s.veh ? this.inVehicle(dt) : this.onFoot(dt);
    return { btn, yaw: this.yaw, pitch: this.pitch, slot: this.slot };
  }
  pickVehicle() {
    const g = this.g, s = this.s; let best = null, bs = 1e9;
    const free = t => g.vehicles.filter(v => v.alive && v.type === t && v.sp.team === s.team && !v.seats[0]).length;
    for (const v of g.vehicles) {
      if (!v.alive || (v.team >= 0 && v.team !== s.team)) continue; const fly = VEHICLES[v.type].fly, d = Math.hypot(v.x - s.b.x, v.z - s.b.z); if (d > (fly ? 75 : 48) || v.fall || v.agl > 1) continue;
      if (v.seats[0]) { if (v.seats.indexOf(null) < 0 || Math.abs(v.speed) > 1 || v.type === 'amb' || fly && v.seats[0].bot && v.seats[1]) continue; }
      else if (v.type === 'truck' || v.type === 'amb' || v.type === 'uh60' || (v.sp.team >= 0 && free(v.type) < 2) || R() < 0.35) continue; // keep one of each for humans
      const k = d - (fly ? 45 : 0); if (k < bs) { bs = k; best = v; }
    }
    this.goVeh = best; this.goT = g.time + (best && VEHICLES[best.type].fly ? 22 : 14);
  }
  look() {
    const g = this.g, s = this.s, e = g.eye(s), fly = s.veh && VEHICLES[s.veh.type].fly, range = fly ? 240 : s.veh ? 170 : s.cls === 'recon' ? 230 : 115, c = [];
    if (s.veh) e[1] = s.veh.y + (fly ? 1 : 2.7);
    for (const o of g.soldiers.values()) {
      if (o.team === s.team || o.state !== 1 || (o.veh && !VEHICLES[o.veh.type].seats[o.seat].exposed)) continue;
      const d = Math.hypot(o.b.x - e[0], o.b.z - e[2]); let r = range * (o.b.st === 2 ? 0.45 : o.b.st === 1 ? 0.75 : 1); if (o.fireT > g.time) r *= 1.3;
      const off = Math.abs(wrap(yawTo(o.b.x - e[0], o.b.z - e[2]) - this.yaw)); if (off > 1.3 && d > 22) continue;
      if (d < r) c.push([d + (o === this.target ? -15 : 0), o]);
    }
    c.sort((a, b) => a[0] - b[0]); let t = null;
    for (const [, o] of c.slice(0, 4)) if (g.world.los(e[0], e[1], e[2], o.b.x, o.b.y + EYE[o.b.st] * 0.8, o.b.z)) { t = o; break; }
    if (t) { if (t !== this.target) { this.lock = 0; this.ex = (R() - 0.5) * 0.12; this.ey = (R() - 0.5) * 0.06; } this.target = t; this.seen = g.time; }
    else if (this.target && (g.time - this.seen > 2.5 || this.target.state !== 1)) this.target = null;
    // armour
    this.vt = null; const at = s.veh ? s.seat === 0 && (s.veh.type === 'tank' || fly) : s.cls === 'engineer' && s.arms.mag[1] + s.arms.res[1] > 0;
    if (at) { let bd = fly ? 280 : 190; for (const v of g.vehicles) if (v.alive && v.team === 1 - s.team && v.seats.some(o => o)) { const d = Math.hypot(v.x - e[0], v.z - e[2]); if (d < bd && d > 9 && g.world.los(e[0], e[1], e[2], v.x, v.y + 1.6, v.z)) { bd = d; this.vt = v; } } }
    // helicopters: machine gunners always engage them, some riflemen do
    this.sky = null; const gun = s.veh ? VEHICLES[s.veh.type].seats[s.seat].role === 'gunner' : this.aa && (s.cls === 'support' || s.cls === 'assault');
    if (gun) { let bd = s.veh ? 230 : 130; for (const v of g.vehicles) if (v.alive && !v.fall && VEHICLES[v.type].fly && v.team === 1 - s.team && v.seats.some(o => o)) { const d = Math.hypot(v.x - e[0], v.y - e[1], v.z - e[2]); if (d < bd && g.world.los(e[0], e[1], e[2], v.x, v.y + 1.6, v.z)) { bd = d; this.sky = v; } } }
    // wounded nearby
    if (!s.veh && !this.help && !s.carry && (!this.target || s.cls === 'medic')) {
      let bd = s.cls === 'medic' ? 38 : 13; for (const o of g.soldiers.values()) if (o.state === 2 && o.team === s.team && !o.carriedBy && !o.veh) { const d = Math.hypot(o.b.x - s.b.x, o.b.z - s.b.z) * (o.bot ? 1 : 0.5); if (d < bd && !(o.helper && o.helper !== s && o.helper.state === 1 && o.helper.brain?.help === o)) { bd = d; this.help = o; } }
      if (this.help) { this.help.helper = s; this.helpT = g.time + 14; }
    }
  }
  turn(yaw, pitch, dt, rate) {
    const k = rate * dt; this.yaw = wrap(this.yaw + clamp(wrap(yaw - this.yaw), -k, k)); this.pitch += clamp(pitch - this.pitch, -k, k);
  }
  aimAt(t, w, dt, from, rate) {
    const b = t.b || t, fl = !t.b && VEHICLES[t.type].fly, y = t.b ? b.y + EYE[b.st] * 0.78 : b.y + (fl ? 1.9 : 1.2), dx0 = b.x - from[0], dz0 = b.z - from[2], d = Math.hypot(dx0, y - from[1], dz0), tm = d / (w.speed || 800);
    const vx = fl ? b.vx : t.b ? (t.veh ? 0 : b.vx) : -Math.sin(b.yaw) * b.speed, vz = fl ? b.vz : t.b ? (t.veh ? 0 : b.vz) : -Math.cos(b.yaw) * b.speed;
    const dx = dx0 + vx * tm, dz = dz0 + vz * tm, dy = y + (fl ? b.vy * tm : 0) - from[1] + 0.5 * GRAV * (w.grav ?? 1) * tm * tm;
    this.lock = (this.lock || 0) + dt; const err = 1 / (1 + this.lock * 1.5 * this.skill);
    if (R() < dt * 3) { this.ex = (R() - 0.5) * 0.075 * (0.35 + err); this.ey = (R() - 0.5) * 0.04 * (0.35 + err); }
    const ty = yawTo(dx, dz), tp = Math.atan2(dy, Math.hypot(dx, dz)); this.turn(ty + this.ex * err, tp + this.ey * err, dt, rate);
    return { off: Math.abs(wrap(ty - this.yaw)) + Math.abs(tp - this.pitch), d };
  }
  // buttons that walk towards a point regardless of where the bot is looking
  walk(x, z) {
    const s = this.s, a = wrap(yawTo(x - s.b.x, z - s.b.z) - this.yaw); let b = 0;
    if (Math.abs(a) < 1.18) b |= B.F; else if (Math.abs(a) > 1.96) b |= B.B; if (a > 0.39 && a < 2.75) b |= B.L; if (a < -0.39 && a > -2.75) b |= B.R; return b;
  }
  onFoot(dt) {
    const g = this.g, s = this.s, b = s.b; let btn = 0; this.slot = 0;
    const load = s.arms.load, eye = g.eye(s), T = this.target;
    // stuck detection
    if (g.time - this.pt > 1.2) { const m = Math.hypot(b.x - this.px, b.z - this.pz); this.stuck = m < 0.7 && this.moving ? this.stuck + 1 : 0; this.px = b.x; this.pz = b.z; this.pt = g.time; if (this.stuck) { this.unst = g.time + 0.9; this.ua = this.yaw + (R() < 0.5 ? 1 : -1) * (1.2 + R()); if (this.stuck > 7) { this.stuck = 0; this.chooseObjective(); } } }
    this.moving = false; let mx = null, mz = null, sprint = false;
    // where to go
    if (this.help) {
      const h = this.help; if (h.state !== 2 || h.carriedBy || h.veh || g.time > this.helpT) this.help = null;
      else { const d = Math.hypot(h.b.x - b.x, h.b.z - b.z); if (d < 1.7) { this.turn(yawTo(h.b.x - b.x, h.b.z - b.z), -0.8, dt, 5); return B.USE | B.CROUCH; } mx = h.b.x; mz = h.b.z; sprint = !T; }
    } else if (this.goVeh) {
      const v = this.goVeh, d = Math.hypot(v.x - b.x, v.z - b.z);
      if (!v.alive || v.fall || v.agl > 1 || g.time > this.goT || v.seats.indexOf(null) < 0 || (v.team >= 0 && v.team !== s.team)) this.goVeh = null;
      else { mx = v.x; mz = v.z; sprint = true; const h = BASES[s.team], k = s.team ? -1 : 1; if (VEHICLES[v.type].fly && (b.z - h.z) * k < 38 && (v.z - h.z) * k > 40) { mx = h.x + 32 * k; mz = h.z + ((b.x - h.x) * k > 28 ? 41 : 30) * k; } // pads lie outside the wall: leave by the open side
        if (d < VEHICLES[v.type].hl + 2.6 && g.nearestVehicle(s, 1.7) === v) { this.use = !this.use; if (this.use) { this.goVeh = null; return B.USE; } } }
    }
    if (mx === null) {
      const f = g.flags[this.obj], d = Math.hypot(f.x - b.x, f.z - b.z);
      if (d < 17) { // hold the area: patrol around the flag
        if (g.time > (this.patT || 0)) { this.patT = g.time + 4 + R() * 6; const a = R() * 6.28, r = 4 + R() * 12; this.patX = f.x + Math.cos(a) * r; this.patZ = f.z + Math.sin(a) * r; this.crouch = R() < 0.4 ? g.time + 5 : 0; if (f.owner === s.team && Math.abs(f.prog) >= 99 && R() < 0.25) this.chooseObjective(); }
        if (Math.hypot(this.patX - b.x, this.patZ - b.z) > 1.5) { mx = this.patX; mz = this.patZ; }
      } else { const n = g.nav.next('foot', this.obj, b.x, b.z, 3); if (n) { mx = n[0] + Math.cos(this.off) * 0.9; mz = n[1] + Math.sin(this.off) * 0.9; } sprint = d > 45; }
    }
    if (this.vt && !this.help && Math.hypot(this.vt.x - b.x, this.vt.z - b.z) < 150) { // anti-armour
      this.slot = 1; const a = this.aimAt(this.vt, WEAPONS.rpg, dt, eye, 3.2); btn |= B.ADS | B.CROUCH; if (a.off < 0.02 && this.lock > 0.8 && !s.arms.held) btn |= B.FIRE; return btn;
    }
    if (T && T.state === 1) {
      if (load[0] === 'shotgun' && Math.hypot(T.b.x - b.x, T.b.z - b.z) > 45) this.pause = Math.max(this.pause, 0.1);
      const w = WEAPONS[load[0]], vis = g.time - this.seen < 0.7, a = this.aimAt(T, w, dt, eye, 4.5 * this.skill), d = a.d;
      btn |= B.ADS;
      if ((this.nadeT -= dt) < 0 && d > 12 && d < 34 && load.includes('nade')) { const i = load.indexOf('nade'); if (s.arms.mag[i] + s.arms.res[i] > 0) { this.slot = i; this.pitch = clamp(d / 80, 0.1, 0.5); if (s.arms.slot === i && s.arms.sw <= 0) { if (!s.arms.held) btn |= B.FIRE; this.nadeT = 14 + R() * 20; } return btn; } this.nadeT = 20; }
      if (load.includes('gl') && d > 25 && d < 110 && this.lock > 1.2 && s.arms.mag[1] + s.arms.res[1] > 0 && (this.id = this.id ?? R()) < 0.5 && !vis) { this.slot = 1; if (s.arms.slot === 1 && s.arms.sw <= 0 && !s.arms.held && a.off < 0.05) btn |= B.FIRE; return btn; }
      if (vis && this.lock > 0.28 / this.skill && a.off < 0.09) {
        if (this.pause > 0) this.pause -= dt; else if (!w.auto) { if (!s.arms.held && a.off < 0.03) btn |= B.FIRE; } else { btn |= B.FIRE; if ((this.burst -= dt) <= 0) { this.burst = 0.25 + R() * (d < 30 ? 1.1 : 0.45); this.pause = 0.2 + R() * (d > 60 ? 0.7 : 0.35); } }
      }
      if (s.arms.rel > 0) this.crouch = g.time + 1;
      if (g.time > this.strafeT) { this.strafeT = g.time + 0.6 + R() * 1.6; this.strafe = (R() * 3 | 0) - 1; if (R() < 0.3) this.crouch = g.time + 1.5 + R() * 2; }
      if (d > 70 && mx !== null && s.cls !== 'recon' && !this.help) { btn |= this.walk(mx, mz); btn &= ~B.ADS; this.moving = true; }
      else if (this.help && mx !== null) { btn |= this.walk(mx, mz); this.moving = true; }
      else btn |= this.strafe > 0 ? B.R : this.strafe < 0 ? B.L : 0;
      if (this.crouch > g.time) btn |= B.CROUCH;
      if (this.unst > g.time) btn |= B.JUMP; return btn;
    }
    if (this.sky && !this.help && s.arms.mag[0] + s.arms.res[0] > 20) { // rifles and machine guns at a helicopter
      const a = this.aimAt(this.sky, WEAPONS[load[0]], dt, eye, 3.5); btn |= B.ADS; if (this.lock > 0.6 && a.off < 0.05 && (g.time * 1.3 + this.off) % 1 < 0.6) btn |= B.FIRE; if (mx !== null) { btn |= this.walk(mx, mz); this.moving = true; } return btn;
    }
    this.lock = 0;
    if (mx !== null) {
      if (this.unst > g.time) { this.turn(this.ua, 0, dt, 8); btn |= B.F | (this.stuck % 2 ? B.JUMP : 0); }
      else { const y = yawTo(mx - b.x, mz - b.z); this.turn(y + Math.sin(g.time * 0.7 + this.off) * (sprint ? 0.1 : 0.5), 0, dt, 4.5); btn |= this.walk(mx, mz); if (sprint && (btn & B.F)) btn |= B.SPRINT; }
      this.moving = true;
    } else { this.turn(this.yaw + Math.sin(g.time * 0.5 + this.off) * 0.6, 0, dt, 1.2); if (this.crouch > g.time) btn |= B.CROUCH; }
    const m = s.arms.mag[0], full = WEAPONS[load[0]].mag; if (m < full * 0.5) btn |= B.RELOAD;
    if (s.cls === 'medic' && s.hp < 60 && R() < dt && s.arms.mag[1]) { this.slot = 1; btn |= B.FIRE; }
    return btn;
  }
  // Attack pilot: climb out, fly to the objective, make gun runs, pull away over the target, come round again.
  fly(dt, v, f) {
    const g = this.g, s = this.s, w = g.world; let btn = 0; if (v !== this.lv) { this.lv = v; this.wait = 6; this.brk = 0; }
    if (this.wait > 0 && v.agl < 1) { this.wait -= dt; this.turn(v.yaw, 0, dt, 2); return 0; } // let a gunner climb in
    const t = this.vt || this.target, p = t ? t.b || t : f, dx = p.x - v.x, dz = p.z - v.z, d = Math.hypot(dx, dz);
    // height over the highest ground on the way
    const sp = Math.hypot(v.vx, v.vz), ux = sp > 3 ? v.vx / sp : -Math.sin(v.yaw), uz = sp > 3 ? v.vz / sp : -Math.cos(v.yaw); let top = w.height(v.x, v.z); for (const q of [30, 70, 120]) top = Math.max(top, w.height(v.x + ux * q, v.z + uz * q));
    const want = top + this.alt, dive = t && d < 170 && this.brk < g.time ? 10 : 0; if (v.y < want - dive - 2) btn |= B.JUMP; else if (v.y > want - dive + 5) btn |= B.CROUCH;
    if (v.agl < 12) { this.turn(v.yaw, 0, dt, 2); return btn; }
    if (this.brk > g.time) { this.turn(this.brkYaw, 0, dt, 1.6); return btn | B.F; }
    if (d < (t ? 55 : 40)) { this.brk = g.time + 4 + R() * 3; this.brkYaw = wrap(yawTo(ux, uz) + (R() - 0.5) * 1.4); return btn | B.F; }
    if (t) {
      const k = this.slot = v.ammo > 0 && (this.vt || d > 80) || v.seats[1] ? 0 : 1, S = VEHICLES[v.type].seats[0], wp = WEAPONS[k && S.w2 ? S.w2 : S.w], a = this.aimAt(t, wp, dt, [v.x, v.y + 0.8, v.z], 1.8), real = gunAim(v, S, this.yaw, this.pitch), off = Math.abs(wrap(real[0] - this.yaw)) + Math.abs(real[1] - this.pitch);
      if (off < 0.05 && a.off < 0.09 && this.lock > 0.5 && d < 280 && (k || (g.time * 0.5 + this.off) % 1 < 0.55)) btn |= B.FIRE;
      return btn | (d > 110 && sp < 32 ? B.F : 0);
    }
    this.lock = 0; const a = wrap(yawTo(dx, dz) - v.yaw); this.turn(yawTo(dx, dz), 0, dt, 1.4); return btn | (Math.abs(a) < 0.8 ? B.F : 0);
  }
  inVehicle(dt) {
    const g = this.g, s = this.s, v = s.veh, T = VEHICLES[v.type], seat = T.seats[s.seat], f = g.flags[this.obj]; let btn = 0;
    if (T.fly) { if (v.fall) { this.fell = (this.fell || 0) + dt; return this.fell > 0.5 + this.skill ? B.USE : 0; } this.fell = 0; if (seat.role === 'driver') return this.fly(dt, v, f); }
    const dr = v.seats[0], human = dr && !dr.bot;
    if (this.vt || this.target || this.sky) {
      const w = WEAPONS[seat.w || 'hmg'], t = seat.w === 'cannon' ? (this.vt || this.target) : this.target || this.sky;
      if (t && seat.w) {
        const o = seat.gun ? [v.x, v.y + seat.gun[1], v.z] : [v.x, v.y + 2.1, v.z], a = this.aimAt(t, w, dt, o, seat.w === 'cannon' ? 2 : 3);
        const off = seat.w === 'cannon' ? Math.abs(wrap(v.yaw + v.ty - this.yaw)) : seat.arc ? Math.abs(wrap(gunAim(v, seat, this.yaw, this.pitch)[0] - this.yaw)) : a.off;
        if (g.time - this.seen < 1 || t === this.vt || t === this.sky) { if (off < 0.05 && a.off < 0.08 && this.lock > 0.5) btn |= B.FIRE; }
      }
    } else { this.lock = 0; if (seat.role !== 'driver') this.turn(v.yaw + Math.sin(g.time * 0.4 + this.off) * 1.4, 0, dt, 1.5); }
    if (seat.role !== 'driver') { // passengers dismount at the fight, or when nobody drives
      if (!dr) this.alone = (this.alone || 0) + dt; else this.alone = 0;
      if (T.fly && v.agl > 2) return btn | (this.alone > 0.8 ? B.USE : 0); // the pilot is gone: jump
      const hot = g.flags.some(q => q.owner !== s.team && Math.hypot(q.x - v.x, q.z - v.z) < 38);
      if (!seat.w && hot && Math.abs(v.speed) < (human ? 2.5 : 6) || this.alone > 4) btn |= B.USE; return btn;
    }
    this.wait = v !== this.lv ? 3.5 : Math.max(0, this.wait - dt); if (v !== this.lv) { this.lv = v; this.jam = 0; }
    if (v.hp < T.hp * 0.14 || this.jam > 6) { this.jam = 0; this.goVeh = null; return B.USE; }
    const d = Math.hypot(f.x - v.x, f.z - v.z);
    if (!this.target && !this.vt) this.turn(v.yaw, 0, dt, 1.5);
    if (this.wait > 0) return btn;
    if (v.type !== 'tank' && d < 26) return Math.abs(v.speed) > 2 ? btn | B.JUMP : btn | B.USE;
    if (this.rev > g.time) return btn | B.B | (this.rs > 0 ? B.L : B.R);
    if (d < 20 || (v.type === 'tank' && (this.vt || (this.target && d < 60)))) { this.vs = g.time; return btn | (Math.abs(v.speed) > 1 ? B.JUMP : 0); }
    const n = g.nav.next('veh', this.obj, v.x, v.z, 4); if (!n) return btn;
    const a = wrap(yawTo(n[0] - v.x, n[1] - v.z) - v.yaw), sp = Math.abs(v.speed);
    if (a > 0.07) btn |= B.L; else if (a < -0.07) btn |= B.R;
    if (T.track) { if (Math.abs(a) < 0.7) btn |= B.F; } else if (Math.abs(a) > 0.6 && sp > 7) btn |= B.JUMP; else if (sp < (Math.abs(a) > 0.3 ? 8 : 17)) btn |= B.F;
    if (sp > 0.8 || Math.abs(a) > 0.7 && T.track) this.vs = g.time; else if (g.time - (this.vs || 0) > 1.6) { this.rev = g.time + 1.5 + R(); this.rs = R() - 0.5; this.vs = g.time + 2.5; this.jam++; }
    if (d < 60) this.jam = Math.min(this.jam, 3);
    return btn;
  }
}
