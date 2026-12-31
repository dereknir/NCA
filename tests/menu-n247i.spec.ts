import { test, expect } from '@playwright/test';

// 觸控裝置的宇宙選單: 小物ガチャ旁邊是 N247i, 隨時打得開。版型頁、靜態頁的角落來源不同, 房間沒有角落, 各看一頁。
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
});

for (const [path, door] of [['/live/', '.sh-corner-uni'], ['/gacha/', '.sh-corner-uni'], ['/', '.rm-hs[data-k=telescope]']]) {
  test(`${path} 選單裡的 N247i: 打開手機, 關掉以後選單已經收起來`, async ({ page, isMobile }) => {
    await page.goto(path);
    const item = page.locator('.uv-phone > button', { hasText: 'N247i' });
    if (!isMobile) {
      await page.locator('.sh-corner-uni, .rm-hs[data-k=telescope]').click();
      await expect(page.locator('.uv-at')).toHaveCount(12);
      return expect(item, '有滑鼠鍵盤的不放').toHaveCount(0);
    }
    await page.locator(door).click();
    await expect(item).toBeVisible();
    await expect.poll(() => page.locator('.uv-map').evaluate((e) => getComputedStyle(e).transform)).toBe('none');
    // 跟小物ガチャ同一列、同一種字
    const row = page.locator('.uv-at[data-id=jupiter] > span');
    const [a, b] = [(await row.boundingBox())!, (await item.boundingBox())!];
    expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThan(1.5);
    expect(await item.evaluate((e) => getComputedStyle(e).fontSize + getComputedStyle(e).fontFamily)).toBe(await row.evaluate((e) => getComputedStyle(e).fontSize + getComputedStyle(e).fontFamily));

    await item.click();
    const phone = page.locator('dialog.n2-overlay');
    await expect(phone).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/universe-on/);
    await page.mouse.click(4, 400);   // 點手機外面
    await expect(phone).toHaveCount(0);
  });
}

test('選單裡的 N247i: 手機載不到就改開指令列', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有觸控裝置有這一行');
  await page.route('**/js/n247i.js*', (r) => r.abort());
  await page.goto('/live/');
  await page.locator('.sh-corner-uni').click();
  await page.locator('.uv-phone > button').click();
  await expect(page.locator('.sh-cli')).toHaveClass(/open/);
});

test('手機裡的「宇宙」打開選單, 手機收起來', async ({ page, isMobile }) => {
  test.skip(!isMobile, '指令列的手機只有觸控裝置有');
  await page.goto('/translations/tags/ambient/');
  await page.locator('.sh-cli-pill').click();
  const app = page.locator('dialog.n2-overlay .n2-menu a[href="/galaxy/"]');
  await app.click();   // 第一下選到
  await expect(page.locator('#universe.on')).toHaveCount(0);
  await app.click();   // 第二下打開
  await expect(page.locator('#universe')).toHaveClass(/\bon\b/);
  await expect(page.locator('dialog.n2-overlay')).toHaveCount(0);
  await expect(page).toHaveURL(/\/tags\/ambient\/$/);
});

test('房間: 拿起書桌上的手機, 選「宇宙」, 手機放回桌上, 選單點得到', async ({ page }) => {
  await page.goto('/');
  const phone = page.locator('.rm-hs[data-k="phone"]');
  await phone.scrollIntoViewIfNeeded();
  await phone.click();
  const held = page.locator('dialog.rm-pick');
  await expect(held).toBeVisible();
  await page.keyboard.press('Enter');   // 待受畫面 → MENU
  const app = held.locator('.n2-menu a[href="/galaxy/"]');
  await app.click();
  await app.click();
  await expect(page.locator('#universe')).toHaveClass(/\bon\b/);
  await expect(held).toHaveCount(0);
  await expect.poll(() => page.locator('.uv-map').evaluate((e) => getComputedStyle(e).transform)).toBe('none');
  expect(await page.locator('.uv-at[data-id=mars] .uv-hit').evaluate((e) => {
    const r = e.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.uv-at')?.getAttribute('data-id');
  })).toBe('mars');
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).not.toHaveClass(/universe-on/);
  await expect(phone).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe('hidden');
});
