import { test, expect } from '@playwright/test';

// 靜態 7 頁的頁首在 HTML 裡是空的, 整條靠 site-shell.js 抓到 /site-index.json 之後補。
// 以前抓不到 (失敗 / 500 / 卡住) 就沒站名沒選單, 只能按瀏覽器的上一頁。
// 現在先放站名 (回首頁), 資料到了再換成完整的。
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
    test(`${path} 選單資料${mode}: 頁首還有站名, 點得到, 回得了首頁`, async ({ page }) => {
      let asked = 0;
      await page.route('**/site-index.json', (route) => { asked++; return handler(route); });
      await page.goto(path);
      const hd = page.locator('header[data-sh-header]');
      const logo = hd.locator('a.sh-logo');
      await expect(logo).toBeVisible();
      await expect.poll(() => asked).toBeGreaterThan(0);
      await expect(logo).toHaveText("Derek's Site");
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
    await expect(hd.locator('a.sh-logo')).toHaveCount(1);   // 先放的那個被換掉, 不會變兩個
    await expect(hd.locator('a.sh-logo')).toHaveAttribute('href', '/');
    await expect(hd.locator('.sh-dock')).toHaveCount(1);
    await expect(hd.locator('.sh-prog')).toHaveCount(1);
    expect(await hd.locator('.sh-nav .sh-grp').count()).toBeGreaterThan(0);
    expect(await hd.locator('.sh-nav .sh-menu a').count()).toBeGreaterThan(5);
    expect((await hd.boundingBox())!.height).toBe(56);
    if (isMobile) {
      await burger.click();
      await expect(burger).toHaveAttribute('aria-expanded', 'true');
      await expect(hd.locator('.sh-nav')).toHaveClass(/open/);
    }
  });
}

test('靜態頁選單資料很慢 (9.5 秒才回): 晚到照樣補齊 — 頁首完整、行星畫上、東西都只有一份', async ({ page, isMobile }) => {
  await page.clock.install();
  let asked = 0, release = () => {};
  await page.route('**/site-index.json', (route) => { asked++; release = () => route.continue(); });
  await page.goto('/gacha/');
  const hd = page.locator('header[data-sh-header]');
  const hero = page.locator('[data-sh-hero]');
  await expect.poll(() => asked).toBe(1);
  await page.clock.runFor(8500);
  await expect(hero).toHaveAttribute('data-drawn', '1');   // 星空先畫了
  await expect(hero.locator('.sh-orb')).toHaveCount(0);    // 行星的配色在資料裡, 還沒有
  await expect(hd.locator('.sh-burger')).toHaveCount(0);
  await page.clock.runFor(1000);
  release();
  const burger = hd.locator('.sh-burger');
  await expect(burger).toHaveCount(1);
  await expect(hd.locator('a.sh-logo')).toHaveCount(1);
  await expect(hero.locator('.sh-orb')).toHaveCount(1);
  await expect(hero.locator('.sh-hero-bg canvas')).toHaveCount(1);   // 星空沒有重畫一份
  await expect(page.locator('.sh-cli')).toHaveCount(1);
  await expect(page.locator('.sh-help')).toHaveCount(1);
  expect(asked).toBe(1);
  if (isMobile) {   // 只綁一次: 按一下只切一次
    await burger.click();
    await expect(burger).toHaveAttribute('aria-expanded', 'true');
    await burger.click();
    await expect(burger).toHaveAttribute('aria-expanded', 'false');
  }
});

test('靜態頁: 鍵盤停在先放的站名上, 資料到了換成完整頁首, 焦點還在站名', async ({ page }) => {
  let release = () => {};
  await page.route('**/site-index.json', (route) => { release = () => route.continue(); });
  await page.goto('/gacha/');
  const hd = page.locator('header[data-sh-header]');
  await hd.locator('a.sh-logo').focus();
  await expect(hd.locator('a.sh-logo')).toBeFocused();
  release();
  await expect(hd.locator('.sh-burger')).toHaveCount(1);
  await expect(hd.locator('a.sh-logo')).toBeFocused();
});
