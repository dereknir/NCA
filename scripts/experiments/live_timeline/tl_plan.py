"""照原版時間軸補洞、挑切點 → tl-plan.json

「哪一句用哪支影片」照網站的 basePlan (node scripts/full_live_plan.mjs), 這裡只決定:
  每個接點切在哪 (兩邊各自往外延伸到同一個音樂位置)、缺的前奏 / 間奏 / 尾奏找誰補。
補的順序: 相鄰兩段自己延伸 → 別的現場片段 (長片優先) → 錄音室版 (FILL 可以關掉某首的某一類)。
原版頭尾沒有聲音的部分不算 (ref-sound.json): 不補靜音, 「原版長度」也只算有聲音的範圍。
切點 (best_tau): 用人聲軌的音量避開人聲 — 不切在正在唱的地方、換過去的那邊在切點到它起音之間不能還有上一句的尾巴、
  補段的頭尾要落在它沒在唱的地方 (不然同一個字會聽到兩次); 其次挑音量的低點; 都一樣就靠近下一句起音前 0.35 秒。

    python tl_plan.py            → tl-plan.json (每首: 原版長度、現在、補完後、段落、補不到的洞)
"""
import json, subprocess
from pathlib import Path
import numpy as np
import tmap, envs
import librosa
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
m = json.load(open(HERE / 'studio-map.json'))
snd = json.load(open(HERE / 'ref-sound.json'))
GOOD = 0.17          # 粗對位的 DTW 平均距離低於這個才信
MINF = 2.5           # 補進來的片段至少這麼長 (太短聽起來像跳針)
TOL = 0.08           # 接點差在這個以內不動 (細的交給 tl_finalize)
# 沒有現場來源時要不要用錄音室版補: 預設前奏 / 間奏 / 尾奏都補
FILL = {'nishina-its-a-piece-of-cake': 'inter'}      # 現場比原版慢一成, 前奏 / 尾奏接錄音室版速度對不上; 間奏有 MUSICK 那場可以補

def base_plan():
    out = json.loads(subprocess.run(['node', str(ROOT / 'scripts' / 'full_live_plan.mjs')], capture_output=True, check=True, text=True).stdout)
    return {x['id']: x for x in out}

class Clip:
    def __init__(self, key, c, slope=1.0):
        self.key = key; self.v = key.split('#')[0]; self.c = c
        p = np.array(c['path'], float)
        self.ct, self.st, self.ft = tmap.build(c, slope)
        self.long = bool(c.get('long')); self.studio = bool(c.get('studio'))
        # 長片: 這首歌前後各多留 2 秒可以播 (歌的頭尾在長片裡的位置, 精確對位跟粗對位會差一點)
        self.lo = float(p[0, 0]) - (0 if self.studio else 2.0) if self.long else 0.0
        self.hi = float(p[-1, 0]) + (0 if self.studio else 2.0) if self.long else float(max(c['dur'], p[-1, 0]))
    def S(self, t):       # 片段秒 → 原版秒
        if t < self.ct[0]: return float(self.st[0] - (self.ct[0] - t))
        if t > self.ct[-1]: return float(self.st[-1] + (t - self.ct[-1]))
        return float(np.interp(t, self.ct, self.st))
    def T(self, s):       # 原版秒 → 片段秒
        if s < self.st[0]: return float(self.ct[0] - (self.st[0] - s))
        if s > self.st[-1]: return float(self.ct[-1] + (s - self.st[-1]))
        return float(np.interp(s, self.st, self.ct))
    def precise(self, t):       # 這個時間附近有沒有精確點
        return self.studio or bool(self.c.get('exact')) or bool(len(self.ft) and float(np.min(np.abs(self.ft - t))) <= 4.1)
    def env(self, sid):
        return None if self.studio else envs.get(self.v, sid, self.long)
    @property
    def s_lo(self): return self.S(self.lo)
    @property
    def s_hi(self): return self.S(self.hi)

CACHE = Path.home() / 'nca-audio-cache'
_rf = {}
def ref_flux(ref):
    if ref not in _rf:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(CACHE / 'ref' / f'{ref}.m4a'), '-ac', '1', '-ar', '22050', '-f', 'f32le', '-'], capture_output=True).stdout
        M = np.log1p(10 * librosa.feature.melspectrogram(y=np.frombuffer(raw, dtype=np.float32), sr=22050, n_fft=1024, hop_length=256, n_mels=40))
        _rf[ref] = np.maximum(0, np.diff(M, axis=1)).astype(np.float32)
    return _rf[ref]
