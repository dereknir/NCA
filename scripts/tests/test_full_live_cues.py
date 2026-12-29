"""完整 Live 歌詞時間 (full_live_cues.py): 哪些句子不寫、缺音檔的機器重跑不能把量好的蓋掉。

  pip install pytest numpy rapidfuzz pykakasi
  python3 -m pytest scripts/tests -q

不需要音檔、快取或模型。
"""
import json
import sys
from pathlib import Path

import pytest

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


# ---------- 缺音檔 ----------
# 兩首手造的歌, 一句一個起音, 現場和原版量到的一樣。歌 a 三段: A 唱第 0、1 句, 唱到交棒; B 接著把第 1 句唱到 6.0 秒, 再唱第 2、3 句; C 唱第 4 句。
# 歌 b 的第 1 句標註早了 1 秒: 要現場和原版兩條路都有才敢寫。
ONSETS = {'A': {0: 1.0, 1: 4.0}, 'B': {2: 7.0, 3: 9.5}, 'C': {4: 2.0}, 'D': {0: 1.0, 1: 5.0}}
RUNS = {'A': [[1.0, 3.0], [4.0, 10.2]], 'B': [[4.0, 6.0], [7.0, 9.0], [9.5, 12.0]], 'C': [[2.0, 6.0]], 'D': [[1.0, 3.0], [5.0, 8.0]]}
SEGS = {'a': [('A', 0, 1, 0.0, 10.0), ('B', 2, 3, 5.0, 12.0), ('C', 4, 4, 0.0, 8.0)], 'b': [('D', 0, 1, 0.0, 9.0)]}
FULL = {'a': {'A': {'on': [[0, 1.0, 0.8], [1, 4.0, 3.8]]}, 'B': {'on': [[2, 7.0, 6.8], [3, 9.5, 9.3]], 'keep': [[1, 5.0, 6.0]]}, 'C': {'on': [[4, 2.0, 1.8]]}},
        'b': {'D': {'on': [[0, 1.0, 0.8], [1, 5.0, 4.0]]}}}


def songs_of(only):
    cue = lambda v, k: round(ONSETS[v][k] - (1.0 if (v, k) == ('D', 1) else 0.2), 2)  # noqa: E731
    return [{'id': sid, 'lines': [f'{sid} の歌詞' for _ in range(5)],
             'shorts': [{'v': v, 'long': False, 'am': [[k, cue(v, k)] for k in ONSETS[v]]} for v, *_ in segs],
             'segs': [{'v': v, 'from': i, 'to': j, 'start': t0, 'end': t1, 'fill': None, 'xf': 0, 'cues': [[k, cue(v, k)] for k in range(i, j + 1)]}
                      for v, i, j, t0, t1 in segs]} for sid, segs in SEGS.items() if not only or sid in only]


class FakeStudio:
    def __init__(self, song, d, ref_m):
        self.ok = ref_m is not None

    def at(self, v, l, near):
        return ONSETS[v][l] if self.ok else None


@pytest.fixture
def machine(tmp_path, monkeypatch):
    """→ run(缺的音檔, 參數…, late=每一句晚幾秒): 換一台快取是空的機器重跑, 回傳結束代碼"""
    n = iter(range(99))
    monkeypatch.setattr(flc, 'OUT', tmp_path / 'cues.json')
    monkeypatch.setattr(flc, 'STUDIO_MAP', tmp_path / 'map.json')
    (tmp_path / 'map.json').write_text(json.dumps({'a': {'ref': 'REF-a'}, 'b': {'ref': 'REF-b'}}))
    monkeypatch.setattr(flc, 'plan_songs', songs_of)
    monkeypatch.setattr(flc, 'Studio', FakeStudio)

    def run(missing=(), *argv, late=0.0, cache=None):
        def measure(v, *_):
            if v in missing:
                return None
            on = ONSETS.get(v, {})
            return {'clip': [0.0, 12.5], 'runs': [[a + late, b + late] for a, b in RUNS.get(v, [])],
                    'mms': {str(k): [t + late, t + 1.5 + late, 0.9, [[t + late, 0.9]]] for k, t in on.items()}}
        monkeypatch.setattr(flc, 'measure', measure)
        monkeypatch.setattr(flc, 'RAW', cache or tmp_path / f'raw{next(n)}')
        monkeypatch.setattr(sys, 'argv', ['full_live_cues.py', *argv])
        return flc.main()
    return run


def test_all_audio_writes_every_line(machine):
    assert machine() == 0
    assert json.loads(flc.OUT.read_text(encoding='utf-8'))['songs'] == FULL


@pytest.mark.parametrize('missing', [['A'], ['B'], ['C'], ['D'], ['A', 'B'], ['REF-a'], ['REF-b'], ['REF-a', 'D'], ['A', 'B', 'C', 'REF-a']])
def test_missing_audio_keeps_what_the_file_has(machine, missing):
    machine()
    before = flc.OUT.read_bytes()
    assert machine(missing) == (1 if missing == ['REF-a', 'D'] else 0)
    assert flc.OUT.read_bytes() == before


def test_missing_audio_only_holds_its_own_segments(machine):
    machine()
    assert machine(['B'], late=0.05) == 0
    a = json.loads(flc.OUT.read_text(encoding='utf-8'))['songs']['a']
    assert a['B'] == FULL['a']['B']
    assert [o[1] for o in a['A']['on']] == [1.05, 4.05]


@pytest.mark.parametrize('argv', [[], ['--force'], ['--songs', 'a']])
def test_no_audio_at_all_leaves_the_file_alone(machine, argv):
    every = ['A', 'B', 'C', 'D', 'REF-a', 'REF-b']
    assert machine(every, *argv) == 1
    assert not flc.OUT.exists()
    machine()
    before = flc.OUT.read_bytes()
    assert machine(every, *argv) == 1
    assert flc.OUT.read_bytes() == before


def test_force_keeps_cached_measurements_without_audio(machine, tmp_path):
    cache = tmp_path / 'shared'
    machine(cache=cache)
    raw = (cache / 'a.json').read_text(encoding='utf-8')
    flc.OUT.unlink()                                 # 檔案裡沒有舊的可以留: 句子只能從快取來
    assert machine(['B', 'REF-a'], '--force', cache=cache) == 0
    assert (cache / 'a.json').read_text(encoding='utf-8') == raw
    assert json.loads(flc.OUT.read_text(encoding='utf-8'))['songs'] == FULL


def test_barred_line_does_not_come_back_from_the_file(machine, monkeypatch):
    machine()
    monkeypatch.setitem(flc.SKIP, ('a', 'B', 2), '量錯')
    assert machine(['B']) == 0
    a = json.loads(flc.OUT.read_text(encoding='utf-8'))['songs']['a']
    assert a['B'] == {'on': FULL['a']['B']['on'][1:], 'keep': FULL['a']['B']['keep']}
