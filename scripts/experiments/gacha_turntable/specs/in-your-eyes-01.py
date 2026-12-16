"""拼圖片 (in your eyes) — 立體轉盤規格。扁的"""
import math
from parts import *
from paintkit import *

KW = dict()


def build(b):
    b.flat((0, 0, 95, 95), thick=2, hidden='#d8ccb4')
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
