#!/usr/bin/env python3
"""
build_font_fallbacks.py — 字型還沒到時的替身 (@font-face local() + size-adjust / ascent-override)

慢網路像素字 (PX / PX10)、DotGothic16、粉圓要好幾秒才到, 之前先用系統字排:
系統字英數、「·」的寬度跟行高都跟像素字不一樣, 字一到 hero 換行、整頁往下推 (CLS)。
這支照 public/fonts/ 裡的字型檔量出每個字的寬度、上下高, 產生替身 family
(PX-fb / PX-JA-fb / PX10-fb / READ-fb / PX-fb-sp / DG-fb / DG-fb-hw), 寫進 public/css/site-shell.css 兩個註解標記之間。
整組包在 @supports 裡, WebKit (iOS 上所有瀏覽器 + Mac Safari) 不登記替身 (見 GUARD)。
font-family 裡替身排在網路字型後面、系統字前面 → 字到了就用不到, 畫面跟以前一樣。

- 英數: Arial 同寬的字 (Arial / Liberation Sans / Arimo …), 照「像素字寬 ÷ Arial 寬」分桶 (每桶 ±1%; ±2.5% 的時候長段落累積幾 px 就會多換一行), 各自 size-adjust
- 像素字比 Arial 寬 1.5 倍以上的 (全形 · “ ” ©, 半形 i l / ( ) [ ] …): 等寬字 (.6em) 縮放到像素字寬, 一樣分桶
- 中日文、箭頭、框線: 系統 CJK 字本來就 1em, 只對齊上下高度; 符號只收網路字型有的 (沒有的字字到前後都是系統字)
- 空白: 像素字有自己的空白 (3 格: 12px 字 .25em、10px 字 .3em, build_pixel_fonts.py 另外收的), 替身用等寬字 (.6em) 縮成一樣寬 → 字到前後空白一樣寬、都是整數 px。
  替身一定要收 U+20: 收空白的才會變成「第一個可用字型」(行高照它算)
- unicode-range 只收網路字型有的字 → 沒有的字字到前後都走後面的系統字

重切像素字 (build_pixel_fonts.py) 之後重跑一次就好 (新字會進對的桶):
    python scripts/build_font_fallbacks.py
依賴: pip install fonttools brotli
"""
import math
import sys
from collections import defaultdict
from pathlib import Path

from fontTools.ttLib import TTFont

ROOT = Path(__file__).parent.parent
FONTS = ROOT / "public" / "fonts"
CSS = ROOT / "public" / "css" / "site-shell.css"
MARK = ("/* 字型替身: scripts/build_font_fallbacks.py 產生, 別手改 */", "/* 字型替身結束 */")

# local() 用字型的全名 / PostScript 名比對 (不是 family 名), 所以兩種都列。順序: Apple → Windows → Linux → Android
# 蘋方不能寫 family 名 (PingFang TC): Mac 的 Firefox 找得到, 但字形整個對不上 (「天」畫成別的字), 全形空格也會多出一個字
LAT = ("local('Arial'), local('ArialMT'), local('Liberation Sans'), local('LiberationSans'), local('Arimo'), "
       "local('Helvetica'), local('Roboto'), local('Roboto-Regular')")
MONO = ("local('Menlo'), local('Menlo-Regular'), local('Courier New'), local('CourierNewPSMT'), local('Liberation Mono'), "
        "local('LiberationMono'), local('DejaVu Sans Mono'), local('DejaVuSansMono'), local('Droid Sans Mono'), "
        "local('DroidSansMono'), local('Roboto Mono')")
_CJK = ("local('Noto Sans CJK TC'), local('NotoSansCJKtc-Regular'), local('Noto Sans TC'), local('Source Han Sans TC'), "
        "local('WenQuanYi Zen Hei'), local('Droid Sans Fallback')")
CJK_TC = ("local('PingFangTC-Regular'), local('PingFang TC Regular'), local('Microsoft JhengHei'), local('MicrosoftJhengHeiRegular'), "
          + _CJK)
CJK_JA = ("local('Hiragino Sans W3'), local('HiraginoSans-W3'), local('Yu Gothic Regular'), local('YuGothic-Regular'), "
          "local('Noto Sans CJK JP'), local('NotoSansCJKjp-Regular'), local('Microsoft JhengHei'), "
          "local('MicrosoftJhengHeiRegular'), " + _CJK + ", local('PingFangTC-Regular'), local('PingFang TC Regular')")
