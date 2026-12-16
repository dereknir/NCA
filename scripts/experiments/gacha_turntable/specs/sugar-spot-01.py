"""帶斑點的香蕉 (シュガースポット) — 立體轉盤規格。
整串鼓起來, 但每根香蕉照它從果柄張開的角度往前、往後錯開 (上面那根往後、下面那根往前),
轉到 90° 時看得到一把張開的香蕉, 不是一片。"""
import math
import numpy as np
from parts import *
from paintkit import *
from flat import local_max

KW = {}

HUB = (28.0, 30.0)          # 果柄跟香蕉接起來的地方 (原圖座標)
TH0, TH1 = 8.0, 82.0        # 最上面那根、最左下那根香蕉的方向 (度, 從右邊往下量)
SLOPE = 0.36                # 離果柄每一格往前/後錯開多少


def fan_zoff(x, y):
    """這一格原圖像素在立體裡要往前 (+) 或往後 (−) 錯開幾格"""
    dx, dy = x + .5 - HUB[0], y + .5 - HUB[1]
    r = math.hypot(dx, dy)
    if dx < 0 and dy < 0: return 0.0                      # 果柄: 留在中間
    th = math.degrees(math.atan2(dy, dx))
    t = min(1.0, max(0.0, (th - TH0) / (TH1 - TH0)))
    return r * SLOPE * (2 * t - 1)


def back_fn(b, m, zc):
    """朝後的面: 對這一層的中心鏡像, 從整串香蕉取色 (不是只從這一層), 斑點才不會被拉成長條"""
    def f(X, Y, Z, n):
        if n[2] > 0: return None
        return b.sample(*b.to_spr(X, Y, 2 * zc - Z), m, r=2)
    return f


def build(b):
    m = b.take((0, 0, 95, 95))
    # 跟 inflate 一樣的鼓起厚度
    d = dist_inside(m)
    R = np.zeros_like(d)
    for r in range(1, int(np.ceil(d.max())) + 1):
        Mr = np.where((d > r - 1) & (d <= r), d, 0)
        if Mr.any(): R = np.maximum(R, local_max(Mr, r))
    R = np.where(m, np.maximum(R, d), 0)
    h = np.clip(0.7 * np.sqrt(np.maximum(0, d * (2 * R - d))), 0, 30)
    h = np.where(m, np.maximum(h, 0.6), 0)
    lev = np.zeros((96, 96), int)
    for y, x in zip(*np.nonzero(m)): lev[y, x] = int(round(fan_zoff(x, y)))
    for L in sorted(set(lev[m].tolist())):
        mk = m & (lev == L)
        hl = np.where(mk, h, 0)
        ysp, xsp = b._ysp(L)
        xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        H = np.zeros(b.X.shape); H[ok] = hl[yi[ok], xi[ok]]
        zc = b.Zc + L
        vox = (H > 0) & (np.abs(b.Z - zc) <= H)
        b.add('inflate', mk, vox, zc=zc, hidden=back_fn(b, m, zc), backs=[])
    b.clip_to_sprite()                                    # 往後錯開的香蕉在 0° 會從上緣冒出來, 修掉
    b.small_bits(30, anchor=(48, 48))
