import { test, expect } from '@playwright/test';

// 觸控裝置的選單: 「遊樂」最後一行是 N247i, 隨時打得開。版型頁、靜態頁的頁首來源不同, 各看一頁 (首頁沒有頁首, 手機在房間裡)。
for (const path of ['/live/', '/gacha/']) {
  test(`${path} 選單裡的 N247i: 打開手機, 關掉回到選單按鈕`, async ({ page, isMobile }) => {
    await page.goto(path);
    const burger = page.locator('.sh-burger'), nav = page.locator('.sh-nav'), item = nav.locator('.sh-n2');
    if (!isMobile) {
      await page.waitForLoadState('networkidle');
      return expect(item, '有滑鼠鍵盤的不放').toHaveCount(0);
    }
    await burger.click();
    await expect(item).toHaveCount(1);
    await expect(item).toBeVisible();
    const group = nav.locator('.sh-grp', { has: page.locator('.sh-n2') });
    await expect(group.locator(':scope > button')).toHaveText('遊樂');
    // 跟上面的連結對齊、一樣高
    const [a, b] = [(await group.locator('a').last().boundingBox())!, (await item.boundingBox())!];
    expect(Math.abs(a.x - b.x)).toBeLessThan(1);
    expect(Math.abs(a.height - b.height)).toBeLessThan(1.5);
    expect(await item.evaluate((e) => getComputedStyle(e).fontSize + getComputedStyle(e).color)).toBe(await group.locator('a').last().evaluate((e) => getComputedStyle(e).fontSize + getComputedStyle(e).color));

    await item.click();
    const phone = page.locator('dialog.n2-overlay');
    await expect(phone).toBeVisible();
    await expect(nav).not.toHaveClass(/open/);
    await page.mouse.click(4, 400);   // 點手機外面
    await expect(phone).toHaveCount(0);
    await expect(burger).toBeFocused();
  });
}

test('選單裡的 N247i: 手機載不到就改開指令列', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有觸控裝置有這一行');
  await page.route('**/js/n247i.js*', (r) => r.abort());
  await page.goto('/live/');
  await page.locator('.sh-burger').click();
  await page.locator('.sh-n2').click();
  await expect(page.locator('.sh-cli')).toHaveClass(/open/);
});
