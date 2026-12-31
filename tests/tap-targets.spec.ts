import { test, expect } from '@playwright/test';

// 手機點擊區至少 24px (WCAG 2.5.8)。11/27 用 390 寬把 20 頁掃一遍找到的 (kwic 勾選框在整個 label 裡、公演史「U+」那行只有它一個連結, 不算)

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.fulfill({ status: 204, body: '' }));
});

test('宇宙選單: 月曆的圖示、手機的 N247i、房間的叉都夠大', async ({ page, isMobile }) => {
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
  await page.route('**/live/events.json', (r) => r.fulfill({ json: [{ d: '2099-05-04', n: '乙', s: '' }] }));
  await page.goto('/');
  await page.locator('.rm-hs[data-k=telescope]').click();
  await expect(page.locator('.uv-cal')).toBeVisible();
  await expect.poll(() => page.locator('.uv-map').evaluate((e) => getComputedStyle(e).transform)).toBe('none');
  const small = await page.locator(isMobile ? '.uv-cal, .uv-x, .uv-phone > *' : '.uv-cal, .uv-x').evaluateAll((els) => els.map((e) => ({ n: e.textContent || e.getAttribute('aria-label'), r: e.getBoundingClientRect() })).filter(({ r }) => Math.min(r.width, r.height) < 24).map(({ n }) => n));
  expect(small).toEqual([]);
});

// 內文頁文章最底下的「← 返回」只有 16 高, 而且是單獨一個連結 (不在句子裡), 不適用行內例外
for (const path of ['/about/how-nca-works/']) {
  test(`${path} 「← 返回」連結夠大, 位置不變`, async ({ page }) => {
    await page.goto(path);
    const back = page.locator('a.sh-back').first();
    const bb = (await back.boundingBox())!;
    expect(bb.height).toBeGreaterThanOrEqual(24);
    // 加大點擊區不能讓連結文字或下面的內容移動: 比較只用行內排版時, 文字本身與整篇文章的位置 / 高度
    const shift = await back.evaluate((el) => {
      const art = el.closest('article') ?? document.body;
      const measure = () => {
        const r = document.createRange(); r.selectNodeContents(el);
        const t = r.getClientRects()[0];
        const a = art.getBoundingClientRect();
        return [t.top, t.left, a.height];
      };
      const before = measure();
      const s = (el as HTMLElement).style;
      s.display = 'inline'; s.padding = '0'; s.margin = '0';
      const after = measure();
      s.display = s.padding = s.margin = '';
      return Math.max(...before.map((v, i) => Math.abs(v - after[i])));
    });
    expect(shift).toBeLessThanOrEqual(1);
    await back.click();
    await expect(page).toHaveURL(/\/about\/?$/);
  });
}
