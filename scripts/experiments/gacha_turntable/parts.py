"""把一張 2D 原圖拆成幾個零件組成立體: 旋轉體 (lathe)、斜放的棒子 (tube)、壓扁的片 (flat)、環 (ring)、盒子 (box)、
永遠朝著鏡頭的東西 (billboard: 火、煙、泡泡)。零件依序認領原圖的像素 (region 是 (x0, y0, x1, y1) 含頭尾, 可給一串)。
上色: 從「畫原圖的那台相機」(往下看 phi 度) 看得到的格子直接拿原圖那一格的顏色 —— 所以轉到正面時跟原圖一模一樣;
看不到的格子 (背面、底下) 用 hidden: 'mirror' 從正面鏡像 / 一個顏色 / 'body' 這個零件最多的顏色。"""
import math
import numpy as np
from engine import *

NX, NY = 96, 112


def fill_outline(a, mask, OUT):
    """最外圈描邊換成裡面的顏色 (描邊改由算圖時畫, 不然轉過去描邊色會跑到物件中間)"""
    col = {(x, y): hexat(a, x, y) for y, x in zip(*np.nonzero(mask))}
    b = boundary(mask)
    out = dict(col)
    for (x, y), h in col.items():
        if h != OUT or not b[y, x]: continue
        thick = any((x + dx, y + dy) in col and not b[y + dy, x + dx] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if 0 <= y + dy < 96 and 0 <= x + dx < 96)
        if not thick: continue                                                     # 細線 (腳踏車、花莖) 本身就是描邊, 不換
        best = None
        for r in range(1, 4):
            for dy in range(-r, r + 1):
                for dx in range(-r, r + 1):
                    c = col.get((x + dx, y + dy))
                    if c and c != OUT and not b[y + dy, x + dx]: best = c; break
                if best: break
            if best: break
        if best: out[(x, y)] = best
    return out