# 字型檔沒有空白時的空白替身 (以前的像素字子集): 跟後面的系統字堆疊 (PingFang TC / 正黑體 / sans-serif; 日文 Hiragino / Yu Gothic)
# 拿到的同一套, 字到之後空白一樣寬。現在像素字都有空白, 走 family() 裡等寬字那條
_SP = ("local('Arial'), local('ArialMT'), local('Liberation Sans'), local('LiberationSans'), local('Arimo'), "
       "local('Roboto'), local('Roboto-Regular')")
SP_TC = ("local('PingFangTC-Regular'), local('PingFang TC Regular'), local('Microsoft JhengHei'), local('MicrosoftJhengHeiRegular'), "
         + _SP)
SP_JA = "local('Hiragino Sans W3'), local('HiraginoSans-W3'), local('Yu Gothic Regular'), local('YuGothic-Regular'), " + _SP
# WebKit (iPhone / iPad 上所有瀏覽器、Mac Safari) 只吃 size-adjust、不認 ascent / descent / line-gap-override,
# 替身寬度對了、行高沒對, 模擬起來公演清單頁反而更跳 (最大位移 8px → 116px)。所以 WebKit 整組替身都不登記:
# 沒登記的 family 名在 font-family 裡直接跳過, 字型堆疊就跟加替身之前一模一樣。
# @supports 測不到 @font-face 的描述子, 只能認引擎: font: -apple-system-body (Dynamic Type 字) 只有 WebKit 認,
# -webkit-touch-callout 只有 iOS WebKit 認 (多一道保險)。Chrome / Firefox 兩個都不認 → 照常用替身。
# 不認 @supports 的老瀏覽器整段跳過 = 沒替身, 錯也是錯在安全那邊
GUARD = ("@supports not ((font: -apple-system-body) or (-webkit-touch-callout: none)) {", "}")
CJK_R = "U+3000-30FF, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FE30-FE4F, U+FF00-FFEF"
# U+2300-23FF (⏸ ⏭ ⌘ …)、U+2600-27BF (★ ☰ …) 也算符號: 只收網路字型真的有的, 照 CJK 那套 1em 系統字對齊上下高。
# ♀ ♂ ♪ (2640 / 2642 / 266A) 跳過, 照舊走等寬字: 等寬字一定有這三個字, 正黑體不一定有 ♪
# (⏸ ⚙ 這類常見 CJK 系統字多半也沒有, 沒有的話照舊用後面的系統字, 跟以前一樣)
SYM_R = ("U+2014, U+2026, U+203B, U+2160-216B, U+2190-21FF, U+2300-23FF, U+2460-2473, U+2500-25FF, "
         "U+2600-263F, U+2641, U+2643-2669, U+266B-27BF")

# Arial 的 advance (units/2048; Liberation Sans 跟它同寬)。像素字 / 粉圓有、這裡沒有的字不進替身
ARIAL = {
    0x21: 569, 0x22: 727, 0x23: 1139, 0x24: 1139, 0x25: 1821, 0x26: 1366, 0x27: 391, 0x28: 682, 0x29: 682,
    0x2A: 797, 0x2B: 1196, 0x2C: 569, 0x2D: 682, 0x2E: 569, 0x2F: 569, 0x30: 1139, 0x31: 1139, 0x32: 1139,
    0x33: 1139, 0x34: 1139, 0x35: 1139, 0x36: 1139, 0x37: 1139, 0x38: 1139, 0x39: 1139, 0x3A: 569, 0x3B: 569,
    0x3C: 1196, 0x3D: 1196, 0x3E: 1196, 0x3F: 1139, 0x40: 2079, 0x41: 1366, 0x42: 1366, 0x43: 1479,
    0x44: 1479, 0x45: 1366, 0x46: 1251, 0x47: 1593, 0x48: 1479, 0x49: 569, 0x4A: 1024, 0x4B: 1366,
    0x4C: 1139, 0x4D: 1706, 0x4E: 1479, 0x4F: 1593, 0x50: 1366, 0x51: 1593, 0x52: 1479, 0x53: 1366,
    0x54: 1251, 0x55: 1479, 0x56: 1366, 0x57: 1933, 0x58: 1366, 0x59: 1366, 0x5A: 1251, 0x5B: 569, 0x5C: 569,
    0x5D: 569, 0x5E: 961, 0x5F: 1139, 0x60: 682, 0x61: 1139, 0x62: 1139, 0x63: 1024, 0x64: 1139, 0x65: 1139,
    0x66: 569, 0x67: 1139, 0x68: 1139, 0x69: 455, 0x6A: 455, 0x6B: 1024, 0x6C: 455, 0x6D: 1706, 0x6E: 1139,
    0x6F: 1139, 0x70: 1139, 0x71: 1139, 0x72: 682, 0x73: 1024, 0x74: 569, 0x75: 1139, 0x76: 1024, 0x77: 1479,
    0x78: 1024, 0x79: 1024, 0x7A: 1024, 0x7B: 684, 0x7C: 532, 0x7D: 684, 0x7E: 1196, 0xA9: 1509, 0xB0: 819,
    0xB1: 1124, 0xB2: 682, 0xB7: 682, 0xD7: 1196, 0xE9: 1139, 0x14D: 1139, 0x1D0: 455, 0x3B2: 1178,
    0x2013: 1139, 0x2014: 2048, 0x201C: 682, 0x201D: 682, 0x2026: 2048, 0x2039: 682, 0x203A: 682,
    0x203C: 1024, 0x2190: 2048, 0x2191: 1024, 0x2192: 2048, 0x2193: 1024, 0x2212: 1196, 0x2248: 1124,
    0x2260: 1124, 0x2264: 1124, 0x2265: 1124, 0x2500: 1451, 0x25A0: 1237, 0x25B2: 2027, 0x2640: 1536,
    0x2642: 1536, 0x266A: 1024,
}


