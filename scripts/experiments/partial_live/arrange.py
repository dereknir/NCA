"""留席的排法: 哪一句用哪支影片、每個接點切在哪、缺的間奏找誰補、每段音量差 → data/partial_live_timeline.json

時間軸 = 錄音室版 (做法同 ../live_timeline)。跟完整 Live 不一樣的地方: 選影片的時候就把接點量進去 —
完整 Live 是先照標記選好影片再接, 接不順的只能將就; 這裡每一句通常有好幾支可以選, 直接挑「接得最順」的那一組 (choose)。

有現場的句子用現場, 沒有的用錄音室版。頭尾沒拍全的句子 (會掉字) 不算有現場。
接點的好壞 (join_cost): 不切掉前一段的句尾、不吃掉後一段的字頭、不讓同一個字聽到兩次、不切在正在唱的地方; 同一場錄音的兩支接在哪都一樣。
現場兩段中間的間奏: 兩邊各自延伸 → 還有洞找別的現場 → 都沒有才用錄音室版 (至少 2.6 秒: 播放器要來得及預載)。
每個接點再用接點旁邊 8 秒直接跟錄音室版對一次拍 (edge), 兩支直接對拍 (pair) 拿來核對。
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
import peer_anchors as pa
import align as AL
import loudness as LD
from cuts import J, lock, save, save_tl, rebuild, measured, TL, VOC, READY
OUT = HERE / 'final'; OUT.mkdir(exist_ok=True)
F = V.FPS
MINF = 2.6            # 補的間奏至少這麼長
SEG = 1.5             # 多換一次影片罰多少: 換來換去也會累
SHORT = 3.2           # 一段至少這麼長, 播放器才來得及在背景載下一段
END_PAD = 0.15        # 影片最後這一點不用 (播放器在片尾前就要換)
XF, XF_SOFT = 0.03, 0.25     # 重疊幾秒; 現場 ↔ 錄音室版、兩邊都沒在唱的地方用長的 (觀眾聲、殘響不會突然不見)
G_MAX = 6.0           # 最多調小幾 dB
STUDIO_LINE = 5.0     # 明明有現場卻用錄音室版唱, 一句罰多少

class Src:
    """一支影片: S = 影片秒 → 錄音室版秒, T = 反過來"""
    def __init__(self, sid, v, m, lines, ref, x=None, voc=None):
        self.v = v; self.studio = v == m['ref']; self.x = x; self.L = lines
        p = AL.src(v); db, _ = V.vocal_db(p); self.db = db
        self.act = np.clip((db + 30) / 15, 0, 1)                      # 比最大聲低 30 dB 以下 = 沒在唱, 15 dB 以內 = 在唱
        self.on = np.convolve((db > V.VOICED_DB).astype(float), np.ones(3) / 3, mode='same') > 0.5
        self.cum = np.concatenate([[0.0], np.cumsum(self.act) / F])
        k = 7; pad = np.pad(self.act, k // 2, mode='edge'); self.peak = np.max(np.lib.stride_tricks.sliding_window_view(pad, k), axis=1)       # 前後 30 ms 裡最大
        y = LD.mono(p); n = int(LD.SR / F); k = min(len(y) // n, len(db)); mix = 20 * np.log10(np.sqrt((y[:k * n].reshape(k, n) ** 2).mean(1)) + 1e-6)
        w = np.convolve(np.pad(mix, F, mode='edge'), np.ones(2 * F + 1) / (2 * F + 1), mode='valid'); self.rel = np.pad(mix - w[:k], (0, len(db) - k))
        self.dur = len(db) / F
        if self.studio:
            self.ct = self.st = np.array([0.0, self.dur]); self.ft = np.zeros(0); self.lo, self.hi = ref['s'], ref['e']; self.asl = 1.0; self.cost = 0.0; self.odd = False
        else:
            c = m['clips'][v]; self.ct, self.st, self.ft = AL.timeline(c, AL.slope_of(m['clips']))
            self.lo, self.hi = 0.0, min(self.dur, x['dur'] or 9e9) - END_PAD; self.cost = c['cost']; self.asl = c.get('aslope') or 1.0; self.odd = 'shift' in c
            self.vo = {o[0]: o for o in (voc or {}).get('on', [])}; self.am = dict(x['am'])
        self._o = {}
        if self.odd: self.lo, self.hi = max(self.lo, self.onset(min(self.am)) - 0.35), min(self.hi, self.offset(max(self.am)) + 0.25)      # 前後的音樂是另一段的, 不往外延伸
        self.s_lo, self.s_hi = float(self.S(self.lo)), float(self.S(self.hi))
    def S(self, t): return np.where(t < self.ct[0], self.st[0] - (self.ct[0] - t), np.where(t > self.ct[-1], self.st[-1] + (t - self.ct[-1]), np.interp(t, self.ct, self.st)))
    def T(self, s): return np.where(s < self.st[0], self.ct[0] - (self.st[0] - s), np.where(s > self.st[-1], self.ct[-1] + (s - self.st[-1]), np.interp(s, self.st, self.ct)))
    def precise(self, t): return self.studio or bool(len(self.ft) and float(np.min(np.abs(self.ft - t))) <= 4.1)
    def vague(self, t):
        """這些時間離精確點太遠 (跟錄音室版的編曲不一樣、沒對到拍) → 0 = 有對到, 0.4〜1 = 越遠越不準"""
        if self.studio: return np.zeros(len(t))
        if not len(self.ft): return np.ones(len(t))
        i = np.clip(np.searchsorted(self.ft, t), 1, len(self.ft) - 1) if len(self.ft) > 1 else np.zeros(len(t), int)
        d = np.minimum(np.abs(t - self.ft[i]), np.abs(t - self.ft[np.maximum(i - 1, 0)])); return np.where(d > 4.1, 0.4 + 0.6 * np.clip((d - 4.1) / 16, 0, 1), 0.0)
    def sung(self, a, b):
        """[a, b] 影片秒裡唱了幾秒 (可以一次算一整排)"""
        i = np.clip((np.asarray(a) * F).astype(int), 0, len(self.act)); j = np.clip((np.asarray(b) * F).astype(int), 0, len(self.act)); return np.maximum(0.0, self.cum[j] - self.cum[i])
    def at(self, t): return self.peak[np.clip((np.asarray(t) * F).astype(int), 0, len(self.peak) - 1)]
    def quiet(self, t): return np.maximum(0.0, self.rel[np.clip((np.asarray(t) * F).astype(int), 0, len(self.rel) - 1)])
    def onset(self, l):
        """第 l 句起音 (影片秒)"""
        if self.studio: return self.L[l]['on']
        o = self.vo.get(l); a = self.am.get(l)
        if a is None: return float(self.T(self.L[l]['on']))
        t = o[1] if o and -0.8 <= o[1] - a <= 0.5 else a; i = int(max(t, 0) * F); q = self.on[i:i + 40]
        if t < 0.6 and len(q) == 40 and q.mean() < 0.35:                # 影片一開頭只有一點點聲音 (上一句的尾巴): 往後找真的開始唱的地方
            k = next((j for j in range(i, i + 100) if self.on[j:j + 25].mean() > 0.8), None)
            if k is not None: return k / F
        w = float(self.T(self.L[l]['on']))
        if a < 0.6 and t < w - 0.25:                                    # 影片從上一句的尾音開始: 照錄音室版的位置, 附近有換氣就從換氣之後算
            k = [j for j in range(max(3, int((w - 0.15) * F)), int((w + 0.15) * F)) if self.on[j:j + 8].all() and not self.on[j - 3:j].any()]
            if k: return min(k, key=lambda j: abs(j / F - w)) / F
        return t
    def offset(self, l):
        """第 l 句唱完 (影片秒): 從錄音室版的句尾位置找最近的換氣, 不超過下一句起音"""
        if self.studio: return self.L[l]['off']
        if l in self._o: return self._o[l]
        t = float(self.T(self.L[l]['off']))
        if t <= 0 or t >= self.dur + 2: self._o[l] = t; return t                # 整句都不在這支影片裡
        nx = self.onset(l + 1) if l + 1 in self.am else min(self.dur, float(self.T(self.L[l + 1]['on']))) if l + 1 < len(self.L) else self.dur; a = self.onset(l); N = len(self.on) - 1
        k = min(N, int(max(a + 0.3, 0.0, min(t, nx - 0.02, self.dur)) * F)); lim = min(N, int(min(nx, self.dur, t + 2.5) * F)); q = 0
        if self.on[k]:
            while k < lim:
                q = 0 if self.on[k] else q + 1
                if q >= 12: k -= 11; break
                k += 1
        else:
            while k > max(0.0, a * F) and not self.on[k]: k -= 1
        self._o[l] = min(k / F, nx); return self._o[l]
    def extra_after(self, la, ta):
        """唱完第 la 句之後, 到 ta 為止又唱了幾秒下一句 (兩句中間沒寫進歌詞的喊聲不算: 兩支都有, 接過去不會重複)"""
        nx = self.onset(la + 1) if la + 1 < len(self.L) else 9e9
        return self.sung(np.maximum(self.offset(la) + 0.08, nx - 0.05), ta)
    def extra_before(self, lb, tb):
        """從 tb 進來, 第 lb 句開始之前還在唱幾秒上一句"""
        return self.sung(tb, min(self.onset(lb) - 0.06, self.offset(lb - 1) if lb else 0.0))

def edge(A, ref, t, win=8.0):
    """接點旁邊直接跟錄音室版對拍 → (影片 t 秒 = 錄音室版第幾秒, 相關, 第二高的峰); 不夠長回 None"""
    a0, a1 = max(0.0, t - win / 2), min(A.dur, t + win / 2)
    if a1 - a0 < win: a0, a1 = (a0, min(A.dur, a0 + win)) if a0 <= 0 else (max(0.0, a1 - win), a1)
    if a1 - a0 < 4.0: return None
    Fq, Fr = AL.flux_of(A.v), AL.flux_of(ref); i0, i1 = int(a0 * AL.FR), min(Fq.shape[1], int(a1 * AL.FR)); n = i1 - i0; n2 = int(round(n * A.asl))
    tc = (i0 + n / 2) / AL.FR; K = int(0.3 * AL.FR); b = int(round(float(A.S(tc)) * AL.FR - n2 / 2)) - K
    if b < 0 or b + n2 + 2 * K > Fr.shape[1]: return None
    lg, pk, sec = AL.ncc(AL.stretch(Fq[:, i0:i1], n2), Fr[:, b:b + n2 + 2 * K])
    return (b + K + n2 / 2) / AL.FR + lg + (t - tc) * A.asl, pk, sec

def pair(A, ta, B, tb):
    """兩支直接對拍 (接點前後各 4 秒, 兩邊都有聲音的範圍) → (B 比排定的晚幾秒, 相關, 第二高的峰)"""
    wl = max(0.0, min(4.0, ta, tb)); wr = max(0.0, min(4.0, A.dur - ta, B.dur - tb))
    if wl + wr < 3.0: return None
    Fa, Fb = AL.flux_of(A.v), AL.flux_of(B.v); R = AL.FR; K = int(0.3 * R)
    i0 = int((ta - wl) * R) + K; n = int((wl + wr) * R) - 2 * K; j0 = i0 - K + int(round((tb - ta) * R)); fr = (tb - ta) - round((tb - ta) * R) / R
    if n < R * 2 or j0 < 0 or i0 + n > Fa.shape[1] or j0 + n + 2 * K > Fb.shape[1]: return None
    lg, pk, sec = AL.ncc(Fa[:, i0:i0 + n], Fb[:, j0:j0 + n + 2 * K])
    return lg - fr, pk, sec

def pick(A, B, la, lb, lo, hi, prefer):
    """在錄音室版 [lo, hi] 秒裡挑切點 → (秒, 代價)。A 唱到第 la 句 (None = 補的間奏), B 從第 lb 句開始; prefer = early / late"""
    a = float(A.S(A.offset(la))) if la is not None else lo; b = float(B.S(B.onset(lb))) if lb is not None else hi
    w0, w1 = max(lo, min(a, b) - 0.4), min(hi, max(a, b) + 0.4)
    if w1 < w0: w0 = w1 = hi if hi < min(a, b) else lo
    t0 = a + 0.3 if prefer == 'early' else b - 0.35
    if prefer == 'early' and b - 0.35 < t0: t0 = (a + b) / 2
    tau = np.arange(w0, w1 + 1e-9, 0.01); t0 = max(w0, min(w1, t0)); ta, tb = A.T(tau), B.T(tau); c = np.zeros(len(tau))
    if la is not None:
        oa = A.offset(la)
        c += np.where(ta < oa, 4.0 * A.sung(ta, oa), 4.0 * A.extra_after(la, ta) + 0.8 * np.maximum(0.0, 0.12 - (ta - oa)) / 0.12)     # 切掉 A 的句尾 / A 又唱到下一句; 句尾留一點餘音
    if lb is not None:
        ob = B.onset(lb); near = np.where(np.abs(tb - ob) < 0.08, 0.4, 1.0)
        c += np.where(tb > ob, 6.0 * B.sung(ob, tb), 4.0 * B.extra_before(lb, tb) + 0.5 * np.maximum(0.0, 0.10 - (ob - tb)) / 0.10)      # 吃掉 B 的字頭 / B 進來時還在唱上一句
        if la is None: c += 4.0 * A.sung(A.onset(lb), ta)              # 補的那支自己也唱到這句了
    else: near = 1.0; c += 4.0 * B.sung(tb, B.offset(la)) if la is not None else 0.0      # 補的那支還在唱剛剛那句
    c += 1.6 * A.at(ta) + 1.6 * B.at(tb) * near + 0.02 * (A.quiet(ta) + B.quiet(tb)) + 0.12 * np.minimum(np.abs(tau - t0), 8) + 4.0 * (A.vague(ta) + B.vague(tb))
    i = int(np.argmin(c)); return float(tau[i]), float(c[i])

class Song:
    def __init__(self, sid, fl, ref, voc):
        self.sid, self.fl, self.r = sid, fl, ref
        self.m = J(HERE / 'map' / f'{sid}.json', None); self.lines = J(HERE / 'lines' / f'{sid}.json', None)['lines']; self.n = len(self.lines); self.ref = self.m['ref']; self.no = voc['no']
        self.src = {self.ref: Src(sid, self.ref, self.m, self.lines, ref)}
        for x in fl['shorts']:
            if x['live'] and not x.get('long') and x['v'] in self.m['clips'] and x['v'] in voc['cut']: self.src[x['v']] = Src(sid, x['v'], self.m, self.lines, ref, x, voc['cut'][x['v']])
        self.R = self.src[self.ref]; self.live = [X for X in self.src.values() if not X.studio]
        self.can = {X.v: {l for l in X.am if l not in self.no.get(X.v, [])} for X in self.live}
        self.have = [any(l in s for s in self.can.values()) for l in range(self.n)]
        fe = {X.v: pa.feat(AL.src(X.v)) for X in self.live}; self.same = set()
        for i, A in enumerate(self.live):
            for B in self.live[i + 1:]:
                if pa.match(fe[A.v], fe[B.v])[1] >= pa.SAME: self.same |= {(A.v, B.v), (B.v, A.v)}
        hf = {X.v: self.bright(X) for X in self.live}; med = np.median(list(hf.values())) if hf else 0
        self.dull = {v: float(med - h) for v, h in hf.items() if med - h > 8}                # 高頻比大家少 8 dB 以上 = 收音很糊
        self._j = {}
    def bright(self, X):
        """4 kHz 以上佔多少 dB"""
        y = AL.load(AL.src(X.v)); P = np.abs(np.fft.rfft(y[:len(y) // 4096 * 4096].reshape(-1, 4096) * np.hanning(4096), axis=1)) ** 2; f = np.fft.rfftfreq(4096, 1 / AL.SR)
        return float(10 * np.log10(P[:, f > 4000].sum() / P.sum() + 1e-9))
    def other(self, lo, hi, avoid):
        """整段蓋住 [lo, hi] 的別支現場 (對拍要準)"""
        c = [X for X in self.live if X.v not in avoid and X.v not in self.dull and not X.odd and X.cost < 0.17 and X.s_lo <= lo and X.s_hi >= hi and X.precise(float(X.T(lo))) and X.precise(float(X.T(hi)))]
        return min(c, key=lambda X: X.cost) if c else None
    def join(self, A, la, B, lb):
        """A 唱完第 la 句接 B 的第 lb 句 → {c: 代價, t: 切點} 或 {c, t: 進補段, t2: 出補段, f: 補段}"""
        k = (A.v, la, B.v, lb)
        if k in self._j: return self._j[k]
        extra = sum(1.2 for X, l, on in ((A, la, False), (B, lb, True)) if not X.precise(X.onset(l) if on else X.offset(l)))
        a, b = float(A.S(A.offset(la))), float(B.S(B.onset(lb))); lo, hi = B.s_lo, A.s_hi
        pref = 'early' if A.studio and not B.studio else 'late'
        if hi >= lo:
            if (A.v, B.v) in self.same: r = {'t': max(lo + 0.1, min(hi - 0.1, b - 0.35)), 'c': 0.0 if hi - lo > 0.5 else 0.3, 'same': True}
            else: t, c = pick(A, B, la, lb, lo, hi, pref); r = {'t': t, 'c': c + 0.3}
        elif b - a >= MINF + 0.1:                                 # 間奏: 中間補一段
            f = self.other(hi - 0.3, lo + 0.3, (A.v, B.v)) or self.R
            t2max = max(lo, b); t1, c1 = pick(A, f, la, None, max(min(a, hi) - 0.1, f.s_lo), max(min(a, hi), min(hi, t2max - MINF, f.s_hi)), 'late')
            t2, c2 = pick(f, B, None, lb, max(lo, t1 + MINF), max(lo, t1 + MINF, min(b, f.s_hi)), 'early' if f.studio else 'late')
            r = {'t': t1, 't2': t2, 'f': f, 'c': c1 + c2 + 0.8}
        else:                                                      # 補不進去的小洞: 留等長的空白
            tail = float(A.sung(A.hi, A.offset(la))) if A.offset(la) > A.hi else 0.0
            r = {'t': hi, 'gap': lo - hi, 'c': 3.0 + 5.0 * (lo - hi) + 4 * tail}
        r['c'] += extra; self._j[k] = r; return r
    def intro(self, X):
        if X.studio or X.s_lo <= self.r['s'] + 0.5: return {'c': 0.0}
        lo = max(X.s_lo, self.r['s'] + 1.0); f = self.other(self.r['s'] + 0.3, lo, (X.v,)) or self.R
        t, c = pick(f, X, None, 0, lo, max(lo, float(X.S(X.onset(0)))), 'early' if f.studio else 'late'); return {'t': t, 'c': c + 0.3, 'f': f}
    def outro(self, X):
        if X.studio or X.s_hi >= self.r['e'] - 1.0: return {'c': 0.0}
        a = float(X.S(X.offset(self.n - 1))); t, c = pick(X, self.R, self.n - 1, None, min(a - 0.1, X.s_hi), max(min(a, X.s_hi), X.s_hi), 'late'); return {'t': t, 'c': c + 0.3, 'f': self.R}
    def choose(self):
        """動態規劃: 每段 SEG 分 + 接點的代價 + 太短 / 收音糊 / 位置怪的罰分 → [(影片, 第幾句, 到第幾句)]"""
        n = self.n; S = list(self.src.values()); on = [x['on'] for x in self.lines] + [self.r['e']]; INF = 1e9
        def ok(X, l): return True if X.studio else l in self.can[X.v]
        def body(X, i, j):
            d = on[j + 1] - on[i] if X.studio else min(on[j + 1], X.s_hi) - on[i]; c = SEG + (6.0 if d < SHORT else 0.8 if d < 6 else 0.0)
            if X.studio: return c + STUDIO_LINE * sum(self.have[i:j + 1])
            return c + (3.0 if X.v in self.dull else 0) + (1.5 if X.odd else 0) - X.x['views'] * 1e-12
        W = [[INF] * len(S) for _ in range(n)]; Wp = [[None] * len(S) for _ in range(n)]; Z = [[INF] * len(S) for _ in range(n)]; Zp = [[None] * len(S) for _ in range(n)]
        for j in range(n):
            for k, X in enumerate(S):
                if not ok(X, j): continue
                if j == 0: W[0][k] = self.intro(X)['c']
                else:
                    for q, Y in enumerate(S):
                        if q == k or Z[j - 1][q] >= INF: continue
                        c = Z[j - 1][q] + self.join(Y, j - 1, X, j)['c']
                        if c < W[j][k]: W[j][k] = c; Wp[j][k] = q
                i = j
                while i >= 0 and ok(X, i):
                    if W[i][k] < INF:
                        c = W[i][k] + body(X, i, j)
                        if c < Z[j][k]: Z[j][k] = c; Zp[j][k] = i
                    i -= 1
        k = min(range(len(S)), key=lambda q: Z[n - 1][q] + (self.outro(S[q])['c'] if Z[n - 1][q] < INF else 0)); j = n - 1; out = []
        while j >= 0: i = Zp[j][k]; out.append((S[k], i, j)); q = Wp[i][k]; j = i - 1; k = q
        return out[::-1]
    def place(self, X, tau):
        """錄音室版第 tau 秒 = 這支影片第幾秒 (接點旁邊直接對拍, 量不清楚就照精確點)"""
        t = float(X.T(tau))
        if X.studio: return t, {'v': X.v, 'studio': True, 'beat': True}
        r = edge(X, self.ref, min(max(t, 0.0), X.dur)); info = {'v': X.v, 'beat': X.precise(t)}
        if r:
            s, pk, sec = r; off = s - float(X.S(t)); info.update(corr=round(pk, 2), second=round(sec, 2), off_ms=round(off * 1000)); clear = (pk >= 0.15 and pk > sec * 1.2) or (pk >= 0.11 and pk > sec * 1.6)
            if clear and abs(off) <= 0.28: info['beat'] = True; t -= off / X.asl
        return t, info
    def build(self):
        P = self.choose(); s0, e0 = self.r['s'], self.r['e']; chain = []; joins = []; R = self.R
        q = self.intro(P[0][0])
        if 'f' in q: chain.append({'src': q['f'], 'f': 'intro'}); joins.append(q['t'])
        for i, (X, a, b) in enumerate(P):
            if i:
                q = self.join(P[i - 1][0], a - 1, X, a); joins.append(q['t'])
                if 'f' in q: chain.append({'src': q['f'], 'f': 'inter'}); joins.append(q['t2'])
            chain.append({'src': X, 'b': i, 'from': a, 'to': b, **({'gap': q['gap']} if i and 'gap' in q else {})})
        q = self.outro(P[-1][0])
        if 'f' in q: chain.append({'src': q['f'], 'f': 'outro'}); joins.append(q['t'])
        E = [dict(x) for x in chain]; X = E[-1]['src']
        E[0]['t0'] = max(float(E[0]['src'].T(s0)), E[0]['src'].lo); E[-1]['t1'] = min(float(X.T(e0)), X.hi); rep = []
        for i, tau in enumerate(joins):
            A, B = E[i]['src'], E[i + 1]['src']; la, lb = E[i].get('to'), E[i + 1].get('from'); hole = 0.0
            ta, ia = self.place(A, tau)
            if E[i + 1].get('gap'): ta = A.hi; tb, ib = self.place(B, tau + E[i + 1]['gap']); hole = E[i + 1]['gap'] + min(0.0, tb); tb = max(0.0, tb)
            else: tb, ib = self.place(B, tau)
            pr = pair(A, ta, B, tb)
            local = pr and (A.studio or B.studio) and pr[1] >= 0.15 and pr[1] > pr[2] * 1.5 and abs(pr[0]) <= 0.07           # 跟錄音室版接: 切點旁邊這幾秒對到的
            if not hole and pr and (local or (pr[1] >= 0.5 and pr[1] > pr[2] * 1.5)): tb += pr[0]; ib['by_pair'] = round(pr[0] * 1000)      # 同一場錄音: 直接對拍最準
            if not hole:
                hi = A.hi if not A.studio else A.dur
                if ta > hi: hole += max(0.0, ta - hi); ta = hi                    # 影片不夠長: 後一段早一點進來
                if hole: back = min(hole, tb); tb -= back; hole -= back
                if tb < 0: ext = min(-tb, hi - ta); ta += max(0.0, ext); hole += max(0.0, -tb - ext); tb = 0.0
            tb = AL.SONGS[self.sid].get('in', {}).get(str(i + 1), tb)                 # 量不準的接點: 後一段從第幾秒進來, 直接寫在 songs.json
            if hole: hole = AL.SONGS[self.sid].get('gap', {}).get(str(i + 1), hole)   # 空白照錄音室版的速度算的, 現場比較慢的歌會短一點: 量過的直接寫在 songs.json
            E[i]['t1'], E[i + 1]['t0'] = ta, tb
            oa = A.offset(la) if la is not None else None; ob = B.onset(lb) if lb is not None else None; f1 = lambda x: round(float(x), 2)
            r = {'i': i + 1, 'tau': f1(tau), 'A': ia, 'B': ib, 'after': la, 'before': lb, 'hole': round(float(hole), 3), 'same': (A.v, B.v) in self.same,
                 'tail_cut': f1(A.sung(ta, oa)) if oa is not None and ta < oa else 0.0, 'head_cut': f1(B.sung(ob, tb)) if ob is not None and tb > ob else 0.0,
                 'a_next': f1(A.extra_after(la, ta)) if oa is not None and ta > oa else 0.0, 'b_prev': f1(B.extra_before(lb, tb)) if ob is not None and tb < ob else 0.0,
                 'sing_at': [f1(A.at(ta)), f1(B.at(tb))], 'rest_a': None if oa is None else f1(ta - oa), 'lead_b': None if ob is None else f1(ob - tb)}
            pr = pair(A, ta, B, tb)
            if pr: r['pair_ms'], r['pair_corr'], r['pair_second'] = round(pr[0] * 1000), f1(pr[1]), f1(pr[2])
            soft = A.studio != B.studio and not hole and ia['beat'] and ib['beat'] and max(A.act[max(0, int((ta - 0.2) * F)):int((ta + 0.2) * F)], default=1) < 0.3 and max(B.act[max(0, int((tb - 0.2) * F)):int((tb + 0.2) * F)], default=1) < 0.3
            r['xf'] = XF_SOFT if soft and ta + XF_SOFT / 2 <= (A.hi if not A.studio else A.dur) and tb >= XF_SOFT / 2 else XF
            rep.append(r)
        # 音量: 跟錄音室版同一段音樂比
        lv = np.array([0.0 if e['src'].studio else (LD.loud(e['src'].v, e['t0'], e['t1']) + LD.norm(e['src'].v)) - (LD.loud(self.ref, max(0.0, float(e['src'].S(e['t0']))), float(e['src'].S(e['t1']))) + LD.norm(self.ref)) for e in E])
        low = float(max(lv.min(), np.median(lv) - 3.0, lv.max() - G_MAX)); segs = []; rate = AL.SONGS[self.sid].get('rate', 1.0)
        for i, e in enumerate(E):
            X = e['src']; r = rate if X.studio else 1.0                              # 重疊是實際聽到的秒數, 換算成影片的秒數
            p0 = rep[i - 1]['xf'] / 2 * r if i and not rep[i - 1]['hole'] >= 0.05 else 0.0; p1 = rep[i]['xf'] / 2 * r if i < len(E) - 1 and not rep[i]['hole'] >= 0.05 else 0.0
            g = {'v': X.v, 's': round(max(0.0, float(e['t0']) - p0), 2), 'e': round(float(e['t1']) + p1, 2)}
            if 'b' in e: g['b'] = [e['b'], e['b']]; g['c'] = [round(float(X.onset(l)), 2) for l in range(e['from'], e['to'] + 1)]
            else: g['f'] = e['f']
            if i: g.update({'p': round(rep[i - 1]['hole'], 2)} if rep[i - 1]['hole'] >= 0.05 else {'x': rep[i - 1]['xf']})
            gain = round(min(0.0, low - float(lv[i])), 1)
            if gain <= -0.5: g['g'] = gain
            segs.append(g)
        base = [[X.v, a, b] for X, a, b in P]; total = sum((g['e'] - g['s']) / (rate if g['v'] == self.ref else 1.0) - g.get('x', 0) + g.get('p', 0) for g in segs); live = sum(g['e'] - g['s'] for g, e in zip(segs, E) if not e['src'].studio)
        lit = [False] * self.n
        for X, a, b in P:
            for l in range(a, b + 1): lit[l] = not X.studio
        flags = {}
        for r in rep:
            z = []
            if not (r['A']['beat'] and r['B']['beat']): z.append('沒對到拍')
            if r.get('pair_corr', 0) >= 0.12 and r['pair_corr'] > r['pair_second'] * 1.5 and abs(r['pair_ms']) > 60: z.append(f"兩支直接對拍差 {abs(r['pair_ms'])} 毫秒")
            if r['hole'] >= 0.05: z.append(f"空 {r['hole']:.2f} 秒")
            if not r['same']:
                if r['tail_cut'] >= 0.1: z.append(f"前一句的尾音少 {r['tail_cut']:.2f} 秒")
                if r['head_cut'] >= 0.06: z.append(f"後一句的開頭少 {r['head_cut']:.2f} 秒")
                if r['b_prev'] >= 0.12: z.append(f"上一句的尾巴多 {r['b_prev']:.2f} 秒")
                if r['a_next'] >= 0.12: z.append(f"前一段多唱 {r['a_next']:.2f} 秒")
                if min(r['sing_at']) >= 0.6: z.append('連著唱，切點在人聲上')
            if z: flags[str(r['i'])] = z
        q = {'title': self.fl['title'], 'ref': self.ref, 'len': round(e0 - s0, 2), 'total': round(total, 2), 'live_sec': round(live, 2), 'live_lines': sum(lit), 'lines': self.n, 'skipped_live': [l + 1 for l in range(self.n) if self.have[l] and not lit[l]],
             'dull': self.dull, 'lv': [round(float(x), 1) for x in lv], 'low': round(low, 1), 'base': base, 'segs': segs, 'joins': rep, 'flags': flags}
        (OUT / f'{self.sid}.json').write_text(json.dumps(q, ensure_ascii=False, indent=1, default=float), encoding='utf-8')
        return q

def show(q):
    print(f"== {q['title']} 錄音室版 {q['len']:.1f}s → {q['total']:.1f}s ({q['total'] / q['len'] * 100:.1f}%) 現場 {q['live_lines']}/{q['lines']} 句、時間 {q['live_sec'] / q['total'] * 100:.0f}%{' 有現場但沒用 ' + str(q['skipped_live']) if q['skipped_live'] else ''}{' 收音糊 ' + str(q['dull']) if q['dull'] else ''}", flush=True)
    for s, x in zip(q['segs'], q['lv']): print(f"     {s['v']} {q['base'][s['b'][0]][1] + 1}-{q['base'][s['b'][0]][2] + 1}" if 'b' in s else f"     {s['v']} {s['f']}", f"{s['s']}→{s['e']} ({s['e'] - s['s']:.1f}s) 音量差 {x}", flush=True)
    for r in q['joins']:
        f = lambda k: '錄音室' if r[k].get('studio') else f"{r[k]['v']}({r[k].get('corr')}/{r[k].get('second')} 修{r[k].get('off_ms')}{'' if r[k]['beat'] else ' 沒對到拍'})"
        print(f"  {r['i']:2d} @{r['tau']:7.2f} {'第 %d 句後' % (r['after'] + 1) if r['after'] is not None else '補段後':8s} {f('A')} → {f('B')}{' 同一場' if r['same'] else ''} | 切點人聲 {r['sing_at']} 留 {r['rest_a']}/{r['lead_b']} xf {r['xf']} | 直接對拍 {r.get('pair_ms')}ms ({r.get('pair_corr')}/{r.get('pair_second')}) {'、'.join(q['flags'].get(str(r['i']), []))}", flush=True)

if __name__ == '__main__':
    ids = [f'nishina-{x}' for x in sys.argv[1:]] or READY
    fl = {s['id']: s for s in J(ROOT / 'src/data/full_live.json', {})['songs']}
    for sid in ids:
        AL._fx.clear(); LD.kw.cache_clear(); M = measured(sid); q = Song(sid, fl[sid], J(TL, {'songs': {}})['songs'][sid]['ref'], M).build(); show(q)
        with lock():
            tl = J(TL, {'songs': {}}); voc = J(VOC, {}); t = tl['songs'][sid]; used = {b[0] for b in q['base']}
            t['base'], t['segs'] = q['base'], q['segs']; t['known'] = sorted(x['v'] for x in fl[sid]['shorts'] if x['live'])
            t.pop('hold', None); t.pop('rate', None); t.update({k: AL.SONGS[sid][k] for k in ('hold', 'rate') if AL.SONGS[sid].get(k)})
            voc[sid] = {v: M['cut'][v] for v in sorted(used & set(M['cut']))}; save(VOC, voc); save_tl(tl); rebuild()
