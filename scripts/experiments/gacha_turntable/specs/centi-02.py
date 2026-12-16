"""車尾燈 (centi) — 立體轉盤規格。整台車
實體: 深藍色四門轎車 (扭蛋小車的比例: 長 96、寬 72, 比真車短胖, 不然 45 度時車角會跑出畫面), 四輪著地。
  原圖畫的是車尾正後方平視, 所以 0 度 = 車尾, 180 度 = 車頭 (頭燈), 90 / 270 度 = 左右兩側 (車窗、車門)。

相機: phi=12, 斜畫相機只用 kv = −sin φ 把第 0 格壓成「水平看」(原圖車尾是平視, 看不到行李箱蓋),
  轉開 60 度內慢慢回到往下看 12 度。第 0 格時原圖的列只跟高度有關、跟深度無關, 所以 clip_to_sprite = 把車尾輪廓沿車長擠出去:
  車尾那一面一格不差, 車長方向 (側面、頂面看到的) 形狀自己設計。

形狀 (原圖座標: 欄 x、列 y; s = 從車尾往車頭量的距離, 0..96):
- 車身: 第 40..71 列、第 6..77 欄 (半寬 36), 平面四角圓角 3。後保險桿 (第 66..71 列) 前後各凸出 1 格。
- 玻璃屋: 第 22..39 列, 寬度照原圖的梯形 (上窄下寬, 側窗往內傾)。
  後窗斜面: 底 s=14、頂 s=30; 車頂 s=30..60; 擋風玻璃: 頂 s=60、底 s=78。後面 s 0..14 是行李箱蓋, 前面 s 78..96 是引擎蓋。
- 輪胎: 四個 (遠側兩個也有), 軸心在 s=20、s=76, 半徑 10.5 (底在第 81 列), 寬照原圖第 8..19 / 64..75 欄 (12 格),
  最外一層小一圈當胎肩。車身在輪胎外側挖出輪拱 (深 14 格)。

各面設計 (只用原圖的顏色):
- 車尾 (0 度): 原圖 (兩道紅尾燈 + 中間暗紅飾條、空白車牌、深色保險桿、後窗)。原圖尾燈旁邊浮在空中的 6 格閃光點不做。
- 側面 (90 / 270 度, 左右一樣): 車身藍、第 41 列淺藍腰線 (接上車尾那條)、尾燈包角 (紅) 和頭燈包角 (白) 各 3 格、
  三條門縫 (s=33、50、68, 深藍)、兩個門把 (淺藍)、第 66 列黑線 + 下面深灰側裙; 玻璃屋: 側窗 (深灰玻璃)、
  C 柱 / A 柱 / B 柱深藍、窗框上下黑線, 每扇窗一條淺藍反光。輪胎黑, 外側輪圈灰、中心淺灰。
- 車頭 (180 度): 第 41 列淺藍 (引擎蓋前緣)、第 45..50 列兩個頭燈 (黑框、白燈、下緣淺灰)、中間水箱罩 (深灰底 + 兩條灰橫條)、
  空白車牌 (灰框白底一條淺灰線, 不寫字)、第 66 列黑線 + 深灰保險桿。擋風玻璃深灰, A 柱深藍, 上下黑線, 畫面左上一條淺藍反光。
- 頂面: 車頂深藍; 行李箱蓋、引擎蓋車身藍, 兩側和靠玻璃屋那邊一圈深藍接縫。底面深灰。

上色做法 (照 specs/suisen-02.py, 沒有用 VIEWS): 表面 (和表面下兩層) 的格子用 rules() 依立體位置、朝向算顏色,
  lock_colors() 變成鎖色零件; 第 0 格看得到的格子算圖照樣填原圖。
  flatten_tops(): 車身頂面 (含前後上緣) 最上層的法向量改成正朝上, 引擎蓋前緣在 135 度不會變成一段段黑短線; 玻璃屋不套 (斜玻璃會出橫紋)。

第 0 格的差異: 12 格 (原圖尾燈兩旁浮在空中的閃光點 6 格不做, 其餘是輪廓上零星幾格)。
已知: 後窗斜面在第 0 格看得到, 一定是原圖色 (含後窗兩側的黑框線、深藍 C 柱), 90 / 270 度從側面看, 玻璃屋後端那幾格會是幾條直的深色細線;
  玻璃屋照原圖梯形往內傾, 側面看得到一點車頂。"""
import math
import numpy as np
from parts import *
from paintkit import *

PHI = 12
SP, CP = math.sin(math.radians(PHI)), math.cos(math.radians(PHI))
KW = dict(phi=PHI, nz=112, oblique=dict(k=0.0, kv=-SP, zref=0.0, fade=60))

