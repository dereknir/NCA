import { test, expect } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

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
  // 音樂祭: 官方新聞裡今年舉辦的每一場都要在。看活動日期 (標題結尾的 2026.12.19), 不是公告日期:
  // 年底公告的隔年場次 (例如 12 月公告的 2027.2.20) 不算今年的; 標題沒寫年份的才退回公告日期
  const news = json('live/data/nishina_news_classified.json');
  const items = Array.isArray(news) ? news : (news.items ?? news.news);
  const eventYear = (n: any) => String(n.title).match(/\d{4}(?=\.\d{1,2}\.\d{1,2})/g)?.pop() ?? String(n.date).slice(0, 4);
  const want = items.filter((n: any) => n.live_type === 'APPEARANCE' && eventYear(n) === Y).length;
  await expect(page.locator('.yr-dated li')).toHaveCount(want);
  // 完整 Live: 跟 /live/full/ 的數字一樣
  await page.goto('/live/full/');
  const full = parseInt(await page.locator('.hl-tabs a[aria-current] small').innerText(), 10);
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

test('年度回顧: 回年表的按鈕跟數字同一行, 按鈕在左邊 (再疊一行會壓到地面)', async ({ page }) => {
  await page.goto(`/year/${Y}/`);
  for (const [width, height] of [[1440, 900], [844, 390], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    const [btn, facts] = await page.evaluate(() => ['.sh-btn', '.sh-facts'].map((s) => document.querySelector(`.sh-hero ${s}`)!.getBoundingClientRect().toJSON()));
    expect(Math.abs(btn.top + btn.bottom - facts.top - facts.bottom) / 2, `${width}×${height}`).toBeLessThan(2);
    expect(btn.right, `${width}×${height}`).toBeLessThanOrEqual(facts.left + 1);
  }
});

// 年度回顧的入口在年表: 做好那一頁的年份才有 (live/inject.py 照 src/pages/year/ 收), 過了年也還在自己那一年
for (const day of ['2026-12-31', '2027-01-01', '2028-03-01']) test(`年表: 有年度回顧的那一年, 標題下面有一張卡片 (${day})`, async ({ page }) => {
  const years = readdirSync('src/pages/year').flatMap((f) => /^(\d{4})\.astro$/.exec(f)?.[1] ?? []);
  // 那一年去過的一場: 找得到它、只看參戰的時候那一年都還在, 卡片要自己收起來
  const been = json('live/data/nishina_live_events.json').appearance.find((a: any) => a.event_date?.startsWith(Y));
  await page.addInitScript((url) => localStorage.setItem('nishina-visited', JSON.stringify({ [url]: 1 })), been.news_url);
  await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
  await page.goto('/live/timeline/');
  const cards = page.locator('#tl .rv');
  await expect(cards).toHaveText(years.toSorted().reverse().map((y) => new RegExp(`^${y} 年度回顧`)));
  for (const y of years) await expect(page.locator(`#y${y} + .rv + .tl`), y).toHaveAttribute('data-y', y);
  // 在找東西、只看參戰過的場次的時候不放, 清掉又回來
  await page.locator('#q').fill(been.name);
  await expect(cards).toHaveCount(0);
  await expect(page.locator(`#y${Y}`)).toBeVisible();
  await page.locator('#clr').click();
  await expect(cards).toHaveCount(years.length);
  await page.locator('.chip.mine').click();
  await expect(cards).toHaveCount(0);
  await expect(page.locator(`#y${Y}`)).toBeVisible();
  await page.locator('.chip.mine').click();
  await cards.last().click();
  await expect(page).toHaveURL(new RegExp(`/year/${years.toSorted()[0]}/$`));
  // 那一頁的路徑寫著年表; 標題下面有一顆按鈕點得回去
  await expect(page.locator('.sh-hero a.sh-seg').last()).toHaveAttribute('href', '/live/timeline/');
  await page.locator('.sh-hero a.sh-btn[href="/live/timeline/"]').click();
  await expect(page).toHaveURL(/\/live\/timeline\/$/);
});
