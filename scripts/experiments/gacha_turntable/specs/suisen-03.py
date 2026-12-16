"""香菸 (水仙) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):     # 香菸 (水仙)
    b.billboard((68, 0, 95, 42), anchor=(75, 44)); b.tube((0, 40, 95, 95), (14, 78), (76, 44))
