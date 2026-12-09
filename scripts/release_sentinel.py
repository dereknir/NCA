#!/usr/bin/env python3
"""
release_sentinel.py — Apple Music 新歌哨兵 (每日 1 GET, 跟 news_sentinel 一樣寫一段日報)

資料源: iTunes Lookup API (Apple Music 目錄, 免金鑰)
  https://itunes.apple.com/lookup?id=1531898758&entity=song&country=jp&limit=200
  にしな 名下的歌, 連客演 (feat. にしな) 也會列進來。

狀態: data/apple_tracks.json 記下看過的 trackId (第一次跑只記錄、不通知)。
新出現的 trackId 依歌名分三種:
  new      歌名對不上站上任何一首 → ★ 新歌。每天都列, 直到站上有這首歌的翻譯檔為止
  version  去掉 THE FIRST TAKE / Remix / ver. 之後對得上 → 既有歌的新版本 (只在出現當天列一行)
  album    歌名完全對得上 → 既有歌收進新專輯 (只在出現當天列一行)
發行日在未來 (預購) 的照常列, 標「即將發行 (M/D)」。

查詢失敗只寫一行警告, 狀態檔不動, 不擋整支 workflow。
報告寫到 $REPORT_PATH (給日報信整合), 沒事也寫一行狀態。
"""
import json
import os
import re
import sys
import unicodedata
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).parent.parent
STATE_FILE = ROOT / "data" / "apple_tracks.json"
LYRICS_FILE = ROOT / "data" / "lyrics.json"
QUEUE_FILE = ROOT / "annotation" / "annotation_queue.json"
ARTIST_ID = 1531898758
LOOKUP_URL = f"https://itunes.apple.com/lookup?id={ARTIST_ID}&entity=song&country=jp&limit=200"
UA = "nishina-fansite-sentinel/1.0 (non-commercial fan site)"
JST = timezone(timedelta(hours=9))

_PUNCT = re.compile(r"[\s()（）\[\]［］\-‐–—・!！?？'’\"“”,.。、~〜]")
_FEAT = re.compile(r"\s*[(\[（［]\s*(feat\.?|ft\.?|prod\.?|with)\b[^)\]）］]*[)\]）］]", re.I)
_FEAT_TAIL = re.compile(r"\s+(feat\.?|ft\.?)\s.*$", re.I)
_VERSION = [
    re.compile(r"\s*-\s*from\s+the\s+first\s+take\s*$", re.I),
    re.compile(r"\s*[(\[（［][^)\]）］]*\b(remix|mix|ver\.?|version|acoustic|live|instrumental|edit|inst\.?)\b[^)\]）］]*[)\]）］]", re.I),
    re.compile(r"\s*-\s*[^-]*\b(remix|mix|ver\.?|version|acoustic|live|instrumental|edit)\b[^-]*$", re.I),
]


def core(title: str) -> str:
    """比對用的歌名: 全半形統一、去掉 feat./prod. 標記、去標點空白、小寫。"""
    t = unicodedata.normalize("NFKC", title or "")
    t = _FEAT.sub("", t)
    t = _FEAT_TAIL.sub("", t)
    return _PUNCT.sub("", t.lower())


def base(title: str) -> str:
    """再去掉版本標記 (THE FIRST TAKE / Remix / ver. …) 的歌名。"""
    t = unicodedata.normalize("NFKC", title or "")
    t = _FEAT.sub("", t)
    for p in _VERSION:
        t = p.sub("", t)
    t = _FEAT_TAIL.sub("", t)
    return _PUNCT.sub("", t.lower())


def classify(name: str, ours: set) -> str:
    if core(name) in ours:
        return "album"
    if base(name) in ours:
        return "version"
    return "new"


def unmatched_hashtag_count(title: str, queue: dict) -> int:
    """未匹配的 shorts 裡, 標題帶 #歌名 的有幾支 (預熱片)。"""
    want = core(title)
    if not want:
        return 0
    n = 0
    for it in queue.get("__unmatched", []):
        tags = re.findall(r"#([^#\s]+)", it.get("title", ""))
        if any(core(t) == want for t in tags):
            n += 1
    return n


def _md(d: str) -> str:
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", d or ""):
        return "日期未知"
    y, m, dd = d.split("-")
    return f"{int(m)}/{int(dd)}"


