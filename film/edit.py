"""Edit, mix and master the launch film.   python film/edit.py mix | cut | all [scale]
100 BPM: one beat .6 s, one bar 2.4 s. Every cut sits on a beat."""
import subprocess as sp, sys, os, json
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt
H = os.path.dirname(os.path.abspath(__file__)); O = lambda n: os.path.join(H, 'out', n); SR = 48000; FPS = 60
# shot, in-point, length, level of the recorded game sound (dB)
CUT = [('open', 0, 3.6, 0), ('fall', 0, 3.6, 0), ('wide', .6, 4.8, -5), ('charge', 0, 4.8, -3), ('foot', .1, 4.8, 5), ('q_aim', .3, 1.2, -2), ('snipe', 1.1, 3.6, 4), ('breach', 0, 3.6, 0), ('revive', .3, 4.8, -4), ('carry', 0, 4.8, 5), ('drag', .4, 2.4, 0),
       ('tanks', 0, 4.8, 0), ('jeep', .2, 3.6, -1), ('lift', .4, 4.8, -2), ('rockets', .2, 4.8, 0), ('door', .1, 3.6, -1), ('crash', 0, 6, 0), ('chute', .2, 3.6, -3), ('store', .1, 4.8, 2), ('map', .3, 3.6, 2), ('flag', .4, 3.6, 3),
       ('q_hmg', .2, 1.2, -2), ('q_nade', .2, 1.2, -1), ('q_low', .8, 1.2, -2), ('q_gun', .1, 1.2, -1), ('q_run', .2, 1.2, -1), ('rockets', 1.2, 1.2, -2), ('join', .4, 3.6, 2), ('end', 0, 8.4, -5)]
CARDS = [('title', 7.2), ('soldiers', 12.3), ('foot', 17.4), ('shot', 21.75), ('wall', 27.3), ('time', 31.2), ('home', 35.4), ('armor', 42.9), ('sky', 51.3), ('bail', 69.9), ('guns', 75.5), ('points', 78.6), ('browser', 93), ('end', 96)]
T = []; t = 0
for c in CUT: T.append(t); t = round(t + c[2], 3)
LEN = t
def db(x): return 10 ** (x / 20)
def lufs(path):
    r = sp.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], capture_output=True, text=True).stderr; j = json.loads(r[r.rindex('{'):r.rindex('}') + 1]); return float(j['input_i']), float(j['input_tp']), float(j['input_lra'])
def follow(x, a, r):  # smooth level follower at 1 kHz
    e = np.abs(x).max(0); n = len(e) // 48; e = e[:n * 48].reshape(n, 48).max(1); y = np.zeros(n); v = 0.
    ka, kr = np.exp(-1 / a), np.exp(-1 / r)
    for i in range(n): v = e[i] + (v - e[i]) * (ka if e[i] > v else kr); y[i] = v
    return np.interp(np.arange(x.shape[1]), np.arange(n) * 48 + 24, y)
def mix():
    N = int(LEN * SR); fx = np.zeros((2, N)); rep = []
    for (s, a, d, g), at in zip(CUT, T):
        x, sr = sf.read(O(s + '.wav'), dtype='float64', always_2d=True); x = x.T; tail = .55; i0 = int(a * SR); x = x[:, i0:i0 + int((d + tail) * SR)]; n = x.shape[1]; e = np.ones(n); k = int(.02 * SR); e[:k] = np.linspace(0, 1, k); c = int(d * SR)
        if n > c: e[c:] = np.linspace(1, 0, n - c) ** 2 * .7
        lv = follow(x, 3, 160); x = x / np.maximum(1, lv / .5) ** .55  # gentle levelling: near blasts stay loud, distant fire stays audible
        i = int(at * SR); n = min(n, N - i); fx[:, i:i + n] += (x * e)[:, :n] * db(g); rep.append((s, round(20 * np.log10(np.sqrt((x[:, :c] ** 2).mean()) + 1e-9), 1)))
    sc, _ = sf.read(O('score.wav'), dtype='float64', always_2d=True); sc = sc.T[:, :N]
    # tracer over the name: a crack and a whistle moving left to right
    for at in (7.2, 96.):
        n = int(.6 * SR); tt = np.arange(n) / SR; w = sosfilt(butter(2, [1400 / 24000, 7000 / 24000], 'band', output='sos'), np.random.default_rng(1).normal(0, 1, n)) * np.exp(-((tt - .2) / .11) ** 2); p = np.clip(tt / .45, 0, 1); i = int(at * SR); fx[0, i:i + n] += w * np.cos(p * np.pi / 2) * .35; fx[1, i:i + n] += w * np.sin(p * np.pi / 2) * .35
    duck = 1 / (1 + 1.5 * np.clip(follow(fx, 6, 260) - .16, 0, 1)); m = sc * duck * .62 + fx * .95
    fd = int(1.0 * SR); m[:, -fd:] *= np.linspace(1, 0, fd) ** 1.3
    sf.write(O('_m.wav'), m.T.astype(np.float32), SR, subtype='FLOAT'); I, tp, _ = lufs(O('_m.wav'))
    for _ in range(3):  # to -14.5 LUFS with a look-ahead limiter
        g = db(-14.5 - I); y = m * g; pk = np.abs(y).max(0); w = 240; q = np.pad(pk, (w, w)); from_ = np.lib.stride_tricks.sliding_window_view(q, 2 * w + 1)[:, ::8].max(1); gr = np.minimum(1, .78 / np.maximum(from_, 1e-6)); r = np.ones_like(gr); v = 1.
        kr = np.exp(-1 / (.12 * SR))
        for i in range(0, len(gr), 24): b = gr[i:i + 24].min(); v = b if b < v else b + (v - b) * kr ** 24; r[i:i + 24] = v
        ker = np.hanning(241); ker /= ker.sum(); r = np.minimum(np.convolve(r, ker, 'same'), gr * 1.02); y = y * r; sf.write(O('mix.wav'), y.T.astype(np.float32), SR, subtype='FLOAT'); a, tp, lra = lufs(O('mix.wav'))
        if abs(a + 14.5) < .4: break
        I += (a + 14.5)
    print('mix', f'{a:.1f} LUFS  {tp:.1f} dBTP  range {lra:.1f}', 'reduction max %.1f dB' % (20 * np.log10(r.min()))); print('shot levels', rep)
