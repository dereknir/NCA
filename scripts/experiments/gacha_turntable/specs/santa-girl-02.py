"""粉紅色公用電話 (サンタガール) — 立體轉盤規格。方的
原圖是斜畫的方盒子 (越後面越往右上偏 12 格), 所以用斜畫相機 + 真的盒子 (同 bugs-03 / 1999-04 的做法)。
- 機身: 寬 59、高約 37、深 40 的粉紅色盒子, 平放在桌上。
  正面 = 原圖的面板 (上緣淺色斜邊、價目卡、3×4 白色按鍵、退幣口、底座那條接縫);
  頂面 = 獨立的一層零件: 淺粉色, 四邊一條深色邊, 右後方一個投幣口 (深色長槽, 沒被正面打到的格子也照位置塗深色),
         話筒底下、後面看得到的部分也是淺粉色。
  右側: 原圖那片斜面, 打到和沒打到的格子都照原圖投影 (不補畫), 亮暗一致不會有直紋; 轉到 270° 時是側面色受光的樣子。
  左側 (補畫 90°): 跟右側 270° 時同一個顏色, 前下方是捲線出口的深色護套。
  背面 (補畫 180°): 外殼粉色, 上緣淺色邊, 左上 (背面看) 三排散熱長孔, 中下方收錢箱小門 (框線 + 鑰匙孔),
        右上無字貼標, 四角螺絲, 底座接縫; 下方電話線出口, 一條電話線躺在桌上往後拖。
- 話筒: 躺在頂面, 左端 (聽筒) 偏前、右端 (話筒) 偏後, 斜斜擺著 (yaw 34°)。兩個扁橢球的杯 (杯口朝下扣著) + 一根粗圓握把,
  hidden 全部同一個粉色; 每個杯底下一塊側面色的托架座 (box3d)。正面時視線擦過話筒邊打到頂面的那幾格, 上面墊一格 (pad),
  讓頂面轉開時不會有話筒色的點。話筒用 strict_clip (.3) 修邊, 正面不會胖一格。
- 捲線: 原圖 6 個空心圈。每圈是直立的平面環, 環面繞直立軸斜 ±37° (T=0.75, 相鄰兩圈方向相反), 相鄰兩圈在中線交會。
  每一格自己算: 在原圖那一格的視線上挑中心最準的立體格子 (第 0 格不溢出), 同一條視線前後各多一格 (側面看才連得起來),
  只靠角相連的地方補一格 (補的格子正面也要落在捲線上才補)。整條線放在機身前面一點 (中線深度 ZR+3 → ZR+1),
  轉到 90° / 180° 時伸出機身輪廓外, 看得到一圈圈; 上端接聽筒左端, 下端接進機身左側前下角。
- 相機往下看 15°, 斜畫 k = 12/40、kv = 0.041: 頂面 12 列跟原圖一樣。
- 顏色: 側面用 #d3918e = 原圖側面色 #c87880 受光亮一階 (算圖自己長出的那階), 為了左右兩側轉到正面時一樣;
  這是唯一不在原圖裡的顏色。"""
import math
import numpy as np
from parts import *
from paintkit import *

D = 40                                    # 真實深度
K, KV, ZR = 12 / D, 0.041, D / 2          # 往後 40 格往右偏 12 格、往上 12 列
KW = dict(phi=15, oblique=dict(k=K, kv=KV, zref=ZR, fade=60), keep=0.2)   # keep 調低: 右側面 (原圖那片斜面) 第 0 格打到的格子留原圖色

A_, B_, C_, D_, W_, F_ = '#e8a0a4', '#c87880', '#8a4a50', '#f8c8c8', '#ffffff', '#fde4e0'   # 面板、側面/細線、外框/深色、頂面、按鍵、亮邊
SIDE_LIT = '#d3918e'                      # 側面色受光的那一階 (見 walls)
ZL, ZRH = 7.0, -10.0                      # 話筒左杯、右杯的深度 (離轉軸)


