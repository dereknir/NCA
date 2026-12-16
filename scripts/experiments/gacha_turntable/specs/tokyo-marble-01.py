"""野貓 (東京マーブル) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):
    b.inflate(k=0.85)
    b.small_bits(30, anchor=(48, 48))
