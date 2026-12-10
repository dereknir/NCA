"""第四版: 重複的段落 (第一次副歌 / 最後一次副歌) 會對錯位置 → 每支片段留幾個候選位置, 用「同一句在原版的時間要一致」來選
可信的來源: 跟原版同一份錄音的片段 (MV)、長片的整首現場 (加上資料裡人工標的 anchors)
輸出 studio-map4.json"""
import sys, json, os
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts')); os.chdir(ROOT)
import auto_annotate as aa, peer_anchors as pa
import librosa
HERE = Path(__file__).parent
FPS = pa.FPS
m2 = json.load(open(HERE / 'studio-map2.json')); m3 = json.load(open(HERE / 'studio-map3.json'))
fl = {s['id']: s for s in json.load(open(ROOT / 'src/data/full_live.json'))['songs']}
STEPS = np.array([[1, 1], [1, 2], [2, 1]])

def pack(ct, st, step=0.5):
    grid = np.arange(ct[0], ct[-1] + 1e-6, step)
    return [[round(float(g), 2), round(float(np.interp(g, ct, st)), 2)] for g in grid]

def candidates(Q, R, k=3):
    C = 1 - Q.T @ R
    D = librosa.sequence.dtw(C=C, subseq=True, step_sizes_sigma=STEPS, backtrack=False)
    endc = D[-1, :] / Q.shape[1]
    order = np.argsort(endc); ends = []
    for e in order:
        if all(abs(e - x) > 8 * FPS for x in ends):
            ends.append(int(e))
        if len(ends) == k: break
    out = []
    for e in ends:
        a = max(0, int(e - Q.shape[1] * 1.35)); b = min(R.shape[1], e + 3)
        W = R[:, a:b]
        if W.shape[1] < Q.shape[1] * 0.6: continue
        Qw = Q[:, :W.shape[1]] if W.shape[1] < Q.shape[1] else Q
        Cw = 1 - Qw.T @ W
        try:
            _, wp = librosa.sequence.dtw(C=Cw, subseq=True, step_sizes_sigma=STEPS)
        except Exception:
            continue
        wp = wp[::-1]
        if wp[:, 0].max() >= Cw.shape[0] or wp[:, 1].max() >= Cw.shape[1]: continue
        ct = wp[:, 0] / FPS; st = (wp[:, 1] + a) / FPS
        out.append({'ct': ct, 'st': st, 'cost': float(Cw[wp[:, 0], wp[:, 1]].mean()), 'slope': float(np.polyfit(ct, st, 1)[0])})
    return out

def mono(allv):
    """每句的票分群 (2 秒內算同一群), 選一組隨句子遞增的時間, 讓得票總數最大 (重複的歌詞會有兩群票)"""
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
            ia, ta, wa = nodes[a]
            if ia < i and ta < t - 0.3 and best[a] + w > best[b]: best[b] = best[a] + w; prev[b] = a
    res = [None] * len(allv)
    if nodes:
        k = int(np.argmax(best))
        while k >= 0:
            res[nodes[k][0]] = nodes[k][1]; k = prev[k]
    return res

