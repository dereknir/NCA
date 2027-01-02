#!/usr/bin/env python3
"""收納房間的小樓 (src/lib/roomTower.ts) 的圖, 寫到 public/img/room-tower/:

    room.webp      空的房間和長邊櫃 (正面視角縮成四分之一)
    small.webp     每件小物的迷你圖, 一樣的縮法。每一格照那間的擺法用它們拼出來
    tower-N.webp   開了 N 間的樓: 沒點燈的整座、每一間的燈亮起來的樣子、牆蓋好的下一間、會動的零件
    tower.json     上面這些切在哪裡

畫法、顏色、燈和小人取自歌詞星圖的小塔 (public/img/star-map/tower.webp)。房間的位置讀 public/gacha/room/ 現成的圖。
build_room.py 重跑、小物的圖換了之後要再跑一次 (tests/room-tower.spec.ts 會擋)。

    python scripts/gacha/build_room_tower.py
"""
import hashlib
import json
import math
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ROOM, OUT = ROOT / 'public/gacha/room', ROOT / 'public/img/room-tower'
SHEET = Image.open(ROOT / 'public/img/star-map/tower.webp').convert('RGBA')

# ---------- 小物的迷你圖 ----------
Q, CROP, WIDE = 4, (26, 10, 742, 710), 512   # 幾格併一格、房間取哪一塊 (框裡面)、拼起來的圖多寬
SHELF = (187, 4)   # 長邊櫃的角在房間的哪裡 (公分), 跟 roomLayout.ts 一樣


