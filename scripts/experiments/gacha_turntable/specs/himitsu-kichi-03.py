"""貼紙 (秘密基地) — 立體轉盤規格。扁的"""
import math
from parts import *
from paintkit import *

KW = dict()


def build(b):
    b.flat((0, 0, 95, 95), thick=2, hidden='#e8e4dc')
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
