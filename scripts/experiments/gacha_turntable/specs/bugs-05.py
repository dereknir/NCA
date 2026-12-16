"""米色舊電腦螢幕 (bugs) — 立體轉盤規格。方的
原圖是斜畫的映像管 (CRT) 螢幕: 越後面越往右偏 8 格、往上 6 列。用斜畫相機 + 真的形狀:
- 前殼: 寬 71、高 51、深 30 的米色盒子。正面 = 原圖的外框、深色螢幕框、白底畫面和字; 頂面 = 原圖那片平行四邊形頂蓋;
  右側 = 原圖右邊那條斜窄邊。phi=10、深 30: 頂面 30·(sin10° + kv) = 6 列, 往右 30·k = 8 格, 跟原圖一樣。
- 畫面: 深色螢幕框 (原圖 x 15..71、y 28..64, 外面那圈 x 14 / 72 的線留在前殼) 以內整片往裡凹 1 格 (映像管玻璃嵌在外框裡), 轉斜時看得到框的內壁。
  畫面上的字 (nishina / bugs) 是 2 格深的格子, 比玻璃凸出 1 格: 斜看時字的側面也是字色, 筆畫不會在縮短時掉格。
  白底玻璃 (h、i 兩色) 是單獨的零件, 有一點點自己發光 (gain 0.3), 轉到 45° 還是白的, 不會被算圖壓成灰紫。
- 後殼 (映像管的大肚子): 接在前殼後面再往後 22 格, 往後收窄成梯形: 左右和頂面每往後 2 格各收 1 格、
  底面每往後 4 格收 1 格 (都用整數深度算, 階梯很規則, 斜角時不會有亮暗不一的斜條紋), 四個長邊是半徑 1.5 的小圓角 (圓角大了, 斜收的肩線會變成一條淡色斜帶)。
  收窄比斜畫的偏移大, 正面那一刻整個被前殼擋住。(試過分三段的台階: 段差 4–5 格剛好卡在描邊門檻, 會出現虛線, 所以不用)
  * 頂面不開孔: 相機只往下看 10°, 頂面幾乎是擦過去看, 開孔只會變成一排雜點。
  * 左右斜面: 每 2 格深一階, 每隔一階開一條直的散熱長孔 (一條就在一階上, 不跨階)。
  * 最後面的背板: 外圈一條接縫框、四角螺絲、上半部三排散熱孔、左下 (背面看) 一張無字白色貼標、中下電線出口。
- 前殼的左右兩側: 平的深米色 (原圖右側那條的顏色), 不加花紋: 右側每一格用 'cabinet' 的規則照深度讀原圖那條斜窄邊
  (打到和沒打到的格同一個亮暗基準, 轉到 270° 才不會一條條), 左側補畫成同一個樣子 (轉到 90° 時跟 270° 的右側同色)。
  前殼的背面 (後殼四周露出的那圈) 是平的米色。
- 第 0 格差異: 頂面最前一列 (原圖第 21 列) 被畫成外框線色, 底座斜邊、底線幾格; 都是 1 格細邊。
- 底座: 脖子 (寬 29、深 14 的方塊) + 橢圓錐台的旋轉座 (上寬 33、下寬 41, 前後半徑 8→10), 原圖的梯形 = 錐台的正面。
  底座中心放在前殼後面 8 格 (斜畫的偏移讓它在立體上比畫面左 2 格, 跟機身中線差不到 1 格)。
- 電線: 從背板中下的出口往後伸出 2 格, 垂到桌面, 再沿桌面往後、往左拖一段。"""
import math
import numpy as np
from parts import *
from paintkit import *

SHELL, TOPC, LINE, RIM, DARK, SCR, WHITE, BLUE, MID = '#e8dcc0', '#d4c4a0', '#8a7a5a', '#b8a47c', '#5a4e38', '#3a3f4b', '#ffffff', '#d0ecff', '#fff4f8'
SIDEL = '#c6b48a'   # 前殼左側的補畫色: 原圖右側 #b8a47c 轉到正對鏡頭時算圖給的那一階 (270° 的右側就是這個色), 左右兩側才同色 (所以不 snap)
DB, DH = 30, 22                           # 前殼深、後殼深
K, ZR = 8 / DB, 24.0                      # 往後 30 格往右偏 8 格; 正面那片離轉軸往前 24 格
PHI = 10
KV = (6 - DB * math.sin(math.radians(PHI))) / DB
KW = dict(phi=PHI, oblique=dict(k=K, kv=KV, zref=ZR, fade=60))
ZS = ZR - 8                               # 底座中心的深度 (離轉軸)


