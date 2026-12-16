"""熊貓布偶裝 (パンダガール) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

KW = {}

BK, WH = '#24202a', '#ffffff'


def smooth_inflate(b, k=0.9, cap=30, hidden=None, passes=3):
    """跟 b.inflate 一樣鼓起來, 但厚度圖先在輪廓裡抹平幾次: 手臂和身體交界的厚度不會一階一階跳,
    側面 (尤其 270° 右手臂、右腳) 的法向量才不會亂跳成灰斜紋和雜點。輪廓不變, 第 0 格不變"""
    import numpy as np
    from flat import local_max
    from parts import dist_inside
    m = b.take((0, 0, 95, 95), None)
    d = dist_inside(m)
    R = np.zeros_like(d)
    for r in range(1, int(np.ceil(d.max())) + 1):
        Mr = np.where((d > r - 1) & (d <= r), d, 0)
        if Mr.any(): R = np.maximum(R, local_max(Mr, r))
    R = np.where(m, np.maximum(R, d), 0)
    h = np.clip(k * np.sqrt(np.maximum(0, d * (2 * R - d))), 0, cap)
    h = np.where(m, np.maximum(h, 0.6), 0)
    mf = m.astype(float)
    for _ in range(passes):                                             # 輪廓裡 3×3 平均 (只拿輪廓裡的鄰居)
        hp, mp = np.pad(h * mf, 1), np.pad(mf, 1)
        sh = sum(hp[1 + dy:97 + dy, 1 + dx:97 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1))
        sm = sum(mp[1 + dy:97 + dy, 1 + dx:97 + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1))
        h = np.where(m, np.maximum(sh / np.maximum(sm, 1), 0.6), 0)
    ysp, xsp = b._ysp(0.0)
    xi, yi = np.floor(xsp).astype(int), np.floor(ysp).astype(int)
    ok = (xi >= 0) & (xi < 96) & (yi >= 0) & (yi < 96)
    H = np.zeros(b.X.shape); H[ok] = h[yi[ok], xi[ok]]
    vox = (H > 0) & (np.abs(b.Z - b.Zc) <= H)
    return b.add('inflate', m, vox, zc=b.Zc, hidden=hidden, backs=[])


def build(b):           # 熊貓布偶裝: 背面照真的熊貓設計 (後腦勺白、耳朵黑、黑肩帶繞到背後、白背、黑短尾巴、黑手腳)
    holder = {}

    def back(X, Y, Z, n):
        if n[2] > 0.3:                                                  # 朝前的面照舊 (腳側邊被擋住的格子補黑, 不冒白點)
            return BK if abs(n[0]) > 0.6 and b.to_spr(X, Y, Z)[1] > 72 else None
        zc = holder['zc']
        sx, sy = b.to_spr(X, Y, 2 * zc - Z)                             # 鏡到正面的原圖位置
        src = b.col.get((int(round(sx)), int(round(sy))))
        dark = src in (BK, '#141018', '#4e4a5a', '#6e6a7c')
        side = n[2] > -0.2                                              # 側面 (正面和背面中間那一圈)
        for ex in (29, 70):                                             # 圓耳朵: 從背後看整個露出來
            if ((sx - ex) / 7.5) ** 2 + ((sy - 11) / 6) ** 2 <= 1: return BK
        if sy < 41 or (sy < 47 and abs(sx - 48) < 27):                  # 頭: 白色後腦勺 (不能有臉)
            return None if side and dark and sy > 20 else WH            # 側面靠前的眼圈照舊
        if side: return None if not dark and sy < 72 and n[2] > 0 else BK           # 身體側面: 白肚子的邊照舊, 下半和其餘黑
        if not dark:                                                    # 正面白肚子的範圍 → 背面設計
            if sy < 60: return BK                                       # 黑肩帶繞過背後
            if ((sx - 48) / 4) ** 2 + ((sy - 77) / 3.5) ** 2 <= 1: return BK   # 黑色短尾巴
            return WH if ((sx - 48) / 19) ** 2 + ((sy - 68) / 13) ** 2 <= 1 else BK   # 白背 (乾淨的橢圓), 外面黑
        return BK                                                       # 手臂、腳: 黑

    pid = smooth_inflate(b, k=0.9, hidden=back)
    holder['zc'] = b.parts[-1]['zc']

