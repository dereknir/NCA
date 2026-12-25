"""響度 (ITU-R BS.1770 的 K 加權 + 門檻), 還有 YouTube 播放時自己會調小多少"""
import subprocess
from functools import lru_cache
from pathlib import Path
import numpy as np
from scipy.signal import lfilter
SR = 48000
CACHE = Path.home() / 'nca-audio-cache'
YT_REF = -14.0        # YouTube 把比這個大聲的影片調小到這個響度, 比較小聲的不動
def path(v): return next(p for p in (CACHE / 'ref' / f'{v}.m4a', CACHE / f'{v}.m4a') if p.exists())
def read(p): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, dtype=np.float32).reshape(-1, 2)
def mono(p): return read(p).mean(1)
@lru_cache(maxsize=24)
def kw(v):
    """K 加權之後每 0.1 秒的能量 (兩聲道相加)"""
    y = read(path(v)).astype(np.float64)
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585], y, axis=0)
    y = lfilter([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621], y, axis=0)
    n = SR // 10; k = len(y) // n
    return (y[:k * n].reshape(k, n, 2) ** 2).mean(1).sum(1)
def _gated(e):
    if len(e) < 4: return -0.691 + 10 * np.log10(e.mean() + 1e-12)
    b = np.convolve(e, np.ones(4) / 4, mode='valid'); L = -0.691 + 10 * np.log10(b + 1e-12); k = L > -70
    if not k.any(): return -70.0
    g = -0.691 + 10 * np.log10(b[k].mean()) - 10; k &= L > g
    return float(-0.691 + 10 * np.log10(b[k].mean()))
def loud(v, a=0.0, b=None):
    e = kw(v); i = max(0, int(round(a * 10))); j = len(e) if b is None else min(len(e), int(round(b * 10)))
    return _gated(e[i:max(j, i + 1)])
def norm(v): return -max(0.0, loud(v) - YT_REF)
