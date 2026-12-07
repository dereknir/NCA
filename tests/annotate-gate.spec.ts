import { test, expect } from '@playwright/test';

// /annotate/ 是內部工具: 沒存過 token 的訪客只看得到門, 工具本身藏起來;
// 貼了有效的 token 才進得去, 無效的 token 擋下來並說明; 存過 token 的瀏覽器直接進去。
const BASELINE = { sha: 'abc', content: Buffer.from('{}').toString('base64') };

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.fulfill({ status: 204, body: '' }));
});

test('沒有 token: 只看到門, 標注工具藏起來', async ({ page }) => {
  await page.goto('/annotate/');
  await expect(page.locator('#gate')).toBeVisible();
  await expect(page.locator('#gate')).toContainText('內部');
  for (const sel of ['header', 'main', '#queuePanel']) {
    if (await page.locator(sel).count()) await expect(page.locator(sel).first()).toBeHidden();
  }
});

test('貼了無效的 token: 擋下來、說明原因、token 不留著', async ({ page }) => {
  await page.route('https://api.github.com/**', (r) => r.fulfill({ status: 401, body: '{"message":"Bad credentials"}' }));
  await page.goto('/annotate/');
  await page.fill('#gateToken', 'wrong');
  await page.click('#gateForm button[type=submit]');
  await expect(page.locator('#gateErr')).toBeVisible();
  await expect(page.locator('#gate')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('nishina-annotator-gh-token'))).toBeNull();
});

test('貼了有效的 token: 門打開, 下次直接進去', async ({ page }) => {
  await page.route('https://api.github.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(BASELINE) }));
  await page.goto('/annotate/');
  await page.fill('#gateToken', 'good-token');
  await page.click('#gateForm button[type=submit]');
  await expect(page.locator('#gate')).toBeHidden();
  await expect(page.locator('main').first()).toBeVisible();
  await page.reload();
  await expect(page.locator('#gate')).toBeHidden();
  await expect(page.locator('main').first()).toBeVisible();
});
