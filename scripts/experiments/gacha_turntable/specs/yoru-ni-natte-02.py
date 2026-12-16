"""蘑菇檯燈 (夜になって) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):   # 蘑菇檯燈: 燈罩、細燈桿、底座; 燈下飄的光點朝鏡頭
    b.billboard((0, 53, 95, 75), anchor=(44, 62), colors={'#ffe8a0', '#fff4c0'})
    b.lathe((0, 20, 95, 52), ax=44); b.lathe((36, 53, 52, 76), ax=43.5); b.lathe((0, 76, 95, 95), ax=43.5, top=81, bot=84)
