"""點燃的火柴 (夜になって) — 立體轉盤規格。

實體: 一根細長木火柴, 原圖是斜斜浮在空中的單品照 (左下尾端 → 右上火柴頭), 保持這個姿勢浮著轉。
- 木棒: 真的細圓棒 (cyl3d, 半徑約 1.8 格, 原圖斜 45° 每列 4~5 格寬 = 垂直寬約 3.5 格),
  從尾端 (18.5, 84) 到火柴頭裡面; 四面都是木色, 0° 看得到的照原圖 (亮邊 / 木色 / 暗邊)。
  背面、側面用木色 #d8b878, 亮暗交給算圖。舊版用 tube 自動量寬度, 把火柴頭的寬也量進去, 整根變成粗錐, 這次改掉。
- 火柴頭: 小橢球 (頂上那排火焰底的橘色也算在頭上)包住木棒前端 (寬 10、高 8、深 9), 燒焦的紅褐 #8a2a1a, 0° 照原圖 (含左上亮點)。
  背面、側面同色, 圓的所以每個角度都一樣。
- 補畫 90/180/270: 頭整顆紅褐、木棒整根木色 (原圖的外框暗色和亮邊只屬於正面, 不讓它們轉到側面變成一條條深線)。
- 火焰、煙、火星: billboard 永遠朝鏡頭, 黏在火柴頭頂端 (火焰本來就是各方向看都一樣的一團)。
"""
import math
from parts import *
from paintkit import *

KW = dict(smooth=3)


def build(b):           # 點燃的火柴
    # 火焰 + 煙 + 火星: 朝鏡頭的小圖, 黏在火柴頭頂
    b.billboard((44, 0, 72, 32), anchor=(60.5, 33))
    # 火柴頭: 原圖 x 55..64, y 33..40
    b.head = head = b.ellipsoid3d(b.P(60.0, 36.8, 0), (5.2, 4.3, 4.6), region=(53, 33, 66, 40),
                         colors={'#3a0e08', '#8a2a1a', '#c04a2a', '#e85a10'}, hidden=('plain', '#8a2a1a'))
    b.set_outline(head, '#3a0e08'); b.set_light(head, 'own')   # 頂面不要被打亮一階
    # 木棒: 尾端到火柴頭中心 (插進頭裡)
    b.stick = stick = b.cyl3d(b.P(19.0, 84.0, 0), b.P(58.9, 38.9, 0), 2.2, region=(15, 38, 60, 86),
                    colors={'#8a6a3a', '#f0d8a0', '#d8b878'}, hidden='#d8b878')
    b.set_outline(stick, '#8a6a3a')
    b.clip_to_sprite(grow=0)


def sides(tmpl, ctx):
    """側面、背面: 頭 = 紅褐平塗, 木棒 = 木色平塗, 亮暗交給算圖"""
    a = A(tmpl); b = ctx['b']
    paint(a, '#8a2a1a', of_part(ctx, b.head))
    paint(a, '#d8b878', of_part(ctx, b.stick))
    snap(a, ctx)
    return IMG(a)


VIEWS = {90: sides, 180: sides, 270: sides}
