"""針雕板 (わをん) — 立體轉盤規格。方的 (斜畫的方盒子 → 斜畫相機 + 真的盒子)
實體: 桌上立著的一個針雕玩具 (pin art)。寬 64、高 56、深 40 的方盒, 底部貼地 (MV 裡差不多是個立方體)。
原圖是斜畫: 越後面越往右偏 10 格、往上 10 列, 所以用斜畫相機 (k=10/40), 第 0 格跟原圖一樣, 轉開後是真的盒子。
- 外框: 四根近黑色的角柱 (寬 4 深 4, 每一面都是原圖的 c g g c, 比盒底多 1 格當腳),
  左右兩側上緣 1 格、下緣 2 格的黑色橫樑 (頂面左右那兩條 4 格寬的黑邊就是上橫樑的頂)。前後兩面上下各一條 1 格黑框。
- 左右兩側: 透明壓克力板 (原圖右側那片淡藍白 h), 夾在角柱之間、往內縮 4 格 (所以第 0 格從右側看得到後面那根角柱的正面,
  就是原圖右邊那條 c g g c)。板上一條 3 格寬的白色反光 (原圖那條 i, 深度對齊第 0 格那一欄)。兩側同一個設計。
- 正面: 原圖的針面。手掌那一塊的針被從背面推出來 = 手掌凸在前面; 其他的針往裡縮 2 格 (真的浮雕, 斜角看得到台階, 台階是青綠色針身)。
- 背面: 針頭面。同一批針, 所以手的形狀在同一個位置 (從背面看自然左右相反, 手不是字, 沒問題), 這邊是凹下去 2 格的手印:
  一般的針頭 = 深青綠底 + 亮點交錯 (跟正面底針同一種密度); 手印凹槽底是深青綠, 背面看左上那一側一條黑色陰影、右下一條淡青亮邊, 凹槽壁是針身色。
- 頂面: 原圖頂面 (透明壓克力 e + 白色反光線 + 後緣灰線 + 左右黑橫樑) 跟著轉。底面: 黑。
- 已知的小毛病: 右側板在第 0 格只露出 6 欄, 那 6 欄是釘住原圖色的格子, 轉到 270/315 度時會看到 3–4 條很淡的直線 (亮一階的 h)。
  第 0 格差異: 原圖後緣那條灰線 (j) 被算圖的外框蓋成黑色; 前右角柱的右側面那一欄是黑 (原圖是 h); 指尖上方幾格浮雕台階。"""
import math
import numpy as np
from parts import *
from paintkit import *

D = 40                                    # 真實深度
ZR = D / 2
K, KV = 10 / D, 10 / D - math.sin(math.radians(12))   # 往後 40 格往右偏 10 格、往上 10 列
KW = dict(phi=12, oblique=dict(k=K, kv=KV, zref=ZR, fade=60))

C, G, A_, B_, D_, E, HH, I, J = '#1e1e24', '#2a2a34', '#1a6a70', '#4ac0c0', '#8ae0e0', '#eaf4f6', '#d8e8ec', '#ffffff', '#6a8a9a'
REC = 2                                   # 前面底針縮進、背面手印凹下去的深度
PW = 4                                    # 角柱寬 / 深


def hand_mask(b):
    """原圖手掌那一塊: 亮的 d 往外擴一格 + 針面裡面的黑色陰影線, 再把洞補起來"""
    a = b.a
    def is_(x, y, h): return hexat(a, x, y) == h
    m = np.zeros((96, 96), bool)
    for y in range(27, 80):
        for x in range(15, 71):
            if is_(x, y, D_): m[max(0, y - 1):y + 2, max(0, x - 1):x + 2] = True
    for y in range(27, 80):
        for x in range(15, 71):
            if is_(x, y, C): m[y, x] = True
    m[:27, :] = False; m[80:, :] = False; m[:, :15] = False; m[:, 71:] = False
    # 補洞: 每列最左到最右之間 (手掌是凸的形狀, 指縫有黑線所以不會被誤補)
    out = m.copy()
    for y in range(96):
        xs = np.nonzero(m[y])[0]
        if len(xs):
            # 只補兩格以內的小洞
            for x0, x1 in zip(xs[:-1], xs[1:]):
                if 1 < x1 - x0 <= 3: out[y, x0:x1] = True
    return out


def geo(b):
    x0, x1 = 11, 75                       # 立體 X (正面那片 = 原圖的欄)
    top = b.P(40, 26, ZR)[1]; bot = b.P(40, 81.5, ZR)[1]; foot = b.P(40, 82.5, ZR)[1]
    return x0, x1, top, bot, foot