def geo(b):
    """前殼的範圍 (正面量原圖 x 8..78, y 22..72)"""
    x0 = b.P(8, 50, ZR)[0]; x1 = b.P(79, 50, ZR)[0]
    top = b.P(40, 22, ZR)[1]; bot = b.P(40, 73, ZR)[1]
    zf = b.Zc + ZR; zb = zf - DB; ze = zb - DH
    return x0, x1, top, bot, zf, zb, ze


def hump_bounds(b, Z):
    """後殼在深度 Z 的截面 (左、右、上、下): 頂面每往後 2 格降 1 格、左右每往後 2 格收 1 格、底每往後 4 格收 1 格 (規則的階梯, 斜角不起條紋)"""
    x0, x1, top, bot, zf, zb, ze = geo(b)
    t = np.clip(np.floor(zb - Z), 0, None)          # 用整數深度算, 每一層格子的截面是平的
    ms, mt, mb = 3 + np.floor(t / 2), 3 + np.floor(t / 2), 1 + np.floor(t / 4)
    return x0 + ms, x1 - ms, top + mt, bot - mb


def build(b):
    x0, x1, top, bot, zf, zb, ze = geo(b)
    X, Y, Z = b.X, b.Yv, b.Z
    # 畫面: 前框深線以內凹 1 格; 字 2 格深 (凸出玻璃 1 格); 白底玻璃單獨一個零件, 微微發光
    sx, sy = b.to_spr(X, Y, zf - .5)
    xi, yi = np.clip(np.floor(sx).astype(int), 0, 95), np.clip(np.floor(sy).astype(int), 0, 95)
    inrect = lambda a0, b0, a1, b1: (xi >= a0) & (xi <= a1) & (yi >= b0) & (yi <= b1)
    txt = np.zeros((96, 96), bool)
    for yy in range(31, 62):
        for xx in range(18, 69):
            if b.col.get((xx, yy)) == SCR: txt[yy, xx] = True
    tvox = txt[yi, xi] & inrect(18, 31, 68, 61) & (Z >= zf - 2) & (Z < zf)
    b.text = b.add('text', np.zeros(b.mask.shape, bool), tvox, zc=zf - 1, hidden=('plain', SCR))
    gvox = inrect(17, 30, 69, 62) & ~txt[yi, xi] & (Z >= zf - 2) & (Z < zf - 1)
    b.glass = b.add('glass', np.zeros(b.mask.shape, bool), gvox, zc=zf - 1.5, hidden=('plain', MID))
    b.set_glow(b.glass, 0.3)
    recess = inrect(15, 28, 71, 64) & (Z >= zf - 1)
    # 前殼
    vox = ~recess & (X >= x0) & (X < x1) & (Y >= top) & (Y < bot) & (Z >= zb) & (Z < zf)
    # 用 'cabinet' 的上色規則: 正面、頂面照原圖投影; 右側面每一格照深度去讀原圖那條斜窄邊 (打到和沒打到的格同一個亮暗基準, 不會一條條)
    b.body = b.add('cabinet', np.zeros(b.mask.shape, bool), vox, zc=b.Zc, hidden=SHELL,
                   cab=dict(x0=8, y0=22, x1=78, y1=72, s=7, D=DB, zfront=zf, zf=ZR))
    # 後殼: 往後收窄, 四個長邊圓角
    l, r, t_, bt = hump_bounds(b, Z)
    R = 1.5
    cx = np.clip(X, l + R, r - R); cy = np.clip(Y, t_ + R, bt - R)
    vox = (Z >= ze) & (Z < zb) & (X >= l) & (X < r) & (Y >= t_) & (Y < bt) & ((X - cx) ** 2 + (Y - cy) ** 2 <= R * R)
    b.hump = b.add('hump', np.zeros(b.mask.shape, bool), vox, zc=(zb + ze) / 2, hidden=('plain', SHELL))
    # 脖子 + 旋轉座 (橢圓錐台)
    zs = b.Zc + ZS
    xc = b.P(44.5, 80, ZS)[0]
    ytop_base = b.P(44.5, 75, ZS - 8)[1]          # 頂面橢圓後緣落在第 75 列
    ybot = b.P(44.5, 85, ZS + 10)[1]               # 底面前緣落在第 84 列下緣
    vox = (np.abs(X - xc) <= 14.5) & (np.abs(Z - zs) <= 7) & (Y >= bot - 1) & (Y < ytop_base + 1)
    b.neck = b.add('neck', np.zeros(b.mask.shape, bool), vox, zc=zs, hidden=('plain', TOPC))
    f = np.clip((Y - ytop_base) / (ybot - ytop_base), 0, 1)
    rx, rz = 16.5 + 4 * f, 8 + 2 * f
    vox = (Y >= ytop_base) & (Y < ybot) & (((X - xc) / rx) ** 2 + ((Z - zs) / rz) ** 2 <= 1)
    b.base = b.add('base', np.zeros(b.mask.shape, bool), vox, zc=zs, hidden=('plain', TOPC))
    b.dropped = b.clip_to_sprite(grow=1)
    print('修邊挖掉', b.dropped)
    # 電線: 背板中下 → 往後 2 格 → 垂到桌面 → 沿桌面往後、往左拖
    l, r, t_, bt = hump_bounds(b, ze)
    ex, ey = int((l + r) / 2) + 6, int(bt - 4)
    yd = int(math.floor(ybot)) - 1
    z0 = int(math.floor(ze)) - 1
    b.cord = b.wire([(ex, ey, z0), (ex, ey, z0 - 2), (ex, yd, z0 - 2), (ex, yd, z0 - 6), (ex + 4, yd, z0 - 9), (ex + 10, yd, z0 - 10)], SCR)
    b.cord_xy = (ex, ey)


