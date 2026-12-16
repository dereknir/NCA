"""眼線筆 (ドレスコード) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):        # 眼線筆 + 筆蓋
    b.tube((58, 54, 95, 90), (61, 87), (91, 57)); b.tube((0, 0, 95, 95), (9, 89), (88, 9))
