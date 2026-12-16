"""紅色復古電視 (weekly) — 立體轉盤規格。方的
真實的樣子: 70 年代太空時代的小映像管電視, 紅色塑膠殼, 放在一個深褐色的橢圓腳座上。
- 原圖是正對著平視畫的 (看不到頂面、側面), 所以用斜畫相機 k=0, kv=-sin φ: 正面那一刻深度不影響畫面位置,
  頂面不會冒出來, 第 0 格跟原圖一格不差; 轉開以後 φ 照常往下看, 看得到頂面。
- 機身 (寬 76、高 61, 共深 46):
  * 前框: 原圖的輪廓 (切角的圓弧方形) 往後長 22 格, 修邊用原圖輪廓, 所以從側面看前段是一整塊方正的紅殼。
  * 後殼: 從前框後面開始, 往後 24 格逐漸收窄的圓弧大肚子 (映像管的後殼), 左右各收 10 格、頂收 13 格、底收 3 格,
    截面是圓角很大的超橢圓 (太空時代的圓弧感)。前框跟後殼交界有一圈內縮的接縫。
- 背面 (180°): 後殼平的後蓋 (前框背面那圈紅殼在外圍), 上半兩排散熱長孔, 四角螺絲, 右下一張無字的米色貼標, 下方中間電線出口 (深色護套)。
- 左右側 (90°/270°): 前框側面素紅, 後緣一條深紅接縫 (前框與後殼交界); 後殼側面中段一排直的短散熱孔。
  原圖左右緣 1–2 格的鼓邊跟著前框往後長, 側面看是一條細的飾條。
- 頂面: 紅殼, 後殼頂上一排橫的散熱孔 (補畫拿不到頂面, 用 hidden 函式設計)。
- 描邊: 機身固定用原圖的深紅外框色, 腳座用黑色, 第 0 格機身底邊跟腳座交界才不會抓錯色。
- 旋鈕: 原圖兩顆黑旋鈕做成凸出正面 2 格的小圓柱, 側面看得到厚度。
- 腳座: 橢圓台, 上窄下寬 (原圖的梯形), 前後也有深度, 每個角度都在電視底下; 底緣一圈深色 (原圖第 88 列那條線)。
- 電線: 從背面下方出來, 垂到桌面, 往後拖在桌上。0° 時整條被腳座和機身擋住。"""
import math
import numpy as np
from parts import *
from paintkit import *

RED, DRED, LINE, HI = '#c02030', '#8a1420', '#5a0a10', '#e04858'
FOOT, DARK, KNOB, CREAM, TAN = '#5a3a28', '#1e1e24', '#2e2e36', '#f0e8dc', '#c8bca8'
PHI = 10
ZF = 24.0                     # 正面離轉軸往前幾格
ZJ = 2.0                      # 前框後緣 (= 後殼開始)
ZB = -22.0                    # 後蓋
KW = dict(phi=PHI, oblique=dict(k=0, kv=-math.sin(math.radians(PHI)), zref=ZF, fade=60), smooth=5)
P_ = {}


def geo(b):
    """機身前框的立體範圍 (從原圖量): x 11..86, y 22..82; 腳座 y 83..88"""
    xl = b.P(11, 50, ZF)[0]; xr = b.P(87, 50, ZF)[0]
    yt = b.P(50, 22, ZF)[1]; yb = b.P(50, 83, ZF)[1]; yg = b.P(50, 89, ZF)[1]
    return xl, xr, yt, yb, yg


def rear_sec(b, Z):
    """後殼在深度 Z 的截面: 中心、半寬、半高、超橢圓次方"""
    xl, xr, yt, yb, yg = geo(b)
    t = np.clip((b.Zc + ZJ - Z) / (ZJ - ZB), 0, 1)
    cx = (xl + xr) / 2
    hx = (xr - xl) / 2 * 0.95 - 10 * t
    top = yt + 1.5 + 13 * t; bot = yb - 0.5 - 3 * t
    return cx, (top + bot) / 2, hx, (bot - top) / 2, 5.0 - 1.5 * t


def body_hidden(b):
    xl, xr, yt, yb, yg = geo(b)
    def f(X, Y, Z, n):
        zr = Z - b.Zc
        # 後殼頂上的散熱孔: 朝上的面, 深度中段, 每 3 格一條橫孔
        if n[2] > .6 and zr > ZF - 1.5: return None          # 正面照原圖
        if n[1] < -0.6 and ZB + 6 < zr < ZJ - 4 and abs(X - (xl + xr) / 2) < 18 and int(math.floor(zr)) % 3 == 0:
            return DRED
        return RED
    return f


