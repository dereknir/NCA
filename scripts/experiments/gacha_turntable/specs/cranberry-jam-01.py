"""貓頭鷹 (クランベリージャムをかけて) — 立體轉盤規格。複雜的"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = {}
WHITES = {'#f4f0e8', '#ffffff'}   # 原圖羽毛上的白斑色
OWL = {}                  # 零件編號 (build 時記下來給補畫用)


def build(b):             # 貓頭鷹: 站的白色缸緣 (加深成有厚度的一圈缸緣); 背後是咖啡色羽毛
    ledge = b.flat((8, 78, 88, 90), thick=32, zoff=-6,
           hidden=lambda X, Y, Z, n: '#f4f0e8' if n[1] < -0.25 else ('#9aa8ae' if n[1] > 0.6 else None))   # 頂面白瓷、底面灰   # 前緣跟原本一樣在 +10, 往後加深
    b.set_light(ledge, 'own')
    def owl_hidden(X, Y, Z, n):
        # 正面白點投影到側面、背面時會沿著深度拉成一條白線 / 散成雜點: 0° 看不到的格子改用旁邊的羽毛色
        sx, sy = b.to_spr(X, Y, Z); x, y = int(np.floor(sx)), int(np.floor(sy))
        if b.col.get((x, y)) not in WHITES or y >= 78: return None
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1), (-2, 0), (2, 0)):
            c = b.col.get((x + dx, y + dy))
            if c and c not in WHITES: return c
        return '#7a5a3a'
    OWL['pid'] = b.inflate(k=0.8, backs=[(24, 10, 72, 79, '#7a5a3a')], hidden=owl_hidden)


# ---- 背面 / 側面的羽毛設計 (用立體座標, 三個補畫視角共用) ----
CX, HEAD_Y = 48.0, 41.0   # 身體中線 X; 頭和身體的交界 (原圖 y≈41)


def _owl_paint(a, ctx, rear_only, edge=-6):
    h = hits(ctx); X, Y, Z = h['X'], h['Y'], h['Z']
    zc = ctx['b'].Zc
    own = of_part(ctx, OWL['pid'])
    with np.errstate(invalid='ignore'):
        dz = zc - Z                                         # 往後多少 (正 = 背後)
        dx = X - CX
        m = own & (dz > (edge if rear_only else -99))         # 側面只改後 2/3, 前緣留給原圖臉和肚子
        head = m & (Y < HEAD_Y)
        body = m & (Y >= HEAD_Y)
        # 頭: 後腦勺羽毛色, 耳羽尖端深一階, 稀疏白斑
        paint(a, '#a07a50', head)
        paint(a, '#7a5a3a', head & (Y < 19))
        # 頸後一圈深色羽緣
        paint(a, '#7a5a3a', m & (Y >= HEAD_Y - 1) & (Y < HEAD_Y + 1))
        # 身體背面底色
        paint(a, '#7a5a3a', body & (Y >= HEAD_Y + 1))
        # 收起的翅膀: 左右各一片, 從肩膀 (Y≈44) 蓋到尾巴上方 (Y≈71), 翅尖往中線收
        tip = 71 - np.clip(np.abs(dx) - 6, 0, None) * 0.6
        wing = body & (Y >= 44) & (Y <= tip) & (dz > -4) & ~((np.abs(dx) < 2.5) & (dz > 8))
        paint(a, '#5a4028', wing)
        # 翅膀上的橫紋 (飛羽) + 白斑
        yy = Y + 0.18 * np.clip(dz, 0, None)
        bars = wing & (Y > 47) & ((np.floor(yy) - 47) % 6 == 0)
        paint(a, '#3a2a1a', bars)
        # 翅膀外緣一排白斑 (有規律, 跟正面翅膀上的白點一樣稀), 深色橫紋和下背不放
        spots = np.zeros(wing.shape, bool)                  # 翅膀上稀疏、前後錯開的幾顆白斑 (不要排成一直排)
        for sy_, sz_ in ((49.5, -2.0), (54.5, 1.5), (60.5, -1.0), (57.0, 6.0)):
            spots |= (np.abs(Y - sy_) < .6) & (np.abs(dz - sz_) < .8)
        paint(a, '#ffffff', wing & spots & ~bars)
        # 兩翅中間的縫
        paint(a, '#3a2a1a', body & (Y >= 46) & (Y <= 69) & (np.abs(dx) < 2.5) & (np.abs(dx) >= 1.5) & (dz > 8))
        # 尾羽: 翅尖下面露出一小段, 三根羽毛
        tail = body & (Y > 66) & (Y < 77.5) & (np.abs(dx) < 6.5) & (dz > 6)
        paint(a, '#5a4028', tail)
        paint(a, '#3a2a1a', tail & (Y > 69) & ((np.abs(np.abs(dx) - 2.2) < .6)))
    return a


def back(tmpl, ctx):
    a = A(tmpl); _owl_paint(a, ctx, rear_only=False); snap(a, ctx, of_part(ctx, OWL['pid'])); return IMG(a)


def _white_src(ctx):
    """這個角度畫面上哪些貓頭鷹格子, 轉回正面時落在原圖的白點 (#ffffff) 上"""
    b = ctx['b']; h = hits(ctx)
    own = of_part(ctx, OWL['pid'])
    out = np.zeros(own.shape, bool)
    for v, u in zip(*np.nonzero(own)):
        sx, sy = b.to_spr(h['X'][v, u], h['Y'][v, u], h['Z'][v, u])
        if b.col.get((int(np.floor(sx)), int(np.floor(sy)))) in WHITES and sy < 78:
            out[v, u] = True
    return out


PALE = WHITES | {'#e8d8b8', '#c8a878'}   # 白點、米白臉盤、淺褐肚子
EYE = {'#f0a020', '#f8d040', '#15161b'}


def _front_side(a, ctx, only_pale=False):
    """側面前段 (臉、肚子邊緣): 原圖的白點、臉盤、肚子色投影到朝側面的格子會拉成直的淺色線,
    一律換成羽毛的咖啡色。眼睛保留。only_pale=False 時連原本的羽毛色也用平塗色重畫一次。"""
    b = ctx['b']; h = hits(ctx); own = of_part(ctx, OWL['pid'])
    with np.errstate(invalid='ignore'):
        nx = np.nan_to_num(h['N'][..., 0]); dz = b.Zc - np.nan_to_num(h['Z'], nan=b.Zc)
        Y = np.nan_to_num(h['Y'], nan=0)
    m = own & (dz <= -6) & (np.abs(nx) >= 0.5) & (Y < 78)
    for v, u in zip(*np.nonzero(m)):
        sx, sy = b.to_spr(h['X'][v, u], h['Y'][v, u], h['Z'][v, u])
        c = b.col.get((int(np.floor(sx)), int(np.floor(sy))))
        if c in EYE: continue
        if c is None or c in PALE:
            c = '#a07a50' if Y[v, u] < 57 else '#7a5a3a'
        elif only_pale:
            continue                        # 原本就是羽毛色的格子留底圖亮暗, 跟擋不到的朝前格子一致
        a[v, u, :3] = [int(c[k:k + 2], 16) for k in (1, 3, 5)]


def side(tmpl, ctx):
    a = A(tmpl)
    # 側面前段沿用原圖投影, 正面翅膀邊的白點會被拉成一條條直線: 這些格子收回羽毛色
    h = hits(ctx)
    with np.errstate(invalid='ignore'):
        head = h['Y'] < HEAD_Y
    w = _white_src(ctx)
    paint(a, '#a07a50', w & head)
    paint(a, '#7a5a3a', w & ~head)
    # 前段朝前的格子補畫蓋不到 (保留底圖亮暗), 所以前段只改淺色、後段補畫往後退到 dz>-4 (翅膀前緣), 免得平塗和亮暗交錯成直條
    _front_side(a, ctx, only_pale=True)
    _owl_paint(a, ctx, rear_only=True, edge=-4)
    t = A(tmpl); changed = (a != t).any(-1)
    snap(a, ctx, of_part(ctx, OWL['pid']) & changed); return IMG(a)    # 只收改過的格子; 底圖的亮暗色不能被收成肚子的淺褐


VIEWS = {90: side, 180: back, 270: side}
