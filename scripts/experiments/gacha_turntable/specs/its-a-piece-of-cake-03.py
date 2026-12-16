"""拍立得相機與照片 (It's a piece of cake) — 立體轉盤規格。重做 (真的相機 + 兩張有厚度、有正反面的照片)

實體: 一台圓潤的白色拍立得 (instax 那種), 加上兩張散在旁邊、斜斜飄著的方形拍立得相片。
原圖是單品照的構圖 (相機在上、照片在下, 彼此不接觸、也沒有共同的地面), 所以照第 9 節「單品照」的做法整組浮著轉,
第 0 格保持原圖的位置; 兩張照片放在相機前後不同深度, 轉起來是一個立體的構圖, 不是同一片紙上的三個圖案。

相機 (寬 54、高 40、深 24):
- 機身: 平面圖是圓角長方形 (四條直立的邊圓角半徑 6), 頂面前後兩條邊再倒圓角 3、底邊 2 —— 「圓潤」。
  正面 0° 時輪廓剛好是原圖那個方框 (圓角只在前後方向, 不會啃掉正面輪廓的四個角)。
- 正面 = 原圖: 左上紅色快門鈕 (凸出 1 格的小圓柱)、右上觀景窗 (凸出 1 格的小方塊)、
  中間鏡頭 (半徑 10.5、凸出 5 格的鏡筒, 側面深灰, 前緣一圈近黑), 下面淺灰色的底座帶 + 出片口 (深色長條)。
- 第 54 列那條灰線是上殼和底座帶的接縫: 一圈繞過兩側和背面, 接縫以下整圈都是淺灰底座帶。
- 背面: 底片門 —— 一大片長方形的門 (灰線框), 門上角一個小小的張數窗 (深色框 + 深灰), 門邊一個淺灰扣片;
  觀景窗的後目鏡在背面上方 (跟正面觀景窗同一個位置穿過去, 所以轉到背面時在左上)。
- 右側 (+X): 一個深色的掛繩孔; 左側 (−X): 電池蓋 (灰線框的小門)。
- 頂面素白, 底面淺灰 (底座帶的顏色)。
- 字、標誌: 原圖沒有, 背面也不加。

照片 (白邊方形相片, 約 23×25, 厚 2 格的紙片 —— 本來就是薄的東西):
- 藍照片: 在相機正後方偏左 (離轉軸往後 18 格)。原圖它的右上角被相機蓋住, 所以它整張都在相機後面;
  被蓋住的那一角照原圖的白邊、深框、藍色畫面延伸出來 (不會沾到相機的白和灰)。
- 橘照片: 在相機右前方 (離轉軸往前 15 格)。
- 兩張都跟相機正面平行、直直立著 (畫面上的歪斜就是相片本身在平面裡轉了一點)。
  試過讓相片左右轉 (yaw)、前後傾: 2–3 格厚的斜紙片在體素裡是階梯, 斜角時背面會從階梯縫透出正面的顏色
  (一排排藍點、橘點), 所以不轉; 立體感靠兩張相片一前一後、跟相機拉開深度。90°/270° 時相片是一條細邊 (紙本來就薄)。
- 背面: 素白相紙 (真的拍立得相片背面)。紙邊白色。

相機: 相機往下看 12°。正面那一刻用斜畫相機的 kv = −sin12° 把「越後面越往上」抵銷 → 0° 時是正視圖,
看不到相機頂面 (原圖就是這樣畫的), 轉開以後 (fade 60°) 變回一般 12° 的相機, 看得到頂面。
所有零件都用立體零件 + hidden 函式照 3D 位置上色, 0° 看得到的格子由算圖填回原圖。"""
import math
import numpy as np
from parts import *
from paintkit import *

SP12 = math.sin(math.radians(12))
ZF = 12.0                                   # 相機正面離轉軸往前幾格 (深 24)
KW = dict(phi=12, oblique=dict(k=0.0, kv=-SP12, zref=ZF, fade=60))

WH, BAND, LINE, DK, DG, GR, BLK, RED, RDK = '#ffffff', '#e3e8ee', '#8a93a3', '#2a2c33', '#3a3f4b', '#b9c1cc', '#15161b', '#ff5a5f', '#7a1424'
BLUE, ORG = '#5a8ad8', '#f0913a'

