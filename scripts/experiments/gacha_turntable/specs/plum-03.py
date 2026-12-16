"""粉紅果凍小怪物 (plum) — 立體轉盤規格。複雜的 (重做: 觸角朝四面八方長)

實體: MV 裡在廚房跳舞的半透明粉紅果凍小生物。一顆直立的蛋形身體 (寬 28、高 36、前後 24),
胸口裡面一顆橘黃色的核 (果凍是透明的, 所以從背後也隱約看得到)。身上長出一根根圓頭觸角, 每根是一段粗 8 格的果凍管 + 一顆圓球頭,
朝前後左右上下不同方向伸出去, 不在同一個平面:
- 左上那根往前上方伸 (球頭在身體前面 10 格)、右上那根往後上方 (後 12 格);
- 左邊那根往後 (後 12 格)、右邊那根往前 (前 12 格);
- 背後再一根往正後方伸出去 (0 度被身體擋住, 第 0 格不多任何一格), 側面、背面看得到它;
- 左下那隻手臂往前伸, 手是一隻紫色的手套手 (MV 裡就是紫色的手), 手背有指縫;
- 兩條腿: 左腳往前半步、右腳往後半步, 兩顆扁圓腳掌都平貼地面 (站得穩)。
每一面:
- 正面 = 原圖。背面: 粉紅果凍身體, 中間透出比較暗的核 (深粉紅橢圓, 位置對著前面的核), 背上有一塊受光的淡粉亮面
  (光在左上前方, 背面轉過來時亮面在畫面左上 = 身體的 +X 那側), 不畫臉、不畫正面的高光點。
- 觸角管子背面是果凍粉, 球頭是深粉紅; 手背紫色 + 深紫指縫。
- 側面 (90/270): 看得到觸角前後張開、背後那根往後伸、兩腳一前一後。
做法: 身體用橢球, 每根觸角 = 膠囊管 + 球 (一個零件, hidden 函式分管子 / 球頭的顏色), 手、腳掌各一個橢球,
全部做得比原圖稍粗, 最後 clip_to_sprite 修成原圖輪廓。描邊色: 粉紅零件用原圖的深紅線, 手用深紫線。
補畫 45/90/180/270/315: 每一格塗上零件設計色 (hidden 函式), 把 0 度投影過來的線色、亮條在側面變成的雜點換掉。
算圖後處理 (paint 外掛, 只在這個 spec 裡):
- 第 0 格落在描邊那一圈的格子改成設計色 (那一圈第 0 格本來就由算圖畫描邊, 第 0 格不變);
- 高光格 (淡粉亮面、白點、黃綠光澤, 含背面設計的受光點) 朝向改成朝正上方: 轉的時候受光不變,
  側面不會變成灰紫色的暗斑, 第 0 格顏色不變。
已知: 原圖觸角是 1:2 階梯斜線, 階梯內側那一格深紅線色是第 0 格看得到的正面格, 斜角 (45/315) 時在觸角上留一排深紅虛線, 改不掉 (改了第 0 格就變)。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, smooth=5)

A_, B_, C_, D_ = '#f770a8', '#e83a7a', '#b0205a', '#fbb0d0'     # 果凍粉、球頭深粉、外框線、亮面
E_, I_ = '#f0a040', '#d8f070'                                     # 核的橘、黃綠光澤
F_, G_ = '#8a5ac0', '#4a2a7a'                                     # 手: 紫、深紫

# 觸角: (名字, 球頭中心 (原圖 x, y), 球半徑, 球頭深度 zoff, 管子在身體那端 (原圖 x, y), 管子半徑)
TENT = [
    ('ul', (27.5, 16.5), 7.6, 10, (42.5, 50), 4.7),
    ('ur', (66.5, 14.5), 7.6, -12, (55, 47), 4.6),
    ('l', (12.5, 44.5), 7.6, -12, (40, 62.5), 4.8),
    ('r', (76.5, 53.5), 7.0, 12, (55, 59.5), 4.6),
]
BODY_C, BODY_R = (48.0, 56.0), (14.6, 18.2, 12.0)


def cap(b, p0, p1, r):
    """膠囊 (兩端圓頭的管子)"""
    p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; L2 = max(d @ d, 1e-9)
    q0, q1, q2 = b.X - p0[0], b.Yv - p0[1], b.Z - p0[2]
    t = np.clip((q0 * d[0] + q1 * d[1] + q2 * d[2]) / L2, 0, 1)
    return (q0 - t * d[0]) ** 2 + (q1 - t * d[1]) ** 2 + (q2 - t * d[2]) ** 2 <= r * r


def ball(b, c, r):
    return (b.X - c[0]) ** 2 + (b.Yv - c[1]) ** 2 + (b.Z - c[2]) ** 2 <= r * r


def addvox(b, name, vox, zc, hid, outline):
    pid = b.add(name, np.zeros((96, 96), bool), vox, zc=zc, hidden=hid)
    b.set_outline(pid, outline)
    return pid


def tentacle_hid(c, r):
    """球頭裡 = 深粉, 管子 = 果凍粉"""
    def f(X, Y, Z, n):
        d = math.sqrt((X - c[0]) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2)
        if d > r + .6: return A_
        if n[2] < -0.3 and ((X - c[0]) * .5 - (Y - c[1]) * .55 - (Z - c[2]) * .67) / max(d, 1e-6) > .86:
            return D_                                     # 球頭背面的受光點 (180 度時在左上, 跟正面的高光同一個光源)
        return B_
    return f


def outline0(m):
    """第 0 格哪些畫面格子是描邊 (描邊色跟格子本身的顏色無關, 所以這些格子的顏色可以放心改)"""
    import copy
    m2 = copy.copy(m); pal2 = copy.deepcopy(m.pal)
    f = pal2.fam(['#010203'] * 6); m2.pal = pal2
    m2.O = np.full(m.V.shape, pal2.code(f, 3), np.int32)
    a = np.array(render(m2, 0.0, draw_shadow=False, draw_billboards=False))
    return np.all(a[..., :3] == (1, 2, 3), -1) & (a[..., 3] > 0)


def design_outline_voxels(b):
    """0 度時落在描邊那一圈的格子, 本來帶著原圖的深紅外框色, 轉開以後在觸角上變成一排虛線點點。
    第 0 格那一圈反正由算圖畫描邊 (描邊色 = 原圖外框色), 所以把這些格子改成零件設計好的顏色, 第 0 格不變"""
    import types
    orig = type(b).paint
    def paint(self, *a, **kw):
        m = orig(self, *a, **kw)
        if m is None: return m
        ol = outline0(m)
        V = m.V.copy(); n = 0
        for u, v, key in self.hit_pass(self.occ, 0, m.axis, m.vshift):
            if not ol[v, u]: continue
            hid = self.parts[self.occ[key] - 1]['hidden']
            if not callable(hid): hid = (lambda c: (lambda *q: c))(hid if isinstance(hid, str) else A_)
            c = hid(key[0] + .5, key[1] + .5, key[2] + .5, m.N[key])
            if c: V[key] = m.pal.auto(c); n += 1
        m.V = V
        # 高光 (淡粉亮面、白點、黃綠光澤) 是光打出來的, 不是表面的顏色: 轉到側面也不該變成灰紫色的暗斑。
        # 把這些格子的朝向改成朝正上方 (繞直立軸轉的時候受光不變), 亮暗基準跟著重算, 第 0 格的顏色不變
        hl = {m.pal.auto(h) for h in (D_, '#ffffff', I_)}
        self._N0 = m.N                                    # 原本的朝向 (補畫用它判斷哪一面朝後)
        N = m.N.copy(); keys = []
        outl = {key for u, v, key in self.hit_pass(self.occ, 0, m.axis, m.vshift) if ol[v, u]}
        keys = [tuple(k) for k in np.argwhere(np.isin(V, list(hl)))]          # 原圖的高光 + 背面設計的受光點
        keys = [k for k in keys if k not in outl]
        for key in keys: N[key] = (0.0, -1.0, 0.0)
        if keys:
            L = lightness(self.cam_normals(N, 0)).astype(np.float32)
            L0 = m.L0.copy()
            for key in keys: L0[key] = L[key]
            m.N = N; m.L0 = L0
        return m
    b.paint = types.MethodType(paint, b)


def build(b):
    design_outline_voxels(b)
    bc = b.P(*BODY_C, 0)
    core = b.P(48.5, 58.5, BODY_R[2])                     # 核在正面的位置 (取 X、Y 用)
    body = ((b.X - bc[0]) / BODY_R[0]) ** 2 + ((b.Yv - bc[1]) / BODY_R[1]) ** 2 + ((b.Z - bc[2]) / BODY_R[2]) ** 2 <= 1

    def body_hid(X, Y, Z, n):
        if n[2] < -0.2:                                   # 背面
            hx, hy = (X - (bc[0] + 6)) / 4.5, (Y - (bc[1] - 9)) / 3.5
            if hx * hx + hy * hy <= 1: return D_          # 背上受光的亮面 (180 度時在畫面左上)
        return A_
    pb = addvox(b, 'body', body, bc[2], body_hid, C_)

    # 觸角
    for name, (x, y), r, zo, (sx, sy), rs in TENT:
        c = b.P(x, y, zo)
        s = b.P(sx, sy, 0)
        vox = ball(b, c, r) | cap(b, s, c, rs)
        addvox(b, name, vox, c[2], tentacle_hid(c, r), C_)

    # 背後那根: 往正後方、稍微往上伸 (0 度整根藏在身體後面)
    c = b.P(42, 48, -28); s = b.P(48, 54, -2)
    addvox(b, 'back', ball(b, c, 6.2) | cap(b, s, c, 4.0), c[2], tentacle_hid(c, 6.2), C_)

    # 手臂 + 紫手 (往前伸)
    hc = b.P(19, 68, 12)
    arm = cap(b, b.P(40, 64.5, 2), b.P(24, 69.5, 11), 4.0)
    addvox(b, 'arm', arm, hc[2], A_, C_)

    def hand_hid(X, Y, Z, n):
        if n[2] < -0.2 and Y < hc[1] - 0.5:               # 手背上半: 指縫
            for k in (-2.5, 0.5, 3.5):
                if abs(X - (hc[0] + k)) < 0.55: return G_
        return F_
    ph = addvox(b, 'hand', ((b.X - hc[0]) / 7.4) ** 2 + ((b.Yv - hc[1]) / 7.0) ** 2 + ((b.Z - hc[2]) / 5.0) ** 2 <= 1,
                hc[2], hand_hid, G_)

    # 腿 + 腳掌 (左腳往前、右腳往後, 腳底貼地)
    for name, foot, top, zo in (('fl', (35.5, 84.5), (42.5, 68), 5), ('fr', (61.5, 84.5), (55, 68), -5)):
        fc = b.P(foot[0], foot[1], zo)
        leg = cap(b, b.P(top[0], top[1], 0), b.P(foot[0] + (2 if zo > 0 else -0.5), 80, zo), 5.5)
        f = ((b.X - fc[0]) / 7.6) ** 2 + ((b.Yv - fc[1]) / 5.6) ** 2 + ((b.Z - fc[2]) / 7.0) ** 2 <= 1
        fy = fc[1]
        addvox(b, name, leg | f, fc[2], lambda X, Y, Z, n, fy=fy: B_ if Y >= fy - 5.2 else A_, C_)

    b.dropped = b.clip_to_sprite(grow=0)
    print('修邊挖掉', b.dropped)


def design(tmpl, ctx):
    """補畫 90/180/270: 每一格塗上那個零件設計好的顏色 (hidden 函式), 把 0 度投影過來的描邊線、亮條在側面變成的虛線點點換掉"""
    a = A(tmpl); h = hits(ctx); b = ctx['b']
    N0 = getattr(b, '_N0', None)
    for v, u in zip(*np.nonzero(h['part'] >= 0)):
        hid = b.parts[h['part'][v, u]]['hidden']
        X, Y, Z = h['X'][v, u], h['Y'][v, u], h['Z'][v, u]
        n = N0[int(X), int(Y), int(Z)] if N0 is not None else h['N'][v, u]
        c = hid(X, Y, Z, n) if callable(hid) else (hid if isinstance(hid, str) else None)
        if c: a[v, u] = H(c)
    snap(a, ctx)
    return IMG(a)


VIEWS = {45: design, 90: design, 180: design, 270: design, 315: design}
