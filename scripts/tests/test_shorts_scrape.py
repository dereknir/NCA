"""抓 shorts 時 YouTube 少回傳一批影片: 清單不能跟著少, 日報也不能在它們回來時當成新增。"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_recent_new as rn   # noqa: E402
import clean_shorts as cs       # noqa: E402

S = lambda *ids: [{'id': i, 'title': i} for i in ids]   # noqa: E731


def test_missing_shorts_are_kept_and_counted():
    merged, missing, dropped = cs.merge_missing(S('a', 'b', 'c'), S('a', 'd'), {})
    assert [s['id'] for s in merged] == ['a', 'd', 'b', 'c']
    assert missing == {'b': 1, 'c': 1} and dropped == []


def test_returning_short_resets_its_count():
    merged, missing, _ = cs.merge_missing(S('a', 'b', 'c'), S('a', 'b'), {'b': 3, 'c': 2})
    assert [s['id'] for s in merged] == ['a', 'b', 'c']
    assert missing == {'c': 3}


def test_short_missing_too_many_runs_is_dropped():
    merged, missing, dropped = cs.merge_missing(S('a', 'gone'), S('a'), {'gone': cs.KEEP_RUNS - 1})
    assert [s['id'] for s in merged] == ['a'] and missing == {} and dropped == ['gone']


def test_complete_scrape_changes_nothing():
    merged, missing, dropped = cs.merge_missing(S('a', 'b'), S('b', 'a', 'c'), {})
    assert [s['id'] for s in merged] == ['b', 'a', 'c'] and missing == {} and dropped == []


def _run_recent(tmp_path, monkeypatch, ids):
    cur = tmp_path / 'shorts.json'
    cur.write_text(json.dumps({'shorts': [{'id': i, 'title': i, 'view_count': 1} for i in ids]}), encoding='utf-8')
    monkeypatch.setattr(rn, 'CURRENT', cur)
    monkeypatch.setattr(rn, 'LAST_SEEN', tmp_path / 'last_seen.json')
    monkeypatch.setattr(rn, 'OUT', tmp_path / 'recent.json')
    rn.main()
    return json.loads((tmp_path / 'recent.json').read_text(encoding='utf-8'))


def test_shorts_that_come_back_are_not_reported_as_new(tmp_path, monkeypatch):
    assert _run_recent(tmp_path, monkeypatch, ['a', 'b', 'c'])['count'] == 0            # 第一次: 只記錄
    assert _run_recent(tmp_path, monkeypatch, ['a'])['count'] == 0                      # b、c 這次沒出現
    back = _run_recent(tmp_path, monkeypatch, ['a', 'b', 'c', 'd'])                     # b、c 回來, d 是真的新片
    assert [i['videoId'] for i in back['items']] == ['d']
    assert json.loads((tmp_path / 'last_seen.json').read_text()) == ['a', 'b', 'c', 'd']
