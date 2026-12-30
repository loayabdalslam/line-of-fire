// Planar reflection for rain puddles: the scene is rendered once more, mirrored at the
// ground height around the camera, at half resolution. The mip chain gives the blur.
import * as THREE from 'three';

const N = new THREE.Vector3(0, 1, 0), P = new THREE.Plane(), C = new THREE.Vector4(), Q = new THREE.Vector4(), D = new THREE.Vector3(), U = new THREE.Vector3();

export class Mirror {
  constructor(renderer) {
    this.r = renderer; this.cam = new THREE.PerspectiveCamera();
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.u = { uRefl: { value: this.rt.texture }, uRM: { value: new THREE.Matrix4() }, uPlane: { value: 0 }, uOn: { value: 0 }, uT: { value: 0 } }; this.size();
  }
  size() { const s = this.r.getDrawingBufferSize(new THREE.Vector2()); this.rt.setSize(s.x >> 1, s.y >> 1); }
  render(scene, cam, h, swap) {
    const r = this.r, c = this.cam, e = cam.matrixWorld.elements; this.u.uPlane.value = h;
    c.position.set(cam.position.x, 2 * h - cam.position.y, cam.position.z); D.set(-e[8], e[9], -e[10]); U.set(e[4], -e[5], e[6]);
    c.up.copy(U).negate(); c.lookAt(D.add(c.position)); c.updateMatrixWorld(); c.projectionMatrix.copy(cam.projectionMatrix);
    // world position -> reflection UV
    this.u.uRM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // oblique near plane: nothing below the water line gets in
    P.set(N, -h).applyMatrix4(c.matrixWorldInverse); C.set(P.normal.x, P.normal.y, P.normal.z, P.constant); const m = c.projectionMatrix.elements;
    Q.set((Math.sign(C.x) + m[8]) / m[0], (Math.sign(C.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]); C.multiplyScalar(2 / C.dot(Q)); m[2] = C.x; m[6] = C.y; m[10] = C.z + 1; m[14] = C.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; swap(true); r.setRenderTarget(this.rt); r.clear(); r.render(scene, c); r.setRenderTarget(null); swap(false); r.shadowMap.autoUpdate = sh;
  }
}
