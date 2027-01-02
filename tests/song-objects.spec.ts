import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 歌曲頁最後那排小物: 抽到的是彩色、點了直接打開那一件; 沒抽到的只有剪影, 名字不能寫在那一排裡 (讀螢幕會念到)
const KEY = 'nishina-gacha-objects', SONG = 'nishina-heavy-smoke';
const all = (JSON.parse(readFileSync('public/gacha/objects.json', 'utf-8')).objects as { id: string; song: string; name: string }[]);
const mine = all.filter(o => o.song === SONG), got = mine[1];

test('歌曲頁最後: 抽到的看得到、點了打開那一件, 沒抽到的只有剪影', async ({ page }) => {
  await page.addInitScript(([k, id]) => localStorage.setItem(k, JSON.stringify({ v: 1, own: { [id]: 1 }, coins: 0, stock: 3, day: '2027-01-02' })), [KEY, got.id]);
  const asked: string[] = [];
  page.on('request', r => { if (r.url().includes('/gacha/')) asked.push(r.url()); });
  await page.goto(`/translations/${SONG}/`);
  const row = page.locator('[data-so]'), cells = row.locator('[data-id]');
  await expect(row.locator('.own')).toHaveCount(1);
  expect(asked, '捲到附近才載圖和名字').toEqual([]);
  await row.scrollIntoViewIfNeeded();
  await expect(cells).toHaveCount(mine.length);
  await expect(row.getByRole('link')).toHaveCount(2);      // 去扭蛋、抽到的那一件
  await expect(row.getByRole('link', { name: got.name })).toBeVisible();
  const html = await row.evaluate(el => el.outerHTML);
  for (const o of mine) if (o !== got) expect(html, `沒抽到的「${o.name}」寫在那一排裡`).not.toContain(o.name);
  for (const [i, o] of mine.entries()) await expect(cells.nth(i).locator('img')).toHaveCSS('filter', o === got ? 'none' : 'brightness(0)');
  const tops = await cells.evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size, '只有一排').toBe(1);
  await row.getByRole('link', { name: got.name }).click();
  await expect(page.locator('#itemDlg')).toBeVisible();
  await expect(page.locator('#itemInfo')).toContainText(got.name);
});

test('扭蛋: 網址指到還沒抽到的小物, 不會打開', async ({ page }) => {
  await page.goto(`/gacha/#${got.id}`);
  await expect(page.locator('#xferOpen')).toBeEnabled();
  await expect(page.locator('#itemDlg')).toBeHidden();
  await expect(page).toHaveURL(/\/gacha\/$/);
});

test('沒有小物的歌不放這一排, 最多的那首在最窄的手機也是一排', async ({ page }) => {
  const count = new Map<string, number>();
  for (const o of all) count.set(o.song, (count.get(o.song) ?? 0) + 1);
  const [most] = [...count].sort((a, b) => b[1] - a[1])[0];
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/translations/${most}/`);
  const fit = await page.locator('[data-so]').evaluate(el => {
    const cells = [...el.querySelectorAll('[data-id]')].map(e => e.getBoundingClientRect()), box = el.getBoundingClientRect();
    return { rows: new Set(cells.map(r => Math.round(r.top))).size, inside: cells.every(r => r.right <= box.right), min: Math.min(...cells.map(r => r.width)) };
  });
  expect(fit.rows).toBe(1);
  expect(fit.inside).toBe(true);
  expect(fit.min).toBeGreaterThanOrEqual(24);
  await page.goto('/translations/nishina-intro/');
  await expect(page.locator('[data-so]')).toHaveCount(0);
});
