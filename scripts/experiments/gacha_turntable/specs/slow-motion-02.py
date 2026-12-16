"""舊款旅行車 (スローモーション) — 立體轉盤規格。複雜的
實體: 1980 年代方正的銀米色五門旅行車 (MV 裡那台, 車頂有行李架), 停在地上, 後車廂門 (尾門) 往上掀開。
  車頭朝 −X (原圖左邊), 原圖畫的是車子左側; 尾門在車尾 (+X), 鉸鏈在車頂後緣, 掀起來往右上斜。

相機: 跟 specs/suisen-02.py (白色轎車) 一樣, phi=12, 斜畫相機只用 kv = −sin φ 把第 0 格壓成「水平看」,
  轉開 60 度內慢慢回到往下看 12 度。第 0 格時原圖的列只跟高度有關, 所以 clip_to_sprite = 把原圖側面輪廓沿寬度擠出去:
  側面形狀一格不差, 寬度方向 (車頭、車尾、頂面看到的) 形狀自己設計。

形狀 (原圖座標: 欄 x、列 y):
- 長 77 格 (第 4..80 欄), 寬 34 格 (半寬 HW=17; 原圖車身畫得比真車高, 寬度跟著放大一點)。
- 車身: 第 53..70 列, 平面四角圓角 3 的方盒; 引擎蓋斜面照原圖輪廓。
- 玻璃屋: 第 40..52 列, 每邊比車身窄 2 格, 往上再收 1 格; 擋風玻璃 = 原圖 A 柱那條斜線; 車尾是直的 (旅行車)。
- 車尾開口: 尾門掀開, 第 42..58 列、離中線 HW−4.5 以內挖空到第 66 欄 = 行李廂 (地板、兩側內壁、頂棚、後座椅背)。
  兩邊留下 D 柱 (上面有直立的紅色尾燈, 就是原圖車尾那條紅色), 下面是後保險桿。
- 尾門: 原圖右上那條斜板 (第 78 欄以後、第 39 列以上) 沿寬度擠出, 寬 = 車頂寬; 外面 (朝上、朝前) 是玻璃加車身色框,
  裡面 (朝下、朝後, 從車後看得到) 是玻璃加內飾板。
- 行李架: 車頂兩側兩條縱桿 (第 38 列) + 兩根橫桿, 第 39 列的兩個腳座照原圖。
- 輪胎: 四個。側面輪廓 = 原圖的輪胎圓 (直徑 16) 沿寬度擠出 (離中線 11..18, 比車身凸 1 格), 最外一層小一圈當胎肩。

各面設計 (只用原圖的顏色):
- 左側 (0 度): 原圖。
- 右側 (180 度): 跟左側同樣的花樣 (車子左右對稱, 車頭還是在 −X): 三扇車窗、門縫、門把、腰線、下裙、側邊頭燈、尾燈;
  遠側輪蓋的亮點左右換邊 (光一直在畫面左上)。
- 車頭 (90 度): 引擎蓋; 第 57..61 列一條前臉: 兩側方形頭燈 (淺色框、亮白燈面), 中間深色水箱罩加兩條淺色橫條;
  第 62..63 列兩角小方向燈; 第 64 列接縫; 第 65..69 列保險桿, 中間車牌 (不寫字); 擋風玻璃 (A 柱車身色, 下緣深色, 近側一條反光)。
- 車尾 (270 度): 掀開的行李廂開口 (深色內壁、地板), 兩側 D 柱紅色尾燈; 第 59 列淺色門檻、
  第 60..63 列車牌 (不寫字)、第 64 列接縫、第 65..69 列保險桿; 上面是掀起的尾門內側。
- 頂面: 車頂車身色, 行李架深米灰; 引擎蓋車身色。

上色做法: 照抄白色轎車: 所有表面 (和表面下兩層) 用 rules() 依立體位置、朝向算顏色, 再交給 lock_colors() 變成鎖色零件。
第 0 格的差異: 原圖地上的影子 (#ddd6da) 交給算圖; 第 81 欄第 43..45 列三格尾門鉸鏈的外框沒有做。"""
import math
import numpy as np
from parts import *
from paintkit import *

PHI = 12
SP, CP = math.sin(math.radians(PHI)), math.cos(math.radians(PHI))
KW = dict(phi=PHI, oblique=dict(k=0.0, kv=-SP, zref=0.0, fade=60))

