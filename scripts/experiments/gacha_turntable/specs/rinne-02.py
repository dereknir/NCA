"""肥皂泡 (輪廻) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):     # 肥皂泡: 整顆都朝鏡頭
    b.billboard((0, 0, 95, 95), anchor=(51.5, 45.5))
