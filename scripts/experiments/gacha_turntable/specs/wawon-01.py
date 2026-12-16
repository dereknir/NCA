"""小地球儀透明方塊 (わをん) — 立體轉盤規格。方的、透明的
實體: 透明壓克力正立方體 (寬 44、高 45、深 44 格), 平放在桌上 (底面貼地); 正中央封著一顆直徑 24 格的小地球儀
(藍色海洋、紅色陸塊、深藍外圈), 地球儀不碰任何一面, 像壓克力紙鎮裡的標本。
原圖是斜畫的方塊 (越後面越往右上偏 12 格), 用斜畫相機: k = 12/44, φ = 12°, kv 補到頂面 12 列。

透明怎麼做 (這個物件跟別的不一樣):
- 算圖的玻璃零件只會填一個固定的灰藍色, 也沒有分面的深淺, 第 0 格會整片不同; 不透明的方塊又會把地球儀擋住。
  所以方塊不做成實心格子, 而是每一格照真的立方體幾何直接畫 (render_cube): 八個角用跟算圖一樣的斜畫相機投影,
  1) 看得到的面 (投影後朝向鏡頭的面) 填壓克力淡色: 頂面 #f0f8fa、迎光的直立面 #e4f2f6、背光的直立面 #d0e4ea
     (迎光 = 法向量跟房間的光 (左上前方) 夾角夠小; 轉的時候面會在迎光、背光之間換, 跟原圖正面、右側面的深淺一致);
  2) 迎光直立面的上緣下一格、左緣右一格是白色的倒角反光; 頂面離鏡頭遠的那幾條邊下一格也是白邊 (原圖頂面後緣那條);
  3) 隔著壓克力看到的「後面的邊」(兩個相鄰面都背對鏡頭的邊) 畫淡線 #b8d0d8 —— 每個角度都看得到對面的邊和後下角;
  4) 地球儀 (真的立體球, 用引擎算) 蓋在後面的邊上面;
  5) 前面的邊 (至少一個相鄰面朝鏡頭) 畫深線 #6a8a9a, 蓋在地球儀上面 —— 斜角時近的那條直邊會從地球儀前面劃過;
  6) 面上的白色反光斜線: 前、後兩面左下各兩條平行斜線 (原圖正面那兩條), 左、右兩面上方各一條短線 (原圖右側面那條),
     畫在面上跟著面轉; 側面那條在斜看時最長, 轉到正對鏡頭時慢慢縮掉 (不然 90° 會是一條橫過地球儀頂的白線)。
  7) 地上影子: 算圖畫的影子, 方塊底下被底板描邊佔掉的那一圈也補成影子色。
- 立體格子裡方塊只放頂板、底板各一層 (不會擋到地球儀): 讓轉軸、畫面位移、地上的影子跟整個方塊一致; 這兩層不畫出來。
- 地球儀: 半徑 12 的立體球, 中心在方塊正中央 (原圖 47, 50 那一點, 深度 0)。
  球是平塗色 (不受光的顏色家族), 跟原圖一樣是平塗的球, 立體感來自陸塊跟著轉、外圈描邊和固定在左上的高光。
  正面 (0° 看得到、而且夠正對鏡頭的那片) 是原圖的陸塊; 其他地方用 hidden 函式照球面方向畫: 藍色海洋, 另外五塊紅色陸塊 (外圈一格深紅),
  所以轉的時候陸塊跟著球轉, 背面是另一組大陸。原圖外圈的深藍環交給描邊 (set_outline), 球上的格子不留深藍,
  否則轉開以後會變成一條深色經線; 左上那道淺藍、白色的高光是房間的光打的, 跟著畫面不跟著球 (render_cube 裡每格固定畫在球的左上緣)。
- 地上影子交給算圖 (頂板、底板的投影)。
* 用到的特殊做法: spec 載入時把 engine.render 包一層, 只有帶著 m.wawon 的模型 (這個物件) 才走 render_cube, 別的物件不受影響。"""
import math
import copy
import numpy as np
import engine
from parts import *
from paintkit import *

FRONT, TOP, SIDE, LINE, SEE, WHITE = '#e4f2f6', '#f0f8fa', '#d0e4ea', '#6a8a9a', '#b8d0d8', '#ffffff'
OCEAN, RIM, LAND, LANDR, HI = '#2a5ab0', '#1a3a80', '#c02030', '#8a1020', '#6a9ae0'
D = 44.0                                   # 方塊深度 (= 寬)
K = 12 / D                                 # 往後 44 格, 畫面往右偏 12 格
KV = 12 / D - math.sin(math.radians(12))   # 頂面在原圖佔 12 列
ZR = D / 2
KW = dict(phi=12, oblique=dict(k=K, kv=KV, zref=ZR, fade=60))
GC = (47.0, 50.0)                          # 地球儀中心 (原圖)
GR = 11.4
LIGHT = np.array([-0.5, -0.72, 0.55]); LIGHT = LIGHT / np.linalg.norm(LIGHT)

