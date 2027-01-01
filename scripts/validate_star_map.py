#!/usr/bin/env python3
"""
validate_star_map.py — 星圖重排之後的驗收
檢查格式、星有沒有落在小物上、天上會不會太擠, 並抽 5 句列出天上離它最近的句子供目檢 (要意思相近)。
每一句是不是最新的歌詞由 check_sync.py 檢查。

用法: python scripts/validate_star_map.py      (要 numpy、pillow; exit 0 = 沒有問題)
"""
import json
import sys

import numpy as np
from PIL import Image

from build_star_map import COLS, OPENING, OUT_IMG, OUT_JSON, SOUTH, STEP, VECTORS, key, sky

data = json.loads(OUT_JSON.read_text(encoding='utf-8'))
sheet = np.array(Image.open(OUT_IMG / 'figures.webp').convert('L'))
rows = [dict(zip(COLS, ln), song=s['id'], title=s['title']) for s in data['songs'] for ln in s['lines']]
bad = []

if data['cols'] != COLS or any(len(ln) != len(COLS) for s in data['songs'] for ln in s['lines']):
    sys.exit('✗ 欄位不對')
if not set(np.unique(sheet)) <= {STEP * i for i in range(9)}:
    bad.append('小物的圖有八階以外的灰')
if any(not 1 <= r['mag'] <= 5 or not 0 <= r['ra'] < 360 or r['dec'] < SOUTH for r in rows):
    bad.append('亮度或位置超出範圍')
for a, b, mark_a, mark_b in data['echo']:
    if mark_a not in rows[a]['ja'] or mark_b not in rows[b]['ja'] or rows[a]['song'] == rows[b]['song']:
        bad.append(f"呼應不對: {rows[a]['ja']} ↔ {rows[b]['ja']}")

# 小物: 每一顆星旁邊五點內有圖, 星和星至少差 8 點
for s in data['songs']:
    x0, y0, w, h = s['fig']
    pic = np.pad(sheet[y0:y0 + h, x0:x0 + w], 5)
    p = np.array([ln[7:9] for ln in s['lines']])
    if (p < 0).any() or (p >= [w, h]).any() or not all(pic[y:y + 11, x:x + 11].any() for x, y in p):
        bad.append(f"{s['title']}: 有星不在小物上")
    d = np.hypot(*(p[:, None] - p[None]).transpose(2, 0, 1)) + 99 * np.eye(len(p))
    if d.min() < 8:
        bad.append(f"{s['title']}: 小物上有兩顆星只差 {d.min():.1f} 點")

# 天上: 最近的兩顆不能疊在一起
C = np.array([sky(r['ra'], r['dec']) for r in rows])
far = np.degrees(np.arccos(np.clip(C @ C.T - 2 * np.eye(len(C)), -1, 1)))
near = np.sort(far, 1)[:, 0]
if near.min() < .9:
    bad.append(f'天上有兩顆星只差 {near.min():.2f} 度')
if not 10 < next(r['dec'] for r in rows if r['ja'] == OPENING) < 30:
    bad.append('開場那一句沒有從頭頂附近經過')
rng = np.random.default_rng(20260721)
spot = np.array([sky(a, np.degrees(np.arcsin(z))) for a, z in zip(rng.uniform(0, 360, 20000), rng.uniform(np.sin(np.radians(SOUTH)), 1, 20000))])
dark = np.mean((spot @ C.T).max(1) < np.cos(np.radians(2.5)))
print(f"{len(data['songs'])} 首、{len(rows)} 句、呼應 {len(data['echo'])} 條")
print(f"最近的兩顆差 {near.min():.2f} 度, 中位 {np.median(near):.2f} 度; 旁邊 2.5 度內沒有星的天空佔 {dark:.0%}")
print(f"赤緯 {min(r['dec'] for r in rows)} 到 {max(r['dec'] for r in rows)}")

# 天上的鄰居是不是意思相近
vec = json.loads(VECTORS.read_text(encoding='utf-8'))
where = {(song, key(ja)): i for i, (song, ja) in enumerate(vec['lines'])}
if all((r['song'], key(r['ja'])) in where for r in rows):
    V = np.array(vec['vectors'], float)[[where[r['song'], key(r['ja'])] for r in rows]]
    V -= V.mean(0)
    V /= np.linalg.norm(V, axis=1, keepdims=True)
    nb = np.argsort(far, 1)[:, :5]
    print(f'天上最近五句的相似度 {np.mean([V[i] @ V[nb[i]].T for i in range(len(V))]):.3f}, 任意兩句 {np.mean(V @ V.T):.3f}')
    for i in rng.choice(len(rows), 5, replace=False):
        print(f"◆ {rows[i]['ja']}  [{rows[i]['title']}]")
        for j in nb[i][:3]:
            print(f"    {far[i, j]:.1f} 度  {rows[j]['ja']}  [{rows[j]['title']}]")
else:
    print('· 有句子還沒有向量, 略過鄰居目檢 (scripts/embed_star_map.py)')

for b in bad:
    print('✗ ' + b)
print('✓ 沒有問題' if not bad else f'{len(bad)} 項有問題')
sys.exit(bool(bad))
