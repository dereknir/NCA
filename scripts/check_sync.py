#!/usr/bin/env python3
"""
check_sync.py — 驗證「有鏡像副本」的衍生資料檔兩邊一致 (CI 跑, 本地也能跑)

站上 /annotate/ 的標注工具只能讀 public/ 下的檔案, 所以幾份資料在 repo 裡有兩份:
來源由各腳本產出, 並由同一支腳本直接鏡像到 public/annotate/。這支腳本不產生任何東西,
只檢查每一對是否 byte-for-byte 相同 — 有人手動只改了一邊、或新增了鏡像卻忘了接
腳本, 在這裡會立刻炸, 而不是等標注工具安靜地讀到舊資料。

也檢查 kwic / 歌詞宇宙 / 星圖這三個「範本 + 注入資料」的產出頁: 範本那部分要逐字一樣
(只改資料照舊不會紅)。星圖的每一句歌詞和翻譯還要跟 data/lyrics.json 一樣。最後順便跑 check_data.py (主要資料檔的結構檢查), 以及 live/inject.py --check
(live 三頁是範本 + 資料產生的, 手改產出檔的修正會被排程重產蓋掉), CI 只要跑這一支就都檢查到。
另外 data/site_charset.txt 要跟頁面重掃出來的一樣 (有裝 fonttools 的話連像素字型子集收齊沒也一起看),
以及 check_wording.py (公開 repo 不寫站長的工作和私人環境)。
年度回顧分享圖上印的數字跟現在的資料不同、輪得到今日の一曲的歌還沒有首頁牆上的畫, 也會提醒 (只提醒, 不算錯)。

用法: python scripts/check_sync.py      (exit 0 = 全部一致且資料結構正確)
"""
import filecmp
import json
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# (來源, 鏡像, 負責鏡像的腳本)
PAIRS = [
    ('data/lyrics.json',                 'public/annotate/lyrics.json',           'scripts/export_lyrics_json.py'),
    ('src/data/setlists.json',           'public/annotate/setlists.json',         'scripts/scrape_setlists.py'),
    ('annotation/annotation_queue.json', 'public/annotate/annotation_queue.json', 'annotation/build_annotation_queue.py'),
    ('annotation/auto_anchors.json',     'public/annotate/auto_anchors.json',     'scripts/auto_annotate.py'),
]

# 範本 + 資料注入產生的靜態頁 (資料的 json 換掉 /*__DATA__*/null)。排程重產時會整頁用範本蓋掉,
# 所以修正一定要改在範本; 這裡檢查產出檔「範本那部分」逐字一樣, 注入的資料不比 (只要是合法 JSON)。
# (產出檔, 範本, 負責產生的腳本)
TEMPLATED = [
    ('public/kwic/index.html',           'scripts/kwic.template.html',           'scripts/build_kwic.py'),
    ('public/lyric-universe/index.html', 'scripts/lyric-universe.template.html', 'scripts/analyze_lyrics.py'),
    ('public/star-map/index.html',       'scripts/star-map.template.html',       'scripts/build_star_map.py'),
]
PLACEHOLDER = '/*__DATA__*/null'


def check_templated(out, tpl):
    """產出檔去掉注入的資料後要跟範本逐字一樣; 有問題回傳原因, 沒問題回傳 None"""
    o, t = ROOT / out, ROOT / tpl
    if not o.exists() or not t.exists():
        return f'缺檔: {out if not o.exists() else tpl}'
    tpl_html = t.read_text(encoding='utf-8')
    if tpl_html.count(PLACEHOLDER) != 1:
        return f'{tpl} 的 {PLACEHOLDER} 不是剛好一個'
    head, tail = tpl_html.split(PLACEHOLDER)
    got = o.read_text(encoding='utf-8')
    if not (got.startswith(head) and got.endswith(tail) and len(got) >= len(head) + len(tail)):
        return '範本以外的部分跟範本不一樣 (手改了產出檔? 或改了範本沒重產)'
    data = got[len(head):len(got) - len(tail)]
    if '</' in data:   # 產生腳本會把 </ 寫成 <\/; 出現沒跳脫的 </script> 頁面會提早斷掉
        return '注入的資料裡有沒跳脫的 </ (會把 script 提早關掉)'
    try:
        json.loads(data)
    except ValueError:
        return '注入的資料不是合法 JSON'
    return None


