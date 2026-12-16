"""白色油紙傘 (FRIDAY KIDS CHINA TOWN) — 立體轉盤規格。撐開的和傘, 柄朝下直立 (柄尾著地), 繞傘柄轉。

實體設計:
- 尺寸: 傘面直徑約 84 格, 傘頂到柄尾約 82 格。相機 phi=0.8: 原圖幾乎是平視。
- 傘面 (canopy): 旋轉對稱的實心淺圓頂 (每一列的半徑量原圖輪廓第 13–43 列), 底面是平的 (phi>0 永遠看不到底)。
  32 根竹骨, 每 11.25° 一根 (第 0 根在 6°, 往右為正, 對上原圖 x≈53 那根)。
  傘緣是波浪邊: 雙數骨的骨尖把紙往下拉一格 (原圖第 44 列那幾個「cccabaccc」小尖, 每個約 15°),
  單數骨那裡紙往上收一格 (原圖第 43 列那幾個 3 格的小缺口), 一圈 16 個尖、16 個缺口, 前後左右都一樣。
  外面米白和紙 #f4ecd8, 竹骨 #d8c8a0 1 格線, 傘緣一圈 #c89a6a, 傘頂一圈 #c89a6a 頂紙。
  原圖正面那半圈保留原圖, 其餘照 3D 方位用 hidden 函式畫竹骨 (不鏡像)。
  亮暗: 原圖的傘面是平塗沒有明暗, 所以傘面用 set_glow 很小的 gain = 每個角度都是平塗米白,
  不會出現「轉過去的那半邊比原圖暗兩三階變灰」的斑。
- 反光: 原圖左上那道白色反光是光打在圓頂上的高光, 高光跟著光、不跟著紙轉 → 做成黏在轉軸上的 billboard, 每個角度都在左上;
  底下的紙格改成米白。
- 頂珠 (knob): 傘頂木頭小圓頭 #c89a6a, 深木描邊。
- 中棒 (shaft): 木棒 r=1.6 #8a5232, 從傘頂穿到第 80 列。
- 下巢 (runner): 第 50–54 列較粗的深木塊 #4a2418, 撐骨在這裡收攏。
- 撐骨 (stretchers): 8 根 1 格細竹 #8a5232。正面 4 根照原圖第 44–51 列那四條斜線一格一格放 (每一格放在那條撐骨的立體平面上,
  平面方位由起點離轉軸多遠算: 約 ±30°、±62°); 背面 4 根是前面 4 根前後對稱 (±118°、±150°), 0° 時剛好躲在前面那 4 根後面。
  上端貼在傘面底下 (半徑約 38 的竹骨上), 下端收進下巢。轉起來四周都看得到一圈撐骨。
- 傘柄 (grip): 第 80–91 列 r=2.6 #6a3a24 包深色邊。
"""
import math
from parts import *
from paintkit import *

KW = dict(phi=0.8, smooth=9)
XC = 48.5          # 轉軸在原圖的欄 (傘柄 47..49 的中心)
NRIB, ROFF = 32, 6.0
CREAM, RIBC, RIM, WOOD, DARK, GRIP = '#f4ecd8', '#d8c8a0', '#c89a6a', '#8a5232', '#4a2418', '#6a3a24'
G = {}


def rib_dist(beta):
    """離最近一根竹骨幾度, 和那根是不是雙數骨 (骨尖往下拉的那種)"""
    step = 360 / NRIB
    t = (beta - ROFF) / step
    k = np.round(t)
    d = np.abs(t - k) * step
    even = (k.astype(int) % 2) == 0
    return d, even


def rim_bottom(beta):
    """傘緣在這個方位的下緣 (原圖列, 不含): 雙數骨尖 45 (多一列), 單數骨缺口 43, 其他 44"""
    d, even = rib_dist(beta)
    de = np.where(even, d, 360 / NRIB - d)          # 離最近雙數骨幾度
    return np.where(de < 7.9, 45.0, np.where(de < 9.5, 44.0, 43.0))