(A_, OUT, GL, E, G, H_, TIRE, I_, J_, HUB, RIM, M_, RED) = (
    '#d8d0b8', '#3a3a46', '#6a8aa0', '#5a5448', '#b8b09a', '#141418', '#1e1e22', '#8a8270', '#f0eadc',
    '#8a8a98', '#5a5a68', '#a8c0d0', '#c02030')

HW = 17.0            # 車身半寬
X0, X1 = 4.0, 81.0   # 車頭、車尾
WHEELS = (20.0, 64.0)
WROW = 70.0
TO, TI = HW + 1.0, HW - 6.0
XR0 = 66.0           # 行李廂最前面 (後座椅背)
RW = HW - 4.5        # 行李廂開口半寬
HINGE = (80.5, 40.0)
GU = np.array([9.0, -14.0]) / math.hypot(9, 14)   # 尾門方向 (從鉸鏈往外)


def Yr(b, y):
    """原圖第 y 列的上緣 → 立體高度 (第 0 格相機水平, 跟深度無關)"""
    return b.P(0, y, 0)[1]


def rowf(Y):
    return 48 + (Y - 48) * CP


def hwg_of(b, Y):
    yt, yr = Yr(b, 53), Yr(b, 40)
    t = np.clip((Y - yr) / (yt - yr), 0, 1)
    return (HW - 3.0) + 1.0 * t


def tire_disc(b, xc):
    m = np.zeros((96, 96), bool)
    for (x, y), h in b.col.items():
        if h in (TIRE, H_, RIM, HUB, J_) and (x + .5 - xc) ** 2 + (y + .5 - WROW) ** 2 <= 8.7 ** 2: m[y, x] = True
    return m


def rrect(X, dz, x0, x1, hw, rc):
    qx = np.maximum(np.maximum(x0 + rc - X, X - (x1 - rc)), 0)
    qz = np.maximum(np.abs(dz) - (hw - rc), 0)
    return (X >= x0) & (X <= x1) & (np.abs(dz) <= hw) & (qx * qx + qz * qz <= rc * rc)


def spr_mask(b, X, Y, sel):
    """立體格 → 原圖格 (第 0 格) 落在 sel (96×96 布林) 裡"""
    col = np.floor(X).astype(int); row = np.floor(rowf(Y)).astype(int)
    ok = (col >= 0) & (col < 96) & (row >= 0) & (row < 96)
    out = np.zeros(X.shape, bool); out[ok] = sel[row[ok], col[ok]]
    return out


def build(b):
    X, Y, Z = b.X, b.Yv, b.Z
    dz = Z - b.Zc; ad = np.abs(dz)
    yt, yb, yr = Yr(b, 53), Yr(b, 71), Yr(b, 40)
    b.tires = []
    for xc in WHEELS:
        disc = tire_disc(b, xc)
        inner = disc.copy(); inner[1:, :] &= disc[:-1, :]; inner[:-1, :] &= disc[1:, :]; inner[:, 1:] &= disc[:, :-1]; inner[:, :-1] &= disc[:, 1:]
        D = spr_mask(b, X, Y, disc); Di = spr_mask(b, X, Y, inner)
        for s in (1, -1):
            sd = s * dz
            vox = (sd >= TI) & (((sd <= TO - 1) & D) | ((sd <= TO) & Di))
            b.tires.append(b.add('tire', np.zeros((96, 96), bool), vox, zc=b.Zc + s * (TO + TI) / 2, hidden=('plain', TIRE)))
        for y, x in zip(*np.nonzero(disc)):
            if b.loc_out.get((int(x), int(y))) == '#ddd6da': b.loc_out[(int(x), int(y))] = TIRE
    # 車身 + 玻璃屋
    body = rrect(X, dz, X0, X1, HW, 3.0) & (Y >= yt) & (Y <= yb)
    b.body = b.add('body', np.zeros((96, 96), bool), body, zc=b.Zc, hidden='body')
    hwg = hwg_of(b, Y)
    cab = (Y >= yr) & (Y < yt) & (X >= 24) & (X <= X1) & (ad <= hwg)
    rr = 1.5
    qy = np.maximum(yr + rr - Y, 0); qz = np.maximum(ad - (hwg - rr), 0)
    cab &= qy * qy + qz * qz <= rr * rr
    b.cab = b.add('cab', np.zeros((96, 96), bool), cab, zc=b.Zc, hidden='body')
    # 行李架: 兩條縱桿 + 兩根橫桿 (第 38 列), 腳座 (第 39 列) 由 clip 照原圖留下
    yk0, yk1 = Yr(b, 38), Yr(b, 40)
    rails = (Y >= yk0) & (Y < yk1) & (X >= 38) & (X < 76) & (ad >= HW - 6) & (ad <= HW - 4.5)
    bars = (Y >= yk0) & (Y < Yr(b, 39)) & (((X >= 44) & (X < 46)) | ((X >= 68) & (X < 70))) & (ad <= HW - 4.5)
    b.rack = b.add('rack', np.zeros((96, 96), bool), rails | bars, zc=b.Zc, hidden=('plain', I_))
    # 尾門: 原圖右上那條斜板沿寬度擠出
    gs = np.zeros((96, 96), bool)
    for (x, y), h in b.col.items():
        if x >= 78 and y <= 39 and h != '#ddd6da': gs[y, x] = True
    gate = spr_mask(b, X, Y, gs) & (ad <= HW - 3.0)
    b.gate = b.add('gate', np.zeros((96, 96), bool), gate, zc=b.Zc, hidden='body')
    # 行李廂: 掀開的開口挖進去
    b.carve(lambda X, Y, Z: (X >= XR0) & (X <= X1 + 1) & (Y >= Yr(b, 42)) & (Y < Yr(b, 59)) & (np.abs(Z - b.Zc) < RW))
    b.clip_to_sprite()
    lock_colors(b)
    flatten_tops(b)


