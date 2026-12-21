import { test, expect } from '@playwright/test';

// 流量統計 (GoatCounter): public/js/site-shell.js 的 GC_CODE 空著 = 完全不追蹤。
// 空著的時候: 不能抓 count.js、不能送任何資料出去; window.ncaTrack 照樣存在, 呼叫不會出錯 (各頁的事件程式不用判斷)。
for (const path of ['/', '/gacha/', '/live/full/nishina-1999/']) {
  test(`代號空著: ${path} 不載入統計、不送資料, ncaTrack 呼叫沒事`, async ({ page }) => {
    const out: string[] = [];
    page.on('request', (r) => { if (/goatcounter\.com|gc\.zgo\.at/.test(r.url())) out.push(r.url()); });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(path);
    await page.waitForLoadState('load');
    expect(await page.evaluate(() => typeof (window as unknown as { ncaTrack?: unknown }).ncaTrack)).toBe('function');
    await page.evaluate(() => (window as unknown as { ncaTrack: (n: string) => void }).ncaTrack('test-event'));
    await page.waitForTimeout(300);
    expect(out).toEqual([]);
    expect(errors).toEqual([]);
  });
}
