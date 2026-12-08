import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';

// 年度回顧: 分享圖卡要指到真的存在的檔案; 頁面上的數字要跟資料 (也是 og-pages.mjs 畫圖卡用的同一份) 算出來的一樣
const json = (p: string) => JSON.parse(readFileSync(p, 'utf-8'));
const Y = '2026';
const stops = json('live/data/tour_stops.json').tours.flatMap((t: any) => t.stops).filter((s: any) => s.date.startsWith(Y)).length;
const fests = json('live/data/nishina_live_events.json').appearance.filter((a: any) => (a.event_date ?? '').startsWith(Y)).length;
const translated = Object.values(json('src/data/translation_dates.json') as Record<string, any>)
  .filter((d) => (d.translated ?? '').startsWith(Y)).length;

test('年度回顧 2026: 分享圖卡與數字', async ({ page }) => {
  await page.goto(`/year/${Y}/`);
  const og = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(og).toContain(`/og/year-${Y}.png`);
  expect(existsSync(`public/og/year-${Y}.png`)).toBe(true);
  const nums = (await page.locator('.yr-n').allTextContents()).map((n) => parseInt(n.replace(/,/g, ''), 10));
  expect(nums.length).toBeGreaterThanOrEqual(5);
  expect(nums[0]).toBe(stops);
  expect(nums[1]).toBe(fests);
  expect(nums).toContain(translated);
  await expect(page.getByText('MOCK')).toHaveCount(0);
  await expect(page.getByText('模型')).toHaveCount(0);
});

test('年度回顧 2026: 巡演逐場列出、音樂祭不漏、完整 Live 只算接得完的、用詞正式', async ({ page }) => {
  await page.goto(`/year/${Y}/`);
  // 巡演表格: 每一場一列, 有日期 / 地區 / 場館
  await expect(page.locator('.yr-table tbody tr')).toHaveCount(stops);
  await expect(page.locator('.yr-table')).toContainText('Zepp Fukuoka');
  // 音樂祭: 官方新聞裡今年的每一場都要在
  const news = json('live/data/nishina_news_classified.json');
  const items = Array.isArray(news) ? news : (news.items ?? news.news);
  const want = items.filter((n: any) => String(n.date).startsWith(Y) && n.live_type === 'APPEARANCE').length;
  await expect(page.locator('.yr-dated li')).toHaveCount(want);
  // 完整 Live: 跟 /live/full/ 的數字一樣
  await page.goto('/live/full/');
  const full = parseInt((await page.locator('.sh-facts, .sh-hero').first().innerText()).match(/(\d+)\s*首可以完整聽完/)![1], 10);
  await page.goto(`/year/${Y}/`);
  await expect(page.locator('.yr-card', { hasText: '完整 Live' }).locator('.yr-n')).toContainText(String(full));
  // 用詞: 不再出現口語說法
  for (const w of ['每一支我都看過', '最拚', '老朋友', '巡演常駐曲', '翻好', '去聽']) await expect(page.locator('main')).not.toContainText(w);
});

test('年度回顧 2026: にしな 那段是瀑布流 — 卡片一樣寬、不重疊、依內容高度排', async ({ page }) => {
  await page.goto(`/year/${Y}/`);
  const grid = page.locator('[data-masonry]');
  await expect(grid).toHaveAttribute('data-masonry-on', '1');
  const boxes = await grid.locator(':scope > .yr-card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  expect(new Set(boxes.map((b) => Math.round(b.width))).size).toBe(1);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const overlap = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    expect(overlap, `卡片 ${i} 跟 ${j} 重疊`).toBe(false);
  }
});