def advances(path: Path) -> dict[int, float]:
    f = TTFont(path)
    upm = f["head"].unitsPerEm
    hmtx = f["hmtx"]
    return {cp: hmtx[g][0] / upm for cp, g in f.getBestCmap().items()}


def ranges(cps) -> str:
    cps = sorted(cps)
    out, i = [], 0
    while i < len(cps):
        j = i
        while j + 1 < len(cps) and cps[j + 1] == cps[j] + 1:
            j += 1
        out.append(f"U+{cps[i]:X}" if i == j else f"U+{cps[i]:X}-{cps[j]:X}")
        i = j + 1
    return ", ".join(out)


def parse_ranges(s: str) -> set[int]:
    out = set()
    for part in filter(None, (p.strip() for p in s.split(","))):
        a, _, b = part[2:].partition("-")
        out.update(range(int(a, 16), int(b or a, 16) + 1))
    return out


def pct(v: float) -> str:
    return f"{v * 100:.1f}".rstrip("0").rstrip(".") + "%"


def face(fam, src, rng, size, asc, desc) -> str:
    sz = f" size-adjust: {pct(size)};" if abs(size - 1) > 1e-6 else ""
    # size-adjust 會連 ascent-override 一起放大, 所以先除掉
    ov = f" ascent-override: {pct(asc / size)}; descent-override: {pct(desc / size)}; line-gap-override: 0%;"
    return f"@font-face {{ font-family: '{fam}'; src: {src}; unicode-range: {rng};{sz}{ov} }}"


def vmetrics(path: Path) -> tuple[float, float]:
    f = TTFont(path)
    upm = f["head"].unitsPerEm
    return f["hhea"].ascent / upm, -f["hhea"].descent / upm


def cmap_union(pattern: str) -> set[int]:
    return {cp for p in sorted(FONTS.glob(pattern)) for cp in TTFont(p).getBestCmap()}


def family(fam, font, space, cjk, extra_cjk="", slices="") -> list[str]:
    """一個替身 family: 空白 + 英數分桶 + 全形標點 + CJK"""
    path = FONTS / font
    have = cmap_union(slices or font)
    adv = advances(path)
    asc, desc = vmetrics(path)
    sym = parse_ranges(extra_cjk + ", " + SYM_R)
    arial = {cp: w / 2048 for cp, w in ARIAL.items()}
    half, mono = [], []
    for cp, w in adv.items():
        if not (0x21 <= cp < 0x2E80) or cp in sym or not w or cp not in arial:
            continue
        r = w / arial[cp]
        if r >= 1.5 or (w >= 0.9 and arial[cp] < 0.8):
            # 像素字比 Arial 寬很多的: 全形 · “ ” ©, 還有半形的 i l / ( ) [ ] - ' { } (像素字一格至少 .33em)。
            # 拿 Arial 放大 1.5 倍以上會又粗又高, 改用等寬字 (.6em) 縮放到像素字寬
            mono.append((cp, w / 0.6))
        else:
            # 其他都用 Arial 縮放。以前多擋了一條「寬度 < .9em」, 粉圓的 M W 本身就 .9em 以上, 兩邊都不收 (字到時小跳)
            half.append((cp, r))
    out = [f"/* {fam} ({font}) */"]
    if space and adv.get(0x20):
        # 字型有空白: 等寬字縮到一樣寬 (像素字 3 格 → 12px 字 3px), 字還沒到的時候空白就跟字到之後一樣寬
        out.append(face(fam, MONO, "U+20", adv[0x20] / 0.6, asc, desc))
    elif space:
        out.append(face(fam, space, "U+20", 1, asc, desc))
    bins = defaultdict(list)
    for cp, r in half:
        bins[round(math.log(r) / math.log(1.02))].append((cp, r))
    for k in sorted(bins):
        items = bins[k]
        size = math.exp(sum(math.log(r) for _, r in items) / len(items))
        out.append(face(fam, LAT, ranges(cp for cp, _ in items), size, asc, desc))
    mbins = defaultdict(list)
    for cp, r in mono:
        mbins[round(math.log(r) / math.log(1.05))].append((cp, r))
    for k in sorted(mbins):
        items = mbins[k]
        size = math.exp(sum(math.log(r) for _, r in items) / len(items))
        out.append(face(fam, MONO, ranges(cp for cp, _ in items), size, asc, desc))
    # 符號 (● ★ ♪ 箭頭 …) 只收網路字型真的有的: 沒有的字字到之後也是系統字畫, 替身收了的話會變成替身那套 CJK 字的樣子
    # (live/full 的「● LIVE」字到之後點點變大)。中日文整段收: 不在子集裡的字前後都是同一套系統 CJK 字
    out.append(face(fam, cjk, ranges(sym & have) + ", " + CJK_R, 1, asc, desc))
    return out


