"""紅色鳥居 (FRIDAY KIDS CHINA TOWN) — 立體轉盤規格。重做: 原本是一片鼓起來的薄板, 90° 只剩一條線。
真的鳥居 (MV 裡是小神社前的朱紅鳥居, 前後長得一樣): 寬約 80、高約 76 的立體結構, 兩根柱子站在地上。
- 笠木 (最上面的黑色屋頂樑, 原圖 14..20 列): 原圖輪廓往前後長出 14 格深, 兩端翹起來的部分也整段往前後延伸 (真的笠木兩端整根往上翹)。
  每一面都是深灰黑 (#2a2c33), 底面那一條是暗紅 (#5a1010, 原圖第 20 列那條)。
- 島木 (笠木下面的紅色橫樑, 21..25 列): 10 格深的方樑, 前後一樣 (鏡像)。
- 額束 (中間的短柱, 26..35 列): 6 格深的方柱, 前後一樣。
- 兩根柱子 (26..83 列): 圓柱, 每一列的半徑照原圖那一列的寬, 往下慢慢變粗; 深度 = 寬 (真的是圓的)。
  背面、側面是朱紅色, 亮暗交給算圖。
- 貫 (下面那根穿過柱子的橫樑, 36..41 列): 6 格深的方樑, 兩端穿出柱子外, 前後一樣。
- 黑色台座 (84..89 列): 14×14 的方墩, 柱子立在正中間, 四面深灰黑。
- 注連繩 (43 列): 一條米色細繩, 在正中深度從左柱拉到右柱 (兩端接到柱子上)。
- 紙垂 (44..56 列, 四條白色鋸齒紙): 本來就是薄紙, 只有一層格子厚, 只長在原圖鋸齒的格子上 (白 + 灰, 筆畫之間是空的),
  掛在繩子下面; 背面、側面都用那一格自己的原圖色, 所以從後面看也是同樣乾淨的白灰鋸齒。
左右對稱、前後對稱, 所以背面用鏡像沒問題 (沒有字)。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=8, smooth=5)

RED, LITE, DARK, LINE, BLK, EDGE = '#e8503a', '#f0803a', '#8a1a1a', '#5a1010', '#2a2c33', '#15161b'


def run_at(b, y, xc):
    """原圖第 y 列, 包含 xc 那一段連續像素的左右端"""
    m = b.mask[y]
    if not m[xc]: return None
    x0 = xc
    while x0 > 0 and m[x0 - 1]: x0 -= 1
    x1 = xc
    while x1 < 95 and m[x1 + 1]: x1 += 1
    return x0, x1


def Yr(b, y0, y1, f):
    """原圖 y0..y1 列 (含) 在前面 f 那個平面 → 立體 Y 的範圍"""
    return b.P(0, y0, f)[1], b.P(0, y1 + 1, f)[1]


def slab(b, x0, x1, y0, y1, half, zc=None):
    """X x0..x1 (含)、原圖 y0..y1 列、前後各 half 格的方塊"""
    zc = b.Zc if zc is None else zc
    ya, yb = Yr(b, y0, y1, half)
    return (b.X >= x0) & (b.X < x1 + 1) & (b.Yv >= ya) & (b.Yv < yb) & (np.abs(b.Z - zc) < half)


def build(b):
    Zc = b.Zc
    # 笠木: 原圖 14..20 列的輪廓往前後各 7 格
    H = 7
    kas = np.zeros((96, 96), bool); kas[14:21] = b.mask[14:21]
    ya, yb = Yr(b, 14, 20, H)
    yl = b.P(0, 20, H)[1]                                       # 底面那條暗紅的高度
    vox = np.zeros(b.X.shape, bool)
    for y in range(14, 21):
        Ya, Yb = Yr(b, y, y, H)
        row = kas[y]
        sel = (b.Yv >= Ya) & (b.Yv < Yb) & (np.abs(b.Z - Zc) < H)
        xi = np.clip(np.floor(b.X).astype(int), 0, 95)
        vox |= sel & row[xi]
    # 從後面那排往上投影的頂面: 格子的上緣也要落在原圖輪廓裡, 不然正面時頂上多一排
    sy = np.floor(b.ys_of(b.Yv - 0.45, b.Z)).astype(int)
    ok = (sy >= 0) & (sy < 96)
    vox &= ok & b.mask[np.clip(sy, 0, 95), xi]
    def kas_hidden(X, Y, Z, n):
        return LINE if Y >= yl else BLK
    b.kasagi = b.add('kasagi', b.take((0, 14, 95, 20)), vox, zc=Zc, hidden=kas_hidden)
    b.set_light(b.kasagi, 'own')
    # 島木
    b.shimaki = b.add('shimaki', b.take((0, 21, 95, 25)), slab(b, 8, 83, 21, 25, 5), zc=Zc, hidden='mirror')
    # 額束
    b.add('gakuzuka', b.take((43, 26, 48, 35)), slab(b, 43, 48, 26, 35, 3), zc=Zc, hidden='mirror')
    # 柱子: 每列照原圖寬的圓
    for xc in (22, 71):
        vox = np.zeros(b.X.shape, bool)
        last = None
        for y in range(26, 84):
            r = run_at(b, y, xc)
            if y in range(36, 42) or r is None or r[1] - r[0] > 14: r = last
            last = r
            cx = (r[0] + r[1] + 1) / 2; rad = (r[1] - r[0] + 1) / 2
            Ya, Yb = Yr(b, y, y, rad * .7)
            if y == 26: Ya = b.P(0, 24, 0)[1]                  # 往上插進島木
            if y == 83: Yb = b.P(0, 86, 0)[1]                  # 往下插進台座
            vox |= (b.Yv >= Ya) & (b.Yv < Yb) & ((b.X - cx) ** 2 + (b.Z - Zc) ** 2 <= rad * rad)
        pid = b.add('pillar', b.take((xc - 6, 26, xc + 6, 83), colors={RED, LITE, DARK, LINE}), vox, zc=Zc, hidden=RED)
    # 貫
    b.add('nuki', b.take((0, 36, 95, 41)), slab(b, 10, 81, 36, 41, 3), zc=Zc, hidden='mirror')
    # 台座
    for x0, x1 in ((14, 27), (64, 77)):
        pid = b.add('base', b.take((x0, 84, x1, 89)), slab(b, x0, x1, 84, 89, 7), zc=Zc, hidden=BLK)
        b.set_light(pid, 'own')
    # 注連繩 (接到兩根柱子) + 紙垂
    rope_m = b.take((26, 43, 66, 43))
    p0, p1 = b.P(24, 43.5, 0), b.P(69, 43.5, 0)
    rope = b.wire([p0, p1], '#c89a6a')
    b.parts[rope]['mask'] = rope_m; b.owner[rope_m] = rope
    # 紙垂: 一格厚的紙條, 只有原圖鋸齒那幾格 (白 + 灰), 中間不填。
    # zoff=.5 讓 |Z-zc|<=.5 只框到一層格子 (zoff=0 時會框到兩層, 斜看就變成一塊白)。
    # 每一面 (正、背、側) 都用那一格自己在原圖的顏色: 紙從背面看是同一條鋸齒, 45°/135° 跟 225°/315° 一樣。
    zp = Zc + .5
    def shide_col(X, Y, Z, n):
        return b.sample(*b.to_spr(X, Y, zp), b.parts[shide]['mask'])
    shide = b.flat((28, 44, 66, 56), thick=1, zoff=.5, hidden=shide_col)
    b.dropped = b.clip_to_sprite(grow=0, keep=(rope,))
