"""香蕉蛋糕 (シュガースポット) — 立體轉盤規格。

實體: 白色圓盤上一個圓柱形的烤蛋糕 (半徑約 31 格、高約 14 格), 前方偏右切走一塊 (切口從 -14° 到 30°,
跟原圖畫的缺口對齊: 左切面的外緣落在原圖 x=40, 右切面的外緣落在 x=63, 兩個切面在中心軸 x=48 相交)。
- 頂面: 深一點的烤色 (#a86a30), 上面一片片香蕉片做成低低的小圓丘 (半徑 3.3、高約 2 格), 位置照原圖每一片的位置
  反推到頂面上, 所以第 0 格跟原圖一樣, 轉開以後還是一顆顆圓的香蕉片, 不會被拉成長條。
  香蕉片: 外圈 #d8c070、內圈 #f8e8a0、正中一格 #a88a40。
- 側面: 蛋糕色 #c08840 一整圈, 底面同色。
- 左切面 (朝 +X 的那面, 270° 時正對鏡頭): 淺色蛋糕體 #d8a860, 最上面一格是頂面烤色的邊, 中間偏下夾兩片香蕉的切面。
  它在 0° 幾乎是側著的, 所以用 345° (從右前方看進缺口, 亮暗跟 0° 接近) 的補畫把整面重新塗乾淨 (不然原圖那幾格會沿著深度拉成直條紋)。
- 右切面 (朝前偏左, 90° 時看得到): 原圖就畫成蛋糕色 #c08840 加一片香蕉, 正面看得到的照原圖; 其餘用同樣的設計。
- 盤子: 原本的 lathe, 蛋糕底下那圈用盤子內圈色。
最後 clip_to_sprite 把正面會落在原圖輪廓外的格子修掉 (盤緣、蛋糕外緣不會變粗)。
"""
import math
import numpy as np
from parts import *
from paintkit import *
from engine import components

PLATE = {'#ffffff', '#c8c4d0', '#e6e4ec', '#8a8494', '#f4f2f8'}
SIDE, CRUMB, TOP, PLATE_IN = '#c08840', '#d8a860', '#a86a30', '#f4f2f8'
BAN, BAN_IN, BAN_C = '#d8c070', '#f8e8a0', '#a88a40'

KW = {'phi': 17}

AX, ZC = 48.0, 48.0
R = 31.3
YTOP, YBOT = 46.0, 60.6          # 蛋糕的上下 (立體 Y)
A1, A2 = -14.0, 30.0             # 切走的扇形 (度, 0 = 朝前, 往右為正)
ST = {}


def _wall(rx, rz):
    """回傳 (哪一面切面 1=左/2=右/0=不是, 沿切面離軸多遠)"""
    out = []
    for k, a in ((1, A1), (2, A2)):
        r = math.radians(a)
        d = rx * math.cos(r) - rz * math.sin(r)        # 離切面的距離
        s = rx * math.sin(r) + rz * math.cos(r)        # 沿切面往外多遠
        out.append((abs(d), k, s))
    d, k, s = min(out)
    return (k, s) if d < 1.8 and s > -1.5 else (0, s)


def wall_color(k, s, Y):
    """切面的設計: 最上面一格烤色邊, 下面是蛋糕體, 中間偏下夾兩片香蕉 (圓的, 3×3)"""
    if Y < YTOP + 1.2: return TOP
    for sc, yc in ((18.6, 56.6), (8.5, 53.0)):
        dd = math.hypot(s - sc, (Y - yc) * 1.0)
        if dd < 0.8: return BAN_IN
        if dd < 1.8: return BAN
    return CRUMB if k == 1 else SIDE


