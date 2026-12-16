"""花 (透明な黒と鉄分のある赤) — 立體轉盤規格。重做: 三朵在立體空間散開的罌粟花 + 飄落的花瓣

實體: 三朵深紅色罌粟花 (五瓣、黑色種莢、黃色花蕊), 各自一根莖插在地上, 莖底都在同一個地面高度,
所以原圖裡莖底越低的那朵越靠前 (相機往下 12°):
- 中下那朵 (B, 亮紅 #a02420): 最前面, 莖底 zoff ≈ +17, 花朝前微微朝上。
- 左邊那朵 (L, 暗紅 #8a1a1a): 中間, 莖底 zoff ≈ -12, 花臉朝左前方轉一點。
- 右上那朵 (R, 暗紅): 最後面, 莖底 zoff ≈ -17, 花臉朝右前方轉一點。
  三朵在 90° / 270° 看是前後錯開、高低不同的三個杯子, 不是一條線。

每一朵花頭: 淺杯形, 杯緣朝前張開、中心往後凹 3 格, 花瓣 2 格厚; 中間的黑色種莢是往前凸的一顆小圓頭 (側面看得到它在杯裡)。
- 正面 = 原圖 (花瓣分界的深紅線、黑色種莢、黃色花蕊)。
- 背面 = 花瓣的紅色 (同一格的花瓣分界線照樣有, 花蕊、種莢的顏色換成花瓣色), 中心一圈深綠的花萼, 莖從花萼往下接。
- 被前面那朵擋住的部分 (L 被 B 擋住的右下、R 被 L 擋住的左邊) 補成完整的花瓣, 0° 時躲在後面, 轉開時看得到。
莖: 原圖每一格莖沿視線長出 3 格厚, 深度從花頭背後一路斜到地面那一點 (所以莖在立體裡是斜的、各自往前後伸);
    莖頂往上有一段藏在花頭後面的莖接到花萼。
葉子: 左葉、右葉 2 格厚, 從莖往外伸時也往前 / 往後翹, 背面同色 (葉子本來就是薄片)。
散落的花瓣: 每一片 2 格厚、微微傾斜, 在不同深度飄著 (前後 ±20), 背面是花瓣的紅色 (亮點換成花瓣色)。原圖就是花瓣在空中散開。
做法: 全部用「原圖每一格沿相機視線長出厚度」(每一格立體只對到原圖一格), 第 0 格跟原圖一格不差; 顏色由 hidden 函式照位置、朝向決定。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, nz=96, smooth=8)

A_, BD, GR, RB, GL, GD, PK, PH, YE, RI, RK = ('#8a1a1a', '#4a0a0a', '#2e4a1e', '#a02420', '#3a6a28', '#1e3a14',
                                              '#1e0a0a', '#2a1414', '#e8c040', '#c03a30', '#d04a3a')
CENTER = {PK, PH, YE}

G_ROW = 85.5                                   # 地面在 zoff=0 時對到原圖的列

# 花頭: 中心 (x, y)、橢圓半徑 (rx, ry)、中心深度 zc、左右轉 tx (dz/dx)、上下轉 ty (dz/dy)、杯深、底色
FL = {
    'L': dict(c=(31.5, 43.5), r=(15.0, 12.5), zc=1.0, tx=0.35, ty=0.15, cup=4.0, base=A_),
    'R': dict(c=(55.5, 35.5), r=(13.5, 11.0), zc=-8.0, tx=-0.35, ty=0.15, cup=4.0, base=A_),
    'B': dict(c=(45.5, 60.5), r=(12.0, 9.0), zc=11.0, tx=0.0, ty=0.35, cup=3.5, base=RB),
}
ORDER = ['B', 'L', 'R']                         # 前 → 後


def hexmap(b):
    H = np.full((96, 96), '', object)
    for y, x in zip(*np.nonzero(b.mask)): H[y, x] = '#%02x%02x%02x' % tuple(b.a[y, x, :3])
    return H


def comps(m):
    """八連通的塊 → [(布林遮罩)]"""
    H, W = m.shape; lab = np.zeros((H, W), np.int32); k = 0; out = []
    for y in range(H):
        for x in range(W):
            if m[y, x] and not lab[y, x]:
                k += 1; st = [(y, x)]; lab[y, x] = k
                while st:
                    cy, cx = st.pop()
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            ny, nx = cy + dy, cx + dx
                            if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and not lab[ny, nx]: lab[ny, nx] = k; st.append((ny, nx))
                out.append(lab == k)
    return out


def sprite_xy(b):
    """每格立體 (正面那一刻) 落在原圖哪一格"""
    zoff = b.Z - b.Zc
    sy = b.y0 + (b.Yv - b.y0) * b.cp + zoff * b.sp
    xi = np.floor(b.X).astype(int); yi = np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    return np.clip(xi, 0, 95), np.clip(yi, 0, 95), ok, zoff


def extrude(b, m, lo, hi):
    """原圖 m 這幾格沿相機視線長出厚度: zoff 在 lo..hi 之間 (96×96 陣列)"""
    xi, yi, ok, zoff = sprite_xy(b)
    inm = ok & m[yi, xi]
    return inm & (zoff >= lo[yi, xi]) & (zoff <= hi[yi, xi])


def spr(b, X, Y, Z):
    x, y = b.to_spr(X, Y, Z)
    return int(math.floor(x)), int(math.floor(y))


def build(b):
    H = hexmap(b)
    yy, xx = np.mgrid[0:96, 0:96]
    px, py = xx + .5, yy + .5
    red = b.mask & np.isin(H, [A_, BD, RB, PK, PH, YE, RI, RK])
    green = b.mask & np.isin(H, [GR, GL, GD])

    # ---- 紅色: 分成三朵花頭 + 散落的花瓣 ----
    heads = np.zeros((96, 96), bool); petals = []
    for c in comps(red):
        if c.sum() > 60: heads |= c
        else: petals.append(c)
    nd = {}
    for k, f in FL.items():
        nd[k] = np.hypot((px - f['c'][0]) / f['r'][0], (py - f['c'][1]) / f['r'][1])
    own = {k: np.zeros((96, 96), bool) for k in FL}
    for y, x in zip(*np.nonzero(heads)):
        h = H[y, x]
        if h in (RB, RK): k = 'B'
        else:
            cand = ['L', 'R'] if h == A_ else ['B', 'L', 'R']
            k = min(cand, key=lambda q: nd[q][y, x])
        own[k][y, x] = True

    def surf(k):
        """花頭的杯面 (花瓣中線) 在每一格原圖的深度"""
        f = FL[k]; dx, dy = px - f['c'][0], py - f['c'][1]
        rr = np.clip(nd[k], 0, 1.2)
        return f['zc'] + f['tx'] * dx + f['ty'] * dy - f['cup'] * (1 - rr ** 2)

    S = {k: surf(k) for k in FL}
    dom = {}
    for i, k in enumerate(ORDER):
        d = own[k].copy()
        fill = (nd[k] <= 0.92) & ~own[k]                                      # 被前面那朵擋住的: 補成完整花瓣 (要在前面那朵的後面)
        for j in ORDER[:i]:
            d |= fill & own[j] & (S[k] + 1.2 < S[j] - 1.2)
        dom[k] = d

    for k in ORDER:
        f = FL[k]; s = S[k]
        lo, hi = s - 1.0, s + 0.95
        cen = own[k] & np.isin(H, [PK, PH])
        hi = np.where(cen, f['zc'] - f['cup'] + 3.2, hi)                     # 種莢往前凸
        vox = extrude(b, dom[k], lo, hi)
        cx, cy = f['c']; ownk = own[k]; base = f['base']

        def hid(X, Y, Z, n, ownk=ownk, base=base, cx=cx, cy=cy, f=f, s=s):
            x, y = spr(b, X, Y, Z)
            if not (0 <= x < 96 and 0 <= y < 96): return base
            back = (Z - b.Zc) < s[y, x] - 0.05 and n[2] < 0.3                  # 花瓣中線後面那一層 = 背面
            if back:
                if (x + .5 - cx) ** 2 / 1.0 + (y + .5 - cy) ** 2 <= 2.2 ** 2: return GD      # 花萼
                if (x + .5 - cx) ** 2 + (y + .5 - cy) ** 2 <= 3.6 ** 2: return GR
                if ownk[y, x] and H[y, x] == BD: return BD
                return base
            if ownk[y, x]:
                h = H[y, x]
                if h in CENTER and (Z - b.Zc) < s[y, x]: return base
                return h
            return base
        pid = b.add('head' + k, np.zeros((96, 96), bool), vox, zc=b.Zc + f['zc'], hidden=hid)
        b.set_light(pid, 'own'); b.set_outline(pid, BD)

    # ---- 莖 ----
    stems = {'L': green & (xx <= 31) & (yy >= 54) & np.isin(H, [GR]),
             'B': green & (xx >= 32) & (xx <= 47) & (yy >= 64) & np.isin(H, [GR]),
             'R': green & (xx >= 48) & (yy >= 46) & np.isin(H, [GR])}
    stem_z = {}
    for k, m in stems.items():
        ys_ = np.nonzero(m)[0]; ytop, ybot = ys_.min(), ys_.max()
        f = FL[k]
        ztop = f['zc'] - f['cup'] - 2.0
        zbot = (ybot + 1 - G_ROW) / b.sp
        zl = ztop + (zbot - ztop) * np.clip((py - ytop) / max(1, ybot + 1 - ytop), 0, 1)
        stem_z[k] = (zl, ytop)
        vox = extrude(b, m, zl - 1.5, zl + 1.5)
        pid = b.add('stem' + k, np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=('plain', GR))
        b.set_light(pid, 'own')
        # 藏在花頭後面、往上接到花萼的那段莖
        xs_t = np.nonzero(m[ytop])[0]; xt = xs_t.mean() + .5
        cx, cy = f['c']
        b.wire([b.P(xt, ytop + .5, ztop), b.P((xt + cx) / 2, (ytop + cy) / 2 + 2, ztop - .5), b.P(cx, cy, f['zc'] - f['cup'] - 1.2)], GR, r=1.0)

    # ---- 葉子 ----
    leaves = green & ~stems['L'] & ~stems['B'] & ~stems['R']
    for m in comps(leaves):
        ys_, xs_ = np.nonzero(m)
        k = 'L' if xs_.mean() < 40 else 'R'
        zl, _ = stem_z[k]
        # 接莖的那一點 (葉子最靠近莖的那一格)
        sx = np.nonzero(stems[k]); d2 = None
        best = None
        for y, x in zip(ys_, xs_):
            dd = (sx[0] - y) ** 2 + (sx[1] - x) ** 2; i = int(dd.argmin())
            if best is None or dd[i] < best[0]: best = (dd[i], sx[1][i] + .5, sx[0][i] + .5)
        ax, ay = best[1], best[2]
        z0 = zl[int(ay), int(ax)]
        dist = np.hypot(px - ax, py - ay)
        tilt = 0.45 if k == 'L' else -0.45                                     # 左葉往前翹、右葉往後翹
        zz = z0 + tilt * dist
        vox = extrude(b, m, zz - 1.0, zz + 0.95)
        pid = b.add('leaf', np.zeros((96, 96), bool), vox, zc=b.Zc + z0,
                    hidden=lambda X, Y, Z, n, m=m: (lambda p: H[p[1], p[0]] if (0 <= p[0] < 96 and 0 <= p[1] < 96 and m[p[1], p[0]]) else GL)(spr(b, X, Y, Z)))
        b.set_light(pid, 'own'); b.set_outline(pid, GD)

    # ---- 散落的花瓣: 各自在不同深度飄著 ----
    ZS = [14, -18, 6, -10, 19, -4, 10, -20, 2, -14, 16, -7, 8, -16]
    TL = [(.3, -.2), (-.3, .25), (.2, .3), (-.25, -.3), (.35, .1), (-.2, .2)]
    petals.sort(key=lambda c: (np.nonzero(c)[1].mean()))
    for i, m in enumerate(petals):
        ys_, xs_ = np.nonzero(m); cx, cy = xs_.mean() + .5, ys_.mean() + .5
        tx, ty = TL[i % len(TL)]
        zz = ZS[i % len(ZS)] + tx * (px - cx) + ty * (py - cy)
        vox = extrude(b, m, zz - 1.0, zz + 0.95)

        def phid(X, Y, Z, n, m=m):
            x, y = spr(b, X, Y, Z)
            h = H[y, x] if (0 <= x < 96 and 0 <= y < 96 and m[y, x]) else A_
            if n[2] < -0.35 and h == RI: return A_
            return h or A_
        pid = b.add('petal', np.zeros((96, 96), bool), vox, zc=b.Zc + ZS[i % len(ZS)], hidden=phid)
        b.set_light(pid, 'own'); b.set_outline(pid, BD)

    b.claimed |= b.mask
    b.clip_to_sprite(grow=0)
