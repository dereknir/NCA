import { test, expect } from '@playwright/test';

// 歌詞頁「現場履歷」: 書面語摘要; 發行前就唱的寫「首次演出後… (含發行前 N 次)」並在清單註明;
// 只唱過一次不寫「多排於」而是寫位置; 格子列在手機上也排成一行, 年份只標每年第一格。

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.fulfill({ status: 204, body: '' }));
});

const sum = (page: import('@playwright/test').Page) => page.locator('section.lh .lh-sum').first();

test('weekly: 發行前在 MUSICK 唱過 → 首次演出後, 含發行前 1 次, 清單註明', async ({ page }) => {
  await page.goto('/translations/nishina-weekly/');
  await expect(sum(page)).toContainText('首次演出後共 3 次巡演, 演出 3 次 (含發行前 1 次)');
  await expect(page.locator('section.lh .lh-cell.on.early')).toHaveCount(1);
  await expect(page.locator('section.lh .lh-list li', { hasText: '2025 MUSICK' }).filter({ hasNotText: 'MUSICK 2' })).toContainText('(發行前)');
  await expect(page.locator('section.lh .lh-list li', { hasText: '2024 Feeling' }).locator('.lh-p')).toHaveText('尚未發行');
  await expect(page.locator('section.lh .lh-list li', { hasText: '2024 Feeling' })).not.toContainText('場');
});

test('1999: 一般情況寫「發行後」與「多排於後段」', async ({ page }) => {
  await page.goto('/translations/nishina-1999/');
  await expect(sum(page)).toContainText('發行後共 8 次巡演, 演出 6 次, 約 51 場; 多排於後段。');
  await expect(page.locator('section.lh')).not.toContainText('通常');
  // 發行後沒唱: 只有 —, 不列場數
  await expect(page.locator('section.lh .lh-list li', { hasText: '2024 SUPER COMPLEX' }).locator('.lh-p')).toHaveText('—');
});

test('秘密基地: 只唱過一次 → 寫位置, 不寫「多排於」', async ({ page }) => {
  await page.goto('/translations/nishina-himitsu-kichi/');
  await expect(sum(page)).toContainText('排於第 13 首 (共 13 首)');
  await expect(sum(page)).not.toContainText('多排於');
});

test('格子列排成一行, 年份只標每年第一格', async ({ page }) => {
  await page.goto('/translations/nishina-mashiro/');
  const tops = await page.locator('section.lh .lh-cell').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const yrs = (await page.locator('section.lh .lh-yr').allTextContents()).filter(Boolean);
  expect(yrs).toEqual([...new Set(yrs)]);
});
