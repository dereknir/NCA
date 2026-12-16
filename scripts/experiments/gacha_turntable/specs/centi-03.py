"""電車 (centi) — 立體轉盤規格。複雜的
實體: 銀白車身、紅色腰線的通勤電車一節 (京王那種), 停在兩條鐵軌上。原圖畫的是車子的右側 (0 度朝鏡頭 = +Z 面)。
  車頭 (駕駛台) 在 −X (原圖左邊: 上角圓弧、下面有黃色頭燈) → 90 度轉到正面; 車尾 (連結端) 在 +X → 270 度。

相機: phi=12, 斜畫相機只用 kv = −sin φ 把第 0 格壓成「水平看」(原圖是正側面平視)。第 0 格時原圖的列只跟高度有關,
  所以 clip_to_sprite = 把原圖側面輪廓沿寬度擠出去: 側面形狀一格不差, 寬度方向的形狀自己設計 (做法照 specs/suisen-02.py)。

形狀 (原圖座標: 欄 x、列 y):
- 車廂: 第 4..94 欄、第 28..80 列, 寬 40 格 (半寬 20)。車頂在寬度方向圓角 3; 車頭上角的圓弧來自原圖輪廓 (擠出)。
- 車頂設備箱: 第 12..41 欄、第 26..27 列, 半寬 7。
- 集電弓: 兩片 A 字架 (離中線 ±5), 每片照原圖兩條斜桿的像素用 wire 連 (一格粗、哪個角度都連續);
  頂上的集電板第 16 列, 橫跨寬度 ±9; 頂點有一根橫桿連兩片 A 字架。
- 車底: 第 81..83 列的底架, 半寬 12。
- 車輪: 四組 (兩個轉向架 × 前後), 每組左右兩個輪。側面輪廓 = 原圖車輪圓, 沿寬度擠出 3 格 (離中線 10..13)。
- 鐵軌: 第 92 列兩條 (離中線 11..13), 全長第 0..95 欄。試過同一列放枕木, 一格高的枕木跟鐵軌在斜角變成一片雜點, 拿掉。

各面設計 (只用原圖的顏色):
- 右側 (0 度): 原圖。
- 左側 (180 度): 跟右側一樣的窗、門、腰線、裙線 (車子左右對稱, 車頭還是在 −X), 畫面上左右相反是對的。
- 車頭 (90 度): 白色車身; 上方深色方向幕 (無字); 兩片大擋風玻璃 (深框、黃光、第 50 列一條黃線, 接側窗的樣子);
  中間貫通門 (淺灰, 上半小窗); 紅色腰線繞過車頭; 下方兩顆黃色頭燈 (深框); 裙線淺灰; 下緣深色排障器。
- 車尾 (270 度): 白色車身; 中間貫通門 (淺灰、深框、黃光小窗); 兩側小窗 (黃光); 紅色腰線; 兩顆紅色尾燈; 裙線。
- 車頂: 淺灰, 兩側白色肩、深灰雨水槽線; 設備箱深色, 頂面中灰。
- 車底: 黑; 車輪深灰、踏面黑; 鐵軌灰、頂面淺灰。

上色做法 (同 suisen-02): 表面 (和表面下兩層) 的格子用 rules() 照立體位置、朝向算顏色, lock_colors() 變成鎖色零件。
  第 0 格看得到的格子, 算圖照樣直接填原圖。"""
import math
import numpy as np
from parts import *
from paintkit import *

PHI = 12
SP, CP = math.sin(math.radians(PHI)), math.cos(math.radians(PHI))
KW = dict(phi=PHI, oblique=dict(k=0.0, kv=-SP, zref=0.0, fade=60))

E_, A_, B_, C_, D_, K_, F_, G_, H_, I_, J_, Y_ = (
    '#e3e8ee', '#fff0a0', '#3a3f4b', '#b9c1cc', '#5b6372', '#15161b', '#7a1424', '#c8283c', '#2a2c33',
    '#8a93a3', '#ffffff', '#f8d040')

HW = 20.0            # 車廂半寬
X0, X1 = 4.0, 95.0   # 車頭 (−X)、車尾 (+X)
UW = 12.0            # 底架半寬
WI, WO = 10.0, 13.0  # 車輪內、外 (離中線)
RI, RO = 11.0, 13.0  # 鐵軌


def Yr(b, y):
    """原圖第 y 列的上緣 → 立體高度 (第 0 格相機水平, 跟深度無關)"""
    return b.P(0, y, 0)[1]


def spr_table(b):
    if not hasattr(b, '_spr'):
        t = np.full((96, 96), '', dtype='<U7')
        for (x, y), h in b.col.items(): t[y, x] = h
        b._spr = t
    return b._spr


