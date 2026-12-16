"""星象儀 (桃源郷) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):     # 星象儀: 身體旋轉體, 周圍的星光朝鏡頭
    b.lathe((18, 20, 73, 95), ax=45.5); b.billboard((0, 0, 95, 95), anchor=(45.5, 40))
