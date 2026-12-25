"""把一首歌的 shorts 對到錄音室版的時間軸 → map/<歌>.json (做法同 ../live_timeline, 一次做完一首)

  1. 跟錄音室版同一份錄音的片段 (MV 剪的 shorts, chroma 互相關 >= 0.95): 位移是定值, 它的 anchors 直接給出每句在錄音室版的時間
  2. 其他片段: chroma 的 subsequence DTW 留幾個候選位置, 用「同一句的時間要一致、句子時間要遞增」選
  3. 精確對位: 40 個頻帶的 onset 跟錄音室版做正規化互相關, 每 2 秒一點 (4 秒窗); 對不到的用 8 秒窗、再不行就試速度比例
  4. 精確點沒蓋到的地方 (grow): 從旁邊的精確點照歌的速度推過去, 用 8 秒窗再量一次, 量到的跟推的差 40 ms 以內就補一點 —
     不補的話那裡只剩粗對位, 影片一開頭的位置會偏到 0.3 秒
輸出的格式跟 ../live_timeline/studio-map.json 的一首一樣, tmap.py 可以直接讀。

    python align.py [歌…]     要本機的音檔快取 (~/nca-audio-cache) 和 ffmpeg
"""
import json, os, subprocess, sys
from pathlib import Path
import numpy as np
import librosa
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'scripts')); sys.path.insert(0, str(ROOT / 'scripts/experiments/live_timeline'))
import peer_anchors as pa
import tmap
CACHE = Path.home() / 'nca-audio-cache'
OUT = HERE / 'map'; OUT.mkdir(exist_ok=True)
FPS = pa.FPS
SR = 22050; HOP = 256; FR = SR / HOP
MAXLAG = 0.6; K = int(MAXLAG * FR)
STEPS = np.array([[1, 1], [1, 2], [2, 1]])
SONGS = json.loads((HERE / 'songs.json').read_text(encoding='utf-8'))      # {歌: {ref, …}}

def src(v):
    for d in (CACHE / 'ref', CACHE):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
def load(p):
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, dtype=np.float32)
def flux(y):
    M = np.log1p(10 * librosa.feature.melspectrogram(y=y, sr=SR, n_fft=1024, hop_length=HOP, n_mels=40))
    return np.maximum(0, np.diff(M, axis=1)).astype(np.float32)
_fx = {}
def flux_of(v):
    if v not in _fx: _fx[v] = flux(load(src(v)))
    return _fx[v]

def ncc(fq, fr):
    """fq (40 x n) 在 fr (40 x (n + 2K)) 裡每個位置的正規化相關 → (位移秒, 相關, 第二高的峰)"""
    n = fq.shape[1]; q = fq - fq.mean(1, keepdims=True); qn = np.linalg.norm(q) + 1e-9
    kk = fr.shape[1] - n + 1; cs = np.empty(kk, np.float32)
    for k in range(kk):
        r = fr[:, k:k + n]; r = r - r.mean(1, keepdims=True)
        cs[k] = float((q * r).sum() / (qn * (np.linalg.norm(r) + 1e-9)))
    i = int(np.argmax(cs)); frac = 0.0
    if 0 < i < kk - 1:
        d = cs[i - 1] - 2 * cs[i] + cs[i + 1]; frac = 0.5 * (cs[i - 1] - cs[i + 1]) / d if d != 0 else 0.0
    rest = np.delete(cs, range(max(0, i - 5), min(kk, i + 6)))
    return (i - (kk - 1) / 2 + frac) / FR, float(cs[i]), float(rest.max()) if len(rest) else -1.0
def stretch(F, n2):
    n = F.shape[1]
    if n2 == n: return F
    x = np.linspace(0, n - 1, n2); i0 = np.floor(x).astype(int); i1 = np.minimum(i0 + 1, n - 1); w = (x - i0).astype(np.float32)
    return F[:, i0] * (1 - w) + F[:, i1] * w

def pack(ct, st, step=0.5):
    g = np.arange(ct[0], ct[-1] + 1e-6, step)
    return [[round(float(x), 2), round(float(np.interp(x, ct, st)), 2)] for x in g]
