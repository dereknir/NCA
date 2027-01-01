import { test, expect } from '@playwright/test';

// 404 頁標題區那顆星球: 停住的圖先放, 會轉的到了疊在上面。大小跟螢幕選圖, 不要動畫的人只抓停住的
test('404 的星球: 240 格一格都不跳, 圖上的一點是整數個螢幕點', async ({ page, isMobile }) => {
  await page.goto('/no-such-page/');
  const orb = page.locator('.nf-orb i');
  const size = isMobile ? 72 : 192;
  await expect(page.locator('.nf-orb')).toHaveJSProperty('offsetWidth', size);
  expect(await orb.evaluate(async (e: HTMLElement) => {
    const s = getComputedStyle(e), a = e.getAnimations()[0], all = Number(a.effect!.getComputedTiming().duration), bad: number[] = [], i = new Image(), still = new Image();
    a.pause();
    for (let k = 0; k < 240; k++) for (const part of [.01, .5, .99]) {
      a.currentTime = (k + part) / 240 * all;
      if (-parseFloat(s.backgroundPositionX) / e.offsetWidth + -parseFloat(s.backgroundPositionY) / e.offsetHeight * 16 !== k) bad.push(k);
    }
    i.src = s.backgroundImage.match(/"(.*)"/)![1]; still.src = getComputedStyle(e.parentElement!).backgroundImage.match(/"(.*)"/)![1];
    await Promise.all([i.decode(), still.decode()]);
    return { all, bad, sheet: [i.width / still.width, i.height / still.height], dot: e.offsetWidth / still.width };
  })).toEqual({ all: 44000, bad: [], sheet: [16, 15], dot: isMobile ? 1 : 2 });
});

test('404 的星球: 減少動態的時候停住, 不抓會轉的那張', async ({ page }) => {
  const got: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/img/lost/')) got.push(new URL(r.url()).pathname); });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/no-such-page/', { waitUntil: 'networkidle' });
  expect(got.map((u) => u.replace(/.*\/(\w+).*/, '$1'))).toEqual(['still']);
  expect(await page.locator('.nf-orb i').evaluate((e) => e.getAnimations().length)).toBe(0);
});
