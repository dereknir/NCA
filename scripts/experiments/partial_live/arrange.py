"""排好的句子 → 每個接點切在哪、缺的間奏找誰補、每段音量差 → data/partial_live_timeline.json (做法同 ../live_timeline 的 tl_plan + tl_render)

時間軸 = 錄音室版。現場片段的位置照 align.py 的精確點; 每個接點再用接點旁邊 5〜8 秒的聲音直接跟錄音室版對一次拍。
切點 (cut_cost): 不切掉前一段還在唱的、不吃掉後一段的字頭、不讓同一句聽到兩次、不疊兩個人聲; 其次挑沒在唱、音量低的地方;
  都一樣的話, 接到人聲之前留 0.35 秒。現場 → 錄音室版晚一點換、錄音室版 → 現場早一點換 (現場能多就多)。
現場兩段中間的間奏: 兩邊各自延伸 → 還有洞找別的現場 → 都沒有才用錄音室版。
音量 (g): 每段跟錄音室版的同一段音樂比 (音樂一樣, 比出來的就是收音和混音的差), 照 YouTube 播放時會再調的量算進去, 只往下調。

    python arrange.py [歌…]       寫 data/partial_live_timeline.json; 每個接點量到的數字放 final/<歌>.json
"""
import json, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'scripts')); sys.path.insert(0, str(ROOT / 'scripts/experiments/live_timeline'))
import full_live_vocals as V
import tmap
import align as AL
import loudness as LD
from cuts import J, save_tl, rebuild, base, TL, SONGS
OUT = HERE / 'final'; OUT.mkdir(exist_ok=True)
F = V.FPS
MINF = 2.5            # 補的間奏至少這麼長
END_PAD = 0.15        # 影片最後這一點不用 (播放器在片尾前就要換)
XF, XF_CUT = 0.03, 0.06
G_MAX = 6.0           # 最多調小幾 dB