def check_star_map() -> int:
    """星圖的位置只在本機重排, 歌詞和翻譯卻隨時會改, 所以逐句比: 歌一首不少, 每一句剛好一次, 文字跟 lyrics.json 一樣。"""
    sys.path.insert(0, str(ROOT / 'scripts'))
    import build_star_map as bsm
    have = {s['id']: s for s in json.loads(bsm.OUT_JSON.read_text(encoding='utf-8'))['songs']}
    want = {s['id']: s for s in bsm.read_lyrics()}
    text, layout = [], []       # 文字不一樣 / 歌或句子有增減
    for sid in list(want) + [x for x in have if x not in want]:
        if sid not in have or sid not in want:
            layout.append(f"{(want.get(sid) or have[sid])['title']} ({'星圖沒有' if sid in want else '歌詞裡沒有'}這一首)")
            continue
        new, old = want[sid], have[sid]
        if len(new['lines']) != len(old['lines']):
            layout.append(f"{new['title']} ({len(old['lines'])} 句, 歌詞是 {len(new['lines'])} 句)")
            continue
        rows = [[ln['idx'], ln['ja'], ln['zh'], ln['n']] for ln in new['lines']]
        diff = [a[1] for a, b in zip(rows, old['lines']) if a != b[:4]]
        if diff or (new['title'], new['album']) != (old['title'], old['album']):
            text.append(f"{new['title']}「{diff[0]}」等 {len(diff)} 句" if diff else f"{new['title']} 的歌名或專輯")
    if text:
        print(f"✗ 星圖的文字過期: {'、'.join(text[:5])}  → 跑 scripts/build_star_map.py --text")
    if layout:
        print(f"✗ 星圖的句子跟歌詞對不起來: {'、'.join(layout[:5])}"
              '  → 在本機補 data/star_figures.json, 再跑 scripts/embed_star_map.py 和 scripts/build_star_map.py')
    if not text and not layout:
        print(f"✓ 星圖的 {len(want)} 首、{sum(len(s['lines']) for s in want.values())} 句跟 data/lyrics.json 一致")
    return bool(text) + bool(layout)


