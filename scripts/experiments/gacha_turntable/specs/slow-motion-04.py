"""花 (スローモーション) — 立體轉盤規格。重做: 一束有深度的花 (以前整束是一張紙, 90° 只剩一條線)

實體: 手綁的小花束, 高約 75 格, 莖在麻繩蝴蝶結那裡收成一把 (轉軸就在那把莖上), 下面一截莖直直往下到地面。
花材往四面八方張開, 合起來是一團前後約 30 格深的花叢:
- 雛菊 4 朵: 花頭是 3 格厚的圓盤, 中間黃心往前凸 1 格; 花面各自朝外、微微朝上 (左邊那朵朝左、右邊兩朵朝右)。
  深度: 左上 +6、右上 −9 (在後面, 它的莖被中間那朵擋住, 跟原圖一致)、右中 +8、左下 +12 (最前面)。
  背面: 白色花瓣 (花瓣分隔線照正面鏡像), 中間是綠色花萼, 莖從花萼接出來; 側面是花瓣的白、淡灰邊。
- 薰衣草 3 支 (紫色穗): 上中那支在最後面 (−12)、左邊 −5、右邊 −7。穗 3 格粗, 前後同色 (穗本來就是圓的)。
- 黃色小花 (金合歡那種細碎黃花) 3 簇: 每一小撮放在不同深度 (前後錯開 ±2), 側面看也是一團。
- 葉子 3 片: 2 格薄, 從莖上斜斜伸出去: 左葉往左後、中葉往右後、右葉往右前, 所以轉到側面時看得到葉子的形狀。
- 莖: 每一根莖照原圖的線, 從花頭底下 (那朵花的深度) 直直斜到蝴蝶結 (深度收到花的 3 成), 所以是一根根 3D 的直線往中間收。
  原圖每根莖的像素先分給最近的那條「莖的路線」(手量的折線), 再照路線上的位置內插深度。
- 麻繩蝴蝶結: 第 71..73 列的那一圈繩子做成繞著整把莖的橢圓圈 (左右半徑 11.5、前後 6), 前後兩面都是麻繩色;
  上面兩個蝴蝶結圈貼在繩圈正前面; 垂下的兩條繩尾在莖的前面。
- 綁住以下的莖: 原圖看得到的 3 根莖, 每根前後各再放一根 (深度 −4、0、+4), 從斜角看是一把 9 根的莖。

每一格立體都只對到原圖的一格 (沿第 0 格的視線長出厚度), 所以第 0 格就是原圖; 0° 看不到的面用每個零件自己的顏色規則。
沒有用補畫視角。
斜著長的薄片邊上那格偶爾會被隔壁光線擦到 (第 0 格多一格): trim_extra() 用算圖的光線打一次第 0 格, 打到原圖外面的格子挖掉。
第 0 格: 多出來 0 格; 不同約 21 格 (2%), 都是花頭、莖斜面邊上同一格被兩條光線打到, 顯示成隔壁那格的顏色。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, nz=96, smooth=3)

GREEN, DGREEN = '#5a9a3a', '#3a6a28'
WHITE, PGREY, ORANGE, YEL = '#ffffff', '#c8c8d4', '#c09010', '#f8c830'
TWINE, TWINE_L = '#a08050', '#c8a878'
PURPLE = {'#b89ae0', '#8a6ac0', '#d8c8f0'}
SPRIG = {'#f8e070', '#c09010'}

# 雛菊: (框 x0, y0, x1, y1), 深度, 左右傾斜 sx (正 = 花面朝左)
DAISIES = [((24, 25, 37, 35), 6.0, 0.5),
           ((56, 21, 69, 31), -9.0, -0.5),
           ((50, 35, 63, 45), 8.0, -0.4),
           ((36, 51, 49, 61), 12.0, 0.1)]
SY = 0.35                                  # 花面朝上傾 (下緣比上緣往前)
LAVS = [((44, 14, 48, 28), -12.0), ((23, 42, 26, 55), -5.0), ((68, 32, 72, 46), -7.0)]
SPRIGS = [((47, 29, 55, 35), -3.0), ((35, 41, 42, 47), -4.0), ((64, 49, 72, 55), 6.0)]
# 葉子: (框, 基部 x, 基部深度, 每往外一欄深度變多少, 外側方向 −1 = 往左)
LEAVES = [((24, 53, 33, 60), 33, 1.0, -0.8, -1),
          ((54, 46, 62, 53), 54, 5.0, -1.1, 1),
          ((63, 54, 72, 61), 63, 0.0, 1.0, 1)]
# 莖的路線: 原圖座標的折線 + 頭尾的深度 (頭 = 接花的那端)
STEMS = [
    ([(31, 36), (33, 41), (35, 47), (37, 52), (40, 62), (44, 70)], 8.0, 3.0),      # 左上雛菊
    ([(62, 32), (60, 36), (57, 46)], -7.0, -5.0),                                     # 右上雛菊 (後半段被擋住)
    ([(56, 45), (55, 47), (55, 55), (54, 60), (53, 64), (52, 72)], 10.0, 3.0),     # 右中雛菊
    ([(43, 62), (44, 66), (46, 72)], 14.0, 4.0),                                      # 左下雛菊
    ([(46, 23), (46, 35), (47, 46), (47, 61), (48, 72)], -12.0, -3.0),             # 上中薰衣草
    ([(25, 51), (26, 53)], -5.0, -4.6),                                               # 左薰衣草 → 接到左葉
    ([(70, 41), (68, 45), (64, 52), (60, 58), (56, 66), (55, 70)], -7.0, -2.0),    # 右薰衣草
    ([(50, 34), (50, 44), (49, 46), (49, 72)], -3.0, -1.0),                           # 上中黃花
    ([(38, 47), (39, 50), (41, 60)], -4.0, -3.0),                                     # 左黃花 (被左下雛菊擋住)
    ([(33, 61), (38, 67), (42, 71)], 1.0, 1.0),                                       # 左葉
    ([(54, 52), (53, 56), (52, 61), (51, 70)], 5.0, 2.0),                             # 中葉
    ([(63, 61), (60, 64), (57, 68)], 0.0, 0.0),                                       # 右葉
]
TIE_Y = 70.5            # 這列以下 (蝴蝶結附近) 的莖都收到一把裡
BAND_ROWS = (71, 73)
BAND_XA, BAND_RX, BAND_RZ = 49.0, 11.5, 6.0
BUNDLE_LAYERS = [(-4.6, -3.4), (-0.6, 0.6), (3.4, 4.6)]


def hexmap(b):
    H = np.full((96, 96), '', object)
    for y, x in zip(*np.nonzero(b.mask)): H[y, x] = hexat(b.a, x, y)
    return H


def extrude(b, m, lo, hi, name, hid=None):
    """原圖 m 這幾格沿第 0 格的視線長出厚度: 深度 (離轉軸往前) 在 lo..hi 之間 (數字或 96×96 陣列)。
    每一格立體只對到原圖一格, 所以第 0 格不會多也不會少。hid 不給 = 那一格原圖的顏色 (前後同色)"""
    zoff = b.Z - b.Zc
    sy = b.y0 + (b.Yv - b.y0) * b.cp + zoff * b.sp
    xi = np.floor(b.X).astype(int); yi = np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    xi_, yi_ = np.clip(xi, 0, 95), np.clip(yi, 0, 95)
    inm = ok & m[yi_, xi_]
    LO = lo[yi_, xi_] if isinstance(lo, np.ndarray) else lo
    HI = hi[yi_, xi_] if isinstance(hi, np.ndarray) else hi
    vox = inm & (zoff >= LO) & (zoff <= HI)
    Hm = b._hex
    from collections import Counter
    dflt = Counter(Hm[m].tolist()).most_common(1)[0][0]

    def own(X, Y, Z, n):
        x, y = b.to_spr(X, Y, Z)
        x, y = int(math.floor(x)), int(math.floor(y))
        if 0 <= x < 96 and 0 <= y < 96 and m[y, x]: return Hm[y, x]
        return dflt
    pid = b.add(name, np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=hid or own)
    b.set_light(pid, 'own')
    return pid


def seg_dist(px, py, pts):
    """每一格到折線的最近距離, 和最近點在折線上的位置 (0 = 頭, 1 = 尾)"""
    P = np.array(pts, float) + .5
    L = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    best = np.full(px.shape, 1e9); tpos = np.zeros(px.shape)
    for i in range(len(P) - 1):
        a, c = P[i], P[i + 1]; d = c - a; l2 = d @ d
        t = np.clip(((px - a[0]) * d[0] + (py - a[1]) * d[1]) / l2, 0, 1)
        dist = np.hypot(px - a[0] - t * d[0], py - a[1] - t * d[1])
        sel = dist < best
        best[sel] = dist[sel]; tpos[sel] = ((L[i] + t * math.sqrt(l2)) / L[-1])[sel]
    return best, tpos


def build(b):
    b._hex = Hm = hexmap(b)
    M = b.mask
    ys, xs = np.mgrid[0:96, 0:96]
    used = np.zeros((96, 96), bool)

    def grab(m):
        m = m & M & ~used; used[:] |= m; return m

    def box(r): return (xs >= r[0]) & (xs <= r[2]) & (ys >= r[1]) & (ys <= r[3])
    col = lambda *cs: np.isin(Hm, list(cs))

    # 1) 雛菊花頭
    for r, z0, sx in DAISIES:
        m = grab(box(r) & col(WHITE, PGREY, ORANGE, YEL))
        gy, gx = np.nonzero(m & col(YEL))
        cx, cy = gx.mean() + .5, gy.mean() + .5
        d = z0 + sx * (xs + .5 - cx) + SY * (ys + .5 - cy)
        core = m & col(YEL, ORANGE)
        lo, hi = d - 1.2, d + 1.2 + core * 1.0

        def dhid(X, Y, Z, n, m=m, cx=cx, cy=cy, z0=z0, sx=sx):
            x, y = b.to_spr(X, Y, Z)
            u = (Z - b.Zc) - (z0 + sx * (x - cx) + SY * (y - cy))       # 離花面中間那層多遠 (正 = 前)
            nf = np.array([-sx, -SY, 1.0]); nf /= np.linalg.norm(nf)
            f = float(n @ nf)
            r = math.hypot(x - cx, y - cy)
            if f > 0.35: return None                                       # 朝前: 照原圖
            if f < -0.35 and u < 0:                                        # 背面: 花萼 + 花瓣 (分隔線照正面鏡像)
                if r < 1.8: return DGREEN
                if r < 2.9: return GREEN
                mx, my = int(math.floor(2 * cx - x)), int(math.floor(y))
                h = Hm[my, mx] if 0 <= mx < 96 and 0 <= my < 96 and m[my, mx] else PGREY
                return WHITE if h in (YEL, ORANGE) else h
            return WHITE if r < 5.3 else PGREY                             # 側面: 花瓣的白, 最外緣淡灰
        extrude(b, m, lo, hi, 'daisy', hid=dhid)

    # 2) 薰衣草穗
    for r, z0 in LAVS:
        m = grab(box(r) & np.isin(Hm, list(PURPLE)))
        extrude(b, m, z0 - 1.2, z0 + 1.2, 'lavender')

    # 3) 黃色小花: 每一小撮 (8 連通) 前後錯開
    for r, z0 in SPRIGS:
        m = grab(box(r) & np.isin(Hm, list(SPRIG)))
        lab, sizes = components(m)
        for k in range(1, len(sizes)):
            jz = (-2.0, 1.5, 0.0, 2.5, -1.0)[k % 5]
            extrude(b, lab == k, z0 + jz - 1.0, z0 + jz + 1.0, 'sprig')

    # 4) 葉子
    for r, xb, zb, k, side in LEAVES:
        m = grab(box(r) & col(GREEN, DGREEN))
        d = zb + k * np.abs(xs + .5 - (xb + .5))
        extrude(b, m, d - 0.7, d + 0.7, 'leaf')

    # 5) 莖 (蝴蝶結以上): 每格分給最近的路線, 深度照路線內插
    stem = grab(col(GREEN, DGREEN) & (ys < BAND_ROWS[0]))
    py, px = ys + .5, xs + .5
    best = np.full((96, 96), 1e9); dep = np.zeros((96, 96))
    for pts, z0, z1 in STEMS:
        dist, t = seg_dist(px, py, pts)
        sel = dist < best
        best[sel] = dist[sel]; dep[sel] = (z0 + (z1 - z0) * t)[sel]
    extrude(b, stem, dep - 0.8, dep + 0.8, 'stem')

    # 6) 麻繩: 繞著整把莖的繩圈 (前後兩面) + 正前面的蝴蝶結圈 + 垂下的繩尾
    tw = col(TWINE, TWINE_L)
    band = grab(tw & (ys >= BAND_ROWS[0]) & (ys <= BAND_ROWS[1]))
    u = np.clip((xs + .5 - BAND_XA) / BAND_RX, -1, 1)
    zf = BAND_RZ * np.sqrt(np.maximum(1 - u * u, 0))
    def bhid(X, Y, Z, n):
        x, _ = b.to_spr(X, Y, Z)
        uu = min(abs(x - BAND_XA) / BAND_RX, 1)
        zz = BAND_RZ * math.sqrt(max(1 - uu * uu, 0))
        if n[1] < -0.6 and abs(Z - b.Zc) < zz - 2.4: return GREEN        # 繩圈上面: 從中間穿過去的莖
        return TWINE
    extrude(b, band, -zf, zf, 'band', hid=bhid)
    bow = grab(tw & (ys < BAND_ROWS[0]))
    extrude(b, bow, 4.8, 6.8, 'bow')
    tails = grab(tw)
    extrude(b, tails, 4.6, 5.8, 'tail')

    # 7) 綁住以下的莖: 每根前後再放兩根
    low = grab(col(GREEN, DGREEN))
    for lo, hi in BUNDLE_LAYERS:
        extrude(b, low, lo, hi, 'bundle')
    rest = M & ~used
    if rest.any(): print('沒分到的像素', [(int(x), int(y), Hm[y, x]) for y, x in zip(*np.nonzero(rest))])
    trim_extra(b)


def trim_extra(b):
    """斜著長出厚度的薄片 (莖、斜的花面), 邊上那格有時會被隔壁 (原圖外面) 那條光線擦到, 第 0 格多出一格。
    用跟算圖一樣的光線打一次第 0 格, 打到原圖外面的格子挖掉, 重複到沒有為止"""
    for _ in range(6):
        axis, vshift = b.framing(b.occ)
        bad = []
        for u, v, key in b.hit_pass(b.occ, 0, axis, vshift):
            sx, sy = u - int(S / 2 - math.floor(axis[0])), v - int(S / 2 + vshift - b.y0)
            if not (0 <= sx < 96 and 0 <= sy < 96 and b.mask[sy, sx]): bad.append(key)
        if not bad: break
        for k in bad: b.occ[k] = 0
