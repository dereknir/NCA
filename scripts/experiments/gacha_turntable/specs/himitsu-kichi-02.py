"""刺蝟 (秘密基地) — 立體轉盤規格。複雜的 (一隻真的小刺蝟)
實體: 一隻圓滾滾、縮成一團的小刺蝟, 側面朝鏡頭 (原圖是側面像), 頭朝右 (+X), 四隻小腳踩在地上。
- 大小: 身體長約 50 格 (原圖 x 13..62)、高約 37 格、寬 (Z) 約 32 格; 圓圓的蛋形, 比長度窄一點。
- 身體 (刺): 大橢球 + 右上一顆「肩膀」橢球 (原圖頭上方鼓起來的刺冠)。整片是原圖的刺紋 ——
  上半 (原圖 40..51 列) 棕色帶黃褐色刺尖的格點, 下半 (52..72 列) 棕 + 深棕交錯。
  每一面都用同一套刺紋 (依高度選列; 朝前後的面用 X、朝左右的面用 Z 當橫向座標, 4 格一循環), 近側、遠側、屁股、頭頂都是刺, 沒有臉。
  頂上的小刺: 原圖上緣那一排刺的輪廓, 繞著身體的長軸轉到兩邊 ±45°, 沿圓周 4 格一撮, 所以轉到 90/270 時頭頂也是一排刺;
  中線那一片 (±1.5 格) 保留原圖的刺 (含左端那幾根)。
- 頭: 一顆往前收尖的圓錐 (刺蝟的尖臉)。側面 (XY) 就是原圖那張圓臉 (中心 x64 y62.8、半徑 12.8×10.6);
  寬 (Z) 從後腦 ±12.5 格往鼻尖線性收窄, 最前面 x71.5..76.6 那一小段再圓圓地收起來 (鼻吻是圓頭, 不是一條稜線), 截面上下是圓角。
  後半截藏在身體和肩膀的刺裡, 頭頂到後腦是刺。
  顏色: 原圖圓臉沿 Z 直直投影到頭的每一面 —— 兩邊臉頰各是一張圓臉 (奶油內圈、黃褐色圈、米色外圈、眼睛、粉紅腮紅),
  因為臉往前收, 眼睛落在往前斜的面上, 從 270° 正面看是鼻吻兩側各一隻眼、各一團腮紅, 中間是米色鼻吻和黑鼻頭。
  鼻吻 (x ≥ 71) 一整片米色; 原圖外框的深棕不做到立體上 (算圖會描)。遠側那隻眼睛的白色亮點改黑, 正面看兩隻眼一樣。
  頭、鼻吻、腳用很淡的自發光 (0.12): 轉到背光那面只暗一階, 米色不會掉進偏紫的灰。
- 屁股 (90° 看到的, −X 端): 全是刺紋, 沒有臉、沒有眼睛。
- 腳: 四隻米色小短腳 (小橢球, 一樣淡淡自發光), 近側兩隻 = 原圖的兩隻腳; 遠側兩隻在同樣的 X、同一個地面, 往後 14 格, 0° 時被擋住。
- 肚子底下 (朝下的面): 米色軟毛。
- 補縫: 原圖輪廓裡身體、頭沒蓋到的邊角 (身體左下、臉左下) 用一塊前後 ±8、不超出放大一圈橢球的厚片補上, 只露邊。
做法: 全部用立體零件; 每個零件的 hidden 是函式, 照立體位置和朝向給顏色 (0° 看得到的格子照樣是原圖)。最後 clip_to_sprite 修邊。
補畫 90/180/270 (design): 每一格照零件的設計函式重塗 —— 0° 時落在輪廓邊上的格子帶著原圖外框的深棕色,
不重塗的話轉到臉前面、屁股會是一條條棕線。頭上方的刺冠 (X > 46、原圖 53 列以上) 不重塗, 保留原圖的刺, 第 0 格才不會變。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=14, smooth=4, keep=0.45)   # keep 0.45: 鼻吻稜線那排 (第 0 格是外框) 交給 270° 補畫, 正面看中間才不會有一條棕線

cA, cB, cC, cD, cE, cF, cPK = '#7a5038', '#3a2a1a', '#c8a878', '#f4ecd8', '#e8d8b8', '#15161b', '#f0a0d0'

BCX, BCY, BRX, BRY, BRZ = 36.5, 55.0, 23.5, 18.8, 16.0         # 身體 (原圖座標的中心、半徑)
HCX, HCY, HRX, HRY, HRZ = 64.0, 62.8, 12.8, 10.6, 12.0          # 頭 (原圖圓臉的中心、半徑)
HW, TAPER_X, NOSE_X = 12.5, 58.0, 80.0
CAP_X, CAP_END = 71.5, 76.6                                       # 鼻吻前端那一小段圓頭                           # 頭的寬 (Z 半徑)、從哪裡開始往鼻尖收


def build(b):
    Zc = b.Zc
    spr = b.a
    def sc(x, y):
        x, y = int(math.floor(x)), int(math.floor(y))
        if 0 <= x < 96 and 0 <= y < 96 and spr[y, x, 3]: return '#%02x%02x%02x' % tuple(spr[y, x, :3])
        return None

    def row_of(Y):
        return b.y0 + (Y - b.y0) * b.cp

    def spine(row, col):
        """刺紋: 照原圖身體中間 (x 36..39) 那一段, 依列、依橫向座標 (4 格一循環) 取色"""
        r = int(math.floor(row))
        if r < 40: r = 40 + (r % 2)                                         # 頭頂往上: 沿用上半的淺刺尖格點
        if r > 72: return cE                                                 # 肚子下緣: 軟毛
        c = sc(36 + (int(math.floor(col)) - 36) % 4, r)
        return c if c in (cA, cB, cC) else cA

    def body_col(X, Y, Z, n):
        if n[1] > 0.75: return cE                                            # 肚子底下的軟毛
        row = row_of(Y)
        col = X if abs(n[2]) >= abs(n[0]) else Z + 7
        return spine(row, col)

    def head_col(X, Y, Z, n):
        """頭: 原圖那張圓臉沿 Z 直直投影到頭的每一面 (近側、遠側臉頰一樣, 動物左右對稱),
        所以眼睛、腮紅只落在兩邊臉頰上, 鼻吻往前收尖的斜面帶著外圈的米色和黃褐色圈"""
        row = row_of(Y)
        if row < HCY - 7.5 and n[0] < 0.6 and X < HCX + 4: return spine(row, X)   # 頭頂到後腦: 刺
        if X >= 71: return cE                                                # 鼻吻: 一整片米色 (黃褐色圈只在臉頰上, 正面看才不會在中間多幾條線)
        c = sc(X, row)
        if c == '#ffffff' and Z < Zc: return cF                              # 遠側的眼睛: 正面看只剩一格寬, 跟近側一樣用黑的
        return c if c in (cD, cE, cC, cF, cPK, '#ffffff') else cE            # 深棕外框 → 米色 (外框交給算圖描)

    # 身體
    P0 = b.P(BCX, BCY, 0)
    body = ((b.X - P0[0]) / BRX) ** 2 + ((b.Yv - P0[1]) / BRY) ** 2 + ((b.Z - Zc) / BRZ) ** 2 <= 1
    S0 = b.P(53, 46, 0)                                                    # 肩膀: 身體右上那一塊鼓起來的刺 (原圖頭上方的刺冠)
    body |= ((b.X - S0[0]) / 14.0) ** 2 + ((b.Yv - S0[1]) / 12.0) ** 2 + ((b.Z - Zc) / 12.5) ** 2 <= 1
    # 頂上的刺冠: 原圖輪廓頂上的突起, 往兩邊延伸 (深度跟著放大一圈的橢球)
    sx_, sy_ = b.to_spr(b.X, b.Yv, Zc * np.ones_like(b.Z))
    xi, yi = np.floor(sx_).astype(int), np.floor(sy_).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    inm = np.zeros(b.X.shape, bool); inm[ok] = b.mask[yi[ok], xi[ok]]
    big = ((b.X - P0[0]) / (BRX + 4.5)) ** 2 + ((b.Yv - P0[1]) / (BRY + 4.5)) ** 2 + ((b.Z - Zc) / (BRZ + 4)) ** 2 <= 1
    # 把原圖上緣那一圈刺的輪廓, 繞著身體的長軸 (X) 轉一圈: 每一格量它離長軸多遠, 對回原圖正上方那條輪廓
    dy, dz = b.Yv - P0[1], (b.Z - Zc) * BRY / BRZ
    rr = np.sqrt(dy * dy + dz * dz)
    ang = np.arctan2(dz, -dy)                                               # 0 = 正上方, ±90° = 兩側
    ry_ = np.floor(BCY - rr * b.cp).astype(int)
    xi2 = np.clip(np.floor(b.X).astype(int), 0, 95)
    okr = (ry_ >= 0) & (ry_ < 96)
    onm = np.zeros(b.X.shape, bool); onm[okr] = b.mask[ry_[okr], xi2[okr]]
    arc = ang * rr
    tuft = (np.floor((arc + 2.0) / 4.0) % 2 == 0)                          # 一撮一撮 (沿著圓周 4 格一撮、4 格空)
    crown = (onm & ~body & big & tuft & (np.abs(ang) < math.radians(45)) & (ry_ <= 42) & (b.X > 22) & (b.X < 58)) | (inm & ~body & big & (np.abs(b.Z - Zc) <= 1.5) & (sy_ < BCY) & (sx_ < 60))
    b.body = b.add('body', np.zeros((96, 96), bool), body | crown, zc=Zc, hidden=body_col)
    # 頭 + 鼻吻 + 鼻頭
    H0 = b.P(HCX, HCY, 0)
    # 頭是一顆往前收尖的圓錐: 側面 (XY) 照原圖的圓臉, 寬 (Z) 從後腦 HW 格往鼻尖線性收到 1.5 格, 截面是圓角
    q = ((b.X - H0[0]) / HRX) ** 2 + ((b.Yv - H0[1]) / HRY) ** 2
    hy = HRY * np.sqrt(np.clip(1 - ((b.X - H0[0]) / HRX) ** 2, 1e-3, 1))      # 這個 X 的圓臉半高
    cap = np.sqrt(np.clip((CAP_END - b.X) / (CAP_END - CAP_X), 0.04, 1.0))     # 鼻吻前端: 圓圓收起來 (不是一條稜線)
    wz = np.minimum(HW * np.clip((NOSE_X - b.X) / (NOSE_X - TAPER_X), 0.1, 1.0) * cap,
                    HW * 1.25 * np.sqrt(np.clip(1 - ((b.X - H0[0] + 3) / (HRX + 3)) ** 2, 0, 1)))
    head = (q <= 1) & (np.abs(b.Z - Zc) <= wz * np.power(np.clip(1 - ((b.Yv - H0[1]) / hy) ** 2, 0, 1), 0.35))
    b.head = b.add('head', np.zeros((96, 96), bool), head, zc=Zc, hidden=head_col)
    b.set_glow(b.head, 0.12)
    b.set_outline(b.head, cA)                                               # 外框 = 原圖圓臉那圈深棕                                                # 淡淡的自發光: 轉開時只暗一階, 奶油色不會變灰
    b.snout = b.cyl3d(b.P(72, 64.5, 0), b.P(76.5, 64.8, 0), 2.2, r1=1.2, hidden=lambda X, Y, Z, n: cE)
    b.set_glow(b.snout, 0.12)
    b.nose = b.sphere3d(b.P(77.2, 64.9, 0), 1.2, cF)
    # 四隻腳
    for fx in (34.5, 54.5):
        X_, Y_, _ = b.P(fx, 75.0, 7.0)
        for zo in (7.0, -7.0):                                              # 四隻腳踩在同一個地面上
            b.set_glow(b.ellipsoid3d((X_, Y_, Zc + zo), (3.2, 2.6, 3.0), color=cE), 0.12)
    # 補縫: 原圖輪廓裡沒被身體、頭蓋到的邊角 (身體左下、臉左下), 用一塊前後 ±6 的厚片補上 (藏在身體裡, 只露邊)
    bigh = ((b.X - H0[0]) / (HRX + 3)) ** 2 + ((b.Yv - H0[1]) / (HRY + 3)) ** 2 + ((b.Z - Zc) / HRZ) ** 2 <= 1
    fill = inm & (big | bigh) & (np.abs(b.Z - Zc) <= 8) & (b.X < H0[0]) & (sy_ >= 50)
    def in_face(X, Y):
        return ((X - HCX) / HRX) ** 2 + ((row_of(Y) - HCY) / HRY) ** 2 <= 1.1
    b.fill = b.add('fill', np.zeros((96, 96), bool), fill, zc=Zc, hidden=lambda X, Y, Z, n: head_col(X, Y, Z, n) if in_face(X, Y) else body_col(X, Y, Z, n))
    b.dropped = b.clip_to_sprite(grow=0)


def design(tmpl, ctx):
    """90 / 180 / 270: 每一格都照零件的設計色重塗 (0° 時落在輪廓邊上的格子帶著原圖的外框色, 轉到屁股、臉前面會變成一條條棕線)"""
    a = A(tmpl); b = ctx['b']; h = hits(ctx)
    vs, us = np.nonzero(h['part'] >= 0)
    for v, u in zip(vs, us):
        X_, Y_ = h['X'][v, u], h['Y'][v, u]
        if X_ > 46 and b.y0 + (Y_ - b.y0) * b.cp < 53 and h['part'][v, u] in (b.body, b.fill): continue   # 頭上方的刺冠: 維持原本 (原圖) 的上色
        p = b.parts[h['part'][v, u]]; hid = p['hidden']
        c = hid(h['X'][v, u], h['Y'][v, u], h['Z'][v, u], h['N'][v, u]) if callable(hid) else (hid[1] if isinstance(hid, tuple) else None)
        if c: a[v, u] = H(c)
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: design, 180: design, 270: design}