def build(b):      # 紅色復古電視 + 腳座
    xl, xr, yt, yb, yg = geo(b)
    Zc = b.Zc
    X, Y, Z = b.X, b.Yv, b.Z
    xs, ys = b.to_spr(X, Y, Z)                     # 每格在正面那一刻落在原圖哪一格 (斜畫相機讓它跟深度無關)
    yi = np.floor(ys).astype(int); xi = np.floor(xs).astype(int)
    # 前框: 原圖第 22..82 列的輪廓往後長 (左右的鼓邊也一起長)
    inm = b.mask[np.clip(yi, 0, 95), np.clip(xi, 0, 95)] & (xi >= 0) & (xi < 96)
    front = inm & (yi >= 22) & (yi <= 82) & (Z >= Zc + ZJ) & (Z < Zc + ZF)
    # 後殼: 往後收窄的圓弧大肚子
    cx, cy, hx, hy, ne = rear_sec(b, Z)
    rear = (np.abs((X - cx) / hx) ** ne + np.abs((Y - cy) / hy) ** ne <= 1) & (Z >= Zc + ZB) & (Z < Zc + ZJ) & (yi <= 82)
    b.body = b.add('body', np.zeros(b.mask.shape, bool), front | rear, zc=Zc, hidden=body_hidden(b))
    b.set_light(b.body, 'own'); b.set_outline(b.body, LINE)     # 機身外框 = 原圖深紅外框 (底邊靠腳座那段不會抓到腳座的黑線)
    # 腳座: 原圖第 83..88 列那塊梯形 (含外框) 每一列的寬, 前後是橢圓 (深 18→26)
    lo = np.full(96, 99.0); hi = np.full(96, -1.0)
    for y in range(83, 89):
        row = np.nonzero(b.mask[y, 30:70])[0] + 30
        lo[y], hi[y] = row.min(), row.max() + 1
    yy = np.clip(yi, 0, 95)
    fl, fh = lo[yy], hi[yy]
    fcx = (fl + fh) / 2; ax = np.maximum((fh - fl) / 2, .5)
    u = np.clip((yi - 83) / 5, 0, 1)
    az = 9 + 4 * u
    foot = (yi >= 83) & (yi <= 88) & (((xs - fcx) / ax) ** 2 + ((Z - (Zc + 1)) / az) ** 2 <= 1)
    b.foot = b.add('foot', np.zeros(b.mask.shape, bool), foot, zc=Zc,
                   hidden=lambda X, Y, Z, n: None if n[2] > .6 else (DARK if Y > yg - 1.2 else FOOT))
    b.set_light(b.foot, 'own'); b.set_outline(b.foot, DARK)
    fcx = (lo[85] + hi[85]) / 2
    # 旋鈕: 凸出正面 2 格的小圓柱
    knobs = []
    for ky in (42.5, 54.5):
        p0 = b.P(70.5, ky, ZF - 0.5); p1 = b.P(70.5, ky, ZF + 2.0)
        knobs.append(b.cyl3d(p0, p1, 4.3, color=KNOB))
    P_['knobs'] = knobs
    b.dropped = b.clip_to_sprite(grow=1, keep=tuple(knobs))
    print('修邊挖掉', b.dropped)
    # 電線: 背面下方中間偏右出來, 垂到桌面, 往後拖
    ex = int(math.floor(fcx + 6)); ey = int(math.floor(yb - 8)); zb = int(math.floor(Zc + ZB))
    yc = int(math.floor(yg)) - 1
    path = [(ex, ey, zb - 1), (ex, ey, zb - 2), (ex, ey + 2, zb - 3), (ex, yc, zb - 3)]
    x, z = ex, zb - 3
    for i in range(14):
        z -= 1
        if i in (3, 4, 9): x += 1
        if i in (6, 7, 12): x -= 1
        path.append((x, yc, z))
    b.cord = b.wire(path, DARK)
    P_['cx'] = ex


def back(tmpl, ctx):
    """背面: 後蓋紅殼, 上半兩排散熱長孔, 四角螺絲, 右下無字貼標, 電線出口護套"""
    a = A(tmpl)
    b = ctx['b']; Zc = b.Zc
    lid = of_part(ctx, b.body) & where3d(ctx, lambda X, Y, Z: Z < Zc + ZB + 1.2)
    ys, xs = np.nonzero(lid)
    if not len(xs): return IMG(a)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    paint(a, RED, lid)
    mx = (x0 + x1) // 2
    # 散熱孔: 兩排, 每排 7 條直的短孔
    for row in (y0 + 6, y0 + 13):
        for i in range(-3, 4):
            px = mx + i * 4
            rect(a, px, row, px, row + 4, DRED)
    # 螺絲
    for sx, sy in ((x0 + 5, y0 + 4), (x1 - 5, y0 + 4), (x0 + 5, y1 - 4), (x1 - 5, y1 - 4)):
        pixels(a, [(sx, sy)], LINE)
    # 貼標 (無字)
    rect(a, x1 - 18, y1 - 14, x1 - 9, y1 - 8, CREAM)
    rect(a, x1 - 17, y1 - 12, x1 - 10, y1 - 12, TAN)
    rect(a, x1 - 17, y1 - 10, x1 - 12, y1 - 10, TAN)
    snap(a, ctx)
    return IMG(a)


def side(tmpl, ctx):
    """左右側: 前框側面紅殼 + 交界接縫, 後殼側面一排短散熱孔"""
    a = A(tmpl)
    b = ctx['b']; Zc = b.Zc
    xl, xr, yt, yb, yg = geo(b)
    body = of_part(ctx, b.body)
    for d in P_.get('knobs', ()): body &= ~of_part(ctx, d)
    paint(a, RED, body)
    seam = body & where3d(ctx, lambda X, Y, Z: (Z >= Zc + ZJ) & (Z < Zc + ZJ + 1))
    paint(a, DRED, seam)
    # 後殼側面的散熱孔: 深度中段, 機身半高附近
    cy = (yt + yb) / 2
    vent = body & where3d(ctx, lambda X, Y, Z: (Z < Zc + ZJ - 5) & (Z > Zc + ZB + 5) & (np.abs(Y - cy) < 6)
                          & (np.floor(Z - Zc) % 3 == 0))
    paint(a, DRED, vent)
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: side, 180: back, 270: side}
