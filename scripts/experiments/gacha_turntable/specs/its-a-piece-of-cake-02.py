"""插蠟燭的草莓蛋糕 (It's a piece of cake) — 立體轉盤規格。整個圓蛋糕 (不缺一塊), 頂上一圈草莓、一圈蠟燭。

實體 (相機往下 13°, 跟原圖頂面橢圓的扁度對得上; 放在桌上, 盤子底貼地):
- 盤子: 一片薄的微橢圓盤 (1 格厚, 左右半徑 44、前後 41.5, 比蛋糕大一圈; 原圖盤子畫得比較寬), 外圈一格灰藍邊 (#b9c1cc), 平平躺在最下面。
- 蛋糕本體: 直徑 80 的鮮奶油圓蛋糕 (原圖第 8..87 欄), 從頂面一路直直坐到盤子上 (中間沒有墊子)。
  頂面: 白色鮮奶油 (#ffffff), 邊緣一圈米黃線 (#c8b898)。
  側面: 奶油色 (#f4ecd8) 上一條粉紅草莓夾層線 (#ffa3a3)、一條米色海綿夾層線 (#e4d8c0), 貼盤子那一圈一格米黃線 (蛋糕底邊)。
  夾層線在背面那半圈是「固定高度」的一整圈 (高度 = 原圖最左右兩欄那條線的高度), 每一格都照算出來的高度上色, 沒有逐欄抖動。
  正面那半圈 0 度看得到的格子一定是原圖, 原圖把夾層線畫成水平直線, 投到圓柱上會從正中央往兩側稍微往下;
  兩側 (90°) 剛好接上背面那一圈的高度, 所以一圈是連續的。
  原圖把盤子畫得比頂面扁很多 (立體上不成立), 原圖正面靠下那幾列的淡藍會投在蛋糕正面最下面一小塊 (只在正面那半圈,
  往兩側收到 0), 其他地方的蛋糕側面都是奶油色一路到盤子。
- 草莓: 七顆真的小圓草莓 (半徑 3.9), 照原圖的位置繞頂面一圈 (前面兩顆、左右兩顆、後面三顆), 蒂頭朝上 (綠色一點)。
- 蠟燭: 四根 2×2 格的細圓柱, 平均分布在一個圓上 (每根差 90°, 半徑 24.4, 圓心往後挪一點, 讓前面那根躲在前排草莓後面)。
  0 度從左到右還是 粉、藍、綠、粉: 藍的在前 (前左草莓後面)、綠的在後、兩根粉的在左後、右前。
  所以 90°/270° 看四根是散開的。蠟燭插到頂面; 原圖蠟燭底下留了空白 (畫成浮在後緣上), 第 0 格每根蠟燭底下多幾格燭身。
  火焰用朝鏡頭的小圖 (billboard), 錨在燭芯上, 跟著蠟燭轉。

做法:
- 全部用立體零件 (b.add 自己算的圓柱 / 球 / cyl3d), 每個零件用 hidden 函式照立體位置上色。
- 90/270 補畫: 把 hidden 函式的設計色畫到側面 (0 度時斜到看不到的邊緣也照設計色)。
- 亮暗: 蛋糕、盤子用真圓柱的法向量, 側面的法向量往上偏一點 (側面受光差變小, 轉過去是平順的一兩階, 不會出現一刀切的灰塊);
  受光基準一律用「這一面鏡像到前面時 0 度的受光」(smooth_round_light), 第 0 格不變。
- 盤子最後用 clip_to_sprite(grow=1) 只修盤子。
"""
import math
import numpy as np
from parts import *
from paintkit import *

PHI = 13
KW = dict(phi=PHI, smooth=8, keep=0.2)

TOP, CREAM, PINK, SPONGE, LINE = '#ffffff', '#f4ecd8', '#ffa3a3', '#e4d8c0', '#c8b898'
PLATE, PLATE_D = '#e3e8ee', '#b9c1cc'
RED, RED_D, LEAF = '#c8283c', '#7a1424', '#5fc24a'
CX = 48.0                 # 蛋糕中線 (原圖座標, 第 8..87 欄的中間)
R = 40.0                  # 蛋糕半徑 (原圖第 8..87 欄)
TOPROW = 55.0             # 頂面中心在原圖哪一列 (橢圓 46..64)
RP = 41.5                 # 盤子前後半徑: 比蛋糕大一圈
RPX = 44.0                # 盤子左右半徑: 原圖盤子畫得比較寬, 做成稍微橢圓的盤子 (左右 88、前後 83)
PLATE_FRONT = 90.2        # 盤子最前緣 (原圖第 89 列的下緣)
PT = 1.0                  # 盤子厚度
PINK_ROW, SPONGE_ROW = 66, 70   # 原圖夾層線那一列 (最左右兩欄 = 側面 90° 那條線的高度)
SIDE_SOFT = 0.25          # 側面法向量的水平分量權重 (越小受光差越小)

