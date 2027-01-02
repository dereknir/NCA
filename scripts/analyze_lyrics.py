#!/usr/bin/env python3
"""
analyze_lyrics.py — にしな歌詞宇宙 資料管線
lyrics.json → fugashi(unidic) 斷詞 → 聚合統計 → src/data/lyric_universe.json
                                              → public/lyric-universe/index.html
離線一次性腳本:歌詞更新時重跑,產物 JSON 進 repo,不掛在 astro build 裡。
用法: python scripts/analyze_lyrics.py   (從 repo root 執行)
"""
import json, re, sys, math, unicodedata
from collections import Counter, defaultdict
from itertools import combinations
from pathlib import Path
import fugashi

ROOT = Path(__file__).parent.parent
LYRICS_PATH = ROOT / 'data' / 'lyrics.json'
TEMPLATE_PATH = ROOT / 'scripts' / 'lyric-universe.template.html'
OUT_JSON = ROOT / 'src' / 'data' / 'lyric_universe.json'
OUT_HTML = ROOT / 'public' / 'lyric-universe' / 'index.html'

# 只分析にしな 本人的歌 (其他歌手的歌 / 未來若有外部合作皆自動排除)
ARTIST_ALLOWLIST = {'にしな'}

tagger = fugashi.Tagger()

# ---------- 策展辭典(站長可自由增修;依 2026-07 真實詞頻初版) ----------
IMAGERY = {
    '夜':   ['夜', '夜中', '真夜中', '深夜', '今夜', '夜明け'],
    '月':   ['月', '月明かり', '三日月', '満月'],
    '星':   ['星', '星空', '流れ星', '星座'],
    '空':   ['空', '青空', '夜空', '天'],
    '水・海': ['海', '波', '水', '雨', '雫', '泳ぐ'],
    '花':   ['花', '花びら', '桜', '花束'],
    '夢':   ['夢'],
    '光':   ['光', '灯り', '明かり', '灯', '輝く'],
    '煙':   ['煙', '煙草', 'タバコ', 'スモーク'],
    '宇宙': ['宇宙', '地球', '惑星', '銀河', 'ロケット'],
    '果実': ['リンゴ', '林檎', 'ピーチ', '桃', '李', 'フルーツ', '果汁', 'ジャム', 'クランベリー', 'ベリー'],
    '愛・恋': ['愛', '恋', '愛す', '愛しい'],
    '鼓動・体温': ['心', '胸', '鼓動', '体温', '心臓'],
}
PRONOUNS = {'私': ['私'], '君': ['君'], '僕': ['僕'], 'あなた': ['貴方'], 'おまえ': ['御前']}
COLORS = {
    '青': '#3b82d6', '蒼': '#4a7bbf', '藍': '#274b8f', '群青': '#2b4a9b', '水色': '#7cc4e8',
    '白': '#e8e8ee', '黒': '#2a2d38', '赤': '#d64545', '茜': '#b93a32', '紅': '#c23b52',
    '桃色': '#f2a6c0', 'ピンク': '#f2a6c0', 'オレンジ': '#ef8a3c', '橙': '#ef8a3c',
    '緑': '#3f9e6e', '黄色': '#e8c94a', '金': '#d4af37', '銀': '#b9c2cc',
    '紫': '#8a63c9', '灰': '#9aa0a8', '虹': '#7cc4e8',
}
COLOR_ALIAS = {'青い': '青', '白い': '白', '黒い': '黒', '赤い': '赤', '蒼い': '蒼', '黄色い': '黄色'}
# 一天的時刻: 照字面找, 一句可以同時算進兩格 (「昼夜問わず」)。數的是歌, 不是次數
TIMES = {
    '朝': r'朝(?![焼靄])', '昼': r'昼', '夕': r'夕',
    '夜': r'(?<!深)(?<!真)夜(?![中更明])|今宵', '深夜': r'深夜|夜中|夜更|終電|午前[1-4１-４]時', '夜明け': r'夜明け|朝焼け',
}
# 吃的喝的: (寫法, 扭蛋小物的編號; 沒有對應的小物就留空)。圖是 public/img/lyric-universe/food.webp, 照這裡的順序排, 新的加在最後面
FOODS = {
    'ジャム': (r'ジャム', ''), 'ホットミルク': (r'ミルク', 'hot-milk-04'), 'メロンソーダ': (r'メロンソーダ', '1999-02'),
    'バナナ': (r'シュガースポット', 'sugar-spot-01'), 'ピーチ': (r'ピーチ', ''), 'プラム': (r'plum', 'plum-01'),
    'さくらんぼ': (r'さくらんぼ', ''), 'リンゴ': (r'リンゴ|林檎', ''), 'いちご': (r'いちご', 'yakan-hikou-02'), 'ハニー': (r'ハニー', 'yakan-hikou-03'),
    'ケーキ': (r'cake', 'its-a-piece-of-cake-02'), 'アイスクリン': (r'アイスクリン', ''), 'チョコ': (r'チョコ', 'himitsu-kichi-04'),
    'ガム': (r'チューイングガム', 'weekly-01'), 'ポテチ': (r'ポテチ', ''), 'ハム': (r'パンにハム', 'cranberry-jam-04'),
    'ラーメン': (r'ラーメン', 'panda-girl-06'), '揚鶏': (r'揚鶏', ''), 'コーラ': (r'コカコーラ', 'one-room-01'),
    'ビール': (r'ビール', 'nekoze-01'), 'ハイネケン': (r'ハイネケン', 'mashiro-03'), 'お酒': (r'一杯酒', 'its-a-piece-of-cake-04'),
}
TASTES = {'甘い': ['甘い', '甘ったるい'], '酸っぱい': ['酸っぱい'], 'しょっぱい': ['しょっぱい'], '苦い': ['苦い'], '辛い': ['辛い']}
# 網絡圖停用詞(語法化名詞/感嘆/外文碎片以 CJK 過濾另行處理)
STOP = {'事', '物', '時', '今', '中', '侭', '本当', '気', '人', '日', '今日', '明日', '振り',
        '様', '方', '訳', '筈', '所', '為', '奴', '之', '達'}

