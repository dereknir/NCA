#!/usr/bin/env python3
"""
build_star_map.py — 歌詞星圖的資料、圖、頁面 (不用模型)

一顆星是一句歌詞, 有兩個位置: 散在天上的 (意思近的句子聚成一團), 和聚起來的 (一首歌的星排成那首歌的小物)。

  data/lyrics.json         歌詞和翻譯
  data/vectors_q8.json     句向量 (embed_star_map.py 產生, 日文改了才要重跑)
  data/star_figures/       每首歌的小物, 一首一張索引色的圖: 0 是沒有, 1 到 8 由暗到亮
  data/star_figures/small/ 同一個小物縮到右下角的玻璃罩裡: 1 到 5 由暗到亮, 6 暗邊, 7 亮邊, 8 星的連線
  data/star_figures.json   每一句的星放在圖上的哪一點, 照唱的順序; dome 是縮小的那張放在罩子裡的哪裡 (x、y)、縮成幾分之一、從哪裡切起 (x、y)
  data/star_echo.json      兩首歌之間互相呼應的句子, 和句子裡呼應的字, 最像的在前面
    → src/data/star_map.json、public/img/star-map/{figures,small,milky-way}.webp、public/star-map/index.html

用法: python scripts/build_star_map.py          全部重排 (套件見 requirements-ml.txt)
      python scripts/build_star_map.py --figures   只換小物的圖和星在小物上的位置, 天上的排列不動 (要 numpy、pillow)
      python scripts/build_star_map.py --text   只把歌詞和翻譯換成最新的, 位置不動 (只用標準庫, 排程會跑)
"""
import argparse
import difflib
import json
import math
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LYRICS = ROOT / 'data' / 'lyrics.json'
VECTORS = ROOT / 'data' / 'vectors_q8.json'
FIGURES = ROOT / 'data' / 'star_figures.json'
PICTURES = ROOT / 'data' / 'star_figures'
ECHO = ROOT / 'data' / 'star_echo.json'
TEMPLATE = ROOT / 'scripts' / 'star-map.template.html'
OUT_JSON = ROOT / 'src' / 'data' / 'star_map.json'
OUT_IMG = ROOT / 'public' / 'img' / 'star-map'
OUT_HTML = ROOT / 'public' / 'star-map' / 'index.html'

COLS = ['idx', 'ja', 'zh', 'n', 'mag', 'ra', 'dec', 'x', 'y']
ARTIST_ALLOWLIST = {'にしな'}    # 同 analyze_lyrics.py / build_kwic.py: 排除其他歌手的歌
ALBUMS = ['odds and ends', '1999', '日々散漫']    # 天上由左到右的順序, 沒列到的 (單曲) 接在後面
OPENING = '光って飛び散って壊れていく'    # 進到頁面時第一個聚起來的句子, 它要從頭頂附近經過


def key(ja):
    """比對用: 全半形統一、去掉空白"""
    return unicodedata.normalize('NFKC', ja).replace(' ', '')


def read_lyrics():
    """要上星圖的歌和句子。同一首裡重複的句子只留第一次出現的, 次數記在 n"""
    songs = []
    for s in json.loads(LYRICS.read_text(encoding='utf-8'))['songs']:
        if s.get('instrumental') or s.get('exclude_from_lyric_analysis') or s.get('artist') not in ARTIST_ALLOWLIST:
            continue
        seen = {}
        for ln in s['lyric_lines']:
            if ln.get('ja'):
                row = seen.setdefault(key(ln['ja']), dict(idx=ln['index'], ja=ln['ja'], zh=ln.get('zh') or '', n=0))
                row['n'] += 1
        songs.append(dict(id=s['id'], title=s['title'], album=s['album'], lines=list(seen.values())))
    return songs


