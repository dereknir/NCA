"""被澆水的地球 (ねこぜ) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):   # 被澆水的地球: 水滴朝鏡頭
    b.billboard((15, 0, 70, 39), anchor=(44, 40)); b.lathe((15, 39, 72, 95), ax=43.5)
