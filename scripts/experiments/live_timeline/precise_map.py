"""每支片段對原版的精確對位 (拍子等級): 在 chroma 粗對位的基礎上, 每 2 秒取 4 秒的一段,
用分頻 onset 跟原版做正規化互相關, 找 ±0.6 秒內最合的位置; 相關夠高、峰夠明確才採用, 離群的丟掉。
輸出 studio-map5.json: 每支片段多一個 fine = [[片段秒, 修正秒, 相關], …] (精確原版秒 = 粗對位 + 修正)"""
import sys, json, subprocess, os
from pathlib import Path
import numpy as np
import librosa
HERE = Path(__file__).parent
CACHE = Path.home() / 'nca-audio-cache'
SR = 22050; HOP = 256; FR = SR / HOP
WIN = 4.0; STEP = 2.0; MAXLAG = 0.6
m4 = json.load(open(HERE / 'studio-map4.json'))
OUT = HERE / 'studio-map5.json'
out = json.loads(OUT.read_text()) if OUT.exists() else {}

def src(v):
    for d in (CACHE, CACHE / 'long', CACHE / 'ref'):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
def load(p, a=None, b=None):
    cmd = ['ffmpeg', '-v', 'error'] + (['-ss', f'{max(0, a):.3f}', '-t', f'{b - max(0, a):.3f}'] if a is not None else []) + ['-i', str(p), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, dtype=np.float32)
def flux(y):
    M = np.log1p(10 * librosa.feature.melspectrogram(y=y, sr=SR, n_fft=1024, hop_length=HOP, n_mels=40))
    return np.maximum(0, np.diff(M, axis=1)).astype(np.float32)

def ncc_lag(fq, fr, K):
    """fq (40 x n) 在 fr (40 x (n + 2K)) 裡每個位置的正規化相關"""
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

K = int(MAXLAG * FR); NW = int(WIN * FR)
for sid, d in m4.items():
    if sid in out: continue
    R = load(CACHE / 'ref' / f"{d['ref']}.m4a"); FRf = flux(R)
    res = {}; n_ok = n_all = 0; amb = 0
    for key, c in d['clips'].items():
        v = key.split('#')[0]; p = np.array(c['path'], dtype=float)
        if c.get('long'):
            t0 = max(0.0, p[0, 0] - 12); y = load(src(v), t0, p[-1, 0] + 12)
        else:
            t0 = 0.0; y = load(src(v))
        if len(y) < SR * 5: continue
        Fq = flux(y); dur = len(y) / SR
        S = lambda t: float(np.interp(t, p[:, 0], p[:, 1])) if p[0, 0] <= t <= p[-1, 0] else (float(p[0, 1] - (p[0, 0] - t)) if t < p[0, 0] else float(p[-1, 1] + (t - p[-1, 0])))
        pts = []
        tc = t0 + WIN / 2
        while tc + WIN / 2 <= t0 + dur:
            a = int(round((tc - WIN / 2 - t0) * FR)); sc = S(tc)
            b = int(round((sc - WIN / 2) * FR)) - K
            n_all += 1
            if a >= 0 and a + NW <= Fq.shape[1] and b >= 0 and b + NW + 2 * K <= FRf.shape[1]:
                lg, pk, sec = ncc_lag(Fq[:, a:a + NW], FRf[:, b:b + NW + 2 * K], K)
                pts.append([round(float(tc), 2), round(float(lg), 4), round(float(pk), 3), round(float(sec), 3)])
            tc += STEP
        good = [x for x in pts if x[2] >= 0.15 and x[2] > x[3] * 1.2]
        # 離群: 跟前後幾個採用點的中位數差超過 60 ms 的丟掉
        keep = []
        for i, x in enumerate(good):
            nb = [g[1] for g in good[max(0, i - 3):i + 4]]
            if abs(x[1] - float(np.median(nb))) <= 0.06: keep.append(x[:3])
        if good and len(keep) < len(good) * 0.6: amb += 1
        n_ok += len(keep)
        res[key] = {**c, 'fine': keep, 'npts': len(pts)}
    out[sid] = {**{k: d[k] for k in ('ref', 'dur', 'lineT')}, 'clips': res}
    OUT.write_text(json.dumps(out, ensure_ascii=False))
    live = [c for c in res.values() if c['live']]
    cov = [len(c['fine']) / max(1, c['npts']) for c in live]
    med = [float(np.median([abs(x[1]) for x in c['fine']])) for c in live if c['fine']]
    print(sid[8:].ljust(22), 'clips', len(res), '現場片段有精確點的比例 中位數', round(float(np.median(cov)), 2), '完全沒有的', sum(1 for x in cov if x == 0),
          '| 粗對位的誤差中位數', round(float(np.median(med)) * 1000) if med else None, 'ms | 前後不一致的片段', amb, flush=True)
