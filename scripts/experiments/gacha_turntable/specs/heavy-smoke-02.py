"""菸灰缸 (ヘビースモーク) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 10}


def build(b):         # 菸灰缸: 煙朝鏡頭
    b.billboard((18, 28, 32, 50), anchor=(25, 51)); b.lathe((0, 50, 95, 95), ax=47.5, top=57, bot=75)
