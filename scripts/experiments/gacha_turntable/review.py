"""檢查一個物件: .venv/bin/python review.py <id> [<id> ...]
→ previews/review-<id>.png   上排: 原圖 (放在跟第 0 格同一個位置) + 8 個角度 (0, 45, ... 315), 2 倍;
                              下排: 90 (左側轉到前面)、180 (背面)、270 (右側轉到前面) 三個角度 4 倍放大 —— 背面、側面要看得出是「設計過」的, 不是鏡像或一片素色。
→ previews/review45-<id>.png  45、135、225、315 四個斜角 4 倍放大 (正面、側面、背面交界的地方最容易出問題)
→ previews/diff-<id>.png     第 0 格 vs 原圖 (4 倍): 左 = 原圖, 中 = 第 0 格, 右 = 差異 (洋紅 = 顏色不同或少了, 青 = 多出來的格子, 灰 = 一樣, 淡藍 = 原圖畫的地上影子, 不算)
也會印出第 0 格跟原圖差幾格 (只算原圖有畫的格子) 和多出來幾格 (不算地上的影子)。"""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont

S = 128
BG = (239, 234, 224)
SHADOW = (0xdd, 0xd5, 0xc7)
DRAWN_SHADOW = (0xdd, 0xd6, 0xda)                                                   # 18 張原圖自己畫了地上的影子 (這個顏色): 影子交給算圖畫, 不算差異
FONT = ImageFont.truetype('/System/Library/Fonts/STHeiti Light.ttc', 18)


def placed_sprite(src, off):
    c = Image.new('RGBA', (S, S))
    sx0, sy0 = max(0, -off[0]), max(0, -off[1])                                 # 位移可能是負的: 先把超出去的那邊切掉
    c.alpha_composite(src.crop((sx0, sy0, 96, 96)), (max(0, off[0]), max(0, off[1])))
    return c


def review(oid):
    st = Image.open(f'out/{oid}.png').convert('RGBA')
    meta = json.load(open(f'out/{oid}.json')) if os.path.exists(f'out/{oid}.json') else {}
    src = Image.open(f'src/{oid}.png').convert('RGBA')
    off = tuple(meta.get('off', (16, 16)))
    fr = lambda k: st.crop((k * S, 0, k * S + S, S))
    W = 9 * 256 + 8 * 6; H = 256 + 40 + 512 + 30
    out = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(out)
    c = placed_sprite(src, off)
    out.paste(c.resize((256, 256), Image.NEAREST), (0, 26), c.resize((256, 256), Image.NEAREST)); d.text((4, 2), '原圖', fill=(90, 84, 76), font=FONT)
    for i in range(8):
        f = fr(i * 6).resize((256, 256), Image.NEAREST); x = (i + 1) * 262
        out.paste(f, (x, 26), f); d.text((x + 4, 2), f'{i * 45}°', fill=(90, 84, 76), font=FONT)
    for j, deg in enumerate((90, 180, 270)):
        f = fr(int(deg / 7.5)).resize((512, 512), Image.NEAREST); x = j * 524
        out.paste(f, (x, 296 + 26), f); d.text((x + 4, 296 + 2), f'{deg}° (4×)', fill=(90, 84, 76), font=FONT)
    os.makedirs('previews', exist_ok=True)
    path = f'previews/review-{oid}.png'; out.save(path)
    # 四個斜角
    o2 = Image.new('RGB', (4 * 524, 512 + 30), BG); d2 = ImageDraw.Draw(o2)
    for j, deg in enumerate((45, 135, 225, 315)):
        f = fr(int(deg / 7.5)).resize((512, 512), Image.NEAREST); x = j * 524
        o2.paste(f, (x, 26), f); d2.text((x + 4, 2), f'{deg}° (4×)', fill=(90, 84, 76), font=FONT)
    o2.save(f'previews/review45-{oid}.png')
    # 第 0 格 vs 原圖
    a0 = np.array(fr(0)); s = np.array(c)
    sm, fm = s[..., 3] > 0, a0[..., 3] > 0
    shadow = np.all(a0[..., :3] == SHADOW, -1)
    dshadow = sm & np.all(s[..., :3] == DRAWN_SHADOW, -1) & (~fm | shadow | np.all(a0[..., :3] == DRAWN_SHADOW, -1))
    wrong = sm & (~fm | np.any(a0[..., :3] != s[..., :3], -1)) & ~dshadow
    extra = fm & ~sm & ~shadow
    dm = np.zeros((S, S, 4), np.uint8); dm[sm & ~wrong] = (200, 200, 200, 255); dm[dshadow] = (225, 228, 240, 255)
    dm[wrong] = (255, 0, 255, 255); dm[extra] = (0, 200, 220, 255)
    ys, xs = np.nonzero(sm | fm)
    if len(xs):
        x0, x1, y0, y1 = max(0, xs.min() - 2), min(S, xs.max() + 3), max(0, ys.min() - 2), min(S, ys.max() + 3)
        crop = lambda a: Image.fromarray(a[y0:y1, x0:x1]).resize(((x1 - x0) * 4, (y1 - y0) * 4), Image.NEAREST)
        w, h = (x1 - x0) * 4, (y1 - y0) * 4
        o3 = Image.new('RGB', (3 * w + 24, h), BG)
        for k, arr in enumerate((s, a0, dm)):
            im = crop(arr); o3.paste(im, (k * (w + 12), 0), im)
        o3.save(f'previews/diff-{oid}.png')
    bad, n, ext, ds = int(wrong.sum()), int((sm & ~dshadow).sum()), int(extra.sum()), int(dshadow.sum())
    note = f' (原圖畫的地上影子 {ds} 格不算)' if ds else ''
    print(f'{oid}: {path}  第 0 格跟原圖不同的格子 {bad}/{n} ({bad / max(1, n):.0%}), 多出來 {ext} 格{note}  補畫的視角 {meta.get("views", [])}')
    return bad, n, ext


if __name__ == '__main__':
    for oid in sys.argv[1:]: review(oid)
