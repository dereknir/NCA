#!/usr/bin/env python3
"""
full_live_cues.py — 完整 Live 的歌詞時間: 每一句實際開口的秒數 → data/full_live_cues.json

為什麼要: 歌詞亮在哪一秒, 原本跟切點用同一份時間 — 標註, 或 full_live_vocals.py 在標註附近找到的起音。
標註多半落在開口前 0.1–0.2 秒, 機器標的偏更多 (差到三秒多的都有); 在它附近找起音, 標註偏了就跟著偏、或鎖到隔壁的起音。
拿整份量過: 量得到的 532 句裡, 歌詞跟開口差超過 0.3 秒的 110 句, 九成是早亮, 其中 89 句錯在這份時間本身。
切點要跟著標註走 (排法是照標註排的), 歌詞不用。所以歌詞時間另外量, 不看標註在哪:
  現場  這支影片的人聲軌 (Demucs) 跟羅馬拼音歌詞做 MMS 強制對齊, 再對到人聲音量上換氣後的起音
  原版  錄音室版的人聲軌同樣量一次, 照 experiments/live_timeline/studio-map.json 的對位 (伴奏對拍) 換到這支影片的秒數
兩條路不共用資料 (一邊是現場的人聲, 一邊是錄音室版的人聲 + 伴奏)。兩邊都量得到的句子, 86% 差在 0.15 秒內。

哪些句子寫進去 (pick()), 其餘不寫, 網站照舊用標註那一份:
  兩邊一致 (差 0.35 秒內)                                  → 現場量到的
  兩邊不一致, 其中一邊跟網站現在的時間一致 (0.3 秒內)      → 一致的那一邊
  現場對不出來, 原版換算過來的位置在現場剛好有一個起音      → 那個起音
  只有現場 (這支沒有對位), 對齊和音量兩種看法一致           → 離網站現在的時間 0.6 秒內才寫: 只有一條路, 差太多的不敢信
量到了也不寫的 (barred()): 數字開頭的句子。對齊用的羅馬拼音沒有數字, 量到的是數字後面那個字, 整句會晚亮。
還有 SKIP 裡一句一句列的: 用另一種方法找起音 (頻譜起伏, 不經過對齊) 對過, 量到的比網站原來的時間還不準。
兩條路用同一個模型、同一份羅馬拼音, 會一起錯, 所以「兩邊一致」擋不掉這些。

量的是 plan() 排出來、實際會播的段落: 一段一段對齊, 範圍是那一段的頭尾各多一點。

另外量「換手之後前一句還唱多久」(keep): 換到下一段的時候前一句的尾音還沒收, 由下一段的影片接著唱 (下一段是補的間奏 / 尾奏也一樣)。
歌詞要是跟著段落一起換, 人還在唱、那一句就熄了。上一段的人聲到交棒那一刻都沒停、下一段從切入點起也一路有聲,
就記下它唱到幾秒, 播放器讓前一句亮到那時候。只看人聲的音量, 分不出接著唱的是不是同一個字; 兩段在接點是對過拍的同一個位置, 所以當成是。
這一項跟著切點走, 排法變了要重跑。

每支影片存:
  on:   [[句, 開口秒數, 量的時候這一句的標註], …]   標註後來改過的句子 build_full_live.py 不採用 (聲音可能已經不是那一句), 重跑才更新
  keep: [[前一句, 這一段的切入點, 前一句唱到幾秒], …]   切入點跟現在的排法對不上的 fullLive.ts 不採用

人聲軌跟 full_live_vocals.py 共用快取 (nca-vocal-cache); 對齊的結果也放在那裡 (cues/), 重跑不用再對一次。
預設只用本機有的音檔 (--fetch 才下載)。缺音檔的段落不重算, 檔案裡原有的句子和 keep 照留, 沒有的不寫;
原版缺音檔的話整首都少一條路, 判斷會跟著變, 所以那一首全部照留。一句都沒量到就不寫檔, 結束代碼 1。環境跟 full_live_vocals.py 同一個:
    .venv-vocals/Scripts/python -X utf8 scripts/full_live_cues.py [--songs nishina-u-plus,...] [--force] [--fetch]
    python scripts/build_full_live.py
"""
import argparse
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / 'experiments' / 'live_timeline'))
import full_live_vocals as V  # noqa: E402  (人聲軌快取 / 羅馬拼音 / MMS 模型共用)
import tmap  # noqa: E402  (影片秒數 ↔ 原版秒數)

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'full_live_cues.json'
STUDIO_MAP = ROOT / 'scripts' / 'experiments' / 'live_timeline' / 'studio-map.json'
RAW = V.CACHE / 'cues'          # 對齊和起音的原始結果, 一首歌一個檔

