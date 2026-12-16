"""檸檬調酒杯 (It's a piece of cake) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):         # 檸檬調酒杯: 高球杯 (杯緣一片檸檬) + 雞尾酒杯
    b.flat((30, 30, 42, 41), thick=1); b.lathe((10, 30, 42, 90), ax=25); b.lathe((48, 38, 90, 90), ax=68)
