"""萬花筒 (わをん) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):    # 萬花筒 + 旁邊那片看出去的圖案
    b.flat((56, 50, 90, 85), thick=2); b.tube((0, 28, 60, 82), (5, 76), (57, 31))
