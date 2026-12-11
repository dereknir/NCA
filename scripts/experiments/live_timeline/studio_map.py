"""把每支現場片段對到原版 (參考音訊) 的時間軸: 片段第 t 秒 = 原版第幾秒
1. 原版每一句的開始時間: 整首轉寫 + 歌詞對齊 (full_align)
2. 片段的人工 anchors 給出大概位置 → 在那附近做 chroma 的 subsequence DTW
輸出 map1.json: {song: {ref, dur, lineT[], clips: {v: {path[[clip_t, studio_t]...], cost, slope, off}}}}
"""
import sys, json, os
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts')); sys.path.insert(0, str(ROOT / 'scripts/experiments/audio_ref'))
os.chdir(ROOT)
import auto_annotate as aa
import peer_anchors as pa
import full_align as fa
import librosa

OUT = Path(__file__).parent / 'map1.json'
FPS = pa.FPS
refs = json.load(open(ROOT / 'scripts/experiments/audio_ref/reference_tracks.json'))
cache = json.loads((aa.DEFAULT_AUDIO / 'ref' / 'ref_transcripts.json').read_text())
fl = json.load(open(ROOT / 'src/data/full_live.json'))
import subprocess
counts = {x['id'] for x in json.loads(subprocess.run(['node', str(ROOT / 'scripts' / 'full_live_plan.mjs')], capture_output=True, check=True, text=True).stdout)}       # 現在排得出完整版的歌
songs = aa.load_songs()
out = json.loads(OUT.read_text()) if OUT.exists() else {}

for s in fl['songs']:
    sid = s['id']
    if sid not in counts or sid in out:
        continue
    v = refs[sid][0]
    c = cache[v]; tr = dict(c['qwen']); tr['alt'] = c.get('alt')
    lineT, src = fa.align_song(songs[sid], tr)
    R = pa.feat(aa.DEFAULT_AUDIO / 'ref' / f'{v}.m4a')
    dur = R.shape[1] / FPS
    clips = {}
    for sh in s['shorts']:
        if not sh.get('am'):
            continue
        p = aa.DEFAULT_AUDIO / f"{sh['v']}.m4a"
        if not p.exists():
            continue
        Q = pa.feat(p)
        offs = [lineT[i] - t for i, t in sh['am'] if i < len(lineT) and lineT[i] is not None]
        if not offs:
            continue
        off0 = float(np.median(offs))
        qd = Q.shape[1] / FPS
        a = max(0, int((off0 - 10) * FPS)); b = min(R.shape[1], int((off0 + qd + 10) * FPS))
        if b - a < Q.shape[1] * 0.5:
            continue
        W = R[:, a:b]
        if W.shape[1] < Q.shape[1]:
            # 片段比原版剩下的還長 (片段尾巴超出原版): 只對前面那一段
            Q = Q[:, :W.shape[1]]
        C = 1 - Q.T @ W
        try:
            D, wp = librosa.sequence.dtw(C=C, subseq=True, step_sizes_sigma=np.array([[1, 1], [1, 2], [2, 1]]))
        except Exception as e:
            print(sid, sh['v'], 'dtw fail', e, flush=True); continue
        wp = wp[::-1]
        ct = wp[:, 0] / FPS; st = (wp[:, 1] + a) / FPS
        cost = float(C[wp[:, 0], wp[:, 1]].mean())
        slope = float(np.polyfit(ct, st, 1)[0])
        grid = np.arange(0, ct[-1] + 1e-6, 0.5)
        path = [[round(float(g), 2), round(float(np.interp(g, ct, st)), 2)] for g in grid]
        clips[sh['v']] = {'path': path, 'cost': round(cost, 3), 'slope': round(slope, 4), 'off0': round(off0, 2),
                          'live': sh['live'], 'type': sh.get('type'), 'dur': sh['dur']}
    out[sid] = {'ref': v, 'dur': round(dur, 2), 'lineT': [None if x is None else round(x, 2) for x in lineT], 'src': src, 'clips': clips}
    OUT.write_text(json.dumps(out, ensure_ascii=False))
    sl = [c_['slope'] for c_ in clips.values() if c_['live']]
    co = [c_['cost'] for c_ in clips.values() if c_['live']]
    print(sid, 'clips', len(clips), 'live slope med', round(float(np.median(sl)), 4) if sl else None, 'p10-p90', np.round(np.percentile(sl, [10, 90]), 4) if sl else None,
          'cost med', round(float(np.median(co)), 3) if co else None, 'est lines', sum(x == 'est' for x in src), flush=True)
