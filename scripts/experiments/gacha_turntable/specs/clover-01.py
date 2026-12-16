"""紫色酢漿草花 (クローバー) — 立體轉盤規格。重做: 真的一朵花, 不是一張紙

實體: 一枝高約 82 格的小花, 莖底貼地, 直立。
- 花頭 (直徑約 50 格) 朝前開成一個淺杯: 五片圓花瓣從花心往外每 1 格往前 0.62 格 (約 32°),
  花瓣外緣比花心前面約 15 格。花瓣是 3 格厚的薄片。90°/270° 看到的是杯子 (上下兩片花瓣往前張成 V,
  後面是鼓起的杯底), 不是一條線。
- 花心 (黃綠): 一顆比杯底多鼓 2.5 格的小圓頂。
- 杯底後面是實心的碗 (半徑 13, 往後鼓 5 格): 花瓣根部互相疊住, 背面看不到縫。碗外圈是花瓣背面色,
  正中是綠色花托, 再往後收成小錐接莖。原圖花瓣根部之間的縫 (第 0 格本來就空) 只沿正面視線挖掉,
  從背後看 (相機俯角差 24°) 被碗擋住, 所以 135°/180°/225° 不會透出背景。
- 五片萼片: 短而寬 (根部約 2.5 格寬、長 8 格、往外變細), 平貼在碗背面, 各對著一片花瓣。描邊用葉子深綠。
- 花瓣背面: 花瓣色 (#b890e0) 平塗; 背面沒有花心的黃色、沒有正面的花脈。
- 莖: 兩格粗的圓莖 (左半深綠 #3d6b2a、右半綠 #2f8f3a, 照原圖), 從地面直直往上, 到花瓣下緣時往後彎,
  插進花托錐 (花頭是被莖從背後撐著)。
- 兩片葉子朝不同方向張開: 右上那片往右後方伸, 左下那片往左前方伸; 兩片葉子在上視圖夾約 120°。
- 第 0 格: 薄片都是從原圖每一格沿著視線放到它的深度; 花心周圍半徑 15 以內的格子要整格落在原圖輪廓裡才留
  (花瓣根部的縫不會被斜面半格蓋到); 最後 clip_to_sprite(grow=0)。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, smooth=10)

PET, PETD, PETL, PETI = '#b890e0', '#5a2a7a', '#e0c8f4', '#8a5ab8'
CEN, CEND = '#d8e060', '#a8c040'
LEAF, LEAFD = '#5fc24a', '#1f5a2a'
STD, STL = '#3d6b2a', '#2f8f3a'

CX, CY = 48.5, 33.5          # 花心 (原圖)
ZH = -4.0                     # 花心在轉軸前後的位置
SLOPE = 0.62                  # 花瓣往前翹的斜率 (約 32°)
ZSTEM = -1.0                  # 莖 (地面那段) 的深度


def spr_coords(b):
    """每格立體 (用它自己的 Z) 在正面時落在原圖的哪一格"""
    sx = b.X
    sy = b.y0 + (b.Yv - b.y0) * b.cp + (b.Z - b.Zc) * b.sp
    return sx, sy


def sheet(b, m, zfun, thick=2.0):
    """原圖 m 的每一格放到深度 zfun(sx, sy) (離轉軸往前), 前後 thick 格厚的彎曲薄片"""
    sx, sy = spr_coords(b)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    inside = np.zeros(b.X.shape, bool); inside[ok] = m[yi[ok], xi[ok]]
    zs = zfun(sx, sy)
    return inside & (np.abs(b.Z - (b.Zc + zs)) <= thick / 2)


def cup(sx, sy):
    r = np.hypot(sx - CX, sy - CY)
    return ZH + SLOPE * r


def build(b):
    a = b.a
    def is_col(x, y, cs): return hexat(a, x, y) in cs

    # --- 花心: 往前鼓的小圓頂 ---
    mc = b.take((40, 26, 57, 39), colors={CEN, CEND, '#ffffff'})
    def dome_z(sx, sy):
        r = np.hypot(sx - CX, (sy - CY) * 1.05)
        return ZH + SLOPE * 6.5 + 2.5 * np.sqrt(np.clip(1 - (r / 6.5) ** 2, 0, 1))
    sx, sy = spr_coords(b)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    inc = np.zeros(b.X.shape, bool); inc[ok] = mc[yi[ok], xi[ok]]
    zf = dome_z(sx, sy)
    vc = inc & (b.Z - b.Zc <= zf + 0.5) & (b.Z - b.Zc >= ZH - 0.5)
    cen = b.add('center', mc, vc, zc=b.Zc + ZH, hidden=lambda X, Y, Z, n: None if n[2] > 0.2 else PET)

    # --- 花瓣: 杯狀薄片 ---
    mp = b.take((20, 5, 78, 56), colors={PET, PETD, PETL, PETI})
    vp = sheet(b, mp, cup, 3.0)
    def pet_hid(X, Y, Z, n):
        # 薄片後半 (在杯面中線後面) 一律是花瓣背面色
        sy = b.y0 + (Y - b.y0) * b.cp + (Z - b.Zc) * b.sp
        if n[2] <= 0.3 or Z - b.Zc < cup(X, sy): return PET
        return None
    pp = b.add('petals', mp, vp, zc=b.Zc + ZH + 4, hidden=pet_hid)

    # --- 莖 ---
    ms = b.take((44, 49, 54, 95), colors={STD, STL})
    rows = {}
    for y, x in zip(*np.nonzero(ms)): rows.setdefault(int(y), []).append(int(x))
    pts = []
    for y in sorted(rows):
        xs = rows[y]; pts.append((y, (min(xs) + max(xs) + 1) / 2))
    ys_ = np.array([p[0] for p in pts], float) + .5; xs_ = np.array([p[1] for p in pts], float)
    vs = np.zeros(b.X.shape, bool)
    # 莖往上到花托: 49 列以上往後彎
    def stem_z(y):
        if y >= 52: return ZSTEM
        t = (52 - y) / (52 - 38.0)
        return ZSTEM + (ZH - 9.5 - ZSTEM) * min(1, t) ** 1.6
    def stem_x(y):
        if y >= ys_[0]: return float(np.interp(y, ys_, xs_))
        return xs_[0] + (CX - xs_[0]) * min(1, (ys_[0] - y) / 10)
    for yy in np.arange(37.0, 92.6, 0.25):
        P = b.P(stem_x(yy), yy, stem_z(yy))
        vs |= (b.X - P[0]) ** 2 + (b.Yv - P[1]) ** 2 + (b.Z - P[2]) ** 2 <= 1.05 ** 2
    vs &= b.occ == 0
    stem = b.add('stem', ms, vs, zc=b.Zc + ZSTEM,
          hidden=lambda X, Y, Z, n: STD if n[0] < -0.2 else STL)

    # --- 葉子: 各往不同方向張開 ---
    def leaf(region, bx, by, kx, up):
        m = b.take(region, colors={LEAF, LEAFD})
        def zf(sx, sy):
            d = np.abs(sx - bx)
            return ZSTEM + kx * d + up * 0
        v = sheet(b, m, zf, 2.0) & (b.occ == 0)
        return b.add('leaf', m, v, zc=b.Zc + ZSTEM, hidden=lambda X, Y, Z, n: None if n[2] > 0.3 else LEAF)
    leaf((51, 64, 66, 75), 50.0, 73.0, -0.3, 0)
    leaf((30, 75, 49, 83), 50.0, 81.0, 0.85, 0)

    # --- 花托 + 萼片 (背面) ---
    # 杯底後面是實心的碗: 花瓣根部互相疊在一起 (半徑 13 以內), 往後鼓成一個圓底;
    # 正中間是綠色花托, 外圈是花瓣背面色。原圖花瓣根部之間的縫 (第 0 格本來就是空的)
    # 只會被 clip 挖掉沿正面視線的那條斜隧道, 從背後看 (相機俯角差 24°) 是被碗擋住的。
    cx3, cy3, _ = b.P(CX, CY, 0)
    RB = 13.0
    rr = np.hypot(b.X - cx3, b.Yv - cy3)
    zrel = b.Z - b.Zc
    zfront = ZH + SLOPE * rr
    zback = ZH - 1.0 - 5.0 * np.sqrt(np.clip(1 - (rr / RB) ** 2, 0, 1))
    vb = (rr < RB) & (zrel <= zfront - 1.0) & (zrel >= zback) & (b.occ == 0)
    def bowl_hid(X, Y, Z, n):
        return STL if np.hypot(X - cx3, Y - cy3) < 6.5 else PET
    # 碗只放在「正面看會被花瓣或花心蓋住」的地方: 原圖輪廓往內縮 1 格再檢查, 縫邊不會漏出來
    m_in = b.mask.copy()
    k = m_in.copy(); k[1:, :] &= m_in[:-1, :]; k[:-1, :] &= m_in[1:, :]; k[:, 1:] &= m_in[:, :-1]; k[:, :-1] &= m_in[:, 1:]
    sx0, sy0 = spr_coords(b)
    xi0, yi0 = np.floor(sx0).astype(int), np.floor(sy0).astype(int)
    ok0 = (xi0 >= 0) & (xi0 < 96) & (yi0 >= 0) & (yi0 < 96)
    ins = np.zeros(b.X.shape, bool); ins[ok0] = k[yi0[ok0], xi0[ok0]]
    vb &= ins
    b._ins = ins
    bowl = b.add('bowl', np.zeros((96, 96), bool), vb, zc=b.Zc + ZH - 3, hidden=bowl_hid)
    # 碗底往後收成小錐接莖
    c1 = b.P(CX, CY + 1.0, ZH - 10.5)
    cal = b.cyl3d(b.P(CX, CY, ZH - 5.0), c1, 4.0, r1=1.6, color=STL)
    # 五片短而寬的萼片, 平貼在每片花瓣背面 (沿杯面, 在薄片正後方)
    petal_c = [(50, 18), (35, 31), (62, 31), (40, 46), (57, 46)]
    seps = []
    for (px, py) in petal_c:
        dx, dy = px - CX, py - CY; L = math.hypot(dx, dy)
        pts = []
        for t in np.arange(4.0, 12.01, 0.5):
            pts.append((CX + dx / L * t, CY + dy / L * t, ZH - 1.0 - 5.0 * math.sqrt(max(0, 1 - (t / 13.0) ** 2)) - 0.6))
        vs = np.zeros(b.X.shape, bool)
        for i, (x, y, z) in enumerate(pts):
            rr = 1.3 * (1 - 0.5 * i / (len(pts) - 1))
            P = b.P(x, y, z)
            vs |= (b.X - P[0]) ** 2 + (b.Yv - P[1]) ** 2 + (b.Z - P[2]) ** 2 <= rr ** 2
        vs &= b.occ == 0
        seps.append(b.add('sepal', np.zeros((96, 96), bool), vs, zc=b.Zc + ZH - 2, hidden=STL))

    # 描邊: 碗用花瓣的深紫線, 花托和萼片用葉子的深綠線 (預設會抓到花心的黃綠線)
    b.set_outline(bowl, PETD)
    for pid in [cal] + seps: b.set_outline(pid, LEAFD)
    # 花托錐、萼片、莖的上段都在花頭後面: 也只留在縮 1 格的輪廓裡, 正面從縫裡看不到
    ins = b._ins
    for pid in [cal] + seps + [stem]:
        drop = (b.occ == pid + 1) & ~ins & (b.Yv < b.P(CX, 40, 0)[1])
        b.occ[drop] = 0
    # 花心周圍 (半徑 15 以內) 原圖花瓣根部之間有縫: 這一圈的格子要整格都落在輪廓裡才留,
    # 斜放的花瓣、鼓起的花心邊緣才不會半格蓋到縫上
    near = (np.hypot(b.X - cx3, b.Yv - cy3) < 15) & (b.occ > 0)
    xs, Ys, zs = np.nonzero(near)
    sx, sy = b.to_spr(xs + .5, Ys + .5, zs + .5)
    good = np.ones(len(xs), bool)
    for ddx, ddy in [(-.3, 0), (.3, 0), (0, -.3), (0, .3)]:
        xi, yi = np.floor(sx + ddx).astype(int), np.floor(sy + ddy).astype(int)
        okk = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        g = np.zeros(len(xs), bool); g[okk] = b.mask[yi[okk], xi[okk]]
        good &= g
    b.occ[xs[~good], Ys[~good], zs[~good]] = 0
    b.clip_to_sprite(grow=0)
