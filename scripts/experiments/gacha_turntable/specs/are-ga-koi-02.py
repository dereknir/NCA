"""微波爐 (あれが恋だったのかな) — 立體轉盤規格 (施工中)"""
import math
import numpy as np
from parts import *
from paintkit import *

D = 46.0                                  # 機身真正的深度
ZF = 0.0                                  # 正面那片離轉軸往前幾格
K = 6 / D                                 # 斜畫: 往後 46 格, 畫面往右偏 6 格、往上 6 格
KV = 0.018                                # 往上那 6 格: 大部分交給相機俯角, 留一點給 kv (頂面才會選原圖那面)
PHI = math.degrees(math.asin(6 / D - KV))
KW = dict(phi=PHI, nz=128, oblique=dict(k=K, kv=KV, zref=ZF, fade=60))

X0, X1 = 10, 77                           # 機身左右 (原圖第 10 欄到第 76 欄)
DOOR_W, DOOR_T, DOOR_TH = 46.0, 2.0, 95.0  # 門寬、門厚、打開幾度
HINGE_X = 11.0                            # 門軸那條直線 (立體的 X)
CX0, CX1, CDEP = 17, 55, 32.0             # 爐腔開口左右 (原圖第 17..54 欄)、深度
CXL, FRAME = 13, 2.0                      # 爐腔裡面的左緣 (比開口寬)、門口那圈面板的厚度
PLATE_X, PLATE_R, PLATE_D = 36.0, 15.5, 16.0   # 轉盤中心那欄、半徑、離正面多深


def rows(b, y, z=ZF):
    return b.P(0, y, z)[1]


