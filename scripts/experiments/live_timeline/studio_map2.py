"""第二版: 原版每句的時間先用「跟原版同一份錄音的片段」(MV 等, 互相關 ≥0.95) 的人工 anchors 定, 再用現場片段的共識補, 最後才用轉寫。
輸出 studio-map2.json"""
import sys, json, os
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts'))
os.chdir(ROOT)
import auto_annotate as aa
import peer_anchors as pa
import librosa

HERE = Path(__file__).parent
FPS = pa.FPS
old = json.load(open(HERE / 'studio-map.json'))
fl = {s['id']: s for s in json.load(open(ROOT / 'src/data/full_live.json'))['songs']}
out = {}

def dtw_map(Q, R, off0, pad=8.0):
    qd = Q.shape[1] / FPS
    a = max(0, int((off0 - pad) * FPS)); b = min(R.shape[1], int((off0 + qd + pad) * FPS))
    if b - a < Q.shape[1] * 0.5:
        return None
    W = R[:, a:b]
    if W.shape[1] < Q.shape[1]:
        Q = Q[:, :W.shape[1]]
    C = 1 - Q.T @ W
    D, wp = librosa.sequence.dtw(C=C, subseq=True, step_sizes_sigma=np.array([[1, 1], [1, 2], [2, 1]]))
    wp = wp[::-1]
    ct = wp[:, 0] / FPS; st = (wp[:, 1] + a) / FPS
    return ct, st, float(C[wp[:, 0], wp[:, 1]].mean()), float(np.polyfit(ct, st, 1)[0])

for sid, d in old.items():
    s = fl[sid]; n = len(s['lines'])
    R = pa.feat(aa.DEFAULT_AUDIO / 'ref' / f"{d['ref']}.m4a")
    feats = {}
    for sh in s['shorts']:
        p = aa.DEFAULT_AUDIO / f"{sh['v']}.m4a"
        if sh.get('am') and p.exists():
            feats[sh['v']] = pa.feat(p)
    # 1. 同一份錄音的片段 → 精確位移
    exact = {}
    votes = [[] for _ in range(n)]
    for sh in s['shorts']:
        if sh['v'] not in feats or sh['live']:
            continue
        off, sim = pa.match(feats[sh['v']], R)
        if sim >= 0.95:
            exact[sh['v']] = (off, sim)
            for i, t in sh['am']:
                if t > 0.05:            # 0 秒的 anchor 常是半句, 不拿來定時間
                    votes[i].append(t + off)
    lineT = [float(np.median(v)) if v else None for v in votes]
    src = ['mv' if v else None for v in votes]
    tr = d['lineT']
    # 轉寫的時間只在跟 mv 的時間不衝突時補 (夾在前後已知的句子之間)
    def fill(cand, tag):
        for i in range(n):
            if lineT[i] is None and cand[i] is not None:
                lo = max((lineT[j] for j in range(i) if lineT[j] is not None), default=-1)
                hi = min((lineT[j] for j in range(i + 1, n) if lineT[j] is not None), default=1e9)
                if lo + 0.5 < cand[i] < hi - 0.5:
                    lineT[i] = cand[i]; src[i] = tag
    clips = {}
    for rnd in range(2):
        base = list(lineT)
        if rnd == 0:
            tmp = list(lineT)
            for i in range(n):
                if tmp[i] is None and tr[i] is not None and d['src'][i] != 'est':
                    lo = max((tmp[j] for j in range(i) if tmp[j] is not None), default=-1)
                    hi = min((tmp[j] for j in range(i + 1, n) if tmp[j] is not None), default=1e9)
                    if lo + 0.5 < tr[i] < hi - 0.5:
                        tmp[i] = tr[i]
            base = tmp
        lv = [[] for _ in range(n)]
        for sh in s['shorts']:
            v = sh['v']
            if v not in feats:
                continue
            if v in exact:
                off = exact[v][0]; qd = feats[v].shape[1] / FPS
                clips[v] = {'path': [[0, round(off, 2)], [round(qd, 2), round(off + qd, 2)]], 'cost': 0.0, 'slope': 1.0, 'exact': True, 'live': False, 'type': sh.get('type'), 'dur': sh['dur']}
                continue
            offs = [base[i] - t for i, t in sh['am'] if base[i] is not None]
            if not offs:
                continue
            r = dtw_map(feats[v], R, float(np.median(offs)))
            if r is None:
                continue
            ct, st, cost, slope = r
            grid = np.arange(0, ct[-1] + 1e-6, 0.5)
            clips[v] = {'path': [[round(float(g), 2), round(float(np.interp(g, ct, st)), 2)] for g in grid], 'cost': round(cost, 3), 'slope': round(slope, 4),
                        'live': sh['live'], 'type': sh.get('type'), 'dur': sh['dur']}
            if sh['live'] and cost < 0.16:
                for i, t in sh['am']:
                    if t > 0.05:
                        lv[i].append(float(np.interp(t, ct, st)))
        if rnd == 0:
            # 現場片段的共識補上 mv 沒有的句子
            cons = [float(np.median(v)) if len(v) >= 1 else None for v in lv]
            fill(cons, 'live')
            fill([tr[i] if d['src'][i] != 'est' else None for i in range(n)], 'asr')
    sl = [c['slope'] for c in clips.values() if c['live']]; co = [c['cost'] for c in clips.values() if c['live']]
    out[sid] = {'ref': d['ref'], 'dur': d['dur'], 'lineT': [None if x is None else round(x, 2) for x in lineT], 'src': src, 'clips': clips}
    print(sid.replace('nishina-', '').ljust(22), 'exact', len(exact), 'live', len(sl), 'slope med', round(float(np.median(sl)), 4), 'p10-90', np.round(np.percentile(sl, [10, 90]), 3),
          'cost med', round(float(np.median(co)), 3), 'lineT src', {k: src.count(k) for k in set(src)}, flush=True)
(HERE / 'studio-map2.json').write_text(json.dumps(out, ensure_ascii=False))