def repeat_shift(ref, s0, s1, delta):
    """歌詞重複的兩段 (例如第一次副歌跟最後一次副歌) 在原版裡到底差幾秒: 句子時間只準到 0.3 秒, 用原版自己跟自己對拍找到精確的差"""
    F = ref_flux(ref); FR = 22050 / 256; K = int(0.6 * FR)
    a = int(s0 * FR); n = int((s1 - s0) * FR); b = int((s0 + delta) * FR) - K
    if a < 0 or n < FR * 4 or b < 0 or b + n + 2 * K > F.shape[1]: return delta
    q = F[:, a:a + n]; q = q - q.mean(1, keepdims=True); qn = np.linalg.norm(q) + 1e-9; cs = []
    for k in range(2 * K + 1):
        r = F[:, b + k:b + k + n]; r = r - r.mean(1, keepdims=True); cs.append(float((q * r).sum() / (qn * (np.linalg.norm(r) + 1e-9))))
    i = int(np.argmax(cs))
    return delta + (i - K) / FR if cs[i] >= 0.2 else delta

STAT = {'n': 0, 'old_bad': 0, 'new_bad': 0, 'moved': 0}
def tail_end(env, t):
    """片段裡 t (這段最後一句的切點) 之後, 人聲第一次停下來 (連續 0.15 秒沒聲音) 的時間: 這之前是句尾的餘音, 之後再有人聲就是下一句了"""
    x = t
    while x < t + 6:
        if env.a(x, x + 0.15) < 0.3: return x
        x += 0.05
    return x

def best_tau(sid, A, B, lo, hi, tau0, a_oe=None, b_os=None):
    """在 [lo, hi] (原版秒) 裡挑切點。A = 切點之前播的, B = 之後播的;
    a_oe = A 最後一句原本的切點 (片段秒; A 是補段就沒有), b_os = B 第一句原本的切入點 (B 是補段就沒有)"""
    tau0 = min(max(tau0, lo), hi)
    ea, eb = A.env(sid), B.env(sid)
    if hi - lo < 0.05 or (ea is None and eb is None): return tau0
    te = tail_end(ea, a_oe) if ea is not None and a_oe is not None else None
    def cost(tau):
        ta, tb = A.T(tau), B.T(tau); cv = 0.0
        if ea is not None:
            if a_oe is None: cv += ea.a(ta - 0.1, ta + 0.15)                 # 補段: 離開的地方它不能正在唱
            else:
                cv += ea.a(ta, ta + 0.15)                                     # 切在 A 還在唱的地方
                if ta > te + 0.05: cv += ea.a(te, ta)                         # 句尾停下來之後又唱 = 下一句的頭, 會跟 B 重複
        if eb is not None:
            if b_os is None: cv += eb.a(tb - 0.15, tb + 0.15)                 # 補段: 進來的地方它不能正在唱 (不然上一句的尾巴會再聽到一次)
            else:
                cv += eb.a(tb - 0.15, tb)                                     # B 進來時正在唱
                if b_os - 0.05 > tb: cv += eb.a(tb, b_os - 0.05)              # 進來之後、起音之前還有人聲 = B 自己上一句的尾巴
        ce = (max(0.0, ea.e(ta)) if ea is not None else 0.0) + (max(0.0, eb.e(tb)) if eb is not None else 0.0)
        return 3.0 * cv + 0.05 * ce + 0.15 * abs(tau - tau0), cv
    best = min(((cost(t), t) for t in np.arange(lo, hi + 1e-9, 0.01)), key=lambda x: x[0][0])
    c0 = cost(tau0)
    STAT['n'] += 1; STAT['old_bad'] += c0[1] > 0.5; STAT['new_bad'] += best[0][1] > 0.5; STAT['moved'] += abs(best[1] - tau0) > 0.05
    return float(best[1])

