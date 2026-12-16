"""米黃色舊鍵盤 (bugs) — 立體轉盤規格。方的
原圖是斜著畫的 (越後面越往右偏、往上拉長), 所以用斜畫相機: 正面那一刻跟原圖一格不差, 轉開以後是真正的鍵盤。
- 鍵盤殼: 寬 79、深 30、高約 10 的米黃色厚殼。原圖的後緣比前緣短 4 格 (右端斜得比左端少), 所以殼的平面是梯形:
  左端是直的, 右端從前面 x=83 收到後面 x=79。這樣右端是一整片乾淨的斜面, 修邊時不會被啃成階梯。
- 頂面是原圖的四排鍵和空白鍵 (鍵帽不做凸起: 一格立體只能有一個顏色, 凸起會把鍵的白面和鍵框擠成同一格)。
- 四面都一樣的邊: 頂面邊緣一條深色線 (原圖正面上緣那條), 側面色, 中間一條上下殼的接縫 (原圖正面第 73 列那條)。
- 電線: 從背面中間、原圖電線根部的正下方出來, 垂到桌面, 在鍵盤後面的桌面上彎彎曲曲地拖著 (原圖往上的鋸齒線 = 往後躺在桌上的線)。
  用一格一格接起來的線 (6 連通), 第 0 格剛好 1 格寬, 轉到哪個角度都不會斷。
- 相機往下看 45°, kv = 0.3: 正面時頂面 30 列跟原圖一樣。
- 窄的右側面 (原圖斜的那條): 第 0 格只有 1–2 格寬, 補畫的 270° 側面優先, 那幾格跟原圖略有不同是預期的。"""
import math
import numpy as np
from parts import *
from paintkit import *

SHELL, RIM, LINE, SIDE, KEY, DOT = '#e8dcc0', '#b8a47c', '#8a7a5a', '#d4c4a0', '#ffffff', '#5a4e38'   # 殼、鍵框/接縫、外框/電線、側面、鍵面、F/J 小點
K, KV, ZR = 14 / 30, 0.3, 15.0            # 斜畫: 往後 30 格往右偏 14 格、多往上 9 格; 前面那片 (離轉軸往前 15 格) 不偏
KW = dict(phi=45, nz=112, oblique=dict(k=K, kv=KV, zref=ZR, fade=60))

X0, XF, XB = 4, 83, 79                    # 左端; 右端在前面、後面的位置 (立體 X)
ZF, ZB = ZR, -ZR                          # 前面、後面 (離轉軸)


def geo(b):
    """殼的高度 (立體的 Y, 往下變大): 頂面前緣落在原圖第 70 列那條線上, 底在第 77 列, 接縫在第 73 列"""
    return b.P(0, 70, ZF)[1], b.P(0, 77, ZF)[1], b.P(0, 73.5, ZF)[1]


def xr(b, Z):
    """右端在深度 Z 的位置"""
    return XB + (XF - XB) * (Z - (b.Zc + ZB)) / (ZF - ZB)


def build(b):
    top, bot, seam = geo(b)
    Zc = b.Zc
    vox = (b.X >= X0) & (b.X < xr(b, b.Z)) & (b.Yv >= top) & (b.Yv <= bot) & (b.Z >= Zc + ZB) & (b.Z <= Zc + ZF)
    b.body = b.add('shell', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden='body')
    b.dropped = b.clip_to_sprite(grow=1)
    # 電線: 原圖第 14..39 列的鋸齒 = 躺在桌面 (鍵盤底那一層) 上、往後拖的線
    yc = int(math.floor(bot)) - 1                                               # 桌面上那一層格子
    pts = []
    for y in range(39, 13, -1):
        xs = [x for x in range(40, 75) if b.mask[y, x] and b.col.get((x, y)) == LINE]
        if not xs: continue
        zo = (y + .5 - b.y0 - (yc + .5 - b.y0) * b.cp + KV * ZR) / (b.sp + KV)   # 桌面上哪個深度會畫在第 y 列
        x3 = sum(xs) / len(xs) + .5 - K * (ZR - zo)
        pts.append((int(math.floor(x3)), int(math.floor(Zc + zo))))
    cx, zb = pts[0][0], int(math.floor(Zc + ZB))
    mid = int(math.floor((top + bot) / 2))
    path = [(cx, mid, zb - 1), (cx, mid, zb - 2), (cx, yc, zb - 2)] + [(x, yc, z) for x, z in pts]
    b.cord = b.wire(path, LINE)                                                  # 一格粗、6 連通的線
    b.cord_x = cx


def walls(tmpl, ctx):
    """左右兩端、背面: 頂面邊緣一條深色線、側面色、中間一條上下殼的接縫; 電線整條是電線色; 背面電線出口一圈深色護套"""
    a = A(tmpl)
    b = ctx['b']; top, bot, seam = geo(b)
    cord = of_part(ctx, b.cord)
    side = where3d(ctx, lambda X, Y, Z: Y > top + 1.0) & ~cord
    paint(a, SIDE, side)
    paint(a, RIM, side & where3d(ctx, lambda X, Y, Z: np.abs(Y - seam) < .55))
    paint(a, LINE, where3d(ctx, lambda X, Y, Z: (Y < top + 1.0) & ((X < X0 + 1) | (X > xr(b, Z) - 1.2) | (Z < b.Zc + ZB + 1))) & ~cord)
    paint(a, LINE, cord)
    if ctx['deg'] == 180:
        hole = where3d(ctx, lambda X, Y, Z: (np.abs(X - (b.cord_x + .5)) < 1.6) & (np.abs(Y - (top + bot) / 2) < 1.6) & (Z < b.Zc + ZB + 1))
        paint(a, LINE, hole & ~cord)
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: walls, 180: walls, 270: walls}
