import { test, expect } from '@playwright/test';

// 慢網路像素字 / 粉圓要 7~10 秒才到; 之前先用系統字排, 字一到 hero 換行、整頁往下推 (歌詞頁 0.27~0.29、
// 內文頁 / 演出時間軸 / 公演清單在 360 寬 0.21~0.26)。現在 site-shell.css 有 local() 系統字做的替身
// (PX-fb / PX10-fb / READ-fb / DG-fb / DG-fb-hw), 用 size-adjust / ascent-override 撐成跟像素字一樣大的框。
// 跟 cls-mobile-rescan 相反: 這裡「不」擋字型, 要的就是字型晚到那一下。
// 替身是系統字 (CI 跟本機裝的不一樣, iPhone 又是另一套), 所以不比位置, 只看總 CLS; 改之前這幾頁都 > 0.2。
const CASES: [string, number][] = [
  ['/translations/nishina-tokyo-marble/', 390],
  ['/translations/nishina-centi/', 390],
  ['/translations/nishina-rendezvous/', 390],
  ['/about/how-nca-works/', 360],
  ['/live/timeline/', 360],
  ['/setlists/', 360],
  // 替身少收了 i l / ( ) [ ] 這些 (像素字比 Arial 寬 1.5 倍以上): 指令那行字到才換行 (0.24~0.25)
  ['/live/concerts/', 390],
  ['/year/2026/', 390],
  ['/translations/tags/', 390],
];

type W = Window & { __cls: number };

// 像素字到了沒: 看 FontFace 的 status, PX-ZH 有一條 loaded 就算 (= 這頁的小檔)。不用 document.fonts.check:
// 它要「unicode-range 收空白的每一條」都到才 true, 全站大檔照 cmap 也收了空白、沒用到就不抓 → 永遠 false
const pxLoaded = () => [...document.fonts].some((f) => f.family.replace(/["']/g, '').trim() === 'PX-ZH' && f.status === 'loaded');

for (const [path, width] of CASES) {
  test(`慢網路字型晚到 ${path} @${width} 不跳版 (CLS < 0.05)`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'mobile', '手機寬才會換行; 桌機那組跑一次就好');
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 844 });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 100_000, uploadThroughput: 1_000_000 });
    await page.addInitScript(() => {
      (window as unknown as W).__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as (PerformanceEntry & { value: number })[]) (window as unknown as W).__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path, { waitUntil: 'load', timeout: 60_000 });
    // 字真的到了才算數 (不然量到的是字型還沒換的時候)
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(pxLoaded)).toBe(true);
    await page.waitForTimeout(1000);
    const cls = await page.evaluate(() => (window as unknown as W).__cls);
    expect(cls, `CLS ${cls.toFixed(3)}`).toBeLessThan(0.05);
  });
}

// 12px 像素字那行 (麵包屑、hero 小字) 行高 normal: 替身沒收空白的話, 行高照系統字算 (14px), 字到才變 16px。
// 擋掉字型 = 一直用替身; 跟字型到齊時比, 高度要一樣 (只比高度, 不比寬度 / 位置)
test('替身的行高跟像素字一樣 (12px 那行)', async ({ browser }, info) => {
  test.skip(info.project.name !== 'mobile', '跑一次就好');
  const measure = async (block: boolean) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    if (block) await page.route(/\.woff2/, (r) => r.abort());
    await page.goto('/translations/nishina-eden/', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const h = await page.locator('.sh-prompt').first().evaluate((el) => {
      const span = el.querySelector('span') ?? el;
      return Math.round(span.getBoundingClientRect().height);
    });
    await ctx.close();
    return h;
  };
  const [fallback, loaded] = [await measure(true), await measure(false)];
  expect(fallback, `替身 ${fallback}px / 像素字 ${loaded}px`).toBe(loaded);
});

