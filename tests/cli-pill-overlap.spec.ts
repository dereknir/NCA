import { test, expect } from '@playwright/test';

// 左下角的指令列提示不能蓋到內文: 留白夠才顯示整顆, 不夠縮成一格「/」, 再不夠就藏起來 (按 / 照樣打開)
const PAGES = ['/diary/2026-03-23-first-diary/', '/projects/how-nca-works/', '/translations/nishina-wawon/'];
const WIDTHS: Array<[number, 'full' | 'icon' | 'hidden']> = [[1920, 'full'], [1600, 'full'], [1440, 'icon'], [1280, 'icon'], [1150, 'icon'], [1024, 'hidden']];

for (const path of PAGES) {
  test(`指令列提示不蓋內文 ${path}`, async ({ page, isMobile }) => {
    test.skip(isMobile, '手機是 N247i 鈕, 另有測試');
    for (const [w, mode] of WIDTHS) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(path);
      const pill = page.locator('.sh-cli-pill');
      if (mode === 'hidden') {
        await expect(pill).toBeHidden();
        await page.keyboard.press('/');
        await expect(page.locator('.sh-cli.open input')).toBeFocused();
        await page.keyboard.press('Escape');
        continue;
      }
      await expect(pill).toBeVisible();
      const p = (await pill.boundingBox())!;
      if (mode === 'icon') expect(p.width, `${w}px 應該縮成一格`).toBeLessThanOrEqual(40);
      else expect(p.width, `${w}px 應該是整顆`).toBeGreaterThan(200);
      // 內文最左邊: main 裡第一個有字的區塊
      const left = await page.evaluate(() => {
        const els = [...document.querySelectorAll('main p, main h1, main h2, main li, main figure, main .lyrics-line')];
        return Math.min(...els.map((e) => e.getBoundingClientRect().left).filter((x) => x > 0));
      });
      expect(p.x + p.width, `${w}px 提示右緣 ${Math.round(p.x + p.width)} 要在內文左緣 ${Math.round(left)} 左邊`).toBeLessThanOrEqual(left);
    }
  });
}
