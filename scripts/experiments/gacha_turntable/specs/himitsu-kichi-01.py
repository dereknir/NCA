"""火柴盒 (秘密基地) — 立體轉盤規格。方的
原圖是斜畫的 (越後面越往右上偏: 後退 10 列往右 12 格), 所以用斜畫相機 + 兩個真的盒子, 最後 clip_to_sprite(grow=1) 修邊。
相機往下 20°、kv=0: 往後 1 格往上 0.34 列, k = 12/29 (往後 29 格往右偏 12 格)。

實體 (立體格數): 一個平放在桌上的火柴盒, 抽屜往前 (朝鏡頭) 拉出來一大半。滑動的方向 = 前後 (Z)。
原圖裡抽屜在外殼的左前下方, 這是斜畫相機把「比較前面」畫成「比較左下」, 抽屜和外殼其實是同一條軸。
- 外殼 (紅色套子): 寬 48、高 15、深 29。是一根前後通的管子:
  - 頂、底、左、右四面封住; 只有前後兩端開口。
  - 管子裡面是一個比抽屜大一格的方洞 (抽屜寬 36、高 10), 洞的內壁是深褐 (#5a4028)。
  - 頂面 = 原圖的紅頂蓋和中間黃色小臉貼紙。
  - 前端 (朝鏡頭) = 原圖: 紅色端面, 抽屜從洞裡伸出來把洞擋住; 抽屜右邊那條深色細縫是洞和抽屜之間的空隙。
  - 後端: 紅色端面 + 抽屜大小的方洞, 洞裡看得到深褐內壁, 深處是抽屜的淺棕後端。
  - 右側面 = 原圖那片深紅 (#7a1424)。左側面也是深紅, 中間一條細細的擦火條 (深褐 #5a4028, 2 格高)。
  - 外殼底板 1 格厚; 抽屜插在裡面那段坐在底板上 (比外面那段高 1 格, 看不到)。
- 抽屜 (內盒): 寬 36、高 10、長 40。前端在外殼前面 32 格, 後面 8 格還插在外殼的洞裡。
  - 頂面 = 原圖排滿的火柴 (紅色火柴頭在後、白色火柴棒往前), 插在套子裡那段頂面是火柴棒的米色。
  - 外壁全部是素的淺棕紙板: 前面原圖, 左右兩側棕色 (原圖右側那片), 後端淺棕面 + 棕色框。
- 一根火柴: 躺在桌上, 從抽屜右前方往右後方斜放, 火柴頭 (紅, 2 格) 在右後端。
- 外殼底部比原圖多 1 列 (貼地), 在 grow=1 的範圍內。
右邊界取到原圖右側面第一欄的中間 (x=62.5 / 40.5), 讓右側面的格子都落在原圖的深紅 / 棕色上, 不會轉出直條紋。
上色: 0° 看得到的面一律走原圖投影; 看不到的面照位置給色 (hidden 函式)。
補畫 90°: 外殼、抽屜的左上邊補成一條乾淨的邊。270°: 抽屜右上邊補成棕色邊。
已知: 右側面 (270°) 是原圖投影的深紅 / 棕, 轉到正對鏡頭時算圖會亮一階 (#8c3a45 / #b39267), 比 90° 的左側面淺一階。
  試過 270° 整片補畫: 不調 keep 會跟 0° 看得到的格子交錯成直條紋; keep=0.5 第 0 格會差 14%, 所以不補。"""
import math
import numpy as np
from parts import *
from paintkit import *

A_, B_, E_, F_, G_, H_, I_, J_ = '#7a1424', '#c8283c', '#3a2a1a', '#a07a50', '#e8d8b8', '#5a4028', '#f4ecd8', '#c8a878'
K, ZR = 12 / 29, 15.0
KW = dict(phi=20, nz=112, oblique=dict(k=K, kv=0.0, zref=ZR, fade=60))

ZDF, LD = 30.0, 40.0          # 抽屜前面 (離轉軸往前), 抽屜長 (後面 8 格插在外殼裡)
ZSF, DS = -2.0, 29.0          # 外殼前端, 外殼深


def geo(b):
    g = {}
    g['gnd'] = b.P(0, 75, ZDF)[1]                       # 桌面 (抽屜底在原圖第 74 列下緣)
    g['s_top'] = b.P(0, 50, ZSF)[1]                     # 外殼頂
    g['sx0'], g['sx1'] = b.P(14, 50, ZSF)[0], b.P(62.5, 50, ZSF)[0]
    g['d_top'] = b.P(0, 66, ZDF)[1]                     # 抽屜頂
    g['dx0'], g['dx1'] = b.P(4, 66, ZDF)[0], b.P(40.5, 66, ZDF)[0]
    Zc = b.Zc
    g['zsf'], g['zsb'] = Zc + ZSF, Zc + ZSF - DS
    g['zdf'], g['zdb'] = Zc + ZDF, Zc + ZDF - LD
    g['cx0'], g['cx1'] = g['dx0'] - 1, g['dx1'] + 1     # 外殼的洞: 比抽屜大一格
    g['cy0'] = g['d_top'] - 1
    return g


