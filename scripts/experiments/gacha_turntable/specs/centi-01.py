"""紅綠燈 (centi) — 立體轉盤規格。方的
日本那種橫式紅綠燈的小模型, 立在一根燈柱上 (MV 0:47 是紅燈特寫, 3:19 遠景是橫掛的燈箱)。
- 相機: 往下看 12°, 但正面那一刻用斜畫相機的 kv = -sin12° 把「越後面越往上」抵銷 (k=0 不左右偏)。
  原圖是正面平視畫的, 燈箱頂面看不到; 這樣正面那一刻深度不影響高度, 轉開以後 (fade 60°) 變回一般往下看的相機, 看得到頂面。
- 燈箱: 寬 84 (原圖 x 6..89)、高 26 (第 28..53 列)、深 14 (離轉軸 -9..+5) 的黑灰色實心長盒子。
  正面照原圖; 左右兩端和背面是燈箱色, 頂邊下一條原圖第 29 列那種亮灰線; 背面是三個燈的後蓋 (每顆燈正後方一圈深色圓框,
  中間一顆螺絲點), 中間下緣接支架。底面、頂面是燈箱色。
- 遮光罩: 原圖燈箱上面三個梯形的凸起 = 每顆燈上方的遮光罩。做成梯形斷面的深色長條, 從燈箱背面一路蓋到正面,
  再往前伸出 4 格擋在燈的上方 (真的遮光罩就是往前伸的帽簷)。整條用原圖的深色。
- 燈: 三片圓形燈面 (綠、黃、紅), 半徑 9 含外圈, 比燈箱正面凸出 1 格。紅燈自己發光 (set_glow)。
- 支架和燈柱: 燈箱底部中間一塊方形支架 (第 54..58 列, 寬 14、深 10), 下面一根半徑 3 的圓柱燈柱, 底貼地 (第 91 列)。
- 光點: 紅燈周圍暈開的光點是朝鏡頭的小圖, 黏在紅燈面上, occlude=3: 燈箱擋在前面時不畫, 所以轉到背面時燈箱範圍裡看不到紅燈的光。
  再加朝向判斷 (FacingGlow): 光是從朝前的燈面射出來的, 燈面轉離鏡頭就整片光點 (含輪廓外、燈箱上方那個小圈) 都不畫。
  cos(轉角) > -0.2 才畫 = 大約 -100°..+100° 看得到, 105°..255° 完全沒有; 工具沒有角度選項, 所以在規格裡用 dict 子類別,
  算圖取 img 時讀算圖那一格的 theta, 背向時給空圖。"""
import math, sys
from PIL import Image
import numpy as np
from parts import *
from paintkit import *

PHI = 12
KW = dict(phi=PHI, oblique=dict(k=0.0, kv=-math.sin(math.radians(PHI)), zref=0.0, fade=60))

BODY, DARK, GREEN, AMBER, HI = '#2a2c33', '#15161b', '#1f4a44', '#5a4a20', '#3a3f4b'
POLE, POLE_HI, RED = '#5b6372', '#8a93a3', '#ff5a5f'
GLOW = {'#ff5a5f', '#ffa3a3', '#ffd0d0'}

class FacingGlow(dict):
    """光點小圖: 紅燈面 (朝 +Z) 轉離鏡頭時整張不畫"""
    EMPTY = Image.new('RGBA', (96, 96))
    def __getitem__(self, k):
        if k == 'img':
            th = sys._getframe(1).f_locals.get('theta')
            c = math.cos(th) if th is not None else 1.0
            if c <= -0.2: return FacingGlow.EMPTY                               # 燈面背向鏡頭: 整片光點都不畫
            if c < 0.5:                                                         # 側面附近: 落在實心輪廓上 (外擴 1 格) 的光點不畫
                f = sys._getframe(1).f_locals; hit, pos = f.get('hit'), f.get('pos')
                if hit is not None and pos is not None:
                    a = np.array(dict.__getitem__(self, 'img')); H = hit
                    g = H.copy()
                    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): g |= np.roll(np.roll(H, dy, 0), dx, 1)
                    ys, xs = np.nonzero(a[..., 3])
                    for y, x in zip(ys, xs):
                        u, v = x + pos[0], y + pos[1]
                        if 0 <= v < g.shape[0] and 0 <= u < g.shape[1] and g[v, u]: a[y, x, 3] = 0
                    return Image.fromarray(a, 'RGBA')
        return dict.__getitem__(self, k)