A_, OUT, GL, BUMP, CAB, LBAR, RED, PLATE, HI, PFR, PINK, PLINE = (
    '#46557a', '#15161b', '#3a3f4b', '#2a2c33', '#2e3a5a', '#7a1424', '#ff5a5f', '#e3e8ee', '#6a7aa0', '#5b6372',
    '#ffd0d0', '#b9c1cc')
TIRE = OUT

CX = 42.0            # 車身中線 (第 6..77 欄)
CXC = 42.5           # 玻璃屋中線 (原圖梯形的中線)
HW = 36.0            # 車身半寬
L = 96.0             # 車長
AXLES = (20.0, 76.0)
RT = 10.5            # 輪胎半徑
TX = ((8.0, 20.0), (64.0, 76.0))    # 輪胎的 X 範圍 (第 8..19、64..75 欄)
S_RB, S_RT, S_FT, S_FB = 14.0, 30.0, 60.0, 78.0   # 後窗底、後窗頂、擋風玻璃頂、擋風玻璃底
DOOR_SEAMS = (33, 50, 68)


def Yr(b, y):
    """原圖第 y 列的上緣 → 立體高度 (第 0 格相機水平, 跟深度無關)"""
    return b.P(0, y, 0)[1]


def s_of(b, Z): return (b.Zc + L / 2) - Z


def cab_t(b, Y):
    """玻璃屋的高度比例: 0 = 車頂 (第 22 列), 1 = 腰線 (第 40 列)"""
    return np.clip((Y - Yr(b, 22)) / (Yr(b, 40) - Yr(b, 22)), 0, 1)


def cab_hw(b, Y): return 22.5 + 8.0 * cab_t(b, Y)


def tire_c(b): return Yr(b, 82) - RT       # 輪胎軸心高度


def build(b):
    X, Y, Z = b.X, b.Yv, b.Z
    s = s_of(b, Z); dx = X - CX; adx = np.abs(dx)
    yb_top, yb_bot = Yr(b, 40), Yr(b, 72)
    # 車身: 平面圓角方盒
    rc = 3.0
    qx = np.maximum(adx - (HW - rc), 0); qs = np.maximum(np.maximum(rc - s, s - (L - rc)), 0)
    body = (adx <= HW) & (s >= 0) & (s <= L) & (qx * qx + qs * qs <= rc * rc) & (Y >= yb_top) & (Y <= yb_bot)
    bump = (adx <= HW - 1) & (s >= -1) & (s <= L + 1) & (Y >= Yr(b, 66)) & (Y <= yb_bot)
    body |= bump
    # 輪拱: 輪胎外側挖掉
    yc = tire_c(b)
    for sa in AXLES:
        body &= ~((adx > HW - 14) & ((Y - yc) ** 2 + (s - sa) ** 2 < (RT + 1.5) ** 2))
    # 輪胎 (四個), 最外一層小一圈當胎肩
    b.tires = []
    for sa in AXLES:
        for x0, x1 in TX:
            r2 = (Y - yc) ** 2 + (s - sa) ** 2
            edge = np.minimum(X - x0, x1 - X)
            vox = (X >= x0) & (X <= x1) & ((r2 <= (RT - 1) ** 2) | ((edge >= 1) & (r2 <= RT ** 2)))
            b.tires.append(b.add('tire', np.zeros((96, 96), bool), vox, zc=float(np.mean(Z[vox])), hidden=('plain', TIRE)))
    b.body = b.add('body', np.zeros((96, 96), bool), body, zc=b.Zc, hidden='body')
    # 玻璃屋: 梯形斷面 + 前後斜面, 車頂兩側圓角 1.5
    t = cab_t(b, Y); hwc = cab_hw(b, Y)
    sr = S_RT - (S_RT - S_RB) * t; sf = S_FT + (S_FB - S_FT) * t
    dxc = X - CXC
    cab = (Y >= Yr(b, 22)) & (Y < yb_top) & (np.abs(dxc) <= hwc) & (s >= sr) & (s <= sf)
    rr = 1.5; yr = Yr(b, 22)
    qy = np.maximum(yr + rr - Y, 0); qz = np.maximum(np.abs(dxc) - (hwc - rr), 0)
    cab &= qy * qy + qz * qz <= rr * rr
    b.cab = b.add('cab', np.zeros((96, 96), bool), cab, zc=b.Zc, hidden='body')
    b.clip_to_sprite()
    lock_colors(b)
    flatten_tops(b)


# ---------------- 上色規則 ----------------
def spr_table(b):
    if not hasattr(b, '_spr'):
        t = np.full((96, 96), '', dtype='<U7')
        for (x, y), h in b.col.items(): t[y, x] = h
        b._spr = t
    return b._spr


