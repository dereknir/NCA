"""冒白煙的煙霧罐 (ヘビースモーク) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):       # 煙霧罐: 一大團煙朝鏡頭
    b.billboard((0, 0, 95, 43), anchor=(46.5, 44)); b.lathe((30, 43, 62, 95), ax=46.5)
