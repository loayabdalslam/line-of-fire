"""Original score for the Line of Fire launch film. Every note is synthesised here; the drums are
layered with the game's own recorded booms. 100 BPM, 2.4 s bars, D minor.  -> out/score.wav"""
import numpy as np, subprocess, sys, os
from scipy.signal import butter, sosfilt, fftconvolve
SR = 48000; BEAT = .6; BAR = 2.4; LEN = 106.0; N = int(LEN * SR)
R = np.random.default_rng(5); HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out')
dry = np.zeros((2, N)); wet = np.zeros((2, N))
f = lambda m: 440 * 2 ** ((m - 69) / 12)
tt = lambda d: np.arange(int(d * SR)) / SR
def filt(x, kind, fc, o=2): return sosfilt(butter(o, np.clip(np.array(fc) / (SR / 2), 1e-4, .99), kind, output='sos'), x)
def put(x, t, g=1., pan=0., send=.25):
    i = int(t * SR); x = np.atleast_2d(x)
    if x.shape[0] == 1: x = np.vstack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)]) * 1.2
    if i < 0: x = x[:, -i:]; i = 0
    n = min(x.shape[1], N - i)
    if n > 0: dry[:, i:i+n] += x[:, :n] * g; wet[:, i:i+n] += x[:, :n] * g * send
def env(n, a, r, curve=1.):
    e = np.ones(n); a = max(1, int(a * SR)); r = max(1, int(r * SR)); e[:a] = np.linspace(0, 1, a)[:n] ** curve; e[-r:] *= np.linspace(1, 0, r)[-n:] ** 1.6; return e
def saw(fr, n, ph=0.):  # band-limited enough after filtering: PolyBLEP
    dt = np.broadcast_to(fr / SR, (n,)); p = (ph + np.cumsum(dt)) % 1; y = 2 * p - 1
    a = p < dt; q = p[a] / dt[a]; y[a] -= q + q - q * q - 1; b = p > 1 - dt; q = (p[b] - 1) / dt[b]; y[b] -= q * q + q + q + 1; return y
def strings(m, d, bright=2200, voices=6, a=.35, r=.6, vib=.004):
    n = int((d + r) * SR); t = np.arange(n) / SR; o = np.zeros((2, n))
    for v in range(voices):
        fr = f(m) * (1 + R.normal(0, .0032)) * (1 + vib * np.sin(2 * np.pi * (4.6 + R.random()) * t + R.random() * 6) * np.minimum(1, t / .8)); s = saw(fr, n, R.random()); p = R.random(); o[0] += s * np.sqrt(1 - p); o[1] += s * np.sqrt(p)
    return filt(filt(o, 'low', bright), 'high', 90) * env(n, a, r) / voices ** .7
def spic(m, bright=2600, d=.17):  # short bowed note
    n = int(.42 * SR); t = np.arange(n) / SR; o = np.zeros((2, n))
    for v in range(4): s = saw(f(m) * (1 + R.normal(0, .003)), n, R.random()); p = R.random(); o[0] += s * np.sqrt(1 - p); o[1] += s * np.sqrt(p)
    o += filt(R.normal(0, 1, n), 'band', [1500, 5000]) * .5 * np.exp(-t * 60); return filt(o, 'low', bright) * np.minimum(1, t / .008) * np.exp(-np.maximum(0, t - .04) / d * 2.2) * .5
def brass(m, d, push=1.):
    n = int((d + .5) * SR); t = np.arange(n) / SR; o = np.zeros((2, n)); e = env(n, .07, .5)
    for v in range(5):
        fr = f(m) * (1 + R.normal(0, .0025)) * (1 - .02 * np.exp(-t * 18)); s = saw(fr, n, R.random()); p = R.random(); o[0] += s * np.sqrt(1 - p); o[1] += s * np.sqrt(p)
    lo = filt(o, 'low', 650); hi = filt(o, 'low', 3000); k = np.clip(np.minimum(1, t / .16) * (.35 + .65 * np.minimum(1, t / d)) * push, 0, 1); return np.tanh((lo * (1 - k) + hi * k) * .75) * e
