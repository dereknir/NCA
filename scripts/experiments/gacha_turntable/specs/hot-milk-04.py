"""馬克杯 (ホットミルク) — 立體轉盤規格。

實體: 深灰藍色的圓筒馬克杯, 直立放在地上, 裝滿熱牛奶, 右邊一個 D 形把手, 上面冒熱氣。
- 杯身: 半徑 23 的直圓筒 (原圖 x 22..67), 杯口一圈 2 格厚的杯緣, 裡面牛奶幾乎滿到杯口。
- 杯底: 比杯身寬一點的圓座 (原圖 x 20..71), 杯身跟杯座交界有一圈深色接縫。
- 把手: D 形的環, 截面約 3.5 (環的方向) × 5.5 (前後, 往後多長一點) 格的實心條; 背面 (朝右後方, 背光) 在 180 度補畫成暗線色, 270 度看是有寬度的深色把手。原圖把手的根部 (x 63..67 那幾條弧線) 疊在杯身上,
  代表把手朝鏡頭轉了約 25 度, 所以把手平面也照這樣斜放: 根部那幾格在第 0 格是把手自己的格子, 不會留在杯身上變條紋。
  把手正對鏡頭 (約 295 度) 時是一根實心的直條, 環的內側一圈用暗線色 (內側陰影)。
- 熱氣: 氣體從哪邊看都一樣, 做成永遠朝鏡頭的 billboard。
- 背面、側面: 補畫 90/180/270, 杯身、杯座、把手塗素的深灰藍, 只留杯身跟杯座交界那圈深色接縫; 頂面牛奶照原圖。
  (0 度看得到的前半圈固定是原圖, 所以原圖左邊那條亮光、右邊那條暗線會跟著杯子轉到側面。)
- 原圖的那條亮光 (x 27) 只留在正面那一段 (0 度看得到、朝前的格子引擎固定保留原圖), 側面、背面不複製。
- 修邊: 杯座照原圖輪廓修 (grow=0); 杯身、牛奶不修 (修了杯緣會有缺口); 把手 grow=1。
2026-12-16 修: 補畫只塗原色、不再整張 snap (整張 snap 會把受光的杯身換成亮光色, 轉開變成一條條淡直線);
  杯身、杯座朝前半圈的 hidden 回傳 None (照原圖投影, 亮暗基準跟 0 度保留的格子一致, 不會一格亮一格暗);
  16 邊形轉半格 (11.25 度), 杯把前後 4 格厚、90/180/270 整個塗暗線色, 270 度是一條有寬度的深色把手; 接縫只塗朝後半圈。
相機: 原圖杯口橢圓高約 8.5 格 / 寬 46 → 往下看約 11 度。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=11)

BODY, LINE = '#4a5e72', '#3a4a5a'
MILK = '#f4f0e8'
G = {}                                              # build 算好的零件編號、高度, 給補畫用


def build(b):
    ax = 45.0
    Xc, Yrim, Zc = b.P(ax, 40.5, 0)
    Ybot = b.P(ax, 83.5, 23)[1]                     # 杯身底 (正面杯身最下緣在第 83 列)
    Yfoot = b.P(ax + 1, 90.5, 26)[1]                  # 杯座底
    r = np.hypot(b.X - Xc, b.Z - Zc)
    Y = b.Yv

    # 熱氣 (先認領, 不讓杯身吃到)
    b.billboard((0, 0, 95, 35), anchor=(ax, 40))

    # 牛奶面: 幾乎滿到杯口
    milk = (r <= 21.0) & (Y >= Yrim) & (Y < Yrim + 2.0)
    pm = b.add('milk', np.zeros((96, 96), bool), milk, zc=Zc, hidden=('plain', MILK))

    # 杯身: 圓筒, 上面挖開到牛奶面
    # 杯身用 16 邊形 (一面正對鏡頭、一面正對左右), 每一面平的: 正圓的格子階梯會讓法向量一欄一欄抖, 轉開以後變成一條條亮線
    th = np.radians(np.arange(16) * 22.5 + 11.25)
    rp = np.max([(b.X - Xc) * np.cos(t) + (b.Z - Zc) * np.sin(t) for t in th], axis=0)
    wall = (rp <= 23.0) & (Y >= Yrim - 0.5) & (Y <= Ybot) & ~((r <= 21.0) & (Y < Yrim))

    sp_, cp_ = math.sin(math.radians(11)), math.cos(math.radians(11))
    def front(n): return -n[1] * sp_ + n[2] * cp_ > -0.05
    # 朝前半圈 (0 度看得到那半邊) 回傳 None: 照原圖投影, 亮暗基準跟 0 度保留原圖的格子一樣, 轉開以後才不會一格亮一格暗變成直條紋
    def cup_hidden(X, Yy, Z, n):
        if front(n): return None
        if abs(Yy - Ybot) < 1.0: return LINE        # 杯身跟杯座的接縫
        return BODY
    pc = b.add('cup', b.take((20, 36, 67, 95)), wall, zc=Zc, hidden=cup_hidden)

    # 杯座
    rf = np.hypot(b.X - Xc - 1, b.Z - Zc)          # 杯座原圖偏右一格 (x 20..71)
    foot = (rf <= 23.0 + 3.0 * np.clip((Y - Ybot) / (Yfoot - Ybot), 0, 1) ** 2) & (Y > Ybot) & (Y <= Yfoot)   # 往下張開的杯座, 上緣跟杯身一樣寬
    pf = b.add('foot', np.zeros((96, 96), bool), foot, zc=Zc, hidden=lambda X, Yy, Z, n: None if front(n) else BODY)

    # 把手: 斜放的 D 形環。u = 從轉軸往把手方向 (朝右、往前轉 YAW 度), w = 跟它垂直的水平方向 (環的厚度)
    YAW = 25.0
    ca, sa = math.cos(math.radians(YAW)), math.sin(math.radians(YAW))
    dx, dz = b.X - Xc, b.Z - Zc
    u = dx * ca + dz * sa
    w = -dx * sa + dz * ca
    Yh = b.P(73, 61.0, 12)[1]                       # 把手中心高度 (原圖把手 y 50..73)
    uc = 23.0                                       # D 形: 半個橢圓, 圓心在杯身表面 (把手兩端插進杯身)
    ru, ry, tk = (80.5 - ax) / ca - uc, 11.5, 2.4   # 外緣在原圖 x 80.5、y 50..73; 環的粗細 tk
    e_out = ((u - uc) / ru) ** 2 + ((Y - Yh) / ry) ** 2 <= 1
    e_in = ((u - uc) / (ru - tk / ca)) ** 2 + ((Y - Yh) / (ry - tk)) ** 2 <= 1
    hv = e_out & ~e_in & (w <= 2.0) & (w >= -2.0)     # 前後 5.5 格厚的實心條 (往後多一點, 270 度看得到把手的寬度)
    hv &= ~(r <= 22.5)                               # 不要長進杯身裡

    def handle_hidden(X, Yy, Z, n):
        uu = (X - Xc) * ca + (Z - Zc) * sa
        k = ((uu - uc) / ru) ** 2 + ((Yy - Yh) / ry) ** 2
        if k < 0.78: return LINE                    # 環的內側那一圈: 暗線色 (內側陰影)
        return BODY
    ph = b.add('handle', b.take((63, 48, 85, 76)), hv, zc=Zc, hidden=handle_hidden)
    G.update(Xc=Xc, Zc=Zc, ca=ca, sa=sa)

    b.clip_to_sprite(grow=0, keep=(pm, pc, ph))      # 杯座照原圖輪廓修乾淨 (不然側邊會多一格)
    b.clip_to_sprite(grow=1, keep=(pm, pc))          # 杯身、牛奶本身就是照原圖量的圓筒, 不修 (修了杯緣會被啃出缺口); 只修把手
    G.update(cup=pc, foot=pf, handle=ph, Ybot=Ybot)


def side(tmpl, ctx):
    """左右、背面: 杯身、杯座、把手都是素的深灰藍 (正面那條亮光和暗線是光照, 不跟著轉); 只留杯身跟杯座交界那圈深色接縫。頂面 (杯緣、牛奶) 不動"""
    a = A(tmpl)
    h = hits(ctx)
    wall = of_part(ctx, G['cup'], G['foot']) & (h['N'][..., 1] > -0.6) & (h['N'][..., 2] < -0.05)
    paint(a, BODY, wall)
    hd = of_part(ctx, G['handle'])
    paint(a, BODY, hd)
    if ctx['deg'] in (180, 270):
        # 把手背面 (朝右後方) 在背光那側: 整面暗線色。0 度看得到的把手外緣本來就是原圖的暗外框,
        # 所以轉到 270 度杯把正對鏡頭時, 外緣 + 背面兩條都暗, 是一個有寬度的深色把手, 不會只剩一條淡線
        paint(a, LINE, hd)
    # 把手跟杯身分開: 把手靠右 (背光那側) 的一欄、和把手壓在杯身上的下緣用暗線色
    edge_r = hd & ~np.roll(hd, -1, 1)
    edge_b = hd & ~np.roll(hd, -1, 0)
    paint(a, LINE, (edge_r | edge_b) & erode(sil(a)))
    paint(a, LINE, of_part(ctx, G['cup']) & where3d(ctx, lambda X, Y, Z: np.abs(Y - G['Ybot']) < 1.0) & (h['N'][..., 1] > -0.6) & (h['N'][..., 2] < -0.05))
    # 不呼叫 snap: 上面都是用原圖的平塗色畫的; 對整張 snap 會把底圖算好的亮暗色 (受光的杯身) 換成原圖那條亮光色,
    # 整片變成補畫格子, 轉開以後就是一條條淡色直線
    return IMG(a)


VIEWS = {90: side, 180: side, 270: side}
