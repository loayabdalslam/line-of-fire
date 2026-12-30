// Recorded sound (assets/sounds, credits in assets/CREDITS.md) placed in the world: speed-of-sound delay,
// air muffling, and separate close / distant recordings of every gun cross-faded by range.
const SETS = { rifle_n: 2, rifle_f: 2, ak_n: 3, ak_f: 2, smg_n: 3, smg_f: 2, sniper_n: 2, sniper_f: 2, heavy_n: 3, heavy_f: 2, pistol_n: 3, pistol_f: 2, shotgun_n: 2, shotgun_f: 2, quiet_n: 2, quiet_f: 2, boom: 3, boom_f: 1, fall: 2, rock: 5, break: 3, hit: 5, ping: 3, case: 4, gravel: 4, boots: 4, grass: 4, pain: 6, scream: 3, radio: 4 };
const ONE = ['reload', 'reload2', 'reloadp', 'clip', 'shell', 'bolt', 'dry', 'throw', 'rocket', 'click', 'tank', 'car', 'heli', 'wind', 'heart'];
// recording, loudness, pitch, low-pass
const GUN = { rifle: ['rifle', 0.9, 1], ak: ['ak', 1, 1], smg: ['smg', 0.7, 1.12], lmg: ['rifle', 1, 0.9], sniper: ['sniper', 1.25, 1], heavy: ['heavy', 1.5, 0.72], hmg: ['heavy', 1.2, 0.8], pistol: ['pistol', 0.7, 1], shotgun: ['shotgun', 1.15, 1], silenced: ['quiet', 0.28, 0.85, 1900], gl: ['shotgun', 0.45, 0.6, 1400], cannon: ['heavy', 2, 0.5] };
const pick = n => Math.random() * n | 0;
export class Sfx {
  constructor() { this.pos = { x: 0, y: 0, z: 0 }; this.yaw = 0; this.voices = 0; this.eng = new Map(); this.buf = {}; this.ground = () => 'gravel'; }
  start() {
    if (this.c) { this.c.resume(); return; } const c = this.c = new (window.AudioContext || window.webkitAudioContext)(); this.m = c.createGain(); this.m.gain.value = this.vol ?? 0.7; const k = c.createDynamicsCompressor(); k.threshold.value = -14; k.ratio.value = 5; k.attack.value = 0.002; this.m.connect(k).connect(c.destination);
    const names = [...ONE]; for (const s in SETS) for (let i = 0; i < SETS[s]; i++) names.push(s + i);
    this.ready = Promise.all(names.map(async n => { try { this.buf[n] = await c.decodeAudioData(await (await fetch(`/assets/sounds/${n}.ogg`)).arrayBuffer()); } catch (e) { console.warn('sound', n, e.message); } })).then(() => { const w = c.createBufferSource(), g = c.createGain(); if (!this.buf.wind) return; w.buffer = this.buf.wind; w.loop = true; g.gain.value = 0.07; w.connect(g).connect(this.m); w.start(); });
  }
  volume(v) { this.vol = v; if (this.m) this.m.gain.value = v; }
  place(p) { // -> gain/pan/filter chain for a world position
    if (!p) return { d: 0, g: 1, pan: 0, cut: 20000, dl: 0 }; const dx = p[0] - this.pos.x, dy = p[1] - this.pos.y, dz = p[2] - this.pos.z, d = Math.hypot(dx, dy, dz); return { d, g: 1 / (1 + d / 14), pan: d < 0.5 ? 0 : (dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)) / d * 0.8, cut: Math.max(500, 18000 * Math.exp(-d / 130)), dl: Math.min(2.5, d / 343) };
  }
  play(n, q, vol, rate = 1, o = {}) { // one recording through its own muffling and panning
    const b = this.buf[n]; if (!this.c || !b || vol * q.g < 0.002) return; const c = this.c, s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(), p = c.createStereoPanner(); s.buffer = b; s.playbackRate.value = rate; f.type = o.type || 'lowpass'; f.frequency.value = o.type ? o.cut : Math.min(q.cut, o.cut || 20000); p.pan.value = q.pan; g.gain.value = vol * q.g;
    s.connect(f).connect(g).connect(p).connect(this.m); this.voices++; s.onended = () => { this.voices--; p.disconnect(); }; const t = c.currentTime + q.dl + (o.at || 0); s.start(t, o.from || 0); if (o.len) { g.gain.setValueAtTime(vol * q.g, t + o.len * 0.6); g.gain.linearRampToValueAtTime(0, t + o.len); s.stop(t + o.len); }
  }
  any(n, q, vol, rate, o) { this.play(n + pick(SETS[n]), q, vol, rate ?? 0.94 + Math.random() * 0.12, o); }
  shot(kind, p) {
    if (!this.c || this.voices > 44) return; const q = this.place(p); if (q.d > 750) return;
    if (kind === 'throw') return this.play('throw', q, 0.4); if (kind === 'repair') return this.any('ping', q, 0.25, 1.2 + Math.random() * 0.5);
    if (kind === 'rocket') { this.play('rocket', { ...q, g: 1 / (1 + q.d / 30) }, 0.8); this.any('shotgun_n', q, 0.5, 0.6); return; }
    const G = GUN[kind] || GUN.rifle, big = kind === 'cannon', near = big ? 60 : 22, k = Math.min(1, Math.max(0, (q.d - 35) / 90)), r = G[2] * (0.97 + Math.random() * 0.06), o = { cut: G[3] };
    if (G[3] && q.d > 120) return; if (k < 1) this.any(G[0] + '_n', { ...q, g: (1 - k) / (1 + q.d / near) }, G[1] * 1.15, r, o); if (k > 0) this.any(G[0] + '_f', { ...q, g: k / (1 + q.d / 95), cut: Math.max(q.cut, 1400) }, G[1] * 1.15, r, o);
    if (big) this.play('boom2', { ...q, g: 1 / (1 + q.d / 70) }, 1, 0.8); if (!p && !G[3] && !big) this.any('case', q, 0.05, 1, { at: 0.45 + Math.random() * 0.2 });
  }
  boom(p, k = 1) { if (!this.c) return; const q = this.place(p), f = Math.min(1, Math.max(0, (q.d - 90) / 160)); if (f < 1) this.any('boom', { ...q, g: (1 - f) / (1 + q.d / 45), cut: Math.max(900, q.cut) }, 1.9 * Math.min(1.4, k), 0.85 + Math.random() * 0.2); if (f > 0) this.play('boom_f0', { ...q, g: f / (1 + q.d / 260), cut: 4000 }, 1.7 * Math.min(1.4, k), 0.9 + Math.random() * 0.2); if (q.d < 80) this.any('rock', q, 0.7, 0.9, { at: 0.6 }); }
  crumble(p, big) { if (!this.c || this.voices > 40) return; const q = this.place(p); if (big) { q.g = 1 / (1 + q.d / 50); this.play('fall0', q, 1.2, 0.8); this.play('fall1', q, 1, 0.75, { at: 0.35 }); this.any('boom', q, 0.5, 0.55); } else { this.any('break', q, 0.8); this.any('rock', q, 0.6, null, { at: 0.12 }); } }
  impact(p, metal) { if (!this.c || this.voices > 30) return; const q = this.place(p); if (q.d > 40) return; q.dl = 0; this.any(metal ? 'ping' : 'hit', q, metal ? 0.5 : 0.45, 1.1 + Math.random() * 0.5); }
  whiz() { if (!this.c) return; this.any('rifle_n', { g: 1, pan: Math.random() * 1.6 - 0.8, cut: 20000, dl: 0 }, 0.5, 2.2, { type: 'highpass', cut: 3200, len: 0.07 }); } // the supersonic crack of a recorded round
  step(p, run) { if (!this.c || this.voices > 26) return; const q = this.place(p), at = p || [this.pos.x, null, this.pos.z]; if (q.d > 30) return; const k = this.ground(at); this.any(k, q, (run ? 0.15 : 0.07) * (k === 'boots' ? 0.8 : 1)); }
  cry(p, dead) { const q = this.place(p); if (this.c && q.d < 60) this.any(dead ? 'scream' : 'pain', q, 0.55); }
  reload(w) { // sounds spread over this gun's own reload time
    if (!this.c) return; const q = this.place(), R = w.reload, P = (n, at, v = 0.45, r = 1) => this.play(n, q, v, r, { at: Math.max(0, at) }); if (w.kind === 'bag' || w.key === 'nade') return;
    if (w.key === 'shotgun') { for (let i = 0; i < 6; i++) P('shell', 0.25 + i * (R - 0.9) / 6, 0.6, 0.95 + Math.random() * 0.1); P('bolt', R - 0.45); } else if (w.key === 'pistol') P('reloadp', R - 1.5); else if (w.kind !== 'bullet') { P('shell', R * 0.35, 0.7, 0.7); P('clip', R * 0.75, 0.7, 0.8); } else if (R > 3) { P('clip', R * 0.18); P('reload2', R - 1.55); } else P('reload', R - 1.45);
  }
  tone(f, a, d, v) { const c = this.c, t = c.currentTime + a, s = c.createOscillator(), g = c.createGain(); s.type = 'triangle'; s.frequency.value = f; g.gain.setValueAtTime(v * 0.3, t); g.gain.exponentialRampToValueAtTime(0.0008, t + d); s.connect(g).connect(this.m); s.start(t); s.stop(t + d); }
  ui(k) { // interface cues: score notes are tones, everything physical is a recording
    if (!this.c) return; const q = this.place(), n = (f, a, d, v = 0.5) => this.tone(f, a, d, v); ({ hit: () => this.any('hit', q, 0.25, 1.7), head: () => this.any('ping', q, 0.35, 1.5), kill: () => { this.any('ping', q, 0.25, 1.1); n(930, 0.05, 0.14); }, xp: () => n(1240, 0, 0.06, 0.1), flag: () => { this.any('radio', q, 0.35, 1, { len: 2.4 }); n(523, 0, 0.16); n(784, 0.14, 0.3); }, lose: () => { this.any('radio', q, 0.35, 0.95, { len: 2.4 }); n(440, 0, 0.18); n(330, 0.16, 0.36); }, rank: () => [523, 659, 784, 1046].forEach((f, i) => n(f, i * 0.12, 0.3)), click: () => this.play('click', q, 0.5), buy: () => { this.play('clip', q, 0.45); this.play('bolt', q, 0.45, 1, { at: 0.2 }); }, dry: () => this.play('dry', q, 0.4), bolt: () => this.play('bolt', q, 0.4, 1, { at: 0.32 }), hurt: () => this.any('pain', q, 0.4), heart: () => this.play('heart', q, 0.9, 1, { len: 0.9 }) })[k]?.(); }
  engines(list) { // [{id,p,speed,tank,rpm,v}] nearest few; rpm = helicopter rotor, heard much further
    if (!this.c || !this.buf.tank || !this.buf.car) return; const c = this.c, seen = new Set(), l = list.map(e => [e, this.place(e.p)]).filter(e => e[1].d < (e[0].rpm ? 620 : 190)).sort((a, b) => a[1].d - b[1].d).slice(0, 6);
    for (const [e, q] of l) { seen.add(e.id); let n = this.eng.get(e.id); if (!n) { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(); s.buffer = this.buf[e.rpm ? 'heli' : e.tank ? 'tank' : 'car']; if (!s.buffer) continue; s.loop = true; f.type = 'lowpass'; g.gain.value = 0; s.connect(f).connect(g).connect(p).connect(this.m); s.start(0, Math.random() * 3); this.eng.set(e.id, n = { s, f, g, p }); } const t = c.currentTime;
      if (e.rpm) { // blade slap falls off slowly; the pitch shifts with the closing speed
        const dx = this.pos.x - e.p[0], dy = this.pos.y - e.p[1], dz = this.pos.z - e.p[2], vr = q.d > 6 && e.v ? (e.v[0] * dx + e.v[1] * dy + e.v[2] * dz) / q.d : 0;
        n.s.playbackRate.setTargetAtTime((0.45 + 0.55 * e.rpm) * Math.min(1.2, Math.max(0.85, 343 / (343 - vr))), t, 0.15); n.f.frequency.setTargetAtTime(Math.max(420, 9000 * Math.exp(-q.d / 150)) * (e.inside ? 0.25 : 1), t, 0.15); n.g.gain.setTargetAtTime((e.inside ? 0.4 : 0.85) * e.rpm * e.rpm / (1 + q.d / 45), t, 0.12); n.p.pan.setTargetAtTime(e.inside ? 0 : q.pan * Math.min(1, q.d / 15), t, 0.1); continue;
      }
      const r = Math.abs(e.speed) / (e.tank ? 12 : 24), gear = r < 0.05 ? 0 : (r * 3 % 1) * 0.35 + r * 0.55; n.s.playbackRate.setTargetAtTime((e.tank ? 0.75 : 0.7) + gear, t, 0.12); n.f.frequency.setTargetAtTime(Math.min(q.cut, 1600 + r * 6000), t, 0.1); n.g.gain.setTargetAtTime(1 / (1 + q.d / (e.tank ? 24 : 13)) * (e.tank ? 0.38 : 0.26) * (0.5 + Math.min(1, r)), t, 0.08); n.p.pan.setTargetAtTime(q.pan, t, 0.08); }
    for (const [id, n] of this.eng) if (!seen.has(id)) { n.g.gain.setTargetAtTime(0, c.currentTime, 0.1); this.eng.delete(id); setTimeout(() => { n.s.stop(); n.p.disconnect(); }, 500); }
  }
}
