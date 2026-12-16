"""內衣 (真白) — 立體轉盤規格。有罩杯深度的模杯內衣

實體: 一件純白模杯內衣, 自己立在地上 (模杯撐得住形狀), 寬約 72 格、高 52 格 (含肩帶)。
- 下圍 (原圖第 55..62 列的寬帶): 3 格厚的帶子, 俯看是半個橢圓 (左右半寬 36.5, 往前 10),
  正中最前、兩端往後彎到轉軸那個深度 (像圍在身上, 後面那半圈打開)。外面、裡面都是米白 #e8e4dc,
  側面上下緣一條灰線; 兩端 4 格是背扣布片 (稍深的 #d8d4cc); 裡面正中一張無字白色洗標。
  下緣一排花邊小點 (原圖第 64 列每 4 欄一點) 沿著帶子的弧線排, 跟原圖一樣離帶子一列 (正面那一列空著, 補了會多出格子)。
- 兩個罩杯: 坐在下圍上、跟著下圍的弧度往前鼓。鼓起高度照「離罩杯輪廓多遠」算 (中間最凸, 約 8 格),
  所以 90°/270° 是一個前凸的圓弧側影, 不再是一條線。罩杯是實心的: 背面是一片跟著下圍弧度的內襯 (#e8e4dc, 素面),
  側邊是白布 #f6f4ef 加稀疏白點 (同原圖的點), 內襯和外布交界一圈灰線。
  (試過中空的碗狀殼, 背面的凹面階梯在算圖下全是雜斑, 改成實心。)
- 中心片 (兩杯之間的小方塊 #d8d4cc): 貼在下圍正前方。
- 肩帶: 一格粗的灰線 (wire), 每列量原圖灰線的位置, 從杯頂往上、同時往後斜 (上端在轉軸前 2 格), 側面看是往後傾的斜線。
  6 連通的線在斜的地方會多一格, 第 0 格多出來的格子幾乎都是這個 (細線粗一格)。
- 相機 phi=0: 原圖是正面平視; 下圍是彎的, 有俯角時每一欄前緣的深度不同, 投影會跟原圖差半列, 平視就沒有這個問題。
- smooth=6, 下圍、罩杯 set_light('own'): 彎面的亮暗不會一欄一欄跳。
"""
import math
import numpy as np
from parts import *
from paintkit import *
from engine import dist_inside

KW = dict(phi=0, smooth=6)

OUT, BAND, FAB, DOT, GORE = '#8a93a3', '#e8e4dc', '#f6f4ef', '#ffffff', '#d8d4cc'
CX, A, BZ = 48.0, 36.5, 10.0          # BZ: 正前方那層格子的投影剛好對齊整列 (9.5·sin6° ≈ 1)          # 下圍的橢圓: 中心欄、左右半寬、往前多少
H = 8.0                              # 罩杯最凸幾格


def zband(b, X):
    """下圍外面在欄 X 的深度 (絕對 Z)"""
    t = np.clip((X - CX) / A, -1, 1)
    return b.Zc + BZ * np.sqrt(np.maximum(0, 1 - t * t))


