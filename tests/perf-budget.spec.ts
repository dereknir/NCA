import { test, expect } from '@playwright/test';
import { readdirSync, statSync } from 'node:fs';
import { hallRows } from '../src/lib/liveHall';

// 效能預算: 每頁實際傳輸的 JS / 字型 / 總量 (KB) + CLS。
// 只算本站 (127.0.0.1) 的請求, 外部網域 (Google Fonts、YouTube 縮圖…) 直接擋掉不算。
// 量法跟 N10 基準一樣: CDP Network.loadingFinished 的 encodedDataLength (實際上線的 bytes)。
// 不用 Lighthouse, 純 Playwright, 跑在既有 E2E 裡。
//
// 兩層:
//   hard   = CI 硬上限, 超過就紅。字型 / 總量 = 現況 × ~1.12 (進位到 10)。
//            為什麼不直接用報告的數字: 歌詞 md 一推, refresh-lyric-data 就重切字型子集,
//            新歌多幾十個漢字字型就 +40 KB 左右 (試過 60 個新漢字: わをん 1007 → 1047)。
//            上限貼著現況的話 develop 很快就紅, 而那不是退化。12% 吃得下正常的字集成長, 真的退化 (多載一整包字型、多一支大 JS) 還是會擋。
//   target = N10 報告訂的目標值。超過只在 log + test annotations 提醒, 不擋 CI。
// JS 不會因為內容變多而長, hard 直接用現況 + ~5 KB。CLS 是頁面本身的問題, hard 就是目標。
// N74 (像素字每頁自己的小檔) 之後字型 / 總量的上限照新的現況 × 1.12 收緊; 行尾「→ N74 …」是新量到的字型 / 總量。
// 年表、公演清單、足跡的內容是 JS 畫的, 資料裡的字也餵進小檔 (pixelData); 扭蛋不切 (canvas 本來就載整個大檔), 上限沒動。
// 修好一項就收緊一項 (字型瘦身完把 font / total 的 hard 降到新的現況 × 1.12; 降到 target 以下就可以把 hard 改成 target)。
//
// 註: playwright.config 的 mobile project 只模擬 viewport 390 + touch, UA 還是桌機 Chrome;
// 站上如果之後依 UA 分流 (例如給手機不同的字型), 這裡量不到。

type Limits = { js: number; font: number; total: number; cls: number };
type Budget = { path: string; hard: Limits; target: Limits };

// N10 報告: JS ≤35 (歌詞宇宙 110)、字型 ≤1050 歌詞頁 / 680 其他、總量 ≤1200 歌詞頁 / 800 其他、CLS ≤0.05
const TARGET_OTHER: Limits = { js: 35, font: 680, total: 800, cls: 0.05 };
const TARGET_LYRIC: Limits = { js: 35, font: 1050, total: 1200, cls: 0.05 };

const budget = (path: string, hard: Limits, target = TARGET_OTHER): Budget => ({ path, hard, target });
/** 上面那一套寫成算式: 從量到的現況 (KB) 算 hard — JS 多留 5, 字型和總量 × 1.12 再進位到 10, CLS 就是目標 */
const measured = (js: number, font: number, total: number): Limits => ({ js: Math.floor(js + 5), font: Math.ceil(font * 1.12 / 10) * 10, total: Math.ceil(total * 1.12 / 10) * 10, cls: 0.05 });
/** 留席裡能播的每一首 (歌湊齊了會搬到完整 Live, 所以不寫死哪幾首) */
const held = hallRows().partial.filter(r => r.playable);