def build(b):
    Zc = b.Zc
    top, bot = rows(b, 32), rows(b, 73)
    zf = Zc + ZF
    cy0, cy1 = rows(b, 38), rows(b, 67)                     # 爐腔上下 (正面那片)
    # 爐腔內襯 (深灰), 要比機身先放才拿得到那些格子
    # 爐腔比門口往左多 5 格 (藏在門口左邊那塊面板後面): 第 0 格從門口看進去只看得到後壁和地板, 看不到左內壁,
    # 這樣左內壁整面都是同一個深灰, 轉開時不會被原圖那幾欄拉長的顏色弄成一條一條
    b.liner = b.box3d(((CXL + CX1) / 2, (cy0 + cy1) / 2, zf - (CDEP + 1) / 2),
                      (CX1 - CXL + 2, cy1 - cy0 + 2, CDEP + 1), color='#3a3f4b')
    b.body = b.box3d(((X0 + X1) / 2, (top + bot) / 2, zf - D / 2), (X1 - X0, bot - top, D))
    b.carve(lambda X, Y, Z: (X >= CXL) & (X < CX1) & (Y >= cy0) & (Y < cy1) & (Z >= zf - CDEP) & (Z < zf - FRAME))
    b.carve(lambda X, Y, Z: (X >= CX0) & (X < CX1) & (Y >= cy0) & (Y < cy1) & (Z >= zf - FRAME - 1) & (Z < zf + 1))
    fill_inner_edges(b, b.liner, (b.X >= CXL - 1) & (b.X < CX1 + 1) & (b.Yv >= cy0 - 1) & (b.Yv < cy1 + 1) & (b.Z >= zf - CDEP - 1))
    # 轉盤: 架在一圈滾輪環上, 盤高 3 格。原圖的橢圓沒有斜畫的偏移, 所以盤子往後一點點往左錯開 (正面那一刻才是正的橢圓)
    pz = zf - PLATE_D
    pbot, ptop = cy1 - 1, cy1 - 4
    b.ring_pid = b.cyl3d((PLATE_X - K * PLATE_D, cy1, pz), (PLATE_X - K * PLATE_D, pbot, pz), 9.0, color='#5b6372')
    xc = PLATE_X - K * (zf - b.Z)
    vox = ((b.X - xc) ** 2 + (b.Z - pz) ** 2 <= PLATE_R ** 2) & (b.Yv >= ptop) & (b.Yv < pbot)
    b.plate = b.add('extra', np.zeros((96, 96), bool), vox, zc=pz, hidden='#b9c1cc')
    # 炸開的蛋: 原圖那一坨黃色 (含深黃外框) 往前後鼓起來, 坐在盤子上
    b.yolk = b.inflate((26, 53, 39, 60), k=1.4, zoff=ZF - 20.0, colors={'#f8d040', '#d8b050'})
    # 門: 鉸鏈在正面左邊那條直線, 往前打開 95 度
    th = math.radians(DOOR_TH)
    ux, uz = math.cos(th), math.sin(th)
    nx, nz = -math.sin(th), math.cos(th)
    dtop, dbot = rows(b, 34), rows(b, 73)
    hx, hz = HINGE_X, zf
    c = (hx + ux * DOOR_W / 2 + nx * DOOR_T / 2, (dtop + dbot) / 2, hz + uz * DOOR_W / 2 + nz * DOOR_T / 2)
    b.door = b.box3d(c, (DOOR_W, dbot - dtop, DOOR_T), yaw=-DOOR_TH)
    # 門斜 5 度, 立體格子排成階梯; 外側每一階的凹角補一格, 不然斜著看光線會從凹角鑽到門的內側, 窗上冒出一列亮點
    dm = b.occ == b.door + 1
    sh = lambda a, d: np.roll(a, tuple(-k for k in d), axis=(0, 1, 2))
    b.occ[(b.occ == 0) & sh(dm, (1, 0, 0)) & sh(dm, (0, 0, 1))] = b.door + 1
    # 四隻腳
    ft, fb = rows(b, 73), rows(b, 76)
    b.feet = []
    for x0, x1 in ((12, 18), (70, 76)):
        for z0, z1 in ((ZF - 6, ZF - .5), (ZF - D + .5, ZF - D + 6)):
            b.feet.append(b.box3d(((x0 + x1) / 2, (ft + fb) / 2, Zc + (z0 + z1) / 2), (x1 - x0, fb - ft, z1 - z0), color='#5b6372'))
    # 電線: 從背面控制面板那一側的下方出來, 垂到桌面, 在機身後面的桌面上彎一下, 尾端一個插頭
    zb = zf - D
    yf = rows(b, 76)                                         # 桌面 (腳底)
    r = 0.8; yc = yf - r
    chain = [(66.0, rows(b, 64), zb + .5), (66.0, rows(b, 64) + 1, zb - 2.5), (65.0, yc, zb - 4.5), (61.0, yc, zb - 7.0),
             (55.0, yc, zb - 8.2), (49.0, yc, zb - 7.6), (45.0, yc, zb - 5.8)]
    b.cord = [b.cyl3d(p0, p1, r, color='#5b6372') for p0, p1 in zip(chain, chain[1:])]
    b.plug = b.box3d((42.6, yf - 1.6, zb - 4.6), (4.0, 3.2, 4.4), yaw=-35, color='#e3e8ee')
    b.g = dict(top=top, bot=bot, zf=zf, zb=zb, cy0=cy0, cy1=cy1, yf=yf)
    b.clip_to_sprite(keep=tuple(b.cord) + (b.plug,))
    clip_part(b, b.yolk, b.parts[b.yolk]['mask'])            # 蛋前面那半邊斜畫會往左多出半格: 修回原圖的輪廓
    pm = np.zeros((96, 96), bool)                            # 盤子: 修到原圖那個橢圓 (含蛋擋住的那塊), 不然多出來的邊會帶著爐腔的深色
    for (x, y), h in b.col.items():
        if 58 <= y <= 65 and 19 <= x <= 52 and h in ('#b9c1cc', '#8a93a3', '#e3e8ee', '#f8d040', '#d8b050', '#ffffff', '#d8d0c0'): pm[y, x] = True
    clip_part(b, b.plate, pm)
    fix_edges(b)


