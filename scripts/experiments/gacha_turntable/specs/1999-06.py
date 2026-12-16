"""手持煙火 (1999) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 18}


def build(b):        # 手持煙火: 火花朝鏡頭, 紅色筒子, 沙堆
    b.billboard((0, 0, 95, 50), anchor=(47, 50), colors={'#e2b75a', '#fff1a8', '#f0913a'})
    b.dome((0, 70, 95, 95), cx=48, base_row=84, R=28, H=4, colors={'#e6cf98', '#d6b483', '#c9a46a'}); b.lathe((38, 46, 58, 80), ax=47.5)
    b.small_bits(30, anchor=(47, 40))
