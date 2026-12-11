"""用精確對位量現在站上排法的每個接點: 兩段在原版時間軸上差多少 (正 = 少了音樂, 負 = 重複),
以及這個差距落在拍子的哪裡 (離整拍多遠)。輸出 seam-measure.json"""
import json, re, os
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
m5 = json.load(open(HERE / 'studio-map.json'))
tempos = json.load(open(HERE / 'ref-tempo.json'))
import subprocess
ROOT = HERE.parents[2]
segs = {x['id']: x['segs'] for x in json.loads(subprocess.run(['node', str(ROOT / 'scripts' / 'full_live_plan.mjs')], capture_output=True, check=True, text=True).stdout)}       # 網站原本的排法 (切點貼著人聲的那一版)

import tmap
def mapper(c, slope):
    ct, st, ft = tmap.build(c, slope)
    def S(t):
        if t < ct[0]: return float(st[0] - (ct[0] - t))
        if t > ct[-1]: return float(st[-1] + (t - ct[-1]))
        return float(np.interp(t, ct, st))
    def near(t):
        return float(np.min(np.abs(ft - t))) if len(ft) else 9e9
    return S, near

rows = []
for sid, ss in segs.items():
    C = m5[sid]['clips']; P = 60.0 / tempos[sid]; slope = tmap.song_slope(C)
    def find(v, t):
        ks = [k for k in C if k.split('#')[0] == v]
        ks.sort(key=lambda k: 0 if C[k]['path'][0][0] - 5 <= t <= C[k]['path'][-1][0] + 5 else 1)
        return C[ks[0]] if ks else None
    for a, b in zip(ss, ss[1:]):
        ca, cb = find(a['v'], a['end']), find(b['v'], b['start'])
        if not ca or not cb: continue
        Sa, na = mapper(ca, slope); Sb, nb = mapper(cb, slope)
        g = Sb(b['start']) - Sa(a['end'])
        ph = (g + P / 2) % P - P / 2
        rows.append({'id': sid, 'after': a['to'], 'g': round(g, 3), 'beat': round(P, 3), 'phase_ms': round(ph * 1000), 'precise': bool(na(a['end']) <= 3 and nb(b['start']) <= 3)})
json.dump(rows, open(HERE / 'seam-measure.json', 'w'), ensure_ascii=False, indent=0)
names = {'bugs': 'bugs', 'ランデブー': 'rendezvous', 'ヘビースモーク': 'heavy-smoke', 'ケダモノのフレンズ': 'kedamono-no-friends', '春一番': 'haru-ichiban', 'クランベリージャムをかけて': 'cranberry-jam', 'centi': 'centi', 'ダーリン': 'darling', '青藍遊泳': 'seiran-yuuei', '東京マーブル': 'tokyo-marble', 'plum': 'plum', '夜になって': 'yoru-ni-natte', '1999': '1999'}
by = {(r['id'], r['after']): r for r in rows}
for l in open(HERE / 'ratings-1.txt'):
    mm = re.match(r'\d+ (.+?) 第(\d+)句之後 → (.*)', l.strip())
    if not mm: continue
    r = by.get(('nishina-' + names[mm[1]], int(mm[2]) - 1))
    if r: print(f"{mm[1][:9]:10s} 第{int(mm[2]):2d}句後 | 差 {r['g']:+7.2f}s = {r['g'] / r['beat']:+6.2f} 拍 | 離整拍 {r['phase_ms']:+4d}ms {'' if r['precise'] else '(附近沒有精確點)'} | {mm[3][:26]}")
pr = [r for r in rows if r['precise']]
print('有精確量測的接點', len(pr), '/', len(rows), '| 離整拍 <=40ms 的', sum(abs(r['phase_ms']) <= 40 for r in pr), '| |差| <=0.1s 的', sum(abs(r['g']) <= 0.1 for r in pr))
