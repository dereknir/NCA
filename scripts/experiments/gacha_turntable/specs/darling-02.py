"""床與背對的枕邊 (ダーリン) — 立體轉盤規格。方的
原圖是單人床的正側面平視 (看不到床面): 左邊高的床頭板、右邊矮的床尾板、木床架, 床墊上左邊一顆白枕頭,
右邊被子隆起一個側躺的人 (背對鏡頭), 只露出一點後腦勺的頭髮。
做法: 斜畫相機 k=0、kv=-sin φ —— 正面那一刻是純正側面 (床面、頂面都看不到, 跟原圖一樣), 轉開以後變回往下看 20° 的相機,
看得到床面、被子的隆起和枕頭。全部用真的立體零件做, 最後 clip_to_sprite(grow=1) 修邊。
實體 (X 是床長方向, Z 是床寬方向, 床寬 44 格 ≈ 床長 86 格的一半, 單人床的比例):
- 床頭板 (x 4..11): 兩根 8 格粗的方柱 (前後兩端) 立到第 30 列, 柱子之間是一片 4 格厚、內縮的木板, 頂比柱子低 3 列,
  下緣停在床架底 (第 84 列), 柱子再往下伸成床腳。外側 (90°) 看是兩根柱子夾一片有內框線的木板; 內側 (朝床) 同樣設計。
  柱子每一面都有原圖那條亮木色 (#a07a50) 直線 + 暗木色, 頂面是亮木色。
- 床尾板 (x 86..91): 同樣的柱子 + 內縮木板, 柱頂第 52 列, 板頂第 55 列。
- 床架: 第 80..84 列的木框圍一圈 (前後兩條側板在柱子外側, 跟原圖一樣蓋在柱子前面), 每一面都是原圖的「暗線 / 亮木兩列 / 暗木兩列」。
- 床墊: 第 62..79 列, x 10..86, 白床單色; 四周側面在第 74 列有一圈原圖的灰藍滾邊線。
- 枕頭: 靠床頭的扁橢球, 橫跨大半床寬, 白色; 中間那條灰線 (原圖第 24..25 欄) 是一圈接縫, 繞過頂面和背面。
- 被子: 從 x 32 鋪到床尾, 前後兩邊垂下蓋住床墊側面到第 70 列 (下緣一條深灰藍線), 床尾兩角掛在床尾板外側。
  中間隆起的是側躺的人: 隆起的高度沿床長方向照原圖輪廓, 沿床寬方向是圓弧 (中心在床寬正中), 所以從床頭、床尾看是一個圓丘,
  從背面看是同一個隆起 (被子兩面一樣, 被子上的皺摺線用鏡像)。
  人睡在靠前那半邊 (隆起中心離床寬正中往前 6 格), 前坡一路順到被子垂下的邊, 正面那一刻才不會在第 61 列多出一條描邊。
  被子朝前、但被頭 / 枕頭擋住的格子改用被子色 (不投影到別人的顏色); 頂面兩條斜皺摺 (灰藍線), 背面鏡像正面的皺摺線。
- 頭: 隆起左端、隆起最高處露出的後腦勺, 往右上歪的圓角小方塊, 底切平在第 47 列 (坐在被子上), 四面都是頭髮
  (臉埋在被子 / 枕頭裡, 哪個角度都看不到臉), 頂面亮木色、其他暗木色。
- 修邊兩段: 木頭和床墊放寬 1 格 (grow=1), 枕頭、被子、頭貼齊原圖輪廓 (grow=0, 被子隆起先多做 1 列再修)。"""
import math
import numpy as np
from parts import *
from paintkit import *

PHI = 20
ZR = 22.0                                 # 正面那片 (床架前緣) 離轉軸往前 22 格
KW = dict(phi=PHI, oblique=dict(k=0.0, kv=-math.sin(math.radians(PHI)), zref=ZR, fade=60))

A, B, C = '#5a4028', '#a07a50', '#7a5a3a'                    # 木: 暗線、亮木、暗木
D, E, F, G = '#9aa8b8', '#dce4ec', '#ffffff', '#c0ccd8'      # 床: 邊線、床單、枕頭白、皺摺線

ZB = 21.0                                 # 床頭板、床尾板的半寬 (柱子外緣)
ZM = 21.5                                 # 床墊半寬
ZQ = 22.5                                 # 被子垂下那片的外緣
PW = 6.0                                  # 柱子在 Z 方向的粗細


