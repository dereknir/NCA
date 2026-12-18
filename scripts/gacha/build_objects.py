"""扭蛋小物: 把本機做好的小物 (~/nca-gacha-objects) 整理成網站用的資料和圖。

    python3 scripts/gacha/build_objects.py [小物資料夾]

讀 (小物資料夾底下):
  turntable/items.json      小物清單 (id、名字、歌)
  turntable/src/<id>.png    96px 原圖
  turntable/out/<id>.png    48 格 360° 轉盤 (每格 128px)
  draw_plan.json            每首歌挑了哪些小物、從歌詞還是 MV 來
  data.json                 每首歌的歌名、歌詞行、MV 資料

寫:
  public/gacha/objects.json     給扭蛋頁讀的資料
  public/gacha/obj/<id>.png     轉盤 (原樣複製)
  public/gacha/obj/atlas.png    96px 原圖排成一張 (收藏冊縮圖用, 16 欄)

小物的 id 固定不變 (存檔和備份碼靠它), 新增的往後加。
"""
import json, shutil, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.home() / 'nca-gacha-objects'
OUT = ROOT / 'public' / 'gacha'
COLS = 16


def secs(t):
    m, s = t.split(':'); return int(m) * 60 + int(s)


def main():
    items = json.loads((SRC / 'turntable/items.json').read_text())
    plan = json.loads((SRC / 'draw_plan.json').read_text())
    data = {s['id']: s for s in json.loads((SRC / 'data.json').read_text())}
    full = {p.stem for p in (ROOT / 'public/og/live-full').glob('*.jpg')}     # 有完整 Live 頁的歌 (底片條只有完整的歌才畫)

    (OUT / 'obj').mkdir(parents=True, exist_ok=True)
    songs, objs = {}, []
    for k, it in enumerate(items):
        sid = it['song']; s = data[sid]
        p = next(x for x in plan[sid] if x['name'] == it['name'])
        lines = []
        if p['src'] in ('歌詞', '詞'):
            c = [c for c in s['candidates'] if c['name_zh'] == it['name']]
            if c: lines = c[0].get('lines', [])
        else:
            m = [m for m in (s.get('mv') or {}).get('items', []) if m['name_zh'] == it['name']]
            if m: lines = m[0].get('lyric_lines') or []
        line = next((s['lines'][str(i)] for i in lines if str(i) in s['lines']), None)
        o = {'id': it['id'], 'song': sid, 'name': it['name'], 'at': k}
        if line: o['ja'], o['zh'] = line['ja'], line['zh']
        vid = (s.get('mv') or {}).get('vid')
        if p['src'] == 'MV' and vid and p.get('times'):
            o['mv'] = f"https://www.youtube.com/watch?v={vid}&t={secs(p['times'][0])}s"
        objs.append(o)
        if sid not in songs:
            songs[sid] = {'id': sid, 'title': s['title'], 'full': sid in full}
        shutil.copyfile(SRC / f"turntable/out/{it['id']}.png", OUT / f"obj/{it['id']}.png")

    rows = (len(items) + COLS - 1) // COLS
    atlas = Image.new('RGBA', (COLS * 96, rows * 96))
    for k, it in enumerate(items):
        im = Image.open(SRC / f"turntable/src/{it['id']}.png").convert('RGBA')
        atlas.paste(im, ((k % COLS) * 96, (k // COLS) * 96))
    atlas.save(OUT / 'obj/atlas.png', optimize=True)

    (OUT / 'objects.json').write_text(json.dumps({'cols': COLS, 'songs': list(songs.values()), 'objects': objs},
                                                 ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'{len(objs)} objects, {len(songs)} songs, {sum(1 for o in objs if "ja" in o)} with a lyric line')


if __name__ == '__main__':
    main()
