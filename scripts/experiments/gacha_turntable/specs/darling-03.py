"""戒指 (ダーリン) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):           # 戒指: 直立的一圈; 原圖畫的影子不要, 閃光朝鏡頭
    b.ring((24, 18, 72, 73), cx=47.5, cy=45.5, rx=19.6, ry=23.6, minor=2.3); b.skip((20, 74, 76, 95))
    b.billboard((0, 0, 95, 95), anchor=(62, 20))
