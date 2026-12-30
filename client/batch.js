// Turns moving objects into instanced draws: every vehicle part, weapon and soldier of
// the same kind is one draw call, however many are on screen.
import * as THREE from 'three';

const M = new THREE.Matrix4(), S = new THREE.Sphere(), F = new THREE.Frustum(), T = new THREE.Vector3();

// A drawable node inside a normal Object3D hierarchy; it renders nothing by itself.
export function part(geo, mat) { const o = new THREE.Object3D(); o.bg = geo; o.bm = mat; return o; }

export class Batcher {
  constructor(scene) { this.scene = scene; this.map = new Map(); }
  begin(cam) {
    this.cam = cam.position; F.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const b of this.map.values()) b.n = 0;
  }
  // Off-screen objects are skipped, except close ones whose shadow may still be visible.
  sees(p, r) { S.center.set(p.x, p.y + 1, p.z); S.radius = r; const d = this.cam.distanceToSquared(T.copy(p)); return d < 1600 || d < (this.far ?? 422500) && F.intersectsSphere(S); }
  draw(root, tint, ready) {
    if (!ready) root.updateWorldMatrix(true, true);
    root.traverseVisible(o => {
      if (!o.bg) return; let b = this.map.get(o.bg); if (!b || b.n >= b.cap) b = this.grow(o.bg, o.bm, b);
      o.matrixWorld.toArray(b.m.instanceMatrix.array, b.n * 16); if (tint) { b.t.array[b.n * 3] = tint.r; b.t.array[b.n * 3 + 1] = tint.g; b.t.array[b.n * 3 + 2] = tint.b; } else b.t.array.fill(0, b.n * 3, b.n * 3 + 3); b.n++;
    });
  }
  grow(geo, mat, old) {
    const cap = old ? old.cap * 2 : 16, g = new THREE.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); g.setIndex(geo.index);
    const t = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); g.setAttribute('tint', t); const m = new THREE.InstancedMesh(g, mat, cap); m.frustumCulled = false; m.castShadow = !geo.userData.noShadow; if (geo.userData.noMirror) m.layers.set(1); m.receiveShadow = true; this.scene.add(m);
    const b = { m, t, cap, n: old ? old.n : 0 }; if (old) { m.instanceMatrix.array.set(old.m.instanceMatrix.array); t.array.set(old.t.array); this.scene.remove(old.m); old.m.dispose(); } this.map.set(geo, b); return b;
  }
  end() { for (const b of this.map.values()) { b.m.count = b.n; b.m.visible = b.n > 0; if (b.n) { b.m.instanceMatrix.needsUpdate = true; b.t.needsUpdate = true; } } }
}

