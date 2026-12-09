import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

// 歌曲標籤頁: 總覽分三組、18 個主題各有一頁、歌曲頁的 # 主題連得過去。
// 外站一律擋掉 (跟 smoke.spec.ts 一樣, 不吃網路)。

const taxonomy = JSON.parse(readFileSync('src/data/song_tags.json', 'utf-8')) as {
  themes: { name: string; slug: string }[];
  genres: { name: string; slug: string }[];
};

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.fulfill({ status: 204, body: '' }));
});

test('標籤總覽: 主題 / 曲風 / 合作與出處三段', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const res = await page.goto('/translations/tags/');
  expect(res?.status()).toBe(200);
  await expect(page.locator('h1').first()).toBeVisible();
  for (const h of ['主題', '曲風', '合作與出處']) {
    await expect(page.getByRole('heading', { level: 2, name: h, exact: true })).toBeVisible();
  }
  // 18 個主題, 每個都至少 2 首
  const cards = page.locator('.tg-theme');
  await expect(cards).toHaveCount(taxonomy.themes.length);
  for (const n of await cards.locator('.n').allTextContents()) {
    expect(parseInt(n, 10)).toBeGreaterThanOrEqual(2);
  }
  await expect(page.locator('.tg-chip')).toHaveCount(taxonomy.genres.length);
  await expect(page.locator('.tg-credits dt', { hasText: 'feat' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('每個主題頁都有歌, 點進去是那首歌', async ({ page }) => {
  for (const t of taxonomy.themes) {
    const res = await page.goto(`/translations/tags/${t.slug}/`);
    expect(res?.status(), t.slug).toBe(200);
    await expect(page.locator('h1').first()).toContainText(t.name);
    expect(await page.locator('[data-tag-songs] a').count(), t.slug).toBeGreaterThanOrEqual(2);
  }
  await page.goto('/translations/tags/night/');
  const first = page.locator('[data-tag-songs] a').first();
  const href = await first.getAttribute('href');
  await first.click();
  await expect(page).toHaveURL(new RegExp(`${href}/?$`));
});

test('歌曲頁: 主題標籤連到主題頁, 舊的零散標籤不見了', async ({ page }) => {
  await page.goto('/translations/nishina-darling/');
  const facts = page.locator('.sh-facts');
  await expect(facts.locator('a[href="/translations/tags/dark/"]')).toContainText('黑暗美學');
  await expect(facts.locator('a[href="/translations/tags/farewell/"]')).toContainText('分手・告別');
  await expect(facts).not.toContainText('同居分手');
  await facts.locator('a[href="/translations/tags/dark/"]').click();
  await expect(page).toHaveURL(/\/translations\/tags\/dark\/$/);
  await expect(page.locator('[data-tag-songs] a[href="/translations/nishina-darling"]')).toBeVisible();
});

test('合作與出處分三小組; J-POP 補齊; 主題曲與團名正確', async ({ page }) => {
  await page.goto('/translations/tags/');
  for (const h of ['合作對象', '出處作品', '形式']) await expect(page.locator('.tg-sub', { hasText: h })).toBeVisible();
  const row = (name: string) => page.locator('.tg-credits > div', { has: page.locator('dt', { hasText: name }) });
  await expect(row('電影主題曲')).toContainText('クローバー');
  await expect(row('動畫主題曲')).not.toContainText('クローバー');
  await expect(row('いきものがかり')).toContainText('うるわしきひと');
  await expect(row('川谷絵音')).toContainText('夜凪');
  // 支數照翻譯檔實際的標籤算, 新歌加進來不用改這裡
  const dir = 'src/content/translations';
  const jpop = readdirSync(dir).filter((f) => f.endsWith('.md'))
    .filter((f) => /^tags:.*"J-POP"/m.test(readFileSync(`${dir}/${f}`, 'utf-8'))).length;
  expect(jpop).toBeGreaterThan(40);
  await expect(page.locator('.tg-chip', { hasText: 'J-POP' }).locator('small')).toHaveText(String(jpop));
});

test('主題頁: 沒有其他主題的客演歌寫合作對象, 不寫「feat.」專輯名', async ({ page }) => {
  await page.goto('/translations/tags/night/');
  const eden = page.locator('a, li, div', { hasText: 'EDEN' }).locator('.c-a').first();
  await expect(eden).toHaveText('feat. GeG・唾奇');
});
