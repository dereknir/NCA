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

test('年度回顧 2026: 分享圖卡上印的數字跟頁面一樣', async ({ page }) => {
  const card = json('scripts/og-assets/year-numbers.json')[Y];   // 畫圖的時候印上去的數字
  await page.goto(`/year/${Y}/`);
  const n = async (k: string) => (await page.locator('.yr-card', { has: page.locator('.yr-k', { hasText: k }) }).locator('.yr-n').allTextContents())
    .map((s) => parseInt(s.replace(/,/g, ''), 10));
  const songs = new Set(json('src/data/setlists.json').tours.filter((t: any) => t.tracks.length > 0 && t.date.startsWith(Y))
    .flatMap((t: any) => t.tracks.map((tr: any) => tr.matched_song_id ?? `title:${tr.title}`))).size;
  const shown = { stops: (await n('巡演'))[0], fests: (await n('音樂祭'))[0], songs, translated: (await n('翻譯完成'))[0] };
  expect(card, `圖卡過期了, 重畫: node scripts/og-pages.mjs year-${Y}`).toEqual(shown);
});

test('年度回顧 2026: 巡演逐場列出、音樂祭不漏、完整 Live 只算接得完的、用詞正式', async ({ page }) => {
  await page.goto(`/year/${Y}/`);
  // 巡演表格: 每一場一列, 有日期 / 地區 / 場館
  await expect(page.locator('.yr-table tbody tr')).toHaveCount(stops);
  await expect(page.locator('.yr-table')).toContainText('Zepp Fukuoka');
  // 音樂祭: 官方新聞裡今年舉辦的每一場都要在。看活動日期 (標題結尾的 2026.12.19), 不是公告日期:
  // 年底公告的隔年場次 (例如 12 月公告的 2027.2.20) 不算今年的; 標題沒寫年份的才退回公告日期
  const news = json('live/data/nishina_news_classified.json');
  const items = Array.isArray(news) ? news : (news.items ?? news.news);
  const eventYear = (n: any) => String(n.title).match(/\d{4}(?=\.\d{1,2}\.\d{1,2})/g)?.pop() ?? String(n.date).slice(0, 4);
  const want = items.filter((n: any) => n.live_type === 'APPEARANCE' && eventYear(n) === Y).length;
  await expect(page.locator('.yr-dated li')).toHaveCount(want);
  // 完整 Live: 跟 /live/full/ 的數字一樣
  await page.goto('/live/full/');
  const full = parseInt((await page.locator('.sh-facts, .sh-hero').first().innerText()).match(/(\d+)\s*首可以完整聽完/)![1], 10);
  await page.goto(`/year/${Y}/`);
  await expect(page.locator('.yr-card', { hasText: '完整 Live' }).locator('.yr-n')).toContainText(String(full));
  // 用詞: 不再出現口語說法
  // 花絮那句: 巡演名稱跟支數都從資料來
  const byTour = json('src/data/shorts_tours.json').by_tour;
  const recap = json('src/data/setlists.json').tours.filter((t: any) => t.date.startsWith(Y) && byTour[t.title]?.length);
  for (const t of recap) await expect(page.locator('.yr-card', { hasText: '已審核 shorts' })).toContainText(`${t.title} 巡演花絮 ${byTour[t.title].length} 支`);
  for (const w of ['每一支我都看過', '最拚', '老朋友', '巡演常駐曲', '翻好', '去聽', '現場片段']) await expect(page.locator('main')).not.toContainText(w);
});

const cards = (page: import('@playwright/test').Page) =>
  page.locator('[data-masonry] > .yr-card').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));

test('年度回顧 2026: 窄螢幕是瀑布流 — 卡片一樣寬、不重疊, 曲目全部列出', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '桌機是等高排法');
  await page.goto(`/year/${Y}/`);
  await expect(page.locator('[data-masonry]')).toHaveAttribute('data-masonry-on', '');
  const boxes = await cards(page);
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  expect(new Set(boxes.map((b) => Math.round(b.width))).size).toBe(1);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const overlap = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    expect(overlap, `卡片 ${i} 跟 ${j} 重疊`).toBe(false);
  }
  const list = page.locator('.yr-setlist');
  expect(await list.evaluate((l) => l.scrollHeight <= l.clientHeight + 1)).toBe(true);
  await expect(list).not.toHaveAttribute('tabindex', '0');
});

test('年度回顧 2026: 三欄並排時三張等高, 曲目在卡片裡捲動, 捲到底淡出消失', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', '手機一欄直排, 不捲');
  await page.goto(`/year/${Y}/`);
  const list = page.locator('.yr-setlist');
  await expect(list).toHaveAttribute('tabindex', '0');
  const boxes = await cards(page);
  expect(boxes.length).toBe(3);
  expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBe(1);           // 同一列
  expect(Math.max(...boxes.map((b) => b.height)) - Math.min(...boxes.map((b) => b.height))).toBeLessThan(2);
  expect(await list.evaluate((l) => l.scrollHeight > l.clientHeight + 1)).toBe(true);
  await expect(list).not.toHaveClass(/at-end/);
  // 每一首都在 DOM 裡, 捲到底看得到最後一首
  await list.evaluate((l) => { l.scrollTop = l.scrollHeight; });
  await expect(list).toHaveClass(/at-end/);
  const seen = await list.evaluate((l) => {
    const a = l.getBoundingClientRect(), b = l.lastElementChild!.getBoundingClientRect();
    return b.top >= a.top - 1 && b.bottom <= a.bottom + 1;
  });
  expect(seen).toBe(true);
});
