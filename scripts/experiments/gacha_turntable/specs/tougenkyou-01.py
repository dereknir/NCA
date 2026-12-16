"""塑膠傘 (桃源郷) — 立體轉盤規格。

實體: 一把撐開的半透明塑膠傘, 直立放著, 傘面是圓頂 (lathe), 中間一根直的傘柄, 底下 J 形勾。
- 傘面: 傘骨是貼在圓頂上的經線 (一格寬, 從傘尖彎到傘緣)。正面那幾支照原圖量出每一列的角度 θ(Y),
  所以原圖的傘骨和立體上的經線是同一條, 轉到側面不會變成虛線; 背面沒畫到的那一段角度平均補幾支直的經線。
  水珠也一樣: 正面的水珠照原圖量出 (θ, Y) 的中心, 背面在傘骨間隔交錯補上, 都是同樣大小的小圓點 (以弧長算, 不會被拉長)。
  原圖左邊那條亮線 (#d8e6ee) 也照同樣方法當成一條經線。
- 傘柄: 原圖是斜的直桿, 做成一根真正的直圓柱 (cyl3d), 從傘面中心下面到勾, 哪個角度都是一條直線。
- 勾: 原圖的 J 形, 3 格厚的小實心片。
- 雨絲不要 (skip)。
"""
import math
from parts import *
from paintkit import *

KW = {}

C_FACE, C_RIB, C_DROP, C_DROPIN, C_SHEEN = '#eef4f8', '#a8bccc', '#8ab0c8', '#c8e0f0', '#d8e6ee'
AX = {}            # 轉軸、傘面零件、量出來的傘骨 / 水珠


def _wrap(d):
    return (d + 180.0) % 360.0 - 180.0


def _pattern(X, Y, Z):
    """傘面上某一點的顏色: 傘骨 / 亮線 / 水珠 / 透明面 (純量或陣列都可)"""
    X, Y, Z = np.asarray(X, float), np.asarray(Y, float), np.asarray(Z, float)
    dx, dz = X - AX['x'], Z - AX['z']
    r = np.maximum(np.hypot(dx, dz), 1e-3)
    th = np.degrees(np.arctan2(dx, dz))
    k = np.pi / 180 * r                                              # 每度幾格弧長
    out = np.full(np.shape(X), C_FACE, object)
    # 水珠: 外圈 #8ab0c8, 中間 #c8e0f0, 跟原圖一樣 4×4 去角
    for (tc, yc) in AX['drops']:
        u = _wrap(th - tc) * k; v = Y - yc
        a, b2 = np.abs(u), np.abs(v)
        outer = (np.maximum(a, b2) < 2) & ~((a > 1) & (b2 > 1))
        out[outer] = C_DROP; out[outer & (np.maximum(a, b2) < 1)] = C_DROPIN
    # 經線: 一格寬
    for (ys, ts, c) in AX['ribs']:
        t = np.interp(Y, ys, ts)
        out[(np.abs(_wrap(th - t)) * k < .7) & (Y > 13)] = c
    return out


def _hidden(X, Y, Z, n):
    return _pattern(X, Y, Z).item() if np.ndim(X) == 0 else _pattern(X, Y, Z)


