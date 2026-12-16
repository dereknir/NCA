"""一大盤麵 (パンダガール) — 立體轉盤規格。

實體設計:
- 白色大圓盤平放在地上: 一整塊旋轉出來的圓盤 (一個零件), 半徑 ~42、厚 5, 側面直的; 盤緣跟側面交界整圈一條深線 #6e6a7c。
  原圖的後緣畫得比前緣開 (~2 列), 所以後半圈半徑平滑地多 ~4 格 (蛋形, 連續、沒有台階)。
  頂面外圈是平的盤緣 (#f2ece0), 半徑 32 以內是凹下 1 格的盤心 (白 #ffffff, 靠盤緣那圈米色 #d8cfbe 當內壁),
  麵堆周圍一圈米色 (麵的影子)。側面、盤底是灰紫 #c4c0ce。整個盤子用一個上色函式:
  朝上的面照原圖投影 (原圖該處是盤子色、而且不在麵堆輪廓裡時), 被麵堆、麵條擋住的地方用設計色, 這樣盤心不會有一條條的紋。
- 麵堆: 一大團橘紅色麵條堆在盤心偏後 (中心往後 14 格), 寬 ~57、深 ~44、高 ~27 的饅頭形,
  加三個小團 (後左、右前、左下) 用平滑聯集黏在一起。0 度輪廓修成原圖麵堆那塊。
  朝前照原圖; 背面、側面是一圈圈繞著麵堆盤上去的長麵條 (沿著饅頭表面的緯度一條條繞, 只帶一點慢慢起伏的波浪,
  深橘線 #a83c14 / 亮橘 #f6964a / 橘 #e0662a), 頂上收成一圈圈的螺旋, 像捲起來的麵。
- 盤上掛出來的麵條 (原圖左邊一圈、右邊一圈、前面垂下一條): 照原圖路徑描的連續中心線 (wire, 6 連通) 平躺在盤面上 1 格高,
  旁邊一圈裡 0 度時落在原圖麵條色的格子也算進去 (約 2 格寬的扁麵條), 兩頭都接回麵堆, 不再是單格的碎點。
- 麵堆 0 度輪廓 sm: 第 60 列以下只算麵條色 (再補小洞), 盤子的白不會被當成麵堆; 只有左右兩圈掛麵的位置 (62 列以下 x<29、x>70) 不算。
- 大叉子: 扁平的叉柄 (寬 ~7、厚 ~4), 從麵堆前表面原圖叉子消失的那點 (61.5, 49) 斜插進麵裡, 再往裡 20 格是叉頭,
  整個埋在麵堆中間; 柄往右上、往鏡頭這邊 (+9 格) 翹出來。從哪個角度看叉子都是插在麵裡, 不會浮著。叉柄背面金屬灰。
- 相機往下看 29° (盤子頂面的橢圓高寬比)。y0 調低讓高高翹起的叉柄塞得進立體格子。
- 盤子、麵堆用 set_light('own'): 亮暗只看面朝上的程度, 轉到哪都一樣, 跟 0 度原圖那幾格的亮暗一致 (不會一格一條紋)。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=29, y0=-40.0, smooth=6)

RIM, WELL, WHITE, SIDE, LINE = '#f2ece0', '#d8cfbe', '#ffffff', '#c4c0ce', '#6e6a7c'
NC, NB, NG, NY = '#a83c14', '#e0662a', '#f6964a', '#fac68a'
PLATE_COLS = (RIM, WELL, WHITE, SIDE, LINE)

# 盤上掛出來的麵條 (原圖座標路徑)
STRANDS = [
    [(23, 59.5), (21, 62), (19.5, 63), (18, 64), (17, 65), (18, 66.5), (19, 68), (20.5, 69), (22, 67.5),
     (23.5, 66.5), (25, 65), (26.5, 64), (28.5, 62.5)],
    [(71.5, 62), (74, 63.5), (77, 63), (79.5, 62), (81.5, 63), (82, 65), (82.5, 66.5), (81, 67.5), (79, 68),
     (77, 68.5), (75.5, 67.2), (74, 66), (72.5, 64.5), (70.5, 64)],
    [(38, 67.5), (37.5, 70), (37, 72), (38.5, 73), (41, 73.5), (43.5, 73), (45.5, 72), (44, 70)],
]


G = {}
def strand_pat(x, y, z):
    """麵堆側面、背面的花紋: 沿著饅頭表面的緯度一圈圈繞上去的長麵條, 帶一點慢慢起伏的波浪, 深色線偶爾斷開"""
    mx, mz, Yw = G['mx'], G['mz'], G['Yw']
    th = math.atan2(z - mz, x - mx)
    rho = math.hypot((x - mx) / 28.5, (z - mz) / 22.0)
    psi = math.atan2((Yw - y) / 27.0, rho)                # 0 = 盤面, pi/2 = 頂
    s = psi * 24.0 + 1.6 * math.sin(2 * th + 0.7 + 1.5 * psi) + 0.7 * math.sin(3 * th - 3.0 * psi + 1.0)
    k = int(math.floor(s)) % 5
    if k == 0 and math.sin(5 * th + 2.3 * math.floor(s / 5)) < -0.75: k = 2
    return (NC, NG, NB, NB, NB)[k]


def build(b):
    X, Y, Z = b.X, b.Yv, b.Z
    cx, Yt, cz = b.P(48.0, 63.75, 0)                     # 盤子頂面中心
    R, H, RW = 41.75, 5.0, 32.0
    r = np.hypot(X - cx, Z - cz)
    Yw = Yt + 1                                          # 盤心表面 (凹 1 格)
    vz = np.array([0.0, -b.sp, b.cp])                    # 0 度時朝鏡頭的方向

    def spr(x, y, z, ok):                                # 0 度那一刻原圖在這一點畫的顏色 (限 ok 裡的顏色)
        sx_, sy_ = b.to_spr(x, y, z); xi, yi = int(math.floor(sx_)), int(math.floor(sy_))
        if 0 <= xi < 96 and 0 <= yi < 96 and b.mask[yi, xi]:
            c = hexat(b.a, xi, yi)
            if c in ok: return c
        return None

    # ---- 麵堆 ----
    mx, mz = 50.0, cz - 14
    def ell(x, y, z, rx, ry, rz):
        return np.sqrt(((X - x) / rx) ** 2 + ((Y - y) / ry) ** 2 + ((Z - z) / rz) ** 2) - 1
    def sell(x, y, z, rx, ry, rz, p):                    # 超橢球: p 大一點側面比較直 (原圖麵堆兩側幾乎是直的)
        rh = np.sqrt(((X - x) / rx) ** 2 + ((Z - z) / rz) ** 2)
        return (rh ** p + np.abs((Y - y) / ry) ** p) ** (1 / p) - 1
    qs = [sell(49.5, Yw, mz + 1.5, 28.5, 18, 22.5, 2.4),     # 主體: 寬扁的饅頭
          sell(51, Yw - 12, mz - 5, 11, 14, 10, 2.2),        # 後面中間堆高的那團 (原圖最高的那個包)
          sell(68, Yw - 8, mz + 3, 9, 11, 9, 2.2)]           # 右前一團 (叉子插進去的地方)
    k_ = 0.12                                                # 平滑地黏在一起, 接縫不會有一道折痕
    noodle = -k_ * np.log(sum(np.exp(-q / k_) for q in qs)) <= 0
    noodle &= Y <= Yw
    sm = np.zeros((96, 96), bool)                        # 原圖麵堆那塊 (含擋在前面的叉子)
    for yy in range(30, 76):
        for xx in range(20, 82):
            if hexat(b.a, xx, yy) in (NC, NB, NG, NY) or (yy <= 50 and xx >= 56 and b.mask[yy, xx]): sm[yy, xx] = True
    sm[62:, :29] = False; sm[62:, 71:] = False; sm[69:, :] = False
    for yy in range(60):                                # 每列左右之間填滿 (麵堆是實心的); 底下幾列只算麵條色, 盤子的白不算進麵堆
        xs = np.nonzero(sm[yy])[0]
        if len(xs): sm[yy, xs.min():xs.max() + 1] = True
    lo = sm.copy(); lo[:60] = False                      # 底下幾列補小洞 (閉運算), 麵堆底才不會破洞看到盤子
    lo = erode(dilate(lo, 2), 2); sm[60:] |= lo[60:]
    sm[62:, :29] = False; sm[62:, 71:] = False          # 盤上掛出來的左右兩圈麵條不算麵堆
    bg = ~b.mask
    edge = np.zeros_like(sm); edge[1:, :] |= bg[:-1, :]; edge[:-1, :] |= bg[1:, :]; edge[:, 1:] |= bg[:, :-1]; edge[:, :-1] |= bg[:, 1:]
    sm &= ~edge
    sx, sy = b.to_spr(X, Y, Z)
    xi, yi = np.clip(np.floor(sx).astype(int), 0, 95), np.clip(np.floor(sy).astype(int), 0, 95)
    noodle &= sm[yi, xi]

    # ---- 叉子 (插在麵裡) ----
    ze = None
    for zo in np.arange(45, -45, -0.5):
        px, py, pz = b.P(61.55, 49.0, zo)
        if noodle[int(px), int(py), int(pz)]: ze = zo; break
    E = np.array(b.P(61.55, 49.0, ze - 1.0))
    A_ = np.array(b.P(87.6, 10.0, ze + 9.0))
    d = E - A_; L = np.linalg.norm(d); d /= L
    w = vz - (vz @ d) * d; w /= np.linalg.norm(w)
    u = np.cross(d, w)
    qx, qy, qz = X - A_[0], Y - A_[1], Z - A_[2]
    t = qx * d[0] + qy * d[1] + qz * d[2]
    pu = qx * u[0] + qy * u[1] + qz * u[2]
    pw = qx * w[0] + qy * w[1] + qz * w[2]
    tn = t / L
    hw = np.where(tn < 0.12, 4.4, np.where(tn < 0.35, 4.4 - (tn - 0.12) / 0.23 * 1.2, 3.2))
    fork = (t >= 0) & (t <= L + 20) & (np.abs(pu) <= hw) & (np.abs(pw) <= 2.0)
    fork &= ~((tn < 0.02) & (np.abs(pu) > 2.5))
    fk = b.add('fork', np.zeros((96, 96), bool), fork, zc=float(A_[2]), hidden=SIDE)
    b.set_outline(fk, LINE)

    # ---- 麵條花紋: 沿著饅頭表面的緯度一圈圈繞上去 ----
    G.update(mx=mx, mz=mz, Yw=Yw)
    def noodle_col(x, y, z, n):
        if n @ vz > 0.3:
            c = spr(x, y, z, (NC, NB, NG, NY))
            if c: return c
        return strand_pat(x, y, z)
    nd = b.add('noodle', np.zeros((96, 96), bool), noodle, zc=mz, hidden=noodle_col)
    b.set_outline(nd, NC); b.set_light(nd, 'own')

    # ---- 盤上掛出來的麵條: 2 格粗, 躺在盤面上 ----
    def on_plate(x, y, lift):
        Ys = Yw - lift
        for _ in range(4):                                # 盤心/盤緣高度不同, 迭代幾次
            zoff = (y - b.y0 - (Ys - b.y0) * b.cp) / b.sp
            p = b.P(x, y, zoff)
            rr = math.hypot(p[0] - cx, p[2] - cz)
            Ys = (Yw if rr < RW - 0.5 else Yt) - lift
        return p
    noodle_px = np.zeros(X.shape, bool)                  # 0 度時落在原圖麵條色像素上的格子
    _c = np.zeros((96, 96), bool)
    for yy in range(96):
        for xx in range(96):
            if b.mask[yy, xx] and hexat(b.a, xx, yy) in (NC, NB, NG, NY): _c[yy, xx] = True
    noodle_px = _c[yi, xi] & (sx >= 0) & (sx < 96) & (sy >= 0) & (sy < 96)
    sids = []
    for path in STRANDS:
        pts = [on_plate(x, y, 1.0) for (x, y) in path]
        sid = b.wire(pts, NB)                             # 一格粗、6 連通的中心線
        v = b.occ == sid + 1                              # 旁邊一圈裡, 0 度時落在原圖麵條色那幾格的也算麵條 → 約 2 格寬、1 格高的扁麵條
        c3 = v.copy()
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            c3 |= np.roll(np.roll(v, dx, 0), dz, 2)
        c3 &= ~v & (b.occ == 0) & noodle_px
        b.occ[c3] = sid + 1
        b.parts[sid]['hidden'] = lambda x, y, z, n: (spr(x, y, z, (NC, NB, NG, NY)) if n @ vz > 0.05 else None) or (NC if n[1] > -0.3 else NB)
        b.set_outline(sid, NC); b.set_light(sid, 'own')
        sids.append(sid)

    # ---- 盤子: 一整塊 ----
    rad = R + 4.6 * np.clip((cz - Z) / R, 0, 1) ** 1.5
    plate = (Y >= Yt - 0.5) & (Y < Yt + H) & (r <= rad)
    plate &= ~((r < RW) & (Y < Yw - 0.5))
    def plate_col(x, y, z, n):
        rr = math.hypot(x - cx, z - cz)
        up = n[1] < -0.55
        if n @ vz > 0.05:
            sx_, sy_ = b.to_spr(x, y, z); xi_, yi_ = int(math.floor(sx_)), int(math.floor(sy_))
            if not (0 <= xi_ < 96 and 0 <= yi_ < 96 and sm[yi_, xi_]):
                c = spr(x, y, z, PLATE_COLS)
                if c and up and c not in (SIDE, LINE): return c
        if up:
            if rr > RW + 0.5: return RIM
            if rr > RW - 2.5: return WELL
            # 麵堆周圍一圈米色影子
            qm = math.hypot((x - mx) / 31.5, (z - mz) / 25.0)
            return WELL if qm < 1.0 else WHITE
        if n[1] > 0.55: return SIDE
        if rr < RW + 1.5: return WELL
        if y < Yt + 1.0: return LINE                     # 盤緣跟側面交界那一圈深線 (原圖整圈都有)
        return SIDE
    pl = b.add('plate', np.zeros((96, 96), bool), plate, zc=cz, hidden=plate_col)
    b.set_outline(pl, LINE); b.set_light(pl, 'own')
    b.clip_to_sprite(grow=1)
    b.carve(lambda X, Y, Z: X >= 90)                     # 叉柄尾端只到原圖外框以內 (左右範圍 7..89, 轉軸落在半格上, 第 0 格才對得齊)

