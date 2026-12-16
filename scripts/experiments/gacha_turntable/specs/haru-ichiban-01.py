"""山丘上的櫻花樹 (春一番) — 立體轉盤規格。
樹冠原本跟著 inflate 一起鼓, 側面只剩一顆窄長蛋; 改成三顆前後錯開的橢球, 從側面看也是一團。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = {}

CROWN = {'#f0a0b8', '#c05078', '#f8c8d8', '#e07898'}


def build(b):
    # 這張圖的「最外圈描邊色」被判成樹冠的粉紅 (#c05078), 所以山丘最外圈的深綠外框沒有被換成裡面的綠,
    # 留在正面那層格子上, 轉到 90°/270° 時變成山丘正中間一條直的暗線。照引擎對外框的做法, 把山丘外框也換成裡面的顏色 (外框交給算圖描邊)
    from parts import fill_outline
    g = fill_outline(b.a, b.mask, '#1f5a2a')
    for k, h in g.items():
        if b.col.get(k) == '#1f5a2a' and h != '#1f5a2a': b.col[k] = h
    # 樹冠: 左、中、右三顆花團, 前後錯開 (左偏後、右偏前、中間居中再往後補一顆), 做大一點再修邊
    crown = (6, 10, 78, 41)
    b.ellipsoid3d(b.P(20, 30, -7), (13, 11, 13), region=crown, colors=CROWN, hidden='mirror')
    b.ellipsoid3d(b.P(43, 25, 0), (15, 13, 16), region=crown, colors=CROWN, hidden='mirror')
    b.ellipsoid3d(b.P(61, 28, 7), (15, 11, 13), region=crown, colors=CROWN, hidden='mirror')
    b.ellipsoid3d(b.P(42, 28, -14), (14, 10, 10), hidden=('plain', '#f0a0b8'))
    # 山丘: 底面切平的圓頂, 跟樹幹分開做 (原本整張 inflate + 鏡像, 側面中間有一條接縫, 背面底邊的描邊抓到粉紅)。
    # 肩膀比橢球平 (指數 2.7), 貼著原圖外框的內側, 0° 看不到的格子一律中綠, 亮暗交給算圖
    c = b.P(48, 95.5, 0)
    lx, ly, lz = b.X - c[0], b.Yv - c[1], b.Z - c[2]
    r = np.sqrt((lx / 46.3) ** 2 + (lz / 24.0) ** 2)
    vox = (r ** 2.7 + np.abs(ly / 29.3) ** 2.7 <= 1) & (ly <= 0)
    hill = b.add('hill', b.take((0, 66, 95, 95), HILL), vox, zc=c[2], hidden=('plain', '#5fc24a'))
    b.set_outline(hill, '#1f5a2a')
    b.take((0, 66, 95, 95), {'#1f5a2a'})   # 山丘外框像素: 認領但不長立體, 交給算圖的描邊 (不然 0° 的外框在側面會變成一條暗線)
    # 樹幹 (只認領左邊和樹冠旁, 不讓樹冠邊的零碎被當成風絲)
    b.inflate(region=[(0, 0, 71, 65), (72, 15, 77, 45)], k=0.8)
    # 風絲和花瓣: 錨點放在它們自己的中間、往前挪 24 格, 側面時落在樹冠旁邊而不是疊在樹冠、樹幹上
    b.small_bits(30, anchor=(82, 30), zoff=24)
    b.clip_to_sprite()
    _even_hill_sides(b, hill)


def _even_hill_sides(b, hill):
    """山丘左右兩端那一窄條: 0° 擦得到的格子引擎保留原圖色, 亮暗基準是 0° 的受光; 夾在它們之間、0° 被擋住的格子卻是 90°/270° 補畫的,
    亮暗基準是側面的受光。兩種基準交錯, 轉到側面就是一條淺色斑點直條。0° 看得到的格子不動 (第 0 格不變),
    只把被擋住的那些格子的亮暗基準照朝向從 0° 慢慢換到側面, 斑點就連成一片平順的草地綠。"""
    paint0 = b.paint

    def paint(*a, **k):
        m = paint0(*a, **k)
        if m is None or m.L0 is None: return m
        N = m.N
        ph = math.radians(b.phid)
        s0 = N[..., 1] * -math.sin(ph) + N[..., 2] * math.cos(ph)          # 朝 0° 相機的程度
        front = np.zeros(N.shape[:3], bool)
        for u, v, key in b.hit_pass(b.occ, 0, m.axis, m.vshift): front[key] = True
        w = np.clip(s0 / 0.3, 0, 1)                                         # 引擎「保留原圖」的門檻是 0.3
        L0f = lightness(b.cam_normals(N, 0))
        for d, sgn in ((270, 1), (90, -1)):
            Ls = lightness(b.cam_normals(N, d))
            hs = (b.occ == hill + 1) & (np.sign(N[..., 0]) == sgn) & (np.abs(N[..., 0]) > 0.3) & (s0 > 0)
            # 0° 看得到的格子: 亮暗基準往側面挪, 但最多 0.12 (算圖是 ×3.4 再四捨五入成階數, 挪不到半階, 第 0 格一格不變)
            kf = hs & front
            m.L0[kf] = (L0f + np.clip(Ls - L0f, -0.12, 0.12))[kf]
            Lk = L0f + np.clip(Ls - L0f, -0.12, 0.12)
            sel = hs & ~front
            m.L0[sel] = (w * Lk + (1 - w) * Ls)[sel]
        return m
    b.paint = paint


HILL = {'#5fc24a', '#8fd060', '#c8ec90', '#2f8f3a'}   # 外框深綠不認領: 交給算圖的描邊, 不然 0° 的外框會在側面變成一條暗線
HILL_Y = 67.0   # 立體 Y 從這裡往下是山丘


def hill_side(tmpl, ctx):
    """山丘側面、背面: 整片平塗中綠, 讓算圖的亮暗做出一顆完整的圓頂 (不留中間那條鏡像接縫)"""
    a = A(tmpl)
    m = where3d(ctx, lambda X, Y, Z: Y >= HILL_Y)
    paint(a, '#5fc24a', m)
    # 上緣一圈淺綠受光帶, 跟原圖正面的淺綠橢圓呼應
    paint(a, '#8fd060', m & where3d(ctx, lambda X, Y, Z: (Y >= HILL_Y + 3) & (Y < HILL_Y + 8)))
    return IMG(snap(a, ctx))


def hill_back(tmpl, ctx):
    a = A(hill_side(tmpl, ctx))
    # 背面幾條深綠草紋 (跟原圖正面右下那幾條同密度)
    m = where3d(ctx, lambda X, Y, Z: Y >= HILL_Y)
    for X0, X1, Yr in ((20, 32, 84.5), (28, 40, 85.5), (70, 78, 86.5)):
        paint(a, '#2f8f3a', m & where3d(ctx, lambda X, Y, Z, X0=X0, X1=X1, Yr=Yr: (abs(Y - Yr) < .6) & (X >= X0) & (X <= X1)))
    return IMG(snap(a, ctx))


VIEWS = {90: hill_side, 180: hill_back, 270: hill_side}