def plan(sid, ss, studio=None):
    """ss = basePlan 的段落; studio = none / inter / all (沒給就照 FILL)"""
    studio = studio or FILL.get(sid, 'all')
    d = m[sid]; s_begin, dur = snd[sid]; lineT = d['lineT']
    slope = tmap.song_slope(d['clips'])
    clips = {k: Clip(k, c, slope) for k, c in d['clips'].items()}
    ref = Clip('REF', {'path': [[0, 0], [d['dur'], d['dur']]], 'dur': d['dur'], 'live': False, 'cost': 0.0, 'long': True, 'studio': True}); ref.v = d['ref']
    def find(v, t):
        c = [x for x in clips.values() if x.v == v]
        c.sort(key=lambda x: 0 if x.ct[0] - 5 <= t <= x.ct[-1] + 5 else 1)
        return c[0] if c else None
    cl = [find(g['v'], g['start']) for g in ss]
    if any(c is None for c in cl):
        return {'skip': sorted({g['v'] for g, c in zip(ss, cl) if c is None})}
    repeats = []
    for k, (g, c) in enumerate(zip(ss, cl)):       # 標的是另一次副歌的: 位置平移到標的那一次, 不往外延伸 (外面的音樂是另一段的)
        exp = [lineT[i] for i in range(g['from'], g['to'] + 1) if lineT[i] is not None]
        if not exp: continue
        delta = exp[0] - c.S(g['start'])
        if abs(delta) > 20 and not (g['from'] > 0 and lineT[g['from']] is None):
            d0 = delta; delta = repeat_shift(d['ref'], c.S(g['start']), c.S(g['end']), delta)
            sc = Clip(c.key + '~', c.c, slope); sc.st = sc.st + delta; sc.lo = g['start']; sc.hi = g['end']; sc.long = True; sc.v = c.v
            cl[k] = sc; repeats.append({'v': c.v, 'from': g['from'], 'to': g['to'], 'shift': round(delta, 2), 'by_lines': round(d0, 2)})
    def filler(x0, x1, avoid=(), allow_studio=False):
        """整段蓋住原版 [x0, x1] 的現場片段: 長片優先, 其次粗對位對得最準的; 都沒有才用錄音室版"""
        best = None
        for c in clips.values():
            if not c.c['live'] or c.c['cost'] >= GOOD + (0.03 if c.c.get('aslope') else 0) or c.key in avoid: continue
            if c.s_lo <= x0 + 0.05 and c.s_hi >= x1 - 0.05:
                sc = (0 if c.long else 1, c.c['cost'])
                if best is None or sc < best[0]: best = (sc, c)
        if best: return best[1]
        return ref if allow_studio else None
    out = []; holes = []
    def seg(c, s0, s1, role, g=None, b=None):
        t0, t1 = c.T(s0), c.T(s1)
        e = {'v': c.v, 'key': c.key, 'start': round(t0, 3), 'end': round(t1, 3), 's0': round(s0, 3), 's1': round(s1, 3), 'role': role, 'long': c.long,
             'studio': c.studio, 'p0': c.precise(t0), 'p1': c.precise(t1)}
        if g: e.update({'from': g['from'], 'to': g['to'], 'os': g['start'], 'oe': g['end'], 'b': b})
        else:
            ev = c.env(sid)
            if ev: e['sing'] = round(ev.sing(t0, t1), 2)
        out.append(e)
    a0 = [c.S(g['start']) for g, c in zip(ss, cl)]; a1 = [c.S(g['end']) for g, c in zip(ss, cl)]
    fills = [None] * (len(ss) + 1)
    c = cl[0]
    if a0[0] > s_begin + TOL:                                   # 前奏
        if c.s_lo <= s_begin + 0.5:
            a0[0] = max(s_begin, c.s_lo)
        else:
            lo = max(c.s_lo, s_begin)
            f = filler(s_begin, lo, (), studio == 'all') or filler(min(s_begin + 1.0, lo), lo, ())
            if f is not None and min(a0[0], f.s_hi) - max(s_begin, f.s_lo) >= 1.5:
                x1 = min(a0[0], max(lo + 0.05, a0[0] - 0.3))
                x1 = best_tau(sid, f, c, max(lo + 0.02, f.s_lo + 1.0), min(a0[0], f.s_hi), x1, None, ss[0]['start'])
                fills[0] = (f, max(s_begin, f.s_lo), x1); a0[0] = x1
            else:
                if lo - s_begin >= 1: holes.append({'at': '前奏', 'len': round(lo - s_begin, 1)})
                a0[0] = lo
    for i in range(len(ss) - 1):                                # 中間
        A, B = cl[i], cl[i + 1]; ea, sb = a1[i], a0[i + 1]; g = sb - ea
        if g <= TOL: continue
        lo, hi = max(ea, B.s_lo), min(A.s_hi, sb)
        # 兩邊各自延伸就接得起來。差一點點的小洞不另外補 (補一段至少 2.5 秒): 0.12 秒內不管它;
        # 兩句之間本來就擠不下一段補的 (不到 2.8 秒) 也不補, 接音檔 / 網站會在那裡留等長的空白, 拍子不亂
        if hi >= lo - 0.12 or sb - ea < MINF + 0.3:
            tau = best_tau(sid, A, B, lo, hi, sb - 0.35, ss[i]['end'], ss[i + 1]['start']) if hi >= lo else (lo + hi) / 2
            a1[i] = min(tau, A.s_hi); a0[i + 1] = max(tau, B.s_lo)
            continue
        t2 = min(max(sb - 0.35, B.s_lo), sb)
        t1 = max(ea, min(A.s_hi, t2 - MINF))
        f = filler(t1, t2, (A.key, B.key), studio in ('inter', 'all'))
        if f is None:
            a1[i] = A.s_hi if A.s_hi > ea else ea; a0[i + 1] = B.s_lo if B.s_lo < sb else sb
            holes.append({'at': f"第 {ss[i]['to'] + 1} 句之後", 'len': round(a0[i + 1] - a1[i], 1)})
            continue
        t2n = best_tau(sid, f, B, max(B.s_lo, f.s_lo, t1 + MINF), min(sb, f.s_hi), t2, None, ss[i + 1]['start'])
        hi1 = min(A.s_hi, t2n - MINF, f.s_hi); lo1 = max(ea, f.s_lo)
        t1n = best_tau(sid, A, f, lo1, hi1, t1, ss[i]['end'], None) if hi1 > lo1 else t1
        if t2n - t1n >= MINF - 1e-6: t1, t2 = t1n, t2n
        a1[i] = t1; a0[i + 1] = t2; fills[i + 1] = (f, t1, t2)
    c = cl[-1]
    if dur - a1[-1] > TOL:                                      # 尾奏
        if c.s_hi >= dur - 1.0:
            a1[-1] = min(c.s_hi, dur)
        else:
            t1 = max(a1[-1], min(c.s_hi, dur - MINF)); f = filler(t1, dur - 1.0, (c.key,), studio == 'all')
            if f is not None and dur - t1 >= MINF:
                lo_, hi_ = max(a1[-1], f.s_lo), min(c.s_hi, dur - MINF, f.s_hi)
                if hi_ > lo_: t1 = best_tau(sid, c, f, lo_, hi_, t1, ss[-1]['end'], None)
                a1[-1] = t1; fills[len(ss)] = (f, t1, min(dur, f.s_hi))
            else:
                a1[-1] = max(a1[-1], min(c.s_hi, dur))
                if dur - a1[-1] >= 1: holes.append({'at': '尾奏', 'len': round(dur - a1[-1], 1)})
    for i, (g, c) in enumerate(zip(ss, cl)):
        if fills[i]: seg(fills[i][0], fills[i][1], fills[i][2], '前奏' if i == 0 else '間奏')
        seg(c, a0[i], a1[i], '歌', g, i)
    if fills[len(ss)]: seg(fills[-1][0], fills[-1][1], fills[-1][2], '尾奏')
    before = sum(g['end'] - g['start'] for g in ss); after = sum(e['end'] - e['start'] for e in out)
    return {'dur': round(dur - s_begin, 1), 'before': round(before, 1), 'after': round(after, 1), 'segs': out, 'holes': holes, 'n0': len(ss), 'repeats': repeats,
            'base': [[g['v'], g['from'], g['to']] for g in ss], 'fill': studio}