def build(b):
    # 盤子
    def plate_hid(X, Y, Z, n):        # 蛋糕底下、旁邊那圈盤面: 盤子內圈色
        if n[1] < -0.5 and math.hypot(X - AX, Z - ZC) < R + 2: return PLATE_IN
        return None
    b.lathe((0, 61, 95, 95), ax=47.5, top=72, bot=75, colors=PLATE, hidden=plate_hid)

    # 蛋糕本體: 圓柱減掉扇形
    rx, rz = b.X - AX, b.Z - ZC
    ang = np.degrees(np.arctan2(rx, rz))
    rzs = np.where(rz < 0, rz * R / (R + 2.0), rz)          # 後半圈深 2 格: 原圖頂面的橢圓比 17° 算出來的高一點, 後緣才對得上
    vox = (b.Yv > YTOP) & (b.Yv < YBOT) & (np.hypot(rx, rzs) <= R) & ~((ang >= A1) & (ang <= A2))

    def cake_hid(X, Y, Z, n):
        x, z = X - AX, Z - ZC
        k, s = _wall(x, z)
        if n[1] < -0.6 and Y < YTOP + 1.5: return TOP
        front = n[2] * b.cp - n[1] * b.sp > 0.3        # 0° 時明顯朝前: 照原圖投影 (跟看得到的格子同一套亮暗, 才不會一條條)
        if k == 1: return wall_color(k, s, Y)
        if front: return None
        return wall_color(k, s, Y) if k else SIDE
    pid = b.add('lathe', b.take((10, 36, 86, 75)), vox, ax=AX, zc=ZC, hidden=cake_hid)
    ST['cake'] = pid
    b.set_light(pid, 'own')                     # 自己給的顏色 = 正對著看時的顏色 (跟原圖投影的格子同一套亮暗, 頂面才不會一條條)
    # 原圖蛋糕底比盤面高 (畫的透視不一致)。蛋糕往下補到盤面, 只補正面時落在蛋糕像素上的格子 (第 0 格不變),
    # 這樣蛋糕是坐在盤子上, 而不是浮在半空; 盤面的格子也不會拿到蛋糕底那條描邊色
    plate_top = int(np.min(np.nonzero(b.occ == 1)[1]))
    cand = (b.occ == 0) & (b.Yv >= YBOT) & (b.Yv < plate_top + 1) & (np.hypot(rx, rzs) <= R) & ~((ang >= A1 - 2) & (ang <= A2 + 2))
    for X_, Y_, Z_ in zip(*np.nonzero(cand)):
        sx, sy = b.to_spr(X_ + .5, Y_ + .5, Z_ + .5)
        if 0 <= int(sx) < 96 and 0 <= int(sy) < 96 and b.owner[int(sy), int(sx)] == pid \
                and (Z_ < ZC or b.col.get((int(sx), int(sy))) != '#4a2a10'):      # 蛋糕底那條描邊不補 (補了切口下面會長出一片深色牆)
            b.occ[X_, Y_, Z_] = pid + 1
    # 蛋糕底描邊落在盤面上的那幾格: 在盤面上墊一格蛋糕 (蛋糕腳那圈), 盤面本身才不會帶著深色點轉來轉去
    axis, vs = b.framing(b.occ)
    for u, v, key in b.hit_pass(b.occ, 0, axis, vs):
        sx, sy = u - int(64 - math.floor(axis[0])), v - int(64 + vs - b.y0)
        if b.occ[key] == 1 and b.col.get((sx, sy)) == '#4a2a10' and key[1] > 0:
            b.occ[key[0], key[1] - 1, key[2]] = pid + 1

    # 香蕉片: 原圖頂面上每一塊黃色 → 頂面上的小圓丘
    a = b.im if hasattr(b, 'im') else None
    m = np.zeros((96, 96), bool)
    for (x, y), h in b.col.items():
        if h in (BAN, BAN_IN, BAN_C) and y < 56: m[y, x] = True
    lab, sizes = components(m)

    def ban_hid(cx, cz):
        def f(X, Y, Z, n):
            d = math.hypot(X - cx, Z - cz)
            if n[1] < -0.5 and d < 0.9: return BAN_C
            if d < 2.2: return BAN_IN
            return BAN
        return f
    bans = []
    for i in range(1, len(sizes)):
        ys, xs = np.nonzero(lab == i)
        if len(xs) < 12: continue
        cx = (xs.min() + xs.max() + 1) / 2
        cy = (ys.min() + ys.max() + 1) / 2
        yc = YTOP - 0.8                                   # 圓丘中間那層的高度
        zoff = (cy - b.y0 - (yc - b.y0) * b.cp) / b.sp
        X, Y, Z = b.P(cx, cy, zoff)
        p = b.ellipsoid3d((X, YTOP + 0.3, Z), (3.4, 2.1, 3.4), hidden=ban_hid(X, Z))
        b.set_outline(p, '#4a2a10')
        bans.append(p)
    ST['bans'] = bans
    ST['clipped'] = b.clip_to_sprite()


def side_cut(tmpl, ctx):
    """345° (從右前方看進缺口): 左切面整面重塗 (蛋糕體 + 頂邊 + 兩片香蕉切面)"""
    a = A(tmpl)
    h = hits(ctx)
    ok = h['part'] == ST['cake']
    H_, W_ = ok.shape
    done = np.zeros(ok.shape, bool)
    for v in range(H_):
        for u in range(W_):
            if not ok[v, u]: continue
            x, z, Y = h['X'][v, u] - AX, h['Z'][v, u] - ZC, h['Y'][v, u]
            k, s = _wall(x, z)
            if k != 1: continue
            if h['N'][v, u][1] < -0.6 and Y < YTOP + 1.5: continue
            a[v, u] = H(wall_color(k, s, Y)); done[v, u] = True
    snap(a, ctx, done)
    return IMG(a)


VIEWS = {345: side_cut}
