import { test, expect, type Page } from '@playwright/test';

// 單字卡 (/extras/flashcards/): 歌詞頁入口、翻面、分類、進度存在這台裝置、拖曳甩出去
const SONG = 'nishina-wawon';
const PAGE = `/extras/flashcards/?song=${SONG}`;

async function stubExternal(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    const type = route.request().resourceType();
    if (type === 'image' || type === 'font') return route.fulfill({ status: 404, body: '' });
    if (type === 'stylesheet') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (type === 'script') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
}

test.beforeEach(async ({ page }) => { await stubExternal(page); });

const statText = (page: Page) => page.locator('#fc-stat').textContent();

test('歌詞頁的「單字卡」按鈕帶到那首歌的牌', async ({ page }) => {
  await page.goto(`/translations/${SONG}/`);
  const btn = page.getByRole('link', { name: '✦ 單字卡' });
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(page).toHaveURL(new RegExp(`/extras/flashcards/\\?song=${SONG}`));
  await expect(page.locator('#fc-song')).toHaveValue(SONG);
});

test('點卡片翻面: 背面有讀音、這首歌的那一句 (標出詞)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(PAGE);
  const card = page.locator('#fc-card');
  await expect(card.locator('.fc-front')).toBeVisible();
  const word = (await card.locator('.fc-front').textContent())!.trim();
  expect(word.length).toBeGreaterThan(0);
  await card.click();
  await expect(card.locator('.fc-back')).toBeVisible();
  await expect(card.locator('.fc-back .fc-line mark')).toHaveCount(1);
  await expect(card.locator('.fc-back .fc-h')).toHaveText(word);
  await card.click();
  await expect(card.locator('.fc-front')).toBeVisible();
  expect(errors).toEqual([]);
});

test('鍵盤 → 記得、← 再看; 重新整理後進度還在', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });   // 不等動畫
  await page.goto(PAGE);
  const front = page.locator('#fc-card .fc-front');
  const first = await front.textContent();
  await expect(page.locator('#fc-stat')).toContainText('記得 0 /');

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#fc-stat')).toContainText('記得 1 /');
  await expect(front).not.toHaveText(first!);

  const second = await front.textContent();
  await page.keyboard.press('ArrowLeft');                  // 再看: 不算記得, 換下一張
  await expect(page.locator('#fc-stat')).toContainText('記得 1 /');
  await expect(front).not.toHaveText(second!);

  await page.reload();
  await expect(page.locator('#fc-stat')).toContainText('記得 1 /');
  await expect(front).not.toHaveText(first!);              // 記得的那張不會再出來當第一張
});

test('拖著甩右 = 記得; 拖一點點放手會滑回中間', async ({ page }) => {
  await page.goto(PAGE);
  const card = page.locator('#fc-card');
  await expect(card.locator('.fc-front')).toBeVisible();
  const b = (await card.boundingBox())!;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;

  // 慢慢拖 20px 放手: 不分類, 卡片回到原位
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(cx + i * 5, cy);
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect.poll(() => card.evaluate(el => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  await expect(page.locator('#fc-stat')).toContainText('記得 0 /');
  await expect(card.locator('.fc-back')).toBeHidden();     // 拖完放手不算點一下, 不翻面

  // 快速甩右
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(cx + i * 25, cy);
  await page.mouse.up();
  await expect(page.locator('#fc-stat')).toContainText('記得 1 /', { timeout: 3000 });
});

test('換歌: 下拉選單換一副牌', async ({ page }) => {
  await page.goto(PAGE);
  const sel = page.locator('#fc-song');
  const other = await sel.locator('option').evaluateAll((os, cur) => os.map(o => (o as HTMLOptionElement).value).find(v => v !== cur), SONG);
  expect(other).toBeTruthy();
  const before = await statText(page);
  await sel.selectOption(other!);
  await expect(page.locator('#fc-stat')).not.toHaveText(before!);
  await expect(sel).toHaveValue(other!);
});
