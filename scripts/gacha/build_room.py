"""收納房間 (/gacha/room/): 把本機算好的房間和小物整理成網站用的圖和資料。

    python3 scripts/gacha/build_room.py [--town | --tray | --hang | --turn | --spin | --night] [房間資料夾]      預設 ~/nca-gacha-objects/room; --town 只重做情景箱, --tray 只重做收藏盤和裡面的 14 件, --hang 只重做吊的小物 (掛著的、放下來的), --turn 只重做近看轉著看的格子, --spin 只重做單件轉的格子, --night 只重做晚上的

讀 (房間資料夾底下):
  sprites/<視角>/<id>-<方向>{,-shade,-shadow,-wall}.png、<id>.json    每件四個方向的圖、影子遮罩、接地點、能放哪
  sprites/<視角>/<id>--wall、<id>--stand…   吊的小物掛著的 (後牆、左牆)、放下來的 (自己帶小架子); 左牆的影子是 <id>-3-left.png
  out/hang-web/hang.json              吊的小物本人的中心、舊存檔要加多少 (hang/grip.py)
  out/tray-web/                       收藏盤拆開的圖層和 14 件小東西 (tray_web.py)
  out/case-web/                       情景箱: 空的小鎮、13 件模型、罩子的邊 (case_web.py)
  ../turn/out/site/                   近看轉著看的格子 (pack_site.py)
  ../turn/out/items/                  單件轉的格子 (export_item.py)
  ../diorama/web/index.html           情景箱近看的圖和數字 (白天)
  out/night-web/                      吊燈、窗外的大樓、會亮的清單 (night_web.py)
  batch/plate/<視角>{-lit,-shade,-region,-cells}.png、<視角>.json     空房間、整間都在影子裡的樣子、地板和後牆、長邊櫃八格

只收 objects.json 裡有的小物 (順序照它); 還沒有房間圖的不寫進 room.json, 頁面上留在收納箱裡。

寫 public/gacha/room/:
  <id>-<iso|front>.webp   一件一個視角一張: 四個方向的圖、影子, 掛牆的再加牆上的影子
  <id>-stand-<iso|front>.webp   吊的小物放下來的樣子, 格式跟站著的一樣
  room-<視角>{,-dark,-cells}.webp    空房間、影子裡的地板和後牆 (斜角最下面多一塊左牆)、影子裡的長邊櫃頂和八格
  tray-<iso|front>.webp   房間裡的收藏盤 (空的)
  town-<iso|front>.webp   房間裡的情景箱和 13 件模型
  town/                   情景箱近看: back、shade、front (空的小鎮)、scenery (街景)、<id>、town.json
  room.json               大小、能放哪、每塊圖在哪 (格式見 sheet())
  night/                  lamp-<iso|front> (吊燈)、city-<天光> (窗外的大樓)、night.json (會亮的清單)
  tray/                   收藏盤近看: level0–4 (空盤子在五種光裡)、walls (隔板、每一點多高)、<id>、tray.json
"""
import base64, hashlib, io, json, shutil, sys
from multiprocessing import Pool, cpu_count
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
SRC = Path(ARGS[0]).expanduser() if ARGS else Path.home() / 'nca-gacha-objects/room'
OUT = ROOT / 'public/gacha/room'
VIEWS = {'iso': 'iso2', 'front': 'A2'}
FLOOR, WALL = 1, 2
TABLE, SHELF = 'one-room-03', 'sideboard'
HUNG = ('wall', 'hook', 'hang', 'lean')      # 靠牆的: 後牆一個方向, 左牆 (斜角才看得到) 一個方向; lean 只有後牆
LEFT_W = 178                                 # 比這個寬的左牆掛不下 (拉門前面那一段)
LEFT = {(0xd6, 0xcb, 0xab): (0xc0, 0xb4, 0x92), (0x8d, 0x67, 0x40): (0x6f, 0x4f, 0x31), (0xe4, 0xde, 0xcf): (0xcf, 0xc8, 0xb6)}     # 左牆的顏色在影子裡降一階 (砂壁、木頭、白牆)


