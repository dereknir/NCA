"""汽車音響 (スローモーション) — 立體轉盤規格。方的"""
import math
from parts import *
from paintkit import *

D = 36                                    # 真實深度 (車用音響很深)
K, KV, ZR = 5 / D, 0.02, D / 2            # 原圖往後 36 格 → 往右偏 5 格; 頂面約 5.7 列 = D·(sin 8° + kv), 正面上緣才會落在第 34 列
KW = dict(phi=8, oblique=dict(k=K, kv=KV, zref=ZR, fade=60), keep=0.5)
DIG = []      # 浮字零件編號 (side 補畫要跳過它)


def geo(b):
    """機身範圍: 正面那片量原圖 (x 8..87, y 34..66)"""
    x0 = b.P(8, 50, ZR)[0]; x1 = b.P(88, 50, ZR)[0]
    top = b.P(50, 34.6, ZR)[1]; bot = b.P(50, 67, ZR)[1]
    return x0, x1, top, bot


def build(b):      # 汽車音響
    # 機身: 斜畫相機 + 真的盒子, 頂面 = 原圖斜畫的頂蓋, 右側 = 原圖右邊那條斜窄邊
    x0, x1, top, bot = geo(b); Zc = b.Zc
    vox = (b.X >= x0) & (b.X < x1) & (b.Yv >= top) & (b.Yv < bot) & (b.Z >= Zc - ZR) & (b.Z < Zc + ZR)
    b.body = b.add('body', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden=('plain', '#3a3a46'))
    b.set_light(b.body, 'own')     # 頂面: 0 度打到的格和沒打到的格亮暗一致, 不會一排排條紋、雜點
    # 顯示幕的字 (80.4) 做成凸出正面 1 格的浮字:
    # 1 格寬的筆畫在 45°/315° 會被壓到 0.7 格寬、掉欄變成像反字, 凸出後側面也會被看到, 筆畫保持完整
    zf = Zc + ZR
    lit = np.zeros((96, 96), bool)
    for y in range(38, 51):
        for x in range(14, 51):
            if b.a[y, x, 3] and tuple(b.a[y, x, :3]) == (0x8a, 0xb0, 0xff) and x < 42:   # 只有 80.4 四個字, 右邊訊號格不動
                lit[y, x] = True
    layer = (b.Z > zf) & (b.Z <= zf + 1)
    xs, ys = b.to_spr(b.X, b.Yv, b.Z)
    yi, xi = np.floor(ys).astype(int), np.floor(xs).astype(int)
    ok = layer & (yi >= 0) & (yi < 96) & (xi >= 0) & (xi < 96)
    vox = np.zeros_like(layer)
    vox[ok] = lit[yi[ok], xi[ok]]
    print('浮字格數', int(vox.sum()))
    pid = b.add('digits', np.zeros((96, 96), bool), vox, zc=zf,
          hidden=lambda X, Y, Z, n: '#8ab0ff')   # 浮字側面跟字同色: 斜看時是一排粗的亮字段, 不會被拆成像反字的碎筆畫
    DIG[:] = [pid]
    b.set_light(pid, 'own'); b.set_glow(pid, .6)     # 液晶字自己發光, 側面不會暗成灰條
    b.set_outline(pid, '#1a3aa0')     # 描邊用顯示幕底色, 不要在字旁邊冒出灰條
    b.dropped = b.clip_to_sprite(grow=1, keep=(pid,))
    print('修邊挖掉', b.dropped)


def back(tmpl, ctx):
    """背面: 金屬機殼 (灰色背板 + 黑框)、散熱孔、接線端子座、天線插孔、四角螺絲"""
    a = A(tmpl)
    bk = facing(ctx, (0, 0, -1))
    ys, xs = np.nonzero(bk)
    if not len(xs): return IMG(a)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    paint(a, '#24242c', bk)                                   # 機殼外框
    plate = np.zeros(bk.shape, bool); plate[y0 + 2:y1 - 1, x0 + 2:x1 - 1] = True
    paint(a, '#5a5a68', plate & bk)                           # 金屬背板
    # 四角螺絲
    for sx, sy in ((x0 + 4, y0 + 4), (x1 - 4, y0 + 4), (x0 + 4, y1 - 4), (x1 - 4, y1 - 4)):
        rect(a, sx - 1, sy - 1, sx, sy, '#8a8a98'); pixels(a, [(sx, sy)], '#3a3a46')
    # 散熱孔 (左半邊, 橫向長條)
    for i in range(5):
        y = y0 + 8 + i * 3
        rect(a, x0 + 9, y, x0 + 34, y, '#141418')
    # 接線端子座 (右下, 黑色塑膠座 + 兩排金屬針腳)
    cx0, cx1, cy0, cy1 = x1 - 30, x1 - 10, y1 - 14, y1 - 6
    rect(a, cx0, cy0, cx1, cy1, '#141418')
    for px in range(cx0 + 2, cx1 - 1, 2):
        pixels(a, [(px, cy0 + 2), (px, cy0 + 5)], '#8a8a98')
    # 天線插孔 (右上, 圓形)
    ax, ay = x1 - 18, y0 + 10
    ellipse(a, ax + .5, ay + .5, 3, 3, '#3a3a46'); ellipse(a, ax + .5, ay + .5, 1.5, 1.5, '#141418')
    # 保險絲座 (左下, 小長方塊)
    rect(a, x0 + 10, y1 - 11, x0 + 18, y1 - 7, '#3a3a46'); rect(a, x0 + 12, y1 - 10, x0 + 16, y1 - 8, '#3a6af0')
    snap(a, ctx)
    return IMG(a)


def side(tmpl, ctx):
    """左右側: 近黑機殼 (同原圖右側窄邊), 一排固定孔、一條下緣接縫"""
    a = A(tmpl)
    b = ctx['b']; x0_, x1_, top_, bot_ = geo(b)
    body = of_part(ctx, b.body) & where3d(ctx, lambda X, Y, Z: Y > top_ + 0.2)
    for fn in (lambda X, Y, Z: X < x0_ + 1, lambda X, Y, Z: X > x1_ - 1):   # 用立體位置選側牆 (facing 會漏掉邊緣那幾排)
        sd = body & where3d(ctx, fn)
        for d in DIG: sd &= ~of_part(ctx, d)          # 浮字的側面不塗機殼色
        ys, xs = np.nonzero(sd)
        if not len(xs): continue
        x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
        paint(a, '#141418', sd)        # 跟原圖右側那條斜窄邊同色 (近黑), 第 0 格的窄邊不會冒出一條條直紋
        my = (y0 + y1) // 2
        for px in range(x0 + 3, x1 - 2, 4):
            rect(a, px, my - 1, px + 1, my, '#3a3a46')     # 固定孔 (金屬灰)
        rect(a, x0 + 2, y1 - 5, x1 - 2, y1 - 5, '#24242c')
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: side, 180: back, 270: side}
