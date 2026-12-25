"""每一句在錄音室版第幾秒開始唱、唱到第幾秒 → lines/<歌>.json

有人工時間的句子 (align.py 的 lineT, shorts 的標記換算過來的): 在那附近的人聲軌 (Demucs) 上找真正起音的地方。
完全沒有人工時間的句子: MMS 強制對齊, 夾在前後有時間的句子中間對, 句子之間放 * 吸收間奏和沒寫進歌詞的聲音。只有機器量的, 記在 wait (待確認)。
每首會把有人工時間的句子藏起來用同一套量一次, 看差多少。

    python line_times.py [歌…]
"""
import json, re, sys, unicodedata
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

def same(a, b):
    from rapidfuzz import fuzz
    return a == b or fuzz.ratio(' '.join(V.roman(a)), ' '.join(V.roman(b))) >= 80

def song(sid, s):
    ref = SONGS[sid]['ref']; m = json.loads((HERE / 'map' / f'{sid}.json').read_text(encoding='utf-8'))
    p = CACHE / 'ref' / f'{ref}.m4a'
    db, _ = V.vocal_db(p); w, _ = V.stem16(p); dur = len(w) / 16000
    lines = [l['ja'] for l in s['lines']]; n = len(lines); hum = m['lineT']; F = V.FPS; voiced = db > V.VOICED_DB
    f = OUT / f'{sid}.em.npy'
    if f.exists():
        import torch; em, sec = torch.tensor(np.load(f)), 0.02
    else:
        em, sec = emission(w); np.save(f, em.numpy())
    snd = np.flatnonzero(mix_db(p) > -45); s0, s1 = float(snd[0] * 0.02), float((snd[-1] + 1) * 0.02)
    whole = align(em, sec, lines, range(n), 0.0, dur)                       # 整首一次對: 只拿來當參考和檢查
    # 有人工時間的: 在那附近找真正起音的地方 (跟完整 Live 量 shorts 用同一套)
    hand = {i: t for i, t in enumerate(hum) if t is not None}
    on = {o[0]: (o[1], o[3]) for o in V.measure({'am': sorted(hand.items()), 'dur': dur}, 4.0, True, p)['on']} if hand else {}
    on = {i: x for i, x in on.items() if abs(x[0] - hand[i]) <= 0.85}
    def snap(t, lo=0.35, hi=0.35):
        """t 附近前面有 50 ms 以上沒聲音的起音, 找不到就 None"""
        best = None
        for i in range(max(5, int((t - lo) * F)), min(len(voiced) - 8, int((t + hi) * F))):
            if voiced[i] and not voiced[i - 5:i].any() and voiced[i:i + 8].mean() > 0.7 and (best is None or abs(i / F - t) < abs(best - t)): best = i / F
        return best
    # 沒有人工時間的: 夾在前後有時間的句子中間, 只對那一段
    wait = [i for i in range(n) if i not in on]; T = {i: x[0] for i, x in on.items()}; Q = {i: x[1] for i, x in on.items()}; score = {}
    i = 0
    while i < len(wait):
        j = i
        while j + 1 < len(wait) and wait[j + 1] == wait[j] + 1: j += 1
        a, b = wait[i], wait[j]; t0 = max(0.0, T[a - 1] - 0.2) if a - 1 in T else 0.0; t1 = T[b + 1] + 0.05 if b + 1 in T else dur
        r = align(em, sec, lines, ([a - 1] if a - 1 in T else []) + list(range(a, b + 1)), t0, t1)
        for k in range(a, b + 1):
            if k not in r: continue
            o = snap(r[k][0]); T[k] = o if o is not None else r[k][0]; Q[k] = 2 if o is not None else 0; score[k] = r[k][2]
        i = j + 1
    # 同樣的歌詞在別的地方有人工時間的 (副歌): 錄音室版自己跟自己比, 找到同一段音樂的位置, 照抄那邊的時間 — 拖長音的句子 MMS 對不準
    import peer_anchors as pa
    R = pa.feat(p); copied = {}; last = 0.0
    i = 0
    while i < len(wait):
        j = i
        while j + 1 < len(wait) and wait[j + 1] == wait[j] + 1: j += 1
        a, b = wait[i], wait[j]; lo = T[a - 1] if a - 1 in on else s0; hi = T[b + 1] if b + 1 in on else s1; k = a
        while k <= b:
            best = None
            for c in range(n):
                q = 0
                while k + q <= b and c + q < n and c + q in on and same(lines[c + q], lines[k + q]): q += 1
                if not q: continue
                x0 = max(0.0, on[c][0] - 0.5); x1 = min(on.get(c + q, (on[c + q - 1][0] + 6, 0))[0], on[c + q - 1][0] + 8)
                Qc = R[:, int(x0 * pa.FPS):int(x1 * pa.FPS)]; w0 = max(0, int((max(lo - 1, last)) * pa.FPS)); Wd = R[:, w0:int((hi + 1) * pa.FPS)]
                if Qc.shape[1] < pa.MIN_OV * pa.FPS or Wd.shape[1] < Qc.shape[1]: continue
                sims = [(float((Qc * Wd[:, z:z + Qc.shape[1]]).sum(0).mean()), z) for z in range(Wd.shape[1] - Qc.shape[1] + 1)]; sim, z = max(sims)
                sh = (z + w0) / pa.FPS - int(x0 * pa.FPS) / pa.FPS
                if sim >= (0.78 if x1 - x0 >= 10 else 0.85) and (best is None or (q, sim) > best[:2]): best = (q, sim, sh, c)
            if best:
                q, sim, sh, c = best
                for z in range(q):
                    t = on[c + z][0] + sh; o = snap(t, 0.25, 0.25); copied[k + z] = (round(o if o is not None else t, 2), round(sim, 2), c + z + 1, round(float(T[k + z]), 2) if k + z in T else None)
                last = copied[k + q - 1][0] + 0.5; k += q
            else: k += 1
        i = j + 1
    for k, (t, sim, c, old) in copied.items(): T[k] = t; Q[k] = 1
    # 語音辨識聽到的 (hear.py): 沒有照抄的句子, 字對得上就在聽到的位置附近再對一次 — 沒什麼旋律的念白 MMS 會對錯地方
    f = OUT / f'{sid}.asr.json'; heard = {}
    if f.exists():
        from rapidfuzz import fuzz
        txt = lambda z: re.sub(r'[\W_]', '', unicodedata.normalize('NFKC', z)).lower()
        A = [(t, c) for t, x in json.loads(f.read_text(encoding='utf-8')) for c in txt(x)]; pos = 0.0
        for k in wait:
            if k in copied: continue
            lo = max(pos, T.get(k - 1, 0.0) + 0.3); hi = next((T[j] for j in range(k + 1, n) if j in on), s1); W = [x for x in A if lo <= x[0] < hi]; q = txt(lines[k])
            if len(q) < 4 or len(W) < 4: continue
            r = max(((fuzz.ratio(q, ''.join(c for _, c in W[z:z + len(q)])) + fuzz.ratio(q[:4], ''.join(c for _, c in W[z:z + 4])), z) for z in range(len(W) - 3)), default=(0, 0))
            if r[0] < 130: continue
            t = W[r[1]][0]
            # 聽到的秒數本身會差到 2 秒 (前面有空檔時): 只拿來圈範圍, 在那附近再用 MMS 對一次
            m2 = align(em, sec, lines, [k], max(lo - 0.3, t - 1.2), min(hi, max(t + 6.0, t + 2 * (T[k + 1] - T[k]) if T.get(k + 1) and T.get(k) else 0))).get(k); twin = any(same(lines[k], lines[j]) for j in range(max(0, k - 3), min(n, k + 4)) if j != k)
            if not m2 or m2[2] < 0.3 or twin or (k in T and (abs(m2[0] - T[k]) <= 0.5 or m2[2] < score.get(k, 0) - 0.15)): pos = max(pos, T.get(k, 0)); continue
            o = snap(m2[0]); o = o if o is not None else m2[0]; heard[k + 1] = (round(T[k], 2) if k in T else None, round(o, 2), round(m2[2], 2), round(t, 2)); T[k] = o; Q[k] = 1; pos = o
    # 句尾: 只對這一句, 再往後延到換氣 (0.12 秒沒聲音), 不超過下一句起音
    out = []
    for k in range(n):
        if T.get(k) is None: out.append(None); continue
        nx = next((T[j] for j in range(k + 1, n) if j in T and T[j] > T[k]), s1); r = align(em, sec, lines, [k], max(0.0, T[k] - 0.25), min(dur, nx + 0.05)).get(k)
        e = min(max(r[1] if r else T[k] + 0.6, T[k] + 0.3), nx); x = int(e * F); q = 0
        if x < len(voiced) and voiced[x]:
            while x < min(len(voiced), int(nx * F)):
                q = 0 if voiced[x] else q + 1
                if q >= 12: x -= 11; break
                x += 1
            e = min(x / F, nx)
        # 停了 0.5 秒以上之後只剩一點點聲音 (下一句的弱起、和聲): 唱到停的地方為止
        g0 = None; i = int((T[k] + 0.3) * F)
        while i < int(e * F):
            if voiced[i]: i += 1; continue
            j = i
            while j < min(len(voiced), int(e * F)) and not voiced[j]: j += 1
            if j - i >= 0.5 * F and voiced[j:int(e * F)].sum() < 0.45 * F: g0 = i; break
            i = j
        if g0 is not None: e = g0 / F
        out.append({'on': round(float(T[k]), 2), 'off': round(float(e), 2), 'q': int(Q[k]), 'score': round(float(r[2]), 2) if r else 0.0, 'hand': hand.get(k), 'whole': round(float(whole[k][0]), 2) if k in whole else None})
    # 檢查 1: 藏起人工時間, 用同一套機器做法量, 看差多少 (= 待確認的句子大概有多準)
    err = []
    ks = sorted(on)
    for a, b, c in zip(ks, ks[1:], ks[2:]):
        if c - a != 2 or (a in score or b in score or c in score): continue
        r = align(em, sec, lines, [a, b], max(0.0, T[a] - 0.2), T[c] + 0.05)
        if b in r: o = snap(r[b][0]); err.append((o if o is not None else r[b][0]) - T[b])
    err = np.array(err); wait = [k for k in range(n) if hum[k] is None]
    back = [k + 1 for k in range(1, n) if out[k] and out[k - 1] and out[k]['on'] <= out[k - 1]['on']]
    (OUT / f'{sid}.json').write_text(json.dumps({'ref': ref, 'dur': round(dur, 2), 'sound': [round(s0, 2), round(s1, 2)], 'lines': out, 'wait': wait,
        'check': {'n': len(err), 'median_ms': round(float(np.median(err)) * 1000) if len(err) else None, 'within_300ms': round(float((np.abs(err) <= 0.3).mean()), 2) if len(err) else None}}, ensure_ascii=False, indent=0, default=float), encoding='utf-8')
    print(sid[8:].ljust(24), f'機器量 vs 人工 (藏起來測): {len(err)} 句, 中位數 {np.median(err) * 1000:+.0f} ms, 0.3 秒內 {(np.abs(err) <= 0.3).mean() * 100:.0f}%' if len(err) else '沒得測',
          f'| 待確認 {[(k + 1, out[k]["on"], round(score.get(k, 0), 2)) if out[k] else k + 1 for k in wait]} | 照抄重複段落 (句, 秒, 相似, 來源句, MMS 量的) {[(k + 1, *x) for k, x in copied.items()]} | 照聽到的位置重對 (原本, 現在, 分數, 聽到的) {heard} | 時間倒退 {back} | 有聲音 {s0:.1f}–{s1:.1f}/{dur:.1f}', flush=True)

def mix_db(p):
    import subprocess
    y = np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout, dtype=np.float32)
    n = len(y) // 320; return 20 * np.log10(np.sqrt((y[:n * 320].reshape(n, 320) ** 2).mean(1)) + 1e-9)

if __name__ == '__main__':
    fl = {s['id']: s for s in json.load(open(ROOT / 'src/data/full_live.json', encoding='utf-8'))['songs']}
    for sid in ([f'nishina-{x}' for x in sys.argv[1:]] or list(SONGS)): song(sid, fl[sid])