def candidates(Q, R, k=4):
    C = 1 - Q.T @ R
    endc = librosa.sequence.dtw(C=C, subseq=True, step_sizes_sigma=STEPS, backtrack=False)[-1, :] / Q.shape[1]
    ends = []
    for e in np.argsort(endc):
        if all(abs(e - x) > 6 * FPS for x in ends): ends.append(int(e))
        if len(ends) == k: break
    out = []
    for e in ends:
        r = dtw(Q, R, max(0, int(e - Q.shape[1] * 1.35)), min(R.shape[1], e + 3))
        if r: out.append(r)
    return out
def dtw(Q, R, a, b):
    W = R[:, a:b]
    if W.shape[1] < Q.shape[1] * 0.6: return None
    Q = Q[:, :W.shape[1]]
    C = 1 - Q.T @ W
    try: _, wp = librosa.sequence.dtw(C=C, subseq=True, step_sizes_sigma=STEPS)
    except Exception: return None
    wp = wp[::-1]
    ct = wp[:, 0] / FPS; st = (wp[:, 1] + a) / FPS
    return {'ct': ct, 'st': st, 'cost': float(C[wp[:, 0], wp[:, 1]].mean()), 'slope': float(np.polyfit(ct, st, 1)[0])}

def mono(allv):
    """每句的票分群 (2 秒內算同一群), 選一組隨句子遞增的時間, 讓得票總數最大"""
    cl = []
    for x in allv:
        g = []
        for t in sorted(x):
            if g and t - g[-1][-1] <= 2.0: g[-1].append(t)
            else: g.append([t])
        cl.append([(float(np.median(q)), len(q)) for q in g])
    nodes = [(i, t, w) for i, c in enumerate(cl) for t, w in c]
    best = [w for _, _, w in nodes]; prev = [-1] * len(nodes)
    for b, (i, t, w) in enumerate(nodes):
        for a in range(b):
            ia, ta, _ = nodes[a]
            if ia < i and ta < t - 0.3 and best[a] + w > best[b]: best[b] = best[a] + w; prev[b] = a
    res = [None] * len(allv)
    if nodes:
        k = int(np.argmax(best))
        while k >= 0: res[nodes[k][0]] = nodes[k][1]; k = prev[k]
    return res

def fine(v, path, ref, a=1.0):
    """每 2 秒一點 → [[片段秒, 對粗對位的修正, 相關], …], 總點數"""
    Fq, Fr = flux_of(v), flux_of(ref); p = np.array(path, float); dur = Fq.shape[1] / FR
    def S(t): return float(np.interp(t, p[:, 0], p[:, 1])) if p[0, 0] <= t <= p[-1, 0] else (float(p[0, 1] - (p[0, 0] - t)) if t < p[0, 0] else float(p[-1, 1] + (t - p[-1, 0])))
    def one(tc, win, th, ratio):
        n = int(win * FR); ia = int(round((tc - win / 2) * FR))
        ia = min(max(0, ia), Fq.shape[1] - n)
        if ia < 0: return None
        tc = (ia + n / 2) / FR; n2 = int(round(n * a)); b = int(round((S(tc) - win * a / 2) * FR)) - K
        if b < 0 or b + n2 + 2 * K > Fr.shape[1]: return None
        lg, pk, sec = ncc(stretch(Fq[:, ia:ia + n], n2), Fr[:, b:b + n2 + 2 * K])
        return [round(tc, 2), round(float(lg), 4), round(float(pk), 3)] if pk >= th and pk > sec * ratio else (round(tc, 2), pk)
    def clean(g):
        return [x for i, x in enumerate(g) if abs(x[1] - float(np.median([y[1] for y in g[max(0, i - 3):i + 4]]))) <= 0.06]
    tcs = np.arange(1.0, dur - 0.9, 2.0); res = []; npts = 0; score = 0.0
    for tc in tcs:
        r = one(tc, 4.0, 0.15, 1.2)
        if r is None: continue
        npts += 1; score += r[2] if isinstance(r, list) else r[1]
        if isinstance(r, list): res.append(r)
    res = clean(res)
    for tc in tcs:                                     # 附近沒有的: 窗加倍, 雜訊低很多
        if any(abs(x[0] - tc) <= 2.1 for x in res) or dur < 8: continue
        r = one(tc, 8.0, 0.12, 1.25)
        if isinstance(r, list): res.append(r)
    seen = {}
    for x in sorted(res): seen.setdefault(x[0], x)
    return clean(list(seen.values())), npts, score

