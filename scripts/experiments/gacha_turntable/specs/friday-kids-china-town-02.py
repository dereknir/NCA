"""紅燈籠 (FRIDAY KIDS CHINA TOWN) — 立體轉盤規格。圓的

【這是什麼東西】
中式圓紙燈籠, 用一條細線吊著 (平視, 跟原圖一樣不往下看: phi=0)。
- 紙身: 寬 65、高 52 的扁圓球, 橘紅色的紙糊在 14 根直的竹骨上 (竹骨是子午線, 每根隔約 25 度)。
  正面那 5 根照原圖的位置: 中間 0 度、兩旁 ±29.5 度 (亮紅 E)、再外面 ±51 度 (暗紅 H); 其餘 ±80、±105、±130、±155、180 度。
  竹骨兩旁的紙往裡凹一格 (紙在兩根竹骨之間撐開), 所以竹骨轉到斜的地方也是一條連續的細線, 不會斷成虛線。
- 裡面點著燈: 光從裡面透出來, 永遠是「朝著看的人那一面」最亮 —— 不管轉到哪, 畫面中間都是原圖那組同心橢圓
  (淡黃 → 淺橘 → 橘 → 紅橘), 大小、上下的長度跟原圖一樣 (每一列各自配原圖)。紙轉過去時, 原本在中間的那片會變暗, 轉到中間的那片變亮。
- 竹骨的顏色也看位置: 離畫面中間 40 度以內是亮紅 E, 外面是暗紅 H; 靠近上下黑箍那幾列, 離中間太遠的竹骨看不到 (原圖兩側那兩根就是畫到黑箍前就收掉)。
  上下最貼黑箍那一列, 兩端是深紅外框色 G (原圖畫的紙邊壓在黑箍下的那條線)。
- 上下黑箍: 黑色圓筒, 上緣一條灰藍亮邊; 前後左右都一樣, 不受光 (轉的時候不會一面變灰)。
- 吊線、穗子的線: 剛好在轉軸上 (nz 單數 + 轉軸在第 48 欄中心), 轉起來不會左右跳。
- 穗子頭: 紅色小鐘, 上 3 列 7 格寬、下 4 列 9 格寬, 深紅外框; 每一面都一樣。
- 吊著的東西: 地上不畫影子。
- 背面、側面就是燈籠繞一圈的樣子: 同樣的竹骨一直轉過來、光暈一直在中間、黑箍和穗子不變 (燈籠本來就前後左右對稱, 沒有字或圖案)。

【做法】
- 形狀: 紙身 lathe (每列半徑照原圖左半邊), 黑箍 cyl3d, 線 1×1 的 box3d, 穗子頭自己堆。trim() 修掉斜看會凸出去的方塊角
  (每個角度輪廓一樣圓); groove() 挑竹骨格子、竹骨兩旁凹一格; 最後 clip_to_sprite。
- 上色: 共用的 paint() 跑完後, finish() 再把紙身重新上色 (這個 spec 把 b.paint 包了一層, 只影響這個物件)。
  原因: 光暈要「永遠在畫面中間」, 只能用引擎的發光 (G/GZ0: 依朝鏡頭程度換色階); 但內建的 set_glow 只會在同一色的亮暗階裡換
  (紅橘轉到中間只會變粉紅, 不會變淡黃), 補畫視角 (VIEWS) 又是每格固定一色 (光暈會黏在紙上轉走, 斜角變成兩團光)。
  所以這裡自己做色階: 紙用 [紅橘×4, 橘×4, 淺橘, 淡黃] 這串, 竹骨用 [H×4, E×3], 每列的發光參數對原圖擬合。
- 第 0 格 = 原圖: 原圖的竹骨沒有剛好畫在子午線上 (有一點歪、靠黑箍那段往外撇)。這些格子用 solve() 解一組「7 段隨角度換色」
  的參數: 第 0 格一定是原圖, 其他 47 格照立體設計 (子午線竹骨 + 中間的光暈)。
- 第 0 格跟原圖差的 (約 20 格): 紙身上下貼黑箍那幾個轉角的外框線差一列、竹骨末端翹出外框的那幾格。
"""
import math
import numpy as np
from parts import *
from paintkit import *

AX = 48.5                                   # 轉軸 = 中間那條竹骨、吊線、穗子所在的那一欄 (第 48 欄的中心)
KW = dict(phi=0, nz=97)                     # 平視; nz 單數: 轉軸落在格子中心

