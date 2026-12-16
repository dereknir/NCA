"""黑膠唱片 (透明な黒と鉄分のある赤) — 立體轉盤規格。

這是什麼: 一台木頭底座的黑膠唱盤, 唱片放在轉盤上、唱臂的唱針落在唱片中段 (正在播)。
原圖是從左前上方、往下約 28 度斜看的透視圖: 底座是一個轉了約 28 度的長方體 (正面朝右前方),
所以這裡不用斜畫相機, 而是相機 phi=28 + 真的轉 28 度的長方體; 原圖的邊線有一點透視 (後緣、右緣比較平),
長方體用最小平方法對齊原圖的輪廓, 各邊誤差 ±1 格以內, 第 0 格再由 clip_to_sprite 修邊。

大小 (格): 底座 寬 73 × 深 48 × 高 8; 唱片直徑 57、厚 1, 下面墊一層同樣大的灰色轉盤 (厚 1)。
  原圖的唱片比底座的深度還大, 所以唱片 + 轉盤前後各懸出底座約 3~4 格 (像小型唱盤放 12 吋唱片那樣)。

每一面:
- 頂面: 原圖的木紋色, 後緣一條受光的淺木色; 唱片頂面是原圖的溝紋、紅色圓標、中心軸、左上的反光弧,
  被唱臂、唱頭擋住的那塊唱片照半徑把溝紋接上 (不會留下一塊沒溝紋的暗影)。
- 左側板、正面: 原圖那兩面 (淺一點的深木色 / 最深的木色)。
- 右側板: 素面深木色 (跟原圖左側板一樣沒有東西)。
- 背板: 深木色; 靠唱臂那一頭一塊黑色接線板, 上面紅、白兩個凸出來的 RCA 輸出孔, 旁邊一顆銀色接地螺絲;
  另一頭黑色電源插座, 一條黑色電線從插座出來垂到地上, 在底座後面的地上彎一圈, 尾端一個深灰插頭。
  (電線躺在底座正後方 15 格以內, 第 0 格整條被底座擋住, 原圖不受影響。)
- 唱片側面: 上層黑 (唱片邊)、下層灰 (轉盤)。
- 唱臂組 (原圖右後方):
  唱臂座 = 直徑 9、高 3 的圓座, 頂緣一圈淺灰、中間暗;
  唱臂 = 從座頂伸出的深色圓管 (直徑約 3.6, 跟原圖那條帶子一樣粗), 頂上一條銀色亮線;
  唱頭 = 唱臂前端的灰色小盒, 照真的唱頭往外偏 18 度, 下面一格白色唱針碰到唱片;
  配重 = 淺灰圓柱 (兩端深色), 一根細側軸從唱臂中段往右伸出去接住它, 懸在底座右緣外一點
         (原圖的配重畫在唱臂座右邊、底座輪廓外, 用一條橫線連到唱臂; 照真的位置排不出直的後軸, 所以做成側掛的平衡配重);
  升降桿座 = 座前面一塊灰色小方塊。

上色的做法 (都在 build 裡, 沒有補畫視角):
- 每個零件的取色範圍 = 第 0 格它真的看得到的那些原圖格子, 所以轉開以後每個零件只帶自己的顏色。
- 第 0 格被別的零件擋住的頂面 (唱臂下的唱片、唱臂座後面的木頭) 依規則給色, 而且一律走「取樣」那條路
  (取色範圍 = 原圖所有那個顏色的格子), 亮暗才會照正常算, 不會因為平塗色被當成正面而變白。
- 唱臂組第 0 格看不到的那半邊照材質上色 (銀色頂線、灰色管身、深色座身、淺灰座緣、淺灰配重)。
- 背板、右側板用平塗深木色; 背板、右側板後面 1 格挖一條藏在裡面的夾縫: 斜放的長方體表面是階梯狀,
  算圖的光線偶爾會從階梯角斜鑽進第二層, 第二層若是「內部」格子亮暗會算錯 (一條條亮線), 有夾縫就不會。
- 唱臂亮線左上那條描線在第 0 格本來就會被算圖的描線蓋過, 底下的格子改用銀色, 轉開後唱臂頂上是一條完整的亮線。
- 唱片、唱臂這些前後落差產生的描線一律用原圖的深色線 (不然會拿到最近外框的淺木色)。
- 唱片外緣照原圖做成三圈 (外黑邊 / 灰環 / 內黑線), 每圈 1 格以上寬, 斜角時灰環是連續的一圈, 不會斷成點。
- 底座頂面整片改成木色零件, 而且頂面那一層的法向量固定朝上 (包一層 b.paint 改 N、L0), 轉開以後不會因為
  唱片、唱臂座旁邊的法向量被抹歪而冒出亮一階、暗一階的雜點。左端那條受光木色是原圖本來的邊緣反光, 保留。
"""
import math
from collections import Counter
import numpy as np
from parts import *
from paintkit import *
from engine import lightness

