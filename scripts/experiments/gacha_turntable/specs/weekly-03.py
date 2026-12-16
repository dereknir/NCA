"""澆花壺（人造小雨） (weekly) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):
    b.inflate(k=0.8)
    b.small_bits(30, anchor=(48, 48))