A_, B_, C_, I_ = '#e8503a', '#f0803a', '#ffb060', '#ffe0a0'   # 紙: 紅橘、橘、淺橘、淡黃 (由外到內越亮)
E_, H_, G_ = '#c8283c', '#8a1a1a', '#5a1010'                   # 竹骨 (朝前的亮)、竹骨 (靠邊的暗)、紙身外框
F_, J_, D_ = '#15161b', '#5b6372', '#2a2c33'                   # 黑箍外框 / 吊線、黑箍亮邊、黑箍
HEXES = [A_, B_, C_, I_, E_, H_, G_]                           # 設計用的顏色編號 0..6
CA, CB, CC, CI, CE, CH, CG = range(7)
NC = len(HEXES)
ID = {h: i for i, h in enumerate(HEXES)}

RIB_AZ = [0, 29.5, -29.5, 51, -51, 80, -80, 105, -105, 130, -130, 155, -155, 180]   # 14 根竹骨的方位角 (0 = 原圖正面, 正 = 往 +X)
RIB_HALF, FLANK = 0.5, 1.6                  # 竹骨找格子的範圍; 竹骨兩旁往裡凹的那條有多寬 (沿著紙面量, 格)
TRIM = 0.25                                 # 修角: 格子的角最多超出半徑多少
SW = 40.0                                   # 竹骨離畫面中間 SW 度以內是亮的 E, 外面是暗的 H
ROW_H = (25, 67)                            # 暗竹骨只畫在這幾列; 靠近黑箍那幾列, 離中間太遠的竹骨看不到
EDGE_ROWS, EDGE_A = (20, 71), 50.0          # 最貼黑箍那兩列: 離中間 EDGE_A 度以外是外框色 G
TH = np.arange(48) * 7.5                    # 48 格的角度


def body_R(b):
    """燈籠紙身每一列的半徑 (以 AX 為中心, 用左半邊量: 右半邊多一格會被 clip_to_sprite 修掉)"""
    R = {}
    for y in range(20, 72):
        l = 48
        while l - 1 >= 0 and b.mask[y, l - 1]: l -= 1
        if hexat(b.a, l, y) == H_ and hexat(b.a, l + 1, y) == G_: l += 1          # 第 68 列: 最左那格是竹骨末端翹出來, 不算紙身
        R[y] = AX - l
    return R


def build(b):
    R = body_R(b); b.R_row = R
    b.body = b.lathe((0, 20, 95, 71), ax=AX, prof=lambda y: R.get(y, 0), hidden='mirror')
    Zc = b.Zc
    top0, top1 = b.P(0, 13)[1], b.P(0, 20)[1]
    bot0, bot1 = b.P(0, 72)[1], b.P(0, 79)[1]
    b.cap_t = b.cyl3d((AX, top0, Zc), (AX, top1, Zc), 16.5, region=(30, 13, 66, 19))
    b.cap_b = b.cyl3d((AX, bot0, Zc), (AX, bot1, Zc), 16.5, region=(30, 72, 66, 78))
    b.wire = b.box3d((AX, (b.P(0, 4)[1] + top0) / 2, Zc), (1, top0 - b.P(0, 4)[1], 1), region=(47, 0, 49, 12))
    b.string = b.box3d((AX, (b.P(0, 79)[1] + b.P(0, 86)[1]) / 2, Zc), (1, b.P(0, 86)[1] - b.P(0, 79)[1], 1), region=(47, 79, 49, 85))
    bell = np.zeros(b.occ.shape, bool)                                              # 穗子頭: 上 3 列半徑 3.5、下 4 列 4.1 (斜看也不會變方)
    for y in range(86, 93):
        r = 3.5 if y <= 88 else 4.1
        Y0, Y1 = b.P(0, y)[1], b.P(0, y + 1)[1]
        bell |= ((b.X - AX) ** 2 + (b.Z - Zc) ** 2 <= r * r) & (b.Yv >= Y0) & (b.Yv < Y1)
    b.bell = b.add('bell', b.take((40, 86, 56, 92)), bell, zc=Zc, hidden=('plain', E_))
    trim(b, b.body, lambda yr: R.get(yr, 0)); trim(b, b.cap_t, lambda yr: 16.5); trim(b, b.cap_b, lambda yr: 16.5)
    groove(b)
    b.clip_to_sprite()
    _paint = b.paint
    def paint(*a, **k):                                                              # 共用的上色跑完, 再把紙身照立體設計重上
        m = _paint(*a, **k)
        if m is not None: finish(b, m)
        return m
    b.paint = paint


