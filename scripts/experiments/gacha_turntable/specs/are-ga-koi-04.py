"""娃娃屋 (あれが恋だったのかな) — 立體轉盤規格。方的
真的形狀: 前面整個打開的盒狀娃娃屋 (MV 裡那種紙盒小屋), 寬 81、高 58 (不含屋頂)、深 36, 底部貼地。
- 相機: 原圖是正面平視的立面圖 (屋頂三角形中間是空的, 頂面看不到), 所以第 0 格用「平視」:
  斜畫相機 k=0、kv=-sin(12°) 把往下看的角度在正面那一刻抵銷, 轉開 60° 後恢復成往下看 12°, 才看得到地板和屋頂。
- 外殼: 左右牆 4 格厚、天花板 3 格、底座 3 格、背牆 3 格; 前緣 = 原圖米白邊框 + 咖啡色外框。
  * 外面 (左、右、背面): 米白色橫向牆板 (淺灰米色的板縫每 4 列一條)、四個角一條咖啡色收邊、底下一條咖啡色基座線。
  * 左右外牆各有一扇白框方窗 (十字窗格、淡藍玻璃)。
  * 背面外牆: 跟室內同一扇拱形窗 (窗是穿過牆的, 所以位置一樣)、門也是穿過牆的藍色門 (門把同一邊),
    門外有三階木頭台階下到地面 (踏面淺木、踢面深木、兩側咖啡) (門檻在室內地板高度)。
  * 屋頂頂上 (盒子頂面) 米白。底面咖啡色。
  * 裡面: 左右內牆、天花板內側都是粉紅碎花壁紙 (跟原圖一樣的紅點綠葉, 錯開的格子排列)。
- 地板: 室內一塊木頭地台 (原圖木板那一段是地台的正面), 頂面平塗木色 (板縫在斜角會碎成點, 所以不畫)。
- 屋頂: 兩片斜屋頂板, 截面就是原圖的紅色人字梁, 前後各多出 2 格屋簷; 屋頂下的三角形前後都是開的 (平視時才不會擋到)。
  頂面是一排排紅色瓦片 (深紅瓦縫平行屋簷), 底面深紅。
- 家具 (真的立體, 都靠著背牆擺在地板上):
  * 粉紅小櫃: 深 8, 頂面淡粉、邊框深粉。
  * 桌子: 紅白格子桌布 (頂面格紋、四邊垂布同原圖花樣)、四隻淡灰桌腳 (後面兩隻也有)。
  * 藍門、拱形窗: 在背牆上凸出 1 格的浮雕。
- 第 0 格: 平視投影跟原圖一格一格對齊; 桌腳在原圖往下畫到地板正面上 (第 73..76 列), 立體裡桌腳站在地板頂面, 那幾格是地板正面帶著桌腳色。"""
import math
import numpy as np
from parts import *
from paintkit import *

PHI = 12
KW = dict(phi=PHI, oblique=dict(k=0.0, kv=-math.sin(math.radians(PHI)), zref=0.0, fade=60))

ROOFD, ROOF, FRAME, CREAM, ROSE, PINK, DOT, LEAF = '#7a1424', '#c8283c', '#a8743a', '#f4f0e8', '#d87890', '#f2c4cc', '#d8505a', '#5fc24a'
WFRAME, GLASS, WHITE, DOORD, DOOR, DOORL, KNOB, CHEST, LEG, WOOD, WOODL = (
    '#b9c1cc', '#d0ecff', '#ffffff', '#1d4f9c', '#2f74c8', '#8ab0f5', '#f8d040', '#f4a6c0', '#d8d0c0', '#e0b880', '#c8955a')

HD = 18                      # 半深 (盒子 Z 從 Zc-18 到 Zc+18)
WT = 3                       # 背牆厚


def dom(n):
    """法向量最朝哪個軸: (軸, 正負)"""
    k = int(np.argmax(np.abs(n))); return k, (1 if n[k] > 0 else -1)