SPLIT = 0.0                                  # 相片 2 格厚: 前面一層是正面, 後面一層是相紙背面
CX0, CX1, CR0, CR1 = 22, 76, 26, 66         # 相機: 欄 22..75, 列 26..65
LENS = (49.0, 43.0, 11.2)                   # 鏡頭中心 (欄, 列)、半徑

# 照片: 外框四角 (原圖座標, 被相機蓋住的那一角是延伸出來的)、畫面四角、深度平面 zoff = z0 + gx·(x−xc) + gy·(y−yc)
BLUE_Q = [(7.6, 66.6), (27.6, 57.2), (39.0, 81.8), (18.6, 91.2)]
BLUE_IMG = [(11.6, 68.2), (25.9, 61.0), (33.8, 77.6), (17.8, 84.8)]
BLUE_Z = (-18.0, 0.0, 0.0, 23.0, 76.0)
ORG_Z = (15.0, 0.0, 0.0, 79.0, 82.0)


def inquad(q, x, y, m=0.0):
    """(x, y) 在凸四邊形 q 裡面 (m > 0 = 往內縮 m 格)"""
    s = None
    for i in range(4):
        (ax, ay), (bx, by) = q[i], q[(i + 1) % 4]
        ex, ey = bx - ax, by - ay; L = math.hypot(ex, ey)
        c = (ex * (y - ay) - ey * (x - ax)) / L
        if s is None: s = 1 if c >= 0 else -1
        if c * s < m: return False
    return True


def zplane(p, x, y):
    z0, gx, gy, xc, yc = p
    return z0 + gx * (x - xc) + gy * (y - yc)


