"""草地黑白棋盤 (パンダガール) — 立體轉盤規格。重做
實體: MV 裡草地上的大黑白棋 (翻轉棋)。一塊平躺的草皮棋盤, 上面一顆平躺的黑棋、一顆立起來的白棋。
- 相機往下看 30°: 棋盤深 80 格 × sin30° = 原圖頂面 40 列 (第 44..84 列)。原圖是透視畫法 (後緣比前緣窄),
  正交相機轉不出梯形, 所以棋盤的平面就做成梯形: 前緣寬 89 (x 4..92)、後緣寬 68 (x 16..83), 厚 7 格 (原圖正面第 84..89 列)。
  左右兩邊是一整片乾淨的斜面, 修邊幾乎不用啃。
  為什麼不做成正方形再用斜畫相機: 引擎的相機 (含 oblique 的 k/kv) 是仿射的, 長方形怎麼投影都是平行四邊形,
  左右兩邊只能往同一邊斜; 原圖左邊往右收 12 格、右邊往左收 9 格, 這種「近寬遠窄」只有透視相機做得出來。
  正方形棋盤第 0 格會差約 420 格 (10%) 或多出 100 格以上, 所以保留梯形, 代價是 180° 時近的那邊 (後緣) 比較窄。
- 棋盤頂面: 原圖的草地 + 白線 4×4 格。被白棋擋住、原圖看不到的那塊草地 (白棋後面) 自己補: 草綠底、
  淡綠和深綠的草點 (密度跟原圖差不多)、白線照原圖格線的位置延伸過去。
- 棋盤側面、背面: 原圖正面那樣的深綠側面, 上緣一條最深綠的邊線。底面同色。
- 黑棋: 平躺在棋盤上的真圓片, 寬 32 (原圖 x 16..47)、厚 5。頂面黑 (原圖), 側面上緣一圈近黑邊、下面是白色那層
  (翻轉棋一面黑一面白), 底面白。原圖的頂面橢圓比棋盤扁 (透視畫法), 所以前後方向約 25 格: 略扁的圓片,
  前後緣照原圖黑棋上下的外框 (第 61、77 列) 算出來, 是乾淨的橢圓柱。
- 白棋: 直徑 36、厚 7 的圓片, 立在棋盤靠後的地方 (原圖第 60 列碰到草地), 下緣插進草皮 1 格。
  原圖白面是正立的橢圓、厚度只往右露出一條: 正交相機下這表示圓片正面朝左前方 (yaw 約 42°) 並往後仰約 23°。
  正面白 (原圖), 背面黑 (翻轉棋的另一面), 厚度那一圈最深的近黑。黑面靠外緣有一圈 1 格的灰邊 (倒角反光, 原圖的 #4e4a5a),
  照修邊後真正的輪廓算: 225° 白棋的黑面疊在平躺的黑棋前面時, 兩顆棋子分得開, 不會黏成一團黑。
  180° 看到的是黑面, 135°/315° 是窄窄的一條邊。
  先做大一點, 再照「原圖上白棋那一塊」修邊, 正面時白棋剛好蓋滿原圖的白棋, 棋盤頂面不會露出來沾到棋子的黑邊色。
- 修邊用 grow=0: 梯形的左右斜邊跟原圖一格不差 (grow=1 會多出 40 多格)。棋子的描邊色指定為近黑線。
- 原圖畫在草地上的棋子影子 (深綠) 是頂面的花紋, 跟著棋盤一起轉。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=30, smooth=5)

GRASS, DARK, EDGE, LIGHT, LINE = '#5ea040', '#3e7a2e', '#244a1e', '#94c868', '#f2ece0'
BLACK, WHITE, INK, RIMC = '#24202a', '#ffffff', '#141018', '#4e4a5a'
ZF, ZB = 40.0, -40.0                       # 棋盤前緣、後緣 (離轉軸)
BOARD_COLS = {GRASS, DARK, EDGE, LIGHT, LINE}


def geo(b):
    """棋盤頂面、底面的 Y (前緣落在原圖第 84 列, 底在第 90 列)"""
    return b.P(48, 84.0, ZF)[1], b.P(48, 90.0, ZF)[1]


def on_top(b, x, y, Yt):
    """原圖 (x, y) 那一點落在高度 Yt 的水平面上的立體座標"""
    zoff = (y - b.y0 - (Yt - b.y0) * b.cp) / b.sp
    p = b.P(x, y, zoff)
    return (p[0], Yt, p[2])


def build(b):
    Zc = b.Zc
    Yt, Yb = geo(b)
    # ---- 棋盤: 梯形草皮 ----
    t = (b.Z - (Zc + ZB)) / (ZF - ZB)                     # 0 = 後緣, 1 = 前緣
    xl = 16 + (4 - 16) * t; xr = 84 + (93 - 84) * t
    vox = (b.X >= xl) & (b.X < xr) & (b.Yv >= Yt) & (b.Yv < Yb) & (b.Z >= Zc + ZB) & (b.Z < Zc + ZF)
    # 格線 (立體): 橫線在原圖第 52、62、73 列; 直線照原圖量的兩點
    hz = [on_top(b, 48, r + .5, Yt)[2] for r in (52, 62, 73)]
    vl = [(on_top(b, 32.5, 45.5, Yt), on_top(b, 26.5, 83.5, Yt)),
          (on_top(b, 48.5, 45.5, Yt), on_top(b, 48.5, 83.5, Yt)),
          (on_top(b, 64.5, 45.5, Yt), on_top(b, 70.5, 83.5, Yt))]

    ytl = math.ceil(Yt - .5) + .5                         # 頂面那一層格子的中心

    def board_hid(X, Y, Z, n):
        tt = (Z - (Zc + ZB)) / (ZF - ZB)
        rim = min(X - (16 + (4 - 16) * tt), (84 + (93 - 84) * tt) - X, Z - (Zc + ZB), (Zc + ZF) - Z)
        if Y < ytl + .6 and rim < 1.3 and n[1] > -0.6: return EDGE   # 側面最上面一排: 深綠邊線
        if n[1] < -0.6:                                   # 頂面
            sx, sy = b.to_spr(X, Y, Z)
            c = b.col.get((int(math.floor(sx)), int(math.floor(sy))))
            if c in BOARD_COLS: return None               # 原圖看得到的草地: 照原圖
            for zl in hz:
                if abs(Z - zl) < .6: return LINE
            for p0, p1 in vl:
                u = (Z - p0[2]) / (p1[2] - p0[2]); xx = p0[0] + u * (p1[0] - p0[0])
                if abs(X - xx) < .6: return LINE
            h = (int(X) * 73856093 ^ int(Z) * 19349663) % 23
            return LIGHT if h < 2 else DARK if h == 5 else GRASS
        return DARK
    b.board = b.add('board', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden=board_hid)
    b.set_light(b.board, 'own')

    # ---- 黑棋: 平躺的圓片 ----
    T1 = 5
    # 前後: 頂面後緣落在原圖第 61 列、底的前緣落在第 77 列 (原圖黑棋上下的外框) → 前後 25 格, 左右 32 格
    zb1 = on_top(b, 32, 61.3, Yt - T1)[2]; zf1 = on_top(b, 32, 77.7, Yt)[2]
    c1 = (32.0, Yt - T1, (zb1 + zf1) / 2)
    rx1, rz1 = 16.2, (zf1 - zb1) / 2
    dsk = (((b.X - c1[0]) / rx1) ** 2 + ((b.Z - c1[2]) / rz1) ** 2 <= 1) & (b.Yv >= Yt - T1) & (b.Yv < Yt)

    def black_hid(X, Y, Z, n):
        if n[1] < -0.6: return None                       # 頂面: 照原圖投影 (整面一致, 不會一條條亮暗不同)
        if Y < Yt - T1 + 1.2: return INK                  # 頂面那層黑邊
        return LINE                                       # 白色那層
    b.black = b.add('black', np.zeros(b.mask.shape, bool), dsk & ~vox, zc=c1[2], hidden=black_hid)

    # ---- 白棋: 往後仰 23° 的圓片, 下緣插進草皮 1 格 ----
    # 原圖的白面是正立的橢圓、厚度只往右露出: 正交相機下這表示圓片的法向量在畫面上是水平的,
    # 也就是正面朝左前方 (yaw 41.6°) 而且往後仰 23° (法向量往上翹)。
    R2, T2 = 18.0, 7.0                                    # 稍微做大, 再照原圖白棋那塊修邊
    nx, ny, nz = -0.61, -0.396, 0.686
    L = math.sqrt(nx * nx + ny * ny + nz * nz); nx, ny, nz = nx / L, ny / L, nz / L
    uy = math.sqrt(1 - ny * ny)                           # 圓片最低點比中心低 R·uy
    sx2, sy2 = 67.3, 43.8                                 # 原圖上圓片的中心
    # 找深度 zoff: 中心 P(sx2, sy2, zoff) 的最低點剛好插進草皮 1 格
    y_at = lambda z: b.P(sx2, sy2, z)[1] + R2 * uy
    za, zb_ = -30.0, 30.0
    zo = za + (Yt + 1.0 - y_at(za)) * (zb_ - za) / (y_at(zb_) - y_at(za))
    c2 = b.P(sx2, sy2, zo)
    dx, dy, dz = b.X - c2[0], b.Yv - c2[1], b.Z - c2[2]
    d = dx * nx + dy * ny + dz * nz
    rr = dx * dx + dy * dy + dz * dz - d * d
    wd = (np.abs(d) <= T2 / 2) & (rr <= R2 * R2)

    def white_hid(X, Y, Z, n):
        dd = n[0] * nx + n[1] * ny + n[2] * nz
        if dd > 0.6: return None                          # 白面: 照原圖投影 (階梯縫裡的格子也一樣, 不會冒亮點)
        if dd > -0.6: return INK                          # 圓片的厚度那一圈: 最深的近黑
        # 黑面: 靠外緣一圈 1 格的灰邊 (翻轉棋黑面的倒角反光), 跟後面平躺的黑棋分得開。
        # 外緣照修邊後真正的輪廓 (每個方位角的最大半徑) 算, 不是照理論半徑
        ex, ey, ez = X - c2[0], Y - c2[1], Z - c2[2]
        r, k = polar(ex, ey, ez)
        return RIMC if r > rmax[k] - 1.4 else BLACK
    b.white = b.add('white', np.zeros(b.mask.shape, bool), wd & ~vox & ~dsk, zc=c2[2], hidden=white_hid)
    # 棋子照「原圖上它自己那一塊」修邊: 正面時棋子剛好蓋滿原圖的棋子 (不會讓棋盤頂面露出來、沾到棋子的黑邊色,
    # 轉開以後變成草地上的一排黑點), 也不會多出一圈蓋到草地
    for pid, box in ((b.black, (10, 58, 50, 79)), (b.white, (49, 25, 84, 62))):
        if pid == b.black: continue                       # 黑棋本身就對準了 (乾淨的圓柱), 不修
        pm = piece_mask(b, box)
        sel = b.occ == pid + 1
        px = np.floor(b.X).astype(int); py = np.floor(b.ys_of(b.Yv, b.Z)).astype(int)
        ok = (px >= 0) & (px < 96) & (py >= 0) & (py < 96)
        inside = np.zeros(b.occ.shape, bool)
        inside[ok] = pm[py[ok], px[ok]]
        b.occ[sel & ~inside] = 0
    b.dropped = b.clip_to_sprite(grow=0)
    # 白棋修邊後, 圓片平面上每個方位角的最大半徑 (給黑面那圈灰邊用)
    ax_ = np.cross([nx, ny, nz], [0.0, 1.0, 0.0]); ax_ /= np.linalg.norm(ax_); ay_ = np.cross([nx, ny, nz], ax_)
    def polar(ex, ey, ez):
        p1 = ex * ax_[0] + ey * ax_[1] + ez * ax_[2]; p2 = ex * ay_[0] + ey * ay_[1] + ez * ay_[2]
        k = np.floor((np.arctan2(p2, p1) + math.pi) / (2 * math.pi) * 48).astype(int) % 48
        return np.sqrt(p1 * p1 + p2 * p2), k
    sel = b.occ == b.white + 1
    rr_, kk_ = polar(b.X[sel] - c2[0], b.Yv[sel] - c2[1], b.Z[sel] - c2[2])
    rmax = np.zeros(48); np.maximum.at(rmax, kk_, rr_)
    b.set_outline(b.black, INK); b.set_outline(b.white, INK)   # 棋子的外框是原圖的近黑線, 不要抓到草地的深綠邊


GRASSY = {GRASS, DARK, EDGE, LIGHT}


def piece_mask(b, box):
    """原圖上一顆棋子佔的像素: 框裡不是草地色的, 加上每一列最左到最右的棋子黑邊之間的白線色 (棋子的白邊)"""
    x0, y0, x1, y1 = box
    m = np.zeros((96, 96), bool)
    for y in range(y0, y1 + 1):
        xs = [x for x in range(x0, x1 + 1) if b.col.get((x, y)) not in GRASSY | {LINE, None}]
        if not xs: continue
        for x in range(min(xs), max(xs) + 1):
            if b.col.get((x, y)) not in GRASSY | {None}: m[y, x] = True
    return m


VIEWS = {}
