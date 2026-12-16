"""鋼琴 (東京マーブル) — 立體轉盤規格。方的
原圖是斜畫的直立式鋼琴 (越後面越往右上偏 7 格), 所以改用斜畫相機 + 真的盒子, 第 0 格跟原圖對齊。
- 琴身: 寬 64 (x 13..76)、高約 58 (原圖第 24..80 列)、深 26 的木箱。
- 鍵盤層: 跟琴身同寬, 從正面往前凸 7 格 (原圖第 51..59 列, 左端往左偏 2 格就是這個凸出量)。
  兩端是深色的鍵頰 (側面一律原圖的深木色), 琴鍵只在正面, 不會從側面、背面穿出去。
- 腳: 前後各兩個小腳墊, 貼地。
- 側面: 原圖右側那條斜面的深木色; 背面: 背板骨架 (外框 + 橫檔 + 中間兩根直柱), 見下面的 back()。"""
import math
import numpy as np
from parts import *
from paintkit import *

K, KV, ZR = 7 / 26, 7 / 26 - math.sin(math.radians(12)), 13.0   # 往後 26 格往右偏 7、往上 7 格
KW = dict(phi=12, oblique=dict(k=K, kv=KV, zref=ZR, fade=60))
ZF, ZB, KD = ZR, -ZR, 7.0                  # 正面、背面 (離轉軸); 鍵盤層往前凸幾格
X0, X1 = 13, 77                            # 琴身左右 (立體 X, 不含 X1)
DARK = '#2a1a10'                           # 側面、鍵頰、底 (原圖右側斜面色)


def _side(X, Y, Z, n):
    """琴身、鍵盤層: 朝左右、朝下的面是深木色; 其餘交給背面補畫或原圖"""
    if abs(n[0]) > .5 or n[1] > .5: return DARK
    return None


def build(b):
    b.take((0, 0, 95, 95), {'#ddd6da'})   # 地上影子交給算圖
    Zc = b.Zc
    top, bot = b.P(0, 24, ZF)[1], b.P(0, 81.25, ZF)[1]
    case = (b.X >= X0) & (b.X < X1) & (b.Yv >= top) & (b.Yv < bot) & (b.Z >= Zc + ZB) & (b.Z <= Zc + ZF)
    # 鍵盤蓋頂面: 每個深度都落在原圖第 51 列 (正面看是一條邊, 不會多出一條頂面)
    kt, kb = b.P(0, 51, b.Z - Zc)[1], b.P(0, 60, ZF + KD)[1]
    keys = (b.X >= X0) & (b.X < X1) & (b.Yv >= kt) & (b.Yv < kb) & (b.Z > Zc + ZF) & (b.Z <= Zc + ZF + KD)
    # 側板往前延伸托住鍵床: 鍵床下面到地板, 左右各 2 格厚 (斜後方看不到鍵床懸空凸出一塊)
    # 左邊那條在第 0 格會落到原圖輪廓外 (斜畫往左偏): 只留投影還在原圖第 13 欄以內的格子, 第 0 格才不會多一條
    arm = ((b.X < X0 + 4) | (b.X >= X1 - 2)) & (b.X >= X0) & (b.X < X1)
    arm &= (b.Yv >= kt) & (b.Yv < bot) & (b.Z > Zc + ZF) & (b.Z <= Zc + ZF + KD)
    # 左側板: 斜畫往左偏, 外面那幾條只能往前長到第 0 格還落在原圖第 13 欄以內 (最外那條 1 格、再來 5 格、再裡面整個深度)
    sx, _ = b.to_spr(b.X, b.Yv, b.Z)
    arm &= (b.X >= X1 - 2) | (sx >= X0 + .3)   # 光線打到 0.25 格以上才算, 留一點餘量
    # 鍵床左端前角斜斜收掉 (最外那條只到 6 格深、再來 7 格): 從斜後方看鍵床不會比側板多凸出一塊; 第 0 格左端還是落在原圖第 12 欄
    d = b.Z + .5 - (Zc + ZF)
    keys &= (b.X - .5 - X0) - d >= -6
    keys |= arm
    # 鍵盤層跟琴身同一個零件 (分開的話算圖會當它浮在空中, 在底下畫一條地影)
    b.case = b.keys = b.add('case', np.zeros(b.mask.shape, bool), case | keys, zc=Zc, hidden=_side)
    # 腳墊: 前面兩個 (原圖第 81 列), 後面兩個 (被琴身擋住)
    ft, fb = bot - .5, b.P(0, 83, ZF)[1]
    feet = np.zeros_like(case)
    for xa, xb in ((14, 18), (71, 75)):
        for za, zb in ((ZF - 4, ZF), (ZB, ZB + 4)):
            feet |= (b.X >= xa) & (b.X < xb) & (b.Yv >= ft) & (b.Yv < fb) & (b.Z >= Zc + za) & (b.Z <= Zc + zb)
    b.feet = b.add('feet', np.zeros(b.mask.shape, bool), feet, zc=Zc, hidden=('plain', DARK))
    for pid in (b.case, b.feet): b.set_outline(pid, '#1e120c')   # 描邊用原圖外框色 (不然會抓到地影色)
    b.dropped = b.clip_to_sprite(grow=1)