def build() -> str:
    out = []
    out += family("PX-fb", "pixel/fp12-site-zh_hant.woff2", SP_TC, CJK_TC)
    out += family("PX-JA-fb", "pixel/fp12-site-ja.woff2", SP_JA, CJK_JA)
    out += family("PX10-fb", "pixel/fp10-site-zh_hant.woff2", SP_TC, CJK_TC)
    # 粉圓自己的 unicode-range 就不含空白 (字到之後行高也照系統字), 替身也不收空白, 前後一樣
    out += family("READ-fb", "openhuninn/oh-00.woff2", None, CJK_TC, "U+203C, U+22EF", "openhuninn/oh-*.woff2")
    # live 三頁的像素字後面接 DotGothic16: 空白替身用等寬字縮到像素字空白的寬度 (像素字現在自己有空白, 字到之後都用它的),
    # 高度照像素字。跟上面 PX-fb 的空白替身一樣; live 範本 (live/*.template.html) 還指名這個 family, 留著
    px12 = FONTS / "pixel/fp12-site-zh_hant.woff2"
    asc, desc = vmetrics(px12)
    out.append("/* PX-fb-sp: live 三頁 (像素字 → DotGothic16) 的空白 */")
    out.append(face("PX-fb-sp", MONO, "U+20", advances(px12).get(0x20, 0.5) / 0.6, asc, desc))
    # DotGothic16: 半形一律 .5em 等寬 (空白也有) → 等寬字 .6 縮成 .5
    dg = FONTS / "dotgothic16/dg16-site.woff2"
    asc, desc = vmetrics(dg)
    adv = advances(dg)
    half = [cp for cp, w in adv.items() if 0x20 <= cp < 0x2E80 and abs(w - 0.5) < 1e-6]
    out.append("/* DG-fb (dotgothic16/dg16-site.woff2) */")
    out.append(face("DG-fb", MONO, ranges(half), 0.5 / 0.6, asc, desc))
    full = [cp for cp, w in adv.items() if 0x20 <= cp < 0x2E80 and w >= 0.9]
    out.append(face("DG-fb", CJK_JA, ranges(full) + ", " + CJK_R, 1, asc, desc))
    # live 三頁內文是 DotGothic16 → 粉圓: 粉圓先到的那零點幾秒, 英數會先用粉圓排 (比 .5em 窄), DotGothic16 一到又變寬,
    # 360 寬剛好卡在換行邊緣的那行就折一下再折回來。半形另外開一個名字排在粉圓前面, 粉圓先到也照 .5em 排
    out.append("/* DG-fb-hw: live 三頁內文的半形 (排在粉圓前面) */")
    out.append(face("DG-fb-hw", MONO, ranges(half), 0.5 / 0.6, asc, desc))
    return "\n".join(out)


def main():
    css = CSS.read_text(encoding="utf-8")
    a, b = css.find(MARK[0]), css.find(MARK[1])
    if a < 0 or b < a:
        sys.exit(f"{CSS} 找不到替身標記")
    new = css[: a + len(MARK[0])] + "\n" + GUARD[0] + "\n" + build() + "\n" + GUARD[1] + "\n" + css[b:]
    if new != css:
        CSS.write_text(new, encoding="utf-8")
    print(f"✓ {CSS.relative_to(ROOT)}: {build().count('@font-face')} 條替身 @font-face")


if __name__ == "__main__":
    main()
