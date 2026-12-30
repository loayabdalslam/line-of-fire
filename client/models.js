// Real scanned and modelled soldiers, weapons and vehicles (sources: assets/CREDITS.md), plus a few painted helpers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VEHICLES } from '/shared/config.js';
import { part } from './batch.js';

const V = THREE.Vector3;
export const box = (w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); return g.translate(x, y, z); };
export const cyl = (r1, r2, h, n = 12, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const g = new THREE.CylinderGeometry(r1, r2, h, n); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); return g.translate(x, y, z); };
const tube = (r, l, x, y, z, n = 10) => cyl(r, r, l, n, x, y, z, Math.PI / 2);
const cap = (r, l, x, y, z, sx = 1, sz = 1) => new THREE.CapsuleGeometry(r, l, 4, 10).scale(sx, 1, sz).translate(x, y, z);
const sph = (r, x, y, z, sx = 1, sy = 1, sz = 1, th = Math.PI) => new THREE.SphereGeometry(r, 14, 10, 0, Math.PI * 2, 0, th).scale(sx, sy, sz).translate(x, y, z);
const col = new THREE.Color();
export function paint(g, color, camo = 1) {
  if (!g.index) { /* keep */ } g.deleteAttribute('uv'); const n = g.attributes.position.count, c = new Float32Array(n * 3), k = new Float32Array(n).fill(camo); col.set(color);
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('camo', new THREE.BufferAttribute(k, 1)); return g;
}
export const merge = l => mergeGeometries(l.map(g => g.index ? g.toNonIndexed() : g));

const NOISE = `
float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
// Vertex-coloured PBR paint with procedural camouflage, dust and wear in object space.
export function vehiclePaint(o = {}, scale = 1.6, dark = 0.55) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05, ...o });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float camo; attribute vec3 tint; varying float vCamo; varying vec3 vObj, vTint;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCamo = camo; vObj = position; vTint = tint;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCamo; varying vec3 vObj, vTint;' + NOISE).replace('#include <color_fragment>', `#include <color_fragment>
      float c1 = n3(vObj * ${scale.toFixed(2)} + 3.), c2 = n3(vObj * ${(scale * 1.7).toFixed(2)} + 11.), g1 = n3(vObj * ${(scale * 9).toFixed(2)});
      vec3 cm = c1 > .56 ? vec3(${dark.toFixed(2)}) : c2 > .6 ? vec3(.78, .74, .62) : vec3(1.);
      if (vCamo > .5 && vCamo < 1.5) { diffuseColor.rgb *= cm; if (vTint.r > 0.) diffuseColor.rgb *= vTint; }
      diffuseColor.rgb *= .84 + g1 * .3; if (vTint.r < 0.) diffuseColor.rgb = vec3(.012, .009, .007) * (.6 + g1);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vCamo > 1.5 && vCamo < 2.5 && vTint.r >= 0.) roughnessFactor = .1;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vCamo > 2.5 && vTint.r >= 0.) totalEmissiveRadiance += vCamo > 3.5 ? vec3(.15, .7, 4.) : vec3(4.5, 3.9, 2.8);');
  };
  m.customProgramCacheKey = () => 'vp' + scale + dark; return m;
}


