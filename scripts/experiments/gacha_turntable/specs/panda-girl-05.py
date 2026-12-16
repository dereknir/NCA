"""公園單槓 (パンダガール) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 16}


def build(b):       # 公園單槓: 地上那圈是很扁的圓盤, 柱子橫槓鼓成圓柱
    b.dome((0, 78, 95, 95), cx=48, base_row=86, R=42, H=1.2, colors={'#e6e4ec', '#c4c0ce'}); b.inflate(k=1.0)
