#!/usr/bin/env python3
"""
embed_star_map.py — 歌詞星圖的句向量 (要模型, 只在本機跑)
data/lyrics.json → multilingual-e5-large → data/vectors_q8.json

歌詞的日文有改才需要重跑, 只改翻譯不用。向量好了以後跑 build_star_map.py 排位置、產生頁面。
選 e5 的理由: 多語、跨語檢索強, 之後要用中文查日文歌詞可以直接用同一份向量。

用法: pip install -r requirements-ml.txt
      python scripts/embed_star_map.py
"""
import json
import sys

import numpy as np

from build_star_map import OUT_JSON, ROOT, VECTORS, read_lyrics

MODEL = 'intfloat/multilingual-e5-large'    # 第一次執行會下載約 2.2 GB

songs = read_lyrics()
lines = [[s['id'], ln['ja']] for s in songs for ln in s['lines']]
print(f'{len(songs)} 首、{len(lines)} 句', file=sys.stderr)

from sentence_transformers import SentenceTransformer  # noqa: E402  載入很慢, 語料沒問題再載

model = SentenceTransformer(MODEL)
# e5 的規定: 被查的文字前面加 "passage: ", 之後拿來查的句子加 "query: "
emb = np.asarray(model.encode([f'passage: {ja}' for _, ja in lines],
                              normalize_embeddings=True, show_progress_bar=True), dtype=np.float32)

# 目檢: 隨機三句, 列出意思最近的三句
for i in np.random.default_rng(7).choice(len(lines), 3, replace=False):
    sim = emb @ emb[i]
    print(f'◆ {lines[i][1]}', file=sys.stderr)
    for j in np.argsort(-sim)[1:4]:
        print(f'    {sim[j]:.3f}  {lines[j][1]}  [{lines[j][0]}]', file=sys.stderr)

q8 = np.clip(np.round(emb * 127), -127, 127).astype(int)
# 一句一行: 之後只改幾句的時候, 差異看得出來是哪幾句
rows = ',\n'.join(json.dumps(r, separators=(',', ':')) for r in q8.tolist())
keys = ',\n'.join(json.dumps(k, ensure_ascii=False, separators=(',', ':')) for k in lines)
VECTORS.write_text(f'{{"model":"{MODEL}","dim":{emb.shape[1]},"scale":127,\n"lines":[\n{keys}],\n"vectors":[\n{rows}]}}\n',
                   encoding='utf-8')
print(f'✓ {VECTORS.relative_to(ROOT)}  → 再跑 scripts/build_star_map.py 重產 {OUT_JSON.relative_to(ROOT)}', file=sys.stderr)