// ---- loading -------------------------------------------------------------------
const NAMES = ['ar', 'hk', 'ak', 'g36', 'smg', 'lmg', 'shotgun', 'sniper', 'vss', 'barrett', 'pistol', 'rpg', 'gl', 'nade', 'medbag', 'ammobag', 'hmg', 'tank', 'jeep', 'truck', 'amb', 'hind', 'uh60', 'ru', 'uk', 'crate', 'barrier', 'car', 'bags', 'tent'];
const ASSET = {}, gltf = new GLTFLoader();
async function image(url, srgb) {
  const t = new THREE.Texture(await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
  t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
await Promise.all(NAMES.map(async n => {
  const u = '/assets/models/' + n, [g, c, nm, r] = await Promise.all([gltf.loadAsync(u + '.glb'), image(u + '_c.webp', true), image(u + '_n.webp'), image(u + '_r.webp')]), a = ASSET[n] = { c, n: nm, r, geo: {}, at: {}, ex: g.scene.userData };
  g.scene.traverse(o => { if (o.isMesh) { a.geo[o.name] = o.geometry; a.at[o.name] = o.position.clone(); } });
}));
// Scanned PBR surface. `tint` (per instance): > 0 multiplies the colour, < 0 is a burnt-out hull.
// `cut` opens a round hole along the line of sight so optics can be looked through.
export const optic = { value: 0 };
function realMat(n, o = {}, cut = false) {
  const a = ASSET[n], m = new THREE.MeshStandardMaterial({ map: a.c, normalMap: a.n, normalScale: new THREE.Vector2(1, -1), roughnessMap: a.r, metalnessMap: a.r, aoMap: a.r, roughness: 1, metalness: 1, ...o });
  m.onBeforeCompile = s => {
    if (cut) s.uniforms.uCut = optic;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 tint; varying vec3 vTint;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = tint;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;' + (cut ? 'uniform float uCut;' : ''))
      .replace('#include <map_fragment>', (cut ? 'if (length(vViewPosition.xy) < uCut) discard;\n' : '') + '#include <map_fragment>\nif (vTint.r > 0.) diffuseColor.rgb *= vTint; else if (vTint.r < 0.) diffuseColor.rgb = vec3(.016, .012, .01) + diffuseColor.rgb * .05;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (vTint.r < 0.) { metalnessFactor = 0.; roughnessFactor = .95; }');
  };
  m.customProgramCacheKey = () => 'real' + cut; return m;
}

// ---- soldiers ------------------------------------------------------------------
export const PAR = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 0, 9];
const DOWN = new V(0, -1, 0), v3 = a => new V(...a);
// The scans are bound in a T-pose; the rig rests with its arms hanging, so arm binds include that turn.
export const RIG = ['ru', 'uk'].map(n => {
  const a = ASSET[n], J = a.ex.joints.map(v3), H = a.ex.hands.map(v3), bp = J.map(j => j.toArray()), inv = J.map(j => new THREE.Matrix4().makeTranslation(-j.x, -j.y, -j.z)), L = [];
  [[3, 4, 0], [5, 6, 1]].forEach(([u, l, h]) => {
    const L1 = J[u].distanceTo(J[l]), L2 = J[l].distanceTo(H[h]); L.push([L1, L2]); bp[l] = [bp[u][0], bp[u][1] - L1, bp[u][2]];
    for (const [b, p, q] of [[u, J[u], J[l]], [l, J[l], H[h]]]) inv[b].makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(DOWN, q.clone().sub(p).normalize())).setPosition(p).invert();
  });
  return { bp, inv, L, hi: a.geo.hi, lo: a.geo.lo, arms: a.geo.arms, mat: realMat(n, { metalness: 0 }) };
});
const PALM = 0.075;

const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qR = new THREE.Quaternion(), UP = new V(0, 1, 0);
function ik(up, lo, sh, tgt, [L1, L2], pole, roll = 0) { // two-bone arm: shoulder -> elbow -> palm
  L2 += PALM;
  const d = tgt.clone().sub(sh), l = Math.min(d.length(), L1 + L2 - 0.004); d.normalize(); const a = (L1 * L1 - L2 * L2 + l * l) / (2 * l), h = Math.sqrt(Math.max(0, L1 * L1 - a * a)), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  const el = sh.clone().addScaledVector(d, a).addScaledVector(p, h), hand = sh.clone().addScaledVector(d, l); qA.setFromUnitVectors(DOWN, el.clone().sub(sh).normalize()); qB.setFromUnitVectors(DOWN, hand.sub(el).normalize()); if (roll) qB.multiply(qR.setFromAxisAngle(UP, roll)); up.quaternion.copy(qA); lo.quaternion.copy(qA.clone().invert().multiply(qB));
}

