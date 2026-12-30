// Binary wire format for the two hot paths (inputs up, snapshots down).
// Everything else travels as small JSON messages.
import { VLIST, FLAGS, clamp } from './config.js';

const P = 32, A = 10000;
export const F = { DOWN: 1, ST1: 2, ST2: 4, ADS: 8, FIRE: 16, RELOAD: 32, SPRINT: 64, AIR: 128 };

export function encodeInputs(viewTime, list) {
  const v = new DataView(new ArrayBuffer(10 + list.length * 15)); let o = 0;
  v.setUint8(o, 1); v.setFloat64(1, viewTime); v.setUint8(9, list.length); o = 10;
  for (const i of list) { v.setUint32(o, i.seq); v.setUint16(o + 4, i.btn); v.setFloat32(o + 6, i.yaw); v.setFloat32(o + 10, i.pitch); v.setUint8(o + 14, i.slot); o += 15; }
  return v.buffer;
}
export function decodeInputs(v) {
  if (v.byteLength < 10) return null;
  const n = v.getUint8(9), list = [];
  if (v.byteLength !== 10 + n * 15) return null;
  for (let i = 0, o = 10; i < n; i++, o += 15) {
    const e = { seq: v.getUint32(o), btn: v.getUint16(o + 4), yaw: v.getFloat32(o + 6), pitch: v.getFloat32(o + 10), slot: v.getUint8(o + 14) };
    if (!Number.isFinite(e.yaw) || !Number.isFinite(e.pitch) || Math.abs(e.yaw) > 1e4) return null;
    e.pitch = clamp(e.pitch, -1.55, 1.55); list.push(e);
  }
  const viewTime = v.getFloat64(1);
  return { viewTime: Number.isFinite(viewTime) ? viewTime : 0, list };
}

class W {
  constructor(n) { this.v = new DataView(new ArrayBuffer(n)); this.o = 0; }
  u8(x) { this.v.setUint8(this.o, x); this.o++; } i8(x) { this.v.setInt8(this.o, x); this.o++; }
  u16(x) { this.v.setUint16(this.o, x); this.o += 2; } i16(x) { this.v.setInt16(this.o, clamp(Math.round(x), -32768, 32767)); this.o += 2; }
  u32(x) { this.v.setUint32(this.o, x); this.o += 4; } f32(x) { this.v.setFloat32(this.o, x); this.o += 4; } f64(x) { this.v.setFloat64(this.o, x); this.o += 8; }
  pos(e) { this.i16(e.x * P); this.i16(e.y * P); this.i16(e.z * P); }
  done() { return new Uint8Array(this.v.buffer, 0, this.o); }
}
class Rd {
  constructor(b) { this.v = new DataView(b); this.o = 0; }
  u8() { return this.v.getUint8(this.o++); } i8() { return this.v.getInt8(this.o++); }
  u16() { const r = this.v.getUint16(this.o); this.o += 2; return r; } i16() { const r = this.v.getInt16(this.o); this.o += 2; return r; }
  u32() { const r = this.v.getUint32(this.o); this.o += 4; return r; } f32() { const r = this.v.getFloat32(this.o); this.o += 4; return r; } f64() { const r = this.v.getFloat64(this.o); this.o += 8; return r; }
  pos(e) { e.x = this.i16() / P; e.y = this.i16() / P; e.z = this.i16() / P; }
}

