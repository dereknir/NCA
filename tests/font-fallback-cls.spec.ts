import { test, expect } from '@playwright/test';

// 慢網路像素字 / 粉圓要 7~10 秒才到; 之前先用系統字排, 字一到 hero 換行、整頁往下推 (歌詞頁 0.27~0.29、
// 日記 / 演出時間軸 / 公演清單在 360 寬 0.21~0.26)。現在 site-shell.css 有 local() 系統字做的替身
// (PX-fb / PX10-fb / OH-fb / DG-fb), 用 size-adjust / ascent-override 撐成跟像素字一樣大的框。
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
