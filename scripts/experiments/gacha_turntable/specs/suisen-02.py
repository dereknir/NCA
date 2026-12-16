"""白色轎車 (水仙) — 立體轉盤規格。複雜的
實體: 1980 年代方正車頭的白色四門轎車 (Crown、Cedric 那一代), 停在地上。車頭朝 +X (原圖右邊), 原圖畫的是車子右側。

相機: phi=12, 斜畫相機只用 kv = −sin φ 把第 0 格壓成「水平看」(原圖是正側面平視, 車頂只畫一列), 轉開 60 度內慢慢回到往下看 12 度。
  第 0 格時原圖的列只跟高度有關、跟深度無關, 所以 clip_to_sprite = 把原圖側面輪廓沿寬度擠出去: 側面形狀一格不差,
  寬度方向 (正面、背面、頂面看到的) 形狀自己設計。

形狀 (原圖座標: 欄 x、列 y):
- 長 87 格 (第 4..90 欄), 寬 42 格 (原圖車身畫得比真車高, 寬度跟著放大, 不然正面看起來像箱型車)。
- 車身: 第 54..70 列, 平面四個角圓角 3 的方盒。頂面照原圖: 行李箱蓋在第 13 欄往後降一格、引擎蓋在第 79 欄往前降一格, 前後上角是斜角。
  原圖第 58 列頭燈凸出一格: 只在兩邊頭燈的位置做那一格。
- 玻璃屋: 第 44..53 列, 每邊比車身窄 2 格 (腰線上留一條肩), 往上再收 1 格 (側窗幾乎直立, 兩側的亮暗才會一樣), 車頂兩側圓角 1.5;
  前後斜面 = 擋風玻璃、後窗 (就是原圖 A 柱、C 柱那兩條斜線)。
- 輪胎: 四個。側面輪廓 = 原圖的輪胎圓 (直徑 16) 沿寬度擠出 7 格 (離中線 15..22, 比車身側面凸 1 格), 最外一層小一圈當胎肩。
  輪拱照原圖畫在側面上 (深色一圈), 不挖洞: 挖了以後輪胎在輪拱裡的胎面從正面、背面看不到, 會被塗錯色。

各面設計 (只用原圖的顏色):
- 右側 (0 度): 原圖。
- 左側 (180 度): 跟右側同樣的花樣 (車子左右對稱, 車頭還是在 +X): 車窗、B 柱、門縫、門把、腰線飾條、下裙、側邊頭燈和尾燈;
  街燈反光只畫在近側 (遠側的黃色換成玻璃色); 遠側輪蓋的亮點左右換邊 (光一直在畫面左上)。
- 車尾 (90 度): 行李箱蓋 (兩側和後緣接縫)、後窗 (深色玻璃、一條淺色反光、兩側 C 柱白、上緣車頂色、下緣深色)、
  第 57..60 列尾燈帶 (兩側紅尾燈、內側淺灰倒車燈、中間深灰飾板)、第 61 列淺灰飾條、車牌 (深灰框淺色牌, 不寫字)、
  第 65..70 列保險桿 (深線、淺灰下段)。
- 車頭 (270 度): 引擎蓋 (兩側、前緣接縫, 兩側邊淺灰)、引擎蓋前緣一條淺灰; 第 57..60 列深色前臉: 兩側一整塊亮著的頭燈
  (淡黃白, 下緣淺灰), 中間水箱罩 (淺灰橫條); 第 61 列淺灰飾條; 保險桿: 兩角琥珀色方向燈、中間車牌 (不寫字);
  下擾流淺灰 + 深色進氣口。
  擋風玻璃: 深色玻璃, A 柱細白邊, 上緣車頂色、下緣深色 (雨刷槽), 近側那半邊兩條斜的街燈反光 (描述說的「擋風玻璃反著街燈光」,
  也接得上原圖近側 A 柱那幾條黃色反光)。
- 頂面: 車頂淺灰 (原圖車頂那一列的色), 引擎蓋、行李箱、肩白色。

上色做法 (沒有用 VIEWS):
- 所有表面 (和表面下兩層) 的格子用 rules() 依立體位置、朝向算顏色, 再交給 lock_colors() 變成「鎖色零件」(hidden=('plain', 色))。
- 補畫視角試過: 每格表面會用「最朝向的那個視角」的圖上色, 可是在那個角度被擋住的格子會拿到擋住它那格的顏色
  (前輪朝後的胎面在 90 度被車尾擋住 → 變成尾燈的紅色, 45 度就看得到), 所以改成鎖色。
- 第 0 格看得到的格子, 算圖照樣直接填原圖那一格。

第 0 格的差異: 原圖畫在地上的影子 (#ddd6da, 368 格) 不是車子的一部分, 改由算圖自己的影子 (第 0 格相機水平, 只剩車輪下兩列);
  頭燈前面 4 格的閃光是浮在空中的, 朝鏡頭圖又沒有遮擋判斷 (轉到背面會蓋在車身上), 所以不做。除此之外車子本身一格不差。
已知的算圖效果: 朝上的面 (車頂、引擎蓋、擋風玻璃、後窗) 鎖色時以「正對鏡頭的直立面」當亮暗基準, 所以一直比原色亮一階
  (玻璃看起來是帶反光的灰藍); 135、315 度左右朝光的那一側, 黑胎會被算圖提亮成偏暖的深灰。"""
