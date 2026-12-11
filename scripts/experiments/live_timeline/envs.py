"""每支片段每 20 ms 的人聲音量 (Demucs 分離的人聲軌) 和整體音量, 給切點挑選用"""
import subprocess
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
CACHE = Path.home() / 'nca-audio-cache'
VOX = CACHE          # 人聲軌: vox/<影片>.wav (整支 short), vox-long/<影片>_<歌>.npz (長片裡那首歌的一段)
HOP = 0.02; SR = 44100; N = int(SR * HOP)

def _src(v):
    for d in (CACHE, CACHE / 'long', CACHE / 'ref'):
        if (d / f'{v}.m4a').exists(): return d / f'{v}.m4a'
def _db(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    y = np.frombuffer(raw, dtype=np.float32); n = len(y) // N
    return 20 * np.log10(np.sqrt((y[:n * N].reshape(n, N) ** 2).mean(1)) + 1e-6)

class Env:
    def __init__(self, t0, voc, mix):
        n = min(len(voc), len(mix)); self.t0 = float(t0); voc = voc[:n]; self.mix = mix[:n]
        ref = np.percentile(voc, 95)
        self.act = np.clip((voc - (ref - 30)) / 15, 0, 1)       # 人聲比最大聲的地方低 30 dB 以下算沒有, 低 15 dB 以內算有
        k = int(1.0 / HOP); pad = np.pad(self.mix, k, mode='edge')
        self.rel = self.mix - np.array([np.median(pad[i:i + 2 * k + 1]) for i in range(n)])   # 比前後 1 秒的中位數高多少 dB
    def _i(self, t): return int(round((t - self.t0) / HOP))
    def a(self, t0, t1):
        """這段時間裡人聲最明顯的程度 0〜1"""
        i0, i1 = max(0, self._i(t0)), min(len(self.act), self._i(t1) + 1)
        return float(self.act[i0:i1].max()) if i1 > i0 else 0.0
    def sing(self, t0, t1):
        i0, i1 = max(0, self._i(t0)), min(len(self.act), self._i(t1) + 1)
        return float((self.act[i0:i1] > 0.5).mean()) if i1 > i0 else 0.0
    def e(self, t):
        i = self._i(t)
        return float(self.rel[i]) if 0 <= i < len(self.rel) else 0.0

_cache = {}
def get(v, sid=None, long=False):
    k = (v, sid if long else None)
    if k in _cache: return _cache[k]
    e = None
    f = VOX / 'vox-long' / (f'{v}_{sid}.npz' if long else f'{v}_nishina-short.npz')
    w = VOX / 'vox' / f'{v}.wav'
    if f.exists():
        z = np.load(f); e = Env(z['t0'], z['voc_db'], z['mix_db'])
    elif not long and w.exists() and _src(v):
        e = Env(0.0, _db(w), _db(_src(v)))
    _cache[k] = e
    return e
