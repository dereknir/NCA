#!/usr/bin/env python3
"""
build_full_live.py — 完整 Live 的素材 → src/data/full_live.json

完整 Live = 把同一首歌、不同場次的演唱會 shorts 照歌詞順序一句一句接起來播完整首。
這裡只負責整理素材, 怎麼排段、能不能完整播放由 src/lib/fullLive.ts 決定 (建站和瀏覽器共用同一套)。

讀:
  src/data/shorts_by_song.json   審完 (status=done) 的 shorts, import_anchors.py 產出
  data/lyrics.json               每首歌的歌詞句子
  data/short_durations.json      影片長度 (fetch_short_durations.py), 判斷最後一句有沒有唱完要用
  data/full_live_overrides.json  人工例外: ends = 某支 short 最後一句確認唱完的秒數 (句長估太保守時用)
                                           skip = 確認沒人拍到、可以跳過的句子 (→ songs[].skip)
                                           extra = 官方長片補段 (→ shorts[] 裡 long: true 的項目)
                                           cuts = 人工確認過的切點 {歌: {影片: {in: {句: 秒}, out: {句: 秒}}}} (→ ci / co)
                                           avoid = 不准用某支影片唱的句子 {歌: {影片: [句]}} (→ no)
  data/full_live_vocals.json     人聲分離量到的起音 / 唱完時間 (scripts/full_live_vocals.py), 決定切點用
  data/full_live_timeline.json   照原版時間軸接好的段落 (scripts/experiments/live_timeline/tl_export.py; → songs[].tl):
                                 切點對過拍、補上前奏 / 間奏 / 尾奏。網站的排法跟它算的時候一樣才會採用 (fullLive.ts 的 plan())
  data/full_live_loudness.json   每支影片播出來比錄音室版大聲幾 dB (scripts/experiments/live_timeline/tl_loud.py; → songs[].lv):
                                 換段時音量不跳用的, 每段調小多少由 fullLive.ts 的 level() 在排的時候算
  data/full_live_cues.json       每一句實際開口的秒數 (scripts/full_live_cues.py, 不看標註另外量的; → shorts[].lc): 歌詞亮起用,
                                 切點不用。量的時候的標註跟現在不一樣的句子不帶 (標註改過, 那個秒數唱的可能已經不是這一句)
                                 同一份裡的 keep (換手之後前一句的尾音由下一段唱到幾秒) → songs[].keep
  data/partial_live_timeline.json、data/partial_live_vocals.json
                                 留席 (湊不齊的歌用錄音室版當底) 的接法和切點 (scripts/experiments/partial_live)
                                 切點裡「最後一句唱完的時間」也會放進 full_live.json (→ shorts[].vt), 見 partial_tail()
寫:
  src/data/partial_live.json     { songs: { id: { ref, at, rate, wait, no, vocals, tl } } }: 上面兩個併成一份, 欄位說明見 src/lib/partialLive.ts
  src/data/full_live.json        { songs: [{ id, title, lines, L, shorts, skip, tl, lv, keep }] }
    L       每句大概多長 (秒): 只用 live 量 (同一支 short 相鄰兩句的時間差取中位數),
            錄音室版速度不同不拿來算; 量不到的句子用整首的中位數
    shorts  live 和其他版本 (MV 等) 都放, 純演奏的不放; am = [[句, 秒], …]
            end = 最後一句唱完的秒數 (只有 overrides 有填的才有)
            long = 官方長片補段 (overrides 的 extra), 不算進「幾支 shorts」; 句長 L 也只用 shorts 量
            vo = [[句, 起音, 前一段人聲結束], …]  vt = [句, 唱完, 下一句起音 | null, 人聲唱到影片結束 0/1]
                 (full_live_vocals.py 量的, 只有量過的影片才有; 它只量已經上架的歌,
                  還沒上架的歌有留席量過的就拿那邊的 vt 補, 見 partial_tail())
            lc = [[句, 開口秒數], …]  歌詞亮起用的時間 (full_live_cues.py 量的; 沒列的句子照 am / vo)

    python scripts/build_full_live.py
"""
import json
import re
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
BY_SONG = ROOT / "src" / "data" / "shorts_by_song.json"
LYRICS = ROOT / "data" / "lyrics.json"
DURS = ROOT / "data" / "short_durations.json"
OVERRIDES = ROOT / "data" / "full_live_overrides.json"
VOCALS = ROOT / "data" / "full_live_vocals.json"
TIMELINE = ROOT / "data" / "full_live_timeline.json"
LOUDNESS = ROOT / "data" / "full_live_loudness.json"
CUES = ROOT / "data" / "full_live_cues.json"
OUT = ROOT / "src" / "data" / "full_live.json"
PARTIAL_TL = ROOT / "data" / "partial_live_timeline.json"
PARTIAL_VOCALS = ROOT / "data" / "partial_live_vocals.json"
PARTIAL_OUT = ROOT / "src" / "data" / "partial_live.json"


