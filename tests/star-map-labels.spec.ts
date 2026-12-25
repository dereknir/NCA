import { test, expect } from '@playwright/test';

// 星座名不能超出星圖被切掉: 手機畫布只有 340px 左右, 以前靠邊的「遠く・大人・バイブレーション」
// 「固まり・否定・以上」左右各被切掉一截。360 / 390 / 1440 都量一次, 每個標籤整個在 #sky 裡面
// (getBoundingClientRect 不含描邊 2.5px, 所以四邊各要再留 2px)。

for (const width of [360, 390, 1440]) {
  test(`星座名整個在星圖裡 (${width} 寬)`, async ({ page }, info) => {
    test.skip(info.project.name !== (width > 820 ? 'desktop' : 'mobile'), '各寬度只跑一次');
    await page.setViewportSize({ width, height: width > 820 ? 900 : 844 });
    await page.context().route('**/*', (route) => {
      const u = route.request().url();
      return u.startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient');
    });
    await page.goto('/star-map/');
    await expect(page.locator('#sky text.cl').first()).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    const out = await page.evaluate(() => {
      const sky = document.getElementById('sky')!.getBoundingClientRect();
      return [...document.querySelectorAll('#sky text.cl')]
        .map((t) => ({ name: t.textContent, r: t.getBoundingClientRect() }))
        .filter(({ r }) => r.left < sky.left + 2 || r.right > sky.right - 2 || r.top < sky.top + 2 || r.bottom > sky.bottom - 2)
        .map(({ name, r }) => `${name} ${Math.round(r.left - sky.left)}..${Math.round(r.right - sky.left)} / ${Math.round(sky.width)}`);
    });
    expect(out).toEqual([]);
    // 手機上夾回來的標籤不能壓到旁邊的 (兩個框上下左右都重疊超過 5px 才算; 貼著描邊不算)
    if (width <= 820) {
      const overlaps = await page.evaluate(() => {
        const rs = [...document.querySelectorAll('#sky text.cl')].map((t) => ({ name: t.textContent, r: t.getBoundingClientRect() }));
        const bad: string[] = [];
        for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
          const a = rs[i].r, b = rs[j].r;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 5 && oy > 5) bad.push(`${rs[i].name} / ${rs[j].name} ${Math.round(ox)}x${Math.round(oy)}`);
        }
        return bad;
      });
      expect(overlaps).toEqual([]);
    }
    expect(await page.locator('#sky text.cl').count()).toBeGreaterThan(5);
  });
}

// 搜不到時的提示框以前固定在上緣中間, 手機上蓋住「分かる・言う・別」的右半邊。放大之後名字會動, 也要跟著讓開
test('搜不到的提示框不壓到星座名', async ({ page }) => {
  await page.context().route('**/*', (route) => {
    const u = route.request().url();
    return u.startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient');
  });
  await page.goto('/star-map/');
  await expect(page.locator('#sky text.cl').first()).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  const covered = () => page.evaluate(() => {
    const a = document.getElementById('nohit')!.getBoundingClientRect(), s = document.getElementById('stage')!.getBoundingClientRect();
    if (!a.width || a.top < s.top || a.bottom > s.bottom) return ['提示框不在星圖裡'];
    return [...document.querySelectorAll('#sky text.cl')].filter((t) => getComputedStyle(t).visibility !== 'hidden')
      .filter((t) => { const r = t.getBoundingClientRect(); return r.width && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top; })
      .map((t) => t.textContent);
  });
  await page.locator('#filter').fill('ぬぬぬ');
  await expect(page.locator('#nohit')).toBeVisible();
  expect(await covered()).toEqual([]);
  const sky = (await page.locator('#sky').boundingBox())!;
  await page.mouse.move(sky.x + sky.width / 2, sky.y + sky.height / 3);
  await page.mouse.wheel(0, -240);
  await page.waitForTimeout(200);
  expect(await covered()).toEqual([]);
  await page.locator('#filter').fill('夜');
  await expect(page.locator('#nohit')).toBeHidden();
});
