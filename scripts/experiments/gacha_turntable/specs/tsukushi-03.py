"""燕子 (つくし) — 立體轉盤規格。複雜的"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = {}


def build(b):
    b.inflate(k=0.45)
    b.small_bits(30, anchor=(48, 48))
    # 身體: 沿著頭到尾根那條斜軸的橢球 (圓的體積, 不是一片)
    h = np.array(b.P(77, 40, 0), float)          # 頭的前端
    t = np.array(b.P(41, 52, 0), float)          # 尾根
    c = (h + t) / 2; u = (h - t); L = np.linalg.norm(u) / 2; u /= L * 2
    dx, dy, dz = b.X - c[0], b.Yv - c[1], b.Z - c[2]
    s = dx * u[0] + dy * u[1] + dz * u[2]                     # 沿身體軸
    px, py, pz = dx - s * u[0], dy - s * u[1], dz - s * u[2]
    r = np.sqrt(px ** 2 + py ** 2 + pz ** 2)
    R = 6.5 * np.sqrt(np.clip(1 - (s / L) ** 2, 0, 1)) * np.where(s > 0, 1.0, 0.85)
    vox = r <= R
    b.add('body', np.zeros((96, 96), bool), vox, zc=c[2], hidden='mirror')
    b.clip_to_sprite()
