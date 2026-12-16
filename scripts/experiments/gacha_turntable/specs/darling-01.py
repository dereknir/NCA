"""蠟燭 (ダーリン) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):          # 蠟燭: 火焰朝鏡頭, 蠟燭本體旋轉體
    b.billboard((30, 0, 66, 29), anchor=(48, 30)); b.lathe((0, 30, 95, 95), ax=48.5, top=34, bot=85)
