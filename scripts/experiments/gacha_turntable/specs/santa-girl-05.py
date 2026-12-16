"""階梯教室長桌 (サンタガール) — 立體轉盤規格。方的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):   # 階梯教室長桌: 一層一層往後退
    for (y0, y1, t, z) in ((8, 26, 14, -30), (26, 34, 10, -20), (34, 48, 14, -10), (48, 56, 10, 0), (56, 68, 14, 10), (68, 95, 14, 22)):
        b.flat((0, y0, 95, y1), thick=t, zoff=z, hidden='body')
