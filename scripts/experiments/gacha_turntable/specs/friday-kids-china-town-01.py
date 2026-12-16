"""吃剩的中華圓桌菜 (FRIDAY KIDS CHINA TOWN) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 25}


def build(b):  # 吃剩的中華圓桌菜: 酒瓶、杯子、圓桌、桌腳
    b.lathe((36, 18, 52, 50), ax=44, zoff=-6); b.lathe((70, 30, 88, 52), ax=79); b.lathe((0, 36, 95, 66), ax=48, top=51, bot=58)
    b.lathe((30, 66, 66, 95), ax=47)
