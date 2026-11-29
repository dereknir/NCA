import { test, expect } from '@playwright/test';

// 慢網路像素字 / 粉圓要 7~10 秒才到; 之前先用系統字排, 字一到 hero 換行、整頁往下推 (歌詞頁 0.27~0.29、
// 日記 / 演出時間軸 / 公演清單在 360 寬 0.21~0.26)。現在 site-shell.css 有 local() 系統字做的替身
// (PX-fb / PX10-fb / OH-fb / DG-fb / DG-fb-hw), 用 size-adjust / ascent-override 撐成跟像素字一樣大的框。
// 跟 cls-mobile-rescan 相反: 這裡「不」擋字型, 要的就是字型晚到那一下。
// 替身是系統字 (CI 跟本機裝的不一樣, iPhone 又是另一套), 所以不比位置, 只看總 CLS; 改之前這幾頁都 > 0.2。
const CASES: [string, number][] = [
  ['/translations/nishina-tokyo-marble/', 390],
  ['/translations/nishina-centi/', 390],
  ['/translations/nishina-rendezvous/', 390],
  ['/diary/2026-03-23-first-diary/', 360],
  ['/live/timeline/', 360],
  ['/setlists/', 360],
  // 替身少收了 i l / ( ) [ ] 這些 (像素字比 Arial 寬 1.5 倍以上): 指令那行字到才換行 (0.24~0.25)
  ['/live/concerts/', 390],
  ['/year/2026/', 390],
  ['/translations/tags/', 390],
];

type W = Window & { __cls: number };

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
    expect(await page.evaluate(() => document.fonts.check("12px 'PX-ZH'"))).toBe(true);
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
        if (!block) expect(await page.evaluate(() => document.fonts.check("12px 'PX-ZH'"))).toBe(true);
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
for (const [path, sel, label] of GAP) {
  test(`只有粉圓先到時 ${label} @360 行數跟字到齊一樣`, async ({ browser }, info) => {
    test.skip(info.project.name !== 'mobile', '跑一次就好');
    const measure = async (blockDG: boolean) => {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      // 11/29 那天的公演名 (ZEPP TOUR 2024「SUPER COMPLEX」) 在 360 寬剛好卡在換行邊緣
      await page.clock.setFixedTime(new Date('2026-11-29T12:00:00+09:00'));
      if (blockDG) await page.route(/dotgothic16\/.*\.woff2/, (r) => r.abort());
      await page.goto(path, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator(sel).first()).toBeVisible();
      const out = await page.evaluate((sel) => ({
        h: Math.round(document.querySelector(sel)!.getBoundingClientRect().height),
        dg: document.fonts.check("16px 'DotGothic16'"),
        oh: [...document.fonts].some((f) => f.family.replace(/["']/g, '') === 'openhuninn' && f.status === 'loaded'),
      }), sel);
      await ctx.close();
      return out;
    };
    const [mid, done] = [await measure(true), await measure(false)];
    // 真的量到「只有粉圓」跟「都到了」這兩個狀態
    expect(mid.dg, '擋掉之後 DotGothic16 不該到').toBe(false);
    expect(mid.oh && done.oh && done.dg, `粉圓 ${mid.oh}/${done.oh} DotGothic16 ${done.dg}`).toBe(true);
    expect(mid.h, `只有粉圓 ${mid.h}px / 到齊 ${done.h}px`).toBe(done.h);
  });
}

// WebKit (iPhone / iPad 上所有瀏覽器、Mac Safari) 不認 ascent / descent / line-gap-override, 只套 size-adjust 反而更跳 →
// 替身整組包在 @supports not ((font: -apple-system-body) or (-webkit-touch-callout: none)) 裡, WebKit 不登記。
// CI 只有 Chromium: 這裡檢查 (1) 每條替身 @font-face 都在那段 @supports 裡 (2) Chromium 照常登記替身
// (3) 把 not 拿掉 (= WebKit 看到的結果) 一條替身都不登記
const GUARD = '@supports not ((font: -apple-system-body) or (-webkit-touch-callout: none))';
const FB = /^(PX|PX-JA|PX10|OH|DG)-fb$|^PX-fb-sp$|^DG-fb-hw$/;

test('替身只在 WebKit 以外登記 (CSS 有 @supports 擋)', async ({ request }, info) => {
  test.skip(info.project.name !== 'mobile', '跑一次就好');
  const css = await (await request.get('/css/site-shell.css')).text();
  const start = css.indexOf(GUARD + ' {');
  expect(start, 'site-shell.css 找不到 WebKit 的 @supports').toBeGreaterThan(-1);
  const end = css.indexOf('\n}\n/* 字型替身結束 */', start);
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
  expect(cr.fams.filter((f) => FB.test(f)).sort()).toEqual(['DG-fb', 'DG-fb-hw', 'OH-fb', 'PX-JA-fb', 'PX-fb', 'PX-fb-sp', 'PX10-fb'].sort());
  // 網路字型擋掉 → 頁面真的拿替身排版 (local() 系統字載入成功)
  expect(cr.loaded.some((f) => FB.test(f)), `已載入: ${cr.loaded.join(', ')}`).toBe(true);
  const wk = await families(true);
  expect(wk.fams.filter((f) => FB.test(f))).toEqual([]);
});
