// Poly Haven CC0 scans packed into two texture arrays (colour, normal + roughness), so the
// whole world shares one material. `size` is the real width of the scan in metres.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const LAYERS = [
  { id: 'dry_ground_rocks', size: 4 }, { id: 'withered_grass', size: 2 }, { id: 'asphalt_02', size: 3 }, { id: 'plastered_wall_03', size: 4 },
  { id: 'concrete_floor_worn_001', size: 3 }, { id: 'worn_corrugated_iron', size: 1.8 }, { id: 'hessian_230', size: 1.08, repeat: 4, bags: true }, { id: 'weathered_planks', size: 2 },
];
export const L = { sand: 0, grass: 1, asphalt: 2, plaster: 3, concrete: 4, metal: 5, bag: 6, wood: 7 };

async function pixels(url, n, rep, over) {
  const im = await createImageBitmap(await (await fetch(url)).blob()), c = new OffscreenCanvas(n, n), g = c.getContext('2d', { willReadFrequently: true });
  g.translate(0, n); g.scale(1, -1); const s = n / rep; g.imageSmoothingQuality = 'high'; for (let i = 0; i < rep; i++) for (let j = 0; j < rep; j++) g.drawImage(im, i * s, j * s, s, s); over?.(g, n); return g.getImageData(0, 0, n, n).data;
}
function bags(g, n) { // felt lining behind welded wire mesh (earth-filled bastions)
  g.globalCompositeOperation = 'multiply'; const q = g.createLinearGradient(0, 0, n, 0); q.addColorStop(0, '#7d7a74'); q.addColorStop(0.12, '#e8e4dc'); q.addColorStop(0.5, '#fff'); q.addColorStop(0.88, '#dedad0'); q.addColorStop(1, '#7d7a74'); g.fillStyle = q; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 14; i++) { const x = (i * 0.618 % 1) * n, w = n * (0.03 + (i * 0.37 % 1) * 0.07); g.fillStyle = 'rgba(120,108,90,.28)'; g.fillRect(x, 0, w, n); }
  g.globalCompositeOperation = 'source-over'; const m = 12, s = n / m; for (let i = 0; i <= m; i++) { g.lineWidth = n / 190; g.strokeStyle = 'rgba(30,28,25,.55)'; g.beginPath(); g.moveTo(i * s + n / 220, 0); g.lineTo(i * s + n / 220, n); g.moveTo(0, i * s - n / 220); g.lineTo(n, i * s - n / 220); g.stroke(); g.lineWidth = n / 300; g.strokeStyle = 'rgba(178,176,168,.9)'; g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, n); g.moveTo(0, i * s); g.lineTo(n, i * s); g.stroke(); }
}
function array(data, n, srgb) { const t = new THREE.DataArrayTexture(data, n, n, LAYERS.length); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }

export async function loadTextures(q) {
  const n = q ? 1024 : 512, S = n * n * 4, col = new Uint8Array(S * LAYERS.length), nor = new Uint8Array(S * LAYERS.length), avg = [];
  await Promise.all(LAYERS.map(async (l, i) => {
    const [c, m, r] = await Promise.all([pixels(`/assets/${l.id}_col.jpg`, n, l.repeat || 1, l.bags && bags), pixels(`/assets/${l.id}_nor.jpg`, n, l.repeat || 1), pixels(`/assets/${l.id}_rough.jpg`, n, l.repeat || 1)]);
    for (let k = 0; k < S; k += 4) m[k + 3] = r[k + 1]; col.set(c, i * S); nor.set(m, i * S);
    const a = [0, 0, 0]; let k = 0, w = 0; for (; k < S; k += 212) { for (let j = 0; j < 3; j++) a[j] += Math.pow(c[k + j] / 255, 2.2); w++; } avg[i] = new THREE.Vector3(a[0] / w, a[1] / w, a[2] / w);
  }));
  const sky = await new HDRLoader().setDataType(THREE.FloatType).loadAsync('/assets/sky.hdr'), d = sky.image.data, W = sky.image.width, H = sky.image.height;
  // The sun is the brightest spot; keep the key light aligned with it.
  let bi = 0, bv = 0; for (let k = 0; k < W * H; k++) { const v = d[k * 4] + d[k * 4 + 1] + d[k * 4 + 2]; if (v > bv) { bv = v; bi = k; } }
  const u = ((bi % W) + 0.5) / W, v = (Math.floor(bi / W) + 0.5) / H, th = v * Math.PI, ph = (u - 0.5) * 2 * Math.PI, sun = new THREE.Vector3(Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph));
  const hz = [0, 0, 0], row = Math.floor(H * 0.485); for (let x = 0; x < W; x++) for (let j = 0; j < 3; j++) hz[j] += Math.min(1.5, d[(row * W + x) * 4 + j]) / W;
  sky.mapping = THREE.EquirectangularReflectionMapping; return { col: array(col, n, true), nor: array(nor, n, false), avg, sky, sun, horizon: new THREE.Color(...hz), peak: bv / 3 };
}
