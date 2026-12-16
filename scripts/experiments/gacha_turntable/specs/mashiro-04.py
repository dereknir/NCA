"""紅褐色小果實 (真白) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):           # 紅褐色小果實: 葉子和梗是薄片
    b.flat((44, 10, 66, 26), thick=1); b.lathe((20, 26, 75, 80), ax=47.5)
