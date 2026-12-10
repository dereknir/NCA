"""原版當尺準不準: 在一支連續的現場片段中間隨便挑一點當成「假接點」, 前後各 4 秒分別跟原版對拍,
兩邊量到的原版位置差應該是 0 (同一支片段沒有斷) → 差多少就是這把尺的誤差"""
import sys, json, subprocess, os, random
from pathlib import Path
import numpy as np
import librosa
HERE = Path(__file__).parent
CACHE = Path.home() / 'nca-audio-cache'
SR = 22050; HOP = 256
m4 = json.load(open(HERE / 'studio-map5.json'))

def src(v):
    for d in (CACHE, CACHE / 'long', CACHE / 'ref'):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
def load(p, a=None, b=None):
    cmd = ['ffmpeg', '-v', 'error'] + (['-ss', f'{max(0, a):.3f}', '-t', f'{b - max(0, a):.3f}'] if a is not None else []) + ['-i', str(p), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, dtype=np.float32)
def flux(y):
    M = np.log1p(10 * librosa.feature.melspectrogram(y=y, sr=SR, n_fft=1024, hop_length=HOP, n_mels=40))
    F = np.maximum(0, np.diff(M, axis=1))
    return (F - F.mean(1, keepdims=True)) / (F.std(1, keepdims=True) + 1e-6)
def lag_ref(fq, fr, K):
    """fq (n 格) 在 fr (n + 2K 格) 裡最合的位置 → (偏移格數 - K 的小數, 相關, 次高)"""
    n = fq.shape[1]; cs = np.array([float((fq * fr[:, k:k + n]).mean()) for k in range(2 * K + 1)])
    i = int(np.argmax(cs))
    if 0 < i < len(cs) - 1:
        d = cs[i - 1] - 2 * cs[i] + cs[i + 1]; frac = 0.5 * (cs[i - 1] - cs[i + 1]) / d if d != 0 else 0
    else: frac = 0
    rest = np.delete(cs, range(max(0, i - 4), min(len(cs), i + 5)))
    return (i - K + frac) * HOP / SR, float(cs[i]), float(rest.max()) if len(rest) else -1

def side(yq, R, s_nom, maxlag=0.6):
    """yq: 一段現場聲音; s_nom: 它開頭對到的原版秒數 (大概) → 量到的修正 (秒), 相關"""
    K = int(maxlag * SR / HOP); n = len(yq)
    a = int((s_nom - maxlag) * SR)
    if a < 0 or a + n + int(2 * maxlag * SR) > len(R): return None
    fq = flux(yq); fr = flux(R[a:a + n + int(2 * maxlag * SR) + HOP * 2])
    if fr.shape[1] < fq.shape[1] + 2 * K: return None
    return lag_ref(fq, fr, K)

if __name__ == '__main__':
    random.seed(7); rows = []
    for sid, d in m4.items():
        R = load(CACHE / 'ref' / f"{d['ref']}.m4a")
        cl = [(v, c) for v, c in d['clips'].items() if c['live'] and not c.get('long') and c['cost'] < 0.15 and c['dur'] >= 16 and abs(c['slope'] - 1) < 0.015]
        random.shuffle(cl)
        for v, c in cl[:6]:
            p = np.array(c['path']); y = load(src(v))
            for _ in range(2):
                j = random.uniform(5, min(len(y) / SR, p[-1, 0]) - 5)
                sj = float(np.interp(j, p[:, 0], p[:, 1]))
                A = side(y[int((j - 4) * SR):int(j * SR)], R, sj - 4); B = side(y[int(j * SR):int((j + 4) * SR)], R, sj)
                if A is None or B is None: continue
                rows.append({'song': sid[8:], 'v': v, 'g': round((B[0] - A[0]) * 1000), 'ca': round(A[1], 2), 'cb': round(B[1], 2), 'la': round(A[0] * 1000), 'lb': round(B[0] * 1000)})
        r = [x for x in rows if x['song'] == sid[8:]]
        print(sid[8:].ljust(22), 'n', len(r), '誤差 ms', [x['g'] for x in r], '相關', [min(x['ca'], x['cb']) for x in r], flush=True)
    g = np.array([abs(x['g']) for x in rows]); c = np.array([min(x['ca'], x['cb']) for x in rows])
    print('全部', len(g), '中位數', np.median(g), '<=20ms', (g <= 20).mean().round(2), '<=40ms', (g <= 40).mean().round(2))
    for th in (0.1, 0.15, 0.2, 0.3):
        k = c >= th
        if k.sum(): print(f'  相關>={th}: n {k.sum()} 中位數 {np.median(g[k]):.0f} <=20ms {(g[k] <= 20).mean():.2f} <=40ms {(g[k] <= 40).mean():.2f} 最大 {g[k].max()}')
    json.dump(rows, open(HERE / 'ruler-test.json', 'w'))
