"""彩色水滴珠簾 (夜になって) — 立體轉盤規格。扁的"""
import math
from parts import *
from paintkit import *

KW = dict()


def build(b):
    b.flat((0, 0, 95, 95), thick=2, slab=(1, 3, 0.8), hidden='mirror')
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
