"""水窪 (輪廻) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 22}


def build(b):          # 水窪: 雨絲朝鏡頭, 水窪平放
    b.small_bits(30, anchor=(48, 40)); b.dome((0, 0, 95, 95), cx=48, base_row=58, R=42, H=1)
