import { test, expect } from '@playwright/test';

// 本站自己的頁面不再跟 Google Fonts 要樣式表 (Noto Sans JP 那支 60 KB 從來沒真的用到字型檔)。
// YouTube 播放器裡面自己要的 Roboto 不算 — 只看本站頁面這一層發出的請求。

const PAGES = ['/', '/translations/nishina-1999/', '/live/', '/live/full/nishina-1999/', '/diary/', '/year/2026/'];

for (const path of PAGES) {
  test(`不載 Google Fonts 樣式表: ${path}`, async ({ page }) => {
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
