#!/usr/bin/env python3
"""
inject.py — live 三頁重建腳本(資料更新後跑這支)
用法: python3 inject.py   (data/ 內五份 JSON + upcoming.json → ../public/live/{timeline,concerts,footprint}/index.html)
      python3 inject.py --check   不寫檔, 只檢查三頁「範本那部分」跟 repo 裡的產出一樣 (check_sync.py 會跑)
      → 手改 public/live/ 產出檔、沒改範本的修正, 下次排程重產就會被蓋掉, 這裡先擋。
        注入的資料不比: 照 DATA-REFRESH-POLICY 只改 data/*.json 就 push、讓排程重產是正常流程, 不能因此紅。
        改了範本就要自己跑一次 inject.py 一起 commit。
"""
import json, re, sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
HERE = Path(__file__).parent
PUB = HERE.parent / 'public' / 'live'
D = HERE / 'data'
CHECK = '--check' in sys.argv
_stale = []


def emit(out, text):
    """寫一個產出檔 (--check 時不寫)"""
    if CHECK:
        return
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding='utf-8')


def check_shell(tpl_html, phs, out):
    """--check: 產出檔去掉注入的資料後, 剩下的要跟範本逐字一樣 (資料部分隨便)"""
    pat = '|'.join(re.escape(ph) for ph in phs)
    parts = re.split(pat, tpl_html)
    rx = re.compile('(.*?)'.join(re.escape(x) for x in parts), re.S)
    # Windows 的工作目錄常是 CRLF (git autocrlf), 範本用文字模式讀進來是 LF: 換行先對齊再比, 不然每頁都報對不上
    got = out.read_bytes().decode('utf-8').replace('\r\n', '\n') if out.exists() else None
    if got is None or not rx.fullmatch(got):
        _stale.append(out.relative_to(HERE.parent))


def load(n): return json.dumps(json.load(open(D / n, encoding='utf-8')), ensure_ascii=False)

news = load('nishina_news_classified.json')
events = load('nishina_live_events.json')
series = load('nishina_appearance_series.json')
tours = load('tour_stops.json')
japan = open(D / 'japan_paths.json', encoding='utf-8').read()
sl = json.load(open(D / 'setlists.json', encoding='utf-8'))
ORDER = ['hatsu', '虎虎', '1999ツアー', '1999限定弾き語りツアー', 'クランベリージャムをかけて',
         'Feeling', 'SUPER COMPLEX', 'MUSICK', 'MUSICK 2', '日々散漫']
setlists = json.dumps([sl.get(k) for k in ORDER], ensure_ascii=False)

# 出演資料的基本檢查。官方標題寫成「活動名 @ 12.28」時, 演出日曾經被當成場地、消息發佈日被當成演出日
# (年表的「N 年前的今天」就錯一天到幾個月)。場地欄只有數字和日期符號的一律擋下來, 先把資料改對再產。
_ev = json.loads(events)
_date_venue = [a['name'] for a in _ev['appearance'] if re.fullmatch(r'[\d.\s\-–—~〜&/]+', a.get('venue') or '')]
assert not _date_venue, f'appearance 的 venue 是日期 (演出日填到場地欄): {_date_venue}'
_html_ent = [a['name'] for a in _ev['appearance'] if re.search(r'&[a-z]+;', (a.get('venue') or '') + a['name'])]
assert not _html_ent, f'appearance 的名稱 / 場地裡有沒解開的 HTML 實體: {_html_ent}'
# 系列檔 (回訪第幾回) 是另外整理的: 出演新增之後忘了補, 年表的回訪標籤和足跡頁的統計就會少算。只提醒, 不擋。
_in_series = {e['news_url'] for s in json.loads(series)['series'] for e in s['editions']}
_no_series = [a['name'] for a in _ev['appearance'] if a.get('news_url') not in _in_series]
if _no_series:
    print(f'· nishina_appearance_series.json 少了 {len(_no_series)} 場出演: ' + '、'.join(_no_series))

# 還沒開始的公演, 兩個來源:
#   1. tour_stops.json 的 planned: 照官方公告登記的站點, 售票頁撤下場次也還在; 同一天有售票資料的補上售票頁。
#   2. 公告先只有標題、站點還沒登記的: 演出日看售票資料 (upcoming.json, 每日抓)。規則跟 src/lib/nextShow.ts 一樣:
#      已經登記的日子不重複列; 售票名稱是售票階段 (「◆オフィシャル2次先行」) 的, 算同一年、演出日之前最近一則
#      個人公演公告的場次; 其他的照售票名稱。
# 結果 [{name, news_url, stops: [{date, pref, venue, url}]}]
ISO = re.compile(r'\d{4}-\d{2}-\d{2}')