// 空白: 像素字子集收了自己的空白 (3 格: 12px 字 3px、20px 的 10px 字 6px), 空白後面的字照樣落在整數 px
// (以前空白走系統字: 正黑體 .25em、Yu Gothic .285em、Arial .278em, 後面整排字落在小數位置上糊掉)。
// 替身的空白用等寬字縮到一樣寬: 擋掉字型 (= 一直用替身) 跟字型到齊時, 一串空白一樣寬, 字到才不會跳
test('空白是像素字自己的 3 格 (整數 px), 替身一樣寬', async ({ browser }, info) => {
  test.skip(info.project.name !== 'mobile', '跑一次就好');
  const FONTS: [string, string][] = [['PX-ZH', "12px 'PX-ZH', 'PX-JA', 'PX-fb'"], ['PX-JA', "12px 'PX-JA', 'PX-ZH', 'PX-JA-fb'"], ['PX10-ZH', "20px 'PX10-ZH', 'PX10-JA', 'PX10-fb'"]];
  const measure = async (block: boolean) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    if (block) await page.route(/\.woff2/, (r) => r.abort());
    await page.goto('/about/', { waitUntil: 'load' });
    const out = await page.evaluate(async (fonts) => {
      const w: Record<string, number> = {};
      for (const [k, font] of fonts) {
        await document.fonts.load(font, '  ').catch(() => {});
        const s = document.createElement('span');
        s.style.cssText = `font: ${font}; white-space: pre; position: absolute; left: 0; top: 0;`;
        s.textContent = '    ';   // 4 個空白
        document.body.append(s);
        w[k] = s.getBoundingClientRect().width;
        s.remove();
      }
      return w;
    }, FONTS);
    await ctx.close();
    return out;
  };
  const loaded = await measure(false);
  expect(loaded).toEqual({ 'PX-ZH': 12, 'PX-JA': 12, 'PX10-ZH': 24 });
  const fallback = await measure(true);
  for (const [k] of FONTS) expect(Math.abs(fallback[k] - loaded[k]), `${k} 四個空白: 替身 ${fallback[k]}px / 像素字 ${loaded[k]}px`).toBeLessThan(0.1);
});

// live 三頁 (公演史 / 年表 / 出演足跡) 是範本產的, 自己有一份 <style>, 但 hero 走的是 site-shell.css 那套 (--sh-px / --sh-read 裡的替身)。
// 沒替身的時候像素字一到, hero 標題、說明、按鈕整排往下掉 4px (390 寬; 1440 寬 1px), 公演史 CLS 0.0116、年表 0.0073 —
// 上面那條 CLS < 0.05 抓不到這麼小的跳, 所以這裡直接比位置: 擋掉字型 (= 一直用替身) 跟字型到齊, hero 每一排的 top 要一樣。
// 只比上下 (替身的上下高是 ascent / descent-override 定的, 不看系統裝哪套字), 不比寬度
const LIVE_HERO = ['/live/concerts/', '/live/timeline/', '/live/footprint/'];
const HERO_ROWS = ['.sh-prompt', '.sh-title', '.sh-desc', '.sh-row', 'main'];

for (const path of LIVE_HERO) {
  for (const width of [390, 1440]) {
    test(`替身撐住 live hero ${path} @${width}: 字到前後標題、說明不上下移`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'mobile', '自己開兩種寬度, 跑一次就好');
      const tops = async (block: boolean) => {
        const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, serviceWorkers: 'block' });
        const page = await ctx.newPage();
        if (block) await page.route(/\.woff2/, (r) => r.abort());
        await page.goto(path, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        if (!block) expect(await page.evaluate(pxLoaded)).toBe(true);
        const out = await page.evaluate(
          (sels) => sels.map((s) => Math.round(document.querySelector(s)!.getBoundingClientRect().top * 10) / 10),
          HERO_ROWS,
        );
        await ctx.close();
        return out;
      };
      const [fallback, loaded] = [await tops(true), await tops(false)];
      expect(fallback, `${HERO_ROWS.join(' / ')} 的 top: 替身 ${fallback} / 像素字 ${loaded}`).toEqual(loaded);
    });
  }
}

