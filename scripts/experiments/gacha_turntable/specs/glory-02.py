"""白色雛菊 (グローリー) — 立體轉盤規格。

實體: 地上一小叢白色雛菊, 約 50 格高、70 格寬、25 格深。五朵花各自長在一根細莖上, 從地面一小塊地方冒出來,
花朝不同方向張開 (一叢花, 不是一張紙); 莖腳邊三片細長葉子 + 兩片藏在後面的葉子。

形狀 (原圖座標: 欄 x、列 y; zoff = 離轉軸往前幾格):
- 花: 五片「傾斜的薄圓盤」(厚約 3 格)。每朵花的盤面是一個斜平面, 用「原圖那一格 → 那一格的深度」來長,
  所以第 0 格的投影一格不差就是原圖的圓; 斜著的方向決定花朝哪裡:
    h1 頂上那朵 (40,42) r10  zoff −8, 朝上 (下緣往前)
    h2 左邊大的 (24,56) r10  zoff +3, 朝左前
    h3 右邊大的 (56,50) r10  zoff −3, 朝右上
    h4 最右小的 (67.5,61) r9 zoff +7, 朝右
    h5 最左小的 (14,66) r8   zoff −5, 朝左
  被前面的花蓋住的那一角也補滿 (只留在前面那朵的後面, 第 0 格看不到), 轉過去不會缺一塊。
  黃色花心往前鼓 1–2 格。
- 花的背面: 白色花瓣 + 灰色放射狀花瓣縫, 中間一圈淺綠花萼, 花萼後面一顆綠色小球 (花托), 莖接在那裡。
  盤緣 (側面看到的那一圈厚度) 是灰色。
- 莖: 一格粗的 wire。看得到的部分一格一格照原圖的莖走, 深度從地面慢慢變到花托的深度; 上端繞到花的背後接到花托。
  莖腳散在地面一小塊 (深度 −5..+1)。被葉子蓋住的那段莖 (h2、h4 的莖腳) 在葉子後面。
- 葉子: 細長、2 格厚的葉片, 用原圖葉子的形狀當投影, 往前或往後傾:
  左葉往後倒、中葉和右葉往前倒; 中葉、右葉後面各藏一片往後倒的同形葉子 (第 0 格被前面那片擋住),
  所以從側面看是一叢往前後張開的 V, 從背面看也有葉子在前面。葉子背面淺綠, 描邊深綠。
- 光從左上前, 亮暗交給算圖。

第 0 格: 每片花盤、葉片只長在「上下各 0.3 格都還在原圖那一塊裡」的位置 (一格立體在畫面上會蓋到上下一點),
  剩下的差異是兩朵花交界那一圈灰白對調, 以及斜的莖 (6 連通 wire) 轉彎處多出來的一格。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12)

WH, GY, YE, YD = '#ffffff', '#c8c8c0', '#f8d040', '#d8a830'
LG, SG, DG = '#5fc24a', '#2f8f3a', '#1f5a2a'

# 花: 名字, 中心 (原圖座標, 連續), 半徑, 中心深度, 斜率 a = dz/dx, c = dz/dy
HEADS = [
    # 前後順序: 前面的先 (重疊的格子歸前面那朵)
    ('h4', (67.5, 61.0), 9.0, 7.0, -0.85, 0.15),
    ('h2', (24.0, 56.0), 10.0, 3.0, 0.70, 0.30),
    ('h3', (56.0, 50.0), 10.0, -3.0, -0.55, 0.45),
    ('h1', (40.0, 42.0), 10.0, -8.0, -0.10, 0.70),
    ('h5', (14.0, 66.0), 8.0, -5.0, 0.85, 0.20),
]

# 莖: (花, 由下到上的原圖格子 (看得到的), 地面那一端的深度, 被葉子蓋住的莖腳 (原圖座标, 連續))
def _col(x, ys): return [(x, y) for y in ys]
STEMS = [
    ('h1', _col(38, range(90, 78, -1)) + _col(39, range(78, 54, -1)) + _col(40, range(54, 51, -1)), -2.0, None),
    ('h3', _col(50, range(90, 86, -1)) + _col(51, range(86, 80, -1)) + _col(52, range(80, 73, -1)) + _col(53, range(73, 66, -1))
           + _col(54, range(66, 60, -1)) + [(55, 60)], 0.0, None),
    ('h4', _col(63, range(80, 77, -1)) + _col(64, range(77, 74, -1)) + _col(65, range(74, 70, -1)) + [(66, 70)], -4.0, ((53, 76, 72, 95), 90, 81)),
    ('h2', _col(26, range(86, 81, -1)) + _col(25, range(81, 65, -1)), -5.0, ((14, 76, 33, 95), 90, 87)),
    ('h5', [(32, 90), (31, 89), (31, 88), (30, 87), (29, 86), (29, 85), (28, 84), (27, 83), (27, 82), (26, 81), (25, 80), (25, 79),
            (24, 78), (23, 77), (23, 76), (22, 75), (21, 74), (21, 73), (20, 72)], 1.0, None),
]

# 葉子: 原圖範圍, 地面深度, 往上每列往前幾格 (負 = 往後倒)
LEAVES = [
    ('左葉', (14, 76, 33, 95), -1.0, -0.55),
    ('中葉', (41, 74, 51, 95), 1.5, 0.55),
    ('右葉', (53, 76, 72, 95), 0.5, 0.50),
]
BACK_LEAVES = [   # 藏在後面、往後倒的同形葉子 (用前面那片的投影形狀)
    ('中葉後', (41, 74, 51, 95), -2.5, -0.60),
    ('右葉後', (53, 76, 72, 95), -3.5, -0.45),
]


def _hex_mask(b, cols, region=(0, 0, 95, 95)):
    x0, y0, x1, y1 = region
    m = np.zeros((96, 96), bool)
    for y in range(y0, min(y1, 95) + 1):
        for x in range(x0, min(x1, 95) + 1):
            if b.mask[y, x] and hexat(b.a, x, y) in cols: m[y, x] = True
    return m


def _spr(b):
    """每格立體在第 0 格落在原圖哪一格 (連續座標) 和整數格"""
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    return sx, sy, np.floor(sx).astype(int), np.floor(sy).astype(int)


def build(b):
    sx, sy, xi, yi = _spr(b)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    xi_c, yi_c = np.clip(xi, 0, 95), np.clip(yi, 0, 95)
    ya_c = np.clip(np.floor(sy - 0.3).astype(int), 0, 95)        # 一格立體在畫面上會蓋到上下 0.3 格: 兩端都要在原圖那塊裡面
    yb_c = np.clip(np.floor(sy + 0.3).astype(int), 0, 95)
    inside = lambda m: m[ya_c, xi_c] & m[yb_c, xi_c] & m[yi_c, xi_c]
    yc_c = np.clip(np.floor(sy - 0.15).astype(int), 0, 95)        # 葉子: 只要上緣不超出 (下緣斜邊要留住)
    yd_c = np.clip(np.floor(sy + 0.15).astype(int), 0, 95)
    inside_leaf = lambda m: m[yc_c, xi_c] & m[yd_c, xi_c] & m[yi_c, xi_c]
    cp, sp = b.cp, b.sp

    # ---------- 花 ----------
    petal = _hex_mask(b, {WH, GY, YE, YD})
    yellow = _hex_mask(b, {YE, YD})
    py, px = np.mgrid[0:96, 0:96] + .5
    own = {}
    taken = np.zeros((96, 96), bool)
    for name, (cx, cy), r, z0, a, c in HEADS:                    # 重疊的格子歸前面那朵
        circ = (px - cx) ** 2 + (py - cy) ** 2 <= (r + .8) ** 2
        own[name] = petal & circ & ~taken
        taken |= own[name]
    rest = petal & ~taken                                         # 沒分到的零星格子: 給最近的花
    for y, x in zip(*np.nonzero(rest)):
        best = min(HEADS, key=lambda h: math.hypot(x + .5 - h[1][0], y + .5 - h[1][1]) / h[2])
        own[best[0]][y, x] = True

    def zplane(h, X, Y):
        _, (cx, cy), r, z0, a, c = h
        return z0 + a * (X - cx) + c * (Y - cy)

    info = {}
    for h in HEADS:
        name, (cx, cy), r, z0, a, c = h
        zf = b.Zc + zplane(h, sx, sy)
        # 花心往前鼓
        dyel = np.hypot(sx - cx, sy - cy)
        bulge = np.where(yellow[yi_c, xi_c], 1.6 * np.sqrt(np.clip(1 - (dyel / 4.6) ** 2, 0, 1)), 0)
        slab = (b.Z >= zf - 1.4) & (b.Z <= zf + 1.4 + bulge)
        vis = ok & inside(own[name]) & slab
        # 被蓋住的那一角: 整個圓補滿, 但只留在原圖那格的主人後面
        circ = (px - cx) ** 2 + (py - cy) ** 2 <= r ** 2
        hid_px = circ & ~own[name] & b.mask
        hid = ok & hid_px[yi_c, xi_c] & slab
        if hid.any():
            front_z = np.full((96, 96), -1e9)
            for h2 in HEADS:
                if h2[0] == name: continue
                m2 = own[h2[0]]
                ys2, xs2 = np.nonzero(m2)
                front_z[ys2, xs2] = b.Zc + zplane(h2, xs2 + .5, ys2 + .5) - 1.6
            hid &= b.Z < front_z[yi_c, xi_c]
        vox = vis | hid
        gx, gy, gz = -a, -c * cp, 1 - c * sp                       # 盤面的法向量 (朝正面那邊)
        L = math.sqrt(gx * gx + gy * gy + gz * gz); Nh = np.array([gx, gy, gz]) / L
        C3 = np.array(b.P(cx, cy, z0))
        u = np.cross(Nh, [0, 1, 0]); u /= np.linalg.norm(u); v = np.cross(Nh, u)
        info[name] = (C3, Nh, r)

        def hidden(X, Y, Z, n, C3=C3, Nh=Nh, r=r, u=u, v=v):
            d = np.array([X, Y, Z]) - C3
            s = float(np.dot(n, Nh))
            if s > 0.35: return None                               # 正面: 照原圖
            if s > -0.35: return GY                                # 盤緣: 灰
            dp = d - np.dot(d, Nh) * Nh
            rho = np.linalg.norm(dp) / r
            if rho < 0.32: return LG                               # 花萼
            if rho < 0.42: return GY                               # 花萼外一圈灰 (花瓣根部)
            ang = math.atan2(np.dot(dp, v), np.dot(dp, u))
            seg = 2 * math.pi / 12
            da = abs((ang + seg / 2) % seg - seg / 2)
            if rho > 0.5 and rho < 0.9 and rho * r * math.sin(da) < 0.5: return GY   # 花瓣縫: 12 條一格寬的放射線
            return WH
        pid = b.add(name, own[name], vox, zc=float(C3[2]), hidden=hidden)
        b.set_outline(pid, GY)
        b.set_light(pid, 'own')
    for name, (C3, Nh, r) in info.items():                         # 花托: 花萼後面的小綠球
        cc = C3 - Nh * 2.2
        b.sphere3d(cc, 2.4, LG)

    # ---------- 葉子 ----------
    leafcols = {LG, DG}
    for name, reg, zb, k in LEAVES + BACK_LEAVES:
        m = _hex_mask(b, leafcols, reg)
        zf = b.Zc + zb + k * (91.5 - sy)
        vox = ok & inside_leaf(m) & (np.abs(b.Z - zf) <= 1.0)
        front = name in [l[0] for l in LEAVES]
        pid = b.add('leaf', m if front else np.zeros((96, 96), bool), vox, zc=float(b.Zc + zb),
                    hidden=(lambda X, Y, Z, n: LG if n[2] < 0.3 else None) if front else ('plain', LG))
        b.set_outline(pid, DG)
        b.take(reg, leafcols)

    # ---------- 莖 ----------
    stems = []
    for hname, pts, zb, foot in STEMS:
        C3, Nh, r = info[hname]
        cal = C3 - Nh * 2.2
        zt = cal[2] - b.Zc
        ys = [p[1] for p in pts]; ylo, yhi = max(ys), min(ys)
        P3 = []
        if foot:                                                   # 被葉子蓋住的莖腳: 沿著葉子那幾列的中間走 (在葉子後面)
            lm = _hex_mask(b, {LG, DG}, foot[0])
            for yy in range(foot[1], foot[2] - 1, -1):
                xs_ = np.nonzero(lm[yy])[0]
                if len(xs_): P3.append(b.P((xs_.min() + xs_.max() + 1) / 2, yy + .5, zb))
        for x, y in pts:
            t = (ylo - y) / max(1, ylo - yhi)
            zz = zb + (zt - zb) * (0.15 + 0.85 * t) if foot else zb + (zt - zb) * t
            P3.append(b.P(x + .5, y + .5, zz))
        P3.append(tuple(cal))
        stems.append(b.wire(P3, SG))
    b.take((0, 0, 95, 95))
    b.claimed[:] = True
    n = b.clip_to_sprite(grow=0, keep=tuple(stems))
    print('clip 挖掉', n)
