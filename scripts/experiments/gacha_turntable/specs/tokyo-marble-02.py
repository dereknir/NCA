"""霓虹招牌 (東京マーブル) — 立體轉盤規格。扁的"""
import math
from parts import *
from paintkit import *

KW = dict()


def build(b):
    b.flat((0, 0, 95, 95), thick=2, slab=(1, 5, 1), hidden='#2e2e48')
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
