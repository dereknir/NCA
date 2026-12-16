"""啤酒杯 (ねこぜ) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):        # 啤酒杯 + 把手
    b.ring((62, 36, 80, 72), cx=69.5, cy=54.5, rx=5.5, ry=12.5, minor=1.4); b.lathe((14, 15, 63, 90), ax=41.5)
