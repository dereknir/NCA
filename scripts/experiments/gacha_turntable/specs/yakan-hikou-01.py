"""橘棕色皮革單人沙發 (夜間飛行) — 立體轉盤規格。

是什麼: 一張 Art Deco 風的皮革 club chair (亮面、橘棕色), 拱形高背, 兩隻圓胖的扶手, 一塊座墊, 四隻短短的深色木腳。
原圖是從斜上方往下看畫的 (看得到扶手頂的橢圓、座墊頂), 所以相機往下看 25 度; 第 0 格 = 原圖。
大小 (格): 寬 86 (x 6..91)、深 54 (z -30..+24)、高 69 (地面 Y≈81, 椅背頂 Y≈20); 座高約 30、扶手高約 45。

形狀
- 扶手 (左中心 x=18、右 x=80, 半寬 12): 「圓胖扶手」
  · 頂面: 平的軟墊, 平面形狀就是原圖那個橢圓 (前後 36 格); 最上面一圈 (頂圈) 比下面稍微外凸, 是圓滾的邊。
  · 扶手頭 (前段): 由上到下 頂圈 → 細一點的頸 → 圓胖的肚 → 往內收的圓底, 收到腳上; 前面是半圓的圓弧 (下半部往後彎)。
    每一層的寬只看高度 (取原圖那一列的寬), 所以側面只有橫的一圈圈起伏, 不會被修邊切出斜的溝。
  · 後段: 兩側往後慢慢細到半寬 10, 一路通到椅子後面; 頂面在橢圓後緣之後沿著「正面看橢圓上緣」那條視線往下斜 (正面看不到),
    接到椅背。
- 椅背: 直立的拱形厚板 (厚 10.5), 邊緣是圓的; 拱形是從原圖每一欄最上面那格反推回去的。內面 (朝前) 是原圖的三道直條車縫。
- 座墊: 四角圓角的厚墊 (後兩角的圓 = 原圖座墊後緣往兩邊下彎那條線, 前兩角的圓 = 前緣往兩邊上彎), 放在縮在扶手後面的底座上;
  座墊後角跟扶手、椅背之間用圓角補滿。
- 腳: 四隻短方腳轉 45 度 (菱形), 前腳在扶手頭底下, 後腳在椅背底下。

每一面
- 正面 (0 度): 原圖。頂面 (扶手頂的橢圓花樣、座墊頂、椅背頂) 一律留原圖, 轉到哪都跟著。
- 側面: 扶手外側皮革本色; 頂圈是亮橘色一圈, 頂圈上緣在扶手頭前端和內側是深色滾邊 (= 原圖橢圓的下緣、右上外框),
  頂圈下面一條深色縫; 扶手頭的圓弧片跟側片接起來的地方一條直縫; 一條直的亮線 (左扶手靠後端、右扶手靠扶手頭,
  各自在 90 / 270 度時落在畫面左邊、受光那側)。另一隻扶手的內側也有頂圈、滾邊和縫。椅背側邊: 前片、後片在厚度中間縫起來的那條縫。
- 背面: 椅背後片是三塊皮縫起來 (兩條直縫), 拱形頂上一圈滾邊 (前後片的接縫); 拱形靠光那側 (椅子右邊, 180 度時在畫面左邊)
  離邊 6 格一條亮線和一點反光; 底座跟正面第 64 列 (座墊和底座之間) 同高一條橫縫; 扶手後段皮革本色、頂圈亮橘色; 兩隻後腳。
- 腳: 深木色。

做法備註
- 補畫的視角 45/90/135/180/225/270/315 共用同一個 design(): 用立體座標決定顏色 (同一張皮從哪個角度畫都一樣)。
  多了斜角是為了讓腳、扶手底下這些面由「真的看得到它的角度」上色, 不會被前面擋住的東西的顏色投影過去。
- 正面那一刻看得到的格子在補畫圖裡留透明 (keep_front), 第 0 格才保持原圖。
- 原圖畫的地面影子不做成立體 (算圖自己畫影子): 第 0 格跟原圖的差異大部分是這片影子 (440 格)。
- 背面格子的描邊色: 皮革零件的 zc 放在椅子最後面、後腳的 zc 對到前腳, 影子格的外框色改成椅子的深色外框, 背面描邊才不會變淡。"""
import math
import numpy as np
from parts import *
from paintkit import *
from engine import blur3, dist_inside

