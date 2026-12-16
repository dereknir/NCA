"""立體物件的共用引擎 (試作 vox.py 的正式版)。
- 物件做成一格一格的小方塊: V[x, y, z] 存顏色碼 (家族, 第幾階); x 往右、y 往下 (跟原圖一樣)、z 朝鏡頭。
- 每種顏色自動長出一串由暗到亮的顏色 (暗的偏冷紫、亮的偏暖), 原色在中間第 3 階。
- 相機固定、往下看 12°, 物件繞直立的軸轉一圈 48 格; 光固定在左上前方 (房間的光)。
- 算圖時每一面依朝光的程度往亮或往暗挪幾階; B[x, y, z] 是「這一格原本畫在原圖時已經帶的亮暗」,
  挪的量 = 現在 - 原本, 所以轉到正面時剛好是原圖, 轉開才慢慢變。"""
import math
import numpy as np
from PIL import Image

PHI = math.radians(12)
LIGHT = np.array([-0.5, -0.72, 0.55]); LIGHT = LIGHT / np.linalg.norm(LIGHT)
NF, S = 48, 128
BAY = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16 + 1 / 32
DARK, DEEP, LIGHTC, WHITE = (31, 24, 56), (22, 18, 41), (255, 243, 196), (255, 255, 255)
NEUTRAL = (196, 198, 206)


def hexrgb(h): return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
def rgbhex(c): return '#%02x%02x%02x' % tuple(int(round(v)) for v in c[:3])
def mix(c, d, t): return tuple(a * (1 - t) + b * t for a, b in zip(c, d))


class Pal:
    """顏色家族。auto(hex) 幫一個顏色長出六階 (0..5, 原色在 3); fam() 可以自己給一串"""
    def __init__(self):
        self.fams = []; self._auto = {}
    def fam(self, colors, unlit=False, glass=False):
        self.fams.append(dict(colors=list(colors), unlit=unlit, glass=glass)); return len(self.fams) - 1
    def code(self, f, t): return (f + 1) * 16 + t
    def split(self, code): return code // 16 - 1, code % 16
    def auto(self, h, unlit=False):
        key = (h, unlit)
        if key not in self._auto:
            c = hexrgb(h)
            lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255
            t = min(1.0, max(0.0, (lum - 0.12) / 0.3))                          # 很深的顏色 (黑輪胎、黑漆) 打亮時偏中性灰, 不要變橄欖色
            warm = mix(NEUTRAL, LIGHTC, t)
            cols = [rgbhex(mix(c, DEEP, .58)), rgbhex(mix(c, DARK, .4)), rgbhex(mix(c, DARK, .2)), h,
                    rgbhex(mix(c, warm, .2)), rgbhex(mix(c, WHITE, .38))]
            self._auto[key] = self.fam(cols, unlit=unlit)
        return self.code(self._auto[key], 3)


def blur3(a, passes=2):
    a = a.astype(np.float32)
    for _ in range(passes):
        for ax in range(3):
            p = np.pad(a, [(1, 1) if i == ax else (0, 0) for i in range(3)], mode='edge')
            sl = lambda s: tuple(slice(s, s + a.shape[ax]) if i == ax else slice(None) for i in range(3))
            a = (p[sl(0)] + p[sl(1)] + p[sl(2)]) / 3
    return a


def normals(V, passes=2):
    occ = blur3(V > 0, passes)
    gx, gy, gz = np.gradient(occ)
    n = -np.stack([gx, gy, gz], -1)
    return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)


def lightness(ncam):
    """法向量 (鏡頭座標) → 0..1 的受光"""
    return (ncam @ LIGHT + 0.6) / 1.6
FRONT = float(lightness(np.array([0, math.sin(PHI), math.cos(PHI)])))
def shade_offset(diff):
    d = diff - FRONT
    return np.where(d > 0.12, 1, np.where(d > -0.14, 0, np.where(d > -0.42, -1, -2)))
