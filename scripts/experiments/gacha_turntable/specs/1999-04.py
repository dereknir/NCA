"""木紋方形收音機 (1999) — 立體轉盤規格。方的
原圖是斜畫的方盒子 (越後面越往右上偏 6 格), 所以用斜畫相機 + 真的盒子:
- 機身: 寬 71、高 43、深 24 的盒子。正面 = 原圖的木框、喇叭網、刻度窗、按鍵; 頂面 = 原圖那片深灰頂蓋 (第 34..39 列)。
- 左右兩側: 跟原圖右側一樣的近黑色 (#2a2c33), 兩邊同一個設計: 中間高度一條橫接縫, 上方一個背帶扣 (小方塊 + 中心螺絲)。
- 背面: 外圈近黑色外殼, 中間一片內嵌的深木色背板 (周圍一條縫), 上半部三排散熱長孔, 背板四角螺絲, 左下無字貼標, 右下電線出口。
- 提把: 兩根柱子 + 一根橫桿的連續把手, 立在頂面靠後 (離背面 3 格), 3 格厚, 每個角度都左右相連。
- 天線: 從頂面左後角斜斜往左上伸出去的伸縮天線 (tube)。
- 四隻腳: 前兩隻是原圖那兩塊, 後兩隻同樣大小, 正面時被機身擋住。"""
import math
import numpy as np
from parts import *
from paintkit import *

D = 24                                    # 真實深度
K, KV, ZR = 6 / D, 0.042, D / 2           # 往後 24 格往右偏 6 格、往上 6 列
KW = dict(phi=12, oblique=dict(k=K, kv=KV, zref=ZR, fade=60))

SIDE, EDGE, MID, LUG, PANEL, SEAM, WOOD, LABEL, LINE2 = '#2a2c33', '#15161b', '#3a3f4b', '#5b6372', '#8a6a44', '#5a4028', '#b08a5a', '#d6b483', '#c9a46a'
HZ = -ZR + 3                              # 提把的深度 (離轉軸)


def geo(b):
    """機身的範圍: X 左右、Y 上下 (前面那片量原圖)"""
    x0 = b.P(16, 60, ZR)[0]; x1 = b.P(87, 60, ZR)[0]
    top = b.P(50, 40, ZR)[1]; bot = b.P(50, 83, ZR)[1]
    return x0, x1, top, bot


def build(b):
    x0, x1, top, bot = geo(b)
    Zc = b.Zc
    # 天線 (先認領天線那幾格)
    ant = b.tube((6, 0, 24, 34), zoff=-ZR + 3, colors={'#3a3f4b', '#e3e8ee', '#8a93a3', '#5b6372'})
    # 機身
    vox = (b.X >= x0) & (b.X < x1) & (b.Yv >= top) & (b.Yv < bot) & (b.Z >= Zc - ZR) & (b.Z < Zc + ZR)
    b.body = b.add('body', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden=('plain', SIDE))
    # 提把: 左柱、橫桿、右柱, 一條連續的粗線
    def hp(x, y):
        return b.P(x, y, HZ)
    lb, lt, rt, rb = hp(32.5, 33.5), hp(35.5, 24.5), hp(68.5, 24.5), hp(72.5, 33.5)
    lb = (lb[0], top + 1.0, lb[2]); rb = (rb[0], top + 1.0, rb[2])
    b.handle = b.wire([lb, lt, rt, rb], EDGE, r=1.5)
    # 四隻腳
    fy = (bot + b.P(50, 85, ZR)[1]) / 2
    for xc in (23.5, 80.5):
        for zo in (ZR - 3, -ZR + 3):
            c = b.P(xc, 84, ZR - 3); c = (c[0], fy, Zc + zo)
            b.box3d(c, (7, 2.2, 4), color=EDGE)
    b.dropped = b.clip_to_sprite(grow=1, keep=(b.handle,))
    # 天線再修一次 (不放寬), 免得正面時比原圖胖一格
    b.clip_to_sprite(grow=0, keep=tuple(i for i in range(len(b.parts)) if i != ant))


def walls(tmpl, ctx):
    a = A(tmpl)
    b = ctx['b']; x0, x1, top, bot = geo(b); Zc = b.Zc
    body = of_part(ctx, b.body)
    wall = body & where3d(ctx, lambda X, Y, Z: Y > top + 0.2)
    paint(a, SIDE, wall)
    mid = (top + bot) / 2
    # 兩側: 橫接縫 + 背帶扣
    side = wall & where3d(ctx, lambda X, Y, Z: (X < x0 + 1) | (X > x1 - 1))
    paint(a, EDGE, side & where3d(ctx, lambda X, Y, Z: np.abs(Y - mid - 4) < .55))
    lug = side & where3d(ctx, lambda X, Y, Z: (np.abs(Y - (top + 8)) < 2.6) & (np.abs(Z - Zc) < 2.6))
    paint(a, LUG, lug)
    paint(a, EDGE, side & where3d(ctx, lambda X, Y, Z: (np.abs(Y - (top + 8)) < .6) & (np.abs(Z - Zc) < .6)))
    if ctx['deg'] == 180:
        bk = wall & where3d(ctx, lambda X, Y, Z: Z < Zc - ZR + 1)
        def W(fn): return bk & where3d(ctx, fn)
        px0, px1, py0, py1 = x0 + 4, x1 - 4, top + 4, bot - 4
        inner = lambda X, Y: (X >= px0) & (X < px1) & (Y >= py0) & (Y < py1)
        paint(a, SEAM, W(lambda X, Y, Z: inner(X, Y)))
        paint(a, PANEL, W(lambda X, Y, Z: (X >= px0 + 1) & (X < px1 - 1) & (Y >= py0 + 1) & (Y < py1 - 1)))
        # 散熱孔: 三排短長孔
        cx = (px0 + px1) / 2
        for r in (py0 + 5, py0 + 8, py0 + 11):
            paint(a, EDGE, W(lambda X, Y, Z, r=r: (np.abs(Y - r - .5) < .55) & (np.abs(X - cx) < 26) & (np.mod(X - cx + 26, 8) < 5)))
        # 四角螺絲
        for sx, sy in ((px0 + 2.5, py0 + 2.5), (px1 - 2.5, py0 + 2.5), (px0 + 2.5, py1 - 2.5), (px1 - 2.5, py1 - 2.5)):
            paint(a, MID, W(lambda X, Y, Z, sx=sx, sy=sy: (np.abs(X - sx) < .6) & (np.abs(Y - sy) < .6)))
        # 無字貼標 (背面看是左下 = 大 X 那邊)
        paint(a, LABEL, W(lambda X, Y, Z: (X >= px1 - 18) & (X < px1 - 6) & (Y >= py1 - 9) & (Y < py1 - 3)))
        paint(a, LINE2, W(lambda X, Y, Z: (X >= px1 - 16) & (X < px1 - 8) & (np.abs(Y - (py1 - 6.5)) < .55)))
        # 電線出口 (背面看右下)
        paint(a, EDGE, W(lambda X, Y, Z: (X >= px0 + 6) & (X < px0 + 9) & (Y >= py1 - 6) & (Y < py1 - 3)))
    paint(a, EDGE, of_part(ctx, b.handle))
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: walls, 180: walls, 270: walls}
