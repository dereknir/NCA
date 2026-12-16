"""筆頭草（土筆） (つくし) — 立體轉盤規格。一小叢土筆長在一個低低的圓土丘上

實體: 一個低的橢圓土丘 (左右約 64 格、前後約 45 格, 前後是左右的 2/3; 中間高約 6 格, 往邊緣慢慢斜下去, 底是平的)。
  相機往下 17°: 土丘頂面在第 0 格剛好鋪滿原圖 72–87 列; 轉到 90° / 270° 時看的是長軸, 還是一個低低扁扁的橢圓, 不會變成一塊直立的磚。
  頂面和側邊分開: 頂面 (朝上) 是土色 + 亮土粒、少少深土粒, 算圖的光讓它亮一階; 側邊和底下那圈是深土色 + 少少土色顆粒。
三根土筆不在同一個平面, 從上往下看根部是一個三角形, 而且頂端往不同方向傾, 轉到側面三根都分得開:
- 中間最高那根: 根在最前 (離轉軸往前約 +16), 往前傾 (頂端約 +24, 整叢最前面);
- 左邊那根: 根在中間 (+13), 往後仰 (頂端約 +1, 整叢最後面);
- 右邊那根 (最矮): 根在最後 (+10), 往前一點 (頂端約 +13, 在中間)。
  根的深度是算出來的: 原圖每根莖露出的最下面那列的下一列, 剛好是那裡的土面 → 莖的顏色不會被印到土上 (轉開時土上不會有莖色的條紋)。
  所以根部前後只能差幾格, 散開靠頂端往不同方向傾 (只改深度, 第 0 格不變)。
每根土筆: 圓的莖 (半徑 2.5), 每隔一段一圈「袴」(深棕節鞘, 比莖粗), 頂端一顆橢圓的筆頭 (孢子穗, 一點一點的深色、亮色顆粒)。
  每一列原圖 = 一片水平圓盤, 半徑讀原圖那一列的寬, 圓心沿著傾斜的軸。莖、節、筆頭四周都一樣:
  背面、側面用同一列原圖的顏色 (避開最外那欄輪廓線), 所以後面看也是一節一節的莖和有顆粒的筆頭。莖往下插進土裡。
  莖在土上的最下面那段 (72 列以下) 描邊用莖色, 原圖莖兩邊沒有深色線。
草: 土丘頂面靠左右邊緣兩叢、中間幾根, 每片草葉一條 1 格粗的線, 各自的深度照「下端剛好落在看得到的土面」挑;
  下端只插進土面下半格就停, 不會沿著土丘側邊拉到地上。

做法: 自己算的土筆 (b.add) + 自己算的土丘 (b.add), 草用 wire, 最後 clip_to_sprite 修邊 (草不修)。KW smooth=6 讓土丘的亮暗乾淨。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=17, smooth=6)

SOIL, SOILD, SOILL = '#6a4a30', '#4a3220', '#8a6a48'
STEM = '#8a7450'
RX, RZ, E = 32.0, 22.5, 2.0      # 土丘: 左右、前後半徑 (前後是左右的 2/3), 腳印是橢圓
CX = 39.0                        # 土丘中心的欄
GREENS = {'#4a7a30', '#6a9a40'}
STALK_COLORS = {'#3a2818', '#8a7450', '#8a6a40', '#5a4028', '#e0d0a8', '#b8a478', '#c8a878'}

# 三根土筆: (原圖的範圍, 中線欄, 筆頭頂那列, 莖在原圖露出的最下面那列, 頂端相對根部往前後傾幾格)
# 根部的深度由程式算: 莖在原圖露出的最下面那列的下一列剛好是那裡的土面 (不會把莖的顏色印到土上)。
STALKS = [((22, 34, 30, 80), 26.5, 34, 80, -12.0),    # 左: 往後仰 (頂端在整叢最後面)
          ((34, 14, 42, 81), 38.5, 14, 81, 8.5),      # 中: 最高, 往前傾 (頂端在整叢最前面)
          ((46, 26, 54, 79), 50.5, 26, 79, 2.5)]      # 右: 幾乎直立 (頂端在中間)
H0 = 6.0                                   # 土丘中間的高度 (往邊緣慢慢斜下去)


def soil_h(x, z):
    """土堆在 (x, 離轉軸往前 z) 的高度 (格)。z 可以是 numpy 陣列"""
    r = (np.abs(x - CX) / RX) ** E + (np.abs(z) / RZ) ** E
    return np.clip(1 - r, 0, 1) ** 0.3 * H0


def soil_hidden(X, Y, Z, n):
    """土丘看不到原圖的地方: 頂面 (朝上) 是土色 + 亮的、深的土粒; 側邊和底下那圈是深土色 + 少少的土色顆粒"""
    h = (int(X) * 374761393 + int(Y) * 668265263 + int(Z) * 2147483647) & 0xffffffff      # 打散的雜湊 (不要排成格子)
    h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
    h = (h ^ (h >> 16)) % 24
    if n[1] < -0.55:                      # 頂面
        if h in (0, 1): return SOILL
        if h == 2: return SOILD
        return SOIL
    if h == 0: return SOIL                # 側邊、底下
    return SOILD


def blades(b):
    """原圖的草: 同一個顏色、8 連通的一串點 = 一片草葉, 回傳 [(顏色, [(x, y), ...由上到下])]"""
    out = []
    for col in GREENS:
        m = np.zeros((96, 96), bool)
        for y, x in zip(*np.nonzero(b.mask)):
            if hexat(b.a, x, y) == col: m[y, x] = True
        seen = np.zeros_like(m)
        for y0, x0 in zip(*np.nonzero(m)):
            if seen[y0, x0]: continue
            st = [(y0, x0)]; seen[y0, x0] = True; comp = []
            while st:
                y, x = st.pop(); comp.append((x, y))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        yy, xx = y + dy, x + dx
                        if 0 <= yy < 96 and 0 <= xx < 96 and m[yy, xx] and not seen[yy, xx]:
                            seen[yy, xx] = True; st.append((yy, xx))
            comp.sort(key=lambda p: p[1])
            out.append((col, comp))
    out.sort(key=lambda c: (c[1][0][0], c[1][0][1]))
    return out


def stalk(b, reg, ax, ytop, ybot, lean, z0, yg):
    """一根斜一點的土筆: 原圖每一列 = 一片水平的圓盤, 半徑讀原圖那一列的寬, 圓心的深度從根部 z0 線性斜到頂端 z0+lean"""
    m = b.take(reg, STALK_COLORS)
    def zf(y): return z0 + lean * np.clip((ybot - y) / (ybot - ytop), 0, 1)
    def half(y):                                   # 原圖那一列, 從中線往外連續的莖色有多寬
        y = int(y)
        if y > ybot or y < ytop: return 2.5
        w = 0.0
        for side in (-1, 1):
            x = int(ax) if side > 0 else int(ax) - 1
            while 0 <= x < 96 and b.mask[y, x] and hexat(b.a, x, y) in STALK_COLORS and abs(x + .5 - ax) < 4.6:
                w = max(w, abs(x + .5 - ax) + .5); x += side
        return w if y <= 71 else min(w, 3.5)
    ys = np.arange(ytop, ybot + 40, .05)
    Ys = np.array([b.P(ax, y, zf(y))[1] for y in ys])
    vox = np.zeros(b.occ.shape, bool)
    rowmap = {}
    for j in range(b.occ.shape[1]):
        if j + .5 < Ys[0] - .5 or j + .5 > yg: continue
        y = float(np.interp(j + .5, Ys, ys)); rowmap[j] = y
        r = (half(y) if y <= ybot else 2.5) + (0.3 if y >= ytop + 3 else 0.0)
        if j + .5 < Ys[0]: r = min(r, 1.5)          # 筆頭最頂那一點
        zc = b.Zc + zf(y)
        vox[:, j, :] = (b.X[:, j, :] - ax) ** 2 + (b.Z[:, j, :] - zc) ** 2 <= r * r
    xs_by_row = {}
    for yy, xx in zip(*np.nonzero(m)): xs_by_row.setdefault(yy, []).append(xx)
    def hid(X, Y, Z, n):
        """看不到原圖的那一面: 用同一列原圖的顏色 (筆頭的顆粒、節鞘一圈一圈), 欄位夾在那一列的莖裡"""
        y = int(rowmap.get(int(Y), ybot + 1))
        if y > ybot: return STEM
        xs = xs_by_row.get(y)
        if not xs: return None
        lo, hi = min(xs), max(xs)
        if hi - lo >= 4: lo, hi = lo + 1, hi - 1          # 最外那欄是原圖的輪廓線, 背面不要一條深色
        x = int(min(max(int(X), lo), hi))
        return hexat(b.a, x, y) if b.mask[y, x] else None
    # 莖露在土上的最下面那段 (原圖 72 列以下) 另外一個零件: 它的描邊用莖色 (原圖的莖兩邊沒有深色線, 後面的土比較遠也不要描)
    low = np.zeros_like(vox)
    for j, y in rowmap.items():
        if y >= 72: low[:, j, :] = vox[:, j, :]
    pid = b.add('stalk', m, vox & ~low, zc=b.Zc + z0, hidden=hid)
    pl = b.add('stalk-low', np.zeros_like(m), low, zc=b.Zc + z0, hidden=hid)
    b.set_outline(pl, STEM)
    return pid


def build(b):
    yg = b.P(CX, 88.6, RZ)[1]                 # 地面
    surf_row = lambda x, z: b.to_spr(x, yg - soil_h(x, z), b.Zc + z)[1]   # 土面那一點在第 0 格落在哪一列
    zs = np.linspace(-RZ + 1, RZ - 1, 177)
    def visible(x):                              # 第 0 格看得到的土面 (前面的土沒有擋住)
        rows = np.array([float(surf_row(x, z)) for z in zs])
        front_min = np.minimum.accumulate(rows[::-1])[::-1]
        return rows, rows <= front_min + 0.3
    # 三根土筆
    for reg, ax, ytop, ybot, lean in STALKS:
        rows, vis = visible(ax)
        k = np.nonzero(vis & (rows <= ybot + 1.0))[0]
        z0 = float(zs[k[-1]]) if len(k) else 0.0
        stalk(b, reg, ax, ytop, ybot, lean, z0, yg)
        print('stalk', ax, 'z0', round(z0, 1), 'top', round(z0 + lean, 1))
    # 土堆: 平底的低圓丘; 腳印是方一點的橢圓 (前緣比較平, 跟原圖的下緣一樣), 做大一點再修邊
    cx, cz = CX, b.Zc
    r = (np.abs(b.X - cx) / RX) ** E + (np.abs(b.Z - cz) / RZ) ** E
    top = yg - soil_h(b.X, b.Z - cz)
    vox = (r <= 1) & (b.Yv <= yg) & (b.Yv >= top)
    ps = b.add('soil', b.take((0, 60, 95, 95)), vox, zc=cz, hidden=soil_hidden)
    # 草: 每片葉子一個深度; 深度挑「葉子在原圖的下端剛好落在那裡、看得到的土面」的, 候選裡輪流挑讓它們前後散開
    keep = []
    for i, (col, pts) in enumerate(blades(b)):
        x, ybot = pts[-1]
        rows, vis = visible(x + .5)
        ok = zs[vis & (np.abs(rows - (ybot + 1.0)) < 0.8)]
        if len(ok) == 0: ok = zs[[int(np.argmin(np.abs(rows - (ybot + 1.0)) + 99 * ~vis))]]
        z = float(ok[(i * 7) % len(ok)])
        P3 = [b.P(px + .5, py + .5, z) for px, py in pts]
        g = P3[-1]                                                         # 往下插進土裡 1 格就停 (不要沿著土丘側邊拉到地上)
        P3.append((g[0], yg - soil_h(g[0], g[2] - b.Zc) + 0.6, g[2]))
        keep.append(b.wire(P3, col))
    print('clip', b.clip_to_sprite(grow=0, keep=keep))