# 背面、側面的大陸: (經度 = 從正面往 +X 轉幾度, 緯度, 東西半徑, 南北半徑) —— 角度單位度
CONTS = [(118, 22, 22, 15), (165, -12, 26, 20), (215, 38, 16, 11), (245, -28, 20, 14), (290, 8, 10, 9), (100, -40, 12, 8)]


def hx(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)] + [255], np.uint8)


# ---------- 方塊的幾何 ----------
def cube_geo(b):
    XL, YT, Zf = b.P(18.5, 34.5, ZR)
    XR = b.P(62.5, 34.5, ZR)[0]
    YB = b.P(18.5, 78.5, ZR)[1]
    Zb = Zf - D
    c = {}
    for nx_, X in (('L', XL), ('R', XR)):
        for ny_, Y in (('T', YT), ('B', YB)):
            for nz_, Z in (('F', Zf), ('K', Zb)):
                c[nx_ + ny_ + nz_] = np.array([X, Y, Z])
    # 每一面: (名字, 從外面看的 左上, 右上, 右下, 左下, 外法向量)
    faces = [('front', 'LTF', 'RTF', 'RBF', 'LBF', (0, 0, 1)),
             ('right', 'RTF', 'RTK', 'RBK', 'RBF', (1, 0, 0)),
             ('back', 'RTK', 'LTK', 'LBK', 'RBK', (0, 0, -1)),
             ('left', 'LTK', 'LTF', 'LBF', 'LBK', (-1, 0, 0)),
             ('top', 'LTK', 'RTK', 'RTF', 'LTF', (0, -1, 0)),
             ('bottom', 'LBF', 'RBF', 'RBK', 'LBK', (0, 1, 0))]
    edges = {}
    for f in faces:
        q = f[1:5]
        for i in range(4):
            e = tuple(sorted((q[i], q[(i + 1) % 4])))
            edges.setdefault(e, []).append(f[0])
    return dict(c=c, faces=faces, edges=edges, X=(XL, XR), Y=(YT, YB), Z=(Zb, Zf))


def line_px(p0, p1):
    """畫面上兩點 (連續座標) 之間的一格寬直線 (Bresenham), 端點取所在那一格"""
    x0, y0 = int(math.floor(p0[0])), int(math.floor(p0[1])); x1, y1 = int(math.floor(p1[0])), int(math.floor(p1[1]))
    dx, dy = abs(x1 - x0), -abs(y1 - y0); sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
    err = dx + dy; out = []
    while True:
        out.append((x0, y0))
        if x0 == x1 and y0 == y1: break
        e2 = 2 * err
        if e2 >= dy: err += dy; x0 += sx
        if e2 <= dx: err += dx; y0 += sy
    return out


