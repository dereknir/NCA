"""睫毛膏 (ドレスコード) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):         # 睫毛膏
    b.tube((0, 0, 95, 95), (9, 89.5), (90, 13))
