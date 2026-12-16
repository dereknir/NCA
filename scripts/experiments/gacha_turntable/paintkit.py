"""補畫背面、側面用的小工具 (給 specs/<id>.py 的 VIEWS 函式用)。
底圖 = 目前形狀在那個角度的樣子 (128×128, 沒有描邊、沒有影子)。這裡的函式都直接改 numpy 陣列 a (RGBA),
而且預設只畫在物件輪廓裡面 (clip=True), 所以不會畫出界。顏色一律用 '#rrggbb'。
原則: 只用這個物件原圖裡有的顏色 (陰影交給算圖自動加); 不要在輪廓最外圈畫描邊 (算圖會自己畫);
光固定在左上, 底圖已經帶著那個角度的亮暗 —— 補畫時保持同樣的亮暗關係。

常用寫法:
    from paintkit import *
    def back(tmpl, ctx):
        a = A(tmpl)
        head = region(a, 20, 10, 60, 40)            # 頭那一塊 (畫面座標)
        paint(a, '#6b4a2e', head)                    # 後腦勺塗成頭髮色
        rect(a, 30, 50, 40, 52, '#2e4a7a')          # 加一條細節
        return IMG(a)
    VIEWS = {180: back}
畫面座標: 第 0 格時原圖左上角在 ctx['off'] (所以原圖第 (x, y) 格 = 畫面 (x + off[0], y + off[1]));
轉到 180 度時左右相反, 轉軸那一欄 ctx['axis_u'] 不動: 原圖第 x 欄大約出現在畫面 2*axis_u - (x + off[0]) 欄。"""
from collections import Counter
import numpy as np
from PIL import Image, ImageDraw

W = 128


def H(h): return np.array([int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), 255], np.uint8)
def A(img): return np.array(img.convert('RGBA')).copy()
def IMG(a): return Image.fromarray(a.astype(np.uint8), 'RGBA')
def sil(a): return a[..., 3] > 0
def hexof(a, x, y): return '#%02x%02x%02x' % tuple(a[y, x, :3])
def colors(a, where=None):
    m = sil(a) if where is None else (where & sil(a))
    ys, xs = np.nonzero(m)
    return Counter(hexof(a, x, y) for x, y in zip(xs, ys))
def where_color(a, *hexes):
    m = np.zeros(a.shape[:2], bool)
    for h in hexes: m |= np.all(a[..., :3] == H(h)[:3], -1) & sil(a)
    return m
def region(a, x0, y0, x1, y1):
    """畫面上 (x0, y0)-(x1, y1) 含頭尾那一塊, 只算輪廓裡面"""
    m = np.zeros(a.shape[:2], bool); m[max(0, y0):y1 + 1, max(0, x0):x1 + 1] = True
    return m & sil(a)
def ellipse_mask(a, cx, cy, rx, ry):
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    return (((xx + .5 - cx) / rx) ** 2 + ((yy + .5 - cy) / ry) ** 2 <= 1) & sil(a)
def erode(m, n=1):
    m = m.copy()
    for _ in range(n):
        k = m.copy(); k[1:, :] &= m[:-1, :]; k[:-1, :] &= m[1:, :]; k[:, 1:] &= m[:, :-1]; k[:, :-1] &= m[:, 1:]; m = k
    return m
def dilate(m, n=1):
    m = m.copy()
    for _ in range(n):
        k = m.copy(); k[1:, :] |= m[:-1, :]; k[:-1, :] |= m[1:, :]; k[:, 1:] |= m[:, :-1]; k[:, :-1] |= m[:, 1:]; m = k
    return m
def ring(m): return m & ~erode(m)


def paint(a, color, where):
    """where 那幾格塗成 color (只在輪廓裡)"""
    w = where & sil(a); a[w] = H(color); return a
def recolor(a, mapping, where=None):
    """換色: mapping = {'#舊': '#新'}; where 不給就整張"""
    base = sil(a) if where is None else (where & sil(a))
    for old, new in mapping.items():
        m = base & np.all(a[..., :3] == H(old)[:3], -1); a[m] = H(new)
    return a
def rect(a, x0, y0, x1, y1, color, clip=True):
    m = np.zeros(a.shape[:2], bool); m[max(0, y0):y1 + 1, max(0, x0):x1 + 1] = True
    if clip: m &= sil(a)
    a[m] = H(color); return a
def ellipse(a, cx, cy, rx, ry, color, clip=True):
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    m = ((xx + .5 - cx) / rx) ** 2 + ((yy + .5 - cy) / ry) ** 2 <= 1
    if clip: m &= sil(a)
    a[m] = H(color); return a
def line(a, x0, y0, x1, y1, color, clip=True):
    n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
    for i in range(n + 1):
        x = round(x0 + (x1 - x0) * i / n); y = round(y0 + (y1 - y0) * i / n)
        if 0 <= x < a.shape[1] and 0 <= y < a.shape[0] and (not clip or a[y, x, 3] > 0): a[y, x] = H(color)
    return a
