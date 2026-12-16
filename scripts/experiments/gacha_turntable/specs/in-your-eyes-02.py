"""窗簾 (in your eyes) — 立體轉盤規格。橫桿是棒子, 布做成前後起伏的摺子 (側面看得出波浪)"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = {}

AMP = 4.0         # 摺子前後起伏的幅度 (格)
PER = 12         # 原圖暗線 x=8,20,32,44…、亮線 x=14,26,38… → 一個摺子 12 格
T = 1.5          # 布厚的一半


def wave(x):     # 亮線那裡是往前凸的摺峰, 暗線那裡是往後凹的摺谷
    return AMP * np.cos(2 * math.pi * (x - 14) / PER)


def back(X, Y, Z, n):  # 背面: 布色, 正面摺峰的背後是凹下去的谷, 畫暗線; 上緣那條布頭是暗色
    if n[2] >= 0: return None
    if Y < 14: return '#5a3a7a'
    if int(math.floor(X)) % PER == 2: return '#5a3a7a'
    return '#7a5a9a'


def build(b):
    b.tube([(0, 0, 95, 11), (0, 12, 7, 12), (88, 12, 95, 12)])   # 橫桿 (含兩端的球頭)
    m = b.take((0, 12, 95, 95))
    xs, ys = b.to_spr(b.X, b.Yv, b.Z)
    xi, yi = np.floor(xs).astype(int), np.floor(ys).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    inside = np.zeros(b.X.shape, bool); inside[ok] = m[yi[ok], xi[ok]]
    # 每一欄 X 的布要蓋住左右半格之間的波形範圍, 斜的地方才不會斷成一條條縫
    w0, w1 = wave(b.X - .6), wave(b.X + .6)
    lo = b.Zc + np.minimum(np.minimum(w0, w1), wave(b.X)) - T
    hi = b.Zc + np.maximum(np.maximum(w0, w1), wave(b.X)) + T
    vox = inside & (b.Z >= lo) & (b.Z <= hi)
    b.add('pleat', m, vox, zc=b.Zc, hidden=back)