# ---------------- 上色規則 ----------------
def spr_table(b):
    if not hasattr(b, '_spr'):
        t = np.full((96, 96), '', dtype='<U7')
        for (x, y), h in b.col.items():
            if h != '#ddd6da': t[y, x] = h
        b._spr = t
    return b._spr


def rules(b, X, Y, Z, N, part):
    spr = spr_table(b)
    dz = Z - b.Zc; ad = np.abs(dz)
    rf = rowf(Y)
    col = np.floor(X).astype(int); row = np.floor(rf).astype(int)
    nx, ny, nz = N[..., 0], N[..., 1], N[..., 2]
    inside = (col >= 0) & (col < 96) & (row >= 0) & (row < 96)
    out = np.full(X.shape, '', dtype='<U7')
    out[inside] = spr[row[inside], col[inside]]
    tire = np.isin(part, b.tires); cabin = part == b.cab; body = part == b.body
    rack = part == b.rack; gate = part == b.gate
    def put(m, c): out[m] = c
    hwg = hwg_of(b, Y)
    # 0) 側面照原圖 (左右對稱); 空的補車身色
    put(~tire & (out == ''), A_)
    up = (ny < -.2) & ~tire & ~rack & (out == E)
    put(up & (cabin | body), A_)
    # 1) 頂面
    top = (ny < -.55) & ~tire & ~gate
    put(top & (cabin | body), A_)
    put(rack, I_)
    # 2) 車頭 (−X 面)
    front = body & (nx < -.55) & (X < 10)
    put(front, A_)
    band = front & (row >= 57) & (row <= 61) & (ad < HW - .5)
    put(band, OUT)                                                     # 水箱罩
    put(band & ((row == 58) | (row == 60)) & (ad < HW - 8.5), G)       # 水箱罩橫條
    lamp = band & (ad >= HW - 7.5) & (ad < HW - 1)
    put(lamp, I_)                                                      # 頭燈框
    put(lamp & (row >= 58) & (row <= 60) & (ad >= HW - 6.5) & (ad < HW - 2), J_)   # 頭燈面
    put(front & (row >= 62) & (row <= 63) & (ad >= HW - 4.5) & (ad < HW - 1), J_)  # 方向燈
    put(front & (row == 64), E)
    put(front & (row >= 65) & (row <= 69), G)                          # 保險桿
    plate = front & (row >= 65) & (row <= 68) & (ad < 4.5)
    put(plate, OUT); put(plate & (row >= 66) & (row <= 67) & (ad < 3.5), J_)
    put(front & (row >= 70), E)
    # 3) 擋風玻璃
    ws = cabin & (nx < -.3) & (ny < .2) & (X < 40)
    put(ws, GL); put(ws & (ad > hwg - 1.8), A_)
    put(ws & (row <= 41), A_)
    put(ws & (row >= 52), OUT)
    put(ws & (dz > 0) & (np.abs((ad - 2) - (rf - 43) * .9) < .55) & (ad <= hwg - 1.8) & (row > 41) & (row < 52), M_)
    # 4) 車尾 (+X 面)
    rear = (body | cabin) & (nx > .55) & (X > 78)
    put(rear, A_)
    put(rear & (row >= 47) & (row <= 52), RED)                         # D 柱上的直立尾燈
    put(rear & (row >= 42) & (row <= 46) & (ad < hwg - 1), E)           # 開口上緣框
    put(rear & (row == 59), G)                                         # 門檻
    plate = rear & (row >= 60) & (row <= 63) & (ad < 4.5)
    put(plate, OUT); put(plate & (row >= 61) & (row <= 62) & (ad < 3.5), J_)
    put(rear & (row == 64), E)
    put(rear & (row >= 65) & (row <= 69), G)
    put(rear & (row >= 70), E)
    # 5) 行李廂內部 (挖空處的表面)
    rec = (body | cabin) & (X > XR0 - 1.5) & (X < X1 + .5) & (ad < RW + 1.0) & (rf >= 41.5) & (rf < 59.7) & ~((nx > .55) & (X > X1 - .2))
    put(rec, OUT)                                                      # 內壁
    put(rec & (ny < -.5), I_)                                          # 地板
    put(rec & (ny > .5), E)                                            # 頂棚
    seat = rec & (nx > .5) & (rf >= 49)
    put(seat, G); put(seat & (row == 49), E)                           # 後座椅背 (上緣一條深色)
    # 6) 尾門
    if gate.any():
        s = (X - HINGE[0]) * GU[0] + (rf - HINGE[1]) * GU[1]
        d = nx * (-GU[1]) + ny * GU[0]                                 # >0: 外面 (朝上、朝前); <0: 裡面
        face = gate & (np.abs(nz) < .6)
        glass = (s > 3) & (s < 12.5) & (ad < HW - 5)
        put(face & (d > 0), A_); put(face & (d > 0) & glass, GL)
        put(face & (d <= 0), G); put(face & (d <= 0) & glass, GL)
        put(face & (d <= 0) & (s > 13.5) & (s < 15) & (ad < 3), OUT)    # 內側把手
        put(gate & (s > 15.5), A_)                                     # 尾端
    # 7) 輪胎
    face = tire & (ad > TO - 1.6) & (np.abs(nz) > .5)
    put(tire & ~face, TIRE)
    put(face & (out == ''), TIRE)
    for xc in WHEELS:
        put(face & (dz < 0) & (col == int(xc) - 2) & (row == 68), HUB)
        put(face & (dz < 0) & (col == int(xc) + 1) & (row == 68), J_)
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
    """表面和表面下兩層的格子改成鎖色零件 (做法同 specs/suisen-02.py)"""
    from engine import normals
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
        if c in (GL,): b.set_light(pid, 'own')


def flatten_tops(b):
    """車頂、引擎蓋的最上層格子法向量改成正朝上 (同 specs/suisen-02.py), 不要一段段黑色描邊短線"""
    from engine import lightness
    paint0 = b.paint
    cp, sp = b.cp, b.sp
    def cam0(n): return np.stack([n[..., 0], n[..., 1] * cp + n[..., 2] * sp, -n[..., 1] * sp + n[..., 2] * cp], -1)
    def paint(*a, **k):
        m = paint0(*a, **k)
        if m is None: return m
        filled = m.V > 0
        above = np.zeros_like(filled); above[:, 1:, :] = filled[:, :-1, :]
        tire = np.isin(b.orig, b.tires + [b.gate])
        N = m.N
        sel = filled & ~above & ~tire & (N[..., 1] < -.5) & (np.abs(N[..., 0]) < .5)
        old = N[sel].copy(); new = np.zeros_like(old); new[:, 1] = -1
        N = N.copy(); N[sel] = new; m.N = N
        m.L0 = m.L0.copy(); m.L0[sel] += (lightness(cam0(new)) - lightness(cam0(old))).astype(np.float32)
        return m
    b.paint = paint
