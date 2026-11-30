"""eval_golden --list-wrong 的測試: 選錯段清單要跟 score_clip / summarize 的判斷一致。

  python3 -m pytest scripts/tests -q

全部用手造的 anchors (不需要逐字稿快取)。
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import eval_golden as eg   # noqa: E402


def anc(lines, t0=0.0):
    return [dict(line=l, t=t0 + 2.0 * k) for k, l in enumerate(lines)]


def clip(vid, human, machine, assisted=False, song='nishina-test'):
    h = dict(songId=song, anchors=anc(human))
    if assisted:
        h['autoGrade'] = 'A'
    m = anc(machine)
    return (vid, h, m, eg.score_clip(m, h['anchors']))


DETAIL = [
    clip('ok', [1, 2, 3, 4], [1, 2, 3, 4]),                       # 完美
    clip('chorus2', [20, 21, 22, 23], [8, 9, 10, 11]),            # 副歌選到另一次
    clip('half', [1, 2, 3, 4], [3, 4, 5, 6]),                     # 剛好一半: 不算選錯段
    clip('few', [11, 12, 13, 14, 15, 16], [15, 16], assisted=True),  # 只對到 2/6 句
    clip('empty', [1, 2, 3], []),                                 # 空的另外算, 不是選錯段
]


def test_wrong_sections_lists_only_wrong_sec():
    ws = eg.wrong_sections(DETAIL)
    assert [w['vid'] for w in ws] == ['chorus2', 'few']
    assert ws[0] == dict(vid='chorus2', song='nishina-test', assisted=False,
                         machine=[8, 9, 10, 11], human=[20, 21, 22, 23], hit=0)
    assert ws[1]['assisted'] is True and ws[1]['machine'] == [15, 16]


def test_count_matches_summarize():
    ws = eg.wrong_sections(DETAIL)
    rows = [r for *_, r in DETAIL]
    assert f'選錯段 {len(ws):3d}' in eg.summarize(rows)


def test_format_wrong():
    line = eg.format_wrong(eg.wrong_sections(DETAIL)[0])
    assert 'chorus2' in line and '從零手標' in line
    assert '對到 0/4 句 機器 [8, 9, 10, 11] 人工 [20, 21, 22, 23]' in line
    assert '對到 2/6 句' in eg.format_wrong(eg.wrong_sections(DETAIL)[1])


def _run_evaluate(monkeypatch, tmp_path, capsys, list_wrong):
    """用手造的 golden / pipeline 跑整個 evaluate, 確認 --list-wrong 有接上、數量跟摘要一致。"""
    gold = {v: h for v, h, *_ in DETAIL}
    machine = {v: m for v, _, m, _ in DETAIL}
    monkeypatch.setattr(eg, 'golden', lambda songs: gold)
    monkeypatch.setattr(eg, 'seen_ids', lambda: set())
    monkeypatch.setattr(eg, 'in_split', lambda v, split, seen: True)
    monkeypatch.setattr(eg, 'run_pipeline', lambda c, song, songs: dict(anchors=machine[c['vid']], grade='A'))
    cache = tmp_path / 'cache.json'
    cache.write_text(eg.json.dumps({v: dict(vid=v) for v in gold}), encoding='utf-8')
    eg.evaluate({}, cache, 'dev', False, None, list_wrong)
    return capsys.readouterr().out


def test_evaluate_list_wrong_wiring(monkeypatch, tmp_path, capsys):
    out = _run_evaluate(monkeypatch, tmp_path, capsys, True)
    total = next(l for l in out.splitlines() if '全部' in l)
    n = int(total.split('選錯段')[1].split('|')[0])
    listed = [l for l in out.splitlines() if l.startswith('  ') and '對到' in l]
    assert n == len(listed) == 2
    assert '[dev] 選錯段 2 支 (從零手標 1 · 看模型改 1)' in out


def test_evaluate_without_flag_prints_no_list(monkeypatch, tmp_path, capsys):
    out = _run_evaluate(monkeypatch, tmp_path, capsys, False)
    assert '選錯段 2 支' not in out and '對到' not in out


# --list-big: >3s 大錯逐句列出, 句數加總要等於摘要的 >3s

def timed(vid, human_t, machine_t, assisted=False):
    """human_t / machine_t: {句: 秒}"""
    h = dict(songId='nishina-test', anchors=[dict(line=l, t=t) for l, t in human_t.items()])
    if assisted:
        h['autoGrade'] = 'A'
    m = [dict(line=l, t=t) for l, t in machine_t.items()]
    return (vid, h, m, eg.score_clip(m, h['anchors']))


BIG = [
    timed('fine', {1: 0, 2: 5}, {1: 0.5, 2: 5.9}),                     # ≤1s
    timed('edge', {1: 0, 2: 5}, {1: 3.0, 2: 5}),                       # 剛好 3 秒不算
    timed('two', {1: 0, 2: 5, 3: 9, 5: 20, 6: 30}, {1: -3.2, 2: 10.7, 3: 9, 5: 22.5, 6: 33.0}),  # 2 句大錯; 差 2.5、剛好 3.0 不算
    timed('one', {4: 20}, {4: 16.96, 9: 30}, assisted=True),          # 1 句 (差 -3.04), 多標的句不算
]


def test_big_errors_lines_and_sign():
    bs = eg.big_errors(BIG)
    assert [b['vid'] for b in bs] == ['two', 'one']
    assert bs[0]['lines'] == {1: -3.2, 2: 5.7} and bs[0]['assisted'] is False
    assert bs[1]['lines'] == {4: -3.04} and bs[1]['assisted'] is True


def test_big_errors_total_matches_summarize():
    total = sum(len(b['lines']) for b in eg.big_errors(BIG))
    assert f'>3s {total:3d} 句' in eg.summarize([r for *_, r in BIG])


def test_format_big():
    line = eg.format_big(eg.big_errors(BIG)[0])
    assert 'two' in line and '從零手標' in line and '2 句' in line and '{1: -3.2, 2: 5.7}' in line


def test_evaluate_list_big_wiring(monkeypatch, tmp_path, capsys):
    gold = {v: h for v, h, *_ in BIG}
    machine = {v: m for v, _, m, _ in BIG}
    monkeypatch.setattr(eg, 'golden', lambda songs: gold)
    monkeypatch.setattr(eg, 'seen_ids', lambda: set())
    monkeypatch.setattr(eg, 'in_split', lambda v, split, seen: True)
    monkeypatch.setattr(eg, 'run_pipeline', lambda c, song, songs: dict(anchors=machine[c['vid']], grade='A'))
    cache = tmp_path / 'cache.json'
    cache.write_text(eg.json.dumps({v: dict(vid=v) for v in gold}), encoding='utf-8')
    eg.evaluate({}, cache, 'dev', False, None, False, True)
    out = capsys.readouterr().out
    assert '[dev] >3s 大錯 3 句 / 2 支 (從零手標 2 句 · 看模型改 1 句)' in out
    assert '{1: -3.2, 2: 5.7}' in out and '{4: -3.04}' in out
    eg.evaluate({}, cache, 'dev', False, None, False, False)
    assert '大錯' not in capsys.readouterr().out


def test_main_passes_list_big(monkeypatch):
    got = {}
    monkeypatch.setattr(eg.aa, 'load_songs', lambda: {})
    monkeypatch.setattr(eg, 'evaluate', lambda *a: got.setdefault('args', a))
    monkeypatch.setattr(sys, 'argv', ['eval_golden.py', '--list-big'])
    eg.main()
    assert got['args'][-1] is True and got['args'][-2] is False
    monkeypatch.setattr(sys, 'argv', ['eval_golden.py', '--list-wrong'])
    got.clear(); eg.main()
    assert got['args'][-1] is False and got['args'][-2] is True


# ---- --fresh-todo: 快照之後新標、還沒轉寫的清單 ----

SONGS = {'nishina-a', 'nishina-b', 'nishina-c', 'nishina-d', 'nishina-e'}


def _fresh_setup(monkeypatch, tmp_path, cache):
    seen = tmp_path / 'eval_seen.txt'
    seen.write_text('# 測試快照\nold1\nold2\n', encoding='utf-8')
    monkeypatch.setattr(eg, 'SEEN_F', seen)
    H = {
        'old1': dict(status='done', songId='nishina-a', anchors=anc([1, 2, 3])),                   # 快照裡: 不算 fresh
        'new1': dict(status='done', songId='nishina-b', anchors=anc([1, 2, 3])),                   # 新標, 已轉寫
        'new2': dict(status='done', songId='nishina-c', anchors=anc([1, 2, 3])),                   # 新標, 還沒轉寫
        'new3': dict(status='done', songId='nishina-d', anchors=anc([1, 2, 3]), autoGrade='B'),    # 新標, 上次轉寫失敗
        '-dash': dict(status='done', songId='nishina-e', anchors=anc([1, 2, 3])),                  # 以 - 開頭的 videoId
        'new4': dict(status='done', songId='nishina-e', anchors=anc([1, 2])),                      # 新標但 anchors 不到 3: 不算 golden
        'new5': dict(status='todo', songId='nishina-e', anchors=anc([1, 2, 3])),                   # 沒標完
    }
    af = tmp_path / 'anchors.json'
    af.write_text(__import__('json').dumps(H), encoding='utf-8')
    monkeypatch.setattr(eg.aa, 'ANCHORS_F', af)
    cf = tmp_path / 'cache.json'
    cf.write_text(__import__('json').dumps(cache), encoding='utf-8')
    return cf


def test_fresh_todo_lists_untranscribed(monkeypatch, tmp_path, capsys):
    cf = _fresh_setup(monkeypatch, tmp_path, {'old1': {'qwen': {}}, 'new1': {'qwen': {}}, 'new3': {'error': 'HTTPError: 403'}})
    r = eg.fresh_todo(SONGS, cf)
    assert r['new'] == ['-dash', 'new1', 'new2', 'new3']
    assert r['done'] == ['new1'] and r['scratch'] == ['new1']
    assert r['todo'] == ['-dash', 'new2', 'new3']
    assert r['skipped'] == ['new4']
    out = capsys.readouterr().out
    assert '新標的 golden 4 支 · 已轉寫 1 支 (從零手標 1 支) · 待轉寫 3 支' in out
    assert '另有 1 支快照之後標成 done 但不算 golden' in out
    assert '上次失敗: HTTPError: 403' in out and '看模型改' in out
    assert f'--dump --cache {cf} --only=-dash,new2,new3' in out


def test_fresh_todo_command_parses(monkeypatch, tmp_path, capsys):
    """印出來的指令真的貼回 main() 時, --only 要拿到同一份清單 (含 - 開頭的 id、含空白的 cache 路徑)"""
    import shlex
    d = tmp_path / 'with space'
    d.mkdir()
    cf = _fresh_setup(monkeypatch, d, {})
    eg.fresh_todo(SONGS, cf)
    line = next(l for l in capsys.readouterr().out.splitlines() if '--dump' in l)
    argv = shlex.split(line)[1:]
    got = {}
    monkeypatch.setattr(eg.aa, 'load_songs', lambda: SONGS)
    monkeypatch.setattr(eg, 'dump', lambda songs, cache_f, only: got.update(cache=cache_f, only=only))
    monkeypatch.setattr(sys, 'argv', argv)
    eg.main()
    assert got['cache'] == cf and got['only'] == {'-dash', 'new1', 'new2', 'new3'}


def test_fresh_todo_default_cache_omitted(monkeypatch, tmp_path, capsys):
    cf = _fresh_setup(monkeypatch, tmp_path, {})
    monkeypatch.setattr(eg, 'CACHE_F', cf)
    eg.fresh_todo(SONGS, cf)
    out = capsys.readouterr().out
    assert '--cache' not in out and '--dump --only=-dash,new1,new2,new3' in out


def test_parse_only():
    assert eg.parse_only(None) == set()
    assert eg.parse_only(['a', 'b,-c', '']) == {'a', 'b', '-c'}


def test_fresh_todo_nothing_new(monkeypatch, tmp_path, capsys):
    cf = _fresh_setup(monkeypatch, tmp_path, {k: {'qwen': {}} for k in ('-dash', 'new1', 'new2', 'new3')})
    r = eg.fresh_todo(SONGS, cf)
    assert r['todo'] == []
    assert '--dump' not in capsys.readouterr().out


def test_dump_only_retries_errors(monkeypatch, tmp_path):
    cf = _fresh_setup(monkeypatch, tmp_path, {'new1': {'qwen': {}}, 'new3': {'error': 'x'}})
    calls = []
    tr = {k: k for k in eg.KEYS}
    monkeypatch.setattr(eg.aa, 'download', lambda v, d: calls.append(v) or v)
    monkeypatch.setattr(eg.aa, 'transcribe', lambda *a: tr)
    eg.dump(SONGS, cf, {'new1', 'new3'})
    assert calls == ['new3']                       # 已轉寫的不重跑, 失敗的重轉, 沒指定的 (new2) 不碰
    d = __import__('json').loads(cf.read_text(encoding='utf-8'))
    assert 'error' not in d['new3'] and 'new2' not in d
