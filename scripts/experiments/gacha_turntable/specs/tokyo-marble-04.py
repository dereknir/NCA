"""大理石紋彈珠 (東京マーブル) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):          # 大理石紋彈珠
    b.lathe((0, 0, 95, 95), ax=47.5)