# ---------- 背面: 直立鋼琴的背板骨架 (外框 + 橫檔 + 中間兩根直柱) ----------
RAIL = '#5a3a26'     # 背板橫檔、直柱 (原圖較亮的木色)
SEAM = '#412a23'     # 橫檔下緣的陰影線 (原圖的線色)
BODY = '#4a2e1e'     # 背板本體


def back(tmpl, ctx):
    a = A(tmpl)
    h = hits(ctx)
    with np.errstate(invalid='ignore'):
        Y, X = h['Y'], h['X']
        bk = facing(ctx, (0, 0, -1)) & (h['part'] == ctx['b'].case)
        ys = Y[bk]; xs = X[bk]
    if not ys.size: return IMG(a)
    y0, y1 = np.nanmin(ys), np.nanmax(ys); x0, x1 = np.nanmin(xs), np.nanmax(xs)
    paint(a, BODY, bk)
    def band(lo, hi, axis='Y'):
        V = Y if axis == 'Y' else X
        with np.errstate(invalid='ignore'):
            return bk & (V >= lo) & (V < hi)
    H_ = y1 - y0
    # 外框: 上下橫檔、左右直框
    rails = [(y0, y0 + 4), (y0 + H_ * .45, y0 + H_ * .45 + 4), (y1 - 4, y1 + 1)]
    for lo, hi in rails:
        paint(a, RAIL, band(lo, hi))
        paint(a, SEAM, band(hi, hi + 1))           # 橫檔下緣一條陰影
    paint(a, RAIL, band(x0, x0 + 3, 'X')); paint(a, RAIL, band(x1 - 2, x1 + 1, 'X'))
    # 中間兩根直柱 (橫檔之間)
    for f in (1 / 3, 2 / 3):
        xc = x0 + (x1 - x0) * f
        m = band(xc - 1.5, xc + 1.5, 'X') & ~band(rails[0][0], rails[0][1] + 1) & ~band(rails[2][0], rails[2][1] + 1)
        paint(a, RAIL, m & ~band(rails[1][0], rails[1][1] + 1))
    # 直框內側一條線色, 跟橫檔接得起來
    paint(a, SEAM, band(x0 + 3, x0 + 4, 'X') & ~band(rails[0][0], rails[0][1]) & ~band(rails[1][0], rails[1][1]) & ~band(rails[2][0], rails[2][1]))
    snap(a, ctx)
    return IMG(a)


def side(tmpl, ctx):
    """左右側板、鍵頰: 整片深木色 (蓋掉原圖斜邊投影過來的直條紋); 頂面留給原圖"""
    a = A(tmpl)
    b = ctx['b']; h = hits(ctx)
    top = b.P(0, 24, ZF)[1]
    wall = where3d(ctx, lambda X, Y, Z: ((X < X0 + 1) | (X > X1 - 1)) & (Y > top + 1))
    # 往前延伸托住鍵床的那兩條側板 (正面以前的部分): 前緣、內側也一律深木色
    wall |= where3d(ctx, lambda X, Y, Z: ((X < X0 + 3) | (X > X1 - 3)) & (Z > b.Zc + ZF + .5) & (Y > top + 1))
    with np.errstate(invalid='ignore'):
        wall &= (h['part'] == b.case) | (h['part'] == b.keys)
    if ctx['deg'] == 270:   # 右側板在第 0 格看得到 (斜的窄條): 只改掉原圖投影過來的線色條紋, 深木色的格子照舊
        wall &= np.any(a[..., :3] != np.array([0x2a, 0x1a, 0x10]), -1)
    paint(a, DARK, wall)
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: side, 180: back, 270: side}