def baseline(N, mask=None, flip_z=None, phi=PHI):
    """B: 原圖畫的那一面在 θ=0 時的亮暗階 (flip_z: 背面那些格子的貼圖是從正面鏡像過來, 用鏡像前的法向量)"""
    n = N.copy()
    if flip_z is not None: n[flip_z, 2] *= -1
    cam = np.stack([n[..., 0], n[..., 1] * math.cos(phi) + n[..., 2] * math.sin(phi), -n[..., 1] * math.sin(phi) + n[..., 2] * math.cos(phi)], -1)
    B = shade_offset_phi(lightness(cam), phi).astype(np.int8)
    if mask is not None: B[~mask] = 0
    return B


class Model:
    """V 顏色碼; B 原本的亮暗 (None = 全 0); axis (轉軸 x, z); ground 地面列 (None = 不畫影子); phi 相機往下看幾度。
    畫面對齊: yref 固定在 y0 (原圖中間那列), 轉軸的小數部分折進 u0, 所以 θ=0 那格跟原圖一格不差。"""
    def __init__(self, V, pal, axis=None, yref=None, ground='auto', outline='#2b2f3a', B=None, edge_fams=(), billboards=(), phi=12, y0=48.0, N=None, L0=None):
        self.V, self.pal, self.outline, self.edge_fams, self.billboards = V, pal, outline, edge_fams, list(billboards)
        self.phi = math.radians(phi); self.y0 = y0
        occ = V > 0
        xs, ys, zs = (np.nonzero(occ.any(axis=a))[0] for a in ((1, 2), (0, 2), (0, 1)))
        self.axis = axis or ((xs.min() + xs.max() + 1) / 2, (zs.min() + zs.max() + 1) / 2)
        cp = math.cos(self.phi)
        mid = (ys.min() + ys.max() + 1) / 2
        self.vshift = int(round(-(mid - y0) * cp))                   # 整數位移, 把物件放到畫面中間
        self.yref = y0
        self.ground = ys.max() + 1 if ground == 'auto' else ground
        self.B = B if B is not None else np.zeros(V.shape, np.int8)
        self.N = N if N is not None else normals(V)
        self.L0 = L0                                                  # 每格在原圖裡的受光量 (有給就用連續差值算亮暗)


def obl_k(obl, theta):
    """斜畫相機: 原圖如果是斜著畫的 (越後面越往右偏 —— 鍵盤、微波爐那種), 正面那一刻相機也跟著斜, 轉開 fade 度以後變回一般相機。
    obl = dict(k=每往後 1 格往右偏幾格 (負的 = 往左), kv=每往後 1 格多往上幾格 (通常 0), zref=不偏的那個平面 (離轉軸往前幾格), fade=幾度內斜)
    回傳這個角度的 (ku, kv, zref)"""
    if not obl: return 0.0, 0.0, 0.0
    d = (math.degrees(theta) + 180) % 360 - 180
    t = max(0.0, 1 - abs(d) / obl.get('fade', 50))
    f = t * t * (3 - 2 * t)
    return obl.get('k', 0.0) * f, obl.get('kv', 0.0) * f, obl.get('zref', 0.0)


def front_light(phi):
    return float(lightness(np.array([0, math.sin(phi), math.cos(phi)])))
def shade_offset_phi(diff, phi):
    d = diff - front_light(phi)
    return np.where(d > 0.12, 1, np.where(d > -0.14, 0, np.where(d > -0.42, -1, -2)))


MIN_SEG = 0.25
REL_UP = 1                                                                      # 轉向光最多亮 1 階: 亮 2-3 階會洗成接近白的淡色 (宮燈變粉、馬克杯半邊發白)


