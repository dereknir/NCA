import { test, expect } from '@playwright/test';

// 靜態 7 頁的頁首在 HTML 裡是空的, 整條靠 site-shell.js 抓到 /site-index.json 之後補。
// 以前抓不到 (失敗 / 500 / 卡住) 就沒站名沒選單, 只能按瀏覽器的上一頁。
// 站名現在在左上的角落 (房間, SiteCorners.astro), 建置的時候就寫進這幾頁的 HTML, 不等資料。
const PAGES = ['/gacha/', '/kwic/', '/lyric-universe/', '/star-map/', '/live/footprint/', '/live/timeline/', '/live/concerts/'];
const MODES = {
  失敗: (route: any) => route.abort(),
  '500': (route: any) => route.fulfill({ status: 500, body: 'x' }),
  卡住: () => {},   // 不回
} as const;

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
});

for (const path of PAGES) {
  for (const [mode, handler] of Object.entries(MODES)) {
    test(`${path} 選單資料${mode}: 角落還有站名, 點得到, 回得了首頁`, async ({ page }) => {
      let asked = 0;
      await page.route('**/site-index.json', (route) => { asked++; return handler(route); });
      await page.goto(path);
      const hd = page.locator('header[data-sh-header]');
      const logo = page.locator('.sh-corner-home');
      await expect(logo).toBeVisible();
      await expect.poll(() => asked).toBeGreaterThan(0);
      await expect(logo).toHaveText("西窗");
      await expect(hd.locator('.sh-logo')).toHaveCount(0);     // 同一個站名不放兩次
      await expect(logo).toHaveAttribute('href', '/');
      await expect(hd.locator('.sh-burger')).toHaveCount(0);   // 沒資料就沒有選單, 不放一顆按不出東西的
      const box = (await logo.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(24);
      expect((await hd.boundingBox())!.height).toBe(56);   // 跟補齊之後一樣高, 不會跳
      await logo.click();
      await page.waitForURL((u) => u.pathname === '/');
    });
  }

  test(`${path} 選單資料正常: 頁首照舊是完整的一條`, async ({ page, isMobile }) => {
    await page.goto(path);
    const hd = page.locator('header[data-sh-header]');
    const burger = hd.locator('.sh-burger');
    await expect(burger).toHaveCount(1);
    await expect(hd.locator('.sh-wrap')).toHaveCount(1);
    await expect(page.locator('.sh-corner-home')).toBeVisible();
    await expect(page.getByRole('link', { name: '西窗' })).toHaveCount(1);   // 站名只有角落那一個
    await expect(hd.locator('.sh-dock')).toHaveCount(1);
    await expect(hd.locator('.sh-prog')).toHaveCount(1);
    expect(await hd.locator('.sh-nav .sh-grp').count()).toBeGreaterThan(0);
    expect(await hd.locator('.sh-nav .sh-menu a').count()).toBeGreaterThan(5);
    expect((await hd.boundingBox())!.height).toBe(56);
    await expect(burger).toBeHidden();   // 有 JS 的時候手機沒有頁首那一排, 右上角就是宇宙
    if (!isMobile) {
      const group = hd.locator('.sh-grp > button').first();
      await group.focus();   // 頁首平常收著, 鍵盤走到就出來
      await expect(hd.locator('.sh-wrap')).toHaveCSS('opacity', '1');
      await group.press('Enter');
      await expect(group).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#universe')).toHaveClass(/\bon\b/);
    }
  });
}

test('靜態頁選單資料很慢 (9.5 秒才回): 晚到照樣補齊 — 頁首完整、東西都只有一份; 地面不等它', async ({ page, isMobile }) => {
  await page.clock.install();
  let asked = 0, release = () => {};
  await page.route('**/site-index.json', (route) => { asked++; release = () => route.continue(); });
  await page.goto('/gacha/');
  const hd = page.locator('header[data-sh-header]');
  const hero = page.locator('[data-sh-hero]');
  await expect.poll(() => asked).toBe(1);
  await page.clock.runFor(8500);
  await expect(hero).toHaveAttribute('data-drawn', '1');   // 星空先畫了
  await expect(page.locator('.gd-hull')).toBeVisible();    // 地面和船在 HTML 裡
  await expect(hd.locator('.sh-burger')).toHaveCount(0);
  await page.clock.runFor(1000);
  release();
  const burger = hd.locator('.sh-burger');
  await expect(burger).toHaveCount(1);
  await expect(hero.locator('.sh-orb')).toHaveCount(0);    // 站在星球上的頁不再畫一顆行星
  await expect(hero.locator('.sh-hero-bg canvas')).toHaveCount(1);   // 星空沒有重畫一份
  await expect(page.locator('.sh-cli')).toHaveCount(1);
  await expect(page.locator('.sh-help')).toHaveCount(1);
  expect(asked).toBe(1);
  if (!isMobile) {   // 只綁一次: 按一下只切一次
    const group = hd.locator('.sh-grp > button').first();
    await group.press('Enter');
    await expect(group).toHaveAttribute('aria-expanded', 'true');
    await group.press('Enter');
    await expect(group).toHaveAttribute('aria-expanded', 'false');
  }
});

test('靜態頁: 鍵盤停在站名上, 資料到了補上頁首, 焦點還在站名', async ({ page }) => {
  let release = () => {};
  await page.route('**/site-index.json', (route) => { release = () => route.continue(); });
  await page.goto('/gacha/');
  const hd = page.locator('header[data-sh-header]');
  const home = page.locator('.sh-corner-home');
  await home.focus();
  await expect(home).toBeFocused();
  release();
  await expect(hd.locator('.sh-burger')).toHaveCount(1);
  await expect(home).toBeFocused();
});
