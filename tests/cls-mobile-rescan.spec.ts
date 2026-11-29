import { test, expect } from '@playwright/test';

// N61 手機慢網路重掃: 全部 layout-shift 都算 (不過濾 hadRecentInput, 手機模擬時載入初期的位移會被標成有輸入)。
// 字型擋掉: 像素字 / 粉圓晚到的重排是另一個問題, 這裡只抓 script 跑完才改版面的頁。
// - 星圖: 句數 script 才填, 空著時搜尋框先擠上第一排、填了又掉下去 (0.09)
// - 長歌名: 打字機清空標題, 手機上兩行的歌名先縮一行再撐回來, 整頁跳兩次 (0.05)
const PAGES = [
  '/star-map/',
  '/translations/nishina-toumei-na-kuro/',
  '/translations/nishina-cranberry-jam/',
  '/translations/nishina-friday-kids-china-town/',
];

for (const path of PAGES) {
  test(`手機慢網路 ${path} script 跑完不跳版 (CLS < 0.01)`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'mobile', '只有手機寬會換行');
    test.setTimeout(60_000);
    await page.route(/\.woff2/, (r) => r.abort());
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 100_000, uploadThroughput: 1_000_000 });
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as (PerformanceEntry & { value: number })[]) (window as unknown as { __cls: number }).__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path, { waitUntil: 'load' });
    // 等 script 真的跑完: 星圖句數填好 / 歌名打完 (打完會放掉 min-height), 再多等一下讓位移記錄進來
    if (path === '/star-map/') await expect(page.locator('#meta')).not.toBeEmpty();
    else await expect.poll(() => page.locator('#songTitle').evaluate((el) => el.dataset.typed === '1' && el.style.minHeight === ''), { timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(500);
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    expect(cls, `CLS ${cls.toFixed(3)}`).toBeLessThan(0.01);   // 修好後是 0
  });
}

// 年表: 今日卡片、chips、整條時間軸都是最後那支 script 畫的。慢手機 (CPU 4x) 先畫出空的 main + 搜尋框 + footer,
// script 跑完再塞進來 → 搜尋框被推下去 200px、footer 推出畫面 (0.12, 大概一半的機率)。#tl 還空著時先藏住
test('手機慢網路 + 慢 CPU /live/timeline/ script 跑完不跳版 (CLS < 0.01)', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'mobile', '只量手機');
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.route(/\.woff2/, (r) => r.abort());
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 100_000, uploadThroughput: 1_000_000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as (PerformanceEntry & { value: number })[]) (window as unknown as { __cls: number }).__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/live/timeline/', { waitUntil: 'load' });
  await expect(page.locator('#tl .item').first()).toBeAttached();
  await page.waitForTimeout(1000);
  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  expect(cls, `CLS ${cls.toFixed(3)}`).toBeLessThan(0.01);
});

test('年表搜尋不到東西: 搜尋框、chips 照樣看得到 (#tl 不會空著把上面藏掉)', async ({ page }) => {
  await page.goto('/live/timeline/');
  await expect(page.locator('#tl .item').first()).toBeAttached();
  await page.locator('#q').fill('zzzz-一定找不到-zzzz');
  await expect(page.locator('#tl .tl-none')).toBeVisible();
  await expect(page.locator('#q')).toBeVisible();
  await expect(page.locator('#chips button').first()).toBeVisible();
  await page.locator('#q').fill('');
  await expect(page.locator('#tl .item').first()).toBeVisible();
});

test('年表第一次畫完之後 #tl 再空掉 (例如 render 出錯): 搜尋框、chips 不會跟著被藏', async ({ page }) => {
  await page.goto('/live/timeline/');
  await expect(page.locator('main.tl-ready')).toBeAttached();
  await page.evaluate(() => { document.getElementById('tl')!.innerHTML = ''; });
  await expect(page.locator('#q')).toBeVisible();
  await expect(page.locator('#chips button').first()).toBeVisible();
});

test('公演史第一次畫完之後 #list 再空掉: footer 不會跟著被藏', async ({ page }) => {
  await page.goto('/live/concerts/');
  await expect(page.locator('main.cc-ready')).toBeAttached();
  await page.evaluate(() => { document.getElementById('list')!.innerHTML = ''; });
  await expect(page.locator('main footer, body > footer').first()).toBeVisible();
});
