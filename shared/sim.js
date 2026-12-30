// Movement, vehicle and weapon-handling steps. The same code runs on the server
// (authority) and in the browser (prediction), so they stay in agreement.
import { B, HALF, GRAV, HEIGHT, VEHICLES, CLASSES, WEAPONS, clamp, wrap } from './config.js';

export const newBody = () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, st: 0, grounded: true, stam: 1 });

// vehicles: iterable of {type, alive, x,y,z,yaw}. Returns landing speed (for fall damage).
export function stepSoldier(s, btn, yaw, dt, w, vehicles, mult = 1) {
  s.st = btn & B.PRONE ? 2 : btn & B.CROUCH ? 1 : 0;
  let f = (btn & B.F ? 1 : 0) - (btn & B.B ? 1 : 0), r = (btn & B.R ? 1 : 0) - (btn & B.L ? 1 : 0);
  const l = Math.hypot(f, r); if (l > 1) { f /= l; r /= l; }
  const sprint = (btn & B.SPRINT) && f > 0 && s.st === 0 && !(btn & B.ADS) && s.stam > 0.02;
  s.stam = clamp(s.stam + (sprint && l ? -dt / 14 : dt / 7), 0, 1);
  let sp = s.st === 2 ? 0.95 : s.st === 1 ? 2.3 : sprint ? 6.9 : 4.3;
  if (btn & B.ADS) sp *= 0.6;
  sp *= mult;
  const sn = Math.sin(yaw), cs = Math.cos(yaw);
  const wx = (-sn * f + cs * r) * sp, wz = (-cs * f - sn * r) * sp, k = Math.min(1, (s.grounded ? 12 : 1.6) * dt);
  s.vx += (wx - s.vx) * k; s.vz += (wz - s.vz) * k;
  if ((btn & B.JUMP) && s.grounded && s.st === 0 && mult === 1) { s.vy = 4.9; s.grounded = false; }
  if (s.para) { const k = Math.min(1, 1.1 * dt); s.vx += (wx * 1.7 - s.vx) * k; s.vz += (wz * 1.7 - s.vz) * k; s.vy += (-5.4 - s.vy) * Math.min(1, 2.2 * dt); } // under a canopy
  else s.vy -= GRAV * 1.25 * dt;
  // steep slopes push back
  const e = 0.6, h0 = w.height(s.x, s.z);
  if (s.grounded && s.y - h0 < 0.3) {
    const gx = (w.height(s.x + e, s.z) - h0) / e, gz = (w.height(s.x, s.z + e) - h0) / e, g = Math.hypot(gx, gz);
    if (g > 0.95) { s.vx -= gx / g * (g - 0.95) * 30 * dt; s.vz -= gz / g * (g - 0.95) * 30 * dt; }
  }
  s.x = clamp(s.x + s.vx * dt, -HALF + 12, HALF - 12); s.z = clamp(s.z + s.vz * dt, -HALF + 12, HALF - 12);
  const R = 0.36, ht = HEIGHT[s.st], stepUp = 0.55;
  w.near(s.x, s.z, 1, b => {
    if (b.ramp || b.y1 <= s.y + stepUp || b.y0 >= s.y + ht - 0.04) return;
    const cx = clamp(s.x, b.x0, b.x1), cz = clamp(s.z, b.z0, b.z1);
    let dx = s.x - cx, dz = s.z - cz; const d = Math.hypot(dx, dz);
    if (d >= R) return;
    if (d > 1e-5) { s.x = cx + dx / d * R; s.z = cz + dz / d * R; }
    else { // centre is inside: leave through the nearest face
      const a = s.x - b.x0, c = b.x1 - s.x, g = s.z - b.z0, i = b.z1 - s.z, m = Math.min(a, c, g, i);
      if (m === a) s.x = b.x0 - R; else if (m === c) s.x = b.x1 + R; else if (m === g) s.z = b.z0 - R; else s.z = b.z1 + R;
    }
  });
  if (vehicles) for (const v of vehicles) {
    const T = VEHICLES[v.type], dx = s.x - v.x, dz = s.z - v.z;
    if (dx * dx + dz * dz > 36 || Math.abs(s.y - v.y) > 2.4) continue;
    const c = Math.cos(v.yaw), n = Math.sin(v.yaw); let lx = c * dx - n * dz, lz = n * dx + c * dz;
    const hx = T.hw + R, hz = T.hl + R;
    if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
      if (hx - Math.abs(lx) < hz - Math.abs(lz)) lx = Math.sign(lx || 1) * hx; else lz = Math.sign(lz || 1) * hz;
      s.x = v.x + c * lx + n * lz; s.z = v.z - n * lx + c * lz;
    }
  }
  if (s.vy > 0) w.near(s.x, s.z, 0.2, b => {
    if (!b.ramp && s.x > b.x0 && s.x < b.x1 && s.z > b.z0 && s.z < b.z1 && b.y0 < s.y + ht + s.vy * dt && b.y0 > s.y + ht - 0.5) s.vy = 0;
  });
  s.y += s.vy * dt;
  const g = w.ground(s.x, s.z, s.y, stepUp);
  let land = 0;
  if (s.y <= g || (s.grounded && s.vy <= 0 && s.y - g < 0.45)) { if (!s.grounded && !s.para) land = -s.vy; s.para = false; s.y = g; s.vy = 0; s.grounded = true; } else s.grounded = false;
  return land;
}

