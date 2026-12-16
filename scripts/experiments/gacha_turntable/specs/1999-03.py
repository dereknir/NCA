"""地球儀 (1999) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 14}


def build(b):           # 地球儀: 子午環 (棕色那圈)、地球、支柱、底座
    b.ring((40, 6, 82, 72), cx=48, cy=38.5, rx=29.5, ry=30, minor=1.5, colors={'#6b4a1e', '#a87a2c'})
    b.lathe((20, 14, 76, 66), ax=48); b.lathe((40, 70, 60, 80), ax=48); b.lathe((25, 81, 70, 95), ax=48, top=84, bot=87)
