// Runs before the game: puts time, timers, randomness, audio and the network under the film's control.
(() => {
  const F = window.FILM = { on: false, t: 0, raf: [], timers: [], n: 1, at: 0 }, rPerf = performance.now.bind(performance), rTO = window.setTimeout.bind(window), rSI = window.setInterval.bind(window), rRAF = window.requestAnimationFrame.bind(window), rCT = window.clearTimeout.bind(window);
  F.real = { now: rPerf, wait: ms => new Promise(r => rTO(r, ms)) };
  performance.now = () => F.on ? F.t : rPerf();
  window.requestAnimationFrame = f => { if (F.on || F.hold) { F.raf.push(f); return F.n++; } return rRAF(f); };
  window.setTimeout = (f, ms = 0, ...a) => { if (!F.on) return rTO(f, ms, ...a); F.timers.push({ id: ++F.n + 1e9, at: F.t + ms, f: () => f(...a) }); return F.n + 1e9; };
  window.clearTimeout = id => { if (id > 1e9) F.timers = F.timers.filter(q => q.id !== id); else rCT(id); };
  window.setInterval = (f, ms) => { if (F.on) return 0; return rSI(() => { if (!F.on) f(); }, ms); };
  F.seed = s => { Math.random = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
  F.advance = ms => { // one frame of film time for the page
    F.t += ms; const due = F.timers.filter(q => q.at <= F.t); F.timers = F.timers.filter(q => q.at > F.t); for (const q of due.sort((a, b) => a.at - b.at)) q.f();
    for (const a of document.getAnimations()) { a.pause(); const e = a.effect?.getComputedTiming().endTime, n = (a.currentTime || 0) + ms; if (n >= e) a.finish(); else a.currentTime = n; }
    const l = F.raf; F.raf = []; for (const f of l) f(F.t);
  };
  // Audio is written on an offline context whose clock follows the picture.
  window.AudioContext = function () {
    const c = new OfflineAudioContext(2, Math.ceil(48000 * F.audioLen), 48000); F.ac = c;
    Object.defineProperty(c, 'currentTime', { get: () => Math.max(0, F.at) }); c.resume = async () => { };
    const src = c.createBufferSource.bind(c), pan = c.createStereoPanner.bind(c);
    c.createBufferSource = () => { const s = src(), st = s.stop.bind(s); s.stop = t => st(t ?? c.currentTime); return s; };
    c.createStereoPanner = () => { const p = pan(); p.disconnect = () => { }; return p; }; return c;
  };
  window.WebSocket = class { constructor() { this.readyState = 1; F.ws = this; Promise.resolve().then(() => this.onopen?.()); } send(d) { F.fromClient?.(d); } close() { } };
  window.process = { env: { TEAM_SIZE: '32' } }; Element.prototype.requestPointerLock = async () => { };
})();