def slope_of(clips): return tmap.song_slope({v: c for v, c in clips.items() if c['live'] and not c.get('hand')})
def timeline(c, slope):
    """→ (影片秒, 錄音室版秒, 精確點的時間): 手排的照手排的, 其他用 tmap"""
    if not c.get('hand'): return tmap.build(c, slope)
    p = np.array(c['path'], float); return p[:, 0], p[:, 1], np.array([x[0] for x in c['fine']])
def by_hand(out, s, hand):
    """自由速度的段落機器連不起來, 位置一段一段看過直接寫在 songs.json: 換掉機器對的, 標記也換算成錄音室版的時間"""
    for v, q in hand.items():
        c = out['clips'][v]; x, y = np.array(q, float).T; c.update(path=pack(x, y), fine=[[t, 0.0, 1.0] for t, _ in q], cost=0.1, hand=True)
        for i, t in next(sh['am'] for sh in s['shorts'] if sh['v'] == v):
            if out['lineT'][i] is None and t > 0.05: out['lineT'][i] = round(float(np.interp(t, x, y)), 2)
def grow(out):
    """精確點沒蓋到的地方補點 (直接改 out['clips'])→ 補了幾點"""
    live = {v: c for v, c in out['clips'].items() if c['live']}; slope = slope_of(live); Fr = flux_of(out['ref']); k = int(0.3 * FR); add = 0
    for v, c in live.items():
        t, s = tmap.anchors(c); Fq = flux_of(v); dur = Fq.shape[1] / FR; n = int(8 * FR); p = np.array(c['path'], float)
        if len(t) < 2 or dur < 8.2 or c.get('hand'): continue
        a = float(np.polyfit(t, s, 1)[0]) if t[-1] - t[0] >= 10 else (c.get('aslope') or slope)
        if not c.get('aslope'): a = min(max(a, slope - 0.01), slope + 0.01)
        T = list(zip(t, s)); todo = [x for x in np.arange(4.05, dur - 4.05, 2.0) if min(abs(x - y) for y in t) > 1.5] + [x for x in (4.05, dur - 4.05) if min(abs(x - y) for y in t) > 0.3]; n2 = int(round(n * a))
        while todo:
            x = min(todo, key=lambda x: min(abs(x - y) for y, _ in T)); todo.remove(x); ia = min(max(0, int(round((x - 4) * FR))), Fq.shape[1] - n); x = (ia + n / 2) / FR
            y, z = min(T, key=lambda q: abs(q[0] - x)); want = z + a * (x - y); b = int(round(want * FR - n2 / 2)) - k
            if abs(x - y) > 8 or b < 0 or b + n2 + 2 * k > Fr.shape[1]: continue
            lg, pk, sec = ncc(stretch(Fq[:, ia:ia + n], n2), Fr[:, b:b + n2 + 2 * k]); got = (b + k + n2 / 2) / FR + lg
            if abs(got - want) > 0.04 or pk < 0.06 or pk < sec * 1.15: continue
            T.append((x, got)); c['fine'].append([round(x, 2), round(got - float(np.interp(x, p[:, 0], p[:, 1])), 4), round(float(pk), 3)]); add += 1
        c['fine'].sort()
    return add

def shift(ref, s0, s1, d0, K=0.8):
    """錄音室版 [s0, s1] 這段跟大約 d0 秒之後的那段到底差幾秒 → (秒, 相關)"""
    X = flux_of(ref); a, b = int(max(0, s0) * FR), int(s1 * FR); k = int(K * FR); c = a + int(round(d0 * FR)) - k
    if c < 0 or c + (b - a) + 2 * k > X.shape[1]: return d0, 0.0
    lg, pk, sec = ncc(X[:, a:b], X[:, c:c + (b - a) + 2 * k]); return (round(d0 * FR) / FR + lg, pk) if pk >= 0.15 and pk > sec * 1.15 else (d0, pk)

