"""黑色洋裝與頸圈 (ドレスコード) — 立體轉盤規格。

實體: 掛在木衣架上的黑色長袖洋裝, 正面 V 領、翻領、黑色頸圈和銀色圓環。
形狀: 衣架單獨用 inflate(k=0.25) 做薄的木衣架; 洋裝用 dress(): 袖子照 inflate 的圓截面,
  上身和裙子的前後厚度照列給 (prof): 肩頂 10 → 胸背 18 → 腰 15 → 裙襬 34 格, 橫向是圓角截面。
  側面 (90/270) 看是有肩膀、胸背厚度、下襬往外張的 A 字 (以前用 inflate 是兩頭尖的橢圓, 像防塵套)。
  每格用自己的投影 (to_spr) 判斷在不在原圖輪廓裡, 第 0 格輪廓跟原圖一樣。
側面 (90/270 補畫): 平的黑布 + 腰線接縫, 正面的灰色褶線不投影到側面 (以前斜角會出現灰色斜斑塊)。
背面顏色同時用 hidden 函式 (所有朝後的格子) 和 180 度補畫, 兩者共用 colfn。
背面 (180 度補畫): 不再是正面的鏡像。
  - 上身塗平, 去掉 V 領、翻領線和銀色圓環 (背面是高領口的布)。
  - V 領挖穿的洞在背面補一片高領口的布 (backneck), 朝前那面是暗的裡側; 頸圈從後面看是一條 2 格黑帶, 沒有圓環。
  - 中央一條銀色拉鍊從領口拉到腰線下, 頂端有拉鍊頭。
  - 腰線、袖子、裙襬的褶線照原圖 (左右對稱的布褶可以鏡像)。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(smooth=7)                 # 法向量多抹平幾次: 布面階梯在 135°、315° 不會出現亮暗斑塊

CA, CB, CD, CF, CG = '#2a2c33', '#15161b', '#3a3f4b', '#5b6372', '#e3e8ee'


def colfn(b, sx, sy):
    """背面設計: 原圖座標 (sx, sy) 在背面該是什麼顏色; 衣架回傳 None (照預設)"""
    cx = 47
    col = b.col.get((sx, sy))
    if sy <= 23: return col                       # 衣架: 前後一樣
    if 24 <= sy <= 47 and 28 <= sx <= 67:      # 上身 (兩袖之間, 腰線以上): 平的背片
        c = CA
    else:
        c = col if col in (CA, CB, CD, CF) else CA
        if c == CF and sy < 48: c = CA            # 正面上身的反光褶不要
    if 26 <= sy <= 27 and 39 <= sx <= 56: c = CB  # 頸圈後段 (2 格寬的黑帶, 背面沒有圓環)
    if sx == cx and 28 <= sy <= 58: c = CF        # 拉鍊 (頸圈正下方開始)
    if sx == cx + 1 and sy in (29, 30): c = CF    # 拉鍊頭
    return c


def prof(y):
    """洋裝前後的半厚度 (照原圖的列): 肩頂 5 → 胸 9 → 腰 7.5 → 裙襬 17 (A 字往外張)"""
    return np.interp(y, [23, 27, 31, 42, 48, 60, 91], [5.0, 8.0, 9.0, 9.0, 7.5, 10.5, 17.0])


def dress(b, hid):
    """洋裝本體: 袖子照 inflate 的圓截面; 上身和裙子用照列給的厚度 (prof) 乘橫向的圓角截面,
    側面看是有肩膀、胸背厚度、下襬往外張的 A 字, 不是兩頭尖的橢圓"""
    from flat import local_max
    m = b.take((0, 0, 95, 95))
    d = dist_inside(m)
    R = np.zeros_like(d)
    for r in range(1, int(np.ceil(d.max())) + 1):
        Mr = np.where((d > r - 1) & (d <= r), d, 0)
        if Mr.any(): R = np.maximum(R, local_max(Mr, r))
    R = np.where(m, np.maximum(R, d), 0)
    hs = np.clip(0.6 * np.sqrt(np.maximum(0, d * (2 * R - d))), 0, 30)       # 袖子 (原本的鼓法)
    yy, xx = np.mgrid[0:96, 0:96].astype(float)
    # 身體橫向半寬: 腰線以上是上身 (約 x 30..66), 裙子照每列的寬度
    W = np.full(96, 18.5)
    for y in range(48, 96):
        xs = np.nonzero(m[y, 26:71])[0]
        if len(xs): W[y] = max(18.5, (xs[-1] - xs[0]) / 2 + 1.5)
    for y in range(62, 96):
        xs = np.nonzero(m[y])[0]
        if len(xs) and (xs[-1] - xs[0]) > 40: W[y] = (xs[-1] - xs[0]) / 2 + 1.0
    u = np.clip(np.abs(xx + 0.5 - 48) / W[:, None], 0, 1)
    hb = prof(yy + 0.5) * (1 - u ** 2.2) ** (1 / 2.2)                  # 圓角方截面, 側面看得到整片厚度
    hb = np.where(yy >= 24, hb, 0)
    body = (u < 1) & (yy >= 24)
    h = np.where(body, np.where(u > 0.8, np.maximum(hs, hb), hb), hs)   # 上身/裙子只用 prof, 不跟袖子的鼓法混 (混了胸口會凹凸, 斜角出現灰斑)
    h = np.where(m, np.maximum(h, 0.6), 0)
    xsp, ysp = b.to_spr(b.X, b.Yv, b.Z)                                    # 每格自己的投影 (相機往下看, 前後不同列), 第 0 格輪廓跟原圖一樣
    xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    H = np.zeros(b.X.shape); H[ok] = h[yi[ok], xi[ok]]
    vox = (H > 0) & (np.abs(b.Z - b.Zc) <= H)
    return b.add('inflate', m, vox, zc=b.Zc, hidden=hid, backs=[])


def build(b):
    def hid(X, Y, Z, n):
        sx, sy = b.to_spr(X, Y, Z)
        return colfn(b, int(math.floor(sx)), int(math.floor(sy)))
    # 衣架薄一點 (木衣架約 6-8 格厚), 洋裝鼓得厚 (肩到裙襬約 26 格)
    b.inflate(region=(0, 0, 95, 23), colors={'#a86a3a', '#4a2c1a', '#5b6372'}, k=0.25, hidden=hid)
    dress(b, hid)
    # 背後的高領口: 把正面 V 領挖穿的洞在背面補成一片布 (從後面看不會再看到衣架)
    cx = 48.0
    top = 22.0 + 0.6 * np.clip(1 - ((b.X - cx) / 8.0) ** 2, 0, 1)   # 淺淺的弧形領口
    zb = b.Zc - prof(b.Yv)                                            # 背面布料所在的深度
    panel = (b.X >= 41) & (b.X <= 56) & (b.Z >= zb - 0.5) & (b.Z <= zb + 1.5) & (b.Yv >= top) & (b.Yv <= 35.5)
    # 朝前那面是洋裝裡側 (從 V 領看進去是暗的), 朝後那面照背面設計
    b.add('backneck', np.zeros((96, 96), bool), panel, zc=b.Zc - 8.0,
          hidden=lambda X, Y, Z, n: CB if n[2] > 0 else hid(X, Y, Z, n))
    b.small_bits(30, anchor=(48, 48))
    b.clip_to_sprite(grow=0)          # 裙襬前緣因為相機往下看會多出來一點, 修回原圖輪廓
    smooth_back(b)


def smooth_back(b, dL=0.08):
    """洋裝背面 (180 度補畫的那片) 的亮暗: 立體格子的階梯讓法向量很亂, 135 度背面、315 度正面轉向光時亮一階的格子東一塊西一塊 (灰色斑塊)。
    只在這個物件裡: 背面和正面的表面格改用更平滑的法向量, 亮暗基準照各自的角度 (180 / 0) 重算再稍微壓暗一點, 斜角整片維持原色, 補畫的角度不變。
    正面格子在 0 度時 L-L0 = -dL, 四捨五入還是 0, 第 0 格不變。"""
    orig = b.paint
    def paint(*a, **k):
        m = orig(*a, **k)
        if m is None or not k.get('views'): return m
        occ = m.V > 0
        Ns = normals(occ, passes=4)
        emp = np.zeros_like(occ)
        for ax in range(3):
            for sh in (1, -1): emp |= ~np.roll(occ, sh, ax)
        Yv = np.arange(occ.shape[1])[None, :, None] + 0.5
        base = occ & emp & (Yv >= 26)
        N = m.N.copy(); L0 = m.L0.copy()
        for deg, (i, sgn) in {180: (2, -1), 0: (2, 1)}.items():   # 背面 (180 補畫) 和正面 (原圖); 側面維持原本
            sel = base & (sgn * m.N[..., i] > 0.5) & (sgn * Ns[..., i] > 0.5)
            N[sel] = Ns[sel]
            L0[sel] = lightness(b.cam_normals(N, deg))[sel] + dL
        m.N = N; m.L0 = L0
        return m
    b.paint = paint


def back(tmpl, ctx):
    a = A(tmpl)
    b = ctx['b']; h = hits(ctx)
    ok = (h['part'] >= 0) & (h['N'][..., 2] < 0)
    for v, u in zip(*np.nonzero(ok)):
        sx, sy = b.to_spr(h['X'][v, u], h['Y'][v, u], h['Z'][v, u])
        c = colfn(b, int(np.floor(sx)), int(np.floor(sy)))
        if c: a[v, u] = H(c)
    snap(a, ctx)
    return IMG(a)


def side(tmpl, ctx):
    """左右側面: 平的黑布, 只留腰線那一圈接縫 (正面的灰色褶線不要投影到側面變成斜斑塊)"""
    a = A(tmpl)
    b = ctx['b']; h = hits(ctx)
    ok = (h['part'] >= 0) & (np.abs(h['N'][..., 0]) > 0.5)
    for v, u in zip(*np.nonzero(ok)):
        sx, sy = b.to_spr(h['X'][v, u], h['Y'][v, u], h['Z'][v, u])
        if sy < 24: continue                      # 衣架照原本
        a[v, u] = H(CB if int(np.floor(sy)) == 48 else CA)
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: side, 180: back, 270: side}
