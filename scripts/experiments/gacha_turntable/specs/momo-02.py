"""毛線 (モモ) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):            # 毛線球 + 線頭
    b.lathe((14, 28, 73, 84), ax=43.5)
