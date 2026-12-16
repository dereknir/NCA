"""小黑獸 (ケダモノのフレンズ) — 立體轉盤規格。複雜的 (一隻真的小獸)
實體: 炭筆畫風、全黑的小獸公仔, 站著, 兩腳貼地, 高約 78 格。正面朝前, 兩手往兩側斜上張開。
- 頭: 寬 38、前後厚約 22 的圓角方塊 (像一片厚厚的尖葉), 頭頂兩隻尖耳朵 (前後扁的尖錐, 底部厚約 8, 尖端收成一點)。
  臉只在正面: 白圓眼、鼻子都是原圖投影在頭的前面; 側面、後腦勺整片黑毛, 背面沒有眼睛也沒有鼻子。
  後腦勺下緣一條深色線 (跟正面下巴那條線一樣), 頭和身體分得開。
- 身體: 下寬上窄的豆子形, 前後厚約 17, 背面全黑、幾點炭筆斑 (跟正面差不多稀)。
- 手: 兩根細圓柱 (半徑約 1.7) 從肩膀往兩側斜上伸, 手掌那端稍微往前 (側面看得到手往前伸)。
- 腳: 兩根圓柱 (半徑 2.5), 腳掌是往前伸的圓角小塊 (腳尖朝前、腳跟稍微露在後面)。
- 尾巴: 一格粗的細線, 從屁股後面出來, 往右後方垂下再往上翹 (原圖右下那個勾), 背面看得到它從屁股中間長出來。
做法: 每一列照原圖的寬做超橢圓截面 (loft), 再 clip_to_sprite(grow=0) 修邊 (原圖旁零星的炭筆點不長成立體); 手、尾巴、腳掌用原圖的深線色 #141210 (原圖整條都是深色)。
看不到原圖的面用 hidden 函式: 全身 #2a2724, 後腦勺下緣深線、背面幾點 #3e3a36 炭筆斑。描邊全部 #141210。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, smooth=5)

BK, LN, SP = '#2a2724', '#141210', '#3e3a36'           # 身體黑、線、炭筆斑


def rc(b):
    """每格立體在正面中線平面對到原圖的哪一列"""
    return b.y0 + (b.Yv - b.y0) * b.cp


def span(b, y, x0, x1, cx=None):
    """原圖第 y 列、x0..x1 之間, 包含 cx 那一段連續像素的範圍 (最左, 最右); 旁邊零星的炭筆點不算"""
    row = b.mask[y]
    if cx is None:
        xs = np.nonzero(row[x0:x1 + 1])[0]
        if not len(xs): return None
        return x0 + xs.min(), x0 + xs.max()
    lo = hi = cx
    while lo - 1 >= x0 and row[lo - 1]: lo -= 1
    while hi + 1 <= x1 and row[hi + 1]: hi += 1
    return lo, hi


def loft(b, rows, n=2.4):
    """rows = [(列, cx, hw, cz, hd)]: 每一列的截面是超橢圓, 列與列之間內插"""
    k = np.array(sorted(rows), float)
    r = rc(b)
    cx = np.interp(r, k[:, 0], k[:, 1]); hw = np.interp(r, k[:, 0], k[:, 2])
    cz = np.interp(r, k[:, 0], k[:, 3]); hd = np.interp(r, k[:, 0], k[:, 4])
    dx = np.abs(b.X - cx) / np.maximum(hw, 1e-3); dz = np.abs(b.Z - (b.Zc + cz)) / np.maximum(hd, 1e-3)
    return (r >= k[0, 0] - .5) & (r <= k[-1, 0] + .5) & (dx ** n + dz ** n <= 1)


SPECKS = [(43, 30, -1), (56, 26, -1), (45, 52, -1), (54, 60, -1), (41, 64, -1)]   # 背面炭筆斑 (原圖 x, 列, 朝後)


def skin(b, part):
    """看不到原圖的面: 黑毛; 後腦勺下緣深線; 背面幾點炭筆斑"""
    def f(X, Y, Z, n):
        r = b.y0 + (Y - b.y0) * b.cp
        if n[2] > 0.35: return None                                   # 朝前的面交給原圖投影
        if part == 'head' and r > 38.6 and n[2] < 0: return LN         # 後腦勺下緣 = 正面下巴那條線繞到後面
        if n[2] < -0.5:
            for sx, sy, _ in SPECKS:
                if abs(X - (sx + .5)) < .6 and abs(r - (sy + .5)) < .6: return SP
        return BK
    return f


def build(b):
    Zc = b.Zc
    # ---------- 頭 + 耳朵 ----------
    head = []
    for y in range(22, 43):
        s = span(b, y, 29, 69, 49)
        if y >= 39: s = span(b, y, 32, 65, 49)
        lo, hi = s
        t = (y - 22) / 18
        hd = 11.0 * min(1, 0.62 + 1.6 * t) if t < 0.5 else 11.0 - 6.5 * max(0, (t - 0.72) / 0.28) ** 1.5
        head.append((y, (lo + hi + 1) / 2, (hi - lo + 1) / 2, -0.5, hd))
    hv = loft(b, head, n=2.6)
    ears = np.zeros(b.occ.shape, bool)
    for x0, x1 in ((30, 47), (53, 70)):
        rows = []
        for y in range(10, 25):
            lo, hi = span(b, y, x0, x1) if y < 22 else span(b, 21, x0, x1)
            hw = (hi - lo + 1) / 2
            rows.append((y, (lo + hi + 1) / 2, hw, -0.8, max(0.7, 0.62 * hw)))
        ears |= loft(b, rows, n=2.0)
    b.head = b.add('head', np.zeros((96, 96), bool), hv | ears, zc=Zc, hidden=skin(b, 'head'))
    # ---------- 身體 ----------
    body = []
    for y in range(39, 73):
        if y <= 49: lo, hi = 36, 60                                   # 手臂那幾列: 身體寬度用肩膀下面那段
        elif y == 72: lo, hi = 45, 52                                 # 兩腿中間的胯下
        else: lo, hi = span(b, y, 33, 63, 49)
        t = min(1, (y - 39) / 32)
        hd = 0.72 * (hi - lo + 1) / 2 * (1 - 0.55 * max(0, (t - 0.82) / 0.18) ** 2)
        hd = min(hd, 5.5 + 40 * max(t, 0)) if y < 42 else hd
        body.append((y, (lo + hi + 1) / 2, (hi - lo + 1) / 2, -0.8, hd))
    b.body = b.add('body', np.zeros((96, 96), bool), loft(b, body, n=2.3), zc=Zc, hidden=skin(b, 'body'))
    # ---------- 手臂: 照原圖每一欄的中心線, 手掌那端往前一點 ----------
    LA = [(22.5, 43.0), (27.5, 44.5), (31.5, 46.0), (35.5, 47.0), (38.5, 48.0), (42.5, 48.5)]   # 原圖量的手臂中心線 (手 → 肩)
    RA = [(74.5, 44.3), (69.5, 45.0), (65.5, 46.0), (61.5, 47.0), (58.5, 48.0), (55.5, 48.5)]
    def arm(pts):
        n = len(pts) - 1
        return [b.P(x, y, 3.0 * max(0, 1 - i / (n - 1)) - 0.5) for i, (x, y) in enumerate(pts)]   # 手掌那端往前 3 格
    b.arms = [b.wire(arm(LA), LN, r=2.0, outline=LN), b.wire(arm(RA), LN, r=2.0, outline=LN)]       # 原圖的手是整條深色
    # ---------- 腳 ----------
    b.legs = []
    for cx in (42.5, 53.5):
        b.legs.append(b.cyl3d(b.P(cx, 69, -0.8), b.P(cx, 85.5, -0.8), 3.0, hidden=skin(b, 'leg')))
    for cx in (42.0, 54.0):
        p = b.P(cx, 86.5, 1.2)
        b.legs.append(b.box3d((p[0], p[1], p[2]), (8, 3.2, 10), round_r=1.4, color=LN))      # 腳掌: 原圖整塊深色
    # ---------- 尾巴: 屁股後面出來, 往右後方垂下、再往上翹 ----------
    TP = [(61, 66), (62, 67), (63, 68), (64, 68), (65, 69), (66, 70), (67, 70), (68, 71), (69, 71), (70, 72),
          (71, 71), (71, 70), (72, 69), (73, 68), (73, 67), (74, 66)]                 # 原圖尾巴的每一格 (根 → 尖)
    tail = [b.P(55.5, 63.5, -6.0)] + [b.P(x + .5, y + .5, -8.0 - 5.0 * i / (len(TP) - 1)) for i, (x, y) in enumerate(TP)]
    b.tail = b.wire(tail, LN, outline=LN)
    b.dropped = b.clip_to_sprite(grow=0, keep=(b.tail,))
    for p in range(len(b.parts)): b.set_outline(p, LN)
