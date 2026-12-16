"""挖空的地球儀 (U+) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

ARROW = {'#6a0a14', '#c02030'}


KW = {}


def build(b):    # 挖空的地球儀: 紅色箭頭是薄片; 球 (半徑直接用球的公式, 不讀被箭頭擋到的寬) 挖掉右上前那一塊
    b.flat((40, 14, 82, 45), thick=2, colors=ARROW)
    b.lathe((18, 14, 74, 80), ax=46, top=26, bot=77, octant=(51.5,), prof=lambda y: math.sqrt(max(0, 26.2 ** 2 - (y + .5 - 51.5) ** 2)))
