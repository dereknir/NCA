"""「Je t'aime」氣球吊牌 (婀娜婀娜) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):         # Je t'aime 氣球: 臉只畫在正面, 背面是素的藍; 線、吊牌
    b.lathe((20, 0, 76, 66), ax=48, hidden='#4a7ae8'); b.flat((30, 66, 66, 75), thick=1); b.flat((18, 76, 82, 95), thick=3, hidden='#c8f07a')
