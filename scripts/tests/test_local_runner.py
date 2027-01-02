"""本機助手 (local_runner.py): 跑完模型順便補新短片的拍子; 沒有新的要跑、只有拍子變了, 也要推上去。

  python3 -m pytest scripts/tests -q

git 是真的 (暫存資料夾裡的遠端), 跑模型和量拍子的腳本用假的。
"""
import importlib
import json
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
ANCHORS = ['annotation/auto_anchors.json', 'public/annotate/auto_anchors.json', 'annotation/shorts_anchors.json']
BEATS = 'data/live_beats.json'


def sh(*a, cwd):
    return subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', *a], cwd=cwd, check=True, capture_output=True, text=True).stdout


@pytest.fixture
def go(tmp_path, monkeypatch):
    monkeypatch.setenv('HOME', str(tmp_path))
    monkeypatch.setenv('USERPROFILE', str(tmp_path))
    far, repo = tmp_path / 'far.git', tmp_path / 'repo'
    sh('init', '-q', '--bare', '-b', 'develop', str(far), cwd=tmp_path)
    sh('clone', '-q', str(far), str(repo), cwd=tmp_path)
    sh('checkout', '-q', '-B', 'develop', cwd=repo)
    for f, body in {**{f: '{"items": {}}' for f in ANCHORS}, BEATS: '{"songs": {}}', 'scripts/check_sync.py': ''}.items():
        (repo / f).parent.mkdir(parents=True, exist_ok=True)
        (repo / f).write_text(body)
    sh('add', '-A', cwd=repo)
    sh('commit', '-qm', 'first', cwd=repo)
    sh('push', '-q', 'origin', 'develop', cwd=repo)
    lr = importlib.reload(importlib.import_module('local_runner'))
    monkeypatch.setattr(lr, 'REPO', repo)

    def run(ids=(), beat_this=True, broken=False):
        def py(*a, on_line=None):
            if a[0].endswith('live_beats.py'):
                (lr.WT / BEATS).write_text('half' if broken else '{"songs": {"a": 1}}')
                if broken:
                    raise RuntimeError('no ffmpeg')
            elif '--todo' in a:
                return json.dumps({'todo': list(ids)})
            elif '--engine' in a:
                for f in ANCHORS[:2]:
                    (lr.WT / f).write_text(json.dumps({'items': {v: {'grade': 'A'} for v in ids}}))
            return ''
        monkeypatch.setattr(lr, 'py', py)
        lr.env_info = {'ok': True, 'engine': 'hybrid', 'modules': {'beat_this': beat_this}}
        lr.do_job()
        assert lr.job['state'] == 'done', lr.job['error']
        return sh('log', '-1', '--format=%s', 'develop', cwd=far).strip(), sorted(sh('show', '--name-only', '--format=', 'develop', cwd=far).split())
    return run


def test_beats_alone_are_pushed(go):
    assert go() == ('chore(live): measure the beat of new live clips', [BEATS])


def test_beats_go_up_with_the_drafts(go):
    assert go(ids=['v1']) == ('chore(annotate): add model drafts for 1 short', sorted([BEATS, *ANCHORS[:2]]))


@pytest.mark.parametrize('how', [{'beat_this': False}, {'broken': True}])
def test_without_beats_the_drafts_still_go_up(go, how):
    assert go(ids=['v1'], **how)[1] == sorted(ANCHORS[:2])


def test_nothing_new_pushes_nothing(go):
    assert go(beat_this=False)[0] == 'first'


def test_beats_alone_leave_newer_drafts_alone(go, tmp_path, monkeypatch):
    """量拍子的時候, 另一台推了新的標註: 重新合併之後, 標註要跟那一台推的一模一樣"""
    lr, repo, theirs, real = sys.modules['local_runner'], tmp_path / 'repo', '{"meta": {"updated": "new"}, "items": {"x": {"grade": "A"}}}', []

    def add_beats(once=lr.add_beats):
        once()
        if not real:
            real.append(1)
            for f in ANCHORS[:2]:
                (repo / f).write_text(theirs)
            sh('commit', '-qam', 'theirs', cwd=repo)
            sh('push', '-q', 'origin', 'develop', cwd=repo)
    monkeypatch.setattr(lr, 'add_beats', add_beats)
    assert go()[1] == [BEATS]
    assert sh('show', f'develop:{ANCHORS[0]}', cwd=tmp_path / 'far.git') == theirs
