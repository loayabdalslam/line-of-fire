// Scene, lighting, terrain and the destructible world (instanced boxes).
import * as THREE from 'three';
import { LAYERS, L } from './textures.js';
import { HALF, FLAGS, BASES, PADS, TEAMS, rng32 } from '/shared/config.js';
import { TG, TN, ROADS, noise, roadDist } from '/shared/world.js';
import { box, cyl, merge, paint, vehiclePaint, RIG, PROPS, TREES, GUNS, gunGeo, gunMat } from './models.js';
import { Batcher, Crowd, Field, part } from './batch.js';
import { Mirror } from './mirror.js';
import { Post } from './post.js';

// Lit surfaces roll off below 1.0, so only emissive sources can cross the bloom threshold.
THREE.ShaderChunk.opaque_fragment = `#ifdef STANDARD
  { vec3 lit = max(outgoingLight - totalEmissiveRadiance, 0.); float pk = max(lit.r, max(lit.g, lit.b)); if (pk > .6) lit *= (.6 + .35 * (1. - exp((.6 - pk) / .35))) / pk; outgoingLight = lit + totalEmissiveRadiance; }
#endif
` + THREE.ShaderChunk.opaque_fragment;

const SIZE = HALF * 2, SM = SIZE.toFixed(1), HM = HALF.toFixed(1); // map edge in metres
export function canvasTex(n, draw, srgb = true, aniso = 8) {
  const c = document.createElement('canvas'); c.width = c.height = n; draw(c.getContext('2d'), n);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Tileable fractal noise painted through fn(value 0..1, x, y) -> [r,g,b]
function noiseTex(n, fn, srgb = true, f0 = 4, oct = 5) {
  return canvasTex(n, (g) => {
    const im = g.createImageData(n, n), R = rng32(5), pr = Array.from({ length: 4096 }, R), h = (x, y, p) => pr[((x % p + p) % p * 71 + (y % p + p) % p * 113 + p * 7) & 4095];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let v = 0, a = 0.5, p = f0, s = 0;
      for (let o = 0; o < oct; o++) { const u = x / n * p, w = y / n * p, i = u | 0, j = w | 0; let fx = u - i, fy = w - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const A = h(i, j, p), B = h(i + 1, j, p), C = h(i, j + 1, p), D = h(i + 1, j + 1, p); v += a * (A + (B - A) * fx + (C - A) * fy + (A - B - C + D) * fx * fy); s += a; a *= 0.55; p *= 2; }
      const c = fn(v / s, x, y), k = (y * n + x) * 4; im.data[k] = c[0]; im.data[k + 1] = c[1]; im.data[k + 2] = c[2]; im.data[k + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, srgb);
}

export class Gfx {
  constructor(world, quality, tex) {
    this.w = world; this.tex = tex; this.q = quality;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, [0.75, 1, 1.5][quality])); r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.92; r.autoClear = false;
    r.shadowMap.enabled = quality > 0; r.shadowMap.type = THREE.PCFShadowMap;
    document.getElementById('game').appendChild(r.domElement);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.12, 1500); this.cam.rotation.order = 'YXZ';
    this.vm = new THREE.Scene(); this.vmCam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.01, 10);
    this.batch = new Batcher(this.scene); this.crowd = RIG.map(x => [new Crowd(this.scene, x.hi, x.mat, x.inv), new Crowd(this.scene, x.lo, x.mat, x.inv)]); for (const c of this.crowd) c[1].m.castShadow = false; this.cam.layers.enable(1); this.fields = []; r.info.autoReset = false;
    this.mirror = new Mirror(r); this.flagT = { value: 0 }; this.placeLamps(); this.light(); this.terrain(); this.pads(); this.structures(); this.vegetation(); this.flagpoles(); this.lampPosts(); this.post = new Post(this);
    addEventListener('resize', () => { r.setSize(innerWidth, innerHeight); this.mirror.size(); this.post.size(); for (const c of [this.cam, this.vmCam]) { c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); } });
  }
  light() {
    const s = this.scene, X = this.tex, half = (max, soft = 0) => { const d = X.sky.image.data, o = new Uint16Array(d.length); for (let i = 0; i < d.length; i += 4) { const k = 1 / (1 + soft * Math.max(d[i], d[i + 1], d[i + 2])); for (let j = 0; j < 3; j++) o[i + j] = THREE.DataUtils.toHalfFloat(Math.min(max, d[i + j] * k)); o[i + 3] = 15360; } const t = new THREE.DataTexture(o, X.sky.image.width, X.sky.image.height, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.flipY = true; t.needsUpdate = true; return t; };
    const pm = new THREE.PMREMGenerator(this.renderer); s.environment = this.vm.environment = this.env = pm.fromEquirectangular(half(30)).texture; pm.dispose();
    s.environmentIntensity = 0.6; this.vm.environmentIntensity = 0.7; s.background = half(2, 0.6); s.backgroundIntensity = 0.55; // hue-preserving squeeze: // sky stays below the bloom threshold
    // the painted sun sits on the horizon; the key light keeps its bearing but comes in a little higher
    const dir = this.sunDir = new THREE.Vector3(X.sun.x, 0, X.sun.z).normalize().multiplyScalar(Math.cos(0.3)); dir.y = Math.sin(0.3);
    this.haze();
    s.fog = new THREE.Fog(X.horizon.clone().multiplyScalar(0.42), 35, 640);
    s.add(new THREE.HemisphereLight(0xb9c4dc, 0x7a6248, 0.45));
    const sun = this.sun = new THREE.DirectionalLight(0xffb878, 2.6); s.add(sun, sun.target);
    if (this.q) { sun.castShadow = true; const c = sun.shadow.camera, e = this.q > 1 ? 75 : 55; c.left = c.bottom = -e; c.right = c.top = e; c.near = 10; c.far = 420; sun.shadow.mapSize.setScalar(this.q > 1 ? 3072 : 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; }
    const v = new THREE.DirectionalLight(0xffc088, 2.2); v.position.set(-1, 1.4, 0.8); this.vm.add(v, new THREE.HemisphereLight(0xc9ccd0, 0x6f5a40, 0.5));
    this.vmFlash = new THREE.PointLight(0xffb45e, 0, 4); this.vmFlash.position.set(0, 0, -1); this.vm.add(this.vmFlash);
  }
  // Fog takes the colour of the sky behind it: horizon colours fitted by bearing (two harmonics).
  haze() {
    const { data: d, width: W, height: H } = this.tex.sky.image, C = Array.from({ length: 5 }, () => [0, 0, 0]);
    for (let x = 0; x < W; x++) { const a = ((x + 0.5) / W - 0.5) * 2 * Math.PI, f = [1, 2 * Math.cos(a), 2 * Math.sin(a), 2 * Math.cos(2 * a), 2 * Math.sin(2 * a)], c = [0, 0, 0]; let n = 0; for (let y = Math.floor(H * 0.46); y < H * 0.495; y++, n++) { const i = (y * W + x) * 4, k = 1 / (1 + 0.6 * Math.max(d[i], d[i + 1], d[i + 2])); for (let j = 0; j < 3; j++) c[j] += Math.min(2, d[i + j] * k); } for (let h = 0; h < 5; h++) for (let j = 0; j < 3; j++) C[h][j] += c[j] / n * f[h] / W * 0.55; }
    const g = C.map(c => `vec3(${c.map(v => v.toFixed(4)).join()})`), S = THREE.ShaderChunk; if (S.fog_pars_vertex.includes('vFogDir')) return;
    S.fog_pars_vertex = S.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth; varying vec3 vFogDir;'); S.fog_vertex = S.fog_vertex.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = length(mvPosition.xyz); vFogDir = mvPosition.xyz * mat3(viewMatrix);');
    S.fog_pars_fragment = S.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth; varying vec3 vFogDir;'); S.fog_fragment = S.fog_fragment.replace('gl_FragColor.rgb, fogColor, fogFactor', 'gl_FragColor.rgb, hazeC, fogFactor').replace('#ifdef USE_FOG', `#ifdef USE_FOG\n vec2 hz = normalize(vFogDir.xz + 1e-5); vec3 hazeC = max(vec3(0.), ${g[0]} + ${g[1]} * hz.x + ${g[2]} * hz.y + ${g[3]} * (hz.x * hz.x - hz.y * hz.y) + ${g[4]} * (2. * hz.x * hz.y));`);
  }
  follow(p) { // shadow frustum tracks the player in texel-stable steps
    const g = 4, x = Math.round(p.x / g) * g, y = Math.round(p.y / g) * g, z = Math.round(p.z / g) * g;
    this.sun.target.position.set(x, y, z); this.sun.position.set(x, y, z).addScaledVector(this.sunDir, 200);
  }
  // uniforms and GLSL shared by every surface that uses the scanned texture arrays
  pbr(s) { Object.assign(s.uniforms, { uCol: { value: this.tex.col }, uNor: { value: this.tex.nor }, uAvg: { value: this.tex.avg }, uSize: { value: LAYERS.map(l => l.size) } }); return `uniform mediump sampler2DArray uCol, uNor; uniform vec3 uAvg[${LAYERS.length}]; uniform float uSize[${LAYERS.length}];`; }
  pads() { // painted helicopter pads that follow the ground, all in one mesh
    const tex = canvasTex(512, (g, n) => {
      const c = n / 2; g.beginPath(); g.arc(c, c, c * 0.97, 0, 7); g.fillStyle = '#6d6a63'; g.fill(); const R = rng32(4); g.save(); g.clip(); for (let i = 0; i < 900; i++) { g.fillStyle = R() < 0.5 ? `rgba(190,170,130,${R() * 0.14})` : `rgba(30,28,26,${R() * 0.16})`; g.beginPath(); g.ellipse(R() * n, R() * n, 2 + R() * 26, 2 + R() * 14, R() * 3, 0, 7); g.fill(); }
      g.strokeStyle = g.fillStyle = 'rgba(224,214,188,.8)'; g.lineWidth = n * 0.022; g.beginPath(); g.arc(c, c, c * 0.84, 0, 7); g.stroke(); for (const s of [-1, 1]) g.fillRect(c + s * n * 0.105 - n * 0.026, c - n * 0.17, n * 0.052, n * 0.34); g.fillRect(c - n * 0.1, c - n * 0.026, n * 0.2, n * 0.052);
      g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${R() * 0.25})`; g.beginPath(); g.arc(R() * n, R() * n, 1 + R() * 5, 0, 7); g.fill(); } g.restore();
    }), P = [], N = [], U = [], I = [];
    for (const [, x, z, yaw] of PADS) { const o = P.length / 3, K = 18; for (let j = 0; j <= K; j++) for (let i = 0; i <= K; i++) { const u = i / K * 2 - 1, v = j / K * 2 - 1, c = Math.cos(yaw), s = Math.sin(yaw), X = x + (u * c + v * s) * 9, Z = z + (v * c - u * s) * 9; P.push(X, this.w.height(X, Z) + 0.05, Z); N.push(0, 1, 0); U.push(i / K, 1 - j / K); if (i < K && j < K) { const k = o + j * (K + 1) + i; I.push(k, k + K + 1, k + 1, k + 1, k + K + 1, k + K + 2); } } }
    const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', P, 3], ['normal', N, 3], ['uv', U, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); g.setIndex(I);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.93, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.receiveShadow = true; m.frustumCulled = false; m.layers.set(1); this.scene.add(m);
  }
  terrain() {
    const w = this.w, full = new THREE.BufferGeometry(), pos = new Float32Array(TN * TN * 3), uv = new Float32Array(TN * TN * 2), idx = new Uint32Array((TN - 1) * (TN - 1) * 6); let q6 = 0;
    for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) { const k = j * TN + i; pos[k * 3] = i * TG - HALF; pos[k * 3 + 1] = w.hm[k]; pos[k * 3 + 2] = j * TG - HALF; uv[k * 2] = i / (TN - 1); uv[k * 2 + 1] = j / (TN - 1); if (i < TN - 1 && j < TN - 1) { idx.set([k, k + TN, k + 1, k + 1, k + TN, k + TN + 1], q6); q6 += 6; } }
    full.setAttribute('position', new THREE.BufferAttribute(pos, 3)); full.setIndex(new THREE.BufferAttribute(idx, 1)); full.computeVertexNormals();
    const S = this.q ? 4096 : 2048;
    const map = canvasTex(S, (g, n) => {
      const m = 1024, c = document.createElement('canvas'); c.width = c.height = m; const q = c.getContext('2d'), im = q.createImageData(m, m);
      for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
        const X = x / m * SIZE - HALF, Z = y / m * SIZE - HALF, gr = Math.max(0, Math.min(1, (noise(X / 60 + 40, Z / 60) * 0.7 + noise(X / 17, Z / 17) * 0.3 - 0.36) * 3)), d = noise(X / 9, Z / 9) * 0.25 + noise(X / 33 + 7, Z / 33) * 0.3 + 0.62, k = (y * m + x) * 4;
        const city = Math.max(0, 1 - Math.max(0, Math.hypot(X, Z) - 95) / 30), G = gr * (1 - city);
        im.data[k] = (186 - G * 74 - city * 32) * d; im.data[k + 1] = (155 - G * 38 - city * 12) * d; im.data[k + 2] = (112 - G * 46 + city * 6) * d; im.data[k + 3] = 255;
      }
      q.putImageData(im, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, n, n);
      const px = v => (v + HALF) / SIZE * n, R = rng32(9), sc = n / SIZE; g.lineCap = g.lineJoin = 'round';
      const line = (r, wd, st, dash) => { g.beginPath(); r.forEach(([x, z], i) => i ? g.lineTo(px(x), px(z)) : g.moveTo(px(x), px(z))); g.lineWidth = wd * sc; g.strokeStyle = st; g.setLineDash(dash ? dash.map(v => v * sc) : []); g.stroke(); };
      for (const r of ROADS) for (const [wd, a] of [[15, 0.14], [12.5, 0.2], [10.5, 0.3]]) line(r, wd, `rgba(140,116,84,${a})`);
      for (const r of ROADS) line(r, 9, '#5d5850'); for (const r of ROADS) line(r, 8.2, '#4d4a46');
      for (const r of ROADS) line(r, 0.22, 'rgba(225,215,185,.6)', [2.6, 3.6]);
      for (let i = 0; i < 5200; i++) { const r = ROADS[R() * ROADS.length | 0], k = R() * (r.length - 1) | 0, t = R(), x = r[k][0] + (r[k + 1][0] - r[k][0]) * t + R() * 9 - 4.5, z = r[k][1] + (r[k + 1][1] - r[k][1]) * t + R() * 9 - 4.5; g.fillStyle = R() < 0.6 ? `rgba(168,140,100,${R() * 0.3})` : `rgba(25,22,20,${R() * 0.28})`; g.beginPath(); g.ellipse(px(x), px(z), (0.4 + R() * 2.2) * sc, (0.3 + R()) * sc, R() * 3, 0, 7); g.fill(); }
      for (const b of this.w.buildings) { g.fillStyle = 'rgba(70,58,44,.22)'; g.fillRect(px(b.x0 - 1.2), px(b.z0 - 1.2), (b.x1 - b.x0 + 2.4) * sc, (b.z1 - b.z0 + 2.4) * sc); }
      for (let i = 0; i < 340; i++) { const f = FLAGS[R() * FLAGS.length | 0], x = px(f.x + (R() - 0.5) * 210), z = px(f.z + (R() - 0.5) * 210), r = (1 + R() * 3) * sc, q2 = g.createRadialGradient(x, z, 0, x, z, r); q2.addColorStop(0, 'rgba(22,18,14,.75)'); q2.addColorStop(0.5, 'rgba(45,36,26,.4)'); q2.addColorStop(1, 'rgba(60,48,34,0)'); g.fillStyle = q2; g.fillRect(x - r, z - r, r * 2, r * 2); }
      const small = this.mapCanvas = document.createElement('canvas'); small.width = small.height = 1000; const sg = small.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(g.canvas, 0, 0, 1000, 1000);
    });
    // R: asphalt, G: dry grass, B: light pools under street lamps
    const mask = this.mask = canvasTex(this.q ? 4096 : 2048, (g, n) => {
      const m = 1024, c = document.createElement('canvas'); c.width = c.height = m; const q = c.getContext('2d'), im = q.createImageData(m, m);
      for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { const X = x / m * SIZE - HALF, Z = y / m * SIZE - HALF, k = (y * m + x) * 4, city = Math.max(0, 1 - Math.max(0, Math.hypot(X, Z) - 95) / 30); im.data[k + 1] = 255 * (1 - city) * Math.max(0, Math.min(1, (noise(X / 60 + 40, Z / 60) * 0.7 + noise(X / 17, Z / 17) * 0.3 - 0.4) * 5)); im.data[k + 3] = 255; }
      q.putImageData(im, 0, 0); g.drawImage(c, 0, 0, n, n); g.globalCompositeOperation = 'lighter'; g.lineCap = g.lineJoin = 'round'; const px = v => (v + HALF) / SIZE * n; g.strokeStyle = '#f00'; g.lineWidth = 8.4 / SIZE * n; g.beginPath(); for (const r of ROADS) r.forEach(([x, z], i) => i ? g.lineTo(px(x), px(z)) : g.moveTo(px(x), px(z))); g.stroke();
      for (const l of this.lamps) if (l.on) { const x = px(l.hx), y = px(l.hz), r = 11 / SIZE * n, k = g.createRadialGradient(x, y, 0, x, y, r); k.addColorStop(0, '#0000ff'); k.addColorStop(0.35, '#000090'); k.addColorStop(0.7, '#000028'); k.addColorStop(1, '#000'); g.fillStyle = k; g.fillRect(x - r, y - r, r * 2, r * 2); }
    }, false); mask.flipY = false; mask.wrapS = mask.wrapT = THREE.ClampToEdgeWrapping;
    for (const t of [map, mask]) t.onUpdate = () => { t.image.width = t.image.height = 1; t.onUpdate = null; }; // uploaded: free the big canvases
    map.flipY = false; map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    const det = this.noise = noiseTex(256, v => [v * 255, v * 255, v * 255], false, 8, 5), mat = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0 });
    mat.onBeforeCompile = s => {
      const head = this.pbr(s); s.uniforms.uDet = { value: det }; s.uniforms.uMask = { value: mask }; Object.assign(s.uniforms, this.mirror.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW, vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vN = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        ${head} uniform sampler2D uDet, uMask; varying vec3 vW, vN; vec3 gOff, gMask; float gRough, gPud, gFlat; vec2 gRip; uniform sampler2D uRefl; uniform mat4 uRM; uniform float uPlane, uOn, uT;
        // one scanned layer on the plane spanned by T and B; a second, larger scale hides the repeat far away
        void lay(float w, int l, vec2 p, vec3 T, vec3 B, float far, inout vec3 c) {
          if (w < .01) return; vec2 u = p / uSize[l], dx = dFdx(p) / uSize[l], dy = dFdy(p) / uSize[l]; vec3 t = textureGrad(uCol, vec3(u, float(l)), dx, dy).rgb;
          if (far > .01) t = mix(t, textureGrad(uCol, vec3(u.yx * .19 + .37, float(l)), dx * .19, dy * .19).rgb, far * .75);
          vec4 n = textureGrad(uNor, vec3(u, float(l)), dx, dy); c += w * t / uAvg[l]; gOff += w * (1. - far * .8) * ((n.x * 2. - 1.) * T + (n.y * 2. - 1.) * B); gRough += w * n.a; }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        gMask = texture2D(uMask, vMapUv).rgb; float big = texture2D(uDet, vW.xz / 23.).r, far = smoothstep(12., 70., distance(vW, cameraPosition)); vec3 tc = vec3(0.); gOff = vec3(0.); gRough = 0.;
        vec3 wn = normalize(vN); float cliff = 1. - smoothstep(.72, .86, wn.y), sx = smoothstep(.35, .65, abs(wn.x) / (abs(wn.x) + abs(wn.z) + 1e-4));
        float wa = (1. - cliff) * smoothstep(.35, .65, gMask.r + (big - .5) * .35), wg = (1. - cliff - wa) * smoothstep(.3, .7, gMask.g + (big - .5) * .5), ws = 1. - cliff - wa - wg;
        const vec3 X = vec3(1., 0., 0.), Y = vec3(0., 1., 0.), Z = vec3(0., 0., 1.); vec2 tp = vec2(vW.x, -vW.z);
        lay(ws, ${L.sand}, tp, X, -Z, far, tc); lay(wg, ${L.grass}, tp, X, -Z, far, tc); lay(wa, ${L.asphalt}, tp, X, -Z, far, tc);
        lay(cliff * sx, ${L.sand}, vW.zy * .5, Z, Y, far, tc); lay(cliff * (1. - sx), ${L.sand}, vW.xy * .5, X, Y, far, tc);
        diffuseColor.rgb *= tc * (.8 + big * .4) * mix(vec3(1.), vec3(1.05, 1., .9), wa);
        // puddles: low spots picked by noise, mostly on asphalt; a darker damp rim around them
        float pn = texture2D(uDet, vW.xz / 31. + .21).r * .7 + texture2D(uDet, vW.zx / 7.).r * .3 + wa * .075 - (1. - smoothstep(.985, .998, wn.y)) * .4 - wg * .2;
        float damp = smoothstep(.5, .6, pn); gPud = smoothstep(.585, .615, pn); gFlat = uOn * (1. - smoothstep(.12, .3, abs(vW.y - uPlane)));
        diffuseColor.rgb *= 1. - damp * .3 - gPud * .3; gOff *= 1. - gPud * .97; gRough = mix(gRough * (1. - damp * .25), .09, gPud);
        gRip = (texture2D(uDet, vW.xz * .55 + uT * vec2(.021, .013)).rg + texture2D(uDet, vW.zx * .83 - uT * vec2(.017, .026)).rg - 1.) * vec2(1., -1.);
        gRip.y = texture2D(uDet, vW.zx * .61 + uT * vec2(.019, -.015)).r - .5; gOff.xz += gRip * gPud * .035;`)
        .replace('#include <opaque_fragment>', `if (gPud * gFlat > .003) {
          vec4 rp = uRM * vec4(vW, 1.); vec2 ru = rp.xy / rp.w + gRip * .03; vec3 V = normalize(cameraPosition - vW); float dist = distance(cameraPosition, vW), lod = 1. + smoothstep(4., 60., dist) * 1.5 + (1. - gPud) * 2.;
          vec2 px = exp2(lod) / vec2(textureSize(uRefl, 0)); vec3 rf = vec3(0.); for (int i = 0; i < 4; i++) rf += textureLod(uRefl, ru + px * (vec2(i & 1, i >> 1) - .5), lod).rgb * .25;
          float fr = .06 + .94 * pow(1. - clamp(V.y, 0., 1.), 4.); vec3 body = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
          outgoingLight = mix(outgoingLight, body * (1. - fr) + rf * fr + min(reflectedLight.directSpecular, vec3(.6)), gPud * gFlat);
        }
        #include <opaque_fragment>`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1., .62, .3) * gMask.b * 1.5;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * gRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(gOff, 0.)).xyz);');
    };
    this.ground = [];
    const N = 100, nr = full.attributes.normal.array, V = N + 1, ci = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * V + i; ci.push(k, k + V, k + 1, k + 1, k + V, k + V + 1); } const index = new THREE.BufferAttribute(new Uint16Array(ci), 1);
    for (let cj = 0; cj < (TN - 1) / N; cj++) for (let c = 0; c < (TN - 1) / N; c++) { // 400 m tiles, culled on their own
      const P = new Float32Array(V * V * 3), O = new Float32Array(V * V * 3), U = new Float32Array(V * V * 2); for (let j = 0; j < V; j++) { const a = ((cj * N + j) * TN + c * N), b = j * V; P.set(pos.subarray(a * 3, (a + V) * 3), b * 3); O.set(nr.subarray(a * 3, (a + V) * 3), b * 3); U.set(uv.subarray(a * 2, (a + V) * 2), b * 2); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(O, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(index); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m); this.ground.push(m);
    }
    { // the mirror sees one coarse copy of the whole terrain: a single draw call
      const S = 4, Q = (TN - 1) / S + 1, P = new Float32Array(Q * Q * 3), O = new Float32Array(Q * Q * 3), U = new Float32Array(Q * Q * 2), ix = []; for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) { const a = j * S * TN + i * S, b = j * Q + i; P.set(pos.subarray(a * 3, a * 3 + 3), b * 3); O.set(nr.subarray(a * 3, a * 3 + 3), b * 3); U.set(uv.subarray(a * 2, a * 2 + 2), b * 2); if (i < Q - 1 && j < Q - 1) ix.push(b, b + Q, b + 1, b + 1, b + Q, b + Q + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(O, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(ix); this.groundLow = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map })); this.groundLow.visible = false; this.scene.add(this.groundLow);
    }
  }
  // Every collision box is one instance; UVs are world metres, so walls tile seamlessly at real scale.
  boxMaterial() {
    const m = new THREE.MeshStandardMaterial({ roughness: 1 });
    m.onBeforeCompile = s => {
      const head = this.pbr(s); s.uniforms.uMask = { value: this.mask };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float layer; varying float vLay; varying vec2 vM; varying vec3 vTa, vBi, vWp;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 wp_ = (instanceMatrix * vec4(position, 1.)).xyz; vWp = wp_; vLay = layer; bool nx = abs(normal.x) > .5, ny = abs(normal.y) > .5;
        vM = nx ? wp_.zy : ny ? vec2(wp_.x, -wp_.z) : wp_.xy; vTa = (viewMatrix * vec4(nx ? vec3(0, 0, 1) : vec3(1, 0, 0), 0.)).xyz; vBi = (viewMatrix * vec4(ny ? vec3(0, 0, -1) : vec3(0, 1, 0), 0.)).xyz;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${head} varying float vLay; varying vec2 vM; varying vec3 vTa, vBi, vWp; vec4 gNR; uniform sampler2D uMask;`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1., .62, .3) * texture2D(uMask, (vWp.xz + ${HM}) / ${SM}).b * 1.1;`)
        .replace('#include <map_fragment>', 'int li = int(vLay + .5); vec3 tuv = vec3(vM / uSize[li], float(li)); gNR = texture(uNor, tuv); diffuseColor.rgb *= texture(uCol, tuv).rgb / uAvg[li];')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * gNR.a;')
        .replace('#include <normal_fragment_maps>', 'vec3 tn = gNR.xyz * 2. - 1.; normal = normalize(normal * tn.z + vTa * tn.x + vBi * tn.y);');
    };
    return m;
  }
  structures() {
    const w = this.w, KIND = { plaster: L.plaster, concrete: L.concrete, metal: L.metal, container: L.metal, sandbag: L.bag, wood: L.wood };
    const walls = ['#cdb692', '#d8c8a8', '#b9a98f', '#c7bda9', '#b8ad9c', '#d3b48a', '#a9b0ae', '#c9a58a'], crates = ['#7d3b2c', '#3c5a6e', '#59653f', '#a08443', '#6d6d6a'];
    const list = [], col = new THREE.Color(), mtx = new THREE.Matrix4();
    this.slots = w.pieces.map(() => []);
    for (const p of w.pieces) {
      const kind = KIND[p.mat]; if (kind === undefined || p.k === 'rubble' || p.k === 'crate' || p.k === 'barrier' || p.k === 'sandbag') continue;
      let c; if (p.mat === 'plaster') c = walls[w.buildings[p.b].tint * walls.length | 0]; else if (p.k === 'base') c = '#8d8576'; else if (p.mat === 'concrete') c = '#aaa294'; else if (p.mat === 'container') c = crates[p.tint * 5 | 0]; else if (p.mat === 'metal') c = p.k === 'tank' ? '#d5d5cf' : p.k === 'roof' ? '#8b8780' : ['#8f9a9c', '#9a8f7a', '#7f8a78'][w.buildings[p.b].tint * 3 | 0]; else c = p.mat === 'wood' ? '#8a6a45' : '#9c865e';
      let bx = p.boxes;
      if (p.k === 'stairs') { const [x0, y0, z0, x1, y1, z1] = p.boxes[0], n = 12; bx = []; for (let i = 0; i < n; i++) { const a = p.ramp > 0 ? i : n - 1 - i, X = x0 + (x1 - x0) * a / n, H = y0 + (y1 - y0) * (i + 1) / n; bx.push([X, H - 0.42, z0, X + (x1 - x0) / n, H, z1]); } }
      for (const b of bx) list.push([p, b, c, kind]);
    }
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const F = this.boxes = new Field(this.scene, unit, this.boxMaterial(), list.length, { cast: true, color: true, layer: true, r1: [380, 560, 640][this.q] }); this.fields.push(F);
    list.forEach(([p, b, c, k]) => { mtx.makeScale(b[3] - b[0], b[4] - b[1], b[5] - b[2]).setPosition((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2); this.slots[p.id].push([F, F.add(mtx, col.set(c).multiplyScalar(0.9 + ((p.id * 37) % 20) / 100), k)]); });
    F.build();
    // Tents, wrecks, crates and barriers: scanned models, drawn by the batcher.
    this.solo = new Map();
    const prop = (n, sx, sy, sz, at, turn) => { const q = PROPS[n], o = part(q.hi, q.mat); o.lod = [q.hi, q.lo]; o.scale.set(sx / q.size.x, sy / q.size.y, sz / q.size.z); o.position.set(at[0] - q.mid.x * o.scale.x, at[1] + sy / 2 - q.mid.y * o.scale.y, at[2] - q.mid.z * o.scale.z); const g = new THREE.Object3D(); g.add(o); if (turn) g.rotation.y = turn; return g; };
    for (const p of w.pieces) {
      const [x0, , z0, x1, y1, z1] = p.bb, L = x1 - x0, D = z1 - z0, y = p.bb[1] + 0.3;
      if (p.k === 'tent') {
const o = new THREE.Object3D(), n = p.aid ? 2 : 1; for (let i = 0; i < n; i++) { const h = new THREE.Object3D(); h.add(prop(p.aid ? 'tent' : 'tentb', D * 1.08, y1 - y + 0.1, L / n * 1.04, [0, 0, 0])); h.rotation.y = Math.PI / 2; h.position.x = (i - (n - 1) / 2) * L / n; o.add(h); }
        o.position.set(p.cx, y - 0.05, p.cz); o.updateMatrixWorld(true); o.far = 250000; o.lods = []; o.traverse(q => { if (q.lod) o.lods.push(q); }); this.solo.set(p.id, o);
      } else if (p.k === 'wreck' || p.k === 'crate' || p.k === 'barrier' || p.k === 'sandbag') {
        const o = new THREE.Object3D(), H = y1 - y, alongX = L > D;
        if (p.k === 'wreck') o.add(prop('car', 1.8, H, 4.1, [0, 0, 0], p.long ? 0 : Math.PI / 2));
        else if (p.k === 'sandbag') { const h = new THREE.Object3D(); h.add(prop('bags', 3.5, H * 1.04, 0.86, [0, 0, 0])); if (!alongX) h.rotation.y = Math.PI / 2; o.add(h); }
        else if (p.k === 'barrier') for (const s of [-0.65, 0.65]) { const q = prop('barrier', 1.3, H, 0.6, [s, 0, 0]); const h = new THREE.Object3D(); h.add(q); if (!alongX) h.rotation.y = Math.PI / 2; o.add(h); }
        else for (const i of [0, 1]) for (const j of [-0.3, 0.3]) o.add(prop('crate', L, H / 2, D / 2, [0, i * H / 2, j]));
        o.position.set(p.cx, y, p.cz); o.updateMatrixWorld(true); o.far = p.k === 'wreck' ? 160000 : 48000; o.lods = []; o.traverse(q => { if (q.lod) o.lods.push(q); }); this.solo.set(p.id, o);
      }
    }
    // rubble: one pool, filled with the debris of every collapsed building
    this.rub = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: 0xa39985, roughness: 1, flatShading: true }), 9000);
    this.rub.setColorAt(0, col.set('#fff')); this.rub.count = 0; this.rub.frustumCulled = false; this.rub.castShadow = this.rub.receiveShadow = true; this.scene.add(this.rub); this.down = new Set();
  }
  pileUp() {
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color(), m = this.rub; let k = 0;
    for (const bi of this.down) {
      const b = this.w.buildings[bi], R = rng32(b.i + 1), n = Math.round((b.x1 - b.x0) * (b.z1 - b.z0) * 0.7);
      for (let i = 0; i < n && k < 9000; i++, k++) { const u = R(), t = R(), edge = Math.min(u, 1 - u, t, 1 - t) * 2, s = 0.5 + R() * 1.7; q.setFromEuler(e.set(R() * 6, R() * 6, R() * 6)); mtx.compose(v.set(b.x0 + u * (b.x1 - b.x0), b.y + edge * 0.75 * R() + 0.02, b.z0 + t * (b.z1 - b.z0)), q, sc.set(s, s * (0.25 + R() * 0.35), s * (0.5 + R() * 0.6))); m.setMatrixAt(k, mtx); m.setColorAt(k, col.setScalar(0.65 + R() * 0.45)); }
    }
    m.count = k; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
  }
  impostor(t) { // the tree's own picture, taken once at start-up
    const r = this.renderer, S = 512, rt = new THREE.WebGLRenderTarget(S, S, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }), s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-t.rad, t.rad, 1, 0, 0.01, 10), c = new THREE.Color(), a = r.getClearAlpha(); r.getClearColor(c); cam.position.z = 5; s.add(new THREE.Mesh(t.geo, t.flat)); r.setClearColor(0x1c2410, 0); r.setRenderTarget(rt); r.clear(); r.render(s, cam); r.setRenderTarget(null); r.setClearColor(c, a);
    const g = merge([0, Math.PI / 2].map(k => new THREE.PlaneGeometry(t.rad * 2, 1).translate(0, 0.5, 0).rotateY(k))), n = g.attributes.normal, p = g.attributes.position; for (let i = 0; i < n.count; i++) { const v = new THREE.Vector3(p.getX(i), 0.45, p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
    return [g, new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 })];
  }
  vegetation() {
    const w = this.w, mt = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), R = rng32(21);
    // scanned trees near the camera, two crossed pictures of the same tree further out
    const near = [90, 110, 150][this.q], far = [420, 620, 680][this.q], N3 = Object.fromEntries(['palm', 'elm', 'beech'].map(n => { const t = TREES[n], c = w.trees.length; return [n, [new Field(this.scene, t.geo, t.mat, c, { cast: true, r1: near, depth: t.depth }), new Field(this.scene, ...this.impostor(t), c, { r0: near, r1: far, receive: false })]]; }));
    for (const p of w.trees) { const n = p.sp ? 'palm' : p.id % 2 ? 'elm' : 'beech', H = (p.sp ? 7.6 : 6.4) * p.sc; mt.compose(v.set(p.tx, w.height(p.tx, p.tz) - 0.06, p.tz), q.setFromEuler(e.set(0, p.rot, 0)), s.setScalar(H)); for (const f of N3[n]) this.slots[p.id].push([f, f.add(mt)]); }
    for (const n in N3) for (const f of N3[n]) this.fields.push(f.build());
    { const t = TREES.bush, B = new Field(this.scene, t.geo, t.mat, 6000, { r1: [90, 200, 260][this.q], step: 20, depth: t.depth }); for (let i = 0; i < 24000 && B.n < 6000; i++) { const x = (R() - 0.5) * 1880, z = (R() - 0.5) * 1880; if (noise(x / 60 + 40, z / 60) * 0.7 + noise(x / 17, z / 17) * 0.3 < 0.5 || !w.free(x, z, x, z, 1.5) || this.road(x, z) < 7) continue; const k = 0.5 + R() * 0.6; mt.compose(v.set(x, w.height(x, z) - 0.05, z), q.setFromEuler(e.set(0, R() * 6, 0)), s.set(k * 1.2, k, k * 1.2)); B.add(mt); } this.fields.push(B.build()); this.bushes = B.m; }
    // dry grass tufts
    if (this.q) {
      const tx = canvasTex(64, (g, n) => { for (let i = 0; i < 26; i++) { g.strokeStyle = `hsl(${46 + R() * 22},${32 + R() * 12}%,${42 + R() * 24}%)`; g.lineWidth = 1.6; g.beginPath(); const x = 10 + R() * 44; g.moveTo(x, n); g.quadraticCurveTo(x + (R() - 0.5) * 12, n * 0.5, x + (R() - 0.5) * 34, R() * 26); g.stroke(); } }); tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping;
      const pl = [0, 1].map(i => { const g = new THREE.PlaneGeometry(1, 0.62); g.translate(0, 0.28, 0); g.rotateY(i * 1.57); const n = g.attributes.normal; for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0); return g; }), n = this.q > 1 ? 110000 : 60000, at = [];
      for (let i = 0; i < n * 3 && at.length < n; i++) { const x = (R() - 0.5) * 1880, z = (R() - 0.5) * 1880; if (noise(x / 60 + 40, z / 60) * 0.7 + noise(x / 17, z / 17) * 0.3 < 0.46 || !w.free(x, z, x, z, 0.8) || this.road(x, z) < 6) continue; at.push([x, z]); }
      const G = new Field(this.scene, merge(pl), new THREE.MeshStandardMaterial({ map: tx, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 }), at.length, { r1: 150, step: 14 });
      at.forEach(([x, z], i) => { mt.compose(v.set(x, w.height(x, z) - 0.03, z), q.setFromEuler(e.set(0, R() * 6, 0)), s.setScalar(0.7 + R() * 0.9)); G.add(mt); }); this.fields.push(G.build()); this.grass = G.m;
    }
    // loose stones, small enough to step over (no collision needed)
    const N = [2500, 9000, 16000][this.q], st = new Field(this.scene, new THREE.DodecahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: 0x9c8b70, roughness: 1, flatShading: true }), N, { color: true, r1: 170, step: 20 }), c = new THREE.Color(); let k = 0;
    for (let i = 0; i < N * 4 && k < N; i++) { const x = (R() - 0.5) * 1880, z = (R() - 0.5) * 1880; if (!w.free(x, z, x, z, 0.4) || this.road(x, z) < 5) continue; const a = 0.08 + R() * R() * 0.42; mt.compose(v.set(x, w.height(x, z) + a * 0.1, z), q.setFromEuler(e.set(R() * 6, R() * 6, 0)), s.set(a * 1.4, a * 0.8, a)); st.add(mt, c.setScalar(0.7 + R() * 0.5)); k++; }
    this.fields.push(st.build()); this.stones = st.m;
  }
  road(x, z) { return roadDist(x, z); }
  grassy(x, z) { return noise(x / 60 + 40, z / 60) > 0.5; }
  // Street lamps: scenery only (thin poles at the kerb, no collision). One in five is broken.
  placeLamps() {
    const out = this.lamps = []; let n = 0; for (const r of ROADS) { let acc = 14; for (let i = 0; i < r.length - 1; i++) { const [ax, az] = r[i], dx = r[i + 1][0] - ax, dz = r[i + 1][1] - az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
      for (; acc < len; acc += 34) { const s = n++ % 2 ? 1 : -1, x = ax + ux * acc - uz * s * 6, z = az + uz * acc + ux * s * 6; if (![...FLAGS, ...BASES].some(f => Math.hypot(x - f.x, z - f.z) < 150) || this.road(x, z) < 5.6 || !this.w.free(x, z, x, z, 1) || out.some(l => Math.hypot(l.x - x, l.z - z) < 14)) continue; const px = uz * s, pz = -ux * s; out.push({ x, z, y: this.w.height(x, z), a: Math.atan2(-pz, px), hx: x + px * 1.7, hz: z + pz * 1.7, on: n % 5 !== 0 }); } acc -= len; } }
  }
  lampPosts() {
    const L = this.lamps, on = L.filter(l => l.on), mt = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0), H = 6.4;
    const put = (geo, mat, list) => { const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((l, i) => m.setMatrixAt(i, mt.compose(v.set(l.x, l.y, l.z), q.setFromAxisAngle(Y, l.a), one))); m.frustumCulled = false; this.scene.add(m); return m; };
    put(merge([cyl(0.055, 0.1, H, 8, 0, H / 2, 0), cyl(0.035, 0.045, 1.75, 6, 0.85, H, 0, 0, 0, Math.PI / 2), box(0.62, 0.1, 0.24, 1.7, H + 0.02, 0), box(0.3, 0.5, 0.3, 0, 0.25, 0)]), new THREE.MeshStandardMaterial({ color: 0x4a4d4c, metalness: 0.6, roughness: 0.55 }), L).castShadow = true;
    put(box(0.5, 0.04, 0.18, 1.7, H - 0.05, 0), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffb060, emissiveIntensity: 9 }), on);
    // soft light shafts: open cones, brightest through the middle, broken up by drifting dust
    const cone = new THREE.CylinderGeometry(0.16, 3.1, H - 0.1, 28, 1, true).translate(1.7, (H - 0.1) / 2, 0);
    const cm = new THREE.ShaderMaterial({ uniforms: { uT: this.flagT, uDet: { value: this.noise } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vW, vN; varying float vH, vS; void main(){ vec4 w = instanceMatrix * vec4(position, 1.); vW = w.xyz; vN = mat3(instanceMatrix) * normal; vH = position.y / ${H.toFixed(2)}; vS = float(gl_InstanceID); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uT; uniform sampler2D uDet; varying vec3 vW, vN; varying float vH, vS;
        void main(){ vec3 V = cameraPosition - vW; float d = length(V), e = abs(dot(normalize(vN.xz), V.xz / max(length(V.xz), .001)));
          vec2 p = vec2(vW.x + vW.z, vW.y) * .11; float n = texture2D(uDet, p + vec2(uT * .013, -uT * .021) + vS * .37).r * texture2D(uDet, p * 2.3 - vec2(uT * .024, uT * .009)).r * 3.2;
          float a = pow(e, 2.2) * (.12 + .88 * vH * vH) * smoothstep(0., .22, vH) * (.45 + n) * smoothstep(.8, 4., d) * exp(-d * .006);
          gl_FragColor = vec4(vec3(1., .66, .34) * a * .2, 1.); }` });
    this.cones = put(cone, cm, on); this.cones.renderOrder = 4;
  }
  flagpoles() {
    const at = [...FLAGS, ...BASES], pole = new THREE.InstancedMesh(cyl(0.06, 0.09, 9, 8, 0, 4.5, 0), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.7, roughness: 0.4 }), at.length), mt = new THREE.Matrix4(), cm = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 });
    cm.onBeforeCompile = s => { s.uniforms.uT = this.flagT; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += sin(position.x * 2.6 - uT * 6. + float(gl_InstanceID)) * .16 * position.x;'); };
    const c = this.cloth = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.6, 1.6, 12, 4).translate(1.3, 0, 0), cm, at.length); this.poles = at.map(p => [p.x, this.w.height(p.x, p.z), p.z]);
    this.poles.forEach((p, i) => { pole.setMatrixAt(i, mt.makeTranslation(...p)); c.setMatrixAt(i, mt.makeTranslation(p[0], p[1] + 8, p[2])); c.setColorAt(i, new THREE.Color(i < FLAGS.length ? 0xdddddd : TEAMS[i - FLAGS.length].color)); });
    for (const m of [pole, c]) { m.castShadow = true; m.frustumCulled = false; this.scene.add(m); }
  }
  updateFlags(flags, t) {
    this.flagT.value = t; if (!flags) return; const m = new THREE.Matrix4(), k = new THREE.Color();
    flags.forEach((f, i) => { const p = this.poles[i]; this.cloth.setMatrixAt(i, m.makeTranslation(p[0], p[1] + 1.6 + 6.4 * (f.owner < 0 ? Math.abs(f.prog) / 200 : Math.abs(f.prog) / 100), p[2])); this.cloth.setColorAt(i, k.set(f.owner < 0 ? 0xdddddd : TEAMS[f.owner].color)); });
    this.cloth.instanceMatrix.needsUpdate = this.cloth.instanceColor.needsUpdate = true;
  }
  // Side view of a weapon for the armoury, as a data URL.
  thumb(k, W = 420, H = 180) {
    this.thumbs ||= {}; if (this.thumbs[k]) return this.thumbs[k]; const r = this.renderer, g = gunGeo(k), s = new THREE.Scene(), m = new THREE.Mesh(g, gunMat(k, true)), b = g.boundingBox, c = b.getCenter(new THREE.Vector3()), z = Math.max(b.max.z - b.min.z, (b.max.y - b.min.y) * W / H) * 0.54, cam = new THREE.OrthographicCamera(-z, z, z * H / W, -z * H / W, 0.01, 10), rt = new THREE.WebGLRenderTarget(W, H, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    s.environment = this.env; s.environmentIntensity = 0.5; const l = new THREE.DirectionalLight(0xffeedd, 1.7); l.position.set(3, 4, -1); s.add(l, m); cam.position.set(4, c.y, c.z); cam.lookAt(c.x, c.y, c.z); const a = r.getClearAlpha(); r.setClearAlpha(0); r.setRenderTarget(rt); r.clear(); r.render(s, cam);
    const px = new Uint8Array(W * H * 4); r.readRenderTargetPixels(rt, 0, 0, W, H, px); r.setRenderTarget(null); r.setClearAlpha(a); rt.dispose(); const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'), im = x.createImageData(W, H), enc = v => 255 * Math.pow(v / 255, 1 / 2.2);
    for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) { const p = (y * W + i) * 4, o = ((H - 1 - y) * W + i) * 4; for (let j = 0; j < 3; j++) im.data[o + j] = enc(px[p + j]); im.data[o + 3] = px[p + 3]; } x.putImageData(im, 0, 0); return this.thumbs[k] = cv.toDataURL();
  }
  // Collects everything that moves into instanced draws for this frame.
  gather(vehicles, soldiers, bodies, bags) {
    const b = this.batch; b.begin(this.cam); for (const c of this.crowd.flat()) c.begin(); const Z = Math.tan(this.cam.fov * Math.PI / 360) / 0.767, eye = this.cam.position, lod2 = (24 / Z) ** 2, gun2 = (16 / Z) ** 2; for (const f of this.fields) f.update(eye.x, eye.z);
    for (const r of vehicles) if (b.sees(r.m.g.position, r.m.fly ? 14 : 6)) b.draw(r.m.g, r.m.tint);
    const man = r => { const g = r.m.g, d = g.position.distanceToSquared(eye); if (!g.visible || d > 160000 || !b.sees(g.position, 2.4)) return; g.updateWorldMatrix(true, true); this.crowd[r.m.team][d < lod2 ? 0 : 1].draw(r.m.b); if (r.m.gun?.lod) r.m.gun.bg = r.m.gun.lod[d < gun2 ? 0 : 1]; if (r.m.hand.visible && d < 40000) b.draw(r.m.hand, null, true); if (r.m.chute?.visible) b.draw(r.m.chute, null, true); };
    for (const r of soldiers) man(r); for (const r of bodies) man(r); for (const m of bags) if (m.visible) b.draw(m);
    for (const [id, o] of this.solo) { const d = o.position.distanceToSquared(eye); if (d > o.far || !this.w.pieces[id].alive || !b.sees(o.position, o.far > 2e5 ? 9 : 3)) continue; const n = d < 400 ? 0 : 1; for (const q of o.lods) q.bg = q.lod[n]; b.draw(o, null, true); }
    b.end(); for (const c of this.crowd.flat()) c.end();
  }
  reflect() { // only near a road, where the ground is level enough for a mirror
    const c = this.cam.position, u = this.mirror.u, h = this.w.height(c.x, c.z); u.uT.value = this.flagT.value; u.uOn.value = +(this.q > 0 && c.y > h + 0.2 && this.road(c.x, c.z) < 60); if (!u.uOn.value) return;
    this.mirror.render(this.scene, this.cam, h, on => { for (const g of this.ground) g.visible = !on; this.groundLow.visible = on; this.stones.visible = !on; this.bushes.visible = !on; if (this.grass) this.grass.visible = !on; });
  }
  draw(vm) { const r = this.renderer; r.info.reset(); this.reflect(); this.post.render(vm, 0.016); }
  // ---- destruction state --------------------------------------------------------
  setPiece(p, on, bulk) {
    for (const [f, i] of this.slots[p.id]) f.set(i, on);
    if (p.k === 'rubble' && on !== this.down.has(p.b)) { if (on) this.down.add(p.b); else this.down.delete(p.b); if (!bulk) this.pileUp(); }
  }
  sync() { for (const p of this.w.pieces) this.setPiece(p, p.alive, true); this.pileUp(); }
}
