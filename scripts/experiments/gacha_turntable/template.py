"""看補畫用的底圖: .venv/bin/python template.py <id> <角度> [<角度> ...]
→ views/_tmpl/<id>@<角度>.png (128×128, 就是 VIEWS 函式拿到的那張) 和 views/_tmpl/<id>@<角度>-4x.png (放大 4 倍、每 8 格一條格線、標座標, 方便讀位置)
底圖 = 目前的形狀 (不含 VIEWS 補畫, 但含 views/ 裡的手畫圖) 在那個角度、沒有描邊和影子的樣子。"""
import sys, os, math
from PIL import Image, ImageDraw, ImageFont
from make import load_spec, ctx_for
from parts import *

FONT = ImageFont.truetype('/System/Library/Fonts/STHeiti Light.ttc', 12)


def grid4(im):
    Z = 4; out = Image.new('RGB', (S * Z + 24, S * Z + 24), (239, 234, 224)); d = ImageDraw.Draw(out)
    big = im.resize((S * Z, S * Z), Image.NEAREST); out.paste(big, (20, 20), big)
    for k in range(0, S + 1, 8):
        c = (200, 120, 120) if k % 16 == 0 else (220, 195, 195)
        d.line([(20 + k * Z, 20), (20 + k * Z, 20 + S * Z)], fill=c); d.line([(20, 20 + k * Z), (20 + S * Z, 20 + k * Z)], fill=c)
        if k % 16 == 0: d.text((20 + k * Z + 1, 4), str(k), fill=(150, 60, 60), font=FONT); d.text((2, 20 + k * Z), str(k), fill=(150, 60, 60), font=FONT)
    return out


if __name__ == '__main__':
    oid, degs = sys.argv[1], [int(x) for x in sys.argv[2:]]
    mod = load_spec(oid); b = Build(oid, **getattr(mod, 'KW', {})); mod.build(b); m = b.paint()
    os.makedirs('views/_tmpl', exist_ok=True)
    c = ctx_for(b, m, 0)
    print(f'{oid}: 原圖在第 0 格的位移 off={c["off"]}, 轉軸那一欄 axis_u={c["axis_u"]:.1f}')
    for deg in degs:
        im = render(m, math.radians(deg), draw_outline=False, draw_shadow=False, draw_billboards=False)
        im.save(f'views/_tmpl/{oid}@{deg}.png'); grid4(im).save(f'views/_tmpl/{oid}@{deg}-4x.png')
        print(f'  views/_tmpl/{oid}@{deg}.png  views/_tmpl/{oid}@{deg}-4x.png')