def canopy_color(b, X, Y, Z):
    """傘面上一點的設計顏色 (照 3D 方位, 不靠鏡像)"""
    dx, dz = X - G['xc'], Z - b.Zc
    rr = np.hypot(dx, dz)
    beta = np.degrees(np.arctan2(dx, dz))
    d, _ = rib_dist(beta)
    rib = (np.radians(d) * rr < .8) & (rr > 6)
    out = np.where(rib, RIBC, CREAM).astype(object)
    yb = G['row2Y'](rim_bottom(beta))
    out = np.where((Y > yb - 1.2) & ~rib, RIM, out)                              # 傘緣 (骨尖那裡竹骨照樣穿過)
    out = np.where(Y < G['ytop'] + 1.2, RIM, out)                                # 頂紙
    return out


def stretcher_lines(b):
    """原圖第 44–52 列的撐骨像素 (#8a5232, 傘柄、下巢以外), 依連通分成 4 條"""
    pts = [(x, y) for y in range(44, 53) for x in range(96)
           if b.a[y, x, 3] and '#%02x%02x%02x' % tuple(b.a[y, x, :3]) == WOOD and not (46 <= x <= 51)]
    lines = []
    left = set(pts)
    while left:
        st = [left.pop()]; comp = [st[0]]
        while st:
            x, y = st.pop()
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    q = (x + dx, y + dy)
                    if q in left: left.remove(q); st.append(q); comp.append(q)
        lines.append(comp)
    return lines


