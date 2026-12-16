"""做物件的轉盤: .venv/bin/python make.py <id> [<id> ...]   (一定要用這個資料夾的 .venv, 系統的 python3 + numpy 會算錯)
規格在 specs/<id>.py:
  KW = dict(phi=12)            Build 的參數 (相機往下看幾度)
  def build(b): ...            用 parts.Build 的零件組出立體
  VIEWS = {180: 函式, ...}      (可選) 補畫的視角: 函式(底圖 PIL 128×128, ctx) → 補畫好的 PIL 圖; 底圖 = 目前形狀在那個角度的樣子
                               (沒有描邊、沒有影子、沒有朝鏡頭的圖), 補畫時只改輪廓裡面, 不要畫外框描邊
補畫的圖也可以直接放 views/<id>@<角度>.png (VIEWS 有同一個角度時以 VIEWS 為準)。
輸出: out/<id>.png (48 格, 每格 128×128, 第 0 格 = 原圖的樣子) + out/<id>.json (轉軸、畫面位移, 給 review.py 對齊用)"""
import sys, os, math, json, time, importlib.util
import numpy as np
from parts import *


def load_spec(oid):
    path = os.path.join('specs', f'{oid}.py')
    spec = importlib.util.spec_from_file_location('spec_' + oid.replace('-', '_'), path)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod


def ctx_for(b, m, deg):
    """給補畫函式的資訊: 原圖、原圖在畫面上的位移 (轉到 0 度時原圖左上角在畫面的哪裡)、轉軸在畫面的哪一欄"""
    return dict(deg=deg, sprite=b.im, b=b, model=m,
                off=(int(S / 2 - math.floor(m.axis[0])), int(S / 2 + m.vshift - b.y0)),
                axis_u=S / 2 + (m.axis[0] - math.floor(m.axis[0])))


def build_model(oid, with_views=True):
    mod = load_spec(oid)
    b = Build(oid, **getattr(mod, 'KW', {}))
    mod.build(b)
    views = {}
    fns = getattr(mod, 'VIEWS', {}) if with_views else {}
    files = {}
    if with_views and os.path.isdir('views'):
        for f in os.listdir('views'):
            if f.startswith(oid + '@') and f.endswith('.png'):
                files[int(f[len(oid) + 1:-4])] = f
    if fns or files:
        m0 = b.paint()
        if m0 is not None:
            tmpls = {}
            for deg, fn in fns.items():
                tmpls[deg] = render(m0, math.radians(deg), draw_outline=False, draw_shadow=False, draw_billboards=False)
                views[deg] = fn(tmpls[deg].copy(), ctx_for(b, m0, deg))
            for deg, f in files.items():
                if deg not in views:
                    tmpls[deg] = render(m0, math.radians(deg), draw_outline=False, draw_shadow=False, draw_billboards=False)
                    views[deg] = Image.open(os.path.join('views', f)).convert('RGBA')
            for deg in list(views):                                             # 只有「改過的格子」才算補畫; 沒動的格子維持原本的上色 (不然底圖已經算好的亮暗會被再算一次)
                a = np.array(views[deg].convert('RGBA')); t = np.array(tmpls[deg].convert('RGBA'))
                a[np.all(a == t, -1)] = 0
                views[deg] = Image.fromarray(a, 'RGBA')
    m = b.paint(views=views)
    return b, m, views


def make(oid):
    t = time.time()
    b, m, views = build_model(oid)
    if m is None:                                                       # 只有朝鏡頭的圖 (肥皂泡): 每一格都一樣
        im = Image.new('RGBA', (S, S)); im.alpha_composite(b.im, (16, 16)); frames = [im] * NF
        meta = dict(off=(16, 16), phi=b.phid)
    else:
        frames = spin(m)
        meta = dict(axis=list(m.axis), vshift=m.vshift, phi=b.phid, off=list(ctx_for(b, m, 0)['off']), views=sorted(views))
    save_strip(frames, f'out/{oid}.png')
    json.dump(meta, open(f'out/{oid}.json', 'w'))
    return oid, round(time.time() - t, 1)


if __name__ == '__main__':
    ids = sys.argv[1:]
    if len(ids) == 1:
        print(*make(ids[0]), 's')
    else:
        from concurrent.futures import ProcessPoolExecutor
        with ProcessPoolExecutor(min(6, len(ids))) as ex:
            for oid, sec in ex.map(make, ids): print(oid, sec, 's', flush=True)
