// Particles, tracers, debris, decals and flash lights. All pooled, no allocation per shot.
import * as THREE from 'three';
import { canvasTex } from './gfx.js';

const D = new THREE.Object3D(), C = new THREE.Color(), rnd = (a, b) => a + Math.random() * (b - a);

class Particles {
  constructor(scene, n, additive, tex) {
    this.n = n; this.i = 0; this.p = Array.from({ length: n }, () => ({ l: 0 }));
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.c = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.r = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); g.setAttribute('a', this.a); g.setAttribute('c', this.c); g.setAttribute('r', this.r);
    const m = new THREE.ShaderMaterial({
      uniforms: { t: { value: tex }, gain: { value: additive ? 2.2 : 1 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'attribute vec4 a; attribute vec4 c; attribute float r; varying vec4 vC; varying vec2 vU; void main(){ vC=c; vU=position.xy*.5+.5; float s=sin(r),k=cos(r); vec4 p=modelViewMatrix*vec4(a.xyz,1.); p.xy+=mat2(k,s,-s,k)*position.xy*a.w; gl_Position=projectionMatrix*p; }',
      fragmentShader: 'uniform sampler2D t; uniform float gain; varying vec4 vC; varying vec2 vU; void main(){ vec4 x=texture2D(t,vU); gl_FragColor=vec4(vC.rgb*x.rgb*gain, vC.a*x.a); if(gl_FragColor.a<.004) discard;\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = additive ? 6 : 5; scene.add(o);
  }
  add(x, y, z, vx, vy, vz, life, s0, s1, color, alpha, grav = 0, drag = 1) { const p = this.p[this.i = (this.i + 1) % this.n]; C.set(color); Object.assign(p, { x, y, z, vx, vy, vz, l: life, L: life, s0, s1, cr: C.r, cg: C.g, cb: C.b, al: alpha, g: grav, d: drag, r: Math.random() * 6.28, rv: rnd(-0.6, 0.6) }); }
  step(dt) {
    let n = 0; const A = this.a.array, K = this.c.array, R = this.r.array;
    for (const p of this.p) {
      if (p.l <= 0) continue; p.l -= dt; if (p.l <= 0) continue; const k = Math.exp(-p.d * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += p.rv * dt; const t = 1 - p.l / p.L;
      A[n * 4] = p.x; A[n * 4 + 1] = p.y; A[n * 4 + 2] = p.z; A[n * 4 + 3] = p.s0 + (p.s1 - p.s0) * Math.sqrt(t); K[n * 4] = p.cr; K[n * 4 + 1] = p.cg; K[n * 4 + 2] = p.cb; K[n * 4 + 3] = p.al * Math.min(1, t * 12) * (1 - t) * (1 - t * 0.3); R[n++] = p.r;
    }
    this.g.instanceCount = n; this.a.needsUpdate = this.c.needsUpdate = this.r.needsUpdate = true;
  }
}
export class Fx {
  constructor(scene, world, q) {
    this.w = world; this.scene = scene;
    const puff = canvasTex(128, (g, n) => { for (let i = 0; i < 38; i++) { const a = Math.random() * 6.28, d = Math.random() * 30, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, r = 12 + Math.random() * 20, k = g.createRadialGradient(x, y, 0, x, y, r), v = 190 + Math.random() * 65 | 0; k.addColorStop(0, `rgba(${v},${v},${v},.24)`); k.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = k; g.fillRect(0, 0, n, n); } });
    const glow = canvasTex(64, (g) => { const k = g.createRadialGradient(32, 32, 0, 32, 32, 32); k.addColorStop(0, '#fff'); k.addColorStop(0.3, 'rgba(255,255,255,.55)'); k.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = k; g.fillRect(0, 0, 64, 64); });
    this.smoke = new Particles(scene, q > 1 ? 1600 : q ? 1000 : 500, false, puff); this.fire = new Particles(scene, q ? 700 : 300, true, glow);
    this.tr = []; const tm = this.trM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd9a0).multiplyScalar(3), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), 160); tm.frustumCulled = false; scene.add(tm);
    this.db = []; const dm = this.dbM = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: 0xb3a88f, roughness: 1, flatShading: true }), q ? 420 : 180); dm.frustumCulled = false; dm.castShadow = q > 1; scene.add(dm);
    const mk = (n, tex, o) => { const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, opacity: o, fog: true }), n); m.frustumCulled = false; m.k = 0; D.scale.setScalar(0); D.updateMatrix(); for (let i = 0; i < n; i++) m.setMatrixAt(i, D.matrix); scene.add(m); return m; };
    this.scorch = mk(90, canvasTex(128, (g) => { for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28, d = Math.random() ** 1.6 * 46, r = 8 + Math.random() * 16, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, k = g.createRadialGradient(x, y, 0, x, y, r); k.addColorStop(0, 'rgba(16,12,9,.3)'); k.addColorStop(1, 'rgba(16,12,9,0)'); g.fillStyle = k; g.fillRect(0, 0, 128, 128); } }), 0.95);
    this.holes = mk(260, canvasTex(32, (g) => { const k = g.createRadialGradient(16, 16, 1, 16, 16, 14); k.addColorStop(0, '#0c0a08'); k.addColorStop(0.3, 'rgba(25,20,16,.95)'); k.addColorStop(0.55, 'rgba(205,195,175,.5)'); k.addColorStop(1, 'rgba(200,190,170,0)'); g.fillStyle = k; g.fillRect(0, 0, 32, 32); }), 1);
    this.lights = Array.from({ length: q ? 3 : 1 }, () => { const l = new THREE.PointLight(0xffa24a, 0, 40, 1.6); scene.add(l); return l; }); this.li = 0; this.later = []; this.proj = new Map(); this.shake = 0; this.t = 0;
    this.rocketGeo = new THREE.CapsuleGeometry(0.05, 0.4, 3, 8).rotateX(Math.PI / 2); this.nadeGeo = new THREE.SphereGeometry(0.06, 8, 6); this.projMat = new THREE.MeshStandardMaterial({ color: 0x46502f });
  }
  light(x, y, z, i, r) { const l = this.lights[this.li = (this.li + 1) % this.lights.length]; l.position.set(x, y, z); l.intensity = i; l.distance = r; }
  decal(m, x, y, z, axis, dirSign, size) { D.position.set(x, y, z); D.rotation.set(0, 0, 0); if (axis === 1) D.rotation.set(-Math.PI / 2, 0, Math.random() * 6); else if (axis === 0) D.rotation.y = dirSign < 0 ? Math.PI / 2 : -Math.PI / 2; else D.rotation.y = dirSign < 0 ? 0 : Math.PI; D.scale.setScalar(size); D.updateMatrix(); m.setMatrixAt(m.k = (m.k + 1) % m.count, D.matrix); m.instanceMatrix.needsUpdate = true; }
  muzzle(x, y, z, d, big) {
    const s = big ? 5 : 1; this.fire.add(x + d[0] * 0.1, y + d[1] * 0.1, z + d[2] * 0.1, d[0], d[1], d[2], 0.05, 0.12 * s, 0.3 * s, '#ffcf80', 1); this.fire.add(x + d[0] * 0.3 * s, y + d[1] * 0.3 * s, z + d[2] * 0.3 * s, d[0] * 4, d[1] * 4, d[2] * 4, 0.05, 0.08 * s, 0.2 * s, '#ff9a3c', 0.9);
    if (big || Math.random() < 0.35) this.smoke.add(x + d[0] * 0.4, y + d[1] * 0.4, z + d[2] * 0.4, d[0] * 2.5, d[1] * 2.5 + 0.3, d[2] * 2.5, big ? 2.2 : 0.7, 0.1 * s, 0.4 * s, '#cfc8ba', 0.28, 0, 2.5); if (big) for (let i = 0; i < 14; i++) this.smoke.add(x, y - 1.4, z, rnd(-6, 6), rnd(0, 1.4), rnd(-6, 6), rnd(1, 2.4), 0.6, 2.8, '#b8a381', 0.4, 0, 2.6);
  }
  // A shot seen by this client: tracer now, impact when the round would arrive.
  shot(o, d, w, from, bodies) {
    const max = 420, h = this.w.raycast(o[0], o[1], o[2], d[0], d[1], d[2], max); let len = h ? h.t : max, blood = false;
    if (bodies) for (const b of bodies) { const ex = b.x - o[0], ey = b.y + 1 - o[1], ez = b.z - o[2], t = ex * d[0] + ey * d[1] + ez * d[2]; if (t < 1.5 || t > len) continue; const px = ex - d[0] * t, py = ey - d[1] * t, pz = ez - d[2] * t; if (px * px + pz * pz < 0.12 && Math.abs(py) < 0.95) { len = t; blood = true; } }
    if (this.tr.length < 160) { const s = from || o, x = o[0] + d[0] * len - s[0], y = o[1] + d[1] * len - s[1], z = o[2] + d[2] * len - s[2], l = Math.hypot(x, y, z) || 1; this.tr.push({ o: s, d: [x / l, y / l, z / l], p: 0, len: l, sp: Math.min(w.speed, 620) }); }
    if (len >= max) return; const P = [o[0] + d[0] * len, o[1] + d[1] * len, o[2] + d[2] * len];
    this.later.push([this.t + len / w.speed, () => {
      if (blood) { for (let i = 0; i < 5; i++) this.smoke.add(P[0], P[1], P[2], d[0] * 2 + rnd(-1, 1), rnd(-0.5, 1), d[2] * 2 + rnd(-1, 1), 0.45, 0.05, 0.28, '#6e1210', 0.6, 3, 2); return; }
      const ax = h.axis, n = [0, 0, 0]; n[ax] = -Math.sign(d[ax]) || 1; if (!h.p) { n[0] = 0; n[1] = 1; n[2] = 0; } const c = h.p ? (h.p.mat === 'wood' ? '#8a6a42' : '#cfc3aa') : '#b59c74', big = w.heavy ? 1.8 : 1;
      for (let i = 0; i < 4; i++) this.smoke.add(P[0], P[1], P[2], n[0] * rnd(1, 4) + rnd(-0.6, 0.6), n[1] * rnd(1, 4) + rnd(0, 1), n[2] * rnd(1, 4) + rnd(-0.6, 0.6), rnd(0.4, 1), 0.06 * big, 0.5 * big, c, 0.5, 1, 3);
      if (h.p && /metal|container|rust/.test(h.p.mat)) for (let i = 0; i < 6; i++) this.fire.add(P[0], P[1], P[2], n[0] * 4 + rnd(-3, 3), n[1] * 4 + rnd(-1, 4), n[2] * 4 + rnd(-3, 3), rnd(0.15, 0.4), 0.03, 0.01, '#ffc870', 1, 9);
      if (h.p && h.p.alive) this.decal(this.holes, P[0] + n[0] * 0.012, P[1] + n[1] * 0.012, P[2] + n[2] * 0.012, ax, Math.sign(d[ax]), 0.13 * big); this.onImpact?.(P, h.p);
    }]);
  }
  chunk(x, y, z, s, v = 6) { if (this.db.length >= this.dbM.count) this.db.shift(); this.db.push({ x, y, z, vx: rnd(-v, v), vy: rnd(1, v * 1.3), vz: rnd(-v, v), s: [s * rnd(0.5, 1.3), s * rnd(0.4, 1), s * rnd(0.5, 1.3)], r: rnd(0, 6), rv: rnd(-9, 9), l: rnd(5, 11) }); }
  explosion(x, y, z, r, soft) {
    const k = r / 6; for (let i = 0; i < 12; i++) this.fire.add(x + rnd(-1, 1) * k, y + rnd(0, 1.5) * k, z + rnd(-1, 1) * k, rnd(-5, 5) * k, rnd(1, 8) * k, rnd(-5, 5) * k, rnd(0.18, 0.5), 1.1 * k, 3.4 * k, i % 3 ? '#ff8a2b' : '#ffe0a0', 0.9, 0, 3);
    for (let i = 0; i < 26; i++) this.smoke.add(x + rnd(-1, 1) * k, y + rnd(0, 1) * k, z + rnd(-1, 1) * k, rnd(-6, 6) * k, rnd(1, 9) * k, rnd(-6, 6) * k, rnd(1.6, 4.8), 1 * k, rnd(3, 5.5) * k, i % 3 ? '#51493f' : '#1f1b18', 0.7, -0.4, 1.9); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.28; this.smoke.add(x, y + 0.2, z, Math.cos(a) * 13 * k, 0.6, Math.sin(a) * 13 * k, rnd(1, 2), 0.7, 3 * k, '#b39d7b', 0.45, 0, 3.4); }
    for (let i = 0; i < 22; i++) this.fire.add(x, y + 0.4, z, rnd(-15, 15) * k, rnd(3, 17) * k, rnd(-15, 15) * k, rnd(0.4, 1.2), 0.09, 0.02, '#ffb454', 1, 14, 0.6); for (let i = 0; i < (soft ? 4 : 12); i++) this.chunk(x, y + 0.3, z, 0.17, 9 * k);
    this.light(x, y + 1.6, z, 900 * k, 45 * k); const g = this.w.height(x, z); if (y - g < 1.4) this.decal(this.scorch, x, g + 0.05, z, 1, 1, r * 1.35);
  }
  breakPiece(p) { const [x0, y0, z0, x1, y1, z1] = p.bb, n = Math.min(12, 3 + (x1 - x0) * (y1 - y0) * (z1 - z0) * 1.6 | 0); if (p.k === 'tree') { for (let i = 0; i < 8; i++) this.smoke.add(p.cx + rnd(-1, 1), y0 + rnd(1, 4), p.cz + rnd(-1, 1), rnd(-2, 2), 0.5, rnd(-2, 2), 1.2, 0.5, 1.6, '#6a7444', 0.6, 1.5, 1); return; } for (let i = 0; i < n; i++) this.chunk(rnd(x0, x1), rnd(y0, y1), rnd(z0, z1), 0.36, 4); for (let i = 0; i < n; i++) this.smoke.add(rnd(x0, x1), rnd(y0, y1), rnd(z0, z1), rnd(-2, 2), rnd(0, 1.5), rnd(-2, 2), rnd(1.2, 3), 0.7, 2.8, '#c4b79d', 0.5, 0, 1.6); }
  collapse(b, fl) { const h = (b.floors - fl) * b.H, y = b.y + fl * b.H; for (let i = 0; i < 90; i++) this.smoke.add(rnd(b.x0, b.x1), y + rnd(0, h), rnd(b.z0, b.z1), rnd(-6, 6), rnd(-1, 3), rnd(-6, 6), rnd(3, 8.5), 2, rnd(6, 11), i % 3 ? '#c2b59b' : '#988c77', 0.62, 0, 0.9); for (let i = 0; i < 60; i++) this.chunk(rnd(b.x0, b.x1), y + rnd(0, h), rnd(b.z0, b.z1), rnd(0.3, 0.9), 5); }
  burn(x, y, z, k = 1) { this.fire.add(x + rnd(-0.8, 0.8) * k, y, z + rnd(-0.8, 0.8) * k, 0, rnd(1.5, 3), 0, rnd(0.4, 0.8), 0.7 * k, 0.2, '#ff7a22', 0.75); if (Math.random() < 0.6) this.smoke.add(x + rnd(-0.4, 0.4) * k, y + 0.8, z + rnd(-0.4, 0.4) * k, rnd(0.3, 1.5), rnd(2.8, 4.6), rnd(-0.6, 0.5), rnd(4, 8), 0.6 * k, rnd(2.6, 4.6) * k, Math.random() < 0.5 ? '#2b2622' : '#4a423b', 0.4, -0.15, 0.12); }
  dust(x, y, z, k) { this.smoke.add(x + rnd(-0.4, 0.4), y + 0.15, z + rnd(-0.4, 0.4), rnd(-0.8, 0.8), rnd(0.2, 1), rnd(-0.8, 0.8), rnd(1, 2.4), 0.4, 2.2 * k, '#bda986', 0.26 * k, 0, 1.2); }
  wash(x, y, z, r, k) { const a = Math.random() * 6.28, c = Math.cos(a), s = Math.sin(a), v = rnd(7, 13); this.smoke.add(x + c * r, y + 0.25, z + s * r, c * v, rnd(0.3, 1.6), s * v, rnd(0.9, 2), 0.7, rnd(2.4, 4), '#bda986', 0.3 * k, 0, 1.3); } // rotor downwash rolling outwards
  spawnProj(id, w, p) { const rocket = w.kind !== 'lob', m = new THREE.Mesh(rocket ? this.rocketGeo : this.nadeGeo, this.projMat); this.scene.add(m); this.proj.set(id, { m, w, ...p, life: w.fuse || 7.5, rocket }); }
  endProj(id) { const p = this.proj.get(id); if (p) { this.scene.remove(p.m); this.proj.delete(id); } }
  step(dt) {
    this.t += dt; if (this.later.length) this.later = this.later.filter(l => l[0] > this.t || l[1]());
    for (const l of this.lights) l.intensity *= Math.exp(-dt * 13);
    let n = 0; this.tr = this.tr.filter(t => { t.p += t.sp * dt; const a = Math.max(0, t.p - 9), b = Math.min(t.len, t.p); if (a >= t.len) return false; const m = (a + b) / 2; D.position.set(t.o[0] + t.d[0] * m, t.o[1] + t.d[1] * m, t.o[2] + t.d[2] * m); D.lookAt(D.position.x + t.d[0], D.position.y + t.d[1], D.position.z + t.d[2]); D.scale.set(0.022, 0.022, b - a); D.updateMatrix(); if (n < 160) this.trM.setMatrixAt(n++, D.matrix); return true; }); this.trM.count = n; this.trM.instanceMatrix.needsUpdate = true;
    n = 0; this.db = this.db.filter(c => { c.l -= dt; if (c.l < 0) return false; if (!c.z0) { c.vy -= 13 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.r += c.rv * dt; const g = this.w.height(c.x, c.z) + c.s[1] * 0.25; if (c.y < g) { c.y = g; if (Math.abs(c.vy) < 1.6) c.z0 = true; c.vy *= -0.32; c.vx *= 0.55; c.vz *= 0.55; c.rv *= 0.5; } } const f = Math.min(1, c.l); D.position.set(c.x, c.y, c.z); D.rotation.set(c.r, c.r * 0.7, 0); D.scale.set(c.s[0] * f, c.s[1] * f, c.s[2] * f); D.updateMatrix(); this.dbM.setMatrixAt(n++, D.matrix); return true; }); this.dbM.count = n; this.dbM.instanceMatrix.needsUpdate = true;
    for (const [id, p] of this.proj) { p.life -= dt; if (p.life < -0.5) { this.endProj(id); continue; } const l = Math.hypot(p.vx, p.vy, p.vz) * dt; if (l > 1e-3 && !p.stop) { const h = this.w.raycast(p.x, p.y, p.z, p.vx * dt / l, p.vy * dt / l, p.vz * dt / l, l + 0.05); if (h) { if (p.w.contact || p.rocket) p.stop = true; else if (h.axis === 1) { p.vy = Math.abs(p.vy) > 1 ? -p.vy * 0.35 : 0; p.vx *= 0.6; p.vz *= 0.6; p.y += 0.05; } else if (h.axis === 0) p.vx *= -0.4; else p.vz *= -0.4; } else { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; } p.vy -= 9.81 * (p.w.grav ?? 1) * dt; }
      p.m.position.set(p.x, p.y, p.z); p.m.lookAt(p.x - p.vx, p.y - p.vy, p.z - p.vz); if (p.rocket) { this.fire.add(p.x, p.y, p.z, 0, 0, 0, 0.09, 0.4, 0.1, '#ffb050', 1); if (p.w.kind === 'rocket') this.smoke.add(p.x, p.y, p.z, rnd(-0.4, 0.4), rnd(-0.2, 0.5), rnd(-0.4, 0.4), 1.7, 0.2, 1, '#d5cfc3', 0.5); } }
    this.smoke.step(dt); this.fire.step(dt);
  }
}