// ---- vehicles ---------------------------------------------------------------
export const newVehicleState = (type, x, y, z, yaw) => ({ type, x, y, z, yaw, pitch: 0, roll: 0, speed: 0, ty: 0, tp: 0, gy: yaw, gp: 0, vx: 0, vy: 0, vz: 0, on: 1, fall: 0, agl: 0 });
// Helicopters reuse two wire fields: ty = yaw rate (rad/s), tp = rotor speed (0..1).

// local -> world for vehicle attitude (yaw, then pitch, then roll)
export function vpoint(v, lx, ly, lz) {
  let c = Math.cos(v.roll), s = Math.sin(v.roll);
  const x1 = c * lx - s * ly, y1 = s * lx + c * ly;
  c = Math.cos(v.pitch); s = Math.sin(v.pitch);
  const y2 = c * y1 - s * lz, z2 = s * y1 + c * lz;
  c = Math.cos(v.yaw); s = Math.sin(v.yaw);
  return [v.x + c * x1 + s * z2, v.y + y2, v.z - s * x1 + c * z2];
}
// world -> local: the inverse of vpoint, for a point or (dir) a direction
export function vlocal(v, x, y, z, dir) {
  if (!dir) { x -= v.x; y -= v.y; z -= v.z; }
  let c = Math.cos(v.yaw), s = Math.sin(v.yaw); const x1 = c * x - s * z, z2 = s * x + c * z;
  c = Math.cos(v.pitch); s = Math.sin(v.pitch); const y1 = c * y + s * z2, lz = -s * y + c * z2;
  c = Math.cos(v.roll); s = Math.sin(v.roll); return [c * x1 + s * y1, -s * x1 + c * y1, lz];
}
function hits(v, T, w, crushed) {
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw), R = Math.hypot(T.hl, T.hw); let block = false;
  w.near(v.x, v.z, R, b => {
    if (b.ramp || b.y1 < v.y + (T.clear || 0.62) || b.y0 > v.y + T.h) return;
    const hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2, dx = (b.x0 + b.x1) / 2 - v.x, dz = (b.z0 + b.z1) / 2 - v.z;
    const ac = Math.abs(c), as = Math.abs(s);
    if (Math.abs(dx) > hx + ac * T.hw + as * T.hl || Math.abs(dz) > hz + as * T.hw + ac * T.hl) return;
    if (Math.abs(c * dx - s * dz) > T.hw + ac * hx + as * hz || Math.abs(s * dx + c * dz) > T.hl + as * hx + ac * hz) return;
    if (b.p.crush && b.p.crush <= T.crush && (T.fly || Math.abs(v.speed) > 1.2)) { if (!crushed.includes(b.p)) crushed.push(b.p); } else block = true;
  });
  return block;
}
// inp: {btn, yaw, pitch}. Returns pieces driven through (server destroys them).
export function stepVehicle(v, btn, yaw, pitch, dt, w, vehicles, self) {
  if (VEHICLES[v.type].fly) return stepHeli(v, btn, yaw, dt, w, vehicles, self);
  const T = VEHICLES[v.type], th = (btn & B.F ? 1 : 0) - (btn & B.B ? 1 : 0), st = (btn & B.L ? 1 : 0) - (btn & B.R ? 1 : 0);
  const tgt = th > 0 ? T.maxF : th < 0 ? -T.maxR : 0, brake = btn & B.JUMP;
  const rate = brake ? T.acc * 2.2 : tgt * v.speed < 0 ? T.acc * 2 : th ? T.acc * (1 - 0.6 * Math.abs(v.speed) / T.maxF) : T.acc * 0.5;
  const goal = brake ? 0 : tgt;
  v.speed += clamp(goal - v.speed, -rate * dt, rate * dt);
  v.speed -= Math.sin(v.pitch) * GRAV * 0.35 * dt;
  if (!th && Math.abs(v.speed) < 0.12) v.speed = 0;
  const ox = v.x, oz = v.z, oy = v.yaw;
  if (T.track) v.yaw += st * T.steer * dt * (1 - 0.35 * Math.abs(v.speed) / T.maxF);
  else v.yaw += st * T.steer * dt * clamp(v.speed / 5, -1, 1) * (1 - 0.5 * Math.abs(v.speed) / T.maxF);
  v.yaw = wrap(v.yaw);
  v.x = clamp(v.x - Math.sin(v.yaw) * v.speed * dt, -HALF + 25, HALF - 25);
  v.z = clamp(v.z - Math.cos(v.yaw) * v.speed * dt, -HALF + 25, HALF - 25);
  const crushed = []; let block = hits(v, T, w, crushed);
  if (vehicles) for (const o of vehicles) {
    if (o === self || o === v) continue;
    const O = VEHICLES[o.type]; if (O.fly && o.y > v.y + T.h) continue; // passing overhead
    const d = Math.hypot(o.x - v.x, o.z - v.z), m = (T.hl + T.hw + O.hl + O.hw) / 2 * 0.86;
    if (d < m && d < Math.hypot(o.x - ox, o.z - oz)) { block = true; break; }
  }
  if (block) { v.x = ox; v.z = oz; v.yaw = oy; v.impact = Math.abs(v.speed); v.speed *= -0.25; crushed.length = 0; }
  if (crushed.length) v.speed *= Math.max(0.6, 1 - 0.12 * crushed.length);
  settle(v, w, dt);
  // turret follows the driver's view at limited speed
  if (T.turretRate) {
    v.ty = wrap(v.ty + clamp(wrap(yaw - v.yaw - v.ty), -T.turretRate * dt, T.turretRate * dt));
    const want = clamp(pitch - v.pitch * Math.cos(v.ty) - v.roll * Math.sin(v.ty) * -1, T.pMin, T.pMax);
    v.tp += clamp(want - v.tp, -0.6 * dt, 0.6 * dt);
  }
  return crushed;
}
// ---- helicopters ------------------------------------------------------------
// The rotor makes one force along the mast. Tilting the mast turns part of it into speed; what is
// left must beat gravity. Without engine power the disc slows down and stops holding the weight.
// Space climbs, C descends, W S A D tilt, the nose follows the view. v.impact = speed of a collision.
export const CEILING = 230;
export function stepHeli(v, btn, yaw, dt, w, vehicles, self) {
  const T = VEHICLES[v.type], crushed = [], on = v.on && !v.fall;
  v.tp = clamp(v.tp + (on ? dt / 4.5 : -dt / (v.fall ? 5 : 9)), v.fall ? Math.min(v.tp, 0.4) : 0, 1);
  const rpm = v.tp, sn = Math.sin(v.yaw), cs = Math.cos(v.yaw), was = footing(v, T, w), low = v.y - was.y;
  const air = low > 0.1 || v.vy < -1, up = btn & B.JUMP, down = btn & B.CROUCH;
  const vf = -(sn * v.vx + cs * v.vz), vl = -(cs * v.vx - sn * v.vz), ctl = v.fall ? 0.3 : on ? 1 : 0;
  const fwd = ((btn & B.F ? 1 : 0) - (btn & B.B ? 1 : 0)) * ctl, side = ((btn & B.L ? 1 : 0) - (btn & B.R ? 1 : 0)) * ctl;
  if (air) { // attitude: tilt on command, otherwise level out and brake; bank into turns
    let p = fwd ? -fwd * T.tilt * (fwd < 0 ? 0.75 : 1) : on ? clamp(vf * 0.024, -0.25, 0.25) : 0, r = side ? side * T.tilt * 0.85 : on ? clamp(vl * -0.035, -0.25, 0.25) : 0;
    r += clamp(v.ty * vf * 0.012, -0.35, 0.35); if (v.fall) { p -= 0.22; r += 0.35; }
    const k = Math.min(1, (v.fall ? 0.9 : 2.3) * dt); v.pitch += (p - v.pitch) * k; v.roll += (r - v.roll) * k;
    const turn = v.fall ? 3.6 : on ? clamp(wrap(yaw - v.yaw) * 2.4, -T.turn, T.turn) * Math.min(1, low / 0.6) : 0; v.ty += (turn - v.ty) * Math.min(1, (v.fall ? 0.8 : 4) * dt);
  } else v.ty *= Math.exp(-6 * dt);
  // mast direction in world space
  const cr = Math.cos(v.roll), sr = Math.sin(v.roll), cp = Math.cos(v.pitch), sp = Math.sin(v.pitch), uy = cp * cr, ux = -cs * sr + sn * sp * cr, uz = sn * sr + cs * sp * cr;
  let lift = 0;
  if (air || up) {
    let want = !on ? -7 : up ? T.climb : down ? -T.sink : 0; want = Math.min(Math.max(want, on ? -(1.3 + low * 0.7) : -99), (CEILING - v.y) * 0.5);
    lift = clamp((GRAV + clamp((want - v.vy) * 2.4, -7, 9)) / Math.max(uy, 0.55), 0, GRAV * 1.9) * Math.min(1, rpm * rpm * 1.25) * (1 + 0.12 * Math.max(0, 1 - low / 7)); // cushion of air near the ground
    if (v.fall) lift = GRAV * 0.42;
  }
  const df = vf * (0.035 + 0.0011 * Math.abs(vf)) * T.drag, dl = vl * (0.12 + 0.003 * Math.abs(vl)); // drag along and across the hull
  v.vx += (ux * lift + sn * df + cs * dl) * dt; v.vz += (uz * lift + cs * df - sn * dl) * dt; v.vy += (uy * lift - GRAV - v.vy * 0.05) * dt;
  if (!air) { const k = Math.exp(-3 * dt); v.vx *= k; v.vz *= k; if (v.vx * v.vx + v.vz * v.vz < 0.01) v.vx = v.vz = 0; }
  const ox = v.x, oy = v.y, oz = v.z, ow = v.yaw, h0 = w.height(ox, oz);
  v.yaw = wrap(v.yaw + v.ty * dt); v.x = clamp(v.x + v.vx * dt, -HALF + 25, HALF - 25); v.z = clamp(v.z + v.vz * dt, -HALF + 25, HALF - 25); v.y += v.vy * dt;
  // hull and rotor against buildings and trees, hull against other vehicles
  let block = hits(v, T, w, crushed); const [hx, hy, hz] = vpoint(v, T.rotor[0], T.rotor[1], T.rotor[2]), R = T.rotor[3] * 0.93;
  if (rpm > 0.25) w.near(hx, hz, R, b => {
    if (b.ramp || b.y1 < hy - 0.3 || b.y0 > hy + 0.3 || Math.hypot(hx - clamp(hx, b.x0, b.x1), hz - clamp(hz, b.z0, b.z1)) > R) return;
    if (b.p.crush === 1) { if (!crushed.includes(b.p)) crushed.push(b.p); } else block = true;
  });
  if (vehicles) for (const o of vehicles) {
    if (o === self || o === v) continue; const O = VEHICLES[o.type]; if (o.y > v.y + T.h + 0.8 || v.y > o.y + O.h) continue;
    const d = Math.hypot(o.x - v.x, o.z - v.z); if (d < (T.hl + T.hw + O.hl + O.hw) / 2 * 0.86 && d < Math.hypot(o.x - ox, o.z - oz)) { block = true; break; }
  }
  if (block) {
    v.impact = Math.max(v.impact || 0, Math.hypot(v.vx, v.vy, v.vz), rpm > 0.25 ? 6 : 0); v.touch = 1; v.x = ox; v.y = oy; v.z = oz; v.yaw = ow; v.vx *= -0.35; v.vz *= -0.35; v.vy *= v.vy < 0 ? -0.2 : 0; v.ty *= -0.3; crushed.length = 0;
  }
  const f = footing(v, T, w);
  if (v.y <= f.y + 0.02 || !air && !up && v.y - f.y < 0.4) { // wheels down
    if (air) { v.impact = Math.max(v.impact || 0, (w.height(v.x, v.z) - h0) / dt - v.vy); v.touch = 1; } // closing speed, slope included
    v.y = f.y; v.vy = Math.max(0, up ? v.vy : 0); const k = Math.min(1, 6 * dt); v.pitch += (f.p - v.pitch) * k; v.roll += (f.r - v.roll) * k;
  }
  v.agl = v.y - f.y; v.speed = -(Math.sin(v.yaw) * v.vx + Math.cos(v.yaw) * v.vz); return crushed;
}
function footing(v, T, w) { // ground height and slope under the landing gear
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw), a = T.hl * 0.55, b = T.hw * 0.9, h = (lx, lz) => w.ground(v.x + c * lx + s * lz, v.z - s * lx + c * lz, v.y, 0.9);
  const fl = h(-b, -a), fr = h(b, -a), rl = h(-b, a), rr = h(b, a), avg = (fl + fr + rl + rr) / 4, top = Math.max(fl, fr, rl, rr);
  return top - avg > 1.2 ? { y: top, p: 0, r: 0 } : { y: avg, p: Math.atan2((fl + fr - rl - rr) / 2, 2 * a), r: Math.atan2((fr + rr - fl - rl) / 2, 2 * b) };
}
// Weapon of a seat: the pilot may switch to the nose gun while no gunner sits at it.
export const seatGun = (S, slot, gunner) => S.w2 && slot & 1 && !gunner ? S.w2 : S.w;
// Where a helicopter gun really points for a wanted view: [yaw, pitch] within its limits.
export function gunAim(v, S, yaw, pitch) {
  if (S.fix) return [wrap(v.yaw + clamp(wrap(yaw - v.yaw), -0.22, 0.22)), clamp(pitch, v.pitch - 0.6, v.pitch + 0.4)];
  return [wrap(v.yaw + S.arc[0] + clamp(wrap(yaw - v.yaw - S.arc[0]), -S.arc[1], S.arc[1])), clamp(pitch, S.el[0], S.el[1])];
}
export function settle(v, w, dt) {
  const T = VEHICLES[v.type], c = Math.cos(v.yaw), s = Math.sin(v.yaw), a = T.hl * 0.8, b = T.hw * 0.9;
  const h = (lx, lz) => w.ground(v.x + c * lx + s * lz, v.z - s * lx + c * lz, v.y, 0.9);
  const fl = h(-b, -a), fr = h(b, -a), rl = h(-b, a), rr = h(b, a);
  const y = (fl + fr + rl + rr) / 4, p = Math.atan2((fl + fr - rl - rr) / 2, 2 * a), r = Math.atan2((fr + rr - fl - rl) / 2, 2 * b), k = Math.min(1, 10 * dt);
  v.y += (y - v.y) * Math.min(1, 14 * dt); v.pitch += (p - v.pitch) * k; v.roll += (r - v.roll) * k;
}
export function cannonDir(v) { // world-space muzzle position and direction of the main gun
  const T = VEHICLES.tank, a = [0, 0, 0], L = -T.muzzle[2];
  const cp = Math.cos(v.tp), sp = Math.sin(v.tp), sy = Math.sin(v.ty), cy = Math.cos(v.ty);
  const d = [-sy * cp, sp, -cy * cp], o = vpoint(v, T.turret[0], T.muzzle[1], T.turret[2]);
  const e = vpoint(v, T.turret[0] + d[0] * L, T.muzzle[1] + d[1] * L, T.turret[2] + d[2] * L);
  for (let i = 0; i < 3; i++) a[i] = (e[i] - o[i]) / L;
  return { o: e, d: a };
}