def wheel_centers(b):
    """第 86 列每一段連續的車輪像素 → 車輪中心 (欄)"""
    t = spr_table(b)[86]
    xs = [x for x in range(96) if t[x]]
    runs, s = [], xs[0]
    for p, q in zip(xs, xs[1:] + [999]):
        if q != p + 1: runs.append((s + p + 1) / 2); s = q
    return runs


def build(b):
    X, Y, Z = b.X, b.Yv, b.Z
    dz = Z - b.Zc; ad = np.abs(dz)
    spr = spr_table(b)
    col = np.floor(X).astype(int); row = np.floor(48 + (Y - 48) * CP).astype(int)
    okp = (col >= 0) & (col < 96) & (row >= 0) & (row < 96)
    def rows(y0, y1): return (Y >= Yr(b, y0)) & (Y < Yr(b, y1 + 1))
    empty = np.zeros((96, 96), bool)
    # 車廂: 車頂寬度方向圓角
    yt = Yr(b, 28); rr = 3.0
    qy = np.maximum(yt + rr - Y, 0); qz = np.maximum(ad - (HW - rr), 0)
    body = rows(28, 80) & (X >= X0) & (X <= X1) & (ad <= HW) & (qy * qy + qz * qz <= rr * rr)
    b.body = b.add('body', empty, body, zc=b.Zc, hidden='body')
    # 車頂設備箱
    b.rbox = b.add('rbox', empty, rows(26, 27) & (X >= 12) & (X <= 42) & (ad <= 7), zc=b.Zc, hidden='body')
    # 底架
    b.under = b.add('under', empty, rows(81, 83) & (X >= 6) & (X <= 94) & (ad <= UW), zc=b.Zc, hidden='body')
    # 車輪: 原圖的圓沿寬度擠出
    b.wheels = []
    for xc in wheel_centers(b):
        disc = np.zeros((96, 96), bool)
        for y in range(81, 92):
            for x in range(96):
                if spr[y, x] in (K_, B_, H_) and (x + .5 - xc) ** 2 + (y + .5 - 86.0) ** 2 <= 5.4 ** 2: disc[y, x] = True
        D = np.zeros(X.shape, bool); D[okp] = disc[row[okp], col[okp]]
        b.wheels.append(b.add('wheel', empty, D & (ad >= WI) & (ad <= WO), zc=b.Zc, hidden='body'))
    # 鐵軌
    r92 = rows(92, 92) & (X >= 0) & (X <= 96)
    b.rail = b.add('rail', empty, r92 & (ad >= RI) & (ad <= RO), zc=b.Zc, hidden='body')
    # 集電弓
    pts = [(x, y) for y in range(17, 26) for x in range(96) if spr[y, x] == B_]
    left = sorted([p for p in pts if p[0] <= 28], key=lambda p: p[1])
    right = sorted([p for p in pts if p[0] >= 30], key=lambda p: p[1])
    b.panto = []
    for s in (-5, 5):
        for leg in (left, right):
            b.panto.append(b.wire([b.P(x + .5, y + .5, s) for x, y in leg], B_))
    b.panto.append(b.wire([b.P(29.5, 17.5, -5), b.P(29.5, 17.5, 5)], B_))
    xs16 = [x for x in range(96) if spr[16, x]]
    bar = rows(16, 16) & (X >= min(xs16)) & (X <= max(xs16) + 1) & (ad <= 9)
    b.panto.append(b.add('bar', empty, bar, zc=b.Zc, hidden='body'))
    b.clip_to_sprite(keep=tuple(b.panto))
    lock_colors(b)
    flatten_tops(b)