def build(b):
    Zc = b.Zc
    cp = math.cos(math.radians(PHI))
    Yr = lambda r: b.P(50, r, ZR)[1]                         # 原圖第 r 列的上緣 → 立體 Y
    b.row = lambda Y: b.y0 + (Y - b.y0) * cp + math.sin(math.radians(PHI)) * ZR   # 立體 Y → 原圖的列 (小數)
    X, Y, Z = b.X, b.Yv, b.Z
    z = Z - Zc
    az = np.abs(z)
    def xin(x0, x1): return (X >= x0) & (X < x1 + 1)
    def yin(r0, r1): return (Y >= Yr(r0)) & (Y < Yr(r1 + 1))
    nob = np.zeros(b.mask.shape, bool)

    # ---- 床頭板、床尾板: 柱子 + 內縮木板 ----
    def board(x0, x1, rtop, rptop, name):
        post = xin(x0, x1) & yin(rtop, 87) & (az <= ZB) & (az > ZB - PW)
        panel = xin(x0 + 2, x1 - 2) & yin(rptop, 84) & (az <= ZB - PW + 0.01)
        def hid(Xs, Ys, Zs, n):
            if n[2] > 0.5 and abs(Zs - Zc) > ZB - PW: return None   # 柱子朝前那面: 原圖
            r = b.row(Ys)
            if n[1] < -0.5: return B                                 # 頂面
            if abs(Zs - Zc) > ZB - PW:                               # 柱子: 外緣一條亮木直線
                if abs(n[0]) > 0.5:
                    return B if abs(abs(Zs - Zc) - (ZB - 1.0)) < 0.6 else C
                return B if abs(Xs - (x0 + 1.5)) < 0.6 else C
            # 木板: 內框線 + 中間兩條直縫 (三片直板)
            zz = abs(Zs - Zc); top = rptop + 2.5
            if abs(r - top) < 0.6 and zz < ZB - PW - 1.5: return A
            if abs(r - 81) < 0.6: return A
            if r > top and r < 81 and abs(zz - (ZB - PW) / 3) < 0.6: return A
            return C
        p1 = b.add(name, nob, post | panel, zc=Zc, hidden=hid)
        b.set_light(p1, 'own')
        return p1
    b.head = board(4, 11, 30, 33, 'headboard')
    b.foot = board(86, 91, 52, 55, 'footboard')
    boards = b.occ > 0

    # ---- 床架: 一圈木框 ----
    frame = xin(8, 89) & yin(80, 84) & (az <= ZQ - 0.5) & ~boards
    frame &= ~(xin(12, 85) & (az < ZQ - 2.5))                         # 中間空的 (底下看不到, 省得算)
    def hfr(Xs, Ys, Zs, n):
        if n[2] > 0.5: return None
        if n[1] < -0.5: return A
        r = int(math.floor(b.row(Ys)))
        return B if r in (81, 82) else A
    b.frame = b.add('frame', nob, frame, zc=Zc, hidden=hfr)
    b.set_light(b.frame, 'own')

    # ---- 床墊 ----
    matt = xin(10, 86) & yin(62, 79) & (az <= ZM) & (b.occ == 0)
    def hmat(Xs, Ys, Zs, n):
        if n[2] > 0.5: return None
        if n[1] < -0.5: return E
        r = b.row(Ys)
        if abs(r - 74.5) < 0.55: return G
        if r > 79: return D
        return E
    b.matt = b.add('mattress', nob, matt, zc=Zc, hidden=hmat)

    # ---- 枕頭 ----
    pc = b.P(25.5, 53.0, 0)
    pil = np.abs((X - pc[0]) / 14.2) ** 2.6 + np.abs((Y - pc[1]) * cp / 9.6) ** 2.6 + (z / 15.0) ** 2 <= 1   # 圓角方的扁枕頭
    pil &= (b.occ == 0)
    def hpil(Xs, Ys, Zs, n):
        if n[2] > 0.5: return None if Xs < 33 else F
        if abs(Xs - 25.0) < 0.55: return G                    # 一圈接縫
        return F
    b.pillow = b.add('pillow', nob, pil, zc=Zc, hidden=hpil)

    # ---- 被子 + 隆起 ----
    spr = b.a
    def hexc(x, y):
        p = spr[y, x]
        return None if p[3] < 128 else '#%02x%02x%02x' % tuple(p[:3])
    ttop = {}
    for x in range(32, 90):                                  # 每欄被子頂 = 第一格被子色 (左邊那幾欄的白是枕頭, 不算) 上面那條邊線
        ok = (E, G, F) if x >= 45 else (E, G)
        for y in range(30, 90):
            if hexc(x, y) in ok:
                ttop[x] = y - 1 if hexc(x, y - 1) == D else y; break
    BASE = 61.0                                              # 平鋪的被子頂 (床墊頂上一層)
    ZH, W = 6.0, ZQ - 6.0                                   # 隆起的中心 (人睡在靠前那半邊) 和半寬: 前坡一路順到被子垂下的邊
    rowY = b.y0 + (Y - b.y0) * cp + math.sin(math.radians(PHI)) * ZR   # 每格的原圖列
    xi = np.clip(np.floor(X).astype(int), 32, 89)
    tt = np.vectorize(lambda x: ttop.get(int(x), 61))(xi).astype(float)
    hump = np.maximum(BASE - tt + 1.0, 0)                     # 多 1 列, 最後修邊修回原圖輪廓
    f = np.clip(1 - ((z - ZH) / W) ** 2, 0, 1) ** 0.55
    toprow = BASE - hump * f
    over = xin(32, 85) & (az <= ZM) & (rowY >= toprow) & (rowY < 62)
    drape = xin(32, 89) & (az > ZM) & (az <= ZQ) & (rowY >= np.minimum(toprow, 61)) & (rowY < 71)
    # 床尾板那幾欄只掛在兩角 (板子外側)
    drape |= xin(86, 89) & (az > ZB) & (az <= ZQ) & (rowY >= 61) & (rowY < 71)
    q = (over | drape) & (b.occ == 0)
    def front_ok(Xs, Ys, Zs, ok):
        """朝前的格子照原圖投影, 但被頭、枕頭擋住的那幾格投影到的是別的東西的顏色 → 改用自己的顏色"""
        sx, sy = b.to_spr(Xs, Ys, Zs)
        return 0 <= sx < 96 and 0 <= sy < 96 and hexc(int(sx), int(sy)) in ok
    def hq(Xs, Ys, Zs, n):
        if n[2] > 0.5: return None if front_ok(Xs, Ys, Zs, (D, E, G) + ((F,) if Xs >= 45 else ())) else E
        r = b.row(Ys)
        if abs(Zs - Zc) > ZM and r > 69.5: return D           # 下緣
        if n[2] < -0.3:                                      # 背面: 被子兩面一樣, 皺摺線鏡像
            sx, sy = b.to_spr(Xs, Ys, 2 * Zc - Zs)
            c = hexc(int(sx), int(sy)) if 0 <= sx < 96 and 0 <= sy < 96 else None
            return c if c in (D, E, G) else E
        # 頂面、床尾那面: 平的被子色, 隆起上兩條斜斜的皺摺 (原圖正面那幾條灰線往上延伸)
        if b.row(Ys) < 57:
            zz = Zs - Zc
            for x0, k in ((56.0, 0.35), (63.0, -0.25)):
                if abs(Xs - (x0 + k * zz)) < 0.8 and n[1] < -0.3: return G
        return E
    b.quilt = b.add('quilt', nob, q, zc=Zc, hidden=hq)

    # ---- 頭 (後腦勺) ----
    hc = b.P(46.0, 43.5, ZH)                                 # 原圖的頭往右上歪: 每往上一列往右挪半格
    hx = hc[0] + (hc[1] - Y) * cp * 0.5
    head = np.abs((X - hx) / 5.2) ** 2.4 + np.abs((Y - hc[1]) * cp / 4.0) ** 2.4 + ((z - ZH) / 5.0) ** 2 <= 1
    head &= (b.occ == 0) & (rowY < 47)                        # 頭在隆起的最高處, 底下是被子, 不往下垂
    def hhead(Xs, Ys, Zs, n):
        if n[2] > 0.5: return None
        if n[1] < -0.6: return B
        return C
    b.headp = b.add('head', nob, head, zc=Zc, hidden=hhead)
    b.set_outline(b.headp, A)

    soft = (b.pillow, b.quilt, b.headp)
    b.dropped = b.clip_to_sprite(grow=1, keep=soft)          # 木頭、床墊: 放寬 1 格修邊
    b.clip_to_sprite(grow=0, keep=tuple(i for i in range(len(b.parts)) if i not in soft))   # 軟的東西貼齊原圖輪廓