def fill_inner_edges(b, pid, region):
    """爐腔內的凹角 (牆跟牆、牆跟地板交界那一條) 補一格: 光線會從凹角的斜縫鑽進牆裡,
    看到牆裡面的格子 (那些格子是照原圖正面上色的白色), 變成一條亮線"""
    f = b.occ == pid + 1; emp = (b.occ == 0) & region
    sh = lambda a, d: np.roll(a, tuple(-k for k in d), axis=(0, 1, 2))
    dirs = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
    add = np.zeros_like(emp)
    for i, d1 in enumerate(dirs):
        for d2 in dirs[i + 1:]:
            if any(a and c for a, c in zip(d1, d2)): continue          # 同一個軸的不算
            add |= sh(f, d1) & sh(f, d2)
    b.occ[emp & add] = pid + 1


def clip_part(b, pid, keep2d):
    """某個零件: 正面那一刻落在 keep2d (原圖座標的布林圖) 外面的格子挖掉"""
    xs, Ys, zs = np.nonzero(b.occ == pid + 1)
    sx, sy = b.to_spr(xs + .5, Ys + .5, zs + .5)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    inside = np.zeros(len(xs), bool); inside[ok] = keep2d[yi[ok], xi[ok]]
    b.occ[xs[~inside], Ys[~inside], zs[~inside]] = 0


def fix_edges(b):
    """描邊顏色 (算圖在前後落差大的地方會畫一圈邊, 顏色取原圖離那格最近的外框):
    - 爐腔裡 (盤子、蛋、地板斜斜地被看到, 一格就差好幾格深) 改用原圖那一格自己的顏色, 蛋用深黃邊, 盤子後緣用盤緣的灰;
      (一格立體的中心投影到原圖會比打到的位置往右下偏約一格, 所以盤子後緣那排用下一列的格子判斷)
    - 門貼著原圖最左邊, 工具找最近外框時會找到門下緣的白色小點, 改回外框色"""
    for (x, y) in list(b.loc_out):
        h = b.col.get((x, y))
        if x <= 10: b.loc_out[(x, y)] = '#5b6372'
        elif 53 <= y <= 60 and 25 <= x <= 40 and h in ('#f8d040', '#d8b050'): b.loc_out[(x, y)] = '#d8b050'
        elif 58 <= y <= 61 and 20 <= x <= 51 and h in ('#b9c1cc', '#e3e8ee', '#8a93a3'): b.loc_out[(x, y)] = '#8a93a3'
        elif CX0 <= x < CX1 and 38 <= y <= 66: b.loc_out[(x, y)] = h


# ---------------- 補畫 ----------------
OUT, BODY, SIDE, DARK, DEEP, MID, HI = '#5b6372', '#e3e8ee', '#b9c1cc', '#3a3f4b', '#2b2f3a', '#8a93a3', '#ffffff'
YEL, YEL2, SHELL = '#f8d040', '#d8b050', '#d8d0c0'


def door_uv(ctx):
    """畫面每格打到門的哪裡: s = 從門軸沿著門往外幾格 (0..46), dn = 從門的內側面往外側面幾格"""
    h = hits(ctx); th = math.radians(DOOR_TH); zf = ctx['b'].g['zf']
    dx, dz = h['X'] - HINGE_X, h['Z'] - zf
    return dx * math.cos(th) + dz * math.sin(th), -dx * math.sin(th) + dz * math.cos(th)


VIEW_DEGS = (90, 180, 270)


def _toward(b, d):
    """跟 parts.paint 一樣的「從物件看向那個角度的相機」方向 (用來判斷一格表面歸哪張補畫圖)"""
    th = math.radians(d); ku, kv, _ = obl_k(b.obl, th)
    a_, b_, c_ = ku * b.cp, -(b.sp + kv), b.cp
    v = np.array([a_ * math.cos(th) - c_ * math.sin(th), b_, a_ * math.sin(th) + c_ * math.cos(th)])
    return v / np.linalg.norm(v)


