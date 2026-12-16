"""閃光燈 (クランベリージャムをかけて) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):           # 閃光燈: 燈泡的光和光芒朝鏡頭, 燈座旋轉體
    b.billboard((0, 0, 95, 46), anchor=(49, 42), colors={'#fff8e0', '#f8d040'}); b.lathe((20, 30, 80, 95), ax=49.5)