# 草莓: (原圖中心欄, 原圖中心列) —— 坐在頂面上, 前後位置由那一列反推
BERRIES = [(40.0, 56.0), (58.0, 56.0), (18.0, 52.0), (78.0, 52.0), (32.0, 49.0), (64.0, 49.0), (48.0, 48.0)]
BR = 3.9
# 蠟燭: (原圖欄, 燭身最上面那列, 顏色, 火焰框, 在圓上的角度 (0 = 正前方, 往右為正))
RC = 24.4                 # 蠟燭那一圈的半徑 (0 度左右位置 ±23 / ±8 → 平均分布只能是這個半徑)
CZ = -10.0                # 蠟燭圈圓心往後挪幾格
CANDLES = [(25.0, 30, '#d87ab8', (22, 21, 27, 28), -109.2), (41.0, 28, '#5a8ad8', (38, 19, 43, 26), -19.2),
           (57.0, 28, '#5fc24a', (54, 19, 59, 26), 160.8), (71.0, 30, '#d87ab8', (68, 21, 73, 28), 70.8)]


def geo(b):
    sp, cp = b.sp, b.cp
    Ytop = b.Y(TOPROW)                                   # 頂面 (中線深度) 的立體高度
    Yplate = b.Y(PLATE_FRONT - RP * sp) - PT / cp        # 盤子上面 = 蛋糕底面
    return Ytop, Yplate


def build(b):
    Zc = b.Zc
    Ytop, Yplate = geo(b)
    # 蛋糕左右最邊那一欄是描邊 (米黃線), 0 度時會貼到側面斜到看不到的那一條上, 轉過去變成一條直線 —— 換成裡面的奶油色, 描邊交給算圖畫
    for y in range(50, 80):
        for x, nx in ((8, 9), (87, 86)):
            if b.col.get((x, y)) == LINE and (nx, y) in b.col: b.col[(x, y)] = b.col[(nx, y)]
    X0 = b.P(CX, 60, 0)[0]
    rr = np.sqrt((b.X - X0) ** 2 + (b.Z - Zc) ** 2)
    b.g = dict(X0=X0, Ytop=Ytop, Yplate=Yplate)

    FRONT_OK = (CREAM, PINK, SPONGE, LINE, PLATE, PLATE_D)

    def wall_color(X, Y, Z):
        """蛋糕側面的設計色。前半圈: 照 0 度投影讀原圖 (跟 0 度看得到的鄰格一致, 不會冒出別色的短豎線);
        後半圈: 用兩側 (90°) 的高度, 固定高度一整圈, 沒有逐欄抖動"""
        if Z >= Zc:
            xi = int(min(max(math.floor(X), 11), 84))
            c = b.col.get((xi, int(math.floor(b.ys_of(Y, Z)))))
            if c in FRONT_OK: return c
        if Y >= Yplate - 1.0: return LINE                                  # 貼盤子那一圈底邊
        row = math.floor(b.ys_of(Y, Zc))
        if row == PINK_ROW: return PINK
        if row == SPONGE_ROW: return SPONGE
        return CREAM

    def cake_hid(X, Y, Z, n):
        if Y < Ytop + 1.6:                                # 頂面: 裡面白色, 最外一圈米黃線 (照半徑分, 邊緣不會一格白一格黃)
            return TOP if math.hypot(X - X0, Z - Zc) < R - 1.6 else LINE
        return wall_color(X, Y, Z)
    b.hid = {}
    vox = (rr <= R) & (b.Yv >= Ytop) & (b.Yv < Yplate)
    b.cake = b.add('cake', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden=cake_hid)
    b.set_outline(b.cake, LINE)
    b.hid[b.cake] = cake_hid

    pe = np.sqrt(((b.X - X0) / RPX) ** 2 + ((b.Z - Zc) / RP) ** 2)          # 盤子的橢圓「半徑比」(1 = 邊)
    def plate_hid(X, Y, Z, n):
        if math.hypot((X - X0) / RPX, (Z - Zc) / RP) > 1 - 1.6 / RP: return PLATE_D
        return PLATE
    vox = (pe <= 1) & (b.Yv >= Yplate) & (b.Yv < Yplate + PT)
    b.plate = b.add('plate', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden=plate_hid)
    b.set_outline(b.plate, PLATE_D)
    b.hid[b.plate] = plate_hid

    # 草莓
    b.berries = []; b.berry_z = []
    for (bx, by) in BERRIES:
        # 草莓坐在頂面上: 中心高度 = 頂面 - 半徑, 由原圖那一列反推前後
        Yc = Ytop - BR + 0.6
        zoff = (by - b.y0 - (Yc - b.y0) * b.cp) / b.sp
        cx, cy, cz = b.P(bx, by, zoff)
        b.berry_z.append((bx, round(zoff, 1)))
        def berry_hid(X, Y, Z, n, cx=cx, cy=cy, cz=cz):
            if Y < cy - BR + 1.2 and abs(X - cx) < 1.3 and abs(Z - cz) < 1.3: return LEAF
            return RED
        vox = ((b.X - cx) / BR) ** 2 + ((b.Yv - cy) / BR) ** 2 + ((b.Z - cz) / BR) ** 2 <= 1
        pid = b.add('berry', np.zeros(b.mask.shape, bool), vox, zc=cz, hidden=berry_hid)
        b.set_outline(pid, RED_D)
        b.berries.append(pid)

    # 蠟燭 + 火焰: 平均分布在一圈上 (圓心往後挪 CZ), 原圖的欄決定左右, 角度決定前後
    b.candles = []
    for (x, y0c, col, fl, ang) in CANDLES:
        dz = CZ + RC * math.cos(math.radians(ang))
        top = b.P(x, y0c + 0.5, dz); Yb = Ytop + 1.0
        pid = b.cyl3d((top[0], top[1], top[2]), (top[0], Yb, top[2]), 1.0, color=col)
        b.set_outline(pid, col)
        b.candles.append(pid)
        b.billboard(fl, anchor=(x, fl[3] + 1), zoff=dz)
    b.skip((0, 0, 95, 95))
    b.plate_dropped = b.clip_to_sprite(grow=1, keep=tuple(i for i in range(len(b.parts)) if i != b.plate))
    # 蠟燭插到頂面: 原圖蠟燭下面那幾格畫的是頂面白奶油 / 邊線, 0 度時那幾格最前面是燭身 ——
    # 不讓那幾格把原圖的白色貼到燭身上 (不然轉過去燭身會有白斑), 燭身用自己的顏色 (第 0 格每根多幾格燭身)
    b.candle_px = set()
    for pid in b.candles:
        for X, Y, Z in zip(*np.nonzero(b.occ == pid + 1)):
            sx, sy = b.to_spr(X + .5, Y + .5, Z + .5)
            px = (int(math.floor(sx)), int(math.floor(sy)))
            if px[1] > 43 and b.col.get(px) in (TOP, LINE): b.candle_px.add(px)
    for px in b.candle_px: b.col.pop(px, None)
    smooth_round_light(b)