def rules(b, X, Y, Z, N, part):
    """每一點 (立體座標, 法向量, 原本的零件) 該塗什麼顏色。陣列進、陣列出"""
    spr = spr_table(b)
    s = s_of(b, Z); dx = X - CX; adx = np.abs(dx)
    col = np.floor(X).astype(int); row = np.floor(48 + (Y - 48) * CP).astype(int)
    nx, ny, nz = N[..., 0], N[..., 1], N[..., 2]
    inside = (col >= 0) & (col < 96) & (row >= 0) & (row < 96)
    out = np.full(X.shape, '', dtype='<U7')
    out[inside] = spr[row[inside], col[inside]]          # 車尾那一面: 原圖
    tire = np.isin(part, b.tires); cabin = part == b.cab; body = part == b.body
    def put(m, c): out[m] = c

    # 1) 車身側面
    side = body & (np.abs(nx) > .5) & (s > -1) & (s < L + 1)
    put(side, A_)
    put(side & (row == 41), HI)                                                   # 腰線 (接車尾那條淺藍)
    for sd in DOOR_SEAMS: put(side & (np.abs(s - sd) < .5) & (row >= 42) & (row <= 65), CAB)
    for sh in (36, 53): put(side & (s >= sh) & (s < sh + 3) & (row == 46), HI)   # 門把
    put(side & (row == 66), OUT); put(side & (row >= 67), BUMP)                  # 側裙
    tl = side & (s < 3.5) & (row >= 45) & (row <= 50)                             # 尾燈包角
    put(tl, LBAR); put(tl & (row >= 46) & (row <= 49), RED)
    hl = side & (s > L - 3.5) & (row >= 45) & (row <= 49)                         # 頭燈包角
    put(hl, OUT); put(hl & (row >= 46) & (row <= 48), PLATE)
    # 輪拱內側、底面
    put(body & (ny > .5), BUMP)
    yc = tire_c(b)
    arch = np.zeros(X.shape, bool)
    for sa in AXLES: arch |= (adx > HW - 14.5) & ((Y - yc) ** 2 + (s - sa) ** 2 < (RT + 2.6) ** 2) & (row < 72)
    put(body & arch & ~side, BUMP)
    put(body & arch & side & ((Y - yc) ** 2 + (np.minimum.reduce([np.abs(s - a) for a in AXLES])) ** 2 < (RT + 2.6) ** 2), BUMP)

    # 2) 車頭 (−Z 面)
    front = body & (nz < -.55) & (s > L - 4)
    put(front, A_)
    put(front & (row == 41), HI)
    hd = front & (row >= 45) & (row <= 50)
    lamp = hd & (adx >= 13) & (adx <= HW - 1.5)
    put(lamp, OUT); put(lamp & (row >= 46) & (row <= 49) & (adx >= 14) & (adx <= HW - 2.5), PLATE)
    put(lamp & (row == 49) & (adx >= 14) & (adx <= HW - 2.5), PLINE)
    gr = hd & (adx < 11.5)
    put(gr, OUT); put(gr & (row >= 46) & (row <= 49) & (adx < 10.5), BUMP)
    put(gr & ((row == 46) | (row == 48)) & (adx < 9.5), PFR)
    pl = front & (row >= 54) & (row <= 61) & (adx < 10.5)                          # 車牌 (不寫字)
    put(pl, PFR); put(pl & (row >= 55) & (row <= 60) & (adx < 9.5), PLATE)
    put(pl & (row == 58) & (adx < 8.5), PLINE)
    put(front & (row == 66), OUT); put(front & (row >= 67), BUMP)

    # 3) 頂面: 行李箱蓋、引擎蓋、肩
    top = body & (ny < -.55)
    put(top, A_)
    seam = np.abs(adx - (HW - 4)) < .5
    put(top & seam & (s < S_RB - .5), CAB); put(top & (np.abs(s - (S_RB - 1.5)) < .5) & (adx < HW - 4), CAB)
    put(top & seam & (s > S_FB + .5), CAB); put(top & (np.abs(s - (S_FB + 1.5)) < .5) & (adx < HW - 4), CAB)

    # 4) 玻璃屋
    hwc = cab_hw(b, Y); dxc = np.abs(X - CXC)
    t = cab_t(b, Y)
    sr = S_RT - (S_RT - S_RB) * t; sf = S_FT + (S_FB - S_FT) * t
    base = out.copy()
    put(cabin, CAB)                                                               # 沒分到的格子 (轉角) 一律深藍, 不留原圖投影
    roof = cabin & (ny < -.55)
    put(roof, A_)
    put(roof & (np.abs(dxc) > hwc - 1.6), CAB)                                   # 車頂兩側圓角: 深藍 (接側面窗框)
    cs = cabin & (np.abs(nx) > .45) & (ny > -.55)                                 # 側窗
    put(cs, CAB)
    win = cs & (row >= 26) & (row <= 37) & (s > sr + 3.5) & (s < sf - 3.5) & ~((s > 46) & (s < 50.5))
    put(win, GL)
    put(win & (row == 28) & (((s > sr + 6) & (s < sr + 11)) | ((s > 53) & (s < 58))), HI)
    put(cs & (row == 25) & (s > sr + 2) & (s < sf - 2), OUT)
    put(cs & (row == 38) & (s > sr + 1) & (s < sf - 1), OUT)
    rs = cabin & (s < sr + 2.5) & (dxc < hwc - 4)                                 # 後窗斜面: 原圖
    out[rs] = base[rs]
    ws = cabin & (s > sf - 2.5) & (dxc < hwc - 1.5)                                 # 擋風玻璃
    put(ws, GL); put(ws & (dxc > hwc - 3.5), CAB)
    put(ws & (row <= 24), CAB); put(ws & (row == 25), OUT)
    put(ws & (row == 38), OUT); put(ws & (row == 39), CAB)
    put(ws & (row == 28) & (X - CXC > 6) & (X - CXC < 15), HI)                  # 反光 (180 度時在畫面左邊)

    # 5) 輪胎: 胎面黑; 外側輪圈灰、中心淺灰
    put(tire, TIRE)
    face = tire & (adx > HW - 3) & (np.abs(nx) > .5)
    r = np.sqrt((Y - yc) ** 2 + (np.minimum.reduce([np.abs(s - a) for a in AXLES])) ** 2)
    put(face & (r <= 6.5), PFR); put(face & (r <= 2.5), PLINE)
    put(face & (r > 3.5) & (r <= 4.5), BUMP)
    return out


