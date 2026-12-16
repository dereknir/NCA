"""畫框 (婀娜婀娜) — 立體轉盤規格。扁的"""
import math
from parts import *
from paintkit import *

KW = dict()


def build(b):
    b.flat((0, 0, 95, 95), thick=2, slab=(1, 4, 1), hidden='#c8b08a')
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