def clean_title(t: str) -> str:
    t = re.sub(r"#\S+", "", t)
    return re.sub(r"\s+", " ", t).strip()


def line_lengths(n: int, live: list[dict]) -> list[float]:
    found = {}
    for l in range(n):
        ds = [s["am"][l + 1] - s["am"][l] for s in live
              if l in s["am"] and l + 1 in s["am"] and 0 < s["am"][l + 1] - s["am"][l] < 20]
        if ds:
            found[l] = statistics.median(ds)
    fallback = statistics.median(found.values()) if found else 4.0
    return [round(found.get(l, fallback), 2) for l in range(n)]


def partial_tail(short: dict, L: list[float], cut: dict | None, cut_off: list[int]):
    """留席量到的「最後一句唱完的時間」要不要給完整 Live 用 → vt 或 None

    一支 short 的最後一句有沒有唱完, fullLive.ts 先看影片夠不夠長 (錨點 + 句長 − 0.3 秒), 不夠長就要有量測才算。
    full_live_vocals.py 只量已經上架的歌: 還在留席的歌永遠沒有量測, 留席那邊卻量過、也拿那支唱那一句 —
    同一句留席有現場、完整 Live 當成沒人唱完, 留席的空位補滿了歌也搬不過來。
    所以句長判斷不了的那一句, 留席有量就用留席的; 句長夠的不動 (切點照舊)。
    cut_off = 留席量到頭尾沒拍全的句子 (no): 那種的唱完時間不能當成有唱完。
    """
    tail = (cut or {}).get("tail")
    if not tail or short.get("long") or not short["am"]:
        return None
    last, t = short["am"][-1]
    if tail[0] != last or last in cut_off:
        return None
    long_enough = bool(short.get("dur")) and short["dur"] >= t + L[last] - 0.3
    return None if long_enough else tail


