"""第三版: (1) 對壞的短片改成整首原版都找 (2) 長片裡的整首現場也對上原版時間軸
輸出 studio-map3.json; 長片的 key 是 '<v>' (path 用長片的絕對秒數), 另外記 long: True"""
import sys, json, os
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts')); os.chdir(ROOT)
import auto_annotate as aa, peer_anchors as pa
import librosa
HERE = Path(__file__).parent
FPS = pa.FPS
m = json.load(open(HERE / 'studio-map2.json'))
longs = json.load(open(HERE / 'long-songs.json'))
fl = {s['id']: s for s in json.load(open(ROOT / 'src/data/full_live.json'))['songs']}
STEPS = np.array([[1, 1], [1, 2], [2, 1]])

def dtw(Q, W):
    C = 1 - Q.T @ W
    D, wp = librosa.sequence.dtw(C=C, subseq=True, step_sizes_sigma=STEPS)
    wp = wp[::-1]
    return wp, float(C[wp[:, 0], wp[:, 1]].mean())

def pack(ct, st, step=0.5):
    grid = np.arange(ct[0], ct[-1] + 1e-6, step)
    return [[round(float(g), 2), round(float(np.interp(g, ct, st)), 2)] for g in grid]

for sid, d in m.items():
    R = pa.feat(aa.DEFAULT_AUDIO / 'ref' / f"{d['ref']}.m4a")
    sl = np.median([c['slope'] for c in d['clips'].values() if c['live']])
    fixed = 0
    for v, c in d['clips'].items():
        if c.get('exact') or (c['cost'] < 0.17 and abs(c['slope'] - sl) < 0.04):
            continue
        Q = pa.feat(aa.DEFAULT_AUDIO / f'{v}.m4a')
        if Q.shape[1] * 1.0 > R.shape[1]:
            continue
        wp, cost = dtw(Q, R)
        ct = wp[:, 0] / FPS; st = wp[:, 1] / FPS
        slope = float(np.polyfit(ct, st, 1)[0])
        if cost < c['cost'] - 0.02:
            c.update(path=pack(ct, st), cost=round(cost, 3), slope=round(slope, 4), refit=True); fixed += 1
    # 長片: 原版整首當 query, 在長片的那一段裡找 (降一半解析度省記憶體)
    nl = 0
    for lv, info in longs.items():
        for x in info['songs']:
            if x['song'] != sid:
                continue
            Lf = np.load(aa.DEFAULT_AUDIO / 'long' / 'feat' / f'{lv}.npy')
            a = max(0, int((x['off'] - 40) * FPS)); b = min(Lf.shape[1], int((x['off'] + d['dur'] + 60) * FPS))
            W = Lf[:, a:b:2]; Q = R[:, ::2]
            if W.shape[1] < Q.shape[1] * 0.9:
                Q = Q[:, :int(W.shape[1] * 0.9)]
            wp, cost = dtw(Q, W)
            st = wp[:, 0] * 2 / FPS; lt = (wp[:, 1] * 2 + a) / FPS       # 原版秒, 長片秒
            # 以長片時間為自變數 (要單調): 同一個長片時間取原版時間的平均
            u, idx = np.unique(np.round(lt, 3), return_index=True)
            lt_u = lt[idx]; st_u = st[idx]
            d['clips'][lv] = {'path': pack(lt_u, st_u), 'cost': round(cost, 3), 'slope': round(float(np.polyfit(lt_u, st_u, 1)[0]), 4), 'live': True, 'type': 'live', 'long': True,
                              'dur': info['dur'], 'win': [round(float(lt_u[0]), 2), round(float(lt_u[-1]), 2)]}
            nl += 1
    # 資料裡已經標過、但上面沒找到的長片 (速度跟原版不一樣的): 用人工 anchors 定位置
    for sh in fl[sid]['shorts']:
        v = sh['v']
        if not sh.get('long') or v in d['clips'] or not (aa.DEFAULT_AUDIO / 'long' / 'feat' / f'{v}.npy').exists():
            continue
        Lf = np.load(aa.DEFAULT_AUDIO / 'long' / 'feat' / f'{v}.npy')
        t0 = min(t for _, t in sh['am']); t1 = sh.get('end', max(t for _, t in sh['am']) + 20)
        a = max(0, int((t0 - 5) * FPS)); b = min(Lf.shape[1], int((t1 + 5) * FPS))
        Q = Lf[:, a:b]
        wp, cost = dtw(Q, R)
        ct = (wp[:, 0] + a) / FPS; st = wp[:, 1] / FPS
        key = v if v not in d['clips'] else f'{v}#{int(t0)}'
        d['clips'][key] = {'path': pack(ct, st), 'cost': round(cost, 3), 'slope': round(float(np.polyfit(ct, st, 1)[0]), 4), 'live': sh['live'], 'type': sh.get('type'), 'long': True, 'part': True,
                           'dur': sh['dur'], 'win': [round(float(ct[0]), 2), round(float(ct[-1]), 2)]}
        nl += 1
    # fTqOzhiUQ9A 之類剛下載的短片
    print(sid[8:].ljust(22), '重對', fixed, '長片', nl, [(k, c['cost'], c['slope'], c.get('win')) for k, c in d['clips'].items() if c.get('long')], flush=True)
(HERE / 'studio-map3.json').write_text(json.dumps(m, ensure_ascii=False))
