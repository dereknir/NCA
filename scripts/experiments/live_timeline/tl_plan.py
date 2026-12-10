"""在原版時間軸上補洞: 現在的排法 (哪一句用哪支) 不動, 只改每個接點切在哪、缺的間奏/前奏/尾奏找誰補
輸出 tl-plan.json: {song: {dur, before, after, segs:[{v, start, end, s0, s1, role, from?, to?}], holes:[...]}}"""
import json, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
m = json.load(open(HERE / 'studio-map5.json'))
now = json.load(open(HERE / 'segs-now.json')); dflt = json.load(open(HERE / 'segs-default.json'))
assert len(now) == len(dflt) and all(a['v'] == b['v'] for a, b in zip(now, dflt))
segs = {}
for a, b in zip(now, dflt):
    segs.setdefault(a['id'], []).append({'v': a['v'], 'from': b['from'], 'to': b['to'], 'start': a['start'], 'end': a['end']})
GOOD = 0.17          # DTW 平均距離低於這個才信
MINF = 2.5           # 補進來的片段至少這麼長 (太短聽起來像跳針)
TOL = 0.3            # 接點差在這個以內不動

class Clip:
    def __init__(self, key, c):
        self.key = key; self.v = key.split('#')[0]; self.c = c
        p = np.array(c['path']); self.ct = p[:, 0]; self.st = np.maximum.accumulate(p[:, 1]) + np.arange(len(p)) * 1e-6
        self.long = bool(c.get('long'))
        # 片段可以播的範圍 (片段自己的秒數)
        self.lo = float(self.ct[0]) if self.long else 0.0
        self.hi = float(self.ct[-1]) if self.long else float(max(c['dur'], self.ct[-1]))
    def S(self, t):       # 片段秒 → 原版秒 (超出對齊範圍的用 1:1 外推)
        if t < self.ct[0]: return float(self.st[0] - (self.ct[0] - t))
        if t > self.ct[-1]: return float(self.st[-1] + (t - self.ct[-1]))
        return float(np.interp(t, self.ct, self.st))
    def T(self, s):       # 原版秒 → 片段秒
        if s < self.st[0]: return float(self.ct[0] - (self.st[0] - s))
        if s > self.st[-1]: return float(self.ct[-1] + (s - self.st[-1]))
        return float(np.interp(s, self.st, self.ct))
    @property
    def s_lo(self): return self.S(self.lo)
    @property
    def s_hi(self): return self.S(self.hi)