class Build:
    def __init__(self, oid, phi=12, nz=96, y0=48.0, oblique=None, keep=0.3, smooth=3):
        self.oid = oid
        self.smooth = smooth                                                        # 法向量抹平幾次: 鼓起來的布、皮 (階梯面) 斜角出現亮暗斑塊時調高 (4-6)
        self.keep = keep                                                            # 0 度看得到的格子, 朝前程度超過這個值就保留原圖色 (補畫蓋不掉); 調高 = 邊緣斜面交給補畫
        self.obl = oblique                                                          # 斜畫相機 (見 engine.obl_k): 原圖斜著畫的方盒子用
        self.im, self.mask, self.a = load_sprite(f'src/{oid}.png')
        self.phi = math.radians(phi); self.phid = phi; self.cp, self.sp = math.cos(self.phi), math.sin(self.phi)
        self.y0, self.nz, self.Zc = y0, nz, nz / 2
        self.OUT = outline_color(self.mask, self.a)
        self.col = fill_outline(self.a, self.mask, self.OUT)
        bnd = boundary(self.mask); by, bx = np.nonzero(bnd)
        self.loc_out = {}                                                           # 每格: 原圖離它最近那條外框的顏色 (銀圈用灰邊、葉子用深綠邊)
        if len(bx):
            for y, x in zip(*np.nonzero(self.mask)):
                k = int(np.argmin((bx - x) ** 2 + (by - y) ** 2))
                self.loc_out[(int(x), int(y))] = hexat(self.a, bx[k], by[k])
        self.claimed = np.zeros(self.mask.shape, bool)
        self.owner = -np.ones(self.mask.shape, int)
        self.occ = np.zeros((NX, NY, nz), np.int16)
        self.parts = []; self.billboards = []; self.extra = []
        X, Y, Z = np.meshgrid(np.arange(NX) + .5, np.arange(NY) + .5, np.arange(nz) + .5, indexing='ij')
        self.X, self.Yv, self.Z = X, Y, Z

    # ---------- 座標 ----------
    def Y(self, ys): return self.y0 + (ys - self.y0) / self.cp                  # 原圖第 ys 列 (z 在中線) → 立體的高度
    def ys_of(self, Y, z): return self.y0 + (Y - self.y0) * self.cp + (z - self.Zc) * self.sp
    def _osh(self, zoff):
        """斜畫相機在正面那一刻, 深度 zoff (離轉軸往前幾格) 那個平面被往右 / 往上挪了幾格"""
        if not self.obl: return 0.0, 0.0
        zr = self.obl.get('zref', 0.0)
        return self.obl.get('k', 0.0) * (zr - zoff), self.obl.get('kv', 0.0) * (zr - zoff)
    def to_spr(self, x, Y, z):
        """立體的一點 → 正面那一刻落在原圖的哪裡 (含斜畫相機)"""
        ox, oy = self._osh(z - self.Zc)
        return x + ox, self.ys_of(Y, z) - oy
    def _ysp(self, zoff):
        """每格 (在 zoff 那個平面) 對到原圖的哪一列、哪一欄的位移"""
        ox, oy = self._osh(zoff)
        return self.y0 + (self.Yv - self.y0) * self.cp + zoff * self.sp - oy, self.X + ox

    def take(self, region, colors=None):
        """認領 region 裡還沒被認領的像素 (colors: 只要這幾種顏色)"""
        rects = region if isinstance(region, list) else [region]
        m = np.zeros(self.mask.shape, bool)
        for x0, y0, x1, y1 in rects: m[y0:y1 + 1, x0:x1 + 1] = True
        m &= self.mask & ~self.claimed
        if colors:
            for y, x in zip(*np.nonzero(m)):
                if hexat(self.a, x, y) not in colors: m[y, x] = False
        self.claimed |= m
        return m
    def add(self, kind, m, vox, **kw):
        pid = len(self.parts)
        self.parts.append(dict(kind=kind, mask=m, **kw))
        self.occ[vox & (self.occ == 0)] = pid + 1
        self.owner[m] = pid
        return pid

    # ---------- 零件 ----------
    def lathe(self, region, ax=None, kz=1.0, zoff=0.0, sides=0, spin=0.0, top=None, bot=None, hidden='mirror', grow=0.3, prof=None,
              colors=None, cut=None, octant=None):
        """直立的旋轉體: 每一列的半徑讀原圖的寬; top/bot 是側面輪廓的頭尾列 (杯口、杯底那圈橢圓的中心);
        cut=(度, 度) 切掉一塊扇形 (0 度朝前、往右為正); octant=(cy,) 挖掉右上前那八分之一 (cy 是球心那一列)"""
        m = self.take(region, colors); ys_, xs_ = np.nonzero(m)
        if ax is None: ax = (xs_.min() + xs_.max() + 1) / 2
        rows = {}
        for x, y in zip(xs_, ys_): rows[y] = max(rows.get(y, 0), abs(x + .5 - ax) + .5)
        lo = top if top is not None else ys_.min(); hi = bot if bot is not None else ys_.max()
        keys = sorted(k for k in rows if lo <= k <= hi)
        def r_at(y):
            if prof: return prof(y)
            if y in rows: return rows[y]
            lower = [k for k in keys if k < y]; upper = [k for k in keys if k > y]
            if lower and upper: return (rows[lower[-1]] + rows[upper[0]]) / 2
            return rows[keys[0]] if keys else 0
        ysp, xsp = self._ysp(zoff)                                                  # 這一格在原圖的哪一列 (零件中線)
        yi = np.floor(ysp).astype(int)
        R = np.zeros_like(ysp)
        for y in range(lo, hi + 1): R[yi == y] = r_at(y)
        zc = self.Zc + zoff
        dx, dz = xsp - ax, (self.Z - zc) / kz
        if sides:
            ang = np.arctan2(dx, dz) - spin; seg = 2 * math.pi / sides
            a2 = (ang + seg / 2) % seg - seg / 2
            dist = np.hypot(dx, dz) * np.cos(a2) / math.cos(seg / 2)
        else:
            dist = np.hypot(dx, dz)
        vox = (R > 0) & (dist <= R + grow) & (yi >= lo) & (yi <= hi)
        if cut:
            ang = np.degrees(np.arctan2(dx, dz))
            vox &= ~((ang >= cut[0]) & (ang <= cut[1]))
        if octant:
            vox &= ~((dx > 0) & (ysp < octant[0]) & (dz > 0))
        return self.add('lathe', m, vox, ax=ax, zc=zc, hidden=hidden)

    def tube(self, region, p0=None, p1=None, kz=1.0, zoff=0.0, hidden='mirror', rmin=0.6, colors=None):
        """斜放的棒子: 軸從 p0 到 p1 (原圖座標; 不給就用像素分布自動找主軸), 每一段的半徑讀原圖垂直於軸的寬度"""
        m = self.take(region, colors); ys_, xs_ = np.nonzero(m)
        if p0 is None or p1 is None:
            P = np.stack([xs_ + .5, ys_ + .5], 1); c = P.mean(0)
            w, vec = np.linalg.eigh(np.cov((P - c).T)); u0 = vec[:, -1]
            t = (P - c) @ u0
            p0, p1 = c + t.min() * u0, c + t.max() * u0
        p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; L = math.hypot(*d); u = d / L; nrm = np.array([-u[1], u[0]])
        NB = max(2, int(L)); rb = np.zeros(NB + 1)
        for x, y in zip(xs_, ys_):
            q = np.array([x + .5, y + .5]) - p0; t = q @ u / L
            if -0.02 <= t <= 1.02:
                k = int(np.clip(round(t * NB), 0, NB)); rb[k] = max(rb[k], abs(q @ nrm) + .5)
        for k in range(NB + 1):                                                  # 補空的段
            if rb[k] == 0:
                nb = [rb[j] for j in (k - 1, k + 1) if 0 <= j <= NB and rb[j] > 0]
                rb[k] = max(nb) if nb else rmin
        ysp, xsp = self._ysp(zoff)
        qx, qy = xsp - p0[0], ysp - p0[1]
        t = (qx * u[0] + qy * u[1]) / L
        perp = qx * nrm[0] + qy * nrm[1]
        k = np.clip(np.round(t * NB), 0, NB).astype(int)
        zc = self.Zc + zoff
        vox = (t >= -0.01) & (t <= 1.01) & (perp ** 2 + ((self.Z - zc) / kz) ** 2 <= (rb[k] + .2) ** 2)
        return self.add('tube', m, vox, zc=zc, hidden=hidden)

    def flat(self, region, thick=2, zoff=0.0, hidden='mirror', colors=None, slab=None, keep_big=0, also=None):
        """原圖那幾格往後長出厚度 (把手、葉子、吊牌、細線)。slab=(最薄, 最厚, 倍數): 依那一塊多寬決定厚度 (鏈子、細枝自動變細)"""
        m = self.take(region, colors)
        if keep_big:
            lab, sizes = components(m)
            keep = np.isin(lab, [k for k, n in enumerate(sizes) if k and n >= keep_big])
            self.claimed[m & ~keep] = True; m = m & keep
        ysp, xsp = self._ysp(zoff)
        xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        inside = np.zeros(self.X.shape, bool); inside[ok] = m[yi[ok], xi[ok]]
        if slab:
            tmin, tmax, k = slab
            d = dist_inside(m)
            from flat import local_max
            T = np.clip(np.round(local_max(d, 3) * 2 * k), tmin, tmax)
            Tv = np.zeros(self.X.shape); Tv[ok] = T[yi[ok], xi[ok]]
        else:
            Tv = thick
        zc = self.Zc + zoff
        vox = inside & (np.abs(self.Z - zc) <= np.asarray(Tv) / 2)
        if also is not None:                                                        # 同一塊在另一個深度再放一份 (火車兩側的輪子)
            ysp2, xsp2 = self._ysp(also)
            yi2, xi2 = np.floor(ysp2).astype(int), np.floor(xsp2).astype(int); ok2 = (xi2 >= 0) & (xi2 < 96) & (yi2 >= 0) & (yi2 < 96)
            in2 = np.zeros(self.X.shape, bool); in2[ok2] = m[yi2[ok2], xi2[ok2]]
            vox |= in2 & (np.abs(self.Z - (self.Zc + also)) <= np.asarray(Tv) / 2)
        return self.add('flat', m, vox, zc=zc, hidden=hidden)

    def ring(self, region, cx, cy, rx, ry, minor=1.6, zoff=0.0, kz=1.0, hidden='mirror', colors=None):
        """環 (像杯子把手、戒指、地球儀的子午環): 在原圖平面上的一圈橢圓, 截面是圓; 只留原圖有畫到的那段"""
        m = self.take(region, colors)
        mm = m.copy()
        for _ in range(2): mm[1:, :] |= mm[:-1, :]; mm[:-1, :] |= mm[1:, :]; mm[:, 1:] |= mm[:, :-1]; mm[:, :-1] |= mm[:, 1:]
        ysp, xsp = self._ysp(zoff)
        ex, ey = (xsp - cx) / rx, (ysp - cy) / ry
        rr = np.sqrt(ex * ex + ey * ey); d = np.abs(rr - 1) * min(rx, ry)
        zc = self.Zc + zoff
        xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        drawn = np.zeros(self.X.shape, bool); drawn[ok] = mm[yi[ok], xi[ok]]
        vox = drawn & (d ** 2 + ((self.Z - zc) / kz) ** 2 <= minor ** 2)
        return self.add('ring', m, vox, zc=zc, hidden=hidden)

    def dome(self, region, cx, base_row, R, H, zoff=0.0, colors=None, hidden='mirror'):
        """一堆低低的圓頂 (盤子上的麵、蛋糕上的奶油): 底面圓心在原圖 base_row 那一列, 半徑 R、高 H"""
        m = self.take(region, colors)
        zc = self.Zc + zoff
        ox, oy = self._osh(zoff); cx = cx - ox
        Yb = self.y0 + (base_row - self.y0 - zoff * self.sp + oy) / self.cp
        if H <= 2.5:                                                                # 很扁的 (餐巾、水窪): 直接是一片圓盤, 不要被圓頂公式削小
            vox = ((self.X - cx) ** 2 + (self.Z - zc) ** 2 <= R * R) & (self.Yv <= Yb) & (self.Yv >= Yb - H)
        else:
            vox = (((self.X - cx) ** 2 + (self.Z - zc) ** 2) / (R * R) + ((Yb - self.Yv) / H) ** 2 <= 1) & (self.Yv <= Yb)
        return self.add('dome', m, vox, zc=zc, hidden=hidden)

    def inflate(self, region=(0, 0, 95, 95), k=0.8, cap=30, zoff=0.0, hidden='mirror', colors=None, keep_big=0, rloc=6, backs=None, hmin=0.6):
        """把輪廓鼓起來: 每格的厚度看離邊緣多遠 (圓滾滾的截面), 細的手腳、花莖自動變成圓柱; k 越小越扁。
        backs = [(x0, y0, x1, y1, 顏色), ...]: 這些範圍的背面用那個顏色 (娃娃的後腦勺是頭髮, 不是臉)"""
        m = self.take(region, colors)
        if keep_big:
            lab, sizes = components(m)
            keep = np.isin(lab, [kk for kk, n in enumerate(sizes) if kk and n >= keep_big])
            self.claimed[m & ~keep] = False; m = m & keep
        d = dist_inside(m)
        from flat import local_max
        R = np.zeros_like(d)                                                        # 每格: 包住它的最大內切圓半徑 (大球的邊緣也知道自己屬於大球)
        for r in range(1, int(np.ceil(d.max())) + 1):
            Mr = np.where((d > r - 1) & (d <= r), d, 0)
            if Mr.any(): R = np.maximum(R, local_max(Mr, r))
        R = np.where(m, np.maximum(R, d), 0)
        h = np.clip(k * np.sqrt(np.maximum(0, d * (2 * R - d))), 0, cap)
        h = np.where(m, np.maximum(h, hmin), 0)
        ysp, xsp = self._ysp(zoff)
        xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        H = np.zeros(self.X.shape); H[ok] = h[yi[ok], xi[ok]]
        zc = self.Zc + zoff
        vox = (H > 0) & (np.abs(self.Z - zc) <= H)
        return self.add('inflate', m, vox, zc=zc, hidden=hidden, backs=backs or [])

    def small_bits(self, maxn, anchor, zoff=0.0, occlude=None):
        """還沒被認領、而且很小的碎塊 (光點、花瓣、雨絲、氣泡、動作線) → 一起變成朝著鏡頭的圖"""
        rest = self.mask & ~self.claimed
        lab, sizes = components(rest)
        small = np.isin(lab, [kk for kk, n in enumerate(sizes) if kk and n <= maxn])
        if not small.any(): return
        img = Image.new('RGBA', (96, 96))
        for y, x in zip(*np.nonzero(small)): img.putpixel((int(x), int(y)), tuple(int(v) for v in self.a[y, x]))
        self.claimed |= small
        ax, ay = anchor
        self.billboards.append(dict(img=img, anchor=self.P(ax, ay, zoff), pivot=(ax, ay), occlude=occlude))

    def cabinet(self, front, D, s=0, zoff=0.0, hidden='body', glass=False, region=None, colors=None):
        """斜著畫的盒子: front = 原圖正面那塊長方形 (x0, y0, x1, y1), 原圖把後面畫成往右上偏 s 格;
        D = 真正的深度。正面照原圖, 頂面照原圖往上那條 (相機角度要讓 D·sin φ 接近 s), 右側面把原圖斜的那條拉正貼上, 其他面用本體色"""
        x0, y0, x1, y1 = front
        m = self.take(region or (x0 - 1, y0 - s - 1, x1 + s + 1, y1 + 1), colors)
        zc = self.Zc + zoff; zf = zoff + D / 2
        Yt = self.y0 + (y0 - self.y0 - zf * self.sp) / self.cp
        Yb = self.y0 + (y1 + 1 - self.y0 - zf * self.sp) / self.cp
        vox = (self.X >= x0) & (self.X < x1 + 1) & (self.Yv >= Yt) & (self.Yv < Yb) & (np.abs(self.Z - zc) <= D / 2)
        return self.add('cabinet', m, vox, zc=zc, hidden=hidden, glass=glass, cab=dict(x0=x0, y0=y0, x1=x1, y1=y1, s=s, D=D, zfront=zc + D / 2, zf=zf))

    def box(self, region, x0, x1, y_top, y_bot, depth, zoff=0.0, hidden='body', bevel=1):
        """盒子 (原圖正面那塊長方形往後長 depth 格)"""
        m = self.take(region)
        zc = self.Zc + zoff
        Yt, Yb = self.Y(y_top), self.Y(y_bot + 1)
        vox = (self.X >= x0) & (self.X < x1 + 1) & (self.Yv >= Yt) & (self.Yv < Yb) & (np.abs(self.Z - zc) <= depth / 2)
        return self.add('box', m, vox, zc=zc, hidden=hidden)

    def sphere3d(self, c, r, color, hidden='plain'):
        """放在立體空間某處的小球 (原圖沒有對應的像素, 例如蛋糕上一圈草莓) —— 顏色直接給"""
        x, Y, z = c
        vox = (self.X - x) ** 2 + (self.Yv - Y) ** 2 + (self.Z - z) ** 2 <= r * r
        return self.add('extra', np.zeros(self.mask.shape, bool), vox, zc=z, hidden=('plain', color))

    def billboard(self, region, anchor, zoff=0.0, colors=None, occlude=None):
        """這些像素不做成立體, 變成永遠朝著鏡頭的一張小圖; anchor = 原圖上它附著的那一點 (會跟著物件轉; zoff 是它在前後的位置)。
        occlude = 數字: 實心部分擋在它前面 (比錨點更靠近鏡頭超過這麼多格) 時那幾格不畫, 例如紅綠燈的光點轉到背面要被燈箱擋住; None = 永遠畫在最上面"""
        m = self.take(region, colors)
        img = Image.new('RGBA', (96, 96))
        for y, x in zip(*np.nonzero(m)): img.putpixel((int(x), int(y)), tuple(int(v) for v in self.a[y, x]))
        ax, ay = anchor
        self.billboards.append(dict(img=img, anchor=self.P(ax, ay, zoff), pivot=(ax, ay), occlude=occlude))   # 轉到正面時剛好落回原圖那一點

    def skip(self, region): self.take(region)

    # ---------- 立體空間裡直接擺的零件 (原圖沒有對應的那一面也能做) ----------
    def P(self, x, y, zoff=0.0):
        """原圖上的一點 (x 欄, y 列) 放在前後 zoff 的深度 → 立體座標 (X, Y, Z)。轉到正面時它剛好落在原圖 (x, y) 那一格"""
        ox, oy = self._osh(zoff)
        return (x - ox, self.y0 + (y - self.y0 - zoff * self.sp + oy) / self.cp, self.Zc + zoff)
    def _local(self, c, yaw):
        """以 c 為中心、繞直立軸轉 yaw 度之後的局部座標"""
        a = math.radians(yaw); ca, sa = math.cos(a), math.sin(a)
        dx, dy, dz = self.X - c[0], self.Yv - c[1], self.Z - c[2]
        return dx * ca - dz * sa, dy, dx * sa + dz * ca
    def box3d(self, c, size, yaw=0.0, round_r=0.0, color=None, region=None, colors=None, hidden=None):
        """方塊: 中心 c (用 b.P 算)、大小 (寬, 高, 深)、繞直立軸轉 yaw 度; round_r = 圓角半徑。
        正面看得到的地方照原圖上色; 其他面用 color (或 hidden 設定)"""
        m = self.take(region, colors) if region else np.zeros(self.mask.shape, bool)
        lx, ly, lz = self._local(c, yaw); hw, hh, hd = size[0] / 2, size[1] / 2, size[2] / 2
        if round_r > 0:
            qx, qy, qz = np.maximum(np.abs(lx) - hw + round_r, 0), np.maximum(np.abs(ly) - hh + round_r, 0), np.maximum(np.abs(lz) - hd + round_r, 0)
            vox = (np.abs(lx) <= hw) & (np.abs(ly) <= hh) & (np.abs(lz) <= hd) & (qx * qx + qy * qy + qz * qz <= round_r * round_r)
        else:
            vox = (np.abs(lx) <= hw) & (np.abs(ly) <= hh) & (np.abs(lz) <= hd)
        return self.add('box3d', m, vox, zc=c[2], hidden=hidden or (('plain', color) if color else 'body'))
    def cyl3d(self, p0, p1, r, color=None, region=None, colors=None, hidden=None, r1=None):
        """圓柱 (或錐, r1 = 另一端半徑): 從 p0 到 p1 (立體座標)。車輪、桌腳、柱子、把手"""
        m = self.take(region, colors) if region else np.zeros(self.mask.shape, bool)
        p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; L2 = d @ d
        q0, q1, q2 = self.X - p0[0], self.Yv - p0[1], self.Z - p0[2]
        t = (q0 * d[0] + q1 * d[1] + q2 * d[2]) / L2
        rr = r if r1 is None else r + (r1 - r) * np.clip(t, 0, 1)
        e0, e1, e2 = q0 - t * d[0], q1 - t * d[1], q2 - t * d[2]
        vox = (t >= 0) & (t <= 1) & (e0 * e0 + e1 * e1 + e2 * e2 <= rr * rr)
        return self.add('cyl3d', m, vox, zc=float(p0[2] + p1[2]) / 2, hidden=hidden or (('plain', color) if color else 'body'))
    def ellipsoid3d(self, c, radii, yaw=0.0, color=None, region=None, colors=None, hidden=None, cut_below=None):
        """橢球: 中心 c、三個半徑 (左右, 上下, 前後)、繞直立軸轉 yaw 度; cut_below = 只留這個 Y 以上 (半球)"""
        m = self.take(region, colors) if region else np.zeros(self.mask.shape, bool)
        lx, ly, lz = self._local(c, yaw)
        vox = (lx / radii[0]) ** 2 + (ly / radii[1]) ** 2 + (lz / radii[2]) ** 2 <= 1
        if cut_below is not None: vox &= self.Yv <= cut_below
        return self.add('ellipsoid3d', m, vox, zc=c[2], hidden=hidden or (('plain', color) if color else 'body'))
    def wire(self, pts, color, r=0.0, outline=None):
        """電線、繩子、細枝: 照一串立體座標的點連起來。r=0 = 一格粗、6 連通 (一次只往一個方向走, 不會只靠角相連, 哪個角度都不會斷);
        r>0 = 一串圓柱 (轉折點補一顆球)。回傳零件編號。點用 b.P(x, y, zoff) 從原圖量最準"""
        vox = np.zeros(self.occ.shape, bool); NXg, NYg, NZg = vox.shape
        if r <= 0:
            P = [tuple(int(math.floor(c)) for c in p) for p in pts]
            for (x0, y0, z0), (x1, y1, z1) in zip(P, P[1:]):
                x, y, z = x0, y0, z0
                while True:
                    if 0 <= x < NXg and 0 <= y < NYg and 0 <= z < NZg: vox[x, y, z] = True
                    if (x, y, z) == (x1, y1, z1): break
                    dx, dy, dz = x1 - x, y1 - y, z1 - z
                    if abs(dz) >= abs(dx) and abs(dz) >= abs(dy): z += int(np.sign(dz))
                    elif abs(dx) >= abs(dy): x += int(np.sign(dx))
                    else: y += int(np.sign(dy))
        else:
            for p0, p1 in zip(pts, pts[1:]):
                p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; L2 = max(d @ d, 1e-9)
                q0, q1, q2 = self.X - p0[0], self.Yv - p0[1], self.Z - p0[2]
                t = np.clip((q0 * d[0] + q1 * d[1] + q2 * d[2]) / L2, 0, 1)
                vox |= (q0 - t * d[0]) ** 2 + (q1 - t * d[1]) ** 2 + (q2 - t * d[2]) ** 2 <= r * r
        vox &= self.occ == 0
        zc = float(np.mean([p[2] for p in pts]))
        pid = self.add('wire', np.zeros(self.mask.shape, bool), vox, zc=zc, hidden=('plain', color))
        self.parts[pid]['outline'] = outline or color
        return pid
    def clip_to_sprite(self, grow=0, keep=()):
        """挖掉「正面那一刻會落在原圖輪廓外面」的格子, 讓轉到正面時輪廓跟原圖一樣。
        用法: 先用 box3d / cyl3d / ellipsoid3d 把真的形狀做得稍微大一點, 最後呼叫這個修邊。
        grow = 原圖輪廓往外放寬幾格才算外面; keep = 不要挖的零件編號 (細線、電線這種自己對準過的)"""
        m = self.mask.copy()
        for _ in range(grow):
            k = m.copy(); k[1:, :] |= m[:-1, :]; k[:-1, :] |= m[1:, :]; k[:, 1:] |= m[:, :-1]; k[:, :-1] |= m[:, 1:]; m = k
        xs, Ys, zs = np.nonzero(self.occ)
        sx, sy = self.to_spr(xs + .5, Ys + .5, zs + .5)
        xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        inside = np.zeros(len(xs), bool); inside[ok] = m[yi[ok], xi[ok]]
        pid = self.occ[xs, Ys, zs] - 1
        drop = ~inside & ~np.isin(pid, list(keep))
        self.occ[xs[drop], Ys[drop], zs[drop]] = 0
        return int(drop.sum())
    def carve(self, fn):
        """挖掉: fn(X, Y, Z) 回傳 True 的格子清空 (開口、凹槽、切面)"""
        self.occ[fn(self.X, self.Yv, self.Z)] = 0
    def set_outline(self, pid, color):
        """這個零件的描邊用這個顏色 (預設是原圖上最近那條外框的顏色, 背面常抓錯, 例如頭髮背面抓到皮膚線)"""
        self.parts[pid]['outline'] = color
    def set_light(self, pid, mode='own'):
        """自己給顏色 (hidden='#hex'、('plain', …)、函式) 的格子怎麼算亮暗:
        'front' (預設) = 當成正面那樣亮, 所以朝上的面會比給的顏色亮一兩階;
        'own' = 給的顏色就是「正對著看那一面」時的顏色 (頂面永遠是那個色, 側面轉到正對鏡頭時是那個色)"""
        self.parts[pid]['light'] = mode
    def set_glow(self, pid, gain=0.6):
        """讓某個零件像燈籠一樣自己發光: 朝著鏡頭的那面最亮 (不管房間的光從哪來)"""
        self.parts[pid]['glow'] = gain

    # ---------- 相機、投影 (跟 engine.render 一模一樣的算法) ----------
    def framing(self, occ):
        filled = occ > 0
        lat = [(i, p) for i, p in enumerate(self.parts) if p['kind'] == 'lathe']
        if len(lat) == 1 and (occ == lat[0][0] + 1).sum() > 0.5 * filled.sum(): axis = (lat[0][1]['ax'], self.Zc)
        else:
            xs = np.nonzero(filled.any(axis=(1, 2)))[0]; axis = ((xs.min() + xs.max() + 1) / 2, self.Zc)
        ys = np.nonzero(filled.any(axis=(0, 2)))[0]
        vshift = int(round(-((ys.min() + ys.max() + 1) / 2 - self.y0) * self.cp))
        return axis, vshift
    def cam_normals(self, N, deg):
        th = math.radians(deg); ct, st = math.cos(th), math.sin(th)
        nx = N[..., 0] * ct + N[..., 2] * st; nz = -N[..., 0] * st + N[..., 2] * ct; ny = N[..., 1]
        return np.stack([nx, ny * self.cp + nz * self.sp, -ny * self.sp + nz * self.cp], -1)
    def project(self, deg, axis, vshift, x, Y, z):
        th = math.radians(deg); ct, st = math.cos(th), math.sin(th)
        ku, kv, zr = obl_k(self.obl, th)
        ex, ez = x - axis[0], z - axis[1]
        rx = ex * ct + ez * st; rz = -ex * st + ez * ct
        return S / 2 + (axis[0] - math.floor(axis[0])) + rx + ku * (zr - rz), S / 2 + vshift + (Y - self.y0) * self.cp + rz * self.sp - kv * (zr - rz)
    def hit_pass(self, occ, deg, axis, vshift, sub=1):
        """畫面每一格 (sub 倍取樣) 打到的第一格: 回傳 [(畫面 u, 畫面 v, (x, Y, z))]。跟 engine.render 用同一套逐格光線"""
        r = cast(occ, math.radians(deg), axis, vshift, self.phi, self.y0, self.obl, sub)
        ys, xs = np.nonzero(r['hit'])
        U, Vg = r['U'], r['V']
        return [(int(U[py, px]), int(Vg[py, px]), (int(r['hx'][py, px]), int(r['hy'][py, px]), int(r['hz'][py, px]))) for py, px in zip(ys, xs)]

    # ---------- 上色 ----------
    def paint(self, outline=None, ground='auto', axis=None, views=None):
        """views = {角度: 128×128 圖}: 補畫的視角 (例如 180 = 背面)。朝那個方向的表面就照那張圖上色,
        轉到那個角度時跟補畫的圖一模一樣 (正面 0 度永遠是原圖)"""
        rest = self.mask & ~self.claimed
        legacy = {'lathe', 'tube', 'flat', 'ring', 'dome', 'inflate', 'cabinet', 'box', 'extra'}
        if rest.any():
            if all(p['kind'] in legacy for p in self.parts): self.flat([(0, 0, 95, 95)], thick=2)   # 沒分到的像素: 當薄片 (只用原圖零件的舊做法)
            else: self.claimed |= rest                                              # 有用立體零件 (box3d 這些) 的: 不自動補薄片, 原圖顏色照樣投影上去
        occ = self.occ; filled = occ > 0
        if not filled.any(): return None                                          # 整個都是朝著鏡頭的 (例如肥皂泡)
        N = normals(filled.astype(np.int32), passes=self.smooth)
        cp, sp = self.cp, self.sp
        color = {}; fromN = {}; Lset = {}
        def toward(d):                                                              # 從物件指向相機 (y 往下, 所以往上是負); 斜畫相機會再往右偏
            th = math.radians(d); ku, kv, _ = obl_k(self.obl, th)
            a, b_, c_ = ku * cp, -(sp + kv), cp
            v = np.array([a * math.cos(th) - c_ * math.sin(th), b_, a * math.sin(th) + c_ * math.cos(th)])
            return v / np.linalg.norm(v)
        view = toward(0)
        facing = (N @ view) > -0.05
        surf = filled.copy()
        inner = filled.copy()
        for ax_ in range(3):
            for sh in (1, -1):
                inner &= np.roll(filled, sh, ax_)
        surf &= ~inner
        def body(p):
            from collections import Counter
            cs = [self.col[(int(x), int(y))] for y, x in zip(*np.nonzero(p['mask'])) if (int(x), int(y)) in self.col]
            cs = [c for c in cs if c != self.OUT] or cs
            return Counter(cs).most_common(1)[0][0] if cs else self.OUT
        bodies = {}
        for p in self.parts:                                                        # 直接擺的零件沒有自己的原圖像素: 取色就用整張原圖
            if not p['mask'].any(): p['mask'] = self.mask.copy(); p['own_mask'] = False
        for x, Y, z in zip(*np.nonzero(surf)):
            key = (x, Y, z)
            p = self.parts[occ[x, Y, z] - 1]; hid = p['hidden']
            if p['kind'] == 'cabinet':
                c = p['cab']; n = N[x, Y, z]; k = int(np.argmax(np.abs(n)))
                if k == 2 and n[2] > 0 or k == 1 and n[1] < 0:                    # 正面、頂面: 照原圖投影
                    sx_, sy_ = self.to_spr(x + .5, Y + .5, z + .5); cc = self.sample(sx_, sy_, p['mask'])
                    if cc: color[key] = cc; fromN[key] = False; continue
                if k == 0 and n[0] > 0 and c['s'] > 0:                              # 右側面: 把原圖斜的那條拉正
                    t = min(1, max(0, (c['zfront'] - (z + .5)) / c['D']))
                    yrow = self.y0 + (Y + .5 - self.y0) * cp + c['zf'] * sp
                    cc = self.sample(c['x1'] + 1 + t * c['s'], yrow - t * c['s'], p['mask'], r=2)
                    if cc: color[key] = cc; fromN[key] = False; continue
                if id(p) not in bodies: bodies[id(p)] = body(p)
                color[key] = hid if isinstance(hid, str) and hid.startswith('#') else bodies[id(p)]; fromN[key] = None; continue
            if callable(hid):                                                       # 函式: hidden(X, Y, Z, 法向量) → 顏色 (照立體位置設計每一面)
                cc = hid(x + .5, Y + .5, z + .5, N[x, Y, z])
                if cc: color[key] = cc; fromN[key] = None; continue
            if isinstance(hid, tuple): color[key] = hid[1]; fromN[key] = None; continue
            if not facing[x, Y, z] and p.get('backs'):
                sx0, sy0 = self.to_spr(x + .5, Y + .5, 2 * p['zc'] - (z + .5))
                hit_b = [c for (bx0, by0, bx1, by1, c) in p['backs'] if bx0 <= sx0 <= bx1 + 1 and by0 <= sy0 <= by1 + 1]
                if hit_b: color[key] = hit_b[0]; fromN[key] = None; continue
            if hid == 'mirror' or facing[x, Y, z]:
                front = bool(facing[x, Y, z])                                       # 朝前直接投影, 朝後才鏡像
                zm = (z + .5) if front else 2 * p['zc'] - (z + .5)
                sx, sy = self.to_spr(x + .5, Y + .5, zm)
                c = self.sample(sx, sy, p['mask'])
                if c: color[key] = c; fromN[key] = not front; continue
                if hid == 'mirror' and not front:
                    c = self.sample(*self.to_spr(x + .5, Y + .5, z + .5), p['mask'], r=5)
                    if c: color[key] = c; fromN[key] = False; continue
            if isinstance(hid, str) and hid.startswith('#'): color[key] = hid; fromN[key] = None; continue
            if id(p) not in bodies: bodies[id(p)] = body(p)
            color[key] = bodies[id(p)]; fromN[key] = None
        inner_src = {}                                                              # 裡面的格子: 跟旁邊的表面格同色、同亮暗 (光線從斜面階梯的縫看進去時才不會冒怪色)
        NXg_, NYg_, NZg_ = occ.shape
        for x, Y, z in zip(*np.nonzero(filled & ~surf)):
            src = None
            for dx, dy, dz in ((0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0), (0, -1, 0), (0, 1, 0)):
                k2 = (x + dx, Y + dy, z + dz)
                if 0 <= k2[0] < NXg_ and 0 <= k2[1] < NYg_ and 0 <= k2[2] < NZg_ and surf[k2]: src = k2; break
            if src is None:
                for dx, dy, dz in ((0, 0, 2), (0, 0, -2), (2, 0, 0), (-2, 0, 0), (0, -2, 0), (0, 2, 0)):
                    k2 = (x + dx, Y + dy, z + dz)
                    if 0 <= k2[0] < NXg_ and 0 <= k2[1] < NYg_ and 0 <= k2[2] < NZg_ and surf[k2]: src = k2; break
            if src is not None and src in color:
                inner_src[(x, Y, z)] = src; color[(x, Y, z)] = color[src]; fromN[(x, Y, z)] = fromN[src]; continue
            p = self.parts[occ[x, Y, z] - 1]
            cc = self.sample(*self.to_spr(x + .5, Y + .5, z + .5), p['mask'], r=6) if p['mask'].any() else None
            if cc is None and isinstance(p['hidden'], tuple): cc = p['hidden'][1]
            color[(x, Y, z)] = cc or self.OUT; fromN[(x, Y, z)] = False
        # 2.5) 正面那一刻看得到的格子: 用跟算圖一模一樣的光線, 直接填原圖那一格 (轉到正面時保證一格不差)
        if axis is None: axis, vshift = self.framing(occ)
        else: vshift = self.framing(occ)[1]
        front_hit = set()
        for u, v, key in self.hit_pass(occ, 0, axis, vshift):
            sx, sy = u - int(S / 2 - math.floor(axis[0])), v - int(S / 2 + vshift - self.y0)
            h = self.col.get((sx, sy))
            if h: color[key] = h; fromN[key] = False; front_hit.add(key)
        # 2.7) 補畫的視角: 每格表面看它最朝哪個視角 (0 度 = 原圖), 朝補畫的那張就照那張上色
        views = {d % 360: np.array(im.convert('RGBA')) for d, im in (views or {}).items() if d % 360}
        if views:
            sx_, sy_, sz_ = np.nonzero(surf)
            dirs = {0: toward(0)}
            for d in views: dirs[d] = toward(d)
            keys_d = list(dirs)
            score = np.stack([N[sx_, sy_, sz_] @ dirs[d] for d in keys_d], 1)
            best = np.array(keys_d)[np.argmax(score, 1)]
            sfront = score[:, 0]
            KEEP = self.keep                                                        # 0 度看得到、而且算是朝前 (分數 > KEEP) 的格子保留原圖, 第 0 格才不會變
            keep_front = {(int(sx_[i]), int(sy_[i]), int(sz_[i])) for i in range(len(sx_)) if sfront[i] > KEEP} & front_hit
            hits_d = {d: self.hit_pass(occ, d, axis, vshift, sub=1) for d in views}
            hitpix = {d: {(u, v): key for u, v, key in hits_d[d]} for d in views}
            for i in range(len(sx_)):
                d = int(best[i])
                if d == 0 or score[i, keys_d.index(d)] < 0.05: continue
                key = (int(sx_[i]), int(sy_[i]), int(sz_[i]))
                if key in keep_front: continue
                u, v = self.project(d, axis, vshift, sx_[i] + .5, sy_[i] + .5, sz_[i] + .5)
                ui, vi = int(math.floor(u)), int(math.floor(v))
                if not (0 <= ui < S and 0 <= vi < S) or views[d][vi, ui, 3] == 0: continue
                hk = hitpix[d].get((ui, vi))                                       # 那一格畫面在這個角度打到的是不是「這一面」: 被前面的東西擋住就不要拿那個顏色
                if hk is None or (hk[0] - key[0]) ** 2 + (hk[1] - key[1]) ** 2 + (hk[2] - key[2]) ** 2 > 6.5: continue
                color[key] = '#%02x%02x%02x' % tuple(views[d][vi, ui, :3]); fromN[key] = ('view', d)
            bestmap = {(int(sx_[i]), int(sy_[i]), int(sz_[i])): int(best[i]) for i in range(len(sx_))}
            for d, img in views.items():                                            # 轉到那個角度時看得到的格子: 跟補畫的圖一格不差
                for sub in (1, 2):
                    for u, v, key in (hits_d[d] if sub == 1 else self.hit_pass(occ, d, axis, vshift, sub=sub)):
                        if bestmap.get(key, d) != d or img[v, u, 3] == 0 or key in keep_front: continue
                        color[key] = '#%02x%02x%02x' % tuple(img[v, u, :3]); fromN[key] = ('view', d)
        # 3) 亮暗基準: 原圖上色的格子用自己的法向量 (鏡像的用鏡像前的); 補畫視角的格子用那個角度的受光; 自己給顏色的格子當正面
        flip = np.zeros(occ.shape, bool); use = np.zeros(occ.shape, bool)
        for key, f in fromN.items():
            if f is None or isinstance(f, tuple): continue
            use[key] = True
            if f: flip[key] = True
        n0 = N.copy(); n0[flip, 2] *= -1
        cam0 = np.stack([n0[..., 0], n0[..., 1] * cp + n0[..., 2] * sp, -n0[..., 1] * sp + n0[..., 2] * cp], -1)
        L0 = lightness(cam0).astype(np.float32)
        L0[~use] = front_light(self.phi)
        if views:
            camL = {d: lightness(self.cam_normals(N, d)) for d in views}
            for key, f in fromN.items():
                if isinstance(f, tuple): L0[key] = camL[f[1]][key]
        own = [i for i, p in enumerate(self.parts) if p.get('light') == 'own']
        if own:                                                                     # 'own': 這一面正對鏡頭時就是給的顏色
            h = np.hypot(N[..., 0], N[..., 2])
            Lown = lightness(np.stack([np.zeros_like(h), N[..., 1] * cp + h * sp, -N[..., 1] * sp + h * cp], -1)).astype(np.float32)
            sel = np.isin(occ - 1, own)
            for key, f in fromN.items():
                if f is None and sel[key]: L0[key] = Lown[key]
        N = N.copy()
        for key, src in inner_src.items(): L0[key] = L0[src]; N[key] = N[src]
        pal = Pal(); V = np.zeros(occ.shape, np.int32)
        for (x, Y, z), h in color.items(): V[x, Y, z] = pal.auto(h)
        Ocode = np.zeros(occ.shape, np.int32)                                       # 每格的描邊色: 照它在原圖上對應位置的外框顏色
        for (x, Y, z) in color:
            zz = z + .5 if facing[x, Y, z] else 2 * self.parts[occ[x, Y, z] - 1]['zc'] - (z + .5)
            sxf, syf = self.to_spr(x + .5, Y + .5, zz); sx, sy = int(math.floor(sxf)), int(math.floor(syf))
            h = self.loc_out.get((sx, sy))
            if h is None:
                for rr in range(1, 4):
                    for dy in range(-rr, rr + 1):
                        for dx in range(-rr, rr + 1):
                            h = h or self.loc_out.get((sx + dx, sy + dy))
                    if h: break
            po = self.parts[occ[x, Y, z] - 1].get('outline')
            Ocode[x, Y, z] = pal.auto(po or h or self.OUT)
        NXg, NYg, NZg = occ.shape
        for i, p in enumerate(self.parts):                                           # 透明的零件 (玻璃方塊): 十二條邊留一圈淡藍灰, 其他透明
            if p.get('glass'):
                g = pal.code(pal.fam(['#ffffff'], glass=True), 0)
                mine = occ == i + 1
                xs, ys, zs = np.nonzero(mine)
                bx = (np.arange(NXg)[:, None, None] <= xs.min()) | (np.arange(NXg)[:, None, None] >= xs.max())
                by = (np.arange(NYg)[None, :, None] <= ys.min()) | (np.arange(NYg)[None, :, None] >= ys.max())
                bz = (np.arange(NZg)[None, None, :] <= zs.min()) | (np.arange(NZg)[None, None, :] >= zs.max())
                edge = mine & ((bx & by) | (by & bz) | (bx & bz))
                V[mine & ~edge] = g
                V[edge] = pal.auto('#aebcc8')
        G = None
        if any(p.get('glow') for p in self.parts):                                   # 會發光的零件
            G = np.zeros(occ.shape, np.float32)
            for i, p in enumerate(self.parts):
                if p.get('glow'): G[occ == i + 1] = p['glow']
        mdl = Model(V, pal, axis=axis, outline=outline or self.OUT, B=None, billboards=self.billboards, phi=self.phid, y0=self.y0, N=N,
                    ground=ground, L0=L0)
        mdl.vshift = vshift
        mdl.obl = self.obl
        mdl.O = Ocode
        mdl.G = G
        mdl.GZ0 = self.cam_normals(N, 0)[..., 2] if G is not None else None
        return mdl

    def sample(self, sx, sy, pm, r=3):
        x, y = int(math.floor(sx)), int(math.floor(sy))
        if (x, y) in self.col and pm[min(max(y, 0), 95), min(max(x, 0), 95)]: return self.col[(x, y)]
        for rr in range(1, r + 1):
            for dy in range(-rr, rr + 1):
                for dx in range(-rr, rr + 1):
                    X, Yy = x + dx, y + dy
                    if 0 <= X < 96 and 0 <= Yy < 96 and pm[Yy, X] and (X, Yy) in self.col: return self.col[(X, Yy)]
        return None