CJK = re.compile(r'[ぁ-んァ-ヶ一-龯]')

def norm_lemma(w):
    lem = w.feature.lemma or w.surface
    if re.search(r'-[A-Za-z][A-Za-z ]*$', lem):
        lem = lem.rsplit('-', 1)[0]
    lem = lem.replace('-代名詞', '').replace('-外国', '')
    return lem

def forms(words):
    """詞表的寫法加上斷詞給的原形 (「愛す」→「愛する」、「雫」→「滴」), 只收原本的寫法會漏算"""
    out = set(words)
    for t in words:
        own = [norm_lemma(w) for w in tagger(t)]
        if len(own) == 1:
            out.add(own[0])
    return out

def kana_ratio(text):
    kana = len(re.findall(r'[ぁ-んァ-ヶ]', text))
    cjk = len(CJK.findall(text))
    return kana / cjk if cjk else 0

# ---------- 讀語料 ----------
data = json.load(open(LYRICS_PATH, encoding='utf-8'))
songs = [
    s for s in data['songs']
    if not s.get('instrumental')
    and not s.get('exclude_from_lyric_analysis')
    and s.get('artist') in ARTIST_ALLOWLIST
]
print(f'analyzing {len(songs)} songs (filtered artist ∈ {ARTIST_ALLOWLIST}, non-instrumental, non-external-lyrics)')
albums = sorted({(s['album'], s['album_year']) for s in songs}, key=lambda a: (str(a[1]), a[0]))
album_order = [a[0] for a in albums]
album_lines = Counter()