def _measure(b, pid, im):
    """原圖上傘骨 / 亮線 / 水珠的每一格, 往裡打到傘面, 換成 (θ, Y)"""
    occ = b.occ; NXg, NYg, NZg = occ.shape

    def hit(x, y):
        for zo in np.arange(NZg / 2, -NZg / 2, -.25):
            X, Y, Z = b.P(x + .5, y + .5, zo)
            i, j, l = int(X), int(Y), int(Z)
            if 0 <= i < NXg and 0 <= j < NYg and 0 <= l < NZg and occ[i, j, l] == pid + 1:
                return math.degrees(math.atan2(X - AX['x'], Z - AX['z'])), Y
        return None

    def comps(cols, y0, y1):
        m = np.zeros((96, 96), bool)
        for y in range(y0, y1 + 1):
            for x in range(96):
                if im[y, x, 3] and '#%02x%02x%02x' % tuple(im[y, x, :3]) in cols: m[y, x] = True
        out, seen = [], np.zeros_like(m)                            # 8 連通的塊
        for y0_, x0_ in np.argwhere(m):
            if seen[y0_, x0_]: continue
            st, pts = [(y0_, x0_)], []; seen[y0_, x0_] = True
            while st:
                y, x = st.pop(); pts.append((y, x))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        yy, xx = y + dy, x + dx
                        if 0 <= yy < 96 and 0 <= xx < 96 and m[yy, xx] and not seen[yy, xx]:
                            seen[yy, xx] = True; st.append((yy, xx))
            out.append(np.array(pts))
        return out

    ribs = []
    for cols, c in (({C_RIB}, C_RIB), ({C_SHEEN}, C_SHEEN)):
        frags = []                                                  # 原圖的傘骨常被水珠、斷點切成好幾段: 先各段量 θ(Y)
        for pts in comps(cols, 17, 42):
            got = [g for g in (hit(x, y) for y, x in pts) if g]
            if len(got) < 3: continue
            Ys = sorted({round(g[1]) for g in got})
            ts = [np.mean([g[0] for g in got if round(g[1]) == yy]) for yy in Ys]
            frags.append([list(Ys), list(ts)])
        frags.sort(key=lambda f: f[0][0])
        chains = []                                                 # 再把上下接得起來 (角度差 < 6°) 的段接成一支
        for f in frags:
            best = None
            for ch in chains:
                if ch[0][-1] <= f[0][0] and abs(ch[1][-1] - f[1][0]) < 6 and (best is None or abs(ch[1][-1] - f[1][0]) < abs(best[1][-1] - f[1][0])):
                    best = ch
            if best is None: chains.append(f)
            else: best[0] += f[0]; best[1] += f[1]
        for ys, ts in chains:
            if ys[-1] - ys[0] < 8: continue                        # 太短的碎段不算一支
            ribs.append((np.array(ys, float), np.array(ts), c))
    drops = []
    for pts in comps({C_DROP, C_DROPIN, '#ffffff'}, 13, 42):
        y, x = pts.mean(0)
        g = hit(x, y)
        if g: drops.append(g)
    # 背面: 正面傘骨在傘緣的角度之間最大的空隙, 平均補直的經線, 間隔中交錯放水珠
    rim = sorted(_wrap(r[1][-1]) for r in ribs if r[2] == C_RIB)
    gaps = [(_wrap(rim[(i + 1) % len(rim)] - rim[i]) % 360, rim[i]) for i in range(len(rim))]
    gap, start = max(gaps)
    sp = np.mean(np.diff(rim))
    nb = max(1, int(round(gap / sp)) - 1)
    step = gap / (nb + 1)
    for i in range(1, nb + 1):
        ribs.append((np.array([0., 112.]), np.array([_wrap(start + i * step)] * 2), C_RIB))
    for i in range(nb + 1):
        drops.append((_wrap(start + (i + .5) * step), 27.0 if i % 2 == 0 else 36.0))
    AX['ribs'], AX['drops'] = ribs, drops


def build(b):  # 透明塑膠傘: 雨絲不要; 傘柄是直圓柱; 勾是小實心片
    b.skip((0, 50, 40, 75)); b.skip((60, 48, 95, 75))
    b.lathe((40, 6, 47, 11), colors={'#6a8090'}, hidden='#6a8090')   # 傘尖 (小圓柱)
    X0, Y0, Z0 = b.P(48, 30, 0); AX['x'], AX['z'] = X0, Z0
    AX['ribs'], AX['drops'] = [], []
    pid = b.lathe((0, 6, 95, 51), ax=48, bot=42, hidden=_hidden)   # 傘面: 第 42 列是傘緣那圈的中心
    AX['pid'] = pid
    _measure(b, pid, np.array(b.im.convert('RGBA')))
    # 傘柄: 一根直的圓柱, 從傘面裡面 (中心) 斜到勾的頂端, 對齊原圖那根斜桿的中線
    p0, p1 = np.array(b.P(45.55, 38.5, 0)), np.array(b.P(51.26, 76.5, 0))
    d = (p1 - p0) / np.linalg.norm(p1 - p0)

    # 整根是淺色 #c8d4dc, 兩邊的深色是算圖畫的描邊 (所以每個角度都是原圖那樣 深-淺-深 的一根桿子)
    rod = b.cyl3d(tuple(p0), tuple(p1), 2.0, region=(42, 43, 54, 75), colors={'#6a8090', '#c8d4dc'}, hidden=('plain', '#c8d4dc'))
    b.set_light(rod, 'own')                                         # 斜桿的階梯不要一段亮一段暗
    b.set_outline(rod, '#6a8090')                                   # 描邊固定用原圖桿子的深色
    AX['rod'] = rod
    b.flat((44, 76, 70, 95), thick=3)                               # 勾
    b.clip_to_sprite()                                              # 傘柄也修: 正面寬度跟原圖一樣 3 格, 前後還是 4 格厚


def paint_dome(tmpl, ctx):
    a = A(tmpl)
    h = hits(ctx)
    m = (h['part'] == AX['pid']) & (h['N'][..., 2] < 0.5)            # 朝前的面留給原圖
    if m.any():
        col = _pattern(np.nan_to_num(h['X']), np.nan_to_num(h['Y']), np.nan_to_num(h['Z']))
        top = m & (h['Y'] < 12.5)                                   # 頂端的傘尖留著
        for c in (C_FACE, C_RIB, C_DROP, C_DROPIN, C_SHEEN):
            paint(a, c, m & ~top & (col == c))
    paint(a, '#c8d4dc', h['part'] == AX['rod'])                     # 傘柄: 原圖兩側的深色那幾格轉到側面時改回桿子本身的淺色
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: paint_dome, 180: paint_dome, 270: paint_dome}
