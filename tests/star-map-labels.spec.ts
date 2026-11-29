import { test, expect } from '@playwright/test';

// 星座名不能超出星圖被切掉: 手機畫布只有 340px 左右, 以前靠邊的「遠く・大人・バイブレーション」
// 「固まり・否定・以上」左右各被切掉一截。360 / 390 / 1440 都量一次, 每個標籤整個在 #sky 裡面。

for (const width of [360, 390, 1440]) {
  test(`星座名整個在星圖裡 (${width} 寬)`, async ({ page }, info) => {
    test.skip(info.project.name !== (width > 820 ? 'desktop' : 'mobile'), '各寬度只跑一次');
    await page.setViewportSize({ width, height: width > 820 ? 900 : 844 });
    await page.context().route('**/*', (route) => {
      const u = route.request().url();
      return u.startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient');
    });
    await page.goto('/star-map/');
    await expect(page.locator('#sky text.cl').first()).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    const out = await page.evaluate(() => {
      const sky = document.getElementById('sky')!.getBoundingClientRect();
      return [...document.querySelectorAll('#sky text.cl')]
        .map((t) => ({ name: t.textContent, r: t.getBoundingClientRect() }))
        .filter(({ r }) => r.left < sky.left - 1 || r.right > sky.right + 1 || r.top < sky.top - 1 || r.bottom > sky.bottom + 1)
        .map(({ name, r }) => `${name} ${Math.round(r.left - sky.left)}..${Math.round(r.right - sky.left)} / ${Math.round(sky.width)}`);
    });
    expect(out).toEqual([]);
    expect(await page.locator('#sky text.cl').count()).toBeGreaterThan(5);
  });
}