def dilate26(m, n):
    for _ in range(n):
        g = m.copy()
        for sx in (-1, 0, 1):
            for sy in (-1, 0, 1):
                for sz in (-1, 0, 1):
                    if sx or sy or sz: g |= np.roll(np.roll(np.roll(m, sx, 0), sy, 1), sz, 2)
        m = g
    return m


def lock_colors(b):
    """表面和表面下兩層的格子全部改成「鎖色零件」(認領一個原圖空白的格子, hidden 給規則算出的顏色)。
    第 0 格看得到的格子算圖照樣填原圖; 其他表面直接是設計的顏色。"""
    filled = b.occ > 0
    tgt = filled & dilate26(~filled, 2)
    N = normals(filled.astype(np.int32), passes=3)
    b.orig = b.occ.copy() - 1
    xs, ys, zs = np.nonzero(tgt)
    cols = rules(b, xs + .5, ys + .5, zs + .5, N[xs, ys, zs], b.orig[xs, ys, zs])
    dummy = np.zeros((96, 96), bool); dummy[0, 0] = True
    for c in sorted(set(cols)):
        if not c: continue
        sel = cols == c
        vox = np.zeros(b.occ.shape, bool); vox[xs[sel], ys[sel], zs[sel]] = True
        b.occ[vox] = 0
        pid = b.add('lock', dummy, vox, zc=b.Zc, hidden=('plain', c))
        if c in (GL, CAB): b.set_light(pid, 'own')


def flatten_tops(b):
    """車頂、行李箱、引擎蓋最上層的格子法向量改成正朝上 (圓角邊不會畫出一段段黑描邊短線)"""
    from engine import lightness
    paint0 = b.paint
    cp, sp = b.cp, b.sp
    def cam0(n): return np.stack([n[..., 0], n[..., 1] * cp + n[..., 2] * sp, -n[..., 1] * sp + n[..., 2] * cp], -1)
    def paint(*a, **k):
        m = paint0(*a, **k)
        if m is None: return m
        filled = m.V > 0
        above = np.zeros_like(filled); above[:, 1:, :] = filled[:, :-1, :]
        tire = np.isin(b.orig, b.tires)
        N = m.N
        sel = filled & ~above & ~tire & (N[..., 1] < -.5) & ((np.abs(N[..., 2]) < .5) | ((b.orig == b.body) & (np.abs(N[..., 2]) < .8)))
        old = N[sel].copy(); new = np.zeros_like(old); new[:, 1] = -1
        N = N.copy(); N[sel] = new; m.N = N
        m.L0 = m.L0.copy(); m.L0[sel] += (lightness(cam0(new)) - lightness(cam0(old))).astype(np.float32)
        return m
    b.paint = paint