def first_day(text):
    """公告的日期寫法 (「2027.2.20–21（擇一）」) → 第一天的 YYYY-MM-DD; 沒寫到哪一天的 → None"""
    m = re.match(r'(\d{4})\.(\d{1,2})\.(\d{1,2})(?!\d)', text or '')
    return m and f'{m[1]}-{int(m[2]):02d}-{int(m[3]):02d}'


def is_sale_stage(name):
    return re.match('[◆◇■□●○★☆▼▽]', name) or re.search('(先行|一般発売|一般販売|抽選|受付)$', name.strip())


def clean_title(title):
    s = re.sub(r'\s*※.*$', '', re.sub(r'^(【[^】]*】\s*)+', '', title))
    return re.sub(r'\s*[-–—]\s*\d{4}[.\d\s\-–—()A-Za-z]*$', '', s).strip()


def planned_shows():
    known = {st['date'] for t in json.loads(tours)['tours'] for st in t['stops']}
    known |= {a.get('event_date') or first_day(a.get('date_text')) for a in _ev['appearance']}
    oneman = sorted(((first_day(n['date']) or '', n) for n in json.loads(news) if n.get('live_type') == 'ONEMAN'),
                    key=lambda x: x[0], reverse=True)
    selling = [e for e in json.load(open(HERE / 'upcoming.json', encoding='utf-8'))['events'] if ISO.fullmatch(e.get('date') or '')]
    ticket = {e['date']: e.get('url') or '' for e in selling}
    out = {}
    for t in json.loads(tours).get('planned', []):
        out[(t['name'], t['news_url'])] = {'name': t['name'], 'news_url': t['news_url'],
                                           'stops': [{**s, 'url': ticket.get(s['date'], '')} for s in t['stops']]}
        known |= {s['date'] for s in t['stops']}
    for e in selling:
        if e['date'] in known:
            continue
        name, url = e['name'], None
        if is_sale_stage(name):
            hit = next((n for d, n in oneman if d <= e['date']
                        and (re.search(r'20\d{2}', clean_title(n['title'])) or [e['date'][:4]])[0] == e['date'][:4]), None)
            if not hit:
                continue
            name, url = clean_title(hit['title']), hit['url']
        t = out.setdefault((name, url), {'name': name, 'news_url': url, 'stops': []})
        t['stops'].append({'date': e['date'], 'pref': e.get('pref') or '',
                           'venue': (e.get('venue') or '').replace('\xa0', ' '), 'url': e.get('url') or ''})
    for t in out.values():
        t['stops'].sort(key=lambda s: s['date'])
    return sorted(out.values(), key=lambda t: t['stops'][0]['date'])


PLANNED = planned_shows()
planned = json.dumps(PLANNED, ensure_ascii=False)
# 年表上哪幾年掛年度回顧: 做好那一頁的才有 (src/pages/year/2026.astro → 2026)
reviews = json.dumps(sorted(p.stem for p in (HERE.parent / 'src' / 'pages' / 'year').glob('[0-9][0-9][0-9][0-9].astro')))

JOBS = [
  ('timeline.template.html', 'timeline',
   [('/*__DATA__*/null', news), ('/*__SERIES__*/null', series),
    ('/*__EVENTS__*/null', events), ('/*__TOURS__*/null', tours), ('/*__PLANNED__*/null', planned),
    ('/*__REVIEWS__*/null', reviews)]),
  ('concerts.template.html', 'concerts',
   [('/*__DATA__*/null', events), ('/*__SETLISTS__*/null', setlists)]),
  ('footprint.template.html', 'footprint',
   [('/*__DATA__*/null', events), ('/*__SERIES__*/null', series),
    ('/*__JAPAN__*/null', japan), ('/*__TOURS__*/null', tours), ('/*__PLANNED__*/null', planned)]),
]
for tpl, page, blobs in JOBS:
    html = open(HERE / tpl, encoding='utf-8').read()
    out = PUB / page / 'index.html'
    if CHECK:
        check_shell(html, [ph for ph, _ in blobs], out)
        continue
    for ph, data in blobs:
        assert ph in html, f'{tpl} 缺佔位符 {ph}'
        html = html.replace(ph, data)
    assert '/*__' not in html, f'{page} 有未注入的佔位符!'
    emit(out, html)
    print(f'✓ {out.relative_to(HERE.parent)}({len(html)//1024}KB)')

