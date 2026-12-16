"""打火機 (水仙) — 立體轉盤規格。方的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):         # 打火機: 火焰朝鏡頭; 金屬頭、機身
    b.billboard((28, 0, 68, 25), anchor=(46, 26)); b.flat((30, 24, 64, 40), thick=12, hidden='body'); b.flat((30, 40, 64, 95), thick=12, hidden='body')
