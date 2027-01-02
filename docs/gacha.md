# 小物ガチャ (/gacha/)

每天轉扭蛋，收集にしな歌詞和 MV 裡出現的小東西 (199 個)。抽到的小物可以 360° 轉、看它出現的那句歌詞、點去聽那首歌。

## 規則

- 每天 3 次，午夜補；沒用完的可以存，最多 9 次 (幾天沒來一次補齊)。
- 一般抽 = 199 個裡隨機，不能指定歌。
- 抽到重複 → 1 片撥片。1 片撥片抽一次：指定一首**抽過、還沒集滿**的歌，或「？？？」= 隨機一首還沒遇過的歌。撥片抽到重複一樣給撥片。
- 紀錄存在瀏覽器 localStorage (`nishina-gacha-objects`)，沒有登入。換手機、換瀏覽器、iOS Safari 七天沒開被清掉，都靠引繼碼 (`NCA1.`、`NCA2.` 開頭；收藏冊右上的「引繼」，可以複製，也可以掃 QR) 搬回來。還原是整份蓋掉，不合併。窗外有掛東西的是 `NCA2.`，掛著的、解鎖過的窗景一起帶走；`NCA1.` 沒有這些，還原時窗外的不動。
- 集滿一首歌的小物，那首歌的窗景就解鎖，在首頁點窗簾掛 (窗簾拉上、小圖夾在布上挑：`public/js/room-drape.js`、`public/js/room-window-pick.js`，放不下時窗簾桿上的夾子帶著小圖走：`public/js/rail.js`；畫窗外：`public/js/room-window.js`，圖和清單在 `public/img/room/win/`)。解鎖過的歌記在 `nishina-window` 的 `got`，那首歌之後多了小物也不收回。剛集滿的還會寫進 `due`：下次回到房間窗簾是拉上的，拉開就是新的那張，演過就拿掉。
- 同一個瀏覽器可以同時開好幾個分頁，存檔只有一份：別的分頁改了就跟著換，抽之前也先重讀，不會拿舊的紀錄蓋掉剛收到或剛還原的。演出到一半被還原蓋掉的那一抽不算。

## 資料和圖

小物本體在本機 `~/nca-gacha-objects` 做 (轉盤管線、96px 原圖)，整理進網站用：

```bash
python3 scripts/gacha/build_objects.py        # → public/gacha/objects.json、obj/<id>.png、obj/atlas.png
python3 scripts/build_site_charset.py && python3 scripts/build_pixel_fonts.py   # 小物名、歌詞行有新字的話
```

- `objects.json`：`songs` (id、歌名、有沒有完整 Live) + `objects` (id、歌、名字、atlas 位置、出處、MV 時間點、`v`) + `atlas`。`v` 是那張轉盤的版本，`atlas` 是縮圖那張的版本；頁面的圖片網址都帶 `?v=<版本>`，WebKit (Safari) 才不會沿用記憶體裡的舊圖。換了哪張就只有那張的版本會變，其他的不用重新下載。
- 每個小物都有出處，三選一：歌詞那一句 (`ja`/`zh`，`l` = 歌詞頁第幾句，連結直接跳 `#L<l>`)、MV 裡的那一幕 (`scene`，歌詞沒唱到的)、歌名本身 (`title`)。歌詞句的字和翻譯以歌詞頁 (md) 為準。腳本找不到出處會直接停下來。
- 小物的 id 固定不變，存檔和引繼碼都靠它；新增的往後加。引繼碼裡的收集紀錄照 `objects` 的順序排、解鎖過的歌照 `songs` 的順序排，**不能重排、不能從中間刪**。
- `full` (有完整 Live) 是跑腳本當下看 `public/og/live-full/` 決定的；之後新增的完整 Live 要重跑才會連過去 (沒重跑的連到歌詞頁，那裡也有完整 Live 的按鈕)。
- `obj/<id>.png`：48 格轉盤，每格 128px；`obj/atlas.png`：96px 原圖 16 欄 (收藏冊縮圖)。

## 畫面

- 扭蛋機、旋鈕、扭蛋、開蛋是 `art/gacha/*.aseprite` 匯出的 `public/gacha/art/*.png`，場景 160×148，版面數字在 `public/gacha/machine.js`，改圖要一起改。
- 撥片 `art/gacha/coins.aseprite` → `public/gacha/art/coin-pick-{64,24}.png` (另一版 247 硬幣 `coin-247-*` 也在，換只要改 index.html 的圖檔名)。
- 側面還沒重畫好的小物列在 `build_objects.py` 的 `FRONT_ONLY`，`objects.json` 會帶 `still`，頁面上只看正面、不能轉。
- 轉盤照拖的距離轉，放手後靠摩擦慢慢停 (跟 `~/nca-gacha-objects/turntable/index.html` 同一套)。轉盤、出處、彈窗的樣式在 `item.js`、`item.css`，收納房間也用。
- 字走全站像素字，頁面自己的小檔在 build 時從 index.html + objects.json + machine.js 收字切出來。

## 收納房間 (/gacha/room/)

抽到的小物照真實大小擺進房間，從主房間書桌底下的箱子進去。

```bash
~/nca-gacha-objects/turntable/.venv/bin/python scripts/gacha/build_room.py   # → public/gacha/room/
```

