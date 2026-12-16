"""枯葉枝條 (つくし) — 立體轉盤規格。一根真的細枝, 六片捲起的枯葉各自朝不同方向垂著。
實體: 一根從左到右約 88 格長的黑色細枝 (半徑約 2 格), 像被拿在手上的單品照一樣浮著轉 (原圖就是浮著的)。相機往下看 12 度。
  所有零件都是「原圖那幾格沿深度擠出, 但每一格的深度照真實的立體位置算」: 第 0 格一格不差, 轉開後枝、葉往前後散開。

零件 (深度 = 離轉軸往前幾格, 正的朝鏡頭):
- 主枝: 圓的細枝, 截面半徑 2.2。不是一直線: 左端往前 (+11)、中段往後 (−5)、右端又往前 (+7), 像一根自然彎的小枝,
  90/270 度看是一段往前後彎的枝, 不是一個點。
- 往上的三根小岔枝 (1 格粗): 左岔枝尖端往後 7 格, 中岔枝尖端往前 7 格, 右岔枝尖端往後 6 格。
- 兩條垂葉的細葉柄: 中間那條從主枝往前垂到 C 葉 (+8), 右邊那條往後垂到 E 葉 (−7)。
- 六片枯葉 (A1, A2, B, C, D, E): 每片是捲起來的葉子, 截面是一個凸透鏡 (厚度約葉寬的 0.55 倍), 所以側面看也有份量。
  葉頂接在主枝 (或葉柄末端) 那個深度, 往下時各自往前或往後擺 (tilt), 葉面也各自繞直立軸轉一個角度 (slant),
  所以 90 度時六片葉子前後散開, 朝著不同方向。
各面設計 (只用原圖的顏色):
- 正面 (0 度): 原圖。
- 葉背: 暗紅 #8a2a1a, 中間一條 #5a1a10 的葉脈 (枯葉背面的主脈); 捲起的葉緣窄面 #5a1a10。
- 枝、岔枝、葉柄: 全部 #1e1418。描邊: 葉 #3a0e08, 枝 #1e1418。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12)

K, R, D, M, HL = '#1e1418', '#8a2a1a', '#3a0e08', '#5a1a10', '#b04a2a'

# 主枝中線 (原圖座標) 與深度
BR = [(5, 29.5), (13, 28.5), (20, 27.5), (30, 28.5), (40, 29.5), (48, 28.5), (55, 27), (62, 25.5), (70, 24.5), (78, 25.5), (86, 26.5), (93, 28)]
BZ = [(5, 11), (20, 7), (35, 0), (50, -4), (62, -5), (75, -2), (93, 7)]


def zb(x):
    return float(np.interp(x, [p[0] for p in BZ], [p[1] for p in BZ]))


# 岔枝、葉柄: (中線, 起點深度, 終點深度)
TWIGS = {
    't1': ([(24, 25.5), (28.5, 14)], zb(24), zb(24) - 7),
    't2': ([(58, 25), (60.5, 18)], zb(58), zb(58) + 4),
    't3': ([(72, 23), (78.5, 12)], zb(72), zb(72) - 6),
    's1': ([(44.5, 31.5), (53.5, 44.5)], zb(45), 8.0),
    's2': ([(82.5, 29), (88.5, 40.5)], zb(83), -7.0),
}

# 葉子: 盒子 (x0, y0, x1, y1), 頂端深度, tilt (每往下一列深度多少), slant (每往右一格深度多少)
LEAVES = {
    'A1': ((19, 28, 26, 48), zb(22), 0.30, -0.55),
    'A2': ((27, 28, 33, 44), zb(30), -0.30, 0.65),
    'B': ((36, 31, 49, 54), zb(44), 0.25, -0.75),
    'C': ((50, 44, 60, 62), 8.0, 0.20, 0.60),
    'D': ((66, 25, 78, 46), zb(70), -0.30, 0.80),
    'E': ((83, 40, 93, 57), -7.0, -0.25, -0.65),
}


def proj(pts, sx, sy):
    """點投到折線上: 回傳 (t 0..1, 距離, 中線的 y)"""
    P = np.array(pts, float)
    seg = P[1:] - P[:-1]; L = np.hypot(seg[:, 0], seg[:, 1]); cum = np.concatenate([[0], np.cumsum(L)])
    sx = np.asarray(sx, float); sy = np.asarray(sy, float)
    bd = np.full(sx.shape, 1e9); bt = np.zeros(sx.shape); by = np.zeros(sx.shape)
    for i in range(len(seg)):
        u = np.clip(((sx - P[i, 0]) * seg[i, 0] + (sy - P[i, 1]) * seg[i, 1]) / L[i] ** 2, 0, 1)
        qx, qy = P[i, 0] + u * seg[i, 0], P[i, 1] + u * seg[i, 1]
        d = np.hypot(sx - qx, sy - qy); m = d < bd
        bd[m] = d[m]; bt[m] = (cum[i] + u[m] * L[i]) / cum[-1]; by[m] = qy[m]
    return bt, bd, by


def labels(b):
    lab = np.full((96, 96), '', dtype=object)
    for y, x in zip(*np.nonzero(b.mask)):
        h = hexat(b.a, x, y)
        if h == K:
            ds = {k: proj(v[0], [x + .5], [y + .5])[1][0] for k, v in TWIGS.items()}
            ds['br'] = proj(BR, [x + .5], [y + .5])[1][0] - 1.0
            lab[y, x] = min(ds, key=lambda k: ds[k])
        else:
            for k, (bx, *_r) in LEAVES.items():
                if bx[0] <= x <= bx[2] and bx[1] <= y <= bx[3]:
                    lab[y, x] = k; break
            else:
                lab[y, x] = 'br'                                                # 主枝上那幾格暗紅 (葉柄根)
    return lab


DUMMY = np.zeros((96, 96), bool); DUMMY[0, 0] = True


def part(b, name, vox, hidden, outline):
    pid = b.add('vox', np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=hidden)
    b.parts[pid]['name'] = name; b.parts[pid]['mask'] = DUMMY
    b.set_outline(pid, outline); b.set_light(pid, 'own')
    return pid


def build(b):
    lab = labels(b)
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    L = np.where(ok, lab[np.clip(yi, 0, 95), np.clip(xi, 0, 95)], '')
    zr = b.Z - b.Zc

    # 葉子
    for name, (bx, z0, tilt, slant) in LEAVES.items():
        m2 = lab == name
        ys_, xs_ = np.nonzero(m2)
        rows = {}
        for y in set(ys_):
            xx = xs_[ys_ == y]; rows[y] = ((xx.min() + xx.max() + 1) / 2, (xx.max() - xx.min() + 1) / 2)
        ytop = ys_.min()
        mids = np.zeros(96); half = np.zeros(96)
        for y in range(96):
            if y in rows: mids[y], half[y] = rows[y]
        yc = np.clip(yi, 0, 95)
        xc, hw = mids[yc], half[yc]
        dz = z0 + tilt * (sy - ytop) + slant * (sx - xc)
        th = 0.55 * np.sqrt(np.maximum(hw ** 2 - (sx - xc) ** 2, 0)) + 0.9
        vox = (L == name) & (np.abs(zr - dz) <= th)
        nf = np.array([-slant, 0, 1.0]); nf /= np.linalg.norm(nf)

        def fn(X, Y, Z, n, mids=mids, nf=nf):
            px, py = b.to_spr(X, Y, Z)
            f = float(np.dot(n, nf))
            if f < -0.35:
                if abs(px - mids[int(np.clip(py, 0, 95))]) < 0.8: return M     # 葉背的主脈
                return R
            if abs(f) <= 0.35: return M                                         # 捲起的葉緣
            return R
        part(b, name, vox, fn, D)

    # 主枝: 圓截面
    t, d, yc = proj(BR, sx, sy)
    zz = np.interp(sx, [p[0] for p in BZ], [p[1] for p in BZ])
    h = np.maximum(0.8 * np.sqrt(np.maximum(2.2 ** 2 - (sy - yc) ** 2, 0)), 0.9)
    part(b, 'branch', (L == 'br') & (np.abs(zr - zz) <= h), ('plain', K), K)

    # 岔枝、葉柄: 一格粗, 深度沿著走
    thin = []
    for name, (pts, za, zb_) in TWIGS.items():
        t, d, _ = proj(pts, sx, sy)
        dz = za + (zb_ - za) * t
        thin += [len(b.parts)]
        part(b, name, (L == name) & (np.abs(zr - dz) <= 1.4), ("plain", K), K)
    # 同一條線再用 6 連通的 wire 補一次: 深度走得快的地方, 擠出的格子在側面會斷成一節一節
    for name, (pts, za, zb_) in TWIGS.items():
        (x0, y0), (x1, y1) = pts
        thin += [b.wire([b.P(x0 + (x1 - x0) * k / 12, y0 + (y1 - y0) * k / 12, za + (zb_ - za) * k / 12) for k in range(13)], K)]
    b.clip_to_sprite(grow=0)
    trim_edges(b, keep=thin)


def trim_edges(b, e=0.3, keep=()):
    """相機往下看, 深度很厚的一排格子, 頂面 / 底面會被擦過去的光線打到, 輪廓多一列。
    頂上沒鄰居的格子: 上緣 (Y−e) 投到原圖輪廓外就挖掉; 底下沒鄰居的格子同理看下緣。"""
    occ = b.occ > 0
    up = np.zeros_like(occ); up[:, 1:, :] = occ[:, :-1, :]
    dn = np.zeros_like(occ); dn[:, :-1, :] = occ[:, 1:, :]
    xs, Ys, zs = np.nonzero(occ)
    drop = np.zeros(len(xs), bool)
    for sel, dy in ((~up[xs, Ys, zs], -e), (~dn[xs, Ys, zs], e)):
        sx, sy = b.to_spr(xs + .5, Ys + .5 + dy, zs + .5)
        xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        inside = np.zeros(len(xs), bool); inside[ok] = b.mask[yi[ok], xi[ok]]
        drop |= sel & ~inside
    drop &= ~np.isin(b.occ[xs, Ys, zs] - 1, list(keep))             # 一格粗的岔枝、葉柄不修 (會斷)
    b.occ[xs[drop], Ys[drop], zs[drop]] = 0
