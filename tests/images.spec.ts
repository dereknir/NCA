import { test, expect } from '@playwright/test';
import { webpOf } from '../src/lib/images';

// 縮小版的圖 (/img/... WebP、歌詞頁播放模式的封面背景) 都要真的載得到, 不能是破圖
test('setlist 巡演封面用 WebP 縮圖且載得到', async ({ page }) => {
  for (const url of ['/setlists/']) {
    await page.goto(url);
    const imgs = page.locator('img[src^="/img/"]');
    expect(await imgs.count(), `${url} 應該有 /img/ 縮圖`).toBeGreaterThan(0);
    for (const img of await imgs.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), { message: `${url} ${await img.getAttribute('src')}` }).toBe(true);
    }
  }
});

test('setlist 頁不再直接載原圖, 縮圖寬度不超過 224', async ({ page, request }) => {
  await page.goto('/setlists/');
  await expect(page.locator('img[src^="/setlists/covers/"]')).toHaveCount(0);
  const src = await page.locator('img[src^="/img/setlists/covers/"]').first().getAttribute('src');
  const res = await request.get(src!);
  expect(res.headers()['content-type']).toContain('image/webp');
  const img = page.locator(`img[src="${src}"]`).first();
  await img.scrollIntoViewIfNeeded();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeLessThanOrEqual(224);
});

test('封面來源是 jpg、png 或 webp 都換成縮圖; 不在清單裡的資料夾不動', () => {
  // 抓巡演封面時圖床有時回 jpg、有時回 webp, 資料裡的副檔名會跟著變
  for (const ext of ['jpg', 'jpeg', 'png', 'webp']) expect(webpOf(`/setlists/covers/abc.${ext}`)).toBe('/img/setlists/covers/abc.webp');
  expect(webpOf('/covers/nishina/x.jpg')).toBe('/covers/nishina/x.jpg');
  expect(webpOf(undefined)).toBeUndefined();
});

test('運作方式頁的分享圖維持原本的 png (社群平台不一定吃 WebP)', async ({ page }) => {
  await page.goto('/about/how-nca-works/');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /how-nca-works\.png$/);
});

test('播放模式的封面背景用 w448 縮圖', async ({ page, request }) => {
  await page.goto('/translations/nishina-wawon/');
  const src = await page.locator('#live-stage').getAttribute('data-cover-image');
  expect(src).toMatch(/^\/covers\/w448\/.+\.webp$/);
  expect((await request.get(src!)).status()).toBe(200);
});
