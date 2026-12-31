import { test, expect } from '@playwright/test';

// 觸控裝置的宇宙選單: 右下角有一支 N247i, 隨時打得開。版型頁、靜態頁的角落來源不同, 房間沒有角落, 各看一頁。
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
});

for (const [path, door] of [['/live/', '.sh-corner-uni'], ['/gacha/', '.sh-corner-uni'], ['/', '.rm-hs[data-k=telescope]']]) {
  test(`${path} 選單裡的 N247i: 打開手機, 關掉以後選單已經收起來`, async ({ page, isMobile }) => {
    await page.goto(path);
    const item = page.locator('.uv-phone', { hasText: 'N247i' });
    if (!isMobile) {
      await page.locator('.sh-corner-uni, .rm-hs[data-k=telescope]').click();
      await expect(page.locator('.uv-at')).toHaveCount(12);
      return expect(item, '有滑鼠鍵盤的不放').toHaveCount(0);
    }
    await page.locator(door).click();
    await expect(item).toBeVisible();
    await expect.poll(() => page.locator('.uv-map').evaluate((e) => getComputedStyle(e).transform)).toBe('none');
    // 有圖, 字跟星球的名字一樣
    await expect(item.locator('svg')).toBeVisible();
    const font = (e: Element) => { const s = getComputedStyle(e); return [s.fontSize, s.fontFamily, s.color].join(); };
    expect(await item.evaluate(font)).toBe(await page.locator('.uv-at:not(.here) > span').first().evaluate(font));

    await item.click();
    const phone = page.locator('dialog.n2-overlay');
    await expect(phone).toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/universe-on/);
    await page.mouse.click(4, 400);   // 點手機外面
    await expect(phone).toHaveCount(0);
  });
}

test('選單裡的 N247i 自己在右下角: 每一種畫面都夠大、在畫面裡, 離星球的名字有一段距離', async ({ page, isMobile }) => {
  test.skip(!isMobile, '有滑鼠鍵盤的不放');
  await page.goto('/live/');
  await page.locator('.sh-corner-uni').click();
  await expect.poll(() => page.locator('.uv-map').evaluate((e) => getComputedStyle(e).transform)).toBe('none');
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1180, 820], [844, 390], [667, 320], [640, 280]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('#universe')).toHaveJSProperty('clientWidth', width);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));      // 選單照新的大小排好
    const seen = await page.locator('.uv-phone').evaluate((e) => {
      const ink = (o: Element) => { const g = document.createRange(); g.selectNodeContents(o); return g.getBoundingClientRect(); }, b = e.getBoundingClientRect(), p = ink(e);
      const far = [...document.querySelectorAll('.uv-at > span')].map(ink).map((r) => Math.max(r.left - p.right, p.left - r.right, r.top - p.bottom, p.top - r.bottom));
      return { size: Math.min(b.width, b.height), right: innerWidth - b.right, bottom: innerHeight - b.bottom, far: Math.min(...far) };
    });
    expect(seen.size, `${width}×${height} 按得到的範圍`).toBeGreaterThanOrEqual(44);
    expect([seen.right, seen.bottom].every((n) => n >= 0), `${width}×${height} 在畫面裡`).toBe(true);
    expect(seen.right, `${width}×${height} 靠右`).toBeLessThanOrEqual(12);
    expect(seen.far, `${width}×${height} 離最近的名字`).toBeGreaterThanOrEqual(20);
  }
});

test('選單裡的 N247i: 手機載不到就改開指令列', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有觸控裝置有這一行');
  await page.route('**/js/n247i.js*', (r) => r.abort());
  await page.goto('/live/');
  await page.locator('.sh-corner-uni').click();
  await page.locator('.uv-phone').click();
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

test('選單開著的時候 N247i 只有一支: 左下角那顆收起來, 關掉再回來', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有觸控裝置有');
  for (const [width, height] of [[1024, 768], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/gacha/');
    const pill = page.locator('.sh-cli-pill--phone');
    await expect(page.locator('.sh-cli')).not.toHaveAttribute('data-away');
    await expect(pill).toBeVisible();
    await page.locator('.sh-corner-uni').click();
    await expect(page.locator('.uv-phone')).toBeVisible();
    await expect(pill, `${width}×${height}`).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(pill).toBeVisible();
  }
});
