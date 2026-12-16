"""口香糖泡泡 (weekly) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

GUM = {'#a88a10', '#fff0a0', '#f0d040'}


KW = {}


def build(b):      # 口香糖泡泡: 原圖畫的影子不要; 黃色那團是薄片
    b.skip((16, 81, 78, 95)); b.flat((64, 70, 84, 84), thick=4, colors=GUM); b.lathe((16, 6, 77, 81), ax=46.5)
