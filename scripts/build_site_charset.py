#!/usr/bin/env python3
"""
build_site_charset.py — 掃出「像素字型會渲染到」的全站字集 → data/site_charset.txt

像素字型 (fusion-pixel 12px) 只鋪在 UI 外殼: 導航/標題/按鈕/badge/歌名。
歌詞內文/新聞標題等長文保留 Noto, 所以字集不需要收整份歌詞 — 但「歌名/專輯名」
會在像素標題出現, 要收。缺字的下場是 per-glyph fallback 混排, 很醜, 寧可多收。

掃描來源:
  src/config.ts                     導航/站名/文案
  src/pages/**/*.astro              頁面 UI 文字 (粗剝 tag/code, 過收無害)
  src/layouts/*.astro, src/components/**/*.astro (元件連 client script 一起掃), src/lib/*.ts
  src/content/translations/*.md     只取 frontmatter title/artist/album
  live/*.template.html              live 三頁的靜態 UI 文字
  public/gacha/*                    扭蛋頁 UI + objects.json (小物名、歌名、歌詞行)
  public/img/room/win/scenes.json   窗景的名字
  public/js/site-shell.js 等         全站外殼 (指令列 / 快捷鍵說明 / 靜態頁 hero / 首頁房間)
外加保險:
  ASCII 可見區 + 全形標點 + 平假名/片假名全表 + 常用 UI 緩衝字
"""
import io
import re
import sys
from pathlib import Path

ROOT = Path(__file__).parent.parent
OUT = ROOT / "data" / "site_charset.txt"

BUFFER = (
    "日文歌翻譯歌詞宇宙索引星圖巡演花絮卡日記作品集關於我演出設定匯入匯出存到完成"
    "播放暫停略過參戰蓋章年表公演史足跡版本純演奏標註未匹配已同步錯誤重試載入中"
    "探索查看全部最新精選篇個場支件類站點擊選擇開始下一支歡迎來的空間生活程式"
    "抽選背包收藏機台轉蛋確認取消關閉刪除編輯儲存複製分享搜尋篩選排序統計"
)


def strip_markup(text: str, keep_script: bool = False) -> str:
    """keep_script=True 用於工具頁 (live/annotator): UI 字串藏在 JS 裡
    (縣名/按鈕文案), 像素字型會渲染到, 必須收進字集。over-collect 無害。"""
    if not keep_script:
        text = re.sub(r"<script[\s\S]*?</script>", " ", text, flags=re.I)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    return text


def frontmatter_fields(md: str) -> str:
    m = re.match(r"^---\n([\s\S]*?)\n---", md)
    if not m:
        return ""
    picked = []
    for line in m.group(1).splitlines():
        if re.match(r"\s*(title|artist|album)\s*:", line):
            picked.append(line.split(":", 1)[1])
    return " ".join(picked)


