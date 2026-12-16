"""總表: .venv/bin/python sheet.py <名字> <id> [<id> ...] → previews/sheet-<名字>.png
每個物件一列: 原圖 + 0、45、90、135、180、225、270、315 八個角度 (原大 128×128), 左邊寫 id 和名字。
拿來一次看很多物件的整體風格是否一致 (背面有沒有設計、亮暗、細節密度、比例)。"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont

S = 128
BG = (239, 234, 224)
FONT = ImageFont.truetype('/System/Library/Fonts/STHeiti Light.ttc', 13)


def sheet(name, ids):
    items = {i['id']: i for i in json.load(open('items.json'))}
    LW = 150; W = LW + 9 * S; H = len(ids) * (S + 6) + 22
    out = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(out)
    for j, lab in enumerate(['原圖'] + [f'{k * 45}°' for k in range(8)]):
        d.text((LW + j * S + 4, 4), lab, fill=(90, 84, 76), font=FONT)
    for r, oid in enumerate(ids):
        y = 22 + r * (S + 6)
        it = items.get(oid, {})
        d.text((6, y + 40), oid, fill=(70, 64, 56), font=FONT); d.text((6, y + 58), it.get('name', ''), fill=(70, 64, 56), font=FONT)
        meta = json.load(open(f'out/{oid}.json')) if os.path.exists(f'out/{oid}.json') else {}
        off = tuple(meta.get('off', (16, 16)))
        src = Image.open(f'src/{oid}.png').convert('RGBA'); c = Image.new('RGBA', (S, S))
        c.alpha_composite(src.crop((max(0, -off[0]), max(0, -off[1]), 96, 96)), (max(0, off[0]), max(0, off[1])))
        out.paste(c, (LW, y), c)
        if not os.path.exists(f'out/{oid}.png'): continue
        st = Image.open(f'out/{oid}.png').convert('RGBA')
        for k in range(8):
            f = st.crop((k * 6 * S, 0, k * 6 * S + S, S)); out.paste(f, (LW + (k + 1) * S, y), f)
    os.makedirs('previews', exist_ok=True)
    path = f'previews/sheet-{name}.png'; out.save(path); print(path)


if __name__ == '__main__':
    sheet(sys.argv[1], sys.argv[2:])
