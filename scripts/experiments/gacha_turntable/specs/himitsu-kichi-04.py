"""Bikkuriman 巧克力 (秘密基地) — 立體轉盤規格。扁的"""
import math
from parts import *
from paintkit import *

KW = dict()


def build(b):
    b.flat((0, 0, 95, 95), thick=4, hidden='mirror')
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片


def back(tmpl, ctx):
    # 包裝背面：黃色底、橫向的背封合線（兩條金線夾住的封口帶）、左下一塊空白標籤，不寫字
    a = A(tmpl)
    Y, G, R, W = '#f8d040', '#c89a30', '#c8283c', '#ffffff'
    paint(a, Y, region(a, 31, 47, 98, 77))          # 蓋掉鏡像的星星和反光線
    paint(a, G, region(a, 31, 59, 98, 59))          # 背封上緣
    paint(a, G, region(a, 31, 65, 98, 65))          # 背封下緣
    paint(a, W, region(a, 37, 69, 54, 75))          # 空白標籤
    paint(a, R, region(a, 37, 69, 54, 69))          # 標籤上方紅條
    snap(a, ctx)
    return IMG(a)


VIEWS = {180: back}
