"""紅色鬱金香 (グローリー) — 立體轉盤規格。重做: 一束真的有深度的花束

實體: 四朵紅色鬱金香綁成一束, 直立在地上 (莖底貼地), 中間用米色包裝帶繞一圈、前面打粉紅蝴蝶結。
整束約 寬 68、高 82、深 30 格。相機 phi=0: 原圖是完全平視畫的 (包裝帶是一條直的長方形、看不到杯口),
而且 phi>0 時一格莖沿斜視線長出來會跨到上下兩列, 斜角轉起來莖會斷成一截一截。
每個零件都是「原圖那一格沿相機視線長出厚度」(extrude), 一格立體只對到原圖一格, 所以第 0 格就是原圖;
深度 (zoff) 各自不同, 轉到側面時花、葉、莖一層一層錯開, 不會只剩一條線。
- 花頭 (4 朵): 每朵是圓的杯, 截面是圓 (半徑 = 原圖那一列的半寬)。花頭放在不同深度:
  左 A 前 +5、中間最高的 B 後 −6、右上 C 前 +6、右下 D 後 −5, 從側面看是前後交錯的一團。
  花瓣尖: 原圖中間那個尖 = 前後兩片花瓣 (杯口前緣、後緣各一片薄殼); 左右兩個尖 = 左右兩片花瓣 (杯的側緣),
  所以從哪個方向看都是「中間一個尖、兩邊各一個尖」。杯口裡面是空的 (往下看得到深紅的杯內)。
  背面、側面: 從正面鏡像 (鬱金香本來就差不多對稱), 正面左上的高光 (#ff8a8a) 不帶到背面。
- 莖: 一格粗, 從花頭底部 (花頭的深度) 斜斜收到綁帶處 (zoff 0), 綁帶以下幾根莖並在一起直到地面。
- 葉子 (2 片): 薄 (2 格), 從莖底往外張開: 左葉尖往前 (+12)、右葉尖往後 (−12), 而且繞著葉脈轉 ~27°,
  側面看得到葉面寬度。前後兩面都是原圖的綠 (深綠邊、淺綠面)。
- 包裝帶: 繞著莖束的圓筒 (半徑 7), 上下緣灰色、中間米色, 背面也是一圈 (沒有蝴蝶結)。
- 蝴蝶結: 在包裝帶前面 (zoff +5..+8) 的兩個粉紅圈 + 中間的結, 有 3 格厚; 背面看不到它 (被包裝帶擋住)。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=0, nz=96, smooth=4)

RED, DRED, HL = '#c8283c', '#7a1424', '#ff8a8a'
GD, GL, GM = '#1f5a2a', '#5fc24a', '#2f8f3a'
PINK, CREAM, GREY = '#e8505a', '#f4e4c0', '#c8c8c0'

TIE = 70                         # 綁帶那一列: 莖在這裡收進同一束
HEADS = {                        # 名字: (原圖範圍 x0, y0, x1, y1, 深度 zoff)
    'A': (13, 19, 31, 41, 5.0),
    'B': (31, 9, 49, 31, -6.0),
    'C': (49, 15, 67, 37, 6.0),
    'D': (63, 27, 82, 49, -5.0),
}
STEMS = {                        # 每根莖在原圖上的走向 (綁帶以上), 用來把綠色細線分給各朵花
    'A': [(23, 41), (26, 67)],
    'B': [(40, 31), (37, 66)],
    'C': [(56, 36), (49, 66)],
    'D': [(70, 47), (57, 72)],
}


def hexmap(b):
    H = np.full((96, 96), '', object)
    for y, x in zip(*np.nonzero(b.mask)): H[y, x] = hexat(b.a, x, y)
    return H


def cc8(m):
    """八連通的塊"""
    H, W = m.shape; lab = np.zeros((H, W), np.int32); k = 0
    for y in range(H):
        for x in range(W):
            if m[y, x] and not lab[y, x]:
                k += 1; st = [(y, x)]; lab[y, x] = k
                while st:
                    cy, cx = st.pop()
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            ny, nx = cy + dy, cx + dx
                            if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and not lab[ny, nx]: lab[ny, nx] = k; st.append((ny, nx))
    return lab, k


def dil(m, n=1):
    for _ in range(n):
        k = m.copy(); k[1:, :] |= m[:-1, :]; k[:-1, :] |= m[1:, :]; k[:, 1:] |= m[:, :-1]; k[:, :-1] |= m[:, 1:]
        k[1:, 1:] |= m[:-1, :-1]; k[:-1, :-1] |= m[1:, 1:]; k[1:, :-1] |= m[:-1, 1:]; k[:-1, 1:] |= m[1:, :-1]; m = k
    return m


def extrude(b, m, layers, name, hidden=None, floor=None):
    """原圖 m 這幾格沿相機視線長出厚度。layers = [(lo, hi), ...]: zoff 範圍 (數字或 96×96 陣列, lo>hi = 沒有)。
    hidden: 函式 (原圖 x, 原圖 y, 立體 X, Y, Z, n) → 顏色; 不給就用那一格原圖的顏色"""
    vox = np.zeros(b.occ.shape, bool)
    zoff = b.Z - b.Zc
    sy = b.y0 + (b.Yv - b.y0) * b.cp + zoff * b.sp
    xi = np.floor(b.X).astype(int); yi = np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    xi_, yi_ = np.clip(xi, 0, 95), np.clip(yi, 0, 95)
    inm = ok & m[yi_, xi_]
    for lo, hi in layers:
        LO = lo[yi_, xi_] if isinstance(lo, np.ndarray) else lo
        HI = hi[yi_, xi_] if isinstance(hi, np.ndarray) else hi
        vox |= inm & (zoff >= LO) & (zoff <= HI)
    if floor is not None: vox &= b.Yv < floor
    Hm = b._hex
    from collections import Counter
    dflt = Counter(Hm[m].tolist()).most_common(1)[0][0]

    def hid(X, Y, Z, n):
        x, y = b.to_spr(X, Y, Z)
        x, y = int(math.floor(x)), int(math.floor(y))
        if hidden: return hidden(x, y, X, Y, Z, n)
        if 0 <= x < 96 and 0 <= y < 96 and m[y, x]: return Hm[y, x]
        return dflt
    pid = b.add(name, np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=hid)
    b.set_light(pid, 'own')
    return pid


def seg_dist(px, py, p0, p1):
    (x0, y0), (x1, y1) = p0, p1
    dx, dy = x1 - x0, y1 - y0
    t = np.clip(((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy), 0, 1)
    return np.hypot(px - (x0 + t * dx), py - (y0 + t * dy))


def build(b):
    b._hex = Hm = hexmap(b)
    M = b.mask.copy()
    ys, xs = np.mgrid[0:96, 0:96]
    isc = lambda cs: np.isin(Hm, list(cs)) & M
    redf = isc({RED, DRED, HL})
    green = isc({GD, GL, GM})
    used = np.zeros_like(M)

    # ---------- 花頭 ----------
    for name, (x0, y0, x1, y1, zc) in HEADS.items():
        hm = redf & (xs >= x0) & (xs <= x1) & (ys >= y0) & (ys <= y1) & ~used & (ys < 60)
        lab, k = cc8(hm)                                                       # 只留最大那塊 (別朵花擦到的角不要)
        sizes = [(lab == i).sum() for i in range(1, k + 1)]
        hm = lab == (int(np.argmax(sizes)) + 1)
        used |= hm
        rows = sorted(set(np.nonzero(hm)[0]))
        yb = None                                                              # 花瓣尖合起來的那一列 (以下是杯身)
        for y in rows:
            cols = np.nonzero(hm[y])[0]
            if cols.max() - cols.min() + 1 == len(cols) and len(cols) > 8: yb = y; break
        cols = np.nonzero(hm[yb:].any(0))[0]
        ax = (cols.min() + cols.max() + 1) / 2
        Rb = (cols.max() - cols.min() + 1) / 2
        LO1 = np.full((96, 96), 99.0); HI1 = np.full((96, 96), -99.0)
        LO2 = LO1.copy(); HI2 = HI1.copy()
        ctr = lambda y: [x for x in np.nonzero(hm[y])[0] if abs(x + .5 - ax) <= 0.45 * Rb]
        sid = lambda y: [x for x in np.nonzero(hm[y])[0] if x + .5 - ax < -0.45 * Rb]
        for y, x in zip(*np.nonzero(hm)):
            dx = x + .5 - ax
            if y >= yb:                                                        # 杯身: 圓截面
                c = np.nonzero(hm[y])[0]
                R = max(abs(c.min() - ax), abs(c.max() + 1 - ax))
                d = math.sqrt(max(R * R - dx * dx, 0.3))
                LO1[y, x], HI1[y, x] = zc - d, zc + d
            else:
                d = math.sqrt(max(Rb * Rb - dx * dx, 0.3))
                if abs(dx) <= 0.45 * Rb:                                       # 中間的尖 = 前、後兩片花瓣 (厚度 = 同一列側尖的寬, 側面看也是三角形)
                    T = max(1.8, float(len(sid(y))))
                    LO1[y, x], HI1[y, x] = zc + d - T, zc + d
                    LO2[y, x], HI2[y, x] = zc - d, zc - d + T
                else:                                                          # 兩側的尖 = 左右兩片花瓣 (前後寬 = 同一列中間尖的寬)
                    w = max(0.7, len(ctr(y)) / 2)
                    w = min(w, d)
                    LO1[y, x], HI1[y, x] = zc - w, zc + w

        def head_hid(x, y, X, Y, Z, n, zc=zc, ax=ax, yb=yb, Rb=Rb):
            # 背面、側面: 紅色花瓣; 杯身上前後左右四條深紅花瓣接縫 (跟正面中間那條一樣), 杯口裡面深紅
            dx, dz = X - ax, Z - (b.Zc + zc)
            r = b.ys_of(Y, b.Zc + zc)
            rad = math.hypot(dx, dz)
            if r < yb + 1 and rad > 0.5 and (n[0] * dx + n[2] * dz) / rad < -0.4: return DRED   # 杯口內壁
            if n[1] < -0.5 and rad < Rb - 2.5: return DRED                                  # 杯底 (往下看杯裡)
            if r >= yb + 1 and (abs(dx) < 0.6 or abs(dz) < 0.6): return DRED
            return RED
        pid = extrude(b, hm, [(LO1, HI1), (LO2, HI2)], 'head' + name, hidden=head_hid)
        b.set_outline(pid, DRED)

    # ---------- 蝴蝶結、包裝帶 ----------
    bowz = (xs >= 26) & (xs <= 52) & (ys >= 64) & (ys <= 79)
    band = isc({CREAM, GREY}) & bowz
    knot = redf & bowz & (xs >= 37) & (xs <= 42) & (ys >= 70) & (ys <= 75) & dil(band, 1)
    band |= knot
    bow = (redf | isc({PINK})) & bowz & ~band
    used |= band | bow
    # 包裝帶: 圓筒 (中心 x 39.5, 半徑 7), 正面那一格以外都是米色, 上下緣灰色
    BX, BR = 39.5, 7.0
    Yt, Yb_ = b.P(BX, TIE, 0)[1], b.P(BX, 76.99, 0)[1]
    vox = ((b.X - BX) ** 2 + (b.Z - b.Zc) ** 2 <= BR * BR) & (b.Yv >= Yt) & (b.Yv <= Yb_ + 1)

    def band_hid(X, Y, Z, n):
        r = b.ys_of(Y, b.Zc)
        if n[1] < -0.6 or n[1] > 0.6: return GREY
        return GREY if (r < TIE + 1 or r >= 76) else CREAM
    pid = b.add('band', band, vox, zc=b.Zc, hidden=band_hid)
    b.set_light(pid, 'own'); b.set_outline(pid, GREY)
    # 蝴蝶結: 包裝帶前面, 中間厚、兩端薄
    LO = np.full((96, 96), 99.0); HI = np.full((96, 96), -99.0)
    for y, x in zip(*np.nonzero(bow)):
        dx = abs(x + .5 - BX)
        front = math.sqrt(max(BR * BR - min(dx, BR - .5) ** 2, 0))
        LO[y, x] = max(front - 1.5, 2.0); HI[y, x] = front + 2.5
    pid = extrude(b, bow, [(LO, HI)], 'bow',
                  hidden=lambda x, y, X, Y, Z, n: (Hm[y, x] if (0 <= x < 96 and 0 <= y < 96 and bow[y, x] and (Hm[y, x] != DRED or n[2] > 0.5)) else PINK))
    b.set_outline(pid, DRED)

    # ---------- 葉子 ----------
    leafL = isc({GD, GL}) & dil(isc({GL}) & (xs < 40), 1) & (xs < 40)
    leafR = isc({GD, GL}) & dil(isc({GL}) & (xs >= 40), 1) & (xs >= 40)
    for lm, base, tip, zt in ((leafL, (31, 90), (17, 57), 12.0), (leafR, (46, 90), (66, 63), -12.0)):
        lm = lm & ~used
        used |= lm
        ux, uy = tip[0] - base[0], tip[1] - base[1]; L = math.hypot(ux, uy); ux, uy = ux / L, uy / L
        t = np.clip(((xs + .5 - base[0]) * ux + (ys + .5 - base[1]) * uy) / L, 0, 1)
        s = (xs + .5 - base[0]) * (-uy) + (ys + .5 - base[1]) * ux                # 離葉脈幾格 (帶正負)
        zc = zt * t ** 1.3 + 0.5 * s * np.sign(zt)
        extrude(b, lm, [(zc - 0.9, zc + 0.9)], 'leaf')

    # ---------- 莖 ----------
    stem = green & ~used
    best = np.full((96, 96), 1e9); who = np.full((96, 96), '', object)
    for name, pl in STEMS.items():
        d = seg_dist(xs + .5, ys + .5, pl[0], pl[1])
        upd = d < best; best[upd] = d[upd]; who[upd] = name
    Zs = np.zeros((96, 96))
    for name, pl in STEMS.items():
        zc = HEADS[name][4]; y0 = pl[0][1]
        k = np.clip((TIE - ys) / (TIE - y0), 0, 1)
        Zs = np.where(who == name, zc * k ** 0.8, Zs)
    below = ys > TIE
    Zs = np.where(below, np.where(xs < 40, -1.0, 1.0), Zs)                     # 綁帶以下: 莖並成一束
    used |= stem
    # 每格的深度範圍 = 自己跟上下左右相鄰莖格的深度聯集 (斜角時一階一階不會斷開)
    LOs = np.where(stem, Zs, 99.0); HIs = np.where(stem, Zs, -99.0)
    lo2, hi2 = LOs.copy(), HIs.copy()
    for ddy in (-1, 0, 1):
        for ddx in (-1, 0, 1):
            sh = np.roll(np.roll(LOs, ddy, 0), ddx, 1); lo2 = np.minimum(lo2, sh)
            sh = np.roll(np.roll(HIs, ddy, 0), ddx, 1); hi2 = np.maximum(hi2, sh)
    pid = extrude(b, stem, [(lo2 - 1.0, hi2 + 1.0)], 'stem')

    left = M & ~used
    if left.any(): extrude(b, left, [(-1.0, 1.0)], 'rest')
    b.dropped = b.clip_to_sprite(grow=0)
    b.exact = exact_clip(b)


def exact_clip(b, rounds=6):
    """用跟算圖一樣的光線看正面: 打到原圖輪廓外面的格子挖掉, 重複到沒有"""
    tot = 0
    for _ in range(rounds):
        axis, vshift = b.framing(b.occ)
        ox, oy = int(S / 2 - math.floor(axis[0])), int(S / 2 + vshift - b.y0)
        bad = []
        for u, v, key in b.hit_pass(b.occ, 0, axis, vshift):
            sx, sy = u - ox, v - oy
            if not (0 <= sx < 96 and 0 <= sy < 96 and b.mask[sy, sx]): bad.append(key)
        if not bad: break
        for k in bad: b.occ[k] = 0
        tot += len(bad)
    return tot


VIEWS = {}
