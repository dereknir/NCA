"""把 tl-plan.json 的每個接點定案 (對拍、延伸、裁切、留空白) → tl-final.json; 順便接成音檔放本機聽 (--no-audio 不接)

接點: 兩邊附近都有精確對位的, 照原版時間軸接 (兩兩對拍只拿來核對; 兩兩對拍很明確卻差超過 30 ms 才改用它);
      有一邊沒有精確點的, 用兩兩對拍微調。
      對完還差一點: 能延伸就延伸; 兩邊都沒有聲音的小洞 (0.6 秒內) 留等長的空白, 拍子才不會亂。
      重疊: 先裁純音樂的那一邊; 兩邊都是人聲 (兩場唱的時間不一樣) 就用人聲軌找「切掉最少人聲」的那一點切, 不讓兩個人聲疊在一起。
      人工定的接點 (data/full_live_overrides.json 的 joins) 照寫好的秒數, 不對拍也不裁: 尾音被影片切斷、要在同一個長音上換手的地方,
      上面的規則只會切在沒有人聲的地方, 處理不了。
音量: 每支影片用「整支 / 長片裡這首歌的整段」的響度去對齊。

    python tl_render.py [--no-audio] [歌…]     音檔放 ~/Downloads/NCA-live-length-v5/
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
import librosa
HERE = Path(__file__).parent
CACHE = Path.home() / 'nca-audio-cache'
import envs
OUT = Path.home() / 'Downloads' / 'NCA-live-length-v5'
SR = 44100; HOP = 256
plans = json.load(open(HERE / 'tl-plan.json'))
m = json.load(open(HERE / 'studio-map.json'))
OVERRIDES = HERE.parents[2] / 'data' / 'full_live_overrides.json'
JOINS = json.load(open(OVERRIDES, encoding='utf-8')).get('joins', {}) if OVERRIDES.exists() else {}

def src(v):
    for d in (CACHE, CACHE / 'long', CACHE / 'ref'):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
    raise FileNotFoundError(v)
_dur = {}
def fdur(v):
    if v not in _dur:
        _dur[v] = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(src(v))], capture_output=True, text=True).stdout.strip())
    return _dur[v]
def cut(v, a, b):
    a = max(0, a); b = min(b, fdur(v))
    if b - a <= 0.01: return np.zeros((0, 2), np.float32)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{a:.3f}', '-t', f'{b - a:.3f}', '-i', str(src(v)), '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()
def loud(x):
    w = int(SR * 0.4); r = np.array([np.sqrt((x[i:i + w] ** 2).mean()) for i in range(0, max(1, len(x) - w), w)])
    r = np.sort(r)[int(len(r) * 0.3):] if len(r) > 3 else r
    return 20 * np.log10(np.sqrt((r ** 2).mean()) + 1e-9)
def flux(x):
    y = librosa.resample(x.mean(1), orig_sr=SR, target_sr=22050)
    M = np.log1p(10 * librosa.feature.melspectrogram(y=y, sr=22050, n_fft=1024, hop_length=HOP, n_mels=40))
    F = np.maximum(0, np.diff(M, axis=1))
    return (F - F.mean(1, keepdims=True)) / (F.std(1, keepdims=True) + 1e-6)
def lag(fa, fb, maxlag=0.5):
    n = min(fa.shape[1], fb.shape[1]); fa, fb = fa[:, :n], fb[:, :n]
    K = int(maxlag * 22050 / HOP); cs = []
    for k in range(-K, K + 1):
        cs.append(float((fa[:, k:] * fb[:, :n - k]).mean()) if k >= 0 else float((fa[:, :n + k] * fb[:, -k:]).mean()))
    cs = np.array(cs); lags = (np.arange(-K, K + 1)) * HOP / 22050
    w = cs * np.exp(-0.5 * (lags / 0.35) ** 2)
    i = int(np.argmax(w))
    if 0 < i < len(cs) - 1:
        d = cs[i - 1] - 2 * cs[i] + cs[i + 1]; frac = 0.5 * (cs[i - 1] - cs[i + 1]) / d if d != 0 else 0
    else: frac = 0
    rest = np.delete(w, range(max(0, i - 4), min(len(cs), i + 5)))
    return (i - K + frac) * HOP / 22050, float(cs[i]), float(rest.max()) if len(rest) else -1.0

def clipinfo(sid, e):
    key = e.get('key', e['v'])
    return m[sid]['clips'].get(key.rstrip('~')) or m[sid]['clips'].get(e['v'])
def bounds(sid, e):
    key = e.get('key', e['v'])
    if key.endswith('~'): return e['start'], e['end']
    if e.get('studio'): return 0.0, fdur(e['v'])
    c = clipinfo(sid, e)
    if c and c.get('long'): return c['path'][0][0] - 15, c['path'][-1][0] + 15
    return 0.0, fdur(e['v'])
_lv = {}
def base_loud(sid, e):
    c = clipinfo(sid, e)
    if not e.get('studio') and c and c.get('long'): a, b = c['path'][0][0], c['path'][-1][0]
    else: a, b = 0.0, fdur(e['v'])
    k = (e['v'], round(a), round(b))
    if k not in _lv: _lv[k] = loud(cut(e['v'], a, b))
    return _lv[k]

checks = []          # 兩邊都有精確點的接點: 兩兩對拍量到的殘差 (核對用)
def env_of(sid, e):
    if e.get('studio'): return None
    c = clipinfo(sid, e)
    return envs.get(e['v'], sid, bool(c and c.get('long')))

def finalize(sid, segs, log):
    """每個接點定案 → 每段多了 ov (跟上一段重疊幾秒) / pad (為了重疊, 頭尾各多播幾秒) / pause (先空幾秒)"""
    segs = [dict(e) for e in segs]
    for i in range(len(segs) - 1):
        A, B = segs[i], segs[i + 1]
        g = B['s0'] - A['s1']
        alo, ahi = bounds(sid, A); blo, bhi = bounds(sid, B)
        tA = A['end']; tBn = B['start'] - g
        B['ov'] = 0.03; B['pad'] = 0.015; B['pause'] = 0.0
        j = next((j for j in JOINS.get(sid, []) if j['a'] == A['v'] and j['b'] == B['v'] and j.get('line') == B.get('from')), None)
        if j:
            # end / start 是重疊的中點 (兩段在那裡是同一個音樂位置); 重疊多久就頭尾各多播一半
            A['end'] = float(j['end']); B['start'] = float(j['start']); B['ov'] = float(j.get('x', 0.03)); B['pad'] = B['ov'] / 2
            log.append(f"  接點 {i + 1}: 人工定的 ({A['v']} {A['end']:.2f} → {B['v']} {B['start']:.2f}, 重疊 {B['ov']:.2f}s)"); continue
        if g > 1.0:
            log.append(f"  接點 {i + 1}: 中間有 {g:.1f}s 沒有來源, 直接接"); continue
        ruler = bool(A.get('p1') and B.get('p0'))
        wl = max(0.0, min(4.0, tA - alo, tBn - blo)); wr = max(0.0, min(4.0, ahi - tA, bhi - tBn))
        note = '照原版時間軸' if ruler else ''
        tBa = tBn
        if wl + wr >= 1.5:
            xa = cut(A['v'], tA - wl, tA + wr); xb = cut(B['v'], tBn - wl, tBn + wr)
            if len(xa) > SR and len(xb) > SR:
                lg, pk, sec = lag(flux(xa), flux(xb))
                sure = pk > sec * 1.25 and (pk >= 0.3 or (pk >= 0.15 and abs(lg) <= 0.15))
                if ruler:
                    if pk >= 0.3 and pk > sec * 1.25: checks.append({'song': sid, 'i': i + 1, 'ms': round(lg * 1000), 'corr': round(pk, 2)})
                    note += f" (兩兩對拍核對: {-lg * 1000:+.0f}ms, 相關 {pk:.2f})"
                    if pk >= 0.5 and pk > sec * 1.25 and abs(lg) > 0.03: tBa = tBn - lg; note += ' → 改用兩兩對拍'
                elif sure:
                    tBa = tBn - lg; note = f"兩兩對拍 {-lg * 1000:+.0f}ms (相關 {pk:.2f})"
                else:
                    note = f"沒有精確點, 兩兩對拍也不明確 ({pk:.2f}/{sec:.2f})"
        elif not ruler:
            note = '沒有精確點, 兩邊也沒有共同的聲音可對拍'
        gp = B['start'] - tBa
        if gp > 0.03:
            ext = min(gp, max(0.0, B['start'] - blo)); B['start'] -= ext; gp -= ext
            if gp > 0.03:
                ext = min(gp, max(0.0, ahi - A['end'])); A['end'] += ext; gp -= ext
            if gp > 0.03:
                B['pause'] = gp if gp <= 0.6 else 0.0; B['ov'] = 0.0; B['pad'] = 0.0
                note += f"; 還差 {gp * 1000:.0f}ms 兩邊都沒有" + (', 留等長空白' if gp <= 0.6 else '')
        elif gp < -0.03:
            ov = -gp
            tb = min(ov, max(0.0, B.get('os', 1e9) - B['start'])) if B['role'] == '歌' else min(ov, B['end'] - B['start'] - 1.0)
            tb = max(0.0, tb); B['start'] += tb; ov -= tb
            if ov > 0.03:
                ta = min(ov, max(0.0, A['end'] - A.get('oe', -1e9))) if A['role'] == '歌' else min(ov, A['end'] - A['start'] - 1.0)
                ta = max(0.0, ta); A['end'] -= ta; ov -= ta
            if ov > 0.03:
                # 兩邊都是有歌詞的範圍還重疊 (兩場唱的時間不一樣): 找切掉最少人聲的那一點, 不疊兩個人聲
                ea, eb = env_of(sid, A), env_of(sid, B); best = None
                for u in np.arange(0, ov + 1e-9, 0.01):
                    ca = ea.a(A['end'] - ov + u, A['end']) if ea is not None else 0.0
                    cb = eb.a(B['start'], B['start'] + u) if eb is not None else 0.0
                    c = ca + 1.5 * cb + 0.05 * abs(u - ov / 2) / max(ov, 1e-6)      # 寧可收掉 A 的尾音, 也不要吃掉 B 第一個字的頭
                    if best is None or c < best[0]: best = (c, float(u), ca, cb)
                _, u, ca, cb = best
                A['end'] -= ov - u; B['start'] += u; B['ov'] = 0.06; B['pad'] = 0.03
                note += f"; 兩邊人聲重疊 {ov * 1000:.0f}ms → A 尾裁 {(ov - u) * 1000:.0f} / B 頭裁 {u * 1000:.0f}ms (裁掉的人聲 {ca:.1f}/{cb:.1f})"
        else:
            B['start'] = tBa
        log.append(f"  接點 {i + 1}: {note}")
    return segs

def render(sid, segs):
    lv = {e['v']: base_loud(sid, e) for e in segs}
    target = float(np.median([lv[e['v']] for e in segs if e['role'] == '歌']))
    y = np.zeros((0, 2), np.float32); marks = []
    for i, e in enumerate(segs):
        pad = e.get('pad', 0.0) if i else 0.0
        npad = segs[i + 1].get('pad', 0.0) if i < len(segs) - 1 else 0.0
        x = cut(e['v'], e['start'] - pad, e['end'] + npad)
        gain = float(np.clip(target - lv[e['v']], -9, 6)); x = x * (10 ** (gain / 20))
        n = int(e.get('ov', 0.0) * SR) if i else 0
        f = int(SR * 0.02)
        if i and e.get('pause', 0) > 0:
            y[-f:] *= np.linspace(1, 0, f)[:, None]; x[:f] *= np.linspace(0, 1, f)[:, None]
            y = np.concatenate([y, np.zeros((int(e['pause'] * SR), 2), np.float32)])
        t0 = (len(y) - n / 2) / SR if i else 0
        if i and n > 0 and len(y) > n and len(x) > n:
            w = np.linspace(0, 1, n)[:, None]
            y[-n:] = y[-n:] * np.cos(w * np.pi / 2) + x[:n] * np.sin(w * np.pi / 2); y = np.concatenate([y, x[n:]])
        else:
            if i and not e.get('pause') and len(y) > f and len(x) > f: y[-f:] *= np.linspace(1, 0, f)[:, None]; x[:f] *= np.linspace(0, 1, f)[:, None]
            y = np.concatenate([y, x])
        marks.append({'t': round(float(t0), 2), 'role': e['role'], 'v': e['v'], 'long': e.get('long', False), 'studio': e.get('studio', False), 'from': e.get('from'), 'to': e.get('to'),
                      'len': round(e['end'] - e['start'], 1), 'gain': round(gain, 1), 'start': round(e['start'], 3), 'end': round(e['end'], 3), 'pause': round(e.get('pause', 0.0), 3), 'ov': round(e.get('ov', 0.0), 3)})
    f = int(SR * 0.02); y[:f] *= np.linspace(0, 1, f)[:, None]
    f = min(len(y), int(SR * 1.5)); y[-f:] *= np.linspace(1, 0, f)[:, None]
    return y, marks

def save(y, f):
    pk = np.abs(y).max()
    if pk > 0.98: y = y * (0.98 / pk)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'aac', '-b:a', '160k', str(f)], input=y.astype(np.float32).tobytes(), check=True)

audio = '--no-audio' not in sys.argv
only = [a for a in sys.argv[1:] if not a.startswith('--')]
if audio: OUT.mkdir(exist_ok=True)
final = json.loads((HERE / 'tl-final.json').read_text()) if (HERE / 'tl-final.json').exists() and only else {}
meta = json.loads((HERE / 'tl-meta.json').read_text()) if (HERE / 'tl-meta.json').exists() and only else {}
for sid, p in plans.items():
    if 'skip' in p or (only and sid[8:] not in only): continue
    log = []
    segs = finalize(sid, p['segs'], log)
    final[sid] = {'title': p['title'], 'dur': p['dur'], 'before': p['before'], 'base': p['base'], 'holes': p['holes'], 'log': log,
                  'segs': [{k: (round(v, 3) if isinstance(v, float) else v) for k, v in e.items() if k in ('v', 'start', 'end', 'role', 'from', 'to', 'b', 'ov', 'pad', 'pause', 'studio', 'long', 'sing', 's0', 's1')} for e in segs]}
    n = sum(e['end'] - e['start'] + e.get('pause', 0) for e in segs)
    print(p['title'], f"原版 {p['dur']:.0f}s → {n:.0f}s", flush=True)
    for l in log: print(l, flush=True)
    if audio:
        y, marks = render(sid, segs)
        save(y, OUT / f'{sid}-T.m4a')
        meta[sid] = {'title': p['title'], 'dur': p['dur'], 'before': p['before'], 'holes': p['holes'], 'v': {'none': {'marks': marks, 'len': round(len(y) / SR, 1), 'log': log}}}
        (HERE / 'tl-meta.json').write_text(json.dumps(meta, ensure_ascii=False))
    (HERE / 'tl-final.json').write_text(json.dumps(final, ensure_ascii=False, indent=1))
if checks:
    v = np.array([abs(c['ms']) for c in checks])
    print(f"核對: 兩邊都有精確點、兩兩對拍也明確的接點 {len(v)} 個; 兩種量法的差 中位數 {np.median(v):.0f}ms, <=20ms {int((v <= 20).sum())}, <=40ms {int((v <= 40).sum())}, 最大 {v.max()}ms")
