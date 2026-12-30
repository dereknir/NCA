import { test, expect } from '@playwright/test';

// 選單資料 (/site-index.json) 卡住不回的時候, 頁首不能跟著壞:
// 以前 init() 先等它才綁按鈕, 就按不動, 星空也不畫。
const PAGE = '/translations/';

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
});

test('選單資料卡住: 頁首的組名、手機的右上角照樣打開宇宙選單、再按收起來', async ({ page, isMobile }) => {
  let asked = 0;
  await page.route('**/site-index.json', () => { asked++; });   // 不回
  await page.goto(PAGE);
  const door = page.locator(isMobile ? '.sh-corner-uni' : '.sh-hd .sh-grp > button').first();
  await expect.poll(() => asked).toBe(1);
  if (!isMobile) {
    await door.focus();   // 頁首平常收著, 鍵盤走到就出來
    await expect(page.locator('.sh-hd .sh-wrap')).toHaveCSS('opacity', '1');
  }
  await door.click();
  await expect(door).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#universe')).toHaveClass(/\bon\b/);
  await door.click();   // 只綁一次: 按一下只切一次
  await expect(door).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#universe')).not.toHaveClass(/\bon\b/);
});

test('選單資料卡住: 8 秒後先往下走, 星空照畫; 之前不畫 (還在等)', async ({ page }) => {
  await page.clock.install();
  let asked = 0;
  await page.route('**/site-index.json', () => { asked++; });
  await page.goto(PAGE);
  const hero = page.locator('[data-sh-hero]');
  await expect(hero).toHaveCount(1);
  await expect.poll(() => asked).toBe(1);   // init 已經開始等了
  await page.clock.runFor(5000);
  expect(await hero.getAttribute('data-drawn')).toBeNull();
  await page.clock.runFor(3500);
  await expect(hero).toHaveAttribute('data-drawn', '1');
});

test('選單資料這次沒抓到, 下次換頁會再抓一次', async ({ page }) => {
  let asked = 0, fail = true;
  await page.route('**/site-index.json', (route) => { asked++; return fail ? route.abort() : route.continue(); });
  await page.goto(PAGE);
  await expect(page.locator('[data-sh-hero]')).toHaveAttribute('data-drawn', '1');
  await expect(page.locator('.sh-cli-pill')).toHaveCount(0);
  await page.waitForLoadState('load');
  const before = asked;   // 開頁時 init 會跑兩次 (DOMContentLoaded、astro:page-load), 失敗的話各問一次
  expect(before).toBeGreaterThan(0);
  fail = false;
  await page.locator('main a[href^="/translations/"]').first().click();
  await page.waitForURL(/\/translations\/.+/);
  await expect.poll(() => asked).toBeGreaterThan(before);
  await expect(page.locator('.sh-cli-pill')).toHaveCount(1);   // 抓到了, 指令列鈕回來
});

test('選單資料很慢 (9.5 秒才回): 星空 8 秒先畫, 資料到了指令列鈕補上, 只問一次', async ({ page }) => {
  await page.clock.install();
  let asked = 0, release = () => {};
  await page.route('**/site-index.json', (route) => { asked++; release = () => route.continue(); });
  await page.goto(PAGE);
  await page.clock.runFor(8500);
  await expect(page.locator('[data-sh-hero]')).toHaveAttribute('data-drawn', '1');
  await expect(page.locator('.sh-cli-pill')).toHaveCount(0);
  await page.clock.runFor(1000);
  release();
  await expect(page.locator('.sh-cli-pill')).toHaveCount(1);
  expect(asked).toBe(1);
});

test('選單資料卡住: 30 秒後才真的放棄, 換頁會再問', async ({ page }) => {
  await page.clock.install();
  let asked = 0;
  await page.route('**/site-index.json', () => { asked++; });
  await page.goto(PAGE);
  await page.clock.runFor(20000);
  await page.evaluate(() => document.dispatchEvent(new Event('astro:page-load')));
  await page.clock.runFor(5000);
  expect(asked).toBe(1);   // 還在等同一個 (真實時間也在走, 離 30 秒留 5 秒)
  await page.clock.runFor(6000);
  await page.evaluate(() => document.dispatchEvent(new Event('astro:page-load')));
  await expect.poll(() => asked).toBe(2);
});

test('靜態頁 (頁首靠 js 補): 選單資料抓不到時點頁面不丟錯; 抓得到時選單能開', async ({ page, isMobile }) => {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  let fail = true;
  await page.route('**/site-index.json', (route) => (fail ? route.abort() : route.continue()));
  await page.goto('/gacha/');
  await page.waitForLoadState('load');
  // 點固定的空白處 (最上面中間, 兩個角落之間什麼都沒有), 事件照樣冒到 document
  const hb = (await page.locator('[data-sh-header]').boundingBox())!;
  await page.mouse.click(hb.x + hb.width * .6, hb.y + hb.height / 2);
  await page.mouse.click(hb.x + hb.width * .65, hb.y + hb.height / 2);
  expect(errs).toEqual([]);
  fail = false;
  await page.reload();
  const burger = page.locator('[data-sh-header] .sh-burger');
  await expect(burger).toHaveCount(1);
  if (!isMobile) {
    const group = page.locator('[data-sh-header] .sh-grp > button').first();
    await group.press('Enter');
    await expect(group).toHaveAttribute('aria-expanded', 'true');
  }
  expect(errs).toEqual([]);
});
