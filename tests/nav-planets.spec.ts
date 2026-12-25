import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 選單右邊是每一頁的小行星, 不寫行星名稱。有 Astro 版型的頁在建站時就畫好, 靜態頁由 site-shell.js 從 /site-index.json 補, 兩邊要一樣。
const nav = JSON.parse(readFileSync(new URL('../src/data/site-nav.json', import.meta.url), 'utf8'));
const items = nav.groups.flatMap((g: any) => g.items);
const names = Object.values(nav.planets).map((p: any) => p.ja).filter((n) => n !== '月');   // 「月」會出現在一般的字裡

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
});

test('選單每一項都有小行星, 沒有行星名稱; 兩種頁首畫的一樣', async ({ page }) => {
  const seen: string[][] = [];
  for (const path of ['/live/full/', '/gacha/']) {
    await page.goto(path);
    const links = page.locator('.sh-nav .sh-menu a[href]');
    await expect(links).toHaveCount(items.length);
    const got = await links.evaluateAll((as) => as.map((a) => ({
      text: a.textContent ?? '', svg: a.querySelector('svg.sh-pl[aria-hidden="true"]')?.innerHTML.replace(/><\/path>/g, '/>') ?? '' })));
    for (const g of got) {
      expect(g.svg.length, `${path} ${g.text} 有小行星`).toBeGreaterThan(200);
      for (const n of names) expect(g.text, path).not.toContain(n);
    }
    seen.push(got.map((g) => g.svg));
  }
  expect(seen[1]).toEqual(seen[0]);
  expect(new Set(seen[0]).size, '每一頁的行星都不一樣').toBe(items.length);
});
