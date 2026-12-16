"""玻璃紙包的紅花束 (サンタガール) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):
    b.inflate(k=0.6)
    b.small_bits(30, anchor=(48, 48))