PHI = 28.0
KW = dict(phi=PHI)
BETA = 28.27                        # 底座繞直立軸轉了幾度 (正面朝右前)
XP = 49.51                          # 底座中心那一欄
Y_TOP = 54                          # 底座頂面 (立體 Y, 對齊格子)
WP, DP, HP = 73.03, 48.15, 8        # 底座: 寬、深、高 (格)
CB, SB = math.cos(math.radians(BETA)), math.sin(math.radians(BETA))

WOOD, WOOD_L, WOOD_S, WOOD_F = '#5a3a28', '#7a5038', '#3a2418', '#2a1a10'   # 頂面木、受光木、左側板、正面
INK, VINYL, GROOVE, PLAT = '#141418', '#1e1e24', '#2e2e36', '#4a4a58'       # 描線/黑、唱片、溝紋、轉盤灰
RED, SILVER, GRAY, GRAY_L, WHITE = '#9a1a26', '#c8c8d0', '#8a8a98', '#6a6a7a', '#ffffff'

HR = 2.0          # 唱片頂面離底座頂面多高 (唱片 1 格厚, 下面 1 格是轉盤)
RR = 28.6         # 唱片半徑 (稍大一點, 最後修邊)
RPL = 28.6        # 轉盤半徑 (跟唱片一樣大: 側面上層黑 = 唱片邊, 下層灰 = 轉盤)
HA = 4.2          # 唱臂軸心高度
RA = 1.8          # 唱臂管半徑
HH = 4.0          # 唱頭中心高度
HC = 4.8          # 配重中心高度
RCW = 2.5         # 配重半徑
HPV = 3.2         # 唱臂座高度
RPV = 4.5         # 唱臂座半徑
CUE_YAW = BETA    # 升降桿座跟底座同方向

ARM_REG = [(72, 40, 79, 43), (71, 44, 77, 44), (69, 45, 76, 45), (67, 46, 74, 46), (64, 47, 72, 47), (63, 48, 70, 48),
           (61, 49, 68, 49), (60, 50, 66, 50), (61, 51, 64, 51)]       # 唱臂那條帶子 (原圖, 含兩側描線)


# ---------------- 座標 ----------------
def top_Y(b): return float(Y_TOP)


def L(b, lx, lz, h):
    """唱盤自己的座標 (lx 往右、lz 往前、h 從底座頂面往上) → 立體座標"""
    return (XP + lx * CB + lz * SB, top_Y(b) - h, b.Zc - lx * SB + lz * CB)


def S2L(b, sx, sy, h):
    """原圖一點 (sx, sy) 如果在高 h 的地方 → 唱盤座標 (lx, lz)"""
    Y = top_Y(b) - h
    zr = (sy - b.y0 - (Y - b.y0) * b.cp) / b.sp
    dx = sx - XP
    return dx * CB - zr * SB, dx * SB + zr * CB


