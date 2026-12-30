// Film runner: serves the game, drives a hidden Chrome and pipes finished frames to FFmpeg.
//   node film/run.mjs shot <id> [...ids]           full 1080p60 capture -> out/<id>.mp4 + out/<id>.wav
//   node film/run.mjs still <id>@<sec>[,<sec>...]  quick look -> out/still/<id>_<sec>.jpg
//   node film/run.mjs titles [...ids]              title cards with alpha -> out/t_<id>.mov
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
const DIR = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(DIR, '..'), OUT = path.join(DIR, 'out'), [mode, ...args] = process.argv.slice(2);
const NEED = {}; for (const m of fs.readFileSync(path.join(DIR, 'edit.py'), 'utf8').split('CARDS')[0].matchAll(/\('(\w+)', ([\d.]+), ([\d.]+), -?\d+\)/g)) NEED[m[1]] = Math.max(NEED[m[1]] || 0, +m[2] + +m[3] + 0.05); // film only what the edit uses
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg' };
const MOUNTS = [['/shared/', 'shared'], ['/server/', 'server'], ['/film/', 'film'], ['/vendor/three/', 'node_modules/three/build'], ['/vendor/addons/', 'node_modules/three/examples/jsm'], ['/vendor/cairo/', 'node_modules/@fontsource/cairo/files'], ['/', 'client']];
fs.mkdirSync(path.join(OUT, 'still'), { recursive: true });
const srv = http.createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (q.method === 'POST') { q.pipe(fs.createWriteStream(path.join(OUT, path.basename(p)))).on('finish', () => r.end('ok')); return; }
  if (p === '/api/status') { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ battle: 12, soldiers: 64, humans: 1, tickets: [388, 402] })); return; }
  const [m, d] = MOUNTS.find(([m]) => p.startsWith(m)), f = path.join(ROOT, d, p === '/' ? 'index.html' : p.slice(m.length));
  fs.readFile(f, (e, b) => { if (e) r.writeHead(404).end(); else r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(b); });
}).listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r)); const PORT = srv.address().port;
const prof = path.join(OUT, 'chrome' + (process.env.LANE || '')); // kept between runs: compiled shaders make every later start faster
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--window-size=1920,1080', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--force_high_performance_gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const url = await new Promise((ok, no) => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) ok(m[0]); }); setTimeout(() => no(Error('chrome did not start ' + s)), 20000); });
const page = (await (await fetch(`http://127.0.0.1:${new URL(url).port}/json`)).json()).find(t => t.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl, { maxPayload: 1 << 28 });
await new Promise(r => ws.once('open', r));
let id = 0; const wait = new Map();
ws.on('message', d => {
  const m = JSON.parse(d);
  if (m.id) { const [ok, no] = wait.get(m.id); wait.delete(m.id); m.error ? no(Error(m.error.message)) : ok(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') console.error('PAGE', m.params.exceptionDetails.exception?.description?.slice(0, 600));
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type !== 'debug') console.log('page:', m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
});
const cdp = (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); });
const ev = async x => { const r = await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const quit = async c => { try { await cdp('Browser.close'); } catch { } setTimeout(() => { chrome.kill(); process.exit(c); }, 700); };
const shoot = async (q = 95, png, clip) => Buffer.from((await cdp('Page.captureScreenshot', { format: png ? 'png' : 'jpeg', ...(png ? {} : { quality: q }), optimizeForSpeed: true, ...(clip ? { clip: { x: 0, y: clip.y, width: 1920, height: clip.h, scale: 1 } } : {}) })).data, 'base64');
const pipe = a => { const f = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', ...a], { stdio: ['pipe', 'inherit', 'inherit'] }); f.done = new Promise(r => f.on('close', r)); f.stdin.on('error', () => { });  f.put = async b => { if (!f.stdin.write(b)) await new Promise(r => f.stdin.once('drain', r)); }; return f; };
try {
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.q = 2; localStorage.name = 'Ghost'; localStorage.vol = 0.7; delete localStorage.cls; } catch { }` + (mode === 'titles' ? '' : fs.readFileSync(path.join(DIR, 'boot.js'), 'utf8')) });
  const load = async u => {
    await cdp('Page.navigate', { url: `http://127.0.0.1:${PORT}${u}` });
    for (let i = 0; i < 400; i++) { await new Promise(r => setTimeout(r, 100)); if (await ev(`document.readyState === 'complete' && ${u === '/' ? `!!window.__game && !document.getElementById('play').disabled` : 'window.ready === true'}`).catch(() => 0)) return; }
    throw Error('page did not load');
  };
  if (mode === 'titles') {
    await load('/film/titles.html'); await cdp('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    for (const [c, dur, clip] of JSON.parse(await ev('JSON.stringify(CARDS.map(c => [c.id, c.dur, c.clip]))'))) {
      if (args.length && !args.includes(c)) continue; const ff = pipe(['-c:v', 'png', '-framerate', '60', '-i', '-', '-c:v', 'qtrle', path.join(OUT, `t_${c}.mov`)]);
      for (let f = 0; f < Math.round(dur * 60); f++) { await ev(`show(${JSON.stringify(c)}, ${f / 60})`); await ff.put(await shoot(0, true, clip)); }
      ff.stdin.end(); await ff.done; console.log('card', c);
    }
  } else for (const a of args) {
    const [sid, times] = a.split('@'), t0 = Date.now(); await load('/'); const t1 = Date.now(), info = JSON.parse(await ev(`import('/film/film.js').then(m => m.open(${JSON.stringify(sid)}))`)), tl = Date.now() - t0;
    if (times) {
      for (const t of times.split(',')) { await ev(`FILM.seek(${+t})`); fs.writeFileSync(path.join(OUT, 'still', `${sid}_${t}.jpg`), await shoot(85)); }
      console.log(sid, 'stills', ((Date.now() - t0) / 1000).toFixed(1) + 's, page', ((t1 - t0) / 1000).toFixed(1), 'open', ((tl - t1 + t0) / 1000).toFixed(1), await ev('FILM.report()')); continue;
    }
    const need = NEED[sid] || info.dur, N = Math.round(Math.min(info.dur, need) * 60), tm = [0, 0, 0], ff = pipe(['-c:v', 'mjpeg', '-framerate', '60', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '13', '-threads', '6', '-pix_fmt', 'yuv420p', '-vf', 'scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', path.join(OUT, sid + '.mp4')]);
    for (let f = 0; f < N; f++) { const a = performance.now(); await ev(`FILM.frame(${f})`); const b = performance.now(), j = await shoot(94), c = performance.now(); await ff.put(j); tm[0] += b - a; tm[1] += c - b; tm[2] += performance.now() - c; }
    ff.stdin.end(); const code = await ff.done, pk = await ev(`FILM.sound(${JSON.stringify(sid)})`);
    console.log(sid, N, 'frames', ((Date.now() - t0) / 1000).toFixed(0) + 's (open ' + (tl / 1000).toFixed(1) + ')', 'ms per frame: game', ...tm.map(q => Math.round(q / N)), await ev(`(() => { const g = window.__game.gfx.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e.UNMASKED_RENDERER_WEBGL); })()`), 'ffmpeg', code, 'peak', pk, await ev('FILM.report()'));
  }
  await quit(0);
} catch (e) { console.error(e.stack); await quit(1); }