# 宇宙選單 (public/js/universe.js) 的「N 年前的今天」吃這份輕量池 (fetch /live/events.json 前端計算;
# 沒有同月同日的就不放), 彗星旁邊的下一場吃同一份 (今天以後的場次)。欄位: d=日期 n=名稱 s=副標(場地) u=官方消息的網址 (加進行事曆用)
# t=公告的日期寫法, 只有還沒定哪一天的才有 (d 取第一天; 不算進「N 年前的今天」)
ev_obj = json.load(open(D / 'nishina_live_events.json', encoding='utf-8'))
tours_obj = json.load(open(D / 'tour_stops.json', encoding='utf-8'))
pool = []
for a in ev_obj['appearance']:
    if a.get('event_date'):
        pool.append({'d': a['event_date'], 'n': a['name'], 's': a.get('venue') or '', 'u': a.get('news_url') or ''})
    elif first_day(a.get('date_text')):
        pool.append({'d': first_day(a['date_text']), 'n': a['name'], 's': a.get('venue') or '', 'u': a.get('news_url') or '', 't': a['date_text']})
for t in tours_obj['tours'] + PLANNED:
    for st in t['stops']:
        pool.append({'d': st['date'], 'n': t['name'], 's': f"{st['venue']}（{st['pref']}）", 'u': t.get('news_url') or st.get('url') or ''})
pool.sort(key=lambda x: x['d'])
ev_out = PUB / 'events.json'
emit(ev_out, json.dumps(pool, ensure_ascii=False))
if not CHECK: print(f'✓ {ev_out.relative_to(HERE.parent)}({len(pool)} 筆事件池)')

# 順手同步「出演場次清單」給 annotator (__live_song 出演演唱的場次 dropdown)
# 這樣 live 資料更新時, annotator 的場次選單自動跟上, 不會漏。
ev_obj = json.load(open(D / 'nishina_live_events.json', encoding='utf-8'))
apps = sorted(ev_obj['appearance'],
              key=lambda x: x.get('event_date') or x.get('date_text') or '', reverse=True)
ann_list = [{'name': a['name'],
             'date': a.get('event_date') or a.get('date_text') or '',
             'news_url': a.get('news_url', '')} for a in apps]
# news 哨兵已收進來、但結構化層還沒登記的出演 (照約定 events 檔等人工解析才動) → 只補進 annotator 選單,
# 不然新公布的場次要等登記完才標得到。名稱/日期取自官方標題「【カテゴリ】 名稱 – YYYY.M.D」, 解析不了的跳過。
_known = {(a.get('news_url') or '').rstrip('/') for a in ev_obj['appearance']} - {''}
_known_nd = {(a['name'], a.get('event_date')) for a in ev_obj['appearance']}
_TITLE = re.compile(r'^【([^】]+)】\s*(.+?)\s*[–—-]\s*(\d{4})\.(\d{1,2})\.(\d{1,2})\s*$')
n_news = 0
for x in json.load(open(D / 'nishina_news_classified.json', encoding='utf-8')):
    if x.get('class') != 'LIVE' or x.get('live_type') != 'APPEARANCE' or x['url'].rstrip('/') in _known:
        continue
    m = _TITLE.match(x['title'].strip())
    if not m:
        continue
    name, date = m.group(2), f'{m.group(3)}-{int(m.group(4)):02d}-{int(m.group(5)):02d}'
    if (name, date) in _known_nd:
        continue
    ann_list.append({'name': name, 'date': date, 'news_url': x['url'], 'unregistered': True})
    n_news += 1
ann_list.sort(key=lambda a: a['date'], reverse=True)
ann_apps = {
    'meta': {'total': len(ann_list), 'unregistered': n_news,
             'source': 'live/data/nishina_live_events.json appearance + news 未登記的出演'},
    'appearances': ann_list,
}
ann_out = HERE.parent / 'public' / 'annotate' / 'appearances.json'
emit(ann_out, json.dumps(ann_apps, ensure_ascii=False, indent=2))
if not CHECK: print(f'✓ {ann_out.relative_to(HERE.parent)}({len(ann_list)} 場, 其中 news 未登記 {n_news} 場)')

if CHECK:
    if _stale:
        print('\n✗ 這些產出檔跟範本對不上 (手改了產出檔? 修正要改在 live/*.template.html; 改了範本要重產):')
        for p in _stale:
            print(f'  {p}')
        print('  → 改好範本後跑 python3 live/inject.py 重產')
        sys.exit(1)
    print('\n✓ live 產出檔都跟範本一致')
