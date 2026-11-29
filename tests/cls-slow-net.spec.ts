import { test, expect } from '@playwright/test';

// 網路慢、HTML 一段一段到的時候, 畫面先畫出一半、頁尾的 script 晚點才跑。
// 足跡頁以前 #mystats 一開始是空的, script 跑了才塞字 → 整個地圖往下跳 (CLS 0.08)。
// 機器忙時 perf-budget 偶爾會紅就是這個 (N55); 這裡用 100 KB/s 讓它每次都重現。
const PAGES = ['/live/footprint/', '/live/timeline/', '/live/concerts/', '/year/2026/', '/extras/'];

for (const path of PAGES) {
  test(`慢網路下 ${path} 不跳版 (CLS < 0.05)`, async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 100_000, uploadThroughput: 1_000_000 });
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path, { waitUntil: 'load', timeout: 60_000 });
    await page.waitForTimeout(1000);
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    expect(cls, `CLS ${cls.toFixed(3)}`).toBeLessThan(0.05);
  });
}