export class Soldier {
  constructor(team) {
    this.g = new THREE.Group(); this.team = team; const R = this.rig = RIG[team], BP = R.bp, b = this.b = BP.map(() => new THREE.Object3D());
    BP.forEach((p, i) => { const q = PAR[i] < 0 ? [0, 0, 0] : BP[PAR[i]]; b[i].position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (PAR[i] >= 0) b[PAR[i]].add(b[i]); });
    const m = this.mesh = new THREE.Object3D(); m.add(b[0]); this.g.add(m); this.dy = 1.32 - BP[1][1];
    this.hand = new THREE.Group(); b[1].add(this.hand); this.wid = -1; this.phase = Math.random() * 6; this.st = 0; this.lie = 0; this.sp = 0;
  }
  weapon(k) { if (this.wid === k) return; this.wid = k; this.hand.clear(); this.gun = null; if (k && GUNS[k]) { this.gun = part(gunGeo(k), gunMat(k)); this.gun.lod = [gunGeo(k), gunGeo(k, true)]; this.hand.add(this.gun); } }
  // e: {speed, st, down, seat:'drive'|'sit'|'gun'|null, pitch, dead, carried, air}
  pose(e, dt) {
    const b = this.b, LL = this.rig.L[0], LR = this.rig.L[1], k = Math.min(1, dt * 11); this.sp += (e.speed - this.sp) * k; const flat = e.down || e.dead ? -1 : e.st === 2 ? 1 : 0;
    this.st += ((e.st === 1 && !e.seat ? 1 : 0) - this.st) * k; this.lie += (flat - this.lie) * Math.min(1, dt * 7); this.phase += dt * (3 + this.sp * 1.75);
    const s = Math.sin(this.phase), c = Math.cos(this.phase), m = Math.min(1, this.sp / 4), run = Math.min(1, Math.max(0, this.sp - 4.6) / 2), L = Math.abs(this.lie), up = 1 - L, amp = m * (0.55 + run * 0.4), cr = this.st;
    for (const x of b) x.rotation.set(0, 0, 0);
    this.mesh.rotation.set(-Math.PI / 2 * this.lie, 0, 0); this.mesh.position.set(0, L * 0.17, this.lie * 0.95);
    b[0].position.y = this.rig.bp[0][1] - cr * 0.42 * up + Math.abs(s) * 0.03 * m * up - (e.air ? 0 : 0);
    if (e.carried) { // over the carrier's right shoulder: legs in front, arms and head down his back
      this.mesh.rotation.set(Math.PI / 2 - 0.1, Math.PI, 0); this.mesh.position.set(0.24, 1.56, -this.rig.bp[0][1] + 0.06); b[0].position.y = this.rig.bp[0][1]; this.hand.visible = false; this.lie = -1;
      const w = s * 0.05 * m; b[1].rotation.x = -0.95 + w; b[2].rotation.x = -0.35; b[7].rotation.x = 1.15 - w; b[9].rotation.x = 1.02 - w; b[8].rotation.x = -0.35; b[10].rotation.x = -0.5; b[3].rotation.set(2.1 + w * 2, 0, -0.15); b[5].rotation.set(2.25 + w * 2, 0, 0.12); b[4].rotation.x = b[6].rotation.x = 0.25; return;
    }
    if (e.seat) {
      const gun = e.seat === 'gun'; b[0].position.y = gun ? this.rig.bp[0][1] : 0.45; if (!gun) for (const t of [7, 9]) { b[t].rotation.x = 1.5; b[t + 1].rotation.x = -1.5; b[t].rotation.z = (t === 7 ? -1 : 1) * 0.12; }
    } else {
      b[7].rotation.x = s * amp * up + cr * 1.35 + (e.air ? 0.5 : 0); b[9].rotation.x = -s * amp * up + cr * 0.75 + (e.air ? 0.1 : 0);
      b[8].rotation.x = -Math.max(0, c) * amp * 1.5 * up - cr * 1.65 - (e.air ? 0.8 : 0); b[10].rotation.x = -Math.max(0, -c) * amp * 1.5 * up - cr * 1.7 - (e.air ? 0.4 : 0);
      if (flat > 0) { b[7].rotation.z = -0.25; b[9].rotation.z = 0.25 + Math.abs(s) * m * 0.4; }
      if (flat < 0) { b[7].rotation.z = -0.2; b[9].rotation.x = 0.5; b[10].rotation.x = -0.8; }
    }
    const ap = flat ? (flat > 0 ? Math.PI * 0.03 : 0) : e.pitch; b[1].rotation.x = flat ? 0.05 : ap * 0.75 - run * 0.28 - cr * 0.12; b[1].rotation.y = flat || e.seat ? 0 : -s * 0.06 * m; b[2].rotation.x = flat > 0 ? 0.85 + e.pitch * 0.6 : flat < 0 ? -0.1 : ap * 0.25 + run * 0.2;
    this.hand.visible = flat >= 0 && !!this.wid && !e.noGun; this.hand.rotation.set(0, 0, 0);
    if (flat > 0) { this.hand.position.set(0.1, 0.62 - 0.3 + this.dy, -0.12); this.hand.rotation.x = Math.PI / 2; } else { const h = GUNS[this.wid]?.hold || [0.13, 0.3, -0.33]; this.hand.position.set(h[0], h[1] - 0.3 + this.dy + (e.ads ? 0.04 : 0), h[2] + (this.kick || 0)); } this.kick = (this.kick || 0) * 0.7;
    if (flat < 0) { b[3].rotation.z = -1.0; b[5].rotation.z = 0.8; b[6].rotation.z = 0.6; if (e.down) { b[5].rotation.set(0.9, 0, 0.1); b[6].rotation.x = 1.2; } return; }
    if (e.carry) { this.hand.visible = false; const P = b[5].position; b[1].rotation.x -= 0.16; b[2].rotation.set(0.1, 0.12, 0); b[3].rotation.x = -s * amp * 0.7; b[4].rotation.x = 0.5; ik(b[5], b[6], P, new V(P.x + 0.02, P.y - 0.02, -0.34), LR, new V(1, -0.8, 0)); return; }
    if (e.seat === 'drive') { for (const [u, l, x] of [[3, 4, -0.16], [5, 6, 0.16]]) ik(b[u], b[l], b[u].position, new V(x, 0.2, -0.42), x < 0 ? LL : LR, new V(x * 3, -1, 0.2)); return; }
    if (e.seat === 'gun') { for (const [u, l, x] of [[3, 4, -0.08], [5, 6, 0.08]]) ik(b[u], b[l], b[u].position, new V(x, 0.3, -0.45), x < 0 ? LL : LR, new V(x * 6, -1, 0.2)); return; }
    if (!this.wid) { b[3].rotation.x = -s * amp * 0.8; b[5].rotation.x = s * amp * 0.8; b[4].rotation.x = b[6].rotation.x = 0.5; return; }
    const G = GUNS[this.wid], off = this.hand, tr = new V(0.02, -0.03, 0.02), tl = new V(...G.left).add(new V(-0.015, -0.035, 0.02)); if (flat > 0) { tr.applyEuler(off.rotation); tl.applyEuler(off.rotation); }
    ik(b[5], b[6], b[5].position, tr.add(off.position), LR, new V(1.2, -0.9, 0.2)); ik(b[3], b[4], b[3].position, tl.add(off.position), LL, new V(-0.8, -1, 0), -0.9);
  }
}