TRAY_SRC = SRC / 'out/tray-web'
TRAY = {v: json.loads((TRAY_SRC / f'tray-{c}.json').read_text()) for v, c in VIEWS.items()}
NEAR = json.loads((TRAY_SRC / 'tray-iso24.json').read_text())
HANG = json.loads((SRC / 'out/hang-web/hang.json').read_text())
STANDS = [i for i in HANG if i.endswith('-stand')]        # 放下來的 12 件


def drawn(oid):
    """這一件的圖在 sprites 裡叫什麼: 放下來的 <id>--stand, 掛著的 <id>--wall (沒有另外畫就是 <id>)"""
    if oid in STANDS: return oid[:-6] + '--stand'
    return f'{oid}--wall' if (SRC / f'sprites/iso2/{oid}--wall.json').exists() else oid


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


def sheet(name, rows):
    """幾排圖拼成一張, 每一排由左往右緊貼著放。rows: 每排是 (圖, 角在圖上的位置) 的清單。
    回傳每塊四個數字 [寬, 高, 角 x, 角 y], 角 = 佔位的左後角在這一塊裡的位置。"""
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
    im = np.zeros((H, W, 4), np.uint8); y = 0
    for r in cut:
        x = 0
        for a, n in r: im[y:y + n[1], x:x + n[0]] = a; x += n[0]
        if r: y += max(n[1] for _, n in r)
    return {'v': save(name, im), 'at': [[n for _, n in r] for r in cut]}


def mask(a): return np.dstack([np.zeros(a.shape + (3,), np.uint8), np.where(a, 255, 0).astype(np.uint8)])


EMPTY = (np.zeros((1, 1, 4), np.uint8), (0, 0))


def pack(oid, view):
    """第一排是四個方向的圖 (收藏盤上的只有一個; 掛著的是後牆、左牆), 第二排是它們的影子, 第三排是牆上的影子 (後牆、左牆) 或桌面在影子裡的樣子 (矮桌, 四個方向)。"""
    d = SRC / 'sprites' / VIEWS[view]; n = drawn(oid); j = json.loads((d / f'{n}.json').read_text()); rows = [[], [], []]
    hung = j['rest'] in HUNG; left = hung and j['rest'] != 'lean' and view == 'iso' and j['envelope_cm'][0] < LEFT_W; seat = TRAY[view]['things'].get(oid)
    if seat: j['envelope_cm'] = [seat[c] for c in 'wdh']
    if oid in TRAY[view]['sets']:     # 連底座一起 (火柴和瓷碟、戒指和絨布捲、鑽石和寶石盒、彈珠和凹座)
        t = TRAY[view]['sets'][oid]; p = TRAY_SRC / VIEWS[view]
        return j, sheet(f'{oid}-{view}', [[(rgba(p / f'{oid}.png'), t['anchor'])], [(mask(rgba(p / f'{oid}-shadow.png')[..., 3]), t['shadow'])], []])
    for o in [j['orientations'][seat['k']]] if seat else j['orientations'][::3 if left else 1][:(2 if left else 1) if hung else 4]:
        k = o['k']; a = rgba(d / f'{n}-{k}.png')
        rows[0].append((a, o['anchor_px']))
        if j.get('casts', True) and (not hung or j['rest'] == 'lean'):
            rows[1].append((mask(rgba(d / f'{n}-{k}-shadow.png')[..., 3]), o.get('shadow_px') or o['anchor_px']))
        if k == 0 and 'wall_px' in o: rows[2].append((mask(rgba(d / f'{n}-0-wall.png')[..., 3]), o['wall_px']))
        if k == 3 and left: rows[2].append((mask(rgba(d / f'{n}-3-left.png')[..., 3]), o['left_px']) if 'left_px' in o else EMPTY)
        if oid == TABLE: rows[2].append((top_only(rgba(d / f'{oid}-{k}-shade.png'), o['anchor_px'], view), o['anchor_px']))
    return j, sheet(f'{oid}-{view}', rows)