def design(b, X, Y, Z):
    """每一格立體表面的設計色 (陣列), None 的地方 = 不改"""
    x0, x1, top, bot, zf, zb, ze = geo(b)
    out = np.full(X.shape, '', dtype=object)
    with np.errstate(invalid='ignore'):
        body = (Z >= zb - .5) & (Y < bot + .5)
        hump = (Z < zb - .5) & (Z > ze - 1.5)
        out[hump] = SHELL
        # 前殼側面: 前框接縫 + 下方一排小散熱孔
        # 後殼
        l, r, t_, bt = hump_bounds(b, Z)
        t = np.floor(zb - Z)
        # 左右斜面: 每 2 格深是一階, 每隔一階開一條直的長孔
        hside = hump & ((X < l + 1) | (X > r - 1)) & (Y > t_ + 3) & (Y < bt - 3)
        yc = (t_ + bt) / 2
        out[hside & (np.abs(Y - yc) < 5) & (np.mod(t, 4) == 1) & (t > 3) & (t < 19)] = RIM
        # 背板
        bk = hump & (Z < ze + 1)
        L, Rr, T, B = hump_bounds(b, ze)
        out[bk & ((np.abs(X - (L + 2.5)) < .55) | (np.abs(X - (Rr - 3.5)) < .55)) & (Y > T + 2) & (Y < B - 3)] = LINE
        out[bk & ((np.abs(Y - (T + 2.5)) < .55) | (np.abs(Y - (B - 3.5)) < .55)) & (X > L + 2) & (X < Rr - 3)] = LINE
        cx = (L + Rr) / 2
        for k, vy in enumerate((T + 6, T + 9, T + 12)):
            out[bk & (np.abs(Y - vy - .5) < .55) & (np.abs(X - cx) < 15) & (np.mod(X - cx + 15, 6) < 4)] = DARK
        for sx, sy in ((L + 5, T + 5), (Rr - 6, T + 5), (L + 5, B - 6), (Rr - 6, B - 6)):
            out[bk & (np.floor(X) == math.floor(sx)) & (np.floor(Y) == math.floor(sy))] = LINE
        # 無字貼標 (背面看左下 = 大 X 那邊)
        lab = bk & (X >= Rr - 17) & (X < Rr - 8) & (Y >= B - 11) & (Y < B - 6)
        out[lab] = WHITE
        out[lab & (np.abs(Y - (B - 8.5)) < .55) & (X >= Rr - 15) & (X < Rr - 10)] = BLUE
        # 電線出口
        ex, ey = b.cord_xy
        out[bk & (np.abs(X - ex - .5) < 2.1) & (np.abs(Y - ey - .5) < 1.6)] = SCR
        # 底座
        stand = Y > bot + .5
        out[stand] = TOPC
    return out


def walls(tmpl, ctx):
    a = A(tmpl)
    b = ctx['b']; h = hits(ctx)
    cord = of_part(ctx, b.cord)
    d = design(b, h['X'], h['Y'], h['Z'])
    ok = h['part'] >= 0
    for c in set(d[ok]) - {''}:
        paint(a, c, ok & (d == c) & ~cord)
    paint(a, SCR, cord)
    snap(a, ctx)
    mine = (ok & (d != '')) | cord
    a0 = A(tmpl); a[~mine] = a0[~mine]          # 沒設計的地方 (前殼右側、頂面) 維持底圖, 不被 snap 改到
    # 前殼左側 (snap 之後才塗, 保留算圖那一階; 右側交給原圖那條斜窄邊, 不補畫)
    x0, x1, top, bot, zf, zb, zе = geo(b)
    side = where3d(ctx, lambda X, Y, Z: (Z >= zb - .5) & (Y < bot + .5) & (Y > top + .5) & (X < x0 + 1)) & of_part(ctx, b.body)
    paint(a, SIDEL, side)
    return IMG(a)


VIEWS = {90: walls, 180: walls, 270: walls}
