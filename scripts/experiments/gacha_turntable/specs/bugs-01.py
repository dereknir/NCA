"""機器蟲 (bugs) — 立體轉盤規格。複雜的 (真的四腳機器蟲)
實體: 原圖是從側面看的四腳機器蟲, 頭 (紅眼) 朝原圖右邊 (+X)。MV 裡是黑色骨架的小機器人, 腳往四面八方張開, 背上一團彩色電線。
大小: 身長 (X) 約 52 格 (身體 35 + 頭 17), 身體寬 (Z) 24 格, 腳尖踩地的範圍前後 (Z) 約 ±19 格; 四腳站在地上。
左右對稱面 = 立體 Z=Zc 那一片 (原圖畫的是蟲的右側面, 背面 180° 是蟲的左側面), 所以身體、頭用鏡像沒問題:
  另一側也有一顆紅眼、三顆紅色小燈、頂上那條灰色亮邊。
- 身體: 側面看是橢圓 (長 35、高 20), 寬 24, 寬度方向的截面比較方 (前後兩面幾乎直立); 背上一條灰色亮邊 (原圖第 50 列), 側面三顆紅點。
  身體和頭之間一段脖子。
- 頭: 小一點的橢球接在身體前端, 兩側各一顆紅眼 (鏡像)。兩根觸角從頭頂往上, 一根在近側 (+3)、一根在遠側 (−3), 尖端紅色。
- 四隻腳 (像 MV 的機器人那樣張開): 原圖裡面那兩隻 (腳尖在第 87 列) 是近側的腳, 外面那兩隻 (腳尖在第 79 列) 是遠側的腳。
  相機往下 12°, 所以前後差 38 格剛好讓兩組腳尖踩在同一個地面上: 近側腳尖 zoff=+19, 遠側 −19。
  每隻腳 = 上段 (從身體側面伸出) + 灰色關節方塊 + 下段 (斜斜往外插到地上)。近側的關節在身體下面往外, 遠側的關節高高翹起 (蜘蛛腳那樣)。
  遠側右腳的關節在原圖畫在頭前面; 立體上它在頭後面, 第 0 格那幾格是頭表面帶著原圖的關節色 (看得出的差別只在頭側面一小塊)。
- 電線: 照原圖每一格電線的位置, 給它一個平滑變化的深度: 根部 (貼著背, 原圖第 47 列) 在中線附近, 越往上越大幅度地往前後擺,
  每種顏色擺的相位不同 —— 所以 90° 看是一團前後交錯的電線拱圈, 不會只剩一條線。相鄰兩格用 6 連通接起來, 最後照原圖輪廓修邊。
  三個插頭 (橘、灰、暗紅) 是電線末端的小方塊, 深度跟著那條線。
- 顏色: 身體、頭的背面看原圖鏡像的那一格, 只接受身體自己的顏色 (黑灰、灰亮邊、紅點、眼睛), 投影到電線、關節的格子一律身體黑;
  腳一律腳色, 關節灰 + 深灰描邊, 電線各自原色。插頭的描邊用自己的顏色 (原圖的插頭外框就是本色)。
- 腳尖切平在地面, 正面時不低過原圖第 87 列。
第 0 格的已知差異 (約 4%): 身體頂邊第 50 列的灰亮邊有幾格變黑 (頂面那一格立體同時蓋住第 50、51 列, 一格只能一個顏色);
  遠側右腳的關節原圖畫在頭前面, 立體上在頭後面, 頭側那幾格的關節色會跟著頭轉; 細電線斜角處偶爾多一格。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12)

BODY, LEG, RED, HI, ORA, JNT, YEL, BLU, DRD, LRD, PLG, WHT = (
    '#2a2c33', '#15161b', '#c8283c', '#5b6372', '#f0913a', '#3a3f4b', '#f8d040', '#2f74c8', '#7a1424', '#ff5a5f', '#b9c1cc', '#ffffff')

PLUGS = [((40, 22, 43, 25), ORA), ((54, 25, 57, 27), HI), ((26, 31, 30, 34), DRD)]   # 插頭的原圖範圍、顏色
WIRE_COLS = {RED: (0.0, 0.0), ORA: (3.0, 1.7), YEL: (-3.0, 3.3), BLU: (-1.5, 4.6)}     # 顏色 → (根部深度, 擺動相位)
ZN, ZF = 19.25, -19.25                                                              # 近側 / 遠側腳尖的深度


def hexat(b, x, y):
    if not (0 <= x < 96 and 0 <= y < 96) or not b.mask[y, x]: return None
    return '#%02x%02x%02x' % tuple(b.a[y, x, :3])


def in_plug(x, y):
    return any(x0 <= x <= x1 and y0 <= y <= y1 for (x0, y0, x1, y1), _ in PLUGS)


def wire_z(x, y, col):
    """電線那一格的深度: 根部靠中線, 越高擺越大"""
    off, ph = WIRE_COLS[col]
    h = min(1.0, max(0.0, (47.5 - y) / 9.0))
    return off * (0.4 + 0.6 * h) + 7.5 * h * math.sin((x - 20) / 7.0 + ph)


def vcell(b, x, y, zoff):
    p = b.P(x + .5, y + .5, zoff)
    return tuple(int(math.floor(c)) for c in p)


def put(vox, c):
    if all(0 <= c[i] < vox.shape[i] for i in range(3)): vox[c] = True


def traced(b, pix, zf, color, name):
    """照原圖一格一格放的細線 (電線、觸角): pix = 原圖格子, zf(x, y) = 深度。
    相鄰兩格深度不同時, 先在原來那一格往前後走 (每一步重新算高度, 正面看始終落在同一格原圖上), 再斜斜接到下一格。
    斜接只在 XY 平面上 (不會只靠一個角相連), 所以轉到哪個角度都不會斷"""
    vox = np.zeros(b.occ.shape, bool)
    zof = {p: zf(*p) for p in pix}
    cell = {p: vcell(b, p[0], p[1], zof[p]) for p in pix}
    for (x, y), c in cell.items():
        put(vox, c)
        for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1)):
            q = (x + dx, y + dy)
            if q not in cell: continue
            if dx and dy and ((x + dx, y) in cell or (x, y + dy) in cell): continue   # 斜角已經有正路可通
            X, Y, Z = c
            z1 = cell[q][2]
            while Z != z1:                                                       # 在原圖 (x, y) 那一格上往前後走
                Z += int(np.sign(z1 - Z))
                Y = int(math.floor(b.P(x + .5, y + .5, Z + .5 - b.Zc)[1]))
                put(vox, (X, Y, Z))
            put(vox, cell[q])
    vox &= b.occ == 0
    pid = b.add('wire', np.zeros(b.mask.shape, bool), vox, zc=b.Zc, hidden=('plain', color))
    b.parts[pid]['outline'] = color; b.parts[pid]['name'] = name
    return pid


def tube_chain(b, pts, rs):
    """一串圓柱 (每段兩端半徑內插), 立體座標"""
    vox = np.zeros(b.occ.shape, bool)
    for (p0, p1), (r0, r1) in zip(zip(pts, pts[1:]), zip(rs, rs[1:])):
        p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; L2 = max(d @ d, 1e-9)
        q0, q1, q2 = b.X - p0[0], b.Yv - p0[1], b.Z - p0[2]
        t = np.clip((q0 * d[0] + q1 * d[1] + q2 * d[2]) / L2, 0, 1)
        r = r0 + (r1 - r0) * t
        vox |= (q0 - t * d[0]) ** 2 + (q1 - t * d[1]) ** 2 + (q2 - t * d[2]) ** 2 <= r * r
    return vox


def row_center(b, y, xlo, xhi, prev=None, side=None):
    """原圖第 y 列、xlo..xhi 之間不透明的一段的中心 (有好幾段時取最靠近 prev 的); side='R' 只取最右邊 4 格"""
    xs = [x for x in range(xlo, xhi + 1) if b.mask[y, x]]
    if not xs: return None
    runs, cur = [], [xs[0]]
    for x in xs[1:]:
        if x == cur[-1] + 1: cur.append(x)
        else: runs.append(cur); cur = [x]
    runs.append(cur)
    if side == 'R':
        r = runs[-1]; return max(r[-1] - 1.0, (r[0] + r[-1]) / 2) + .5
    if prev is None: r = runs[0]
    else: r = min(runs, key=lambda r: abs((r[0] + r[-1]) / 2 + .5 - prev))
    return (r[0] + r[-1]) / 2 + .5


def leg(b, hip, knee, y_lo0, y_lo1, xlo, xhi, zk, zfoot, side=None, r_up=1.9):
    """一隻腳: hip、knee = (原圖 x, y, zoff); 下段照原圖第 y_lo0..y_lo1 列的中心往下, 深度從膝蓋內插到腳尖"""
    pts, rs, prev = [], [], knee[0]
    for y in range(y_lo0, y_lo1 + 1):
        c = row_center(b, y, xlo, xhi, prev, side)
        if c is None: continue
        prev = c
        t = (y - y_lo0) / max(1, y_lo1 - y_lo0)
        pts.append(b.P(c, y + .5, zk + (zfoot - zk) * t)); rs.append(2.6 if y >= y_lo1 - 1 else 2.0)
    low = tube_chain(b, [b.P(*knee)] + pts, [2.0] + rs)
    up = tube_chain(b, [b.P(*hip), b.P(*knee)], [r_up, r_up])
    return low | up


def body_hidden(b, allowed, zc):
    """背面看原圖鏡像那一格, 只接受自己的顏色, 其他 (電線、關節、腳) 一律身體黑"""
    def fn(X, Y, Z, n):
        zm = Z if n[2] > 0 else 2 * zc - Z
        sx, sy = b.to_spr(X, Y, zm)
        c = hexat(b, int(math.floor(sx)), int(math.floor(sy)))
        return c if c in allowed else BODY
    return fn


def build(b):
    Zc = b.Zc
    # 電線 (先放, 身體不會蓋掉它們)
    wires = []
    for col in WIRE_COLS:
        pix = [(x, y) for y in range(15, 58) for x in range(10, 63)
               if hexat(b, x, y) == col and not in_plug(x, y) and not (y >= 51 and col == RED)]
        if col == RED: pix = [p for p in pix if p[1] <= 50]
        wires.append(traced(b, pix, lambda x, y, c=col: wire_z(x, y, c), col, 'wire'))
    # 插頭: 電線末端的小方塊
    plugs = []
    for (x0, y0, x1, y1), col in PLUGS:
        cx, cy = (x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2
        best = None
        for c in WIRE_COLS:
            for yy in range(y0 - 1, y1 + 2):
                for xx in range(x0 - 1, x1 + 2):
                    if not in_plug(xx, yy) and hexat(b, xx, yy) == c: best = wire_z(xx, yy, c)
        zo = best if best is not None else 0.0
        pid = b.box3d(b.P(cx, cy, zo), (x1 - x0 + 1.2, (y1 - y0 + 1.2) / b.cp, 3.2), color=col)
        b.set_outline(pid, col)                                                      # 插頭的邊就是自己的顏色 (原圖那樣)
        plugs.append(pid)
    # 觸角: 頭頂兩根, 一根往近側、一根往遠側
    ant = [(x, y) for y in range(34, 48) for x in range(64, 84) if hexat(b, x, y) in (LEG, RED)]
    ants = []
    for grp, zo in (([p for p in ant if p[0] <= 70], 3.0), ([p for p in ant if p[0] > 70], -3.0)):   # 一根在近側、一根在遠側
        for col in (LEG, RED):
            ants.append(traced(b, [p for p in grp if hexat(b, *p) == col], lambda x, y, z=zo: z, col, 'ant'))
    # 身體、頭
    # 身體: 側面是橢圓, 寬度方向的截面比較方 (前後兩面幾乎直立, 原圖第 50 列的亮邊才會剛好落在頂邊一格)
    c = b.P(43.8, 57.3, 0)
    vb = ((b.X - c[0]) / 17.8) ** 2 + ((b.Yv - c[1]) / (10.4 / b.cp)) ** 2 + ((b.Z - c[2]) / 12.0) ** 4 <= 1
    vb |= ((b.X - b.P(60.5, 55, 0)[0]) / 4.0) ** 2 + ((b.Yv - b.P(60.5, 55, 0)[1]) / 6.5) ** 2 + ((b.Z - c[2]) / 6.0) ** 2 <= 1   # 脖子
    vb &= b.occ == 0
    b.body = b.add('body', np.zeros(b.mask.shape, bool), vb, zc=Zc, hidden=('plain', BODY))
    b.parts[b.body]['hidden'] = body_hidden(b, {BODY, HI, LRD, LEG}, Zc)
    b.head = b.ellipsoid3d(b.P(69.5, 55.0, 0), (8.6, 7.4 / b.cp, 7.5), color=BODY)
    b.parts[b.head]['hidden'] = body_hidden(b, {BODY, LEG, DRD, LRD, WHT, RED}, Zc)
    b.set_outline(b.body, LEG); b.set_outline(b.head, LEG)
    # 四隻腳 (hip、knee 用原圖座標 + 深度)
    legs = np.zeros(b.occ.shape, bool)
    legs |= leg(b, (35.0, 65.5, 5), (28.5, 70.5, 12), 73, 87, 20, 31, 12, ZN)                 # 近側後腳
    legs |= leg(b, (55.5, 65.5, 5), (62.5, 70.5, 12), 73, 87, 58, 72, 12, ZN)                 # 近側前腳
    legs |= leg(b, (26.5, 58.5, -5), (16.5, 52.5, -14), 55, 79, 4, 18, -14, ZF)               # 遠側後腳
    legs |= leg(b, (63.5, 58.0, -5), (76.0, 51.0, -14), 54, 79, 72, 92, -14, ZF, side='R')    # 遠側前腳
    legs &= b.occ == 0
    b.legs = b.add('legs', np.zeros(b.mask.shape, bool), legs, zc=Zc, hidden=('plain', LEG))
    b.set_outline(b.legs, LEG)
    # 關節方塊
    for kx, ky, zk in ((28.5, 70.5, 12), (62.5, 70.5, 12), (16.5, 52.5, -14), (75.5, 51.0, -14)):
        pid = b.box3d(b.P(kx, ky, zk), (5.2, 5.2 / b.cp, 5.2), color=HI)
        b.set_outline(pid, JNT)
    gy = b.P(0, 88.0, ZN)[1]                                                    # 地面: 腳尖切平
    b.carve(lambda X, Y, Z: (Y > gy) | (b.to_spr(X, Y, Z)[1] > 87.45))          # 腳底那一格: 正面時不能低過原圖第 87 列
    b.dropped = b.clip_to_sprite(grow=0, keep=wires + ants)                     # 電線、觸角是一格一格對準原圖放的, 不修
