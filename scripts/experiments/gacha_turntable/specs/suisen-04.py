"""水仙花 (水仙) — 立體轉盤規格。複雜的 (一株真的水仙, 葉、莖、花各自朝不同方向)
實體: 一株從地面一點長出來的水仙, 高約 70 格, 根部 (原圖第 89 列, 第 47 欄附近) 貼地。相機往下看 12 度。
  所有零件都是「原圖那幾格沿深度擠出, 但每一格的深度照真實的立體位置算」: 第 0 格一格不差, 轉開後葉子、花往不同方向張開。

零件 (深度 = 離轉軸往前幾格, 正的朝鏡頭):
- 左葉: 細長帶狀葉, 從根部往左上斜伸。葉尖往前 (深度 0 → +15, 約往前傾 25 度), 葉面繞直立軸側轉 (每往右 1 格深度 −0.6),
  所以 90 度 (左側面) 看得到葉面寬度, 不會只剩一條線。厚 2 格。
- 右葉: 從根部往右上, 葉尖往後 (深度 0 → −14), 葉面側轉方向相反。被小花擋住的那一段 (第 46..57 列) 原圖沒畫,
  照中線、葉寬補上, 放在小花後面 (第 0 格看不到), 葉子才不會斷成兩截。
- 後葉 (leafB): 跟左葉下 8 成同一個正面輪廓, 但往後斜 (深度 0 → −17), 葉尖收窄; 0 度藏在左葉後面。
- 前葉 (leafF): 跟左葉下 7 成同一個正面輪廓, 深度約是左葉的一半 (往前 0 → +8), 0 度藏在左葉後面;
  側面看是左葉和莖之間第二片往前張的葉子。四片葉子前後散開, 90/270 度整株寬約正面的 7 成, 不再是一條線。
- 中央花莖: 圓莖 (半徑 1.6), 根部深度 0, 往上微微前傾到 +2。頂端是棕色的膜質苞片 (原圖 k/m 色) 包著莖。
  苞片上面一段細花梗 (wire) 從苞片頂接到大花的背面中心 (藏在花瓣後面)。
- 大花: 六片白花瓣組成的花盤 (厚 2 格, 外緣微微往前翹成淺碗), 中心深度 +4, 朝左上微仰 (每往右 1 格深度 +0.3、每往下 1 格 +0.25)。
  黃色副冠是從花盤往前凸 3 格的杯子: 杯口 (正面) 是原圖的黃、橘、深橘; 杯壁黃色。
- 小花: 同樣的構造, 中心深度 +7, 朝右前方 (每往右 1 格深度 −0.55), 副冠凸 2.5 格。
  它的花莖從根部往右上彎 (深度 0 → +5), 頂端用細花梗接到小花背面中心。

各面設計 (只用原圖的顏色):
- 正面 (0 度): 原圖。
- 花背面: 白色花瓣, 六道灰色的花瓣接縫 (跟正面花瓣分界同方向), 中心一小圈綠色 (花梗接的地方)。不會出現黃色副冠。
- 副冠側壁: 黃 (#f8c830); 被擋住的杯口朝前面: 橘 (#e8a010)。
- 葉背: 綠 (#5a9a3a), 中間一條深綠的葉脊; 葉緣窄邊深綠。被擋住的葉正面同綠。
- 莖、花梗: #4a8a30; 苞片: #c8a878, 窄邊 #8a6a40。
- 描邊: 葉、莖深綠, 花瓣灰, 副冠深橘, 苞片棕。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12)

W, E, J = '#ffffff', '#a8a6b4', '#e6e4ec'                     # 花瓣白、花瓣灰線、淺灰
GB, GC, GD, GI = '#5a9a3a', '#3a6a28', '#4a8a30', '#8ac060'    # 葉綠、深綠線、莖綠、葉脈亮綠
YF, YG, YH, YL = '#a86a10', '#f8c830', '#e8a010', '#fff4a8'    # 副冠: 深橘邊、黃、橘、亮黃
SK, SM = '#8a6a40', '#c8a878'                                  # 苞片
YELLOW = {YF, YG, YH, YL}
PETAL = {W, E, J}
GREEN = {GB, GC, GD, GI}

# 中線 (原圖座標 x, y), 從根部 (t=0) 到頂端 (t=1)
LEAF_L = [(45, 90), (40, 70), (31, 50), (26, 33)]
LEAF_R = [(51.5, 90), (53, 84), (52, 78), (50.5, 72), (52.5, 66), (56, 60), (60, 55), (66, 46), (69, 40), (72, 32)]
STEM_C = [(48.5, 90), (47.5, 74), (47.5, 44)]
STEM_S = [(48.5, 90), (50, 80), (53, 75), (57, 70), (60, 66), (62, 63), (64, 61)]

BIG = dict(c=(46.5, 32.5), z=4.0, tx=0.30, ty=0.25, cup=3.0, k=1.0)
SMALL = dict(c=(68.5, 54.5), z=7.0, tx=-0.55, ty=0.15, cup=2.5, k=0.75)


def proj(pts, sx, sy):
    """點 (sx, sy) 投到折線上: 回傳 (t 弧長比例 0..1, 距離, 中線的 x)"""
    P = np.array(pts, float)
    seg = P[1:] - P[:-1]; L = np.hypot(seg[:, 0], seg[:, 1]); cum = np.concatenate([[0], np.cumsum(L)])
    sx = np.asarray(sx, float); sy = np.asarray(sy, float)
    best_d = np.full(sx.shape, 1e9); best_t = np.zeros(sx.shape); best_x = np.zeros(sx.shape)
    for i in range(len(seg)):
        u = ((sx - P[i, 0]) * seg[i, 0] + (sy - P[i, 1]) * seg[i, 1]) / (L[i] ** 2)
        u = np.clip(u, 0, 1)
        qx, qy = P[i, 0] + u * seg[i, 0], P[i, 1] + u * seg[i, 1]
        d = np.hypot(sx - qx, sy - qy)
        m = d < best_d
        best_d[m] = d[m]; best_t[m] = (cum[i] + u[m] * L[i]) / cum[-1]; best_x[m] = qx[m]
    return best_t, best_d, best_x


def leaf_depth(pts, z_tip, slant, sx, sy):
    t, d, xc = proj(pts, sx, sy)
    return z_tip * t ** 1.2 + slant * (sx - xc)


def stem_depth(pts, z_top, sx, sy):
    t, d, xc = proj(pts, sx, sy)
    return z_top * t


def disc_depth(F, sx, sy):
    dx, dy = sx - F['c'][0], sy - F['c'][1]
    return F['z'] + F['tx'] * dx + F['ty'] * dy + 0.012 * (dx * dx + dy * dy) / F['k']   # 花瓣外緣微微往前翹 (淺碗)


def labels(b):
    """原圖每一格分給哪個零件"""
    lab = np.full((96, 96), '', dtype=object)
    for y, x in zip(*np.nonzero(b.mask)):
        h = hexat(b.a, x, y)
        if h in (SK, SM): lab[y, x] = 'spathe'
        elif h in PETAL or h in YELLOW:
            lab[y, x] = 'big' if (y <= 44 and x <= 58) else 'small'
        else:
            ds = {k: proj(p, np.array([x + .5]), np.array([y + .5]))[1][0]
                  for k, p in (('leafL', LEAF_L), ('leafR', LEAF_R), ('stemC', STEM_C), ('stemS', STEM_S))}
            if h == GD:                                                         # 莖色: 只分給莖
                lab[y, x] = min(('stemC', 'stemS'), key=lambda k: ds[k])
            else:
                for k in ('leafL', 'leafR'): ds[k] -= 1.0                       # 葉色: 偏向葉子
                lab[y, x] = min(ds, key=lambda k: ds[k])
    return lab


DUMMY = np.zeros((96, 96), bool); DUMMY[0, 0] = True


def part(b, name, vox, hidden, outline):
    pid = b.add('vox', np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=hidden)
    b.parts[pid]['name'] = name; b.parts[pid]['mask'] = DUMMY
    b.set_outline(pid, outline); b.set_light(pid, 'own')
    return pid


def build(b):
    lab = labels(b)
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    xi_, yi_ = np.clip(xi, 0, 95), np.clip(yi, 0, 95)
    L = np.where(ok, lab[yi_, xi_], '')
    zr = b.Z - b.Zc                                                             # 離轉軸往前幾格
    yel = np.zeros((96, 96), bool)
    for y, x in zip(*np.nonzero(b.mask)): yel[y, x] = hexat(b.a, x, y) in YELLOW
    Y3 = ok & yel[yi_, xi_]

    def flower_color(F):
        cx, cy = F['c']
        nrm = np.array([-F['tx'], -F['ty'], 1.0]); nrm /= np.linalg.norm(nrm)
        def fn(X, Y, Z, n):
            px, py = b.to_spr(X, Y, Z)
            dx, dy = px - cx, py - cy; r = math.hypot(dx, dy)
            f = float(np.dot(n, nrm))
            if f < -0.4:                                                        # 花背面
                if r < 2.3: return GD
                ang = math.degrees(math.atan2(-dy, dx)) % 60
                if 3.5 < r < 10.5 * F['k'] and min(ang, 60 - ang) < 5: return E     # 花瓣接縫 (跟正面花瓣分界的灰線同色)
                return W
            return W
        return fn

    def cup_color(F):
        nrm = np.array([-F['tx'], -F['ty'], 1.0]); nrm /= np.linalg.norm(nrm)
        def fn(X, Y, Z, n):
            return YH if float(np.dot(n, nrm)) > 0.6 else YG
        return fn

    def leaf_color(pts, slant):
        def fn(X, Y, Z, n):
            px, py = b.to_spr(X, Y, Z)
            t, d, xc = proj(pts, np.array([px]), np.array([py]))
            nf = np.array([-slant, 0, 1.0]); nf /= np.linalg.norm(nf)
            f = float(np.dot(n, nf))
            if abs(f) < 0.35: return GC                                         # 葉緣
            if f < 0 and abs(px - xc[0]) < 0.6: return GC                       # 葉背的葉脊
            return GB
        return fn

    # 花 (先放, 被擋住的葉子補在它們後面)
    for name, F in (('big', BIG), ('small', SMALL)):
        dz = disc_depth(F, sx, sy)
        disc = (L == name) & (np.abs(zr - dz) <= 0.9)
        cup = (L == name) & Y3 & (zr > dz + 0.9) & (zr <= dz + F['cup'])
        part(b, name + '_cup', cup, cup_color(F), YF)
        part(b, name, disc, flower_color(F), E)

    # 葉子
    for name, pts, ztip, sl in (('leafL', LEAF_L, 15.0, -0.6), ('leafR', LEAF_R, -14.0, 0.6)):
        dz = leaf_depth(pts, ztip, sl, sx, sy)
        m = (L == name)
        if name == 'leafR':                                                     # 被小花擋住的那一段: 照中線補上
            t, d, xc = proj(pts, sx, sy)
            m = m | (ok & (L == 'small') & (d <= 2.6) & (sy > 44) & (sy < 58))
        vox = m & (np.abs(zr - dz) <= 0.9)
        part(b, name, vox, leaf_color(pts, sl), GC)

    # 多兩片葉子: 跟左葉、右葉下半段同一個正面輪廓, 但往前後伸 (0 度時藏在別的葉子後面或用原圖顏色)
    # leafB: 往後斜, 藏在左葉後面; leafF: 往前、偏左, 藏在左葉後面 (深度永遠比左葉淺一點), 側面看是第二片往前張的葉子
    zL = leaf_depth(LEAF_L, 15.0, -0.6, sx, sy)
    for name, src, pts, ztip, sl, tmax in (('leafB', 'leafL', LEAF_L, -17.0, 0.9, 0.80),
                                           ('leafF', 'leafL', LEAF_L, None, 0.0, 0.70)):
        t, d, xc = proj(pts, sx, sy)
        w = 2.8 * np.sqrt(np.clip(1 - t / tmax, 0, 1))                          # 葉尖收窄
        if ztip is None: dz = 0.55 * zL - 0.5
        else: dz = ztip * (t / tmax) ** 1.1 + sl * (sx - xc)
        vox = (L == src) & (t < tmax) & (d <= w + 0.3) & (np.abs(zr - dz) <= 0.9)
        part(b, name, vox, leaf_color(pts, sl), GC)

    # 莖
    for name, pts, ztop, r in (('stemC', STEM_C, 2.0, 1.6), ('stemS', STEM_S, 5.0, 1.6)):
        t, d, xc = proj(pts, sx, sy)
        dz = ztop * t
        h = np.sqrt(np.maximum(r * r - (sx - xc) ** 2, 0.8))
        vox = (L == name) & (np.abs(zr - dz) <= h)
        part(b, name, vox, ('plain', GD), GD)              # 原圖的莖沒有描邊

    # 苞片: 包在中央莖頂端
    t, d, xc = proj(STEM_C, sx, sy)
    h = np.sqrt(np.maximum(2.4 ** 2 - (sx - xc) ** 2, 0.8))
    vox = (L == 'spathe') & (np.abs(zr - 2.0) <= h)
    part(b, 'spathe', vox, lambda X, Y, Z, n: SM if abs(n[0]) < 0.7 else SK, SK)

    # 花梗: 從莖頂接到花的背面中心 (藏在花瓣後面)
    b.wire([b.P(47.5, 44, 2.0), b.P(47, 38, 2.0), b.P(*BIG['c'], BIG['z'] - 1.5)], GD, r=0.8)
    b.wire([b.P(63.5, 61.5, 5.0), b.P(66, 58, 5.0), b.P(*SMALL['c'], SMALL['z'] - 1.5)], GD, r=0.8)
    b.clip_to_sprite(grow=0)