def build(b):
    Zc = b.Zc
    def yr(r): return b.P(0, r, 0)[1]                       # 原圖第 r 列的上緣 → 立體 Y
    def rows(r0, r1): return (b.Yv >= yr(r0)) & (b.Yv < yr(r1 + 1))
    def cols(x0, x1): return (b.X >= x0) & (b.X < x1 + 1)
    def zs(z0, z1): return (b.Z >= Zc + z0) & (b.Z < Zc + z1)
    def spr(X, Y, Z):
        sx, sy = b.to_spr(X, Y, Z); return int(math.floor(sx)), int(math.floor(sy))
    def scol(X, Y, Z): return b.col.get(spr(X, Y, Z))
    zback, zin = -HD, -HD + WT                               # 背牆外面、背牆裡面
    b.zin = zin

    # 壁紙: 粉紅底, 紅點每 6 列一排、每排錯開 4 格; 最上面兩排紅點右邊一格綠葉
    def paper(u, r):
        u, r = int(math.floor(u)), int(math.floor(r))
        if (r - 37) % 12 == 0 and u % 8 == 0 or (r - 43) % 12 == 0 and u % 8 == 4: return DOT
        if r == 37 and u % 8 == 1 or r == 43 and u % 8 == 5: return LEAF    # 綠葉只在最上面兩排 (同原圖)
        return PINK

    # 外牆: 米白牆板, 每 4 列一條板縫; 基座線
    def siding(r, edge=False):
        r = int(math.floor(r))
        if edge or r >= 87 or r <= 30: return FRAME
        if r >= 84: return CREAM if r < 87 else FRAME
        return LEG if (r - 34) % 4 == 3 else CREAM

    def win(u, r, u0, r0, w=10, h=12):
        """白框十字方窗 (u0, r0 = 左上)"""
        if not (u0 <= u < u0 + w and r0 <= r < r0 + h): return None
        if u < u0 + 1 or u >= u0 + w - 1 or r < r0 + 1 or r >= r0 + h - 1: return WFRAME
        if abs(u - (u0 + w / 2)) < .6 or abs(r - (r0 + h / 2)) < .6: return WHITE
        return GLASS

    # ---------- 屋頂: 原圖的人字梁沿 Z 拉長 (前後各多 2 格屋簷) ----------
    rm = np.zeros((96, 96), bool)
    for (x, y), c in b.col.items():
        if y <= 30 and hexat(b.a, x, y) in (ROOFD, ROOF): rm[y, x] = True
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.clip(np.floor(sx).astype(int), 0, 95), np.clip(np.floor(sy).astype(int), 0, 95)
    roofvox = rm[yi, xi] & zs(-HD - 2, HD + 2)
    def roof_h(X, Y, Z, n):
        k, s = dom(n)
        if k == 2: return scol(X, Y, Z) or ROOF            # 前後兩端: 截面就是原圖的梁
        if n[1] > 0.3: return ROOFD                         # 底面
        r = b.to_spr(X, Y, Z)[1]
        return ROOFD if int(math.floor(r)) % 4 == 0 else ROOF   # 瓦片一排排, 瓦縫平行屋簷
    b.roof = b.add('roof', np.zeros((96, 96), bool), roofvox, zc=Zc, hidden=roof_h)
    b.set_outline(b.roof, ROOFD)

    # ---------- 外殼 (左右牆、天花板、底座) ----------
    outer = cols(8, 88) & rows(30, 87) & zs(zin, HD)
    cav = cols(12, 84) & rows(33, 84)
    def shell_h(X, Y, Z, n):
        k, s = dom(n)
        r = b.to_spr(X, Y, Z)[1]
        if k == 2 and s > 0: return scol(X, Y, Z) or CREAM
        inside = (k == 0 and (X < 12.5 and s > 0 or X > 84.5 and s < 0) and 32 <= r < 85) or (k == 1 and s > 0 and 31 <= r < 34 and 11 <= X < 86)
        if inside:                                           # 內牆、天花板內側: 壁紙 (看朝向判斷是開口裡那一面)
            if k == 1: return PINK
            return paper(Z - Zc + 40, r)
        if k == 1: return CREAM if s < 0 else FRAME         # 頂面米白、底面咖啡
        # 左右外牆
        zz = Z - Zc
        if zz > HD - 1: return FRAME                         # 前緣收邊
        c = win(zz, r, -5, 44, 10, 13)
        return c or siding(r)
    # 開口那一圈 (左右牆內緣、天花板內緣): 描邊用米白, 正面時跟原圖的米白邊框一樣 (外圈還是咖啡色)
    rim = (cols(11, 11) | cols(85, 85) | rows(32, 32)) & cols(11, 85) & rows(32, 84)
    b.shell = b.add('shell', np.zeros((96, 96), bool), outer & ~cav & ~rim, zc=Zc, hidden=shell_h)
    b.rim = b.add('rim', np.zeros((96, 96), bool), outer & ~cav & rim, zc=Zc, hidden=shell_h)
    b.set_outline(b.shell, FRAME); b.set_outline(b.rim, CREAM)

    # ---------- 背牆 ----------
    bw = cols(8, 88) & rows(30, 87) & zs(zback, zin)
    def back_h(X, Y, Z, n):
        k, s = dom(n)
        x, r = spr(X, Y, Z)
        if k == 2 and s > 0:                                 # 室內那面: 原圖的壁紙、窗、門; 被家具擋住的地方補壁紙
            c = b.col.get((x, r))
            if r >= 63 and x < 63 or c in (CHEST, LEG, WOOD, WOODL) or c is None: return paper(X, r)
            if c == WHITE and r >= 63: return paper(X, r)
            return c
        if k == 2:                                           # 外面那面
            if X < 9 or X >= 88: return FRAME
            if 29 <= x <= 51 and 38 <= r <= 61:              # 拱形窗 (穿過牆, 位置跟室內一樣)
                c = b.col.get((x, r))
                if c == LEAF: c = GLASS
                if c in (WFRAME, GLASS, WHITE): return c
            if 67 <= x <= 79 and 44 <= r <= 72:              # 門 (穿過牆, 門把同一邊)
                if x in (67, 79) or r == 44: return DOORD
                if x == 69: return DOORL
                if x == 77 and r == 59: return KNOB
                return DOOR
            return siding(r)
        if k == 1: return CREAM if s < 0 else FRAME
        return siding(r)
    b.back = b.add('back', np.zeros((96, 96), bool), bw, zc=Zc, hidden=back_h)

    # 門、窗: 背牆上凸出 1 格
    dz = zs(zin, zin + 1)
    door = cols(67, 79) & rows(44, 72) & dz
    def door_h(X, Y, Z, n):
        k, s = dom(n)
        if k == 2 and s > 0: return scol(X, Y, Z) or DOOR
        return DOORD
    b.door = b.add('door', np.zeros((96, 96), bool), door, zc=Zc, hidden=door_h)
    wm = np.zeros((96, 96), bool)
    for (x, y), c in b.col.items():
        if 29 <= x <= 51 and 38 <= y <= 61 and hexat(b.a, x, y) == WFRAME: wm[y, x] = True
    wvox = wm[yi, xi] & dz
    b.win = b.add('win', np.zeros((96, 96), bool), wvox, zc=Zc, hidden=lambda X, Y, Z, n: scol(X, Y, Z) if dom(n) == (2, 1) else WFRAME)

    # ---------- 地板地台 ----------
    fl = cols(12, 84) & rows(73, 84) & zs(zin, HD)
    def floor_h(X, Y, Z, n):
        k, s = dom(n)
        if k == 2 and s > 0: return scol(X, Y, Z) or WOOD
        if k == 1 and s < 0: return WOOD                                          # 頂面平塗木色 (板縫在斜角會變成碎點)
        return WOOD
    b.floor = b.add('floor', np.zeros((96, 96), bool), fl, zc=Zc, hidden=floor_h)

    # ---------- 門外台階 (三階, 從門檻下到地面) ----------
    st = np.zeros_like(fl)
    for i, (r0, z0) in enumerate(((73, zback - 3), (78, zback - 6), (83, zback - 9))):
        st |= cols(68, 78) & rows(r0, 87) & zs(z0, z0 + 3)
    def step_h(X, Y, Z, n):
        k, s = dom(n)
        if k == 1 and s < 0: return WOOD                     # 踏面
        if k == 2: return WOODL                              # 踢面
        return FRAME                                         # 兩側
    b.steps = b.add('steps', np.zeros((96, 96), bool), st, zc=Zc, hidden=step_h)

    # ---------- 粉紅小櫃 ----------
    ch = cols(14, 24) & rows(64, 72) & zs(zin, zin + 8)
    def chest_h(X, Y, Z, n):
        k, s = dom(n)
        x, r = spr(X, Y, Z)
        if k == 2 and s > 0: return b.col.get((x, r)) or CHEST
        if k == 1: return ROSE if s < 0 and (X < 15 or X >= 24 or Z < Zc + zin + 1 or Z >= Zc + zin + 7) else (WHITE if s < 0 else ROSE)
        zz = Z - Zc - zin
        if r <= 64 or r >= 72 or zz < 1 or zz >= 7: return ROSE
        if r == 65: return WHITE
        return CHEST
    b.chest = b.add('chest', np.zeros((96, 96), bool), ch, zc=Zc, hidden=chest_h)
    b.set_outline(b.chest, ROSE)

    # ---------- 桌子: 格子桌布 + 四隻腳 ----------
    t0, t1 = zin + 2, zin + 14
    tb = cols(28, 51) & rows(64, 69) & zs(t0, t1)
    def table_h(X, Y, Z, n):
        k, s = dom(n)
        x, r = spr(X, Y, Z)
        if k == 2 and s > 0 and Z > Zc + t1 - 1: return b.col.get((x, r)) or WHITE
        if k == 1 and s < 0:                                 # 桌面: 紅白格子
            u, v = int(math.floor(X)) - 28, int(math.floor(Z - Zc - t0))
            if u in (0, 23) or v in (0, 11): return ROOF
            return ROOF if (u % 4 == 2 or v % 4 == 2) else WHITE
        if k == 1: return ROOF
        u = (Z - Zc - t0) if k == 0 else X - 28              # 四邊垂布: 上下紅邊、白底紅點
        if r <= 64 or r >= 69: return ROOF
        if r in (66, 68) and int(math.floor(u)) % 4 == (2 if r == 66 else 0): return ROOF
        return WHITE
    b.table = b.add('table', np.zeros((96, 96), bool), tb, zc=Zc, hidden=table_h)
    b.set_outline(b.table, ROOF)
    legs = np.zeros_like(tb)
    for lx in (30, 50):
        for lz in (t0 + 1, t1 - 2):
            legs |= cols(lx, lx) & rows(70, 72) & zs(lz, lz + 1)
    b.legs = b.add('legs', np.zeros((96, 96), bool), legs, zc=Zc, hidden=('plain', LEG))
    b.set_outline(b.legs, LEG)
    b.set_outline(b.back, FRAME); b.set_outline(b.floor, FRAME)

    b.dropped = b.clip_to_sprite(grow=1)
