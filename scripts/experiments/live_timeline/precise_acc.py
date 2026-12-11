"""還沒對到拍的接點那一側, 改用「去掉人聲、只剩伴奏」的聲音跟原版的伴奏對 (現場的人聲、歡呼最會干擾對拍)。
先在已經有精確點的地方試 (對照組), 看這個做法量到的位置跟原本一不一樣; 再處理沒有精確點的。更新 studio-map.json
結論 (2026-12-11): 做法是對的 (對照組 92 處, 跟原本差的中位數 5 ms), 但沒有比較靈敏 — 同一段聲音伴奏跟混音的相關差不多,
  29 處沒對到拍的只多對上 7 處。人聲不是干擾對拍的主因, 之後不用再試這條路"""
import json, subprocess, sys, random
from pathlib import Path
import numpy as np
import librosa
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import tmap, tl_plan as P
CACHE = Path.home() / 'nca-audio-cache'
SR = 16000; HOP = 160; FR = SR / HOP; K = int(0.6 * FR)
m = json.load(open(HERE / 'studio-map.json')); P.m = m
base = P.base_plan()
VOX = CACHE

def src(v):
    for d in (CACHE, CACHE / 'long', CACHE / 'ref'):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
def dec(p, a=None, b=None):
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
    rest = np.delete(cs, range(max(0, i - 6), min(len(cs), i + 7)))
    return (i - K + frac) / FR, float(cs[i]), float(rest.max()) if len(rest) else -1.0
def stretch(F, n2):
    n = F.shape[1]; x = np.linspace(0, n - 1, n2)
    i0 = np.floor(x).astype(int); i1 = np.minimum(i0 + 1, n - 1); w = (x - i0).astype(np.float32)
    return F[:, i0] * (1 - w) + F[:, i1] * w

def acc_ref(ref):
    f = next((VOX / 'vox-long' / f'{ref}_{s}.wav' for s in ('nishina-ref', 'nishina-short') if (VOX / 'vox-long' / f'{ref}_{s}.wav').exists()), None)
    mix = dec(CACHE / 'ref' / f'{ref}.m4a')
    if f is None: return None, mix
    voc = dec(f); n = min(len(mix), len(voc))
    return mix[:n] - voc[:n], mix
def acc_clip(key, c, sid, a0, a1):
    v = key.split('#')[0]; mix = dec(src(v), a0, a1)
    if c.get('long'):
        f = VOX / 'vox-long' / f'{v}_{sid}.wav'
        if not f.exists(): return None, mix
        t0 = float(np.load(VOX / 'vox-long' / f'{v}_{sid}.npz')['t0']); voc = dec(f, a0 - t0, a1 - t0) if a0 - t0 >= 0 else None
    else:
        f = VOX / 'vox' / f'{v}.wav'
        if not f.exists(): f = VOX / 'vox-long' / f'{v}_nishina-short.wav'
        voc = dec(f, a0, a1) if f.exists() else None
    if voc is None or len(voc) < SR * 4: return None, mix
    n = min(len(mix), len(voc))
    return mix[:n] - voc[:n], mix[:n]

def measure(c, a0, a1, y, Rf, slope):
    p = np.array(c['path'], float); tc = (a0 + a1) / 2
    a = c.get('aslope') or (slope if abs(slope - 1) > 0.004 else 1.0)
    Fq = flux(y); n2 = int(round(Fq.shape[1] * a))
    S_nom = float(np.interp(tc, p[:, 0], p[:, 1])) if p[0, 0] <= tc <= p[-1, 0] else (float(p[0, 1] - (p[0, 0] - tc)) if tc < p[0, 0] else float(p[-1, 1] + (tc - p[-1, 0])))
    b = int(round((S_nom - (a1 - a0) * a / 2) * FR)) - K
    if b < 0 or b + n2 + 2 * K > Rf.shape[1]: return None
    lg, pk, sec = ncc_lag(stretch(Fq, n2) if n2 != Fq.shape[1] else Fq, Rf[:, b:b + n2 + 2 * K])
    return tc, S_nom, lg, pk, sec