PHI = 25
KW = dict(phi=PHI, smooth=5)
CP, SP = math.cos(math.radians(PHI)), math.sin(math.radians(PHI))

BODY, LITE, HI, SPEC, SEAM, OUT, LEG, SHADOW = '#b8561e', '#e07a34', '#f4a868', '#ffd8b0', '#8a3a14', '#4a1a08', '#3a2418', '#ddd6da'


def Yat(row, z):
    """原圖第 row 列 (連續座標) 在深度 z (離轉軸往前幾格) 的那一點 → 立體高度 Y"""
    return 48 + (row - 48 - z * SP) / CP


# ---------- 尺寸 (都從原圖量) ----------
AXL, AXR, AHW = 18.0, 80.0, 12.0           # 左右扶手中心、半寬 (原圖 6..29、68..91)
ZF = 24.0                                  # 扶手最前面
ZRIM = ZF - AHW - .5                       # 扶手頭最寬的那一圈 (前面圓弧的根部): 正面看到的扶手左右緣都是這一圈
ZREAR = -30.0                              # 整張椅子最後面 (椅背的背面)
YT = Yat(47.6, ZF)                         # 扶手頂面高度: 橢圓下緣 (第 47 列) = 頂面前緣
TOPC = 5.6                                 # 頂面橢圓最寬那一圈的深度
TOPH = 2.5                                 # 頂圈 (頂面下面那一圈圓滾的邊) 的厚度
NREAR = 10                                 # 扶手後段的半寬
TAPZ = 10.0                                # 從扶手頭往後幾格收到 NREAR
ZCF, ZAP = 16.0, 15.0                      # 座墊前面、底座前面 (縮在扶手後面)
YSEAT = Yat(57.6, ZCF)                     # 座墊頂面: 前緣中間在第 57 列
YDECK = Yat(64.5, ZCF)                     # 座墊底 = 底座頂: 第 64 列那條縫
YBASE = Yat(76.0, ZAP)                     # 底座下緣: 第 75 列外框
ZBJ = (42.6 - 48 - (YSEAT - 48) * CP) / SP # 座墊後緣 = 椅背內面 (原圖第 42 列那條交界) 的深度
RF = 10.0                                  # 座墊四角的圓角
TB = 10.5                                  # 椅背厚
ZMID = ZBJ - TB / 2                        # 椅背厚度的中線 (前片、後片在這裡縫起來)
ZLF, ZLR, RLEG = 10.5, -24.0, 2.5          # 前腳、後腳的深度, 腳的半寬
XLEG = (16.5, 79.5)
YG = Yat(84.0, ZLF + RLEG)                 # 地面: 前腳最前面那點落在第 83 列底

# 扶手的半寬: 原圖每一列扶手的半寬 (中心 x=18 / 80, 左右兩隻一樣、內外兩側一樣)
S_ROW = {32: 4, 33: 7, 34: 9, 35: 10, 36: 11, 37: 11, 38: 12, 39: 12, 40: 12, 41: 12, 42: 11, 43: 11, 44: 10, 45: 10, 46: 10,
         47: 11, 48: 11, 49: 11, 50: 11, 51: 11, 64: 11, 65: 11, 66: 11, 67: 11, 68: 11, 69: 10, 70: 10, 71: 9, 72: 9, 73: 9,
         74: 8, 75: 7, 76: 6, 77: 6, 78: 4, 79: 3}
S_ROW.update({r: 12 for r in range(52, 64)})
# 扶手頂面的橢圓 (原圖第 32..47 列, 每列的半寬): 頂圈的平面形狀
OVAL_W = {32: 4, 33: 7, 34: 9, 35: 10, 36: 11, 37: 11, 38: 12, 39: 12, 40: 12, 41: 12, 42: 11, 43: 11, 44: 10, 45: 10, 46: 7, 47: 4}
# 兩個橢圓的上緣 (原圖每一欄橢圓外框最上面那列): 扶手後段的頂面要躲在它後面
OVAL_TOP = {6: 38, 7: 36, 8: 35, 9: 34, 10: 34, 11: 33, 12: 33, 13: 33, 14: 32, 15: 32, 16: 32, 17: 32, 18: 32, 19: 32, 20: 32,
            21: 32, 22: 33, 23: 33, 24: 33, 25: 34, 26: 34, 27: 35, 28: 36, 29: 38}
OVAL_TOP.update({x + 62: r for x, r in OVAL_TOP.items()})