def finish(a, ctx, own, keep):
    """把設計好的圖 (只有 keep 的地方算數) 變成真正交出去的補畫圖。
    算圖上色的規則: 歸這張圖管的每格立體, 顏色取自它在這張圖上「最後一次被打到、而且不透明的畫面格」
    (先 1 倍取樣掃一次、再 2 倍取樣掃一次); 都透明就保留原本的顏色。這個角度的畫面跟立體格子沒有一格對一格,
    每格立體常常最後是落在「下面那一格」, 1 格寬的細節 (散熱縫、反光線) 就會被上下格蓋掉或變粗。所以這裡改成:
    - own 零件 (這張圖要畫的外殼、門) 的每格立體: 把它想要的顏色 (它在 1 倍取樣時打到那一格的設計色;
      第 0 格看得到的格子 = 原圖那一格的顏色) 寫到它「最後被打到的那一格」, 其他格都透明;
      兩格立體搶同一格時, 讓那一格畫面真正顯示的那格立體贏;
    - 其他零件 (爐腔裡的盤子、蛋、內壁) 第 0 格看得到的: 它們會碰到的畫面格一律透明 (保持原圖的顏色)。"""
    b, m = ctx['b'], ctx['model']; deg = ctx['deg']
    degs = [0] + list(VIEW_DEGS)
    dirs = np.stack([_toward(b, d) for d in degs])
    def best(key):
        sc = dirs @ m.N[key]; k = int(np.argmax(sc))
        return degs[k] if sc[k] >= 0.05 else None
    def base(key):
        f, t = m.pal.split(int(m.V[key])); return m.pal.fams[f]['colors'][3]
    hx = lambda px: '#%02x%02x%02x' % tuple(px[:3])
    D = a.copy(); D[~keep, 3] = 0
    if '_seq' not in ctx:                                           # 同一個角度算一次就好 (試不同設計時會呼叫好幾次)
        seq, first = {}, {}
        for sub in (1, 2):
            for u, v, key in b.hit_pass(b.occ, deg, m.axis, m.vshift, sub=sub):
                if sub == 1: first.setdefault(key, (u, v))
                seq.setdefault(key, []).append((u, v))
        ctx['_seq'], ctx['_first'] = seq, first
        ctx['_fh'] = {key for u, v, key in b.hit_pass(b.occ, 0, m.axis, m.vshift)}
    seq, first, fh = ctx['_seq'], ctx['_first'], ctx['_fh']
    shown = {p: k for k, p in first.items()}
    A = D.copy()                                                    # 沒人認領的格子照設計圖 (這個角度看不到、只靠中心投影上色的格子要用)
    want, claim, lock = {}, {}, set()
    mine = lambda key: int(b.occ[key]) - 1 in own
    # (1) 第 0 格看得到、歸這張圖管的格子最優先: 它們碰到的畫面格 (這個角度看不到的: 中心投影到的那一格) 一律透明、鎖住,
    #     透明 = 保持原本的顏色 = 原圖那一格的顏色
    for key in fh:
        if best(key) != deg: continue
        if key in seq: pts = seq[key]
        else:
            u, v = b.project(deg, m.axis, m.vshift, key[0] + .5, key[1] + .5, key[2] + .5)
            pts = [(int(math.floor(u)), int(math.floor(v)))]
        for (pu, pv) in pts:
            if 0 <= pu < A.shape[1] and 0 <= pv < A.shape[0]: A[pv, pu, 3] = 0; lock.add((pu, pv))
    # (2) 其他 own 的格子: 想要的顏色寫到它最後被打到的那一格; 搶同一格時讓那一格畫面真正顯示的立體贏
    for key, pts in seq.items():
        if key in fh or best(key) != deg or not mine(key): continue
        pu, pv = first.get(key, pts[0])
        if not D[pv, pu, 3]: continue
        w = hx(D[pv, pu]); want[key] = w
        lp = pts[-1]
        if lp in lock or (lp in claim and shown.get(lp) == claim[lp]): continue
        claim[lp] = key; A[lp[1], lp[0]] = H(w)
    def final(key):
        c = None
        for (pu, pv) in seq[key]:
            if A[pv, pu, 3]: c = hx(A[pv, pu])
        return c or base(key)
    for key in [k for k in want if final(k) != want[k] and want[k] != base(k) and k not in fh]:
        lp = seq[key][-1]
        if lp not in lock: A[lp[1], lp[0]] = H(want[key])            # 細節搶輸了: 寧可讓隔壁格一起變色 (變粗), 也不要整條不見
    ctx['_bad'] = [k for k in want if final(k) != want[k]]
    return A