// ---- weapons: grip at origin, barrel towards -Z -----------------------------------
// left: where the support hand holds; sight: eye line; cut: radius of the opening through the optic; dot: red dot distance.
const K = '#24262a', K2 = '#35383d';
export const GUNS = {
  ar: { muzzle: [0, 0.083, -0.61], sight: 0.139, cut: 0.0035, left: [0, 0.03, -0.33] },
  hk: { muzzle: [0, 0.085, -0.55], sight: 0.131, cut: 0.0035, left: [0, 0.045, -0.33] },
  ak: { muzzle: [0, 0.082, -0.65], sight: 0.15, cut: 0.009, dot: 1, left: [0, 0.055, -0.27] },
  g36: { muzzle: [0, 0.12, -0.64], sight: 0.242, left: [0, 0.075, -0.4], mat: { metalness: 0.25, color: 0x6a6a6a } },
  smg: { muzzle: [0, 0.1, -0.34], sight: 0.185, cut: 0.0125, dot: 1, left: [0, 0.03, -0.28], mat: { color: new THREE.Color(2.6, 2.6, 2.7) } },
  lmg: { muzzle: [0, 0.15, -0.72], sight: 0.222, left: [0, 0.07, -0.3] },
  shotgun: { muzzle: [0, 0.05, -0.78], sight: 0.078, rr: 0.45, left: [0, 0.01, -0.5] },
  sniper: { muzzle: [0, 0.04, -0.825], sight: 0.092, left: [0, -0.01, -0.36] },
  vss: { muzzle: [0, 0.08, -0.597], sight: 0.155, left: [0, 0.055, -0.22], mat: { metalness: 0.45, color: 0x8c8c8c } },
  barrett: { muzzle: [0, 0.135, -0.947], sight: 0.19, left: [0, 0.08, -0.33] },
  pistol: { muzzle: [0, 0.06, -0.178], sight: 0.076, rr: 0.5, left: [-0.012, -0.03, 0.01], hold: [0.06, 0.42, -0.5] },
  rpg: { muzzle: [0, 0.08, -0.66], sight: 0.16, sx: 0.03, left: [0, -0.02, -0.15], hold: [0.17, 0.4, -0.24] },
  gl: { muzzle: [0, 0.045, -0.485], sight: 0.12, left: [0, 0, -0.3] },
  nade: { muzzle: [0, 0, -0.1], sight: 0.1, left: [-0.16, -0.05, 0.02], hold: [0.16, 0.22, -0.36] },
  medbag: { muzzle: [0, 0, -0.1], sight: 0.1, vs: 0.62, left: [-0.14, 0, 0], hold: [0.05, 0.1, -0.42] },
  ammobag: { muzzle: [0, 0, -0.1], sight: 0.1, left: [-0.05, 0, 0], hold: [0.05, 0.1, -0.42] },
  repair: { muzzle: [0, 0.03, -0.25], sight: 0.12, left: [0, 0, -0.12], parts: () => [[tube(0.032, 0.2, 0, 0.02, -0.05), '#b8892c'], [tube(0.01, 0.16, 0, 0.03, -0.2), K2], [box(0.034, 0.1, 0.045, 0, -0.04, 0.03, 0.25), K]] },
};
const cache = {}, toolMat = vehiclePaint({ roughness: 0.48, metalness: 0.45 }, 14, 0.9);
export const gunGeo = (k, lo) => GUNS[k].parts ? cache[k] ||= merge(GUNS[k].parts().map(([g, c]) => paint(g, c, 0))) : ASSET[k].geo[lo ? 'lo' : 'hi'];
export const gunMat = (k, view) => GUNS[k]?.parts ? toolMat : cache[(view ? 'v:' : 'm:') + k] ||= realMat(k, GUNS[k]?.mat || {}, view);
for (const k in GUNS) { const G = GUNS[k], g = gunGeo(k), far = gunGeo(k, true); g.userData.noMirror = far.userData.noMirror = true; if (far !== g) far.userData.noShadow = true; g.computeBoundingBox(); G.hold ||= [0.13, 0.31, -0.09 - Math.max(0.12, g.boundingBox.max.z)]; }
// First-person arms: the soldier's own arms, posed once per weapon on the CPU.
export function viewArms(team, k) {
  const R = RIG[team], G = GUNS[k], id = 'a:' + team + k; if (cache[id]) return new THREE.Mesh(cache[id], R.mat);
  const B = [], put = (u, l, i, tgt, el, sh, roll) => { // el: elbow direction seen from the palm, sh: shoulder from the elbow
    const e = v3(el).normalize(), s = v3(sh).normalize(), E = v3(tgt).addScaledVector(e, R.L[i][1] + PALM), S = E.clone().addScaledVector(s, R.L[i][0]);
    B[u] = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(DOWN, s.negate())).setPosition(S).multiply(R.inv[u]);
    B[l] = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(DOWN, e.negate()).multiply(new THREE.Quaternion().setFromAxisAngle(UP, roll))).setPosition(E).multiply(R.inv[l]);
  };
  const l = G.left; put(5, 6, 1, [0.03, -0.03, 0.02], [0.3, -0.5, 0.85], [0.1, 0.2, 1], G.rr ?? 0.75); put(3, 4, 0, [l[0] - 0.02, l[1] - 0.045, l[2] + 0.02], [-0.42, -0.62, 0.7], [0, 0.25, 1], G.lr ?? -0.9);
  const src = R.arms, p = src.attributes.position, n = src.attributes.normal, si = src.attributes.skinIndex, sw = src.attributes.skinWeight, P = new Float32Array(p.count * 3), N = new Float32Array(p.count * 3), a = new V(), t = new V(), q = new V(), nm = B.map(m => m && new THREE.Matrix3().setFromMatrix4(m));
  for (let i = 0; i < p.count; i++) { let w = 0; t.set(0, 0, 0); q.set(0, 0, 0); for (let j = 0; j < 4; j++) { const b = si.getComponent(i, j), k = sw.getComponent(i, j); if (!B[b] || k <= 0) continue; w += k; t.addScaledVector(a.fromBufferAttribute(p, i).applyMatrix4(B[b]), k); q.addScaledVector(a.fromBufferAttribute(n, i).applyMatrix3(nm[b]), k); } if (w) t.divideScalar(w); t.toArray(P, i * 3); q.normalize().toArray(N, i * 3); }
  const g = cache[id] = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', src.attributes.uv); g.setIndex(src.index); return new THREE.Mesh(g, R.mat);
}

