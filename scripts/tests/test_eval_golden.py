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