// Skinned crowd: bone matrices live in a float texture, one row per soldier, four weights per vertex.
export class Crowd {
  constructor(scene, geo, material, inv, cap = 96) {
    this.nb = inv.length; this.cap = cap; this.data = new Float32Array(this.nb * 16 * cap); this.inv = inv;
    const tex = this.tex = new THREE.DataTexture(this.data, this.nb * 4, cap, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
    const patch = (m, base) => { m.onBeforeCompile = s => {
      base?.(s); s.uniforms.uBones = { value: tex };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 skinIndex, skinWeight; uniform highp sampler2D uBones;
        mat4 oneB(float b){ int i = int(b + .5) * 4, r = gl_InstanceID; return mat4(texelFetch(uBones, ivec2(i, r), 0), texelFetch(uBones, ivec2(i + 1, r), 0), texelFetch(uBones, ivec2(i + 2, r), 0), texelFetch(uBones, ivec2(i + 3, r), 0)); }
        mat4 boneM(){ mat4 m = oneB(skinIndex.x) * skinWeight.x; if (skinWeight.y > 0.) m += oneB(skinIndex.y) * skinWeight.y; if (skinWeight.z > 0.) m += oneB(skinIndex.z) * skinWeight.z; if (skinWeight.w > 0.) m += oneB(skinIndex.w) * skinWeight.w; return m; }`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = (boneM() * vec4(position, 1.)).xyz;').replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = mat3(boneM()) * objectNormal;');
    }; m.customProgramCacheKey = () => 'crowd' + m.type; return m; };
    const mat = material.clone(); patch(mat, material.onBeforeCompile); const m = this.m = new THREE.InstancedMesh(geo, mat, cap); for (let i = 0; i < cap; i++) m.setMatrixAt(i, M.identity());
    m.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; scene.add(m); this.n = 0;
  }
  begin() { this.n = 0; }
  draw(bones) { if (this.n >= this.cap) return; const o = this.n++ * this.nb * 16; for (let i = 0; i < this.nb; i++) M.multiplyMatrices(bones[i].matrixWorld, this.inv[i]).toArray(this.data, o + i * 16); }
  end() { this.m.count = this.n; this.m.visible = this.n > 0; if (this.n) this.tex.needsUpdate = true; }
}

// A huge static set (walls, trees, grass, stones). Only the instances within a ring around the
// camera are uploaded; the active list is rebuilt when the camera has moved a cell or so.
const CELL = 40;
export class Field {
  constructor(scene, geo, mat, n, o = {}) {
    Object.assign(this, { r0: 0, r1: 600, step: 30, ...o }); this.n = 0; this.mx = new Float32Array(n * 16); this.off = new Uint8Array(n); this.act = new Int32Array(n).fill(-1); this.cells = new Map(); this.at = [1e9, 0]; this.dirty = false;
    if (o.color) this.col = new Float32Array(n * 3); if (o.layer) this.lay = new Float32Array(n); this.args = [scene, geo, mat];
  }
  add(m, color, layer) {
    const i = this.n++; m.toArray(this.mx, i * 16); if (color) color.toArray(this.col, i * 3); if (this.lay) this.lay[i] = layer; const k = (Math.floor(this.mx[i * 16 + 12] / CELL) + 512) * 1024 + Math.floor(this.mx[i * 16 + 14] / CELL) + 512; let c = this.cells.get(k); if (!c) this.cells.set(k, c = []); c.push(i); return i;
  }
  build() { // room for the densest view
    let cap = 0; const R = this.r1 + this.step; for (const k of this.cells.keys()) { const x = (Math.floor(k / 1024) - 512 + 0.5) * CELL, z = (k % 1024 - 512 + 0.5) * CELL; let n = 0; for (const [q, l] of this.cells) if (Math.hypot((Math.floor(q / 1024) - 512 + 0.5) * CELL - x, (q % 1024 - 512 + 0.5) * CELL - z) < R + CELL * 1.5) n += l.length; if (n > cap) cap = n; }
    const [scene, geo, mat] = this.args, m = this.m = new THREE.InstancedMesh(geo, mat, Math.max(1, cap)); m.count = 0; m.frustumCulled = false; m.castShadow = !!this.cast; m.receiveShadow = this.receive !== false; if (this.depth) m.customDepthMaterial = this.depth; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (this.col) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count * 3), 3); if (this.lay) geo.setAttribute('layer', this.la = new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count), 1)); scene.add(m); return this;
  }
  set(i, on) { this.off[i] = on ? 0 : 1; const a = this.act[i]; if (a >= 0) { if (on) this.m.instanceMatrix.array.set(this.mx.subarray(i * 16, i * 16 + 16), a * 16); else this.m.instanceMatrix.array.fill(0, a * 16, a * 16 + 16); this.m.instanceMatrix.addUpdateRange(a * 16, 16); this.m.instanceMatrix.needsUpdate = true; } else if (on) this.dirty = true; }
  update(x, z) {
    if (!this.dirty && Math.hypot(x - this.at[0], z - this.at[1]) < this.step) return; this.at = [x, z]; this.dirty = false; this.act.fill(-1); const m = this.m, A = m.instanceMatrix, R = this.r1 + this.step, full = m.instanceMatrix.count; let n = 0;
    const i0 = Math.floor((x - R) / CELL), i1 = Math.floor((x + R) / CELL), j0 = Math.floor((z - R) / CELL), j1 = Math.floor((z + R) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = this.cells.get((i + 512) * 1024 + j + 512); if (!l) continue;
      for (const q of l) { if (this.off[q] || n >= full) continue; const o = q * 16, dx = this.mx[o + 12] - x, dz = this.mx[o + 14] - z, d = dx * dx + dz * dz; if (d > this.r1 * this.r1 || d < this.r0 * this.r0) continue; A.array.set(this.mx.subarray(o, o + 16), n * 16); if (this.col) m.instanceColor.array.set(this.col.subarray(q * 3, q * 3 + 3), n * 3); if (this.lay) this.la.array[n] = this.lay[q]; this.act[q] = n++; }
    }
    m.count = n; m.visible = n > 0; const up = (a, k) => { a.clearUpdateRanges(); a.addUpdateRange(0, n * k); a.needsUpdate = true; }; up(A, 16); if (this.col) up(m.instanceColor, 3); if (this.la) up(this.la, 1);
  }
}
