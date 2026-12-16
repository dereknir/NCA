"""人造衛星 (ランデブー) — 立體轉盤規格。方的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):       # 人造衛星: 天線、碟、太陽能板、連桿、腳、金色本體
    b.flat((48, 6, 54, 19), thick=1); b.lathe((38, 16, 64, 28), ax=51); b.flat((2, 34, 33, 62), thick=2); b.flat((65, 34, 95, 62), thick=2)
    b.flat((30, 44, 40, 52), thick=2); b.flat((62, 44, 70, 52), thick=2); b.flat((10, 64, 90, 85), thick=2); b.cabinet((38, 36, 64, 64), D=26, s=3)
