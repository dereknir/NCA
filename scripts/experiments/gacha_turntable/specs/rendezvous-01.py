"""空白鍵 (ランデブー) — 立體轉盤規格。方的
原圖左右對稱、沒有往右上偏, 是「從前上方往下看」的鍵帽: 外框 (#a8a6b4 裙邊) 是鍵帽的底,
裡面那片淡紫白 (#e4e2ea) 是比較窄、比較高的頂面。頂面在原圖上佔 19 列, 比真實深度看起來長,
所以用斜畫相機只補上下 (phi 35°, k=0, kv=0.21): 正面時頂面列數對得上原圖, 轉開後是真實比例。
- 實體: 一顆平放在地上的長條空白鍵帽。底面寬 86、深 27.5; 頂面寬 75、深 26.5; 高約 10.5 (修邊後略小)。
  上窄下寬: 左右兩側是往外斜的梯形斜面 (每邊收 5.5 格), 前後幾乎直立 (各收 0.5 格)。四個直角都是圓角。
- 頂面 = 原圖那片: 白色左上高光邊、兩條淡灰線 (鍵面微凹的弧)、中間的 ⎵ 空白符號 (左右對稱, 轉到背面看也不會反)。
- 正面裙邊 = 原圖頂面下方那條 #a8a6b4, 下緣一條 #6a6878 線。
- 左右兩端: 往外斜的 #a8a6b4 斜面, 直接沿用原圖左右那條裙邊 (左邊一條 #c4c2ce 高光、右邊一條深線), 沿深度方向一整條;
  hidden 函式讓 0° 沒被打到的那幾排也照原圖投影, 斜角時才不會一格一格跳色。下緣一條 #6a6878 深線。
- 背面: 平塗 #a8a6b4 裙邊 (真的鍵帽前後裙邊一樣), 下緣 #6a6878 深線; 沒有字。補畫 90/180/270 (walls)。
- 底面朝下貼地, 看不到 (鍵帽是空心的, 十字軸不做)。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=35, oblique=dict(k=0.0, kv=0.21, zref=12.5, fade=60))

SKIRT, LINE, TOP, HI, OUT = '#a8a6b4', '#6a6878', '#e4e2ea', '#c4c2ce', '#2a2830'
WB, DB, WT, DT = 86.0, 27.5, 75.0, 26.5   # 底寬、底深、頂寬、頂深


def geo(b):
    """Y: 底 (前下緣落在原圖第 61 列上緣)、頂 (頂面前緣落在原圖第 54 列上緣); X 中心"""
    yb = b.P(48.5, 63.0, DB / 2)[1]
    yt = b.P(48.5, 54.0, DT / 2)[1]
    xc = b.P(48.5, 50, 0)[0]
    return yb, yt, xc


def rrect(dx, dz, hw, hd, r):
    """圓角矩形 (XZ 平面) 裡面"""
    qx = np.maximum(np.abs(dx) - (hw - r), 0); qz = np.maximum(np.abs(dz) - (hd - r), 0)
    return (np.abs(dx) <= hw) & (np.abs(dz) <= hd) & (qx * qx + qz * qz <= r * r)


def build(b):
    yb, yt, xc = geo(b)
    Zc = b.Zc
    H = yb - yt
    t = np.clip((yb - b.Yv) / H, 0, 1)          # 0 = 底, 1 = 頂
    hw = (WB + (WT - WB) * t) / 2
    hd = (DB + (DT - DB) * t) / 2
    r = 3.0 - 0.8 * t
    vox = (b.Yv >= yt) & (b.Yv <= yb) & rrect(b.X - xc, b.Z - Zc, hw, hd, r)

    def hid(X, Y, Z, n):
        if n[1] < -0.6 or n[2] > 0.3 or (n[1] < -0.2 and abs(n[0]) > abs(n[2])):
            return None                           # 頂面、正面、兩端斜面: 照原圖投影 (0° 時沒被光線打到的那幾排也一樣, 才不會一格一格跳色)
        if Y > yb - 1.2:
            return LINE                           # 四邊下緣的深線
        return SKIRT
    b.cap = b.add('cap', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden=hid)
    b.dropped = b.clip_to_sprite(grow=1)


def walls(tmpl, ctx):
    """裙邊 (前後左右四面斜壁): 平塗 #a8a6b4, 最下面一格是 #6a6878 深線 (跟原圖正面下緣一樣)"""
    a = A(tmpl)
    b = ctx['b']; yb, yt, xc = geo(b)
    cap = of_part(ctx, b.cap)
    wall = cap & where3d(ctx, lambda X, Y, Z: Y > yt + 0.7)
    # 背面裙邊 (兩端斜面已經是原圖左右那條裙邊的顏色, 不動)
    paint(a, SKIRT, wall & where3d(ctx, lambda X, Y, Z: (Z < b.Zc - DT / 2 + 1) & (np.abs(X - xc) < WT / 2)))
    paint(a, LINE, wall & where3d(ctx, lambda X, Y, Z: Y > yb - 1.2))
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: walls, 180: walls, 270: walls}