def lut_of(table, rows):
    """照表查: 原圖第 rows 列 (可以是陣列) 的值, 表裡沒有的列 = 0"""
    lut = np.zeros(140)
    for r, v in table.items(): lut[r] = v
    return lut[np.clip(np.floor(rows).astype(int), 0, 139)]


def rrect(X, Z, x0, x1, z0, z1, r):
    """平面上的圓角長方形 (X 在 x0..x1、Z 在 z0..z1, 四角半徑 r)"""
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2; hx, hz = (x1 - x0) / 2, (z1 - z0) / 2
    qx = np.abs(X - cx) - (hx - r); qz = np.abs(Z - cz) - (hz - r)
    return np.hypot(np.maximum(qx, 0), np.maximum(qz, 0)) + np.minimum(np.maximum(qx, qz), 0) - r <= 0


def arm(X, Y, Z, cx):
    """一隻扶手 (中心 x = cx): 見最上面的說明"""
    Yc = np.arange(112) + .5
    r0 = 48 + (Yc - 48) * CP + ZRIM * SP
    F = np.minimum(lut_of(S_ROW, r0), lut_of(S_ROW, r0 + .3))                   # 扶手頭每一層的半寬 = 最寬那圈投影到的原圖列的寬
    n = F[np.clip(np.floor(Y).astype(int), 0, 111)]
    t = np.clip((Z - (ZRIM - TAPZ)) / TAPZ, 0, 1)
    n = np.where(Z < ZRIM, np.minimum(n, NREAR + np.maximum(n - NREAR, 0) * t), n)  # 後段慢慢收細
    # 後段的下半部不往內收: 從後面看, 椅子下緣是一條平的線接到兩隻後腳 (不會在腳上收成尖角)
    rb = np.clip((ZRIM - TAPZ * .5 - Z) / (TAPZ * .5), 0, 1)
    n = np.where((Y <= YBASE) & (Y > YDECK), np.maximum(n, NREAR * rb), n)
    top = (Y >= YT) & (Y < YT + TOPH)
    ov = lut_of(OVAL_W, 48 + (YT - 48) * CP + Z * SP)                          # 頂面那一點落在橢圓的哪一列
    n = np.where(top, np.where(Z < TOPC, np.maximum(ov, n), ov), n)              # 頂圈 = 正面看到的橢圓 (後半段至少跟身體一樣寬)
    w = n - .5 + .01
    dx = np.abs(X - cx)
    fz = np.clip((80 - 48 - (Y - 48) * CP) / SP - ZRIM - 1.0, 0, AHW)           # 前面圓弧往前凸多少 (下半部往後彎, 才不會蓋到腳)
    cap = (Z <= ZRIM) | top | ((dx / np.maximum(w, .1)) ** 2 + ((Z - ZRIM) / np.maximum(fz, .1)) ** 2 <= 1)
    v = (dx <= w) & (n > 0) & cap & (Z >= ZREAR) & (Y >= YT) & (Z <= ZF)
    lim = np.full(96, -1e9)
    for x, r in OVAL_TOP.items(): lim[x] = r
    rr = lim[np.clip(np.floor(X).astype(int), 0, 95)]
    cut = (rr > 0) & (Z < 6) & (48 + (Y - 48) * CP + Z * SP < rr + 1.0)         # 後段頂面躲在橢圓上緣那條視線底下
    ycut = YBASE + .7 + 7 * np.clip((Z - (ZRIM - TAPZ)) / TAPZ, 0, 1)        # 後段的底跟底座一樣平 (腳之間不收成尖角), 往前慢慢接回扶手頭的圓底
    return v & ~cut & (Y <= ycut)


def back_slab(b, X, Y, Z):
    """椅背: 直立的拱形厚板; 每一欄的拱頂 = 原圖那一欄最上面那格反推回椅背中面; 邊緣 (頂、兩側) 是圓的"""
    M = np.zeros((96, 112), bool)
    for x in range(20, 76):
        r = np.nonzero(b.mask[:33, x])[0][0]
        M[x, int(math.ceil(Yat(r + .4, ZMID) - .5)):int(YBASE + 1)] = True
    d = dist_inside(M) - .5
    b.back_d = d                                                                # 拱形邊緣往內幾格 (補畫椅背的亮線用)
    rho = TB / 2
    half = np.sqrt(np.maximum(0, rho ** 2 - (rho - np.minimum(d, rho)) ** 2))
    H = half[np.clip(np.floor(X).astype(int), 0, 95), np.clip(np.floor(Y).astype(int), 0, 111)]
    return (np.abs(Z - ZMID) <= H) & (H > 0)