if __name__ == '__main__':
    f = lambda t: f"{int(t // 60)}:{int(t % 60):02d}"
    base = base_plan(); res = {}
    for sid, x in base.items():
        if sid not in m: print(sid[8:], '還沒對過原版, 跳過'); continue
        r = plan(sid, x['segs']); r['title'] = x['title']; res[sid] = r
        if 'skip' in r: print(sid[8:], '跳過', r['skip']); continue
        s = r['segs']; fl = [e for e in s if e['role'] != '歌']
        print(f"{sid[8:]:22s} 原版 {f(r['dur'])} | 現在 {f(r['before'])} → {f(r['after'])} ({r['after'] / r['dur'] * 100:.0f}%) | 段 {r['n0']} → {len(s)} | "
              f"補: {' '.join(e['role'] + ('·錄音室' if e['studio'] else '·長片' if e['long'] else '') for e in fl) or '無'} | "
              f"補不到: {' / '.join(h['at'] + ' ' + str(h['len']) + 's' for h in r['holes']) or '無'} | 接點兩邊都有精確點 {sum(1 for a, b in zip(s, s[1:]) if a['p1'] and b['p0'])}/{len(s) - 1}")
    json.dump(res, open(HERE / 'tl-plan.json', 'w'), ensure_ascii=False, indent=1)
    print('切點挑選:', STAT)