def walls(path):
    """收藏盤的隔板 (tray_web.py 的 walls()): 紅色那一層是號碼, 絨布透明"""
    a = np.array(Image.open(path)); return np.dstack([a, a * 0, a * 0, np.where(a, 255, 0).astype(np.uint8)])


def tray(view):
    """房間裡的收藏盤: 亮的、影子、在影子裡的樣子、隔板"""
    p = TRAY_SRC / VIEWS[view]; t = TRAY[view]['tray']
    return sheet(f'tray-{view}', [[(rgba(p / 'tray.png'), t['anchor'])], [(mask(rgba(p / 'tray-shadow.png')[..., 3]), t['shadow'])], [(rgba(p / 'tray-shade.png'), t['anchor']), (walls(p / 'walls.png'), t['anchor'])]])


def tray_near():
    """收藏盤近看 (24 像素 = 1 公分)。每件一張: 圖 / 影子在三個高度各是幾階 (R、G、B) /
    隔板的影子裡的顏色、每一點要多高的隔板才照不到 (R 左邊、G 前面)、後面要提亮一階和兩階的地方 (透明方塊)"""
    p = TRAY_SRC / 'iso24'; j = NEAR; out = {k: j[k] for k in ('size', 'origin', 'margin', 'lift', 'g', 'vh', 'planes', 'ray', 'slope', 'rim', 'div')}
    (OUT / 'tray').mkdir(exist_ok=True)
    out['levels'] = [save(f'tray/level{n}', rgba(p / f'level{n}.png')) for n in range(5)]; a = rgba(p / 'walls.png'); out['walls'] = save('tray/walls', a); out['things'] = {}
    for oid, t in j['things'].items():
        clear = np.array(Image.open(p / f'{oid}-clear.png')) if 'clear' in t else np.zeros((1, 1), np.uint8); none = np.zeros((1, 1, 4), np.uint8)
        soft = rgba(p / f'{oid}-soft.png'); soft[..., 3] = np.where(soft[..., :3].any(2), 255, 0); dim, gap = (rgba(p / f'{oid}-{n}.png') if 'dim' in t else none for n in ('dim', 'gap'))
        out['things'][oid] = sheet(f'tray/{oid}', [[(rgba(p / f'{oid}.png'), t['body'])], [(soft, t['soft'])],
                                                  [(dim, t.get('dim', [0, 0])), (gap, t.get('dim', [0, 0])), *((mask(clear == n * 85), t.get('clear', [0, 0])) for n in (1, 2))]])
    (OUT / 'tray/tray.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')


GLINT = ([31, 24, 56], [43, 34, 73])   # 情景箱罩子上的反光


def diorama():
    """diorama/web/index.html 裡的那一大塊資料"""
    s = (SRC.parent / 'diorama/web/index.html').read_text(); return json.JSONDecoder().raw_decode(s[s.index('const D = ') + 10:])[0]


def runs(a):
    """[值, 長度, 值, 長度, …]"""
    a = np.asarray(a).ravel(); e = [0, *(np.flatnonzero(np.diff(a)) + 1), len(a)]; return [int(v) for i, j in zip(e, e[1:]) for v in (a[i], j - i)]


def town(view):
    """房間裡的情景箱。第一排整個箱子的輪廓, 第二排底座的影子, 第三排: 小鎮亮的、影子裡的、罩子的邊、每件街景看得到的部分、13 件模型 (照 home 的順序) 各四張圖四張影子"""
    c = VIEWS[view]; p = SRC / 'out/case-web' / c; j = json.loads((p.parent / f'case-{c}.json').read_text()); lit = rgba(p / 'town.png'); n = np.array(Image.open(p / 'scene.png')); a = j['anchor']
    row = [(lit, a), (rgba(p / 'town-shade.png'), a), (rgba(p / 'glass.png'), j['glass'])] + [(np.where((n == i + 1)[..., None], lit, 0), a) for i in range(len(j['scenery']))]
    for oid in HOME: row += [(rgba(p / f'{oid}-{k}.png'), t['anchor']) for k, t in enumerate(j['things'][oid])] + [(mask(rgba(p / f'{oid}-{k}-shadow.png')[..., 3]), t['shadow']) for k, t in enumerate(j['things'][oid])]
    hull = mask(np.array(Image.open(p / 'hull.png')))
    return sheet(f'town-{view}', [[(hull, j['glass'])], [(mask(rgba(p / 'town-shadow.png')[..., 3]), j['shadow'])], row]), {'road': j['road'], 'ground': j['ground']}


