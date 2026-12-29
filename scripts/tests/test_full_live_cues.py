"""完整 Live 歌詞時間 (full_live_cues.py): 哪些句子不寫。

  pip install pytest numpy rapidfuzz pykakasi
  python3 -m pytest scripts/tests -q

不需要音檔、快取或模型。
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import full_live_cues as flc   # noqa: E402

LINES = {s['id']: [ln['ja'] for ln in s['lines']]
         for s in json.loads((ROOT / 'src' / 'data' / 'full_live.json').read_text(encoding='utf-8'))['songs']}


def data_lines():
    """現在的資料檔寫了時間的句子 → (歌, 影片, 句)"""
    songs = json.loads(flc.OUT.read_text(encoding='utf-8'))['songs']
    return [(sid, v, o[0]) for sid, vs in songs.items() for v, x in vs.items() for o in x.get('on', [])]


# ---------- 不寫的句子 ----------
def test_leading_digits_are_barred():
    for ja in ('24 やってらんない', '1, 2, 3から', '１人、握って', '「2人」は', '①番'):
        assert flc.barred('x', 'v', 0, ja), ja


def test_digits_elsewhere_and_kanji_numbers_are_not_barred():
    for ja in ('午前3時夏夜の頬擦り', '二人は天使', '一歩ずつ進んでく', 'Good or bad の2択じゃ'):
        assert flc.barred('x', 'v', 0, ja) is None, ja


def test_skip_list_names_real_lines():
    for (sid, v, i), why in flc.SKIP.items():
        assert why and flc.barred(sid, v, i, LINES[sid][i]), (sid, v, i)


def test_data_holds_no_barred_line():
    got = data_lines()
    assert got
    assert [k for k in got if flc.barred(*k, LINES[k[0]][k[2]])] == []