def write_outputs(data):
    """星圖的 json 和頁面。頁面裡呼應的字只記從句子的第幾個字到第幾個字 (順序見 data.js), 比再寫一次小很多。
    資料裡的 </ 要跳脫, 不然會提早把 script 關掉"""
    OUT_JSON.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    rows = [ln[1] for s in data['songs'] for ln in s['lines']]
    units = lambda t: len(t.encode('utf-16-le')) // 2   # 跟瀏覽器數字數的方法一樣
    span = lambda i, mark: [(k := units(rows[i][:rows[i].index(mark)])), k + units(mark)]
    echo = [[a, b, *span(a, mark_a), *span(b, mark_b)] for a, b, mark_a, mark_b in data['echo']]
    text = json.dumps({**data, 'echo': echo}, ensure_ascii=False, separators=(',', ':'))
    OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
    OUT_HTML.write_text(TEMPLATE.read_text(encoding='utf-8').replace('/*__DATA__*/null', text.replace('</', '<\\/')),
                        encoding='utf-8')


# ---------- 只換文字 ----------
def pair_up(old, new):
    """舊的每一句是現在的哪一句: 一樣的先對上, 中間改過的那幾句句數相同就照順序對。
    回傳 [(舊的第幾句, 新的第幾句)]"""
    pairs = []
    match = difflib.SequenceMatcher(None, [key(j) for j in old], [key(j) for j in new], autojunk=False)
    for op, a, b, c, d in match.get_opcodes():
        if op == 'equal' or (op == 'replace' and b - a == d - c):
            pairs += zip(range(a, b), range(c, d))
    return pairs


def update_text():
    data = json.loads(OUT_JSON.read_text(encoding='utf-8'))
    now = {s['id']: s for s in read_lyrics()}
    changed, todo = 0, []
    for s in data['songs']:
        cur = now.pop(s['id'], None)
        if cur is None:
            todo.append(f"{s['title']}: 歌詞裡沒有這一首了")
            continue
        s['title'], s['album'] = cur['title'], cur['album']
        pairs = pair_up([ln[1] for ln in s['lines']], [ln['ja'] for ln in cur['lines']])
        if not len(pairs) == len(s['lines']) == len(cur['lines']):
            todo.append(f"{s['title']}: 句子有增減 ({len(s['lines'])} → {len(cur['lines'])}), 只換了對得上的 {len(pairs)} 句")
        for a, b in pairs:
            row, ln = s['lines'][a], cur['lines'][b]
            new = [ln['idx'], ln['ja'], ln['zh'], ln['n'], max(row[4], min(ln['n'], 5))]
            changed += new != row[:5]
            row[:5] = new
    todo += [f"{s['title']}: 新歌, 還沒有星" for s in now.values()]
    rows = [ln for s in data['songs'] for ln in s['lines']]
    echo = [e for e in data['echo'] if e[2] in rows[e[0]][1] and e[3] in rows[e[1]][1]]
    gone, data['echo'] = len(data['echo']) - len(echo), echo
    write_outputs(data)
    print(f'✓ 星圖的文字: {changed} 句有變' + (f', 拿掉 {gone} 條呼應的字已經不在的' if gone else ''))
    for t in todo:
        print(f'⚠ {t}  → 星圖要在本機重排: 補 data/star_figures.json, 再跑 embed_star_map.py 和 build_star_map.py')


# ---------- 小物聚在天上的位置 ----------
FOCAL = 204.0                  # 頁面鏡頭的焦距, 單位是鏡頭的一格
POLE = (131.1, 22.0)           # 天球的極在地平座標的方位和高度 (頁面用的同一個天空)
RINGS = [44, 22, 0]            # 小物排成三圈, 中間那一圈從頭頂經過
MIN_GAP = 20                   # 兩個小物的中心至少差幾度


def rotation():
    """地平座標 (x 東、y 北、z 天頂) → 天球座標 (z 是極, x 是子午線的方向)"""
    import numpy as np
    az, alt = np.radians(POLE)
    pole = np.array([math.cos(alt) * math.sin(az), math.cos(alt) * math.cos(az), math.sin(alt)])
    south = np.array([0, 0, 1.]) - pole * pole[2]
    south /= np.linalg.norm(south)
    return np.stack([south, np.cross(pole, south), pole], 1)


