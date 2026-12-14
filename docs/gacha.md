# 歌詞卡ガチャ (/gacha/)

## 跑起來

```bash
npm run dev            # http://localhost:4321/gacha/
# 不開 astro: cd public && python -m http.server 8000 → http://localhost:8000/gacha/
```

要走 http (FontFace / fetch 不吃 file://)。字型用站根的 /fonts/pixel/,所以要從 public/ 當根目錄起 server。

## 卡池與稀有度

- 每張卡的身分 = `${songId}#${lineIndex}`,抽卡紀錄存在 localStorage (`nishina-gacha-log`),圖鑑從這裡算。
- 稀有度 `RATES` = LIVE 1 / SR 5 / R 16 / N 78。`CURATED` 填 `'nishina-plum#14'` 這種格式就生效,池子空了自動降級。
- 印刷 seed 顯示成 hex,同一個 seed 畫出同一張卡。
- `songUrl` 路由、`RATES`、`CURATED` 都在 index.html 頂部的 `===== 站長策展區 =====` 裡。
- `pool.json` 目前手動維護;LIVE 池 `live_pool.json` 由 `scripts/build_gacha_live_pool.py` 產生。

## 畫面

- 卡框 (N / R / SR / LIVE)、圖標、卡背、閃光、扭蛋機、旋鈕、扭蛋、開蛋、圖鑑格框、迷你卡、翻頁鈕、鎖頭都是像素圖,在 `public/gacha/art/*.png`。
- 原始檔在 `art/gacha/*.aseprite`,`art/gacha/preview/` 是動畫與排版的預覽。
- 扭蛋機場景 160×148,版面數字跟 `art/gacha/machine.aseprite`、`capsule_open.aseprite` 一致,改圖要一起改 `public/gacha/machine.js`。
- SR / LIVE 卡面的金色由 `engine.framePalette` 依歌曲主色微調;抽到時先蓋卡背再翻面,SR / LIVE 每 4 秒閃一次光。
- 字型走全站共用的 `/fonts/pixel/fp{12,10,8}-site-{ja,zh_hant}.woff2`,字集由 `scripts/build_site_charset.py` → `scripts/build_pixel_fonts.py` 產生 (已包含扭蛋的字)。

## 檔案

`public/gacha/`: index.html、engine.js (引擎, node 也能跑)、machine.js (扭蛋機)、backpack.js (圖鑑)、pool.json、live_pool.json、art/。