def left_view(tmpl, ctx):
    """90 度 = 左側面 + 門的外側。
    左側面: 白殼, 上緣一條跟頂面交界的線和一排反光 (跟正面一樣), 前緣、後緣各一條直線, 靠後面一排散熱縫。
    爐腔的右內壁、盤子和蛋的左半邊也朝這個方向, 補畫會照著畫面位置蓋過去 —— 所以爐腔在側面投影的那一塊不畫 (留給它們自己的顏色)。
    門外側 (關起來時朝外的那面): 白框、深色玻璃窗 (上面一條更深的帶)、開門那一側一條直的握把凹槽、門軸兩個小鉸鏈。"""
    a = A(tmpl); b = ctx['b']; g = b.g; h = hits(ctx)
    X, Y, Z = h['X'], h['Y'], h['Z']
    keep = np.zeros(a.shape[:2], bool)
    wall = of_part(ctx, b.body) & facing(ctx, (-1, 0, 0), .5)
    zone = (Z > g['zf'] - CDEP - 1.5) & (Z < g['zf'] - 1.2) & (Y > g['cy0'] - 1.5) & (Y < g['cy1'] + 1.5)
    w = wall & ~zone
    paint(a, BODY, w)
    paint(a, HI, w & (Y >= g['top'] + 1) & (Y < g['top'] + 2))
    edge = wall & ((Z > g['zf'] - 1.2) | (Z < g['zb'] + 1.2))
    paint(a, OUT, edge)
    keep |= w | edge
    # 門外側
    th = math.radians(DOOR_TH)
    s, dn = door_uv(ctx)
    dout = of_part(ctx, b.door) & facing(ctx, (-math.sin(th), 0, math.cos(th)), .5)
    dt, db = rows(b, 34), rows(b, 73)
    paint(a, BODY, dout)
    win = dout & (s > 5) & (s < 35) & (Y > dt + 4) & (Y < db - 5)
    paint(a, OUT, win & ((s < 7) | (s > 33)))                                  # 窗的左右框線 2 格寬 (斜著看才不會斷成點)
    paint(a, OUT, win & ((Y < dt + 5) | (Y > db - 6)))
    inner = dout & (s > 7) & (s < 33) & (Y > dt + 5) & (Y < db - 6)
    paint(a, DARK, inner); paint(a, DEEP, inner & (Y < dt + 9))
    grip = dout & (s > 37.5) & (s < 41) & (Y > dt + 11) & (Y < db - 13)
    paint(a, SIDE, grip)
    hinge = dout & (s < 2) & (((Y > dt + 3) & (Y < dt + 8)) | ((Y > db - 8) & (Y < db - 3)))
    paint(a, MID, hinge)
    keep |= dout
    # 散熱縫: 靠後面一排直的細縫 (直的: 這個角度畫面跟立體格子左右剛好一格對一格, 1 格寬也不會被吃掉)
    zi = np.floor(np.nan_to_num(Z)).astype(int); yi = np.floor(np.nan_to_num(Y)).astype(int)
    z0 = int(g['zb']) + 3; y0 = int(g['cy0']) + 3
    paint(a, OUT, w & (zi >= z0) & (zi <= z0 + 9) & ((zi - z0) % 3 == 0) & (yi >= y0) & (yi <= y0 + 13))
    return IMG(finish(a, ctx, (b.body, b.door), keep))