def grid(b):
    """每一格立體的唱盤座標 (lx, lz, h)"""
    dx, dz = b.X - XP, b.Z - b.Zc
    return dx * CB - dz * SB, dx * SB + dz * CB, top_Y(b) - b.Yv


# ---------------- 小工具 ----------------
def front_visible(b):
    """第 0 格看得到的格子 → {(x, y, z): (原圖 x, 原圖 y)} (跟算圖一樣的光線)"""
    axis, vshift = b.framing(b.occ)
    offx, offy = int(S / 2 - math.floor(axis[0])), int(S / 2 + vshift - b.y0)
    return {key: (u - offx, v - offy) for u, v, key in b.hit_pass(b.occ, 0, axis, vshift)}


def occluded(b, sel):
    """sel 裡的格子: 第 0 格往鏡頭的那條線上有沒有別的零件擋著"""
    xs, ys, zs = np.nonzero(sel)
    own = b.occ[xs, ys, zs]
    cy, cz = ys + .5, zs + .5
    hit = np.zeros(len(xs), bool)
    for t in np.arange(0.8, 70, 0.3):
        yy = np.floor(cy - t * b.sp).astype(int); zz = np.floor(cz + t * b.cp).astype(int)
        ok = (yy >= 0) & (zz < b.nz) & ~hit
        o = np.zeros(len(xs), int); o[ok] = b.occ[xs[ok], yy[ok], zz[ok]]
        hit |= (o > 0) & (o != own)
    out = np.zeros(sel.shape, bool); out[xs[hit], ys[hit], zs[hit]] = True
    return out


def color_part(b, name, color):
    """只有一個顏色的零件: 取色範圍 = 原圖所有這個顏色的格子 (被擋住的頂面用它, 才會照正常的亮暗算)"""
    m = np.zeros((96, 96), bool)
    for (x, y), c in b.col.items():
        if c == color: m[y, x] = True
    return b.add(name, m, np.zeros(b.occ.shape, bool), zc=b.Zc, hidden=color)


def recolor_vox(b, keys, want, prefs):
    """把這些格子改成指定的顏色: want(key) → 想要的顏色; 算圖取色只會在投影點附近 3 格內找,
    所以附近沒有那個顏色時, 依 prefs 換成附近找得到的顏色"""
    if not hasattr(b, '_cparts'): b._cparts = {}
    for key in keys:
        sx, sy = b.to_spr(key[0] + .5, key[1] + .5, key[2] + .5)
        x0, y0 = int(math.floor(sx)), int(math.floor(sy))
        near = {b.col.get((x0 + dx, y0 + dy)) for dy in range(-3, 4) for dx in range(-3, 4)}
        c = want(key)
        if c not in near:
            c = next((q for q in prefs if q in near), None)
            if c is None: continue
        if c not in b._cparts: b._cparts[c] = color_part(b, 'c_' + c, c)
        b.occ[key] = b._cparts[c] + 1


def clip_part(b, pid, rects):
    """這個零件第 0 格投影落在 rects (原圖框框) 外的格子挖掉"""
    m = np.zeros((96, 96), bool)
    for x0, y0, x1, y1 in rects: m[y0:y1 + 1, x0:x1 + 1] = True
    xs, ys, zs = np.nonzero(b.occ == pid + 1)
    sx, sy = b.to_spr(xs + .5, ys + .5, zs + .5)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    inside = np.zeros(len(xs), bool); inside[ok] = m[yi[ok], xi[ok]]
    b.occ[xs[~inside], ys[~inside], zs[~inside]] = 0