# line 紀錄: (song_id, song_title, index, ja, zh, album, lemma集合)
records = []
for s in songs:
    for ln in s['lyric_lines']:
        if not ln.get('ja'):
            continue
        lemmas, pron_hits = [], []
        for w in tagger(ln['ja']):
            p1, p2 = w.feature.pos1, w.feature.pos2
            lem = norm_lemma(w)
            if p1 == '代名詞':
                pron_hits.append(lem)
            elif p1 == '名詞' and p2 in ('普通名詞', '固有名詞'):
                lemmas.append(lem)
            elif p1 in ('動詞', '形容詞') and p2 != '非自立可能':
                lemmas.append(lem)
        records.append(dict(song=s['id'], title=s['title'], idx=ln['index'], ja=ln['ja'],
                            zh=ln.get('zh', ''), album=s['album'], lemmas=lemmas, prons=pron_hits))
        album_lines[s['album']] += 1

def ref(r):  # 引用永遠單句尺度
    return dict(song=r['song'], title=r['title'], idx=r['idx'], ja=r['ja'], zh=r['zh'])

# ---------- 1. 意象 × 專輯 ----------
imagery_out = []
for group, keys in IMAGERY.items():
    keyset = forms(keys)
    per_album, refs, total = Counter(), [], 0
    seen_ja = set()   # 例句 dedupe: 同一段文字只留一次 (副歌反覆會撞)
    for r in records:
        hits = sum(1 for l in r['lemmas'] if l in keyset)
        if hits:
            per_album[r['album']] += hits
            total += hits
            if len(refs) < 5 and r['ja'] not in seen_ja:
                refs.append(ref(r))
                seen_ja.add(r['ja'])
    if total == 0:
        continue
    imagery_out.append(dict(
        group=group, total=total,
        perAlbum=[dict(album=a, count=per_album.get(a, 0),
                       density=round(per_album.get(a, 0) / album_lines[a] * 100, 2))
                  for a in album_order],
        refs=refs))
imagery_out.sort(key=lambda g: -g['total'])

# ---------- 2. 人稱代名詞 ----------
pron_out = []
for label, keys in PRONOUNS.items():
    keyset = set(keys)
    per_album, total = Counter(), 0
    for r in records:
        hits = sum(1 for p in r['prons'] if p in keyset)
        per_album[r['album']] += hits
        total += hits
    if total:
        pron_out.append(dict(label=label, total=total,
                             perAlbum=[dict(album=a, count=per_album.get(a, 0),
                                            density=round(per_album.get(a, 0) / album_lines[a] * 100, 2))
                                       for a in album_order]))
pron_out.sort(key=lambda g: -g['total'])

# ---------- 3. 色彩詞 ----------
color_counter, color_refs = Counter(), defaultdict(list)
color_seen = defaultdict(set)   # 例句 dedupe
for r in records:
    text_lemmas = set(r['lemmas'])
    for l in list(text_lemmas):
        cname = COLOR_ALIAS.get(l, l if l in COLORS else None)
        if cname:
            color_counter[cname] += 1
            if len(color_refs[cname]) < 4 and r['ja'] not in color_seen[cname]:
                color_refs[cname].append(ref(r))
                color_seen[cname].add(r['ja'])
colors_out = [dict(name=n, hex=COLORS[n], count=c, refs=color_refs[n])
              for n, c in color_counter.most_common()]

# ---------- 4. 專輯指紋(TF-IDF + 文體統計) ----------
docs = {a: Counter() for a in album_order}
album_chars = Counter(); album_kana = Counter()
for r in records:
    for l in r['lemmas']:
        if CJK.search(l) and l not in STOP:
            docs[r['album']][l] += 1
    album_chars[r['album']] += len(CJK.findall(r['ja']))
    album_kana[r['album']] += len(re.findall(r'[ぁ-んァ-ヶ]', r['ja']))
N = len(album_order)
df = Counter()
for a in album_order:
    for term in docs[a]:
        df[term] += 1
