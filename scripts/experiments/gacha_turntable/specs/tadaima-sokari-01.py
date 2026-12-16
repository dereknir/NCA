"""三腳架望遠鏡 (ただいまそかり) — 立體轉盤規格。重做: 全部用立體零件組, 最後 clip_to_sprite(grow=0) 修邊。

實體設計 (原圖是側面略俯視, phi=10):
- 主鏡筒: 黑色長圓筒, 軸線在原圖是 y = -0.5x + 62.25 (左下往右上), 實際上鏡頭那端也稍微朝鏡頭 (後端 zoff -11 → 前端 +11),
  所以正面時看得到鏡頭那面藍色鏡片的一小片橢圓。兩段: 後段細 (半徑 4.6)、前段遮光罩粗 (半徑 6.2), 交界一圈近黑接縫。
  鏡筒上兩個淺灰固定環 (原圖那兩條 f 色斜帶), 整圈繞一周, 所以背面、側面也看得到。
- 鏡頭: 前端一片內縮的藍色鏡片 (自己發光), 外圈黑框; 轉到 270° 附近時正對著看得到整片藍圓。
- 目鏡: 後端同軸的小圓筒 (深灰), 末端近黑。
- 尋星鏡: 主鏡筒正上方平行的一根細筒 (半徑 2.2), 用兩個淺灰小支架接在主鏡筒上。
- 雲台: 鏡筒下方的深灰方塊 (10×7×9), 底下接三腳架頂的小圓盤。
- 三腳架: 三隻灰色細管腳 (半徑 1.8) 從雲台底下往三個方向張開 ——
  中間那隻往前 (腳尖 zoff +16, 原圖最低的那個腳尖), 左腳往左後 (zoff -1), 右腳往右後 (zoff -13);
  三個腳尖在同一個地面高度, 各一顆黑色橡膠腳套。
- 調焦旋鈕: 鏡筒後段底下往左右 (Z) 伸出的淺灰短棒。
- 上色: 鏡筒各段用 hidden 函式照軸向位置分色 (黑筒身、近黑接縫和前端框、淺灰固定環), set_light('own') 讓背面維持黑色;
  鏡片 set_light('own') + 弱發光, 270° 補畫成平塗藍鏡片 + 一點反光 + 右下深藍 (keep=0.6 讓鏡面交給補畫)。
- 置物盤: 三隻腳中段 (原圖第 70 列) 一片三角形的深灰托盤, 三個角接在三隻腳上, 所以從上面、側面看都是一個三角形。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=10, keep=0.6)

A_, C_, D_, F_, B_, G_ = '#2a2a34', '#141418', '#4a4a58', '#8a8a98', '#5a5a68', '#4a7ab0'
G = {}


def axis_pt(b, x, zo):
    """主鏡筒軸線在原圖 x 欄那一點 (zo = 那裡離轉軸往前幾格)"""
    return np.array(b.P(x, -0.5 * x + 63.1, zo))


def zo_at(x):
    """鏡筒軸線在 x 欄的深度: 後端 (x 17.7) -11 → 前端 (x 79.4) +11"""
    return -11 + 22 * (x - 17.7) / 61.7


def build(b):
    # ---- 鏡筒軸 ----
    xr, xs, xf, xe = 21.7, 61.5, 79.6, 17.2          # 後段起點、粗細交界、前端、目鏡末端
    P0 = axis_pt(b, xe, zo_at(xe)); P1 = axis_pt(b, xf, zo_at(xf))
    u = (P1 - P0) / np.linalg.norm(P1 - P0)
    G['P0'], G['u'] = P0, u
    s_of = lambda x: float((axis_pt(b, x, zo_at(x)) - P0) @ u)
    G['s_rear'], G['s_step'], G['s_front'] = s_of(xr), s_of(xs), s_of(xf)
    G['rings'] = [s_of(51.5), s_of(39.8)]           # 兩個固定環 (原圖兩條 f 色斜帶跟軸線交會處)

    def axial(X, Y, Z):
        p = np.array([X, Y, Z]) - P0
        s = float(p @ u); rho = float(np.linalg.norm(p - s * u))
        return s, rho

    # 鏡片 (先放, 主鏡筒前端的格子讓給它)
    lens = b.cyl3d(tuple(axis_pt(b, xf, zo_at(xf)) - u * 1.6), tuple(axis_pt(b, xf, zo_at(xf)) - u * 0.2), 4.4, color=G_)
    b.set_glow(lens, .2); b.set_light(lens, 'own'); b.set_outline(lens, C_); G['lens'] = lens

    def tube_col(X, Y, Z, n):
        s, rho = axial(X, Y, Z)
        if s > G['s_front'] - 1.0: return C_                       # 前端外框
        for sr in G['rings']:
            if abs(s - sr) < 1.2: return F_                        # 固定環
        if abs(s - G['s_step']) < 0.9: return C_                   # 粗細交界接縫
        return A_
    front = b.cyl3d(tuple(axis_pt(b, xs, zo_at(xs))), tuple(axis_pt(b, xf, zo_at(xf))), 6.35, hidden=tube_col)
    rear = b.cyl3d(tuple(axis_pt(b, xr, zo_at(xr))), tuple(axis_pt(b, xs + .5, zo_at(xs + .5))), 4.8, hidden=tube_col)
    # 固定環本身稍微凸出一點
    rings = []
    for xx in (51.5, 39.8):
        c = axis_pt(b, xx, zo_at(xx))
        rings.append(b.cyl3d(tuple(c - u * 1.1), tuple(c + u * 1.1), 5.3, color=F_))

    def eye_col(X, Y, Z, n):
        s, rho = axial(X, Y, Z)
        return C_ if s < 1.0 else D_
    e0 = np.array(b.P(xe, -0.5 * xe + 63.5, zo_at(xe))); e1 = np.array(b.P(xr + .3, -0.5 * (xr + .3) + 63.5, zo_at(xr + .3)))
    eye = b.cyl3d(tuple(e0), tuple(e1), 2.8, hidden=eye_col)
    # 調焦旋鈕: 鏡筒後段底下, 往左右 (Z) 兩邊伸出的淺灰短棒 (原圖第 53-54 列那兩格淺灰)
    kc = b.P(27.0, 54.0, zo_at(27.0))
    knob = b.cyl3d((kc[0], kc[1], kc[2] - 5.5), (kc[0], kc[1], kc[2] + 5.5), 1.3, color=F_)

    # 尋星鏡: 軸線 y = -0.5x + 54, x 41..56, 跟主鏡筒平行
    f0 = np.array(b.P(41.0, -0.5 * 41.0 + 54.5, zo_at(41.0))); f1 = np.array(b.P(56.0, -0.5 * 56.0 + 54.5, zo_at(56.0)))
    finder = b.cyl3d(tuple(f0), tuple(f1), 2.6, hidden=lambda X, Y, Z, n: C_ if float((np.array([X, Y, Z]) - f0) @ u) < 0.8 else D_)
    for xx in (44.5, 52.0):                                         # 兩個支架
        top = np.array(b.P(xx, -0.5 * xx + 54.5, zo_at(xx))); bot = axis_pt(b, xx, zo_at(xx))
        b.cyl3d(tuple(top), tuple(bot), 1.3, color=F_)

    # ---- 雲台 ----
    mc = b.P(47.5, 46.0, 0)
    mount = b.box3d(mc, (10, 8, 9), color=D_)
    hub = b.cyl3d(b.P(46.8, 48.5, 0), b.P(46.8, 52.5, 0), 4.0, color=D_)

    # ---- 三腳架 ----
    sp = b.sp
    Yg = b.P(46.5, 91.5, 16)[1]                                     # 地面上的腳尖高度 (前腳)
    def foot(x, y_img):
        """腳尖在原圖 (x, y_img); 回傳同一個地面高度的深度"""
        zo = 16 - (91.5 - y_img) / sp
        return np.array(b.P(x, y_img, zo))
    tops = [np.array(b.P(45.0, 50.5, 0)), np.array(b.P(46.5, 50.5, 0)), np.array(b.P(48.3, 50.5, 0))]
    feet = [foot(26.7, 88.5), foot(46.5, 91.5), foot(66.8, 86.5)]
    for F in feet: F[1] = Yg
    G['feet'] = feet
    legs = []
    for T, F in zip(tops, feet):
        legs.append(b.cyl3d(tuple(T), tuple(F), 2.2, color=B_))
        b.ellipsoid3d((F[0], F[1], F[2]), (2.8, 1.8, 2.8), color=A_)

    # ---- 置物盤: 三隻腳在同一高度的點連成三角形 ----
    Tl, Fl = tops[0], feet[0]
    # 左腳在原圖第 70.5 列的那一點的高度
    tt = np.linspace(0, 1, 400)
    pts = Tl[None] + tt[:, None] * (Fl - Tl)[None]
    ys_img = b.y0 + (pts[:, 1] - b.y0) * b.cp + (pts[:, 2] - b.Zc) * sp
    Yt = pts[np.argmin(abs(ys_img - 70.5)), 1]
    corners = []
    for T, F in zip(tops, feet):
        t = (Yt - T[1]) / (F[1] - T[1]); corners.append(T + t * (F - T))
    (ax_, _, az), (bx_, _, bz), (cx_, _, cz) = corners
    X, Yv, Z = b.X, b.Yv, b.Z
    def side(px, pz, qx, qz, rx, rz):
        return ((qx - px) * (Z - pz) - (qz - pz) * (X - px)) * ((qx - px) * (rz - pz) - (qz - pz) * (rx - px)) >= 0
    tri = side(ax_, az, bx_, bz, cx_, cz) & side(bx_, bz, cx_, cz, ax_, az) & side(cx_, cz, ax_, az, bx_, bz)
    vox = tri & (Yv >= Yt - 1.2) & (Yv <= Yt + 0.6)
    tray = b.add('tray', np.zeros(b.mask.shape, bool), vox, zc=float(np.mean([az, bz, cz])),
                 hidden=lambda X, Y, Z, n: F_ if n[1] < -0.5 else D_)
    G['tray'] = tray
    for pid in (front, rear, eye, finder, knob, *rings):
        b.set_light(pid, 'own')     # 鏡筒背面、頂面維持黑色, 不會被打亮成灰色
    dropped = b.clip_to_sprite(grow=0)
    print('修邊挖掉', dropped)


def lens_view(tmpl, ctx):
    """270°: 鏡頭正對過來 —— 整片平塗藍色鏡片, 左上一點反光, 右下一彎深藍 (不讓原圖斜看的細節在鏡面上散成雜點)"""
    a = A(tmpl)
    m = of_part(ctx, G['lens'])
    ys, xs = np.nonzero(m)
    if not len(xs): return IMG(a)
    cx, cy = (xs.min() + xs.max() + 1) / 2, (ys.min() + ys.max() + 1) / 2
    rx, ry = (xs.max() - xs.min() + 1) / 2, (ys.max() - ys.min() + 1) / 2
    paint(a, '#4a7ab0', m)
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    cres = m & ((((xx + .5 - cx + 1.2) / rx) ** 2 + ((yy + .5 - cy + 1.2) / ry) ** 2) > 1)
    paint(a, '#2a4a8a', cres)                                   # 右下深藍
    hx, hy = int(cx - rx * .45), int(cy - ry * .45)
    pixels(a, [(hx, hy), (hx + 1, hy)], '#a8d0f0')              # 反光
    pixels(a, [(hx, hy + 1)], '#a8d0f0')
    snap(a, ctx, m)
    return IMG(a)


VIEWS = {270: lens_view}