def build(b):
    g = geo(b)
    X, Y, Z = b.X, b.Yv, b.Z
    # ---------- 抽屜 ----------
    dv = (X >= g['dx0']) & (X < g['dx1']) & (Y >= g['d_top']) & (Y < g['gnd']) & (Z >= g['zdb']) & (Z < g['zdf'])
    dv &= ~((Z < g['zsf']) & (Y > g['gnd'] - 1))                                # 插在套子裡那段坐在套子的底板上 (看不到)

    def drawer_col(x, y, z, n):
        if y < g['d_top'] + 1:                                                   # 頂面
            if z < g['zsf'] + 1: return G_                                       # 插在套子裡那段: 火柴棒的米色
            if x < g['dx0'] + 2: return F_                                       # 左緣: 棕色邊
            return None                                                          # 原圖的火柴
        if x > g['dx1'] - 1: return None                                         # 右側: 原圖那片棕色
        if x < g['dx0'] + 1: return F_                                           # 左側: 素棕 (跟右側同色)
        if y > g['gnd'] - 1: return F_                                           # 底面
        if z > g['zdf'] - 1: return None                                         # 前面: 原圖
        # 後端: 淺棕面 + 一格棕框
        if (x > g['dx0'] + 1) and (x < g['dx1'] - 1) and (y > g['d_top'] + 1) and (y < g['gnd'] - 1):
            return J_
        return F_
    b.drawer = b.add('drawer', np.zeros(b.mask.shape, bool), dv, zc=b.Zc + ZDF - LD / 2, hidden=drawer_col)
    # ---------- 外殼: 前後通的管子 ----------
    outer = (X >= g['sx0']) & (X < g['sx1']) & (Y >= g['s_top']) & (Y < g['gnd']) & (Z >= g['zsb']) & (Z < g['zsf'])
    hole = (X >= g['cx0']) & (X < g['cx1']) & (Y >= g['cy0']) & (Y < g['gnd'] - 1)   # 底板一格厚
    sv = outer & ~hole

    def sleeve_col(x, y, z, n):
        """照位置決定是哪一面"""
        inner = (x > g['cx0'] - 1) and (x < g['cx1'] + 1) and (y > g['cy0'] - 1)   # 含底板 (一格厚, 朝上那面就是洞底)
        if inner: return H_                                                      # 洞的內壁: 深褐
        if x < g['sx0'] + 2 and y < g['s_top'] + 1: return A_                    # 頂面左緣: 一條乾淨的深紅邊
        if x < g['sx0'] + 1:                                                     # 左側: 深紅 + 中間一條細擦火條
            ym = (g['s_top'] + g['gnd']) / 2
            if abs(y - ym) < 1.1 and (z > g['zsb'] + 2) and (z < g['zsf'] - 2): return H_
            return A_
        if x > g['sx1'] - 1: return None                                         # 右側: 原圖那片深紅 (給別的色會跟 0° 看得到的格子交錯成直條紋)
        if y < g['s_top'] + 1: return None                                       # 頂面: 原圖 (貼紙)
        if y > g['gnd'] - 1: return A_                                           # 底面
        if z > g['zsf'] - 1: return None                                         # 前端: 原圖的紅
        return B_                                                                # 後端: 紅
    b.sleeve = b.add('sleeve', np.zeros(b.mask.shape, bool), sv, zc=b.Zc + ZSF - DS / 2, hidden=sleeve_col)
    b.set_outline(b.sleeve, A_); b.set_outline(b.drawer, F_)
    b.dropped = b.clip_to_sprite(grow=1)
    # ---------- 桌上的一根火柴 ----------
    yl = math.floor(g['gnd']) - 0.5                                             # 貼地那一層格子的中心
    pts = []
    for y in range(80, 71, -1):
        xs = [x for x in range(50, 80) if b.mask[y, x] and b.col.get((x, y)) == I_]
        if not xs: continue
        zo = (y + .5 - b.y0 - (yl - b.y0) * b.cp) / b.sp
        x3 = sum(xs) / len(xs) + .5 - K * (ZR - zo)
        pts.append((x3, yl, b.Zc + zo))
    zh = (72.0 - b.y0 - (yl - b.y0) * b.cp) / b.sp
    hx = 77.0 - K * (ZR - zh)
    pts.append((hx - 1.5, yl, b.Zc + zh))
    b.stick = b.wire(pts, I_, r=0.8)
    b.head = b.box3d((hx, yl - 0.5, b.Zc + zh), (2.0, 2.0, 2.0), color=B_)
    b.clip_to_sprite(grow=0, keep=(b.sleeve, b.drawer))


def left(tmpl, ctx):
    """90°: 外殼、抽屜的左上邊補成一條乾淨的邊"""
    a = A(tmpl)
    b = ctx['b']; g = geo(b)
    paint(a, A_, of_part(ctx, b.sleeve) & where3d(ctx, lambda X, Y, Z: (X < g['sx0'] + 1) & (Y < g['s_top'] + 1)))
    paint(a, F_, of_part(ctx, b.drawer) & where3d(ctx, lambda X, Y, Z: (X < g['dx0'] + 1) & (Y < g['d_top'] + 1)))
    return IMG(a)


def right(tmpl, ctx):
    """270°: 抽屜右上邊補成一條棕色邊 (不讓頂面的火柴色流下來); 右側面本身原圖投影就是整片深紅 / 棕, 不補 (補了會跟第 0 格看得到的格子交錯成條紋)"""
    a = A(tmpl)
    b = ctx['b']; g = geo(b)
    paint(a, F_, of_part(ctx, b.drawer) & where3d(ctx, lambda X, Y, Z: (X > g['dx1'] - 2) & (Y < g['d_top'] + 1)))
    return IMG(a)


VIEWS = {90: left, 270: right}