def build_partial():
    """留席: 完整 Live 的素材之外多出來的資料 (錄音室版是哪支、每句的時間、接好的段落)"""
    if not PARTIAL_TL.exists():
        return
    vocals = json.loads(PARTIAL_VOCALS.read_text(encoding="utf-8")) if PARTIAL_VOCALS.exists() else {}
    out = {}
    for sid, s in sorted(json.loads(PARTIAL_TL.read_text(encoding="utf-8"))["songs"].items()):
        x = {k: s[k] for k in ("ref", "at", "rate", "wait", "no") if s.get(k)}
        cut = {v: {k: c[k] for k in ("on", "tail") if c.get(k)} for v, c in vocals.get(sid, {}).items()}
        if cut:
            x["vocals"] = cut
        if s.get("segs") and not s.get("hold"):   # hold: 接好了但先不開放播, 只顯示進度 (songs.json)
            x["tl"] = {k: s[k] for k in ("base", "segs", "src", "known") if s.get(k)}
        out[sid] = x
    PARTIAL_OUT.write_text(json.dumps({"songs": out}, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"✓ {PARTIAL_OUT.relative_to(ROOT)} ({len(out)} 首)")


def main():
    by_song = json.loads(BY_SONG.read_text(encoding="utf-8"))["by_song"]
    lyrics = {s["id"]: s for s in json.loads(LYRICS.read_text(encoding="utf-8"))["songs"]}
    durs = json.loads(DURS.read_text(encoding="utf-8")) if DURS.exists() else {}
    overrides = json.loads(OVERRIDES.read_text(encoding="utf-8")) if OVERRIDES.exists() else {}
    ends, skips, extras = overrides.get("ends", {}), overrides.get("skip", {}), overrides.get("extra", {})
    cuts, avoid = overrides.get("cuts", {}), overrides.get("avoid", {})
    vocals = json.loads(VOCALS.read_text(encoding="utf-8")) if VOCALS.exists() else {}
    partial_vocals = json.loads(PARTIAL_VOCALS.read_text(encoding="utf-8")) if PARTIAL_VOCALS.exists() else {}
    partial_no = ({sid: s.get("no", {}) for sid, s in json.loads(PARTIAL_TL.read_text(encoding="utf-8"))["songs"].items()}
                  if PARTIAL_TL.exists() else {})
    timeline = json.loads(TIMELINE.read_text(encoding="utf-8")).get("songs", {}) if TIMELINE.exists() else {}
    loudness = json.loads(LOUDNESS.read_text(encoding="utf-8")).get("songs", {}) if LOUDNESS.exists() else {}
    cues = json.loads(CUES.read_text(encoding="utf-8")).get("songs", {}) if CUES.exists() else {}
    used = set()

    songs = []
    for sid, shorts in by_song.items():
        song = lyrics.get(sid)
        if not song or song.get("instrumental"):
            continue
        pool = []
        for x in shorts:
            if not x.get("anchors") or x.get("instrumental"):
                continue
            pool.append({
                "v": x["videoId"], "title": clean_title(x["title"]), "views": x["viewCount"],
                "dur": durs.get(x["videoId"]), "live": x.get("versionType") == "live",
                "type": x.get("versionType") or "other",
                "am": {a["line"]: a["t"] for a in x["anchors"]},
            })
        live = [s for s in pool if s["live"]]
        if not live:
            continue
        n = song["lyric_line_count"]
        L = line_lengths(n, live)
        shorts_out = []
        for s in pool:
            am = sorted([l, round(t, 2)] for l, t in s["am"].items() if 0 <= l < n)
            out = {**s, "am": am}
            e = ends.get(s["v"])
            if e and am:
                last_l, last_t = am[-1]
                # 對不上 (歌改了 / 最後一句換了 / 秒數不合理) 就不用, 免得把沒唱完的句子放進去
                if e.get("song", sid) != sid or e.get("line", last_l) != last_l or not last_t < e["t"] <= (s["dur"] or e["t"]) + 0.05:
                    print(f"⚠ overrides 的 {s['v']} 對不上現在的標記 (最後一句 [{last_l}]@{last_t}, dur={s['dur']}), 略過")
                else:
                    out["end"] = e["t"]
                    used.add(s["v"])
            shorts_out.append(out)
        # 官方長片 (完整 live 影片 / Official Audio) 補 shorts 沒拍到的句子: 每塊只標要補的那幾句 + 最後一句唱完的 end,
        # 免得一支長片把整首都包走 (排段是「一支撐越多句越好」)
        for b in extras.get(sid, []):
            am = sorted([l, round(t, 2)] for l, t in b["am"] if 0 <= l < n)
            if not am or not am[-1][1] < b["end"] or any(am[k][1] >= am[k + 1][1] for k in range(len(am) - 1)):
                print(f"⚠ overrides extra {sid} {b['v']} 的時間對不上, 略過")
                continue
            shorts_out.append({"v": b["v"], "title": b["title"], "views": b.get("views", 0), "dur": b.get("dur"),
                               "live": b["type"] == "live", "type": b["type"], "am": am, "end": b["end"], "long": True})
        for x in shorts_out:
            # 人工確認過的切點 (cuts) / 不准拿來唱的句子 (avoid)
            c = cuts.get(sid, {}).get(x["v"], {})
            if c.get("in"):
                x["ci"] = sorted([int(l), t] for l, t in c["in"].items())
            if c.get("out"):
                x["co"] = sorted([int(l), t] for l, t in c["out"].items())
            if avoid.get(sid, {}).get(x["v"]):
                x["no"] = sorted(avoid[sid][x["v"]])
            # 歌詞時間: 這支影片 (長片是這一塊) 標到的句子, 而且標註還是量的時候那個秒數
            at = dict(x["am"])
            lc = [[l, t] for l, t, a in cues.get(sid, {}).get(x["v"], {}).get("on", []) if l in at and abs(at[l] - a) < 0.005]
            if lc:
                x["lc"] = lc
            vx = vocals.get(sid, {}).get(x["v"])
            if not vx:
                vt = partial_tail(x, L, partial_vocals.get(sid, {}).get(x["v"]), partial_no.get(sid, {}).get(x["v"], []))
                if vt:
                    x["vt"] = vt
                continue
            lines_here = {l for l, _ in x["am"]} | ({max(l for l, _ in x["am"]) + 1} if x.get("long") else set())
            vo = [o for o in vx.get("on", []) if o[0] in lines_here]
            if vo:
                x["vo"] = vo
            if vx.get("tail") and not x.get("long") and vx["tail"][0] == x["am"][-1][0]:
                x["vt"] = vx["tail"]
        entry = {
            "id": sid,
            "title": song["title"],
            "lines": [{"ja": l.get("ja") or "", "zh": l.get("zh") or ""} for l in song["lyric_lines"]],
            "L": L,
            "shorts": shorts_out,
        }
        skip = sorted(l for l in skips.get(sid, {}).get("lines", []) if 0 <= l < n)
        if skip:
            entry["skip"] = skip
        if sid in timeline:
            entry["tl"] = timeline[sid]
        # 只帶這首歌播得到的影片: 它的 shorts 和時間軸補段用到的
        here = {x["v"] for x in shorts_out} | {g["v"] for g in timeline.get(sid, {}).get("segs", [])}
        lv = {v: x for v, x in sorted(loudness.get(sid, {}).items()) if v in here}
        if lv:
            entry["lv"] = lv
        keep = {v: c["keep"] for v, c in sorted(cues.get(sid, {}).items()) if c.get("keep") and v in here}
        if keep:
            entry["keep"] = keep
        songs.append(entry)
    for v in sorted(set(ends) - used):
        print(f"⚠ overrides 的 {v} 沒有用到 (不在素材裡或對不上)")

    songs.sort(key=lambda s: s["id"])
    OUT.write_text(json.dumps({"meta": {"songs": len(songs)}, "songs": songs}, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"✓ {OUT.relative_to(ROOT)} ({len(songs)} 首有 live shorts)")
    build_partial()


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
