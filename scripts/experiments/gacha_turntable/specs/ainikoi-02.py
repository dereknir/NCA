"""冰塊 (アイニコイ) — 立體轉盤規格。

實體: 地上一灘很薄的橢圓水漬 (左右約 72 格、前後約 38 格, 1.5 格厚), 上面坐著兩顆冰塊,
空中還有一顆正在掉下來的冰塊 (原圖本來就畫成浮在空中、旁邊有動作線)。
- 原圖的冰塊是 45° 轉角、由上往下斜看的方塊 (六角形輪廓), 所以用 phi=22 的相機 + yaw=45 的真方塊 (box3d),
  最後 clip_to_sprite 修邊, 第 0 格的輪廓和顏色都還是原圖。
- 左邊大冰塊在水漬前半, 右邊小冰塊在水漬後半 (原圖它比較高 = 比較後面), 兩顆的底都貼在水面上;
  空中那顆在兩顆之間的深度, 從側面看是懸在水漬正上方, 不會疊成一直排。
- 背面、側面: 冰塊頂面淡色 (#eef9f9)、四個側面是冰的平塗色 (#cfe8ea), 亮暗交給算圖; 水漬整片是水的淺色。
- 動作線、水花小點用 small_bits 變成朝鏡頭的小圖。
"""
import math
import numpy as np
from parts import *
from paintkit import *

KW = dict(phi=24)


def ice_for(ytop):
    """冰塊上色: 頂面和頂邊那一圈 (斜方塊的階梯格) 一律是原圖頂面的淡色, 邊才是連續一條, 不會亮暗交錯成梳子;
    其他朝後的面: 頂面淡、側面冰色; 朝前的面 (含被擋住的) 回 None, 照原圖投影"""
    def ice(X, Y, Z, n):
        if Y < ytop + 1.7: return '#eef9f9'
        sp, cp = math.sin(math.radians(24)), math.cos(math.radians(24))
        if n[2] * cp - n[1] * sp > -0.05: return None
        return '#eef9f9' if n[1] < -0.6 else '#cfe8ea'
    return ice


def build(b):
    R2 = math.sqrt(2)
    Yg = b.P(43.5, 80, 0)[1]                               # 水面高度 (水漬中心在原圖 (43.5, 80))

    def cube_on_ground(xc, ytop, s):
        """yaw 45 的方塊, 底貼水面; 由原圖上輪廓最上面那一列 ytop 反推它的前後位置"""
        # 輪廓最上面 = 頂面最後面那個角 (Y = Yg - s, Z = zc - s/√2)
        zc = b.Zc + (ytop - b.y0 - (Yg - s - b.y0) * b.cp) / b.sp + s / R2
        return (xc, Yg - s / 2, zc)

    # 原圖認領: 三顆冰塊各自的範圍 (只給 owner / 顏色統計用, 形狀是真方塊)
    big = cube_on_ground(29.5, 51, 20.6)
    small = cube_on_ground(59.0, 60, 17.0)
    p1 = b.box3d(big, (20.6, 20.6, 20.6), yaw=45, region=(16, 51, 43, 73), hidden=ice_for(big[1] - 10.3))
    p2 = b.box3d(small, (17.0, 17.0, 17.0), yaw=45, region=(48, 60, 70, 73), hidden=ice_for(small[1] - 8.5))
    zmid = (big[2] + small[2]) / 2 - b.Zc                  # 空中那顆: 在兩顆中間的深度
    top = b.P(42.5, 30.5, zmid)
    p0 = b.box3d(top, (20.6, 20.6, 20.6), yaw=45, region=(29, 17, 56, 44), hidden=ice_for(top[1] - 10.3))

    # 斜 45° 的方塊在格子裡是對角階梯, 相鄰格只碰到角, 光線從縫穿過去 → 頂邊從側面看成梳子齒。
    # 把「左右有鄰居、前後也有鄰居」的空格補上, 邊變成面相連的一整條 (第 0 格由 clip_to_sprite 修回原圖輪廓)
    for pid in (p1, p2, p0):
        v = b.occ == pid + 1
        nx = np.roll(v, 1, 0) | np.roll(v, -1, 0)
        nz = np.roll(v, 1, 2) | np.roll(v, -1, 2)
        b.occ[(b.occ == 0) & nx & nz] = pid + 1
        b.set_light(pid, 'own')                            # 頂面就是原圖頂面那個淡色, 階梯格不會亮暗交錯成點點

    # 水漬: 很薄的橢圓, 上表面就是水面
    m = b.take((6, 70, 82, 88))
    zc = b.Zc
    vox = (((b.X - 43.5) / 37) ** 2 + ((b.Z - zc) / 18) ** 2 <= 1) & (b.Yv <= Yg + 1.5) & (b.Yv >= Yg)
    pw = b.add('puddle', m, vox, zc=zc, hidden=('plain', '#cfe8ea'))

    b.small_bits(8, (42, 40), zoff=zmid)                   # 動作線、水花
    b.clip_to_sprite(grow=0)