def ring_slots(count):
    """三圈照長度分, 由赤經小的排到大的"""
    size = [math.cos(math.radians(d)) for d in RINGS]
    share = [count * s / sum(size) for s in size]
    n = [int(x) for x in share]
    for r in sorted(range(3), key=lambda r: n[r] - share[r])[:count - sum(n)]:
        n[r] += 1
    slots = [((j + r % 2 * .5 + r * .13) * 360 / n[r] % 360, RINGS[r]) for r in range(3) for j in range(n[r])]
    return sorted(slots)


def place_figures(songs):
    """回傳每首歌的小物放在哪裡, 和每一句在小物裡的方向"""
    import numpy as np
    rot, slots, at = rotation(), ring_slots(len(songs)), {}
    k = 0
    for album in dict.fromkeys(s['album'] for s in songs):
        group = [s for s in songs if s['album'] == album]
        mine = slots[k:k + len(group)]
        k += len(group)
        for i, s in enumerate(group):    # 開場那首放中間那一圈, 四周都有小物
            if any(ln['ja'] == OPENING for ln in s['lines']) and mine[i][1] != RINGS[1]:
                j = min((j for j in range(len(mine)) if mine[j][1] == RINGS[1]), key=lambda j: abs(j - len(mine) / 2))
                mine[i], mine[j] = mine[j], mine[i]
        at.update({s['id']: m for s, m in zip(group, mine)})
    dirs = []
    for s in songs:
        ra, dec = np.radians(at[s['id']])
        look = rot @ [math.cos(dec), 0, math.sin(dec)]     # 小物轉到正南北線上的時候, 躺著的人看過去的方向
        turn = math.atan2(look[0], look[2])
        flat = math.hypot(look[0], look[2])
        right = np.array([math.cos(turn), 0, -math.sin(turn)])
        up = np.array([look[1] * math.sin(turn), -flat, look[1] * math.cos(turn)])
        x, y = ((np.array(s['stars']) - [(s['w'] - 1) / 2, (s['h'] - 1) / 2]) / (2 * FOCAL * DETAIL)).T
        spin = np.array([[math.cos(ra), math.sin(ra), 0], [-math.sin(ra), math.cos(ra), 0], [0, 0, 1]])
        dirs.append(unproject(x, -y, right, up, look) @ rot @ spin)
    c = np.array([sky(*at[s['id']]) for s in songs])
    gap = np.degrees(np.arccos(np.clip(c @ c.T - 2 * np.eye(len(c)), -1, 1))).min()
    assert gap >= MIN_GAP, f'小物太擠: 最近的兩個只差 {gap:.1f} 度'
    return at, np.concatenate(dirs), gap


def sky(ra, dec):
    """赤經赤緯 (度) → 單位向量"""
    ra, dec = math.radians(ra), math.radians(dec)
    return [math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec)]


def unproject(x, y, right, up, look):
    """立體投影的平面座標 (一半的角度) → 球面上的方向"""
    import numpy as np
    k = (x * x + y * y)[:, None]
    return (2 * x[:, None] * right + 2 * y[:, None] * up + (1 - k) * look) / (1 + k)


# ---------- 散在天上的位置 ----------
SOUTH = -50                    # 比這個更南的升起來也很低, 躺著看不到
NEAR = 1.3                     # 同一團裡, 兩顆星至少差幾度
DARK = 2.2                     # 團和團的邊緣之間留多少度的暗


def arrange(V):
    """一團裡面怎麼排: 最像的句子貼著, 太近的推開。回傳平面座標, 單位是度"""
    import numpy as np
    from sklearn.manifold import MDS, TSNE
    n = len(V)
    D = np.clip(1 - V @ V.T, 0, 2)
    np.fill_diagonal(D, 0)
    if n > 4:
        fit = TSNE(2, metric='precomputed', init='random', perplexity=min(4., (n - 1) / 3), random_state=1, max_iter=1500)
    else:
        fit = MDS(2, dissimilarity='precomputed', random_state=1, n_init=4)
    Y = fit.fit_transform(D)
    Y = Y - Y.mean(0)
    d = np.hypot(*(Y[:, None] - Y[None]).transpose(2, 0, 1))
    np.fill_diagonal(d, np.inf)
    Y = Y / np.median(d.min(1)) * 1.5
    r, top = np.hypot(*Y.T), 1.12 * math.sqrt(n)     # 跑太遠的收回來一點
    Y = Y * (np.minimum(r, top * (1 - np.exp(-r / top)) * 1.25) / np.maximum(r, 1e-6))[:, None]
    for _ in range(400):
        diff = Y[:, None] - Y[None]
        d = np.hypot(diff[..., 0], diff[..., 1]) + 1e-9
        push = np.clip(NEAR - d, 0, None)
        np.fill_diagonal(push, 0)
        Y = Y + (diff / d[..., None] * push[..., None]).sum(1) * .3
    return Y - Y.mean(0)