// live 三頁內文是 DotGothic16 → 粉圓。慢網路粉圓 (5.2s) 比 DotGothic16 (5.6s) 早到一點, 中間那 0.4 秒英數以前先用粉圓排
// (比 DotGothic16 的 .5em 窄): 360 寬公演史 #att 兩行 → 一行 → 兩行、年表今日卡片的公演名一行 → 兩行 → 一行, 下面跟著跳 22px。
// 現在半形有自己的替身 (DG-fb-hw) 排在粉圓前面。不靠節流搶那 0.4 秒 (機器忙會飄): 直接擋掉 DotGothic16 = 停在「只有粉圓到」,
// 高度要跟字到齊一樣 (改之前 #att 22px vs 44px、今日卡片的公演名 49px vs 25px)。
// 公演名「…」收尾那種還是會差一行 (行尾的 」 只有 DotGothic16 自己會縮成半形), 所以只比這兩塊。
const GAP: [string, string, string][] = [
  ['/live/concerts/', '#att', '公演史 #att'],
  ['/live/timeline/', '#today .ev', '年表今日卡片'],
];
// DotGothic16 是哪幾個檔不能寫死: 像素字每頁切自己的小檔之後, 同一個名字會有兩條 @font-face
// (這頁的小檔 /fonts/pixel/page/<hash>.woff2 + 補缺字的全站大檔), 大檔沒用到就不抓。
// 所以 (1) 要擋哪些檔: 從這頁樣式表裡 DotGothic16 的 @font-face src 找 (2) 到了沒: 看 FontFace 的 status, 有一條 loaded 就算
// (document.fonts.check 要每一條都到才 true, 沒用到的大檔會讓它永遠 false)。只有一條 @font-face 的時候結果跟以前一樣。
type FontState = { files: string[]; dg: string[]; oh: boolean };
const fontState = (): FontState => {
  const fam = (v: string) => v.replace(/["']/g, '').trim();
  const files = new Set<string>();
  const walk = (rules: CSSRuleList, base: string) => {
    for (const r of rules) {
      if (r instanceof CSSFontFaceRule) {
        if (fam(r.style.getPropertyValue('font-family')) !== 'DotGothic16') continue;
        for (const m of r.style.getPropertyValue('src').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) files.add(new URL(m[1], base).pathname);
      } else if (r instanceof CSSImportRule) {
        if (r.styleSheet) walk(r.styleSheet.cssRules, r.styleSheet.href ?? base);
      } else if ('cssRules' in r) walk((r as CSSGroupingRule).cssRules, base);
    }
  };
  for (const s of document.styleSheets) {
    try { walk(s.cssRules, s.href ?? location.href); } catch { /* 外站的樣式表讀不到, 字型也不在那裡 */ }
  }
  const faces = [...document.fonts];
  return {
    files: [...files].sort(),
    dg: faces.filter((f) => fam(f.family) === 'DotGothic16').map((f) => f.status),
    oh: faces.some((f) => fam(f.family) === 'READ' && f.status === 'loaded'),
  };
};

for (const [path, sel, label] of GAP) {
  test(`只有粉圓先到時 ${label} @360 行數跟字到齊一樣`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'mobile', '跑一次就好');
    // block = 要擋掉的字型檔 (路徑); 空的就是不擋
    const measure = async (block: string[]) => {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      // 11/29 那天的公演名 (ZEPP TOUR 2024「SUPER COMPLEX」) 在 360 寬剛好卡在換行邊緣
      await page.clock.setFixedTime(new Date('2026-11-29T12:00:00+09:00'));
      let aborted = 0;
      if (block.length) {
        await page.route((url) => block.includes(url.pathname), (r) => { aborted++; return r.abort(); });
      }
      await page.goto(path, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator(sel).first()).toBeVisible();
      const h = await page.evaluate((sel) => Math.round(document.querySelector(sel)!.getBoundingClientRect().height), sel);
      const fonts = await page.evaluate(fontState);
      await ctx.close();
      return { h, aborted, ...fonts };
    };
    // 先量字到齊的, 順便問出這頁的 DotGothic16 是哪幾個檔; 再把那幾個檔擋掉量一次
    const done = await measure([]);
    expect(done.files.length, '這頁找不到 DotGothic16 的 @font-face').toBeGreaterThan(0);
    for (const f of done.files) expect(f, 'DotGothic16 的檔不是 woff2').toMatch(/\.woff2$/);
    const mid = await measure(done.files);
    // 真的量到「只有粉圓」跟「都到了」這兩個狀態
    expect(mid.files, '兩次開頁 DotGothic16 指到的檔不一樣').toEqual(done.files);
    expect(mid.aborted, '擋掉的檔這頁根本沒去抓').toBeGreaterThan(0);
    expect(mid.dg, `擋掉之後 DotGothic16 不該到 (${mid.dg})`).not.toContain('loaded');
    expect(done.dg, `字到齊那次 DotGothic16 沒到 (${done.dg})`).toContain('loaded');
    expect(mid.oh && done.oh, `粉圓 ${mid.oh}/${done.oh}`).toBe(true);
    expect(mid.h, `只有粉圓 ${mid.h}px / 到齊 ${done.h}px`).toBe(done.h);
  });
}

