"""收納房間 (/gacha/room/): 把本機算好的房間和小物整理成網站用的圖和資料。

    python3 scripts/gacha/build_room.py [房間資料夾]      預設 ~/nca-gacha-objects/room

讀 (房間資料夾底下):
  sprites/<視角>/<id>-<方向>{,-shade,-shadow,-wall}.png、<id>.json    每件四個方向的圖、影子遮罩、接地點、能放哪
  batch/plate/<視角>{-lit,-shade,-region,-cells}.png、<視角>.json     空房間、整間都在影子裡的樣子、地板和後牆、長邊櫃八格

只收 objects.json 裡有的小物 (順序照它); 還沒有房間圖的不寫進 room.json, 頁面上留在收納箱裡。

寫 public/gacha/room/:
  <id>-<iso|front>.webp   一件一個視角一張: 四個方向的圖、影子, 掛牆的再加牆上的影子
  room-<視角>{,-dark,-cells}.webp    空房間、影子裡的地板和後牆、影子裡的長邊櫃頂和八格
  room.json               大小、能放哪、每塊圖在哪 (格式見 pack())
"""
import hashlib, json, sys
from multiprocessing import Pool, cpu_count
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.home() / 'nca-gacha-objects/room'
OUT = ROOT / 'public/gacha/room'
VIEWS = {'iso': 'iso2', 'front': 'A2'}
FLOOR, WALL = 1, 2
TABLE, SHELF = 'one-room-03', 'sideboard'
HUNG = ('wall', 'hook', 'hang', 'lean')      # 靠牆的: 只有正面那一個方向


def rgba(path): return np.array(Image.open(path).convert('RGBA'))


def save(name, a):
    """無失真 WebP; 回傳內容的版本 (網址的 ?v=)。"""
    a = a.copy(); a[a[..., 3] == 0] = 0
    Image.fromarray(a).save(OUT / f'{name}.webp', lossless=True, quality=100, method=4)
    return hashlib.sha256((OUT / f'{name}.webp').read_bytes()).hexdigest()[:8]


def top_only(a, anchor, view):
    """桌子: 影子裡的樣子只留桌面那一片 (半徑 40 的圓, 離地 35)。"""
    y, x = np.mgrid[:a.shape[0], :a.shape[1]]
    u, v = (x - anchor[0]) / 2, y - anchor[1]
    X, Y = ((v + 87.5 + u) / 2, (v + 87.5 - u) / 2) if view == 'iso' else (u, (v + 70) / .8)
    a = a.copy(); a[np.hypot(X - 40, Y - 40) > 40.3] = 0
    return a


def pack(oid, view):
    """一張圖和它的數字。每塊四個數字 [寬, 高, 角 x, 角 y], 角 = 佔位的左後角在這一塊裡的位置。
    第一排是四個方向的圖 (靠牆的只有一個), 第二排是它們的影子, 第三排是牆上的影子 (靠牆的) 或桌面在影子裡的樣子 (矮桌, 四個方向); 每一排由左往右緊貼著放。"""
    d = SRC / 'sprites' / VIEWS[view]; j = json.loads((d / f'{oid}.json').read_text()); rows = [[], [], []]
    hung = j['rest'] in HUNG
    for o in j['orientations'][:1 if hung else 4]:
        k = o['k']; a = rgba(d / f'{oid}-{k}.png')
        rows[0].append((a, o['anchor_px']))
        if j.get('casts', True) and (not hung or j['rest'] == 'lean'):
            m = rgba(d / f'{oid}-{k}-shadow.png'); m[m[..., 3] > 0] = (0, 0, 0, 255)
            rows[1].append((m, o.get('shadow_px') or o['anchor_px']))
        if k == 0 and 'wall_px' in o:
            m = rgba(d / f'{oid}-0-wall.png'); m[m[..., 3] > 0] = (0, 0, 0, 255); rows[2].append((m, o['wall_px']))
        if oid == TABLE: rows[2].append((top_only(rgba(d / f'{oid}-{k}-shade.png'), o['anchor_px'], view), o['anchor_px']))
    cut = []
    for row in rows:
        out = []
        for a, (ax, ay) in row:
            ys, xs = np.nonzero(a[..., 3])
            if not len(ys): out.append((np.zeros((1, 1, 4), np.uint8), [1, 1, 0, 0])); continue
            y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
            out.append((a[y0:y1, x0:x1], [int(x1 - x0), int(y1 - y0), int(ax - x0), int(ay - y0)]))
        cut.append(out)
    W = max(sum(n[0] for _, n in r) for r in cut if r); H = sum(max(n[1] for _, n in r) for r in cut if r)
    sheet = np.zeros((H, W, 4), np.uint8); y = 0
    for r in cut:
        x = 0
        for a, n in r: sheet[y:y + n[1], x:x + n[0]] = a; x += n[0]
        if r: y += max(n[1] for _, n in r)
    return j, {'v': save(f'{oid}-{view}', sheet), 'at': [[n for _, n in r] for r in cut]}