def scatter(V, gathered, count, opening):
    """回傳每一句散開時的方向、每一團裡最有代表性的那一句、團和團最近差幾度。
    V: 句向量, gathered: 聚起來時的方向, count: 每一句唱幾次, opening: 開場那一句是第幾句"""
    import networkx as nx
    import numpy as np
    from scipy.optimize import linear_sum_assignment
    unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)    # noqa: E731
    angle = lambda c: np.degrees(np.arccos(np.clip(c, -1, 1)))        # noqa: E731
    rng = np.random.default_rng(247)
    N = len(V)
    V = unit(V - V.mean(0))

    # 每一句跟最像的八句互相拉, 自然結成的群
    sim = V @ V.T
    np.fill_diagonal(sim, -1)
    graph = nx.Graph()
    graph.add_nodes_from(range(N))
    for i in range(N):
        for j in np.argsort(-sim[i], kind='stable')[:8]:
            graph.add_edge(i, int(j), weight=max(float(sim[i, j]), .01) ** 2)
    groups = [np.array(sorted(g)) for g in nx.community.louvain_communities(graph, weight='weight', resolution=5, seed=3)]
    K = len(groups)
    local, size, main = [], np.zeros(K), []
    for k, g in enumerate(groups):
        fit = V[g] @ unit(V[g].mean(0))
        local.append(arrange(V[g]) * np.clip(1.16 - (fit.mean() - .45) * 1.6, .96, 1.16))    # 意思越近的團排得越緊
        size[k] = np.hypot(*local[k].T).max()
        main.append(int(g[np.argmax(fit + count[g] * .12)]))

    # 團的位置先亂數撒, 大的先放, 團和團之間留暗
    want = np.sort(size)[::-1]
    for _ in range(400):
        spots = []
        for r in want:
            for _ in range(500):
                p = np.array(sky(rng.uniform(0, 360), math.degrees(math.asin(rng.uniform(math.sin(math.radians(SOUTH)), 1)))))
                if angle(-p[2]) - 90 - r >= SOUTH and all(angle(p @ q) > r + s + DARK for q, s in spots):
                    spots.append((p, r))
                    break
            else:
                break
        if len(spots) == K:
            break
    assert len(spots) == K, '天上排不下這麼多團'
    pos = np.stack([p for p, _ in spots])

    # 再挑哪一團去哪裡: 讓每一顆從聚到散走得近一點; 大的團不能放進小的位置
    cost = np.zeros((K, K))
    for k, g in enumerate(groups):
        cost[k] = angle(gathered[g] @ pos.T).sum(0) + np.where(size[k] > want + 1.2, 1e5 * (size[k] - want), 0)
        if opening in g:                 # 開場那一句要從頭頂附近經過
            cost[k] += 1e4 * (np.abs(np.degrees(np.arcsin(pos[:, 2])) - RINGS[1]) > 7)
    out = np.zeros((N, 3))
    for k, spot in zip(*linear_sum_assignment(cost)):
        c = pos[spot]
        east = unit(np.cross([0, 0, 1.], c))

        def turned(t):
            x, y = (np.radians(local[k]) @ [[math.cos(t), -math.sin(t)], [math.sin(t), math.cos(t)]]).T / 2
            return unproject(x, y, east, np.cross(c, east), c)

        t = rng.uniform(0, 2 * math.pi)
        if opening in groups[k]:         # 開場那一句的團, 轉到那一句最靠近頭頂的角度
            i = int(np.searchsorted(groups[k], opening))
            t = min(np.linspace(0, 2 * math.pi, 72, endpoint=False),
                    key=lambda t: abs(math.degrees(math.asin(turned(t)[i, 2])) - RINGS[1]))
        out[groups[k]] = turned(t)
    team = np.empty(N, int)
    for k, g in enumerate(groups):
        team[g] = k
    gap = angle((out @ out.T)[team[:, None] != team]).min()
    return out, main, gap