def poly_mask(pts):
    """格子中心落在凸多邊形 (含邊界) 裡的格子"""
    S_ = engine.S
    u, v = np.meshgrid(np.arange(S_) + .5, np.arange(S_) + .5)
    n = len(pts); area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    sg = 1 if area > 0 else -1
    m = np.ones((S_, S_), bool)
    for i in range(n):
        (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
        m &= sg * ((bx - ax) * (v - ay) - (by - ay) * (u - ax)) >= -0.35 * math.hypot(bx - ax, by - ay)
    return m


def render_cube(m, theta, orig):
    W = m.wawon; b = W['b']; G = W['geo']
    deg = math.degrees(theta)
    proj = lambda p: b.project(deg, m.axis, m.vshift, p[0], p[1], p[2])
    S_ = engine.S
    base = np.array(orig(m, theta))                                       # 只拿地上的影子
    out = np.zeros((S_, S_, 4), np.uint8)
    sh = np.all(base[..., :3] == hx('#ddd5c7')[:3], -1) & (base[..., 3] > 0)
    out[sh] = base[sh]
    ccen = proj(np.mean(list(G['c'].values()), 0))
    rows = np.arange(S_)[:, None] + .5 > ccen[1]
    out[(base[..., 3] > 0) & ~sh & rows] = hx('#ddd5c7')               # 底板描邊那一圈底下也是影子 (不然方塊底下會留一排虛線)
    mg = copy.copy(m); mg.V = np.where(W['globe'], m.V, 0)                # 只有地球儀的模型
    gim = np.array(orig(mg, theta, draw_shadow=False))
    gmask = gim[..., 3] > 0
    C = {k: proj(p) for k, p in G['c'].items()}
    ct, st = math.cos(theta), math.sin(theta); cp, sp = b.cp, b.sp
    vis, lit, fmask = {}, {}, {}
    for name, a, bb, c, d, n in G['faces']:
        q = [C[a], C[bb], C[c], C[d]]
        area = sum(q[i][0] * q[(i + 1) % 4][1] - q[(i + 1) % 4][0] * q[i][1] for i in range(4))
        vis[name] = area > 0.5                                            # 從外面看是順時針 (畫面 y 往下) = 朝鏡頭
        nx_ = n[0] * ct + n[2] * st; nz_ = -n[0] * st + n[2] * ct; ny_ = n[1]
        cam = np.array([nx_, ny_ * cp + nz_ * sp, -ny_ * sp + nz_ * cp])
        lit[name] = float(cam @ LIGHT) > 0.2
        fmask[name] = poly_mask(q)
    # 1) 面的顏色
    for name, *_ in G['faces']:
        if not vis[name]: continue
        col = TOP if name == 'top' else (FRONT if lit[name] else SIDE)
        out[fmask[name]] = hx(col)
    epx = {e: line_px(C[e[0]], C[e[1]]) for e in G['edges']}
    alle = set(p for e in epx for p in epx[e])
    def put(pxs, col, mask=None):
        for (x, y) in pxs:
            if 0 <= x < S_ and 0 <= y < S_ and (mask is None or mask[y, x]): out[y, x] = hx(col)
    # 2) 倒角白邊
    for name, a, bb, c, d, n in G['faces']:
        if not vis[name]: continue
        inner = fmask[name].copy()
        for (x, y) in alle:
            if 0 <= x < S_ and 0 <= y < S_: inner[y, x] = False
        if name == 'top':
            for e, fs in G['edges'].items():
                if 'top' not in fs: continue
                other = [f for f in fs if f != 'top'][0]
                n2 = [f[5] for f in G['faces'] if f[0] == other][0]
                nz2 = -n2[0] * st + n2[2] * ct
                if nz2 < -0.3: put([(x, y + 1) for x, y in epx[e]], WHITE, inner)
        elif lit[name] and name != 'bottom':
            wpx = abs(C[bb][0] - C[a][0])
            put([(x, y + 1) for x, y in epx[tuple(sorted((a, bb)))]], WHITE, inner)
            if wpx > 8: put([(x + 1, y) for x, y in epx[tuple(sorted((a, d)))]], WHITE, inner)
    # 3) 後面的邊
    hid = [e for e, fs in G['edges'].items() if not any(vis[f] for f in fs)]
    for e in hid: put(epx[e], SEE)
    # 4) 地球儀 + 固定在左上緣的高光
    out[gmask] = gim[gmask]
    gc = proj(W['gc'])
    for (dx, dy, col) in W['glint']:
        x, y = int(math.floor(gc[0] + dx)), int(math.floor(gc[1] + dy))
        if 0 <= x < S_ and 0 <= y < S_ and gmask[y, x] and not np.array_equal(gim[y, x], hx(RIM)): out[y, x] = hx(col)
    # 5) 前面的邊
    for e, fs in G['edges'].items():
        if e not in hid: put(epx[e], LINE)
    # 6) 面上的反光斜線 (面上的立體線段, 跟著面轉)
    for name, a, bb, c, d, n in G['faces']:
        if not vis[name] or name in ('top', 'bottom'): continue
        pa, pb, pd = G['c'][a], G['c'][bb], G['c'][d]
        ux = (pb - pa) / np.linalg.norm(pb - pa); vy = np.array([0, 1, 0])
        fp = lambda u, v: proj(pa + ux * u + vy * v / cp)
        if name in ('front', 'back'): segs = [((18, 28), (8, 38)), ((16, 28), (6, 38))]
        else:                                                             # 側面的短反光: 斜斜看 (0° 的右側窄面) 時最長, 轉到正對鏡頭時慢慢縮掉 (玻璃斜看反光最強)
            ku, kv, _ = engine.obl_k(b.obl, theta)
            tv = np.array([ku * cp * ct - cp * st, -(sp + kv), ku * cp * st + cp * ct]); tv /= np.linalg.norm(tv)
            fr = min(1.0, max(0.0, (0.7 - float(np.array(n) @ tv)) / 0.45))
            if fr < 0.15: continue
            h = 7.33 * fr
            segs = [((22 - h, 6), (22 + h, 6))]
        inner = fmask[name]
        for s0, s1 in segs:
            put(line_px(fp(*s0), fp(*s1)), WHITE, inner)
    return Image.fromarray(out, 'RGBA')


if not hasattr(engine, '_wawon_orig_render'):                           # 只包一次; 沒有 m.wawon 的模型照舊
    engine._wawon_orig_render = engine.render
    def _render(m, theta, *a, **kw):
        if getattr(m, 'wawon', None) is None or a or kw: return engine._wawon_orig_render(m, theta, *a, **kw)
        return render_cube(m, theta, engine._wawon_orig_render)
    engine.render = _render


def globe_design(gc):
    """地球儀上 0° 看不到的格子: 照球面方向畫海洋和另一組大陸"""
    def f(X, Y, Z, n):
        dx, dy, dz = X - gc[0], Y - gc[1], Z - gc[2]
        r = math.sqrt(dx * dx + dy * dy + dz * dz) or 1
        lon = math.degrees(math.atan2(dx, dz)); lat = math.degrees(math.asin(max(-1, min(1, -dy / r))))
        best = 9
        for (lo, la, rw, rh) in CONTS:
            dl = (lon - lo + 180) % 360 - 180
            best = min(best, math.hypot(dl * math.cos(math.radians(la)) / rw, (lat - la) / rh))
        if best < 1: return LAND
        if best < 1 + 5.5 / 22: return LANDR
        return OCEAN
    return f


def build(b):
    G = cube_geo(b)
    gc = b.P(GC[0], GC[1], 0)
    vox = (b.X - gc[0]) ** 2 + (b.Yv - gc[1]) ** 2 + (b.Z - gc[2]) ** 2 <= GR * GR
    b.globe = b.add('globe', np.zeros(b.mask.shape, bool), vox, zc=gc[2], hidden=globe_design(gc))
    b.set_outline(b.globe, RIM)
    (XL, XR), (YT, YB), (Zb, Zf) = G['X'], G['Y'], G['Z']
    box = (b.X >= XL) & (b.X <= XR) & (b.Z >= Zb) & (b.Z <= Zf)
    slabs = box & (((b.Yv >= YT) & (b.Yv < YT + 1)) | ((b.Yv > YB - 1) & (b.Yv <= YB)))
    b.cube = b.add('slabs', np.zeros(b.mask.shape, bool), slabs, zc=b.Zc, hidden=FRONT)
    b.claimed[:] = True
    # 高光 (原圖球左上緣的淺藍、白色), 存成離球心的位移
    glint = []
    for y in range(96):
        for x in range(96):
            if b.a[y, x, 3] and engine.hexat(b.a, x, y) in (HI, WHITE) and (x - GC[0] + .5) ** 2 + (y - GC[1] + .5) ** 2 < 13 ** 2:
                glint.append((x + .5 - GC[0], y + .5 - GC[1], engine.hexat(b.a, x, y)))
    orig_paint = b.paint
    def paint(**kw):
        m = orig_paint(**kw)
        if m is None: return m
        gmask = b.occ == b.globe + 1
        # 0° 正面看得到、而且夠正對鏡頭的格子留原圖 (陸塊); 其他 (含 0° 邊緣斜到看不清的那圈) 一律照球面設計重畫,
        # 亮暗基準也統一 (當正面), 轉開時邊緣才不會冒出一條條拉長的原圖色
        ku, kv = K, KV
        vv = np.array([ku * b.cp, -(b.sp + kv), b.cp]); vv /= np.linalg.norm(vv)
        front = set(k for _, _, k in b.hit_pass(b.occ, 0, m.axis, m.vshift))
        des = globe_design(gc)
        keepc = {OCEAN, LAND, LANDR}
        for x, Y, z in zip(*np.nonzero(gmask)):                         # 球用不受光的平塗色 (跟原圖一樣是平塗的球), 轉到哪都不會冒出亮暗斑點
            f_, t_ = m.pal.split(int(m.V[x, Y, z])); h = m.pal.fams[f_]['colors'][t_] if f_ >= 0 else None
            if (x, Y, z) in front and float(m.N[x, Y, z] @ vv) > 0.45:
                m.V[x, Y, z] = m.pal.auto(h if h in keepc else OCEAN, unlit=True)
            else:
                m.V[x, Y, z] = m.pal.auto(des(x + .5, Y + .5, z + .5, None), unlit=True)
        m.wawon = dict(b=b, geo=G, globe=gmask, gc=gc, glint=glint)
        return m
    b.paint = paint
