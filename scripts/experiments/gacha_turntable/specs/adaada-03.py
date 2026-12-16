"""紅色高跟鞋 (婀娜婀娜) — 立體轉盤規格。重做: 一隻真的、有寬度、裡面是空的紅色包鞋 (pump)。

實體:
- 一隻女用尖頭包鞋, 長約 80 格 (鞋尖在左 x≈4, 鞋跟在右 x≈84), 最寬處 (腳掌) 約 19 格, 鞋跟杯約 13 格寬。
  鞋尖 → 腳掌是封閉的鞋頭 (上面圓拱), 鞋口從鞋喉 (x≈46, U 字形, 中間最前面) 一直開到後跟, 裡面是空的。
- 鞋底: 腳掌那段平貼地面, 往後沿著足弓斜斜往上到後跟座 (原圖那條斜的深紅帶), 鞋尖微微翹起。
- 黑色細跟: 從後跟座正下方往下收細到地面 (原圖第 66–90 列), 截面是圓的, 底部一小塊黑色鞋跟皮。
- 腳踝細帶: 從後跟杯頂端立起來的一圈紅色細帶 (原圖的圓圈, 中心約 (73.5, 42), 半徑約 9.5)。真的是繞在腳踝上的一圈:
  圈的平面斜的, 外側 (0° 那面、左邊扣環那側) 往前約 6 格, 右側往後 6 格, 上緣往後 3 格、下緣往前 3 格,
  接鞋跟杯那一點在鞋子中線上; 帶子本身前後約 2.5 格厚, 金色扣環 (4×4) 厚一點。90°/270° 看是一個窄橢圓, 不是一根棍子;
  圈是平的, 所以約 50–60° 和 230–240° 那幾格剛好側著看, 是一條約 3 格寬的斜帶 (真的細帶側看就是這樣)。
  細帶下端用一小段帶子往後接到後跟杯背面的頂緣, 不會懸在鞋口上。
- 原圖的鞋尖底比鞋跟底高 2 列: 真的地面是平的, 所以整隻鞋繞直立軸轉了約 17° (鞋尖往後收),
  鞋尖、鞋跟底才會同時貼地, 而且正面還是原圖的側面樣子。

每一面:
- 外側 (正面 0°): 原圖。
- 另一側 (180°): 紅色鞋面, 鞋底一圈深紅邊, 足弓那段鞋口下緣一條粉紅亮帶, 鞋頭頂一道亮紅反光、下半一道暗紅反光 (跟原圖同樣的畫法)。
- 鞋尖 (90°): 圓尖鞋頭, 往上看得到鞋口裡面的暗紅內裡、後跟杯和立起來的細帶。
- 後跟 (270°): 後跟杯背面中間一條深紅接縫, 下面接黑色細跟, 上面立著細帶。後跟杯的鞋口中間 (細帶接的地方) 最高、往兩側彎下來, 不會有兩個尖角。
- 鞋口在 0° 時每一點的頂都投影到原圖的頂列 (足弓那段鞋口因此遠側 (180° 那面) 高一點, 約 12°), 第 0 格看不進鞋裡。
- 鞋子裡面: 內裡、鞋墊都是暗紅 (#9c3a3a), 從上面斜看進去看得到。
- 鞋底朝下的面: 深紅。

做法: 每一欄 (x) 從原圖讀鞋身的頂列、底列, 算出那一欄的鞋底高度、鞋口高度、半寬、中線 Z, 用 numpy 長出殼; 鞋口挖空。
細跟用每一列讀原圖寬度的圓截面; 細帶、扣環照原圖的形狀往後長 3、4 格。最後 clip_to_sprite 修邊。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, smooth=4)

RED, DRK, PNK, BLK, LIN, GRY, BRT, HLG, GLD, GLL, WHT = (
    '#c8283c', '#7a1424', '#ffa3a3', '#15161b', '#9c3a3a', '#2a2c33', '#ff5a5f', '#5b6372', '#a87a2c', '#e2b75a', '#ffffff')

SLOPE = 0.30          # 鞋子繞直立軸轉的角度 (每往左一欄, 中線往後幾格)
XP = 73.5             # 鞋跟那一欄: 中線剛好在轉軸平面
XO = 46.0             # 鞋喉 (鞋口最前面)
G = {}


def hw_of(x):
    """每一欄的半寬"""
    x = np.asarray(x, float)
    w = np.interp(x, [12, 22, 38, 48, 58, 68, 79], [8.3, 9.4, 9.4, 7.8, 6.3, 6.5, 6.6])
    tip = np.where(x < 12, np.sqrt(np.clip(1 - ((12 - x) / 8.9) ** 2, 0, 1)), 1.0)
    back = np.where(x > 79, np.sqrt(np.clip(1 - ((x - 79) / 6.0) ** 2, 0, 1)), 1.0)
    return w * tip * back


def zc_of(b, x):
    return b.Zc + SLOPE * (np.asarray(x, float) - XP)


def ywor(b, y, Z):
    """原圖第 y 列、深度 Z → 立體高度"""
    return b.y0 + (y - b.y0 - (Z - b.Zc) * b.sp) / b.cp


def geom(b, X, Y, Z):
    """回傳 (在殼裡, 在鞋口挖空裡, dz, h(離鞋底), d(離鞋口), w(這一高度的半寬), hw)"""
    xi = np.clip(np.floor(X).astype(int), 0, 95)
    has = G['has'][xi]
    Yb, hw, t = G['Yb'][xi], G['hw'][xi], G['t'][xi]
    zc = zc_of(b, X)
    dz = Z - zc
    opn = np.clip((X - 40) / 12, 0, 1)
    hc = np.clip((X - 70) / 5, 0, 1)                                           # 後跟杯
    Yt = ywor(b, t, zc + dz * opn * (1 - hc) - (1 - opn) * 0.4 * hw)            # 鞋口: 每一點的頂都剛好投影到原圖的頂列 (0 度看不進鞋裡)
    Yt = Yt + hc * 2.5 * (dz / np.maximum(hw, 1)) ** 2                          # 後跟杯的鞋口: 中間 (細帶接的地方) 最高, 兩邊往下彎
    h = Yb - Y; d = Y - Yt; Hc = np.maximum(Yb - Yt, 1)
    w = hw * (1 - 0.10 * opn * np.clip(1 - h / Hc, 0, 1))
    R = np.minimum(6.0, Hc * 0.7)
    dome = np.sqrt(np.clip(1 - ((R - d) / R) ** 2, 0, 1))
    rnd = np.clip(1 - opn + np.clip((X - 81.5) / 2, 0, 1), 0, 1)                  # 鞋頭、後跟杯背面的頂是圓的
    w = w * np.where(d < R, rnd * dome + (1 - rnd), 1.0)
    w = w - np.where(h < 0.6, 0.3, 0)
    shell = has & (Y >= Yt) & (Y <= Yb) & (np.abs(dz) <= w)
    xo = XO + 7 * (dz / np.maximum(hw, 1)) ** 2
    hole = (np.abs(dz) < w - 1.7) & (h > 2.2) & (X >= xo) & (X <= 80.5 - 3.5 * (dz / np.maximum(hw, 1)) ** 2) & (d < 7)
    return shell, hole, dz, h, d, w, hw


def build(b):
    a = b.a; m = b.mask
    hexs = np.full((96, 96), '', dtype=object)
    for y, x in zip(*np.nonzero(m)): hexs[y, x] = '#%02x%02x%02x' % tuple(a[y, x, :3])
    buckle = np.isin(hexs, [GLD, GLL])
    heelpx = np.zeros((96, 96), bool); heelpx[66:, :] = np.isin(hexs[66:, :], [BLK, GRY, HLG])
    ring = np.zeros((96, 96), bool); ring[:51, :] = m[:51, :]; ring &= ~buckle; ring[50, 78] = False
    body = m & ~buckle & ~heelpx & ~ring

    # 每一欄的鞋身頂列、底列
    t = np.zeros(96); u = np.zeros(96); has = np.zeros(96, bool)
    for x in range(96):
        ys = np.nonzero(body[:, x])[0]
        if len(ys): t[x], u[x], has[x] = ys.min(), ys.max(), True
    xs = np.arange(96) + .5
    hw = hw_of(xs); zc = zc_of(b, xs)
    Yfloor = ywor(b, 91, b.Zc)
    Yb = ywor(b, u + 1, zc + hw)
    Yb = np.where(Yb > Yfloor - 2.5, Yfloor, Yb)                               # 腳掌那段: 平貼地面 (外緣最下面一格交給修邊)
    G.update(has=has, Yb=Yb, t=t, hw=hw)

    shell, hole, *_ = geom(b, b.X, b.Yv, b.Z)
    vox = shell & ~hole

    def shoe_col(X, Y, Z, n):
        sh, ho, dz, h, d, w, hwx = geom(b, np.array([X]), np.array([Y]), np.array([Z]))
        dz, h, d, w = float(dz[0]), float(h[0]), float(d[0]), float(w[0])
        if n[1] > 0.55: return DRK                                              # 鞋底
        xo = XO + 7 * (dz / max(float(hwx[0]), 1)) ** 2
        if abs(dz) < w - 0.9 and h > 1.5 and X >= xo - 0.5 and X <= 81.3 - 3.5 * (dz / max(float(hwx[0]), 1)) ** 2 and d < 7.8: return LIN   # 內裡、鞋墊
        if X > 81.5 and n[0] > 0.45 and abs(dz) < 0.6 and h > 2: return DRK       # 後跟中縫
        if h < 2.0: return DRK                                                  # 鞋底邊
        if 50 <= X <= 74 and d < 2.2: return PNK                                # 足弓鞋口下緣的亮帶
        if dz < 0 and 8 <= X <= 34:
            if 1.0 <= d < 2.0: return BRT                                       # 鞋頭頂的亮紅反光
            if 2.6 <= h < 3.6 and 14 <= X: return LIN                           # 下半的暗紅反光
        return RED
    shoe = b.add('vox', np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=shoe_col)
    b.set_outline(shoe, DRK)

    # 黑色細跟: 每一列讀原圖寬度, 圓截面
    rows = [y for y in range(66, 91) if heelpx[y].any()]
    cx = np.array([np.nonzero(heelpx[y])[0].mean() + .5 for y in rows])
    hwh = np.array([(np.ptp(np.nonzero(heelpx[y])[0]) + 1) / 2 for y in rows])
    rows_e = [62.0] + [y + .5 for y in rows]
    cx = np.concatenate([[cx[0]], cx]); hwh = np.concatenate([[hwh[0]], hwh])
    r = b.y0 + (b.Yv - b.y0) * b.cp                                            # 轉軸平面上對到的列
    ccx = np.interp(r, rows_e, cx); chw = np.interp(r, rows_e, hwh)
    zh = zc_of(b, XP)
    heel = (r >= 62) & (r <= 91) & (((b.X - ccx) / chw) ** 2 + ((b.Z - zh) / (chw * 0.9)) ** 2 <= 1)
    heel &= b.occ == 0
    hp = b.add('vox', heelpx, heel, zc=zh, hidden='mirror')
    b.set_outline(hp, BLK)

    # 腳踝細帶 + 扣環: 一圈真的立體細帶, 繞著腳踝的位置 (斜的平面, 不是立在側面的一片)
    # 0 度時每一格仍投影到原圖的圓圈; 深度照圓上的角度 θ 決定: 扣環那側 (左) 往前、右側往後, 上緣往後、下緣往前,
    # 下緣接鞋跟杯那一點剛好在鞋子中線上。90/270 度看是一個窄橢圓。
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    RCX, RCY, DY = 73.5, 42.0, 7.0
    th = np.arctan2(sy - RCY, sx - RCX)
    cth = np.cos(th)
    zr = zc_of(b, 78.5) - DY * cth + 0.5 * DY * np.sin(th)
    zr = np.where(sy > 49.5, zc_of(b, 78.5) + 0.4 * (sy - 49.5), zr)           # 接到鞋跟杯的那一小段: 往下接回中線附近
    def ext(mask2, half):
        v = np.zeros(b.X.shape, bool); v[ok] = mask2[yi[ok], xi[ok]]
        return v & (np.abs(b.Z - zr) <= half)
    b.add('vox', buckle, ext(buckle, 1.8), zc=zc_of(b, 72.5), hidden='mirror')
    rp = b.add('vox', ring, ext(ring, 1.5) & (b.occ == 0), zc=zc_of(b, 72.5), hidden='mirror')
    b.set_outline(rp, DRK)
    # 細帶下端不是懸在鞋口上: 往後接到後跟杯背面的頂緣 (跟杯裡面看不到, 0 度在鞋身輪廓裡)
    za, zb = zc_of(b, 78.5) - b.Zc, zc_of(b, 82.5) - b.Zc
    lk = b.wire([b.P(78.5, 51.0, za), b.P(80.5, 52.0, (za + zb) / 2), b.P(82.5, 53.5, zb)], RED, r=0.7)
    b.set_outline(lk, DRK)
    b.clip_to_sprite(grow=1)
