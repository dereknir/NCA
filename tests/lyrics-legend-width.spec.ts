import { test, expect } from '@playwright/test';

// 歌詞頁: 現場熱度的淡紫色圖例只寫這首實際有的非現場版本 (真白 只有 MV), 沒有就不顯示;
// 桌機上介紹段落跟熱度圖同寬, 不再縮在 720px。

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.fulfill({ status: 204, body: '' }));
});

const key = (page: import('@playwright/test').Page) => page.locator('.wv-head .wv-key');

test('真白: 圖例只有「MV」, 沒有 THE FIRST TAKE', async ({ page }) => {
  await page.goto('/translations/nishina-mashiro/');
  await expect(key(page)).toContainText('MV');
  await expect(key(page)).not.toContainText('THE FIRST TAKE');
  await expect(key(page).locator('.k2')).toHaveCount(1);
});

test('ヘビースモーク: 有 THE FIRST TAKE 才寫', async ({ page }) => {
  await page.goto('/translations/nishina-heavy-smoke/');
  await expect(key(page)).toContainText('THE FIRST TAKE / MV');
});

test('只有現場的歌 (モモ): 淡紫色那格不顯示', async ({ page }) => {
  await page.goto('/translations/nishina-momo/');
  await expect(key(page)).toContainText('現場');
  await expect(key(page).locator('.k2')).toHaveCount(0);
});

test('桌機: 歌曲介紹段落跟現場熱度圖一樣寬', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', '手機本來就滿寬');
  await page.goto('/translations/nishina-mashiro/');
  const w = await page.evaluate(() => {
    const h = [...document.querySelectorAll('h2')].find((x) => x.textContent?.includes('歌曲介紹'))!;
    return { p: h.nextElementSibling!.getBoundingClientRect().width, wv: document.querySelector('.wv-head')!.getBoundingClientRect().width };
  });
  expect(Math.abs(w.p - w.wv)).toBeLessThan(2);
});