def plates(view):
    """空房間。dark: 影子落得到的幾面在影子裡的樣子 (faces: 每一塊的寬、高、左上角在房間圖的哪裡)。cells: 長邊櫃在影子裡的樣子, 由左往右是櫃頂、第 1–8 格 (boxes: 每一格的左上角在櫃子圖的哪裡、寬、高; 等角的格子外框會互相蓋到, 所以各放各的)。"""
    p = SRC / 'batch/plate'; cam = VIEWS[view]; at = json.loads((p / f'{cam}.json').read_text())
    lit, shade = rgba(p / f'{cam}-lit.png'), rgba(p / f'{cam}-shade.png'); reg = np.array(Image.open(p / f'{cam}-region.png'))
    # 房間外圍那圈底色改成透明 (從四個角往裡填, 窗外的夜色不算)
    im = Image.fromarray(lit[..., :3]); W, H = im.size
    for c in ((0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1)): ImageDraw.floodfill(im, c, (255, 0, 255))
    lit[(np.array(im) == (255, 0, 255)).all(2)] = 0
    # 影子落得到的幾面, 各切一塊、由上往下疊: 地板、後牆、押入的左右兩扇拉門 (比牆面凹進去 4 和 2 公分, 影子要多偏一點)
    yy, xx = np.mgrid[:lit.shape[0], :lit.shape[1]]; X = (xx - at['at'][0]) / 2; Z = (at['at'][1] + (X if view == 'iso' else 6) - yy) / (2.5 if view == 'iso' else 2)
    door = (reg == WALL) & (Z > 2) & (Z < 177); left, right = door & (X > 10) & (X <= 94), door & (X > 94) & (X < 178)
    faces, cuts = [], []
    for m in (reg == FLOOR, (reg == WALL) & ~left & ~right, left, right):
        r, c = np.nonzero(m); y0, x0 = r.min(), c.min(); f = np.where(m[..., None], shade, 0)[y0:r.max() + 1, x0:c.max() + 1].astype(np.uint8)
        cuts.append(f); faces.append([f.shape[1], f.shape[0], int(x0), int(y0)])
    dark = np.zeros((sum(f.shape[0] for f in cuts), max(f.shape[1] for f in cuts), 4), np.uint8); n = 0
    for f in cuts: dark[n:n + f.shape[0], :f.shape[1]] = f; n += f.shape[0]
    d = SRC / 'sprites' / cam; o = json.loads((d / f'{SHELF}.json').read_text())['orientations'][0]; ax, ay = o['anchor_px']
    s = rgba(d / f'{SHELF}-0-shade.png'); cells = np.array(Image.open(p / f'{cam}-cells.png'))
    y, x = np.mgrid[:s.shape[0], :s.shape[1]]; u, v = (x - ax) / 2, y - ay
    X, Y = ((v + 170 + u) / 2, (v + 170 - u) / 2) if view == 'iso' else (u, (v + 136) / .8)
    top = (X >= -.3) & (X <= 165.3) & (Y >= -.8) & (Y <= 42.3) & (cells == 0)
    boxes, cuts = [], [np.where(top[..., None], s, 0)]
    for n in range(1, 9):
        ys, xs = np.nonzero(cells == n); y0, y1, x0, x1 = (int(v) for v in (ys.min(), ys.max() + 1, xs.min(), xs.max() + 1))
        boxes.append([x0, y0, x1 - x0, y1 - y0]); cuts.append(np.where((cells == n)[..., None], s, 0)[y0:y1, x0:x1])
    sheet = np.zeros((s.shape[0], sum(c.shape[1] for c in cuts), 4), np.uint8); n = 0
    for c in cuts: sheet[:c.shape[0], n:n + c.shape[1]] = c; n += c.shape[1]
    return {'size': [lit.shape[1], lit.shape[0]], 'at': at['at'], 'v': save(f'room-{view}', lit), 'dark': save(f'room-{view}-dark', dark), 'faces': faces,
            'cells': save(f'room-{view}-cells', sheet), 'shelf': [int(s.shape[1]), int(s.shape[0]), ax, ay], 'boxes': boxes}


def unchecked():
    """還沒檢查過的批次裡的小物 (batch/PROGRESS.md 的狀態欄)。"""
    rows = [[c.strip() for c in l.split('|')] for l in (SRC / 'batch/PROGRESS.md').read_text().splitlines() if l.startswith('| ')]
    return {i['id'] for r in rows if (SRC / f'batch/list/{r[1]}.json').exists() and not r[4].startswith('檢查過')
            for i in json.loads((SRC / f'batch/list/{r[1]}.json').read_text())}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.iterdir(): f.unlink()
    ids = [o['id'] for o in json.loads((ROOT / 'public/gacha/objects.json').read_text())['objects']]
    have = [i for i in ids if i not in unchecked() and all((SRC / 'sprites' / c / f'{i}{t}').exists() for c in VIEWS.values() for t in ('.json', '-3-shade.png'))]
    room = {'views': {v: plates(v) for v in VIEWS}, 'things': {}}
    jobs = [(oid, v) for oid in [SHELF] + have for v in VIEWS]
    with Pool(max(1, cpu_count() - 4)) as pool: packed = dict(zip(jobs, pool.starmap(pack, jobs, chunksize=4)))
    for oid in [SHELF] + have:
        t = {}
        for v in VIEWS: j, t[v] = packed[oid, v]
        t['size'] = j['envelope_cm']; t['rest'] = j['rest']
        if 'hook' in j: t['hook'] = j['hook']['z']
        room['things'][oid] = t
    (OUT / 'room.json').write_text(json.dumps(room, ensure_ascii=False, separators=(',', ':')) + '\n')
    kb = [f.stat().st_size / 1024 for f in OUT.glob('*.webp')]
    print(f'{len(have)} 件 (還沒有房間圖的 {len(ids) - len(have)} 件), {len(kb)} 張圖共 {sum(kb):.0f} KB, 最大一張 {max(kb):.1f} KB, room.json {(OUT / "room.json").stat().st_size / 1024:.1f} KB')


if __name__ == '__main__': main()