// 單位 KB。行尾 = 2026-11 現況 (桌機 / 手機取大的): js / font / total / cls
export const BUDGETS: Record<string, Budget> = {
  // CLS 見下面 HOME_CLS 的說明
  home: budget('/',                              { js: 28,  font: 50,  total: 400,  cls: 0.05 }), // 23.6 / 298 / 438~516 / 0 → N74 像素字每頁小檔後 32 / 263 → 房間和窗外的圖換成兩倍細的 WebP 後 21 / 262 (換之前量到 170, 多的都是圖; 這裡 1440 寬用的是 x2/ 那套) → 房間照東京的太陽換圖, 白天那套比較重: 晚上 285 / 白天 322 (今日の一曲輪一圈, 最重的那天), 上限放寬到 400, 什麼時候跑都過
  translations: budget('/translations/',                 { js: 23,  font: 230,  total: 370,  cls: 0.05 }), // 16.3 / 557 / 683 / 0 → N74 像素字每頁小檔後 197 / 329 → 宇宙選單的入口 (site-shell.js 9.4 → 10.6) 和地面會動的部分合起來: JS 21.5, 上限 21 → 23
  // 歌詞頁字型含自己放的 DotGothic16 (N25, 168 KB; 以前從 Google Fonts 載, 外部請求這裡擋掉不算)。
  // 粉圓改成「第 0 片 + 每首歌自己的小檔」(N17) 之後: わをん 1175 → 758、真白 1103 → 755, 上限照 × 1.12 收緊。
  'song-wawon': budget('/translations/nishina-wawon/',   { js: 37,  font: 475,  total: 640, cls: 0.05 }, TARGET_LYRIC), // 30.8 / 758 / 894 / 0 → N74 像素字每頁小檔後 421 / 568 → 票根 (第二個按了才載的模組) 讓共用的預載小工具獨立成一支, 多一個請求: 35.4
  'song-mashiro': budget('/translations/nishina-mashiro/', { js: 37,  font: 440,  total: 605, cls: 0.05 }, TARGET_LYRIC), // 30.8 / 755 / 890 / 0 → N74 像素字每頁小檔後 392 / 538 → 票根 (第二個按了才載的模組) 讓共用的預載小工具獨立成一支, 多一個請求: 35.4
  // 12/12 雷達加了縮放、資訊卡連結、展開的大雷達: JS 13.1 → 17.6 (雷達那支 4.6 → 9.3), 上限照「現況 + ~5」從 18 調到 23; 字型 / 總量 227 / 293
  live: budget('/live/',                         { js: 23,  font: 250,  total: 320,  cls: 0.05 }), // 13.1 / 557 / 610 / 0 → N74 像素字每頁小檔後 221 / 280
  // 音樂廳: 完整 Live 和留席的清單頁、播放頁。四種頁面的上限都用 measured() 從量到的數字算 (2026-12-28, 電腦和手機取大的)。
  //   清單頁  開頁載舞台、地板和前幾排的人 (電腦 101 KB、手機 70 KB), 其他排捲到附近才載; 字型裡 148 KB 是說明那一句用的粉圓第 0 片,
  //           歌詞的字指到座位才抓, 不算在開頁。改成廳之前是一張清單: 8.8 / 185 / 272
  //   播放頁  開頁載房子、台口、開演前的觀眾和椅子 (電腦 42 KB、手機 17 KB) 和廳的程式; 舞台、亮起來的燈、其他光線下的觀眾按了播放才載。
  //           YouTube 播放器也是按了才載 (外站本來就不算在這裡, 開頁不碰 YouTube 由 full-live-lazy.spec.ts 擋)。改成廳之前 23.3 / 211 / 294;
  //           頁首那一句說明只留給讀螢幕的人之後不再為它抓粉圓, 字型從 211 降到 63。28 首的總量在 191~210 之間。
  //           留席每一首都量, 填的是裡面最大的數字 (字型最大和總量最大的不是同一首): 只量其中一首的話, 量到的不一定是算上限的那一首
  //   清單頁站在星球上: 地面會動的部分 (ground.js 4.8) 和頁首、角落收放 (site-shell.js +1.3) 讓 JS 14.8 → 20.9, 上限 19 → 23。
  //   播放頁只有從房間帶海報來才載 ground.js, 不算在開頁
  'hall-full': budget('/live/full/',               { ...measured(14.8, 197.5, 367.8), js: 23 }),
  'hall-partial': budget('/live/partial/',         { ...measured(14.8, 197.5, 367.8), js: 23 }),
  'live-full': budget('/live/full/nishina-1999/',  measured(38.8, 64.4, 231.6)),   // 角落、選單入口、海報的樣式加進來之前 35.5 / 62.7 / 203.4
  ...Object.fromEntries(held.map(r => [`live-partial/${r.song.id}`, budget(r.href, measured(33.7, 70.0, 210.3))])),
  setlists: budget('/setlists/',                     { js: 18,  font: 230,  total: 330,  cls: 0.05 }), // 10.5 / 557 / 722 / 0 → N74 像素字每頁小檔後 201 / 286 → 地面和角落的圖、樣式、會動的部分加進來 (JS 15 / 總量 321.5), 總量上限 320 → 330 → 宇宙選單的入口 (site-shell.js 9.4 → 10.6) 和地面會動的部分合起來: JS 15.7, 上限 15 → 18
  about: budget('/about/',                        { js: 18,  font: 250,  total: 315,  cls: 0.05 }), // 10.9 / 476 / 524 / 0 (N59 粉圓只抓這頁用到的字) → N74 像素字每頁小檔後 205 / 258 → 改成「關於本站」後 13 / 224 / 281
  how: budget('/about/how-nca-works/',          { js: 19,  font: 320,  total: 510,  cls: 0.05 }), // 14 / 282 / 451 / 0 (流程圖與標注工具截圖都在這頁)
  // 星圖: HTML 原檔 ~300 KB (星點資料直接內嵌)。d3 只留用到部分之後 JS 102 → 41、總量 424 → 363 (N27)。
  // 內容的字 (星座名、圖例、歌詞) 從系統字改成站上的像素字: 資料放 application/json, 裡面的字收進這頁的小檔 (2000 字左右, 76 KB),
  // 滑過星星、釘選都不用再抓別的字型。
  'star-map': budget('/star-map/',                   { js: 48,  font: 90,  total: 270,  cls: 0.05 }), // 41 / 222 / 363 / 0.003 → N74 像素字每頁小檔後 26 / 179 → 內容改像素字後 77 / 236 → 宇宙選單的入口 (site-shell.js 9.4 → 10.6) 和地面會動的部分合起來: JS 46.1, 上限 46 → 48
  // 內容改成站上的像素字 (輸入框是 16 格的點陣字, 多一個小檔)。語料的字不收進小檔: 搜尋出結果時才從全站大檔補 (這裡量的是剛開頁)
  kwic: budget('/kwic/',                         { js: 18,  font: 210,  total: 390,  cls: 0.05 }), // 10.5 / 370 / 524 / 0 → N74 像素字每頁小檔後 174 / 334 → 內容改像素字後 183 / 348 → 宇宙選單的入口 (site-shell.js 9.4 → 10.6) 和地面會動的部分合起來: JS 15.7, 上限 15 → 18
  // d3 只留這頁用到的部分 (力導向 + 拖曳 + select + max): JS 102 → 23 KB
  // 內容改成站上的像素字: 資料放 application/json, 專輯名、詞、例句的字收進這頁的小檔 (16 → 44 KB)
  'lyric-universe': budget('/lyric-universe/',               { js: 28,  font: 220,  total: 310,  cls: 0.05 }), // 22.9 / 370 / 437 / 0 → N74 像素字每頁小檔後 182 / 257 → 內容改像素字後 195 / 272
  // N43: 公演史 (排程會重產)、扭蛋、年度回顧、標籤頁、番外。量法同上, 2026-11-27 develop (三次一樣)。
  // 年度回顧字型 849 已經超過 target 680 (一頁把整年的歌名 / 歌詞摘句都放上去, 要載的字型分包多), 先只擋再變胖。
  timeline: budget('/live/timeline/',              { js: 16,  font: 255,  total: 320,  cls: 0.05 }), // 10.9 / 539 / 588 / 0.002 → N74 像素字每頁小檔後 227 / 284
  concerts: budget('/live/concerts/',              { js: 16,  font: 240,  total: 300,  cls: 0.05 }), // 10.9 / 539 / 581 / 0.014 → N74 像素字每頁小檔後 213 / 264
  footprint: budget('/live/footprint/',            { js: 16,  font: 255,  total: 335,  cls: 0.05 }), // 10.9 / 539 / 602 / 0.001 → N74 像素字每頁小檔後 224 / 297
  // 12/18 換成小物ガチャ: 卡面不再用 canvas 畫字, 像素字改切這頁自己的小檔 (689 → 42); 收藏冊縮圖一張 atlas 186 KB 算在 other。
  // 轉盤 (每個小物一張) 抽到才載, 不算在開頁
  // 12/21 小物 164 → 185 個: atlas 每多一個小物約 +1.4 KB, 總量上限照現況 × 1.12 放寬到 395
  gacha: budget('/gacha/',                         { js: 20,  font: 56,   total: 395,  cls: 0.05 }), // 21.8 / 689 / 789 / 0 → 套像素圖後 29.2 → 小物版 10.5 / 42.4 / 306 / 0.005 → 185 個 10.5 / 49.7 / 350 → 地面會動的部分和頁首、角落收放 (+6.1): JS 17.9, 上限 16 → 20
  year: budget('/year/2026/',                      { js: 18,  font: 240,  total: 300,  cls: 0.05 }), // 10.9 / 484 / 530 / 0 (N49 粉圓只抓這頁用到的字) → N74 像素字每頁小檔後 210 / 262 → 地面會動的部分和頁首、角落收放 (+6.1): JS 16.3, 上限 16 → 18
  tags: budget('/translations/tags/',              { js: 22,  font: 250,  total: 310,  cls: 0.05 }), // 16.8 / 557 / 611 / 0 → N74 像素字每頁小檔後 216 / 276
  'tag-city': budget('/translations/tags/city/',   { js: 22,  font: 230,  total: 300,  cls: 0.05 }), // 16.8 / 561 / 618 / 0 (N59) → N74 像素字每頁小檔後 203 / 265
  // N80: 牌一首歌一個 json, 選到才抓 (HTML 73 → 12 KB); 粉圓只抓這頁用到的字 (歌名下拉選單原本多抓 3 片 ~100 KB)。776 → 623
  extras: budget('/extras/',                       { js: 16,  font: 225,  total: 295,  cls: 0.05 }), // 10.9 / 464 / 520 / 0 → N74 像素字每頁小檔後 418 / 480 → emoji 不再拖大檔 197 / 260
};