def pixels(a, pts, color, clip=True):
    for x, y in pts:
        if 0 <= x < a.shape[1] and 0 <= y < a.shape[0] and (not clip or a[y, x, 3] > 0): a[y, x] = H(color)
    return a


def sprite_canvas(ctx, mirror=False):
    """原圖放到畫面座標 (128×128): mirror=True 時對轉軸左右翻 (轉到 180 度時, 原圖那面的東西大約在這些位置)"""
    spr = np.array(ctx['sprite'].convert('RGBA')); out = np.zeros((W, W, 4), np.uint8)
    ox, oy = ctx['off']
    for y in range(spr.shape[0]):
        for x in range(spr.shape[1]):
            if spr[y, x, 3] == 0: continue
            u, v = x + ox, y + oy
            if mirror: u = int(round(2 * ctx['axis_u'] - u - 1))
            if 0 <= u < W and 0 <= v < W: out[v, u] = spr[y, x]
    return out
def sprite_colors(ctx):
    """原圖用到的顏色 (由多到少)"""
    spr = np.array(ctx['sprite'].convert('RGBA')); ys, xs = np.nonzero(spr[..., 3] > 0)
    return [h for h, _ in Counter('#%02x%02x%02x' % tuple(spr[y, x, :3]) for x, y in zip(xs, ys)).most_common()]


# ---------- 用立體座標來畫 (比畫面座標穩: 形狀改了也會跟著對) ----------
def hits(ctx):
    """這個角度畫面上每一格打到立體的哪一格: 回傳 dict(X, Y, Z = 那一格的立體座標 (沒打到 = nan), N = 那一格朝哪 (物件自己的方向, 3 個分量),
    part = 第幾個零件 (沒打到 = -1))。N 的方向: x 往右、y 往下、z 朝原圖正面 (0 度時朝鏡頭)。"""
    if '_hits' in ctx: return ctx['_hits']
    b, m = ctx['b'], ctx['model']
    occ = b.occ
    axis, vshift = m.axis, m.vshift
    X = np.full((W, W), np.nan); Y = np.full((W, W), np.nan); Z = np.full((W, W), np.nan)
    N = np.zeros((W, W, 3)); part = -np.ones((W, W), int)
    for u, v, (x, y, z) in b.hit_pass(occ, ctx['deg'], axis, vshift):
        X[v, u], Y[v, u], Z[v, u] = x + .5, y + .5, z + .5
        N[v, u] = m.N[x, y, z]; part[v, u] = occ[x, y, z] - 1
    ctx['_hits'] = dict(X=X, Y=Y, Z=Z, N=N, part=part)
    return ctx['_hits']
def facing(ctx, n, cos_min=0.75):
    """畫面上「那一格的表面朝 n 這個方向」的地方 (n = 物件自己的方向, 例如 (0, 0, -1) = 背面、(-1, 0, 0) = 左側、(0, -1, 0) = 頂面)"""
    h = hits(ctx); n = np.array(n, float); n = n / np.linalg.norm(n)
    return (h['part'] >= 0) & ((h['N'] @ n) >= cos_min)
def where3d(ctx, fn):
    """畫面上「打到的那一格立體座標滿足 fn(X, Y, Z)」的地方, 例如 where3d(ctx, lambda X, Y, Z: abs(Y - 68.5) < .6) = 高度 68 那一圈"""
    h = hits(ctx); ok = h['part'] >= 0
    with np.errstate(invalid='ignore'):
        r = np.asarray(fn(h['X'], h['Y'], h['Z']), bool)
    return ok & r
def of_part(ctx, *pids):
    """畫面上屬於這幾個零件的地方 (零件編號 = 加零件時回傳的數字)"""
    return np.isin(hits(ctx)['part'], pids)
def sprite_at(ctx, X, Y, Z):
    """立體的一點在原圖上是什麼顏色 (轉到正面時那一點落在原圖哪一格); 原圖那格空的就回傳 None"""
    b = ctx['b']; sx, sy = b.to_spr(X, Y, Z); x, y = int(np.floor(sx)), int(np.floor(sy))
    return b.col.get((x, y))


def snap(a, ctx, where=None):
    """把不是原圖顏色的格子換成最接近的原圖顏色 (where 不給 = 整張輪廓裡)。補畫完最後呼叫一次, 就不會留下底圖算好的亮暗色"""
    pal = np.array([H(h)[:3] for h in sprite_colors(ctx)], float)
    m = sil(a) if where is None else (where & sil(a))
    ys, xs = np.nonzero(m)
    if not len(xs): return a
    px = a[ys, xs, :3].astype(float)
    d = ((px[:, None, :] - pal[None, :, :]) ** 2).sum(-1)
    k = d.argmin(1); ok = d[np.arange(len(k)), k] > 0
    a[ys[ok], xs[ok], :3] = pal[k[ok]].astype(np.uint8)
    return a