AGREE = 0.35      # 現場和原版差在這以內算一致
SITE_TOL = 0.3    # 跟網站現在的時間差在這以內算一致
ALONE_MAX = 0.6   # 只有現場一條路: 最多離網站現在的時間這麼遠
PAD = 8.0         # 長片: 這首歌用到的範圍前後多分離幾秒
# 量到了也不寫的句子: (歌, 影片, 第幾句 (0 起算)) → 哪裡量錯。拿掉之前要用這支腳本以外的方法對過起音
LATE = '第一個短音節沒算到, 量到第二個音節: 太晚'
EARLY = '落在前一句的尾巴或換氣上: 太早'
UNSURE = '對齊用不了, 只有原版換算的位置; 現場那裡是一小段零碎的聲音: 太早'
SKIP = {
    ('nishina-1999', '-lh3w-Ga-eU', 4): LATE,                    # 吹き消した蝋の灯火
    ('nishina-1999', 'fbO_LaVBwEk', 6): EARLY,                   # うれしいと時々かなしい
    ('nishina-bugs', 'olx_iPtT8g8', 1): LATE,                    # 人の痛みなど誰も知らずに
    ('nishina-centi', 'z4Uv7jnAM1k', 18): LATE,                  # 今 Ride on
    ('nishina-cranberry-jam', 'jLkFCbubHBs', 3): LATE,           # フラッシュで目を眩ませて
    ('nishina-cranberry-jam', 'jLkFCbubHBs', 8): EARLY,          # つまりもクソもない
    ('nishina-cranberry-jam', 'fErwsGkLAno', 28): EARLY,         # Goodmorning boring groggy
    ('nishina-darling', 'AX3BoL7yXqM', 27): EARLY,               # ごめんね これしかできなくって
    ('nishina-haru-ichiban', 'tVP-zhXR37o', 22): LATE,           # 好きだった
    ('nishina-heavy-smoke', 'DwosH0yJrwY', 23): EARLY,           # 貴方以上に身体を蝕め
    ('nishina-heavy-smoke', 'DwosH0yJrwY', 25): EARLY,           # 掴もうとしたら消えちゃう
    ('nishina-heavy-smoke', 'fTqOzhiUQ9A', 19): EARLY,           # 口寂しいならば
    ('nishina-its-a-piece-of-cake', 'eh328F2NYdc', 1): EARLY,    # 控えめな
    ('nishina-its-a-piece-of-cake', 'OXH0e7biFaM', 12): LATE,    # いつか有り余るほど
    ('nishina-its-a-piece-of-cake', 'szHj8or2uvk', 27): EARLY,   # 音楽なんかなくて
    ('nishina-kedamono-no-friends', 'DoaQAZ53Em4', 6): LATE,     # ダンスパーティーが始まる
    ('nishina-seiran-yuuei', 'SKOITeZKDcI', 4): EARLY,           # 飛び込めばあふれる笑い声
    ('nishina-tokyo-marble', 'rSZR2WQmgt4', 34): LATE,           # 夏の匂い
    ('nishina-toumei-na-kuro', 'LJD5uIE8ZVw', 5): LATE,          # 微笑みながら踊るから
    ('nishina-u-plus', 'b3Fxtm51Hos', 11): UNSURE,               # 誰もが幻を信じてやまない
    ('nishina-yoru-ni-natte', '8KNH29nOw7k', 7): EARLY,          # 今宵は偃月重なり合った
    ('nishina-yoru-ni-natte', 'bTgjvzFSkCU', 26): EARLY,         # 二人は天使
}
KEEP_MIN = 0.2    # 換手後前一句至少還唱這麼久才記 (再短聽不出來)
DOC = ('完整 Live 的歌詞時間, scripts/full_live_cues.py 量的 (做法和取捨寫在那支腳本開頭), scripts/build_full_live.py 讀。'
       'songs[歌][影片].on = [[句, 開口秒數, 量的時候這一句的標註]]: 歌詞亮起用的時間; 沒列的句子照舊用標註。'
       'keep = [[前一句, 這一段的切入點, 前一句唱到幾秒]]: 換手之後前一句的尾音由這支影片接著唱到那時候。')

