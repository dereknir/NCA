"""tl-final.json → data/full_live_timeline.json (網站用; scripts/build_full_live.py 併進 src/data/full_live.json 的 tl)

每首: base = 算的時候 basePlan 的每一段 [影片, 第幾句, 到第幾句] (網站現在的排法對不上就不採用);
      segs = 接好的段落 {v, s, e, b: [base 第幾段, 到第幾段] | f: intro / inter / outro, x: 跟上一段重疊幾秒};
      src  = 補段用到、但不在那首歌 shorts 裡的影片 (long-meta.json)
s / e 已經含了交叉淡化要多播的頭尾 (各半個 x)。p = 兩邊都沒有聲音的小洞 (0.6 秒內): 上一段播完先空這麼久再進。
寫完接著跑 tl_loud.py: 每支影片的音量是另一份資料 (data/full_live_loudness.json), 段落裡不放。

    python tl_export.py
"""
import json
from pathlib import Path
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
final = json.load(open(HERE / 'tl-final.json'))
meta = {k: v for k, v in json.load(open(HERE / 'long-meta.json')).items() if not k.startswith('_')}
fl = {s['id']: s for s in json.load(open(ROOT / 'src' / 'data' / 'full_live.json'))['songs']}
ROLE = {'前奏': 'intro', '間奏': 'inter', '尾奏': 'outro'}
r3 = lambda x: round(float(x), 2)
out = {}
for sid, x in final.items():
    have = {s['v'] for s in fl[sid]['shorts']}
    segs = []; src = {}
    S = x['segs']
    for i, e in enumerate(S):
        pad = e.get('pad', 0.0) if i else 0.0
        npad = S[i + 1].get('pad', 0.0) if i < len(S) - 1 else 0.0
        g = {'v': e['v'], 's': r3(max(0.0, e['start'] - pad)), 'e': r3(e['end'] + npad)}
        if e['role'] == '歌': g['b'] = [e['b'], e['b']]
        else: g['f'] = ROLE[e['role']]
        if i and e.get('ov', 0) > 0 and not e.get('pause'): g['x'] = r3(e['ov'])
        if i and e.get('pause', 0) >= 0.05: g['p'] = r3(e['pause'])
        segs.append(g)
        if e['v'] not in have:
            if e['v'] not in meta: raise SystemExit(f"long-meta.json 少了 {e['v']} ({x['title']})")
            src[e['v']] = meta[e['v']]
    out[sid] = {'base': x['base'], 'segs': segs, **({'src': src} if src else {})}
doc = "照原版時間軸接好的完整 Live (scripts/experiments/live_timeline/tl_export.py 產生, 不要手改)。src/lib/fullLive.ts 的 plan() 在 base 跟現在的排法一樣時採用; 欄位說明見那邊的 FLTimeline。"
lines = ['{', f'  "_doc": {json.dumps(doc, ensure_ascii=False)},', '  "songs": {']
ids = sorted(out)
for k, sid in enumerate(ids):
    s = out[sid]
    lines.append(f'    {json.dumps(sid)}: {{')
    lines.append(f'      "base": {json.dumps(s["base"], ensure_ascii=False, separators=(",", ":"))},')
    lines.append('      "segs": [')
    lines += [f'        {json.dumps(g, ensure_ascii=False, separators=(",", ":"))}{"," if j < len(s["segs"]) - 1 else ""}' for j, g in enumerate(s['segs'])]
    lines.append('      ]' + (',' if s.get('src') else ''))
    if s.get('src'): lines.append(f'      "src": {json.dumps(s["src"], ensure_ascii=False)}')
    lines.append('    }' + (',' if k < len(ids) - 1 else ''))
lines += ['  }', '}']
(ROOT / 'data' / 'full_live_timeline.json').write_text('\n'.join(lines) + '\n', encoding='utf-8')
json.loads((ROOT / 'data' / 'full_live_timeline.json').read_text(encoding='utf-8'))
print(f"✓ data/full_live_timeline.json: {len(out)} 首, {sum(len(s['segs']) for s in out.values())} 段")
# 每支影片的音量 (data/full_live_loudness.json): 新排進來的影片還沒量過的, 在這裡補量, 不用另外記得跑
import tl_loud
tl_loud.update()
