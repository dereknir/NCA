"""直立式鋼琴 (debbie) — 立體轉盤規格。方的
原圖是正面平視畫的直立鋼琴 + 右邊一張梯背木椅。相機往下看 16°, 頂蓋那 4 列 (第 18..21 列) = 從上面看到的頂面。
全部用真的盒子 (b.add / box3d) 做, 最後 clip_to_sprite(grow=1) 修邊。立體座標 X 就是原圖的欄 (沒有斜畫)。

鋼琴 (寬 66、上半身深 14、鍵盤處深 25、高 70):
- 頂蓋: x7..71, 從背面 (離轉軸 -14) 到前面 +1 (往前凸 1 格), 約 3 格厚。頂面 = 原圖第 18..21 列的深色木頭。
- 蕾絲巾: 原圖第 22..29 列的白色扇形垂邊, 做成貼在上半身正面前 1 格的 2 格厚布 (只拿白/灰那幾色的格子, 扇形縫照原圖);
  左右兩端 (x6、x72) 各有一片從頂蓋邊垂下來的蕾絲, 整個深度都有, 下緣是一排灰色扇形。背面不垂 (靠牆那側)。
- 上半身: x8..69, 深 16 (-16..0)。正面 = 原圖譜架板。
- 鍵盤架: x4..73, 從上半身正面往前凸 11 格 (0..+11)。頂面 = 原圖第 52..54 列的白鍵/黑鍵 (側面看時整排鍵面是一條往後縮的白帶), 正面 = 第 55..61 列的鍵蓋前緣和橫木;
  上面靠後一條擋板 (第 50..51 列, 深 4 格, 打開的琴蓋收在鍵的後段上)。黑鍵比白鍵高 1 格 (原圖黑鍵那 15 欄, 從擋板前到離前緣 2 格),
  兩端的頰木 (x4..5、x72..73) 深色木頭、整個鍵盤深度, 頂面前高後低 (每個深度都剛好落在原圖第 50 列, 前緣比鍵面高 5 格)。
  側面 16° 往下看時, 66 格長的鍵面本來會疊成一條 ~16 格高的白塊; 凸起的黑鍵 + 擋板 + 近端頰木把它擋掉, 只剩兩組黑鍵間空隙的短白線。
- 下半身: x8..69, 深 17 (-14..+3), 比上半身往前凸 3 格 (腳踏板在前面), 兩個踏板從正面凸出 4 格。
- 前腳: 兩根方柱 (x6..9、x68..71) 從鍵盤架底撐到地, 在鍵盤架前緣下面, 比鍵盤前緣退 1 格 (+3..+10)。
- 兩側: 深色木頭側板, 上半身/鍵盤架/下半身交界各有一條深色接縫, 側板中間一個淡一點的內框 (跟正面譜架框同一種做法)。
- 背面: 平的木板, 外圈深色框, 三條橫檔 (上、中、下, 淡木色) + 四根直的背柱, 底下一條踢腳線。沒有字、沒有標誌。
椅子 (梯背椅, 寬 18、深 12、座高 24):
- 放在鍵盤右邊、比鋼琴前緣再往前 (+5..+17), 面朝鏡頭; 地面跟鋼琴同一個平面。
- 四隻腳: 前兩隻 (原圖 x77..79、x90..92) 撐到座面; 後兩隻往上長成椅背柱 (第 39 列頂), 中間兩條橫木 (第 44、51..52 列)。
- 座面: 原圖第 62..65 列那塊, 立體是 18×12 的板子 (保留它, 第 0 格座面後半在第 60..61 列多出約 24 格, 是真實深度的代價)。
- 前面一條橫撐 (第 78 列), 後面一條橫撐 (比較低, 正面時被前橫撐蓋住), 兩側各一條。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=16, smooth=2)

WOOD, DARK, LIGHT, LACE, LACE2, LACE3, BLK, MID = '#3a3632', '#141210', '#5a554e', '#f2eee6', '#9a948a', '#bcb6aa', '#1e1c1a', '#7a746a'
ZB = -14          # 鋼琴背面 (離轉軸)
ZU = 0            # 上半身正面
ZK = 11           # 鍵盤架前緣
ZL = 3            # 下半身正面
CF, CB = 17, 5    # 椅子前緣、後緣
GEO = {}


def build(b):
    Zc = b.Zc
    X, Yv, Z = b.X, b.Yv, b.Z
    Ya = lambda row, zo: b.P(0, row, zo)[1]           # 原圖第 row 列、深度 zo → 立體 Y
    def B(x0, x1, y0, y1, z0, z1):
        return (X >= x0) & (X < x1) & (Yv >= y0) & (Yv < y1) & (Z >= Zc + z0) & (Z < Zc + z1)
    none = np.zeros(b.mask.shape, bool)
    floor = 87.0                                       # 地面 (前腳前緣底 = 第 87 列下緣)
    lid_t = Ya(18, ZB); lid_b = lid_t + 3
    keyb_t = Ya(55, ZK)                                # 鍵面 (前緣在第 55 列上緣)
    keyb_b = Ya(62, ZK)                                # 鍵盤架底
    GEO.update(floor=floor, lid_t=lid_t, lid_b=lid_b, keyb_t=keyb_t, keyb_b=keyb_b, Zc=Zc)

    def side_back(X_, Y_, Z_, n):
        """鋼琴本體: 朝前、朝上交給原圖; 背面、側面、底面照設計"""
        if n[2] > .4 or n[1] < -.5: return None
        if n[1] > .5: return DARK
        if n[2] < -.5:                                 # 背板
            if X_ < 9 or X_ > 69 or Y_ < lid_b + 1 or Y_ > floor - 1.5: return DARK
            for r in (lid_b + 6, keyb_t, floor - 9):   # 三條橫檔
                if abs(Y_ - r) < 1.6: return DARK if abs(Y_ - r) > 1.0 else LIGHT
            for cx in (19.5, 32.5, 45.5, 58.5):        # 四根背柱
                if abs(X_ - cx) < 2.0: return DARK if abs(X_ - cx) > 1.3 else LIGHT
            return WOOD
        # 側面
        if abs(Y_ - lid_b) < .6 or abs(Y_ - keyb_t) < .6 or abs(Y_ - keyb_b) < .6: return DARK
        if Y_ > floor - 1.5: return DARK
        zz = Z_ - Zc
        if lid_b + 3 < Y_ < keyb_t - 3 and ZB + 3 < zz < ZU - 3:     # 上半身側板內框
            if (abs(Y_ - (lid_b + 3.5)) < .6 or abs(Y_ - (keyb_t - 3.5)) < .6 or abs(zz - (ZB + 3.5)) < .6 or abs(zz - (ZU - 3.5)) < .6):
                return LIGHT
        if keyb_b + 3 < Y_ < floor - 4 and ZB + 3 < zz < ZL - 3:     # 下半身側板內框
            if (abs(Y_ - (keyb_b + 3.5)) < .6 or abs(Y_ - (floor - 4.5)) < .6 or abs(zz - (ZB + 3.5)) < .6 or abs(zz - (ZL - 3.5)) < .6):
                return LIGHT
        return WOOD

    def lace_side(X_, Y_, Z_, n):
        if n[2] > .4 or n[1] < -.5: return None
        zz = Z_ - Zc
        edge = lid_b + 4.5 + 1.2 * abs(math.sin((zz + 16) * math.pi / 8))
        return LACE2 if Y_ > edge - 1 else LACE

    # 蕾絲巾: 正面垂邊 (原圖白/灰那幾格), 在上半身正面前 1 格
    lace_m = b.take((6, 22, 72, 29), {LACE, LACE2, LACE3})
    xs, ys = b.to_spr(X, Yv, Z)
    xi, yi = np.floor(xs).astype(int), np.floor(ys).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    lv = np.zeros(X.shape, bool); lv[ok] = lace_m[yi[ok], xi[ok]]
    lv &= (Z >= Zc + ZU) & (Z < Zc + ZU + 2) & (Yv >= lid_b - 1)
    b.lace = b.add('lace', lace_m, lv, zc=Zc + ZU + 1, hidden=('plain', LACE))
    # 兩端垂下來的蕾絲 (下緣扇形)
    sv = np.zeros(X.shape, bool)
    for x0 in (6, 72):
        sv |= B(x0, x0 + 1, lid_b if x0 == 6 else lid_t, 200, ZB + 1, ZU + 2)
    zz = Z - Zc
    sv &= Yv < lid_b + 4.5 + 1.2 * np.abs(np.sin((zz + 16) * np.pi / 8))
    b.lace_s = b.add('lace_side', none, sv, zc=Zc, hidden=lace_side)
    # 頂蓋
    b.lid = b.add('lid', none, B(6, 72, lid_t, lid_b, ZB, ZU + 1), zc=Zc, hidden=side_back)
    # 鍵盤架: 擋板、鍵面、頰木
    b.rail = b.add('rail', none, B(6, 72, Ya(50, ZU + 2), keyb_t + 1, ZU, ZU + 4), zc=Zc, hidden=side_back)
    # 頰木: 鍵盤兩端的深色木塊, 從鍵床到比鍵面高 5 格 (前緣頂 = 原圖第 50 列), 整個鍵盤深度都有, 側面看把近端的鍵面擋住
    # 頂面跟著深度斜: 每個深度的頂都剛好落在原圖第 50 列 (前高後低, 前緣比鍵面高 5 格、後端高 2 格)
    ch_v = (B(4, 6, 0, Ya(56, ZK), ZU, ZK) | B(72, 74, 0, Ya(56, ZK), ZU, ZK)) & (Yv >= b.P(0, 50, 0)[1] + (Ya(50, ZK) - Ya(50, 0)) * (Z - Zc) / ZK)
    b.cheek = b.add('cheek', none, ch_v, zc=Zc, hidden=side_back)
    b.keys = b.add('keybed', none, B(6, 72, keyb_t, keyb_b, ZU, ZK), zc=Zc, hidden=side_back)
    # 黑鍵: 比白鍵高 1 格 (原圖第 52..54 列的黑鍵那幾欄), 從離擋板 2 格到離前緣 3 格 (頂面剛好落在原圖的黑鍵格); 側面低角度看時, 凸起的黑鍵把後面的白鍵面擋掉大半
    bk = np.zeros(X.shape, bool)
    for kx in (9, 12, 18, 21, 24, 30, 33, 39, 42, 45, 51, 54, 60, 63, 66):
        bk |= B(kx, kx + 1, keyb_t - 1, keyb_t, ZU + 4, ZK - 2)
    b.bkeys = b.add('blackkeys', none, bk, zc=Zc, hidden=('plain', BLK))
    # 踏板
    b.pedal = b.add('pedal', none, B(32, 36, Ya(82.3, ZL + 2), Ya(85, ZL + 2), ZL, ZL + 2) | B(41, 45, Ya(82.3, ZL + 2), Ya(85, ZL + 2), ZL, ZL + 2),
                    zc=Zc, hidden=('plain', LIGHT))
    # 前腳
    b.legs = b.add('legs', none, B(6, 10, keyb_b - 1, floor, ZL, ZK - 1) | B(68, 72, keyb_b - 1, floor, ZL, ZK - 1), zc=Zc, hidden=('plain', DARK))
    # 本體 (上半身 + 下半身)
    body = B(8, 70, lid_b, keyb_t + 1, ZB, ZU) | B(8, 70, keyb_t, floor, ZB, ZL)
    b.body = b.add('body', none, body, zc=Zc, hidden=side_back)
    for p in (b.lid, b.rail, b.cheek, b.keys, b.body):
        b.set_outline(p, DARK)

    # ---- 椅子 ----
    cfl = floor
    seat_t, seat_b = Ya(63, CF), Ya(66, CF)
    ch = np.zeros(X.shape, bool)
    for lx in (77, 90):                                                    # 前腳
        ch |= B(lx, lx + 3, seat_b - 1, cfl, CF - 3, CF)
    for lx in (77, 90):                                                    # 後腳 (座面以下)
        ch |= B(lx, lx + 3, seat_b - 1, cfl, CB, CB + 3)
    jog = Ya(53, CB + 3)                                                   # 椅背柱在下橫木以下往外偏 1 格 (原圖那樣)
    for lx in (78, 91):                                                    # 椅背柱 (座面以上)
        ch |= B(lx, lx + 3, Ya(39, CB), jog, CB, CB + 3)
    for lx in (77, 90):
        ch |= B(lx, lx + 3, jog - 1, seat_b, CB, CB + 3)
    ch |= B(81, 91, Ya(44, CB + 2), Ya(45, CB + 2), CB + 1, CB + 2)          # 上橫木
    ch |= B(80, 91, Ya(51, CB + 2), Ya(53, CB + 2), CB + 1, CB + 2)          # 下橫木
    ch |= B(80, 90, Ya(78, CF - 1), Ya(79, CF - 1), CF - 2, CF - 1)          # 前橫撐
    ch |= B(80, 90, Ya(78, CB + 2), Ya(79, CB + 2), CB + 1, CB + 2)          # 後橫撐 (低一點)
    for lx in (78, 91):                                                    # 兩側橫撐
        ch |= B(lx, lx + 1, Ya(72, CF), Ya(73, CF), CB + 3, CF - 3)
    b.chair = b.add('chair', none, ch, zc=Zc + (CF + CB) / 2, hidden=lambda X_, Y_, Z_, n: None if (n[2] > .4 or n[1] < -.5) else DARK)
    seat = B(76, 94, seat_t, seat_b, CB, CF)
    b.seat = b.add('seat', none, seat, zc=Zc + CF,
                   hidden=lambda X_, Y_, Z_, n: None if (n[2] > .4 or n[1] < -.5) else (DARK if n[1] > .5 or abs(Y_ - seat_t - .5) < .6 else WOOD))
    b.set_outline(b.chair, DARK); b.set_outline(b.seat, DARK)
    b.dropped = b.clip_to_sprite(grow=1, keep=(b.seat, b.lace, b.lace_s, b.cheek))
    b.dropped += b.clip_to_sprite(grow=0, keep=tuple(i for i in range(len(b.parts)) if i not in (b.lace, b.lace_s)))
    print('修邊挖掉', b.dropped)
