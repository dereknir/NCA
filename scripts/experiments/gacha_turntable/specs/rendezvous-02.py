"""吹泡泡棒 (ランデブー) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):     # 吹泡泡棒: 泡泡朝鏡頭 (球從哪邊看都一樣), 圈、棒
    b.billboard((40, 0, 95, 50), anchor=(69, 31)); b.flat((22, 48, 40, 60), thick=2); b.tube((10, 52, 40, 95), (13, 91), (31, 58))