def town_near(D):
    """情景箱近看 (12 像素 = 1 公分)。模型和街景一件一排: 四個方向的圖、四個方向的影子。回傳擺放規則要用的數字 (寫進 room.json)"""
    im = lambda uri: np.array(Image.open(io.BytesIO(base64.b64decode(uri.split(',')[1]))).convert('RGBA'))
    (OUT / 'town').mkdir(exist_ok=True); S = D['sprites']
    back, shade, front = (im(D[k]) for k in ('back', 'shade', 'front')); bg = [int(D['dayBg'][i:i + 2], 16) for i in (1, 3, 5)]
    # 背景挖空, 底座裡同色的留著; 罩子上的反光原本是畫死在背景上的顏色, 換成半透明的白
    at = lambda x, y, z: (12 + x * 12 - 12 - y * 12 + D['ax'], (24 + x * 12 + y * 12) / 2 - z * D['VH'] + D['ay'])
    base = Image.new('L', back.shape[1::-1]); ImageDraw.Draw(base).polygon([at(-1, -1, 0), at(81, -1, 0), at(81, -1, -1.8), at(81, 41, -1.8), at(-1, 41, -1.8), at(-1, 41, 0)], fill=1)
    for c in (bg, *GLINT): back[(back[..., :3] == c).all(2) & (np.array(base) == 0)] = (255, 255, 255, round(255 * (c[0] - bg[0]) / (255 - bg[0]))) if c != bg else 0
    ys, xs = np.nonzero(back[..., 3] | front[..., 3]); x0, y0, x1, y1 = (int(v) for v in (xs.min() - 6, ys.min() - 6, xs.max() + 7, ys.max() + 7)); x0 = max(0, x0); y0 = max(0, y0)
    out = {'at': [D['ax'] - x0, D['ay'] - y0], 'vh': D['VH'], 'angles': D['gateAngles']}
    for k, a in (('back', back), ('shade', shade), ('front', front)): a = a[y0:y1, x0:x1]; out['size'] = [a.shape[1], a.shape[0]]; out[k] = save(f'town/{k}', a)
    row = lambda oid, tag: [(im(t[tag]) if tag == 'img' else mask(im(t[tag])[..., 3]), t['an']) if t else EMPTY for t in (S[oid]['t'] + [None] * 4)[:4]]
    fixed = [i for i in D['items'] if i['kind'] != 'star']; ids = [k for k, v in S.items() if not v.get('variant') and k not in HOME]
    out['scenery'] = dict(sheet('town/scenery', [row(k, 'img') + row(k, 'sh') for k in ids]), ids=ids)
    out['things'] = {k: sheet(f'town/{k}', [row(k, 'img'), row(k, 'sh')]) for k in HOME}
    m = im(D['hmap']).astype(int); out['ground'] = runs(m[3::6, 3::6, 0] - 64); bed = (m[..., 1] > 0).reshape(84, 6, 164, 6).any((1, 3)).ravel(); assert not bed[0]
    (OUT / 'town/town.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')
    used = HOME + sorted({i['id'] for i in fixed}); spot = lambda i: [i['id'], i['x'], i['y'], i['k']]
    return {'turns': {k: [t and {n: t[n] for n in ('fp', 'bo', 'rail')} for t in S[k]['t']] for k in used},
            'home': [spot(i) for i in D['items'] if i['kind'] == 'star'], 'fixed': [spot(i) for i in fixed], 'tracks': D['tracks'], 'bed': runs(bed)[1::2]}