# ---------- 圖 ----------
CELL, PER_ROW = 192, 8         # 小物的圖一格 192×192, 一排八個
DETAIL = 3                     # 圖上三點是鏡頭的一格
STEP = 28                      # 圖上差一階, 灰差多少
SMALL, SMALL_ROW = 36, 11      # 縮小的一格 36×36, 一排十一個


def draw_figures(songs):
    """全部的小物併成一張。灰階: 沒有是 0, 八階是 28 到 224"""
    import numpy as np
    from PIL import Image
    sheet = np.zeros((-(-len(songs) // PER_ROW) * CELL, PER_ROW * CELL), np.uint8)
    for s in songs:
        x, y, w, h = s['fig']
        sheet[y:y + h, x:x + w] = np.array(Image.open(PICTURES / f"{s['id']}.png")) * STEP
    Image.fromarray(sheet).save(OUT_IMG / 'figures.webp', lossless=True, quality=100, method=6)
    sheet = np.zeros((-(-len(songs) // SMALL_ROW) * SMALL, SMALL_ROW * SMALL), np.uint8)
    for i, s in enumerate(songs):
        x, y, (w, h) = i % SMALL_ROW * SMALL, i // SMALL_ROW * SMALL, s['small'][2:4]
        sheet[y:y + h, x:x + w] = np.array(Image.open(PICTURES / 'small' / f"{s['id']}.png")) * STEP
    Image.fromarray(sheet).save(OUT_IMG / 'small.webp', lossless=True, quality=100, method=6)


def read_small(f):
    """罩子裡的那一張: 放在哪 (x、y)、多大、縮成幾分之一、從哪裡切起 (x、y)"""
    from PIL import Image
    with Image.open(PICTURES / 'small' / f"{f['id']}.png") as im:
        w, h = im.size
    if max(w, h) > SMALL:
        sys.exit(f"{f['object']}: 縮小的圖 {w}×{h} 放不進 {SMALL} 的格子")
    x, y, *cut = f['dome']
    return [x, y, w, h, *cut]


def read_figures():
    """每首歌的小物: 圖多大、每一句的星在哪一點"""
    from PIL import Image
    figures = json.loads(FIGURES.read_text(encoding='utf-8'))
    for f in figures:
        with Image.open(PICTURES / f"{f['id']}.png") as im:
            f['w'], f['h'] = im.size
        if max(f['w'], f['h']) > CELL:
            sys.exit(f"{f['object']}: 圖 {f['w']}×{f['h']} 放不進 {CELL} 的格子")
        f['small'] = read_small(f)
    return figures


def update_figures():
    """小物的圖和星在小物上的位置換成最新的, 其他都不動"""
    data = json.loads(OUT_JSON.read_text(encoding='utf-8'))
    figures = {f['id']: f for f in read_figures()}
    for i, s in enumerate(data['songs']):
        f = figures[s['id']]
        if len(f['stars']) != len(s['lines']):
            sys.exit(f"{s['title']}: {len(s['lines'])} 句, 小物上有 {len(f['stars'])} 顆星  → 改 {FIGURES.relative_to(ROOT)}")
        s['object'], s['fig'] = f['object'], [i % PER_ROW * CELL, i // PER_ROW * CELL, f['w'], f['h']]
        s['small'] = f['small']
        for row, star in zip(s['lines'], f['stars']):
            row[7:9] = star
    draw_figures(data['songs'])
    write_outputs(data)
    print(f"✓ 換了 {len(data['songs'])} 個小物的圖")


def draw_milky_way():
    """銀河, 銀道座標 (中心在正中間, 銀經往左增加): 亮區、暗帶、麥哲倫雲的位置是真的, 細節是亂數。
    紅色是亮度, 綠色是偏暖的程度"""
    import numpy as np
    from PIL import Image
    from scipy.ndimage import gaussian_filter
    H, W = 512, 1024
    lon, lat = np.meshgrid((np.arange(W) + .5) / W * 360 - 180, 90 - (np.arange(H) + .5) / H * 180)
    wrap = lambda d: (d + 180) % 360 - 180    # noqa: E731

    def clouds(sx, sy, seed, octaves=5):
        r, out, amp = np.random.default_rng(seed), 0, 1
        for i in range(octaves):
            soft = gaussian_filter(r.normal(size=(H, W)), (sy / 2 ** i, sx / 2 ** i), mode=('nearest', 'wrap'))
            out, amp = out + amp * soft * (sx * sy) ** .5 / 2 ** i * 3.5, amp * .55
        return out / 2

    n1, n2, n3 = clouds(26, 14, 2), clouds(34, 6, 3), clouds(12, 9, 4)
    bulge = np.exp(-(lon / 26) ** 2)
    width = 5.2 + 7.5 * np.exp(-(lon / 20) ** 2) + 1.2 * n1
    m = (.46 + .26 * np.exp(-(lon / 70) ** 2)) * np.exp(-np.abs((lat - .6 * n1) / width) ** 1.6)
    m += .55 * bulge * np.exp(-(lat / (9 + 2 * n3)) ** 2)
    for cl, cb, s, a in ((27, -3, 4.5, .30), (78, 1, 8, .26), (-73, -1, 6, .30),       # 盾牌座、天鵝座、船底座
                         (-50, 0, 7, .14), (-2, -5, 5, .30), (-160, -2, 14, .06)):     # 半人馬座、人馬座、獵戶座
        m += a * np.exp(-(wrap(lon - cl) ** 2 + (lat - cb) ** 2 * 2) / (2 * s * s)) * (1 + .4 * n3)
    rift = np.exp(-((lat - 2 * np.sin(np.radians(lon * 2 + 20)) - 2.6 * n2) / np.clip(2.5 + 1.6 * n1, .9, 6)) ** 2)
    rift *= np.clip(np.where(lon > 0, 1.15 - lon / 95, 1.15 + lon / 60), .12, 1.1)
    m *= (1 - np.clip(rift * (.85 + .3 * n3), 0, .94)) * (1 + .28 * n3)
    m += .495 * np.exp(-((wrap(lon + 79.5) * .84) ** 2 + (lat + 32.9) ** 2) / (2 * 2.6 ** 2))    # 大麥哲倫雲
    m += .225 * np.exp(-((wrap(lon + 57.2) * .72) ** 2 + (lat + 44.3) ** 2) / (2 * 1.5 ** 2))    # 小麥哲倫雲
    m = np.clip(m, 0, 3)
    m = np.clip(m / (1 + .42 * m) * (1 + .22 * clouds(7, 5, 9, 4)), 0, 1)
    warm = np.clip(bulge * np.exp(-(lat / 10) ** 2) * 1.1 + .15 * n1, 0, 1)
    rgb = np.stack([m * 255, warm * 255, np.zeros_like(m)], -1).astype(np.uint8)
    Image.fromarray(rgb).save(OUT_IMG / 'milky-way.webp', quality=70, method=6)


# ---------- 全部重排 ----------
def read_echo(songs):
    """呼應的句子換成流水號。歌詞改過、找不到一模一樣的, 就用同一首裡最像、而且還有那幾個字的那一句"""
    ids, k = {}, 0
    for s in songs:
        ids[s['id']] = [(k + i, ln['ja']) for i, ln in enumerate(s['lines'])]
        k += len(s['lines'])

    def find(song, ja, mark):
        have = [(difflib.SequenceMatcher(None, key(ja), key(t), autojunk=False).ratio(), -i) for i, t in ids.get(song, []) if mark in t]
        best = max(have, default=(0, 0))
        return -best[1] if best[0] >= .6 else None

    out, lost = [], []
    for song_a, ja_a, mark_a, song_b, ja_b, mark_b in json.loads(ECHO.read_text(encoding='utf-8')):
        a, b = find(song_a, ja_a, mark_a), find(song_b, ja_b, mark_b)
        if a is None or b is None:
            lost.append(f'{ja_a} ↔ {ja_b}')
        elif [a, b] not in [e[:2] for e in out]:
            out.append([a, b, mark_a, mark_b])
    for t in lost:
        print(f'⚠ 呼應的字已經不在歌詞裡, 沒放: {t}')
    return out


def build():
    import numpy as np
    lyrics = {s['id']: s for s in read_lyrics()}
    figures = read_figures()
    if set(lyrics) != {f['id'] for f in figures}:
        sys.exit(f"歌和小物對不起來: {sorted(set(lyrics) ^ {f['id'] for f in figures})}  → 補 {FIGURES.relative_to(ROOT)}")
    songs = [dict(lyrics[f['id']], **f) for f in figures]
    songs.sort(key=lambda s: ALBUMS.index(s['album']) if s['album'] in ALBUMS else len(ALBUMS))
    for i, s in enumerate(songs):
        if len(s['stars']) != len(s['lines']):
            sys.exit(f"{s['title']}: {len(s['lines'])} 句, 小物上有 {len(s['stars'])} 顆星  → 改 {FIGURES.relative_to(ROOT)}")
        s['fig'] = [i % PER_ROW * CELL, i // PER_ROW * CELL, s['w'], s['h']]
    lines = [(s, ln) for s in songs for ln in s['lines']]
    count = np.array([ln['n'] for _, ln in lines])

    vec = json.loads(VECTORS.read_text(encoding='utf-8'))
    row = {(song, key(ja)): i for i, (song, ja) in enumerate(vec['lines'])}
    miss = [ln['ja'] for s, ln in lines if (s['id'], key(ln['ja'])) not in row]
    if miss:
        sys.exit(f'{len(miss)} 句沒有向量: {"、".join(miss[:5])}  → 先跑 scripts/embed_star_map.py')
    V = np.array(vec['vectors'], float)[[row[s['id'], key(ln['ja'])] for s, ln in lines]]

    at, gathered, gap = place_figures(songs)
    opening = next(i for i, (_, ln) in enumerate(lines) if ln['ja'] == OPENING)
    spread, main, dark = scatter(V, gathered, count, opening)
    ra = (np.degrees(np.arctan2(spread[:, 1], spread[:, 0])) % 360).round(2) % 360   # 取餘數以後才四捨五入, 不然會多出一長串小數
    dec = np.degrees(np.arcsin(np.clip(spread[:, 2], -1, 1))).round(2)
    mag = np.minimum(count, 5)
    mag[main] = np.clip(mag[main] + 1, 3, 5)       # 每一團有一顆亮的

    out, k = [], 0
    for s in songs:
        rows = []
        for ln, star in zip(s['lines'], s['stars']):
            rows.append([ln['idx'], ln['ja'], ln['zh'], ln['n'], int(mag[k]), float(ra[k]), float(dec[k]), *star])
            k += 1
        out.append(dict(id=s['id'], title=s['title'], album=s['album'], object=s['object'], fig=s['fig'], small=s['small'],
                        at=[round(at[s['id']][0], 3), at[s['id']][1]], lines=rows))
    data = dict(cols=COLS, songs=out, echo=read_echo(songs))
    OUT_IMG.mkdir(parents=True, exist_ok=True)
    draw_figures(songs)
    draw_milky_way()
    write_outputs(data)
    print(f"✓ {len(songs)} 首、{len(lines)} 句、{len(main)} 團、呼應 {len(data['echo'])} 條; "
          f'團和團最近差 {dark:.1f} 度, 小物和小物最近差 {gap:.1f} 度')
    print('  → 跑 scripts/validate_star_map.py 看排得好不好')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description='歌詞星圖的資料、圖、頁面')
    ap.add_argument('--text', action='store_true', help='只把歌詞和翻譯換成最新的, 位置不動')
    ap.add_argument('--figures', action='store_true', help='只換小物的圖和星在小物上的位置')
    args = ap.parse_args()
    update_text() if args.text else update_figures() if args.figures else build()