function kindOf(url: string, type: string, mime: string): 'js' | 'font' | 'other' {
  if (/\.json(\?|$)/.test(url) || /json/.test(mime)) return 'other';
  if (type === 'Script') return 'js';
  if (type === 'Font') return 'font';
  return 'other';
}

for (const [name, b] of Object.entries(BUDGETS)) {
  test(`budget ${name} (${b.path})`, async ({ page, context, baseURL }, testInfo) => {
    const origin = new URL(baseURL!).origin;
    await context.route('**/*', (route) =>
      route.request().url().startsWith(origin) ? route.continue() : route.abort('blockedbyclient'),
    );
    // 沒有開視窗的瀏覽器有時候會補一個停在左上角 (0,0) 的滑鼠事件, 剛好落在左上的窗上, 就會先去載 ground.js (4.8 KB)。那不算開頁載的
    await page.addInitScript(() => addEventListener('pointerover', e => { if (!e.clientX && !e.clientY) e.stopImmediatePropagation(); }, true));
    // CLS 照 web-vitals 的定義: layout-shift 分 session window (跟前一筆間隔 <1s、整個視窗 ≤5s), 取最大的那個視窗。
    // 每筆順便記下是哪些元素動了, 超標時印出來。
    await page.addInitScript(() => {
      const w = window as any;
      w.__clsMax = { value: 0, entries: [] };
      let cur = { value: 0, entries: [] as any[] };
      let first = 0, last = 0;
      const sel = (n: any) => {
        if (!n || !n.nodeName) return '?';
        const cls = typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
        return n.nodeName.toLowerCase() + (n.id ? '#' + n.id : '') + cls;
      };
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as any[]) {
          if (e.hadRecentInput) continue;
          if (cur.entries.length && (e.startTime - last >= 1000 || e.startTime - first >= 5000)) cur = { value: 0, entries: [] };
          if (!cur.entries.length) first = e.startTime;
          last = e.startTime;
          cur.value += e.value;
          cur.entries.push({ t: Math.round(e.startTime), v: +e.value.toFixed(4), src: (e.sources || []).map((x: any) => sel(x.node)) });
          if (cur.value > w.__clsMax.value) w.__clsMax = { value: cur.value, entries: cur.entries.slice() };
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });

    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const reqs = new Map<string, { url?: string; type?: string; mime?: string; bytes?: number }>();
    cdp.on('Network.responseReceived', (e) => {
      const r = reqs.get(e.requestId) ?? {};
      Object.assign(r, { url: e.response.url, type: e.type, mime: e.response.mimeType });
      reqs.set(e.requestId, r);
    });
    cdp.on('Network.loadingFinished', (e) => {
      const r = reqs.get(e.requestId) ?? {};
      r.bytes = e.encodedDataLength;
      reqs.set(e.requestId, r);
    });

    const resp = await page.goto(b.path, { waitUntil: 'load' });
    // 網址被改名 / 刪掉時會拿到 404 頁, 量的是 404 頁照樣過 → 預算等於失效; 先擋下來
    expect(resp?.status(), `${name} ${b.path} 打不開 (改名或刪掉了? 改 BUDGETS 的路徑)`).toBe(200);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1000);
    const clsWin: { value: number; entries: { t: number; v: number; src: string[] }[] } = await page.evaluate(
      () => (window as any).__clsMax,
    );
    const cls = clsWin.value;

    const kb = { js: 0, font: 0, total: 0 };
    const own: { url: string; bytes: number }[] = [];
    for (const r of reqs.values()) {
      if (r.bytes == null || !r.url?.startsWith(origin)) continue;
      const k = kindOf(r.url, r.type ?? '', r.mime ?? '');
      if (k !== 'other') kb[k] += r.bytes / 1024;
      kb.total += r.bytes / 1024;
      own.push({ url: r.url.slice(origin.length), bytes: r.bytes });
    }

    const got = { js: +kb.js.toFixed(1), font: +kb.font.toFixed(1), total: +kb.total.toFixed(1), cls: +cls.toFixed(3) };
    testInfo.annotations.push({ type: 'perf', description: JSON.stringify(got) });
    console.log(`[perf] ${testInfo.project.name} ${name} js=${got.js}KB font=${got.font}KB total=${got.total}KB cls=${got.cls}`);

    const unit = (k: keyof Limits) => (k === 'cls' ? '' : ' KB');
    const keys = ['js', 'font', 'total', 'cls'] as const;

    // 超過 target: 只提醒
    const soft = keys.filter((k) => got[k] > b.target[k] && got[k] <= b.hard[k]);
    for (const k of soft) {
      const msg = `${name} ${b.path} ${k} ${got[k]}${unit(k)} 超過目標 ${b.target[k]}${unit(k)} (硬上限 ${b.hard[k]}${unit(k)})`;
      testInfo.annotations.push({ type: 'perf-target', description: msg });
      console.warn(`[perf] ⚠ ${testInfo.project.name} ${msg}`);
    }

    // 超過 hard: 紅, 附上最大的請求 / CLS 來源
    const over = keys.filter((k) => got[k] > b.hard[k]);
    const lines = over.map((k) => `${name} ${b.path} ${k} ${got[k]}${unit(k)} / 上限 ${b.hard[k]}${unit(k)} (目標 ${b.target[k]}${unit(k)})`);
    if (over.some((k) => k !== 'cls')) {
      lines.push('最大的 5 個請求:');
      for (const r of own.sort((x, y) => y.bytes - x.bytes).slice(0, 5)) lines.push(`  ${(r.bytes / 1024).toFixed(1)} KB  ${r.url}`);
    }
    if (over.includes('cls')) {
      lines.push('CLS 最大視窗裡的 layout-shift (時間 ms / 值 / 元素):');
      for (const e of clsWin.entries.slice(0, 10)) lines.push(`  ${e.t}ms  ${e.v}  ${e.src.join(', ')}`);
    }

    // 同一個字型檔不該抓兩次 (例如兩組 @font-face 指到同一檔、preload 跟 @font-face 的 crossorigin 對不上)
    const fontUrls = [...reqs.values()]
      .filter((r) => r.bytes != null && r.url?.startsWith(origin) && kindOf(r.url, r.type ?? '', r.mime ?? '') === 'font')
      .map((r) => r.url!.slice(origin.length));
    const dup = fontUrls.filter((u, i) => fontUrls.indexOf(u) !== i);
    expect.soft(dup, `${name} ${b.path} 字型重複下載: ${[...new Set(dup)].join(', ')}`).toEqual([]);

    expect(over, `超出效能預算:\n${lines.join('\n')}`).toEqual([]);
  });
}

