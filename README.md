# NCA

日本創作歌手 **にしな (nishina)** 的歌詞翻譯與現場影片資料站。歌詞頁會嵌入官方頻道的演唱會 shorts,
並依照影片唱到的位置,逐句標示對應的歌詞與中文翻譯。

[![CI](https://github.com/dereknir/NCA/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/dereknir/NCA/actions/workflows/ci.yml)
[![E2E](https://github.com/dereknir/NCA/actions/workflows/e2e.yml/badge.svg?branch=develop)](https://github.com/dereknir/NCA/actions/workflows/e2e.yml)

- 網站: https://nca-red.vercel.app
- 資料流程與即時統計: [/about/how-nca-works/](https://nca-red.vercel.app/about/how-nca-works/)

| | |
|---|---|
| ![首頁: 像素風的房間,房間裡的東西通往各個頁面](docs/img/home.png) | ![歌詞頁: 歌曲資訊與介紹](docs/img/song.png) |
| ![宇宙選單: 主要頁面排成一張星圖](docs/img/galaxy.png) | ![出演足跡: 站在火星上的頁面,演出地點依都道府縣標在日本地圖上](docs/img/footprint.png) |

## 功能

- **歌詞翻譯**: 51 首歌的日文 / 羅馬拼音 / 繁體中文對照,可切換左右對照、只看歌詞、紙本閱讀模式。
- **現場影片同步**: 歌詞頁嵌入對應的 shorts,播放時目前演唱的那一句會跟著標示;每一句也能列出唱過它的所有片段並連續播放。
- **完整 Live**: 把多場演出的 shorts 依歌詞位置接成整首,缺的前奏、間奏、尾奏以官方長片或錄音室版補上,接點對準原曲的拍子。
- **演出資料**: 年表、公演史、出演足跡地圖、歷年巡演 setlist,以及每首歌在各次巡演中的演唱紀錄。
- **歌詞分析**: 意象 / 色彩 / 詞彙統計 (歌詞宇宙)、KWIC 索引、以句向量繪製的歌詞星圖。
- **站內導覽**: 首頁是一間像素風的房間,點房間裡的東西會帶著它到對應的頁面;主要頁面各自站在一顆星球上,從內頁右上角或房間的望遠鏡打開宇宙選單,可以前往其他頁面。
- **其他**: 歌曲標籤、年度回顧、小物扭蛋;支援加到手機主畫面,看過的頁面離線也能開啟。

## 運作方式

歌詞與時間點的對應由「模型產生初稿、人工審核定稿」兩段完成:

```mermaid
flowchart LR
  YT[YouTube shorts] -->|yt-dlp 每日排程| RAW[nishina_shorts.json]
  RAW -->|ASR 逐字稿 + 模糊比對| AUTO[模型初稿<br/>歌詞行 · 時間點 · 評級]
  AUTO -->|人工審核| GOLD[shorts_anchors.json<br/>人工定稿]
  GOLD -.->|dev / test / fresh 評估集| AUTO
  GOLD -->|GitHub Actions| DER[歌詞頁用的衍生資料]
  MD[翻譯 Markdown] --> DER
  DER --> ASTRO[Astro 靜態建置]
  ASTRO --> V[Vercel]
```

1. **取得影片**: GitHub Actions 每日以 yt-dlp 抓取官方頻道的 shorts 清單,依標題與 hashtag 初步分類。
2. **產生初稿**: 在本機以語音辨識 (Qwen3-ASR,whisper 補漏) 轉出逐字稿,與歌詞做模糊比對,
   得到「第幾句、第幾秒」的初稿,並依可信度評為 A / B / C。可以從標注工具一鍵在本機執行 (`scripts/local_runner.py`)。
3. **人工審核**: 內部標注工具依信心排序列出待審片段,修正後直接透過 GitHub API commit 回 repo,手機上也能操作。
4. **產生衍生資料**: 定稿一推上去,Actions 重新產生歌詞頁、完整 Live 使用的 JSON。
5. **建置與部署**: Astro 輸出純靜態網站,由 Vercel 部署。

人工定稿同時是對齊演算法的評估集,依影片 ID 固定切成 dev / test,另保留一組 fresh 作為最終驗收;
`scripts/eval_golden.py` 會輸出完美率、句子 precision / recall、時間誤差等指標。

## 技術選型

- **純靜態、沒有後端**: 全部資料只有十幾 MB 的 JSON,更新頻率以天計。靜態輸出不需要維運伺服器,
  每次資料變動都留有 git 紀錄,出問題可以直接回到上一個版本。
- **Astro**: 頁面以內容為主,互動集中在播放器、地圖、扭蛋等少數元件。Astro 預設不送出 JavaScript,
  content collection 的 schema 也能在建置時擋下格式錯誤的翻譯檔。
- **模型初稿 + 人工審核**: 演唱會音訊有歡呼、樂器與即興,完全自動的對齊不夠可靠。
  由模型先產生初稿,審核時約一半可以直接採用,其餘只需修正少數時間點。
- **GitHub Actions 作為排程器**: 抓取與重算都是幾分鐘內完成的批次工作。
  每支 workflow 只 commit 明確列出的檔案,也不推送會觸發自己的路徑,避免互相觸發成迴圈。
- **像素字型按頁子集化**: 中日文像素字型在建置時依每一頁實際用到的字切成小檔,首頁字型約 30 KB。

## 快速開始

需要 Node 22。資料已經 commit 在 repo 內,只看網站不需要 Python。

```bash
git clone https://github.com/dereknir/NCA.git
cd NCA
npm install
git config core.hooksPath .githooks   # commit 訊息格式檢查
npm run dev        # http://localhost:4321
```

Commit 訊息使用英文 [Conventional Commits](https://www.conventionalcommits.org/) 格式 (`type(scope): summary`, 標題 72 字以內); 規則與檢查程式在 `scripts/check_commit_msg.py`, 本機由 commit-msg hook、遠端由 CI 檢查。

| 指令 | 用途 |
|---|---|
| `npm run build` | 靜態輸出到 `dist/` |
| `npm run check` | `astro check` (TypeScript 與 content schema) |
| `npm run test:e2e` | 建置後執行 Playwright 測試 |
| `python scripts/check_sync.py` | 檢查鏡像檔一致、主要資料檔結構 (CI 也會執行) |
| `python scripts/refresh_data.py` | 從翻譯 Markdown 重算歌詞衍生資料 |

資料管線需要 Python 3.11 (`pip install -r requirements.txt`);語音辨識另見 `requirements-qwen.txt` 與 `requirements-ml.txt`。

## 測試

- **Playwright** (`tests/`): 每一頁在桌機 1440 與手機 390 寬度的冒煙測試,加上互動、效能預算、截圖比對、
  無障礙對比、慢網路下的版面位移 (CLS) 等。外部請求 (YouTube、GitHub API) 在測試中以假資料取代。
  `E2E_ALL=1` 會測所有歌曲頁;`PW_PORT` 可以指定預覽伺服器的埠號。
- **pytest**: 對齊演算法的核心函式 (平假名轉換、對齊、時間修正、評級)。
- **資料檢查**: `scripts/check_data.py` 驗證主要 JSON 的結構與相互參照,格式錯誤會讓 CI 失敗。

## 部署

- `main` 部署為正式站;`develop` 是開發分支 (GitHub 預設分支),也有自己的預覽網址。
- 其他分支不自動部署 (`vercel.json` 的 `git.deploymentEnabled`),在本機用 `npm run build && npm run preview` 檢查;需要在其他裝置看畫面時,推到 `review/<名稱>` 分支才會產生預覽網址。
- 設定環境變數 `SITE_URL` 後,sitemap、canonical、RSS 與分享圖的絕對網址會一起啟用;未設定時前三項不輸出,分享圖在 Vercel 上使用平台提供的正式網址 (`VERCEL_PROJECT_PRODUCTION_URL`),本機則為站內路徑。
- 安全標頭寫在 `vercel.json`;Content-Security-Policy 目前為 report-only。
- 地面和星球的圖 (`/img/ground/`) 在瀏覽器保留 10 分鐘 (`vercel.json`),換頁時不必重新詢問伺服器;換圖後最多 10 分鐘看到新的。

---

## 開發者資訊

### 站點地圖

| 路徑 | 內容 | 來源 |
|---|---|---|
| `/` | 首頁: 像素風的房間 | `src/components/RoomScene.astro`、`public/js/room.js` |
| `/translations/` | 歌詞翻譯與歌曲頁 (內嵌 Live Stage、現場履歷) | `src/content/translations/*.md` + `src/data/shorts_by_song.json` |
| `/translations/tags/` | 歌曲標籤總覽與各主題歌單 | 翻譯檔 frontmatter 的 `tags` |
| `/live/` → `timeline` `concerts` `footprint` | 年表 / 公演史 / 出演足跡 | `live/inject.py` + `live/data/*.json` |
| `/live/full/` | 完整 Live | `src/data/full_live.json` (`scripts/build_full_live.py`) |
| `/live/partial/` | 留席: 現場短片還沒有湊齊的歌,缺的句子以錄音室版補上 | `src/data/partial_live.json` (`scripts/build_full_live.py`) |
| `/setlists/` | 歷年巡演曲目 | `scripts/scrape_setlists.py` |
| `/lyric-universe/` | 歌詞宇宙: 意象 / 人稱 / 色彩 / 時刻 / 食物 / 重複的句子 / 詞彙統計 | `scripts/analyze_lyrics.py` |
| `/kwic/` | 歌詞索引 (KWIC,依 lemma 倒排) | `scripts/build_kwic.py` |
| `/star-map/` | 歌詞星圖: 一顆星一句歌詞,意思相近的聚成一團,同一首歌的星排成一個小物 | `scripts/embed_star_map.py` (句向量,本機執行) → `scripts/build_star_map.py` |
| `/extras/` | 音樂以外的 shorts | `src/data/shorts_extras.json` |
| `/year/2026/` | 年度回顧 | 巡演、setlist、翻譯日期 |
| `/gacha/` | 小物扭蛋 | `public/gacha/` |
| 宇宙選單 | 從內頁右上角或房間的望遠鏡打開的星圖,各頁面的入口 (`/galaxy/` 會轉過來) | `src/data/site-nav.json`、`src/data/universe.json`、`public/js/universe.js` |
| 頁面的地面 | 主要頁面站在哪顆星球上,地上停著船或從房間帶來的東西 | `src/data/ground.json`、`src/lib/ground.mjs`、`public/js/ground.js` |
| `/about` `/about/how-nca-works/` | 關於本站、運作方式 | `src/pages/about/`、`src/docs/` |

另有兩個需要 GitHub token 的內部工具 (shorts 標注、內容編輯),不對外開放。

### 技術

- **Astro 7** (static output)、Tailwind CSS 4、MDX;Node 22
- 像素字型 fusion-pixel 與 jf open 粉圓,建置時依頁面子集化成 woff2 (`scripts/build_pixel_fonts.py`)
- Python 3.11 資料管線;語音辨識在本機執行,不在 CI 中跑
- Service worker 快取外殼、字型與看過的頁面 (`public/sw.js`)

### 目錄結構

```
src/
  content/translations/*.md   歌詞翻譯 (source of truth; schema 在 src/content.config.ts)
  docs/how-nca-works.mdx      「運作方式」頁的內文
  pages/  components/  layouts/  lib/
  integrations/               建置步驟 (字型子集、JS 壓縮、靜態子站的頁尾與地面)
  data/*.json                 建置時讀取的衍生資料 (shorts_by_song、full_live、setlists、kwic_index、star_map …)
                              與手寫的設定 (site-nav 選單、universe 星圖位置、ground 每一頁的地面)
public/
  annotate/ gacha/ kwic/ lyric-universe/ star-map/ live/   不經 Astro 的靜態子站 (由腳本注入資料)
  css/ js/ img/               共用外殼、房間、地面與宇宙選單的樣式、程式與像素圖
  covers/ fonts/ og/          封面、字型子集、分享圖
data/                         管線中繼檔 (lyrics.json、nishina_shorts*.json、site_charset.txt …)
scripts/                      Python 管線、HTML 模板、本機執行器 (runner/)
annotation/                   標注工作區 (README.md 有完整背景)
live/                         演出頁的模板、資料、inject.py
tests/                        Playwright 測試
docs/                         設計文件與 README 截圖
.github/workflows/            GitHub Actions (見下)
```

### 資料管線

#### 歌詞 (Markdown → 衍生資料)
```
src/content/translations/*.md
  └─ scripts/export_lyrics_json.py  → data/lyrics.json (+ 鏡像 public/annotate/lyrics.json)
       ├─ scripts/analyze_lyrics.py   → src/data/lyric_universe.json + public/lyric-universe/index.html
       ├─ scripts/build_kwic.py       → src/data/kwic_index.json + public/kwic/index.html
       ├─ scripts/embed_star_map.py   → data/vectors_q8.json (本機,e5 模型;日文有改才需要重跑)
       └─ scripts/build_star_map.py   → src/data/star_map.json + public/img/star-map/ + public/star-map/index.html
            讀 data/vectors_q8.json、data/star_figures.json (每首歌的小物與星的位置)、data/star_echo.json (互相呼應的句子)
scripts/build_site_charset.py → data/site_charset.txt → scripts/build_pixel_fonts.py → public/fonts/
```
一次執行: `python scripts/refresh_data.py` (export → analyze → kwic → 星圖的文字)。

星圖平常只更新文字 (`build_star_map.py --text`,不用模型,位置不動)。有新歌或句子增減時,在本機補 `data/star_figures.json`,
再依序執行 `embed_star_map.py`、`build_star_map.py`、`validate_star_map.py`。

#### Shorts (YouTube → 標注 → 歌詞頁)
```
yt-dlp (@nishina__official/shorts) → data/nishina_shorts_raw.jsonl (gitignored)
  └─ scripts/clean_shorts.py       → data/nishina_shorts.json
       ├─ scripts/classify_shorts.py             → data/nishina_shorts_classified.json
       ├─ annotation/build_annotation_queue.py   → annotation/annotation_queue.json (+ 鏡像 public/annotate/)
       └─ scripts/build_recent_new.py            → annotation/recent_new_shorts.json
scripts/auto_annotate.py (本機 ASR) → annotation/auto_anchors.json (模型初稿,status=auto)
標注工具人工審核 → annotation/shorts_anchors.json (source of truth,由標注工具直接 commit)
  ├─ scripts/import_anchors.py        → src/data/shorts_by_song.json / shorts_extras.json / shorts_tours.json
  └─ scripts/build_full_live.py       → src/data/full_live.json
```
評估: `scripts/eval_golden.py` (含逐字時間) 與 `scripts/eval_align.py` (只評句子)。

#### 演出資料
`live/data/*.json` (news / events / tours / setlist 連結 / 出演 / 日本地圖) → `live/inject.py`
→ `public/live/{timeline,concerts,footprint}/index.html` + `public/live/events.json` + `public/annotate/appearances.json`。
資料源與抓取頻率見 `live/DATA-REFRESH-POLICY.md`。

### GitHub Actions

| Workflow | 觸發 | 內容 |
|---|---|---|
| `ci.yml` | develop / main 的 push、PR、手動 | `check_sync.py` → `npm ci` → `astro check` → `astro build` |
| `e2e.yml` | develop / main 的 push、PR、手動 | 建置後執行 Playwright 測試 |
| `nightly-develop.yml` | 每日 03:30 (台北) | 對 develop 執行完整檢查 (資料排程直接推 develop,不會觸發上面兩支) |
| `scrape-shorts.yml` | 每日 02:17 (台北) / 手動 | yt-dlp 抓取 → 衍生檔 → 官方 news、售票與 Apple Music 新歌哨兵 → 演出頁重建 → commit → 日報 email |
| `sync-derived.yml` | `annotation/shorts_anchors.json` 有推送 | 重新產生 shorts_by_song、extras、完整 Live、扭蛋資料 |
| `refresh-lyric-data.yml` | 翻譯 Markdown 有推送 | lyrics.json → 待審清單 → 歌詞宇宙 / KWIC / 星圖的文字 → 字型子集 |
| `rebuild-live.yml` | `live/data/**.json` 或模板有推送 | `inject.py` 重建演出頁 |

功能分支推送時不會自動執行 CI 與 E2E,也不會部署;合併前以 `gh workflow run ci.yml --ref <分支>` 與 `e2e.yml` 手動執行,通過後才合併進 develop。
資料類 workflow 只 commit 明確列出的衍生檔,也不推送自己的觸發路徑,不會互相觸發。

### 相關文件

- `annotation/README.md`: 標注系統的背景、格式與操作
- `scripts/runner/README.md`: 從標注工具在本機執行模型 (macOS / Windows)
- `live/DATA-REFRESH-POLICY.md`: 外部資料源的抓取原則 (robots、頻率、停止條件)

### 素材與致謝

| 素材 | 用在 | 授權 |
|---|---|---|
| [fusion-pixel-font](https://github.com/TakWolf/fusion-pixel-font) (TakWolf),合併自 [Ark Pixel](https://github.com/TakWolf/ark-pixel-font)、[俐方體11號](https://github.com/ACh-K/Cubic-11)、[BoutiqueBitmap9x9](https://github.com/scott0107000/BoutiqueBitmap9x9)、[BoutiqueBitmap7x7](https://github.com/scott0107000/BoutiqueBitmap7x7)、[MisekiBitmap](https://github.com/ItMarki/MisekiBitmap)、[Galmuri](https://github.com/quiple/galmuri)、[Misaki](https://littlelimit.net/misaki.htm) | 標題與介面的像素字 | OFL-1.1 (Misaki 為作者自訂授權) |
| [jf open 粉圓](https://github.com/justfont/open-huninn-font) (justfont),改作自 [Kosugi Maru](https://github.com/googlefonts/kosugi-maru) 與 [Varela Round](https://github.com/alefalefalef/Varela-Round-Hebrew) | 內文 | OFL-1.1 (Kosugi Maru 為 Apache-2.0) |
| [DotGothic16](https://github.com/fontworks-fonts/DotGothic16) (Fontworks) | 演出頁、指令列的日文像素字 | OFL-1.1 |
| [dataofjapan/land](https://github.com/dataofjapan/land) (源自 [Natural Earth](https://www.naturalearthdata.com/)) | 出演足跡的日本地圖 | 公有領域 |
| [Natural Earth](https://www.naturalearthdata.com/) 1:50m land | 歌詞宇宙與歌詞索引天上的地球 (海岸線) | 公有領域 |

站上的字型檔是依用字切出的子集。各套字型的授權全文與上游的著作權聲明跟字型檔放在一起: `public/fonts/<套>/OFL.txt`,合併或改作的來源在 `public/fonts/<套>/LICENSES/<來源>/`。jf open 粉圓和像素字型合併的幾套來源保留了字型名稱,所以字型檔內部和樣式裡用的都是另外取的名稱。

歌詞與影片的著作權屬於原權利人。影片一律以 YouTube 官方 IFrame 嵌入播放。
