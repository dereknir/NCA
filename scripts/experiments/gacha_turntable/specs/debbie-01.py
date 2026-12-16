"""薊花 (debbie) — 立體轉盤規格。複雜的 (一株真的薊: 花頭是球、刺朝四面八方、葉子互生、底下兩叢草)
實體: 一根直立的細莖 (2×2 格), 高約 85 格, 底部插在一小條土上, 兩旁各一叢尖細的草。相機往下 8° (原圖是平視)。
- 花頭 (總苞): 一顆橢球 (寬 17、高 14、深 16), 正面是原圖的鱗片斜紋; 側面、背面照同一種斜紋 (c a d a 每 4 格一輪,
  沿著球面的弧長往右下錯開), 下半圈 (原圖第 31 列以下) 是暗的 a。
- 頂上的花絲 (原圖那把扇子): 每一根都是從花頭頂往外的一條細線, 每根複製成三根: 往前倒、往後倒、半深度 (前後交替),
  越外面的往前後倒得越開 (跟往左右開的一樣多), 三根在 0 度剛好疊在原圖同一條線上。所以側面、背面、上面看都是一整把放射狀的刷毛。
- 補畫 90/270: 原圖花頭外圈的 e 輪廓線投影到花頭兩側, 側面會變成中間一條黑線; 這兩個角度把花頭改成跟背面一樣的鱗片斜紋。
- 花頭兩旁的尖刺 (苞片): 同樣每根複製成往前、往後兩根; 另外在花頭背後多三根往後刺的 (0 度被花頭擋住)。
- 葉子: 原圖兩片葉子各自繞莖轉開 —— 右上那片往右前方伸, 左下那片往左後方伸 (一片葉子是 1~2 格厚的斜板);
  另外加兩片 0 度看不到的葉子: 莖中段一片朝正前方、下段一片朝正後方 (都在莖的兩欄裡面, 0 度只露出莖的顏色)。
  四片葉子繞著莖互生, 90/270 看得到朝前、朝後那兩片的整個葉面 (b 色, 邊緣交給算圖描邊)。
- 草: 莖底一圈橢圓的草叢 (左右半徑約 32、前後半徑約 14)。每根草 (原圖同色、相連的一筆) 左右位置照原圖,
  深度照橢圓分到前、後 (越靠莖的越深), 根部站在自己的深度, 往上稍微往外張。90/270 看草叢跟正面差不多寬。
- 土: 原圖底下那條 c 色的線, 做成前後約 6 格寬的一條薄土 (土本身是斜看的一條線, 做寬了 180 度會變成一塊板子; 草站在地上的影子裡)。
做法: 每個零件都是「0 度時投影落在原圖哪幾格」+「那一格離轉軸多深」決定的 (像素 → 深度圖),
所以第 0 格每一格都落回原圖自己那一格; 細線零件看不到原圖的那面用自己那一格的原圖色 (線、葉子兩面一樣)。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=8)

A, B, C, D, E, F = '#5a554e', '#7a746a', '#9a948a', '#3a3632', '#1e1c1a', '#dcd6ca'
HC = (48.5, 29.5)                   # 花頭中心 (原圖)
HR = (9.0, 7.4)                     # 花頭半徑 (原圖)


def hexmap(b):
    h = np.full((96, 96), '', dtype=object)
    for y, x in zip(*np.nonzero(b.mask)): h[y, x] = '#%02x%02x%02x' % tuple(b.a[y, x, :3])
    return h


def classify(b):
    """把原圖的像素分成: 花頭、花絲、苞片、莖、葉、草、土"""
    h = hexmap(b)
    S = {k: np.zeros((96, 96), bool) for k in ('head', 'spine', 'bract', 'stem', 'leaf', 'grass', 'ground')}
    for y in range(96):
        for x in range(96):
            if not h[y, x]: continue
            if y <= 22: S['spine'][y, x] = True; continue
            if y == 92 and 36 <= x <= 57: S['ground'][y, x] = True; continue
            if 23 <= y <= 35 and 40 <= x <= 56 and not (28 <= y <= 30 and (x <= 40 or x >= 56) and h[y, x] == D) or y == 36 and 45 <= x <= 50:
                S['head'][y, x] = True; continue
    # 莖: 每一列左邊那一欄
    for y in range(37, 92):
        L = 47 if y <= 42 else 48 if y <= 60 else 47 if y <= 81 else 48
        S['stem'][y, L] = S['stem'][y, L + 1] = True
    rest = (h != '') & ~S['spine'] & ~S['head'] & ~S['stem'] & ~S['ground']
    for y, x in zip(*np.nonzero(rest)):
        c = h[y, x]
        if y <= 39 and c == D: S['bract'][y, x] = True
        elif y >= 70 and c in (A, C): S['grass'][y, x] = True
        elif c in (B, D): S['leaf'][y, x] = True
    return S, h


def comps(m, same=None):
    """8 連通的連通塊 (same = 顏色表: 只連同色)"""
    seen = np.zeros(m.shape, bool); out = []
    for y, x in zip(*np.nonzero(m)):
        if seen[y, x]: continue
        st = [(y, x)]; seen[y, x] = True; cc = []
        while st:
            cy, cx = st.pop(); cc.append((cx, cy))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < 96 and 0 <= nx < 96 and m[ny, nx] and not seen[ny, nx] and (same is None or same[ny, nx] == same[cy, cx]):
                        seen[ny, nx] = True; st.append((ny, nx))
        out.append(cc)
    return out


def own_px(b, h):
    """細線、薄葉: 每一格立體都只落在原圖自己那一格 → 看不到原圖的那面也用那一格的顏色"""
    def f(X, Y, Z, n):
        sx, sy = b.to_spr(X, Y, Z); x, y = int(math.floor(sx)), int(math.floor(sy))
        if 0 <= x < 96 and 0 <= y < 96 and h[y, x]: return h[y, x]
        return None
    return f


G = {}


def build(b):
    S, h = classify(b)
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    PX, PY = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (PX >= 0) & (PX < 96) & (PY >= 0) & (PY < 96)
    PXc, PYc = np.clip(PX, 0, 95), np.clip(PY, 0, 95)
    Zr = b.Z - b.Zc

    def from_zmap(zm, w):
        """zm: 96×96 深度圖 (nan = 不是這個零件); 留下投影落在那一格、而且深度離 zm 不到 w 的格子"""
        zz = zm[PYc, PXc]
        return ok & ~np.isnan(zz) & (np.abs(Zr - np.nan_to_num(zz)) <= w)

    def zmap(pix, fn):
        zm = np.full((96, 96), np.nan)
        for x, y in pix: zm[y, x] = fn(x, y)
        return zm

    def add(name, pix_mask, vox, hidden, outline=None):
        pid = b.add('vox', pix_mask, vox, zc=b.Zc, hidden=hidden)
        b.parts[pid]['name'] = name
        if outline: b.set_outline(pid, outline)
        return pid

    own = own_px(b, h)

    # ---- 花頭 (總苞): 橢球, 0 度時只留落在原圖花頭那幾格的 ----
    c = b.P(HC[0], HC[1], 0)
    ell = ((b.X - c[0]) / HR[0]) ** 2 + ((b.Yv - c[1]) / (HR[1] / b.cp)) ** 2 + ((b.Z - c[2]) / 8.2) ** 2 <= 1
    hm = S['head']
    ell &= ok & hm[PYc, PXc]

    def head_pat(X, Y, Z):
        row = b.ys_of(Y, b.Zc)
        if row < 23.5: return A
        if row > 31.5: return A
        th = math.atan2(X - c[0], Z - c[2]); u = th * HR[0]
        k = int(math.floor(u - row)) % 4
        return (A, D, A, C)[k]

    def head_hidden(X, Y, Z, n):
        if n[2] > 0.35: return None                                     # 朝前: 照原圖投影
        return head_pat(X, Y, Z)
    G['head'] = add('head', hm, ell, head_hidden); G['pat'] = head_pat
    # 背後往後刺的三根苞片 (0 度被花頭擋住)
    for (hx, hy, ang) in ((48.5, 27.0, 0), (44.5, 33.0, -35), (52.5, 33.0, 35)):
        p0 = b.P(hx, hy, -5.0)
        a = math.radians(180 + ang)
        p1 = (p0[0] + 6 * math.sin(a), p0[1] + 0.8, p0[2] + 6 * math.cos(a))
        pid = b.wire([p0, p1], D); b.parts[pid]['name'] = 'bract-back'

    # ---- 莖: 2×2 ----
    stem = from_zmap(zmap(zip(*np.nonzero(S['stem'].T)), lambda x, y: 0.0), 1.0)
    add('stem', S['stem'], stem, own)

    # ---- 原圖的兩片葉子: 繞莖轉開 (右上往右前, 左下往左後) ----
    for cc in comps(S['leaf']):
        xs = [p[0] for p in cc]
        if max(xs) > 49:
            ax, k = 49.5, 0.75                                          # 右上: x 越往右越往前
        else:
            ax, k = 47.5, 0.75                                          # 左下: x 越往左越往後
        m = np.zeros((96, 96), bool)
        for x, y in cc: m[y, x] = True
        zm = zmap(cc, lambda x, y: k * (x + .5 - ax) + 0.02 * (x + .5 - ax) ** 2 * (1 if k > 0 else -1))
        add('leaf', m, from_zmap(zm, 0.5 + k / 2 + 0.15), own)

    # ---- 0 度看不到的兩片葉子: 在莖那兩欄裡, 朝正前 / 正後 ----
    def side_leaf(col, row, sgn, L, W):
        """葉面在 YZ 平面: 從莖往前 (sgn=+1) 或往後 (-1) 伸 L 格, 最寬 W, 葉尖往下垂, 邊緣有幾個尖齒"""
        Yb = b.P(0, row, 0)[1]
        s = -sgn * (b.Z - b.Zc) - 0.6                                   # 離莖多遠
        t = np.clip(s / L, 0, 1)
        mid = Yb - 2.2 * t + 3.4 * t * t                                 # 葉脈: 先往上翹再垂下
        half = W * np.sin(np.pi * np.clip(t, 0, 1) ** 0.8) * (0.8 + 0.2 * np.abs(np.sin(t * 9.4)))
        vox = (s > 0) & (s <= L) & (np.abs(b.Yv - mid) <= half) & (b.X >= col) & (b.X <= col + 2)
        return vox
    add('leaf-front', np.zeros((96, 96), bool), side_leaf(48, 47.0, +1, 11, 3.2), ('plain', B), outline=D)
    add('leaf-back', np.zeros((96, 96), bool), side_leaf(47, 78.0, -1, 12, 3.4), ('plain', B), outline=D)

    # ---- 花絲: 從花頭頂往外的放射狀細線, 每根往前、往後各一根 ----
    tips = [(35, 12), (40, 8), (44, 7), (48, 7), (52, 7), (56, 8), (61, 12)]
    bases = [43, 46, 47, 48, 49, 50, 53]
    sp = S['spine']
    ys, xs = np.nonzero(sp)
    owner = {}
    for x, y in zip(xs, ys):
        best, bd = None, 1e9
        for i, ((tx, ty), bx) in enumerate(zip(tips, bases)):
            if y < ty: continue
            e = tx + (bx - tx) * (y - ty) / (22 - ty)
            if abs(x - e) < bd: best, bd = i, abs(x - e)
        owner[(x, y)] = best
    for i, ((tx, ty), bx) in enumerate(zip(tips, bases)):
        pix = [p for p, o in owner.items() if o == i]
        if not pix: continue
        m = np.zeros((96, 96), bool)
        for x, y in pix: m[y, x] = True
        dx = tx - 48
        zt = max(abs(dx), 3.5)                                          # 越外面的倒得越開 (前後也一樣開): 側面看跟正面一樣是一把扇子
        mids = 0.5 if i % 2 else -0.5                                   # 第三根: 一半深度, 前後交替
        for sgn in (1, -1, mids):
            zm = zmap(pix, lambda x, y: sgn * zt * (22.5 - y) / (22.5 - ty))
            add('spine', m, from_zmap(zm, 0.6), own)

    # ---- 苞片 (花頭兩旁的尖刺): 往前、往後各一根 ----
    for cc in comps(S['bract']):
        bx_ = min(cc, key=lambda p: (p[0] + .5 - HC[0]) ** 2 + (p[1] + .5 - HC[1]) ** 2)
        far = max(math.hypot(p[0] - bx_[0], p[1] - bx_[1]) for p in cc) or 1
        m = np.zeros((96, 96), bool)
        for x, y in cc: m[y, x] = True
        for sgn in (1, -1):
            zm = zmap(cc, lambda x, y: sgn * (1.5 + 4.0 * math.hypot(x - bx_[0], y - bx_[1]) / far))
            add('bract', m, from_zmap(zm, 0.6), own)

    # ---- 草: 莖底一圈橢圓的草叢。每一筆 (同色相連) 的 X 由原圖決定, 深度照橢圓 (X 半徑 32、Z 半徑 14) 分到前、後、兩側,
    #      根部在自己的深度, 往上再往外張開一點。90/270 看草叢跟 0 度差不多寬 ----
    gc = comps(S['grass'], same=h)
    gc.sort(key=lambda cc: np.mean([p[0] for p in cc]))
    RX, RZ = 32.0, 14.0
    for i, cc in enumerate(gc):
        dx = np.mean([p[0] for p in cc]) + 0.5 - 48.5
        u = ((i * 0.618034 + 0.31) % 1.0) * 2 - 1                      # -1..1, 黃金比例錯開, 前後兩側都有
        u = math.copysign(0.25 + 0.75 * abs(u), u)                      # 不要全擠在中線上
        zb = u * RZ * math.sqrt(max(0.2, 1 - (dx / RX) ** 2))
        m = np.zeros((96, 96), bool)
        for x, y in cc: m[y, x] = True
        zm = zmap(cc, lambda x, y: zb * (0.8 + 0.2 * min(1.0, (92 - y) / 18.0)))
        add('grass', m, from_zmap(zm, 0.6), own)

    # ---- 土: 一條薄薄的土 ----
    gm = S['ground']
    fy = sy - np.floor(sy)                                              # 投影中心離格子上下緣太近的不要 (方塊會壓到下一列 → 第 93 列多一排)
    add('ground', gm, from_zmap(zmap(zip(*np.nonzero(gm.T)), lambda x, y: 0.0), 3.0) & (fy > 0.07) & (fy < 0.93), ('plain', C))


# ---------------- 補畫: 花頭的側面 ----------------
# 原圖花頭外圈那一圈 e (#1e1c1a) 是輪廓線, 投影到立體上剛好落在花頭的左右兩側; 90/270 度時會變成花頭中間一條黑線。
# 這兩個角度把花頭整面改成跟背面一樣的鱗片斜紋 (輪廓交給算圖描邊)。
def head_side(tmpl, ctx):
    a = np.array(tmpl.convert('RGBA')).copy(); h = hits(ctx)
    m = h['part'] == G['head']
    for v, u in zip(*np.nonzero(m)):
        a[v, u] = H(G['pat'](h['X'][v, u], h['Y'][v, u], h['Z'][v, u]))
    return IMG(a)


VIEWS = {90: head_side, 270: head_side}
