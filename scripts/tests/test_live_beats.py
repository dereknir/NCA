"""現場影片的拍子 (live_beats.py): 缺音檔的機器重跑, 原本量好的要留著; 不再播的才拿掉。

  pip install pytest numpy
  python3 -m pytest scripts/tests -q

不需要音檔或模型: 量過的 (.npz) 用算的做出來。
"""
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import MagicMock

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import live_beats as lb   # noqa: E402

# 歌 a 三支短片、歌 b 一支、歌 c 只剩資料檔裡有 (已經沒有現場)
NOW = {'a': {'A1': None, 'A2': None, 'A3': None}, 'b': {'B1': None}}
OLD = {'a': {'tempo': 100.0, 'at': {'A1': [100.0, .1], 'A2': [100.4, .2], 'GONE': [99.0, .3]}}, 'b': {'tempo': 80.0, 'at': {'B1': [80.0, .4]}}, 'c': {'tempo': 90.0, 'at': {'C1': [90.0, .1]}}}


def tape(folder: Path, v: str, bpm: float, first: float):
    """量過的一支: 每一拍的時間、每一拍上都打一下、速度"""
    beats, env = first + 60 / bpm * np.arange(40), np.full(int(45 * lb.SR / lb.HOP), .1)
    for b in beats:
        env[int(b * lb.SR / lb.HOP):][:3] = 1
    np.savez_compressed(folder / f'{v}.npz', beats=beats.astype(np.float32), env=env.astype(np.float16), tempo=bpm)


@pytest.fixture
def run(tmp_path, monkeypatch):
    out, cache = tmp_path / 'live_beats.json', tmp_path / 'beats'
    cache.mkdir()
    out.write_text(json.dumps({'songs': OLD}), encoding='utf-8')
    monkeypatch.setattr(lb, 'OUT', out)
    monkeypatch.setattr(lb, 'AUDIO', tmp_path / 'none')
    monkeypatch.setattr(lb, 'videos', lambda: json.loads(json.dumps(NOW)))

    def go(tapes, *args):
        for t in tapes:
            tape(cache, *t)
        monkeypatch.setattr(sys, 'argv', ['live_beats.py', '--jobs', '1', '--cache', str(cache), *args])
        lb.main()
        return json.loads(out.read_text(encoding='utf-8'))['songs']
    return go


def test_no_audio_keeps_what_was_measured(run):
    got = run([])
    assert got == {'a': {'tempo': 100.0, 'at': {'A1': [100.0, .1], 'A2': [100.4, .2]}}, 'b': OLD['b']}   # 不再播的影片和歌拿掉, 其他原樣


def test_one_song_without_audio_leaves_the_file_as_it_was(run):
    assert run([], '--songs', 'b') == OLD


def test_new_clip_is_added_next_to_the_kept_ones(run):
    got = run([('A3', 101.0, .25)])
    assert got['a']['tempo'] == 100.0
    assert got['a']['at'] == {'A1': [100.0, .1], 'A2': [100.4, .2], 'A3': [pytest.approx(101.0, abs=.05), pytest.approx(.25, abs=.01)]}


def test_all_audio_measures_the_song_again(run):
    got = run([('A1', 110.0, .1), ('A2', 110.0, .2), ('A3', 111.0, .3)])
    assert got['a']['tempo'] == pytest.approx(110.0, abs=.1)
    assert {v: round(b[0]) for v, b in got['a']['at'].items()} == {'A1': 110, 'A2': 110, 'A3': 111}


def test_half_beat_is_moved(run, monkeypatch):
    monkeypatch.setattr(lb, 'HALF', {'B1'})
    assert run([('B1', 80.0, .1)])['b']['at']['B1'] == [pytest.approx(80.0, abs=.05), pytest.approx(.1 + 30 / 80, abs=.01)]


def test_half_beat_list_names_measured_clips():
    at = {v for x in json.loads(lb.OUT.read_text(encoding='utf-8'))['songs'].values() for v in x['at']}
    assert lb.HALF <= at


def test_new_only_measures_clips_without_a_beat():
    assert lb.jobs_of(NOW, OLD) == [('a', 'A1', None), ('a', 'A2', None), ('a', 'A3', None), ('b', 'B1', None)]
    assert lb.jobs_of(NOW, OLD, new=True) == [('a', 'A3', None)]
    assert lb.jobs_of(NOW, {}, new=True) == lb.jobs_of(NOW, OLD)


def test_new_keeps_the_measured_ones(run):
    got = run([('A3', 101.0, .25)], '--new')
    assert {**got['a']['at'], 'A3': 0} == {'A1': [100.0, .1], 'A2': [100.4, .2], 'A3': 0} and got['b'] == OLD['b']


def test_cut_off_measurement_is_measured_again(run, tmp_path):
    """量到一半被關掉, 留下半個檔: 當成沒量過, 不能從此每次都停在它"""
    tape(tmp_path / 'beats', 'A3', 101.0, .25)
    half = tmp_path / 'beats' / 'A3.npz'
    half.write_bytes(half.read_bytes()[:400])
    assert run([], '--new')['b'] == OLD['b'] and not half.exists()


def test_one_broken_audio_does_not_stop_the_others(run, tmp_path, monkeypatch):
    (tmp_path / 'none').mkdir()
    (tmp_path / 'none' / 'A3.m4a').write_bytes(b'x')
    for m in ('librosa', 'torch', 'beat_this', 'beat_this.inference'):
        monkeypatch.setitem(sys.modules, m, MagicMock())

    def ffmpeg(cmd, check):
        raise subprocess.CalledProcessError(1, cmd)
    monkeypatch.setattr(lb.subprocess, 'run', ffmpeg)
    monkeypatch.setattr(lb, 'ProcessPoolExecutor', ThreadPoolExecutor)
    assert run([], '--new')['b'] == OLD['b']