def cut(scale=1):
    """Each shot is encoded alone with the titles that fall on it, then all are joined without re-encoding."""
    from concurrent.futures import ThreadPoolExecutor
    cards = [(c, at, float(sp.check_output(['ffprobe', '-v', 'error', '-show_entries', 'stream=duration', '-of', 'csv=p=0', O(f't_{c}.mov')]).decode().split()[0])) for c, at in CARDS]
    def one(k):
        (s, i, d, _), at = CUT[k], T[k]; n = round(d * FPS); out = O(f'seg{k:02d}.mp4'); a = ['ffmpeg', '-y', '-v', 'error', '-i', O(s + '.mp4')]; f = [f"[0:v]trim=start_frame={round(i*FPS)}:end_frame={round(i*FPS)+n},setpts=PTS-STARTPTS,curves=all='0/0 .25/.232 .5/.505 .75/.765 1/1'[b0]"]; m = 0
        for c, t0, dur in cards:
            if t0 >= at + d - 1e-6 or t0 + dur <= at + 1e-6: continue
            skip = max(0, round((at - t0) * FPS)); lead = max(0, round((t0 - at) * FPS)); a += ['-i', O(f't_{c}.mov')]; y = 0 if c in ('title', 'end') else 880 if c == 'browser' else 780; m += 1
            f.append(f'[{m}:v]trim=start_frame={skip},setpts=PTS-STARTPTS+{lead}/60/TB,format=yuva444p[c{m}]'); f.append(f'[b{m-1}][c{m}]overlay=x=0:y={y}:eof_action=pass[b{m}]')
        fx = ('fade=in:0:10,' if k == 0 else '') + (f'fade=out:{n-42}:36,' if k == len(CUT) - 1 else ''); f.append(f'[b{m}]{fx}scale={int(1920*scale)}:-2,format=yuv420p,fps=60[v]')
        a += ['-filter_complex', ';'.join(f), '-map', '[v]', '-frames:v', str(n), '-c:v', 'libx264', '-preset', 'veryfast' if scale == 1 else 'ultrafast', '-crf', '18' if scale == 1 else '24', '-maxrate', '32M', '-bufsize', '48M', '-threads', '6', '-g', '120', '-profile:v', 'high', '-video_track_timescale', '15360', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', out]
        sp.run(a, check=True); print(k, s, flush=True); return out
    with ThreadPoolExecutor(2) as ex: segs = list(ex.map(one, range(len(CUT))))
    open(O('segs.txt'), 'w').write(''.join(f"file '{os.path.basename(x)}'\n" for x in segs))
    sp.run(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', O('segs.txt'), '-i', O('mix.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac_mf', '-b:a', '320k', '-movflags', '+faststart', '-t', str(LEN), os.path.join(H, 'Line of Fire - Launch Film.mp4') if scale == 1 else O('proxy.mp4')], check=True)
    [os.remove(x) for x in segs]; print('film', LEN, 's')
if __name__ == '__main__':
    m = sys.argv[1] if len(sys.argv) > 1 else 'all'
    if m == 'list': [print(f'{b:6.1f}', c) for c, b in zip(CUT, T)]; print(LEN)
    if m in ('mix', 'all'): mix()
    if m in ('cut', 'all'): cut(float(sys.argv[2]) if len(sys.argv) > 2 else 1)