def check_charset() -> int:
    """data/site_charset.txt 要跟現在的頁面/資料重掃出來的一樣。
    以前只有 refresh-lyric-data 排程 (歌詞資料有變) 才會重產, 改 UI 文案加了新字沒人重跑 →
    像素字型子集少那幾個字, 頁面上那幾格掉回系統字型。這裡只比字集, 字型檔要不要重切看下面。"""
    import build_site_charset
    want = build_site_charset.collect()
    strict = set(build_site_charset.collect(scheduled=False))
    have = set(build_site_charset.OUT.read_text(encoding='utf-8')) if build_site_charset.OUT.exists() else set()
    bad = 0
    # 少字才算錯 (像素字型會缺字); 多收的字不會壞任何東西, 只提醒
    # 只出現在排程資料 (e+ 場次、live/data) 的新字也只提醒: 排程推上來時不重產字集, 擋 PR 沒意義
    miss = ''.join(sorted(strict - have))
    miss_sched = ''.join(sorted(set(want) - have - strict))
    extra = ''.join(sorted(have - set(want)))
    if miss:
        print(f'✗ data/site_charset.txt 過期 (少了 {miss[:40]!r})'
              '  → 跑 scripts/build_site_charset.py && scripts/build_pixel_fonts.py && scripts/build_font_fallbacks.py')
        bad += 1
    else:
        print('✓ data/site_charset.txt 收齊頁面用到的字')
    if miss_sched:
        print(f'· 排程資料 (live/upcoming.json、live/data) 有字集沒收的字 {miss_sched[:40]!r} (只提醒, 下次重產字集時會收)')
    if extra:
        print(f'· 字集多收了 {extra[:40]!r} (只提醒, 不影響)')
    # 字型子集有沒有收齊字集: 要 fontTools + brotli 才讀得了 woff2, 沒裝 (CI 的這一步) 就跳過
    try:
        from fontTools.ttLib import TTFont
        import brotli  # noqa: F401
    except ImportError:
        print('· 沒裝 fonttools/brotli, 略過像素字型覆蓋檢查')
        return bad
    sys.path.insert(0, str(ROOT / 'scripts'))
    import build_pixel_fonts as bpf
    for size in bpf.SIZES:
        cov = set()
        for lang in bpf.LANGS:
            f = bpf.OUT_DIR / f'fp{size}-site-{lang}.woff2'
            if f.exists():
                cov |= set(TTFont(f).getBestCmap())
        # 來源字型本身沒有的 (emoji、少數符號) 本來就收不到, 只抓「來源有、子集沒有」= 忘了重切
        src = [bpf.SRC_DIR / f'fusion-pixel-{size}px-proportional-{l}.ttf' for l in bpf.LANGS]
        if all(p.exists() for p in src):
            avail = set()
            for p in src:
                avail |= set(TTFont(p).getBestCmap())
            miss = [c for c in sorted(strict) if ord(c) in avail and ord(c) not in cov]
        else:   # 沒有來源字型快取: 只看 CJK 漢字 (fusion-pixel 都有), 誤報少
            miss = [c for c in sorted(strict) if 0x4E00 <= ord(c) <= 0x9FFF and ord(c) not in cov]
        if miss:
            print(f'✗ fp{size} 子集缺 {len(miss)} 字: {"".join(miss[:40])}  → 跑 scripts/build_pixel_fonts.py')
            bad += 1
        else:
            print(f'✓ fp{size} 子集收齊字集')
    return bad


def remind_year_cards() -> None:
    """年度回顧分享圖上印的數字 (og-pages.mjs 畫圖時存下來的) 跟現在的資料算出來的比。
    只提醒, 不算錯: 演出資料由排程更新、翻譯也會陸續新增, 圖晚一點重畫就好, 不擋其他改動。
    算法跟 og-pages.mjs 的 year() 一樣。"""
    printed = ROOT / 'scripts' / 'og-assets' / 'year-numbers.json'
    if not printed.exists():
        return
    load = lambda rel: json.loads((ROOT / rel).read_text(encoding='utf-8'))
    stops = [s['date'] for t in load('live/data/tour_stops.json')['tours'] for s in t['stops']]
    fests = [a.get('event_date') or '' for a in load('live/data/nishina_live_events.json')['appearance']]
    tours = load('src/data/setlists.json')['tours']
    done = [d.get('translated') or '' for d in load('src/data/translation_dates.json').values()]
    label = {'stops': '巡演', 'fests': '音樂祭與活動', 'songs': '巡演曲目', 'translated': '翻譯'}
    for year, card in json.loads(printed.read_text(encoding='utf-8')).items():
        now = {
            'stops': sum(d.startswith(year) for d in stops),
            'fests': sum(d.startswith(year) for d in fests),
            'songs': len({tr.get('matched_song_id') or f"title:{tr['title']}"
                          for t in tours if t['date'].startswith(year) for tr in t['tracks']}),
            'translated': sum(d.startswith(year) for d in done),
        }
        diff = '、'.join(f'{label[k]} {card.get(k)} → {v}' for k, v in now.items() if card.get(k) != v)
        if diff:
            print(f'· {year} 年度回顧的分享圖數字過期 ({diff}) (只提醒, 不影響)'
                  f'  → 重畫: node scripts/og-pages.mjs year-{year}')
        else:
            print(f'✓ {year} 年度回顧的分享圖數字跟資料一致')


