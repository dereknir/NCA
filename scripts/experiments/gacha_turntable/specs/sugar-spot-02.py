"""金色香蕉 (シュガースポット) — 立體轉盤規格。複雜的"""
import math
from parts import *
from paintkit import *

# 香蕉的顏色 (含尖端的深咖啡 #2a1a08)
BANANA = {'#5a3a08', '#f8d050', '#d8a020', '#a86a10', '#2a1a08'}
PLATE = {'#ffffff', '#f4f2f8', '#e6e4ec', '#c8c4d0', '#8a8494'}

# 下面那根香蕉: 第 59 列以下, 加上左端往上翹的尖 (沿上面那根的底線切成階梯)
LOWER = [(0, 59, 95, 80), (0, 54, 23, 58), (0, 55, 30, 58), (0, 56, 36, 58), (0, 57, 40, 58), (0, 58, 48, 58)]
# 上面那根 (連梗): 第 57 列以上 + 第 58 列右半; 白色只拿香蕉身上的亮點
UPPER = [(0, 30, 95, 57), (49, 58, 95, 58)]

# 盤子: 避開下面那根香蕉底部的白色反光 (那幾格歸香蕉, 不然香蕉底下側面會冒白條)
PLATE_R = [(0, 56, 95, 67), (0, 68, 35, 68), (37, 68, 95, 68), (0, 69, 36, 69), (39, 69, 95, 69),
           (0, 70, 38, 70), (42, 70, 95, 70), (0, 71, 41, 71), (50, 71, 53, 71), (57, 71, 95, 71),
           (0, 72, 49, 72), (54, 72, 95, 72), (0, 73, 95, 95)]

KW = {'phi': 16}


def back_fn(b, pid):
    """香蕉 0° 看不到的面: 照正面鏡像, 但輪廓線、亮光改成香蕉本色 (不然背面會冒出一條條深色、白色條紋);
    梗 (左邊 x<30) 的深咖啡、尖端的黑咖啡保留"""
    p = b.parts[pid]; zc = p['zc']; m = p['mask']
    def fn(x, Y, z, n):
        zm = z if n[2] > 0 else 2 * zc - z            # 朝前 (0° 被擋住的) 照投影, 朝後鏡像
        sx, sy = b.to_spr(x, Y, zm)
        c = b.sample(sx, sy, m, r=3)
        if c is None: return '#d8a020'
        if c in ('#f8d050', '#ffffff'): return '#d8a020'
        if c == '#5a3a08' and sx >= 30: return '#d8a020'
        return c
    p['hidden'] = fn


def build(b):    # 金色香蕉: 一串有厚度 — 下面那根往前、上面那根 (連梗) 往後, 各自鼓起來; 盤子旋轉體
    b.small_bits(5, anchor=(50, 44))                 # 兩顆閃光 (先認領, 免得被香蕉或盤子拿走)
    plate = b.lathe(PLATE_R, ax=47.5, top=70, bot=73, colors=PLATE)
    for pid in (b.inflate(LOWER, k=1.5, zoff=4, colors=BANANA | {'#ffffff'}),
                b.inflate(UPPER, k=1.5, zoff=-4, colors=BANANA | {'#ffffff'}),
                b.inflate((0, 30, 95, 80), k=1.5, zoff=-4, colors=BANANA)):   # 最後一個 = 剩下的香蕉碎塊
        back_fn(b, pid)
    b.clip_to_sprite()                               # 正面輪廓對齊原圖