// The shared part is encoded once per snapshot and appended to every client's private header.
export function encodeShared(g) {
  const w = new W(16 + g.soldiers.size * 20 + g.vehicles.length * 32 + g.bodies.length * 16 + g.bags.length * 8 + g.flags.length * 2);
  let n = 0; for (const s of g.soldiers.values()) if (s.state) n++;
  w.u8(n);
  for (const s of g.soldiers.values()) {
    if (!s.state) continue;
    w.u16(s.id);
    w.u8((s.state === 2 ? F.DOWN : 0) | (s.b.st === 1 ? F.ST1 : 0) | (s.b.st === 2 ? F.ST2 : 0) | (s.btn & 512 ? F.ADS : 0) | (s.fireT > g.time ? F.FIRE : 0) | (s.arms.rel > 0 ? F.RELOAD : 0) | (s.btn & 32 ? F.SPRINT : 0) | (s.b.grounded ? 0 : F.AIR));
    w.pos(s.b); w.u8(Math.ceil(s.hp)); w.i16(s.yaw * A); w.i8(s.pitch * 80); w.u8(s.wid); w.u8(s.veh ? s.veh.id : 0); w.u8(s.veh ? s.seat : s.b.para ? 1 : 0); w.u16(s.carriedBy ? s.carriedBy.id : 0);
  }
  w.u8(g.vehicles.length);
  for (const v of g.vehicles) {
    w.u8(v.id); w.u8(VLIST.indexOf(v.type)); w.u8(v.alive ? (v.fall ? 3 : 1) : v.wreck ? 2 : 0); w.i8(v.team); w.u16(Math.max(0, v.hp)); w.pos(v);
    w.i16(v.yaw * A); w.i16(v.pitch * A); w.i16(v.roll * A); w.i16(v.speed * 100); w.i16(v.ty * A); w.i16(v.tp * A); w.i16(v.gy * A); w.i16(v.gp * A);
  }
  w.u8(g.bodies.length);
  for (const b of g.bodies) { w.u16(b.id); w.u8(b.team); w.pos(b); w.i16(b.yaw * A); w.u8(b.veh ? b.veh.id : 0); w.u8(b.seat); w.u16(b.carriedBy ? b.carriedBy.id : 0); }
  w.u8(g.bags.length); for (const b of g.bags) { w.u8(b.kind); w.pos(b); }
  for (const f of g.flags) { w.i8(f.owner); w.i8(f.prog); }
  w.u16(Math.max(0, Math.ceil(g.tickets[0]))); w.u16(Math.max(0, Math.ceil(g.tickets[1])));
  return w.done();
}
export function encodeSnapshot(g, s, shared) {
  const w = new W(192), b = s.b, a = s.arms;
  w.u8(1); w.f64(g.time); w.u32(s.ack); w.u8(s.state); w.u8(Math.ceil(Math.max(0, s.hp)));
  w.f32(b.x); w.f32(b.y); w.f32(b.z); w.f32(b.vx); w.f32(b.vy); w.f32(b.vz); w.u8((b.grounded ? 1 : 0) | (b.para ? 2 : 0)); w.f32(b.stam);
  for (let i = 0; i < 4; i++) { w.u8(a.mag[i]); w.u16(a.res[i]); }
  w.u8(s.veh ? s.veh.id : 0); w.u8(s.seat); w.u8(Math.max(0, Math.ceil(s.bleed))); w.u16(s.carry ? s.carry.id : 0); w.u8(s.carry ? (s.carry.corpse ? 2 : 1) : 0);
  w.u8(Math.max(0, Math.ceil(s.respawn - g.time))); w.u8(Math.min(255, Math.round(s.revive * 100)));
  const v = s.veh && s.seat === 0 ? s.veh : null;
  w.u8(v ? 1 : 0);
  if (v) { for (const k of VK) w.f32(v[k]); }
  w.f32(s.veh ? Math.max(0, (s.veh.cd[s.seat] || 0), s.veh.ammo === 0 ? s.veh.reT - g.time : 0) : 0); w.u8(s.veh ? s.veh.ammo || 0 : 0);
  const h = w.done(), out = new Uint8Array(h.length + shared.length); out.set(h); out.set(shared, h.length); return out;
}
const VK = ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'speed', 'ty', 'tp', 'vx', 'vy', 'vz', 'fall'];

export function decodeSnapshot(buf) {
  const r = new Rd(buf), s = {}; r.u8();
  s.time = r.f64();
  const me = s.me = { ack: r.u32(), state: r.u8(), hp: r.u8() };
  me.b = { x: r.f32(), y: r.f32(), z: r.f32(), vx: r.f32(), vy: r.f32(), vz: r.f32(), grounded: r.u8(), stam: r.f32() }; me.b.para = !!(me.b.grounded & 2); me.b.grounded = !!(me.b.grounded & 1);
  me.mag = []; me.res = []; for (let i = 0; i < 4; i++) { me.mag.push(r.u8()); me.res.push(r.u16()); }
  me.veh = r.u8(); me.seat = r.u8(); me.bleed = r.u8(); me.carry = r.u16(); me.carryKind = r.u8(); me.respawn = r.u8(); me.revive = r.u8() / 100;
  if (r.u8()) { me.v = {}; for (const k of VK) me.v[k] = r.f32(); }
  me.vcd = r.f32(); me.ammo = r.u8();
  s.soldiers = new Map(); let n = r.u8();
  while (n--) { const e = { id: r.u16() }, f = r.u8(); e.f = f; e.down = !!(f & 1); e.st = f & 4 ? 2 : f & 2 ? 1 : 0; r.pos(e); e.hp = r.u8(); e.yaw = r.i16() / A; e.pitch = r.i8() / 80; e.wid = r.u8(); e.veh = r.u8(); e.seat = r.u8(); e.para = !e.veh && !!e.seat; e.by = r.u16(); s.soldiers.set(e.id, e); }
  s.vehicles = new Map(); n = r.u8();
  while (n--) { const e = { id: r.u8(), type: VLIST[r.u8()], alive: r.u8(), team: r.i8(), hp: r.u16() }; r.pos(e); e.yaw = r.i16() / A; e.pitch = r.i16() / A; e.roll = r.i16() / A; e.speed = r.i16() / 100; e.ty = r.i16() / A; e.tp = r.i16() / A; e.gy = r.i16() / A; e.gp = r.i16() / A; s.vehicles.set(e.id, e); }
  s.bodies = new Map(); n = r.u8();
  while (n--) { const e = { id: r.u16(), team: r.u8() }; r.pos(e); e.yaw = r.i16() / A; e.veh = r.u8(); e.seat = r.u8(); e.by = r.u16(); s.bodies.set(e.id, e); }
  s.bags = []; n = r.u8(); while (n--) { const e = { kind: r.u8() }; r.pos(e); s.bags.push(e); }
  s.flags = []; for (let i = 0; i < FLAGS.length; i++) s.flags.push({ owner: r.i8(), prog: r.i8() });
  s.tickets = [r.u16(), r.u16()];
  return s;
}