def remind_planned_tours() -> None:
    """tour_stops.json 的 planned 是還沒開始的巡演, 不算進巡演次數與站數。第一站演完要搬進 tours, 忘了搬就提醒。"""
    today = datetime.now(timezone(timedelta(hours=9))).strftime('%Y-%m-%d')
    planned = json.loads((ROOT / 'live/data/tour_stops.json').read_text(encoding='utf-8')).get('planned', [])
    for t in planned:
        if min(s['date'] for s in t['stops']) < today:
            print(f"· {t['name']} 已經開始, 還登記在 tour_stops.json 的 planned (只提醒, 不影響)  → 整筆搬進 tours, 更新 total_stops")


def remind_posters() -> None:
    """完整 Live 的歌和留席裡可以播的歌輪流掛在首頁房間的牆上, 每張封面白天、夜裡各一張像素畫。
    還沒畫的, 建站時會自動打底 (src/lib/roomPoster.ts), 牆上不會空著, 所以只提醒。"""
    full = json.loads((ROOT / 'src/data/full_live.json').read_text(encoding='utf-8'))['songs']
    # 每一句都有影片唱到的歌 (比 src/lib/fullLive.ts 的 summary() 寬一點, 快要湊齊的也先列)
    done = [s['id'] for s in full if len({a[0] for h in s['shorts'] for a in h['am']} | set(s.get('skip') or [])) >= len(s['lines'])]
    part = json.loads((ROOT / 'src/data/partial_live.json').read_text(encoding='utf-8'))['songs']
    done += [sid for sid, x in part.items() if x.get('tl') and sid not in done]
    missing = set()
    for sid in done:
        page = ROOT / 'src/content/translations' / f'{sid}.md'
        cover = re.search(r'^coverImage:\s*["\']?([^"\'\n]+)', page.read_text(encoding='utf-8'), re.M) if page.exists() else None
        if cover:
            name = Path(cover[1].strip()).stem
            missing |= {name for t in 'dn' if not (ROOT / 'public/img/room/posters' / f'{name}-{t}.webp').exists()}
    if missing:
        print(f"· 首頁牆上的畫還沒畫: {'、'.join(sorted(missing))} (只提醒, 建站時先自動打底)  → 畫好放進 public/img/room/posters/")
    else:
        print(f'✓ 輪得到今日の一曲的 {len(done)} 首都有首頁牆上的畫')


def main() -> int:
    bad = 0
    for src, mirror, owner in PAIRS:
        a, b = ROOT / src, ROOT / mirror
        if not a.exists() or not b.exists():
            missing = src if not a.exists() else mirror
            print(f'✗ 缺檔: {missing}  (由 {owner} 產生)')
            bad += 1
            continue
        if filecmp.cmp(a, b, shallow=False):
            print(f'✓ {src} == {mirror}')
        else:
            print(f'✗ 不一致: {src} ≠ {mirror}  → 重跑 {owner} (它會同時寫兩份)')
            bad += 1
    for out, tpl, owner in TEMPLATED:
        why = check_templated(out, tpl)
        if why:
            print(f'✗ {out}: {why}  → 修正改在 {tpl}, 再跑 {owner} 重產')
            bad += 1
        else:
            print(f'✓ {out} 跟範本一致')
    # live 三頁: 範本 + 資料重產要跟 repo 裡的產出一模一樣
    live = subprocess.run([sys.executable, str(ROOT / 'live' / 'inject.py'), '--check'],
                          capture_output=True, text=True, encoding='utf-8', errors='replace')
    if live.returncode:
        print(live.stdout + live.stderr)
        bad += 1
    else:
        print('✓ live 產出檔都跟範本一致')

    bad += check_star_map()
    bad += check_charset()
    remind_year_cards()
    remind_planned_tours()
    remind_posters()

    import check_wording   # 公開 repo: 不寫站長的工作和私人環境
    bad += check_wording.main()

    if bad:
        print(f'\n{bad} 項有問題', file=sys.stderr)
    else:
        print('\n全部一致')

    import check_data
    data_rc = check_data.main()
    return 1 if bad or data_rc else 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
