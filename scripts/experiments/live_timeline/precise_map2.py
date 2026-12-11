"""精確點太少的片段 (多半是現場的速度跟原版不一樣: 每一場的速度還不一樣) 再對一次:
每支片段試一排速度比例, 把片段的 onset 拉伸成原版的時間尺度再做互相關, 取整支加起來最合的那個比例。
輸出 map6.json (同 map5, 改善的片段多一個 aslope)"""
import json, subprocess
from pathlib import Path
import numpy as np
import librosa
HERE = Path(__file__).parent
CACHE = Path.home() / 'nca-audio-cache'
SR = 22050; HOP = 256; FR = SR / HOP
WIN = 4.0; STEP = 2.0; MAXLAG = 0.6
K = int(MAXLAG * FR); NW = int(WIN * FR)
m5 = json.load(open(HERE / 'map5.json'))

def src(v):
    for d in (CACHE, CACHE / 'long', CACHE / 'ref'):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
def load(p, a=None, b=None):
    cmd = ['ffmpeg', '-v', 'error'] + (['-ss', f'{max(0, a):.3f}', '-t', f'{b - max(0, a):.3f}'] if a is not None else []) + ['-i', str(p), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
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
        d = cs[i - 1] - 2 * cs[i] + cs[i + 1]; frac = 0.5 * (cs[i - 1] - cs[i + 1]) / d if d != 0 else 0
    else: frac = 0
    rest = np.delete(cs, range(max(0, i - 5), min(len(cs), i + 6)))
    return (i - K + frac) / FR, float(cs[i]), float(rest.max()) if len(rest) else -1.0
def stretch(F, n2):
    n = F.shape[1]; x = np.linspace(0, n - 1, n2)
    i0 = np.floor(x).astype(int); i1 = np.minimum(i0 + 1, n - 1); w = (x - i0).astype(np.float32)
    return F[:, i0] * (1 - w) + F[:, i1] * w

out = {}; tot = [0, 0, 0]
for sid, d in m5.items():
    R = load(CACHE / 'ref' / f"{d['ref']}.m4a"); FRf = flux(R)
    res = {}; redo = better = 0
    for key, c in d['clips'].items():
        res[key] = c
        npts = c.get('npts') or 0
        if c.get('exact') or npts < 3 or len(c.get('fine') or []) >= npts * 0.5: continue
        redo += 1
        v = key.split('#')[0]; p = np.array(c['path'], float)
        if c.get('long'):
            t0 = max(0.0, p[0, 0] - 12); y = load(src(v), t0, p[-1, 0] + 12)
        else:
            t0 = 0.0; y = load(src(v))
        Fq = flux(y); dur = len(y) / SR
        S = lambda t: float(np.interp(t, p[:, 0], p[:, 1])) if p[0, 0] <= t <= p[-1, 0] else (float(p[0, 1] - (p[0, 0] - t)) if t < p[0, 0] else float(p[-1, 1] + (t - p[-1, 0])))
        centre = min(max(c.get('slope', 1.0), 0.86), 1.08)
        best = None
        for a in np.arange(centre - 0.035, centre + 0.0351, 0.005):
            n2 = int(round(NW * a)); pts = []
            tc = t0 + WIN / 2
            while tc + WIN / 2 <= t0 + dur:
                ia = int(round((tc - WIN / 2 - t0) * FR)); b = int(round((S(tc) - WIN * a / 2) * FR)) - K
                if ia >= 0 and ia + NW <= Fq.shape[1] and b >= 0 and b + n2 + 2 * K <= FRf.shape[1]:
                    lg, pk, sec = ncc_lag(stretch(Fq[:, ia:ia + NW], n2), FRf[:, b:b + n2 + 2 * K])
                    pts.append([round(float(tc), 2), round(float(lg), 4), round(float(pk), 3), round(float(sec), 3)])
                tc += STEP
            sc = sum(x[2] for x in pts)
            if best is None or sc > best[0]: best = (sc, float(a), pts)
        _, a, pts = best
        good = [x for x in pts if x[2] >= 0.15 and x[2] > x[3] * 1.2]
        keep = []
        for i, x in enumerate(good):
            nb = [g[1] for g in good[max(0, i - 3):i + 4]]
            if abs(x[1] - float(np.median(nb))) <= 0.06: keep.append(x[:3])
        if len(keep) > len(c.get('fine') or []) + 1:
            res[key] = {**c, 'fine': keep, 'aslope': round(a, 4), 'fine_old': len(c.get('fine') or [])}; better += 1
    out[sid] = {**{k: d[k] for k in ('ref', 'dur', 'lineT')}, 'clips': res}
    tot[0] += redo; tot[1] += better
    n0 = sum(len(c.get('fine') or []) for c in d['clips'].values()); n1 = sum(len(c.get('fine') or []) for c in res.values())
    print(sid[8:].ljust(22), '重對', redo, '改善', better, '| 精確點', n0, '→', n1, '| 改善的片段速度比例', sorted({c['aslope'] for c in res.values() if c.get('aslope')})[:8], flush=True)
    (HERE / 'map6.json').write_text(json.dumps(out, ensure_ascii=False))
print('全部: 重對', tot[0], '改善', tot[1])