def build(b):
    x0, x1, top, bot, foot = geo(b)
    Zc = b.Zc; zf, zb = Zc + ZR, Zc - ZR
    X, Y, Z = b.X, b.Yv, b.Z
    hm = hand_mask(b)
    b.hm = hm

    def in_hand(Xa, Ya):
        sx, sy = b.to_spr(Xa, Ya, zf - .01)
        xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        r = np.zeros(np.shape(xi), bool); r[ok] = hm[yi[ok], xi[ok]]
        return r
    b.in_hand = in_hand

    inX = (X >= x0) & (X < x1); inZ = (Z >= zb) & (Z < zf)
    edgeX = inX & ((X < x0 + PW) | (X >= x1 - PW))
    core = (X >= x0 + PW) & (X < x1 - PW) & (Y >= top) & (Y < bot) & inZ        # 針床 (左右兩面是往內縮 4 格的壓克力板)
    post = edgeX & ((Z < zb + PW) | (Z >= zf - PW)) & (Y >= top) & (Y < foot) & inZ   # 四根角柱 (多 1 格當腳)
    rail = edgeX & inZ & (((Y >= top) & (Y < top + 1)) | ((Y >= bot - 2) & (Y < bot)))  # 左右兩側上下的橫樑
    vox = core | post | rail
    # 針面範圍 (前後兩面上下 1 格黑框之內)
    field = (X >= x0 + PW) & (X < x1 - PW) & (Y >= top + 1) & (Y < bot - 1)
    hand = in_hand(X, Y)
    vox &= ~(field & ~hand & (Z >= zf - REC))          # 前面: 手以外的針縮進去
    vox &= ~(field & hand & (Z < zb + REC))            # 背面: 手印凹下去
    b.geo_ = (x0, x1, top, bot, foot, zf, zb)
    px0, px1 = x0 + PW, x1 - PW                         # 側板的位置

    def cggc(e):
        return C if (e < 1 or e > PW - 1) else G

    def hid(Xp, Yp, Zp, n):
        nx, ny, nz = n
        if ny < -0.5: return None                                        # 頂面: 原圖
        if ny > 0.5: return C                                            # 底、腳底、橫樑底
        edge = Xp < px0 or Xp > px1
        if edge and (Zp < zb + PW or Zp > zf - PW):                      # 角柱: 每一面都是 c g g c
            if abs(nx) >= abs(nz):
                return cggc(Zp - zb if Zp < zb + PW else zf - Zp)
            if nz > 0 and Zp > zf - PW: return None                      # 前面角柱: 原圖
            return cggc(Xp - x0 if Xp < px0 else x1 - Xp)
        if edge: return C                                                # 橫樑
        if nz > 0.5 and Zp > zf - REC - 1: return None                   # 正面: 原圖
        # 背面
        if nz < -0.5 or (Zp < zb + REC and abs(nx) < 0.5 and abs(ny) < 0.5):
            if Yp < top + 1 or Yp > bot - 1: return C                    # 上下框
            if Zp < zb + 1:                                              # 平的針頭面
                xi, yi = int(math.floor(Xp)), int(math.floor(Yp))
                return B_ if (yi % 2 == 0 and xi % 2 == 0) else A_
            # 手印凹槽的底 (背面看左上 = +X、上方受光的那一側是陰影)
            if not in_hand(np.array(Xp + 1), np.array(Yp)) or not in_hand(np.array(Xp), np.array(Yp - 1)): return C
            if not in_hand(np.array(Xp - 1), np.array(Yp)) or not in_hand(np.array(Xp), np.array(Yp + 1)): return D_
            return A_
        # 左右側板 (透明壓克力)
        if abs(nx) > 0.5 and (Xp < px0 + 1 or Xp > px1 - 1):
            if zf - 24 < Zp <= zf - 21 and top + 3 < Yp < bot - 6: return I   # 反光 (原圖那條 i)
            return HH
        if Zp < zb + REC + .5: return A_                                 # 手印凹槽的壁: 針身
        if Zp > zf - REC - 1: return B_                                  # 前面浮雕的壁: 針身
        return None
    b.hid = hid
    b.body = b.add('body', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden=hid)
    b.set_light(b.body, 'own')
    b.set_outline(b.body, C)
    b.dropped = b.clip_to_sprite(grow=1)



VIEWS = {}
