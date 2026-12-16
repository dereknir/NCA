"""火腿吐司 (クランベリージャムをかけて) — 立體轉盤規格。

一片直立的白吐司 (厚 5 格)，正面貼一片粉紅火腿 (厚 2 格，凸出吐司正面)。
- 吐司: 正面照原圖；背面是同一圈吐司邊 (#c88a4a + 內側 #e8d0a0 淺邊) 圍著白色吐司心，
  位置取原圖鏡到背面的那一格，所以邊的寬窄跟正面一致；火腿那塊在背面換成吐司心白色。
  四周側面 (吐司的厚度) 全是吐司邊色。
- 火腿: 單獨一片 flat，往前凸 2 格，側面用火腿邊的深粉 #d87a80，轉到側面看得到火腿厚度。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict()

PINK = {'#f0a0a8', '#d87a80', '#fbd0d4'}
CRUST, EDGE, WHITE = '#c88a4a', '#e8d0a0', '#f4e4c0'


def build(b):
    T = 5                                                            # 吐司厚度
    # 火腿: 先認領粉紅色, 放在吐司正面之前 (Z = Zc+2.5 .. Zc+4.5)
    b.flat((0, 0, 95, 95), thick=2, zoff=T / 2 + 1, colors=PINK, hidden='#d87a80')

    # 吐司: 用整個輪廓 (含火腿後面) 長出厚度, 免得背面破一個洞
    full = b.mask.copy()
    rest = b.take((0, 0, 95, 95))
    ysp, xsp = b._ysp(0.0)
    xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    inside = np.zeros(b.X.shape, bool); inside[ok] = full[yi[ok], xi[ok]]
    vox = inside & (np.abs(b.Z - b.Zc) <= T / 2)

    def bread_back(X, Y, Z, n):
        if abs(n[2]) < .5:                                           # 側面 = 吐司邊
            return CRUST
        sx, sy = b.to_spr(X, Y, 2 * b.Zc - Z)                        # 鏡到正面那一格
        x, y = int(math.floor(sx)), int(math.floor(sy))
        if not (0 <= x < 96 and 0 <= y < 96) or not full[y, x]:
            return CRUST
        c = hexat(b.a, x, y)
        if c in ('#c88a4a', '#a06830'): return CRUST
        if c == EDGE: return EDGE
        return WHITE                                                 # 火腿、吐司心 → 白

    b.add('flat', rest, vox, zc=b.Zc, hidden=bread_back)
    b.claimed[:] = True