def braam(m, d=3.2):
    n = int(d * SR); t = np.arange(n) / SR; o = np.zeros((2, n))
    for q, g in ((m - 12, 1.), (m, 1.), (m + .06, .8), (m + 7, .5), (m + 12, .35)):
        for v in range(3): s = saw(f(q) * (1 + R.normal(0, .004)) * (1 - .025 * np.exp(-t * 9)), n, R.random()) * g; p = R.random(); o[0] += s * np.sqrt(1 - p); o[1] += s * np.sqrt(p)
    a = filt(o, 'low', 380); b = filt(o, 'low', 2400); k = np.exp(-t * 1.5) * np.minimum(1, t / .09); y = np.tanh((a * .5 + b * k * .55) * 1.1); return filt(y, 'high', 34) * np.minimum(1, t / .02) * np.exp(-np.maximum(0, t - .5) * 1.15) * env(n, .001, .5)
def sub(fr0=62, fr1=30, d=2.2): t = tt(d); fr = fr1 + (fr0 - fr1) * np.exp(-t * 7); return np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t * 1.9) * np.minimum(1, t / .004)
def taiko(v=1., p=1.):
    t = tt(1.1); fr = (58 + 62 * np.exp(-t * 26)) * p; b = np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.exp(-t * 5.2) + .35 * np.sin(2 * np.pi * np.cumsum(fr * 1.59) / SR) * np.exp(-t * 11); s = filt(R.normal(0, 1, len(t)), 'band', [220, 3400]) * np.exp(-t * 42) * .55; return np.tanh((b + s) * 1.4) * v
def stick(v=1.): t = tt(.16); return filt(R.normal(0, 1, len(t)), 'band', [1700, 7000]) * np.exp(-t * 55) * v
def hat(v=1.): t = tt(.09); return filt(R.normal(0, 1, len(t)), 'high', 7500) * np.exp(-t * 80) * v
def riser(d):
    n = int(d * SR); t = np.arange(n) / n; x = R.normal(0, 1, (2, n)); o = np.zeros((2, n)); K = 24
    for k in range(K):
        i, j = n * k // K, n * (k + 1) // K; q = filt(x[:, max(0, i - 2400):j], 'band', [200 * 2 ** (k / K * 4), 500 * 2 ** (k / K * 4.3)])[:, i - max(0, i - 2400):]; o[:, i:j] = q
    s = np.sin(2 * np.pi * np.cumsum(110 * 2 ** (t * 2)) / SR); return (o + .25 * s) * t ** 2.4
def piano(m, d=3.5, v=1.):
    t = tt(d); o = 0
    for h in range(1, 11):
        fr = f(m) * h * np.sqrt(1 + .0004 * h * h)
        if fr < 9000: o = o + np.sin(2 * np.pi * fr * t + R.random()) * np.exp(-t * (.7 + .42 * h)) / h ** 1.35
    return (o + filt(R.normal(0, 1, len(t)), 'band', [300, 1500]) * np.exp(-t * 90) * .25) * np.minimum(1, t / .003) * v * np.exp(-t * .4) * env(len(t), .001, .4)
def choir(m, d, a=.8):
    s = strings(m, d, 5000, 7, a, 1.2, .006); return sum(filt(s, 'band', [c * .86, c * 1.16], 1) * g for c, g in ((520, 1.), (900, .7), (2600, .25))) * 1.6
def boom(name, rate=1.):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', name, '-f', 'f32le', '-ac', '2', '-ar', str(int(SR / rate)), '-'], capture_output=True).stdout; x = np.frombuffer(p, np.float32).reshape(-1, 2).T.astype(float); return x / np.abs(x).max()
SND = os.path.join(HERE, '..', 'client', 'assets', 'sounds'); booms = sorted(x for x in os.listdir(SND) if x.startswith(('boom', 'expl', 'blast'))) if os.path.isdir(SND) else []
BM = boom(os.path.join(SND, booms[0]), .62)[:, :int(3.5 * SR)] if booms else None
def hit(t, g=1.):
    put(sub(), t, .95 * g, 0, .1); put(taiko(1, .8), t, .9 * g, 0, .5)
    if BM is not None: put(filt(BM, 'low', 1800) * np.exp(-np.arange(BM.shape[1]) / SR * 1.1), t, .5 * g, 0, .3)