def trim(b, pid, Rof, slack=TRIM):
    """方塊的角斜著看會凸出去 (斜 45 度時輪廓比正面胖一格): 把「角」超出半徑的格子修掉, 每個角度輪廓都一樣圓"""
    xs, ys, zs = np.nonzero(b.occ == pid + 1)
    dx, dz = xs + .5 - AX, zs + .5 - b.Zc
    r = np.hypot(dx, dz); a = np.arctan2(dx, dz)
    rows = np.floor(b.y0 + (ys + .5 - b.y0) * b.cp).astype(int)
    Rr = np.array([Rof(int(y)) for y in rows])
    cut = r + 0.5 * (np.abs(np.sin(a)) + np.abs(np.cos(a))) > Rr + slack
    b.occ[xs[cut], ys[cut], zs[cut]] = 0


def groove(b):
    """竹骨: 每一列、每一根只挑「表面上最靠近子午線」那一格當竹骨, 它兩旁的表面往裡凹一格。
    竹骨就比旁邊高一點, 斜著看時竹骨的側面也看得到, 線不會斷。挑出來的竹骨格子記在 b.rib_set"""
    occ = b.occ; body = occ == b.body + 1
    rib = set()
    for y in sorted(set(np.nonzero(body.any(axis=(0, 2)))[0].tolist())):
        sl = body[:, y, :]
        exp = sl & ~(np.roll(sl, 1, 0) & np.roll(sl, -1, 0) & np.roll(sl, 1, 1) & np.roll(sl, -1, 1))   # 這一層露在外面的格子
        xs, zs = np.nonzero(exp)
        dx, dz = xs + .5 - AX, zs + .5 - b.Zc
        az = np.degrees(np.arctan2(dx, dz)); r = np.hypot(dx, dz)
        cut = np.zeros(len(xs), bool)
        for a in RIB_AZ:
            arc = np.radians(np.abs((az - a + 180) % 360 - 180)) * r
            near = np.nonzero(arc <= RIB_HALF + FLANK)[0]
            if not len(near): continue
            best = near[np.argmin(arc[near])]
            rib.add((int(xs[best]), int(y), int(zs[best])))
            cut[near[near != best]] = True
        occ[xs[cut], y, zs[cut]] = 0
    b.rib_set = rib


# ---------- 光暈: 紙的顏色看「離畫面中間幾度」 ----------
def Q(s):
    """發光量 s → 紙的顏色編號 (0 紅橘, 1 橘, 2 淺橘, 3 淡黃)。對應 PAPER 那串: 6 + round(s) 夾在 3..9"""
    return np.where(s >= 2.5, 3, np.where(s >= 1.5, 2, np.where(s >= -2.5, 1, 0)))


BAND = {3: (2.5, np.inf), 2: (1.5, 2.5), 1: (-2.5, 1.5), 0: (-np.inf, -2.5)}


def fit_rows(az, tier, rows):
    """每一列找 (c, k): s = c - k (1 - cos 離中間的角度), 讓第 0 格那些紙的顏色最多對上"""
    cs = np.arange(-6, 5.01, 0.05); ks = np.geomspace(2, 300, 90)
    out = {}
    for y in sorted(set(rows.tolist())):
        sel = rows == y
        a = np.radians(az[sel]); t = tier[sel]
        u = 1 - np.cos(a)
        s = cs[:, None, None] - ks[None, :, None] * u[None, None, :]
        ok = (Q(s) == t[None, None, :])
        score = ok.sum(-1).astype(float)
        lo = np.array([BAND[int(v)][0] for v in t]); hi = np.array([BAND[int(v)][1] for v in t])
        marg = np.minimum(s - lo[None, None, :], hi[None, None, :] - s); marg = np.where(ok, np.minimum(marg, 1.0), 0).sum(-1)
        best = np.unravel_index(np.argmax(score * 100 + marg), score.shape)
        out[y] = (float(cs[best[0]]), float(ks[best[1]]), int(score[best]), int(sel.sum()))
    return out


def want(row, rib, D, c, k, og):
    """立體設計: 一格紙或竹骨在「離畫面中間 D 度」時應該是什麼顏色"""
    t = int(Q(c - k * (1 - math.cos(math.radians(D - og)))))
    paper = CG if (row in EDGE_ROWS and abs(D) > EDGE_A) else t
    if not rib: return paper
    if abs(D) < SW: return CE
    return CH if ROW_H[0] <= row <= ROW_H[1] else paper