def collect(scheduled: bool = True) -> str:
    """掃一遍來源, 回傳排好的字集 (不寫檔) — check_sync.py 也拿這個比 repo 裡那份有沒有過期。
    scheduled=False: 不掃排程會自己改的資料 (live/upcoming.json、live/data/*.json) —
    那幾個檔被排程推上來時不會重產字集, check_sync 對它們只警告, 不然每天的排程會讓之後每個 PR 都紅。"""
    chars: set[str] = set()

    for pattern in ["src/pages/**/*.astro", "src/layouts/*.astro"]:
        for p in ROOT.glob(pattern):
            chars |= set(strip_markup(p.read_text(encoding="utf-8")))
    # 元件的 UI 字串常寫在 client script 裡 (完整 Live 播放器的段落標籤等) → 連 script 一起收
    for p in ROOT.glob("src/components/**/*.astro"):
        chars |= set(strip_markup(p.read_text(encoding="utf-8"), keep_script=True))
    for p in ROOT.glob("src/lib/*.ts"):
        chars |= set(p.read_text(encoding="utf-8"))
    chars |= set((ROOT / "src" / "config.ts").read_text(encoding="utf-8"))

    # 全站像素統一 (2026-08): 內文也走像素字 → 內容全文都要進字集
    # (歌詞 ja/romaji/zh、翻譯筆記、日記、作品說明 — 缺一個字就混排 fallback)
    for coll in ["translations", "diary", "projects"]:
        for p in (ROOT / "src" / "content" / coll).glob("*.md"):
            chars |= set(strip_markup(p.read_text(encoding="utf-8")))

    for p in ROOT.glob("live/*.template.html"):
        chars |= set(strip_markup(p.read_text(encoding="utf-8"), keep_script=True))

    annot = ROOT / "public" / "annotate" / "index.html"
    if annot.exists():
        chars |= set(strip_markup(annot.read_text(encoding="utf-8"), keep_script=True))

    # 資料驅動、但會被「像素字型」渲染的字串: footprint 側欄 .sgh 顯示系列名/巡演名
    import json as _json
    sched: set[str] = set()   # 下面這段 (live/data、upcoming) 是排程會改的, 先收在這裡
    series = ROOT / "live" / "data" / "nishina_appearance_series.json"
    if series.exists():
        for s in _json.loads(series.read_text(encoding="utf-8"))["series"]:
            sched |= set(s["series"])
    tours = ROOT / "live" / "data" / "tour_stops.json"
    if tours.exists():
        stops_data = _json.loads(tours.read_text(encoding="utf-8"))
        for t in stops_data["tours"] + stops_data.get("planned", []):
            sched |= set(t["name"])
            for st in t["stops"]:
                sched |= set(st["venue"] + st["pref"])
    # Live 頁雷達的 tooltip: 出演名稱 / 場地, 加上 e+ 抓到的未來場次
    events = ROOT / "live" / "data" / "nishina_live_events.json"
    if events.exists():
        for a in _json.loads(events.read_text(encoding="utf-8"))["appearance"]:
            sched |= set(a["name"] + (a.get("venue") or ""))
    upcoming = ROOT / "live" / "upcoming.json"
    if upcoming.exists():
        for e in _json.loads(upcoming.read_text(encoding="utf-8"))["events"]:
            sched |= set(e["name"] + (e.get("venue") or "") + (e.get("pref") or ""))

    if scheduled:
        chars |= sched

    # 扭蛋 (public/gacha): UI 字串藏在 JS 裡; objects.json 的小物名、歌名、歌詞行 (日文 + 翻譯) 都會用像素字畫出來
    gacha = ROOT / "public" / "gacha"
    f = gacha / "index.html"
    if f.exists():
        chars |= set(strip_markup(f.read_text(encoding="utf-8"), keep_script=True))
    for f in gacha.glob("*.js"):
        chars |= set(f.read_text(encoding="utf-8"))
    objs = gacha / "objects.json"
    if objs.exists():
        chars |= set(objs.read_text(encoding="utf-8"))
    # 窗景的名字: 集滿一首歌時扭蛋頁會寫「解鎖窗景：○○」
    views = ROOT / "public" / "img" / "room" / "win" / "scenes.json"
    if views.exists():
        chars |= set(views.read_text(encoding="utf-8"))

    # 全站外殼: 指令列、快捷鍵說明的字串在 JS 跟 site-nav.json 裡; 歌詞宇宙、索引、星圖的 hero 寫在靜態 HTML
    # 歌詞索引整份內嵌在 public/kwic/index.html 裡, 下面連 script 一起掃
    for rel in ["public/js/site-shell.js", "public/js/n247i.js", "public/js/room.js", "src/data/site-nav.json",
                "public/kwic/index.html", "public/lyric-universe/index.html", "public/star-map/index.html"]:
        f = ROOT / rel
        if f.exists():
            chars |= set(strip_markup(f.read_text(encoding="utf-8"), keep_script=True))
    # 宇宙選單: 只收字串, 註解裡的字不會畫出來
    menu = ROOT / "public" / "js" / "universe.js"
    if menu.exists():
        chars |= set(re.sub(r"/\*[\s\S]*?\*/|//.*", " ", menu.read_text(encoding="utf-8")))

    chars |= set(BUFFER)
    chars |= {chr(c) for c in range(0x20, 0x7F)}          # ASCII 可見
    chars |= {chr(c) for c in range(0x3040, 0x3100)}      # ひらがな+カタカナ
    chars |= set("　、。・ー「」『』〜！？（）：…※→←↑↓")

    chars = {c for c in chars if (not c.isspace() or c == "　") and c.isprintable()}
    return "".join(sorted(chars))


def main():
    text = collect()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8")
    print(f"✓ {OUT.relative_to(ROOT)} — {len(text)} chars")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
