"""scripts/check_commit_msg.py: what the commit-msg hook and CI accept and reject."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import check_commit_msg as c   # noqa: E402

OK = [
    'fix(lyrics): keep 3-column tables inside the viewport at 320px',
    'feat(full-live): add "ダーリン" and "plum"\n\n- Full Live now covers 13 songs, up from 10',
    'chore(annotate): annotate 1 short',
    'chore(annotate): add model drafts for 12 shorts\n\nGrades: A 3, B 5, C 4.',
    'chore(content): update "2026-03-23-first-diary.md"',
    'chore(shorts): daily refresh (+2 new)',
    'docs: add a link\n\nhttps://example.com/a/very/long/path/that/goes/past/seventy/two/characters/easily',
    'Merge pull request #7 from dereknir/feat/x',
    'Revert "fix(lyrics): something"',
    'fix(lyrics): message with git comments\n\n# Please enter the commit message\n# Lines starting with # are ignored',
]

BAD = {
    'lyrics: 現場履歷清單只看有沒有唱': 'subject',
    'fix(歌詞頁): keep tables': 'subject',
    'Annotate 5 short(s) via /annotate/': 'subject',
    'fix: add 東京マーブル to Full Live': 'non-ASCII',
    'fix(lyrics): keep tables.': 'period',
    'feat(lyrics): ' + 'x' * 70: '72',
    'fix(lyrics): a\nno blank line': 'second line',
    'fix(lyrics): a\n\n' + 'word ' * 20: 'wrap',
    'fix(lyrics): a\n\nCo-Authored-By: someone <a@b.c>': 'co-authored-by',
    'fix(lyrics): a — b': 'non-ASCII',
    '': 'empty',
}


def test_accepts_valid_messages():
    for m in OK:
        assert c.check(m) == [], (m, c.check(m))


def test_rejects_blocked_words_by_hash(monkeypatch):
    h = c.hashlib.sha256(b'zzblocked').hexdigest()[:16]
    monkeypatch.setattr(c, 'BLOCKED', {h})
    assert any('zzblocked' in e for e in c.check('fix(lyrics): a\n\nNotes from ZzBlocked.'))
    assert c.check('fix(lyrics): a\n\nNotes from zzblock.') == []


def test_rejects_invalid_messages_with_a_reason():
    for m, why in BAD.items():
        errs = c.check(m)
        assert errs, m
        assert any(why.lower() in e.lower() for e in errs), (m, errs)


def test_annotate_page_and_runner_messages_pass():
    for n in (1, 2, 37):
        assert c.check(f"chore(annotate): annotate {n} short{'' if n == 1 else 's'}") == []
        assert c.check(f"chore(annotate): add model drafts for {n} shorts\n\nGrades: A 1, B 2, C 3; failed: 1.") == []
