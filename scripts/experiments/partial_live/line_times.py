"""每一句在錄音室版第幾秒開始唱、唱到第幾秒 → lines/<歌>.json

人聲軌 (Demucs) + MMS 強制對齊: 整首歌詞一次對, 句子之間放 * 吸收間奏和沒寫進歌詞的聲音, 再照人聲音量把起音 / 句尾修到真正有聲音的地方。
跟人工標過的時間 (align.py 的 lineT: MV 剪的 shorts 換算過來的最準) 比, 差太多的那幾句改用人工的。
完全沒有人工時間的句子 = 只有機器量的, 記在 wait (待確認)。

    python line_times.py [歌…]
"""
import json, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import full_live_vocals as V
CACHE = Path.home() / 'nca-audio-cache'
OUT = HERE / 'lines'; OUT.mkdir(exist_ok=True)
SONGS = json.loads((HERE / 'songs.json').read_text(encoding='utf-8'))

def emission(w):
    """整首的 MMS 輸出: 20 秒一塊, 前後各多看 2 秒再裁掉 → (格數 x 字母, 每格秒數)"""
    import torch
    fa, _, _ = V._mms()
    out = []; n = len(w); B = 20 * 16000; P = 2 * 16000; sec = 320 / 16000
    for a in range(0, n, B):
        x0 = max(0, a - P); x1 = min(n, a + B + P)
        x = w[x0:x1]
        if len(x) < 16000: x = np.pad(x, (0, 16000 - len(x)))
        with torch.inference_mode(): em, _ = fa(torch.tensor(x)[None])
        i0 = (a - x0) // 320; k = int(np.ceil((min(n, a + B) - a) / 320))
        e = em[0, i0:i0 + k]
        if e.shape[0] < k: e = torch.cat([e, e[-1:].repeat(k - e.shape[0], 1)])
        out.append(e)
    return torch.cat(out), sec

def align(em, sec, lines, ks, t0, t1):
    """em 的 [t0, t1] 秒對第 ks 句 → {句: (起, 迄, 分數)}"""
    import torch
    from torchaudio.functional import forced_align, merge_tokens
    D = V._mms()[1]
    words, owner = ['*'], [None]
    for k in ks:
        rw = V.roman(lines[k]); words += rw + ['*']; owner += [k] * len(rw) + [None]
    toks = [[D[c] for c in w] for w in words]; flat = [t for w in toks for t in w]
    a, b = int(t0 / sec), int(t1 / sec); e = em[a:b]
    if e.shape[0] < len(flat) * 1.5: return {}
    ali, sc = forced_align(e[None], torch.tensor([flat], dtype=torch.int32), blank=0)
    sp = merge_tokens(ali[0], sc[0].exp()); res = {}; i = 0
    for w, k in zip(toks, owner):
        s = sp[i:i + len(w)]; i += len(w)
        if k is None or not s: continue
        r = res.setdefault(k, [t0 + s[0].start * sec, 0.0, []]); r[1] = t0 + s[-1].end * sec; r[2] += [x.score for x in s]
    return {k: (a, b, float(np.mean(c))) for k, (a, b, c) in res.items()}

