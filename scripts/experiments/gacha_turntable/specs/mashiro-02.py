"""緞帶 (真白) — 立體轉盤規格。
圈是一段往後鼓起的扁圓管 (實心) (結那頭收緊), 兩條尾巴沿長度前後彎 (長尾先往前再往後、短尾往後彎), 結是一顆小圓塊。
每一格立體都照自己的深度投影回原圖, 所以第 0 格還是原圖。"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict()

BODY = '#f6f4ef'


def build(b):
    m_all = b.take((0, 0, 95, 95))
    b.claimed[:] = True
    yy, xx = np.mgrid[0:96, 0:96]
    knot = m_all & ((xx - 41.5) ** 2 / 25 + (yy - 36.5) ** 2 / 16 <= 1)
    loop = m_all & ~knot & (yy <= 44) & (xx <= 37)
    longt = m_all & ~knot & ~loop & ((xx >= 45) | ((xx >= 44) & (yy <= 41)))
    short = m_all & ~knot & ~loop & ~longt

    # 圈每一欄的上下緣 (原圖列)
    top = np.full(96, np.nan); bot = np.full(96, np.nan)
    for x in range(96):
        ys = np.nonzero(loop[:, x])[0]
        if len(ys): top[x], bot[x] = ys.min(), ys.max() + 1

    zoff = b.Z - b.Zc                                    # 每格自己的深度
    ysp, xsp = b._ysp(zoff)
    xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    xi_c, yi_c = np.clip(xi, 0, 95), np.clip(yi, 0, 95)

    def hit(m):
        return ok & m[yi_c, xi_c]

    # --- 圈: 扁圓管, 截面是 (原圖列, 深度) 的橢圓 ---
    t = np.clip((41.0 - xsp) / 31.0, 0, 1)               # 0 = 結, 1 = 圈的尾端
    dz = 1.0 + 6.0 * np.sqrt(np.clip(t * 2.2, 0, 1))     # 前後半厚
    zc = -3.0 * t                                        # 越往外越往後
    tp, bt = top[xi_c], bot[xi_c]
    yc = (tp + bt) / 2; hh = np.maximum((bt - tp) / 2, 1.0)
    with np.errstate(invalid='ignore'):
        ey = (ysp - yc) / hh; ez = (zoff - zc) / dz
        rr = np.sqrt(ey * ey + ez * ez)
        shell = (rr <= 1.0)                      # 實心: 中空內壁會把正面的線投到背後
    v_loop = hit(loop) & np.nan_to_num(shell, nan=0).astype(bool)

    # --- 結: 小圓塊 ---
    rk = (xsp - 41.5) ** 2 / 25 + (ysp - 36.5) ** 2 / 16
    v_knot = hit(knot) & (np.abs(zoff) <= 4.0 * np.sqrt(np.clip(1 - rk, 0, 1)) + 0.6)

    # --- 長尾: 往前彎再往後收 ---
    s = np.clip((xsp - 44.0) / 46.0, 0, 1)
    zl = 8.0 * np.sin(math.pi * s * 1.25)
    v_long = hit(longt) & (np.abs(zoff - zl) <= 1.4 + 2.5 * np.clip(1 - s * 6, 0, 1))

    # --- 短尾: 往後彎, 末端回來一點 ---
    u = np.clip((ysp - 41.0) / 41.0, 0, 1)
    zs = -7.0 * np.sin(math.pi * u * 1.1)
    v_short = hit(short) & (np.abs(zoff - zs) <= 1.4 + 2.5 * np.clip(1 - u * 5, 0, 1))

    b.add('loop', loop, v_loop, zc=b.Zc, hidden=('plain', BODY))
    b.add('knot', knot, v_knot, zc=b.Zc, hidden=('plain', BODY))
    b.add('long', longt, v_long, zc=b.Zc, hidden=('plain', BODY))
    b.add('short', short, v_short, zc=b.Zc, hidden=('plain', BODY))

