"""口紅 (plum) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):   # 口紅 (黑金) + 躺著的蓋子
    b.tube((50, 70, 95, 95), (52.5, 80.5), (87.5, 80.5)); b.lathe((24, 10, 50, 95), ax=38.5)
