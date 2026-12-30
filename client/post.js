// Post chain: scene (MSAA, linear HDR) -> bloom on real light sources -> ACES + sRGB -> colour grade.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';

// World and first-person weapon into one multisampled target, resolved into the chain.
class ScenePass extends Pass {
  constructor(g, samples) { super(); this.g = g; this.needsSwap = false; this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples }); this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ ...CopyShader, uniforms: { tDiffuse: { value: this.rt.texture }, opacity: { value: 1 } }, depthTest: false, depthWrite: false })); }
  setSize(w, h) { this.rt.setSize(w, h); }
  render(r, write, read) { const g = this.g; r.setRenderTarget(this.rt); r.clear(); r.render(g.scene, g.cam); if (this.vm) { r.clearDepth(); r.render(g.vm, g.vmCam); } r.setRenderTarget(read); this.quad.render(r); }
}

// Display-space grade: teal shadows, warm highlights, S-curve, vignette, fine film grain.
const Grade = {
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uT; varying vec2 vUv;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main(){ vec3 c = clamp(texture2D(tDiffuse, vUv).rgb, 0., 1.); float l = dot(c, vec3(.2126, .7152, .0722));
      c += vec3(-.035, .008, .022) * (1. - smoothstep(0., .5, l)) * smoothstep(0., .08, l) + vec3(.035, .012, -.035) * smoothstep(.45, .95, l);
      c = mix(c, c * c * (3. - 2. * c), .55); c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.08);
      c *= 1. - .3 * smoothstep(.35, .85, length((vUv - .5) * vec2(1.1, 1.)) * 1.15);
      c += (h(gl_FragCoord.xy + fract(uT * 7.13) * 511.) - .5) * .028 * (1. - l * .6);
      gl_FragColor = vec4(c, 1.); }`,
};

export class Post {
  constructor(gfx) {
    const r = gfx.renderer, q = gfx.q, c = this.c = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    c.setPixelRatio(r.getPixelRatio()); this.scene = new ScenePass(gfx, [0, 2, 4][q]); c.addPass(this.scene);
    if (q) { this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.3, 1); c.addPass(this.bloom); }
    c.addPass(new OutputPass()); this.grade = new ShaderPass(Grade); this.grade.enabled = localStorage.grade !== '0'; c.addPass(this.grade); this.size();
  }
  toggleGrade() { this.grade.enabled = !this.grade.enabled; localStorage.grade = +this.grade.enabled; }
  size() { this.c.setSize(innerWidth, innerHeight); }
  render(vm, dt) { this.scene.vm = vm; this.grade.uniforms.uT.value = performance.now() % 1e5 / 1000; this.c.render(dt); }
}