fingerprints = []
for a in album_order:
    tfidf = {t: c * math.log((N + 1) / (df[t] + 0.5)) for t, c in docs[a].items() if c >= 2}
    top = sorted(tfidf.items(), key=lambda x: -x[1])[:8]
    fingerprints.append(dict(
        album=a, year=next(y for al, y in albums if al == a),
        songs=sum(1 for s in songs if s['album'] == a), lines=album_lines[a],
        kanaRatio=round(album_kana[a] / album_chars[a], 3) if album_chars[a] else 0,
        avgLineChars=round(album_chars[a] / album_lines[a], 1),
        topTerms=[dict(term=t, score=round(sc, 1)) for t, sc in top]))

# ---------- 5. 共現網絡 (v2: 曲內去重 + PMI + Dunning G²) ----------
# 去重: 同曲 ja 完全相同的行只算一次 (副歌反覆不灌水共現統計)
# 詞頻 / 窗數以「unique 行」為單位計算, 才有機率意義
records_by_song = defaultdict(list)
for r in records:
    records_by_song[r['song']].append(r)

dedup_records = []
duplicates_skipped = 0
for song_id, song_records in records_by_song.items():
    seen_ja = set()
    for r in song_records:
        key = unicodedata.normalize('NFKC', r['ja']).replace(' ', '').replace('　', '')
        if key in seen_ja:
            duplicates_skipped += 1
            continue
        seen_ja.add(key)
        dedup_records.append(r)

freq = Counter()
for r in dedup_records:
    for l in dict.fromkeys(r['lemmas']):   # 照出現的順序, 同分的詞每次跑排法才一樣
        if CJK.search(l) and l not in STOP:
            freq[l] += 1
node_vocab = [w for w, _ in freq.most_common(40)]
node_set = set(node_vocab)

# 滑窗 (歌內連續 2 行) → 統計含詞 / 含詞對 的窗數
win_word = Counter()
win_pair = Counter()
pair_times = Counter()   # 給人看的次數: 同一行算一次, 相鄰兩行算一次 (滑窗會把同一行算兩次)
node_refs = defaultdict(list)
node_seen = defaultdict(set)
n_windows = 0
for i, r in enumerate(dedup_records):
    here, below = set(r['lemmas']) & node_set, set()
    if i + 1 < len(dedup_records) and dedup_records[i + 1]['song'] == r['song']:
        below = set(dedup_records[i + 1]['lemmas']) & node_set
    hits = sorted(here | below)
    pair_times.update(combinations(sorted(here), 2))
    pair_times.update({tuple(sorted((a, b))) for a in here for b in below if a != b})
    n_windows += 1
    for a in hits:
        win_word[a] += 1
    for a, b in combinations(hits, 2):
        win_pair[(a, b)] += 1
    for l in set(r['lemmas']) & node_set:
        if len(node_refs[l]) < 6 and r['ja'] not in node_seen[l]:
            node_refs[l].append(ref(r))
            node_seen[l].add(r['ja'])


def dunning_g2(k11, k1_, k_1, n):
    """Dunning log-likelihood for 2×2 contingency table."""
    k12, k21, k22 = k1_ - k11, k_1 - k11, n - k1_ - k_1 + k11
    def term(k, e):
        return k * math.log(k / e) if k > 0 and e > 0 else 0.0
    e11 = k1_ * k_1 / n
    e12 = k1_ * (n - k_1) / n
    e21 = (n - k1_) * k_1 / n
    e22 = (n - k1_) * (n - k_1) / n
    return 2 * (term(k11, e11) + term(k12, e12) + term(k21, e21) + term(k22, e22))


MIN_PAIR = 3
links = []
for (a, b), c in win_pair.items():
    if c < MIN_PAIR:
        continue
    pa, pb, pab = win_word[a] / n_windows, win_word[b] / n_windows, c / n_windows
    pmi = math.log2(pab / (pa * pb))
    links.append(dict(
        source=a, target=b, count=c,
        pmi=round(pmi, 2),
        ppmi=round(max(0, pmi), 2),
        g2=round(dunning_g2(c, win_word[a], win_word[b], n_windows), 1),
    ))
