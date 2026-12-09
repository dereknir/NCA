"""release_sentinel 的分類與日報內容 — 不連網, 全部用手造的 Apple 資料。

  python3 -m pytest scripts/tests -q
"""
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import release_sentinel as rs   # noqa: E402

OURS = {rs.core(t) for t in ["ヘビースモーク", "青藍遊泳", "水仙", "今日も今日とて remix", "U+", "FRIDAY KIDS CHINA TOWN"]}
TODAY = date(2026, 12, 20)


def tr(tid, name, coll="X - Single", rel="2026-12-01", artist="にしな"):
    return {"trackId": tid, "trackName": name, "collectionName": coll, "releaseDate": rel + "T00:00:00Z",
            "artistName": artist, "trackViewUrl": f"https://music.apple.com/jp/song/{tid}"}


BASE = [tr(1, "ヘビースモーク"), tr(2, "青藍遊泳"), tr(3, "水仙 (Prod. GeG) [feat. にしな]", artist="唾奇")]


def seeded():
    state, lines = rs.run(BASE, None, OURS, {}, TODAY)
    assert lines == ["[release] 初始化: 記下 Apple Music 上 3 筆, 今天不通知"]
    return state


def test_core_strips_feat_prod_and_punct():
    assert rs.core("水仙 (Prod. GeG) [feat. にしな]") == rs.core("水仙")
    assert rs.core("EDEN (feat. にしな & 唾奇)") == rs.core("EDEN")
    assert rs.core("サンタガール feat. にしな") == rs.core("サンタガール")
    assert rs.core("今日も今日とて (remix)") == rs.core("今日も今日とて remix")
    assert rs.core("Ｕ＋") == rs.core("U+")


def test_classify_three_kinds():
    assert rs.classify("ヘビースモーク", OURS) == "album"
    assert rs.classify("ヘビースモーク - From THE FIRST TAKE", OURS) == "version"
    assert rs.classify("ヘビースモーク (GeG Remix)", OURS) == "version"
    assert rs.classify("青藍遊泳 (Acoustic ver.)", OURS) == "version"
    assert rs.classify("ただいまそかり", OURS) == "new"


def test_nothing_new_is_one_quiet_line():
    state = seeded()
    _, lines = rs.run(BASE, state, OURS, {}, TODAY)
    assert lines == ["[release] 無新歌 (Apple Music 3 筆, 都已收錄)"]


def test_new_song_listed_with_hashtag_count_and_link():
    state = seeded()
    queue = {"__unmatched": [{"title": "僕のせいだよ全て #にしな #ただいまそかり #shorts"},
                             {"title": "ただいまそかり #にしな #ただいまそかり"},
                             {"title": "別の #にしな"}]}
    _, lines = rs.run(BASE + [tr(9, "ただいまそかり", "ただいまそかり - Single", "2026-12-20")], state, OURS, queue, TODAY)
    assert lines[0] == "[release] ★ 新歌 1 首"
    assert lines[1] == "  ★ 新歌: ただいまそかり (ただいまそかり - Single) · 12/20 發行, 今天剛出現"
    assert lines[2] == "      未匹配的 shorts 裡有 2 支帶 #ただいまそかり"
    assert lines[3] == "      https://music.apple.com/jp/song/9"


def test_new_song_keeps_reminding_until_song_file_exists():
    state = seeded()
    new = BASE + [tr(9, "ただいまそかり", rel="2026-12-17")]
    state, _ = rs.run(new, state, OURS, {}, date(2026, 12, 17))
    state, lines = rs.run(new, state, OURS, {}, TODAY)
    assert "已過 3 天還沒建檔" in lines[1]
    _, lines = rs.run(new, state, OURS | {rs.core("ただいまそかり")}, {}, TODAY)
    assert lines == ["[release] 無新歌 (Apple Music 4 筆, 都已收錄)"]


def test_single_and_album_versions_of_one_new_song_are_one_line():
    state = seeded()
    new = BASE + [tr(9, "ただいまそかり", "ただいまそかり - Single", "2026-12-10"), tr(10, "ただいまそかり", "新アルバム", "2027-02-01")]
    _, lines = rs.run(new, state, OURS, {}, TODAY)
    stars = [l for l in lines if "★ 新歌:" in l]
    assert stars == ["  ★ 新歌: ただいまそかり (ただいまそかり - Single) · 12/10 發行, 今天剛出現"]
    assert lines[0] == "[release] ★ 新歌 1 首"


def test_preorder_marked_upcoming():
    state = seeded()
    _, lines = rs.run(BASE + [tr(9, "新曲", "新アルバム", "2027-01-15")], state, OURS, {}, TODAY)
    assert lines[1] == "  ★ 新歌: 新曲 (新アルバム) · 即將發行 (1/15)"


def test_version_and_album_listed_only_on_first_day():
    state = seeded()
    more = BASE + [tr(9, "ヘビースモーク - From THE FIRST TAKE", "ヘビースモーク - From THE FIRST TAKE - Single", "2026-12-20"),
                   tr(10, "青藍遊泳", "ベスト盤", "2026-12-20")]
    state, lines = rs.run(more, state, OURS, {}, TODAY)
    assert lines == ["[release] 無新歌",
                     "  ・既有歌的新版本: ヘビースモーク - From THE FIRST TAKE (ヘビースモーク - From THE FIRST TAKE - Single, 12/20)",
                     "  ・既有歌收進新專輯: 青藍遊泳 → ベスト盤 (12/20)"]
    _, lines = rs.run(more, state, OURS, {}, date(2026, 12, 21))
    assert lines == ["[release] 無新歌 (Apple Music 5 筆, 都已收錄)"]


def test_collab_shows_main_artist():
    state = seeded()
    _, lines = rs.run(BASE + [tr(9, "夜明け (feat. にしな)", "Y", "2026-12-20", artist="誰か")], state, OURS, {}, TODAY)
    assert lines[1].startswith("  ★ 新歌: 夜明け (feat. にしな) — 誰か (Y)")


def test_empty_response_keeps_state():
    state = seeded()
    st, lines = rs.run([], state, OURS, {}, TODAY)
    assert st is state and lines[0].startswith("[release] ⚠")
    st, lines = rs.run([], None, OURS, {}, TODAY)
    assert st is None


def test_new_song_without_release_date_counts_from_first_seen():
    """Apple can list a track before it gives a release date."""
    state = seeded()
    new = BASE + [{"trackId": 9, "trackName": "ただいまそかり", "collectionName": "ただいまそかり - Single",
                   "releaseDate": None, "artistName": "にしな"}]
    state, lines = rs.run(new, state, OURS, {}, TODAY)
    assert lines[1] == "  ★ 新歌: ただいまそかり (ただいまそかり - Single) · 發行日未公布, 今天出現在 Apple Music"
    state, lines = rs.run(new, state, OURS, {}, date(2026, 12, 23))
    assert lines[1].endswith("發行日未公布, 上架已 3 天還沒建檔")
    _, lines = rs.run(new, state, OURS | {rs.core("ただいまそかり")}, {}, date(2026, 12, 24))
    assert lines == ["[release] 無新歌 (Apple Music 4 筆, 都已收錄)"]
