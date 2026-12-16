"""第一批: 扁的物件。原圖直接當正面, 往後長出厚度; 背面看設定: 鏡像 (兩面一樣) / 一個顏色 (紙背、機殼、木頭)。
厚度: 固定值, 或 slab=(最薄, 最厚, 倍數) —— 依那一塊有多寬決定 (鏈子、電線、細枝自動變細)。"""
import json, sys
import numpy as np
from engine import *

SPEC = {
    'bugs-02': dict(thick=4, back='#b9c1cc', side='inner'),                        # 手機: 背面銀色機殼
    'clover-02': dict(slab=(1, 3, .8)),                                            # 幸運草吊飾
    'cranberry-jam-04': dict(thick=5, back='#f4e4c0', side='inner'),               # 火腿吐司: 背面是麵包
    'dress-code-01': dict(slab=(1, 3, .8)),                                        # 睫毛夾
    'himitsu-kichi-03': dict(thick=2, back='#e8e4dc'),                             # 貼紙: 背面離型紙
    'himitsu-kichi-04': dict(thick=4, side='inner'),                               # Bikkuriman 巧克力
    'hot-milk-01': dict(thick=4, side='inner'),                                    # 木框窗
    'in-your-eyes-01': dict(thick=2, back='#d8ccb4'),                              # 拼圖片: 背面紙板
    'in-your-eyes-03': dict(thick=1),                                              # 指針
    'mashiro-01': dict(thick=2),                                                   # 內衣
    'mashiro-02': dict(thick=1),                                                   # 緞帶
    'momo-03': dict(thick=3, side='inner'),                                        # 鈕扣
    'momo-04': dict(thick=2),                                                      # 縫線
    'one-room-02': dict(slab=(3, 9, .6), back='#c88a4a', side='inner'),            # 木吉他: 背板木頭
    'one-room-04': dict(thick=2, back='#f4f2ee'),                                  # 歌詞紙
    'oto-ni-natteiku-yo-01': dict(thick=1),                                        # 枯葉
    'oto-ni-natteiku-yo-02': dict(slab=(1, 3, .8)),                                # 櫻花枝
    'panda-girl-02': dict(thick=2, back='#9a1a26'),                                # 紅色愛心紙框
    'panda-girl-07': dict(thick=5, back='#4e4a5a', side='inner'),                  # 掛鐘
    'adaada-02': dict(slab=(1, 4, 1), back='#c8b08a', side='inner'),              # 畫框: 背面紙板, 掛繩細
    'adaada-04': dict(slab=(1, 2, .8)),                                            # 藍色大葉片
    'sugar-spot-04': dict(thick=2, back='#e0c890'),                                # 藏寶圖
    'tokyo-marble-02': dict(slab=(1, 5, 1), back='#2e2e48', side='inner'),         # 霓虹招牌: 鏈子細
    'tsukushi-01': dict(slab=(1, 3, .8)),                                          # 枯葉枝條
    'u-plus-03': dict(thick=4, side='inner'),                                      # 錄音帶
    'u-plus-04': dict(slab=(3, 8, .8), side='inner'),                              # 馬蹄形磁鐵
    'uruwashikihito-01': dict(slab=(3, 8, .8), side='inner'),                      # 問號
    'weekly-05': dict(thick=1, keep_big=400),                                      # 黑膠唱片: 旁邊表示在轉的線拿掉
    'yoru-ni-natte-01': dict(slab=(1, 3, .8)),                                     # 彩色水滴珠簾
}


def local_max(d, r):
    out = d.copy(); H, W = d.shape
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy > r * r: continue
            sh = np.zeros_like(d)
            ys, ye = max(0, dy), H + min(0, dy); xs, xe = max(0, dx), W + min(0, dx)
            sh[ys - dy:ye - dy, xs - dx:xe - dx] = d[ys:ye, xs:xe]
            out = np.maximum(out, sh)
    return out


def build(oid, thick=2, back='mirror', side='edge', slab=None, keep_big=0, nz=40):
    im, mask, a = load_sprite(f'src/{oid}.png')
    if keep_big:
        lab, sizes = components(mask)
        mask = np.isin(lab, [k for k, n in enumerate(sizes) if k and n >= keep_big])
    OUT = outline_color(mask, a)
    rim = boundary(mask)                                             # 只有最外圈的描邊會留到背面
    d = dist_inside(mask)
    if slab:
        tmin, tmax, k = slab
        t = np.clip(np.round(local_max(d, 3) * 2 * k), tmin, tmax).astype(int)
    else:
        t = np.full(mask.shape, thick, int)
    side_col = {}
    if side == 'inner':                                              # 厚的東西側面用本體色 (最近一格不是描邊色的)
        ys, xs = np.nonzero(mask)
        for x, y in zip(xs, ys):
            h = hexat(a, x, y)
            if h != OUT: side_col[(x, y)] = h; continue
            best = None
            for r in range(1, 5):
                for dy in range(-r, r + 1):
                    for dx in range(-r, r + 1):
                        X, Y = x + dx, y + dy
                        if 0 <= X < 96 and 0 <= Y < 96 and mask[Y, X] and hexat(a, X, Y) != OUT: best = hexat(a, X, Y); break
                    if best: break
                if best: break
            side_col[(x, y)] = best or h
    pal = Pal(); V = np.zeros((96, 96, nz), np.int32); Zc = nz // 2
    ys, xs = np.nonzero(mask)
    for x, y in zip(xs, ys):
        tt = int(t[y, x]); z0 = Zc - tt // 2; z1 = z0 + tt - 1
        h = hexat(a, x, y)
        V[x, y, z0:z1 + 1] = pal.auto(side_col.get((x, y), h))
        V[x, y, z1] = pal.auto(h)                                     # 正面: 原圖
        if tt > 1:
            if back == 'mirror': bh = h
            else: bh = h if (h == OUT and rim[y, x]) else back        # 背面: 一個顏色, 只留最外圈描邊
            V[x, y, z0] = pal.auto(bh)
    return Model(V, pal, outline=OUT)


def make(oid):
    """改用 parts 組裝 (轉到正面時跟原圖一格不差); 背面設定照舊: mirror = 兩面一樣, 顏色 = 素的背面"""
    from parts import Build
    s = SPEC[oid]; b = Build(oid)
    back = s.get('back', 'mirror')
    b.flat((0, 0, 95, 95), thick=s.get('thick', 2), slab=s.get('slab'), keep_big=s.get('keep_big', 0), hidden=back)
    b.claimed[:] = True                                                     # 拿掉的碎線不要再補成薄片
    save_strip(spin(b.paint()), f'out/{oid}.png')

if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    ids = sys.argv[1:] or list(SPEC)
    with ProcessPoolExecutor(6) as ex:
        for oid, _ in zip(ids, ex.map(make, ids)): print(oid, 'ok', flush=True)
