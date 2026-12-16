"""布娃娃 Momo (モモ) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):       # 布娃娃 Momo: 後腦勺是金髮
    b.inflate(k=0.7, backs=[(22, 6, 74, 50, '#f0d070')])