def build(b):  # 白色油紙傘
    xc = b.P(XC, 40, 0)[0]; G['xc'] = xc
    Zc = b.Zc
    row2Y = lambda r: b.P(XC, r, 0)[1]
    G['row2Y'] = row2Y
    # 反光: 白色那幾格做成黏在轉軸上的 billboard, 底下的紙格當米白
    b.billboard((0, 14, 95, 43), anchor=(XC, 27), colors={'#ffffff'})
    for y in range(14, 44):
        for x in range(96):
            if b.a[y, x, 3] and tuple(b.a[y, x, :3]) == (255, 255, 255): b.col[(x, y)] = CREAM
    # 傘面每列半徑 (只量傘面顏色, 不含撐骨)
    rows, rad = [], []
    for y in range(13, 44):
        xs = [x for x in range(96) if b.a[y, x, 3] and '#%02x%02x%02x' % tuple(b.a[y, x, :3]) in (CREAM, RIBC, RIM, '#ffffff')]
        if not xs: continue
        rows.append(row2Y(y + .5)); rad.append((max(xs) + 1 - min(xs)) / 2)
    rows, rad = np.array(rows), np.array(rad)
    G['ytop'] = row2Y(13.5)
    rr = np.hypot(b.X - xc, b.Z - Zc)
    R = np.interp(b.Yv, rows, rad, left=0, right=rad[-1])
    ang = np.degrees(np.arctan2(b.X - xc, b.Z - Zc))
    vox = (b.Yv >= G['ytop']) & (b.Yv < row2Y(rim_bottom(ang))) & (rr <= R + .3)
    pid = b.add('canopy', np.zeros((96, 96), bool), vox, zc=Zc,
                hidden=lambda X, Y, Z, n: canopy_color(b, np.array([X]), np.array([Y]), np.array([Z]))[0])
    G['canopy'] = pid
    b.set_outline(pid, RIM)
    b.set_glow(pid, 0.05)          # 平塗和紙: 每個角度都是原色, 不讓轉開的那半邊變灰
    # 頂珠
    k = b.ellipsoid3d(b.P(XC - .5, 11.5, 0), (3.7, 2.6, 3.7), color=RIM)
    b.set_outline(k, WOOD)
    # 中棒
    b.cyl3d(b.P(XC, 13, 0), b.P(XC, 80, 0), 1.6, color=WOOD)
    # 下巢
    b.cyl3d(b.P(XC, 50, 0), b.P(XC, 54, 0), 3.1, color=DARK)
    # 傘柄
    g = b.cyl3d(b.P(XC, 80, 0), b.P(XC, 92, 0), 2.6, color=GRIP)
    b.set_outline(g, DARK)
    # 撐骨: 正面 4 條照原圖一格一格放在自己的立體平面上, 背面 4 條前後對稱
    RS = 38.0
    svox = np.zeros(b.occ.shape, bool)
    NXg, NYg, NZg = svox.shape
    for comp in stretcher_lines(b):
        x0, y0 = min(comp, key=lambda p: (p[1], abs(p[0] - XC) * -1))       # 最上面那格 (起點, 傘緣底下)
        off0 = x0 + .5 - XC
        a = math.asin(max(-1, min(1, off0 / RS)))
        cot = math.cos(a) / math.sin(a)
        # 從起點往下巢排好 (照離轉軸的距離由遠到近)
        comp = sorted(comp, key=lambda p: -abs(p[0] + .5 - XC))
        # 補上收進下巢的那一段 (到半徑 2)
        for s in (1, -1):                                                    # 前面一條、背面一條
            prev = None
            seq = [(x + .5, y + .5) for x, y in comp]
            xe = XC + math.copysign(2.0, off0)
            seq.append((xe, 51.5))
            for sx, sy in seq:
                zoff = s * (sx - XC) * cot
                X, Y, Z = b.P(sx, sy, zoff)
                cur = (int(math.floor(X)), int(math.floor(Y)), int(math.floor(Z)))
                if prev is not None:                                         # 先走 Z (0° 看是同一格), 再一步跨到下一格
                    z = prev[2]
                    while z != cur[2]:
                        z += 1 if cur[2] > z else -1
                        svox[prev[0], prev[1], z] = True
                if 0 <= cur[0] < NXg and 0 <= cur[1] < NYg and 0 <= cur[2] < NZg: svox[cur] = True
                prev = cur
    st = b.add('stretch', np.zeros((96, 96), bool), svox, zc=Zc, hidden=('plain', WOOD))
    b.set_outline(st, WOOD)
    b.set_light(st, 'own')          # 細竹不要因為朝下就暗一階
    G['st'] = st
    b.dropped = b.clip_to_sprite(grow=0, keep=(st,))
    # 前半圈傘緣落在原圖木頭色 (中棒、撐骨) 上的紙格挖掉: 原圖那裡畫的是木頭, 紙格會帶著木頭色轉出去變成一個深色點
    xs, Ys, zs = np.nonzero(b.occ == G['canopy'] + 1)
    sx, sy = b.to_spr(xs + .5, Ys + .5, zs + .5)
    bad = np.array([b.col.get((int(np.floor(u)), int(np.floor(v)))) in (WOOD, DARK, GRIP) for u, v in zip(sx, sy)], bool) & (zs + .5 > Zc)
    b.occ[xs[bad], Ys[bad], zs[bad]] = 0
    print('傘緣木頭色挖掉', int(bad.sum()))
    print('修邊挖掉', b.dropped)


def designed(tmpl, ctx):
    """側面、背面: 傘面每一格照 3D 方位的竹骨設計上色 (原圖斜到很窄的邊緣那幾格, 轉過來時不會拉成一片碎點)"""
    a = A(tmpl)
    h = hits(ctx)
    m = of_part(ctx, G['canopy'])
    ys, xs = np.nonzero(m)
    if len(xs):
        cs = canopy_color(ctx['b'], h['X'][ys, xs], h['Y'][ys, xs], h['Z'][ys, xs])
        for y, x, c in zip(ys, xs, cs): a[y, x] = H(c)
    return IMG(snap(a, ctx, m))


VIEWS = {90: designed, 180: designed, 270: designed}   # 傘面的竹骨、傘緣、頂紙都照 3D 方位上色, 正面那半圈保留原圖