def build(b):
    X, Y, Z = b.X, b.Yv, b.Z
    sx, sy = b.to_spr(X, Y, Z)
    xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    xi, yi = np.clip(xi, 0, 95), np.clip(yi, 0, 95)
    Ytop = b.P(CX, 55, BZ)[1]; Ybot = b.P(CX, 63, BZ)[1]

    # ---- 下圍: 半橢圓的帶子 (外面半徑 A,BZ; 裡面少 2 格)
    e_out = ((X - CX) / A) ** 2 + ((Z - b.Zc) / BZ) ** 2
    e_in = ((X - CX) / (A - 3)) ** 2 + ((Z - b.Zc) / (BZ - 3)) ** 2
    shell = (e_out <= 1) & (e_in > 1) & (Z >= b.Zc - 1)
    rows = ((Y >= Ytop) & (Y < Ybot)) | (ok & (sy >= 55) & (sy < 63) & (Y >= Ytop - 2))
    band = shell & rows
    # 花邊點: 第 64 列, 欄 %4 == 2, 只取帶子最外那層
    e_o2 = ((X - CX) / (A - 1.2)) ** 2 + ((Z - b.Zc) / (BZ - 1.2)) ** 2
    pic = (e_out <= 1) & (e_o2 > 1) & (Z >= b.Zc - 1) & ok & (sy >= 64) & (sy < 65) & (xi % 4 == 2)
    # 中心片
    zb = zband(b, X)
    gore = ok & (sx >= 44) & (sx < 49) & (sy >= 50) & (sy < 55) & (Z >= zb - 2) & (Z < zb + 1)

    # ---- 罩杯: 原圖罩杯輪廓, 離輪廓越遠越凸
    cm = np.zeros((96, 96), bool)
    cm[30:55, :] = b.mask[30:55, :]
    cm[50:55, 44:49] = False
    cm[30, :] &= True
    d = dist_inside(cm)
    h = H * (1 - (1 - np.minimum(d / 9.0, 1)) ** 2)
    h = np.where(cm, np.maximum(h, 1.0), 0)
    hv = np.where(ok, h[yi, xi], 0)
    inc = ok & cm[yi, xi]
    zf = zb - 0.5 + hv                     # 罩杯外面
    cup = inc & (Z < zf) & (Z >= zb - 3)        # 實心: 背面是一片跟著下圍弧度的內襯

    def band_col(X_, Y_, Z_, n):
        if n[2] > 0.6 and Z_ > b.Zc + BZ - 4: return None          # 正前方: 照原圖
        side = abs(n[1]) < 0.5                                       # 不是頂面、底面
        if side and (Y_ < Ytop + 1 or Y_ > Ybot - 1): return OUT    # 上下緣的線
        dx = X_ - CX
        if abs(dx) > A - 4: return GORE
        if n[2] < -0.5 and abs(dx) < 3 and Ytop + 2 < Y_ < Ytop + 6: return DOT    # 內側中間一張洗標 (無字)                              # 背扣的布片 (兩端, 稍深的米色)
        return BAND

    def cup_col(X_, Y_, Z_, n):
        i, j, k = int(X_), int(Y_), int(Z_)
        if n[2] < -0.5: return BAND                                  # 背面內襯
        if Z_ < zb[i, j, k] - 1.5: return OUT if abs(n[2]) < 0.5 else BAND   # 內襯跟外布接縫 (杯緣一圈線)
        if n[2] > 0.6: return None
        if int(Y_) % 5 == 0 and int(X_ + Z_ + 2 * (int(Y_) // 5)) % 7 == 0: return DOT
        return FAB

    pb = b.add('band', np.zeros((96, 96), bool), band, zc=b.Zc, hidden=band_col)
    pp = b.add('picot', np.zeros((96, 96), bool), pic, zc=b.Zc, hidden=lambda *a: OUT)
    pg = b.add('gore', np.zeros((96, 96), bool), gore, zc=b.Zc, hidden=lambda *a: GORE)
    pc = b.add('cups', np.zeros((96, 96), bool), cup, zc=b.Zc, hidden=cup_col)
    b.set_outline(pc, OUT); b.set_outline(pb, OUT)
    b.set_light(pb, 'own'); b.set_light(pc, 'own')

    # ---- 肩帶: 每列量原圖灰線的位置, 從杯頂往後斜上去
    keep = []
    for side in (0, 1):
        pts = []
        for y in range(29, 9, -1):
            xs = [x for x in range(96) if b.mask[y, x] and (x < 48) == (side == 0)]
            if not xs: continue
            x = float(np.mean(xs)) + .5
            t = (29 - y) / 19.0
            zstart = float(zband(b, np.array(x))) - b.Zc + 1.5
            pts.append(b.P(x, y + .5, zstart * (1 - t) + 2 * t))
        pid = b.wire(pts, OUT)
        b.set_light(pid, 'own'); keep.append(pid)
    b.smooth_ok = True
    print('修邊挖掉', b.clip_to_sprite(grow=1, keep=tuple(keep) + (pp,)))


VIEWS = {}
