"""一灘紅色果汁 (plum) — 立體轉盤規格。白地磚上一灘濃稠的深紅色果汁, 旁邊一顆李子
原圖是由上往下斜看 (約 30°) 的一塊菱形白地磚: 其實是一塊轉了 45° 的正方形磁磚, 所以用一般相機 phi=30 + 真的方塊。
- 地磚: 邊長 60、厚 4.5 的正方形白磁磚, 繞直立軸轉 45° 平放在地上 (原圖寬 85 = 對角線, 頂面高 42 列 = 85 × sin30°)。
  頂面 = 原圖 (白磚 + 果汁花紋, 跟著轉)。四個側面都是同一種: 上緣一條灰色倒角線 (#a8a49e), 下面淺灰側面 (#c8c4be);
  前面兩個側面 0° 看得到, 照原圖; 後面兩個側面用 hidden 函式做成一樣的設計。底面灰色。
- 果汁: 頂面上一層 1 格厚的濃稠液體 (原圖頂面上紅色的那些格子), 邊緣側面是深紅 (#5a0a14), 所以斜看時看得到液面的厚度。
- 李子: 一顆半徑約 8 的球, 放在磁磚右後方的果汁旁 (球底貼頂面)。正面照原圖 (含粉紅高光); 背面不鏡像高光,
  上半部 #6e1c3c、下半部 #4a1430 的平塗, 亮暗交給算圖。
- 左前方地上一小滴濺出來的果汁: 1.5 格厚的扁圓片躺在地板上, 在磁磚左前側面外面 (原圖 x12-17、y68-71)。
- 補畫 45/135/225/315 (正對四個側面): 側面上緣灰線 + 淺灰側面; keep=0.65 讓兩個前側面也交給補畫
  (原圖斜的灰條紋投影到階梯側面, 轉開後會變成一排點點)。代價: 第 0 格磁磚前緣那 2-3 列細邊的亮暗跟原圖差一階 (約 90 格差異)。
  同一張補畫也把李子在 0° 只擦邊的那圈 (朝 0° 相機 < 0.3) 改平塗, 不然原圖的深色外圈在 90°/270° 會變成直條紋。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=30, keep=0.65)      # keep 調高: 磁磚兩個前側面交給 45°/315° 補畫 (原圖斜的條紋轉開後會變成點點)

TILE, EDGE, SIDE = '#f4f2ee', '#a8a49e', '#c8c4be'
JUICE = {'#b82030', '#8a1420', '#5a0a14', '#e05050', '#f6b0c8'}
PLUM = {'#4a1430', '#6e1c3c', '#2a0e1e', '#9a2a4e'}
S, T = 60.0, 4.5            # 磁磚邊長、厚度
YC_TOP = 61.0               # 頂面中心在原圖第幾列 (轉軸上)


def build(b):
    Ytop = b.Y(YC_TOP)                      # 轉軸上那一點 (zoff=0) 的高度
    Ybot = Ytop + T

    # 李子: 球心在原圖 (69.5, 49.75), 球底貼頂面 → 找頂面上那一點的深度
    r, ry = 7.8, 6.6                         # 稍扁的李子 (原圖 16 寬、14 高)
    yc = 50.2
    zo = (yc - b.y0 - (Ytop - ry - b.y0) * b.cp) / b.sp
    c = b.P(69.8, yc, zo)
    plum = b.ellipsoid3d(c, (r, ry, r), region=(58, 40, 82, 58), colors=PLUM,
                         hidden=lambda X, Y, Z, n: '#6e1c3c' if Y < c[1] - 1.5 else '#4a1430')
    b.set_outline(plum, '#2a0e1e')

    # 地上那一滴: 原圖 x11-18, y67-72 的果汁色
    dm = b.take((10, 66, 18, 72), colors=JUICE)
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.clip(np.floor(sx).astype(int), 0, 95), np.clip(np.floor(sy).astype(int), 0, 95)
    in_drop = dm[yi, xi] & (sx >= 0) & (sx < 96) & (sy >= 0) & (sy < 96)
    dvox = in_drop & (b.Yv > Ybot - 1.5) & (b.Yv < Ybot)
    drop = b.add('drop', dm, dvox, zc=b.Zc + 10, hidden='#5a0a14')

    # 果汁層: 頂面上方 1 格, 原圖那格是果汁色的地方
    jm = b.take((19, 44, 85, 75), colors=JUICE)
    lx, ly, lz = b._local((48.0, Ytop, b.Zc), 45)
    inside = (np.abs(lx) <= S / 2 - 2) & (np.abs(lz) <= S / 2 - 2)   # 果汁層離磚邊留 2 格, 邊上不會冒出一排小刺
    jvox = jm[yi, xi] & inside & (b.Yv > Ytop - 1) & (b.Yv < Ytop)
    juice = b.add('juice', jm, jvox, zc=b.Zc, hidden='#5a0a14')

    # 地磚
    def tile_hidden(X, Y, Z, n):
        if n[1] > .5: return EDGE                       # 底面
        if n[1] < -.5:                                  # 頂面: 照原圖; 被李子擋住的那塊 (0° 看不到) 是白磚, 不要投影李子的顏色
            sx_, sy_ = b.to_spr(X, Y, Z)
            return TILE if b.col.get((int(math.floor(sx_)), int(math.floor(sy_)))) in PLUM else None
        return EDGE if Y < Ytop + 1.6 else SIDE
    tile = b.box3d((48.0, Ytop + T / 2, b.Zc), (S, T, S), yaw=45, region=(0, 0, 95, 95), hidden=tile_hidden)
    b.dropped = b.clip_to_sprite(grow=1)
    b.tile, b.Ytop, b.plum, b.plum_c = tile, Ytop, plum, c


def sides(tmpl, ctx):
    """磁磚四個側面: 上緣一條灰色倒角線, 下面淺灰側面 (跟 hidden 函式同一個設計)"""
    a = A(tmpl)
    b = ctx['b']
    t = of_part(ctx, b.tile)
    side = t & where3d(ctx, lambda X, Y, Z: Y > b.Ytop + 1.0)
    paint(a, SIDE, side)
    paint(a, EDGE, side & where3d(ctx, lambda X, Y, Z: Y < b.Ytop + 2.0))
    # 李子: 轉開以後 (0° 的邊緣那圈) 用平塗: 上半 #6e1c3c、下半 #4a1430, 亮暗交給算圖 (不然原圖的深色外圈會在側面變成直條紋)
    cx, cy, cz = b.plum_c
    def away(X, Y, Z):                      # 球面朝 0° 相機的程度 < 0.3 (0° 看不到或只擦邊) 的那些格子才補畫, 正面那片維持原圖
        n = np.stack([X - cx, (Y - cy) * 1.15, Z - cz]); n /= np.linalg.norm(n, axis=0) + 1e-9
        return n[1] * -b.sp + n[2] * b.cp < 0.3
    pm = of_part(ctx, b.plum) & where3d(ctx, away)
    paint(a, '#4a1430', pm)
    paint(a, '#6e1c3c', pm & where3d(ctx, lambda X, Y, Z: Y < b.plum_c[1] - 1.5))
    snap(a, ctx, where=side | pm)
    return IMG(a)


VIEWS = {45: sides, 135: sides, 225: sides, 315: sides}
