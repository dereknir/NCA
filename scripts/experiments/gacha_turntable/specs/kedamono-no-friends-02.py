"""圓眼大毛獸 (ケダモノのフレンズ) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):        # 圓眼大毛獸: 背面是灰毛
    b.inflate(k=1.0, hidden='#5a5550', cap=40)
