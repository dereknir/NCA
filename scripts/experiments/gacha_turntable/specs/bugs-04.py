"""金屬球棒 (bugs) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):             # 金屬球棒: 沿著斜的軸
    b.tube((0, 0, 95, 95), (10.5, 91.5), (84.5, 11.5))
