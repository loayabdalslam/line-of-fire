// Film runtime: runs the real server inside the page, stages a shot, then advances everything one exact frame at a time.
import { Game } from '/server/game.js';
import { decodeInputs } from '/shared/protocol.js';
import { stage } from '/film/stage.js';
import { SHOTS } from '/film/shots.js';
const F = window.FILM, U = window.__game, $ = id => document.getElementById(id);

export async function open(id) {
  const S = SHOTS[id]; if (!S) throw Error('no shot ' + id);
  F.seed(S.seed ?? 7); F.audioLen = S.dur + 3.5;
  const cs = document.createElement('style'); cs.textContent = '#netinfo,#chat{display:none!important}*{outline:none!important}' + (S.hud ? '' : '#hud,#overlay,#deploy,#vignette,#hurt,#scope,#board,#win,#shop{display:none!important}') + (S.css || ''); document.head.append(cs);
  U.sfx.start = () => { }; F.hold = true; await F.real.wait(60); F.t = F.real.now(); F.on = true; F.hold = false; // freeze the clock
  const g = F.g = new Game({ data: { battle: 12, time: 7300, kills: 0 }, save() { }, profile: () => ({ xp: S.xp ?? 26000, kills: 0, deaths: 0, revives: 0, cash: S.cash ?? 7400, own: S.own || [], eq: S.eq || {} }) });
  const c = stage(g, U, F, S); F.c = c;
  if (S.prep) S.prep(c);
  for (let i = 0; i < (S.warm ?? 40) * 30; i++) { g.step(); g.ev.length = 0; }
  if (S.set) S.set(c);
  let hero = null; const inbox = [];
  F.fromClient = d => {
    if (typeof d !== 'string') {
      const u = d instanceof Uint8Array ? d : new Uint8Array(d), m = decodeInputs(new DataView(u.buffer, u.byteOffset, u.byteLength));
      if (m && hero) { hero.rewind = 0.1; hero.queue.push(...m.list); } return;
    }
    const m = JSON.parse(d);
    if (m.t === 'join') hero = c.hero = g.join({ readyState: 1, bufferedAmount: 0, send: x => inbox.push(typeof x === 'string' ? x : x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength)) }, m.name || 'Ghost', S.team ?? 0, 'film');
    else if (m.t === 'deploy') g.deploy(hero, m.cls, m.at); else if (m.t === 'seat') g.seat(hero, m.n);
    else if (m.t === 'buy') g.buy(hero, m.k); else if (m.t === 'equip') g.equip(hero, m.cls, m.k);
  };
  const pump = () => { while (inbox.length) F.ws.onmessage({ data: inbox.shift() }); };
  if (!S.title) {
    document.querySelector(`[name=team][value="${S.team ?? 0}"]`).checked = true; $('join').requestSubmit();
    await F.real.wait(0); await F.real.wait(0); pump();
  }
  let gt = 0, st = 0, cur = null, fr = -1; c.t = -1;
  const step = dt => { // dt: seconds of game time
    c.t = F.ft < 0 ? -1 : st; if (S.tick) S.tick(c, c.t);
    gt += dt; while (gt >= 1 / 30 - 1e-9) { gt -= 1 / 30; g.step(); if (S.game) S.game(c, c.t); }
    pump(); cur = null; F.advance(dt * 1000); st += dt;
  };
  Object.defineProperty(U, 'view', { configurable: true, get() { if (!S.cam) return null; if (!cur) cur = S.cam(c, Math.max(0, F.ft), Math.max(0, st)) || null; return cur && [cur.p, cur.l]; } });
  const follow = U.gfx.follow.bind(U.gfx);
  U.gfx.follow = p => {
    const cam = U.gfx.cam; if (cur) { if (cur.roll) cam.rotateZ(cur.roll); const f = cur.fov || 50; if (cam.fov !== f) { cam.fov = f; cam.updateProjectionMatrix(); } } follow(p);
  };
  F.ft = -1;
  if (hero && S.play) {
    const q = S.play; hero.respawn = 0; if (!g.deploy(hero, q.cls || 'assault', -1)) throw Error('hero could not deploy');
    Object.assign(hero.b, { x: q.x, z: q.z, y: q.y ?? g.world.height(q.x, q.z) }); hero.protect = 0; if (q.enter) q.enter(c);
    for (let i = 0; i < 4; i++) g.step(); pump(); U.G.yaw = q.yaw || 0; U.G.pitch = q.pitch || 0; U.G.tpp = !!q.tpp;
  }
  if (S.ready) S.ready(c);
  for (let i = 0; i < (S.roll ?? 1) * 30; i++) step(1 / 30); // let the picture settle before the first frame
  st = 0; F.ft = 0; await document.fonts.ready;
  delete U.sfx.start; U.sfx.buf = {}; U.sfx.eng.clear(); F.at = 0; U.sfx.start(); await U.sfx.ready; // sound starts with the first frame
  Object.defineProperty(U.sfx, 'voices', { get: () => 0, set() { } });
  if (S.begin) S.begin(c);
  F.frame = f => { while (fr < f) { fr++; F.ft = fr / 60; F.at = fr / 60; step((S.rate ? S.rate(F.ft) : 1) / 60); } return fr; };
  F.seek = t => { const f = Math.round(t * 60), draw = U.gfx.draw; U.gfx.draw = () => { }; F.frame(f - 1); U.gfx.draw = draw; return F.frame(f); };
  F.report = () => c.log.length ? JSON.stringify(c.log) : '';
  F.sound = async name => {
    const b = await F.ac.startRendering(), L = b.getChannelData(0), R = b.getChannelData(1), n = L.length, o = new DataView(new ArrayBuffer(44 + n * 8)); let pk = 0;
    const s = (i, t) => [...t].forEach((q, j) => o.setUint8(i + j, q.charCodeAt(0)));
    s(0, 'RIFF'); o.setUint32(4, 36 + n * 8, true); s(8, 'WAVEfmt '); o.setUint32(16, 16, true); o.setUint16(20, 3, true); o.setUint16(22, 2, true); o.setUint32(24, 48000, true); o.setUint32(28, 384000, true); o.setUint16(32, 8, true); o.setUint16(34, 32, true); s(36, 'data'); o.setUint32(40, n * 8, true);
    for (let i = 0; i < n; i++) { pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); o.setFloat32(44 + i * 8, L[i], true); o.setFloat32(48 + i * 8, R[i], true); }
    await fetch('/' + name + '.wav', { method: 'POST', body: o.buffer }); return +pk.toFixed(2);
  };
  return JSON.stringify({ dur: S.dur });
}