# 每種「應該的顏色」畫成別的顏色的代價 (光暈差一階 4、紙畫成竹骨或反過來 8、E/H 搞混 2、外框色畫成紅橘 3)
COST = np.full((NC, NC), 8.0)
for _t in range(4):
    COST[_t, :4] = 4.0
COST[CE, CH] = COST[CH, CE] = 2.0
COST[CG, CA] = 3.0
np.fill_diagonal(COST, 0.0)

WS = np.geomspace(0.004, 0.6, 40)
G0S = np.linspace(-0.3, 1.2, 121)


def solve(cost, cz_modes):
    """一格的顏色要跟著角度變: 引擎只能做「朝鏡頭程度 cz 分 7 段、每段一個顏色」(段寬 w、中心 g0)。
    cost[48, NC] = 這格在第 k 格畫成第 c 色的代價 (看不到的格全是 0); 找 (法向量, w, g0) 和 7 段的顏色讓總代價最小。"""
    fr = np.nonzero(cost.any(1))[0]
    cf = cost[fr]
    best = None
    for mode, cz in cz_modes:
        x = (cz[fr][None, None, :] - G0S[None, :, None]) / WS[:, None, None]       # (w, g0, 看得到的格)
        band = np.clip(np.round(x), -3, 3).astype(int) + 3
        marg = np.where(np.abs(x) > 3.5, 9.0, np.abs((x - np.floor(x)) - 0.5))   # 離四捨五入的邊界多遠
        shp = band.shape[:2]
        tab = np.zeros(shp + (7, NC))
        for bb in range(7):
            tab[..., bb, :] = ((band == bb).reshape(-1, len(fr)).astype(float) @ cf).reshape(shp + (NC,))
        tot = tab.min(-1).sum(-1)
        mm = marg.min(-1)
        score = tot - np.minimum(mm, 0.15) * 2
        i, j = np.unravel_index(np.argmin(score), score.shape)
        if best is None or score[i, j] < best[0]:
            used = [(band[i, j] == bb).any() for bb in range(7)]
            cols = [int(np.argmin(tab[i, j, bb])) if used[bb] else -1 for bb in range(7)]
            best = (score[i, j], float(tot[i, j]), mode, WS[i], G0S[j], cols, float(mm[i, j]))
    _, tot, mode, w, g0, cols, mm = best
    for bb in range(7):                                                            # 沒用到的段: 抄隔壁
        if cols[bb] < 0:
            nb = [cols[x] for x in sorted(range(7), key=lambda x: abs(x - bb)) if cols[x] >= 0]
            cols[bb] = nb[0] if nb else CA
    return tot, mode, w, g0, cols, mm


