"""分離人聲 (htdemucs) → 16 kHz 人聲軌 + 每 20 ms 的人聲音量 (dB), 放 ~/nca-audio-cache/vox-long/<影片>_<歌 | nishina-short | nishina-ref>.npz / .wav
切點挑選 (envs.py) 用: 不切在人聲上、補進來的段落頭尾要落在沒在唱的地方。要 demucs + torch (另外的環境), 一分鐘的聲音大約跑 20 秒。

    python vox_long.py          長片裡每首歌的那一段、原版、排法用到但還沒有人聲軌的 shorts; 做過的跳過
"""
import json, subprocess, sys, time
from pathlib import Path
import numpy as np
import torch, soundfile as sf
from demucs.apply import apply_model
from demucs.pretrained import get_model
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
CACHE = Path.home() / 'nca-audio-cache'
OUT = CACHE / 'vox-long'; OUT.mkdir(exist_ok=True)
def src(v):
    for d in (CACHE / 'long', CACHE, CACHE / 'ref'):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
def dur_of(v):
    return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(src(v))], capture_output=True, text=True).stdout.strip())
m = json.load(open(HERE / 'studio-map.json'))
need = []
for sid, d in m.items():
    for key, c in d['clips'].items():
        if c.get('long') and not c.get('part'): need.append([key.split('#')[0], sid, [c['path'][0][0] - 14, c['path'][-1][0] + 14]])
    if not (OUT / f"{d['ref']}_nishina-short.npz").exists(): need.append([d['ref'], 'nishina-ref', [0, d['dur']]])
base = json.loads(subprocess.run(['node', str(ROOT / 'scripts' / 'full_live_plan.mjs')], capture_output=True, check=True, text=True).stdout)
for x in base:
    for g in x['segs']:
        if not g['long'] and not (CACHE / 'vox' / f"{g['v']}.wav").exists() and src(g['v']): need.append([g['v'], 'nishina-short', [0, dur_of(g['v'])]])
torch.set_num_threads(8)
model = get_model('htdemucs'); model.eval(); sr = model.samplerate
dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
for v, sid, (a, b) in need:
    f = OUT / f'{v}_{sid}.npz'
    if f.exists(): continue
    a = max(0.0, a); t0 = time.time()
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{a:.3f}', '-t', f'{b - a:.3f}', '-i', str(src(v)), '-ac', '2', '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).T.copy()
    global_dev = dev
    with torch.no_grad():
        try:
            out = apply_model(model, torch.tensor(x)[None], device=global_dev, shifts=0, split=True, overlap=0.25, progress=False)[0]
        except Exception as e:
            print('mps 失敗, 改用 cpu:', str(e)[:80], flush=True); dev = 'cpu'
            out = apply_model(model, torch.tensor(x)[None], device='cpu', shifts=0, split=True, overlap=0.25, progress=False)[0]
    voc = out[model.sources.index('vocals')].mean(0).cpu().numpy()
    hop = int(sr * 0.02); n = len(voc) // hop
    db = 20 * np.log10(np.sqrt((voc[:n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-6)
    mix = x.mean(0); mdb = 20 * np.log10(np.sqrt((mix[:n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-6)
    np.savez(f, t0=a, hop=0.02, voc_db=db.astype(np.float32), mix_db=mdb.astype(np.float32))
    import torchaudio
    sf.write(OUT / f'{v}_{sid}.wav', torchaudio.functional.resample(torch.tensor(voc), sr, 16000).numpy(), 16000, subtype='PCM_16')
    print(f'{v} {sid[8:]} {b - a:.0f}s → {time.time() - t0:.0f}s ({dev})', flush=True)
print('完成', len(need))