def geo(b):
    """機身範圍: 正面那片量原圖 (x 12..70, 第 46..82 列); 底座接縫在第 80 列"""
    x0 = b.P(12, 60, ZR)[0]; x1 = b.P(71, 60, ZR)[0]
    top = b.P(40, 46, ZR)[1]; bot = b.P(40, 83, ZR)[1]
    seam = b.P(40, 80.5, ZR)[1]
    return x0, x1, top, bot, seam


def strict_clip(b, pids, e):
    """比 clip_to_sprite 更嚴: 格子中心往四個方向各挪 e 格, 都要落在原圖輪廓裡才留下"""
    xs, Ys, zs = np.nonzero(np.isin(b.occ, [p + 1 for p in pids]))
    sx, sy = b.to_spr(xs + .5, Ys + .5, zs + .5)
    ok = np.ones(len(xs), bool)
    for ddx, ddy in ((-e, -e), (e, -e), (-e, e), (e, e)):
        xi, yi = np.floor(sx + ddx).astype(int), np.floor(sy + ddy).astype(int)
        inside = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        ok &= inside & b.mask[np.clip(yi, 0, 95), np.clip(xi, 0, 95)]
    b.occ[xs[~ok], Ys[~ok], zs[~ok]] = 0


def build(b):
    x0, x1, top, bot, seam = geo(b); Zc = b.Zc
    # ---- 話筒 (先放): 兩個圓杯 (聽筒、話筒, 杯口朝下扣在托架上) + 一根圓握把, 全部同一個粉色, 不補奇怪的填充 ----
    cl = b.P(23.5, 37.5, ZL); cr = b.P(53.5, 32.0, ZRH)
    cl = (cl[0], top - 5.0, cl[2]); cr = (cr[0], top - 5.0, cr[2])
    yaw = math.degrees(math.atan2(-(cr[2] - cl[2]), cr[0] - cl[0]))
    b.hs_yaw = yaw
    def hs(X, Y, Z, n): return A_
    # 托架: 每個杯底下一塊凸起的座 (沿握把方向短、橫向寬), 側面、背面看得到杯子坐在上面
    ax_ = np.array([cr[0] - cl[0], 0, cr[2] - cl[2]]); ax_ /= np.linalg.norm(ax_)
    b.cradles = []
    for c in (cl, cr):
        b.cradles.append(b.box3d((c[0], top - 1.0, c[2]), (6, 2.2, 15), yaw=yaw, round_r=1.0, hidden=B_))
    b.cupL = b.ellipsoid3d(cl, (9.6, 5.4, 8.6), yaw=yaw, hidden=hs)
    b.cupR = b.ellipsoid3d(cr, (9.6, 5.4, 8.6), yaw=yaw, hidden=hs)
    h0 = (cl[0], cl[1] - 0.5, cl[2]); h1 = (cr[0], cr[1] - 0.5, cr[2])
    b.handle = b.cyl3d(h0, h1, 4.2, hidden=hs)
    for p in (b.cupL, b.cupR, b.handle, *b.cradles): b.set_outline(p, C_)
    b.set_light(b.cradles[0], 'own'); b.set_light(b.cradles[1], 'own')
    # ---- 機身 ----
    # 頂面那一層單獨一個零件: 話筒底下、後面看得到的頂面是淺粉色, 四邊一條深色邊 (同原圖正面上緣那條)
    Zb, Zf = Zc - ZR, Zc + ZR
    def top_col(X, Y, Z, n):
        if (X < x0 + 1) | (X > x1 - 1) | (Z < Zb + 1) | (Z > Zf - 1): return C_
        sx_, sy_ = b.to_spr(X, Y - .5, Z)
        if 59 <= sx_ < 72 and 38 <= sy_ < 41: return C_          # 投幣口 (深色長槽), 沒被打到的格子也要是深色
        return D_
    vox = (b.X >= x0) & (b.X < x1) & (b.Yv >= top) & (b.Yv < bot) & (b.Z >= Zb) & (b.Z < Zf)
    b.skin = b.add('top', np.zeros(b.mask.shape, bool), vox & (b.Yv < top + 1), zc=Zc, hidden=top_col)
    b.set_light(b.skin, 'own'); b.set_outline(b.skin, C_)
    # 其他部分: 朝前的面 (正面、右側斜面) 照原圖投影, 打到和沒打到的格子處理方式一樣, 轉開時不會一條條直紋;
    # 左側、背面交給補畫
    b.body = b.add('body', np.zeros(b.mask.shape, bool), vox & (b.Yv >= top + 1), zc=Zc, hidden='body')
    b.set_outline(b.body, C_)
    # ---- 捲線: 原圖 6 個空心圈。每一圈是一個直立的平面環 (一格粗), 環面繞直立軸轉 ±45° (相鄰兩圈方向相反),
    #      所以正面、側面看都是圈, 相鄰兩圈在中線交會 (像一節節扣在一起)。每一格用 b.P 放回原圖那一格, 第 0 格 = 原圖 ----
    T = 0.75                                              # 環面斜率 (= tan 45°): 往右 1 格往前/後 1 格
    zs = lambda y: ZR + 3 - 2.0 * (y - 45) / 22          # 中線 (脊) 的深度: 機身左前角外面 (再往後會超出格子的左邊界 X<0)
    cord = {(x, y) for y in range(41, 71) for x in range(0, 17) if b.col.get((x, y)) == B_}
    b.coils = []
    def ray_vox(x, y, za, zb):
        """原圖 (x, y) 那一格的視線上, 深度 za..zb 之間, 中心最靠近這一格中心的那個格子 (正面時不會溢到旁邊那格)"""
        best, bd = None, 9
        for t in np.linspace(za, zb, 25):
            X, Y, Z = b.P(x + .5, y + .5, t)
            v = (int(math.floor(X)), int(math.floor(Y)), int(math.floor(Z)))
            sx, sy = b.to_spr(v[0] + .5, v[1] + .5, v[2] + .5)
            d = (sx - x - .5) ** 2 + (sy - y - .5) ** 2 + .02 * (t - (za + zb) / 2) ** 2
            if d < bd: best, bd = v, d
        return {best}
    def vox_part(cells):
        vox = np.zeros(b.occ.shape, bool)
        for v in cells: vox[v] = True
        vox &= b.occ == 0
        pid = b.add('wire', np.zeros(b.mask.shape, bool), vox, zc=b.Zc, hidden=('plain', B_))
        b.parts[pid]['outline'] = B_
        return pid
    import itertools
    def bridge(v1, v2, okpix):
        """兩個只靠角相連的格子之間補格子 (6 連通), 挑一個補的格子正面時都落在捲線那幾格裡的走法"""
        d = [v2[i] - v1[i] for i in range(3)]
        steps = [i for i in range(3) for _ in range(abs(d[i]))]
        best, bn = [], 99
        for order in set(itertools.permutations(steps)):
            cur = list(v1); mid = []
            for i in order[:-1]:
                cur[i] += 1 if d[i] > 0 else -1; mid.append(tuple(cur))
            bad = 0
            for v in mid:
                sx, sy = b.to_spr(v[0] + .5, v[1] + .5, v[2] + .5)
                if (int(math.floor(sx)), int(math.floor(sy))) not in okpix: bad += 1
            if bad < bn: best, bn = mid, bad
        return best, bn
    for k in range(6):
        y0_, y1_ = 43 + 4 * k, 47 + 4 * k
        px = [(x, y) for (x, y) in cord if y0_ <= y <= y1_ and x <= 9]
        cx = sum(x for x, _ in px) / len(px) + .5; cy = (y0_ + y1_ + 1) / 2
        sg = 1 if k % 2 == 0 else -1
        px.sort(key=lambda q: math.atan2(q[1] + .5 - cy, q[0] + .5 - cx))
        zz = [zs(y + .5) + sg * T * (x + .5 - cx) for x, y in px]
        vs = [next(iter(ray_vox(x, y, z0 - 1, z0 + 1))) for (x, y), z0 in zip(px, zz)]
        cells = set(vs)
        for (x, y), z0 in zip(px, zz):                    # 每一格再往前、往後各多一格 (同一條視線上, 正面不變), 側面看線才連得起來
            cells |= ray_vox(x, y, z0 - 1.6, z0 - .6) | ray_vox(x, y, z0 + .6, z0 + 1.6)
        for v1, v2 in zip(vs, vs[1:] + vs[:1]):
            if sum(abs(v2[i] - v1[i]) for i in range(3)) > 1:
                mid, bad = bridge(v1, v2, cord)
                if bad == 0: cells |= set(mid)
        b.coils.append(vox_part(cells))
    # 上端: 原圖那幾格接到聽筒左端; 下端: 接進機身左側前下角
    up = [(9, 44), (10, 43), (11, 43), (12, 43), (13, 42), (14, 42), (15, 41), (16, 41)]
    b.coils.append(b.wire([b.P(x + .5, y + .5, zs(44) + (ZL + 4 - zs(44)) * i / (len(up) - 1)) for i, (x, y) in enumerate(up)], B_))
    dn = [(6, 67), (7, 67), (8, 67), (9, 68), (10, 69), (11, 70)]
    pts = [b.P(x + .5, y + .5, zs(min(y, 67) + .5)) for x, y in dn]
    pts += [b.P(11.5, 70.5, ZR - 4), (x0 + 1.5, pts[-1][1], b.Zc + ZR - 4)]
    b.coils.append(b.wire(pts, B_))
    b.coil = b.coils[0]
    for p in b.coils: b.set_light(p, 'own')
    # ---- 背面的電話線: 從背面右下 (背面看) 出來, 躺在桌上往後拖 ----
    yb = int(math.floor(bot)) - 1
    zb = Zc - ZR
    cx_ = x0 + 10
    b.line_x = cx_
    b.line = b.wire([(cx_, yb - 3, zb + 1), (cx_, yb - 3, zb - 1), (cx_, yb, zb - 1), (cx_ - 2, yb, zb - 5),
                     (cx_ + 1, yb, zb - 9), (cx_ - 1, yb, zb - 13)], C_)
    b.dropped = b.clip_to_sprite(grow=1, keep=(*b.coils, b.line))
    thin = (b.cupL, b.cupR, b.handle, *b.cradles)
    b.clip_to_sprite(grow=0, keep=tuple(i for i in range(len(b.parts)) if i not in thin))   # 話筒再修一次 (不放寬), 正面時跟原圖一樣大
    strict_clip(b, (b.cupL, b.cupR, b.handle), .3)        # 話筒: 格子的四角都要在原圖裡, 不然正面時邊上會胖一格
    # 話筒底下: 正面時視線從話筒邊上擦過、打到頂面的那幾格 (會被塗成話筒色, 轉開時變成頂面上的點) → 在它上面墊一格托架,
    # 讓視線先打到托架 (托架貼著話筒底, 轉開時是話筒下緣的一圈, 不是頂面上的點)
    hcol = {A_, C_, F_}
    xs, Ys, zs_ = np.nonzero(b.occ == b.skin + 1)
    sx, sy = b.to_spr(xs + .5, Ys + .5, zs_ + .5)
    pad = np.zeros(b.occ.shape, bool)
    for X, Y, Z, x_, y_ in zip(xs, Ys, zs_, np.floor(sx).astype(int), np.floor(sy).astype(int)):
        if not (y_ < 44 and b.col.get((int(x_), int(y_))) in hcol and Y > 0 and b.occ[X, Y - 1, Z] == 0): continue
        zo = Z + .5 - b.Zc; seen = True                   # 正面時看得到 (視線往鏡頭走一路沒被擋) 才墊
        for dz in np.arange(.5, 40, .5):
            q = [int(math.floor(c)) for c in b.P(x_ + .5, y_ + .5, zo + dz)]
            if not (0 <= q[0] < b.occ.shape[0] and 0 <= q[1] < b.occ.shape[1] and 0 <= q[2] < b.occ.shape[2]): break
            if b.occ[q[0], q[1], q[2]] and b.occ[q[0], q[1], q[2]] != b.skin + 1: seen = False; break
        if seen: pad[X, Y - 1, Z] = True
    b.pad = b.add('pad', np.zeros(b.mask.shape, bool), pad, zc=b.Zc, hidden=hs)
    b.set_outline(b.pad, C_)
    print('話筒底墊', int(pad.sum()))
    print('修邊挖掉', b.dropped, '話筒 yaw', round(yaw, 1))