# chord roots per bar: Dm Bb F C ; quiet: Dm Bb Gm A
CH = {'Dm': (38, [62, 65, 69]), 'Bb': (34, [62, 65, 70]), 'F': (41, [60, 65, 69]), 'C': (36, [60, 64, 67]), 'Gm': (43, [62, 67, 70]), 'A': (33, [61, 64, 69]), 'D': (38, [62, 66, 69])}
LOOP = ['Dm', 'Bb', 'F', 'C']
def pulse(t0, bars, prog=LOOP, lvl=1., bright=2400, octave=True):  # driving eighth/sixteenth ostinato
    for b in range(bars):
        root, up = CH[prog[b % len(prog)]]; T = t0 + b * BAR; pat = [0, 0, 12, 0, 7, 0, 12, 0, 0, 0, 12, 0, 7, 12, 10 if prog[b % len(prog)] in ('Dm', 'C', 'Gm') else 11, 7]
        for i, q in enumerate(pat):
            s = spic(root + 12 + q, bright); a = 1 if i % 4 == 0 else .62; put(s, T + i * BEAT / 4 + R.normal(0, .003), .30 * lvl * a, -.25, .22)
            if octave and i % 2 == 0: put(spic(root + 24 + q, bright * 1.4), T + i * BEAT / 4 + R.normal(0, .003), .15 * lvl * a, .3, .3)
        put(filt(strings(root, BAR * .96, 420, 4, .02, .1, 0), 'low', 420), T, .34 * lvl, 0, .06)
def drums(t0, bars, lvl=1., dense=False):
    A = [(0, 1), (.75, .6), (1.5, .8), (2, .95), (2.75, .55), (3.25, .6), (3.5, .75)]; Bp = [(0, 1), (.5, .5), (1, .7), (1.5, .6), (2, 1), (2.5, .6), (3, .75), (3.25, .6), (3.5, .85), (3.75, .7)]
    for b in range(bars):
        T = t0 + b * BAR
        for q, v in (Bp if dense or b % 4 == 3 else A): put(taiko(v, 1 + R.normal(0, .02) + (.35 if v < .7 else 0)), T + q * BEAT + R.normal(0, .003), .62 * lvl, R.uniform(-.35, .35), .28)
        for i in range(16):
            if i % 4 != 0: put(stick(.6 if i % 2 else 1), T + i * BEAT / 4, .085 * lvl, .4, .2)
            if dense: put(hat(1 if i % 4 == 2 else .5), T + i * BEAT / 4, .06 * lvl, -.4, .1)
        for q in (1, 3): put(filt(R.normal(0, 1, int(.35 * SR)), 'band', [900, 6000]) * np.exp(-tt(.35) * 17), T + q * BEAT, .17 * lvl, 0, .5)
def pads(t0, bars, prog=LOOP, lvl=1., bright=1900, a=.25, ch=False):
    for b in range(bars):
        root, up = CH[prog[b % len(prog)]]
        for i, m in enumerate(up): put(strings(m, BAR, bright, 5, a, .5), t0 + b * BAR, .115 * lvl, 0, .5); ch and put(choir(m + 12, BAR), t0 + b * BAR, .09 * lvl, 0, .7)
def horns(t0, notes, lvl=1.):  # [(beat, midi, beats)]
    for q, m, d in notes:
        for o, g in ((0, 1.), (-12, .7)): put(brass(m + o, d * BEAT * .93, lvl), t0 + q * BEAT, .2 * lvl * g, -.1 + .2 * (o < 0), .42)
THEME = [(0, 62, 3), (3, 64, 1), (4, 65, 3), (7, 62, 1), (8, 69, 3), (11, 67, 1), (12, 64, 4)]
THEME2 = [(0, 69, 3), (3, 70, 1), (4, 70, 2), (6, 69, 1), (7, 67, 1), (8, 72, 3), (11, 69, 1), (12, 67, 2), (14, 64, 2)]

