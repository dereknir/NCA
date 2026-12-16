"""毛毯 (ホットミルク) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):        # 毛毯: 兩捲橫躺
    b.tube((0, 42, 95, 59), (7, 50.5), (86, 50.5)); b.tube((0, 60, 95, 95), (2, 73), (90, 73))