ZB, ZF, OVER = -9.0, 5.0, 4.0              # 燈箱背面、正面 (離轉軸), 遮光罩往前伸幾格
LAMPS = [(19.0, 41.0), (47.0, 41.0), (68.0, 41.0)]   # 三顆燈的中心 (原圖座標, 格子邊界算)
RL = 9.0                                    # 燈面半徑 (含外圈)
ZP = (ZB + ZF) / 2                          # 燈柱、支架的前後中心


def spr(b):
    """每格立體在正面那一刻落在原圖哪裡 (這個相機下跟深度無關)"""
    return b.X, b.y0 + (b.Yv - b.y0) * b.cp


def box_hidden(b):
    top = b.Y(28); hi = b.Y(29)
    def f(X, Y, Z, n):
        if n[2] > 0.5: return None                                              # 正面: 照原圖
        if n[1] < -0.5 or n[1] > 0.5: return BODY                               # 頂面、底面
        if hi <= Y < hi + 1: return HI                                          # 頂邊下一條亮灰線 (三面一圈)
        if n[2] < -0.5:                                                         # 背面: 三個燈的後蓋
            for cx, cy in LAMPS:
                d = math.hypot(X - cx, (Y - b.Y(cy)) * b.cp)
                if 6.3 <= d < 7.3 or d < 0.8: return DARK
            return BODY
        return BODY
    return f


def build(b):
    sx, sy = spr(b)
    Zc = b.Zc
    # 燈面: 三片圓盤, 比燈箱正面凸出 1 格
    lens = []
    for cx, cy in LAMPS:
        reg = (int(cx - RL), int(cy - RL), int(cx + RL) - 1, int(cy + RL) - 1)
        m = b.take(reg, colors=None)
        vox = (np.hypot(sx - cx, sy - cy) <= RL) & (b.Z >= Zc + ZF - 1) & (b.Z <= Zc + ZF + 1)
        lens.append(b.add('lens', m, vox, zc=Zc + ZF, hidden=('plain', DARK)))
    b.set_glow(lens[2], .6)
    # 遮光罩: 原圖第 22..27 列的三個梯形, 往下接到燈箱頂, 從背面伸到正面再往前 4 格
    hood_m = b.take((6, 22, 89, 27), colors={DARK})
    xi, yi = np.clip(np.floor(sx).astype(int), 0, 95), np.clip(np.floor(sy).astype(int), 0, 95)
    hm = hood_m.copy(); hm[28, :] = False
    for x0 in range(96):                                                        # 遮光罩底下接到燈箱頂 (第 28 列) 那一格也算
        if hood_m[27, x0]: hm[28, x0] = True
    vox = hm[yi, xi] & (sy >= 22) & (sy < 29) & (b.Z >= Zc + ZB) & (b.Z <= Zc + ZF + OVER)
    b.hood = b.add('hood', hood_m, vox, zc=Zc + ZP, hidden=('plain', DARK))
    # 燈箱
    m = b.take((6, 28, 89, 53), colors={BODY, DARK, HI})                      # 右緣第 47..49 列那個粉紅小圈留給光點, 不然背面描邊會變粉紅
    vox = (sx >= 6) & (sx < 90) & (sy >= 28) & (sy < 54) & (b.Z >= Zc + ZB) & (b.Z <= Zc + ZF)
    b.box = b.add('housing', m, vox, zc=Zc + ZP, hidden=box_hidden(b))
    b.parts[b.box]['outline'] = DARK                                            # 描邊一律燈箱深色 (原圖右緣的粉紅小圈不能變成背面的描邊)
    # 支架
    m = b.take((40, 54, 53, 58), colors={HI, POLE})
    vox = (sx >= 40) & (sx < 54) & (sy >= 54) & (sy < 59) & (np.abs(b.Z - (Zc + ZP)) <= 5)
    b.brk = b.add('bracket', m, vox, zc=Zc + ZP, hidden=('plain', POLE))
    # 燈柱
    m = b.take((44, 59, 49, 91), colors={HI, POLE, POLE_HI})
    vox = (np.hypot(sx - 47.0, b.Z - (Zc + ZP)) <= 3.0) & (sy >= 59) & (sy < 92)
    b.pole = b.add('pole', m, vox, zc=Zc + ZP, hidden=('plain', POLE))
    b.dropped = b.clip_to_sprite(grow=0)
    # 光點: 黏在紅燈面上, 燈箱擋住時不畫
    b.small_bits(12, anchor=(68, 41), zoff=ZF + 1, occlude=3)
    b.billboards[:] = [FacingGlow(bb) for bb in b.billboards]
