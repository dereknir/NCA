#!/usr/bin/env python3
"""
clean_shorts.py — raw yt-dlp JSONL → 精簡 nishina_shorts.json

從 yt-dlp --dump-json 的每行大物件中抽取 site 需要的欄位:
  id / title / url / view_count / thumbnail / playlist_index

YouTube 偶爾會少回傳一批影片 (2026-12-09 一次少了 50 支, 下一次又全部回來)。
只憑一次沒出現就刪掉, 待審清單、衍生檔會跟著少一批, 日報下一次還會把它們當成「新增」。
所以: 上一份清單裡有、這次沒出現的影片先沿用舊資料, 連續 KEEP_RUNS 次都沒出現才真的拿掉
(次數記在 meta.missing; 真的被刪除 / 轉私人的影片幾天後會自己消失)。
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
IN_FILE = ROOT / 'data' / 'nishina_shorts_raw.jsonl'
OUT_FILE = ROOT / 'data' / 'nishina_shorts.json'
KEEP_RUNS = 5   # 連續幾次沒出現才當成真的不見了


def merge_missing(prev_items, new_items, prev_missing, keep_runs=KEEP_RUNS):
    """把上一份清單裡有、這次沒回傳的影片補回來。

    回傳 (合併後的清單, {id: 連續沒出現次數}, 這次真的拿掉的 id)。
    這次有回傳的影片次數歸零; 沒回傳的 +1, 到 keep_runs 就拿掉。
    """
    seen = {s['id'] for s in new_items}
    merged, missing, dropped = list(new_items), {}, []
    for s in prev_items:
        if s['id'] in seen:
            continue
        n = int(prev_missing.get(s['id'], 0)) + 1
        if n >= keep_runs:
            dropped.append(s['id'])
        else:
            missing[s['id']] = n
            merged.append(s)
    return merged, missing, dropped


def main():
    if not IN_FILE.exists():
        print(f'error: {IN_FILE.relative_to(ROOT)} 不存在, 先跑 scrape 步驟', file=sys.stderr)
        sys.exit(1)

    items, first = [], None
    with open(IN_FILE, encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            if first is None:
                first = r
            items.append({
                'id': r.get('id'),
                'title': r.get('title', ''),
                'url': r.get('webpage_url') or r.get('url'),
                'view_count': r.get('view_count'),
                'thumbnail': (r.get('thumbnails') or [{}])[0].get('url'),
                'playlist_index': r.get('playlist_index'),
            })

    prev = json.loads(OUT_FILE.read_text(encoding='utf-8')) if OUT_FILE.exists() else {}
    scraped = len(items)
    items, missing, dropped = merge_missing(prev.get('shorts', []), items, (prev.get('meta') or {}).get('missing', {}))

    meta = {
        'channel': (first or {}).get('playlist_channel', ''),
        'channel_id': (first or {}).get('playlist_channel_id', ''),
        'channel_url': (first or {}).get('playlist_webpage_url', ''),
        'total_count': len(items),
        'scraped_count': scraped,          # 這次 YouTube 實際回傳幾支
        'missing': missing,                # 這次沒出現、先沿用舊資料的影片: {id: 連續幾次沒出現}
        'scraped_at_epoch': (first or {}).get('epoch', 0),
    }

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(
        json.dumps({'meta': meta, 'shorts': items}, ensure_ascii=False, indent=2),
        encoding='utf-8'
    )
    print(f'✓ {OUT_FILE.relative_to(ROOT)} — {len(items)} shorts (這次回傳 {scraped} 支'
          + (f', 沿用舊資料 {len(missing)} 支' if missing else '')
          + (f', 連續 {KEEP_RUNS} 次沒出現拿掉 {len(dropped)} 支' if dropped else '') + ')')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