# 排法: 實際要播的 (plan(), 含補段); 每句「網站現在的時間」用的是沒有這份資料時的規則, 不然重跑會拿自己上一次的結果當參考
PLAN_JS = r"""
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const root = process.argv[1];
const { plan, summary } = await import(pathToFileURL(root + '/src/lib/fullLive.ts').href);
const out = [];
for (const song of JSON.parse(readFileSync(root + '/src/data/full_live.json', 'utf8')).songs) {
  const s = { ...song, keep: undefined, shorts: song.shorts.map(({ lc, ...x }) => x) };
  if (!summary(s).complete) continue;
  out.push({ id: s.id, lines: s.lines.map(l => l.ja),
    shorts: s.shorts.map(x => ({ v: x.v, long: !!x.long, am: x.am })),
    segs: plan(s).map(g => ({ v: g.v, from: g.from, to: g.to, start: g.start, end: g.end, fill: g.fill ?? null, xf: g.xf ?? 0, cues: g.cues })) });
}
process.stdout.write(JSON.stringify(out));
"""


def plan_songs(only):
    r = subprocess.run(['node', '--input-type=module', '-e', PLAN_JS, str(ROOT).replace('\\', '/')], capture_output=True, check=True)
    return [s for s in json.loads(r.stdout.decode('utf-8')) if not only or s['id'] in only]


# ---------- 人聲軌 ----------
def audio_of(v, audio_dir, fetch):
    for d in (audio_dir, audio_dir / 'long', audio_dir / 'ref'):
        hits = [p for p in d.glob(v + '.*') if p.suffix != '.part'] if d.exists() else []
        if hits:
            return hits[0]
    return V.AA.download(v, audio_dir) if fetch else None


def stem_of(v, window, audio_dir, fetch):
    """→ (16 kHz 人聲軌, 起點秒數) 或 None (沒有音檔)。整支分離過的優先, 不然用 window 那一塊 (長片)"""
    whole = V._key(Path(v), None, '_stem16')
    if whole.exists():
        return np.load(whole).astype(np.float32), 0.0
    if not V._key(Path(v), window, '_stem16').exists():
        src = audio_of(v, audio_dir, fetch)
        if not src:
            return None
        return V.stem16(src, window)
    return np.load(V._key(Path(v), window, '_stem16')).astype(np.float32), (max(0.0, window[0]) if window else 0.0)