def valley_fill(sm, Z, Y):
    """扶手所在的欄 (x 6..30、66..92), 椅背和扶手頭之間: 沿著前後方向, 頂面比前後兩邊都低的凹谷補到兩邊較低的那一邊"""
    fill = np.zeros_like(sm)
    zs = np.nonzero((Z[0, 0, :] < ZRIM - 2) & (Z[0, 0, :] >= ZREAR - 1))[0]
    for x in list(range(6, 31)) + list(range(66, 93)):
        top = np.full(len(zs), 1e9)
        for i, z in enumerate(zs):
            ys = np.nonzero(sm[x, :int(YDECK), z])[0]
            if len(ys): top[i] = ys[0]
        occd = np.nonzero(top < 1e8)[0]
        if len(occd) < 3: continue
        top = top.copy(); top[:occd[0]] = top[occd[0]]; top[occd[-1] + 1:] = top[occd[-1]]   # 椅子前後以外的空格當成跟邊緣一樣高 (不補)
        if (top[occd[0]:occd[-1] + 1] > 1e8).any(): continue
        fwd = np.minimum.accumulate(top); bwd = np.minimum.accumulate(top[::-1])[::-1]
        want = np.maximum(fwd, bwd)
        if x in OVAL_TOP:                                                      # 補的不能高過「正面看橢圓上緣」那條視線 (第 0 格不變)
            want = np.maximum(want, np.ceil(48 + (OVAL_TOP[x] + 1.0 - 48 - Z[0, 0, zs] * SP) / CP))
        for i, z in enumerate(zs):
            if want[i] < top[i]: fill[x, int(want[i]):int(top[i]), z] = True
    return fill


def build(b):
    X, Y, Z = b.X, b.Yv, b.Z - b.Zc
    armL = arm(X, Y, Z, AXL); armR = arm(X, Y, Z, AXR)
    back = back_slab(b, X, Y, Z)
    base = (X >= 26) & (X <= 72) & (Z <= ZAP) & (Z >= ZREAR + 2) & (Y >= YDECK - 1) & (Y <= YBASE)
    corner = (X >= 26) & (X <= 72) & (Z >= ZREAR + 2) & (Z <= ZBJ + RF + 1) & (Y >= YSEAT - .5) & (Y <= YBASE) \
        & ~rrect(X, Z, 29.5, 68.5, ZBJ, 60, RF)                                 # 座墊後角跟扶手、椅背之間的圓角
    shell = armL | armR | back | base | corner
    sm = (blur3(shell, 3) > .5) | armL | armR                                   # 修圓; 扶手照設計的寬 (只准補, 不准削)
    fill = valley_fill(sm, Z, Y)                                              # 扶手後段斜面跟椅背圓邊之間的凹谷補平 (背面看不會冒出鋸齒的深色線)
    armL = armL | (fill & (X < 49)); armR = armR | (fill & (X >= 49)); sm = sm | fill
    cush = blur3(rrect(X, Z, 27.5, 70.5, ZBJ, ZCF, RF) & (Y >= YSEAT) & (Y <= YDECK), 2) > .5
    # 看不到的面先給皮革本色; zc 放在椅子最後面: 背面格子的描邊色才會取原圖椅子本身的外框, 不會取到地上的影子
    z0 = np.zeros((96, 96), bool); zc = b.Zc + ZREAR
    b.pid_armL = b.add('armL', z0, sm & armL, zc=zc, hidden=BODY)
    b.pid_armR = b.add('armR', z0, sm & armR, zc=zc, hidden=BODY)
    b.pid_back = b.add('back', z0, sm & back, zc=zc, hidden=BODY)
    b.pid_shell = b.add('shell', z0, sm, zc=zc, hidden=BODY)
    b.pid_cush = b.add('cushion', z0, cush, zc=zc, hidden=BODY)
    # 腳: 短方腳轉 45 度 (菱形), 四個面各朝一個斜角, 每一面都由「看得到它的那個斜角」補畫, 腳的內側才不會沾到皮革色
    b.pid_legs = [b.box3d((x, YG - 4.5, b.Zc + zl), (RLEG * 1.45, 9, RLEG * 1.45), yaw=45, color=LEG) for x in XLEG for zl in (ZLF, ZLR)]
    for pid in b.pid_legs[1::2]:                                                # 後腳看不到的那幾面, 描邊色取原圖前腳那裡的 (深色的腳框)
        b.parts[pid]['zc'] = b.Zc + (ZLF + ZLR) / 2
    for k, v in b.loc_out.items():                                             # 原圖畫的地面影子不是椅子的外框: 描邊色改成椅子的深色外框
        if v == SHADOW: b.loc_out[k] = OUT
    # 椅背前面、扶手那幾欄: 正面看會落在橢圓上緣外框那一列 (或更上面) 的格子挖掉。這些格子是擦邊看到的,
    # 會帶著原圖外框的深色, 轉到背面、側面時就是扶手頂後緣那幾道深色刮痕
    lim = np.full(96, -1e9)
    for x, r in OVAL_TOP.items(): lim[x] = r
    def behind_oval(X, Y, Z):
        Zr = Z - b.Zc; rr = lim[np.clip(np.floor(X).astype(int), 0, 95)]
        return (rr > 0) & (Zr > ZBJ - .5) & (Zr < 6) & (Y < YDECK) & (48 + (Y - 48) * CP + Zr * SP < rr + 1.0)
    b.carve(behind_oval)
    b.clip_to_sprite()


