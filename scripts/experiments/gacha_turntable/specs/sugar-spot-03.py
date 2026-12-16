"""頭戴式放大鏡 (シュガースポット) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):
    b.inflate(k=1.0)
    b.small_bits(30, anchor=(48, 48))