# ---- the film ------------------------------------------------------------------
# 0-7.2 cold open: air, dread, two strikes
put(strings(38, 6.6, 300, 6, 1.4, .6, 0), 0, .5, 0, .3); put(strings(39, 3.2, 700, 4, 1.6, .5), 3.6, .1, .3, .5); put(strings(74, 6.4, 3800, 6, 3., .4, .008), .6, .05, 0, .8); put(riser(3.4), .2, .13, 0, .3)
for i in range(12): put(taiko(.35 + .05 * (i % 2), .8), i * BEAT, .33 + i * .02, -.1, .4)
hit(4.2, .85); put(braam(38), 4.2, .45, 0, .4); put(riser(2.7), 4.5, .2, 0, .3)
# 7.2 title
hit(7.2, 1.15); put(braam(38, 4.6), 7.2, .62, 0, .5); [put(choir(m, 3.6, .3), 7.2, .16, 0, .8) for m in (62, 69, 74)]; hit(9.6, .6); put(braam(34, 2.6), 9.6, .38, 0, .5)
for i in range(8): put(taiko(.4 + i * .07, 1.1), 9.6 + 1.2 + i * BEAT / 4, .55, R.uniform(-.3, .3), .3)
# 12-30 the ground war
pulse(12, 2, lvl=.95); drums(12, 2, .85); pads(12, 2, lvl=.7); hit(12, .7)
pulse(16.8, 2, ['F', 'C'], lvl=.9); drums(16.8, 2, .9); horns(12, [(0, 62, 3), (3, 64, 1), (4, 65, 3), (7, 62, 1), (8, 69, 3), (11, 67, 1), (12, 64, 3)], .7)
pulse(21.6, 1, ['Dm'], .55, 1300, False); put(strings(74, 4.2, 3000, 6, 1.2, .3, .01), 21.6, .07, 0, .7); put(filt(strings(34, 2.2, 400, 4, .1, .2, 0), 'low', 400), 24, .3)  # breath held for the long shot
for i in range(6): put(taiko(.32, .75), 21.6 + i * BEAT * 1.0, .5, 0, .4)
pulse(26.4, 1, ['Dm'], 1.); drums(26.4, 1, 1., True); hit(26.4, .8); put(brass(62, 1.1), 26.4, .2, 0, .4); put(brass(65, 1.1), 27.6, .22, 0, .4); put(riser(1.1), 27.6, .12)
hit(28.8, .8); put(braam(34, 3.), 28.8, .4, 0, .6)
# 30-42 the rescue
Q = ['Dm', 'Bb', 'Gm', 'A', 'Dm']
for b, c in enumerate(Q):
    root, up = CH[c]; T = 30 + b * BAR; put(strings(root + 12, BAR, 700, 5, .7, .9), T, .17, -.2, .5); [put(strings(m, BAR, 1300, 5, .8, 1.), T, .085, .1, .7) for m in up]
    for q, m in enumerate((up[0], up[1], up[2], up[1] + 12)): put(piano(m, 3, .8 - .1 * (q % 2)), T + q * BEAT, .13, -.15 + .1 * q, .5)