def song(sid, s):
    ref = SONGS[sid]['ref']; m = json.loads((HERE / 'map' / f'{sid}.json').read_text(encoding='utf-8'))
    p = CACHE / 'ref' / f'{ref}.m4a'
    db, _ = V.vocal_db(p); w, _ = V.stem16(p); dur = len(w) / 16000
    lines = [l['ja'] for l in s['lines']]; n = len(lines); hum = m['lineT']
    f = OUT / f'{sid}.em.npy'
    if f.exists():
        import torch; em, sec = torch.tensor(np.load(f)), 0.02
    else:
        em, sec = emission(w); np.save(f, em.numpy())
    r = align(em, sec, lines, range(n), 0.0, dur)
    # 跟人工時間差超過 1.5 秒的: 夾在前後人工時間之間重對那一小段
    diffs = [r[i][0] - hum[i] for i in range(n) if i in r and hum[i] is not None]
    voiced = db > V.VOICED_DB; F = V.FPS
    def onset(t, lo=0.35, hi=0.35):
        """t 附近真正起音的地方 (前面有 50 ms 以上沒聲音), 找不到就 None"""
        best = None
        for i in range(max(5, int((t - lo) * F)), min(len(voiced) - 8, int((t + hi) * F))):
            if voiced[i] and not voiced[i - 5:i].any() and voiced[i:i + 8].mean() > 0.7:
                if best is None or abs(i / F - t) < abs(best - t): best = i / F
        return best
    out = []
    for i in range(n):
        a = r.get(i); h = hum[i]; how = 'mms'
        t = a[0] if a else None
        if t is None or (h is not None and abs(t - h) > 1.0): t, how = h, 'hand'
        if t is None: out.append(None); continue
        o = onset(t); q = 2 if o is not None else 0
        out.append({'on': round(o if o is not None else t, 2), 'raw': round(t, 2), 'how': how, 'q': q, 'score': round(a[2], 2) if a else 0.0,
                    'mms_end': round(a[1], 2) if a and how == 'mms' else None, 'hand': h})
    for i in range(n):                                     # 句尾: MMS 的句尾往後延到換氣 (0.12 秒沒聲音), 不超過下一句
        x = out[i]
        if x is None: continue
        nx = next((out[j]['on'] for j in range(i + 1, n) if out[j]), dur)
        e = min(x['mms_end'] or x['on'] + 0.5, nx); k = int(e * F); quiet = 0
        while k < min(len(voiced), int(nx * F)):
            quiet = 0 if voiced[k] else quiet + 1
            if quiet >= 12: k -= 11; break
            k += 1
        x['off'] = round(max(e if voiced[min(len(voiced) - 1, int(e * F))] else e, min(k / F, nx)), 2)
    wait = [i for i in range(n) if hum[i] is None]
    dd = [x['on'] - x['hand'] for x in out if x and x['hand'] is not None and x['how'] == 'mms']
    ex = set(m['exact_lines']); de = [out[i]['on'] - hum[i] for i in ex if out[i] and hum[i] is not None and out[i]['how'] == 'mms']
    snd = np.flatnonzero(mix_db(p) > -45); a, b = snd[0] * 0.02, (snd[-1] + 1) * 0.02
    (OUT / f'{sid}.json').write_text(json.dumps({'ref': ref, 'dur': round(dur, 2), 'sound': [round(float(a), 2), round(float(b), 2)], 'lines': out, 'wait': wait}, ensure_ascii=False, indent=0), encoding='utf-8')
    q = lambda d: f'{len(d)} 句 中位數 {np.median(d):+.2f} 秒, 0.3 秒內 {np.mean(np.abs(np.array(d) - np.median(d)) <= 0.3) * 100:.0f}%' if d else '—'
    print(sid[8:].ljust(24), f'MMS 對人工: 全部 {q(dd)} | 同錄音的 {q(de)} | 改用人工 {[i + 1 for i in range(n) if out[i] and out[i]["how"] == "hand"]} | 待確認 {[(i + 1, out[i]["score"]) if out[i] else i + 1 for i in wait]} | 有聲音 {a:.1f}–{b:.1f}/{dur:.1f}', flush=True)

def mix_db(p):
    import subprocess
    y = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, dtype=np.float32)
    n = len(y) // 320; return 20 * np.log10(np.sqrt((y[:n * 320].reshape(n, 320) ** 2).mean(1)) + 1e-9)

if __name__ == '__main__':
    fl = {s['id']: s for s in json.load(open(ROOT / 'src/data/full_live.json', encoding='utf-8'))['songs']}
    for sid in ([f'nishina-{x}' for x in sys.argv[1:]] or list(SONGS)): song(sid, fl[sid])