def tube_chain(b, pts, r):
    """一串圓柱 (電線): pts = [(lx, lz, h), ...] 唱盤座標"""
    out = np.zeros(b.occ.shape, bool)
    for p, q in zip(pts, pts[1:]):
        P0, P1 = np.array(L(b, *p)), np.array(L(b, *q)); dd = P1 - P0; L2 = dd @ dd
        v = np.stack([b.X - P0[0], b.Yv - P0[1], b.Z - P0[2]], -1)
        t = np.clip((v @ dd) / L2, 0, 1)
        out |= ((v - t[..., None] * dd) ** 2).sum(-1) <= r * r
    return out


# ---------------- 形狀 ----------------
def build(b):
    lx, lz, h = grid(b)
    none = np.zeros((96, 96), bool)
    # 0) 裡面的描邊 (唱臂、唱片邊這種前後落差) 一律用原圖的深色線, 不要拿最近外框的顏色 (會變成淺木色)
    din = dist_inside(b.mask)
    for (x, y) in list(b.loc_out):
        if din[y, x] > 2.5: b.loc_out[(x, y)] = INK
    # 0b) 唱臂亮線左上那條描線: 第 0 格算圖本來就會在這裡畫描線 (唱臂跟後面的唱片前後差很多), 底下的格子顏色用不到;
    #     改成銀色, 轉開以後唱臂頂上才是一條完整的銀線, 不會被描線色切斷
    for x0, y0_, x1, y1 in ARM_REG:
        for y in range(y0_, y1 + 1):
            cs = [x for x in range(x0, x1 + 1) if b.col.get((x, y)) == SILVER]
            if not cs: continue
            for x in range(x0, min(cs)):
                if b.col.get((x, y)) == INK: b.col[(x, y)] = SILVER
    # 1) 底座: 轉了 BETA 度的長方體
    plinth = (np.abs(lx) <= WP / 2) & (np.abs(lz) <= DP / 2) & (h < 0) & (h > -HP)
    b.p_plinth = b.add('plinth', none, plinth, zc=b.Zc, hidden=WOOD_F)
    # 1b) 背板、右側板後面挖一條 1 格寬的夾縫 (藏在裡面, 外面看不到): 斜面是階梯狀, 算圖時光線偶爾會從階梯的角
    #     斜著鑽進第二層, 第二層如果是「內部」格子亮暗會算錯 (一條條亮線); 挖了夾縫以後第二層也是表面格子
    dR, dB = WP / 2 - lx, lz + DP / 2
    inside = (h < -1) & (h > -HP + 1)
    slot = inside & (((dR >= 1.0) & (dR < 2.0) & (np.abs(lz) < DP / 2 - 2.5)) |
                     ((dB >= 1.0) & (dB < 2.0) & (np.abs(lx) < WP / 2 - 2.5)))
    b.occ[slot & (b.occ == b.p_plinth + 1)] = 0
    # 2) 轉盤 + 唱片 (中心照原圖紅標的中心)
    rx, rz = S2L(b, 42.0, 53.5, HR)
    rr = np.hypot(lx - rx, lz - rz)
    b.p_plat = b.add('platter', none, (rr <= RPL) & (h > 0) & (h < HR - 1), zc=b.Zc, hidden=PLAT)
    b.p_rec = b.add('record', none, (rr <= RR) & (h > HR - 1) & (h < HR), zc=b.Zc, hidden=INK)
    # 3) 唱臂座: 大圓座 (頂面外圈 = 原圖的灰環, 裡面暗), 唱臂從座頂出來
    px, pz = S2L(b, 76.5, 42.1, HPV)
    rp = np.hypot(lx - px, lz - pz)
    b.p_piv = b.add('pivot', none, (rp <= RPV) & (h > 0) & (h < HPV), zc=b.Zc, hidden=INK)
    # 4) 唱臂: 座頂 → 唱頭; 管子粗細照原圖那條帶子 (亮線 + 下面的暗面 + 兩側描線)
    p0 = np.array(S2L(b, 76.2, 42.8, HA)); p1 = np.array(S2L(b, 62.8, 50.4, HA))
    b.p_arm = b.cyl3d(L(b, *p0, HA), L(b, *p1, HA), RA, hidden=INK)
    # 5) 唱頭: 順著唱臂、再往外偏 18 度 (真的唱頭有偏角); 唱針 = 唱頭前端下面一格, 碰到唱片
    d = (p1 - p0) / np.linalg.norm(p1 - p0)
    hc = np.array(S2L(b, 57.9, 53.0, HH))
    ang = math.degrees(math.atan2(d[1], d[0])) - 18
    b.p_head = b.box3d(L(b, *hc, HH), (5.6, 3.0, 4.0), yaw=BETA - ang, hidden=PLAT)
    nx_, nz_ = S2L(b, 57.5, 56.5, HR + .5)
    b.p_needle = b.add('needle', none, (np.abs(lx - nx_) <= .7) & (np.abs(lz - nz_) <= .7) & (h > HR) & (h < HR + 1),
                       zc=b.Zc, hidden=WHITE)
    # 6) 側軸 + 配重: 沿正面那一刻的水平方向 (原圖那條橫線) 從唱臂中段往右伸, 配重懸在底座右緣外一點
    c3 = np.array(L(b, *S2L(b, 86.5, 46.0, HC), HC))
    s3 = L(b, *S2L(b, 82.0, 46.6, HC - .9), HC - .9)
    b.p_stub = b.cyl3d((69.5, s3[1], s3[2]), (c3[0] - 1.5, s3[1], s3[2]), 0.7, hidden=INK)   # 從唱臂中段 (原圖那條橫線的起點) 接出去
    b.p_cw = b.cyl3d((c3[0] - 2.4, c3[1], c3[2]), (c3[0] + 2.4, c3[1], c3[2]), RCW, hidden=GRAY)
    # 7) 升降桿座: 唱臂座前面的小方塊
    b.p_cue = b.box3d(L(b, *S2L(b, 80.8, 47.9, .8), .8), (5.6, 1.6, 3.6), yaw=CUE_YAW, hidden=PLAT)
    # 每個小零件只留在原圖它那一塊的範圍裡 (連被擋住的部分一起算), 才不會跑到別的東西上
    for pid, reg in ((b.p_piv, [(73, 40, 79, 40), (72, 41, 80, 46)]),
                     (b.p_arm, ARM_REG),
                     (b.p_head, [(55, 50, 60, 55), (61, 50, 64, 52)]),
                     (b.p_needle, [(56, 55, 58, 57)]),
                     (b.p_stub, [(69, 45, 84, 46)]),
                     (b.p_cw, [(84, 43, 88, 47)]),
                     (b.p_cue, [(78, 46, 83, 49)])):
        clip_part(b, pid, reg)
    b.clip_to_sprite(keep=(b.p_rec, b.p_plat))

    # ---------------- 上色 ----------------
    # 8) 每個零件的取色範圍 = 第 0 格它看得到的那些格子
    vis = front_visible(b)
    fk = set(vis)
    masks = {}
    for key, (sx, sy) in vis.items():
        if 0 <= sx < 96 and 0 <= sy < 96 and b.mask[sy, sx]:
            masks.setdefault(b.occ[key] - 1, np.zeros((96, 96), bool))[sy, sx] = True
    for pid, m in masks.items():
        b.parts[pid]['mask'] = m; b.owner[m] = pid
    # 9) 被唱臂、唱頭擋住的唱片頂面: 照半徑接上溝紋 (半徑 → 原圖看得到的那圈最多的顏色)
    prof = {}
    for key, (sx, sy) in vis.items():
        c = b.col.get((sx, sy))
        if b.occ[key] == b.p_rec + 1 and c: prof.setdefault(int(rr[key] * 2), Counter())[c] += 1
    def ring_col(key):
        k = int(rr[key] * 2)
        cnt = prof.get(k) or prof.get(k - 1) or prof.get(k + 1)
        return cnt.most_common(1)[0][0] if cnt else VINYL
    # 9b) 唱片整面 (含第 0 格看得到的) 都照半徑上色: 斜角時溝紋是乾淨的同心圓, 邊緣不會帶到原圖橢圓外框的雜色
    #     (第 0 格算圖仍然用原圖的顏色)
    #     紅色圓標 + 中心軸那一圈以內維持原圖投影 (照半徑取色會讓圓標邊變成鋸齒)
    r_lab = max((k for k, c in prof.items() if c[RED] > 0), default=0) / 2 + 1.0
    # 9c) 唱片外緣: 原圖由外往內是 黑邊 / 灰環 / 黑線; 每一圈都做到 1 格以上寬, 斜角時是一整圈連續的灰環, 不會斷成點
    def rim_col(key):
        r = rr[key]
        if r > RR - 0.9: return INK
        if r > RR - 2.3: return PLAT
        if r > RR - 3.3: return INK
        return ring_col(key)
    recolor_vox(b, list(zip(*np.nonzero((b.occ == b.p_rec + 1) & (rr > r_lab)))), rim_col, [VINYL, GROOVE, INK])
    # 10) 唱臂各零件第 0 格看不到的那半邊: 照材質上色
    def back_of(pid): return [k for k in zip(*np.nonzero(b.occ == pid + 1)) if k not in fk]
    recolor_vox(b, back_of(b.p_arm), lambda k: SILVER if h[k] > HA + .55 * RA else GRAY, [GRAY, SILVER, GRAY_L, PLAT, INK])
    recolor_vox(b, back_of(b.p_piv), lambda k: GRAY if (h[k] > HPV - 1 and rp[k] > RPV - 1.3) else INK, [GRAY, INK, PLAT])
    recolor_vox(b, back_of(b.p_cw), lambda k: INK if abs(k[0] + .5 - c3[0]) > 1.7 else GRAY, [GRAY, INK, PLAT])
    recolor_vox(b, back_of(b.p_head), lambda k: PLAT, [PLAT, INK])
    recolor_vox(b, back_of(b.p_cue), lambda k: PLAT, [PLAT, INK])
    recolor_vox(b, back_of(b.p_stub), lambda k: INK, [INK])
    # 11) 被擋住的底座頂面 (唱臂座、配重後面): 木頭色
    hid_pl = occluded(b, (b.occ == b.p_plinth + 1) & (h > -1))
    under = rr < RR + .5
    recolor_vox(b, list(zip(*np.nonzero(hid_pl & under))), lambda k: INK, [INK, VINYL])
    recolor_vox(b, list(zip(*np.nonzero(hid_pl & ~under))), lambda k: WOOD, [WOOD, WOOD_L, WOOD_S, WOOD_F])
    # 11b) 底座頂面整片平塗木頭色: 不帶原圖的受光木色、描線、側板色 (斜角時會變成一顆顆雜點); 第 0 格算圖仍是原圖
    top_pl = (b.occ == b.p_plinth + 1) & (h > -1) & ~under
    recolor_vox(b, list(zip(*np.nonzero(top_pl))), lambda k: WOOD, [WOOD, WOOD_L, WOOD_S, WOOD_F])
    if WOOD_L in b._cparts and WOOD in b._cparts:                    # 附近找不到木色而退成受光木色的那幾格, 也改回木色
        b.occ[top_pl & (b.occ == b._cparts[WOOD_L] + 1)] = b._cparts[WOOD] + 1
    # 12) 背板、右側板 (第 0 格看不到的兩面): 平塗深木色; 取色範圍只放深木色,
    #     斜面階梯裡斜著露出來的「內部」格子也只會拿到深木色
    side = (b.occ == b.p_plinth + 1) & (h < -.9) & ((lz < -DP / 2 + 1.6) | (lx > WP / 2 - 1.6))
    fkm = np.zeros(side.shape, bool)
    for k in fk: fkm[k] = True
    dm = np.zeros((96, 96), bool)
    for (x, y), c in b.col.items(): dm[y, x] = c == WOOD_F
    def plain_part(name, c, vox=None):
        return b.add(name, dm, np.zeros(side.shape, bool) if vox is None else vox & (b.occ == 0), zc=b.Zc, hidden=('plain', c))
    b.p_side = plain_part('plinth_side', WOOD_F)
    b.occ[side & ~fkm] = b.p_side + 1
    # 13) 背板細節: 接線板 + 紅白 RCA 孔 (凸出 1 格) + 接地螺絲; 電源插座
    bz = -DP / 2
    skin = (b.occ == b.p_side + 1) & (lz < bz + 1.3)
    b.occ[skin & (lx > 19.4) & (lx < 29.6) & (h < -2.0) & (h > -6.0)] = plain_part('jack_plate', INK) + 1
    b.occ[skin & (lx > -27.8) & (lx < -22.2) & (h < -2.4) & (h > -5.8)] = plain_part('inlet', INK) + 1
    jack = lambda cx: (np.hypot(lx - cx, h + 4.0) <= 1.05) & (lz < bz + .2) & (lz > bz - 1.4)
    plain_part('jack_r', RED, jack(22.4))
    plain_part('jack_w', SILVER, jack(26.6))
    plain_part('screw', GRAY, (np.abs(lx - 16.3) <= .6) & (np.abs(h + 4.0) <= .6) & (lz < bz + .2) & (lz > bz - .9))
    plain_part('inlet_pin', PLAT, (np.abs(lx + 25.0) <= 1.1) & (np.abs(h + 4.1) <= .7) & (lz < bz + .2) & (lz > bz - .9))
    # 14) 電線: 從插座出來, 垂到地上, 在底座後面的地上彎一圈 (半徑 0.7, 躺在地上那段中心離地 0.75); 尾端插頭
    fl = -HP + .75
    pts = [(-25.0, bz - .9, -4.1), (-25.2, bz - 2.0, -4.6), (-25.4, bz - 2.8, -6.0), (-25.4, bz - 3.4, fl), (-24.6, bz - 5.6, fl),
           (-22.4, bz - 7.4, fl), (-19.0, bz - 8.4, fl), (-15.6, bz - 8.2, fl), (-13.0, bz - 6.9, fl)]
    plain_part('cord', INK, tube_chain(b, pts, .7))
    ex, ez = pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1]; n_ = math.hypot(ex, ez)
    pc = L(b, pts[-1][0] + ex / n_ * 1.6, pts[-1][1] + ez / n_ * 1.6, -HP + .9)
    b.box3d(pc, (3.0, 1.8, 2.0), yaw=BETA - math.degrees(math.atan2(ez, ex)), hidden=('plain', PLAT))

    # 15) 底座頂面的亮暗一律平的: 法向量抹平時, 頂面靠近唱片、唱臂座這些凸起的格子會被拉歪, 轉開以後亮一階、暗一階
    #     變成一顆顆雜點。頂面那一層的法向量固定朝上, 每個角度都是原本的木色。
    top_layer = np.zeros(b.occ.shape, bool)
    top_layer[:, Y_TOP, :] = plinth[:, Y_TOP, :] & (b.occ[:, Y_TOP, :] > 0)
    paint0 = b.paint
    def paint_flat_top(*a, **k):
        m = paint0(*a, **k)
        if m is None: return m
        cp, sp = math.cos(math.radians(PHI)), math.sin(math.radians(PHI))
        m.N = m.N.copy(); m.N[top_layer] = (0.0, -1.0, 0.0)
        m.L0 = m.L0.copy(); m.L0[top_layer] = float(lightness(np.array([0.0, -cp, sp])))
        return m
    b.paint = paint_flat_top


VIEWS = {}      # 背板、側板都是立體零件 + 平塗, 不用補畫視角
