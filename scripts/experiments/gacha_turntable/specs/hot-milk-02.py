"""毛線襪 (ホットミルク) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}

CREAM, RIB, EDGE = '#e8dcc0', '#d4c4a0', '#b8a47c'
GREEN, INK = '#1f4a3a', '#15161b'
PINK, PINKD = '#f0a0b0', '#d87890'


def build(b):
    b.inflate(k=0.7)
    b.small_bits(30, anchor=(48, 48))


def _groups(a):
    """把底圖每一格歸到 襪身 / 綠色(腳跟、腳尖) / 襪口 三類 (看最接近哪個原圖色)"""
    pal = {CREAM: 'c', RIB: 'c', EDGE: 'c', GREEN: 'g', INK: 'g', PINK: 'p', PINKD: 'p'}
    keys = list(pal)
    P = np.array([H(k)[:3] for k in keys], float)
    rgb = a[..., :3].astype(float)
    d = ((rgb[..., None, :] - P[None, None]) ** 2).sum(-1)
    lab = np.array([pal[k] for k in keys])[d.argmin(-1)]
    m = sil(a)
    return m & (lab == 'c'), m & (lab == 'g'), m & (lab == 'p')


def _knit_green(a, g):
    """綠色腳跟、腳尖: 先整片平塗, 再補針目: 每 4 列一排 2 格長的短橫線, 上下排錯開 (像織出來的一針一針), 內縮一格不碰外緣"""
    paint(a, GREEN, g)
    inner = erode(g)
    ys, xs = np.mgrid[:a.shape[0], :a.shape[1]]
    row = ys % 4 == 1
    stag = ((xs + (ys // 4) * 2) % 4) < 2
    paint(a, INK, inner & row & stag)


def side(tmpl, ctx):
    """90° = 從腳跟那頭看, 270° = 從腳尖那頭看: 襪身補直羅紋, 綠色那塊補針目、去掉中間那條黑線"""
    a = A(tmpl)
    c, g, p = _groups(a)
    paint(a, CREAM, c)
    # 直羅紋: 跟原圖一樣每 4 欄一條, 留邊, 離綠色兩格就停
    xs = np.ones((a.shape[0], 1), int) * np.arange(a.shape[1])[None, :]
    rib = erode(c) & ((xs - int(ctx.get('axis_u', 64)) if isinstance(ctx, dict) else xs - 64) % 4 == 2)
    rib &= ~dilate(g, 2)
    paint(a, RIB, rib)
    _knit_green(a, g)
    snap(a, ctx)
    return IMG(a)


def back(tmpl, ctx):
    """背面 (另一側): 鏡像已有羅紋, 只在腳跟、腳尖綠色上補針目"""
    a = A(tmpl)
    c, g, p = _groups(a)
    _knit_green(a, g)
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: side, 180: back, 270: side}