out = {}
for sid, d2 in m2.items():
    s = fl[sid]; n = len(s['lines']); R = pa.feat(aa.DEFAULT_AUDIO / 'ref' / f"{d2['ref']}.m4a"); dur = d2['dur']
    clips = {}; trust = [[] for _ in range(n)]
    # 可信 1: 跟原版同一份錄音
    for sh in s['shorts']:
        v = sh['v']; c = d2['clips'].get(v)
        if c and c.get('exact'):
            clips[v] = c
            off = c['path'][0][1]
            for i, t in sh.get('am', []):
                if t > 0.05: trust[i].append(t + off)
        if v == d2['ref']:
            clips[v] = {'path': [[0, 0], [dur, dur]], 'cost': 0.0, 'slope': 1.0, 'exact': True, 'live': False, 'type': sh.get('type'), 'dur': dur}
            for i, t in sh.get('am', []):
                if t > 0.05: trust[i].append(t)
    # 可信 2: 長片整首
    for k, c in m3[sid]['clips'].items():
        if c.get('long'):
            clips[k] = c
            if c.get('part'): continue
            p = np.array(c['path'])
            for sh in s['shorts']:
                if sh['v'] == k.split('#')[0]:
                    for i, t in sh.get('am', []):
                        if p[0, 0] <= t <= p[-1, 0]: trust[i].append(float(np.interp(t, p[:, 0], p[:, 1])))
    # 其他片段: 候選位置
    cands = {}
    for sh in s['shorts']:
        v = sh['v']
        if v in clips or not sh.get('am') or sh.get('long'): continue
        p = aa.DEFAULT_AUDIO / f'{v}.m4a'
        if not p.exists(): continue
        Q = pa.feat(p)
        if Q.shape[1] > R.shape[1] * 0.95: continue
        cs = candidates(Q, R)
        if cs: cands[v] = (sh, cs)
    choice = {v: 0 for v in cands}
    def votes(v, j):
        sh, cs = cands[v]; c = cs[j]
        return {i: float(np.interp(t, c['ct'], c['st'])) for i, t in sh['am'] if t > 0.05}
    lineT = [float(np.median(x)) if x else None for x in trust]
    for rnd in range(4):
        # 用目前選的候選重算每句的時間 (可信來源的票算 3 倍)
        allv = [list(x) * 3 for x in trust]
        for v, j in choice.items():
            sh, cs = cands[v]
            clear = len(cs) == 1 or cs[1]['cost'] - cs[0]['cost'] > 0.03
            if rnd == 0:
                if cs[0]['cost'] < 0.17:
                    for i, t in votes(v, 0).items(): allv[i].append(t)
                continue
            for i, t in votes(v, j).items(): allv[i].append(t)
        lineT = mono(allv)
        ch = 0
        for v, (sh, cs) in cands.items():
            best = None
            for j, c in enumerate(cs):
                vs = votes(v, j); errs = [abs(t - lineT[i]) for i, t in vs.items() if lineT[i] is not None]
                if not errs: continue
                sc = (np.median(errs) > 2.0, round(c['cost'] / 0.02), float(np.median(errs)))   # 先看位置合不合, 再看像不像
                if best is None or sc < best[0]: best = (sc, j)
            if best and best[1] != choice[v]: choice[v] = best[1]; ch += 1
        if rnd and not ch: break
    bad = 0
    for v, (sh, cs) in cands.items():
        c = cs[choice[v]]; vs = votes(v, choice[v])
        errs = [abs(t - lineT[i]) for i, t in vs.items() if lineT[i] is not None]
        err = float(np.median(errs)) if errs else None
        if err is not None and err > 2.0:
            # 候選裡沒有符合歌詞位置的: 在歌詞該在的位置附近強制對一次, 夠像就用
            offs = [lineT[i] - tt for i, tt in sh['am'] if tt > 0.05 and lineT[i] is not None]
            off0 = float(np.median(offs)); Q = pa.feat(aa.DEFAULT_AUDIO / f'{v}.m4a')
            a = max(0, int((off0 - 6) * FPS)); b = min(R.shape[1], int((off0 + Q.shape[1] / FPS + 6) * FPS))
            ok = False
            if b - a > Q.shape[1] * 0.6:
                W = R[:, a:b]; Qw = Q[:, :W.shape[1]] if W.shape[1] < Q.shape[1] else Q
                Cw = 1 - Qw.T @ W
                _, wp = librosa.sequence.dtw(C=Cw, subseq=True, step_sizes_sigma=STEPS); wp = wp[::-1]
                if wp[:, 0].max() < Cw.shape[0] and wp[:, 1].max() < Cw.shape[1]:
                    cost = float(Cw[wp[:, 0], wp[:, 1]].mean())
                    if cost <= c['cost'] + 0.05:
                        ct = wp[:, 0] / FPS; st = (wp[:, 1] + a) / FPS
                        e2 = float(np.median([abs(float(np.interp(tt, ct, st)) - lineT[i]) for i, tt in sh['am'] if tt > 0.05 and lineT[i] is not None]))
                        if e2 < err:
                            clips[v] = {'path': pack(ct, st), 'cost': round(cost, 3), 'slope': round(float(np.polyfit(ct, st, 1)[0]), 4), 'live': sh['live'], 'type': sh.get('type'), 'dur': sh['dur'],
                                        'forced': True, 'audio_best': round(c['cost'], 3), 'err': round(e2, 2)}
                            ok = e2 <= 2.0
            if ok: continue
            bad += 1
        clips[v] = {'path': pack(c['ct'], c['st']), 'cost': round(c['cost'], 3), 'slope': round(c['slope'], 4), 'live': sh['live'], 'type': sh.get('type'), 'dur': sh['dur'],
                    'cand': choice[v], 'err': None if err is None else round(err, 2)}
    known = [x for x in lineT if x is not None]
    inv = sum(1 for a, b in zip(known, known[1:]) if b < a - 0.5)
    out[sid] = {'ref': d2['ref'], 'dur': dur, 'lineT': [None if x is None else round(x, 2) for x in lineT], 'clips': clips}
    print(sid[8:].ljust(22), 'clips', len(clips), '候選改選', sum(1 for j in choice.values() if j), '位置不合', bad, '句子時間倒退', inv, '沒時間的句子', lineT.count(None), flush=True)
(HERE / 'studio-map4.json').write_text(json.dumps(out, ensure_ascii=False))