for q, m, d in ((0, 74, 3), (3, 72, 1), (4, 70, 3), (7, 69, 1), (8, 67, 2), (10, 70, 2), (12, 69, 4), (16, 74, 3)): put(strings(m, d * BEAT, 2600, 6, .25, .7, .006), 30 + q * BEAT, .17, .1, .7); put(piano(m + 12, 2.5, .6), 30 + q * BEAT, .07, .25, .7)
put(riser(2.2), 39.7, .15); [put(taiko(.3 + i * .06, 1), 40.8 + i * BEAT / 4, .5, R.uniform(-.3, .3), .3) for i in range(8)]
# 42-64.8 armour, then air
hit(42, 1.1); put(braam(38, 3.4), 42, .5, 0, .4); pulse(42, 3, ['Dm', 'Bb', 'F'], 1.05); drums(42, 3, 1.); horns(42, THEME[:-1] + [], .85); pulse(49.2, 1, ['C'], .7, 1800); drums(49.2, 1, .8); put(riser(1.1), 49.2, .1)
pads(50.4, 6, ['Dm', 'Bb', 'F', 'C', 'Gm', 'A'], 1.25, 2600, .2, True); pulse(50.4, 6, ['Dm', 'Bb', 'F', 'C', 'Gm', 'A'], 1.05, 2800); drums(50.4, 6, 1.05, True); hit(50.4, 1.); hit(55.2, .8); horns(50.4, THEME2 + [(16, 70, 3), (19, 69, 1), (20, 69, 3.6)], 1.)
# 64.8-73.2 the fall: everything drops away
put(strings(38, 4.4, 320, 6, .3, .6, 0), 64.8, .4, 0, .3); put(strings(75, 4., 3200, 6, .6, .5, .012), 64.8, .055, 0, .8); [put(taiko(.38, .7), 64.8 + i * BEAT * 2, .55, 0, .5) for i in range(4)]
for b, c in enumerate(('Bb', 'F')): root, up = CH[c]; [put(choir(m, 1.8 if b else 2.4, .5), 69.6 + b * 2.4, .15, 0, .8) for m in up]; put(strings(root + 12, 1.8 if b else 2.4, 800, 5, .4, .6), 69.6 + b * 2.4, .16, 0, .5)
for q, m in enumerate((74, 77, 81, 77, 72, 77)): put(piano(m, 2.6, .7), 69.6 + q * BEAT, .12, .2 - .08 * q, .7)
# 73.2-85.2 the kit, the map, the flag
pulse(73.2, 5, ['Dm', 'Bb', 'F', 'C', 'Dm'], .8, 1900); drums(73.2, 2, .55); drums(78, 3, .8); pads(78, 3, ['F', 'C', 'Dm'], .9); horns(80.4, [(0, 67, 2), (2, 64, 2), (4, 65, 2), (6, 69, 2)], .7); put(riser(3.4), 81.8, .22, 0, .3); hit(73.2, .55); hit(81.6, .6)
# 85.2-92.4 everything at once
pulse(85.2, 3, ['Dm', 'Bb', 'C'], 1.2, 3400); drums(85.2, 3, 1.2, True); pads(85.2, 3, ['Dm', 'Bb', 'C'], 1.5, 3200, .08, True); horns(85.2, [(0, 74, 3), (3, 76, 1), (4, 77, 3), (7, 74, 1), (8, 79, 2), (10, 76, 1.9)], 1.1)
for i in range(6): hit(85.2 + i * 1.2, .62 if i else 1.1)
# 92.4 one breath, then home
put(strings(38, 3.4, 260, 5, .2, .3, 0), 92.4, .4, 0, .3); [put(piano(m, 3, .8), 92.4 + q * BEAT, .15, 0, .7) for q, m in ((0, 62), (1, 69), (2, 74), (3, 69), (4, 65), (5, 69))]; put(riser(1.7), 94.3, .2, 0, .3); hit(92.4, .7)
hit(96, 1.25); put(braam(38, 5.), 96, .62, 0, .55); [put(strings(m, 4.6, 2400, 6, .1, 2.6), 96, .15, 0, .6) for m in (50, 57, 62, 66, 69, 74)]; [put(choir(m, 4.4, .3), 96, .16, 0, .8) for m in (62, 66, 69, 74)]
horns(96, [(0, 62, 2), (2, 69, 2), (4, 74, 4)], .95); hit(98.4, .7); [put(taiko(1, .8), 96 + q * BEAT, .5, 0, .5) for q in (1.5, 2, 3.5, 4)]; put(sub(50, 28, 3), 100.8, .6); [put(piano(m, 4.4, .7), 100.8, .13, 0, .8) for m in (50, 62, 69, 74)]

# hall
n = int(3.2 * SR); t = np.arange(n) / SR; ir = np.vstack([filt(filt(R.normal(0, 1, n), 'low', 5200, 1), 'high', 140) * np.exp(-t * 2.3) * np.minimum(1, t / .02) for _ in range(2)]); ir /= np.sqrt((ir ** 2).sum(1, keepdims=True))
rev = np.vstack([fftconvolve(wet[c], ir[c])[:N] for c in range(2)]); mix = dry + rev * .85
mix = filt(mix, 'high', 26); mix[:, int(103.6 * SR):] *= np.clip(1 - (np.arange(N - int(103.6 * SR)) / SR) / 1.6, 0, 1) ** 1.5
rms = np.sqrt((mix ** 2).mean()); mix = np.tanh(mix / (rms * 6.5)) * .92
import soundfile as sf; sf.write(os.path.join(OUT, 'score.wav'), mix.T.astype(np.float32), SR, subtype='FLOAT'); print('score', LEN, 's  booms', booms[:3], 'peak', np.abs(mix).max().round(2))
print('level per 4 s:', [int(round(20 * np.log10(np.sqrt((mix[:, i*4*SR:(i+1)*4*SR] ** 2).mean()) + 1e-9))) for i in range(26)])