def song(sid, s):
    ref = SONGS[sid]['ref']; n = len(s['lines'])
    R = pa.feat(CACHE / 'ref' / f'{ref}.m4a'); dur = R.shape[1] / FPS
    feats = {}
    for sh in s['shorts']:
        p = CACHE / f"{sh['v']}.m4a"
        if sh.get('am') and not sh.get('long'):
            if p.exists(): feats[sh['v']] = np.roll(pa.feat(p), SONGS[sid].get('key', 0) if sh['live'] else 0, 0)     # key = 現場比錄音室版高幾個半音 (取負)
            else: print('  缺音檔', sh['v'])
    clips = {}; ex = 0; exact = {}
    for sh in s['shorts']:
        v = sh['v']
        if v not in feats: continue
        off, sim = pa.match(feats[v], R)
        if sim < 0.95 or sh['live']: continue
        lg = fine(v, [[0, off], [feats[v].shape[1] / FPS, off + feats[v].shape[1] / FPS]], ref)[0]   # chroma 一格 32 ms, 用 onset 補到幾毫秒
        if lg: off += float(np.median([x[1] for x in lg]))
        qd = feats[v].shape[1] / FPS; ex += 1
        clips[v] = {'path': [[0, round(off, 3)], [round(qd, 2), round(off + qd, 3)]], 'cost': 0.0, 'slope': 1.0, 'exact': True, 'live': False, 'type': sh['type'], 'dur': sh['dur']}
        exact[v] = {i: t + off for i, t in sh['am'] if t > 0.05}
    # 歌詞重複的段落, 標的可能是另一次 (聲音在第二次副歌、標成第一次): 整支跟大家對不起來的不拿來定句子的時間
    wrong = set()
    while True:
        trust = [[x[i] for v, x in exact.items() if v not in wrong and i in x] for i in range(n)]; lt = mono(trust)
        off_ = {v: float(np.median([abs(t - lt[i]) if lt[i] is not None else 0 for i, t in x.items()])) for v, x in exact.items() if v not in wrong and x}
        b = max(off_, key=off_.get, default=None)
        if b is None or off_[b] <= 2.0: break
        wrong.add(b)
    trust = [[x[i] for v, x in exact.items() if v not in wrong and i in x] for i in range(n)]
    cands = {}
    for sh in s['shorts']:
        v = sh['v']
        if v in clips or v not in feats: continue
        cs = candidates(feats[v], R)
        if cs: cands[v] = (sh, cs)
    # 上一輪 line_times.py 量過的時間: 當成一票, 沒有別的來源的句子才靠它定位置
    prev = HERE / 'lines' / f'{sid}.json'; guess = set()
    if prev.exists():
        P = json.loads(prev.read_text(encoding='utf-8'))
        if P['ref'] == ref:
            for i in P['wait']:
                if P['lines'][i] and not trust[i]: trust[i].append(P['lines'][i]['on']); guess.add(i)
    choice = {v: 0 for v in cands}
    def votes(v, j):
        sh, cs = cands[v]; c = cs[j]
        return {i: float(np.interp(t, c['ct'], c['st'])) for i, t in sh['am'] if t > 0.05}
    lineT = [None] * n
    for rnd in range(6):
        allv = [list(x) * 3 for x in trust]
        for v, j in choice.items():
            if rnd == 0 and cands[v][1][0]['cost'] >= 0.17: continue
            for i, t in votes(v, j).items(): allv[i].append(t)
        lineT = mono(allv); ch = 0
        for v, (sh, cs) in cands.items():
            best = None
            for j, c in enumerate(cs):
                errs = [abs(t - lineT[i]) for i, t in votes(v, j).items() if lineT[i] is not None]
                if not errs: continue
                sc = (np.median(errs) > 2.0, round(c['cost'] / 0.02), float(np.median(errs)))
                if best is None or sc < best[0]: best = (sc, j)
            if best and best[1] != choice[v]: choice[v] = best[1]; ch += 1
        if rnd and not ch: break
    bad = []; got = {i: [] for i in guess}
    for v, (sh, cs) in cands.items():
        c = cs[choice[v]]; extra = {}
        errs = [abs(t - lineT[i]) for i, t in votes(v, choice[v]).items() if lineT[i] is not None]
        err = float(np.median(errs)) if errs else None
        if err is not None and err > 2.0:              # 候選都不在歌詞該在的位置: 在那附近強制對一次
            off0 = float(np.median([lineT[i] - t for i, t in sh['am'] if t > 0.05 and lineT[i] is not None])); qd = feats[v].shape[1] / FPS
            r = dtw(feats[v], R, max(0, int((off0 - 6) * FPS)), min(R.shape[1], int((off0 + qd + 6) * FPS)))
            if r and r['cost'] <= c['cost'] + 0.05:
                e2 = float(np.median([abs(float(np.interp(t, r['ct'], r['st'])) - lineT[i]) for i, t in sh['am'] if t > 0.05 and lineT[i] is not None]))
                if e2 < err: extra = {'forced': True, 'audio_best': round(c['cost'], 3)}; c = r; err = e2
            if err > 2.0:                              # 聲音在另一次副歌: 位置平移到標的那一次再用 (歌詞一樣; 兩次差幾秒用錄音室版自己跟自己對拍量)
                bad.append((v, round(err, 1))); ts = [float(np.interp(t, c['ct'], c['st'])) for _, t in sh['am']]; d0 = float(np.median([lineT[i] - x for (i, _), x in zip(sh['am'], ts) if lineT[i] is not None]))
                delta, sim = shift(ref, min(ts), max(ts) + 4, d0); c = {**c, 'st': c['st'] + delta}; extra = {'shift': round(delta, 2), 'shift_corr': round(sim, 2)}
                err = float(np.median([abs(lineT[i] - x - delta) for (i, _), x in zip(sh['am'], ts) if lineT[i] is not None]))
        if err is not None and err <= 2.0 and c['cost'] < 0.17:
            for i, t in sh['am']:
                if i in got and t > 0.05: got[i].append(float(np.interp(t, c['ct'], c['st'])))
        path = pack(c['ct'], c['st'])
        f, npts, sc = fine(v, path, ref); asl = None
        if npts >= 3 and len(f) < npts * 0.5:          # 現場速度跟錄音室版不一樣: 拉伸成錄音室版的時間尺度再對
            best = None; centre = min(max(c['slope'], 0.86), 1.08)
            for a in np.arange(centre - 0.035, centre + 0.0351, 0.005):
                r = fine(v, path, ref, a)
                if best is None or r[2] > best[0][2]: best = (r, float(a))
            if len(best[0][0]) > len(f) + 1: f = best[0][0]; asl = round(best[1], 4)
        clips[v] = {'path': path, 'cost': round(c['cost'], 3), 'slope': round(c['slope'], 4), 'live': sh['live'], 'type': sh['type'], 'dur': sh['dur'],
                    'err': None if err is None else round(err, 2), 'fine': f, 'npts': npts, **({'aslope': asl} if asl else {}), **extra}
    for i in guess: lineT[i] = float(np.median(got[i])) if got[i] else None      # 只有機器量過、沒有 shorts 標記換算得到的, 還是算沒有
    out = {'ref': ref, 'dur': round(dur, 2), 'lineT': [None if x is None else round(x, 2) for x in lineT],
           'exact_lines': sorted({i for v, x in exact.items() if v not in wrong for i in x}), 'other_repeat': sorted(wrong), 'clips': clips}
    by_hand(out, s, SONGS[sid].get('hand', {})); more = grow(out)
    (OUT / f'{sid}.json').write_text(json.dumps(out, ensure_ascii=False, default=float), encoding='utf-8')
    lv = [c for c in clips.values() if c['live']]
    print(sid[8:].ljust(24), f'同錄音 {ex} 現場 {len(lv)} 粗對位中位數 {np.median([c["cost"] for c in lv]):.3f} 有精確點 {sum(1 for c in lv if len(c["fine"]) >= 2)}/{len(lv)}',
          f'點 {sum(len(c["fine"]) for c in lv)}/{sum(c["npts"] for c in lv)} (後來補的 {more}) 速度比例 {sorted({c["aslope"] for c in lv if c.get("aslope")})} 沒時間的句 {[i + 1 for i in range(n) if out['lineT'][i] is None]} 位置不合 {bad} 標成另一次的 {sorted(wrong)}', flush=True)

if __name__ == '__main__':
    fl = {s['id']: s for s in json.load(open(ROOT / 'src/data/full_live.json', encoding='utf-8'))['songs']}
    for sid in ([f'nishina-{x}' for x in sys.argv[1:]] or list(SONGS)): _fx.clear(); song(sid, fl[sid])