def run(tracks: list, state: dict | None, ours: set, queue: dict, today: date):
    """回傳 (新狀態, 報告行)。tracks: Apple 回來的 track 物件; state: 舊狀態 (None = 第一次跑)。"""
    if not tracks:
        return state, ["[release] ⚠ Apple Music 回傳 0 首 (可能暫時異常), 今天略過"]
    if state is None:
        state = {"artistId": ARTIST_ID, "tracks": {}}
        for r in tracks:
            state["tracks"][str(r["trackId"])] = {
                "name": r["trackName"], "collection": r.get("collectionName"),
                "releaseDate": (r.get("releaseDate") or "")[:10], "kind": "baseline",
                "firstSeen": today.isoformat()}
        return state, [f"[release] 初始化: 記下 Apple Music 上 {len(tracks)} 筆, 今天不通知"]

    seen = state["tracks"]
    fresh = []
    for r in tracks:
        tid = str(r["trackId"])
        if tid in seen:
            continue
        rec = {"name": r["trackName"], "collection": r.get("collectionName"),
               "releaseDate": (r.get("releaseDate") or "")[:10], "kind": classify(r["trackName"], ours),
               "firstSeen": today.isoformat(), "url": r.get("trackViewUrl"),
               "artist": r.get("artistName")}
        seen[tid] = rec
        fresh.append(rec)

    lines = []
    # ★ 新歌: 每天都列, 直到站上有這首 (同一首的單曲版 / 專輯版合成一條)
    pending = {}
    for rec in seen.values():
        if rec.get("kind") != "new" or core(rec["name"]) in ours:
            continue
        k = core(rec["name"])
        # 同一首有多筆時挑發行日最早的; 沒有發行日的排最後
        if k not in pending or (rec["releaseDate"] or "9999") < (pending[k]["releaseDate"] or "9999"):
            pending[k] = rec
    for rec in sorted(pending.values(), key=lambda r: r["releaseDate"] or "9999"):
        rel, first = rec["releaseDate"], rec["firstSeen"]
        if not rel:
            # Apple 有時先上架、還沒給發行日: 從第一次看到那天起算
            n = (today - date.fromisoformat(first)).days
            when = "發行日未公布, " + ("今天出現在 Apple Music" if n <= 0 else f"上架已 {n} 天還沒建檔")
        elif rel > today.isoformat():
            when = f"即將發行 ({_md(rel)})"
        else:
            when = f"{_md(rel)} 發行, " + ("今天剛出現" if first == today.isoformat()
                                            else f"已過 {(today - date.fromisoformat(rel)).days} 天還沒建檔")
        who = f" — {rec['artist']}" if rec.get("artist") and "にしな" not in rec["artist"] and "nishina" not in rec["artist"].lower() else ""
        lines.append(f"  ★ 新歌: {rec['name']}{who} ({rec['collection']}) · {when}")
        n = unmatched_hashtag_count(rec["name"], queue)
        if n:
            lines.append(f"      未匹配的 shorts 裡有 {n} 支帶 #{rec['name']}")
        if rec.get("url"):
            lines.append(f"      {rec['url']}")
    for rec in fresh:
        if rec["kind"] == "version":
            lines.append(f"  ・既有歌的新版本: {rec['name']} ({rec['collection']}, {_md(rec['releaseDate'])})")
        elif rec["kind"] == "album":
            lines.append(f"  ・既有歌收進新專輯: {rec['name']} → {rec['collection']} ({_md(rec['releaseDate'])})")

    head = f"[release] ★ 新歌 {len(pending)} 首" if pending else "[release] 無新歌"
    if not lines:
        return state, [head + f" (Apple Music {len(tracks)} 筆, 都已收錄)"]
    return state, [head] + lines


def fetch():
    req = urllib.request.Request(LOOKUP_URL, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.load(r)
    return [x for x in d.get("results", []) if x.get("wrapperType") == "track" and x.get("trackId")]


def main():
    rp = os.environ.get("REPORT_PATH")
    def out(lines):
        text = "\n".join(lines) + "\n"
        sys.stdout.write(text)
        if rp:
            Path(rp).write_text(text, encoding="utf-8")
    try:
        tracks = fetch()
    except Exception as e:  # 網路 / 解析失敗: 只報告, 不動狀態
        out([f"[release] ⚠ Apple Music 查詢失敗 ({type(e).__name__}), 今天略過"])
        return
    songs = json.loads(LYRICS_FILE.read_text(encoding="utf-8"))["songs"]
    ours = {core(s["title"]) for s in songs}
    queue = json.loads(QUEUE_FILE.read_text(encoding="utf-8")).get("queue", {}) if QUEUE_FILE.exists() else {}
    state = json.loads(STATE_FILE.read_text(encoding="utf-8")) if STATE_FILE.exists() else None
    state, lines = run(tracks, state, ours, queue, datetime.now(JST).date())
    if state is not None:
        STATE_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    out(lines)


if __name__ == "__main__":
    main()