def build(b):
    Zc = b.Zc
    X, Yv, Z = b.X, b.Yv, b.Z
    sx, sy = b.to_spr(X, Yv, Z)            # 0° 時落在原圖哪裡 (kv 抵銷後跟深度無關)
    sxi, syi = np.floor(sx).astype(int), np.floor(sy).astype(int)
    ok = (sxi >= 0) & (sxi < 96) & (syi >= 0) & (syi < 96)

    def row(Yq, Zq):
        return b.to_spr(0.0, Yq, Zq)[1]

    # ---------- 相機機身 ----------
    ytop, ybot = b.P(0, CR0, ZF)[1], b.P(0, CR1, ZF)[1]
    xc, hw, hd = (CX0 + CX1) / 2, (CX1 - CX0) / 2, ZF
    dz = np.abs(Z - Zc)
    qx = np.maximum(np.abs(X - xc) - (hw - 6), 0); qz = np.maximum(dz - (hd - 6), 0)
    body = (np.abs(X - xc) <= hw) & (Yv >= ytop) & (Yv <= ybot) & (dz <= hd) & (qx * qx + qz * qz <= 36)
    ty = np.maximum(ytop + 3 - Yv, 0); tz = np.maximum(dz - (hd - 3), 0)
    body &= ty * ty + tz * tz <= 9
    by_ = np.maximum(Yv - (ybot - 2), 0); bz = np.maximum(dz - (hd - 2), 0)
    body &= by_ * by_ + bz * bz <= 4

    def cam_col(Xq, Yq, Zq, n):
        r = math.floor(row(Yq, Zq))
        if r == 54: return LINE                                     # 上殼 / 底座帶的接縫, 一圈
        if r >= 55 or n[1] > 0.6: return BAND                       # 底座帶、底面
        if n[1] < -0.6: return WH                                   # 頂面
        if n[2] < -0.6:                                             # 背面: 底片門
            if 63 <= Xq < 71 and 29 <= r <= 34:                     # 後目鏡
                return DK if (Xq < 64 or Xq >= 70 or r in (29, 34)) else DG
            if 30 <= Xq < 35 and 34 <= r <= 37:                     # 張數窗
                return DK if (Xq < 31 or Xq >= 34 or r in (34, 37)) else DG
            if 25 <= Xq < 27 and 40 <= r <= 44: return GR           # 門扣
            if 27 <= Xq < 60 and 31 <= r <= 51:
                if Xq < 28 or Xq >= 59 or r in (31, 51): return LINE
            return WH
        if n[0] > 0.6:                                              # 右側: 掛繩孔
            if 30 <= r <= 33 and Zc - 7 <= Zq < Zc - 3:
                return DK if r in (30, 33) or Zq < Zc - 6 or Zq >= Zc - 4 else DG
            return WH
        if n[0] < -0.6:                                             # 左側: 電池蓋
            if 36 <= r <= 48 and Zc - 6 <= Zq < Zc + 5:
                if r in (36, 48) or Zq < Zc - 5 or Zq >= Zc + 4: return LINE
            return WH
        return WH
    b.cam = b.add('camera', np.zeros((96, 96), bool), body, zc=Zc, hidden=cam_col)
    b.set_outline(b.cam, LINE)

    # 鏡筒: 凸出正面 5 格, 側面深灰, 前緣一圈近黑
    lx, ly, lr = LENS
    p0 = b.P(lx, ly, ZF - 1); p1 = b.P(lx, ly, ZF + 5)
    zf = Zc + ZF

    def lens_col(Xq, Yq, Zq, n):
        if n[2] > 0.6: return None
        return DK if Zq > zf + 3.5 else DG
    b.lens = b.cyl3d(p0, p1, lr, hidden=lens_col)
    b.set_outline(b.lens, DK)
    # 快門鈕 (紅, 凸 1 格)、觀景窗 (深色小方塊, 凸 1 格)
    b.btn = b.cyl3d(b.P(29.0, 33.0, ZF - 1), b.P(29.0, 33.0, ZF + 1.2), 3.0, hidden=lambda X_, Y_, Z_, n: RDK if n[2] < 0.6 else None)
    b.set_outline(b.btn, RDK)
    vf = (X >= 63) & (X < 71) & (sy >= 30) & (sy < 36) & (Z >= zf - 1) & (Z < zf + 1.2)
    b.vf = b.add('viewfinder', np.zeros((96, 96), bool), vf, zc=zf, hidden=lambda X_, Y_, Z_, n: DK if n[2] < 0.6 else None)
    b.set_outline(b.vf, DK)

    # ---------- 照片 ----------
    def card(name, region, q, img, zp, color_img):
        """一張有厚度的相片: 原圖那幾格 (+ 被蓋住的延伸角) 落在一個斜的平面上, 厚 2 格"""
        m = np.zeros((96, 96), bool)
        x0, y0, x1, y1 = region
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if not b.mask[y, x]: continue
                incam = CX0 <= x < CX1 and CR0 <= y < CR1
                if (not incam) or inquad(q, x + .5, y + .5, -0.2): m[y, x] = True   # 相機蓋住的那一角: 照外框延伸
        zz = zplane(zp, sx, sy)
        vox = ok & np.zeros_like(ok)
        vox[ok] = m[syi[ok], sxi[ok]]
        vox &= np.abs(Z - (Zc + zz)) <= 1.0                     # 每一欄剛好 2 格: 前面一層是相片正面, 後面一層是相紙背面
        gx, gy = zp[1], zp[2]

        def col(Xq, Yq, Zq, n):
            """前後兩層照幾何分: 平面前面那層 = 相片正面 (原圖), 後面那層 = 素白相紙背面。
            不照 0° 打到哪一格分, 斜角時階梯縫才不會冒出另一面的顏色 (一點一點的雜點)"""
            px, py = b.to_spr(Xq, Yq, Zq)
            if Zq - (Zc + zplane(zp, px, py)) < SPLIT: return WH          # 背面、紙邊: 素白相紙
            xi, yi = int(math.floor(px)), int(math.floor(py))
            if img is not None and CX0 <= xi < CX1 and CR0 <= yi < CR1:   # 被相機擋住的那一角: 照相片本身的設計
                if inquad(img, px, py, 1.0): return color_img
                if inquad(img, px, py, -0.2): return DG
                return WH
            return b.col.get((xi, yi), WH)
        pid = b.add(name, np.zeros((96, 96), bool), vox, zc=Zc + zp[0], hidden=col)
        b.set_outline(pid, GR)
        return pid

    b.blue = card('photo_blue', (0, 56, 40, 95), BLUE_Q, BLUE_IMG, BLUE_Z, BLUE)
    b.orange = card('photo_orange', (64, 66, 95, 95), [(65, 69), (95, 69), (95, 95), (65, 95)], None, ORG_Z, ORG)
    b.dropped = b.clip_to_sprite(grow=1)
    print('修邊挖掉', b.dropped)
