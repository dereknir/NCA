"""長片裡某一首歌的整段, 現場速度跟原版差很多 (long_locate.py 用固定速度的 20 秒片段找不到) 時, 指定範圍直接對:
    python map_long_one.py <長片> <歌> <開始秒> <結束秒>
原版整首當 query 在那一段裡做 subsequence DTW (粗對位), 再照 precise_map2 的做法試一排速度比例取精確點。更新 studio-map.json"""
import sys, json, os, subprocess
from pathlib import Path
import numpy as np
import librosa
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts')); os.chdir(ROOT)
import auto_annotate as aa, peer_anchors as pa
HERE = Path(__file__).parent
v, sid, t0, t1 = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
m = json.load(open(HERE / 'studio-map.json')); d = m[sid]
FPS = pa.FPS
R = pa.feat(aa.DEFAULT_AUDIO / 'ref' / f"{d['ref']}.m4a")
Lf = np.load(aa.DEFAULT_AUDIO / 'long' / 'feat' / f'{v}.npy')
a, b = int(t0 * FPS), min(Lf.shape[1], int(t1 * FPS))
W = Lf[:, a:b:2]; Q = R[:, ::2]
C = 1 - Q.T @ W
D_, wp = librosa.sequence.dtw(C=C, subseq=True, step_sizes_sigma=np.array([[1, 1], [1, 2], [2, 1]]))
wp = wp[::-1]; st = wp[:, 0] * 2 / FPS; lt = (wp[:, 1] * 2 + a) / FPS
u, idx = np.unique(np.round(lt, 3), return_index=True); lt, st = lt[idx], st[idx]
cost = float(C[wp[:, 0], wp[:, 1]].mean()); slope = float(np.polyfit(lt, st, 1)[0])
grid = np.arange(lt[0], lt[-1] + 1e-6, 0.5)
path = [[round(float(g), 2), round(float(np.interp(g, lt, st)), 2)] for g in grid]
print(f'粗對位: 長片 {lt[0]:.1f}–{lt[-1]:.1f}s ↔ 原版 {st[0]:.1f}–{st[-1]:.1f}s, 距離 {cost:.3f}, 速度比例 {slope:.4f}')

SR = 22050; HOP = 256; FR = SR / HOP; WIN = 4.0; STEP = 2.0; K = int(0.6 * FR); NW = int(WIN * FR)
def load(p, x0=None, x1=None):
    cmd = ['ffmpeg', '-v', 'error'] + (['-ss', f'{max(0, x0):.3f}', '-t', f'{x1 - max(0, x0):.3f}'] if x0 is not None else []) + ['-i', str(p), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, dtype=np.float32)
def flux(y):
    M = np.log1p(10 * librosa.feature.melspectrogram(y=y, sr=SR, n_fft=1024, hop_length=HOP, n_mels=40))
    return np.maximum(0, np.diff(M, axis=1)).astype(np.float32)
def ncc_lag(fq, fr):
    n = fq.shape[1]; q = fq - fq.mean(1, keepdims=True); qn = np.linalg.norm(q) + 1e-9
    cs = np.empty(2 * K + 1, np.float32)
    for k in range(2 * K + 1):
        r = fr[:, k:k + n]; r = r - r.mean(1, keepdims=True)
        cs[k] = float((q * r).sum() / (qn * (np.linalg.norm(r) + 1e-9)))
    i = int(np.argmax(cs))
    if 0 < i < len(cs) - 1:
        dd = cs[i - 1] - 2 * cs[i] + cs[i + 1]; frac = 0.5 * (cs[i - 1] - cs[i + 1]) / dd if dd != 0 else 0
    else: frac = 0
    rest = np.delete(cs, range(max(0, i - 5), min(len(cs), i + 6)))
    return (i - K + frac) / FR, float(cs[i]), float(rest.max()) if len(rest) else -1.0
def stretch(F, n2):
    n = F.shape[1]; x = np.linspace(0, n - 1, n2)
    i0 = np.floor(x).astype(int); i1 = np.minimum(i0 + 1, n - 1); w = (x - i0).astype(np.float32)
    return F[:, i0] * (1 - w) + F[:, i1] * w
p = np.array(path); q0 = max(0.0, p[0, 0] - 12)
y = load(aa.DEFAULT_AUDIO / 'long' / f'{v}.m4a', q0, p[-1, 0] + 12); Fq = flux(y); dur = len(y) / SR
FRf = flux(load(aa.DEFAULT_AUDIO / 'ref' / f"{d['ref']}.m4a"))
S = lambda t: float(np.interp(t, p[:, 0], p[:, 1])) if p[0, 0] <= t <= p[-1, 0] else (float(p[0, 1] - (p[0, 0] - t)) if t < p[0, 0] else float(p[-1, 1] + (t - p[-1, 0])))
best = None
for al in np.arange(slope - 0.035, slope + 0.0351, 0.005):
    n2 = int(round(NW * al)); pts = []; tc = q0 + WIN / 2
    while tc + WIN / 2 <= q0 + dur:
        ia = int(round((tc - WIN / 2 - q0) * FR)); ib = int(round((S(tc) - WIN * al / 2) * FR)) - K
        if ia >= 0 and ia + NW <= Fq.shape[1] and ib >= 0 and ib + n2 + 2 * K <= FRf.shape[1]:
            lg, pk, sec = ncc_lag(stretch(Fq[:, ia:ia + NW], n2), FRf[:, ib:ib + n2 + 2 * K])
            pts.append([round(float(tc), 2), round(float(lg), 4), round(float(pk), 3), round(float(sec), 3)])
        tc += STEP
    sc = sum(x[2] for x in pts)
    if best is None or sc > best[0]: best = (sc, float(al), pts)
_, al, pts = best
good = [x for x in pts if x[2] >= 0.15 and x[2] > x[3] * 1.2]
keep = [x[:3] for i, x in enumerate(good) if abs(x[1] - float(np.median([g[1] for g in good[max(0, i - 3):i + 4]]))) <= 0.06]
old = [k for k, c in d['clips'].items() if k.split('#')[0] == v]
for k in old: del d['clips'][k]
d['clips'][v] = {'path': path, 'cost': round(cost, 3), 'slope': round(slope, 4), 'live': True, 'type': 'live', 'long': True, 'dur': round(Lf.shape[1] / FPS, 1),
                 'win': [path[0][0], path[-1][0]], 'fine': keep, 'npts': len(pts), 'aslope': round(al, 4)}
(HERE / 'studio-map.json').write_text(json.dumps(m, ensure_ascii=False))
print(f'精確點 {len(keep)} / {len(pts)} (速度比例 {al:.4f}); 取代原本的 {old}')
