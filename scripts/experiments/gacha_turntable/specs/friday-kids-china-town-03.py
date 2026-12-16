"""中式紅宮燈 (FRIDAY KIDS CHINA TOWN) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):  # 中式紅宮燈: 六角柱, 穗子是細線
    b.lathe((0, 0, 95, 70), ax=46.5, sides=6); b.flat((0, 71, 95, 95), thick=2)
