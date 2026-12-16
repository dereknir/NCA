"""井之頭線電車 (It's a piece of cake) — 立體轉盤規格。一節車廂
實體: 京王井之頭線 1000 系那種不鏽鋼車廂的一節 (扭蛋模型, 車長 106 = 寬度 65 的 1.63 倍; 再長的話 45 度時車角離轉軸超過 62 格, 會超出 128 格的畫面), 停在地上。
  原圖畫的是車頭正面 (平視): 藍色前臉 + 兩片大窗、白色下半部 + 頭燈尾燈、黑色排障器、車頂集電弓。
  車頭朝 +Z (0 度朝鏡頭); 90 度看到左側面、180 度是車尾、270 度右側面。

相機: phi=12, 斜畫相機只用 kv = −sin φ 把第 0 格壓成「水平看」(原圖是正面平視, 車頂只畫一列; 做法同 specs/suisen-02.py),
  轉開 60 度內慢慢回到往下看 12 度。第 0 格時原圖的列只跟高度有關, 所以 clip_to_sprite = 原圖正面輪廓沿車長擠出去:
  車頂兩側的圓肩一路延伸到車尾。

形狀 (原圖座標: 欄 x、列 y; u = 離轉軸往前幾格):
- 車體: 第 19..83 欄 (寬 65), 第 12..81 列, 車長 106 (u = −53..53)。
- 排障器: 只在車頭, 第 15..86 欄、第 82..87 列, 深 5 格 (u 41..46)。
- 底盤: 比車體每邊窄 4 格的深色箱, 第 82..85 列; 兩個轉向架, 每個兩組車輪 (u = ±44、±34, 半徑 3.6, 貼地), 左右各一顆 (四軸八輪)。
- 車尾: 連結器 (深色小方塊, 第 82..85 列, 往後凸 3 格)。
- 集電弓: 一格粗的線。滑板 = 原圖第 4 列那條橫桿; 兩邊斜臂在側面看是「<」形 (中段往後折 6 格), 底座落在車頂第 11 列; 位置 u = 37。

各面設計 (只用原圖的顏色):
- 正面 (0 度): 原圖。
- 側面 (左右一樣, 車子左右對稱): 不鏽鋼白; 窗上一條藍帶 (接車頂圓肩, 跟前臉的藍同色, 就是 1000 系窗上的彩色帶);
  三扇門 (u = −34, 0, 34, 寬 10): 淺灰門板 (車頂灰 #b9c1cc), 兩邊和上緣一格寬的灰接縫, 跟車身齊平 (凸起的框在 45 度會疊成兩條),
  上半一扇 6 格寬的短門窗 (第 25..38 列), 接縫停在第 80 列的灰門檻; 門與門之間是一扇兩片的大窗 (寬 18, 深色玻璃、深框、中間灰窗柱),
  車頭、車尾端各一扇小窗; 第 74 列一條灰線 (接前臉第 74 列那條線) 繞整台車。
- 車尾 (180 度): 中間車的連結面: 白; 上緣藍帶; 中間貫通門 (灰框、門窗), 兩側各一扇小窗; 第 74 列灰線; 沒有車燈。
- 頂面: 車頂灰 (#b9c1cc), 兩側圓肩藍; 兩台冷氣機蓋 (u = −30, 2) 用平塗表示 (白面灰框, 做成凸起會在第 0 格冒出原圖沒有的格子)。
- 底下: 底盤深灰、車輪黑、輪轂灰。

上色做法 (同 suisen-02, 沒有用 VIEWS): 所有表面 (和表面下兩層) 用 rules() 依立體位置、朝向算顏色, 再由 lock_colors() 變成鎖色零件。
  第 0 格看得到的格子, 算圖照樣填原圖那一格。"""
import math
import numpy as np
from parts import *
from paintkit import *

PHI = 12
SP, CP = math.sin(math.radians(PHI)), math.cos(math.radians(PHI))
KW = dict(phi=PHI, nz=128, smooth=5, oblique=dict(k=0.0, kv=-SP, zref=0.0, fade=60))

WH, DK, BL, BL2, UND, BLK, GR, ROOF, LG = (
    '#e3e8ee', '#3a3f4b', '#5a8ad8', '#2f5fa8', '#2a2c33', '#15161b', '#5b6372', '#b9c1cc', '#8a93a3')

X0, X1 = 16.0, 81.0          # 車體左右 (欄 16..80)
CX = (X0 + X1) / 2
HL = 53.0                    # 車長的一半 (再長, 45 度時車角會超出 128 格畫面)
DOORS = (-34.0, 0.0, 34.0)
DW = 5.0                     # 門半寬 (門寬 10 格)
AXLES = (-44.0, -34.0, 34.0, 44.0)


