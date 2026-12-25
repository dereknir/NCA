import { test, expect } from '@playwright/test';

// 矮的畫面拿起 N247i: 像素字只有原本大小才清楚, 所以縮的是按鍵和邊距, 不是整支。
// iPhone mini 的 Safari 看得到的高度大約 629px, SE 大約 553px; 1280×720 的筆電扣掉瀏覽器的列大約 593px。
test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem('rm-intro', '1');
      localStorage.setItem('n247i-mail', new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10));
    } catch { /* */ }
  });
});

for (const [width, height] of [[375, 629], [375, 553], [360, 640], [1280, 593]] as const) {
  test(`${width}×${height}: 整支是原本大小、沒有超出畫面; 「放下」不蓋到手機; 每顆鍵點得到的範圍至少 24×24`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.locator('[data-k="phone"]').click({ force: true });
    await expect(page.locator('.rm-pick .n2')).toHaveClass(/is-open/);
    await page.waitForTimeout(700);   // 掀開的動畫
    const m = await page.evaluate(() => {
      const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const n = rect('.rm-pick .n2'), x = rect('.rm-pick-x'), lcd = rect('.rm-pick .n2-lcd'), bot = rect('.rm-pick .n2-bot');
      // 下半部逐像素看點到哪一顆, 算每一顆裡放得下的最大正方形
      const best = new Map<Element, number>([...document.querySelectorAll('.rm-pick .n2-bot button')].map((b) => [b, 0]));
      let prev: { b: Element | null; s: number }[] = [];
      for (let y = Math.floor(bot.top); y < bot.bottom; y++) {
        const row: typeof prev = [];
        for (let px = Math.floor(bot.left), i = 0; px < bot.right; px++, i++) {
          const b = document.elementFromPoint(px + .5, y + .5)?.closest('button') ?? null;
          const near = [prev[i], prev[i - 1], row[i - 1]];
          const s = b ? (near.every((q) => q?.b === b) ? Math.min(...near.map((q) => q!.s)) + 1 : 1) : 0;
          row.push({ b, s });
          if (b && s > (best.get(b) ?? 0)) best.set(b, s);
        }
        prev = row;
      }
      return {
        lcd: [lcd.width, lcd.height], top: n.top, below: innerHeight - n.bottom,
        apart: x.left >= n.right || x.right <= n.left || x.bottom <= n.top, put: [x.width, x.height, innerWidth - x.right, x.top],
        at: [n.left % 1, n.top % 1], translate: getComputedStyle(document.querySelector('.rm-pick .n2')!).translate,
        keys: best.size, least: Math.min(...best.values()),
      };
    });
    expect(m.lcd).toEqual([232, 310]);
    expect(m.at, '手機沒有對到整數像素').toEqual([0, 0]);
    expect(m.translate, '用 translate 對齊的話, Safari 的外殼會露出細線').toBe('none');
    expect(m.top).toBeGreaterThanOrEqual(0);
    expect(m.below).toBeGreaterThanOrEqual(0);
    expect(m.apart, '「放下」蓋到手機').toBe(true);
    for (const v of m.put.slice(0, 2)) expect(v).toBeGreaterThanOrEqual(24);
    for (const v of m.put.slice(2)) expect(v, '「放下」超出畫面').toBeGreaterThanOrEqual(0);
    expect(m.keys).toBe(19);   // 數字鍵 12、軟鍵 2、方向 4、決定 1
    expect(m.least).toBeGreaterThanOrEqual(24);
    await page.locator('.rm-pick-x').click();
    await expect(page.locator('.rm-pick')).toHaveCount(0);
  });
}
