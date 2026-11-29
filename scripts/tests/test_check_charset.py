"""check_sync.check_charset 的判斷: 少字才擋, 多收不擋, 只有排程資料 (e+ 場次) 帶來的新字只提醒。

  python3 -m pytest scripts/tests -q
"""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_site_charset as bsc   # noqa: E402
import check_sync   # noqa: E402


@pytest.fixture
def fake(monkeypatch, tmp_path):
    """假的字集來源: static = 頁面/內容掃到的, auto = 只出現在 e+ 場次的; 字型覆蓋檢查關掉"""
    monkeypatch.setitem(sys.modules, 'fontTools.ttLib', None)
    out = tmp_path / 'site_charset.txt'
    monkeypatch.setattr(bsc, 'OUT', out)

    def setup(static, auto, have):
        monkeypatch.setattr(bsc, 'collect',
                            lambda include_auto=True: ''.join(sorted(set(static) | (set(auto) if include_auto else set()))))
        out.write_text(have, encoding='utf-8')
    return setup


def test_up_to_date(fake):
    fake('歌詞', '', '歌詞')
    assert check_sync.check_charset() == 0


def test_missing_page_char_fails(fake, capsys):
    fake('歌詞偵', '', '歌詞')
    assert check_sync.check_charset() == 1
    assert '偵' in capsys.readouterr().out


def test_extra_chars_do_not_fail(fake):
    # e+ 場次結束、場館名的字沒人用了 → 字集多收, 不該讓 CI 變紅
    fake('歌詞', '', '歌詞館')
    assert check_sync.check_charset() == 0


def test_auto_source_char_only_warns(fake, capsys):
    # 每日排程寫進 live/upcoming.json 的新場館字: 提醒但不擋
    fake('歌詞', '幕張', '歌詞')
    assert check_sync.check_charset() == 0
    assert '幕張' in capsys.readouterr().out


def test_missing_file_fails(fake):
    fake('歌詞', '', '')
    bsc.OUT.unlink()
    assert check_sync.check_charset() == 1


def test_non_bmp_chars(fake):
    fake('歌🎤', '', '歌🎤')
    assert check_sync.check_charset() == 0
    fake('歌🎤𠮷', '', '歌🎤')
    assert check_sync.check_charset() == 1


def test_repo_charset_is_current():
    # 實際 repo: 收進來的字集要涵蓋頁面用到的字 (不看字型檔)
    want = set(bsc.collect(include_auto=False))
    have = set(bsc.OUT.read_text(encoding='utf-8'))
    assert not want - have
