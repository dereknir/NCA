"""櫻花 (音になっていくよ) — 立體轉盤規格。重做: 花朵在枝條周圍立體分布的一小枝櫻花

實體: 一小枝剪下來的櫻花枝, 長約 85 格, 斜斜浮在空中 (單品照姿勢, 第 0 格 = 原圖)。
- 主枝: 原圖是兩條 1 格的褐線 (深褐 #3a2418 + 中褐 #5a3a28, 中間透空) 從左下斜到右上。
  每一格沿相機視線長出厚度 (一格立體只對到原圖一格, 第 0 格不多), 深度沿著枝條變:
  下端離轉軸往前 +4, 中段微微拱起, 上端往後到 -6, 所以側面看是一根往後斜的枝。
  被花擋住的那兩段 (左下大花後面、中間小花後面) 用 wire 接起來, 正面看不到, 轉開時枝條是連續的。
- 小枝: 左邊那條細枝 (通往左上大花) 從主枝往前長到 +10; 右邊那段短枝 (通往右邊大花) 往後到 -11。
- 六朵花: 每朵是一片淺淺的碗 (五瓣花朝外微翹), 厚 1.3 格起跳, 不同深度、不同朝向:
    左上大花 +13 朝左上; 左下大花 +8 朝左下; 中間小花 +5 朝右下;
    上中小花 -14 朝左上; 右邊大花 -9 朝右; 右上花 (枝頭) -5 朝右上。
  做法: 原圖那朵花的輪廓沿視線長出來, 再跟一片斜的碗面取交集, 所以第 0 格輪廓不變,
  轉到 90°/270° 時看到的是一朵朵斜放的花, 不是一條線。
- 花的背面: 花瓣分隔線 (深粉) 留著, 花心的雄蕊點 (#e07898、白點、綠點) 換成花瓣色;
  粉色花的背面淡一階 (#f8c8d8)。花背正中有一顆深粉色的花萼, 花梗 (深褐 wire) 從花萼接回枝條。
- 原圖三顆飄落的花瓣 (單格粉點) 保留, 放在不同深度。
- 枝條沒有字、沒有標誌; 所有顏色都是原圖的。
- 第 0 格: 1 格細線和斜放的花瓣會被鄰列光線擦到而溢出輪廓, 最後用 spill_clean 以算圖同一套光線把溢出的格子挖掉
  (多出來 0 格); 剩下幾格差異是花瓣描邊 / 花心亮點被描邊蓋到的細邊。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=12, nz=96)

D_, E_ = '#3a2418', '#5a3a28'
A_, B_, C_, F_, G_, H_ = '#c05078', '#f0a0b8', '#f8c8d8', '#fbe4ec', '#e07898', '#8ab050'

# 花: 原圖中心 (x, y), 深度 zf, 斜率 a (dz/dx), c (dz/dy)。法向量 ∝ (-a, -c, 1): a>0 朝左, c>0 朝上
FLOWERS = {
    'TL': ((40.5, 28.0), 13.0, 0.7, 0.3),
    'BL': ((28.5, 68.0), 8.0, 0.5, -0.3),
    'CS': ((54.0, 49.0), 5.0, -0.3, -0.4),
    'TM': ((60.5, 29.5), -14.0, 0.3, 0.5),
    'R':  ((75.0, 47.0), -9.0, -0.8, 0.1),
    'TR': ((78.0, 18.0), -5.0, -0.4, 0.6),
}
KCUP = 0.05


def zb(x, y):
    """主枝在原圖 (x, y) 的深度"""
    t = np.clip(((x - 12.0) + (87.0 - y)) / 124.0, 0, 1)
    return 4.0 - 10.0 * t + 2.0 * np.sin(math.pi * t)


def hexmap(b):
    H = np.full((96, 96), '', object)
    for y, x in zip(*np.nonzero(b.mask)): H[y, x] = hexat(b.a, x, y)
    return H


def cc8(m):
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


def build(b):
    Hm = hexmap(b)
    M = b.mask
    zoff = b.Z - b.Zc
    sy = b.y0 + (b.Yv - b.y0) * b.cp + zoff * b.sp                               # 每格立體在第 0 格落在原圖的哪 (連續座標)
    sx = b.X
    xi = np.clip(np.floor(sx).astype(int), 0, 95); yi = np.clip(np.floor(sy).astype(int), 0, 95)
    ok = (sx >= 0) & (sx < 96) & (sy >= 0) & (sy < 96)

    def spr_col(X, Y, Z):
        x, y = b.to_spr(X, Y, Z); x, y = int(math.floor(x)), int(math.floor(y))
        if 0 <= x < 96 and 0 <= y < 96 and M[y, x]: return Hm[y, x]
        return None

    def extrude(m, zc, half, name, hid):
        """原圖 m 的每一格沿視線長出來, 深度 = zc (96×96 陣列) ± half"""
        inm = ok & m[yi, xi]
        vox = inm & (np.abs(zoff - zc[yi, xi]) <= half[yi, xi])
        pid = b.add(name, np.zeros((96, 96), bool), vox, zc=b.Zc, hidden=hid)
        b.set_light(pid, 'own')
        return pid

    ys, xs = np.mgrid[0:96, 0:96]
    brown = np.isin(Hm, [D_, E_]) & M
    hsing = (Hm == H_) & M
    # 綠點: 在花裡的屬於花, 在枝上的屬於枝
    pinkish = M & ~brown
    lab, k = cc8(pinkish)
    sizes = np.bincount(lab.ravel())
    flower_lab = {}
    for i in range(1, k + 1):
        if sizes[i] < 20: continue
        yy, xx = np.nonzero(lab == i)
        cx, cy = xx.mean(), yy.mean()
        name = min(FLOWERS, key=lambda n: (FLOWERS[n][0][0] - cx) ** 2 + (FLOWERS[n][0][1] - cy) ** 2)
        flower_lab[name] = lab == i
    small = pinkish & ~np.any(list(flower_lab.values()), axis=0)
    budm = small & hsing                                                          # 枝上的綠芽
    petals = small & ~hsing                                                       # 飄落的花瓣

    def brown_hid(X, Y, Z, n):
        c = spr_col(X, Y, Z)
        return c if c in (D_, E_, H_) else D_

    # ---- 主枝、兩條小枝 ----
    ltw = brown & (ys >= 36) & (ys <= 54) & (xs <= 44) & ~((ys == 54) & (xs >= 45))
    rtw = brown & (ys >= 41) & (ys <= 43) & (xs >= 62)
    main = (brown | budm) & ~ltw & ~rtw
    zj_l = float(zb(43.5, 54.5)); zl_end = FLOWERS['TL'][1] - 3.0
    zj_r = float(zb(61.5, 41.5)); zr_end = FLOWERS['R'][1] - 2.0
    Zmain = zb(xs + .5, ys + .5)
    sl = np.clip((54.5 - (ys + .5)) / 18.0, 0, 1)
    Zl = zj_l + (zl_end - zj_l) * sl
    sr = np.clip(((xs + .5) - 61.5) / 5.0, 0, 1)
    Zr = zj_r + (zr_end - zj_r) * sr
    ZB = np.where(ltw, Zl, np.where(rtw, Zr, Zmain))
    half = np.where(ltw, 0.9, np.where(rtw, 1.3, 0.8)) + 0 * ZB
    pbr = extrude(main | ltw | rtw, ZB, half, 'branch', brown_hid)
    b.set_outline(pbr, D_)

    # ---- 花 ----
    stems = []
    fl_pids = []
    for name, ((cx, cy), zf, a, c) in FLOWERS.items():
        m = flower_lab[name]
        dx, dy = sx - cx, sy - cy
        s = zf + a * dx + c * dy + KCUP * (dx * dx + dy * dy)
        th = 1.3 + np.maximum(np.abs(a + 2 * KCUP * dx), np.abs(c + 2 * KCUP * dy))
        vox = ok & m[yi, xi] & (np.abs(zoff - s) <= th / 2)
        nf = np.array([-a, -c, 1.0]); nf /= np.linalg.norm(nf)
        base = Counter(Hm[m].tolist())
        main_c = B_ if base[B_] >= base[C_] else C_
        back_c = C_                                                                # 花瓣背面淡一階

        def fhid(X, Y, Z, n, nf=nf, cx=cx, cy=cy, main_c=main_c, back_c=back_c):
            col = spr_col(X, Y, Z)
            d = n[0] * nf[0] + n[1] * nf[1] + n[2] * nf[2]
            if d < -0.25:                                                          # 花背
                if col in (A_,): return A_
                return back_c
            if d < 0.25: return A_                                                 # 花瓣的邊
            if col in (None, D_, E_): return main_c
            return col
        pid = b.add('flower_' + name, np.zeros((96, 96), bool), vox, zc=b.Zc + zf, hidden=fhid)
        b.set_light(pid, 'own'); b.set_outline(pid, A_)
        fl_pids.append(pid)
        # 花萼: 花背正中一顆小球
        ca = np.array(b.P(cx, cy, zf - 1.6))
        b.ellipsoid3d(tuple(ca), (1.6, 1.6, 1.2), color=A_)
        stems.append((name, cx, cy, zf))

    # ---- 被花擋住的主枝 (正面看不到) ----
    W = []
    P = b.P
    W.append(b.wire([P(36.5, 63.5, zb(36.5, 63.5)), P(23.5, 75.5, zb(23.5, 75.5))], D_))
    W.append(b.wire([P(37.5, 64.5, zb(37.5, 64.5)), P(24.5, 76.5, zb(24.5, 76.5))], E_))
    W.append(b.wire([P(48.5, 52.5, zb(48.5, 52.5)), P(57.5, 43.5, zb(57.5, 43.5))], D_))
    W.append(b.wire([P(48.5, 54.5, zb(48.5, 54.5)), P(57.5, 45.5, zb(57.5, 45.5))], E_))
    # ---- 花梗: 從枝條接到花萼 ----
    F = {n: (cx, cy, zf) for n, cx, cy, zf in stems}
    cx, cy, zf = F['TL']; W.append(b.wire([P(39.5, 36.5, zl_end), P(cx, cy, zf - 2.2)], D_))
    cx, cy, zf = F['R'];  W.append(b.wire([P(66.5, 43.5, zr_end), P(cx, cy, zf - 2.2)], D_))
    cx, cy, zf = F['TR']; z0 = float(zb(74.5, 26.5)); W.append(b.wire([P(74.5, 26.5, z0), P(74.5, 25.5, z0), P(cx, cy, zf - 2.2)], D_))
    cx, cy, zf = F['TM']; z0 = float(zb(65.5, 34.5)); W.append(b.wire([P(65.5, 34.5, z0), P(65.5, 34.5, zf - 2.2), P(64.5, 34.5, zf - 2.2), P(cx, cy, zf - 2.2)], D_))
    cx, cy, zf = F['CS']; W.append(b.wire([P(53.0, 48.5, float(zb(53.0, 48.5))), P(cx, cy, zf - 2.2)], D_))
    cx, cy, zf = F['BL']; W.append(b.wire([P(29.5, 69.5, float(zb(29.5, 69.5))), P(cx, cy, zf - 2.2)], D_))

    # ---- 飄落的花瓣 ----
    pz = {}
    for y, x in zip(*np.nonzero(petals)):
        z = 10.0 if x < 12 else (-7.0 if x > 80 else 4.0)
        mm = np.zeros((96, 96), bool); mm[y, x] = True
        Z0 = np.full((96, 96), z); hf = np.full((96, 96), 0.6)
        q = extrude(mm, Z0, hf, 'petal', ('plain', B_))
        b.set_outline(q, A_)

    b.clip_to_sprite()
    spill_clean(b)
    b.claimed[:] = True


def spill_clean(b, rounds=8):
    """細線、斜放的花瓣在第 0 格常常被鄰列的光線擦到一格 (溢出輪廓外)。
    用跟算圖同一套光線看第 0 格, 打到原圖輪廓外的那一格就挖掉, 重複到乾淨為止"""
    S = 128
    for _ in range(rounds):
        axis, vshift = b.framing(b.occ)
        ox, oy = int(S / 2 - math.floor(axis[0])), int(S / 2 + vshift - b.y0)
        n = 0
        for u, v, (x, Y, z) in b.hit_pass(b.occ, 0, axis, vshift):
            px, py = u - ox, v - oy
            if not (0 <= px < 96 and 0 <= py < 96 and b.mask[py, px]):
                b.occ[x, Y, z] = 0; n += 1
        if n == 0: break


from collections import Counter
