"""香菸 (ヘビースモーク) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):     # 香菸 (heavy smoke)
    b.billboard((70, 0, 95, 39), anchor=(72, 40)); b.tube((0, 39, 95, 95), (7, 67), (71, 41))
