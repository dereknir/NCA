"""七星菸 (ヘビースモーク) — 立體轉盤規格。方的
實體: 一包直立的方形紙盒香菸, 寬 43、深 22 (真的七星菸盒約 55×88×22mm), 開口露出白色錫箔內襯和一排排的菸。
原圖是斜畫的方盒子 (後面比前面往右偏 6 格、往上 6 列), 所以用斜畫相機 + 真的盒子:
- 盒身: 寬 43 (原圖第 26..68 欄)、高 53 (第 36..88 列)、深 22 的盒子。
  正面 = 原圖 (深藍盒身、金色帶子、白色貼標); 頂面 = 原圖右上那片深藍; 右側斜窄邊 = 斜畫相機轉出來的真側面。
- 金色帶子: 照原圖第 54–57 列的高度 (深金 / 淺金 / 淺金 / 深金) 繞盒子一整圈, 左右側和背面都有。
- 左右側面、背面、頂面: 素面深藍 (#2e4a8a), 不寫字、不加標誌, 不放貼標。
- 錫箔內襯: 立在盒口裡的白色方塊 (前後各留 1 格盒緣), 全部素白, 沒有條紋、虛線。
  頂面從前往後微微往下斜 (前緣在原圖第 24 列那條線上, 往後剛好藏在前緣後面), 右端往後收一點, 讓第 0 格看不到它的頂面和右側。
- 菸: 5 排 × 8 根 (前後間隔 4 格, 左右間隔 4 格), 每根 2×2 格粗, 上端橘色濾嘴、下面白色菸身, 插在內襯裡。
  後排每根都剛好躲在前排那根的後面, 所以第 0 格跟原圖一樣; 側面看是一排一根根分開的菸頭。
補畫 90/180/270: 照立體高度塗牆面 — 背面盒身色、左右側面 SIDE_LIT, 帶子四列實心繞一圈 (蓋掉原圖右側斜窄邊的深色, 不讓它轉到 270°)。
  SIDE_LIT 在第 0 格斜看時算圖暗兩階, 剛好等於原圖斜窄邊的 #1c2a5a; 帶子在第 0 格的右側斜面會露出一小段 (真實盒子本來就看得到)。
  keep=0.5 讓右側面靠上、靠前的邊也交給補畫; smooth=1 讓盒口邊緣的法向量夠正, 270° 盒口下不會多一條黑線。"""
import numpy as np
from parts import *
from paintkit import *

D = 22
K, KV, ZR = 6 / D, 6 / D - 0.2079, D / 2      # 往後 22 格往右偏 6 格、往上 6 列 (相機 12° 已給 4.6 列, kv 補其餘)
KW = dict(phi=12, oblique=dict(k=K, kv=KV, zref=ZR, fade=60), keep=0.5, smooth=1)   # keep 0.5: 右側面靠上、靠前的邊也交給補畫, 270° 才不會冒出原圖斜窄邊的深色點
BODY, SIDE, FOIL, TIP, PAPER = '#2e4a8a', '#1c2a5a', '#e3e8ee', '#e8a060', '#f4f0e8'
SIDE_LIT = '#1a3670'                       # 側面: 第 0 格斜看時暗兩階 = 原圖右側斜窄邊的 #1c2a5a
BAND = {54: '#c8a040', 55: '#f0d080', 56: '#f0d080', 57: '#c8a040'}   # 原圖帶子那四列
PID = {}


def geo(b):
    x0 = b.P(26, 60, ZR)[0]; x1 = b.P(69, 60, ZR)[0]
    top = b.P(40, 36, ZR)[1]; bot = b.P(40, 89, ZR)[1]
    return x0, x1, top, bot


def box_color(b):
    """盒子看不到的面: 帶子那四列 (用正面那片的高度) 是金色, 其他盒身色"""
    rows = [(b.P(40, r, ZR)[1], b.P(40, r + 1, ZR)[1], c) for r, c in BAND.items()]
    def fn(X, Y, Z, n):
        for y0, y1, c in rows:
            if y0 <= Y < y1: return c
        return BODY
    return fn


def build(b):
    x0, x1, top, bot = geo(b); Zc = b.Zc
    sx, sy = b.to_spr(b.X, b.Yv, b.Z)                # 每格在第 0 格落在原圖哪裡
    # 盒子
    vox = (b.X >= x0) & (b.X < x1) & (b.Yv >= top) & (b.Yv < bot) & (b.Z >= Zc - ZR) & (b.Z < Zc + ZR)
    PID['box'] = b.add('box', np.zeros(b.mask.shape, bool), vox, zc=Zc, hidden=('plain', BODY))   # 看不到的面先給素面盒身色, 牆面全部交給補畫 (帶子、側面深藍)
    # 菸: 5 排, 後排躲在前排正後面; 濾嘴 / 菸身照原圖的列分
    def cig_col(X, Y, Z, n):
        return TIP if b.to_spr(X, Y, Z)[1] < 20 else PAPER
    cig = np.zeros(b.occ.shape, bool)
    for zo in (8, 4, 0, -4, -8):
        for i in range(8):
            cx = b.P(33 + 4 * i, 20, zo)[0]
            cig |= (np.abs(b.X - cx) < 1) & (np.abs(b.Z - (Zc + zo)) < 1) & (sy >= 16) & (b.Yv < top + 2)
    PID['cig'] = b.add('cig', np.zeros(b.mask.shape, bool), cig, zc=Zc, hidden=cig_col)
    # 錫箔內襯: 頂面藏在第 24 列那條線後面, 右端往後收
    lx0 = b.P(30, 30, ZR - 1)[0]
    liner = (b.X >= lx0) & (sx < 66) & (sy >= 24.4) & (b.Yv < top + 2) & (b.Z >= Zc - ZR + 1) & (b.Z < Zc + ZR - 1)
    PID['liner'] = b.add('liner', np.zeros(b.mask.shape, bool), liner, zc=Zc, hidden=('plain', FOIL))
    b.dropped = b.clip_to_sprite(grow=1)
    # 菸和內襯再修一次 (不放寬), 菸之間的縫才不會被補起來
    b.clip_to_sprite(grow=0, keep=(PID['box'],))


def walls(tmpl, ctx):
    """盒子的側面、背面: 照立體高度整圈塗 — 盒身色 + 繞一圈的金色帶子 (實心四列)。
    左右側面用 SIDE_LIT, 第 0 格斜著看時算圖暗兩階, 剛好是原圖右側斜窄邊的 #1c2a5a; 背面用正面的盒身色"""
    a = A(tmpl); b = ctx['b']; x0, x1, top, bot = geo(b)
    box = of_part(ctx, PID['box'])
    wall = box & where3d(ctx, lambda X, Y, Z: Y > top - 0.6)
    side = wall & where3d(ctx, lambda X, Y, Z: (X < x0 + 1) | (X > x1 - 1))
    paint(a, BODY, wall & ~side)
    for r, c in BAND.items():
        y0 = b.P(40, r, ZR)[1]; y1 = b.P(40, r + 1, ZR)[1]
        paint(a, c, wall & where3d(ctx, lambda X, Y, Z, y0=y0, y1=y1: (Y >= y0) & (Y < y1)))
    snap(a, ctx)
    band = where3d(ctx, lambda X, Y, Z: (Y >= b.P(40, 54, ZR)[1]) & (Y < b.P(40, 58, ZR)[1]))
    paint(a, SIDE_LIT, side & ~band)     # 不 snap: 這個色在第 0 格斜看 (暗兩階) 剛好是原圖斜窄邊的 #1c2a5a
    return IMG(a)


VIEWS = {90: walls, 180: walls, 270: walls}
