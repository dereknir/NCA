"""每支影片在網站上播出來比錄音室版大聲多少 → data/full_live_loudness.json (scripts/build_full_live.py 併成每首歌的 lv)

換段的時候音量不能跳。每支影片的收音、混音不一樣大聲, YouTube 播放時自己又會把比 -14 LUFS 大聲的影片調小到 -14 (小聲的不動),
所以比的是「YouTube 調過之後」的音量, 而且跟錄音室版的同一段音樂比: 音樂一樣, 比出來的才是收音和混音的差, 不是那一段本來就比較安靜。
  lv = (這支影片的響度 + YouTube 調的量) − (錄音室版同一段的響度 + YouTube 調的量)      單位 dB; 錄音室版自己是 0
  shorts 量整支; 長片只量這首歌的那一段 (YouTube 調的量照整支長片算, 它是整支一起調的)。
量法跟留席同一套 (../partial_live/loudness.py, 跟 YouTube 自己的數字核對過); 長片將近一小時, 這裡分塊讀。
每段實際調小多少在排的時候才算 (src/lib/fullLive.ts 的 level(): 同一首歌裡大聲的往小聲的靠, 只能調小), 所以排法變了不用重量,
備用的排法 (時間軸過期、某支影片播不了) 也是同一份。這裡只在出現沒量過的影片時補量: 一首歌量它所有的 shorts、補段用的長片和錄音室版。
gains() / played() 是同一條規則, 給本機接音檔用 (tl_render.py): 接出來的音檔要跟網站播的一樣大聲, 不另外調齊。

    python tl_loud.py [--all]     只量還沒量過的影片; --all 全部重量。tl_export.py 最後會自己跑一次
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.signal import lfilter
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent / 'partial_live'))
import loudness as LD
import tmap
OUT = ROOT / 'data' / 'full_live_loudness.json'
DROP, CAP = 3.0, 9.0      # 跟 src/lib/fullLive.ts 的 LV_DROP / LV_CAP 一樣, 兩邊要一起改
N = LD.SR // 10

def src(v):
    for d in (LD.CACHE, LD.CACHE / 'long', LD.CACHE / 'ref'):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
_kw = {}
def kw(v):
    """K 加權之後每 0.1 秒的能量 (= loudness.kw, 一次讀一分鐘); 沒有音檔 → None"""
    if v not in _kw:
        p = src(v); e = []
        if p is not None:
            pr = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '2', '-ar', str(LD.SR), '-f', 'f32le', '-'], stdout=subprocess.PIPE)
            z1 = np.zeros((2, 2)); z2 = np.zeros((2, 2))
            while raw := pr.stdout.read(N * 8 * 600):
                y = np.frombuffer(raw[:len(raw) // 8 * 8], dtype=np.float32).reshape(-1, 2).astype(np.float64)
                y, z1 = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585], y, axis=0, zi=z1)
                y, z2 = lfilter([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621], y, axis=0, zi=z2)
                k = len(y) // N
                if k: e.append((y[:k * N].reshape(k, N, 2) ** 2).mean(1).sum(1))
            pr.wait()
        _kw[v] = np.concatenate(e) if e else None
    return _kw[v]
def loud(v, a=0.0, b=None):
    e = kw(v); i = max(0, int(round(a * 10))); j = len(e) if b is None else min(len(e), int(round(b * 10)))
    return LD._gated(e[i:max(j, i + 1)])
def norm(v):
    """YouTube 播這支影片時自己調的量 (≤ 0)"""
    return -max(0.0, loud(v) - LD.YT_REF)

def level(v, c, ref, sound, slope):
    """這支影片的 lv。c = studio-map.json 裡它的對位 (沒有就整支跟錄音室版有聲音的範圍比); sound = 錄音室版有聲音的範圍"""
    if v == ref: return 0.0
    if kw(v) is None or kw(ref) is None: return None
    a, b = 0.0, len(kw(v)) / 10; sa, sb = sound
    if c:
        if c.get('long'): a, b = c['path'][0][0], c['path'][-1][0]
        ct, st, _ = tmap.build(c, slope)
        S = lambda t: float(st[0] - (ct[0] - t) if t < ct[0] else st[-1] + (t - ct[-1]) if t > ct[-1] else np.interp(t, ct, st))
        x0, x1 = max(S(a), 0.0), min(S(b), len(kw(ref)) / 10)
        if x1 - x0 >= 3: sa, sb = x0, x1
    return (loud(v, a, b) + norm(v)) - (loud(ref, sa, sb) + norm(ref))

def gains(lv):
    """一串段落各自的 lv (沒量到的是 None) → 每段要調幾 dB (≤ 0)。規則和理由見 fullLive.ts 的 level()"""
    known = sorted(x for x in lv if x is not None)
    if not known: return [0.0] * len(lv)
    mid = float(np.median(known)); low = max(known[0], mid - DROP)
    return [max(-CAP, min(0.0, low - (mid if x is None else x))) for x in lv]
def played(sid, vs):
    """這首歌照這些影片的順序播, 每段在網站上比原始音檔小幾 dB: YouTube 自己調的 + 我調的"""
    lv = json.loads(OUT.read_text(encoding='utf-8'))['songs'].get(sid, {}) if OUT.exists() else {}
    return [norm(v) + g for v, g in zip(vs, gains([lv.get(v) for v in vs]))]

def update(redo=False):
    m = json.load(open(HERE / 'studio-map.json')); snd = json.load(open(HERE / 'ref-sound.json'))
    tl = json.load(open(ROOT / 'data' / 'full_live_timeline.json'))['songs']
    fl = {s['id']: s for s in json.load(open(ROOT / 'src' / 'data' / 'full_live.json'))['songs']}
    old = json.loads(OUT.read_text(encoding='utf-8'))['songs'] if OUT.exists() else {}
    out = {}; new = 0; miss = []
    for sid in sorted(tl):
        d = m[sid]; ref = d['ref']; slope = tmap.song_slope(d['clips']); got = {}
        for v in sorted({s['v'] for s in fl[sid]['shorts']} | set(d['clips']) | {g['v'] for g in tl[sid]['segs']} | {ref}):
            x = old.get(sid, {}).get(v) if not redo else None
            if x is None:
                x = level(v, d['clips'].get(v), ref, snd[sid], slope)
                if x is None:
                    miss.append(v)
                    if v in old.get(sid, {}): got[v] = old[sid][v]      # 音檔不在這台: 留著原本量到的
                    continue
                x = round(x, 1) + 0.0; new += 1
            got[v] = x
        out[sid] = got
    doc = "每支影片在網站上播出來比錄音室版大聲幾 dB (scripts/experiments/live_timeline/tl_loud.py 量的, 不要手改)。YouTube 自己會調的已經算進去; 每段實際調小多少由 src/lib/fullLive.ts 的 level() 在排的時候算。"
    lines = ['{', f'  "_doc": {json.dumps(doc, ensure_ascii=False)},', '  "songs": {']
    lines += [f'    {json.dumps(sid)}: {json.dumps(out[sid], ensure_ascii=False, separators=(",", ":"))}{"," if k < len(out) - 1 else ""}' for k, sid in enumerate(out)]
    lines += ['  }', '}']
    OUT.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print(f"✓ data/full_live_loudness.json: {len(out)} 首, {sum(len(x) for x in out.values())} 支影片 (這次量了 {new} 支)" + (f"; 沒有音檔、沒量到: {' '.join(sorted(set(miss)))}" if miss else ''))

if __name__ == '__main__':
    update('--all' in sys.argv)
