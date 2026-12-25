import { test, expect } from '@playwright/test';

// 頁面一打開不跟 Google Fonts 要樣式表, 歌詞頁打開 Live 舞台也不要 (舞台的歌詞跟歌詞頁用同一套字)。
// YouTube 播放器裡面自己要的 Roboto 不算 — 只看本站頁面這一層發出的請求。歌詞卡 (lyricCard.ts) 按了才載的 Klee One 也不在這裡測。

const PAGES = ['/', '/translations/nishina-1999/', '/live/', '/live/full/nishina-1999/', '/about/', '/year/2026/'];

for (const path of PAGES) {
  test(`一打開不載 Google Fonts 樣式表: ${path}`, async ({ page }) => {
    const google: string[] = [];
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
      const req = route.request();
      if (req.frame() === page.mainFrame() && /fonts\.(googleapis|gstatic)\.com/.test(req.url())) google.push(req.url());
      return route.abort();
    });
    const res = await page.goto(path, { waitUntil: 'load' });
    expect(res?.status()).toBe(200);
    expect(await res!.text()).not.toContain('fonts.googleapis.com');
    expect(google).toEqual([]);
  });
}

test('打開 Live 舞台也不跟 Google 要字型: 歌詞用的是歌詞頁自己的字', async ({ page }) => {
  const google: string[] = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    const url = route.request().url();
    if (/fonts\.(googleapis|gstatic)\.com/.test(url)) google.push(url);
    return route.abort();
  });
  // 直接用 #live= 開舞台 (跟分享連結一樣的路)
  await page.goto('/translations/nishina-1999/#live=CUnrL-fK_9E', { waitUntil: 'load' });
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(page.locator('#stage-lyrics .lyrics-line .ja').first()).toHaveCSS('font-family', /^DotGothic16|^"DotGothic16"/);
  await page.waitForTimeout(500);
  expect(google).toEqual([]);
});