def add_town(room):
    global HOME
    D = diorama(); HOME = [i['id'] for i in D['items'] if i['kind'] == 'star']; room['town'] = dict(town_near(D), views={}); pics = {}
    for v in VIEWS: pics[v], room['town']['views'][v] = town(v)
    room['things']['town'] = dict(size=[82, 42, 29.5], rest='tabletop', **pics)


def plates(view):
    """空房間。dark: 影子落得到的幾面在影子裡的樣子 (faces: 每一塊的寬、高、左上角在房間圖的哪裡; left: 左牆, 只有斜角有, 接在最下面)。cells: 長邊櫃在影子裡的樣子, 由左往右是櫃頂、第 1–8 格 (boxes: 每一格的左上角在櫃子圖的哪裡、寬、高; 等角的格子外框會互相蓋到, 所以各放各的)。"""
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
    left = None
    if view == 'iso':
        m = (xx < at['at'][0]) & (yy < at['at'][1] + (at['at'][0] - xx) / 2 - 1); f = np.zeros_like(lit)
        for c, to in LEFT.items(): f[m & (lit[..., :3] == c).all(2)] = (*to, 255)
        r, c = np.nonzero(f[..., 3]); y0, x0 = int(r.min()), int(c.min()); cuts.append(f[y0:r.max() + 1, x0:c.max() + 1]); left = [cuts[-1].shape[1], cuts[-1].shape[0], x0, y0]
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
            'cells': save(f'room-{view}-cells', sheet), 'shelf': [int(s.shape[1]), int(s.shape[0]), ax, ay], 'boxes': boxes, **({'left': left} if left else {})}


def unchecked():
    """還沒檢查過的批次裡的小物 (batch/PROGRESS.md 的狀態欄)。"""
    rows = [[c.strip() for c in l.split('|')] for l in (SRC / 'batch/PROGRESS.md').read_text().splitlines() if l.startswith('| ')]
    return {i['id'] for r in rows if (SRC / f'batch/list/{r[1]}.json').exists() and not r[4].startswith('檢查過')
            for i in json.loads((SRC / f'batch/list/{r[1]}.json').read_text())}


def thing(oid, packed):
    """room.json 裡的一件"""
    t = {}
    for v in VIEWS: j, t[v] = packed[v]
    t['size'] = j['envelope_cm']; t['rest'] = j['rest']
    if 'hook' in j: t['hook'] = j['hook']['z']
    for k in ('grip', 'was'):
        if k in HANG.get(oid, {}): t[k] = HANG[oid][k]
    if oid in TRAY['iso']['things']: t['tray'] = {k: TRAY['iso']['things'][oid][k] for k in ('cell', 'dx', 'dy')}
    return t


def add_tray(room):
    room['things']['tray'] = dict(size=TRAY['iso']['size_cm'], rest='tabletop', **{v: tray(v) for v in VIEWS}); tray_near()


def add_hang(room):
    for v in VIEWS: room['views'][v] = plates(v)
    for oid in [i for i, t in room['things'].items() if t['rest'] in HUNG[:3]] + STANDS: room['things'][oid] = thing(oid, {v: pack(oid, v) for v in VIEWS})


def add_spin():
    """單件轉 90 度的格子 (src/lib/itemTurn.ts): 一件一個視角一份, 有那一件才載。掛著的、靠牆的不會轉, 不包。turn.json 是每一份的版本。包在 json 裡的理由跟 add_turn 一樣"""
    src, out = SRC.parent / 'turn/out/items', OUT / 'turn'; shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True); files = {}; things = json.loads((OUT / 'room.json').read_text())['things']
    for f in sorted(src.glob('*.bin')):
        n = f.stem.replace('--stand', '-stand'); t = things.get(n.rsplit('-', 1)[0])
        if t and t['rest'] not in HUNG: (out / f'{n}.json').write_text(json.dumps({'gz': base64.b64encode(f.read_bytes()).decode()}, separators=(',', ':')) + '\n'); files[n] = hashlib.sha256(f.read_bytes()).hexdigest()[:8]
    (out / 'turn.json').write_text(json.dumps(files, separators=(',', ':')) + '\n')