def walls(tmpl, ctx):
    """兩側 + 背面的外殼設計 (用立體位置選面)"""
    a = A(tmpl)
    b = ctx['b']; x0, x1, top, bot, seam = geo(b); Zc = b.Zc
    body = of_part(ctx, b.body)
    wall = body & where3d(ctx, lambda X, Y, Z: Y > top + 0.6)
    paint(a, A_, wall & where3d(ctx, lambda X, Y, Z: X < x1 - 1))           # 右側斜面不動 (照原圖投影)
    deg = ctx['deg']
    side = wall & where3d(ctx, lambda X, Y, Z: (X < x0 + 1) | (X > x1 - 1)) & ~of_part(ctx, b.coil)
    g = side & where3d(ctx, lambda X, Y, Z: (X < x0 + 1) & (np.abs(Z - (Zc + ZR - 4)) < 1.6) & (np.abs(Y - (b.P(11, 70.5, ZR - 4)[1])) < 1.6))
    if deg == 180:
        bk = wall & where3d(ctx, lambda X, Y, Z: Z < Zc - ZR + 1)
        def W(fn): return bk & where3d(ctx, fn)
        paint(a, C_, W(lambda X, Y, Z: np.abs(Y - seam) < .55))                            # 底座接縫 (同正面第 80 列)
        paint(a, D_, W(lambda X, Y, Z: (Y < top + 1.6) & (X > x0 + 1) & (X < x1 - 1)))  # 上緣淺色邊
        # 散熱長孔 (背面看左上 = 大 X)
        for r in (top + 6, top + 9, top + 12):
            paint(a, B_, W(lambda X, Y, Z, r=r: (np.abs(Y - r) < .55) & (X > x1 - 24) & (X < x1 - 6) & (np.mod(X - (x1 - 24), 6) < 4)))
        # 收錢箱小門: 中下方, 框線 + 鑰匙孔
        cx = (x0 + x1) / 2; dy0, dy1 = top + 16, seam - 4
        paint(a, B_, W(lambda X, Y, Z: (np.abs(X - cx) < 11) & (Y > dy0) & (Y < dy1)))
        paint(a, A_, W(lambda X, Y, Z: (np.abs(X - cx) < 10) & (Y > dy0 + 1) & (Y < dy1 - 1)))
        ky = (dy0 + dy1) / 2
        paint(a, C_, W(lambda X, Y, Z: (np.abs(X - cx) < 1.0) & (np.abs(Y - ky) < 1.6)))
        # 無字貼標 (背面看右上 = 小 X)
        paint(a, F_, W(lambda X, Y, Z: (X > x0 + 6) & (X < x0 + 16) & (Y > top + 5) & (Y < top + 10)))
        paint(a, B_, W(lambda X, Y, Z: (X > x0 + 8) & (X < x0 + 14) & (np.abs(Y - (top + 7.5)) < .55)))
        # 四角螺絲
        for sx, sy in ((x0 + 3.5, top + 4), (x1 - 3.5, top + 4), (x0 + 3.5, seam - 3), (x1 - 3.5, seam - 3)):
            paint(a, C_, W(lambda X, Y, Z, sx=sx, sy=sy: (np.abs(X - sx) < .6) & (np.abs(Y - sy) < .6)))
        # 電話線出口護套
        paint(a, C_, W(lambda X, Y, Z: (np.abs(X - (b.line_x + .5)) < 1.6) & (np.abs(Y - (bot - 3)) < 1.6)))
    paint(a, C_, of_part(ctx, b.line))
    snap(a, ctx)
    # 左右兩側: 原圖右側那片側面色 (#c87880) 正對鏡頭受光時的樣子 (算圖自己長出來的亮一階, 同一個色家族)。
    # 右側照原圖投影, 轉到 270° 時就是這個顏色; 左側塗一樣的, 兩側才對稱。
    if deg == 90:
        paint(a, SIDE_LIT, side & ~g)
        paint(a, C_, g)                                                                # 左側: 捲線出口的護套
    return IMG(a)


VIEWS = {90: walls, 180: walls}      # 右側斜面不補畫: 打到、沒打到的格子都照原圖投影, 亮暗一致
