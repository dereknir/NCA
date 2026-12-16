"""紅色腳踏車 (クローバー) — 立體轉盤規格。重做: 真的有寬度的淑女車 + 一叢有深度的草

實體: 暗紅色車架的淑女車, 側面朝鏡頭 (車頭在原圖左邊), 立在長草裡。
- 車身中線 = 轉軸平面 (zoff 0)。原圖每個像素都「沿著畫原圖那台相機的視線」往前後長出厚度
  (extrude: 一格立體只對到原圖一格), 所以第 0 格不多不少就是原圖。
- 車輪: 外胎 (黑) 3 格寬、內圈 (深灰) 3 格寬、輻條 1 格, 輪軸是橫穿的小圓柱 (Z ±3)。側面看本來就薄。
- 車架: 主管 3 格寬; 前叉、後下叉、後上叉分成左右兩支 (Z ±1..±3) 夾著輪子, 側面看是兩條。
- 龍頭把手: 從龍頭往左右兩邊張開 (Z ±8), 再往後彎; 握把是沿 Z 方向的短圓柱 (原圖那顆圓頭就是握把的端面), 兩邊各一支。
- 菜籃: 真的盒子 (寬 18、深 14), 上面開口挖空, 每一面都是原圖的灰網格 (淺灰底 + 深灰點, 外框深灰)。
- 座墊: 扁橢球 (寬 4 格半徑), 頂面黑灰、底和邊是黑色。
- 後貨架: 紅色扁盒 (深 10), 用兩支直立撐桿 (左右各一) 撐在後輪軸上。
- 踏板: 曲柄軸橫穿車架; 近側 (Z+) 曲柄往後, 踏板沿著後下叉; 遠側 (Z-) 曲柄往前上, 踏板躲在下管後面; 鏈盤在近側。
- 後輪中柱腳架: 左右兩支從後輪軸往下撐到輪胎底的高度, 微微張開。
- 草: 原圖的每一撮草 (依顏色、8 連通、每 6 欄切一撮) 在不同深度各放兩份 (前 0..+8、後 -14..-3),
  合起來是一叢 28 格深的草, 車輪底陷在裡面。後面那份比地面低的部分切掉, 不會沉到地下。
- 所有沿視線長出來的零件, 背面、側面的顏色 = 那一格原圖的顏色 (車架、輪子前後本來就一樣; 沒有字)。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=10, nz=96)

TIRE, RIM, SPOKE = '#15161b', '#3a3f4b', '#8a93a3'
RED, DRED, DDRED = '#b83a48', '#8a2434', '#5a1424'
MESH, MESHD = '#b9c1cc', '#5b6372'
SEAT = '#2b2f3a'
GA, GB = '#1f5a2a', '#5fc24a'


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


def extrude(b, m, layers, name='ext', floor=None):
    """原圖 m 這幾格沿相機視線長出厚度。layers = [(lo, hi), ...]: 每個是 zoff 範圍 (純數字或 96×96 陣列)。
    每一格立體只對到原圖一格, 所以正面時不會多出格子。顏色 = 那一格原圖的顏色"""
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
    dflt = Counter(Hm[m].tolist()).most_common(1)[0][0] if m.any() else None

    def hid(X, Y, Z, n):
        x, y = b.to_spr(X, Y, Z)
        x, y = int(math.floor(x)), int(math.floor(y))
        if 0 <= x < 96 and 0 <= y < 96 and m[y, x]: return Hm[y, x]
        return dflt                                                              # 對不到這個零件的格子: 用零件最多的顏色 (不要抓到草的綠)
    pid = b.add(name, np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=hid)
    b.set_light(pid, 'own')
    return pid


def build(b):
    b._hex = Hm = hexmap(b)
    M = b.mask
    ys, xs = np.mgrid[0:96, 0:96]
    col = lambda *cs: np.isin(Hm, cs) & M
    used = np.zeros((96, 96), bool)

    def grab(m):
        m = m & ~used; used[:] |= m; return m

    # 輪子中心 (外胎的外框)
    tire = col(TIRE)
    def wc(x0, x1):
        q = tire & (xs >= x0) & (xs <= x1) & (ys >= 50)
        yy, xx = np.nonzero(q)
        return (xx.min() + xx.max() + 1) / 2, (yy.min() + yy.max() + 1) / 2, (xx.max() - xx.min() + 1) / 2
    fx, fy, fR = wc(0, 40); rx, ry, rR = wc(56, 95)
    b.wheels = (fx, fy, fR, rx, ry, rR)

    # 1) 把手: 第 32..35 列 x≥38 的深灰線 + 握把 (黑框)
    hb = grab(col(RIM, TIRE) & (ys <= 35) & (xs >= 38))
    grip = hb & (xs >= 49)
    bar = hb & ~grip
    zb = np.clip((xs - 40.0) / 9.0, 0, 1) * 8.0                                 # 越往後越往外張
    lo1, hi1 = np.maximum(zb - 1.4, -0.6), zb + 0.6
    for q in (extrude(b, bar, [(lo1, hi1), (-hi1, -lo1)], 'bar'), extrude(b, grip, [(6.5, 11.5), (-11.5, -6.5)], 'grip')):
        b.set_outline(q, TIRE)                                                  # 預設會抓到旁邊草的綠邊
    # 龍頭立管 (菜籃右邊那條深灰) + 頭管
    stem = grab(col(RIM) & (xs >= 37) & (xs <= 41) & (ys <= 43))
    extrude(b, stem, [(-1.2, 1.2)], 'stem')

    # 2) 菜籃: 真的盒子, 上面開口
    bk = grab(col(MESH, MESHD) & (ys <= 46))
    yy, xx = np.nonzero(bk)
    bx0, bx1 = xx.min(), xx.max() + 1
    D = 7.0
    Ytop = b.P(30, yy.min(), -D)[1]; Ybot = b.P(30, yy.max() + 1, D)[1]
    zc = b.Zc
    box = (b.X >= bx0) & (b.X < bx1) & (b.Yv >= Ytop) & (b.Yv < Ybot) & (np.abs(b.Z - zc) < D)
    inner = (b.X >= bx0 + 1) & (b.X < bx1 - 1) & (b.Yv < Ybot - 1) & (np.abs(b.Z - zc) < D - 1)
    box &= ~inner
    b.bk = (bx0, bx1, Ytop, Ybot, D)

    def bkhid(X, Y, Z, n):
        # 面上的局部座標: 前後面用 X, 左右面用 Z; 邊框深灰, 中間淺灰網 + 深灰點 (隔列隔欄)
        if n[1] < -0.7: return MESHD if (int(X) + int(Z)) % 2 == 0 else MESH        # 籃底 / 杯口邊
        u = X if abs(n[2]) >= abs(n[0]) else Z - zc + 40
        edge = (Y < Ytop + 1) or (Y > Ybot - 1) or X < bx0 + 1 or X > bx1 - 1 or abs(Z - zc) > D - 1
        if edge: return MESHD
        return MESHD if (int(Y) % 2 == 0 and int(u) % 2 == 0) else MESH
    pb = b.add('basket', np.zeros((96, 96), bool), box, zc=zc, hidden=bkhid); b.set_light(pb, 'own')

    # 3) 座墊: 扁橢球
    st = grab(col(TIRE, SEAT) & (ys >= 40) & (ys <= 47) & (xs >= 56) & (xs <= 76))
    yy, xx = np.nonzero(st)
    sc = b.P((xx.min() + xx.max() + 1) / 2, (yy.min() + yy.max() + 1) / 2, 0)
    sxr = (xx.max() - xx.min() + 1) / 2
    def sthid(X, Y, Z, n): return SEAT if n[1] < -0.5 else TIRE
    ps = b.ellipsoid3d(sc, (sxr, 2.6, 4.5), hidden=sthid); b.set_light(ps, 'own')
    b.seat = ps

    # 4) 後貨架: 紅色扁盒
    rk = grab(col(RED, DDRED) & (ys >= 49) & (ys <= 58) & (xs >= 64))
    yy, xx = np.nonzero(rk)
    RD = 5.0
    rY0 = b.P(75, yy.min(), -RD)[1]; rY1 = b.P(75, yy.max() + 1, RD)[1]
    rkv = (b.X >= xx.min()) & (b.X < xx.max() + 1) & (b.Yv >= rY0) & (b.Yv < rY1) & (np.abs(b.Z - zc) < RD)
    def rkhid(X, Y, Z, n):
        if n[1] < -0.5: return RED
        if Y > rY1 - 1.2: return DDRED
        return RED if Y < rY0 + 2 else DDRED
    pr = b.add('rack', np.zeros((96, 96), bool), rkv, zc=zc, hidden=rkhid); b.set_light(pr, 'own')
    # 貨架撐桿: 左右各一支, 沿後輪那條直輻條往下到輪軸
    for s in (1, -1):
        b.wire([b.P(rx - .5, yy.max() + 1, s * 4), b.P(rx - .5, ry - .5, s * 4)], DDRED)

    # 5) 鏈盤 (近側)
    ring = grab(col(DDRED, DRED) & (xs >= 43) & (xs <= 52) & (ys >= 65) & (ys <= 73))
    extrude(b, ring, [(1.5, 2.6)], 'ring')

    # 6) 車架 (紅): 前叉 / 後叉分左右兩支, 主管 3 格寬
    frame = grab(col(RED, DRED, DDRED))
    fork = frame & (xs <= 38) & (ys >= 47)
    rear = frame & (((xs >= 52) & (ys >= 67)) | ((xs >= 65) & (ys >= 52)))
    main = frame & ~fork & ~rear
    # 前叉: 上半段一整支, 下半段 (第 56 列以下) 漸漸分開夾住輪子
    t = np.clip((ys - 54.0) / 10.0, 0, 1)
    flo = 1.0 * t - 1.2 * (1 - t); fhi = 1.2 + 1.3 * t
    extrude(b, fork, [(flo, fhi), (-fhi, -flo)], 'fork')
    extrude(b, rear, [(0.8, 2.8), (-2.8, -0.8)], 'stays')
    extrude(b, main, [(-1.2, 1.2)], 'frame')

    # 7) 車輪: 外胎、內圈、輻條
    def near(cx, cy, R): return (xs + .5 - cx) ** 2 + (ys + .5 - cy) ** 2 <= (R + 1.5) ** 2
    wheel = near(fx, fy, fR) | near(rx, ry, rR)
    extrude(b, grab(col(TIRE) & wheel), [(-1.6, 1.6)], 'tire')
    extrude(b, grab(col(RIM) & wheel), [(-1.2, 1.2)], 'rim')
    extrude(b, grab(col(SPOKE) & wheel), [(-0.6, 0.6)], 'spoke')
    for cx, cy in ((fx, fy), (rx, ry)):
        b.cyl3d(b.P(cx - .5, cy - .5, 3.2), b.P(cx - .5, cy - .5, -3.2), 1.0, color=RIM)

    # 8) 曲柄 + 踏板
    cxk, cyk = 47.5, 69.0
    b.cyl3d(b.P(cxk, cyk, 5), b.P(cxk, cyk, -5), 1.0, color=RIM)
    b.wire([b.P(cxk, cyk, 4.5), b.P(53.5, 71.5, 4.5)], RIM)                    # 近側曲柄往後
    b.box3d(b.P(54.0, 71.5, 6.5), (3, 1.4, 4), color=TIRE)
    b.wire([b.P(cxk, cyk, -4.5), b.P(45.0, 62.5, -4.5)], RIM)                  # 遠側曲柄往前上
    b.box3d(b.P(44.8, 62.0, -6.5), (3, 1.4, 4), color=TIRE)

    # 9) 中柱腳架: 從後輪軸往下, 左右張開
    for s in (1, -1):
        b.wire([b.P(rx - .5, ry + .5, s * 3.5), b.P(rx - .5, ry + 15.5, s * 6.5)], RIM)

    # 10) 草: 一撮一撮放在不同深度
    grass = grab(col(GA, GB))
    Yg = b.y0 + (93 - b.y0) / b.cp                                             # 地面 (中線那排草的底)
    lab = np.zeros((96, 96), np.int32); k = 0
    for c in (GA, GB):
        l, n = cc8(grass & (Hm == c))
        for i in range(1, n + 1):
            q = l == i
            for band in np.unique(xs[q] // 6):
                k += 1; lab[q & (xs // 6 == band)] = k
    front_lo = np.zeros((96, 96)); back_lo = np.zeros((96, 96))
    for i in range(1, k + 1):
        h = (i * 2654435761) & 0xffff
        front_lo[lab == i] = (h % 9) * 1.0                                      # 0..8
        back_lo[lab == i] = -3.0 - ((h >> 5) % 12)                              # -3..-14
    extrude(b, grass, [(front_lo - 0.5, front_lo + 1.0)], 'grassF')
    extrude(b, grass, [(back_lo - 0.5, back_lo + 1.0)], 'grassB', floor=Yg)

    # 剩下沒認領的 (理論上沒有)
    left = M & ~used
    if left.any(): extrude(b, left, [(-1.2, 1.2)], 'rest')
    b.dropped = b.clip_to_sprite(grow=0)
    b.exact = exact_clip(b)


def exact_clip(b, rounds=6):
    """用跟算圖一樣的光線看正面: 打到原圖輪廓外面的格子 (斜階梯的角) 挖掉, 重複到沒有"""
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