import math
import numpy as np
from parts import *
from paintkit import *

PHI = 12
SP, CP = math.sin(math.radians(PHI)), math.cos(math.radians(PHI))
KW = dict(phi=PHI, oblique=dict(k=0.0, kv=-SP, zref=0.0, fade=60))

W_, OUT, TIRE, G, GLASS, RIM, HUB, E, A_, AMB, GLASS2, LAMP, RED, HI = (
    '#ffffff', '#3a3a46', '#1e1e22', '#c4c2ce', '#2a3a4a', '#5a5a68', '#8a8894', '#e6e4ec', '#a8a6b4',
    '#f8d890', '#4a5a6a', '#fff4c0', '#c02030', '#c8ccd2')

HW = 21.0            # 車身半寬
X0, X1 = 4.0, 91.0   # 車尾、車頭
WHEELS = (20.0, 76.0)
TO, TI = HW + 1.0, HW - 6.0      # 輪胎外側、內側 (離中線)


def Yr(b, y):
    """原圖第 y 列的上緣 → 立體高度 (第 0 格相機水平, 跟深度無關)"""
    return b.P(0, y, 0)[1]


def hwg_of(b, Y):
    """玻璃屋的半寬: 腰線 HW-2, 往上收到車頂 HW-3 (側窗幾乎直立, 兩側的亮暗才會一樣)"""
    yt, yr = Yr(b, 54), Yr(b, 44)
    t = np.clip((Y - yr) / (yt - yr), 0, 1)
    return (HW - 3.0) + 1.0 * t


def tire_disc(b, xc):
    """原圖上這個輪胎的圓 (黑胎 + 輪蓋的格子): 立體輪胎的側面輪廓直接照這個圓, 第 0 格才會一格不差"""
    m = np.zeros((96, 96), bool)
    for (x, y), h in b.col.items():
        if h in (TIRE, RIM, HUB, HI) and (x + .5 - xc) ** 2 + (y + .5 - 70.0) ** 2 <= 8.7 ** 2: m[y, x] = True
    return m


def rrect(X, dz, x0, x1, hw, rc):
    qx = np.maximum(np.maximum(x0 + rc - X, X - (x1 - rc)), 0)
    qz = np.maximum(np.abs(dz) - (hw - rc), 0)
    return (X >= x0) & (X <= x1) & (np.abs(dz) <= hw) & (qx * qx + qz * qz <= rc * rc)


def build(b):
    X, Y, Z = b.X, b.Yv, b.Z
    dz = Z - b.Zc
    yt, yb, yr = Yr(b, 54), Yr(b, 71), Yr(b, 44)
    b.tires = []
    col = np.floor(X).astype(int); row = np.floor(48 + (Y - 48) * CP).astype(int)
    okp = (col >= 0) & (col < 96) & (row >= 0) & (row < 96)
    for xc in WHEELS:
        disc = tire_disc(b, xc)
        inner = disc.copy(); inner[1:, :] &= disc[:-1, :]; inner[:-1, :] &= disc[1:, :]; inner[:, 1:] &= disc[:, :-1]; inner[:, :-1] &= disc[:, 1:]
        D = np.zeros(X.shape, bool); D[okp] = disc[row[okp], col[okp]]
        Di = np.zeros(X.shape, bool); Di[okp] = inner[row[okp], col[okp]]
        for s in (1, -1):
            sd = s * dz
            vox = (sd >= TI) & (((sd <= TO - 1) & D) | ((sd <= TO) & Di))     # 最外一層小一圈 = 輪胎圓角
            b.tires.append(b.add('tire', np.zeros((96, 96), bool), vox, zc=b.Zc + s * (TO + TI) / 2, hidden=('plain', TIRE)))
        for y, x in zip(*np.nonzero(disc)):                                      # 原圖輪胎底下是畫的影子: 描邊色改回黑胎
            if b.loc_out.get((int(x), int(y))) == '#ddd6da': b.loc_out[(int(x), int(y))] = TIRE
    body = rrect(X, dz, X0, X1, HW, 3.0) & (Y >= yt) & (Y <= yb)
    lamp = (X >= X1) & (X <= X1 + 1) & (Y >= Yr(b, 58)) & (Y < Yr(b, 59)) & (np.abs(dz) >= 10) & (np.abs(dz) <= HW - 1.5)
    b.body = b.add('body', np.zeros((96, 96), bool), body | lamp, zc=b.Zc, hidden='body')
    hwg = hwg_of(b, Y)
    cab = (Y >= yr) & (Y < yt) & (X >= 18) & (X <= 73) & (np.abs(dz) <= hwg)
    rr = 1.5
    qy = np.maximum(yr + rr - Y, 0); qz = np.maximum(np.abs(dz) - (hwg - rr), 0)
    cab &= qy * qy + qz * qz <= rr * rr
    b.cab = b.add('cab', np.zeros((96, 96), bool), cab, zc=b.Zc, hidden='body')
    b.clip_to_sprite()
    lock_colors(b)
    flatten_tops(b)