// ---- vehicles -------------------------------------------------------------------------
const PROTO = {}, BURNT = new THREE.Color(-1, 0, 0), TINT = [[1.12, 1.06, 0.86], [0.86, 0.82, 0.78], [1, 1, 1]].map(c => new THREE.Color(...c)), mats = {}, bodyMat = n => mats[n] ||= realMat(n, { side: THREE.DoubleSide });
const copy = o => { const n = o.bg ? part(o.bg, o.bm) : new THREE.Object3D(); n.name = o.name; n.wr = o.wr; n.steer = o.steer; n.rotation.order = o.rotation.order; n.position.copy(o.position); n.rotation.copy(o.rotation); for (const c of o.children) n.add(copy(c)); return n; };
const metal = vehiclePaint({ roughness: 0.7, metalness: 0.4, side: THREE.DoubleSide }), node = (name, x, y, z) => { const o = new THREE.Object3D(); o.name = name; o.position.set(x, y, z); return o; };
function mount(g, at, roof, name = 'mg') { // pintle-mounted .50 on its post
  const m = node(name, ...at); m.rotation.order = 'YXZ'; m.add(part(ASSET.hmg.geo.hi, bodyMat('hmg'))); g.add(m); g.add(part(paint(cyl(0.035, 0.06, at[1] - roof, 10, at[0], (at[1] + roof) / 2, at[2]), '#33352f', 0), metal));
}
// white square with a green cross on both sides and the back of the ambulance
const crossMat = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#d8d6cc'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#1f7a43'; x.fillRect(24, 8, 16, 48); x.fillRect(8, 24, 48, 16); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }); })();
function crossGeo(body) { // sits on the box panel: the widest point found at its height, mirrors ignored
  const p = body.attributes.position; let w = 0, z = 0; for (let i = 0; i < p.count; i++) { const y = p.getY(i), q = p.getZ(i); if (y > 1.5 && y < 2.2 && q > 0.2) { w = Math.max(w, Math.abs(p.getX(i))); z = Math.max(z, q); } }
  const l = [1, -1].map(k => new THREE.PlaneGeometry(0.72, 0.72).rotateY(k * Math.PI / 2).translate(k * (w + 0.012), 1.75, z * 0.55)), g = new THREE.BufferGeometry(); l.push(new THREE.PlaneGeometry(0.5, 0.5).translate(0.5, 1.85, z + 0.012)); for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(l.flatMap(q => [...q.attributes[k].array])), n)); g.setIndex(l.flatMap((q, j) => [...q.index.array].map(v => v + j * 4))); g.userData.noShadow = g.userData.noMirror = true; g.computeBoundingSphere(); return g;
}
// A spinning rotor smears into a disc: one soft sector per blade, a pale ring where the tips are.
const discMat = {}, disc = n => discMat[n] ||= (() => {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const u = (i + 0.5) / S * 2 - 1, w = (j + 0.5) / S * 2 - 1, r = Math.hypot(u, w), k = (j * S + i) * 4; if (r > 0.995) continue; let a = (Math.atan2(w, u) / (2 * Math.PI) + 1) * n % 1; a = Math.exp(-((a - 0.5) ** 2) * 26); const tip = r > 0.95 && r < 0.98 ? 1 : 0; im.data[k] = 26 + tip * 120; im.data[k + 1] = 27 + tip * 100; im.data[k + 2] = 28 + tip * 30; im.data[k + 3] = 255 * Math.min(1, r * 6) * (0.1 + a * (0.5 - r * 0.22) + tip * 0.06); }
  x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide });
})();
// The Black Hawk model carries fuel tanks on stub wings right in front of its doors. They are loose parts:
// drop every connected piece that sits there and sticks out, so the door guns get a clear view.
function noTanks(geo) {
  const p = geo.attributes.position, ix = geo.index ? geo.index.array : Uint32Array.from({ length: p.count }, (_, i) => i), id = new Int32Array(p.count), key = new Map(), box = new Map();
  const root = i => { while (id[i] !== i) i = id[i] = id[id[i]]; return i; };
  for (let i = 0; i < p.count; i++) { const k = Math.round(p.getX(i) * 500) + ',' + Math.round(p.getY(i) * 500) + ',' + Math.round(p.getZ(i) * 500); if (!key.has(k)) key.set(k, i); id[i] = key.get(k); }
  for (let i = 0; i < ix.length; i += 3) { const a = root(ix[i]); id[root(ix[i + 1])] = a; id[root(ix[i + 2])] = root(a); }
  for (const i of ix) { const r = root(i), z = p.getZ(i), b = box.get(r) || box.set(r, [0, 99, -99]).get(r); b[0] = Math.max(b[0], Math.abs(p.getX(i))); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], z); }
  const out = []; for (let i = 0; i < ix.length; i += 3) { const b = box.get(root(ix[i])); if (!(b[0] > 1.9 && b[1] > -2.2 && b[2] < 2.6)) out.push(ix[i], ix[i + 1], ix[i + 2]); }
  geo.setIndex(out); return geo;
}
const glass = new THREE.MeshStandardMaterial({ color: 0x0d1519, roughness: 0.07, metalness: 0.35, transparent: true, opacity: 0.6, side: THREE.DoubleSide });
function heli(g, type, A, M) {
  const T = VEHICLES[type], hush = q => { q.userData.noShadow = q.userData.noMirror = true; return q; };
  A.geo.rotor.userData.noMirror = A.geo.tail.userData.noMirror = true; A.geo.tail.computeBoundingBox(); const tr = A.geo.tail.boundingBox.max.y;
  for (const [k, n, r] of [['rotor', type === 'hind' ? 5 : 4, T.rotor[3]], ['tail', type === 'hind' ? 3 : 4, tr]]) {
    const R = node(k + 'N', ...A.at[k].toArray()), b = part(A.geo[k], M), q = new THREE.CircleGeometry(r, 40); if (k === 'rotor') q.rotateX(-Math.PI / 2); else q.rotateY(Math.PI / 2); const d = part(hush(q), disc(n)); b.name = k + 'B'; d.name = k + 'D'; R.add(b, d); g.add(R);
  }
  if (A.geo.glass) g.add(part(hush(A.geo.glass), glass));
  if (A.geo.turret) { const n = node('nose', ...A.at.turret.toArray()); n.rotation.order = 'YXZ'; n.add(part(A.geo.turret, M)); g.add(n); }
  T.seats.forEach((s, i) => { if (s.exposed && s.gun) mount(g, s.gun, 0.9, 'door' + i); });
}
// parachute: ribbed canopy with its lines, hung over the shoulders
const chuteGeo = merge([paint(new THREE.SphereGeometry(3.1, 20, 7, 0, Math.PI * 2, 0, Math.PI * 0.4).scale(1, 0.75, 1).translate(0, 4.6, 0), '#6f7350', 0), ...[...Array(10)].map((_, i) => { const a = i / 10 * Math.PI * 2, top = new V(Math.cos(a) * 2.93, 5.3, Math.sin(a) * 2.93), low = new V(Math.sign(Math.cos(a)) * 0.2, 1.5, 0), l = top.distanceTo(low), g = new THREE.CylinderGeometry(0.012, 0.012, l, 3); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), top.clone().sub(low).normalize())); const m = top.add(low).multiplyScalar(0.5); return paint(g.translate(m.x, m.y, m.z), '#c9c2ac', 0); })]);
export const chute = () => part(chuteGeo, metal);
function build(type) {
  const g = new THREE.Object3D(), A = ASSET[type], M = bodyMat(type); if (type === 'uh60') noTanks(A.geo.body); g.add(part(A.geo.body, M));
  for (const k in A.geo) if (k.startsWith('wheel')) { A.geo[k].userData.noShadow = A.geo[k].userData.noMirror = true; const w = part(A.geo[k], M); w.name = 'wheel'; w.wr = A.at[k].y; w.position.copy(A.at[k]); w.rotation.order = 'YXZ'; w.steer = k[6] === '0' ? 1 : 0; g.add(w); }
  if (VEHICLES[type].fly) heli(g, type, A, M);
  if (type === 'amb') g.add(part(crossGeo(A.geo.body), crossMat));
  if (type === 'tank') {
    const t = node('turret', 0, 1.5, 0.2), c = node('gun', 0.06, 0.32, -2.1); t.add(part(A.geo.turret.clone().translate(0, -1.5, -0.2), M)); c.add(part(A.geo.gun.clone().translate(-0.06, -1.82, 1.9), M)); t.add(c); g.add(t); mount(g, VEHICLES.tank.seats[1].gun, 2.3);
  } else if (type === 'jeep') mount(g, VEHICLES.jeep.seats[1].gun, 1.9);
  return g;
}
export class Vehicle {
  constructor(type, team) {
    this.type = type; const g = this.g = copy(PROTO[type] ||= build(type)); g.rotation.order = 'YXZ'; this.wheels = []; this.roll = 0; this.tint = TINT[team < 0 ? 2 : team];
    g.traverse(o => { if (o.name === 'wheel') { this.wheels.push(o); this.wr = o.wr; } else if (o.name) this[o.name] = o; }); this.gz = this.gun?.position.z; this.fly = VEHICLES[type].fly; this.spin = Math.random() * 6; if (this.fly) this.discs(false);
  }
  discs(on, both) { for (const k of ['rotor', 'tail']) { this[k + 'D'].visible = on; this[k + 'B'].visible = !on || both; } }
  burnt() { if (this.dead) return; this.dead = true; this.tint = BURNT; if (this.turret) { this.turret.rotation.z = 0.12; this.turret.position.y += 0.1; } if (this.fly) { this.discs(false); this.rotorN.rotation.z = 0.1; } }
  update(v, dt, steer = 0) {
    const g = this.g; g.position.set(v.x, v.y, v.z); g.rotation.set(v.pitch, v.yaw, v.roll); this.roll -= v.speed * dt / (this.wr || 1); for (const w of this.wheels) w.rotation.set(this.roll, w.steer ? steer * 0.45 : 0, 0);
    if (this.dead) return;
    if (this.fly) { // tp = rotor speed
      this.spin += dt * v.tp * 27; this.rotorN.rotation.y = this.spin; this.tailN.rotation.x = this.spin * 3.7; this.discs(v.tp > 0.6, v.tp < 0.8);
      const q = v.guns || []; if (this.nose) { const a = q[1] || [v.yaw, v.pitch - 0.05]; this.nose.rotation.set(a[1] - v.pitch, a[0] - v.yaw, 0); }
      for (const i of [1, 2]) if (this['door' + i]) { const s = i === 1 ? 1 : -1, a = q[i] || [v.yaw + s * Math.PI / 2, -0.35]; this['door' + i].rotation.set(a[1], a[0] - v.yaw, 0); } return;
    }
    if (this.turret) { this.turret.rotation.y = v.ty; this.gun.rotation.x = v.tp; this.gun.position.z += (this.gz - this.gun.position.z) * Math.min(1, dt * 5); }
    if (this.mg) this.mg.rotation.set(v.gp, v.gy - v.yaw, 0);
  }
}
// ---- trees ----------------------------------------------------------------------------------
// Bark and leaves share one draw call: `_leaf` picks the texture, leaves are cut out by alpha.
export const TREES = Object.fromEntries(await Promise.all(['palm', 'elm', 'beech', 'bush'].map(async n => {
  const u = '/assets/models/' + n, [g, leaf, bark] = await Promise.all([gltf.loadAsync(u + '.glb'), image(u + '_l.webp', true), n === 'bush' ? null : image(u + '_b.webp', true)]); let geo; g.scene.traverse(o => { if (o.isMesh) geo = o.geometry; });
  geo.computeBoundingSphere(); let rad = 0; const p = geo.attributes.position; for (let i = 0; i < p.count; i++) rad = Math.max(rad, Math.hypot(p.getX(i), p.getZ(i)));
  const patch = (m, lit) => { m.onBeforeCompile = s => {
    s.uniforms.uLeaf = { value: leaf }; s.uniforms.uBark = { value: bark || leaf };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float _leaf; varying float vLeaf; varying vec2 vTuv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = _leaf; vTuv = uv;').replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif (_leaf > .5) objectNormal = normalize(objectNormal * .35 + vec3(position.x, .35 + position.y * .5, position.z) * 1.4);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uLeaf, uBark; varying float vLeaf; varying vec2 vTuv;').replace('#include <map_fragment>', `vec4 tx = vLeaf > .5 ? texture2D(uLeaf, vTuv) : texture2D(uBark, vTuv); vec2 dx = dFdx(vTuv) * 1024., dy = dFdy(vTuv) * 1024.; float lod = max(0., .5 * log2(max(dot(dx, dx), dot(dy, dy)))); if (vLeaf > .5 && tx.a * (1. + lod * .45) < .42) discard; diffuseColor.rgb *= tx.rgb;${lit ? ' if (vLeaf > .5) diffuseColor.rgb *= vec3(1.02, .94, .66);' : ''}`);
  }; m.customProgramCacheKey = () => 'tree' + m.type; return m; };
  return [n, { geo, rad, mat: patch(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), true), flat: patch(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), true), depth: patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide })) }];
})));
const tentB = await image('/assets/models/tentb_c.webp', true);
// ---- props --------------------------------------------------------------------------------
export const PROPS = Object.fromEntries(['crate', 'barrier', 'car', 'bags', 'tent'].map(n => { const g = ASSET[n].geo; g.hi.computeBoundingBox(); return [n, { hi: g.hi, lo: g.lo, mat: bodyMat(n), size: g.hi.boundingBox.getSize(new V()), mid: g.hi.boundingBox.getCenter(new V()) }]; }));
PROPS.tentb = { ...PROPS.tent, mat: Object.assign(realMat('tent', { side: THREE.DoubleSide }), { map: tentB }) };
for (const n in PROPS) { const p = PROPS[n]; p.lo.userData.noShadow = !n.startsWith('tent') && n !== 'car'; p.lo.userData.noMirror = p.lo.userData.noShadow; }
