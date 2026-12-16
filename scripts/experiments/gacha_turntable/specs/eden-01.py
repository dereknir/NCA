"""舞台聚光燈條 (EDEN) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):     # 舞台聚光燈條: 紫色光柱朝鏡頭, 燈條和吊線往後長
    b.billboard((0, 28, 95, 95), anchor=(48, 30), colors={'#8a50c8', '#b888f0', '#dcc4ff', '#f4ecff'}); b.flat((0, 0, 95, 95), slab=(1, 10, 1))
