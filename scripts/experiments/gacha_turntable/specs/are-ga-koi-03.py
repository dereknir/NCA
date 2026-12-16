"""太空頭盔娃娃 (あれが恋だったのかな) — 立體轉盤規格。複雜的 (兩個真的娃娃, 照 are-ga-koi-01 的做法)
實體: 兩個並肩站著、各自獨立的小娃娃 (MV 裡是莉卡娃娃那種), 頭上罩著透明的球形頭盔, 頭盔下緣是一圈銀色的金屬環套在肩膀上。
面朝前, 腳底 / 裙襬貼地, 中間隔一段空 (兩個東西, 不相連)。娃娃約 60 格高, 頭 16 格寬, 身體 8-9 格厚, 裙襬 22 格深。

頭盔: 透明的球, 從哪個方向看輪廓都是一個圓 → 藍色圓框 + 白色反光用朝鏡頭的圖 (billboard), 錨在頭的中心, 跟著娃娃轉。
  頭盔裡面是空的 (原圖透明的地方), 所以頭和脖子是真的立體, 從頭盔裡看得到。
  原圖下巴和銀環之間 (第 43-44 列) 是透空的; 真的娃娃那裡是脖子, 所以脖子保留 (第 0 格因此多出幾格皮膚色)。

男娃 (左):
- 頭: 圓的, 棕色短髮蓋住頭頂、兩側到臉頰上緣、後腦一直到頸背; 髮際線一律一條深棕線 (跟原圖瀏海下緣一樣)。
  後腦: 頭頂中間一個髮旋 (兩撇深棕短線)。背面、側面沒有臉。
- 銀環 (頭盔下緣): 圓柱環, 上下兩條深灰、中間一條亮灰, 四周一樣。
- 黃上衣: 方方的身體, 兩隻袖子垂在兩側 (袖子和身體交界一條深黃線 = 原圖那條線), 袖口一圈深黃。
  背面: 藍色十字星星 3 顆 (印花, 密度跟正面差不多), 下襬一圈深黃。沒有扣子。
- 手: 膚色小方塊, 上緣一條皮膚線。深藍長褲: 兩條褲管, 背後中線 / 兩腿之間黑線, 褲腳黑線。
- 棕鞋: 鞋頭往前伸, 鞋底一圈深棕。
女娃 (右):
- 金色鮑伯長髮: 蓋住頭頂、後腦, 臉兩旁的髮束垂到第 44 列; 後面的頭髮在頸背往上收 (看得到脖子)。
  背面、側面幾絲深黃髮流, 下緣一圈深黃。瀏海是額頭前面的一片。
- 銀環: 跟男娃一樣。
- 白色蕾絲長裙: 上身直筒, 從第 65 列往下張開成 A 字, 裙襬貼地。手臂垂在兩側, 袖口一條灰線。
  背面: 中間一條拉鍊線 (灰), 蕾絲小點跟正面一樣錯開排列, 裙襬一圈灰線。
- 沒有看到腿 (裙子到地)。

做法 (跟 are-ga-koi-01 一樣):
- 相機往下 12°。形狀全部用立體零件 (loft: 每一列一個超橢圓截面; 膠囊; 超橢球) 做成真的身體, 再照原圖輪廓修邊,
  然後把「0 度時原圖那一格落在不對的零件上」的格子往裡挖掉 (peel)。
- 每一格立體都有設計好的顏色 (paint3d → split_colors), 看不到原圖的面就是這個顏色, 亮暗交給算圖。
- 補畫視角 60/120/180/240/300 只把「0 度看得到、但在第 0 格只是描邊」的格子改回設計色。
- 描邊色改成每個零件自己的線色。
- 星光 (原圖空中的三個小點) 保留成朝鏡頭的小圖。
- 朝鏡頭的圖算圖本來沒有前後; 90/270 度時後面那頂頭盔框會畫在前面娃娃頭上。depth_billboards() 在這個 spec 裡 (執行時,
  只對帶 bb_depth 的模型) 包一層 render: 擋在它前面超過 13 格的實心格子會蓋住它。共用檔沒改。
- keep=0.6: 臉兩側原圖的皮膚線 (i) 在 45 度會變成臉中間一條直線, 讓邊緣斜面交給設計色。
- 0 度看不到但朝前的格子 (階梯後面) 亮暗基準改成自己 0 度的受光, 斜角時裙子不會有亮斑。
- 第 0 格: 兩個脖子多 18 格; 裙襬兩角 (第 85-86 列) 差 12 格 —— 原圖裙襬是平的, 真的圓裙在相機往下 12° 時兩側會比正中間高一點。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, smooth=5, keep=0.6)

# 原圖的顏色
HB, HBD = '#6b4a2e', '#4a3018'                           # 男娃頭髮: 本色、深線
SK, SKO = '#f3d2b8', '#b87858'                           # 皮膚、皮膚線
YL, YLD, STAR = '#f8d040', '#d8b050', '#2f74c8'          # 黃上衣、深黃線、藍星
NV, PK = '#2e4a7a', '#15161b'                            # 褲子、黑線
SH = '#7a5028'                                           # 鞋
HG, HGD = '#f0d070', '#d8b050'                           # 女娃金髮、深黃線
DR, DRD, WH = '#f4f0e8', '#d8d0c0', '#ffffff'            # 白裙、灰線、白
MT, MTL = '#8a93a3', '#b9c1cc'                           # 銀環: 深灰、亮灰
RING, HL1, HL2 = '#8ab0f5', '#ffffff', '#d0ecff'          # 頭盔: 圓框、反光

BX, GX = 24.0, 67.5                                      # 男娃、女娃頭的中線 (原圖的欄)
BHEAD = (16, 26, 31, 42)                                 # 頭盔裡的頭 (原圖範圍)
GHEAD = (58, 25, 77, 44)
NECKB = [(x, y) for x in range(22, 26) for y in (43, 44)]               # 下巴和銀環之間: 脖子
NECKG = [(x, y) for x in range(65, 70) for y in (43, 44)]
KEEP = NECKB + NECKG


def rc(b):
    """每格立體在正面中線平面對到原圖的哪一列"""
    return b.y0 + (b.Yv - b.y0) * b.cp


def loft(b, keys, n=2.0):
    """keys = [(列, cx, hw, cz, hd), ...] 依列內插; 每一列的截面是超橢圓 |dx/hw|^n + |dz/hd|^n <= 1 (cz 是離轉軸往前幾格)"""
    k = np.array(keys, float)
    r = rc(b)
    cx = np.interp(r, k[:, 0], k[:, 1]); hw = np.interp(r, k[:, 0], k[:, 2])
    cz = np.interp(r, k[:, 0], k[:, 3]); hd = np.interp(r, k[:, 0], k[:, 4])
    dx = np.abs(b.X - cx) / np.maximum(hw, 1e-3); dz = np.abs(b.Z - (b.Zc + cz)) / np.maximum(hd, 1e-3)
    return (r >= k[0, 0]) & (r <= k[-1, 0]) & (dx ** n + dz ** n <= 1)


def capsule(b, p0, p1, r):
    p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; L2 = d @ d
    q0, q1, q2 = b.X - p0[0], b.Yv - p0[1], b.Z - p0[2]
    t = np.clip((q0 * d[0] + q1 * d[1] + q2 * d[2]) / L2, 0, 1)
    e0, e1, e2 = q0 - t * d[0], q1 - t * d[1], q2 - t * d[2]
    return e0 * e0 + e1 * e1 + e2 * e2 <= r * r


def sell(b, c, radii, n=2.0):
    """超橢球 (n 越大越方)"""
    return (np.abs((b.X - c[0]) / radii[0]) ** n + np.abs((b.Yv - c[1]) / radii[1]) ** n + np.abs((b.Z - c[2]) / radii[2]) ** n) <= 1


def spr_hex(b):
    """每格立體在 0 度時落在原圖哪一格的顏色 ('' = 透明)"""
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    cols = np.full((96, 96), '', dtype=object)
    for y, x in zip(*np.nonzero(b.mask)): cols[y, x] = '#%02x%02x%02x' % tuple(b.a[y, x, :3])
    out = np.full(b.X.shape, '', dtype=object)
    out[ok] = cols[yi[ok], xi[ok]]
    return out


DUMMY = np.zeros((96, 96), bool); DUMMY[0, 0] = True


def part(b, name, vox, color):
    pid = b.add('vox', np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=('plain', color))
    b.parts[pid]['name'] = name; b.parts[pid]['mask'] = DUMMY
    return pid


def inbox(x, y, bx):
    return bx[0] <= x <= bx[2] and bx[1] <= y <= bx[3]


def body_mask(b):
    """原圖裡屬於娃娃本身的格子 (頭盔圓框、反光、星光不算; 頭上那幾格反光算頭)"""
    m = np.zeros((96, 96), bool)
    for y, x in zip(*np.nonzero(b.mask)):
        h = '#%02x%02x%02x' % tuple(b.a[y, x, :3])
        if h in (RING, HL1, HL2) and y <= 44:
            if h == RING: continue
            if not (inbox(x, y, BHEAD) and 17 <= x <= 30) and not (inbox(x, y, GHEAD) and 59 <= x <= 76): continue
        if y < 24: continue                                                       # 星光
        m[y, x] = True
    for x, y in KEEP: m[y, x] = True
    return m


def allowed(b, x, y):
    """原圖 (x, y) 那一格在 0 度時應該是哪些零件"""
    if not (0 <= x < 96 and 0 <= y < 96) or not b.bm[y, x]: return set()
    if (x, y) in NECKB: return {'neckB'}
    if (x, y) in NECKG: return {'neckG'}
    h = '#%02x%02x%02x' % tuple(b.a[y, x, :3])
    if x < 46:
        if y >= 84: return {'shoeB', 'pants'}
        if y >= 66: return {'pants'}
        if y >= 61 and (x <= 14 or x >= 33): return {'handB'}
        if y >= 47 and (x <= 14 or x >= 33): return {'armB', 'torso'}
        if y >= 48: return {'torso', 'armB'}
        if y >= 45: return {'collarB', 'torso', 'armB'}
        if h in (HB, HBD): return {'hairB'}
        if h in (HL1, HL2): return {'hairB', 'headB'}
        return {'headB'}
    if y >= 61 and y <= 64 and (x <= 58 or x >= 75): return {'armG'}
    if 47 <= y <= 60 and (x <= 58 or x >= 75): return {'armG', 'dress'}
    if y >= 48: return {'dress'}
    if y >= 45: return {'collarG', 'dress', 'armG'}
    if h in (HG, HGD, HL1, HL2): return {'hairG'}
    return {'headG'}


def peel(b, rounds=8, maxdepth=3):
    """0 度時打到的格子如果不是那一格該有的零件 (或落在原圖外面), 把它挖掉; 每一格最多往裡挖 maxdepth 層"""
    names = [p.get('name', p['kind']) for p in b.parts]
    cache = {}
    dug = {}
    for _ in range(rounds):
        axis, vshift = b.framing(b.occ)
        off = (int(S / 2 - math.floor(axis[0])), int(S / 2 + vshift - b.y0))
        rm = []
        for u, v, key in b.hit_pass(b.occ, 0, axis, vshift):
            sx, sy = u - off[0], v - off[1]
            if (sx, sy) not in cache: cache[(sx, sy)] = allowed(b, sx, sy)
            if names[b.occ[key] - 1] in cache[(sx, sy)]: continue
            inside = 0 <= sx < 96 and 0 <= sy < 96 and b.bm[sy, sx]
            if inside and dug.get((sx, sy), 0) >= maxdepth: continue
            dug[(sx, sy)] = dug.get((sx, sy), 0) + 1
            rm.append(key)
        if not rm: break
        for k in rm: b.occ[k] = 0
    return dug


OUTL = {'hairB': HBD, 'headB': SKO, 'neckB': SKO, 'handB': SKO, 'collarB': MT, 'collarG': MT, 'torso': YLD, 'armB': YLD,
        'pants': PK, 'shoeB': HBD, 'hairG': HGD, 'headG': SKO, 'neckG': SKO, 'armG': DRD, 'dress': DRD,
        ('armG', SK): SKO, ('armG', SKO): SKO}                        # 女娃的手跟袖子是同一個零件: 手用皮膚線


def use_part_outlines(b):
    """算圖的描邊色改成「每個零件自己的線色」; 0 度看不到的「裡面的格子」亮暗基準改成一般表面 (照 are-ga-koi-01)"""
    import types
    orig = type(b).paint
    def paint(self, *a, **kw):
        m = orig(self, *a, **kw)
        if m is None: return m
        O = m.O.copy()
        for pid, p in enumerate(self.parts):
            hc = p['hidden'][1] if isinstance(p['hidden'], tuple) else None
            c = OUTL.get((p.get('name'), hc)) or OUTL.get(p.get('name'))
            if c: O[self.occ == pid + 1] = m.pal.auto(c)
        m.O = O
        m.bb_depth = True
        filled = self.occ > 0; inner = filled.copy(); vis0 = np.zeros(filled.shape, bool)
        for ax in range(3):
            for sh in (1, -1): inner &= np.roll(filled, sh, ax)
        off = (int(S / 2 - math.floor(m.axis[0])), int(S / 2 + m.vshift - self.y0))
        for u, v, key in self.hit_pass(self.occ, 0, m.axis, m.vshift):
            if self.col.get((u - off[0], v - off[1])): inner[key] = False; vis0[key] = True
        L0 = m.L0.copy(); L0[inner] = front_light(self.phi)
        # 0 度看不到、但朝前的格子 (斜面階梯後面那幾格): 亮暗基準改成它自己 0 度時的受光, 跟旁邊看得到的格子一致 (不然斜角時一點一點的亮斑)
        cam0 = self.cam_normals(m.N, 0)
        w = np.clip((cam0[..., 2] - 0.1) / 0.3, 0, 1)
        nv = filled & ~vis0
        L0[nv] = (w * lightness(cam0) + (1 - w) * front_light(self.phi))[nv]
        m.L0 = L0
        return m
    b.paint = types.MethodType(paint, b)


def depth_billboards():
    """頭盔的圓框是朝鏡頭的圖, 算圖本來畫在所有東西上面: 轉到 90 / 270 度時, 後面那個娃娃的頭盔框會畫在前面那個娃娃的頭上。
    這裡 (只對這個物件的模型) 讓朝鏡頭的圖有前後: 擋在它前面超過 13 格 (頭盔半徑) 的實心格子會蓋住它。共用檔不動。"""
    import engine
    if getattr(engine, '_koi03_bb', False): return
    orig = engine.render
    def render2(m, theta, *a, draw_billboards=True, **kw):
        if not getattr(m, 'bb_depth', False) or not draw_billboards or not m.billboards:
            return orig(m, theta, *a, draw_billboards=draw_billboards, **kw)
        im = orig(m, theta, *a, draw_billboards=False, **kw)
        Xc, Zc = m.axis; yref = m.yref; u0 = S / 2 + (Xc - math.floor(Xc)); v0 = S / 2 + m.vshift
        cphi, sphi = math.cos(m.phi), math.sin(m.phi); ct, st = math.cos(theta), math.sin(theta)
        r = engine.cast(m.V, theta, (Xc, Zc), m.vshift, m.phi, yref, None, 1)
        hit, dep = r['hit'], r['depth']
        B = np.array([-cphi * st, -sphi, cphi * ct])
        for bb in m.billboards:
            ax, ay, az = bb['anchor']; ex, ez = ax - Xc, az - Zc
            rx = ex * ct + ez * st; rz = -ex * st + ez * ct
            su = u0 + rx; sv = v0 + (ay - yref) * cphi + rz * sphi
            wa = float(np.dot([ex, ay - yref, ez], B))
            ox, oy = bb['pivot']
            lay = Image.new('RGBA', (S, S)); lay.alpha_composite(bb['img'], (int(round(su - ox)), int(round(sv - oy))))
            la = np.array(lay); la[hit & (dep > wa + 13), 3] = 0
            im.alpha_composite(Image.fromarray(la, 'RGBA'))
        return im
    engine.render = render2; engine._koi03_bb = True


def build(b):
    depth_billboards()
    use_part_outlines(b)
    Zc = b.Zc
    P = lambda row: b.P(0, row, 0)[1]                       # 原圖第 row 列 (中線平面) 的立體高度
    sc = spr_hex(b)
    r = rc(b); zf = b.Z - Zc
    b.bm = body_mask(b)
    # 頭盔 (透明球): 圓框 + 反光 = 朝鏡頭的圖, 錨在頭的中心; 星光也是
    b.billboard((0, 19, 46, 44), anchor=(24, 34), colors={RING, HL1, HL2})
    b.billboard((47, 19, 95, 44), anchor=(67, 34), colors={RING, HL1, HL2})
    b.billboard((40, 12, 50, 18), anchor=(45, 15)); b.billboard((2, 16, 10, 20), anchor=(6, 18)); b.billboard((82, 18, 90, 22), anchor=(86, 20))
    b.pid = {}
    # ---------------- 男娃 ----------------
    head = loft(b, [(25.6, BX, 3.5, -0.3, 3.0), (26.5, BX, 5.5, -0.3, 5.2), (27.5, BX, 7.2, -0.3, 7.0), (29, BX, 8.3, -0.3, 8.0),
                    (32.5, BX, 8.3, -0.3, 8.2), (33.5, BX, 7.6, -0.2, 8.0), (38.5, BX, 7.3, 0.0, 7.6), (40, BX, 5.9, 0.3, 6.6),
                    (41.5, BX, 4.4, 0.6, 5.2), (42.8, BX, 3.2, 0.8, 3.6)], n=2.4)
    ang = np.degrees(np.arctan2(b.X - BX, zf + 0.3))        # 0 = 正前, ±90 = 兩側, 180 = 後腦
    front_hair = np.isin(sc, [HB, HBD])
    hl = np.interp(np.abs(ang), [0, 45, 95, 130, 180], [34.6, 33.6, 33.8, 37.8, 39.2])   # 髮際線: 瀏海、鬢角、頸背
    is_hair = np.where(zf > 3.0, front_hair, r < hl) & head
    b.pid['hairB'] = part(b, 'hairB', is_hair, HB)
    b.pid['headB'] = part(b, 'headB', head, SK)
    b.pid['neckB'] = part(b, 'neckB', capsule(b, (BX, P(40), Zc - 0.6), (BX, P(46), Zc - 0.6), 2.3), SK)
    collar = loft(b, [(44.2, 24.5, 9.6, -0.6, 8.0), (46.6, 24.5, 9.6, -0.6, 8.0)], n=2.0)
    collar &= np.hypot(b.X - BX, (zf + 0.6)) > 2.0
    b.pid['collarB'] = part(b, 'collarB', collar, MTL)
    b.pid['handL'] = part(b, 'handB', sell(b, (13.0, P(62.8), Zc - 0.5), (2.2, 2.3, 2.2), 3.0), SK)
    b.pid['handR'] = part(b, 'handB', sell(b, (35.0, P(62.8), Zc - 0.5), (2.2, 2.3, 2.2), 3.0), SK)
    b.pid['armL'] = part(b, 'armB', capsule(b, (13.0, P(48.6), Zc - 0.6), (13.0, P(60.6), Zc - 0.6), 2.3), YL)
    b.pid['armR'] = part(b, 'armB', capsule(b, (35.0, P(48.6), Zc - 0.6), (35.0, P(60.6), Zc - 0.6), 2.3), YL)
    torso = loft(b, [(45.5, 24.5, 8.2, -0.6, 4.6), (47.5, 24.5, 9.3, -0.6, 5.0), (55, 24.5, 9.0, -0.6, 5.0), (56.5, 24.5, 8.6, -0.6, 4.9),
                     (65.9, 24.5, 8.5, -0.6, 4.7)], n=3.0)
    b.pid['torso'] = part(b, 'torso', torso, YL)
    hips = loft(b, [(64, 24.0, 6.1, -0.6, 4.0), (69, 24.0, 6.0, -0.6, 3.8)], n=2.6)
    legs = loft(b, [(66, 21.3, 3.0, -0.6, 3.1), (84.2, 21.3, 3.0, -0.6, 3.1)]) | loft(b, [(66, 27.0, 3.0, -0.6, 3.1), (84.2, 27.0, 3.0, -0.6, 3.1)])
    b.pid['pants'] = part(b, 'pants', hips | legs, NV)

    def shoe(cx, z0, z1, zt, w=3.6, top=83.6, bot=86.6):
        box = (np.abs(b.X - cx) <= w) & (b.Yv >= P(top)) & (b.Yv <= P(bot)) & (b.Z >= Zc + z0) & (b.Z <= Zc + z1)
        return box & ((b.Z <= Zc + zt) | (((b.X - cx) / w) ** 2 + ((b.Z - (Zc + zt)) / (z1 - zt)) ** 2 <= 1))
    b.pid['shoeB'] = part(b, 'shoeB', shoe(20.5, -4.0, 4.6, 1.4) | shoe(28.5, -4.0, 4.6, 1.4), SH)
    # ---------------- 女娃 ----------------
    skull = sell(b, (GX, P(34.4), Zc - 0.6), (6.9, 7.6 / b.cp, 7.2), 2.2) | loft(b, [(38, GX, 6.0, -0.2, 6.4), (40.5, GX, 4.8, 0.3, 5.6), (42.8, GX, 3.0, 0.8, 3.6)], n=2.3)
    ag = np.degrees(np.arctan2(b.X - GX, zf + 1.0))
    hairvol = sell(b, (GX, P(32.7), Zc - 1.0), (7.7, 7.7 / b.cp, 8.6), 2.0) | \
        loft(b, [(32, GX, 8.4, -1.2, 8.8), (39, GX, 8.8, -1.6, 8.8), (41, GX, 9.6, -1.8, 8.6), (44.9, GX + 0.3, 9.9, -2.0, 8.0)], n=2.2)
    hem = np.interp(np.abs(ag), [0, 55, 95, 140, 180], [44.9, 44.9, 43.6, 41.0, 40.6])   # 髮尾: 兩旁的髮束到 44 列, 頸背往上收
    hairvol &= r <= hem
    hair_px = np.isin(sc, [HG, HGD, HL1, HL2])
    hair_g = hairvol & ~skull & ~((zf > -1.5) & ~hair_px)      # 前半邊: 原圖是頭髮的地方才有頭髮
    hair_g &= ~((r > 32.6) & (zf > 4.6))                       # 臉旁的髮束不要比臉還前面
    b.pid['hairG'] = part(b, 'hairG', hair_g, HG)
    b.pid['headG'] = part(b, 'headG', skull, SK)
    b.pid['neckG'] = part(b, 'neckG', capsule(b, (GX - 0.2, P(40), Zc - 0.6), (GX - 0.2, P(46), Zc - 0.6), 2.6), SK)
    collar = loft(b, [(44.2, 67.0, 9.1, -0.6, 7.8), (46.6, 67.0, 9.1, -0.6, 7.8)], n=2.0)
    collar &= np.hypot(b.X - 67.0, (zf + 0.6)) > 2.4
    b.pid['collarG'] = part(b, 'collarG', collar, MTL)
    b.pid['armGL'] = part(b, 'armG', capsule(b, (57.0, P(48.4), Zc - 0.6), (57.0, P(62.8), Zc - 0.6), 2.2), DR)
    b.pid['armGR'] = part(b, 'armG', capsule(b, (77.0, P(48.4), Zc - 0.6), (77.0, P(62.8), Zc - 0.6), 2.2), DR)
    dress = loft(b, [(45.5, 67.2, 7.2, -0.6, 4.4), (47.5, 67.2, 7.8, -0.6, 4.8), (64.5, 67.2, 7.8, -0.6, 5.0), (65.5, 67.5, 11.4, -0.6, 6.4),
                     (68.5, 67.5, 11.8, -0.6, 7.4), (69.5, 67.5, 12.8, -0.6, 7.9), (73.5, 67.5, 13.0, -0.6, 8.6), (74.5, 67.5, 13.8, -0.6, 9.1),
                     (78.5, 67.5, 14.0, -0.6, 9.7), (79.5, 67.5, 14.8, -0.6, 10.2), (83.5, 67.5, 15.0, -0.6, 10.6), (84.5, 67.5, 15.8, -0.6, 11.0),
                     (88, 67.5, 15.9, -0.6, 11.0)], n=2.1)
    dress &= b.Yv <= b.P(0, 86.98, 10.4)[1]                    # 裙襬貼地 (前緣剛好停在第 86 列)
    b.pid['dress'] = part(b, 'dress', dress, DR)
    # 修邊: 先照原圖娃娃的輪廓切 (頭盔框、星光不算), 再把 0 度時打錯零件的格子挖掉
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    ins = np.zeros(b.X.shape, bool); ins[ok] = b.bm[yi[ok], xi[ok]]
    b.occ[(b.occ > 0) & ~ins] = 0
    b.dug = peel(b)
    split_colors(b, paint3d(b))


# ---------------- 每一格的設計色 (背面、側面的樣子都在這裡) ----------------
CL = ['', HB, HBD, SK, SKO, YL, YLD, STAR, NV, PK, SH, HG, HGD, DR, DRD, WH, MT, MTL]
CI = {c: i for i, c in enumerate(CL)}


def ids(b, *names):
    return [i + 1 for i, p in enumerate(b.parts) if p.get('name') in names]


def nbr(occ, dx, dy, dz):
    out = np.zeros_like(occ)
    X0, X1 = max(0, -dx), occ.shape[0] - max(0, dx); Y0, Y1 = max(0, -dy), occ.shape[1] - max(0, dy); Z0, Z1 = max(0, -dz), occ.shape[2] - max(0, dz)
    out[X0:X1, Y0:Y1, Z0:Z1] = occ[X0 + dx:X1 + dx, Y0 + dy:Y1 + dy, Z0 + dz:Z1 + dz]
    return out


def touching(b, m, *names):
    t = np.zeros(m.shape, bool); idl = ids(b, *names)
    for d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
        t |= np.isin(nbr(b.occ, *d), idl)
    return m & t


def surface(b, m):
    o = b.occ > 0
    inner = o.copy()
    for ax in range(3):
        for sh in (1, -1): inner &= np.roll(o, sh, ax)
    return m & ~inner


def paint3d(b):
    occ = b.occ; r = rc(b); zf = b.Z - b.Zc; X = b.X
    col = np.zeros(occ.shape, np.int16)
    M = lambda *n: np.isin(occ, ids(b, *n))
    def put(m, c): col[m] = CI[c]
    below = nbr(occ, 0, 1, 0); above = nbr(occ, 0, -1, 0)
    # ---- 男娃 ----
    hairB = M('hairB'); put(hairB, HB)
    put(hairB & np.isin(below, ids(b, 'headB', 'neckB')), HBD)                  # 髮際線
    # 髮旋: 後腦上方兩撇短線
    put(hairB & (zf < -4) & (np.abs(X - (BX + 1.0) + 0.45 * (r - 28.5)) < 0.55) & (r > 27.6) & (r < 30.4), HBD)
    put(hairB & (zf < -4) & (np.abs(X - (BX - 1.5) - 0.45 * (r - 29.0)) < 0.55) & (r > 28.6) & (r < 30.6), HBD)
    put(M('headB'), SK); put(M('neckB'), SK)
    col_ = M('collarB', 'collarG'); put(col_, MTL)
    put(col_ & ((r < 45.0) | (r > 46.0)), MT)                                    # 銀環上下兩條深灰
    torso = M('torso'); put(torso, YL)
    put(torso & (r > 65.0), YLD)                                                # 下襬
    put(torso & ~np.isin(above, ids(b, 'torso', 'armB')) & (r < 47.6), YLD)       # 領口 (銀環下面)
    put(touching(b, torso, 'armB'), YLD)                                        # 袖子和身體的交界
    sb = surface(b, torso) & (zf < -2.5)
    for cx, cr in ((29.5, 51.5), (20.5, 55.5), (27.5, 60.5)):                   # 背後的藍色十字星
        put(sb & (((np.abs(X - cx) < 0.55) & (np.abs(r - cr) < 1.45)) | ((np.abs(X - cx) < 1.55) & (np.abs(r - cr) < 0.48))), STAR)
    arms = M('armB'); put(arms, YL)
    put(arms & (np.abs(r - 60.5) < 0.6), YLD)                                   # 袖口
    put(arms & (r < 47.6), YLD)                                                 # 肩膀上緣
    hands = M('handB'); put(hands, SK)
    put(hands & (r < 61.6), SKO)                                                # 手腕
    pants = M('pants'); put(pants, NV)
    put(pants & (np.abs(X - 24.5) < 0.55) & (zf < -1.8), PK)                    # 後中線 / 兩腿之間
    put(pants & (r > 83.2), PK)                                                 # 褲腳
    shoeB = M('shoeB'); put(shoeB, SH)
    put(shoeB & ((r > 85.6) | (r < 84.4)), HBD)                                 # 鞋底、鞋口
    # ---- 女娃 ----
    hairG = M('hairG'); put(hairG, HG)
    th = np.degrees(np.arctan2(X - GX, zf + 1.0)); R = np.hypot(X - GX, zf + 1.0)
    for k in range(-4, 5):                                                      # 幾絲髮流 (背後、兩側)
        t0 = 180 + 34.0 * k + 5.0 * np.sin((r - 26) / 3.0 + k * 1.3)
        dth = (th - t0 + 180) % 360 - 180
        put(hairG & (np.abs(np.radians(dth) * R) < 0.5) & (r > 29.5) & (np.abs(th) > 60), HGD)
    put(hairG & ~np.isin(below, ids(b, 'hairG', 'headG')) & (np.abs(th) > 40), HGD)   # 髮尾下緣
    put(M('headG'), SK); put(M('neckG'), SK)
    dress = M('dress'); put(dress, DR)
    sd = surface(b, dress)
    thd = np.arctan2(X - 67.5, zf + 0.6); Rd = np.hypot(X - 67.5, zf + 0.6)
    for r0, sh in ((58, 0), (60, 4), (70, 0), (72, 4), (82, 0), (84, 4)):        # 蕾絲小點: 每 8 格一點, 兩排錯開
        band = sd & (np.abs(r - r0 - 0.5) < 0.5) & (np.abs(np.degrees(thd)) > 35)
        arc = (np.pi - np.abs(thd)) * Rd * np.sign(thd + 1e-9)                # 從背後中線量的弧長
        put(band & (np.abs(((arc + sh + 4) % 8) - 4) < 0.5), DRD)
    put(dress & ~np.isin(below, ids(b, 'dress')) & (r > 84), DRD)               # 裙襬
    put(dress & ~np.isin(above, ids(b, 'dress')) & (r < 47.6), DRD)             # 領口
    put(dress & (np.abs(X - 67.5) < 0.5) & (zf < -3.0) & (r > 47.5) & (r < 59), DRD)   # 背後拉鍊
    put(touching(b, dress, 'armG'), DRD)                                        # 手臂貼著衣服的地方
    armG = M('armG'); put(armG, DR)
    put(armG & (np.abs(r - 60.5) < 0.6), DRD)                                   # 袖口
    put(armG & (r > 61.0), SK)                                                  # 手
    put(armG & (r > 61.0) & (r < 61.8), SKO)
    put(armG & (r < 47.6), DRD)                                                 # 肩膀上緣
    return col


def split_colors(b, col):
    """把每個零件依設計色拆成好幾個單色零件 (看不到原圖的那幾面就用這個顏色)"""
    for pid in range(len(b.parts)):
        p = b.parts[pid]; vox = b.occ == pid + 1
        if not vox.any(): continue
        for c in np.unique(col[vox]):
            if c == 0 or CL[c] == p['hidden'][1]: continue
            q = b.add('vox', np.zeros((96, 96), bool), np.zeros(b.occ.shape, bool), zc=b.Zc, hidden=('plain', CL[c]))
            b.parts[q]['name'] = p.get('name'); b.parts[q]['mask'] = DUMMY
            b.occ[vox & (col == c)] = q + 1


# ---------------- 補畫視角: 只把「0 度看得到、但其實朝側面 / 背面」的格子改回設計色 (照 are-ga-koi-01) ----------------
VIEW_DEGS = (60, 120, 180, 240, 300)


def _vinfo(b, m):
    if getattr(b, '_vi', None) is not None: return b._vi
    occ = b.occ; filled = occ > 0
    inner = filled.copy()
    for ax in range(3):
        for sh in (1, -1): inner &= np.roll(filled, sh, ax)
    sx_, sy_, sz_ = np.nonzero(filled & ~inner)
    N = m.N
    def toward(d):
        th = math.radians(d); return np.array([-b.cp * math.sin(th), -b.sp, b.cp * math.cos(th)])
    keys = [0] + list(VIEW_DEGS)
    score = np.stack([N[sx_, sy_, sz_] @ toward(d) for d in keys], 1)
    best = np.array(keys)[np.argmax(score, 1)]
    off = (int(S / 2 - math.floor(m.axis[0])), int(S / 2 + m.vshift - b.y0))
    oline = outline0(m)
    fh = set(); unsafe = set()
    for u, v, key in b.hit_pass(occ, 0, m.axis, m.vshift):
        if b.col.get((u - off[0], v - off[1])):
            fh.add(key)
            if not oline[v, u]: unsafe.add(key)
    hexes = [p['hidden'][1] if isinstance(p['hidden'], tuple) else '#000000' for p in b.parts]
    b._vi = dict(sx=sx_, sy=sy_, sz=sz_, score=score, best=best, keys=keys, fh=fh, unsafe=unsafe, hexes=hexes,
                 bestmap={(int(a), int(c), int(e)): int(d) for a, c, e, d in zip(sx_, sy_, sz_, best)})
    return b._vi


def outline0(m):
    """第 0 格哪些畫面格子是描邊"""
    import copy
    m2 = copy.copy(m); pal2 = copy.deepcopy(m.pal)
    f = pal2.fam(['#010203'] * 6); m2.pal = pal2
    m2.O = np.full(m.V.shape, pal2.code(f, 3), np.int32)
    a = np.array(render(m2, 0.0, draw_shadow=False, draw_billboards=False))
    return np.all(a[..., :3] == (1, 2, 3), -1) & (a[..., 3] > 0)


def fixview(tmpl, ctx):
    b, m, d = ctx['b'], ctx['model'], ctx['deg']
    I = _vinfo(b, m); occ = b.occ
    j = I['keys'].index(d)
    sel = (I['best'] == d) & (I['score'][:, j] >= 0.05)
    cols = {}; need = set(); vis = {}; bad = set()
    def note(px, key):
        cols.setdefault(px, set()).add(I['hexes'][occ[key] - 1])
        if key in I['unsafe']: bad.add(px)
        elif key in I['fh']: need.add(px)
    for x, y, z, s0 in zip(I['sx'][sel], I['sy'][sel], I['sz'][sel], I['score'][sel, 0]):
        key = (int(x), int(y), int(z))
        if key in I['fh'] and s0 > 0.25: continue
        u, v = b.project(d, m.axis, m.vshift, x + .5, y + .5, z + .5)
        note((int(math.floor(u)), int(math.floor(v))), key)
    for sub in (1, 2):
        for u, v, key in b.hit_pass(occ, d, m.axis, m.vshift, sub=sub):
            if sub == 1: vis[(u, v)] = key
            if I['bestmap'].get(key, d) != d: continue
            note((u, v), key)
    pal = Pal(); fl = front_light(b.phi)
    camL = lightness(b.cam_normals(m.N, d))
    a = np.zeros((S, S, 4), np.uint8)
    for px in need - bad:
        cs = cols.get(px, set())
        if len(cs) != 1 or not (0 <= px[0] < S and 0 <= px[1] < S): continue
        c = next(iter(cs)); key = vis.get(px)
        rel = int(np.clip(round((camL[key] - fl) * 3.4), -3, 3)) if key else 0
        f = pal.split(pal.auto(c))[0]
        a[px[1], px[0]] = H(pal.fams[f]['colors'][int(np.clip(3 + rel, 0, 5))])
    return IMG(a)


VIEWS = {d: fixview for d in VIEW_DEGS}
