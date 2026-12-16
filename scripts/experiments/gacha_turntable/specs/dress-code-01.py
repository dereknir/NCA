"""睫毛夾 (ドレスコード) — 立體轉盤規格。
夾口是一條往後彎的弧 (兩端往後收 9 格), 夾片墊片是一條 6 格厚的條; 兩支把手 3 格粗、前後錯開 6 格,
指環 4 格厚、跟著把手錯開並往外斜 (每往外 1 格往後 0.6 格; 側面看是兩個有厚度、前後錯開的窄橢圓),
中間的彈簧塊 13 格厚、前後凸出把手。相機只往下看 5° (原圖是平視畫的; 12° 時夾口細線之間的空隙會被後面的格子補滿)。
每一格用它自己的深度投影回原圖 (沿視線長厚度), 所以第 0 格的輪廓跟原圖一樣。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=5)


def _extrude(b, name, m, zs, T, hidden='mirror'):
    """原圖 m 那幾格長成立體: 每格中心深度 = zs(x) (離轉軸往前幾格), 厚 T"""
    zoff = b.Z - b.Zc
    ysp, xsp = b._ysp(zoff)                       # 每格用自己的深度投影回原圖
    xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    inside = np.zeros(b.X.shape, bool); inside[ok] = m[yi[ok], xi[ok]]
    zc = zs(np.clip(xsp, 0, 95))
    vox = inside & (np.abs(zoff - zc) <= T / 2)
    return b.add(name, m, vox, zc=b.Zc, hidden=hidden)


def _head_hidden(b, m, zs):
    """夾口的看不到的面: 朝左右的面是一片銀色金屬; 朝後的面照「這一格在夾口弧上的對面」鏡像
    (弧的中心不在轉軸, 所以要用每一欄自己的深度來鏡像, 不然黑色、粉紅色的線會錯位變成條紋)"""
    def f(X, Y, Z, n):
        if abs(n[0]) > abs(n[2]) + 0.1: return '#e3e8ee'
        zc = b.Zc + zs(min(max(X, 0), 95))
        sx, sy = b.to_spr(X, Y, 2 * zc - Z)
        xi, yi = int(math.floor(sx)), int(math.floor(sy))
        for dy in (0, 1, -1, 2, -2):
            y = yi + dy
            if 0 <= xi < 96 and 0 <= y < 96 and m[y, xi]: return hexat(b.a, xi, y)
        return None
    return f


def build(b):
    cx = 48.5
    # 夾口: 弧形, 中間在前、兩端往後彎 9 格 (側面看是一個 C 形的金屬框)
    hz = lambda x: 1 - 9 * ((x - cx) / 26) ** 2
    # 黑色夾片 + 粉紅墊片單獨一條, 比外框再厚一點, 側面看是一整條乾淨的墊片
    pad = b.take((0, 0, 95, 35), colors={'#15161b', '#e88a9a'})
    b.pad = _extrude(b, 'pad', pad, hz, 6, hidden=_head_hidden(b, pad, hz))
    head = b.take((0, 0, 95, 35))
    b.head = _extrude(b, 'head', head, hz, 5, hidden=_head_hidden(b, head, hz))
    # 兩支把手: 左支往前 2 格、右支往後 2 格, 側面看是兩根在鉸鏈交會的桿子
    az = lambda x: np.where(x < cx, 3.0, -3.0)
    # 彈簧塊 (把手中間那塊): 前後各凸出把手 2 格
    spring = b.take((45, 58, 50, 62))
    _extrude(b, 'spring', spring, lambda x: 0 * x, 13)
    arms = b.take((36, 36, 60, 62))
    _extrude(b, 'arms', arms, az, 3)
    # 指環: 跟著各自的把手前後錯開, 再繞直立軸斜一點, 側面看是兩個窄橢圓
    rz = lambda x: np.where(x < cx, 3.0 - 0.6 * (x - 36.5), -3.0 + 0.6 * (x - 60.5))
    rings = b.take((0, 62, 95, 95))
    _extrude(b, 'rings', rings, rz, 4)
    b.claimed[:] = True
    b.clip_to_sprite()                       # 0° 時落在原圖輪廓外的格子挖掉


def _blobs(m):
    """m 的 8 連通塊, 一塊一個遮罩"""
    seen = np.zeros_like(m); out = []
    for y0, x0 in zip(*np.nonzero(m)):
        if seen[y0, x0]: continue
        comp = np.zeros_like(m); st = [(y0, x0)]; seen[y0, x0] = True
        while st:
            y, x = st.pop(); comp[y, x] = True
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    v, u = y + dy, x + dx
                    if 0 <= v < m.shape[0] and 0 <= u < m.shape[1] and m[v, u] and not seen[v, u]:
                        seen[v, u] = True; st.append((v, u))
        out.append(comp)
    return out


def side(tmpl, ctx):
    """側面 (90/270): 夾口外框是一片乾淨的銀色金屬 (不要正面那幾條細線擠成雜點),
    墊片是一條黑色夾片, 下緣一格粉紅色"""
    b = ctx['b']
    a = A(tmpl)
    paint(a, '#e3e8ee', of_part(ctx, b.head))
    pm = of_part(ctx, b.pad)
    # 墊片兩端繞到後面只露出一兩格, 看起來像雜點: 小於 8 格的碎塊塗回框的銀色
    for comp in _blobs(pm):
        if comp.sum() < 8:
            paint(a, '#e3e8ee', comp); pm = pm & ~comp
    paint(a, '#15161b', pm)
    low = pm & ~np.vstack([pm[1:], np.zeros((1, pm.shape[1]), bool)])
    paint(a, '#e88a9a', low)
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: side, 270: side}