def add_turn():
    """近看轉著看的格子 (src/lib/turner.ts): _base 是底座和街景、空盤子, 其他一件一份。turn.json 的 files 是每一份的版本。格子包在 json 裡: 不明的檔案有的下載工具會攔走, 網頁拿到空的"""
    for kind in ('town', 'tray'):
        src, out = SRC.parent / 'turn/out/site' / kind, OUT / kind / 'turn'; shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True); plan = json.loads((src / 'turn.json').read_text()); plan['files'] = {}
        for f in sorted(src.glob('*.*')):
            if f.name != 'turn.json': shutil.copyfile(f, out / f.name); plan['files'][f.stem] = hashlib.sha256(f.read_bytes()).hexdigest()[:8]
        (out / 'turn.json').write_text(json.dumps(plan, separators=(',', ':')) + '\n')


def add_night():
    src, d = SRC / 'out/night-web', OUT / 'night'; d.mkdir(parents=True, exist_ok=True); n = json.loads((src / 'night.json').read_text())
    for v in VIEWS: n['lamp'][v]['v'] = save(f'night/lamp-{v}', rgba(src / f'lamp-{v}.png'))
    n['city'] = {t: save(f'night/city-{t}', rgba(src / f'city-{t}.png')) for t in 'dhkn'}
    (d / 'night.json').write_text(json.dumps(n, separators=(',', ':')) + '\n')


def main():
    if '--turn' in sys.argv: add_turn(); return
    if '--spin' in sys.argv: add_spin(); return
    if '--night' in sys.argv: add_night(); return
    if '--town' in sys.argv:
        room = json.loads((OUT / 'room.json').read_text()); add_town(room); (OUT / 'room.json').write_text(json.dumps(room, ensure_ascii=False, separators=(',', ':')) + '\n'); return
    if '--hang' in sys.argv:
        room = json.loads((OUT / 'room.json').read_text()); add_hang(room); (OUT / 'room.json').write_text(json.dumps(room, ensure_ascii=False, separators=(',', ':')) + '\n'); return
    if '--tray' in sys.argv:
        room = json.loads((OUT / 'room.json').read_text()); add_tray(room)
        for oid in TRAY['iso']['things']: room['things'][oid] = thing(oid, {v: pack(oid, v) for v in VIEWS})
        (OUT / 'room.json').write_text(json.dumps(room, ensure_ascii=False, separators=(',', ':')) + '\n'); return
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.rglob('*.*'): f.unlink()
    ids = [o['id'] for o in json.loads((ROOT / 'public/gacha/objects.json').read_text())['objects']]
    HOME_IDS = {i['id'] for i in diorama()['items']}
    have = [i for i in ids if i not in HOME_IDS and i not in unchecked() and all((SRC / 'sprites' / c / f'{i}{t}').exists() for c in VIEWS.values() for t in ('.json', '-3-shade.png'))]
    room = {'views': {v: plates(v) for v in VIEWS}, 'things': {}}; add_tray(room); add_town(room); add_turn(); add_night()
    have += [i for i in STANDS if i[:-6] in have]; jobs = [(oid, v) for oid in [SHELF] + have for v in VIEWS]
    with Pool(max(1, cpu_count() - 4)) as pool: packed = dict(zip(jobs, pool.starmap(pack, jobs, chunksize=4)))
    for oid in [SHELF] + have: room['things'][oid] = thing(oid, {v: packed[oid, v] for v in VIEWS})
    (OUT / 'room.json').write_text(json.dumps(room, ensure_ascii=False, separators=(',', ':')) + '\n'); add_spin()
    kb = [f.stat().st_size / 1024 for f in OUT.rglob('*.webp')]
    print(f'{len(have) - len(STANDS)} 件 (還沒有房間圖的 {len(ids) - len(have)} 件), {len(kb)} 張圖共 {sum(kb):.0f} KB, 最大一張 {max(kb):.1f} KB, room.json {(OUT / "room.json").stat().st_size / 1024:.1f} KB')


if __name__ == '__main__': main()