class Src:
    """一支影片: S = 影片秒 → 錄音室版秒, T = 反過來"""
    def __init__(self, sid, v, m, lines, x=None, voc=None):
        self.v = v; self.studio = v == m['ref']; self.x = x; self.L = lines
        p = AL.src(v); db, _ = V.vocal_db(p); self.db = db
        self.act = np.clip((db + 30) / 15, 0, 1)                      # 比最大聲低 30 dB 以下 = 沒在唱, 15 dB 以內 = 在唱
        self.on = np.convolve((db > V.VOICED_DB).astype(float), np.ones(3) / 3, mode='same') > 0.5
        y = LD.mono(p); n = int(LD.SR / F); k = min(len(y) // n, len(db)); mix = 20 * np.log10(np.sqrt((y[:k * n].reshape(k, n) ** 2).mean(1)) + 1e-6)
        w = np.convolve(np.pad(mix, F, mode='edge'), np.ones(2 * F + 1) / (2 * F + 1), mode='valid'); self.rel = mix - w[:len(mix)]
        self.dur = len(db) / F
        if self.studio:
            self.ct = self.st = np.array([0.0, self.dur]); self.ft = None; self.lo, self.hi = SONGS[sid]['s'], SONGS[sid]['e']; self.cost = 0.0
        else:
            c = m['clips'][v]; self.ct, self.st, self.ft = tmap.build(c, tmap.song_slope({k: q for k, q in m['clips'].items() if q['live']}))
            self.lo, self.hi = 0.0, min(self.dur, x['dur'] or 9e9) - END_PAD; self.cost = c['cost']; self.live = c['live']; self.asl = c.get('aslope') or 1.0
            self.vo = {o[0]: o for o in (voc or {}).get('on', [])}; self.am = dict(x['am'])
    def S(self, t):
        if t < self.ct[0]: return float(self.st[0] - (self.ct[0] - t))
        if t > self.ct[-1]: return float(self.st[-1] + (t - self.ct[-1]))
        return float(np.interp(t, self.ct, self.st))
    def T(self, s):
        if s < self.st[0]: return float(self.ct[0] - (self.st[0] - s))
        if s > self.st[-1]: return float(self.ct[-1] + (s - self.st[-1]))
        return float(np.interp(s, self.st, self.ct))
    s_lo = property(lambda self: self.S(self.lo)); s_hi = property(lambda self: self.S(self.hi))
    def precise(self, t): return self.studio or bool(len(self.ft) and float(np.min(np.abs(self.ft - t))) <= 4.1)
    def sung(self, a, b):
        """[a, b] 影片秒裡唱了幾秒"""
        i, j = max(0, int(a * F)), min(len(self.on), int(b * F)); return float(self.act[i:j].sum() / F) if j > i else 0.0
    def at(self, a, b):
        i, j = max(0, int(a * F)), min(len(self.act), int(b * F) + 1); return float(self.act[i:j].max()) if j > i else 0.0
    def quiet(self, t):
        i = int(t * F); return float(self.rel[i]) if 0 <= i < len(self.rel) else 0.0
    def onset(self, l):
        """第 l 句起音 (影片秒)"""
        if self.studio: return self.L[l]['on']
        o = self.vo.get(l); a = self.am.get(l); t = self.T(self.L[l]['on'])
        if o and a is not None and -0.8 <= o[1] - a <= 0.5: return o[1]
        return a if a is not None else t
    def offset(self, l):
        """第 l 句唱完 (影片秒): 從錄音室版的句尾位置找最近的換氣, 不超過下一句起音"""
        if self.studio: return self.L[l]['off']
        t = self.T(self.L[l]['off']); nx = self.onset(l + 1) if l + 1 in self.am else self.dur; a = self.onset(l)
        k = int(max(a + 0.3, min(t, nx - 0.02, self.dur)) * F); lim = int(min(nx, self.dur, t + 2.5) * F); q = 0
        if k < len(self.on) and self.on[min(k, len(self.on) - 1)]:
            while k < lim and k < len(self.on):
                q = 0 if self.on[k] else q + 1
                if q >= 12: k -= 11; break
                k += 1
        else:
            while k > a * F and not self.on[min(k, len(self.on) - 1)]: k -= 1
        return min(k / F, nx)

def edge(A, ref, t, win=8.0):
    """接點旁邊直接跟錄音室版對拍 → (影片 t 秒 = 錄音室版第幾秒, 相關, 第二高的峰); 不夠長回 None"""
    if A.studio: return t, 1.0, 0.0
    a0, a1 = max(0.0, t - win / 2), min(A.dur, t + win / 2)
    if a1 - a0 < win: a0, a1 = (a0, min(A.dur, a0 + win)) if a0 <= 0 else (max(0.0, a1 - win), a1)
    if a1 - a0 < 4.0: return None
    Fq, Fr = AL.flux_of(A.v), AL.flux_of(ref); i0, i1 = int(a0 * AL.FR), min(Fq.shape[1], int(a1 * AL.FR)); n = i1 - i0; n2 = int(round(n * A.asl))
    tc = (i0 + n / 2) / AL.FR; K = int(0.3 * AL.FR); b = int(round(A.S(tc) * AL.FR - n2 / 2)) - K
    if b < 0 or b + n2 + 2 * K > Fr.shape[1]: return None
    lg, pk, sec = AL.ncc(AL.stretch(Fq[:, i0:i1], n2), Fr[:, b:b + n2 + 2 * K])
    s_tc = (b + K + n2 / 2) / AL.FR + lg
    return s_tc + (t - tc) * A.asl, pk, sec

def pair(A, ta, B, tb):
    """兩支直接對拍 (接點前後各 4 秒, 兩邊都有聲音的範圍) → (B 比排定的晚幾秒, 相關, 第二高的峰)"""
    wl = max(0.0, min(4.0, ta, tb)); wr = max(0.0, min(4.0, A.dur - ta, B.dur - tb))
    if wl + wr < 3.0: return None
    Fa, Fb = AL.flux_of(A.v), AL.flux_of(B.v); R = AL.FR; K = int(0.3 * R)
    i0 = int((ta - wl) * R) + K; n = int((wl + wr) * R) - 2 * K; j0 = int((tb - wl) * R)
    if n < R * 2 or i0 + n > Fa.shape[1] or j0 + n + 2 * K > Fb.shape[1]: return None
    lg, pk, sec = AL.ncc(Fa[:, i0:i0 + n], Fb[:, j0:j0 + n + 2 * K])
    return lg, pk, sec

def cut_cost(A, B, la, lb, tau, tau0):
    """切在錄音室版第 tau 秒: A 唱到第 la 句 (None = 補的間奏), B 從第 lb 句開始"""
    ta, tb = A.T(tau), B.T(tau); c = 0.0
    if la is not None:
        oa = A.offset(la)
        c += 4.0 * A.sung(ta, oa) if ta < oa else 4.0 * A.sung(oa + 0.08, ta)      # 切掉 A 的句尾 / A 已經唱到下一句
        if ta >= oa: c += 0.8 * max(0.0, 0.12 - (ta - oa)) / 0.12                    # 句尾留一點餘音
    c += 1.2 * A.at(ta - 0.03, ta + 0.03)
    if lb is not None:
        ob = B.onset(lb)
        c += 6.0 * B.sung(ob, tb) if tb > ob else 4.0 * B.sung(tb, ob - 0.06)      # 吃掉 B 的字頭 / B 進來時還在唱上一句
        if tb <= ob: c += 0.5 * max(0.0, 0.10 - (ob - tb)) / 0.10
    c += 1.2 * B.at(tb - 0.03, tb + 0.03) * (0.4 if lb is not None and abs(tb - B.onset(lb)) < 0.08 else 1.0)
    return c + 0.02 * (max(0.0, A.quiet(ta)) + max(0.0, B.quiet(tb))) + 0.12 * abs(tau - tau0)

def pick(A, B, la, lb, lo, hi, prefer):
    """在 [lo, hi] 裡挑切點; prefer = early / late"""
    a = A.S(A.offset(la)) if la is not None else lo; b = B.S(B.onset(lb)) if lb is not None else hi
    w0, w1 = max(lo, min(a, b) - 0.4), min(hi, max(a, b) + 0.4)
    if w1 < w0: w0 = w1 = (lo + hi) / 2 if hi >= lo else hi
    t0 = max(w0, min(w1, a + 0.3 if prefer == 'early' else b - 0.35))
    if prefer == 'early' and b - 0.35 < t0: t0 = max(w0, min(w1, (a + b) / 2))
    best = min(((cut_cost(A, B, la, lb, t, t0), t) for t in np.arange(w0, w1 + 1e-9, 0.01)), key=lambda x: x[0])
    return float(best[1]), float(best[0])

def song(sid, b, fl, voc):
    m = J(HERE / 'map' / f'{sid}.json', None); LI = J(HERE / 'lines' / f'{sid}.json', None); lines = LI['lines']; ref = m['ref']
    SONGS[sid]['s'], SONGS[sid]['e'] = b['ref']['s'], b['ref']['e']
    xs = {x['v']: x for x in fl['shorts']}; pool = {}
    def get(v):
        if v not in pool: pool[v] = Src(sid, v, m, lines, xs.get(v), voc.get(v))
        return pool[v]
    R = get(ref); segs = b['segs']; n = len(lines)
    P = [{'src': get(g['v']), 'b': i, 'from': g['from'], 'to': g['to']} for i, g in enumerate(segs)]
    def other(lo, hi, avoid):
        """整段蓋住 [lo, hi] 的別支現場 (對拍要準)"""
        best = None
        for v, c in m['clips'].items():
            if not c['live'] or v in avoid or c['cost'] >= 0.17 or len(c['fine']) < 3 or not (AL.CACHE / f'{v}.m4a').exists(): continue
            p = c['path']
            if p[0][1] > lo + 0.5 or p[-1][1] < hi - 0.5: continue          # 粗對位先篩, 再用精確的算
            X = get(v)
            if X.s_lo > lo or X.s_hi < hi or not (X.precise(X.T(lo)) and X.precise(X.T(hi))): continue
            if best is None or c['cost'] < best[0]: best = (c['cost'], v)
        return get(best[1]) if best else None
    chain = []; joins = []                                   # chain: 播放順序; joins[i] = chain[i] 和 chain[i+1] 的切點 (錄音室版秒)
    s0, e0 = b['ref']['s'], b['ref']['e']
    def push(x): chain.append(x)
    first = P[0]
    if not first['src'].studio and first['src'].s_lo > s0 + 0.5:            # 前奏
        A = first['src']; lim = min(A.S(A.onset(0)), A.s_hi); f = other(s0 + 0.3, max(A.s_lo, s0 + 1), (A.v,)) or R
        push({'src': f, 'f': 'intro'}); t, c = pick(f, A, None, 0, max(A.s_lo, s0 + 1.0), max(A.s_lo, lim), 'early' if f.studio else 'late'); joins.append((t, c))
    push(first)
    for A0, B0 in zip(P, P[1:]):
        A, B = A0['src'], B0['src']; la, lb = A0['to'], B0['from']
        a, bb = A.S(A.offset(la)), B.S(B.onset(lb)); lo, hi = max(B.s_lo, 0), min(A.s_hi, 9e9)
        pref = 'early' if A.studio and not B.studio else 'late'
        if hi >= lo and (hi >= min(a, bb) - 0.1):
            t, c = pick(A, B, la, lb, lo, hi, pref); joins.append((t, c)); push(B0); continue
        # 兩邊延伸還接不到: 中間補一段 (別支現場 → 錄音室版)
        w0, w1 = min(a, hi), max(bb, lo)
        f = other(hi - 0.3, lo + 0.3, (A.v, B.v)) if hi < lo else None
        f = f or R
        hi1, lo2 = min(hi, max(w1 - MINF, a)), max(lo, min(a + MINF, w1))
        t1, c1 = pick(A, f, la, None, max(a - 0.3, f.s_lo), max(a, min(hi1, f.s_hi)), 'late')
        t2, c2 = pick(f, B, None, lb, max(lo, min(t1 + MINF, bb)), max(lo, bb), 'early' if f.studio else 'late')
        push({'src': f, 'f': 'inter'}); joins += [(t1, c1), (t2, c2)]; push(B0)
    last = chain[-1]
    if not last['src'].studio and last['src'].s_hi < e0 - 1.0:              # 尾奏
        A = last['src']; a = A.S(A.offset(n - 1)); f = R
        t, c = pick(A, f, n - 1, None, min(a + 0.1, A.s_hi), A.s_hi, 'late'); joins.append((t, c)); push({'src': f, 'f': 'outro'})
    # 每段的頭尾 (影片秒): 接點旁邊直接對拍, 量得清楚就用它, 不然照精確點
    def place(X, tau, side):
        t = X.T(tau)
        if X.studio: return t, {'v': X.v, 'studio': True}
        r = edge(X, ref, min(max(t, 0.0), X.dur)); info = {'v': X.v, 'near': X.precise(t)}
        if r:
            s, pk, sec = r; off = s - X.S(t); info.update(corr=round(pk, 2), second=round(sec, 2), off_ms=round(off * 1000))
            if pk >= 0.15 and pk > sec * 1.2 and abs(off) <= 0.28:
                info['beat'] = True
                if abs(off) > 0.004: t -= off / X.asl
            else: info['beat'] = bool(info['near'])
        else: info['beat'] = bool(info['near'])
        return t, info
    E = [{'src': x['src'], 'x': x} for x in chain]; rep = []
    E[0]['t0'] = max(E[0]['src'].T(s0), E[0]['src'].lo); X = E[-1]['src']; E[-1]['t1'] = min(X.T(e0), X.dur - 0.05 if not X.studio else X.hi)
    for i, (tau, c) in enumerate(joins):
        A, B = E[i]['src'], E[i + 1]['src']; ta, ia = place(A, tau, 'out'); tb, ib = place(B, tau, 'in'); hole = 0.0
        if ta > A.dur - 0.03 and not A.studio: hole += ta - (A.dur - 0.03); ta = A.dur - 0.03
        if tb < 0:                                             # 影片開頭就進來, 往前沒有了: 前一段多播這麼久
            ext = -tb; tb = 0.0
            if A.studio or ta + ext <= A.dur - 0.05: ta += ext
            else: hole += ext
        E[i]['t1'] = ta; E[i + 1]['t0'] = tb; la = E[i]['x'].get('to'); lb = E[i + 1]['x'].get('from')
        oa = A.offset(la) if la is not None else None; ob = B.onset(lb) if lb is not None else None
        r = {'i': i + 1, 'tau': round(tau, 2), 'cost': round(c, 2), 'A': ia, 'B': ib, 'after': la, 'before': lb, 'hole': round(hole, 3),
             'tail_cut': round(A.sung(ta, oa), 2) if oa is not None and ta < oa else 0.0, 'head_cut': round(B.sung(ob, tb), 2) if ob is not None and tb > ob else 0.0,
             'a_next': round(A.sung(oa + 0.08, ta), 2) if oa is not None and ta > oa else 0.0, 'b_prev': round(B.sung(tb, ob - 0.06), 2) if ob is not None and tb < ob else 0.0,
             'sing_at': [round(A.at(ta - 0.03, ta + 0.03), 2), round(B.at(tb - 0.03, tb + 0.03), 2)], 'rest_a': None if oa is None else round(ta - oa, 2), 'lead_b': None if ob is None else round(ob - tb, 2)}
        pr = pair(A, ta, B, tb)
        if pr: r['pair_ms'], r['pair_corr'], r['pair_second'] = round(pr[0] * 1000), round(pr[1], 2), round(pr[2], 2)
        rep.append(r)
    # 音量: 跟錄音室版同一段音樂比
    lv = []
    for e in E:
        X = e['src']; a, z = e['t0'], e['t1']
        lv.append(0.0 if X.studio else (LD.loud(X.v, a, z) + LD.norm(X.v)) - (LD.loud(ref, max(0, X.S(a)), X.S(z)) + LD.norm(ref)))
    lv = np.array(lv); low = max(lv.min(), np.median(lv) - 3.0, lv.max() - G_MAX)
    out = []
    for i, e in enumerate(E):
        x = e['x']; p0 = XF / 2 if i else 0.0; p1 = XF / 2 if i < len(E) - 1 else 0.0; X = e['src']
        g = {'v': X.v, 's': round(float(max(0.0, e['t0'] - p0)), 2), 'e': round(float(e['t1'] + p1), 2)}
        if 'b' in x: g['b'] = [x['b'], x['b']]
        else: g['f'] = x['f']
        if i:
            if rep[i - 1]['hole'] >= 0.05: g['p'] = round(float(rep[i - 1]['hole']), 2)
            else: g['x'] = XF
        gain = round(min(0.0, float(low - lv[i])), 1)
        if gain <= -0.5: g['g'] = gain
        out.append(g)
    base_ = [[g['v'], g['from'], g['to']] for g in segs]
    total = sum(g['e'] - g['s'] - g.get('x', 0) + g.get('p', 0) for g in out)
    live = sum(g['e'] - g['s'] for g, e in zip(out, E) if not e['src'].studio)
    (OUT / f'{sid}.json').write_text(json.dumps({'title': fl['title'], 'ref': ref, 'len': round(e0 - s0, 2), 'total': round(total, 2), 'live_sec': round(live, 2), 'lv': [round(float(x), 1) for x in lv], 'low': round(float(low), 1),
        'base': base_, 'segs': out, 'pos': [[round(e['src'].S(e['t0']), 2), round(e['src'].S(e['t1']), 2)] for e in E], 'joins': rep}, ensure_ascii=False, indent=1, default=float), encoding='utf-8')
    print(f"== {fl['title']} 錄音室版 {e0 - s0:.1f}s → {total:.1f}s ({total / (e0 - s0) * 100:.1f}%) 現場 {live / total * 100:.0f}% 音量差 {[round(float(x), 1) for x in lv]}", flush=True)
    for r in rep:
        f = lambda k: '錄音室' if r[k].get('studio') else f"{r[k]['v']}(相關 {r[k].get('corr')}, 修 {r[k].get('off_ms')}ms{'' if r[k]['beat'] else ', 沒對到拍'})"
        print(f"  {r['i']:2d} @{r['tau']:7.2f} {'第 %d 句後' % (r['after'] + 1) if r['after'] is not None else '補段後':8s} {f('A')} → {f('B')} | 尾裁 {r['tail_cut']} 頭裁 {r['head_cut']} 上句尾 {r['b_prev']} 下句頭 {r['a_next']} 切點人聲 {r['sing_at']} 留 {r['rest_a']}/{r['lead_b']} | 直接對拍 {r.get('pair_ms')}ms ({r.get('pair_corr')}/{r.get('pair_second')}){' 洞 %.2f' % r['hole'] if r['hole'] else ''}", flush=True)
    return base_, out

if __name__ == '__main__':
    ids = [f'nishina-{x}' for x in sys.argv[1:]] or list(SONGS)
    fl = {s['id']: s for s in J(ROOT / 'src/data/full_live.json', {})['songs']}; voc = J(ROOT / 'data/partial_live_vocals.json', {}); tl = J(TL, {'songs': {}})
    for b in base(ids):
        sid = b['id']; AL._fx.clear()
        if any(g.get('gap') for g in b['segs']): print(sid, '還有空的句子'); continue
        t = tl['songs'][sid]; t['base'], t['segs'] = song(sid, {**b, 'ref': t['ref']}, fl[sid], voc.get(sid, {}))
    save_tl(tl); rebuild()