def shrink(a, ax=0, ay=0):
    """(ax, ay) 對齊格線縮成 1/Q。每一格取佔最多的顏色, 混一點平均: 邊緣乾淨又不會太跳。回傳圖和新的錨點"""
    px, py = -ax % Q, -ay % Q
    h, w = a.shape[:2]
    a = np.pad(a, ((py, -(h + py) % Q), (px, -(w + px) % Q), (0, 0)))
    h, w = a.shape[0] // Q, a.shape[1] // Q
    b = a.reshape(h, Q, w, Q, 4).swapaxes(1, 2).reshape(h, w, -1, 4).astype(float)
    out = np.zeros((h, w, 4), np.uint8)
    for j, i in np.argwhere((b[..., 3] > 127).mean(2) >= .4):
        c = b[j, i][b[j, i][:, 3] > 127][:, :3]
        key = (c // 24) @ [10000, 100, 1]
        v, n = np.unique(key, return_counts=True)
        out[j, i] = [*(c[key == v[n.argmax()]].mean(0) * .8 + c.mean(0) * .2).round(), 255]
    return out, (ax + px) // Q, (ay + py) // Q


def pack(pics, wide):
    """一排一排排好。pics: [(圖, 清單)], 清單後面補上在圖上的 x、y。高的先放"""
    x = y = row = 0
    sheet = np.zeros((4096, wide, 4), np.uint8)
    for im, cut in sorted(pics, key=lambda p: -p[0].shape[0]):
        h, w = im.shape[:2]
        if x + w > wide:
            x, y, row = 0, y + row, 0
        sheet[y:y + h, x:x + w] = im
        cut += [x, y]
        x, row = x + w, max(row, h)
    return sheet[:y + row]


def small(data):
    # 長邊櫃不會動, 直接畫在空的房間裡
    view, (w, h, ax, ay) = data['views']['front']['at'], data['things']['sideboard']['front']['at'][0][0]
    plate = Image.open(ROOM / 'room-front.webp').convert('RGBA')
    plate.alpha_composite(Image.open(ROOM / 'sideboard-front.webp').convert('RGBA').crop((0, 0, w, h)), (view[0] + SHELF[0] * 2 - ax, view[1] + math.floor(.4 * (SHELF[1] * 2 + 16) + .5) - ay))
    room, things, pics = shrink(np.asarray(plate.crop(CROP)))[0], {}, []
    for name, t in sorted(data['things'].items()):
        sheet, rows = np.asarray(Image.open(ROOM / f'{name}-front.webp').convert('RGBA')), t['front']['at']
        row, sy = rows[0], 0
        if name == 'town':   # 情景箱的街景在第三排, 第一排只有罩子的輪廓
            row, sy = rows[2][:1], sum(max(c[1] for c in r) for r in rows[:2])
        sx, things[name] = 0, []
        for w, h, ax, ay in row:
            im, x, y = shrink(sheet[sy:sy + h, sx:sx + w], ax, ay)
            sx += w
            cut = [im.shape[1], im.shape[0], x, y]
            things[name].append(cut)
            pics.append((im, cut))
    # 情景箱裡的 13 件另外排在下面, 自己一組顏色: 上面那些的顏色不會跟著變
    sheet, rows = np.asarray(Image.open(ROOM / 'town-front.webp').convert('RGBA')), data['things']['town']['front']['at']
    first, sy, models, cars = 3 + len(data['town']['fixed']), sum(max(c[1] for c in r) for r in rows[:2]), {}, []
    for n, (name, *_) in enumerate(data['town']['home']):   # 一件八張: 四個方向, 再四張影子
        models[name] = []
        for c in range(first + n * 8, first + n * 8 + 4):
            (w, h, ax, ay), sx = rows[2][c], sum(r[0] for r in rows[2][:c])
            im, x, y = shrink(sheet[sy:sy + h, sx:sx + w], ax, ay)
            cut = [im.shape[1], im.shape[0], x, y]
            models[name].append(cut)
            cars.append((im, cut))
    top, low = few(pack(pics, WIDE)), few(pack(cars, WIDE))
    for cuts in models.values():
        for c in cuts:
            c[5] += top.shape[0]
    return few(room), np.vstack([top, low]), {'q': Q, 'crop': CROP[:2], 'at': data['views']['front']['at'], 'things': things, 'models': models}


def few(a):
    """留 128 色: 檔案小三分之二, 縮成一格之後看不出來"""
    b = np.dstack([np.asarray(Image.fromarray(a).convert('RGB').quantize(128, method=Image.Quantize.MEDIANCUT, dither=0).convert('RGB')), a[..., 3]])
    b[a[..., 3] == 0] = 0
    return b


# ---------- 小樓。x 往右, y 從地面往上 ----------
W, G, ROCK = 139, 190, 12
H = G + ROCK
#        x   寬  地板 高
ROOMS = [(7, 52, 0, 46), (76, 40, 0, 38), (72, 42, 43, 42), (19, 36, 51, 34), (19, 40, 90, 46), (91, 36, 90, 34), (93, 34, 129, 32), (19, 40, 141, 31)]
DOMED = {1: 1, 2: 1, 3: 3, 4: 3, 5: 5, 6: 5, 7: 7}   # 玻璃罩蓋在哪一間上面 (沒有在蓋的那一邊)
DOOR = 18


def rgb(s):
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


OFF = [rgb(c) for c in '8a92c0 636a9e 484c7e 353762 26264a 191931'.split()]
MID = [rgb(c) for c in 'a98a5c 806143 674530 4e3025 37211d 221415'.split()]
ON = [rgb(c) for c in 'f0c987 cf9552 a86a38 80492b 4f2d21 381e1a'.split()]
DUSK = [tuple((a * 11 + b * 9) // 20 for a, b in zip(m, o)) for m, o in zip(MID, OFF)]
DARK, BG = rgb('07070f'), rgb('0a0a15')
NIGHT = [rgb(c) for c in '0b0b16 13152a 1c1f3d 272b52 333a69 434c82 56619b 6b77b0'.split()]
PHOTO = (255, 0, 255)   # 房間的照片: 畫的時候先佔位, 存圖之前挖空


class Art:
    """一張畫。lit: 燈亮著的那一間, 附近的木頭跟著暖起來"""
    def __init__(s, lit=None):
        s.a = np.zeros((H, W, 4), np.uint8)
        s.lit = lit

    def ramp(s, x, y):
        if s.lit is None:
            return OFF
        X, w, f, h = s.lit
        if not (f - 5 <= y < f + h + 5 and X - 20 <= x < X + w + 20):
            return OFF
        d = math.hypot((x - X - w / 2) * (40 / w), y - (f + h - 8))
        return ON if d < 27 else MID if d < 36 else DUSK if d < 43 else OFF

    def hot(s, x, y):
        return s.ramp(x, y) is not OFF

    def c(s, c, x, y, w=1, h=1, al=255):
        r0, r1, x0, x1 = max(0, G - y - h), G - y, max(0, x), min(W, x + w)
        if r1 > r0 and x1 > x0:
            s.a[r0:r1, x0:x1] = (*c, al)

    def t(s, n, x, y, w=1, h=1):
        """第 n 階的木頭 (0 最亮)"""
        for j in range(y, y + h):
            for i in range(x, x + w):
                s.c(s.ramp(i, j)[n], i, j)

    def stamp(s, im, x, y):
        """圖的左下角放在 (x, y)"""
        b, r = Image.fromarray(s.a), G - y - im.height
        b.alpha_composite(im.crop((max(0, -x), max(0, -r), im.width, im.height)), (max(0, x), max(0, r)))
        s.a = np.asarray(b).copy()


# ---------- 零件 ----------
def beam(p, x, f, w):
    for k, n in enumerate((0, 1, 2, 3, 5)):
        p.t(n, x, f - 1 - k, w)
    for s in range(x + 9 + f % 5, x + w - 3, 12):
        p.t(3, s, f - 2), p.t(4, s, f - 3), p.t(5, s, f - 4)


def hole(p, x, y, w, h, floor=True):
    """走得過去的洞: 暗的, 但看得到地板接過去"""
    hot = p.hot(x + w // 2, y + 6)
    p.c(rgb('2c1d1e' if hot else '14162d'), x, y, w, h)
    if floor:
        p.c(rgb('8c6a48' if hot else '484c7e'), x, y + 1, w)
        p.c(rgb('613a29' if hot else '2e3562'), x, y, w)


def post(p, x, f, h, right=False, door=False):
    y = f + DOOR if door else f
    for i, n in enumerate((2, 3, 5) if right else (1, 2, 4)):
        p.t(n, x + i, y, 1, h - (y - f))
    if door:
        hole(p, x, f, 3, DOOR)
        p.t(1, x, y, 3), p.t(4, x, y - 1, 3)


def bracket(p, x, y, d):
    """樑和柱子夾角的那塊"""
    for r, row in enumerate(((1, 1, 2, 3), (2, 3, 3, 4), (2, 3, 5), (2, 4), (3, 5), (5,))):
        for i, n in enumerate(row):
            p.t(n, x + i * d, y - r)


def wall(p, x, f, w, h):
    """兩間中間的牆"""
    p.t(4, x, f, w, h)
    for y in range(f + 7, f + h, 9):
        p.t(5, x, y, w)
    p.t(3, x, f, 1, h), p.t(5, x + w - 1, f, 1, h)


def rail(p, x, y, w):
    for i in range(x, x + w, 4):
        p.t(3, i, y, 1, 5)
    p.t(1, x, y + 5, w), p.t(3, x, y + 2, w)


def photo(p, i):
    """房間的照片有多高照原圖的比例, 不夠高的上面補一截木板"""
    X, w, f, h = ROOMS[i]
    ph = min(h, round(w * 682 / 716))
    if h > ph:
        p.t(5, X, f + ph, w, h - ph)
        for y in range(f + ph + 2, f + h, 4):
            p.t(4, X, y, w)
        p.t(3, X, f + ph, w)
    p.c(PHOTO, X, f, w, ph)


def lantern(lit):
    a, b = np.asarray(SHEET.crop((27, 74, 34, 83))), np.asarray(SHEET.crop((219, 74, 226, 83)))
    c = (b if lit else a).copy()
    c[(a[..., :3] == BG).all(-1)] = 0
    if not lit:
        c[..., :3] = np.where(c[..., 3:] > 0, np.clip(c[..., :3] * .55 + np.array(rgb('636a9e')) * .55, 0, 255), 0).astype(np.uint8)
    return Image.fromarray(c)


def lamp(p, i, here):
    X, w, f, h = ROOMS[i]
    y, x = f + h - 8, X + w // 2 - 3
    if h > 42:
        y -= 6
        p.t(2, x + 3, y + 8, 1, 7)
    p.stamp(lantern(i == here), x, y)


def dome(p, x, f, w, h, n=2.35):
    """玻璃罩, 和小塔同一種: 左邊亮、右邊暗。回傳每一列的左右邊"""
    R, hh = (w - 1) / 2, h - 4
    cx, r, out = x + R, [R * (1 - ((j + .5) / hh) ** n) ** (1 / n) for j in range(hh)], {}
    for j in range(hh):
        a, b = round(cx - r[j]), round(cx + r[j])
        q = r[j + 1] if j + 1 < hh else 2
        la, lb, y, up = max(1, round(cx - q) - a), max(1, b - round(cx + q)), f + j, hh - j
        out[y] = (a, b)
        for i in range(a, b + 1):
            if not p.a[G - 1 - y, i, 3]:
                p.c(BG, i, y, 1, 1, 0xb4)
        edge = [(i, 'c8d0e8', 'a3b2dc', 6) for i in range(a, a + la)] + [(i, '454b88', '6f7aaa', 4) for i in range(b - lb + 1, b + 1)]
        for i, side, top, near in edge:
            p.c(rgb(side if up > near else top if abs(i - cx) / R > .35 else '8b93c9'), i, y)
        p.c(rgb('1e2347'), a + la, y), p.c(rgb('1e2347'), b - lb, y)
        if h * .45 < j < hh - 5:
            p.c(rgb('39446f'), a + la + 3, y, 2 if j > h * .6 else 1)
    p.stamp(SHEET.crop((19, 0, 28, 4)), round(cx) - 4, f + hh)
    return out


def chair(p, x, f):
    im = np.asarray(SHEET.crop((9, 61, 35, 69))).copy()
    for c in (BG, DARK):
        im[(im[..., :3] == c).all(-1)] = 0
    p.stamp(Image.fromarray(im), x, f)


def site(p, i, full):
    """正在蓋的那間: 5 × 5 塊牆板, 一件小物一塊, 由下往上鋪。吊車站在裡面, 吊著下一塊"""
    X, w, f, h = ROOMS[i]
    p.c(BG, X, f, w, h, 0x8c)
    xs, ys = [X + round(w * k / 5) for k in range(6)], [f + round(h * k / 5) for k in range(6)]
    for x in xs:
        p.t(4, min(x, X + w - 1), f, 1, h)
    for y in ys:
        p.t(4, X, min(y, f + h - 1), w)
    for k in range(25 if full else 0):
        x, y = xs[k % 5], ys[k // 5]
        ww, hh = xs[k % 5 + 1] - x, ys[k // 5 + 1] - y
        p.t(3, x, y, ww, hh), p.t(4, x, y, ww), p.t(4, x + ww - 1, y, 1, hh), p.t(2, x, y, 1, hh)
        p.t(2, x, y + hh - 1, ww), p.t(1, x, y + hh - 1)
    left = X < 60
    m, d, top = X + 3 if left else X + w - 6, 1 if left else -1, f + h + 13
    gx = X + w // 2 + 4 * d
    p.t(1, m, f, 1, h + 13), p.t(3, m + 3, f, 1, h + 13), p.t(0, m - 1, f, 6)
    for q in range(h + 13):
        p.t(2, m + 1 + (q // 2 + q) % 2, f + q)
    a, b = sorted((m + 1 - 8 * d, gx + 6 * d))
    a, b = max(1, a), min(W - 2, b)
    p.t(0, a, top + 1, b - a + 1), p.t(3, a, top - 2, b - a + 1)
    for q in range(a, b + 1):
        if (q - a) % 4 < 2:
            p.t(2, q, top - (q - a) % 2)
    e = a if left else b - 3
    p.t(2, e, top - 5, 4, 4), p.t(4, e, top - 6, 4)
    y = f + h - 8
    p.t(1, gx, y + 3, 1, top - y - 4), p.t(0, gx - 1, top - 2, 3)
    for s in (-1, 1):
        for q in range(1, 4):
            p.t(1, gx + s * q, y + 3 - q)
    p.t(1, gx - 4, y - 7, 8, 7), p.t(0, gx - 4, y - 1, 8), p.t(3, gx - 4, y - 7, 8), p.t(3, gx + 3, y - 7, 1, 7)


# ---------- 通道 ----------
def arch(p):
    """1 ↔ 2: 拱門"""
    x, f, w = 62, 0, 11
    wall(p, x, f, w, 38)
    cx = x + w / 2
    for j in range(23):
        r = w / 2 if j < 15 else w / 2 * math.sqrt(max(0, 1 - ((j - 14) / 8.5) ** 2))
        a, b = round(cx - r), round(cx + r)
        if b > a:
            hole(p, a, f + j, b - a, 1, False)
        if j >= 14:
            p.t(1, a - 1 if a > x else x, f + j, 1), p.t(2, min(b, x + w - 1), f + j)
    hole(p, x, f, w, 3)
    p.t(0, x + 3, f + 23, 5), p.t(2, x + 4, f + 24, 3)


def cloth(p):
    """4 ↔ 3 的布簾, 人從後面走過去"""
    hot = p.hot(63, 66)
    for i in range(11):
        if i % 4 == 3:
            continue
        for j in range(8 + (i % 4 == 1)):
            p.c(rgb((('84ecdc', '4cabb4', '3595a0') if hot else ('2f7f92', '256a7e', '1d4f66'))[(i % 4 + (j > 4)) % 3]), 58 + i, 70 - j)


def curtain(p):
    """4 ↔ 3: 差 8 格, 走四階"""
    x, w = 58, 11
    wall(p, x, 43, w, 42)
    hole(p, x, 51, w, 21, False), hole(p, x + 8, 43, 3, 12, False)
    for k in range(4):
        y, a, n = 50 - 2 * k, x + 3 * k, 3 if k < 3 else 2
        p.t(4, a, 43, n, max(1, y - 43)), p.t(0, a, y, n), p.t(1, a, y - 1, n)
        if y > 44:
            p.t(5, a + n - 1, 43, 1, y - 44)
    p.t(1, x, 72, w), p.t(3, x, 71, w)
    cloth(p)


def hatch(p):
    """5 ↔ 6: 圓艙門, 門板往上掀開"""
    x, f, w = 62, 90, 15
    wall(p, x, f, w, 34)
    cx, cy = x + 7, f + 9
    hot = p.hot(cx, cy)
    for j in range(-10, 11):
        for i in range(-10, 11):
            d = math.hypot(i, j)
            if cy + j < f or not 0 <= cx + i - x + 3 < w + 6:
                continue
            if d < 7.6:
                a, b = ('8c6a48', '4b558b') if j < -5 else ('4a2f20', '23284c') if j < 3 - abs(i) / 3 else ('37211d', '1b1e3c')
                p.c(rgb(a if hot else b), cx + i, cy + j)
            elif d < 9.9:
                p.t((0 if i - j < 4 else 1) if d > 8.6 else (3 if i - j < 0 else 2), cx + i, cy + j)
    for k in range(8):
        q = k * math.pi / 4 + .39
        if cy + 9 * math.sin(q) > f:
            p.t(4, cx + round(9 * math.cos(q)), cy + round(9 * math.sin(q)))
    for j, e in enumerate((5, 7, 7, 5)):   # 掀起來的門板, 斜著看是扁的
        p.t(3 - j, cx - e, cy + 12 + j, 2 * e + 1)
    p.t(0, cx - 2, cy + 17, 5), p.t(2, cx, cy + 16), p.t(1, cx - 8, cy + 8, 1, 5), p.t(1, cx + 8, cy + 8, 1, 5)


def ladder(p, x, y0, y1):
    """2 ↔ 3: 外牆的梯子"""
    p.c(DARK, x, y0, 9, y1 - y0)
    p.t(2, x, y0, 1, y1 - y0), p.t(3, x + 8, y0, 1, y1 - y0)
    for y in range(y0 + 2, y1, 4):
        p.t(1, x + 1, y, 3), p.t(2, x + 4, y, 4), p.t(5, x + 1, y - 1, 7)


def spiral(p, halves=(0, 1)):
    """6 ↔ 7: 旋轉梯。前面那一半往右上, 亮; 後面那一半往左上, 暗。中間一根柱子"""
    x, f, h = 78, 90, 39
    c = x + 5
    for front in halves:
        if front:
            p.t(1, c, f, 1, h + 3), p.t(3, c + 1, f, 1, h + 3)
        for y in range(0, h, 2):
            q = 2 * math.pi * (y + 1) / 26
            a = round(c - 4.4 * math.cos(q)) - 2
            if (math.sin(q) >= -.05) != bool(front):
                continue
            if front:
                p.t(0, a, f + y + 1, 5), p.t(2, a, f + y, 5), p.t(1, a + 2, f + y + 6)
            else:
                p.t(3, a + 1, f + y + 1, 4)


def hoist(p):
    """4 ↔ 5: 吊籃的吊臂"""
    a = 117
    p.t(0, 7, a, 10), p.t(3, 7, a - 1, 10), p.t(0, 7, a - 3, 3, 3), p.t(5, 8, a - 2)
    for q in range(5):
        p.t(2, 15 - q, a - 7 + q)


def basket(p, y):
    for q in range(5):
        p.t(0, 8 - q, y + 16 - q * 2, 1, 2), p.t(0, 8 + q, y + 16 - q * 2, 1, 2)
    for j in range(7):
        k = 1 if j < 2 else 0
        for i in range(k, 11 - k):
            p.t(1 if (i // 2 + j // 2) % 2 else 3, 3 + i, y + j)
    p.t(0, 2, y + 7, 13), p.t(3, 2, y + 6, 13), p.t(5, 4, y, 9)


# ---------- 整座 ----------
def frame(n, here, full):
    """開了 n 間、人在第 here 間 (None 是都沒點燈)、下一間的牆鋪滿了沒有。房間的照片挖空"""
    p = Art(None if here is None else ROOMS[here])
    for i in range(n):
        photo(p, i)
    if n >= 6:
        p.c(rgb('4a2f20') if here == 5 else NIGHT[2], 77, 90, 14, 34)
        p.c(rgb('613a29') if here == 5 else NIGHT[3], 77, 117, 14, 7)
        hole(p, 77, 90, 14, 2)
    keep = p.lit
    if here == 0:
        p.lit = None
    if n >= 3:
        post(p, 114, 43, 42, True, True), post(p, 69, 43, 42, door=n >= 4)
    p.lit = keep
    post(p, 4, 0, 46), post(p, 59, 0, 46, True, True), post(p, 73, 0, 38, door=True)
    if n >= 2:
        post(p, 116, 0, 38, True, True)
    if n >= 4:
        post(p, 16, 51, 34, door=True), post(p, 55, 51, 34, True, True)
    if n >= 5:
        post(p, 16, 90, 46, door=True), post(p, 59, 90, 46, True, n >= 6)
    if n >= 6:
        post(p, 127, 90, 34, True, True)
    if n >= 7:
        post(p, 90, 129, 32, door=True), post(p, 127, 129, 32, True)
    if n < 8:
        X, w, f, h = ROOMS[n]
        site(p, n, full), post(p, X - 3, f, h, door=n == 1), post(p, X + w, f, h, True)
    for i in range(min(n, 7)):
        X, w, f, h = ROOMS[i]
        if i != 5:
            bracket(p, X, f + h - 1, 1)
        bracket(p, X + w - 1, f + h - 1, -1)
    arch(p)
    if n >= 6:
        hatch(p), bracket(p, 77, 123, 1), spiral(p)
    beam(p, 3, 51, 59)
    if n >= 2:
        beam(p, 62, 43, 76)
    if n >= 4:
        p.lit = None if here == 0 else keep
        curtain(p)
        p.lit = keep
    if n >= 3:
        beam(p, 58 if n >= 4 else 68, 90, 80 if n >= 5 else 60 if n >= 4 else 50)
    if n >= 4:
        beam(p, 13, 90, 49)
    if n >= 5:
        beam(p, 13, 141, 50)
    if n >= 6:
        beam(p, 62, 129, 69)
    if n >= 7:
        beam(p, 88, 166, 43)
    # 外面
    if n >= 2:
        ladder(p, 120, 0, 49), rail(p, 131, 43, 7)
    if n >= 5:
        for q in range(12):
            p.t(3, 118 + q, 73 + q), p.t(4, 119 + q, 73 + q)
    if n >= 6:   # 6 → 3 的滑桿
        p.t(0, 133, 48, 1, 51), p.t(2, 134, 48, 1, 51), p.t(0, 130, 99, 5)
        p.t(0, 133, 43, 1, 5), p.t(2, 134, 43, 1, 5), p.t(1, 137, 90, 1, 6), rail(p, 76, 129, 5)
    if n >= 7:   # 7 ↔ 8 露天的階梯
        for k in range(6):
            p.t(3, 63, 129, 12 - 2 * k, 2 * k + 2)
        for k in range(6):
            p.t(1, 63, 130 + 2 * k, 12 - 2 * k), p.t(4, 63, 129 + 2 * k, 12 - 2 * k)
    for i in range(min(n, 7)):
        lamp(p, i, here)
    if n in DOMED:
        i = DOMED[n] - 1
        X, w, f, h = ROOMS[i]
        dome(p, X - 3, f + h + 5, w + 6, {0: 30, 2: 32, 4: 32, 6: 20}[i])
        if i != 6:
            chair(p, X + w // 2 - 12, f + h + 5)
    if n == 8:
        attic(p, here == 7)
    if n >= 4:
        hoist(p)
    rock(p, here)
    outline(p)
    a = p.a
    a[(a[..., :3] == PHOTO).all(-1)] = 0
    return a


def attic(p, lit):
    """第八間: 房間就在玻璃罩裡, 隔壁的屋頂是平台"""
    q = Art()
    edge = dome(q, 16, 141, 46, 42, 2.6)
    for y in range(141, 172):
        a, b = edge[y]
        r = G - 1 - y
        p.a[r, :a + 1] = np.where(np.arange(a + 1)[:, None] >= 16, 0, p.a[r, :a + 1])
        p.a[r, b + 1:62] = 0
    p.a[:G - 172, 16:62] = 0
    for r, x in np.argwhere(q.a[..., 3] > 0):
        y = G - 1 - r
        a, b = edge.get(y, (0, 0))
        if y >= 172 or x <= a + 1 or x >= b - 1 or not 19 <= x < 59:
            p.a[r, x] = q.a[r, x]
    a, b = edge[172]
    p.t(3, a + 2, 172, b - a - 3), p.t(2, 39, 173, 1, 9)
    p.stamp(lantern(lit), 36, 165)
    hole(p, 59, 141, 3, DOOR)
    p.t(1, 59, 141 + DOOR, 3), p.t(2, 61, 141, 1, DOOR), rail(p, 95, 166, 34)
    p.t(1, 123, 166, 1, 15), p.t(2, 120, 177, 7), p.t(2, 121, 174, 5)


def rock(p, here):
    """底下的石頭和小塔同一塊, 中間拉長。一樓的燈照到地上"""
    L, M, R = (np.asarray(SHEET.crop((x, 100, x + 16, 112))).copy() for x in (0, 16, 32))
    for c in (L, M, R):
        c[c[..., 2].astype(int) - c[..., 0] > 70] = (*rgb('7888a4'), 255)
    p.a[G:] = np.concatenate([np.concatenate([L] + [M if k % 2 else M[:, ::-1] for k in range(7)], 1)[:, :W - 16], R], 1)
    if here in (0, 1):
        X, w = ROOMS[here][:2]
        for r, lim in enumerate((26, 21, 15, 8)):
            for x in range(X, X + w):
                d = abs(x - X - w / 2)
                if d < lim:
                    p.a[G + r, x, :3] = (p.a[G + r, x, :3] * .45 + np.array((196, 140, 104)) * (.5 if d < lim * .6 else .36)).clip(0, 255)


def outline(p):
    """外面一圈深的, 再兩圈淡的: 跟後面的地分得開"""
    for al in (255, 165, 80):
        m = p.a[..., 3] > 0
        e = np.zeros_like(m)
        e[1:] |= m[:-1]
        e[:-1] |= m[1:]
        e[:, 1:] |= m[:, :-1]
        e[:, :-1] |= m[:, 1:]
        p.a[e & ~m] = (*DARK, al)


def crop(a, x0=0, y0=0):
    """切掉四邊的空白, 回傳 (圖, [寬, 高, x, y])"""
    ys, xs = np.nonzero(a[..., 3])
    if not len(ys):
        return None
    l, r, t, b = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    return a[t:b, l:r], [int(r - l), int(b - t), int(l + x0), int(t + y0)]


def change(a, b):
    """b 跟 a 不一樣的地方"""
    c = b.copy()
    c[(a == b).all(-1)] = 0
    return c


def sprite(draw, lit=None):
    p = Art(lit)
    draw(p)
    return crop(p.a)


def tower(n):
    """一張圖: [寬, 高, 畫在哪裡 x, y, 在圖上的 x, y]。燈的圖疊在沒點燈的整座上面"""
    base = frame(n, None, False)
    lit = [frame(n, i, False) for i in range(n)]
    parts = {'base': crop(base), 'lit': [crop(change(base, a)) for a in lit]}
    if n < 8:   # 牆板一塊一塊露出來: 蓋滿的樣子只切那一間
        X, w, f, h = ROOMS[n]
        box = np.s_[G - f - h:G - f, X:X + w]
        full = frame(n, None, True)[box]
        parts['full'] = full, [w, h, X, G - f - h]
        parts['fullLit'] = [crop(change(full, a[box]), X, G - f - h) for a in (frame(n, i, True) for i in range(n))]
    man = np.asarray(SHEET.crop((240, 0, 240 + 12 * 13, 16)))
    parts['man'] = man, [man.shape[1], man.shape[0], 0, 0]
    if n >= 4:
        parts['cloth'] = [sprite(cloth), sprite(cloth, ROOMS[3])]
    if n >= 5:   # 吊籃畫在地面的高度
        parts['basket'] = [sprite(lambda p: basket(p, 0)), sprite(lambda p: basket(p, 51), ROOMS[3])]
    if n >= 6:
        parts['steps'] = [sprite(lambda p: spiral(p, (1,))), sprite(lambda p: spiral(p, (1,)), ROOMS[5])]
    pics = [q for v in parts.values() for q in (v if isinstance(v, list) else [v]) if q]
    sheet = pack(pics, 320)
    return sheet, {k: [q and q[1] for q in v] if isinstance(v, list) else v[1] for k, v in parts.items()}


def save(name, a):
    f = OUT / name
    Image.fromarray(a).save(f, lossless=True, quality=100, method=6)
    print(name, a.shape[1], a.shape[0], f'{f.stat().st_size / 1024:.1f} KB')
    return hashlib.sha256(f.read_bytes()).hexdigest()[:8]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    data = json.loads((ROOM / 'room.json').read_text())
    with Pool(8) as pool:
        job, towers = pool.apply_async(small, (data,)), pool.map(tower, range(1, 9), 1)
        room, sheet, mini = job.get()
    of = [data['views']['front']['v'], *(f'{k} {t["front"]["v"]}' for k, t in sorted(data['things'].items()))]
    out = {'size': [W, H, G], 'rooms': ROOMS, 'of': hashlib.sha256('\n'.join(of).encode()).hexdigest()[:8], 'small': {'v': save('small.webp', sheet), 'room': save('room.webp', room), **mini}}
    out['plans'] = [{'v': save(f'tower-{n}.webp', a), **at} for n, (a, at) in enumerate(towers, 1)]
    (OUT / 'tower.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
