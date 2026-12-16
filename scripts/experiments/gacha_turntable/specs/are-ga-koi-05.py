"""野餐籃 (あれが恋だったのかな) — 立體轉盤規格。方的
- 籃身: 寬約 68、深 40 的方籃 (原本是 45° 轉的四角 lathe, 側面看是菱形又淺), 改成真的長方籃, 每一列的左右邊照原圖正面的寬,
  前後深度固定 40。籃身不給 clip_to_sprite 挖 (不然派和蛋糕之間的縫會把後緣啃出缺口), 第 0 格縫裡看得到一點後緣是正常的。
- 藤編: 看不到的面 (左右、背面、底) 用 hidden 函式照原圖正面的花紋畫: 頂緣一圈深色線, 第 62/70/78 列高度一圈橫向編條,
  第 58/66/74/82 列高度每 8 格一個淺色編點、上下列錯開 4 格。底面是編條色。
- 提把: 原圖是兩條平行的弧 (外弧深色、內弧籃身色), 各做成 5 格深的藤條, 側面看是一條有寬度的提把, 不再是一條線。
- 蓋子: 左半邊半開的淺色蓋子, 前後跟籃子一樣深; 鉸鏈在蓋子右下端 (靠中間) 的後緣: 一個深色的鉸鏈軸, 背面籃壁頂下一小片深色鉸鏈片。
- 右邊是蛋糕, 深 30, 左右對稱所以鏡像。
- 第 0 格修邊: 蓋子、蛋糕、鉸鏈照原圖輪廓嚴格修 (不放寬, 格子上緣和左右緣也要在輪廓內), 提把只看中心修。
  籃身後緣在蓋子和蛋糕之間的縫也照輪廓挖掉 (不然第 0 格縫裡多一塊深褐色), 背面在那裡有一個小凹口。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = {}
BASE, BAND, DOT, LINE = '#c8955a', '#a8743a', '#e0b880', '#7a5028'
HZ = 20.0                                   # 籃身前後半深
HINGE_X = 46.5                              # 鉸鏈 (立體 X)


def rowY(b, r):
    return b.P(0, r, HZ)[1]                 # 原圖正面第 r 列 → 立體高度


def strip(b, region, col, half=2):
    """提把藤條: 原圖那條弧, 每一層深度都對準原圖 (跟著相機斜一點點), 共 2*half+1 格深, 第 0 格不會變胖"""
    m = b.take(region, {col})
    vox = np.zeros(b.X.shape, bool)
    for zo in range(-half, half + 1):
        ysp, xsp = b._ysp(zo + .5)
        xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        inside = np.zeros(b.X.shape, bool); inside[ok] = m[yi[ok], xi[ok]]
        vox |= inside & (np.abs(b.Z - (b.Zc + zo + .5)) < .25)
    return b.add('flat', m, vox, zc=b.Zc, hidden=col)


def build(b):
    Zc = b.Zc
    # 提把: 兩條弧, 先認領
    b.handle_o = strip(b, [(10, 18, 90, 40), (76, 41, 84, 53)], LINE)
    b.handle_i = strip(b, [(10, 18, 90, 40), (74, 41, 77, 49)], BASE)
    # 籃身
    top, bot = rowY(b, 54), rowY(b, 86.99)
    m = b.take((8, 54, 92, 90))
    ext = {}
    for r in range(54, 87):
        xs = np.nonzero(b.mask[r])[0]; xs = xs[(xs > 8) & (xs < 90)]
        ext[r] = (xs.min(), xs.max() + 1)
    _, sy = b.to_spr(b.X, b.Yv, Zc + HZ)                                       # 這一層高度在正面落在第幾列
    ri = np.clip(np.floor(sy).astype(int), 54, 86)
    xl = np.vectorize(lambda r: ext[r][0])(ri); xr = np.vectorize(lambda r: ext[r][1])(ri)
    vox = (b.Yv >= top) & (b.Yv <= bot) & (np.abs(b.Z - Zc) <= HZ) & (b.X >= xl) & (b.X <= xr)
    bands = [rowY(b, r + .5) for r in (62, 70, 78)]
    dots = [(rowY(b, r + .5), (r // 8) % 2) for r in (58, 66, 74, 82)]
    rim = rowY(b, 54.5)

    def weave(X, Y, Z, n):
        if n[1] > .7: return BAND                                               # 底
        if abs(Y - rim) < .6: return LINE
        if any(abs(Y - y) < .6 for y in bands): return BAND
        back = abs(n[2]) >= abs(n[0])
        if back and Z < Zc and abs(X - HINGE_X) < 1.6 and rim < Y < rim + 4: return LINE   # 鉸鏈片
        u = X if back else Z
        for y, k in dots:
            if abs(Y - y) < .6 and int(math.floor(u)) % 8 == (3 + 4 * k) % 8: return DOT
        return BASE
    b.body = b.add('basket', m, vox, zc=Zc, hidden=weave)
    # 蓋子 (左) 和蛋糕 (右)
    b.lid = b.flat((8, 36, 52, 53), thick=2 * HZ, hidden='mirror')
    b.stem = b.flat((58, 30, 74, 41), thick=2, colors={'#4a3018'})          # 櫻桃梗: 細的, 不要跟著蛋糕拉成 30 格長的棍子
    b.cake = b.flat((44, 30, 92, 53), thick=30)
    # 鉸鏈軸: 蓋子右下端的後緣
    b.hinge = b.cyl3d((HINGE_X, rim - 1.2, Zc - HZ - 1), (HINGE_X, rim - 1.2, Zc - HZ + 4), 1.3, color=LINE)
    # 第 0 格不能多出格子: 全部零件 (含提把、鉸鏈) 都照原圖輪廓嚴格修邊, 不放寬
    b.dropped = b.clip_to_sprite(grow=0, keep=(b.body,))
    # 再修一次: 格子的上緣、左右緣也要落在原圖輪廓裡 (只看中心的話, 後層會從上緣、右緣多露出一格)
    xs, Ys, zs = np.nonzero(b.occ)
    pid = b.occ[xs, Ys, zs] - 1
    drop = np.zeros(len(xs), bool)
    for dx, dy in ((0, -.3), (-.3, 0), (.3, 0)):
        sx, sy = b.to_spr(xs + .5 + dx, Ys + .5 + dy, zs + .5)
        xi, yi = np.floor(sx).astype(int), np.floor(sy).astype(int)
        ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
        ins = np.zeros(len(xs), bool); ins[ok] = b.mask[yi[ok], xi[ok]]
        drop |= ~ins
    drop &= ~np.isin(pid, [b.body, b.handle_o, b.handle_i])
    b.occ[xs[drop], Ys[drop], zs[drop]] = 0
    # 籃身自己修邊 (不放寬): 籃身只在派和蛋糕之間的縫 (x 40..56) 留著後緣, 不然後緣會被啃出缺口
    for pid, gap in ((b.body, True),):
        xs, Ys, zs = np.nonzero(b.occ == pid + 1)
        sx, sy = b.to_spr(xs + .5, Ys + .5, zs + .5)
        xi, yi = np.clip(np.floor(sx).astype(int), 0, 95), np.clip(np.floor(sy).astype(int), 0, 95)
        drop = ~b.mask[yi, xi]
        if gap: drop &= ~((sx >= 40) & (sx < 56) & (sy < 54) & False)
        b.occ[xs[drop], Ys[drop], zs[drop]] = 0
