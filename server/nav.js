// Flow-field navigation: one shortest-path field per destination, shared by all AI,
// so steering any number of soldiers costs one array lookup each.
import { HALF, FLAGS, BASES } from '../shared/config.js';
import { roadDist } from '../shared/world.js';

const C = 3, N = Math.ceil(HALF * 2 / C);
const D8 = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

export class Nav {
  constructor(w) {
    const mk = pad => {
      const cost = new Float32Array(N * N);
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const x = i * C - HALF + C / 2, z = j * C - HALF + C / 2, e = Math.max(Math.abs(x), Math.abs(z));
        cost[j * N + i] = e > HALF - 60 ? 0 : pad > 1 ? (roadDist(x, z) < 5 ? 1 : 2.4) : 1.2 - (roadDist(x, z) < 6 ? 0.1 : 0);
      }
      const block = (x0, z0, x1, z1, v) => {
        for (let j = Math.floor((z0 - pad + HALF) / C); j <= Math.floor((z1 + pad + HALF) / C); j++) for (let i = Math.floor((x0 - pad + HALF) / C); i <= Math.floor((x1 + pad + HALF) / C); i++)
          if (i >= 0 && j >= 0 && i < N && j < N) cost[j * N + i] = v ? cost[j * N + i] && cost[j * N + i] + v : 0;
      };
      for (const b of w.buildings) block(b.x0, b.z0, b.x1, b.z1, 0);
      for (const p of w.pieces) if (p.b < 0) block(p.bb[0], p.bb[2], p.bb[3], p.bb[5], p.k === 'tree' ? 1.5 : pad > 1 && p.crush === 1 ? 3 : 0);
      return cost;
    };
    const dest = [...FLAGS, ...BASES]; // the intact map never changes, so every game shares one mesh
    if (Nav.cache) { Object.assign(this, Nav.cache); return; }
    this.foot = this.build(mk(0.45), dest); this.veh = this.build(mk(1.7), dest); Nav.cache = { foot: this.foot, veh: this.veh };
  }
  build(cost, dest) {
    return dest.map(g => {
      const dist = new Float32Array(N * N).fill(1e9), dir = new Int8Array(N * N).fill(-1), Q = [];
      const push = (k, d) => { const b = (d * 2) | 0; (Q[b] ||= []).push(k); }; // bucket queue, half a cell wide
      const gi = Math.floor((g.x + HALF) / C), gj = Math.floor((g.z + HALF) / C);
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const k = (gj + b) * N + gi + a; if (cost[k]) { dist[k] = Math.fround(Math.hypot(a, b)); push(k, dist[k]); } }
      for (let b0 = 0; b0 < Q.length; b0++) for (let c0 = 0; Q[b0] && c0 < Q[b0].length; c0++) {
        const k = Q[b0][c0], d = dist[k]; if (((d * 2) | 0) !== b0) continue; const i = k % N, j = (k / N) | 0;
        for (let q = 0; q < 8; q++) {
          const a = i + D8[q][0], b = j + D8[q][1]; if (a < 0 || b < 0 || a >= N || b >= N) continue; const m = b * N + a; if (!cost[m]) continue;
          if (q > 3 && (!cost[j * N + a] || !cost[b * N + i])) continue;
          const nd = Math.fround(d + cost[m] * (q > 3 ? 1.414 : 1)); if (nd < dist[m]) { dist[m] = nd; dir[m] = q < 4 ? (q + 2) % 4 : 4 + (q - 4 + 2) % 4; push(m, nd); }
        }
      }
      return dir;
    });
  }
  // Point to walk towards from (x,z) on the way to destination `to`, a few cells ahead.
  next(kind, to, x, z, ahead = 2) {
    const f = this[kind][to]; let i = Math.floor((x + HALF) / C), j = Math.floor((z + HALF) / C);
    if (i < 0 || j < 0 || i >= N || j >= N) return null;
    if (f[j * N + i] < 0) { // off the mesh: hop to the closest usable cell
      let bd = 1e9, bi = -1, bj; for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) { const m = i + a, n = j + b; if (m >= 0 && n >= 0 && m < N && n < N && f[n * N + m] >= 0 && a * a + b * b < bd) { bd = a * a + b * b; bi = m; bj = n; } }
      if (bi < 0) return null; return [bi * C - HALF + C / 2, bj * C - HALF + C / 2];
    }
    const d0 = f[j * N + i];
    for (let s = 0; s < ahead; s++) { const d = f[j * N + i]; if (d < 0 || (s && d !== d0)) break; i += D8[d][0]; j += D8[d][1]; }
    return [i * C - HALF + C / 2, j * C - HALF + C / 2];
  }
}