def cast(V, theta, axis, vshift, phi, y0, obl=None, sub=1, glass=None):
    """每個畫面格 (sub 倍取樣) 打一條光線, 一格一格走 (光線穿過的每一格都會檢查, 不會漏掉擦過的角)。
    V: 立體格子 (>0 = 有東西); glass: 顏色碼 // 16 → 是不是玻璃的查表 (None = 全部不透明)。
    回傳 dict: hit, hx, hy, hz, depth (打到那格時的 w, 越大越靠近鏡頭), gfirst, glen (穿過玻璃的長度), U, V (取樣點座標), 形狀都是 (S*sub, S*sub)"""
    Xc, Zc = axis
    cphi, sphi = math.cos(phi), math.sin(phi); ct, st = math.cos(theta), math.sin(theta)
    ku, kv, zr = obl_k(obl, theta)
    n = S * sub; cc = (np.arange(n) + .5) / sub
    U, Vg = np.meshgrid(cc, cc)
    u0 = S / 2 + (Xc - math.floor(Xc)); v0 = S / 2 + vshift
    du, dv = (U - u0).ravel(), (Vg - v0).ravel()
    NX, NY, NZ = V.shape
    R = math.sqrt(NX * NX + NY * NY + NZ * NZ) / 2 + 2
    den = 1 + kv * sphi                                                         # 畫面那一格 + 深度 w → 立體座標, 對 w 是一條直線 P0 + w·B
    a0 = (dv + kv * zr) / den; a1 = -kv * cphi / den
    dz0, dzw = a0 * sphi, a1 * sphi + cphi
    dy0, dyw = a0 * cphi, a1 * cphi - sphi
    dup0, dupw = du - ku * zr + ku * dz0, ku * dzw
    P0 = [Xc + dup0 * ct - dz0 * st, y0 + dy0, Zc + dup0 * st + dz0 * ct]
    B = [dupw * ct - dzw * st, dyw, dupw * st + dzw * ct]
    Q = [P0[a] + R * B[a] for a in range(3)]                                    # 從 w = R (鏡頭那邊) 往裡走: Q + t·D, w = R - t
    D = [-B[a] for a in range(3)]
    Ns = (NX, NY, NZ); m_ = du.size
    tmin = np.zeros(m_); tmax = np.full(m_, 2 * R)
    for a in range(3):
        if abs(D[a]) < 1e-12:
            inside = (Q[a] >= 0) & (Q[a] < Ns[a]); tmax[~inside] = -1.0
        else:
            t1 = (0 - Q[a]) / D[a]; t2 = (Ns[a] - Q[a]) / D[a]
            tmin = np.maximum(tmin, np.minimum(t1, t2)); tmax = np.minimum(tmax, np.maximum(t1, t2))
    hit = np.zeros(m_, bool); hx = np.zeros(m_, np.int32); hy = np.zeros(m_, np.int32); hz = np.zeros(m_, np.int32)
    depth = np.full(m_, -1e9, np.float32); gfirst = np.full(m_, -1e9, np.float32); glen = np.zeros(m_, np.float32); gseen = np.zeros(m_, bool)
    act = np.nonzero(tmax > tmin)[0]
    tcur = tmin.copy()
    I = []; tM = []; stp = []; tD = []
    for a in range(3):
        pos = Q[a][act] + (tcur[act] + 1e-6) * D[a]
        ia = np.zeros(m_, np.int64); ia[act] = np.clip(np.floor(pos), 0, Ns[a] - 1).astype(np.int64); I.append(ia)
        tma = np.full(m_, np.inf)
        if abs(D[a]) >= 1e-12: tma[act] = ((ia[act] + (1 if D[a] > 0 else 0)) - Q[a][act]) / D[a]
        tM.append(tma); stp.append(1 if D[a] > 0 else -1); tD.append(1 / abs(D[a]) if abs(D[a]) >= 1e-12 else np.inf)
    while act.size:
        ix, iy, iz = I[0][act], I[1][act], I[2][act]
        code = V[ix, iy, iz]
        tnext = np.minimum(np.minimum(tM[0][act], tM[1][act]), tM[2][act])
        occ = (code > 0) & ((np.minimum(tnext, tmax[act]) - tcur[act]) >= MIN_SEG)    # 只擦過一個小角 (光線在格子裡不到 MIN_SEG) 不算打到, 輪廓才不會變胖
        if glass is not None:
            g = occ & glass[np.clip(code // 16, 0, len(glass) - 1)]
            opaque = occ & ~g
        else:
            g = None; opaque = occ
        hr = act[opaque]
        hit[hr] = True; hx[hr] = ix[opaque]; hy[hr] = iy[opaque]; hz[hr] = iz[opaque]; depth[hr] = R - tcur[hr]
        if g is not None and g.any():
            gr = act[g]; first = ~gseen[gr]
            gfirst[gr[first]] = R - tcur[gr[first]]; gseen[gr] = True
            glen[gr] += (np.minimum(tnext[g], tmax[gr]) - tcur[gr])
        keep = ~opaque
        rem = act[keep]; tn = tnext[keep]
        if not rem.size: break
        tm3 = np.stack([tM[0][rem], tM[1][rem], tM[2][rem]])
        ax = np.argmin(tm3, 0)
        for a in range(3):
            sel = rem[ax == a]
            I[a][sel] += stp[a]; tM[a][sel] += tD[a]
        tcur[rem] = tn
        inb = (I[0][rem] >= 0) & (I[0][rem] < NX) & (I[1][rem] >= 0) & (I[1][rem] < NY) & (I[2][rem] >= 0) & (I[2][rem] < NZ) & (tcur[rem] < tmax[rem])
        act = rem[inb]
    sh = (n, n)
    return dict(hit=hit.reshape(sh), hx=hx.reshape(sh), hy=hy.reshape(sh), hz=hz.reshape(sh), depth=depth.reshape(sh),
                gfirst=gfirst.reshape(sh), glen=glen.reshape(sh), U=U, V=Vg)


def render(m, theta, step=0.35, shadow='#ddd5c7', glass_edge='#aeb8c1', glass_thick='#c9d3da', draw_outline=True, draw_shadow=True,
           draw_billboards=True):
    """算一格。draw_outline / draw_shadow / draw_billboards 關掉時 = 補畫背面、側面用的底圖 (不要描邊、影子、朝鏡頭的圖)"""
    V, pal = m.V, m.pal
    Xc, Zc = m.axis; yref = m.yref; u0 = S / 2 + (Xc - math.floor(Xc)); v0 = S / 2 + m.vshift
    PHI_ = m.phi; cphi, sphi = math.cos(PHI_), math.sin(PHI_); ct, st = math.cos(theta), math.sin(theta)
    is_glass = np.zeros(len(pal.fams) + 2, bool)
    for f, fam in enumerate(pal.fams): is_glass[f + 1] = fam['glass']
    ku, kv, zr = obl_k(getattr(m, 'obl', None), theta)
    r = cast(V, theta, (Xc, Zc), m.vshift, PHI_, yref, getattr(m, 'obl', None), 1, is_glass if is_glass.any() else None)
    hit, hx, hy, hz, depth, gfirst = r['hit'], r['hx'], r['hy'], r['hz'], r['depth'], r['gfirst']
    code = np.where(hit, V[hx, hy, hz], 0)
    glen = r['glen']
    img = np.zeros((S, S, 4), np.uint8)
    if m.ground is not None and draw_shadow:                          # 地上的影子
        foot = (V > 0).any(axis=1); fx, fz = np.nonzero(foot)
        ex, ez = fx + .5 - Xc, fz + .5 - Zc
        rx = ex * ct + ez * st; rz = -ex * st + ez * ct
        su = np.round(u0 + rx + ku * (zr - rz)).astype(int); sv = np.round(v0 + (m.ground - yref) * cphi + rz * sphi - kv * (zr - rz)).astype(int)
        ok2 = (su >= 0) & (su < S) & (sv >= 0) & (sv < S)
        sh = np.zeros((S, S), bool); sh[sv[ok2], su[ok2]] = True
        sh2 = sh.copy(); sh2[1:, :] |= sh[:-1, :]; sh2[:, 1:] |= sh[:, :-1]; sh2[:, :-1] |= sh[:, 1:]
        img[sh2] = (*hexrgb(shadow), 255)
    n = m.N[hx, hy, hz]
    nx = n[..., 0] * ct + n[..., 2] * st; nz = -n[..., 0] * st + n[..., 2] * ct; ny = n[..., 1]
    cam = np.stack([nx, ny * cphi + nz * sphi, -ny * sphi + nz * cphi], -1)
    if m.L0 is not None:
        rel = np.round((lightness(cam) - m.L0[hx, hy, hz]) * 3.4).astype(int)   # 跟原圖那一刻比亮了多少, 換成階數
    else:
        rel = shade_offset_phi(lightness(cam), PHI_) - m.B[hx, hy, hz]
    rel = np.minimum(rel, getattr(m, 'rel_up', REL_UP))                           # 一般受光: 轉向光最多亮 REL_UP 階 (發光的零件不受這個限制)
    if getattr(m, 'G', None) is not None:                                         # 會發光的零件 (燈籠): 不管光從哪來, 朝著鏡頭的那面最亮
        g = m.G[hx, hy, hz]
        if (g > 0).any():
            grel = np.round(g * 4 * (cam[..., 2] - m.GZ0[hx, hy, hz])).astype(int)
            rel = np.where(g > 0, grel, rel)
    maxc = 16 * (len(pal.fams) + 1)
    lut = np.zeros((maxc, 7, 4), np.uint8)                            # (顏色碼, 挪 -3..+3 階) → 顏色
    for cd in range(16, maxc):
        f, t = pal.split(cd); fam = pal.fams[f]
        if t >= len(fam['colors']): continue
        for oi, o in enumerate(range(-3, 4)):
            tt = t if fam['unlit'] else int(np.clip(t + o, 0, len(fam['colors']) - 1))
            lut[cd, oi] = (*hexrgb(fam['colors'][tt]), 255)
    img[hit] = lut[code[hit], np.clip(rel[hit], -3, 3) + 3]
    gl = (~hit) & (glen > 0); thick = gl & (glen > 2.6)
    img[thick] = (*hexrgb(glass_thick), 255)
    sheen = gl & ~thick & (BAY[(np.arange(S)[:, None] % 4), (np.arange(S)[None, :] % 4)] < .2)
    img[sheen] = (255, 255, 255, 255)
    dep = np.where(hit, depth, np.where(glen > 0, gfirst, -1e9)); anyobj = hit | (glen > 0)
    toward = np.where(hit, cam[..., 2], 1.0)
    thr = np.clip(3 + 1 / np.maximum(toward, 0.15), 4, 9.5)
    fam = np.where(hit, code // 16 - 1, -1)
    want = np.isin(fam, list(m.edge_fams)) if m.edge_fams else np.zeros((S, S), bool)
    edge = np.zeros((S, S), bool)
    for sy, sx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        nb = np.roll(np.roll(dep, sy, 0), sx, 1); nf = np.roll(np.roll(fam, sy, 0), sx, 1)
        edge |= anyobj & (nb < dep - thr)
        edge |= want & (nf != fam) & (nf >= 0) & (nb < dep - .5)
    inner = anyobj & ~edge                                                        # 細線 (整條都是邊) 不畫描邊, 留原本的顏色
    near_inner = np.zeros((S, S), bool)
    for sy, sx in ((0, 1), (0, -1), (1, 0), (-1, 0)): near_inner |= np.roll(np.roll(inner, sy, 0), sx, 1)
    sel = edge & hit & near_inner
    if not draw_outline: sel = np.zeros_like(sel)
    if getattr(m, 'O', None) is not None:                                         # 每格自己的描邊色 (原圖那一區的外框色)
        oc = m.O[hx, hy, hz]
        lut0 = lut[:, 3, :]                                                       # 原色 (第 3 階, 挪 0)
        ok = sel & (oc > 0)
        img[ok] = lut0[oc[ok]]
        img[sel & ~ok] = (*hexrgb(m.outline), 255)
    else:
        img[sel] = (*hexrgb(m.outline), 255)
    if draw_outline: img[edge & ~hit & (glen > 0)] = (*hexrgb(glass_edge), 255)
    im = Image.fromarray(img, 'RGBA').copy()
    toward_cam = np.array([-cphi * st, -sphi, cphi * ct])
    for bb in (m.billboards if draw_billboards else []):                                           # 永遠朝著鏡頭的東西 (熱氣、煙、火焰): 錨點跟著轉
        ax, ay, az = bb['anchor']; ex, ez = ax - Xc, az - Zc
        rx = ex * ct + ez * st; rz = -ex * st + ez * ct
        su = u0 + rx + ku * (zr - rz); sv = v0 + (ay - yref) * cphi + rz * sphi - kv * (zr - rz)
        ox, oy = bb['pivot']
        pos = (int(round(su - ox)), int(round(sv - oy)))
        if bb.get('occlude') is None:
            im.alpha_composite(bb['img'], pos)
        else:                                                                                       # 會被擋: 前面有實心格子 (比錨點更靠近鏡頭超過 occlude 格) 的地方不畫 —— 紅綠燈的光從背面看不到
            wa = float(np.dot([ex, ay - yref, ez], toward_cam))
            lay = Image.new('RGBA', (S, S)); lay.alpha_composite(bb['img'], pos)
            la = np.array(lay); la[hit & (depth > wa + bb['occlude']), 3] = 0
            im.alpha_composite(Image.fromarray(la, 'RGBA'))
    return im


def spin(m):
    return [render(m, 2 * math.pi * k / NF) for k in range(NF)]
def save_strip(frames, path):
    im = Image.new('RGBA', (S * len(frames), S))
    for i, f in enumerate(frames): im.paste(f, (i * S, 0))
    im.save(path)


# ---------- 原圖工具 ----------
def load_sprite(path):
    im = Image.open(path).convert('RGBA'); a = np.array(im)
    return im, a[..., 3] > 0, a                                      # (圖, 遮罩[y, x], 陣列[y, x, 4])
def hexat(a, x, y): return '#%02x%02x%02x' % tuple(a[y, x, :3])
def boundary(mask):
    m = mask; inner = m.copy()
    inner[1:, :] &= m[:-1, :]; inner[:-1, :] &= m[1:, :]; inner[:, 1:] &= m[:, :-1]; inner[:, :-1] &= m[:, 1:]
    return m & ~inner
def outline_color(mask, a):
    from collections import Counter
    b = boundary(mask); ys, xs = np.nonzero(b)
    return Counter(hexat(a, x, y) for x, y in zip(xs, ys)).most_common(1)[0][0]
def dist_inside(mask):
    """每格離遮罩邊緣多遠 (兩次掃描的近似歐氏距離)"""
    H, W = mask.shape; INF = 1e9
    d = np.where(mask, INF, 0.0)
    for y in range(H):
        for x in range(W):
            if d[y, x] == 0: continue
            best = d[y, x]
            if y > 0: best = min(best, d[y - 1, x] + 1, (d[y - 1, x - 1] + 1.414) if x > 0 else INF, (d[y - 1, x + 1] + 1.414) if x < W - 1 else INF)
            if x > 0: best = min(best, d[y, x - 1] + 1)
            d[y, x] = best
    for y in range(H - 1, -1, -1):
        for x in range(W - 1, -1, -1):
            if d[y, x] == 0: continue
            best = d[y, x]
            if y < H - 1: best = min(best, d[y + 1, x] + 1, (d[y + 1, x - 1] + 1.414) if x > 0 else INF, (d[y + 1, x + 1] + 1.414) if x < W - 1 else INF)
            if x < W - 1: best = min(best, d[y, x + 1] + 1)
            d[y, x] = best
    return np.where(mask, d, 0)
def components(mask):
    """四連通的塊; 回傳 label 陣列和每塊大小"""
    H, W = mask.shape; lab = np.zeros((H, W), np.int32); sizes = [0]; k = 0
    for y in range(H):
        for x in range(W):
            if mask[y, x] and not lab[y, x]:
                k += 1; stack = [(y, x)]; lab[y, x] = k; n = 0
                while stack:
                    cy, cx = stack.pop(); n += 1
                    for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                        if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not lab[ny, nx]: lab[ny, nx] = k; stack.append((ny, nx))
                sizes.append(n)
    return lab, sizes
