"""平底鍋鬆餅 (weekly) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {'phi': 30}


def build(b):      # 平底鍋鬆餅: 鍋柄斜的棒子, 鍋子旋轉體
    b.tube((64, 60, 95, 78), (64, 63), (95, 75)); b.lathe((0, 36, 70, 80), ax=36.5, top=52, bot=68)
