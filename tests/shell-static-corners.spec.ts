import { test, expect } from '@playwright/test';

// 靜態 7 頁最上面的東西 (兩個角落 SiteCorners.astro、後面那一條) 建置的時候就寫進 HTML, 不等 /site-index.json。
// 以前整條靠 site-shell.js 抓到資料才補: 抓不到 (失敗 / 500 / 卡住) 就沒站名沒選單, 只能按瀏覽器的上一頁。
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
      const hd = page.locator('.sh-hd');
      const logo = page.locator('.sh-corner-home');
      await expect(logo).toBeVisible();
      await expect.poll(() => asked).toBeGreaterThan(0);
      await expect(logo).toHaveText("西窗");
      await expect(page.getByRole('link', { name: '西窗' })).toHaveCount(1);     // 同一個站名不放兩次
      await expect(logo).toHaveAttribute('href', '/');
      const box = (await logo.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(24);
      expect((await hd.boundingBox())!.height).toBe(56);   // 內容的位置靠它, 不會跳
      await logo.click();
      await page.waitForURL((u) => u.pathname === '/');
    });
  }

}

test('靜態頁選單資料很慢 (9.5 秒才回): 晚到照樣補齊, 東西都只有一份; 地面、選單不等它', async ({ page }) => {
  await page.clock.install();
  let asked = 0, release = () => {};
  await page.route('**/site-index.json', (route) => { asked++; release = () => route.continue(); });
  await page.goto('/gacha/');
  const hero = page.locator('[data-sh-hero]');
  await expect.poll(() => asked).toBe(1);
  await page.clock.runFor(8500);
  await expect(hero).toHaveAttribute('data-drawn', '1');   // 星空先畫了
  await expect(page.locator('.gd-hull')).toBeVisible();    // 地面和船在 HTML 裡
  await expect(page.locator('.sh-cli')).toHaveCount(0);
  await page.clock.runFor(1000);
  release();
  await expect(page.locator('.sh-cli')).toHaveCount(1);
  await expect(page.locator('.sh-help')).toHaveCount(1);
  await expect(hero.locator('.sh-orb')).toHaveCount(0);    // 站在星球上的頁不再畫一顆行星
  await expect(page.locator('.gd-scene canvas')).toHaveCount(1);     // 星空只有風景裡那一片, 標題區沒有再畫一份蓋在木星上
  await expect(hero.locator('.sh-hero-bg canvas')).toHaveCount(0);
  expect(asked).toBe(1);
  const door = page.locator('.sh-corner-uni');   // 只綁一次: 按一下只切一次
  await door.press('Enter');
  await expect(door).toHaveAttribute('aria-expanded', 'true');
  await door.press('Enter');
  await expect(door).toHaveAttribute('aria-expanded', 'false');
});

test('靜態頁: 鍵盤停在站名上, 資料到了補上指令列, 焦點還在站名', async ({ page }) => {
  let release = () => {};
  await page.route('**/site-index.json', (route) => { release = () => route.continue(); });
  await page.goto('/gacha/');
  const home = page.locator('.sh-corner-home');
  await home.focus();
  await expect(home).toBeFocused();
  release();
  await expect(page.locator('.sh-cli')).toHaveCount(1);
  await expect(home).toBeFocused();
});
