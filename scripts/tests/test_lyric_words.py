"""scripts/analyze_lyrics.py: every word of the curated lists is counted.

The tokenizer returns dictionary forms: "愛す" comes back as "愛する", "雫" as "滴". A list that only
holds the spelling we typed misses them. Recount from the lyrics and compare with the published data.
"""
import ast
import json
import re
from collections import Counter
from pathlib import Path

import fugashi
import pytest

ROOT = Path(__file__).resolve().parent.parent.parent
TREE = ast.parse((ROOT / 'scripts' / 'analyze_lyrics.py').read_text(encoding='utf-8'))
LISTS = {n.targets[0].id: ast.literal_eval(n.value) for n in TREE.body
         if isinstance(n, ast.Assign) and getattr(n.targets[0], 'id', '') in ('IMAGERY', 'TASTES')}
DATA = json.loads((ROOT / 'src' / 'data' / 'lyric_universe.json').read_text(encoding='utf-8'))
TAGGER = fugashi.Tagger()


def cut(text):
    """(spelling, dictionary form) of the nouns, verbs and adjectives; read at once, fugashi reuses the memory"""
    out = []
    for w in TAGGER(text):
        p1, p2 = w.feature.pos1, w.feature.pos2
        if (p1 == '名詞' and p2 in ('普通名詞', '固有名詞')) or (p1 in ('動詞', '形容詞') and p2 != '非自立可能'):
            out.append((w.surface, re.sub(r'-[A-Za-z][A-Za-z ]*$', '', w.feature.lemma or w.surface).replace('-外国', '')))
    return out


SUNG = [t for s in json.loads((ROOT / 'data' / 'lyrics.json').read_text(encoding='utf-8'))['songs']
        if s['artist'] == 'にしな' and not s.get('instrumental') and not s.get('exclude_from_lyric_analysis')
        for line in s['lyric_lines'] if line.get('ja') for t in cut(line['ja'])]
PUBLISHED = {**{g['group']: g['total'] for g in DATA['imagery']}, **{t['name']: t['count'] for t in DATA['tastes']}}


@pytest.mark.parametrize('name,words', [(k, w) for d in LISTS.values() for k, w in d.items()])
def test_every_word_is_counted(name, words):
    forms = set(words)
    for w in words:
        own = cut(w)
        if len(own) == 1 and own[0][0] == w:
            forms.add(own[0][1])
    want = Counter(spelling for spelling, form in SUNG if form in forms)
    assert PUBLISHED.get(name, 0) == sum(want.values()), dict(want)