- 一件一種視角一張圖 (四個方向 + 影子)，只載自己有的；數字全在 `room.json`。還沒有房間圖的在收納箱裡看得到，拿不出來。
- 規則在 `src/lib/roomRules.ts` (只有計算)，畫面和操作在 `src/lib/storageRoom.ts`，收納箱在 `src/pages/gacha/room/index.astro`。
- 程式分三段載，開頁的那一段有上限 (`tests/perf-budget.spec.ts`)，新的功能放進後兩段：
  - 開頁：畫出房間，接住第一下。`index.astro`、`storageRoom.ts`、`stage.ts`、`roomLayout.ts` (只有擺好的是哪些)。
  - 有小物、有存檔的人：`roomThings.ts`，帶著擺放規則、情景箱的規則 (`townLayout.ts`)、收藏盤和情景箱怎麼畫 (`roomTop.ts`)、小樓縮圖裡的小物 (`towerMini.ts`)。
  - 碰到房間才載，都沒碰就等開完四秒：`roomPlay.ts` (近看、出處、換間、存檔、鍵盤)、`towerWalk.ts` (小樓裡的人怎麼走)。還沒載到的那一下會記著，載到照做。
- 下面的收納箱蓋著是觀賞：點一下看出處，什麼都搬不動，手機直滑就是捲頁面，放大時拖的是畫面。點箱子打開是布置：點一下轉四分之一圈，拖是移動，按住再橫拖一格一格轉，拖進箱子收起來。再點箱子或按 Esc 蓋上。房間裡一件都沒擺的時候，進來就是打開的。房間、收藏盤、情景箱同一套；布置才用得到的程式 (`src/lib/roomEdit.ts`) 打開才載。
- 轉過去的中間角度是用前後兩張圖算的 (`src/lib/quarter.ts`)：方的和平的當成盒子，三面各貼圖一起轉；其他的側過去再轉出來。那個方向放不下就轉半圈，轉不了的 (掛著的、收藏盤上的) 晃一下。
- 近看沒有放大時，拖空白的地方 (觀賞時是拖任何地方) 不做事，留給之後轉整個箱子 (`Stage.zoomed`)。
- 長邊櫃的格子裡一律靠前緣，只能左右移；比格子高的放不進去。矮桌也要抽到才有，桌上的東西跟著桌子走。
- 最長邊八公分以下的 14 件只放長邊櫃頂上的收藏盤 (4 × 3 格，有這些東西才有盤子)。格子裡任何地方都能放，一格放得下幾件就幾件，不超出格子、不疊在一起；放不下就落在最近放得下的地方 (`RoomLayout.seat()`)。戒指、鑽石、彈珠、點著的火柴連底座算一件。點盤子靠近看 (`src/lib/trayNear.ts`，程式和圖點開才載，圖來自 `room/tray_web.py`)，點旁邊或按 Esc 回房間。
- 近看的影子和遮擋照它站的地方算：每件的影子先算好落在三個高度的樣子，盤子的每一點照自己的高度去找 (`walls.webp` 的 G)；隔板擋在前面的部分、隔板的影子落在它身上的部分也跟著位置變。只重做收藏盤用 `build_room.py --tray`。
- 1:64 小鎮的 13 件只出現在長邊櫃頂上的情景箱裡 (有其中一件才有箱子)，不進收納箱。規則在 `src/lib/townLayout.ts`，近看在 `src/lib/townNear.ts` (點開才載)：主線的電車自己來回，模型能拖能轉，人和街景不能動。房間尺寸的圖來自 `room/case_web.py`，近看的圖拆自 `diorama/web/index.html`；只重做情景箱用 `build_room.py --town`。
- 從收納箱點出來的東西，`RoomLayout.spot()` 找看得到、也不擋到別件和櫃子的空位 (兩種視角都算)，沒有就選擋得最少的；高的先靠後牆。收納箱裡收藏盤的東西排最前面；空了就放扭蛋頁的連結。
- 收藏盤和情景箱要站的地方已經擺了東西的話，先不出現，要放進去的留在收納箱；訪客把第一件拿出來才擺上櫃頂，擋到的挪到最近的空位，沒有放進去就收回去。用過之後一直都在。
- 情景箱裡拖模型時，影子是會落下的地方，放不下就沒有影子。房間和情景箱裡按住的東西抬起來，表示橫拖可以轉。
- 擺法存在 localStorage 的 `nishina-storage-room`：`{ v: 1, view, items: [[id, 哪一面, x, y (牆上是 z), 方向], …] }`。收藏盤上的寫 `[id, "tray", x, y, 0]` (從盤子的左後角算，公分)；以前存的是 `[id, "tray", 第幾格, 0, 0]`，y 是 0 就照舊的讀，東西留在原來的地方。情景箱的另外一欄 `town: [[id, x, y, 方向], …]` (底座上的公分)，舊存檔沒有就用預設的位置。扭蛋的紀錄只讀不寫；紀錄裡沒有的小物，擺法照樣留著。
- 鍵盤：Tab 走到一件，Enter 看出處。布置的時候 Enter 和 R 是轉，方向鍵移動 (Shift 一次一公分)，PageUp / PageDown 換一面，Delete 收回去。
