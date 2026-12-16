"""問號 (うるわしきひと) — 立體轉盤規格。有厚度的問號擺件"""
import math
from parts import *
from paintkit import *

KW = dict(phi=6)                         # 擺件平視; 厚了以後低一點才不會從頂上多冒一排


def make_side(b, zc):
    """側壁 (朝左右上下) 用原圖擠出面的藍; 背面是平塗的淺藍, 只把正面那道白色反光鏡像過去 (背面不是一片素色)"""
    def side(X, Y, Z, n):
        if abs(n[2]) < 0.5: return '#5a6ac0'
        if n[2] < 0:
            sx, sy = b.to_spr(X, Y, 2 * zc - Z)
            xi, yi = int(math.floor(sx)), int(math.floor(sy))
            if 0 <= xi < 96 and 0 <= yi < 96 and tuple(b.a[yi, xi][:3]) == (255, 255, 255): return '#ffffff'
            return '#a8b8f8'
        # 朝前但 0° 被擋住的階梯面: 原圖的深藍描邊投影過來會在側壁裡變成一條黑線, 改成側壁的中藍
        sx, sy = b.to_spr(X, Y, Z)
        xi, yi = int(math.floor(sx)), int(math.floor(sy))
        if 0 <= xi < 96 and 0 <= yi < 96 and tuple(b.a[yi, xi][:3]) == (0x2a, 0x2a, 0x60): return '#5a6ac0'
        return None
    return side


def build(b):
    side = make_side(b, b.Zc)
    b.take((0, 0, 95, 95), {'#ddd6da'})   # 地上的影子交給算圖畫, 不做成立體
    # 原圖右下那圈深藍外框的最外一格: 擠出後會變成側壁前緣多一條黑線, 不做成立體, 交給算圖的描邊
    import numpy as np
    m = b.mask & (b.a[..., :3] == (0x2a, 0x2a, 0x60)).all(-1)
    out = ~b.mask | (b.a[..., :3] == (0xdd, 0xd6, 0xda)).all(-1)
    pad = np.pad(out, 1, constant_values=True)
    edge = pad[1:-1, 2:] | pad[2:, 1:-1]                # 右邊或下面就是外面
    b.claimed |= m & edge
    # 三顆小星光: 薄片
    for box in [(74, 16, 78, 20), (78, 22, 82, 26), (16, 28, 20, 32)]:
        b.flat(box, thick=2, hidden='mirror')
    # 問號的鉤: 整條一樣厚, 像一塊立起來的厚字
    b.flat((0, 0, 95, 70), thick=14, hidden=side)
    # 下面的點: 中間厚、邊緣薄, 接近一顆扁圓
    b.flat((0, 71, 95, 95), slab=(8, 12, 1.0), hidden=side)
    b.claimed[:] = True                      # 拿掉的碎線不要再補成薄片
