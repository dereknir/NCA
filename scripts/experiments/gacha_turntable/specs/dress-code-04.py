"""腮紅刷 (ドレスコード) — 立體轉盤規格。圓的"""
import math
from parts import *
from paintkit import *

KW = {}

HEAD_COLORS = {'#c8a898', '#7a4a2a', '#e0c4b4', '#f0a0a8', '#a86a3a', '#e88a9a', '#f0dcd0'}

HANDLE_COLORS = {'#7a4a2a', '#4a2c1a', '#a86a3a', '#b9c1cc', '#5b6372', '#ffffff'}


def _head_back(X, Y, Z, n):
    """刷頭背面是刷毛: 中央一塊淺色刷毛 (對應正面的淺色區), 外圈刷毛原色, 沒有粉色."""
    d2 = (X - 70) ** 2 + (Y - 28) ** 2
    return '#e0c4b4' if d2 < 8 ** 2 else '#c8a898'


def build(b):     # 腮紅刷
    # 刷頭右上的粉色粉末小點: 朝鏡頭的小圖, 不長成實體
    b.billboard([(84, 10, 84, 10), (89, 12, 89, 12), (86, 14, 86, 14), (88, 18, 88, 18)], (86, 14))
    # 刷頭: 跟柄同一條軸, 背面用刷毛色
    b.tube([(54, 12, 86, 43)], (55, 43), (81, 16), hidden=_head_back)
    # 柄 + 金屬箍: 照原本做法
    b.tube((0, 0, 95, 95), (9, 91), (62, 36), colors=HANDLE_COLORS)