def back_view(tmpl, ctx):
    """180 度 = 背面: 白殼, 上緣交界線和反光, 兩側直邊; 爐腔後面那一大塊是三排散熱縫 (背面朝後的格子從外面永遠看不到爐腔裡, 整面都能畫);
    控制面板後面: 上方一張沒有字的白色貼標 (灰邊), 下方電線出口 (深色小圈); 四個角各一顆螺絲。"""
    a = A(tmpl); b = ctx['b']; g = b.g; h = hits(ctx)
    X, Y, Z = h['X'], h['Y'], h['Z']
    back = of_part(ctx, b.body) & facing(ctx, (0, 0, -1), .5)
    paint(a, BODY, back)
    paint(a, HI, back & (Y >= g['top'] + 1) & (Y < g['top'] + 2))
    paint(a, OUT, back & ((X < X0 + 1.2) | (X > X1 - 1.2)))
    yi = np.floor(np.nan_to_num(Y)).astype(int); xi = np.floor(np.nan_to_num(X)).astype(int)
    y0 = int(rows(b, 41))
    for xa, xb in ((19, 29), (31, 41), (43, 53)):
        paint(a, OUT, back & (xi >= xa) & (xi <= xb) & (yi >= y0) & (yi <= y0 + 18) & ((yi - y0) % 3 == 0))
    lt, lb = int(rows(b, 40)), int(rows(b, 49))
    lab = back & (xi >= 60) & (xi <= 72) & (yi >= lt) & (yi <= lb)
    paint(a, SIDE, lab); paint(a, HI, lab & (xi > 60) & (xi < 72) & (yi > lt) & (yi < lb))
    cy = int(rows(b, 64))
    paint(a, OUT, back & (xi >= 64) & (xi <= 68) & (yi >= cy - 2) & (yi <= cy + 2))
    paint(a, DEEP, back & (xi >= 65) & (xi <= 67) & (yi >= cy - 1) & (yi <= cy + 1))
    for sx, sy in ((X0 + 3, rows(b, 35)), (X1 - 4, rows(b, 35)), (X0 + 3, rows(b, 70)), (X1 - 4, rows(b, 70))):
        paint(a, MID, back & (xi == int(sx)) & (yi == int(sy)))
    return IMG(finish(a, ctx, (b.body,), back))


def right_view(tmpl, ctx):
    """345 度 (稍微從右前方看) = 右側面。
    為什麼不是 270: 原圖裡右側面是斜斜一窄條, 第 0 格看得到; 從 270 補畫, 亮暗基準差兩階, 第 0 格那條會變暗。
    從 345 補畫, 第 0 格的亮暗剛好不變 (轉到 270 度時亮兩階)。第 0 格打到的格子由 guard 塗回原圖的顏色,
    它們在側面上是幾條直線 (原圖那條斜邊每一欄打到側面的一個深度), 所以後半段的散熱縫會被它們切成一格一格的小方孔 (正好像散熱網)。
    右側面: 側面的灰 (原圖那條斜邊的顏色)、跟正面交界的直邊一條線。上緣不另外畫線:
    第 0 格打到的那幾格是原圖斜邊的深色, 轉到 270 度時在上緣排成一列小點 (像一排螺絲)。
    門的內側不在這張補: 它在第 0 格是 10 格寬的一窄條, 用原圖直接拉開 (框、窗框線、灰色金屬網窗、中間一條亮的),
    任何補畫角度都會讓第 0 格附近幾格忽明忽暗。"""
    a = A(tmpl); b = ctx['b']; g = b.g; h = hits(ctx)
    X, Y, Z = h['X'], h['Y'], h['Z']
    wall = of_part(ctx, b.body) & facing(ctx, (1, 0, 0), .5)
    paint(a, SIDE, wall)
    paint(a, OUT, wall & (Z > g['zf'] - 1.5))                      # 跟正面交界的那條直邊
    return IMG(finish(a, ctx, (b.body,), wall))


