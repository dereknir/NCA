"""每個接點前後轉成文字, 跟歌詞比, 看有沒有掉字 (只當提示: 唱歌的辨識本來就常聽錯, 所以同一個地方也轉一次錄音室版當對照)

一次聽不出來 (前面有空檔時辨識會亂猜) 就換成帶伴奏的、換長一點短一點的範圍再聽, 取最像的一次。

    python check.py [--sung] [歌…]     → final/<歌>.words.json; 前面有 ? 的 = 接點那份比對照差很多
    --sung: 只抽查切在有人在唱的地方、或 arrange.py 有記問題的接點 (掉字只會發生在這些地方)
"""
import json, sys
from functools import lru_cache
from pathlib import Path
import numpy as np
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import full_live_vocals as V
import align as AL
from cuts import J, TL
from render import plans
WIN = 6.5; SR = 16000
TRY = [('人聲', 6.5, 6.5), ('混音', 6.5, 6.5), ('人聲', 1.5, 9.0)]

@lru_cache(8)
def sound(v, kind):
    y = V.stem16(AL.src(v))[0] if kind == '人聲' else decode_audio(str(AL.src(v)), sampling_rate=SR); return y / (np.sqrt((y ** 2).mean()) + 1e-6) * 0.05
def piece(v, a, b, kind): return sound(v, kind)[int(max(0, a) * SR):int(b * SR)]
def around(segs, i, kind, before, after):
    """接點 i (第 i-1 段接第 i 段) 前後幾秒"""
    out = []; need = before; k = i - 1
    while need > 0 and k >= 0: s = segs[k]; a = max(s['start'], s['end'] - need); out.insert(0, piece(s['v'], a, s['end'], kind)); need -= s['end'] - a; k -= 1
    need = after; k = i
    while need > 0 and k < len(segs):
        s = segs[k]; b = min(s['end'], s['start'] + need)
        if s.get('pause'): out.append(np.zeros(int(s['pause'] * SR), np.float32))
        out.append(piece(s['v'], s['start'], b, kind)); need -= b - s['start']; k += 1
    return np.concatenate(out).astype(np.float32)

if __name__ == '__main__':
    from rapidfuzz.distance import LCSseq
    W = WhisperModel('large-v3', device='cpu', compute_type='int8', cpu_threads=8)
    def hear(y):
        s, _ = W.transcribe(np.concatenate([y, np.zeros(SR // 2, np.float32)]), language='ja', beam_size=3, condition_on_previous_text=False, temperature=0.0, max_new_tokens=110)
        return ' '.join(x.text.strip() for x in s)
    rom = lambda t: ''.join(V.roman(t))                # 比的是歌詞有幾成照順序出現在聽到的字裡
    sung = '--sung' in sys.argv; only = [x for x in sys.argv[1:] if x != '--sung']; T = J(TL, {})['songs']
    for p in plans():
        x = p['id'][8:]
        if only and x not in only: continue
        t = T[p['id']]; segs = p['segs']; ref = t['ref']['v']; at = t['at']; L = json.loads((HERE / 'lines' / f"{p['id']}.json").read_text(encoding='utf-8'))['lines']; fin = J(HERE / 'final' / f"{p['id']}.json", {}); res = []
        for r in fin['joins']:
            if sung and max(r['sing_at']) < 0.6 and str(r['i']) not in fin['flags']: continue
            i, tau = r['i'], r['tau']; a, b = tau - WIN, tau + WIN
            ks = [k for k in range(len(at)) if at[k] >= a - 0.3 and L[k]['off'] <= b + 0.3]; ks = sorted(set(ks) | {k for k in (r['after'], r['before']) if k is not None})
            want = [p['lines'][k]['ja'] for k in ks]; e = {'i': i, 'tau': tau, 'lines': [k + 1 for k in ks]}
            q = rom(' '.join(want)); m = lambda z: round(LCSseq.similarity(q, rom(z)) / max(1, len(q)), 2); best = {}
            for kind, x0, x1 in TRY:
                for who, y in (('got', lambda: around(segs, i, kind, x0, x1)), ('studio', lambda: piece(ref, tau - x0, tau + x1, kind))):
                    if best.get(who, (0,))[0] >= 0.85 or best.get('got', (0,))[0] >= 0.85: continue       # 接點那份聽得清楚就不用對照
                    h = hear(y()); best[who] = max(best.get(who, (0.0, '')), (m(h), h))
                if best['got'][0] >= 0.85 or best['got'][0] >= best['studio'][0] >= 0.6: break
            (e['sim'], h), (e['sim_studio'], h0) = best['got'], best.get('studio', (None, '')); e.update(want=' / '.join(want), got=h, studio=h0); res.append(e)
            print(f"{'?' if e['sim'] < (e['sim_studio'] or 0) - 0.12 else ' '} {x} {i} @{tau:.1f} 接點 {e['sim']:.2f} 錄音室版 {e['sim_studio']} | 歌詞 {e['want']} | 聽到 {h} | 錄音室版聽到 {h0}", flush=True)
        (HERE / 'final' / f"{p['id']}.words.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding='utf-8')
