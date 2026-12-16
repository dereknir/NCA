"""智慧型手機 (bugs) — 立體轉盤規格。扁的

透明殼銀邊手機，立著，厚 4 格。正面照原圖。
背面：銀灰殼（#b9c1cc），從背面看左上角有一塊深一階的相機模組
（三顆鏡頭：黑色鏡片、深灰鏡框、一點淡藍反光，旁邊一顆閃光燈），不加品牌標誌。
側邊：原圖左兩顆、右一顆按鍵往後長成整條深灰色按鍵（hidden 函式讓按鍵的側面、背面也是按鍵色）。
"""
import math
from parts import *
from paintkit import *

KW = dict()

BTN = '#5b6372'


def build(b):
    xl = b.P(29, 50, 0)[0]                  # 殼左緣（原圖 x=29）
    xr = b.P(66, 50, 0)[0]                  # 殼右緣（原圖 x=66）

    def hid(X, Y, Z, n):
        # 殼外側突出的那幾格是按鍵：每一面都用按鍵色
        if X < xl - .5 or X > xr + .5:
            return BTN
        if n[2] < -.3 or abs(n[0]) > .5:    # 背面、左右側：銀灰殼
            return '#b9c1cc'
        return None                          # 其餘（台階的頂/底面）照原圖投影，免得螢幕上冒出橫線
    b.flat((0, 0, 95, 95), thick=4, hidden=hid)
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片


def back(tmpl, ctx):
    a = A(tmpl)
    m = facing(ctx, (0, 0, -1))
    ys, xs = np.nonzero(m)
    x0, y0 = xs.min(), ys.min()             # 背面左上角（從背面看）
    # 相機模組：圓角方塊，深一階的灰
    mod = region(a, x0 + 3, y0 + 3, x0 + 16, y0 + 16) & m
    mod[y0 + 3, x0 + 3] = mod[y0 + 3, x0 + 16] = False
    mod[y0 + 16, x0 + 3] = mod[y0 + 16, x0 + 16] = False
    paint(a, '#8a93a3', mod)
    # 三顆鏡頭（左上、左下、右中），鏡框深灰、鏡片黑、一格淡藍反光
    for cx, cy in ((x0 + 7, y0 + 7), (x0 + 7, y0 + 12), (x0 + 12, y0 + 10)):
        ring_m = region(a, cx - 2, cy - 2, cx + 1, cy + 1) & m
        ring_m[cy - 2, cx - 2] = ring_m[cy - 2, cx + 1] = False
        ring_m[cy + 1, cx - 2] = ring_m[cy + 1, cx + 1] = False
        paint(a, BTN, ring_m)
        paint(a, '#15161b', region(a, cx - 1, cy - 1, cx, cy) & m)
        pixels(a, [(cx - 1, cy - 1)], '#d0ecff')
    # 閃光燈
    pixels(a, [(x0 + 12, y0 + 5), (x0 + 13, y0 + 5)], '#fff4f8')
    snap(a, ctx)
    return IMG(a)


VIEWS = {180: back}
