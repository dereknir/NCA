import { test, expect } from '@playwright/test';

// 流量統計 (GoatCounter): 本機 (localhost)、代號空著、瀏覽器開了「不要追蹤」都完全不送。
// 測試跑在 localhost: 不能抓 count.js、不能送任何資料出去; window.ncaTrack 照樣存在, 呼叫不會出錯 (各頁的事件程式不用判斷)。
for (const path of ['/', '/gacha/', '/live/full/nishina-1999/']) {
  test(`本機不送: ${path} 不載入統計、不送資料, ncaTrack 呼叫沒事`, async ({ page }) => {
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

// 房間裡的放大鏡 → 「本週 NCA」面板 (資料 /api/stats, 這裡用假的回應)
const WEEK = {
  ok: true, range: { start: '2026-12-15T03:00:00Z', end: '2026-12-22T03:00:00Z' },
  listen: [{ song: 'nishina-plum', min: 125 }, { song: 'nishina-1999', min: 40 }],
  lyrics: [{ song: 'nishina-nekoze', n: 30 }],
  rising: { song: 'nishina-yonagi', now: 12, before: 3 },
  countries: [{ name: '台灣', pct: 80 }, { name: '其他', pct: 20 }],
  refs: [],
};
async function openLoupe(page: import('@playwright/test').Page) {
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch { /* */ } });
  await page.goto('/');
  await page.locator('[data-k="loupe"]').click({ force: true });
  return page.locator('.rm-stats');
}

test('放大鏡: 有資料時列出歌名、時數、百分比, 闔上回到放大鏡', async ({ page }) => {
  await page.route('**/api/stats', (r) => r.fulfill({ json: WEEK }));
  const dlg = await openLoupe(page);
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('12/15 – 12/22');
  await expect(dlg.locator('li', { hasText: 'plum' })).toContainText('2 小時 5 分');
  await expect(dlg.locator('a[href="/live/full/nishina-1999/"]')).toHaveText('1999');
  await expect(dlg.locator('a[href="/translations/nishina-nekoze/"]')).toHaveText('ねこぜ');
  await expect(dlg.locator('.rise')).toContainText('上週的 4 倍');
  await expect(dlg.locator('ul.share li', { hasText: '台灣' })).toContainText('80%');
  await expect(dlg).toContainText('本週尚無資料');                 // 沒有來源資料的那一欄
  await dlg.locator('.rm-st-x').click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('[data-k="loupe"]')).toBeFocused();
});

test('放大鏡: 計數器還沒設定 / 讀不到, 都給一句話不壞掉', async ({ page }) => {
  let mode = 'off';
  await page.route('**/api/stats', (r) => mode === 'off'
    ? r.fulfill({ status: 503, json: { ok: false, reason: 'not-configured' } })
    : r.fulfill({ status: 502, json: { ok: false, reason: 'upstream' } }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const dlg = await openLoupe(page);
  await expect(dlg).toContainText('尚無統計資料');
  await dlg.locator('.rm-st-x').click();
  mode = 'down';
  await page.locator('[data-k="loupe"]').click({ force: true });
  await expect(dlg).toContainText('目前無法取得統計資料');
  expect(errors).toEqual([]);
});
