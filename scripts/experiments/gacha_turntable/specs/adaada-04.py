"""藍色大葉片 (婀娜婀娜) — 立體轉盤規格。

實體: 地上冒出來的一小叢淺藍色長柄心形大葉片, 約 90 格高、95 格寬、30 格深。三片葉子各長在自己的長柄上,
柄腳從地面一小塊地方 (x 33..55) 冒出來, 往外、往前伸到葉子底部。葉子朝不同方向張開 (一叢, 不是一張紙):
- 中間大葉 (中心約 (46,33), 半徑 22, 尖端朝上): 繞直立軸轉約 24° 朝右前 (左緣往前、右緣往後, 斜率 −0.45),
  往後仰約 14° (尖端比底部後 12 格), 葉面沿中肋往前彎成淺碗 (兩邊邊緣比中肋前 3 格)。
  所以 90°/270° 看大葉不是一根棍子, 而是一片斜的、帶弧度的葉面。
- 左小葉 (中心約 (16,48)): 葉面轉向左前 (左緣往後、右緣往前), 略往後仰。
- 右小葉 (中心約 (80,52)): 葉面轉向右前 (右緣往後、左緣往前), 略往後仰。
  所以 90°/270° 看是一叢往前後張開的扇形, 不會只剩一條線。

形狀 (照 glory-02 的做法): 每片葉子是一片約 3–4 格厚 (前後 ±2) 的斜平面薄片 (再薄的話斜著看光線會從階梯縫漏過去, 看到後面那片葉子), 用「原圖那一格 → 那一格的深度」長出來,
  只長在原圖那片葉子裡的位置 (上下 0.15 列至少一邊也在), 第 0 格的投影就是原圖。
- 葉柄: 圓柱 (左右柄半徑 2.2、中柄 2.0; 中柄原圖沒描邊, 切左右兩半各給描邊色 C / D), 從地面 (深度約 −1) 斜伸到葉子底部 (接在葉片後面 1 格), 最後 clip_to_sprite 修邊。

每一面:
- 正面: 原圖 (葉脈、亮面、描邊)。
- 背面: 葉子背面比正面淡 — 原圖投影過來的葉脈和描邊照樣 (葉脈兩面都看得到, 位置跟著投影所以自然左右相反),
  中間色 #7fb8e8 和亮點 #d0ecff 都換成淡色 #a8d4f5。葉脈投到葉片中面再取色, 階梯上不會斷。
  (判斷「正面那一側 / 背面那一側」看這格背後、背面方向的鄰格是不是空的; 薄片的法向量抹平後不可靠。)
- 側面: 葉片的薄邊是描邊深藍; 葉柄深藍 (中柄背面 #4a88c8)。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, smooth=10)

A, B, C, D, E = '#2a5a98', '#a8d4f5', '#7fb8e8', '#4a88c8', '#d0ecff'

# 葉子平面: 深度 z = z0 + a*(x-cx) + c*(y-cy)  (原圖座標, z = 離轉軸往前幾格)
LEAF = {
    'big':   dict(cx=46.5, cy=53.0, z0=3.0, a=-0.45, c=0.25, cup=3.0, R=22.0),
    'left':  dict(cx=16.5, cy=48.0, z0=1.0, a=0.80, c=0.15),
    'right': dict(cx=80.0, cy=52.0, z0=-2.0, a=-0.80, c=0.15),
}


def zleaf(k, x, y):
    p = LEAF[k]
    z = p['z0'] + p['a'] * (x - p['cx']) + p['c'] * (y - p['cy'])
    if p.get('cup'):                                   # 葉面沿中肋往前彎成淺碗: 兩半邊緣比中肋前 cup 格
        z = z + p['cup'] * ((x - p['cx']) / p['R']) ** 2
    return z


def slope_x(k, x):
    # 葉面在 x 方向的斜率 (判斷背面那一側用)
    p = LEAF[k]
    return p['a'] + (2 * p['cup'] * (x - p['cx']) / p['R'] ** 2 if p.get('cup') else 0.0)


def build(b):
    py, px = np.mgrid[0:96, 0:96] + .5
    M = b.mask
    big = M & (px >= 24) & (px <= 69) & (py <= 54) & ((py <= 18) | ((px - 46.5) ** 2 + (py - 32.5) ** 2 <= 22.6 ** 2))
    left = M & (px <= 34) & (py >= 32) & (py <= 66) & ~big
    right = M & (px >= 60) & (py >= 34) & (py <= 69) & ~big
    masks = dict(big=big, left=left, right=right)

    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    xi_c, yi_c = np.clip(xi, 0, 95), np.clip(yi, 0, 95)
    ya = np.clip(np.floor(sy - 0.15).astype(int), 0, 95)
    yb = np.clip(np.floor(sy + 0.15).astype(int), 0, 95)
    inside = lambda m: (m[ya, xi_c] | m[yb, xi_c]) & m[yi_c, xi_c]

    def back_col(k):
        def f(X, Y, Z, n):
            # 背面 / 薄邊: 原圖投影過來; 在葉片後半 (背面那一側) 的中間色換淡色, 前半 (階梯的側邊) 照原圖
            xf, yf = b.to_spr(X, Y, Z)
            # 這格露在葉子哪一側: 後面 (Z-1) 是空的, 或背面那個方向的左右鄰居是空的 = 背面那一側; 否則是正面那一側 (階梯的側邊)
            ix, iy, iz = int(X), int(Y), int(Z)
            a_ = slope_x(k, xf); occ = b.occ
            back = occ[ix, iy, iz - 1] == 0 or (a_ > 0 and occ[ix + 1, iy, iz] == 0) or (a_ < 0 and occ[ix - 1, iy, iz] == 0)
            front = not back
            xf, yf = b.to_spr(X, Y, b.Zc + zleaf(k, xf, yf))      # 投到葉片中面: 階梯面上的葉脈才不會斷成一截一截
            x, y = int(min(95, max(0, math.floor(xf)))), int(min(95, max(0, math.floor(yf))))
            if not M[y, x]: return A
            h = hexat(b.a, x, y)
            if front: return h
            return {C: B, E: B}.get(h, h)
        return f

    for k in ('left', 'right', 'big'):                     # 前面的先放: 左葉蓋在大葉前
        zf = b.Zc + zleaf(k, sx, sy)
        vox = ok & inside(masks[k]) & (np.abs(b.Z - zf) <= 2.0)
        pid = b.add('leaf', masks[k], vox,
                    zc=float(b.Zc + LEAF[k]['z0']), hidden=back_col(k))
        b.set_outline(pid, A)
    b.claimed |= big | left | right

    # 葉柄: 地面 → 葉子底部 (接在葉片後面)
    stems = [
        ((34.5, 93.5, -1.0), (21.0, 64.5, zleaf('left', 21.0, 64.5) - 1.0), 2.2, A),
        ((43.5, 93.5, -2.0), (46.0, 51.0, zleaf('big', 46.0, 51.0) - 1.0), 2.0, D),
        ((52.5, 93.5, -1.0), (71.0, 66.5, zleaf('right', 71.0, 66.5) - 1.0), 2.2, A),
    ]
    def cyl_vox(p0, p1, r):
        p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; L2 = d @ d
        q0, q1, q2 = b.X - p0[0], b.Yv - p0[1], b.Z - p0[2]
        t = (q0 * d[0] + q1 * d[1] + q2 * d[2]) / L2
        e0, e1, e2 = q0 - t * d[0], q1 - t * d[1], q2 - t * d[2]
        return (t >= 0) & (t <= 1) & (e0 * e0 + e1 * e1 + e2 * e2 <= r * r), t, p0, d
    nomask = np.zeros((96, 96), bool)
    for i, ((x0, y0, z0), (x1, y1, z1), r, col) in enumerate(stems):
        p0, p1 = b.P(x0, y0, z0), b.P(x1, y1, z1)
        vox, t, q, d = cyl_vox(p0, p1, r)
        zc = float(p0[2] + p1[2]) / 2
        if i == 1:
            # 中柄原圖沒有描邊 (左 1 欄淺色 C、右 2 欄 D): 切成左右兩半, 描邊色各用原圖那一側的顏色
            xc = q[0] + t * d[0]
            lft = vox & (b.X < xc - 0.5)
            pl = b.add('stem', nomask, lft, zc=zc, hidden=lambda X, Y, Z, n: D)
            pr = b.add('stem', nomask, vox & ~lft, zc=zc, hidden=lambda X, Y, Z, n: D)
            b.set_outline(pl, C); b.set_outline(pr, D)
        else:
            pid = b.add('stem', nomask, vox, zc=zc, hidden=lambda X, Y, Z, n, col=col: col)
            b.set_outline(pid, A)
    b.claimed[:] = True
    n = b.clip_to_sprite(grow=0)
    print('clip 挖掉', n)