# ---------------- 上色規則 ----------------
def spr_table(b):
    if not hasattr(b, '_spr'):
        t = np.full((96, 96), '', dtype='<U7')
        for (x, y), h in b.col.items(): t[y, x] = h
        b._spr = t
    return b._spr


def rules(b, X, Y, Z, N, part):
    """每一點 (立體座標, 法向量, 原本的零件) 該塗什麼顏色。陣列進、陣列出"""
    spr = spr_table(b)
    dz = Z - b.Zc; ad = np.abs(dz)
    col = np.floor(X).astype(int); row = np.floor(48 + (Y - 48) * CP).astype(int)
    nx, ny, nz = N[..., 0], N[..., 1], N[..., 2]
    inside = (col >= 0) & (col < 96) & (row >= 0) & (row < 96)
    out = np.full(X.shape, '', dtype='<U7')
    out[inside] = spr[row[inside], col[inside]]
    tire = np.isin(part, b.tires); cabin = part == b.cab; body = part == b.body
    def put(m, c): out[m] = c
    # 0) 側面照原圖的花樣 (車子左右對稱); 街燈反光只在近側
    put((nz < -.3) & (out == AMB), GLASS)
    put(~tire & (out == ''), W_)
    # 0b) 朝上的圓角邊 (車頂、行李箱、引擎蓋邊) 會取到原圖外框那一列的深色 → 改回面色, 不要斷續黑線
    up = (ny < -.2) & ~tire & (out == OUT)
    put(up & cabin, E); put(up & body, W_)
    put(cabin & (out == AMB), GLASS)                 # 原圖 A 柱的反光只留第 0 格看得到的那幾格 (算圖照樣填原圖色)
    # 1) 頂面: 車頂淺灰, 引擎蓋、行李箱、肩線白; 引擎蓋兩側一條淺灰摺線
    top = (ny < -.55) & ~tire
    put(top & cabin, E)
    put(top & body, W_)
    put(top & body & (X > 70) & (ad > HW - 1.3), G)
    seam = np.abs(ad - (HW - 3.5)) < .5
    put(top & body & (X > 70) & (X < 79) & seam, G)                               # 引擎蓋: 兩側跟葉子板的接縫,
    put(top & body & (col == 78) & (ad < HW - 3), G)                              #   前緣 (原圖引擎蓋在第 79 欄降一格)
    put(top & body & (X > 13) & (X < 21) & seam, G)                               # 行李箱蓋: 兩側接縫,
    put(top & body & (col == 13) & (ad < HW - 3), G)                              #   後緣 (原圖在第 13 欄降一格)
    # 2) 車尾 (−X 面)
    rear = body & (nx < -.55) & (X < 12)
    put(rear, W_)
    lamp_r = rear & (row >= 57) & (row <= 60) & (ad < HW - .5)                # 尾燈帶: 一整塊 4 列高
    put(lamp_r & (ad >= 9.5), RED)
    put(lamp_r & (ad >= 7.5) & (ad < 9.5), A_)
    put(lamp_r & (ad < 7.5), RIM)
    put(rear & (row >= 66), G)                                                     # 保險桿: 一整塊淺灰
    plate = rear & (row >= 61) & (row <= 64) & (ad < 4.5)
    put(plate, RIM); put(plate & (row >= 62) & (row <= 63) & (ad < 3.5), E)
    # 3) 車頭 (+X 面)
    front = body & (nx > .55) & (X > 84)
    put(front, W_)
    band = front & (row >= 57) & (row <= 60) & (ad < HW - .5)                 # 前臉: 4 列高, 頭燈 + 水箱罩兩大塊
    put(band, OUT)
    put(band & (ad >= 11) & (ad < HW - 1.5), LAMP)
    put(band & (ad < 9.5) & (row >= 58) & (row <= 59), A_)
    put(front & (row >= 62) & (row <= 63) & (ad >= HW - 3.5), AMB)
    plate = front & (row >= 62) & (row <= 65) & (ad < 4.5)
    put(plate, RIM); put(plate & (row >= 63) & (row <= 64) & (ad < 3.5), E)
    put(front & (row >= 66), G)
    put(front & (row >= 67) & (row <= 68) & (ad < 9), OUT)
    # 4) 擋風玻璃、後窗
    hwg = hwg_of(b, Y)
    ws = cabin & (nx > .3) & (ny < .2)
    put(ws, GLASS); put(ws & (ad > hwg - 1.8), W_)
    put(ws & (row <= 45), E)                         # 玻璃上緣是車頂前緣 (不然低角度時車頂上會冒出深色點)
    put(ws & (row >= 53), OUT)
    bl = cabin & (nx < -.3) & (ny < .2)
    put(bl, GLASS); put(bl & (ad > hwg - 2.3), W_)
    put(bl & (row <= 45), E)
    put(bl & (row >= 53), OUT)
    # 5) 輪胎: 胎面黑; 外側輪蓋照原圖的輪蓋 (兩側一樣), 遠側的亮點左右換邊 (光一直在畫面左上)
    face = tire & (ad > TO - 1.6) & (np.abs(nz) > .5)
    put(tire & ~face, TIRE)
    put(face & (out == ''), TIRE)
    for xc in WHEELS:
        put(face & (dz < 0) & (col == int(xc) - 2) & (row == 68), HUB)
        put(face & (dz < 0) & (col == int(xc) + 1) & (row == 68), HI)
    return out


