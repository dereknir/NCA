"""掛鐘 (パンダガール) — 立體轉盤規格。扁的"""
import math
from parts import *
from paintkit import *

KW = dict()


def build(b):
    b.flat((0, 0, 95, 95), thick=5, hidden='#4e4a5a')
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