# ---------------- 上色規則 ----------------
def rules(b, X, Y, Z, N, part):
    """每一點 (立體座標, 法向量, 原本的零件) 該塗什麼顏色。陣列進、陣列出"""
    spr = spr_table(b)
    dz = Z - b.Zc; ad = np.abs(dz)
    col = np.floor(X).astype(int); row = np.floor(48 + (Y - 48) * CP).astype(int)
    nx, ny, nz = N[..., 0], N[..., 1], N[..., 2]
    inside = (col >= 0) & (col < 96) & (row >= 0) & (row < 96)
    out = np.full(X.shape, '', dtype='<U7')
    out[inside] = spr[row[inside], col[inside]]
    def put(m, c): out[m] = c
    body = part == b.body; rbox = part == b.rbox; under = part == b.under
    wheel = np.isin(part, b.wheels); rail = part == b.rail; panto = np.isin(part, b.panto)
    def R(y0, y1): return (row >= y0) & (row <= y1)
    # 0) 車廂側面: 原圖花樣 (兩側一樣); 空的補白
    put(body & (out == ''), E_)
    # 1) 車頂
    top = body & (ny < -.55)
    put(top, C_)
    put(top & (ad > HW - 2.5), E_)
    put(top & (np.abs(ad - (HW - 3)) < .5), D_)
    put(top & (X < 9), E_)                                    # 車頭圓弧的上面
    # 2) 車頭 (−X)
    fr = body & (nx < -.45) & (X < 12)
    put(fr, E_)
    put(fr & R(33, 35) & (ad < 7), H_)                                            # 方向幕 (無字)
    ws = fr & R(37, 54) & (ad >= 5.5) & (ad < 17)
    put(ws, B_)
    put(ws & R(38, 53) & (ad >= 6.5) & (ad < 16), A_)                             # 擋風玻璃: 黃光
    put(ws & R(50, 50) & (ad >= 6.5) & (ad < 16), Y_)
    door = fr & R(37, 63) & (ad < 4.5)
    put(door, D_); put(door & R(38, 62) & (ad < 3.5), C_)
    put(door & R(39, 50) & (ad < 2.5), B_); put(door & R(40, 49) & (ad < 1.5), A_)
    put(fr & R(64, 64), F_); put(fr & R(65, 66), G_); put(fr & R(67, 67), F_)     # 腰線
    hl = fr & R(70, 73) & (ad >= 11)
    put(hl, B_); put(hl & R(71, 72) & (ad >= 12), A_)                             # 頭燈: 包到車角, 接上原圖側面那兩格黃
    put(fr & R(76, 76), C_)
    put(fr & R(80, 80), D_)
    # 3) 車尾 (+X)
    rr_ = body & (nx > .45) & (X > 88)
    put(rr_, E_)
    door = rr_ & R(34, 63) & (ad < 5)
    put(door, D_); put(door & R(35, 62) & (ad < 4), C_)
    put(door & R(37, 50) & (ad < 3), B_); put(door & R(38, 49) & (ad < 2), A_)
    sw = rr_ & R(37, 50) & (ad >= 9) & (ad < 16)
    put(sw, B_); put(sw & R(38, 49) & (ad >= 10) & (ad < 15), A_)
    put(rr_ & R(64, 64), F_); put(rr_ & R(65, 66), G_); put(rr_ & R(67, 67), F_)
    tl = rr_ & R(70, 73) & (ad >= 12) & (ad < 17)
    put(tl, F_); put(tl & R(71, 72) & (ad >= 13) & (ad < 16), G_)                 # 尾燈
    put(rr_ & R(76, 76), C_)
    put(rr_ & R(80, 80), D_)
    # 4) 車廂底面
    put(body & (ny > .55), K_)
    # 5) 設備箱
    put(rbox, B_); put(rbox & (ny < -.55), D_)
    # 6) 底架: 側面照原圖, 其他黑
    put(under & ((np.abs(nz) < .5) | (out == '')), K_)
    put(under & (ny > .55), K_)
    # 7) 車輪: 側面照原圖的圓 (兩側一樣), 踏面黑
    put(wheel & (out == ''), B_)
    put(wheel & (np.abs(nz) < .5), K_)
    put(wheel & (ad < WI + 1) & (nz * np.sign(dz) < -.5), B_)
    # 8) 鐵軌、集電弓
    put(rail, I_); put(rail & (ny < -.55), C_)
    put(panto, B_)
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
    """表面和表面下兩層的格子全部改成「鎖色零件」(hidden=('plain', 色)); 第 0 格看得到的照樣填原圖"""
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
        if c in (A_, C_): b.set_light(pid, 'own')


def flatten_tops(b):
    """車頂最上層 (上面空、朝上為主) 的法向量改成正朝上, 圓角邊不會冒出一段段描邊短線 (同 suisen-02)"""
    from engine import lightness
    paint0 = b.paint
    cp, sp = b.cp, b.sp
    def cam0(n): return np.stack([n[..., 0], n[..., 1] * cp + n[..., 2] * sp, -n[..., 1] * sp + n[..., 2] * cp], -1)
    def paint(*a, **k):
        m = paint0(*a, **k)
        if m is None: return m
        filled = m.V > 0
        above = np.zeros_like(filled); above[:, 1:, :] = filled[:, :-1, :]
        sel = filled & ~above & (b.orig == b.body) & (m.N[..., 1] < -.5) & (np.abs(m.N[..., 0]) < .5)
        N = m.N
        old = N[sel].copy(); new = np.zeros_like(old); new[:, 1] = -1
        N = N.copy(); N[sel] = new; m.N = N
        m.L0 = m.L0.copy(); m.L0[sel] += (lightness(cam0(new)) - lightness(cam0(old))).astype(np.float32)
        return m
    b.paint = paint
