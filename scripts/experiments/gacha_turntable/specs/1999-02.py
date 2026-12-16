"""哈密瓜汽水 (1999) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 14}


def build(b):      # 哈密瓜汽水: 吸管、櫻桃梗、櫻桃、杯身、杯腳、底座
    b.tube((58, 0, 67, 22), (64, 3), (61, 23)); b.flat((48, 6, 56, 15), thick=1); b.lathe((41, 16, 55, 22), ax=48.5)
    b.lathe((25, 23, 71, 68), ax=48.5, top=27); b.lathe((40, 69, 56, 80), ax=48.5); b.lathe((28, 81, 68, 92), ax=48.5, bot=85)
