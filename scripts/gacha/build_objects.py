"""扭蛋小物: 把本機做好的小物 (~/nca-gacha-objects) 整理成網站用的資料和圖。

    python3 scripts/gacha/build_objects.py [小物資料夾] [--upto <id>]
    --upto: 只收到這個小物為止 (轉盤做好但還沒驗收的先不放)

讀 (小物資料夾底下):
  turntable/items.json      小物清單 (id、名字、歌)
  turntable/src/<id>.png    96px 原圖
  turntable/out/<id>.png    48 格 360° 轉盤 (每格 128px)
  draw_plan.json            每首歌挑了哪些小物、從歌詞還是 MV 來
  data.json                 每首歌的歌名、歌詞行、MV 資料
  scenes_site.json          MV 那一幕的說明 (網站上顯示的版本; 沒寫的退回 data.json 裡的整理筆記)

另外讀 src/content/translations/<歌>.md: 歌詞句以歌詞頁為準 (字、翻譯、第幾句 = 頁面上的 #L 錨點)。

每個小物都要有出處, 三種擇一:
  ja/zh + l   歌詞裡的那一句 (l = 歌詞頁第幾句, 連結直接跳過去)
  scene       MV 裡的那一幕 (只出現在 MV 畫面、歌詞沒唱到的)
  title       歌名本身 (歌詞裡沒出現)

寫:
  public/gacha/objects.json     給扭蛋頁讀的資料
  public/gacha/obj/<id>.png     轉盤 (原樣複製)
  public/gacha/obj/atlas.png    96px 原圖排成一張 (收藏冊縮圖用, 16 欄)

小物的 id 固定不變 (存檔和引繼碼靠它), 新增的往後加。
"""
import hashlib, html, json, re, shutil, struct, sys, zlib
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ARGS = [a for a in sys.argv[1:]]
UPTO = ARGS[ARGS.index('--upto') + 1] if '--upto' in ARGS else None
if UPTO: del ARGS[ARGS.index('--upto'):ARGS.index('--upto') + 2]
SRC = Path(ARGS[0]).expanduser() if ARGS else Path.home() / 'nca-gacha-objects'
OUT = ROOT / 'public' / 'gacha'
COLS = 16
FRONT_ONLY = set()     # 側面還沒重畫好的小物的 id: 網站上只看正面, 不能轉 (重畫好就從這裡拿掉)


def secs(t):
    m, s = t.split(':'); return int(m) * 60 + int(s)


def text(h):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', h))).strip()


def page_lines(sid):
    """歌詞頁上的每一句 (順序 = #L1、#L2 …)"""
    md = (ROOT / 'src/content/translations' / f'{sid}.md').read_text()
    out = []
    for b in re.findall(r'<div class="lyrics-line">(.*?)\n</div>', md, re.S):
        ja = re.search(r'<div class="ja">(.*?)</div>', b, re.S); zh = re.search(r'<div class="zh">(.*?)</div>', b, re.S)
        out.append({'ja': text(ja.group(1)) if ja else '', 'zh': text(zh.group(1)) if zh else ''})
    return out


def find_line(lines, i, ja):
    """小物資料裡的第 i 句 → 歌詞頁的第幾句。資料裡有幾句把英文、羅馬拼音黏在一起 (Weekly), 取最後一段的日文來比;
    同一句重複出現 (副歌) 取最接近原本位置的那個。"""
    seg = [x for x in ja.split('\n') if x.strip()][-1]
    key = re.sub(r'\s', '', seg)
    hits = [j for j, l in enumerate(lines) if re.sub(r'\s', '', l['ja']) == key]
    return min(hits, key=lambda j: abs(j - i)) if hits else None


def put(src, dst):
    """複製轉盤圖。網站上那張像素完全一樣、只是壓法不同的就不換 (重算過但沒改的小物, 檔案不會跟著變)"""
    if dst.exists() and dst.read_bytes() != src.read_bytes():
        a, b = (Image.open(p).convert('RGBA') for p in (src, dst))
        if a.size == b.size and a.tobytes() == b.tobytes(): return
    shutil.copyfile(src, dst)


def ver(path):
    """圖的版本 = 檔案內容的 sha256 前 8 碼。頁面的圖片網址帶著它 (理由見 index.html 的 objImg)"""
    return hashlib.sha256(path.read_bytes()).hexdigest()[:8]


