"""情侶娃娃 (あれが恋だったのかな) — 立體轉盤規格。複雜的 (兩個真的娃娃)
實體: 兩個並肩站著、各自獨立的時裝娃娃 (莉卡娃娃那種, 大頭、細手腳), 面朝前, 腳底貼地, 中間隔一點空 (本來就是兩個東西, 不相連)。

男娃 (左):
- 頭: 圓頂西瓜皮短髮 (棕), 頭髮蓋住頭頂、後腦一直到頸背; 兩側鬢角到臉頰上緣, 鬢角後面露出耳朵 (膚色, 開口朝臉的 C 字皮膚線)。
  後腦: 頭頂一小段亮色 (原圖頭頂那排 t), 頸背的髮尾有三撮分線; 髮際線 (頭髮接皮膚的地方) 一律一條深棕線, 跟原圖瀏海、鬢角下緣一樣。
- 脖子 + 領子: 前面是原圖的 V 領白內衣; 後面一圈灰白色立起來的領子繞著脖子。
- 藍襯衫: 圓角的身體, 兩隻袖子垂在兩側 (袖子和身體交界一圈深藍線 = 原圖手臂內側那條線, 袖口深藍)。
  背面沒有扣子: 肩膀下一條育克接縫 + 中間一道短褶, 下襬一圈深藍。
- 手: 膚色。深藍長褲: 兩條褲管, 背後中線、兩腿之間黑線, 褲腳黑線。
- 棕皮鞋: 鞋頭往前伸、鞋跟在後, 鞋底深棕線, 鞋口黑線 (褲腳壓著)。

女娃 (右):
- 金色捲長髮, 很蓬: 頭頂、後腦整個蓋住; 臉兩旁的髮束垂到肩膀 (位置比臉的最前面退一點, 側面看得到臉的輪廓);
  後面一大片垂到背中間, 下緣一圈波浪捲 (深黃線勾邊)。背面、側面是一絲一絲往下的髮流 (深黃線), 頭頂幾段亮光。
  瀏海是額頭前面直立的一片 (正面瀏海下緣那條深黃線才對得準)。
- 脖子: 原圖脖子兩邊、髮束之間是透空的縫; 真的娃娃從那裡會看到後面的長髮, 所以後面的頭髮保留 (塗暗金色, 在陰影裡),
  第 0 格因此多 16 格。不留的話, 這道縫會從前到後穿過背後的長髮, 背面會出現兩個洞。
- 粉紅吊帶裙: A 字裙從胸口往下擴; 肩帶貼著胸口往上, 被髮束蓋住。背面: 長髮下面露出裙子, 中間一條拉鍊線,
  白 + 紅的小碎花錯開排列 (密度跟正面差不多), 裙襬一圈深粉線; 手臂貼著裙子的地方一條深粉線。裙襬前面稍微提高 (不蓋到腿)。
- 手臂: 膚色, 垂在身體兩側稍微偏後 (正面看是裙子邊緣蓋在手臂前面, 跟原圖一樣)。腿: 兩條圓柱。粉紅鞋: 鞋底、鞋口深粉線。

做法:
- 相機往下 12°。形狀全部用立體零件 (每一列一個超橢圓截面的 loft、膠囊、超橢球) 做成真的身體, 再照原圖輪廓修邊,
  然後把「0 度時原圖那一格落在不對的零件上」的格子往裡挖掉 (peel), 讓正面每個顏色都貼在對的零件上 (臉的顏色不會跑到頭髮上)。
- 每一格立體都有設計好的顏色 (paint3d → split_colors: 拆成很多單色零件), 看不到原圖的面就是這個顏色, 亮暗交給算圖。
- 補畫視角 60/120/180/240/300 只做一件事: 把「0 度看得到、但在第 0 格只是描邊」的格子 (帶著原圖邊緣色) 改回設計色,
  而且只在同一個畫面格子下會被改到的格子設計色都一樣時才改 (前面的東西不會把顏色印到後面的東西上)。
  不用 90/270: 兩個娃娃在 90、270 度會前後重疊, 被擋住的那個側面會被印上前面那個的顏色。
- 描邊色改成每個零件自己的線色 (頭髮深棕 / 深黃、皮膚線、深藍、黑、深粉), 背面的輪廓線才不會抓到原圖別處的外框色。
- 「裡面的格子」(六面都有鄰居) 從斜縫被看到時, 引擎給的亮暗基準是 0 度的受光 → 背面一點一點的亮斑; 0 度看不到的那些改成一般表面的基準。
- 腿的位置、半徑掃過參數, 選轉一圈輪廓鋸齒最少的 (引擎光線每 0.35 格取樣一次, 細圓柱的邊在斜角會一列一列跳)。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12)

# 原圖的顏色
HB, HBD, HBL = '#6b4a2e', '#4a3018', '#8a6440'          # 男娃頭髮: 本色、深線、亮
SK, SKO = '#f3d2b8', '#b87858'                           # 皮膚、皮膚線
BL, BLD, BLL = '#4a7ac8', '#2e4a7a', '#8ab0f5'          # 襯衫: 藍、深藍、亮藍
GR, WH = '#b9c1cc', '#ffffff'                            # 領子灰、白
PK = '#15161b'                                           # 褲子黑線
SH = '#7a5028'                                           # 男娃皮鞋
HG, HGD, HGL = '#f0d070', '#d8b050', '#fff0a0'          # 女娃金髮: 本色、深線、亮
DR, DRD, DRL = '#f4a6c0', '#d87890', '#f2c4cc'          # 洋裝: 粉、深粉、亮粉
RD = '#d8505a'                                           # 碎花的紅點 / 嘴
EYE, CHK, BLU = '#2b2f3a', '#ffa3a3', '#1d4f9c'

BX, GX = 25.5, 62.0                                      # 男娃、女娃頭的中線 (原圖的欄)
GLEG = dict(dx=-0.5, dx2=-0.5, r=2.8, zf=-0.9)                          # 女娃的腿 (圓柱): 位置、半徑 —— 挑過讓轉起來輪廓最少鋸齒
BLEG = dict(dx=-0.25, dx2=-0.25, rx=3.6, rz=3.45, zf=-0.7)                  # 男娃的褲管
GAPS = [(57, 29), (58, 29), (57, 30), (58, 30), (56, 31), (57, 31), (58, 31),
        (65, 29), (66, 29), (67, 29), (65, 30), (66, 30), (67, 30), (65, 31), (66, 31), (67, 31)]   # 女娃脖子兩邊透空的縫


def rc(b):
    """每格立體在正面中線平面對到原圖的哪一列 (水平切片用)"""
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
    """每格立體在 0 度時落在原圖哪一格的顏色 ('' = 透明) —— 用來把頭髮和臉分開"""
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    cols = np.full((96, 96), '', dtype=object)
    for y, x in zip(*np.nonzero(b.mask)): cols[y, x] = '#%02x%02x%02x' % tuple(b.a[y, x, :3])
    out = np.full(b.X.shape, '', dtype=object)
    out[ok] = cols[yi[ok], xi[ok]]
    return out


DUMMY = np.zeros((96, 96), bool); DUMMY[0, 0] = True                # 零件的「原圖範圍」放一格原圖外面的點: 裡面的格子就不會去抓原圖正面的顏色


def part(b, name, vox, color):
    pid = b.add('vox', np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=('plain', color))
    b.parts[pid]['name'] = name; b.parts[pid]['mask'] = DUMMY
    return pid


def allowed(b, x, y):
    """原圖 (x, y) 那一格在 0 度時應該是哪些零件 (None = 不管)"""
    if not (0 <= x < 96 and 0 <= y < 96): return set()
    if not b.mask[y, x]: return {'hairG'} if (x, y) in GAPS else set()
    h = '#%02x%02x%02x' % tuple(b.a[y, x, :3])
    if x < 44:
        if y >= 82: return {'shoeB', 'pants'}
        if y in (52, 53) and (x <= 17 or x >= 33): return {'torso', 'armB', 'handB'}
        if h in (HB, HBD, HBL): return {'hairB'}
        if y <= 28: return {'headB'}
        if y <= 31 and h in (SK, SKO): return {'neckB', 'headB'}
        if h in (GR, WH): return {'collar', 'torso', 'neckB'}
        if y >= 52 and h in (SK, SKO): return {'handB'}
        if y >= 54: return {'pants'}
        if y == 53 and 18 <= x <= 31: return {'pants', 'torso'}
        return {'torso', 'armB', 'collar'}
    if y >= 82: return {'shoeG', 'legG'}
    if h in (HG, HGD, HGL) and not (x == 50 and y == 34): return {'hairG'}
    if y <= 28: return {'headG'}
    if y <= 31 and 59 <= x <= 64: return {'neckG', 'headG'}
    if y <= 31: return {'hairG', 'dress'}
    if 67 <= y <= 81: return {'legG'}
    if h in (SK, SKO, HGL): return {'armG'}
    return {'dress'}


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
            inside = 0 <= sx < 96 and 0 <= sy < 96 and b.mask[sy, sx]
            if inside and dug.get((sx, sy), 0) >= maxdepth: continue           # 原圖裡面的格子: 挖太深就算了 (免得挖出洞)
            dug[(sx, sy)] = dug.get((sx, sy), 0) + 1
            rm.append(key)
        if not rm: break
        for k in rm: b.occ[k] = 0
    return dug


OUTL = {'hairB': HBD, 'headB': SKO, 'neckB': SKO, 'handB': SKO, 'collar': GR, 'torso': BLD, 'armB': BLD, 'pants': PK, 'shoeB': HBD,
        'hairG': HGD, 'headG': SKO, 'neckG': SKO, 'armG': SKO, 'legG': SKO, 'dress': DRD, 'shoeG': DRD, ('shoeB', PK): PK}


def use_part_outlines(b):
    """算圖的描邊色改成「每個零件自己的線色」(原本是照原圖最近那條外框, 轉到背面時常常抓錯)"""
    import types
    orig = type(b).paint
    def paint(self, *a, **kw):
        m = orig(self, *a, **kw)
        if m is None: return m
        O = m.O.copy()
        for pid, p in enumerate(self.parts):
            c = OUTL.get((p.get('name'), p['hidden'][1] if isinstance(p['hidden'], tuple) else None)) or OUTL.get(p.get('name'))
            if c: O[self.occ == pid + 1] = m.pal.auto(c)
        m.O = O
        # 「裡面的格子」(六面都有鄰居) 其實會從斜縫被看到; 引擎給它們的亮暗基準是 0 度那一刻的受光,
        # 轉到背面時會比旁邊亮兩三階 (一點一點的亮斑)。0 度看不到的那些改成跟一般表面一樣的基準。
        filled = self.occ > 0; inner = filled.copy()
        for ax in range(3):
            for sh in (1, -1): inner &= np.roll(filled, sh, ax)
        off = (int(S / 2 - math.floor(m.axis[0])), int(S / 2 + m.vshift - self.y0))
        for u, v, key in self.hit_pass(self.occ, 0, m.axis, m.vshift):
            if self.col.get((u - off[0], v - off[1])): inner[key] = False
        L0 = m.L0.copy(); L0[inner] = front_light(self.phi); m.L0 = L0
        return m
    b.paint = types.MethodType(paint, b)


def build(b):
    use_part_outlines(b)
    Zc = b.Zc
    P = lambda row: b.P(0, row, 0)[1]                       # 原圖第 row 列 (中線平面) 的立體高度
    sc = spr_hex(b)
    r = rc(b); zf = b.Z - Zc
    # ---------------- 男娃 ----------------
    head = loft(b, [(9.4, BX, 3.0, -0.2, 2.0), (10.3, BX, 5.6, -0.3, 3.8), (11.3, BX, 7.3, -0.5, 6.8), (12.5, BX, 8.4, -0.7, 8.2),
                    (14, BX, 8.9, -0.8, 8.7), (15.5, BX, 8.9, -0.8, 9.2), (21.5, BX, 8.9, -0.8, 9.2), (22.2, BX, 7.9, -0.6, 8.9), (24.5, BX, 7.8, -0.4, 8.6),
                    (25.6, BX, 7.0, -0.1, 8.1), (26.6, BX, 6.8, 0.3, 7.5), (27.6, BX, 5.9, 1.0, 6.4), (28.6, BX, 4.8, 1.6, 5.0),
                    (29.6, BX, 2.9, 2.0, 3.4)], n=2.5)
    ang = np.degrees(np.arctan2(b.X - BX, zf + 0.8))        # 0 = 正前, ±90 = 兩側, 180 = 後腦
    front_hair = np.isin(sc, [HB, HBD, HBL])
    hl = np.interp(np.abs(ang), [0, 60, 84, 90, 110, 128, 145, 180], [18.5, 21.5, 21.5, 20.9, 20.9, 26.3, 27.3, 27.6])   # 髮際線: 鬢角、繞過耳朵、頸背
    is_hair = np.where(zf > 2.5, front_hair, r < hl) & head
    b.pid = {}
    b.pid['hairB'] = part(b, 'hairB', is_hair, HB)
    b.pid['headB'] = part(b, 'headB', head, SK)
    neck = capsule(b, (BX, P(27), Zc - 1.2), (BX, P(33), Zc - 1.2), 2.75)
    nd = np.hypot(b.X - BX, zf + 1.2)
    collar = (nd >= 2.2) & (nd <= 4.4) & (r >= 30.0) & (r <= 32.6) & (np.abs(ang) > 42)
    b.pid['collar'] = part(b, 'collar', collar, GR)
    b.pid['neckB'] = part(b, 'neckB', neck, SK)
    b.pid['handL'] = part(b, 'handB', sell(b, (14.5, P(54.3), Zc - 0.3), (2.75, 2.75, 2.4), 2.6), SK)
    b.pid['handR'] = part(b, 'handB', sell(b, (35.5, P(54.3), Zc - 0.3), (2.75, 2.75, 2.4), 2.6), SK)
    b.pid['armL'] = part(b, 'armB', capsule(b, (14.3, P(35.0), Zc - 0.8), (14.3, P(51.8), Zc - 0.6), 2.5), BL)
    b.pid['armR'] = part(b, 'armB', capsule(b, (35.7, P(35.0), Zc - 0.8), (35.7, P(51.8), Zc - 0.6), 2.5), BL)
    torso = loft(b, [(31.4, 25.4, 8.0, -0.9, 4.0), (32.3, 25.4, 10.0, -0.9, 5.0), (33.5, 25.3, 9.9, -0.9, 5.4), (52.9, 25.1, 9.1, -0.9, 5.2),
                     (53.8, 25.0, 8.6, -0.9, 5.0)], n=2.25)
    b.pid['torso'] = part(b, 'torso', torso, BL)
    hips = loft(b, [(52.0, 25.0, 7.3, -0.9, 4.6), (59, 25.0, 7.2, -0.9, 4.4)], n=2.4)
    bl = BLEG
    legs = loft(b, [(57, 21.6 + bl['dx'], bl['rx'], bl['zf'], bl['rz']), (83.0, 21.6 + bl['dx'], bl['rx'], bl['zf'], bl['rz'])]) | \
        loft(b, [(57, 28.4 + bl['dx2'], bl['rx'], bl['zf'], bl['rz']), (83.0, 28.4 + bl['dx2'], bl['rx'], bl['zf'], bl['rz'])])
    b.pid['pants'] = part(b, 'pants', hips | legs, BLD)

    def shoe(cx, z0, z1, zt):
        box = (np.abs(b.X - cx) <= 3.6) & (b.Yv >= P(81.7)) & (b.Yv <= P(85.95)) & (b.Z >= Zc + z0) & (b.Z <= Zc + z1)
        return box & ((b.Z <= Zc + zt) | (((b.X - cx) / 3.6) ** 2 + ((b.Z - (Zc + zt)) / (z1 - zt)) ** 2 <= 1))
    b.pid['shoeB'] = part(b, 'shoeB', shoe(20.5, -4.3, 6.2, 2.2) | shoe(29.5, -4.3, 6.2, 2.2), SH)
    # ---------------- 女娃 ----------------
    skull = loft(b, [(8.6, GX, 3.0, -0.8, 3.0), (10, GX, 6.0, -0.8, 6.2), (12, GX, 7.6, -0.7, 7.9), (15, GX, 8.3, -0.6, 8.6),
                     (24, GX, 8.3, -0.4, 8.5), (26, GX, 7.4, 0.1, 7.7), (28, GX, 5.8, 0.9, 6.1), (29.5, GX, 3.6, 1.2, 4.0)], n=2.2)
    ag = np.degrees(np.arctan2(b.X - GX, zf + 2.0))          # 女娃: 0 = 正前, 180 = 正後
    cap = sell(b, (GX, P(18.4), Zc - 2.0), (12.6, 12.2, 11.6), 2.0)
    # 垂下來的長髮: 繞到背後, 底下一圈捲捲的波浪
    curl = 1.4 * np.cos(np.radians(ag) * 7)
    hem = np.interp(np.abs(ag), [0, 60, 95, 140, 180], [31.5, 33.0, 41.5, 42.6, 43.0]) + curl
    lower = loft(b, [(18, GX, 12.4, -2.2, 10.4), (24, GX, 12.9, -2.4, 10.4), (30, GX, 13.3, -3.0, 9.8), (32, GX + 0.2, 13.6, -4.6, 8.2),
                     (34, GX + 0.6, 14.1, -6.8, 5.8), (38, GX + 0.8, 14.6, -7.6, 4.6), (44.5, GX + 0.6, 14.0, -8.0, 3.8)], n=2.0)
    lower &= r <= hem
    bangs = loft(b, [(10.5, GX, 7.0, -1.2, 8.6), (12.0, GX, 9.6, -1.2, 10.8), (18.0, GX, 10.6, -1.2, 10.8)], n=2.4)
    hairvol = (cap | lower | bangs) & ~skull
    hair_px = np.isin(sc, [HG, HGD, HGL])
    hair_g = hairvol & ~((zf > -2.5) & ~hair_px)                # 前半邊: 原圖是頭髮的地方才有頭髮 (臉、脖子、洋裝前面不能被頭髮蓋住)
    gap_px = np.zeros(b.X.shape, bool)
    for gx_, gy_ in GAPS: gap_px |= (sc == '') & (np.floor(b.to_spr(b.X, b.Yv, b.Z)[0]) == gx_) & (np.floor(b.ys_of(b.Yv, b.Z)) == gy_)
    hair_g &= ~(gap_px & (zf > -4.8))                           # 脖子兩邊的縫: 後面的頭髮離脖子遠一點
    hair_g &= ~((r > 18.5) & (zf > 4.2))                        # 臉旁邊垂下來的髮束不要比臉還前面 (側面才看得到臉的輪廓)
    ys = b.ys_of(b.Yv, b.Z)                                    # 每格在 0 度時落在原圖哪一列
    b.pid['strap'] = part(b, 'dress', capsule(b, (55.5, P(33.3), Zc + 4.0), (55.5, P(28.8), Zc + 3.4), 0.75) |
                          capsule(b, (69.5, P(33.3), Zc + 4.0), (69.5, P(28.8), Zc + 3.4), 0.75), DR)
    b.pid['hairG'] = part(b, 'hairG', hair_g, HG)
    b.pid['headG'] = part(b, 'headG', skull, SK)
    b.pid['neckG'] = part(b, 'neckG', capsule(b, (GX, P(27.5), Zc - 0.8), (GX, P(33), Zc - 0.8), 3.1), SK)
    dress = loft(b, [(31.7, 62.5, 9.6, -0.9, 5.0), (35.5, 62.5, 9.7, -0.9, 5.5), (36.5, 62.5, 10.5, -0.9, 5.9), (42.5, 62.5, 10.6, -1.0, 6.6),
                     (43.5, 62.5, 11.5, -1.0, 7.0), (48.5, 62.6, 11.7, -1.1, 7.6), (50, 62.6, 12.5, -1.1, 8.0), (55.5, 62.6, 12.6, -1.2, 8.8),
                     (56.5, 62.5, 13.5, -1.2, 9.1), (62.5, 62.5, 13.7, -1.3, 9.8), (63.5, 62.5, 14.5, -1.3, 10.0), (67.0, 62.5, 14.6, -1.3, 10.2)], n=2.2)
    dress &= (ys < 67.0) & (ys >= 31.9)                         # 裙襬: 0 度時剛好停在第 66 列 (前面稍微提高一點, 不蓋到腿)
    b.pid['dress'] = part(b, 'dress', dress, DR)
    b.pid['armGL'] = part(b, 'armG', capsule(b, (50.0, P(34.9), Zc - 2.4), (49.9, P(52.9), Zc - 2.0), 2.3), SK)
    b.pid['armGR'] = part(b, 'armG', capsule(b, (74.0, P(34.9), Zc - 2.4), (74.0, P(52.9), Zc - 2.0), 2.3), SK)
    gl = GLEG
    legs_g = loft(b, [(60, 57.5 + gl['dx'], gl['r'], gl['zf'], gl['r']), (82.6, 57.5 + gl['dx'], gl['r'], gl['zf'], gl['r'])]) | \
        loft(b, [(60, 66.5 + gl['dx2'], gl['r'], gl['zf'], gl['r']), (82.6, 66.5 + gl['dx2'], gl['r'], gl['zf'], gl['r'])])
    b.pid['legG'] = part(b, 'legG', legs_g, SK)
    b.pid['shoeG'] = part(b, 'shoeG', shoe(57.5, -3.8, 5.6, 1.8) | shoe(66.5, -3.8, 5.6, 1.8), DR)
    # 修邊: 先照原圖輪廓切 (女娃脖子旁的縫讓後面的頭髮露出來), 再把 0 度時打錯零件的格子挖掉
    keep = np.zeros((96, 96), bool)
    for x, y in GAPS: keep[y, x] = True
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    ins = np.zeros(b.X.shape, bool); ins[ok] = b.mask[yi[ok], xi[ok]]
    gap = np.zeros(b.X.shape, bool); gap[ok] = keep[yi[ok], xi[ok]]
    hp = b.pid['hairG'] + 1
    b.occ[(b.occ > 0) & ~ins & ~(gap & (b.occ == hp))] = 0
    b.dug = peel(b)
    # 從縫裡看到的那幾格頭髮: 暗一點 (在脖子後面的陰影裡)
    axis, vshift = b.framing(b.occ)
    off = (int(S / 2 - math.floor(axis[0])), int(S / 2 + vshift - b.y0))
    shade = np.zeros(b.occ.shape, bool)
    for u, v, key in b.hit_pass(b.occ, 0, axis, vshift):
        if (u - off[0], v - off[1]) in GAPS and b.occ[key] == hp: shade[key] = True
    b.pid['hairGap'] = part(b, 'hairG', np.zeros(b.occ.shape, bool), HGD)
    b.occ[shade] = b.pid['hairGap'] + 1
    split_colors(b, paint3d(b))


# ---------------- 每一格的設計色 (背面、側面的樣子都在這裡) ----------------
CL = ['', HB, HBD, HBL, SK, SKO, BL, BLD, BLL, GR, WH, PK, SH, HG, HGD, HGL, DR, DRD, DRL, RD]
CI = {c: i for i, c in enumerate(CL)}


def ids(b, *names):
    return [i + 1 for i, p in enumerate(b.parts) if p.get('name') in names]


def nbr(occ, dx, dy, dz):
    """每一格旁邊 (dx, dy, dz) 那一格的零件編號"""
    out = np.zeros_like(occ)
    X0, X1 = max(0, -dx), occ.shape[0] - max(0, dx); Y0, Y1 = max(0, -dy), occ.shape[1] - max(0, dy); Z0, Z1 = max(0, -dz), occ.shape[2] - max(0, dz)
    out[X0:X1, Y0:Y1, Z0:Z1] = occ[X0 + dx:X1 + dx, Y0 + dy:Y1 + dy, Z0 + dz:Z1 + dz]
    return out


def touching(b, m, *names):
    """m 裡面, 六個方向有一格是 names 零件的格子"""
    t = np.zeros(m.shape, bool); idl = ids(b, *names)
    for d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
        t |= np.isin(nbr(b.occ, *d), idl)
    return m & t


def paint3d(b):
    occ = b.occ; r = rc(b); zf = b.Z - b.Zc; X = b.X
    col = np.zeros(occ.shape, np.int16)
    M = lambda *n: np.isin(occ, ids(b, *n))
    def put(m, c): col[m] = CI[c]
    below = nbr(occ, 0, 1, 0); above = nbr(occ, 0, -1, 0)
    # ---- 男娃 ----
    hairB, headB = M('hairB'), M('headB')
    put(hairB, HB)
    put(hairB & np.isin(below, ids(b, 'headB', 'neckB', 'collar')), HBD)        # 髮際線、頸背的髮尾: 一條深色線
    angb = np.degrees(np.arctan2(X - BX, zf + 0.8))
    put(hairB & (r > 10.8) & (r < 12.0) & (np.abs(angb) > 95) & (np.sin(np.radians(angb) * 6) > 0.2), HBL)   # 頭頂的亮光 (原圖頭頂那排 t)
    for a0 in (150, 180, 210):                                                  # 後腦下緣幾撮髮尾的分線
        da = (angb - a0 + 180) % 360 - 180
        put(hairB & (np.abs(np.radians(da) * np.hypot(X - BX, zf + 0.8)) < 0.5) & (r > 23.8), HBD)
    put(headB, SK)
    for sg in (-1, 1):                                                          # 耳朵: 頭的兩側、稍微偏後, C 字形的皮膚線 (開口朝臉)
        e = ((r - 23.4) / 2.5) ** 2 + ((zf + 2.2) / 1.7) ** 2
        ear = headB & (sg * (X - BX) > 5.5) & (e <= 1)
        put(ear & (e > 0.45) & (zf < -1.6), SKO)
        put(headB & (sg * (X - BX) > 5.5) & (np.abs(r - 23.6) < 0.9) & (np.abs(zf + 2.1) < 0.5), SKO)   # 耳朵中間一小撇
    put(M('neckB'), SK); put(M('collar'), GR)
    torso = M('torso'); put(torso, BL)
    put(torso & (np.abs(r - 36.6) < 0.5) & (zf < -2.6), BLD)                    # 背後的肩線 (育克)
    put(torso & (np.abs(X - 25.25) < 0.5) & (r > 37) & (r < 41.5) & (zf < -2.6), BLD)   # 育克下面中間一道褶
    put(torso & (r > 52.6), BLD)                                                # 下襬
    put(touching(b, torso, 'armB'), BLD)                                        # 袖子和身體的交界 (原圖手臂內側那條深藍線)
    arms = M('armB'); put(arms, BL)
    put(arms & (np.abs(r - 51.2) < 0.55), BLD)                                  # 袖口
    put(M('handB'), SK)
    pants = M('pants'); put(pants, BLD)
    put(pants & (np.abs(X - 25.0) < 0.55) & (zf < -2.0), PK)                    # 後中線 / 兩腿之間
    put(pants & (r > 81.6), PK)                                                 # 褲腳
    shoeB = M('shoeB'); put(shoeB, SH)
    put(shoeB & (r > 85.0), HBD)                                                # 鞋底
    put(shoeB & (r < 82.2), PK)                                                 # 鞋口 (褲腳壓著的那一圈黑線, 原圖第 82 列)
    # ---- 女娃 ----
    hairG = M('hairG'); put(hairG, HG)
    th = np.degrees(np.arctan2(X - GX, zf + 2.0)); R = np.hypot(X - GX, zf + 2.0)
    for k in range(-7, 8):                                                      # 一絲一絲的髮流 (背後、兩側)
        t0 = 180 + 23.0 * k + 6.0 * np.sin((r - 8) / 3.4 + k * 1.7)
        dth = (th - t0 + 180) % 360 - 180
        put(hairG & (np.abs(np.radians(dth) * R) < 0.5) & (r > 12.5) & (np.abs(th) > 42), HGD)
    put(hairG & ~np.isin(below, ids(b, 'hairG', 'headG')) & (np.abs(th) > 30), HGD)   # 髮尾捲起來的下緣
    put(hairG & (r > 9.6) & (r < 11.4) & (np.sin(np.radians(th) * 5) > 0.55) & (np.abs(th) > 60), HGL)   # 頭頂的亮光
    put(M('headG'), SK); put(M('neckG'), SK)
    dress = M('dress'); put(dress, DR)
    thd = np.arctan2(X - 62.5, zf + 1.2)
    surf = dress & ~((nbr(occ, 1, 0, 0) > 0) & (nbr(occ, -1, 0, 0) > 0) & (nbr(occ, 0, 0, 1) > 0) & (nbr(occ, 0, 0, -1) > 0))
    rng = np.random.RandomState(7)
    for j, rj in enumerate(np.arange(36.6, 65.0, 4.6)):                         # 碎花: 錯開排列, 每朵 = 白 + 紅 兩格 (畫面上白在左)
        band = surf & (np.abs(r - rj - rng.uniform(-0.6, 0.6)) < 0.5)
        bx, by, bz = np.nonzero(band)
        if not len(bx): continue
        th_b = np.arctan2(bx + .5 - 62.5, bz + .5 - b.Zc + 1.2)
        for k in range(-4, 5):
            t0 = math.radians(180 + 40.0 * k + (20.0 if j % 2 else 0.0) + rng.uniform(-9, 9))
            t0 = (t0 + math.pi) % (2 * math.pi) - math.pi
            if abs(math.degrees(t0)) < 40: continue                              # 正面交給原圖
            d = (th_b - t0 + math.pi) % (2 * math.pi) - math.pi
            rad = np.hypot(bx + .5 - 62.5, bz + .5 - b.Zc + 1.2)
            arc = d * rad
            L = np.nonzero((arc < 0) & (arc > -1.6))[0]; Rr = np.nonzero((arc >= 0) & (arc < 1.6))[0]
            if len(L) and len(Rr):
                i = L[np.argmax(arc[L])]; q = Rr[np.argmin(arc[Rr])]
                col[bx[i], by[i], bz[i]] = CI[WH]; col[bx[q], by[q], bz[q]] = CI[RD]
    put(dress & ~np.isin(below, ids(b, 'dress')) & (r > 60), DRD)               # 裙襬
    put(dress & ~np.isin(above, ids(b, 'dress')) & (r < 34), DRD)               # 胸口上緣
    put(dress & (np.abs(X - 62.5) < 0.5) & (zf < -3.0) & (r > 41.5), DRD)        # 背後中線 (拉鍊)
    put(touching(b, dress, 'armG'), DRD)                                        # 手臂貼著裙子的地方
    put(dress & (r < 33.6) & ((np.abs(X - 55.5) < 0.8) | (np.abs(X - 69.5) < 0.8)) & (zf > -1.5), DRD)   # 肩帶
    put(M('armG'), SK); put(M('legG'), SK)
    shoeG = M('shoeG'); put(shoeG, DR)
    put(shoeG & ((r > 85.0) | (r < 82.2)), DRD)                                 # 鞋底、鞋口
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


# ---------------- 補畫視角: 只把「0 度看得到、但其實朝側面 / 背面」的格子改回設計色 ----------------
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
            if not oline[v, u]: unsafe.add(key)                                 # 這一格在第 0 格不是描邊: 改它的顏色會改到原圖
    hexes = [p['hidden'][1] if isinstance(p['hidden'], tuple) else '#000000' for p in b.parts]
    b._vi = dict(sx=sx_, sy=sy_, sz=sz_, score=score, best=best, keys=keys, fh=fh, unsafe=unsafe, hexes=hexes,
                 bestmap={(int(a), int(c), int(e)): int(d) for a, c, e, d in zip(sx_, sy_, sz_, best)})
    return b._vi


def outline0(m):
    """第 0 格哪些畫面格子是描邊 (描邊色跟格子本身的顏色無關, 所以這些格子的顏色可以放心改)"""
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
        if key in I['fh'] and s0 > 0.25: continue                                   # 引擎也不會改這一格 (除非它在這個角度看得到)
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