// ---- weapon handling --------------------------------------------------------
export function newArms(cls, main) {
  const load = main && main !== CLASSES[cls].load[0] ? [main, ...CLASSES[cls].load.slice(1)] : CLASSES[cls].load;
  return { load, slot: 0, mag: load.map(k => WEAPONS[k].mag), res: load.map(k => WEAPONS[k].res), cd: 0, rel: 0, sw: 0, held: false, shots: 0 };
}
// Returns the weapon fired this step, or null.
export function stepArms(a, btn, slot, dt, canFire) {
  if (slot !== a.slot && slot >= 0 && slot < a.load.length) { a.slot = slot; a.rel = 0; a.sw = 0.45; }
  const w = WEAPONS[a.load[a.slot]], fire = !!(btn & B.FIRE), edge = fire && !a.held;
  a.held = fire;
  a.cd = Math.max(0, a.cd - dt); a.sw = Math.max(0, a.sw - dt);
  const i = a.slot;
  if (a.rel > 0) {
    a.rel -= dt;
    if (a.rel <= 0) { a.rel = 0; const n = Math.min(w.mag - a.mag[i], a.res[i]); a.mag[i] += n; a.res[i] -= n; }
    return null;
  }
  if (a.sw > 0) return null;
  if (w.kind !== 'repair' && a.res[i] > 0 && (a.mag[i] === 0 || ((btn & B.RELOAD) && a.mag[i] < w.mag))) { if (a.cd <= 0 || a.mag[i]) { a.rel = w.reload; return null; } }
  if (!canFire || !fire || (!w.auto && !edge) || a.cd > 0 || a.mag[i] <= 0) return null;
  a.cd = 60 / w.rpm; a.shots++;
  if (w.kind !== 'repair') a.mag[i]--;
  return w;
}
export function applySpread(d, amount, rnd) {
  if (!amount) return d;
  const a = rnd() * 6.2832, r = Math.sqrt(rnd()) * amount, u = Math.abs(d[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  let rx = d[1] * u[2] - d[2] * u[1], ry = d[2] * u[0] - d[0] * u[2], rz = d[0] * u[1] - d[1] * u[0]; const l = Math.hypot(rx, ry, rz); rx /= l; ry /= l; rz /= l;
  const ux = ry * d[2] - rz * d[1], uy = rz * d[0] - rx * d[2], uz = rx * d[1] - ry * d[0], c = Math.cos(a) * r, s = Math.sin(a) * r;
  const o = [d[0] + rx * c + ux * s, d[1] + ry * c + uy * s, d[2] + rz * c + uz * s], m = Math.hypot(...o);
  return [o[0] / m, o[1] / m, o[2] / m];
}
export function spreadOf(w, btn, body) {
  let s = btn & B.ADS ? w.ads : w.spread * (body.st === 2 ? 0.45 : body.st === 1 ? 0.7 : 1);
  const v = Math.hypot(body.vx, body.vz);
  s += v * (btn & B.ADS ? 0.0012 : 0.003); if (!body.grounded) s += 0.05;
  return s;
}