links.sort(key=lambda e: -e['g2'])
linked = {w for e in links for w in (e['source'], e['target'])}   # 沒跟誰一起出現的詞不放進圖裡

network = dict(
    method=dict(
        window='歌內連續 2 行',
        nWindows=n_windows,
        minPair=MIN_PAIR,
        dedup=f'同曲同 ja 行唯一化 (去除 {duplicates_skipped} 個副歌重複行)',
    ),
    nodes=[dict(id=w, count=freq[w], refs=node_refs[w]) for w in node_vocab if w in linked],
    links=links,
    topPairs=[dict(a=e['source'], b=e['target'], count=pair_times[e['source'], e['target']],
                   pmi=e['pmi'], g2=e['g2']) for e in links[:15]],
)

# ---------- 6. 一天的時刻 ----------
times_out = []
for label, rx in TIMES.items():
    first = {}
    for r in records:
        if re.search(rx, r['ja']):
            first.setdefault(r['song'], ref(r))
    times_out.append(dict(label=label, refs=list(first.values())))

# ---------- 7. 吃的喝的 ----------
foods_out = []
for i, (label, (rx, obj)) in enumerate(FOODS.items()):
    hits = [r for r in records if re.search(rx, r['ja'])]
    if hits:
        foods_out.append(dict(name=label, art=i, count=len(hits), songs=len({r['song'] for r in hits}), ref=ref(hits[0])))
tastes_out = [dict(name=label, count=sum(l in keys for r in records for l in r['lemmas'])) for label, keys in ((k, forms(v)) for k, v in TASTES.items())]

# ---------- 8. 每首歌的織紋 (句對句: 第 i 句和第 j 句一樣就亮一格) ----------
# 只輸出「哪幾句是同一句」的編號, 0 = 只唱一次; 句子本身不放進頁面
weave_out = []
for s in songs:
    keys = [re.sub(r'[\W_]', '', unicodedata.normalize('NFKC', r['ja'])).lower() for r in records_by_song[s['id']]]
    times_sung, ids = Counter(keys), {}
    row = [ids.setdefault(k, len(ids) + 1) if times_sung[k] > 1 else 0 for k in keys]
    weave_out.append(dict(song=s['id'], title=s['title'], album=s['album'], rep=round(sum(1 for i in row if i) / len(row), 3), rows=row))

# ---------- 輸出 ----------
out = dict(
    meta=dict(songs=len(songs), lines=len(records),
              albums=[dict(name=a, year=y) for a, y in albums],
              generated='analyze_lyrics.py', note='統計皆為描述性事實;引用一律單句'),
    imagery=imagery_out, pronouns=pron_out, colors=colors_out,
    fingerprints=fingerprints, network=network,
    times=times_out, foods=foods_out, tastes=tastes_out, weave=weave_out)

OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
json.dump(out, open(OUT_JSON, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f"✓ {OUT_JSON.relative_to(ROOT)}  意象組 {len(imagery_out)} / 色彩 {len(colors_out)} / "
      f"節點 {len(network['nodes'])} / 邊 {len(network['links'])}")

# 注入 HTML 模板 → public/ 靜態頁
if TEMPLATE_PATH.exists():
    tpl = open(TEMPLATE_PATH, encoding='utf-8').read()
    html = tpl.replace('/*__DATA__*/null', json.dumps(out, ensure_ascii=False).replace('</', '<\\/'))  # 資料裡有 </script> 也不會提早把 script 關掉
    OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
    open(OUT_HTML, 'w', encoding='utf-8').write(html)
    print(f"✓ {OUT_HTML.relative_to(ROOT)} (資料已內嵌)")
else:
    print(f"(無模板 {TEMPLATE_PATH}, 略過 HTML 注入)")
