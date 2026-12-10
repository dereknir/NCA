"""照 tl-plan.json 接成音檔 (只放本機): A = 現在站上的排法; T = 照原版時間軸補洞的排法
接點: 兩邊在接點附近都有聲音時, 用鼓點 (onset) 互相關把下一段微調到對拍; 每支影片的音量對齊"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
import librosa
HERE = Path(__file__).parent
CACHE = Path.home() / 'nca-audio-cache'
OUT = Path.home() / 'Downloads' / 'NCA-live-length'; OUT.mkdir(exist_ok=True)
SR = 44100
plans = json.load(open(HERE / 'tl-plan.json'))
m = json.load(open(HERE / 'studio-map5.json'))
now = json.load(open(HERE / 'segs-now.json')); dflt = json.load(open(HERE / 'segs-default.json'))
titles = {b['id']: b['title'] for b in dflt}
cur = {}
for a, b in zip(now, dflt): cur.setdefault(a['id'], []).append({'v': a['v'], 'from': b['from'], 'to': b['to'], 'start': a['start'], 'end': a['end']})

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
HOP = 256
def flux(x):
    """分頻的 onset (40 個 mel 頻帶各自的能量上升量): 大鼓、小鼓、鈸、和弦變化各在不同頻帶, 比單一條 onset 曲線不容易差一拍"""
    y = librosa.resample(x.mean(1), orig_sr=SR, target_sr=22050)
    M = np.log1p(10 * librosa.feature.melspectrogram(y=y, sr=22050, n_fft=1024, hop_length=HOP, n_mels=40))
    F = np.maximum(0, np.diff(M, axis=1))
    return (F - F.mean(1, keepdims=True)) / (F.std(1, keepdims=True) + 1e-6)
def lag(fa, fb, maxlag=0.5):
    """fb 的內容比 fa 早幾秒 (正 = B 要從更早的地方開始才對上)。回傳 (秒, 相關, 次高)"""
    n = min(fa.shape[1], fb.shape[1]); fa, fb = fa[:, :n], fb[:, :n]
    K = int(maxlag * 22050 / HOP); cs = []
    for k in range(-K, K + 1):
        cs.append(float((fa[:, k:] * fb[:, :n - k]).mean()) if k >= 0 else float((fa[:, :n + k] * fb[:, -k:]).mean()))
    cs = np.array(cs); lags = (np.arange(-K, K + 1)) * HOP / 22050
    w = cs * np.exp(-0.5 * (lags / 0.35) ** 2)          # 對位本來就大致準: 偏好小的修正, 避免跳到隔壁一拍
    i = int(np.argmax(w))
    if 0 < i < len(cs) - 1:
        d = cs[i - 1] - 2 * cs[i] + cs[i + 1]; frac = 0.5 * (cs[i - 1] - cs[i + 1]) / d if d != 0 else 0
    else: frac = 0
    rest = np.delete(w, range(max(0, i - 4), min(len(cs), i + 5)))
    return (i - K + frac) * HOP / 22050, float(cs[i]), float(rest.max()) if len(rest) else -1.0

def bounds(sid, e):
    """這一段的片段可以播的範圍"""
    key = e.get('key', e['v'])
    if key.endswith('~'): return e['start'], e['end']          # 另一次副歌借來的: 不往外延伸
    c = m[sid]['clips'].get(key) or m[sid]['clips'].get(e['v'])
    if c and c.get('long'):
        return c['path'][0][0] - 15, c['path'][-1][0] + 15
    return 0.0, fdur(e['v'])

def render_T(sid, segs, log):
    segs = [dict(e) for e in segs]
    # 1. 每個接點: 對拍 → 算出真正差多少 → 能延伸就延伸, 延伸不了的小洞留等長的空白 (拍子不亂), 重疊的交叉淡化
    for i in range(len(segs) - 1):
        A, B = segs[i], segs[i + 1]
        g = B['s0'] - A['s1']
        alo, ahi = bounds(sid, A); blo, bhi = bounds(sid, B)
        tA = A['end']; tBn = B['start'] - g                    # B 裡面跟 A 的結尾同一個音樂位置的地方 (照對位)
        B['ov'] = 0.03; B['pad'] = 0.015; B['pause'] = 0.0
        if g > 1.0:
            log.append(f"  接點 {i + 1}: 中間有 {g:.1f}s 沒有任何現場片段拍到, 直接接"); continue
        wl = max(0.0, min(4.0, tA - alo, tBn - blo)); wr = max(0.0, min(4.0, ahi - tA, bhi - tBn))
        note = ''
        tBa = tBn
        if wl + wr >= 1.5:
            xa = cut(A['v'], tA - wl, tA + wr); xb = cut(B['v'], tBn - wl, tBn + wr)
            if len(xa) > SR and len(xb) > SR:
                lg, pk, sec = lag(flux(xa), flux(xb))
                if pk > sec * 1.25 and (pk >= 0.3 or (pk >= 0.15 and abs(lg) <= 0.15)):     # 相關低又要大幅修正的不信
                    tBa = tBn - lg; note = f"對拍 {-lg * 1000:+.0f}ms (相關 {pk:.2f})"
                else:
                    note = f"對拍不明確 ({pk:.2f}/{sec:.2f})"
        else:
            note = '兩邊沒有共同的聲音可對拍'
        gp = B['start'] - tBa                                   # >0: 少了一小段音樂; <0: 同一小段放了兩次
        if gp > 0.03:
            ext = min(gp, max(0.0, B['start'] - blo)); B['start'] -= ext; gp -= ext
            if gp > 0.03:
                ext = min(gp, max(0.0, ahi - A['end'])); A['end'] += ext; gp -= ext
            if gp > 0.03:
                B['pause'] = gp if gp <= 0.6 else 0.0; B['ov'] = 0.0; B['pad'] = 0.0
                note += f"; 還差 {gp * 1000:.0f}ms 兩邊都沒有" + (', 留等長空白' if gp <= 0.6 else '')
        elif gp < -0.03:
            ov = -gp
            # 先裁純音樂的那一邊 (不能裁進原本有人聲的範圍), 兩邊都是人聲才交叉淡化
            tb = min(ov, max(0.0, B.get('os', 1e9) - B['start'])) if B['role'] == '歌' else min(ov, B['end'] - B['start'] - 1.0)
            tb = max(0.0, tb); B['start'] += tb; ov -= tb
            if ov > 0.03:
                ta = min(ov, max(0.0, A['end'] - A.get('oe', -1e9))) if A['role'] == '歌' else min(ov, A['end'] - A['start'] - 1.0)
                ta = max(0.0, ta); A['end'] -= ta; ov -= ta
            if ov > 0.03:
                if ov > 0.8: B['start'] += ov - 0.4; ov = 0.4
                B['ov'] = ov; B['pad'] = 0.0; note += f"; 兩邊人聲重疊 {ov * 1000:.0f}ms 交叉淡化"
        else:
            B['start'] = tBa
        log.append(f"  接點 {i + 1}: {note}")
    # 2. 每支影片的音量
    vids = {}
    for e in segs: vids.setdefault(e['v'], []).append(e)
    lv = {}
    for v, es in vids.items():
        song = [e for e in es if e['role'] == '歌'] or es
        lv[v] = loud(np.concatenate([cut(v, e['start'], e['end']) for e in song]))
    target = float(np.median([lv[e['v']] for e in segs if e['role'] == '歌']))
    # 3. 接起來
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
            if i and not e.get('pause'): y[-f:] *= np.linspace(1, 0, f)[:, None]; x[:f] *= np.linspace(0, 1, f)[:, None]
            y = np.concatenate([y, x])
        marks.append({'t': round(float(t0), 2), 'role': e['role'], 'v': e['v'], 'long': e.get('long', False), 'from': e.get('from'), 'to': e.get('to'), 'len': round(e['end'] - e['start'], 1), 'gain': round(gain, 1), 'at': round(e['start'], 1)})
    f = int(SR * 0.02); y[:f] *= np.linspace(0, 1, f)[:, None]
    f = min(len(y), int(SR * 1.5)); y[-f:] *= np.linspace(1, 0, f)[:, None]
    return y, marks

def render_A(segs):
    y = []; marks = []; t = 0
    for g in segs:
        x = cut(g['v'], g['start'], g['end']); f = int(SR * 0.02)
        if len(x) > 2 * f: x[:f] *= np.linspace(0, 1, f)[:, None]; x[-f:] *= np.linspace(1, 0, f)[:, None]
        marks.append({'t': round(t, 2), 'role': '歌', 'v': g['v'], 'from': g['from'], 'to': g['to'], 'len': round(len(x) / SR, 1)}); y.append(x); t += len(x) / SR
    return np.concatenate(y), marks

def save(y, f):
    pk = np.abs(y).max()
    if pk > 0.98: y = y * (0.98 / pk)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'aac', '-b:a', '160k', str(f)], input=y.astype(np.float32).tobytes(), check=True)

only = sys.argv[1:]
meta = json.loads((HERE / 'tl-meta.json').read_text()) if (HERE / 'tl-meta.json').exists() else {}
for sid, p in plans.items():
    if 'skip' in p or (only and sid[8:] not in only): continue
    log = []
    yT, mT = render_T(sid, p['segs'], log); yA, mA = render_A(cur[sid])
    save(yT, OUT / f'{sid}-T.m4a'); save(yA, OUT / f'{sid}-A.m4a')
    meta[sid] = {'title': titles[sid], 'dur': p['dur'], 'A': mA, 'T': mT, 'lenA': round(len(yA) / SR, 1), 'lenT': round(len(yT) / SR, 1), 'holes': p['holes'], 'log': log}
    print(titles[sid], f"原版 {p['dur']:.0f}s | 現在 {len(yA) / SR:.0f}s | 新 {len(yT) / SR:.0f}s", flush=True)
    for l in log: print(l, flush=True)
    (HERE / 'tl-meta.json').write_text(json.dumps(meta, ensure_ascii=False))
