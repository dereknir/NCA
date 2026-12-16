"""木吉他 (ワンルーム) — 立體轉盤規格。琴身有厚度、背板有中線、琴頸根部接到琴身"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict()

WOOD = '#c88a4a'      # 側板、背板、琴頸背面
LINE = '#7a3a1a'      # 背板中線
HEAD = '#4a2c18'      # 琴頭背面
CX = 48.0             # 琴身左右中線 (原圖 26..69)
BODY_T, BODY_Z = 12, -3.0     # 琴身厚 12, 中心往後 3 → 正面在 Zc+3
NECK_T, NECK_Z = 5, 0.5       # 琴頸厚 5 → 正面也在 Zc+3, 背面 Zc-2


def body_hidden(X, Y, Z, n):
    if n[2] > 0.3:
        return None                       # 朝前的照原圖
    if n[2] < -0.5 and abs(X - CX) < 0.6:
        return LINE                       # 背板中線
    return WOOD


def neck_hidden(b):
    yh = b.P(CX, 9.5, NECK_Z)[1]          # 琴頭 / 琴頸分界
    def f(X, Y, Z, n):
        if n[2] > 0.3:
            return None
        return HEAD if Y < yh else WOOD
    return f


def build(b):
    # 琴身 (先認領, 弦和指板在琴身上那段跟著琴身正面)
    b.flat((0, 35, 95, 95), thick=BODY_T, zoff=BODY_Z, hidden=body_hidden)
    # 琴頸 + 琴頭
    b.flat((0, 0, 95, 34), thick=NECK_T, zoff=NECK_Z, hidden=neck_hidden(b))
    # 琴頸根部 (heel): 琴頸背面往下慢慢加厚, 接到琴身背板
    Zc = b.Zc
    ytop = b.P(CX, 24, 0)[1]
    ybot = b.P(CX, 38, 0)[1]
    zback_neck = Zc + NECK_Z - NECK_T / 2
    zback_body = Zc + BODY_Z - BODY_T / 2 + 0.5
    t = np.clip((b.Yv - ytop) / (ybot - ytop), 0, 1)
    zmin = zback_neck - t ** 1.5 * (zback_neck - zback_body)
    half = 2.6 + 0.6 * t                  # 根部比琴頸窄一點, 往下稍微變寬
    vox = ((np.abs(b.X - CX) <= half) & (b.Yv >= ytop) & (b.Yv <= ybot + 2)
           & (b.Z >= zmin) & (b.Z <= zback_neck + 1))
    b.add('heel', np.zeros((96, 96), bool), vox, zc=Zc + NECK_Z, hidden=('plain', WOOD))
    b.clip_to_sprite()
    b.claimed[:] = True                   # 拿掉的碎線不要再補成薄片
