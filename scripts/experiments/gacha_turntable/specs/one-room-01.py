"""可口可樂 (ワンルーム) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):            # 可樂瓶
    b.lathe((0, 0, 95, 95), ax=48)
