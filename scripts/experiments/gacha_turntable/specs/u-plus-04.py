"""馬蹄形磁鐵 (U+) — 立體轉盤規格。U 字本體有實在的厚度 (臂寬 15 格, 厚 11 格)"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict()

# 本體色: 亮線、細節歸回底色 (側面、頂面、內弧只用平塗色)
BODY = {'#c02030': '#c02030', '#f06070': '#c02030',
        '#2a4ab0': '#2a4ab0', '#6a8ae0': '#2a4ab0',
        '#c8ccd2': '#c8ccd2', '#ffffff': '#c8ccd2', '#8a8a98': '#c8ccd2', '#8a8494': '#c8ccd2'}


def build(b):
    # 原圖每格的本體色, 外框線那幾格不算
    ys, xs = np.nonzero(b.mask)
    pts = [(x, y, BODY[hexat(b.a, x, y)]) for y, x in zip(ys, xs) if y <= 87 and hexat(b.a, x, y) in BODY]
    PX = np.array([p[0] for p in pts], float); PY = np.array([p[1] for p in pts], float)
    PC = [p[2] for p in pts]
    zc = b.Zc

    def hid(X, Y, Z, n):
        if abs(n[2]) >= .7:                   # 背面: 鏡像正面 (紅藍左右對調, 跟真的磁鐵一樣)
            sx, sy = b.to_spr(X, Y, 2 * zc - Z)
            return b.sample(sx, sy, b.mask)
        # 側面、頂面、內弧、極面: 取原圖最近那格的本體色 (不帶外框線、亮線)
        sx, sy = b.to_spr(X, Y, zc)
        k = int(np.argmin((PX + .5 - sx) ** 2 + (PY + .5 - sy) ** 2))
        return PC[k]

    # 本體: 整個 U 字往後長出固定厚度
    b.flat((0, 0, 95, 87), thick=11, hidden=hid)
    # 兩極下面的磁力小線: 朝著鏡頭的小圖, 不做成立著的薄片
    b.billboard((0, 88, 47, 95), anchor=(28, 87))
    b.billboard((48, 88, 95, 95), anchor=(68, 87))
    b.clip_to_sprite()                       # 0° 時頂面不冒出原圖輪廓
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