// 宇宙選單: 平常的頁一個檔都不載, 第一次打開才載 (程式、樣式、圖、演出名稱的字型、自轉的圖)。上限 = 量到的 (電腦 73 KB、手機 61 KB) × 1.12 進位
test('budget 宇宙選單: 平常不載, 第一次打開 ≤ 85 KB, 圖全部 ≤ 150 KB', async ({ page, context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  const cdp = await context.newCDPSession(page), urls = new Map<string, string>();
  let bytes = 0;
  await cdp.send('Network.enable');
  cdp.on('Network.responseReceived', (e) => { urls.set(e.requestId, new URL(e.response.url).pathname); });
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
  await page.goto('/extras/', { waitUntil: 'networkidle' });
  expect([...urls.values()].filter((u) => /\/(js|css|img)\/universe|events\.json/.test(u))).toEqual([]);
  bytes = 0;
  await page.locator('.sh-corner-uni').click();
  await expect(page.locator('#universe [data-turning]')).toHaveCount(9);
  await page.waitForLoadState('networkidle');
  console.log(`[perf] 選單第一次打開 ${(bytes / 1024).toFixed(1)}KB`);
  expect(bytes / 1024).toBeLessThanOrEqual(85);
  const dir = 'public/img/universe/';
  expect(readdirSync(dir).reduce((n, f) => n + statSync(dir + f).size, 0) / 1024).toBeLessThanOrEqual(150);
});
