"""銀色外星人 (ただいまそかり) — 立體轉盤規格。

外星人本體: 原圖整個鼓起來 (inflate), 後腦勺是銀灰 (#d8d8e0)。
芒草: 原本跟外星人一起被鼓成同一片, 側面只剩一條線。現在先用芒草的顏色認領,
切成 3 格寬的直條, 每條做成薄片 (flat), 並用 also 在另一個深度再放一份,
前後深度依離中線多遠收成一個圓 (中間最深、兩邊最淺), 圍著外星人的腳長成一叢。
深度沿著圓慢慢起伏 (不是亂數), 相鄰兩條的深度差要小, 否則交界會被當成輪廓描邊。因為 b.P 有補償, 每份在 0° 都正好對到原圖同一格, 第 0 格不變。
"""
import math
from parts import *
from paintkit import *

KW = {}

GRASS = {'#a08040', '#c8b080', '#c8a860', '#e0c888', '#efe4c8'}


def build(b):
    cx, R = 45.5, 29.0                      # 芒草叢的中線、半徑 (原圖 x 18..72)
    for i, x0 in enumerate(range(18, 73, 3)):
        dx = (x0 + 1.5 - cx) / R
        d = 18 * math.sqrt(max(0.15, 1 - dx * dx))     # 這一條離中線多遠, 決定能放多深
        # 前、後兩份的深度比例慢慢起伏: 相鄰兩條深度差不到 4 格, 才不會在第 0 格多出描邊
        f, g = 0.8 + 0.2 * math.sin(i * 1.1), 0.8 + 0.2 * math.cos(i * 0.9)
        b.flat((x0, 50, x0 + 2, 95), thick=2, zoff=round(d * f), also=-round(d * g),
               colors=GRASS, hidden='mirror')
    # 銀色外星人: 後腦勺是銀灰
    b.inflate(k=0.8, backs=[(26, 6, 68, 44, '#d8d8e0')])


# 側面 (90/270): 頭的側面原本被正面的外框色一路投影穿過去, 看起來中間一條深色直條。
# 改成整顆頭側面都用頭的銀色平塗 (亮暗交給算圖), 外圈描邊算圖自己會畫。
# 0° 看得到、朝前的格子 (眼睛、臉) 永遠保留原圖, 所以第 0 格不受影響。
HEAD_Y = 44.0          # 頭的下緣 (原圖 y 6..44), 以下是脖子、身體


def side(tmpl, ctx):
    a = A(tmpl)
    head = where3d(ctx, lambda X, Y, Z: Y < HEAD_Y)
    paint(a, '#d8d8e0', head)
    return IMG(snap(a, ctx, head))


VIEWS = {90: side, 270: side}
