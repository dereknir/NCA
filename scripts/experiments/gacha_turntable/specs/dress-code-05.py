"""口紅 (ドレスコード) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):    # 口紅 + 蓋子, 兩支都站著
    b.lathe((52, 40, 80, 95), ax=65.5); b.lathe((24, 10, 50, 95), ax=38.5)
