"""木框窗 (ホットミルク) — 立體轉盤規格。

實體: 一扇牆上的木框格子窗, 約 76 寬 × 78 高, 窗框深 12 格。
- 外框 (#4a3020 + 描邊): 一圈 12 格深的木框, 中間是開口。
- 玻璃 (綠色樹林那片): 2 格厚, 在窗框正中間的深度; 窗櫺 (#2a2420/#6a4a30) 4 格厚, 從玻璃兩面凸出。
- 窗台 (#8a6440): 比窗框寬、18 格深, 往前多凸出 6 格、往後凸出 2 格。
- 背面 = 另一面的窗框: 木框、窗櫺、玻璃左右對稱, 用鏡像 (透過玻璃看到的樹林糊成一片, 沒有字)。
"""
import math
from parts import *
from paintkit import *

KW = dict(phi=0)          # 掛在牆上的窗, 平視; 厚的窗框才不會在第 0 格露出頂面


def side(col):
    """朝左右上下的面 (窗框的厚度、內側) 是木頭本色; 朝前後的面照原圖鏡像"""
    def f(X, Y, Z, n):
        if abs(n[2]) < .7: return col
        return None
    return f


def build(b):
    b.flat((16, 14, 79, 81), thick=4, colors={'#2a2420', '#6a4a30'}, hidden=side('#6a4a30'))   # 窗櫺
    b.flat((16, 14, 79, 81), thick=2, hidden='mirror')                                  # 玻璃
    b.flat((10, 8, 85, 85), thick=12, hidden=side('#4a3020'))                                  # 外框
    b.flat((6, 86, 89, 90), thick=18, zoff=2, hidden=side('#8a6440'))                          # 窗台
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
