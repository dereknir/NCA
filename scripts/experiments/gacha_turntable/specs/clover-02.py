"""幸運草吊飾 (クローバー) — 立體轉盤規格。

實體: 毛氈/絨布做的四葉幸運草吊飾, 約手掌一半大, 掛在銀色鑰匙圈上。
- 鑰匙圈: 一圈有粗細的金屬環 (截面圓, 粗約 3 格), 轉到側面也是一根圓圓的環, 不是一條線。
- 吊鍊: 細細一條, 保持原本的薄片做法。
- 四片心形葉: 用 inflate 鼓起來, 中間最厚 (約 6–7 格), 邊緣變薄, 像塞了棉花的絨布片。
  前後大致一樣, 背面用鏡像 (四葉草本來就左右對稱、前後同材質)。
- 莖: 用 tube 做成圓柱。
"""
import math
from parts import *
from paintkit import *

KW = dict()


def build(b):
    ring = b.ring((33, 3, 54, 23), cx=44.0, cy=14.0, rx=8.5, ry=8.5, minor=1.6)   # 鑰匙圈: 有粗細的環
    b.flat((42, 24, 47, 36), thick=2, slab=(1, 2, 0.8), hidden='mirror')     # 吊鍊
    b.inflate((28, 37, 62, 68), k=0.5, cap=4, hidden='mirror')               # 毛絨四葉片: 鼓起來
    b.tube((44, 69, 52, 81), kz=1.0, hidden='mirror')                        # 莖
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
    b.clip_to_sprite(grow=0, keep=(ring,))   # 修掉 0° 時超出原圖輪廓的邊 (莖、葉緣); 環不修, 保住它的粗細