def window(c, tb):
    p = np.array(c['path'], float)
    lo, hi = (p[0, 0] - 12, p[-1, 0] + 12) if c.get('long') else (0.0, float(c['dur'] or p[-1, 0]))
    a0, a1 = max(lo, tb - 4.0), min(hi, tb + 4.0)
    if a1 - a0 < 8.0:
        if a0 <= lo + 1e-6: a1 = min(hi, a0 + 8.0)
        else: a0 = max(lo, a1 - 8.0)
    return (a0, a1) if a1 - a0 >= 5.0 else None

random.seed(3)
ctrl = []; tried = added = 0; cmp_ = []
for sid, bx in base.items():
    if sid not in m: continue
    d = m[sid]; slope = tmap.song_slope(d['clips'])
    racc, rmix = acc_ref(d['ref'])
    if racc is None: print(sid[8:], '原版沒有人聲軌, 跳過'); continue
    Rf_acc = flux(racc); Rf_mix = flux(rmix)
    sides = {}
    for mode in ('none', 'all'):
        r = P.plan(sid, bx['segs'], mode)
        if 'skip' in r: continue
        for e in r['segs']:
            key = e['key'].rstrip('~'); c = d['clips'].get(key)
            if c is None or e.get('studio') or c.get('exact'): continue
            for tb, ok in ((e['start'], e['p0']), (e['end'], e['p1'])): sides[(key, round(tb, 1))] = (c, tb, ok)
    todo = [(k, x) for k, x in sides.items() if not x[2]]
    okk = [(k, x) for k, x in sides.items() if x[2]]; random.shuffle(okk)
    for (key, _), (c, tb, ok) in todo + okk[:5]:
        w = window(c, tb)
        if not w: continue
        ya, ym = acc_clip(key, c, sid, *w)
        if ya is None: continue
        ra = measure(c, w[0], w[1], ya, Rf_acc, slope); rm = measure(c, w[0], w[1], ym, Rf_mix, slope)
        if ra is None: continue
        tc, S_nom, lg, pk, sec = ra
        good = pk >= 0.12 and pk > sec * 1.25
        if ok:
            ct, st, _ = tmap.build(c, slope)
            ctrl.append({'song': sid[8:], 'diff_ms': round((S_nom + lg - float(np.interp(tc, ct, st))) * 1000), 'pk': round(pk, 2), 'good': bool(good), 'pk_mix': round(rm[3], 2) if rm else None})
        else:
            tried += 1; cmp_.append((round(pk, 2), round(rm[3], 2) if rm else None, bool(good)))
            if good:
                c.setdefault('fine', []).append([round(float(tc), 2), round(float(lg), 4), round(float(pk), 3)]); c['fine'].sort(key=lambda x: x[0]); added += 1
    print(sid[8:], flush=True)
(HERE / 'studio-map.json').write_text(json.dumps(m, ensure_ascii=False))
g = [abs(x['diff_ms']) for x in ctrl if x['good']]
print('對照組 (本來就有精確點的地方):', len(ctrl), '處, 伴奏對法過門檻的', len(g), '| 跟原本的差: 中位數', np.median(g) if g else None, 'ms, <=20ms', sum(1 for x in g if x <= 20), ', >40ms', sum(1 for x in g if x > 40))
print('對照組 相關: 伴奏', np.median([x['pk'] for x in ctrl]), '混音 (同一段 8 秒)', np.median([x['pk_mix'] for x in ctrl if x['pk_mix'] is not None]))
print('沒有精確點的', tried, '處: 伴奏對法補上', added, '| 相關 (伴奏, 混音) 中位數', np.median([x[0] for x in cmp_]) if cmp_ else None, np.median([x[1] for x in cmp_ if x[1] is not None]) if cmp_ else None)
json.dump({'ctrl': ctrl, 'cmp': cmp_}, open(HERE / 'acc-test.json', 'w'), ensure_ascii=False)