def finish(b, m):
    occ = b.occ; filled = occ > 0
    Xc, Zc = m.axis; cphi, sphi = math.cos(b.phi), math.sin(b.phi)
    pal = m.pal
    hexcode = {}
    def hex_of(code):
        code = int(code)
        if code not in hexcode:
            f, t = pal.split(code); hexcode[code] = pal.fams[f]['colors'][t]
        return hexcode[code]
    famcache = {}
    def fam(cols, unlit=False):
        key = (tuple(cols), unlit)
        if key not in famcache: famcache[key] = pal.fam(list(cols), unlit=unlit)
        return famcache[key]
    inner = filled.copy()
    for ax_ in range(3):
        for sh in (1, -1): inner &= np.roll(filled, sh, ax_)
    offx, offy = int(S / 2 - math.floor(Xc)), int(S / 2 + m.vshift - b.y0)
    front = {key: (u - offx, v - offy) for u, v, key in b.hit_pass(occ, 0, m.axis, m.vshift)}
    rim = boundary(b.mask)                                                          # 原圖最外圈: 第 0 格會被描邊蓋住, 顏色不用管
    G = np.zeros(occ.shape, np.float32); GZ0 = np.zeros(occ.shape, np.float32)
    N = m.N.copy(); O = m.O.copy()

    # ---- 紙身 (裡面的格子也一起上色: 斜著看時光線可能從表面兩格的縫鑽進第二層) ----
    xs, ys, zs = np.nonzero(occ == b.body + 1)
    n = len(xs)
    az = np.degrees(np.arctan2(xs + .5 - Xc, zs + .5 - Zc))
    rows = np.floor(b.y0 + (ys + .5 - b.y0) * b.cp).astype(int)                     # 這格屬於原圖第幾列
    orig = np.full(n, -1)                                                          # 第 0 格看得到、不在最外圈的: 原圖的顏色編號
    for i in np.nonzero(~inner[xs, ys, zs])[0]:
        x, y, z = int(xs[i]), int(ys[i]), int(zs[i])
        p = front.get((x, y, z))
        if p is None or not (0 <= p[0] < 96 and 0 <= p[1] < 96) or rim[p[1], p[0]]: continue
        orig[i] = ID.get(hexat(b.a, p[0], p[1]), -1)
    rib = np.array([(int(x), int(y), int(z)) in b.rib_set for x, y, z in zip(xs, ys, zs)])
    # 光暈: 每一列 (c, k) 用原圖第 0 格的紙配; 原圖的光暈中心比竹骨中線偏左一點, 整體偏 og 度
    sel = (orig >= 0) & (orig <= CI) & ~rib
    bestfit = None
    for og in np.arange(-2.0, 1.01, 0.25):
        f_ = fit_rows(az[sel] - og, orig[sel], rows[sel])
        tot = sum(v[2] for v in f_.values())
        if bestfit is None or tot > bestfit[0]: bestfit = (tot, og, f_)
    _, OG, fits = bestfit
    b.glow_fit, b.glow_og = fits, OG
    cr = np.array([fits.get(int(y), (-6.0, 20.0))[0] for y in rows]); kr = np.array([fits.get(int(y), (-6.0, 20.0))[1] for y in rows])

    # 解析解: 紙 = 光暈 (PAPER), 最貼黑箍兩列的紙 = 兩端外框色 (PAPER_EDGE), 竹骨 = E/H 或 E/紙
    PAPER = fam([A_, A_, A_, A_, B_, B_, B_, B_, C_, I_]); PAPER_EDGE = fam([G_, G_, G_, G_, A_, A_, A_])
    RIBM = fam([H_, H_, H_, H_, E_, E_, E_]); RIBC = fam([A_, A_, A_, A_, E_, E_, E_])
    K = 10.0
    s0 = cr - kr * (1 - np.cos(np.radians(az - OG)))
    e = np.zeros(n)
    for c0 in range(4):                                                            # 原圖第 0 格差一點的紙: 小偏移補到對 (留一點餘裕)
        lo, hi = BAND[c0]
        sl = (orig == c0) & ~rib
        e = np.where(sl & (s0 < lo + 0.12), lo + 0.12 - s0, e)
        e = np.where(sl & (s0 > hi - 0.12), hi - 0.12 - s0, e)
    midrow = (rows >= ROW_H[0]) & (rows <= ROW_H[1])
    edgerow = np.isin(rows, EDGE_ROWS)
    sw_gz = cphi * (math.cos(math.radians(SW)) - 0.5 / K); ed_gz = cphi * (math.cos(math.radians(EDGE_A)) - 0.5 / K)
    code = np.where(rib, np.where(midrow, pal.code(RIBM, 3), pal.code(RIBC, 3)),
                    np.where(edgerow, pal.code(PAPER_EDGE, 3), pal.code(PAPER, 6)))
    g = np.where(rib | edgerow, K / (4 * cphi), kr / (4 * cphi))
    gz = np.where(rib, sw_gz, np.where(edgerow, ed_gz, cphi * (kr - cr - e) / kr))
    an = np.radians(np.where(rib | edgerow, az, az - OG))
    # 法向量: 水平方向用方位 (發光只看這一份), 上下傾斜照輪廓斜率 (不然靠黑箍那幾列, 算圖會把深度落差當成輪廓畫出深色點);
    # 傾斜讓水平那份變短, G、GZ0 跟著補回來
    Rg = {y: (b.R_row.get(y + 1, b.R_row[y]) - b.R_row.get(y - 1, b.R_row[y])) / 2 for y in b.R_row}
    dR = np.array([Rg.get(int(y), 0.0) for y in rows])
    nh = np.maximum(1 / np.sqrt(1 + dR * dR), 0.3); ny = -np.sign(dR) * np.sqrt(1 - nh * nh)
    m.V[xs, ys, zs] = code; G[xs, ys, zs] = g / nh; GZ0[xs, ys, zs] = gz * nh - ny * sphi
    N[xs, ys, zs] = np.stack([nh * np.sin(an), ny, nh * np.cos(an)], -1)

    # ---- 48 格: 每格紙/竹骨看得到時「應該」是什麼顏色 → 代價表; 解析解對不上的格子 (多半是原圖竹骨沒畫在子午線上) 再解一次 ----
    idx = {(int(x), int(y), int(z)): i for i, (x, y, z) in enumerate(zip(xs, ys, zs))}
    costs = {}
    for k in range(48):
        seen = {idx[key] for _, _, key in b.hit_pass(occ, TH[k], m.axis, m.vshift) if key in idx}
        for i in seen:
            if k == 0 and orig[i] < 0: continue
            c_ = costs.setdefault(i, np.zeros((48, NC)))
            if k == 0:
                c_[0] = 1000.0; c_[0, orig[i]] = 0.0                                 # 第 0 格一定是原圖
            else:
                D = (az[i] + TH[k] + 180) % 360 - 180
                c_[k] = COST[want(rows[i], rib[i], D, cr[i], kr[i], OG)]
    fams_cols = {}
    for f_, t0 in ((PAPER, 6), (PAPER_EDGE, 3), (RIBM, 3), (RIBC, 3)):
        fams_cols[pal.code(f_, t0)] = ([ID[h] for h in pal.fams[f_]['colors']], t0)
    def shown(i):
        cols, t0 = fams_cols[int(code[i])]
        cz = cphi * np.cos(an[i] + np.radians(TH))
        sh = np.clip(np.round(np.float32(g[i]) * 4 * (cz - np.float32(gz[i]))), -3, 3).astype(int)
        return np.array(cols)[np.clip(t0 + sh, 0, len(cols) - 1)]
    stats = dict(cand=0, base=0.0, solved=0, cost=0.0, worst=[])
    for i, cost in costs.items():
        base = cost[np.arange(48), shown(i)].sum()
        if base <= 0: continue
        stats['cand'] += 1; stats['base'] += base
        x, y, z = int(xs[i]), int(ys[i]), int(zs[i])
        modes = [(('r', a_), cphi * np.cos(np.radians(a_ + TH))) for a_ in (az[i] - OG, az[i], az[i] + 90, az[i] - 90)]
        modes.append((('c', 0.0), cphi * np.cos(np.radians(TH))))
        tot, mode, w, g0, cols, mm = solve(cost, modes)
        if tot >= base: continue
        a_ = math.radians(mode[1])
        m.V[x, y, z] = pal.code(fam([HEXES[c] for c in cols]), 3)
        G[x, y, z] = 1 / (4 * w) / nh[i]; GZ0[x, y, z] = g0 * nh[i] - ny[i] * sphi
        N[x, y, z] = (nh[i] * math.sin(a_), ny[i], nh[i] * math.cos(a_))
        stats['solved'] += 1; stats['cost'] += tot
        if tot >= 4: stats['worst'].append((round(tot, 1), int(rows[i]), round(float(az[i]), 1), mode[0], round(mm, 2), ''.join('ABCIEHG'[c] for c in cols)))
    b.solve_stats = stats
    oG, oF = pal.auto(G_), pal.auto(F_)
    O[(occ == b.body + 1) & (O == oF)] = oG                                         # 紙身的描邊一律深紅外框色

    # ---- 黑箍、吊線、穗子: 不受光 (轉到哪都一樣), 顏色只看高度 ----
    for pid in (b.cap_t, b.cap_b):
        px, py, pz = np.nonzero(occ == pid + 1)
        for y in np.unique(py):
            s_ = py == y
            m.V[px[s_], py[s_], pz[s_]] = pal.code(fam([b.col.get((40, int(y)), D_)], True), 0)
        O[px, py, pz] = oF
    px, py, pz = np.nonzero(occ == b.wire + 1); m.V[px, py, pz] = pal.code(fam([F_], True), 0)
    px, py, pz = np.nonzero(occ == b.string + 1); m.V[px, py, pz] = pal.code(fam([E_], True), 0)
    px, py, pz = np.nonzero(occ == b.bell + 1)
    m.V[px, py, pz] = pal.code(fam([E_], True), 0)
    for yy in (py.min(), py.max()):
        s_ = py == yy; m.V[px[s_], py[s_], pz[s_]] = pal.code(fam([H_], True), 0)
    O[px, py, pz] = pal.auto(H_)
    m.G, m.GZ0, m.N, m.O = G, GZ0, N, O
    m.ground = None                                                                 # 吊著的燈籠: 地上不畫影子