def voiced_runs(y, y0):
    """→ ([(起, 迄)] 有在唱的區間 (秒), 人聲軌結束的秒數)。門檻跟 full_live_vocals.py 一樣, 音量直接從 16 kHz 人聲軌算"""
    hop = 16000 // V.FPS
    n = len(y) // hop
    db = 20 * np.log10(np.sqrt((y[:n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-6)
    db -= np.percentile(db, 95)
    R = [(y0 + a / V.FPS, y0 + b / V.FPS) for a, b in V.runs(db > V.VOICED_DB) if (b - a) / V.FPS >= V.MIN_RUN]
    return R, y0 + n / V.FPS


# ---------- MMS 強制對齊: 只看歌詞文字 ----------
def emissions(seg):
    """長的片段分 30 秒一塊 (前後各多 1 秒) 過模型再接起來, 不然記憶體不夠"""
    import torch
    fa = V._mms()[0]
    CH, OV = 30 * 16000, 16000
    if len(seg) <= CH + 2 * OV:
        with torch.inference_mode():
            return fa(torch.tensor(seg)[None])[0][0]
    outs, i = [], 0
    while i < len(seg):
        a, b = max(0, i - OV), min(len(seg), i + CH + OV)
        with torch.inference_mode():
            em = fa(torch.tensor(seg[a:b])[None])[0][0]
        fr = em.shape[0] / (b - a)
        outs.append(em[int(round((i - a) * fr)):int(round((min(len(seg), i + CH) - a) * fr))])
        i += CH
    return torch.cat(outs)


def align(y, y0, t0, t1, lines_ja, ks):
    """t0–t1 秒對齊第 ks 句 → {句: [開始, 結束, 平均分數, [[每個字的開始, 分數], …]]}; 句子前後用 * 吸收歌詞以外的聲音"""
    import torch
    from torchaudio.functional import forced_align, merge_tokens
    D = V._mms()[1]
    a, b = max(0, int((t0 - y0) * 16000)), max(0, int((t1 - y0) * 16000))
    seg, t0 = y[a:b], y0 + a / 16000
    words, owner = ['*'], [None]
    for k in ks:
        rw = V.roman(lines_ja[k])
        words += rw + ['*']
        owner += [k] * len(rw) + [None]
    if len(seg) < 16000 or len(words) < 3:
        return {}
    em = emissions(seg)[None]
    toks = [[D[c] for c in wd] for wd in words]
    flat = [t for wd in toks for t in wd]
    if em.shape[1] < len(flat) * 2:
        return {}
    ali, sc = forced_align(em, torch.tensor([flat], dtype=torch.int32), blank=0)
    spans = merge_tokens(ali[0], sc[0].exp())
    sec = len(seg) / em.shape[1] / 16000
    res, i = {}, 0
    for wd, k in zip(toks, owner):
        sp = spans[i:i + len(wd)]
        i += len(wd)
        if k is None or not sp:
            continue
        r = res.setdefault(k, [t0 + sp[0].start * sec, 0.0, [], []])
        r[1] = t0 + sp[-1].end * sec
        r[2] += [s.score for s in sp]
        r[3].append([round(t0 + sp[0].start * sec, 2), round(float(np.mean([s.score for s in sp])), 2)])
    return {str(k): [round(a_, 2), round(b_, 2), round(float(np.mean(c)), 3), w] for k, (a_, b_, c, w) in res.items()}


def measure(v, window, t0, t1, lines_ja, ks, audio_dir, fetch):
    """一段影片的原始量測 → {clip: [人聲軌起, 迄], runs: [[起, 迄]], mms: {句: …}} 或 None (沒有音檔)"""
    st = stem_of(v, window, audio_dir, fetch)
    if st is None:
        return None
    y, y0 = st
    R, clip_end = voiced_runs(y, y0)
    lo, hi = (y0, clip_end) if t0 is None else (t0 - 3.0, t1 + 3.0)
    m = {'clip': [round(y0, 2), round(clip_end, 2)], 'runs': [[round(a, 2), round(b, 2)] for a, b in R if b > lo and a < hi]}
    if ks:
        a0, a1 = (y0, clip_end) if t0 is None else (max(y0, t0 - 1.0), min(clip_end, t1 + 1.5))
        m['mms'] = align(y, y0, a0, a1, lines_ja, ks)
    return m


# ---------- 一句的起音 ----------
def run_starts(m):
    """→ [(起音, 前面空多久, 這一口氣唱到哪)]"""
    R, c0 = m['runs'], m['clip'][0]
    return [(a, a - (R[i - 1][1] if i else c0), b) for i, (a, b) in enumerate(R)]


def onset(m, l, refs=()):
    """現場 (或原版) 這一句的起音 → {t, conf, end, sc}
    conf A = 對齊的句頭 0.25 秒內有換氣後的起音 (兩種看法一致) / B = 只有一種 / C = 對齊用不了, 靠 refs (網站的時間) 附近的起音"""
    mm = m.get('mms', {}).get(str(l))
    S = run_starts(m)
    out = {'t': None, 'conf': None, 'end': mm[1] if mm else None, 'sc': mm[2] if mm else None}
    words = mm[3] if mm else []

    def near(t, tol, mingap=0.05):
        c = [(abs(a - t), a) for a, g, _ in S if abs(a - t) <= tol and g >= mingap]
        return min(c)[1] if c else None
    if mm and mm[2] >= 0.2 and words and words[0][1] >= 0.15:        # 整句和第一個字的分數都夠
        e = near(mm[0], 0.25)
        out.update(t=mm[0] if e is None else e, conf='B' if e is None else 'A')     # 沒有換氣 (連唱): 只能信對齊
        return out
    good = [w for w in words if w[1] >= 0.4]
    if mm and mm[2] >= 0.2 and good:      # 第一個字不穩、後面的字穩: 句頭到第一個穩的字之間只有一個起音就是它
        c = [a for a, g, _ in S if mm[0] - 0.3 <= a <= good[0][0] + 0.05 and g >= 0.1]
        if len(c) == 1:
            out.update(t=c[0], conf='B')
            return out
    for ref in refs:
        e = None if ref is None else near(ref, 0.3, 0.15)
        if e is not None:
            out.update(t=e, conf='C')
            return out
    return out


_norm = lambda s: re.sub(r'[\s　、。,.!?！？()（）「」]', '', unicodedata.normalize('NFKC', s)).lower()  # noqa: E731


class Studio:
    """原版每一句的起音, 換算到某支影片的秒數"""

    def __init__(self, song, d, ref_m):
        self.song, self.d, self.maps = song, d, {}
        self.slope = tmap.song_slope(d['clips'])
        self.on = {}
        for l in range(len(song['lines'])):
            e = onset(ref_m, l) if ref_m else {'t': None}
            if e['t'] is not None and e['conf'] in ('A', 'B'):
                self.on[l] = e['t']
        self.same = {}                       # 歌詞一樣的句子 (副歌): 這支影片唱的可能是另一次
        for l, t in enumerate(song['lines']):
            self.same.setdefault(_norm(t), []).append(l)

    def at(self, v, l, near):
        """原版第 l 句 (或歌詞一樣的別句) 的起音在影片 v 的第幾秒, 取離 near 最近的; 對不到 → None"""
        if v not in self.maps:
            c = self.d['clips'].get(v)
            self.maps[v] = None if c is None else tmap.build(c, self.slope)
        m = self.maps[v]
        if m is None:
            return None
        if v == self.d['ref']:
            return self.on.get(l)
        ct, st, _ = m
        best = None
        for k in self.same[_norm(self.song['lines'][l])]:
            so = self.on.get(k)
            if so is None or so < st[0] - 3 or so > st[-1] + 3:
                continue
            t = float(ct[0] - (st[0] - so)) if so < st[0] else float(ct[-1] + (so - st[-1])) if so > st[-1] else float(np.interp(so, st, ct))
            if best is None or abs(t - near) < abs(best - near):
                best = t
        return best


def pick(m, l, cue, anchor, b):
    """這一句寫不寫、寫哪個秒數 → (秒 | None, 為什麼)。cue = 網站現在的時間, anchor = 標註, b = 原版換算過來的"""
    refs = [x for x in (cue, anchor) if x is not None]
    e = onset(m, l, refs) if m else {'t': None, 'conf': None}
    a, S = e['t'], run_starts(m) if m else []

    def env_near(t, tol=0.25):
        c = [(abs(x - t), x) for x, gap, _ in S if abs(x - t) <= tol and gap >= 0.05]
        return min(c)[1] if c else None
    site = lambda t: any(abs(t - x) <= SITE_TOL for x in refs)  # noqa: E731
    if a is not None and b is not None:
        if abs(a - b) <= AGREE:
            return a, '現場和原版一致'
        if site(a):
            return a, '現場和網站的時間一致'
        if site(b):
            x = env_near(b)
            if x is None:
                x = env_near(min(refs, key=lambda r: abs(r - b)))
            return (b if x is None else x), '原版和網站的時間一致'
        return None, '三邊都不一致'
    if a is not None:
        if e['conf'] != 'A':
            return None, '只有現場, 把握不夠'
        return (a, '只有現場') if abs(a - cue) <= ALONE_MAX else (None, '只有現場, 離網站的時間太遠')
    if b is not None:
        x = env_near(b)
        if x is not None:
            return x, '原版的位置在現場有起音'
    return None, '量不到'


def barred(sid, v, l, ja):
    """量到了也不寫的句子 → 為什麼 | None"""
    if re.match(r'\W*\d', unicodedata.normalize('NFKC', ja)):      # 半形、全形都算; 漢數字有讀音, 不算
        return '數字開頭, 量到的是數字後面'
    return SKIP.get((sid, v, l))


def kept(prev, pm, nx, nm, first_on):
    """換手之後前一句 (prev 的最後一句) 還由下一段 nx 唱到幾秒 → 秒 | None
    pm / nm = 兩段的原始量測; first_on = 下一段第一句的起音 (補段是 None): 尾音算到它之前"""
    if prev['fill'] or not pm or not nm:
        return None
    mm = pm.get('mms', {}).get(str(prev['to']))
    if not mm or mm[2] < 0.2:
        return None
    sung = mm[1]                                             # 對齊的句尾沿著人聲延到換氣
    for a, _, b in run_starts(pm):
        if a <= sung + 0.15 and b > sung:
            sung = b
    # 交棒前就唱完了。影片最後零點幾秒的人聲常常量不到 (片尾淡出, 影片實際也比資料短一點): 差 0.25 秒內都算唱到交棒
    if sung < prev['end'] - nx['xf'] - 0.25:
        return None
    s0, until = nx['start'], None
    for a, _, b in run_starts(nm):
        if a <= s0 + 0.12 and b > s0 + 0.05:
            until = b
    if until is None:
        return None
    if first_on is not None:
        until = min(until, first_on - 0.05)
    return round(until, 2) if until - s0 >= KEEP_MIN else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--songs', default='', help='只量這幾首 (逗號分隔歌曲 id)')
    ap.add_argument('--force', action='store_true', help='對齊的結果不用快取裡的, 重量 (缺音檔的還是用快取裡的)')
    ap.add_argument('--fetch', action='store_true', help='本機沒有的音檔就下載 (預設不下載, 那幾句照留檔案裡原有的)')
    ap.add_argument('--audio-dir', default=str(V.AA.DEFAULT_AUDIO))
    args = ap.parse_args()
    audio_dir = Path(args.audio_dir)
    only = {x for x in args.songs.split(',') if x}
    smap = json.loads(STUDIO_MAP.read_text(encoding='utf-8'))
    data = json.loads(OUT.read_text(encoding='utf-8')).get('songs', {}) if OUT.exists() else {}
    RAW.mkdir(parents=True, exist_ok=True)
    missing, total, wrote, measured = [], 0, 0, 0
    for s in plan_songs(only):
        sid, segs, lines = s['id'], s['segs'], s['lines']
        rawf = RAW / f'{sid}.json'
        raw = json.loads(rawf.read_text(encoding='utf-8')) if rawf.exists() else {}
        again = set(raw) if args.force else set()            # 要重量的; 沒有音檔的量不了, 留著快取裡的

        def cached(key, fn):
            if key not in raw or key in again:
                again.discard(key)
                m = fn()
                if m is None:
                    return raw.get(key)
                raw[key] = m
                rawf.write_text(json.dumps(raw, ensure_ascii=False), encoding='utf-8')
            return raw[key]
        d = smap.get(sid)
        ref_m = cached(f"ref|{d['ref']}", lambda: measure(d['ref'], None, None, None, lines, list(range(len(lines))), audio_dir, args.fetch)) if d else None
        if d and ref_m is None:
            missing.append(f"{sid} 原版 {d['ref']}")
        studio = Studio(s, d, ref_m) if d else None
        span = {}                                            # 長片: 這首歌用到的範圍
        for g in segs:
            a, b = span.get(g['v'], (1e9, -1e9))
            span[g['v']] = (min(a, g['start']), max(b, g['end']))
        short = {x['v'] for x in s['shorts'] if not x['long']}
        am = {}
        for x in s['shorts']:
            am.setdefault(x['v'], {}).update(dict(x['am']))
        M = []
        for g in segs:
            v = g['v']
            win = None if v in short else (round(span[v][0] - PAD, 1), round(span[v][1] + PAD, 1))
            ks = [] if g['fill'] else list(range(g['from'], g['to'] + 1))
            m = cached(f"{v}|{g['start']:.2f}|{g['end']:.2f}|{g['from']}-{g['to']}",
                       lambda: measure(v, win, g['start'], g['end'], lines, ks, audio_dir, args.fetch))
            if m is None and f'{sid} {v}' not in missing:
                missing.append(f'{sid} {v}')
            M.append(m)
        old = data.get(sid, {})                              # 檔案裡原有的: 缺音檔的段落照留
        whole = [m is not None and not (d and ref_m is None) for m in M]
        res, why, first = {}, {}, {}
        for g, m, ok in zip(segs, M, whole):
            had = {o[0]: o for o in old.get(g['v'], {}).get('on', [])}
            for l, cue in g['cues']:
                total += 1
                if ok:
                    a = am.get(g['v'], {}).get(l)
                    b = studio.at(g['v'], l, cue) if studio else None
                    t, w = pick(m, l, cue, a, b)
                    measured += t is not None
                else:
                    _, t, a = had.get(l, (l, None, None))    # 標註也照原有的: 之後改過的話 build_full_live.py 才認得出來
                    w = '缺音檔, 沒量' if t is None else '缺音檔, 照留原有的'
                no = barred(sid, g['v'], l, lines[l])
                if t is not None and no:
                    print(f"[cues] {sid} {g['v']} 第 {l + 1} 句不寫 ({no}): {round(t, 2)}, 照舊 {cue}", flush=True)
                    t, w = None, no
                why[w] = why.get(w, 0) + 1
                if t is not None and a is not None:          # 沒有標註的句子不寫 (build_full_live.py 靠標註認這一句還是不是原來那一句)
                    res.setdefault(g['v'], {}).setdefault('on', []).append([l, round(t, 2), a])
                    wrote += 1
                if l == g['from']:
                    first[id(g)] = t if t is not None else cue   # 量不到: 用網站的時間封頂, 不把那一句自己的歌聲算成尾巴
        for i in range(1, len(segs)):
            p, g = segs[i - 1], segs[i]
            if whole[i - 1] and whole[i]:
                u = kept(p, M[i - 1], g, M[i], first.get(id(g)))
            else:
                u = next((x[2] for x in old.get(g['v'], {}).get('keep', []) if x[0] == p['to'] and abs(x[1] - g['start']) <= 0.05), None)
            if u is not None:
                res.setdefault(g['v'], {}).setdefault('keep', []).append([p['to'], g['start'], u])
        for x in res.values():
            x.get('on', []).sort()
        data[sid] = {v: res[v] for v in sorted(res)}
        n_on = sum(len(x.get('on', [])) for x in res.values())
        n_keep = sum(len(x.get('keep', [])) for x in res.values())
        print(f"[cues] {sid}: {n_on}/{sum(len(g['cues']) for g in segs)} 句, 換手留著 {n_keep} 處  {why}", flush=True)
    for x in missing:
        print(f'[cues] 沒有音檔, 沒量: {x}', flush=True)
    if not measured:
        print(f'[cues] 一句都沒量到, 不寫檔: {OUT.name} 維持原樣', flush=True)
        return 1
    OUT.write_text(json.dumps({'_doc': DOC, 'songs': {k: data[k] for k in sorted(data)}}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'[cues] 寫了 {wrote}/{total} 句 → {OUT.name}', flush=True)
    return 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
