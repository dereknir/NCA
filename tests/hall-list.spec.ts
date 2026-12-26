import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { hallRows } from '../src/lib/liveHall';
import { isMoved } from './moved';

// 完整 Live 和留席的清單頁。歌會一首一首湊齊、換邊, 所以數字都跟 hallRows() 當場算的比, 不寫死
const hall = hallRows();

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort('blockedbyclient'));
});

test.describe('湊齊的歌: 留席的舊網址', () => {
  test('每一首都轉到完整 Live, 還在留席的不轉', () => {
    for (const r of hall.full) {
      const file = `dist/live/partial/${r.song.id}/index.html`;
      expect(isMoved(file), r.song.id).toBe(true);
      expect(readFileSync(file, 'utf-8'), r.song.id).toContain(`content="0;url=${r.href}"`);
    }
    for (const r of hall.partial.filter(r => r.playable)) expect(isMoved(`dist${r.href}index.html`), r.song.id).toBe(false);
  });

  test('網址後面的參數一起帶過去, 上一頁回到原本那一頁', async ({ page }) => {
    const r = hall.full[0];
    await page.goto('/translations/');
    await page.evaluate(to => { location.href = to; }, `/live/partial/${r.song.id}/?embed=1#L3`);
    await page.waitForURL(`**${r.href}?embed=1#L3`);
    await page.goBack();
    await expect(page).toHaveURL(/\/translations\/$/);
  });

  test('沒有 JavaScript 也轉得過去', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL }), page = await ctx.newPage(), r = hall.full[0];
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, x => x.abort('blockedbyclient'));
    await page.goto(`/live/partial/${r.song.id}/`);
    await page.waitForURL(`**${r.href}`);
    await ctx.close();
  });
});
