"""黑色琺瑯水壺 (パンダガール) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):          # 黑色琺瑯水壺: 倒出來的水朝鏡頭; 壺嘴、蓋鈕、提把、壺身
    b.billboard((0, 47, 15, 95), anchor=(12.5, 47)); b.tube((14, 44, 47, 64), (15, 46), (46, 62))
    b.lathe((59, 26, 71, 38), ax=65); b.ring((46, 14, 88, 38), cx=67, cy=39, rx=15.5, ry=22.5, minor=1.6)
    b.lathe((40, 39, 92, 82), ax=66)
