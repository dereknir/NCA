"""空啤酒瓶與啤酒罐 (真白) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):         # 空啤酒瓶與啤酒罐: 兩支站著的瓶子、一罐、一支躺著
    b.lathe((8, 15, 26, 90), ax=17.5); b.lathe((26, 20, 44, 90), ax=35.5); b.lathe((58, 40, 84, 75), ax=70.5)
    b.tube((43, 76, 95, 95), (44.5, 82), (93.5, 79))