// WebKit (iPhone / iPad 上所有瀏覽器、Mac Safari) 不認 ascent / descent / line-gap-override, 只套 size-adjust 反而更跳 →
// 替身整組包在 @supports not ((font: -apple-system-body) or (-webkit-touch-callout: none)) 裡, WebKit 不登記。
// CI 只有 Chromium: 這裡檢查 (1) 每條替身 @font-face 都在那段 @supports 裡 (2) Chromium 照常登記替身
// (3) 把 not 拿掉 (= WebKit 看到的結果) 一條替身都不登記
const GUARD = '@supports not ((font: -apple-system-body) or (-webkit-touch-callout: none))';
const FB = /^(PX|PX-JA|PX10|READ|DG)-fb$|^PX-fb-sp$|^DG-fb-hw$/;

test('替身只在 WebKit 以外登記 (CSS 有 @supports 擋)', async ({ request }, info) => {
  test.skip(info.project.name !== 'mobile', '跑一次就好');
  const css = (await (await request.get('/css/site-shell.css')).text()).replace(/\r\n/g, '\n');   // Windows 上 checkout 出來是 CRLF
  const start = css.indexOf(GUARD + ' {');
  expect(start, 'site-shell.css 找不到 WebKit 的 @supports').toBeGreaterThan(-1);
  let depth = 0;   // 送出去的樣式沒有註解: 數大括號找到那一段的結尾
  const end = start + [...css.slice(start)].findIndex((c) => (c === '{' && depth++, c === '}' && --depth === 0));
  expect(end).toBeGreaterThan(start);
  const fams = [...css.matchAll(/@font-face\s*\{\s*font-family:\s*'([^']+)'/g)].filter((m) => FB.test(m[1]));
  expect(fams.length).toBeGreaterThan(50);
  for (const m of fams) expect(m.index! > start && m.index! < end, `${m[1]} 在 @supports 外面`).toBe(true);
});

test('Chromium 用得到替身, WebKit 條件成立時一條都不登記', async ({ browser }, info) => {
  test.skip(info.project.name !== 'mobile', '跑一次就好');
  const families = async (asWebKit: boolean) => {
    // service worker 會自己抓 css, 擋掉才攔得到
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.route(/\.woff2/, (r) => r.abort());
    if (asWebKit) {
      await page.route(/\/css\/site-shell\.css/, async (r) => {
        const res = await r.fetch();
        // 拿掉 not: Chromium 這兩個都不認 → 條件不成立, 跟 WebKit 看 not (...) 的結果一樣
        const body = (await res.text()).replace(GUARD, GUARD.replace('not ', ''));
        await r.fulfill({ response: res, body });
      });
    }
    await page.goto('/translations/nishina-eden/', { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const out = await page.evaluate(() => ({
      supported: CSS.supports('font', '-apple-system-body') || CSS.supports('-webkit-touch-callout', 'none'),
      fams: [...new Set([...document.fonts].map((f) => f.family.replace(/["']/g, '')))],
      loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')),
    }));
    await ctx.close();
    return out;
  };
  const cr = await families(false);
  expect(cr.supported, 'Chromium 不該被當成 WebKit').toBe(false);
  expect(cr.fams.filter((f) => FB.test(f)).sort()).toEqual(['DG-fb', 'DG-fb-hw', 'READ-fb', 'PX-JA-fb', 'PX-fb', 'PX-fb-sp', 'PX10-fb'].sort());
  // 網路字型擋掉 → 頁面真的拿替身排版 (local() 系統字載入成功)
  expect(cr.loaded.some((f) => FB.test(f)), `已載入: ${cr.loaded.join(', ')}`).toBe(true);
  const wk = await families(true);
  expect(wk.fams.filter((f) => FB.test(f))).toEqual([]);
});