def Yr(b, y):
    return b.P(0, y, 0)[1]


def build(b):
    X, Y, Z = b.X, b.Yv, b.Z
    u = Z - b.Zc
    y12, y82, y86, y88 = Yr(b, 12), Yr(b, 82), Yr(b, 86), Yr(b, 88)
    # 車體
    body = (X >= X0) & (X < X1) & (Y >= y12) & (Y < y82) & (np.abs(u) <= HL)
    b.body = b.add('body', np.zeros((96, 96), bool), body, zc=b.Zc, hidden='body')
    # 排障器 (車頭)
    skirt = (X >= 14) & (X < 82) & (Y >= y82) & (Y < y88) & (u >= HL - 5) & (u <= HL)
    b.skirt = b.add('skirt', np.zeros((96, 96), bool), skirt, zc=b.Zc + HL, hidden='body')
    # 底盤箱
    und = (X >= X0 + 4) & (X <= X1 - 4) & (Y >= y82) & (Y < y86) & (np.abs(u) <= HL - 2)
    b.und = b.add('under', np.zeros((96, 96), bool), und, zc=b.Zc, hidden=('plain', UND))
    # 連結器 (車尾)
    cpl = (np.abs(X - CX) <= 4) & (Y >= y82) & (Y < Yr(b, 86)) & (u >= -HL - 3) & (u < -HL + 1)
    b.cpl = b.add('coupler', np.zeros((96, 96), bool), cpl, zc=b.Zc - HL, hidden=('plain', UND))
    # 車輪: 四軸, 每軸左右各一顆
    b.wheels = []
    r = 3.6
    yc = y88 - r
    for a in AXLES:
        for x0, x1 in ((X0 + 1, X0 + 4), (X1 - 4, X1 - 1)):
            b.wheels.append(b.cyl3d((x0, yc, b.Zc + a), (x1, yc, b.Zc + a), r, color=BLK))
    # 集電弓 (u = 30): 滑板 (第 4 列) + 兩條斜臂; 斜臂照原圖的格子一格一格放, 中段往後折 (側面看是「<」),
    # 同一格往後延伸的那幾格在第 0 格疊在同一個位置, 所以第 0 格跟原圖一樣
    zp = 37.0
    p = [b.wire([b.P(36.5, 4.5, zp), b.P(60.5, 4.5, zp)], DK)]
    armL = [(39, 5), (40, 6), (41, 6), (42, 7), (43, 8), (44, 9), (45, 10), (46, 10), (47, 11)]
    for arm in (armL, [(96 - x, y) for x, y in armL]):
        vox = np.zeros(b.occ.shape, bool)
        zprev = None
        for x, y in arm:
            z = zp - 5.0 * max(0.0, 1 - abs(y - 8) / 3.0)
            for zz in (np.arange(min(z, zprev), max(z, zprev) + .5, 1.0) if zprev is not None else [z]):
                Xp, Yp, Zp = b.P(x + .5, y + .5, zz)
                vox[int(Xp), int(Yp), int(Zp)] = True
            zprev = z
        p.append(b.add('pant', np.zeros((96, 96), bool), vox, zc=b.Zc + zp, hidden=('plain', DK)))
    b.pant = p
    b.clip_to_sprite(keep=tuple(p))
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
    spr = spr_table(b)
    u = Z - b.Zc
    sx, sy = b.to_spr(X, Y, Z)
    col = np.floor(sx).astype(int); row = np.floor(sy).astype(int)
    nx, ny, nz = N[..., 0], N[..., 1], N[..., 2]
    inside = (col >= 0) & (col < 96) & (row >= 0) & (row < 96)
    out = np.full(X.shape, '', dtype='<U7')
    out[inside] = spr[row[inside], col[inside]]
    body = part == b.body
    wheel = np.isin(part, b.wheels)
    pant = np.isin(part, b.pant)
    def put(m, c): out[m] = c
    dx = X - CX; adx = np.abs(dx)
    # 0) 車頭正面 (朝前的面): 原圖投影, 保持 out
    front = (nz > .55) & (u > HL - 1.5)
    # 1) 側面
    side = body & (np.abs(nx) > .5) & ~front
    put(side, WH)
    put(side & (row <= 19), BL)                                         # 窗上藍帶 (接車頂圓肩)
    put(side & (row == 74), GR)
    # 窗: 門與門之間一扇兩片大窗, 兩端各一扇小窗
    win_rows = (row >= 22) & (row <= 42)
    frame_rows = (row >= 21) & (row <= 43)
    for a0, a1 in ((-HL + 4, DOORS[0] - DW - 3), (DOORS[0] + DW + 3, DOORS[1] - DW - 3),
                   (DOORS[1] + DW + 3, DOORS[2] - DW - 3), (DOORS[2] + DW + 3, HL - 4)):
        fr = side & frame_rows & (u >= a0) & (u < a1)
        put(fr, UND)
        put(side & win_rows & (u >= a0 + 1) & (u < a1 - 1), DK)
        if a1 - a0 > 12:
            m = (a0 + a1) / 2
            put(fr & (u >= m - .5) & (u < m + .5), GR)                 # 中間窗柱
    # 門
    # 門: 淺灰門板, 一格寬的灰色接縫 (兩邊和上緣, 跟車身齊平), 上半一扇短的深色門窗; 下緣是門檻 (第 79 列, 接縫停在這裡)
    for d in DOORS:
        ad = np.abs(u - d)
        dm = side & (row >= 21) & (row <= 79) & (ad < DW)
        put(dm, ROOF)
        put(dm & ((ad >= DW - 1) | (row == 21)), GR)
        put(dm & (row >= 25) & (row <= 38) & (ad < DW - 2), DK)
        put(side & (row == 80) & (ad < DW), GR)                       # 門檻
    # 2) 車尾 (連結面)
    rear = body & (nz < -.55) & (u < -HL + 1.5)
    put(rear, WH)
    put(rear & (row <= 19), BL)
    put(rear & (row == 74), GR)
    gd = rear & (row >= 21) & (adx < 7)                                 # 貫通門
    put(gd, GR)
    put(gd & (row >= 22) & (adx < 6), WH)
    put(gd & (row >= 24) & (row <= 42) & (adx < 4.5), DK)
    for s in (-1, 1):                                                   # 兩側小窗
        w = rear & (row >= 23) & (row <= 41) & (s * dx >= 11) & (s * dx < 26)
        put(w, UND)
        put(w & (row >= 24) & (row <= 40) & (s * dx >= 12) & (s * dx < 25), DK)
    # 3) 頂面: 車頂灰, 圓肩藍, 冷氣機蓋 (白面灰框)
    top = body & (ny < -.55)
    put(top, ROOF)
    put(top & (adx > 23), BL)
    for a in (-30.0, 2.0):
        ac = top & (adx < 11) & (np.abs(u - a) < 8)
        put(ac, GR); put(ac & (adx < 10) & (np.abs(u - a) < 7), WH)
    put(top & (np.abs(dx + .5) < 3) & (np.abs(u - 35) < 4), GR)                     # 集電弓底座
    # 4) 排障器、底盤、車輪
    sk = part == b.skirt
    put(sk & ~((nz > .55)), UND)
    put(sk & (out == ''), UND)
    put(np.isin(part, (b.und, b.cpl)), UND)
    put(wheel, BLK)
    yc = Yr(b, 88) - 3.6
    hub = np.min([(Y - yc) ** 2 + (u - a) ** 2 for a in AXLES], axis=0) < 2.0
    put(wheel & (np.abs(nx) > .6) & hub, GR)                            # 輪轂
    put(pant, DK)
    # 5) 底面
    put(body & (ny > .55) & (np.abs(nx) < .5) & (np.abs(nz) < .5), UND)
    put(out == '', WH)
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
    """表面和表面下兩層的格子改成鎖色零件 (做法同 suisen-02)"""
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
        if c in (ROOF, DK): b.set_light(pid, 'own')


def flatten_tops(b):
    """車頂最上層格子的法向量改成正朝上 (圓肩邊不會冒出一段段黑描邊); 做法同 suisen-02"""
    from engine import lightness
    paint0 = b.paint
    cp, sp = b.cp, b.sp
    def cam0(n): return np.stack([n[..., 0], n[..., 1] * cp + n[..., 2] * sp, -n[..., 1] * sp + n[..., 2] * cp], -1)
    def paint(*a, **k):
        m = paint0(*a, **k)
        if m is None: return m
        filled = m.V > 0
        above = np.zeros_like(filled); above[:, 1:, :] = filled[:, :-1, :]
        keep = np.isin(b.orig, b.wheels + list(b.pant))
        N = m.N
        sel = filled & ~above & ~keep & (N[..., 1] < -.5) & (np.abs(N[..., 2]) < .5)
        old = N[sel].copy(); new = np.zeros_like(old); new[:, 1] = -1
        N = N.copy(); N[sel] = new; m.N = N
        m.L0 = m.L0.copy(); m.L0[sel] += (lightness(cam0(new)) - lightness(cam0(old))).astype(np.float32)
        return m
    b.paint = paint