def dilate26(m, n):
    for _ in range(n):
        g = m.copy()
        for sx in (-1, 0, 1):
            for sy in (-1, 0, 1):
                for sz in (-1, 0, 1):
                    if sx or sy or sz: g |= np.roll(np.roll(np.roll(m, sx, 0), sy, 1), sz, 2)
        m = g
    return m


def lock_colors(b):
    """表面和表面下兩層的格子, 全部改成「鎖色零件」: 認領一個原圖空白的格子 (取樣一定落空), hidden 給規則算出的顏色。
    - 第 0 格看得到的格子, 算圖照樣填原圖那一格 (第 0 格不變);
    - 其他表面: 直接是設計的顏色 (不會像補畫視角那樣, 被擋住的格子拿到擋住它那格的顏色);
    - 光線從斜面階梯縫漏進去打到的內部格, 也是設計的顏色 (不會冒出原圖正面的白點)。"""
    filled = b.occ > 0
    tgt = filled & dilate26(~filled, 2)
    N = normals(filled.astype(np.int32), passes=3)
    b.orig = b.occ.copy() - 1
    xs, ys, zs = np.nonzero(tgt)
    cols = rules(b, xs + .5, ys + .5, zs + .5, N[xs, ys, zs], b.orig[xs, ys, zs])
    dummy = np.zeros((96, 96), bool); dummy[0, 0] = True
    for c in sorted(set(cols)):
        if not c: continue
        sel = cols == c
        vox = np.zeros(b.occ.shape, bool); vox[xs[sel], ys[sel], zs[sel]] = True
        b.occ[vox] = 0
        pid = b.add('lock', dummy, vox, zc=b.Zc, hidden=('plain', c))
        if c in (GLASS, E): b.set_light(pid, 'own')        # 斜面玻璃、車頂: 一致的平塗色, 不要階梯亮暗雜點


def flatten_tops(b):
    """車頂、引擎蓋、行李箱、肩線的最上層格子 (上面是空的、朝上為主): 法向量改成正朝上。
    圓角邊的法向量斜向鏡頭時, 算圖會把它跟後面那排車頂之間的深度跳動當成邊, 畫出一段段黑色描邊短線;
    改成朝上以後只剩真正的外輪廓有描邊。亮暗基準跟著補回, 第 0 格的亮暗不變。"""
    from engine import lightness
    paint0 = b.paint
    cp, sp = b.cp, b.sp
    def cam0(n): return np.stack([n[..., 0], n[..., 1] * cp + n[..., 2] * sp, -n[..., 1] * sp + n[..., 2] * cp], -1)
    def paint(*a, **k):
        m = paint0(*a, **k)
        if m is None: return m
        filled = m.V > 0
        above = np.zeros_like(filled); above[:, 1:, :] = filled[:, :-1, :]
        tire = np.isin(b.orig, b.tires)
        N = m.N
        sel = filled & ~above & ~tire & (N[..., 1] < -.5) & (np.abs(N[..., 0]) < .5)
        old = N[sel].copy(); new = np.zeros_like(old); new[:, 1] = -1
        N = N.copy(); N[sel] = new; m.N = N
        m.L0 = m.L0.copy(); m.L0[sel] += (lightness(cam0(new)) - lightness(cam0(old))).astype(np.float32)
        return m
    b.paint = paint
