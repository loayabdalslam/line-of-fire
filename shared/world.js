// Deterministic world: terrain, roads, destructible buildings and props.
// Server and client build the identical world from the same seed, so only ids of
// destroyed pieces ever travel over the network.
import { HALF, SEED, FLAGS, BASES, rng32, clamp } from './config.js';

export const TG = 4;                       // terrain grid spacing
export const TN = (HALF * 2) / TG + 1;     // vertices per side
const CELL = 8, GN = Math.ceil((HALF * 2) / CELL);

// The map is point-symmetric, so both armies fight over the same ground.
const flip = r => r.map(([x, z]) => [-x, -z]).reverse();
const NORTH = [[-860, 120], [-790, -60], [-620, -220], [-530, -290], [-430, -290], [-330, -290], [-220, -430], [-120, -560], [0, -560], [120, -560], [210, -430], [330, -300], [560, -230], [760, -170], [860, -120]];
const CROSS = [[-330, -290], [-210, -170], [0, -130], [190, -180], [330, -300]], WEST = [[-530, -290], [-580, -160], [-620, -20], [-510, 170], [-330, 300]];
const STRIP = [[-200, -616], [200, -616]];
export const ROADS = [
  [[-860, 120], [-740, 40], [-620, -20], [-440, -20], [-260, 0], [-130, 0], [0, 0], [130, 0], [260, 0], [440, 20], [620, 20], [740, -40], [860, -120]],
  NORTH, flip(NORTH), CROSS, flip(CROSS), WEST, flip(WEST), STRIP, flip(STRIP),
  [[0, -560], [0, -340], [0, -130], [0, 0], [0, 130], [0, 340], [0, 560]],
];
export function roadDist(x, z) {
  let m = 1e18;
  for (const r of ROADS) for (let i = 0; i < r.length - 1; i++) {
    const [ax, az] = r[i], [bx, bz] = r[i + 1], dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const u = x - ax - dx * t, v = z - az - dz * t, d = u * u + v * v;
    if (d < m) m = d;
  }
  return Math.sqrt(m);
}

const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + SEED | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const big = (x, z) => noise(x / 380 + 13, z / 380 + 8) * 30;
const ZONES = [
  ...FLAGS.map(f => ({ x: f.x, z: f.z, r: f.kind === 'city' ? 112 : f.kind === 'airfield' ? 90 : 64, h: big(f.x, f.z) + (f.kind === 'city' ? 5 : 7) })),
  ...BASES.map(b => ({ x: b.x, z: b.z, r: 50, h: big(b.x, b.z) + 9 })),
];
const RIM = HALF - 70;
function rawHeight(x, z) {
  let h = big(x, z) + noise(x / 130 + 9, z / 130 + 4) * 17 + noise(x / 45, z / 45) * 4.5 + noise(x / 14, z / 14) * 0.7;
  const e = Math.max(Math.abs(x), Math.abs(z));
  if (e > RIM) h += (e - RIM) ** 1.4 * (0.12 + noise(x / 75, z / 75) * 0.3);
  for (const s of ZONES) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < s.r + 80) { let t = clamp((d - s.r) / 80, 0, 1); t = t * t * (3 - 2 * t); h = s.h + (h - s.h) * t; }
  }
  return h;
}

