"""鏟子 (スローモーション) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

BLADE = {'#3a2818', '#3a3e44', '#6a7078', '#c8ccd2', '#9aa0a8', '#5a4030'}


KW = {}


def build(b):          # 鏟子: 鏟面是薄片, 木柄是棒子
    b.flat((0, 45, 50, 95), thick=2, colors=BLADE); b.tube((36, 0, 95, 62))
