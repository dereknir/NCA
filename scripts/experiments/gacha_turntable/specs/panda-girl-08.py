"""飛向月球的鞋 (パンダガール) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

EARTH = {'#22397a', '#5ea040', '#14204a', '#3a64b0'}


KW = {}


def build(b):       # 飛向月球的鞋: 地球是球, 鞋子鼓起來, 速度線朝鏡頭
    b.lathe((24, 54, 70, 95), ax=46.5, colors=EARTH); b.inflate((0, 0, 95, 54), k=0.6); b.small_bits(40, anchor=(48, 36))