export class World {
  constructor() {
    this.hm = new Float32Array(TN * TN);
    for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) this.hm[j * TN + i] = rawHeight(i * TG - HALF, j * TG - HALF);
    this.pieces = []; this.buildings = [];
    this.grid = Array.from({ length: GN * GN }, () => []);
    this.rnd = rng32(SEED);
    this.generate();
  }
  // Exact interpolation over the same triangles the client renders
  height(x, z) {
    const u = clamp((x + HALF) / TG, 0, TN - 1.001), v = clamp((z + HALF) / TG, 0, TN - 1.001);
    const i = u | 0, j = v | 0, fx = u - i, fz = v - j, k = j * TN + i, h = this.hm;
    const b = h[k + 1], c = h[k + TN];
    if (fx + fz < 1) return h[k] + (b - h[k]) * fx + (c - h[k]) * fz;
    const d = h[k + TN + 1];
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  // ---- construction -------------------------------------------------------
  piece(o) {
    const p = Object.assign({ id: this.pieces.length, alive: true, crush: 0, b: -1, fl: 0 }, o);
    p.max = p.hp; p.spawn = p.alive;
    const m = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (const b of p.boxes) {
      for (let i = 0; i < 3; i++) { if (b[i] < m[i]) m[i] = b[i]; if (b[i + 3] > m[i + 3]) m[i + 3] = b[i + 3]; }
      const e = { p, x0: b[0], y0: b[1], z0: b[2], x1: b[3], y1: b[4], z1: b[5], ramp: 0 };
      if (p.ramp && b === p.boxes[0]) e.ramp = p.ramp;
      this.index(e);
    }
    p.bb = m; p.cx = (m[0] + m[3]) / 2; p.cy = (m[1] + m[4]) / 2; p.cz = (m[2] + m[5]) / 2;
    this.pieces.push(p); return p;
  }
  index(e) {
    const c = v => clamp(Math.floor((v + HALF) / CELL), 0, GN - 1);
    for (let j = c(e.z0); j <= c(e.z1); j++) for (let i = c(e.x0); i <= c(e.x1); i++) this.grid[j * GN + i].push(e);
  }
  free(x0, z0, x1, z1, gap) {
    for (const b of this.buildings) if (x0 < b.x1 + gap && x1 > b.x0 - gap && z0 < b.z1 + gap && z1 > b.z0 - gap) return false;
    return true;
  }
  building(cx, cz, w, d, floors, o = {}) {
    const R = this.rnd, C = 4, H = o.h || 3.2, T = 0.3;
    const x0 = cx - w * C / 2, z0 = cz - d * C / 2, x1 = x0 + w * C, z1 = z0 + d * C;
    for (let x = x0; x <= x1; x += 4) for (let z = z0; z <= z1; z += 4) if (roadDist(x, z) < 7.5) return null;
    if (!this.free(x0, z0, x1, z1, 5)) return null;
    const y = this.height(cx, cz), bi = this.buildings.length;
    const mat = o.mat || 'plaster';
    const bld = { i: bi, x0, z0, x1, z1, y, w, d, floors, H, first: this.pieces.length, tint: R(), dead: new Array(floors).fill(0), walls: new Array(floors).fill(0), fallen: floors + 1, mat };
    this.buildings.push(bld);
    this.piece({ k: 'base', hp: Infinity, b: bi, mat: 'concrete', boxes: [[x0 - 0.3, y - 2, z0 - 0.3, x1 + 0.3, y + 0.12, z1 + 0.3]] });
    const stairs = w >= 4, doorA = (R() * w) | 0, doorB = (R() * w) | 0, doorC = (R() * d) | 0;
    for (let f = 0; f < floors; f++) {
      const fy = y + f * H + (f ? 0 : 0.0), top = y + (f + 1) * H - 0.25;
      const wall = (axis, i, side) => { // axis 0: along x
        const a0 = (axis ? z0 : x0) + i * C, a1 = a0 + C;
        const c = axis ? (side ? x1 - T : x0) : (side ? z1 - T : z0);
        const bx = (s, e, lo, hi) => axis ? [c, lo, s, c + T, hi, e] : [s, lo, c, e, hi, c + T];
        let kind = 'wall', boxes;
        const r = R();
        if (f === 0 && ((axis === 0 && i === (side ? doorB : doorA)) || (axis === 1 && side && i === doorC))) kind = o.gate ? 'gate' : 'door';
        else if (r < (o.win ?? (f ? 0.66 : 0.5))) kind = 'window';
        if (kind === 'wall') boxes = [bx(a0, a1, fy, top)];
        else if (kind === 'window') boxes = [bx(a0, a0 + 1.2, fy, top), bx(a1 - 1.2, a1, fy, top), bx(a0 + 1.2, a1 - 1.2, fy, fy + 1.0), bx(a0 + 1.2, a1 - 1.2, fy + 2.25, top)];
        else if (kind === 'door') boxes = [bx(a0, a0 + 1.2, fy, top), bx(a1 - 1.2, a1, fy, top), bx(a0 + 1.2, a1 - 1.2, fy + 2.35, top)];
        else boxes = [bx(a0, a0 + 0.3, fy, top), bx(a1 - 0.3, a1, fy, top), bx(a0 + 0.3, a1 - 0.3, fy + 3.6, top)];
        this.piece({ k: 'wall', w: kind, hp: mat === 'metal' ? 170 : 260, b: bi, fl: f, crush: 2, mat, boxes, axis, side });
        bld.walls[f]++;
      };
      for (let i = 0; i < w; i++) { wall(0, i, 0); wall(0, i, 1); }
      for (let i = 0; i < d; i++) { wall(1, i, 0); wall(1, i, 1); }
      const row = f % 2 ? d - 1 : 0, s0 = w === 4 ? 1 : 1, up = f % 2 === 0;
      if (stairs) {
        const rx0 = x0 + s0 * C, rx1 = rx0 + 2 * C, rz0 = z0 + row * C + (row ? 1.6 : 0.4), rz1 = rz0 + 2;
        this.piece({ k: 'stairs', hp: 500, b: bi, fl: f, mat: 'concrete', ramp: up ? 1 : -1, boxes: [[rx0, fy, rz0, rx1, fy + H, rz1]] });
      }
      const roof = f === floors - 1;
      for (let i = 0; i < w; i++) for (let j = 0; j < d; j++) {
        if (stairs && j === row && (i === s0 || i === s0 + 1)) continue;
        const a = x0 + i * C, b = z0 + j * C, boxes = [[a, top, b, a + C, top + 0.25, b + C]], py = top + 0.25;
        if (roof && !o.gate) {
          if (i === 0) boxes.push([a, py, b, a + 0.25, py + 0.85, b + C]);
          if (i === w - 1) boxes.push([a + C - 0.25, py, b, a + C, py + 0.85, b + C]);
          if (j === 0) boxes.push([a, py, b, a + C, py + 0.85, b + 0.25]);
          if (j === d - 1) boxes.push([a, py, b + C - 0.25, a + C, py + 0.85, b + C]);
        }
        this.piece({ k: roof ? 'roof' : 'slab', hp: 300, b: bi, fl: f, mat: mat === 'metal' ? 'metal' : 'concrete', boxes });
      }
      if (roof && !o.gate) {
        const tx = x0 + (w - 0.8) * C, tz = z0 + (row ? 0.7 : d - 0.7) * C, ty = top + 0.25;
        this.piece({ k: 'tank', hp: 60, b: bi, fl: f, mat: 'metal', boxes: [[tx, ty, tz, tx + 1.3, ty + 1.5, tz + 1.3]] });
      }
    }
    bld.rubble = this.piece({ k: 'rubble', hp: Infinity, b: bi, alive: false, mat: 'concrete', boxes: [[x0 + 0.8, y, z0 + 0.8, x1 - 0.8, y + 0.48, z1 - 0.8]] });
    bld.last = this.pieces.length - 1;
    return bld;
  }
  prop(k, x, z, sx, sy, sz, hp, crush, mat, up = 0) {
    const y = this.height(x, z) + up;
    return this.piece({ k, hp, crush, mat, boxes: [[x - sx / 2, y - 0.3, z - sz / 2, x + sx / 2, y + sy, z + sz / 2]] });
  }
  stacks(f, n, w, d) { // freight containers, some two high
    const R = this.rnd;
    for (let i = 0; i < n; i++) {
      const x = f.x + (R() - 0.5) * w, z = f.z + (R() - 0.5) * d, r = R() < 0.5;
      if (roadDist(x, z) < 9 || Math.hypot(x - f.x, z - f.z) < 9 || !this.free(x - 4, z - 4, x + 4, z + 4, 2)) continue;
      const c = this.prop('container', x, z, r ? 6 : 2.4, 2.6, r ? 2.4 : 6, 900, 0, 'container'); c.tint = R();
      if (R() < 0.35) { const c2 = this.prop('container', x, z, r ? 6 : 2.4, 2.6, r ? 2.4 : 6, 900, 0, 'container', 2.6); c2.tint = R(); c2.boxes[0][1] += 0.3; }
    }
  }
  generate() {
    const R = this.rnd, pick = a => a[(R() * a.length) | 0];
    // City centre
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
      if (!i || !j || R() < 0.12) continue;
      const near = Math.max(Math.abs(i), Math.abs(j));
      this.building(i * 28 + R() * 2 - 1, j * 28 + R() * 2 - 1, pick([4, 4, 5]), pick([3, 4]), near === 1 ? pick([3, 4]) : pick([1, 2, 3]));
    }
    // Factory: big metal halls
    for (const f of FLAGS.filter(f => f.kind === 'factory')) {
      const s = f.id ? -1 : 1;
      for (const [dx, dz, w, d] of [[-34, -27, 7, 5], [6, -28, 5, 5], [36, -27, 5, 4], [-30, 27, 5, 5], [12, 28, 8, 5]])
        this.building(f.x + dx * s, f.z + dz * s, w, d, 1, { h: 6, gate: true, mat: 'metal', win: 0.12 });
      this.building(f.x + 44 * s, f.z + 24 * s, 4, 3, 3);
      this.stacks(f, 26, 100, 90);
    }
    // Airfield and rail yard: hangars along a wide apron, a control block, stacked freight
    for (const f of FLAGS.filter(f => f.kind === 'airfield')) {
      const s = f.id === 5 ? 1 : -1;
      for (const dx of [-72, -40, 40, 72]) this.building(f.x + dx * s, f.z - 26 * s, 6, 6, 1, { h: 7, gate: true, mat: 'metal', win: 0.05 });
      this.building(f.x - 30 * s, f.z + 24 * s, 4, 3, 4); this.building(f.x + 34 * s, f.z + 22 * s, 5, 3, 2);
      this.stacks(f, 18, 150, 100);
    }
    // Villages
    for (const f of FLAGS.filter(f => f.kind === 'village')) for (let i = -2; i <= 2; i++) for (let j = -1.5; j <= 1.5; j++) {
      if (R() < 0.18) continue;
      this.building(f.x + i * 25 + R() * 4 - 2, f.z + j * 26 + R() * 3 - 1.5, pick([2, 3, 4, 4]), pick([2, 3]), pick([1, 1, 2]));
    }
    // Hamlets beside the roads, then lone farmhouses, all on level ground
    const site = (x, z) => {
      if (Math.max(Math.abs(x), Math.abs(z)) > RIM - 25 || ZONES.some(s => Math.hypot(x - s.x, z - s.z) < s.r + 18)) return;
      let lo = 1e9, hi = -1e9; for (const a of [-7, 7]) for (const b of [-6, 6]) { const h = this.height(x + a, z + b); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      if (hi - lo < 1.3) this.building(x, z, pick([2, 3, 4]), 2, pick([1, 1, 2]));
    };
    for (let n = 0; n < 26; n++) {
      const r = pick(ROADS), k = (R() * (r.length - 1)) | 0, t = R(), x = r[k][0] + (r[k + 1][0] - r[k][0]) * t, z = r[k][1] + (r[k + 1][1] - r[k][1]) * t;
      for (let i = 0; i < 9; i++) site(x + (R() - 0.5) * 90, z + (R() - 0.5) * 90);
    }
    for (let n = 0; n < 260; n++) site((R() - 0.5) * 1800, (R() - 0.5) * 1800);
    // Flag cover + street barricades
    for (const f of FLAGS) for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + 0.4, x = f.x + Math.cos(a) * 11, z = f.z + Math.sin(a) * 11, s = Math.abs(Math.cos(a)) > 0.7;
      this.prop('sandbag', x, z, s ? 0.8 : 3.4, 1.05, s ? 3.4 : 0.8, 190, 1, 'sandbag');
    }
    for (let n = 0; n < 260; n++) {
      const f = pick(FLAGS), x = f.x + (R() - 0.5) * 170, z = f.z + (R() - 0.5) * 170, rd = roadDist(x, z), s = R() < 0.5;
      if (rd < 4 || !this.free(x - 2, z - 2, x + 2, z + 2, 1.2)) continue;
      if (R() < 0.6) this.prop('barrier', x, z, s ? 0.6 : 2.6, 0.95, s ? 2.6 : 0.6, 400, 2, 'concrete');
      else this.prop('crate', x, z, 1.2, 1.15, 1.2, 60, 1, 'wood');
    }
    // Burnt-out car wrecks
    for (let n = 0; n < 150; n++) {
      const f = pick(FLAGS), x = f.x + (R() - 0.5) * 190, z = f.z + (R() - 0.5) * 190, rd = roadDist(x, z), s = R() < 0.5;
      if (rd < 3.4 || rd > 16 || !this.free(x - 3, z - 3, x + 3, z + 3, 0.6)) continue;
      this.prop('wreck', x, z, s ? 1.8 : 4.1, 1.35, s ? 4.1 : 1.8, 350, 2, 'rust').long = s ? 1 : 0;
    }
    // Bases: perimeter bastions, tents, field hospital
    BASES.forEach((b, t) => {
      const s = t ? -1 : 1;
      for (let i = -5; i <= 5; i++) this.prop('hesco', b.x - 30 * s, b.z + i * 6, 1.6, 2.2, 5.6, Infinity, 0, 'sandbag');
      for (let i = 0; i < 9; i++) for (const e of [-1, 1]) this.prop('hesco', b.x - 27 * s + i * 6 * s, b.z + 36 * e, 5.6, 2.2, 1.6, Infinity, 0, 'sandbag');
      for (const z of [-24, -12, 24]) this.prop('tent', b.x - 20 * s, b.z + z * s, 9, 3.2, 6, Infinity, 0, 'tent');
      const h = this.prop('tent', b.aid[0], b.aid[1] + 7 * s, 14, 3.6, 6, Infinity, 0, 'tent'); h.aid = true;
    });
    // Vegetation
    this.trees = [];
    for (let n = 0; n < 9000 && this.trees.length < 3000; n++) {
      const x = (R() - 0.5) * 1900, z = (R() - 0.5) * 1900;
      const city = Math.hypot(x, z) < 105;
      if (noise(x / 60 + 40, z / 60) < 0.42 && R() < 0.8) continue;
      if (city && R() < 0.75) continue;
      if (roadDist(x, z) < 7.5 || !this.free(x, z, x, z, 2.5) || BASES.some(b => Math.hypot(x - b.x, z - b.z) < 42) || FLAGS.some(f => Math.hypot(x - f.x, z - f.z) < 15)) continue;
      const p = this.prop('tree', x, z, 0.45, 4, 0.45, 90, 1, 'none');
      p.tx = x; p.tz = z; p.sp = R() < 0.35 || city ? 1 : 0; p.sc = 0.8 + R() * 0.6; p.rot = R() * 6.28;
      this.trees.push(p);
    }
  }

  // ---- queries ------------------------------------------------------------
  // Calls cb(entry) for every live collision box near a point; entries may repeat.
  near(x, z, r, cb) {
    const i0 = Math.max(0, Math.floor((x - r + HALF) / CELL)), i1 = Math.min(GN - 1, Math.floor((x + r + HALF) / CELL));
    const j0 = Math.max(0, Math.floor((z - r + HALF) / CELL)), j1 = Math.min(GN - 1, Math.floor((z + r + HALF) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const g = this.grid[j * GN + i]; for (let k = 0; k < g.length; k++) if (g[k].p.alive) cb(g[k]); }
  }
  ground(x, z, y, step = 0.55, r = 0.15) {
    let g = this.height(x, z);
    this.near(x, z, r, e => {
      if (x < e.x0 - r || x > e.x1 + r || z < e.z0 - r || z > e.z1 + r) return;
      let top = e.y1;
      if (e.ramp) { let t = clamp((x - e.x0) / (e.x1 - e.x0), 0, 1); if (e.ramp < 0) t = 1 - t; top = e.y0 + (e.y1 - e.y0) * t; }
      if (top <= y + step && top > g) g = top;
    });
    return g;
  }
  // -> {t, p} ; p === null means terrain. Returns null when nothing is hit.
  raycast(ox, oy, oz, dx, dy, dz, max) {
    let best = max, hit = null, axis = 1;
    // terrain march
    let pt = 0;
    const st = max > 60 ? 2.5 : 1;
    for (let t = 0; ; t += st) {
      if (t > max) t = max;
      if (oy + dy * t < this.height(ox + dx * t, oz + dz * t)) {
        let a = pt, b = t;
        for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (oy + dy * m < this.height(ox + dx * m, oz + dz * m)) b = m; else a = m; }
        best = b; hit = null; axis = 1; this._th = true; break;
      }
      pt = t; this._th = false;
      if (t >= max) break;
    }
    let found = this._th;
    // grid DDA
    let i = Math.floor((ox + HALF) / CELL), j = Math.floor((oz + HALF) / CELL);
    const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1;
    const ddx = dx ? Math.abs(CELL / dx) : 1e9, ddz = dz ? Math.abs(CELL / dz) : 1e9;
    let tx = dx ? ((i + (dx > 0 ? 1 : 0)) * CELL - HALF - ox) / dx : 1e9, tz = dz ? ((j + (dz > 0 ? 1 : 0)) * CELL - HALF - oz) / dz : 1e9;
    let t = 0;
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    while (t <= best) {
      if (i >= 0 && j >= 0 && i < GN && j < GN) {
        const g = this.grid[j * GN + i];
        for (let k = 0; k < g.length; k++) {
          const e = g[k];
          if (!e.p.alive || e.ramp) continue;
          let a = (e.x0 - ox) * ix, b = (e.x1 - ox) * ix, n, f, ax = 0; if (a > b) { n = b; f = a; } else { n = a; f = b; }
          a = (e.y0 - oy) * iy; b = (e.y1 - oy) * iy; let n2 = a < b ? a : b, f2 = a < b ? b : a; if (n2 > n) { n = n2; ax = 1; } if (f2 < f) f = f2;
          a = (e.z0 - oz) * iz; b = (e.z1 - oz) * iz; n2 = a < b ? a : b; f2 = a < b ? b : a; if (n2 > n) { n = n2; ax = 2; } if (f2 < f) f = f2;
          if (n <= f && f > 0 && n < best && n >= 0) { best = n; hit = e.p; axis = ax; found = true; }
        }
      }
      if (tx < tz) { t = tx; tx += ddx; i += si; } else { t = tz; tz += ddz; j += sj; }
    }
    return found ? { t: best, p: hit, axis } : null;
  }
  los(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz) || 1;
    return !this.raycast(ax, ay, az, dx / l, dy / l, dz / l, l - 0.3);
  }

  // ---- destruction --------------------------------------------------------
  // Kills a piece; returns the buildings' collapse start floor, or -1.
  kill(p) {
    if (!p.alive) return -1;
    p.alive = false;
    if (p.b < 0 || p.k !== 'wall') return -1;
    const b = this.buildings[p.b];
    b.dead[p.fl]++;
    if (p.fl < b.fallen && b.dead[p.fl] / b.walls[p.fl] >= 0.55) return p.fl;
    return -1;
  }
  collapse(b, fl) {
    b.fallen = Math.min(b.fallen, fl);
    for (let i = b.first; i <= b.last; i++) {
      const p = this.pieces[i];
      if (p === b.rubble) { if (fl === 0) p.alive = true; } else if (p.k !== 'base' && p.fl >= fl) p.alive = false;
    }
  }
  reset() {
    for (const p of this.pieces) { p.alive = p.spawn; p.hp = p.max; }
    for (const b of this.buildings) { b.dead.fill(0); b.fallen = b.floors + 1; }
  }
  deadList() { const r = []; for (const p of this.pieces) if (p.alive !== p.spawn) r.push(p.id); return r; }
  applyDead(list) {
    this.reset();
    for (const i of list) { const p = this.pieces[i]; if (!p) continue; p.alive = !p.spawn; if (p.k === 'wall') this.buildings[p.b].dead[p.fl]++; if (p.k === 'rubble') this.buildings[p.b].fallen = 0; }
  }
}
