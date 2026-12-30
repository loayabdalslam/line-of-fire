// Dev helper: import('/bench.js').then(m => m.bench()) from the console. GPU-synchronised frame time and draw calls per view.
const W = ms => new Promise(r => setTimeout(r, ms));
export const VIEWS = { city: [[-45, 9, 4], [30, 8, -6]], base: [[-835, 30, 95], [-880, 28, 125]], factory: [[-395, 34, -255], [-430, 27, -290]] };
export async function join() {
  const $ = id => document.getElementById(id); for (let i = 0; i < 150 && (!window.__game || $('play').disabled); i++) await W(100);
  await W(300); $('play').click(); for (let i = 0; i < 80 && !__game.G.last; i++) await W(100); await W(400); $('go').click(); await W(1500); return __game.G.state;
}
export async function bench(n = 30, rounds = 3) {
  const out = { state: await join(), vis: document.visibilityState }, g = __game.gfx, r = g.renderer, gl = r.getContext(), px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const draw = () => { if (g.draw) return g.draw(true); r.info.reset(); r.clear(); r.render(g.scene, g.cam); r.clearDepth(); r.render(g.vm, g.vmCam); };
  r.info.autoReset = false;
  for (const k in VIEWS) {
    __game.view = VIEWS[k]; await W(1500); g.cam.position.set(...VIEWS[k][0]); g.cam.lookAt(...VIEWS[k][1]); g.cam.updateMatrixWorld(); const ms = [];
    for (let q = 0; q < rounds; q++) { draw(); sync(); const t = performance.now(); for (let i = 0; i < n; i++) draw(); sync(); ms.push((performance.now() - t) / n); }
    out[k] = { ms: +Math.min(...ms).toFixed(1), calls: r.info.render.calls };
  }
  __game.view = null; return JSON.stringify(out);
}