def save_flat(im, path):
    """存成每一列都不濾波的 PNG。Pillow 會替 RGBA 的每一列挑濾波, 大片平塗的像素圖這樣反而比較大
    (收藏冊那張 255 KB → 171 KB), 像素一個都沒變"""
    w, h = im.size; raw = im.tobytes(); n = w * 4
    z = zlib.compressobj(9, zlib.DEFLATED, 15, 9)
    data = z.compress(b''.join(b'\0' + raw[y * n:(y + 1) * n] for y in range(h))) + z.flush()
    chunk = lambda kind, d: struct.pack('>I', len(d)) + kind + d + struct.pack('>I', zlib.crc32(kind + d))
    head = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)      # 8 bit RGBA
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', head) + chunk(b'IDAT', data) + chunk(b'IEND', b''))


def main():
    items = json.loads((SRC / 'turntable/items.json').read_text())
    plan = json.loads((SRC / 'draw_plan.json').read_text())
    data = {s['id']: s for s in json.loads((SRC / 'data.json').read_text())}
    scene_txt = json.loads((SRC / 'scenes_site.json').read_text()) if (SRC / 'scenes_site.json').exists() else {}
    full = {p.stem for p in (ROOT / 'public/og/live-full').glob('*.jpg')}     # 有完整 Live 頁的歌 (底片條只有完整的歌才畫)

    if UPTO:
        items = items[:[it['id'] for it in items].index(UPTO) + 1]
    # 轉盤還沒做好的小物先不放: 只收前面連續做好的那一段 (後面的就算做好了也先等),
    # 這樣 objects.json 的順序只會往後加, 引繼碼不會亂
    ready = [(SRC / f"turntable/out/{it['id']}.png").exists() for it in items]
    if not all(ready):
        cut = ready.index(False)
        print(f"! 轉盤還沒好: {', '.join(it['id'] for it, r in zip(items, ready) if not r)}; 這次只收前 {cut} 個")
        items = items[:cut]
    (OUT / 'obj').mkdir(parents=True, exist_ok=True)
    songs, objs, pages = {}, [], {}
    for k, it in enumerate(items):
        sid = it['song']; s = data[sid]
        p = next(x for x in plan[sid] if x['name'] == it['name'])
        lines, c, m = [], None, None
        if p['src'] in ('歌詞', '詞'):
            c = next((c for c in s['candidates'] if c['name_zh'] == it['name']), None)
            if c: lines = c.get('lines', [])
        else:
            m = next((m for m in (s.get('mv') or {}).get('items', []) if m['name_zh'] == it['name']), None)
            if m: lines = m.get('lyric_lines') or []
        o = {'id': it['id'], 'song': sid, 'name': it['name'], 'at': k}
        if sid not in pages: pages[sid] = page_lines(sid)
        for i in lines:
            if str(i) not in s['lines']: continue
            j = find_line(pages[sid], i, s['lines'][str(i)]['ja'])
            if j is None: print(f"! {it['id']}: 第 {i} 句在歌詞頁找不到, 跳過"); continue
            o['ja'], o['zh'], o['l'] = pages[sid][j]['ja'], pages[sid][j]['zh'], j + 1
            break
        if 'ja' not in o:
            if m and (it['id'] in scene_txt or m.get('why_zh')):
                if it['id'] not in scene_txt: print(f"! {it['id']}: scenes_site.json 沒寫, 先用整理筆記")
                o['scene'] = scene_txt.get(it['id']) or m['why_zh']
            elif c and not c.get('lines'): o['title'] = True
            else: sys.exit(f"{it['id']} ({it['name']}) 沒有出處: 歌詞句、MV 那一幕、歌名都對不上")
        vid = (s.get('mv') or {}).get('vid')
        if p['src'] == 'MV' and vid and p.get('times'):
            o['mv'] = f"https://www.youtube.com/watch?v={vid}&t={secs(p['times'][0])}s"
        if it['id'] in FRONT_ONLY: o['still'] = True
        img = OUT / f"obj/{it['id']}.png"
        put(SRC / f"turntable/out/{it['id']}.png", img); o['v'] = ver(img)
        objs.append(o)
        if sid not in songs:
            songs[sid] = {'id': sid, 'title': s['title'], 'full': sid in full}

    rows = (len(items) + COLS - 1) // COLS
    atlas = Image.new('RGBA', (COLS * 96, rows * 96))
    for k, it in enumerate(items):
        im = Image.open(SRC / f"turntable/src/{it['id']}.png").convert('RGBA')
        atlas.paste(im, ((k % COLS) * 96, (k // COLS) * 96))
    save_flat(atlas, OUT / 'obj/atlas.png')

    (OUT / 'objects.json').write_text(json.dumps({'cols': COLS, 'atlas': ver(OUT / 'obj/atlas.png'), 'songs': list(songs.values()),
                                                  'objects': objs}, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'{len(objs)} objects, {len(songs)} songs: lyric line {sum("ja" in o for o in objs)}, '
          f'MV scene {sum("scene" in o for o in objs)}, song title {sum("title" in o for o in objs)}')


if __name__ == '__main__':
    main()