# ---------- 補畫的視角 ----------
TOW0 = np.array([0.0, -SP, CP])                 # 物件指向 0 度相機的方向
KEEP_T = .06                                    # 正面看得到、朝前程度 > 這個值的格子一律保留原圖顏色


def keep_front(ctx):
    """畫面上「正面那一刻就看得到、而且算朝前」的格子: 這些格子保留原圖的顏色, 補畫圖在這裡留透明
    (不然轉到 0 度時, 扶手頭圓弧兩側、頂面這些地方會被補畫的顏色改掉)"""
    b, m = ctx['b'], ctx['model']
    if not hasattr(b, '_front0'):
        b._front0 = set(key for _, _, key in b.hit_pass(b.occ, 0, m.axis, m.vshift))
    keep = np.zeros((W, W), bool)
    for sub in (1, 2):                                                          # 算圖上色時每格取 1 點和 4 點都會用到, 兩種都要護住
        for u, v, key in b.hit_pass(b.occ, ctx['deg'], m.axis, m.vshift, sub=sub):
            if key in b._front0 and float(m.N[key] @ TOW0) > KEEP_T: keep[v, u] = True
    return keep


def design(tmpl, ctx):
    """所有補畫的視角共用這一套, 顏色用立體座標決定 (各面的設計見最上面的說明)"""
    a = A(tmpl)
    b = ctx['b']; zc = b.Zc
    keep = keep_front(ctx)
    h = hits(ctx)
    up = h['N'][..., 1] < -.8
    P = (h['part'] >= 0) & ~keep
    legs = of_part(ctx, *b.pid_legs)
    arms = of_part(ctx, b.pid_armL, b.pid_armR)
    W3 = lambda fn: where3d(ctx, fn)
    paint(a, BODY, P & ~legs)                       # 皮革本色 (含朝上但正面看不到的: 扶手頂後段往下斜那塊)
    # 扶手: 頂圈、滾邊、縫、亮線
    side_ = P & arms & ~up
    # 橢圓頂面那一段 (後段往下斜的那塊不算): 頂圈、縫只畫在這段, 斜面上不畫線 (不然會變成鋸齒的刮痕)
    lim = np.full(96, 200.0)
    for x, r in OVAL_TOP.items(): lim[x] = r
    ONOV = W3(lambda X, Y, Z: 48 + (YT - 48) * CP + (Z - zc) * SP >= lim[np.clip(np.nan_to_num(np.floor(X)).astype(int), 0, 95)] + 1.0)
    outer = W3(lambda X, Y, Z: (X < AXL) | (X > AXR))
    paint(a, LITE, side_ & ONOV & W3(lambda X, Y, Z: Y < YT + TOPH))
    paint(a, SEAM, side_ & ONOV & W3(lambda X, Y, Z: np.abs(Y - (YT + TOPH + .5)) < .6))
    paint(a, SEAM, side_ & W3(lambda X, Y, Z: (np.abs(Z - (zc + ZRIM - 1.5)) < .6) & (Y > YT + TOPH + 1)))   # 扶手頭圓弧片跟側片的縫
    # 亮線只畫在 Y > 48: 再上面那段在 90/270 度會蓋住另一邊扶手底下、腳這些看不到的面, 亮色會被投影過去
    paint(a, HI, side_ & W3(lambda X, Y, Z: (X < AXL) & (np.abs(Z - (zc + ZREAR + 3.5)) < .55) & (Y > 48) & (Y < YBASE)))
    paint(a, HI, side_ & W3(lambda X, Y, Z: (X > AXR) & (np.abs(Z - (zc + ZRIM - 4.5)) < .55) & (Y > 48) & (Y < YBASE)))
    # 椅背: 前後片的縫、後片兩條直縫、亮線和反光
    bk = P & of_part(ctx, b.pid_back)
    paint(a, SEAM, bk & W3(lambda X, Y, Z: np.abs(Z - (zc + ZMID)) < .6))
    d = b.back_d
    def dd(X, Y, Z):
        xi = np.clip(np.nan_to_num(np.floor(X)).astype(int), 0, 95); yi = np.clip(np.nan_to_num(np.floor(Y)).astype(int), 0, 111)
        return d[xi, yi]
    panel = bk & W3(lambda X, Y, Z: (Z < zc + ZMID - 1) & (Y < YDECK) & (dd(X, Y, Z) > 2.5))
    for xs in (37.5, 59.5):
        paint(a, SEAM, panel & W3(lambda X, Y, Z, xs=xs: np.abs(X - xs) < .55))
    paint(a, HI, panel & W3(lambda X, Y, Z: (np.abs(dd(X, Y, Z) - 6.5) < .55) & (X > 50) & (Y < 42)))
    paint(a, SPEC, panel & W3(lambda X, Y, Z: (np.abs(dd(X, Y, Z) - 6.5) < .55) & (X > 61) & (X < 64)))
    # 底座那條橫縫 (背面)
    paint(a, SEAM, P & ~up & ~legs & facing(ctx, (0, 0, -1), .5) & W3(lambda X, Y, Z: (np.abs(Y - (YDECK + .5)) < .6) & (Z < zc + ZBJ)))
    paint(a, LEG, legs)
    a[keep, 3] = 0
    # 扶手頂面 + 頂圈、座墊頂面: 斜角、側面時不留正面投影 (台階狀的面投影過來會變成雜點)。
    # 頂面最上面那層: 用平面位置直接查原圖的花樣 (每一點照固定高度投影回原圖); 那層的外緣格 = 滾邊; 頂圈其餘 = 亮橘色。第 0 格這些格子仍是原圖
    if ctx['deg'] % 360 != 0:
        occ = b.occ; ok = h['part'] >= 0
        xi = np.clip(np.nan_to_num(np.floor(h['X'])).astype(int), 1, occ.shape[0] - 2)
        yi = np.clip(np.nan_to_num(np.floor(h['Y'])).astype(int), 1, occ.shape[1] - 2)
        zi = np.clip(np.nan_to_num(np.floor(h['Z'])).astype(int), 1, occ.shape[2] - 2)
        # 頂面的花樣照平面位置查原圖 (同心的一圈圈: 亮邊、深色內橢圓、一道反光); 原圖外框那圈 = 亮邊, 不畫深色線 (描邊交給算圖)
        layer = ok & arms & ONOV & W3(lambda X, Y, Z: Y < YT + 1)
        ring = ok & arms & ONOV & W3(lambda X, Y, Z: (Y >= YT + 1) & (Y < YT + TOPH + 1))
        paint(a, BODY, ok & arms & ~ONOV & W3(lambda X, Y, Z: Y < YT + 8))   # 後段斜面: 正面那一刻是擦邊看到的 (會帶到橢圓外框的深色), 轉開後一律皮革本色
        paint(a, LITE, ring)
        paint(a, SEAM, ok & arms & ~up & ONOV & W3(lambda X, Y, Z: np.abs(Y - (YT + TOPH + .5)) < .6))
        edge = np.zeros_like(layer)
        cushtop = ok & of_part(ctx, b.pid_cush) & up
        for msk, yy in ((layer & ~edge, YT + .01), (cushtop, YSEAT + .01)):
            for v, u in zip(*np.nonzero(msk)):
                c = sprite_at(ctx, h['X'][v, u], yy, h['Z'][v, u])
                a[v, u] = H(LITE if c in (None, OUT, SHADOW) else c)
    return IMG(a)


VIEWS = {d: design for d in (45, 90, 135, 180, 225, 270, 315)}
