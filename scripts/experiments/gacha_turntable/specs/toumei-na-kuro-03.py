"""香水 (透明な黒と鉄分のある赤) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):         # 香水: 菱形水晶蓋、扁的瓶身
    b.lathe((30, 8, 66, 35), ax=48); b.lathe((22, 35, 74, 95), ax=48, kz=0.6)