def smooth_round_light(b):
    """蛋糕、盤子是旋轉體: 亮暗改用算出來的真圓柱法向量 (頂面朝上、側面水平朝外再往上偏一點)。
    體素表面一階一階的, 平均出來的法向量在側面忽亮忽暗, 轉到側面時會變成一條條直紋; 側面往上偏讓轉過去的受光差小、亮暗平順。
    0 度那一刻的受光基準也用同一個法向量重算, 所以第 0 格的顏色不變。"""
    import types
    orig = type(b).paint
    def paint(self, *a, **kw):
        m = orig(self, *a, **kw)
        if m is None: return m
        g = self.g; X0, Zc = g['X0'], self.Zc
        dx, dz = self.X - X0, self.Z - Zc; rr = np.maximum(np.hypot(dx, dz), 1e-6)
        side = np.stack([dx / rr, np.zeros_like(rr), dz / rr], -1)
        up = np.zeros_like(side); up[..., 1] = -1
        soft = side * SIDE_SOFT + up
        Nn = m.N.copy()
        def setn(sel, n):
            nn = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
            Nn[sel] = nn[sel]
        cake = self.occ == self.cake + 1; plate = self.occ == self.plate + 1
        setn(cake, soft)
        top = cake & (self.Yv < g['Ytop'] + 1.2)
        setn(top & (rr < R - 1.2), up); setn(top & (rr >= R - 1.2), soft + up)
        setn(plate, soft)
        pe = np.hypot(dx / RPX, dz / RP)
        setn(plate & (pe < 1 - 1 / RP), up)
        sel = cake | plate
        # 受光基準: 一律當成「0 度時這一面 (背面的鏡像到前面) 的受光」
        Nf = Nn.copy(); Nf[..., 2] = np.abs(Nf[..., 2])
        L0 = m.L0.copy(); base = lightness(self.cam_normals(Nf, 0))
        L0[sel] = base[sel]
        m.N = Nn; m.L0 = L0.astype(np.float32)
        return m
    b.paint = types.MethodType(paint, b)


def sides(tmpl, ctx):
    """90 / 270: 蛋糕、盤子看得到的格子都照 hidden 函式的設計色 (0 度看得到的正面還是原圖)"""
    a = A(tmpl); b = ctx['b']; h = hits(ctx)
    for pid, fn in b.hid.items():
        vs, us = np.nonzero(h['part'] == pid)
        for v, u in zip(vs, us):
            c = fn(h['X'][v, u], h['Y'][v, u], h['Z'][v, u], h['N'][v, u])
            if c: a[v, u] = H(c)
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: sides, 270: sides}
