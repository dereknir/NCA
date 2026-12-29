"""歌詞重複的段落 (同樣的字唱兩三次): 每支片段標的是哪一次 vs 聲音其實是哪一次
證據分兩種:
  確定: 片段跟原版是同一份錄音 (MV 等), 或跟長片某一段是同一場錄音 → 位置是量出來的
  推測: 只能比「放在哪一次比較像」(chroma DTW 距離), 差距夠大才列
輸出 repeat-audit.json

    python repeat_audit.py [歌…]     指定歌 (id 去掉 nishina-) 就只重算那幾首, 其他歌沿用檔案裡的"""
import sys, json, os, re
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts')); os.chdir(ROOT)
import auto_annotate as aa, peer_anchors as pa
import librosa
HERE = Path(__file__).parent
FPS = pa.FPS
m4 = json.load(open(HERE / 'studio-map.json'))
fl = {s['id']: s for s in json.load(open(ROOT / 'src/data/full_live.json'))['songs']}
plan_now = {}
import subprocess
for x in json.loads(subprocess.run(['node', str(ROOT / 'scripts' / 'full_live_plan.mjs')], capture_output=True, check=True, text=True).stdout):
    plan_now[x['id']] = x['segs']
STEPS = np.array([[1, 1], [1, 2], [2, 1]])
norm = lambda x: re.sub(r'[\s　]+', '', x)
from rapidfuzz import fuzz
same = lambda a, b: a == b or (len(a) >= 6 and fuzz.ratio(a, b) >= 88)

def win_cost(Q, R, off0, pad=5.0):
    a = max(0, int((off0 - pad) * FPS)); b = min(R.shape[1], int((off0 + Q.shape[1] / FPS + pad) * FPS))
    if b - a < Q.shape[1] * 0.7: return None
    W = R[:, a:b]; Qw = Q[:, :W.shape[1]] if W.shape[1] < Q.shape[1] else Q
    C = 1 - Qw.T @ W
    try:
        _, wp = librosa.sequence.dtw(C=C, subseq=True, step_sizes_sigma=STEPS)
    except Exception:
        return None
    if wp[:, 0].max() >= C.shape[0] or wp[:, 1].max() >= C.shape[1]: return None
    return float(C[wp[:, 0], wp[:, 1]].mean())

only = set(sys.argv[1:])
out = json.loads((HERE / 'repeat-audit.json').read_text(encoding='utf-8')) if only else {}
stats = {'amb': 0, 'truth': 0, 'truth_wrong': 0, 'audio_agree': 0, 'audio_checked': 0}
for sid, d in m4.items():
    if only and sid[8:] not in only: continue
    s = fl[sid]; lines = [norm(l['ja']) for l in s['lines']]; n = len(lines); lineT = d['lineT']
    R = pa.feat(aa.DEFAULT_AUDIO / 'ref' / f"{d['ref']}.m4a")
    longs = []
    for k, c in d['clips'].items():
        if c.get('long') and not c.get('part'):
            Lf = np.load(aa.DEFAULT_AUDIO / 'long' / 'feat' / f'{k}.npy'); p = np.array(c['path'])
            a = max(0, int((p[0, 0] - 20) * FPS)); b = min(Lf.shape[1], int((p[-1, 0] + 20) * FPS))
            longs.append((k, Lf[:, a:b], a / FPS, p))
    used = {(g['v'], g['from'], g['to']) for g in plan_now.get(sid, [])}
    rows = []
    for sh in s['shorts']:
        v = sh['v']
        if sh.get('long') or not sh.get('am') or v == d['ref']: continue
        p = aa.DEFAULT_AUDIO / f'{v}.m4a'
        if not p.exists(): continue
        lab = [(i, t) for i, t in sh['am'] if t > 0.05] or list(sh['am'])
        idx = [i for i, _ in lab]
        shifts = [dd for dd in range(-n, n) if all(0 <= i + dd < n and same(lines[i + dd], lines[i]) for i in idx) and any(lineT[i + dd] is not None for i in idx)]
        if len(shifts) < 2 or 0 not in shifts: continue
        stats['amb'] += 1
        Q = pa.feat(p)
        def err(pos, dd):
            e = [abs(x - lineT[i + dd]) for (i, _), x in zip(lab, pos) if lineT[i + dd] is not None]
            return float(np.median(e)) if e else 9e9
        truth = None; src = None
        c = d['clips'].get(v)
        if c and c.get('exact'):
            off = c['path'][0][1]; pos = [t + off for _, t in lab]; src = '跟原版同一份錄音'
            truth = min(shifts, key=lambda dd: err(pos, dd))
            if err(pos, truth) > 2.5: truth = None
        else:
            for k, Lw, a0, path in longs:
                off, sim = pa.match(Q, Lw)
                if sim >= 0.95:
                    pos = [float(np.interp(t + off + a0, path[:, 0], path[:, 1])) for _, t in lab]
                    t2 = min(shifts, key=lambda dd: err(pos, dd))
                    if err(pos, t2) <= 2.5: truth = t2; src = f'跟長片 {k} 是同一場錄音 (相似度 {sim:.2f})'
                    break
        costs = {}
        if not (c and c.get('exact')):
            for dd in shifts:
                offs = [lineT[i + dd] - t for i, t in lab if lineT[i + dd] is not None]
                cc = win_cost(Q, R, float(np.median(offs)))
                if cc is not None: costs[dd] = round(cc, 3)
        audio = min(costs, key=costs.get) if costs else None
        margin = round(sorted(costs.values())[1] - sorted(costs.values())[0], 3) if len(costs) >= 2 else None
        if truth is not None:
            stats['truth'] += 1
            if truth != 0: stats['truth_wrong'] += 1
            if audio is not None:
                stats['audio_checked'] += 1; stats['audio_agree'] += int(audio == truth)
        rows.append({'v': v, 'lines': [idx[0], idx[-1]], 'shifts': shifts, 'truth': truth, 'src': src, 'costs': costs, 'audio': audio, 'margin': margin,
                     'live': sh['live'], 'type': sh.get('type'), 'inPlan': any(u[0] == v for u in used), 'title': sh['title'][:40]})
    out[sid] = rows
    w = [r for r in rows if r['truth'] not in (None, 0)]
    print(sid[8:].ljust(22), '歌詞重複、位置有兩種以上可能的片段', len(rows), '| 量得出位置的', sum(r['truth'] is not None for r in rows), '其中標的不是聲音那一次', len(w), flush=True)
(HERE / 'repeat-audit.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(stats)
