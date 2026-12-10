"""每支長片裡有哪些歌、在第幾秒: 原版每 10 秒取一段 20 秒, 在長片裡找最像的位置; 連續好幾段位移一致 = 這首歌在那裡"""
import sys, json, os
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts')); os.chdir(ROOT)
import auto_annotate as aa, peer_anchors as pa
HERE = Path(__file__).parent
FPS = pa.FPS
refs = json.load(open(ROOT / 'scripts/experiments/audio_ref/reference_tracks.json'))
LONG = aa.DEFAULT_AUDIO / 'long'
LF = LONG / 'feat'; LF.mkdir(exist_ok=True)
import librosa

def feat(p):
    f = LF / (p.stem + '.npy')
    if f.exists(): return np.load(f)
    y, _ = aa.load_16k(p)
    c = librosa.feature.chroma_stft(y=y, sr=pa.SR, n_fft=4096, hop_length=pa.HOP)
    n = np.linalg.norm(c, axis=0, keepdims=True)
    c = np.where(n > 1e-6, c / np.maximum(n, 1e-6), 0).astype(np.float32)
    np.save(f, c); return c

def slide(q, r):
    """q 在 r 裡每個位置的平均 cosine (q 完整落在 r 內)"""
    Nq, Nr = q.shape[1], r.shape[1]
    L = 1 << int(np.ceil(np.log2(Nq + Nr)))
    full = np.fft.irfft((np.fft.rfft(q[:, ::-1], L, axis=1) * np.fft.rfft(r, L, axis=1)).sum(0), L)[Nq - 1:Nr]
    return full / Nq

out = {}
W, STEP = int(20 * FPS), int(10 * FPS)
for p in sorted(LONG.glob('*.m4a')):
    L_ = feat(p); ld = L_.shape[1] / FPS
    found = []
    for sid, vs in refs.items():
        if not vs: continue
        rp = aa.DEFAULT_AUDIO / 'ref' / f'{vs[0]}.m4a'
        if not rp.exists() or L_.shape[1] < W + 10: continue
        R = pa.feat(rp)
        hits = []
        for k in range(0, R.shape[1] - W, STEP):
            s = slide(R[:, k:k + W], L_)
            i = int(np.argmax(s))
            hits.append((k / FPS, i / FPS - k / FPS, float(s[i])))   # (原版秒, 位移, 相似度)
        good = [h for h in hits if h[2] >= 0.80]
        if len(good) < 4: continue
        offs = np.array([h[1] for h in good])
        med = np.median(offs)
        near = [h for h in good if abs(h[1] - med) < 12]
        if len(near) >= max(4, len(hits) * 0.3):
            found.append({'song': sid, 'off': round(float(np.median([h[1] for h in near])), 2), 'n': len(near), 'of': len(hits),
                          'sim': round(float(np.mean([h[2] for h in near])), 3), 'from': round(min(h[0] for h in near), 1), 'to': round(max(h[0] for h in near) + 20, 1),
                          'drift': round(float(near[-1][1] - near[0][1]), 2)})
    found.sort(key=lambda x: x['off'])
    out[p.stem] = {'dur': round(ld, 1), 'songs': found}
    print(p.stem, f'{ld:.0f}s', flush=True)
    for x in found:
        print(f"   {x['song'][8:]:24s} 長片 {x['off']:7.1f}s 起 | 對到 {x['n']}/{x['of']} 段 sim {x['sim']} 原版 {x['from']}–{x['to']}s 漂移 {x['drift']}", flush=True)
(HERE / 'long-songs.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))
