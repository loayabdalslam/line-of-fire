import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { TICK } from '../shared/config.js';
import { decodeInputs } from '../shared/protocol.js';
import { Game } from './game.js';
import { Store } from './store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +(process.env.PORT || 8080), MAX_HUMANS = +(process.env.MAX_PLAYERS || 48);
const store = new Store(process.env.DATA_DIR || path.join(ROOT, 'data'));
const game = new Game(store);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.md': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg' };
const MOUNTS = [['/shared/', 'shared'], ['/vendor/three/', 'node_modules/three/build'], ['/vendor/addons/', 'node_modules/three/examples/jsm'], ['/vendor/cairo/', 'node_modules/@fontsource/cairo/files'], ['/', 'client']];
let humans = 0; const perf = { avg: 0, max: 0 };

const server = http.createServer((req, res) => {
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  if (p === '/api/status') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ humans, soldiers: game.soldiers.size, battle: game.battle, tickets: game.tickets.map(Math.ceil), wins: game.wins, flags: game.flags.map(f => f.owner), warHours: +(game.time / 3600).toFixed(2), kills: game.kills, tickMs: +perf.avg.toFixed(2), top: store.top(10) })); return; }
  if (p === '/') p = '/index.html';
  const [m, dir] = MOUNTS.find(([m]) => p.startsWith(m)), base = path.join(ROOT, dir), file = path.normalize(path.join(base, p.slice(m.length)));
  if (!file.startsWith(base + path.sep) || p.includes('\0')) { res.writeHead(403).end(); return; }
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404).end('Not found'); return; }
    const tag = `"${st.size}-${Math.floor(st.mtimeMs)}"`, h = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', etag: tag, 'cache-control': m.startsWith('/vendor') ? 'public, max-age=86400' : 'no-cache', 'x-content-type-options': 'nosniff' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, h).end(); return; }
    res.writeHead(200, h); if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, n);
wss.on('connection', ws => {
  let s = null, budget = 60, chatT = 0; ws.alive = true;
  const refill = setInterval(() => { budget = Math.min(160, budget + 80); }, 1000);
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => { });
  ws.on('message', (data, bin) => {
    if (--budget < 0) return;
    if (bin) {
      if (!s || data.length < 10) return;
      const m = decodeInputs(new DataView(data.buffer, data.byteOffset, data.byteLength)); if (!m) return;
      s.rewind = Math.min(0.4, Math.max(0, game.time - m.viewTime)); s.queue.push(...m.list); return;
    }
    let m; try { m = JSON.parse(data); } catch { return; } if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') return ws.send(JSON.stringify({ t: 'pong', c: +m.c || 0, time: game.time }));
    if (m.t === 'join' && !s) {
      if (humans >= MAX_HUMANS) { ws.send(JSON.stringify({ t: 'full' })); return ws.close(); }
      humans++; s = game.join(ws, clean(m.name, 18) || `Recruit ${100 + (Math.random() * 900 | 0)}`, m.team, /^[\w-]{16,64}$/.test(m.token) ? m.token : null); return;
    }
    if (!s) return;
    if (m.t === 'deploy') game.deploy(s, String(m.cls), Number.isInteger(m.at) ? m.at : -1);
    else if (m.t === 'buy') game.buy(s, String(m.k)); else if (m.t === 'equip') game.equip(s, String(m.cls), String(m.k));
    else if (m.t === 'seat') game.seat(s, m.n);
    else if (m.t === 'giveup') { if (s.state === 2) game.die(s, null, 'bleed'); else if (s.state === 1 && m.force) game.die(s, null, 'bleed'); }
    else if (m.t === 'chat' && Date.now() - chatT > 700) { chatT = Date.now(); const x = clean(m.text, 140); if (x) game.broadcast({ t: 'chat', id: s.id, name: s.name, team: s.team, text: x }); }
  });
  ws.on('close', () => { clearInterval(refill); if (s) { humans--; game.leave(s); s = null; } });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } } }, 15000);

// Fixed-rate loop with catch-up; a single failing tick must never stop the war.
let next = performance.now();
(function loop() {
  const now = performance.now(); if (now - next > 500) next = now;
  while (next <= now) {
    next += 1000 / TICK; const a = performance.now();
    try { game.step(); } catch (e) { if (Date.now() - (perf.err || 0) > 5000) { perf.err = Date.now(); console.error('tick error', e); } }
    const d = performance.now() - a; perf.avg += (d - perf.avg) * 0.02; if (d > perf.max) perf.max = d;
  }
  setTimeout(loop, Math.max(0, next - performance.now()));
})();
setInterval(() => game.save(), 20000);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { game.save(); process.exit(0); });
server.on('error', e => { console.error(e.message); process.exit(1); });
server.listen(PORT, () => console.log(`War is live: http://localhost:${PORT}`));