def plan(sid):
    d = m[sid]; dur = d['dur']
    clips = {k: Clip(k, c) for k, c in d['clips'].items()}
    def find(v, t):
        c = [x for x in clips.values() if x.v == v]
        c.sort(key=lambda x: 0 if x.ct[0] - 5 <= t <= x.ct[-1] + 5 else 1)
        return c[0] if c else None
    ss = segs[sid]
    cl = [find(g['v'], g['start']) for g in ss]
    if any(c is None for c in cl):
        return {'skip': sorted({g['v'] for g, c in zip(ss, cl) if c is None})}
    # 歌詞重複的段落: 標的是第一次副歌、聲音其實是最後一次 (或反過來) → 位置平移到標的那一次, 而且不往外延伸 (外面的音樂是另一段的)
    lineT = d['lineT']; repeats = []
    for k, (g, c) in enumerate(zip(ss, cl)):
        exp = [lineT[i] for i in range(g['from'], g['to'] + 1) if lineT[i] is not None]
        if not exp: continue
        delta = exp[0] - c.S(g['start'])
        if abs(delta) > 20 and not (g['from'] > 0 and lineT[g['from']] is None):
            sc = Clip(c.key + '~', c.c); sc.st = sc.st + delta; sc.lo = g['start']; sc.hi = g['end']; sc.long = True; sc.v = c.v
            sc.ct = c.ct; cl[k] = sc; repeats.append({'v': c.v, 'from': g['from'], 'to': g['to'], 'shift': round(delta, 1)})
    used = {c.key for c in cl}
    def filler(x0, x1, avoid=()):
        """整段蓋住原版 [x0, x1] 的現場片段: 長片優先, 其次對得最準的"""
        best = None
        for c in clips.values():
            if not c.c['live'] or c.c['cost'] >= GOOD or c.key in avoid: continue
            if c.s_lo <= x0 + 0.05 and c.s_hi >= x1 - 0.05:
                sc = (0 if c.long else 1, c.c['cost'])
                if best is None or sc < best[0]: best = (sc, c)
        return best[1] if best else None
    out = []; holes = []
    def seg(c, s0, s1, role, g=None):
        e = {'v': c.v, 'key': c.key, 'start': round(c.T(s0), 3), 'end': round(c.T(s1), 3), 's0': round(s0, 2), 's1': round(s1, 2), 'role': role, 'long': c.long}
        if g: e.update({'from': g['from'], 'to': g['to'], 'os': g['start'], 'oe': g['end']})
        out.append(e)
    # 每一段在原版時間軸上的起點 / 終點 (先照現在的切點), 再逐個接點調整
    a0 = [c.S(g['start']) for g, c in zip(ss, cl)]; a1 = [c.S(g['end']) for g, c in zip(ss, cl)]
    fills = [None] * (len(ss) + 1)      # fills[i] = 第 i 段前面要插的 (片段, s0, s1)
    # 前奏
    c = cl[0]
    if a0[0] > TOL:
        if c.s_lo <= 0.5:
            a0[0] = max(0.0, c.s_lo)
        else:
            lo = max(c.s_lo, 0); f = filler(0.0, lo, ())
            if f is None:
                f = filler(min(1.0, lo), lo, ())
            if f is not None:
                x1 = min(a0[0], max(lo + 0.05, a0[0] - 0.3))
                fills[0] = (f, max(0.0, f.s_lo), x1); a0[0] = x1
            else:
                holes.append({'at': '前奏', 'len': round(lo, 1)}); a0[0] = lo
    # 中間的接點
    for i in range(len(ss) - 1):
        A, B = cl[i], cl[i + 1]; ea, sb = a1[i], a0[i + 1]; g = sb - ea
        if abs(g) <= TOL:
            continue
        if g < 0:
            continue                       # 重疊 (同一小段音樂放了兩次): 交給接音檔時交叉淡化
        lo, hi = max(ea, B.s_lo), min(A.s_hi, sb)
        if hi >= lo - 0.3:                 # 兩邊各自延伸就接得起來
            tau = min(max(sb - 0.35, lo), max(hi, lo)) if hi >= lo else (lo + hi) / 2
            a1[i] = min(tau, A.s_hi); a0[i + 1] = max(tau, B.s_lo)
            continue
        # 中間有洞: 找第三支補
        x0, x1 = min(A.s_hi, sb), max(B.s_lo, ea)
        t2 = min(max(sb - 0.35, B.s_lo), sb)
        t1 = max(ea, min(A.s_hi, t2 - MINF))
        f = filler(t1, t2, (A.key, B.key))
        if f is None:
            # 沒有現場片段蓋得住: 兩邊能延伸多少算多少, 剩下的記成洞
            a1[i] = A.s_hi if A.s_hi > ea else ea; a0[i + 1] = B.s_lo if B.s_lo < sb else sb
            holes.append({'at': f"第 {ss[i]['to'] + 1} 句之後", 'len': round(a0[i + 1] - a1[i], 1), 's': [round(a1[i], 1), round(a0[i + 1], 1)]})
            continue
        a1[i] = t1; a0[i + 1] = t2; fills[i + 1] = (f, t1, t2)
    # 尾奏
    c = cl[-1]
    if dur - a1[-1] > TOL:
        if c.s_hi >= dur - 1.0:
            a1[-1] = min(c.s_hi, dur)
        else:
            t1 = max(a1[-1], min(c.s_hi, dur - MINF)); f = filler(t1, dur - 1.0, (c.key,))
            if f is not None:
                a1[-1] = t1; fills[len(ss)] = (f, t1, min(dur, f.s_hi))
            else:
                a1[-1] = max(a1[-1], min(c.s_hi, dur)); holes.append({'at': '尾奏', 'len': round(dur - a1[-1], 1)})
    for i, (g, c) in enumerate(zip(ss, cl)):
        if fills[i]: seg(fills[i][0], fills[i][1], fills[i][2], '前奏' if i == 0 else '間奏')
        seg(c, a0[i], a1[i], '歌', g)
    if fills[len(ss)]: seg(fills[-1][0], fills[-1][1], fills[-1][2], '尾奏')
    before = sum(g['end'] - g['start'] for g in ss); after = sum(e['end'] - e['start'] for e in out)
    return {'dur': dur, 'before': round(before, 1), 'after': round(after, 1), 'segs': out, 'holes': holes, 'n0': len(ss), 'repeats': repeats}

if __name__ == '__main__':
    f = lambda t: f"{int(t // 60)}:{int(t % 60):02d}"
    res = {}
    for sid in segs:
        r = plan(sid); res[sid] = r
        if 'skip' in r:
            print(f"{sid[8:]:22s} 跳過: {r['skip']} 還沒對到原版"); continue
        fl_ = [e for e in r['segs'] if e['role'] != '歌']
        print(f"{sid[8:]:22s} 原版 {f(r['dur'])} | 現在 {f(r['before'])} ({r['before'] / r['dur'] * 100:.0f}%) → 補完 {f(r['after'])} ({r['after'] / r['dur'] * 100:.0f}%) | 段數 {r['n0']} → {len(r['segs'])} (補 {len(fl_)} 段: {' '.join(e['role'] + ('·長片' if e['long'] else '') for e in fl_)}) | 補不到: {' / '.join(h['at'] + ' ' + str(h['len']) + 's' for h in r['holes']) or '無'}" + (f" | 另一次副歌: {[(x['v'], x['from'] + 1, x['shift']) for x in r['repeats']]}" if r['repeats'] else ''))
    json.dump(res, open(HERE / 'tl-plan.json', 'w'), ensure_ascii=False, indent=1)
