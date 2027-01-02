import { test, expect } from '@playwright/test';

// 標題區的指令列和左下角的指令列是同一個使用者 (guest@nishina), 不放我的名字; 署名在頁尾。
// 一般頁面的寫在 PageHero.astro, 靜態頁各自寫在自己的 HTML (範本)
const PAGES = ['/about/', '/translations/', '/translations/nishina-1999/', '/live/full/', '/live/partial/', '/year/2026/',
  '/gacha/', '/kwic/', '/star-map/', '/lyric-universe/', '/live/timeline/', '/live/footprint/', '/live/concerts/'];

test('每一頁標題區的指令列都是 guest@nishina', async ({ request }, info) => {
  test.skip(info.project.name !== 'desktop', '只看 HTML, 跑一次就好');
  for (const path of PAGES) {
    const res = await request.get(path), html = await res.text();
    expect(res.status(), path).toBe(200);
    const users = [...html.matchAll(/<div class="sh-prompt"[^>]*><span class="u"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(users.length, path).toBeGreaterThan(0);
    expect([...new Set(users)], path).toEqual(['guest@nishina']);
  }
});

test('指令列空的時候按 Enter 等於 /help: 列出所有指令', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有 / 鍵');
  await page.goto('/about/');
  await expect(page.locator('.sh-cli-pill')).toBeVisible();
  await page.keyboard.press('/');
  await expect(page.locator('.sh-cli.open input')).toBeFocused();
  await expect(page.locator('#sh-cli-out a')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('#sh-cli-out a', { hasText: '/help' })).toBeVisible();
  expect(await page.locator('#sh-cli-out a').count()).toBeGreaterThan(15);
  await expect(page).toHaveURL(/\/about\/$/);
});

test('按住 Enter 打開指令列: 停在清單, 不會接著選到第一項', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有實體鍵盤');
  await page.goto('/about/');
  await page.locator('.sh-cli-pill').focus();
  for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');   // 沒放開就再按 = 鍵盤自動重複
  await page.keyboard.up('Enter');
  await expect(page.locator('.sh-cli.open input')).toBeFocused();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/about\/$/);
});

test('點房間的電腦: 所有指令直接列出來, 接著打字就是搜歌名', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('rm-intro', '1'));   // 直接站在房間裡 (不從窗外進去)
  await page.goto('/');
  await expect(page.locator('.sh-cli')).toBeAttached();   // 選單資料到了才有指令列
  await page.locator('.rm-hs[data-k="crt"]').click();
  const input = page.locator('.sh-cli.open input'), rows = page.locator('#sh-cli-out a');
  await expect(input).toBeFocused();
  await expect(rows.filter({ hasText: '/help' })).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(15);
  await page.keyboard.type('わをん');
  await expect(rows.first()).toHaveAttribute('href', '/translations/nishina-wawon');
});
