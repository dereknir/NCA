"""白色圓矮桌 (ワンルーム) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 13}


def build(b):     # 白色圓矮桌: 桌板 (圓盤) + 四隻腳 (前兩隻在前面、後兩隻在後面, 往上伸進桌板)
    zf = 8
    b.lathe((14, 69, 23, 95), ax=18.5, zoff=zf, top=60); b.lathe((72, 69, 81, 95), ax=76.5, zoff=zf, top=60)
    b.lathe((32, 69, 40, 95), ax=36, zoff=-zf, top=60); b.lathe((56, 69, 64, 95), ax=60, zoff=-zf, top=60)
    b.lathe((0, 40, 95, 68), ax=48, top=56, bot=62)