def door_in_view(tmpl, ctx):
    """270 度 = 門的內側 (門打開 95 度, 內側正對 270 度的鏡頭)。乾淨的門板: 白框、窗框一圈深線、
    窗裡是深色底加金屬網格 (每 3 格一條灰線)、開門那一側兩個門閂鉤。原圖這一窄條上的蛋碎黃點不跟著拉開。
    s = 從門軸往外幾格。"""
    a = A(tmpl); b = ctx['b']; h = hits(ctx)
    Y = h['Y']; th = math.radians(DOOR_TH)
    s, dn = door_uv(ctx)
    din = of_part(ctx, b.door) & facing(ctx, (math.sin(th), 0, -math.cos(th)), .5)
    dt, db = rows(b, 34), rows(b, 73)
    si = np.floor(np.nan_to_num(s)).astype(int); yi = np.floor(np.nan_to_num(Y)).astype(int)
    yt, yb = int(dt) + 6, int(db) - 4                                 # 窗的上下框線那兩列
    paint(a, BODY, din)
    paint(a, OUT, din & (si >= 45))                                   # 開門那一側的門邊
    paint(a, OUT, din & ((si <= 1) | (si == 3)))                     # 門軸那一側的門邊、旁邊一條框線
    win = din & (si >= 16) & (si <= 34) & (yi >= yt) & (yi <= yb)
    paint(a, OUT, win)
    inner = din & (si >= 17) & (si <= 33) & (yi > yt) & (yi < yb)
    paint(a, DARK, inner)
    paint(a, MID, inner & (((si - 20) % 3 == 0) | ((yi - yt) % 3 == 0)))
    for yc in (int(dt) + 10, int(db) - 9):                            # 門閂鉤: 灰色小塊, 下緣一格深色
        paint(a, MID, din & (si >= 36) & (si <= 37) & (yi >= yc - 1) & (yi <= yc + 1))
        paint(a, OUT, din & (si >= 36) & (si <= 37) & (yi == yc + 2))
    snap(a, ctx, din)
    # 第 0 格看得到的門內側格子 (原圖那一窄條每格對到一格立體) 保留原圖的顏色, 第 0 格才不會變; 只有蛋碎、亮點那幾格改成門板色。
    # 設計的分區對齊原圖那一窄條每一欄對到的 s (框線 s=3、16、34, 網格直線 s=26, 窗 s=18、28 是深色),
    # 所以保留下來的那幾條直線跟設計是同一個顏色, 不會變成條紋。DEBUG = True 會印出兩邊不一樣的格子。
    ox, oy = ctx['off']; m = ctx['model']; X, Z = h['X'], h['Z']
    vis = {}
    for u, v, key in b.hit_pass(b.occ, 0, m.axis, m.vshift):
        if b.occ[key] - 1 == b.door: vis[key] = b.col.get((u - ox, v - oy))
    for v, u in zip(*np.nonzero(din)):
        key = (int(X[v, u]), int(Y[v, u]), int(Z[v, u]))
        if key not in vis: continue
        d = '#%02x%02x%02x' % tuple(a[v, u, :3])
        if vis[key] != d and DEBUG: print('MIS', round(float(s[v, u]), 1), round(float(dn[v, u]), 1), int(Y[v, u]), vis[key], d)
        if vis[key] not in (YEL, YEL2, HI, SHELL): a[v, u, 3] = 0       # 保留原圖色 (連亮暗也照第 0 格算), 第 0 格不變
    return IMG(a)


DEBUG = False


VIEWS = {90: left_view, 180: back_view, 270: door_in_view}
