"""呼叫器 (アイニコイ) — 立體轉盤規格。方的"""
import math
from parts import *
from paintkit import *

KW = {}


def build(b):           # 呼叫器: 震動的紅線朝鏡頭; 背夾、機身
    b.billboard((0, 0, 95, 95), anchor=(51, 48), colors={'#ff5a5f'}); b.flat((38, 16, 58, 27), thick=8); b.cabinet((22, 27, 80, 70), D=16, s=4)


# 背面: 中間一片直立的皮帶夾(上端有彈簧軸), 下方一塊電池蓋(接縫 + 推的止滑紋)
DK, MID, HI = '#15161b', '#3a3f4b', '#5b6372'


def back(tmpl, ctx):
    a = A(tmpl)
    # 皮帶夾: 夾板本體 + 接縫
    rect(a, 54, 47, 74, 75, MID)
    line(a, 53, 47, 53, 75, DK); line(a, 75, 47, 75, 75, DK)
    line(a, 54, 76, 74, 76, DK)
    # 夾子上端的彈簧軸
    rect(a, 52, 45, 76, 46, DK)
    line(a, 54, 46, 74, 46, HI)
    # 夾板下端微翹的唇 + 中間凹槽
    line(a, 55, 74, 73, 74, HI)
    line(a, 64, 50, 64, 70, DK)
    # 電池蓋: 下方一塊長方形接縫
    rect(a, 40, 78, 88, 78, DK); rect(a, 40, 86, 88, 86, DK)
    line(a, 40, 78, 40, 86, DK); line(a, 88, 78, 88, 86, DK)
    # 推開用的止滑紋(三條)
    for x in (79, 81, 83):
        line(a, x, 80, x, 84, HI)
    # 左右兩顆小螺絲
    pixels(a, [(38, 50), (90, 50)], HI)
    snap(a, ctx)
    return IMG(a)


VIEWS = {180: back}
