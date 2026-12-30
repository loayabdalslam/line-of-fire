// Direction helpers: place people and machines, give them simple orders, move the camera.
import { B, EYE, wrap, clamp } from '/shared/config.js';
import { BotBrain } from '/server/bots.js';
export const ease = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); }, lin = (t, a, b) => clamp((t - a) / (b - a), 0, 1), mix = (a, b, k) => a.map((q, i) => q + (b[i] - q) * k);
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
// Hand-held drift: smooth, never random per frame
export const shake = (t, a = 1, s = 0) => [Math.sin(t * 1.7 + s) * 0.05 * a + Math.sin(t * 4.1 + s) * 0.018 * a, Math.sin(t * 2.1 + 1 + s) * 0.04 * a + Math.sin(t * 5.3 + s) * 0.014 * a, Math.sin(t * 1.3 + 2 + s) * 0.05 * a];
export const add = (a, b) => a.map((q, i) => q + b[i]);
// [[time, [pos], [look], fov?], ...] smooth through every key
export function path(keys, t) {
  const n = keys.length; let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1] || a, k = b === a ? 0 : clamp((t - a[0]) / (b[0] - a[0]), 0, 1), p0 = keys[i - 1], p3 = keys[i + 2], w = b[0] - a[0];
  const cr = j => a[j].map((_, q) => {
    const d1 = p0 ? (b[j][q] - p0[j][q]) / (b[0] - p0[0]) * w : b[j][q] - a[j][q], d2 = p3 ? (p3[j][q] - a[j][q]) / (p3[0] - a[0]) * w : b[j][q] - a[j][q], k2 = k * k, k3 = k2 * k;
    return (2 * k3 - 3 * k2 + 1) * a[j][q] + (k3 - 2 * k2 + k) * d1 + (-2 * k3 + 3 * k2) * b[j][q] + (k3 - k2) * d2;
  });
  return { p: cr(1), l: cr(2), fov: (a[3] || 50) + ((b[3] || 50) - (a[3] || 50)) * ease(k) };
}
export function stage(g, U, F, S) {
  const c = { g, U, F, S, B, t: -1, log: [], H: (x, z) => g.world.height(x, z) };
  c.veh = (type, team, n = 0) => g.vehicles.filter(v => v.type === type && (team === undefined || v.sp.team === team))[n];
  c.put = (v, x, z, yaw, up = 0, sp = 0) => {
    if (!v.alive) g.resetVehicle(v); const y = g.world.height(x, z) + up; Object.assign(v, { x, z, y, yaw, vx: -Math.sin(yaw) * sp, vy: 0, vz: -Math.cos(yaw) * sp, speed: 0, pitch: 0, roll: 0, ty: 0, quiet: 0 });
    if (up) { v.tp = 1; v.on = 1; v.agl = up; } return v;
  };
  // A soldier under direct orders: fn(s, t) -> { btn, yaw, pitch, slot }. Without fn: an ordinary bot.
  c.man = (team, x, z, cls = 'assault', fn = null, yaw = 0, y) => {
    const s = g.makeSoldier(['Falcon', 'Scorpion'][team] + ' ' + (100 + Math.random() * 899 | 0), team, true);
    s.brain = fn ? { think: () => ({ btn: 0, yaw: s.yaw, pitch: 0, slot: 0, ...fn(s, c.t) }), hurt() { }, reset() { } } : new BotBrain(g, s);
    s.respawn = 0; if (!g.deploy(s, cls, -1)) throw Error('deploy'); Object.assign(s.b, { x, z, y: y ?? g.world.height(x, z), vx: 0, vy: 0, vz: 0 }); s.yaw = yaw; s.protect = 0;
    if (!fn) { s.brain.reset(); s.brain.chooseObjective(); } return s;
  };
  c.crew = (v, team, seat, fn, cls = 'assault') => { const s = c.man(team, v.x, v.z, cls, fn || (() => ({ yaw: v.yaw }))); g.enterVehicle(s, v, seat); s.yaw = v.yaw; return s; };
  c.gone = s => { if (s.veh) g.exitVehicle(s); g.release?.(s); s.state = 0; s.respawn = g.time + 999; };
  c.clear = (x, z, r, keep = []) => { for (const s of [...g.soldiers.values()]) if (s.bot && s.state && Math.hypot(s.b.x - x, s.b.z - z) < r && !keep.includes(s)) c.gone(s); g.bodies = g.bodies.filter(b => Math.hypot(b.x - x, b.z - z) > r); };
  c.clearVeh = (x, z, r, keep = []) => { for (const v of g.vehicles) if (!keep.includes(v) && Math.hypot(v.x - x, v.z - z) < r) { for (const s of v.seats) if (s && !s.corpse) c.gone(s); v.alive = false; v.wreck = false; v.dead = g.time + 9999; } };
  // Freeze the automatic bots so that only the cast acts
  c.quiet = () => { for (const s of g.soldiers.values()) if (s.bot) c.gone(s); g.bodies.length = 0; for (const v of g.vehicles) if (v.alive && (Math.hypot(v.x - v.sp.x, v.z - v.sp.z) > 1)) g.resetVehicle(v); };
  c.bare = (r = 22, x = 0, z = 0) => c.clearVeh(x, z, r); // take the parked vehicles off the set
  c.V = v => U.G.view?.veh.get(v.id) || v; c.P = s => U.soldiers.get(s.id)?.p || s.b; // smooth, rendered positions
  c.off = (v, f, u, r) => { const s = Math.sin(v.yaw), k = Math.cos(v.yaw); return [v.x - s * f + k * r, v.y + u, v.z - k * f - s * r]; };
  c.key = (k, d = 1) => dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: k, key: k, bubbles: true })); c.tap = k => { c.key(k); c.key(k, 0); };
  c.mouse = (b, d) => d ? U.gfx.renderer.domElement.dispatchEvent(new MouseEvent('mousedown', { button: b, bubbles: true })) : dispatchEvent(new MouseEvent('mouseup', { button: b }));
  c.hold = (list, t) => { const want = {}; for (const [k, a, b] of list) want[k] ||= t >= a && t < b; const m = c.held ||= {}; for (const k in want) if (want[k] !== !!m[k]) { m[k] = want[k]; if (k === 'fire') c.mouse(0, m[k]); else if (k === 'ads') c.mouse(2, m[k]); else c.key(k, m[k]); } }; // [key, from, to]
  c.once = (n, t, at, f) => { const m = c.did ||= {}; if (t >= at && !m[n]) { m[n] = 1; f(); } };
  c.aim = (x, y, z) => { const b = U.G.b, dx = x - b.x, dz = z - b.z; return [yawTo(dx, dz), Math.atan2(y - (b.y + EYE[b.st]), Math.hypot(dx, dz))]; };
  c.look = (yaw, pitch, k = 0.12) => { U.G.yaw = wrap(U.G.yaw + wrap(yaw - U.G.yaw) * k); U.G.pitch += (pitch - U.G.pitch) * k; };
  // Pilot: fly a list of [t, x, z, height, yaw?]
  c.pilot = (v, keys, fire) => (s, t) => {
    let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++; const a = keys[i], b = keys[i + 1] || a, w = Math.max(0.01, b[0] - a[0]), k = clamp((t - a[0]) / w, 0, 1), h = a[3] + (b[3] - a[3]) * k, mv = t >= a[0] && t < b[0] ? 1 : 0;
    const wx = (a[1] + (b[1] - a[1]) * k - v.x) * 0.9 + mv * (b[1] - a[1]) / w, wz = (a[2] + (b[2] - a[2]) * k - v.z) * 0.9 + mv * (b[2] - a[2]) / w, ex = wx - v.vx, ez = wz - v.vz, sn = Math.sin(v.yaw), cs = Math.cos(v.yaw), f = -(sn * ex + cs * ez), l = -(cs * ex - sn * ez); let btn = 0;
    if (f > 1.2) btn |= B.F; else if (f < -1.5) btn |= B.B; if (l > 1.5) btn |= B.L; else if (l < -1.5) btn |= B.R;
    const dy = h - (v.y - g.world.height(v.x, v.z)); if (dy > 0.8) btn |= B.JUMP; else if (dy < -0.8) btn |= B.CROUCH;
    const q = fire?.(s, t, v) || {}; return { btn: btn | (q.fire ? B.FIRE : 0), yaw: q.yaw ?? b[4] ?? (Math.hypot(b[1] - a[1], b[2] - a[2]) > 1 ? yawTo(b[1] - a[1], b[2] - a[2]) : v.yaw), pitch: q.pitch ?? -0.05, slot: q.slot || 0 };
  };
  // Driver: head for points in turn at a speed limit
  c.driver = (v, pts, max = 99, fire) => { let i = 0; return (s, t) => {
    if (t < -0.5 && !S.rolling) return { btn: B.JUMP, yaw: v.yaw }; const p = pts[Math.min(i, pts.length - 1)], dx = p[0] - v.x, dz = p[1] - v.z; if (Math.hypot(dx, dz) < 6 && i < pts.length) i++;
    const e = wrap(yawTo(dx, dz) - v.yaw); let btn = i >= pts.length ? B.JUMP : v.speed < max ? B.F : 0; if (i < pts.length) { if (e > 0.05) btn |= B.L; else if (e < -0.05) btn |= B.R; }
    const q = fire?.(s, t, v) || {}; return { btn: btn | (q.fire ? B.FIRE : 0), yaw: q.yaw ?? v.yaw, pitch: q.pitch ?? 0, slot: 0 };
  }; };
  c.runner = (pts, o = {}) => { let i = 0; return (s, t) => {
    if (t < (o.from ?? -9)) return { yaw: yawTo(pts[0][0] - s.b.x, pts[0][1] - s.b.z), btn: o.wait || 0 }; const p = pts[Math.min(i, pts.length - 1)], dx = p[0] - s.b.x, dz = p[1] - s.b.z; if (Math.hypot(dx, dz) < 1.2 && i < pts.length) i++;
    const end = i >= pts.length, q = o.act?.(s, t, end) || {}; return { btn: (end || q.stop ? 0 : B.F | (o.walk ? 0 : B.SPRINT)) | (q.btn || 0), yaw: q.yaw ?? (end ? o.yaw ?? s.yaw : yawTo(dx, dz)), pitch: q.pitch || 0, slot: q.slot || 0 };
  }; };
  return c;
}
