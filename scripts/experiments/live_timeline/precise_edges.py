"""接點那一側附近沒有精確點的: 專門在接點旁邊取一段比較長的 (最多 8 秒) 再跟原版對一次。
窗長一倍, 雜訊的相關會低很多, 原本過不了門檻的也許就看得出來。讀 map6.json, 輸出 studio-map.json (之後的排法都讀這份)"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
import librosa
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import shutil
if not (HERE / 'studio-map.json').exists(): shutil.copy(HERE / 'map6.json', HERE / 'studio-map.json')   # tl_plan 一 import 就要讀
import tmap, tl_plan as P
CACHE = Path.home() / 'nca-audio-cache'
SR = 22050; HOP = 256; FR = SR / HOP; MAXLAG = 0.6; K = int(MAXLAG * FR)
m = json.load(open(HERE / 'map6.json')); P.m = m
base = P.base_plan()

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

tried = added = 0
for sid, bx in base.items():
    if sid not in m: continue
    r = P.plan(sid, bx['segs'])
    if 'skip' in r: continue
    d = m[sid]; slope = tmap.song_slope(d['clips'])
    R = None; done = set()
    for e in r['segs']:
        key = e['key'].rstrip('~')
        c = d['clips'].get(key)
        if c is None or e.get('studio') or c.get('exact'): continue
        for tb, ok in ((e['start'], e['p0']), (e['end'], e['p1'])):
            if ok or (key, round(tb)) in done: continue
            done.add((key, round(tb))); tried += 1
            p = np.array(c['path'], float)
            lo, hi = (p[0, 0] - 12, p[-1, 0] + 12) if c.get('long') else (0.0, float(c['dur'] or p[-1, 0]))
            a0, a1 = max(lo, tb - 4.0), min(hi, tb + 4.0)
            if a1 - a0 < 8.0:                       # 靠近片段的頭尾: 往裡面補滿 8 秒
                if a0 <= lo + 1e-6: a1 = min(hi, a0 + 8.0)
                else: a0 = max(lo, a1 - 8.0)
            if a1 - a0 < 5.0: continue
            if R is None: R = flux(load(CACHE / 'ref' / f"{d['ref']}.m4a"))
            y = load(src(key.split('#')[0]), a0, a1)
            if len(y) < SR * 5: continue
            Fq = flux(y); tc = (a0 + a1) / 2
            a = c.get('aslope') or (slope if abs(slope - 1) > 0.004 else 1.0)
            n2 = int(round(Fq.shape[1] * a))
            S_nom = float(np.interp(tc, p[:, 0], p[:, 1])) if p[0, 0] <= tc <= p[-1, 0] else (float(p[0, 1] - (p[0, 0] - tc)) if tc < p[0, 0] else float(p[-1, 1] + (tc - p[-1, 0])))
            b = int(round((S_nom - (a1 - a0) * a / 2) * FR)) - K
            if b < 0 or b + n2 + 2 * K > R.shape[1]: continue
            lg, pk, sec = ncc_lag(stretch(Fq, n2) if n2 != Fq.shape[1] else Fq, R[:, b:b + n2 + 2 * K])
            if pk >= 0.12 and pk > sec * 1.25:
                c.setdefault('fine', []).append([round(float(tc), 2), round(float(lg), 4), round(float(pk), 3)])
                c['fine'].sort(key=lambda x: x[0]); c['edge'] = c.get('edge', 0) + 1; added += 1
    print(sid[8:], flush=True)
(HERE / 'studio-map.json').write_text(json.dumps(m, ensure_ascii=False))
print('接點旁邊沒有精確點的', tried, '處; 補上', added)
