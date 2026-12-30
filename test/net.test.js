// Real sockets against a real server: prediction must match authority.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import WebSocket from 'ws';
import { World } from '../shared/world.js';
import { B, INPUT_DT } from '../shared/config.js';
import { stepSoldier } from '../shared/sim.js';
import { encodeInputs, decodeSnapshot } from '../shared/protocol.js';
const wait = ms => new Promise(r => setTimeout(r, ms));
test('two players join, move, and stay in sync', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'war-')), port = 18000 + Math.random() * 2000 | 0, p = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port, DATA_DIR: dir } });
  try {
    await new Promise((r, j) => { p.stdout.once('data', r); p.once('exit', j); });
    assert.equal((await fetch(`http://localhost:${port}/..%2f..%2fpackage.json`)).status >= 400, true, 'no path traversal'); assert.equal((await fetch(`http://localhost:${port}/server/index.js`)).status, 404);
    const cl = async name => { const c = { ws: new WebSocket(`ws://localhost:${port}/ws`), bytes: 0 }; c.ws.binaryType = 'arraybuffer'; c.ws.on('message', (d, bin) => { c.bytes += d.byteLength ?? d.length; if (bin) c.s = decodeSnapshot(d); else { const m = JSON.parse(Buffer.from(d).toString()); if (m.t === 'hi') c.hi = m; } }); await new Promise(r => c.ws.on('open', r)); c.ws.send(JSON.stringify({ t: 'join', name })); while (!c.hi || !c.s) await wait(20); c.ws.send(JSON.stringify({ t: 'deploy', cls: 'assault', at: -1 })); while (!c.s.me.state) await wait(20); return c; };
    const a = await cl('a'), b = await cl('<b>x</b>'); assert.notEqual(a.hi.team, b.hi.team, 'teams balance'); assert.ok(!b.hi.roster.some(r => /[<>]/.test(r[1])));
    const w = new World(); w.applyDead(a.hi.dead); await wait(100); const body = { ...a.s.me.b, st: 0 }; const yaw = a.hi.team ? Math.PI / 2 : -Math.PI / 2; let seq = 0;
    for (let i = 0; i < 60; i++) { const l = []; for (let k = 0; k < 2; k++) { const n = { seq: ++seq, btn: B.F | (i % 20 === 5 ? B.JUMP : 0), yaw: Math.fround(yaw), pitch: 0, slot: 0 }; l.push(n); stepSoldier(body, n.btn, n.yaw, INPUT_DT, w, [...a.s.vehicles.values()].filter(v => v.alive)); } a.ws.send(encodeInputs(0, l)); await wait(33); }
    while (a.s.me.ack < seq) await wait(20); const e = Math.hypot(body.x - a.s.me.b.x, body.y - a.s.me.b.y, body.z - a.s.me.b.z); assert.ok(e < 0.6, `prediction error ${e}`);
    const x0 = a.s.me.b.x, bb = a.bytes; for (let i = 0; i < 20; i++) { a.ws.send(encodeInputs(0, Array.from({ length: 200 }, () => ({ seq: ++seq, btn: B.F, yaw, pitch: 0, slot: 0 })))); await wait(50); } assert.ok(Math.abs(a.s.me.b.x - x0) < 14, 'input flooding gives no speed'); console.log('KB/s', ((a.bytes - bb) / 1024 | 0), 'pred err', e.toFixed(3));
    a.ws.close(); b.ws.close(); await wait(200); const st = await (await fetch(`http://localhost:${port}/api/status`)).json(); assert.equal(st.humans, 0); assert.equal(st.soldiers, 64, 'AI takes the empty seats');
  } finally { p.kill(); }
});
