import { test, expect, type Page } from '@playwright/test';
import { hallRows } from '../src/lib/liveHall';

// 左下角的指令列提示不能蓋到內文: 留白夠才顯示整顆, 不夠縮成一格「/」, 再不夠就藏起來 (按 / 照樣打開)
const PAGES = ['/about/how-nca-works/', '/translations/nishina-wawon/'];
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

// 手機的 N247i 鈕: 停在頁首會蓋到字或按鈕的話先收著, 往下捲收起來, 往上捲出現
const under = (page: Page) => page.evaluate(() => {
  const box = document.querySelector('.sh-cli')!, r = box.getBoundingClientRect(), rg = document.createRange(), hits: string[] = [];
  const over = (q: DOMRect) => Math.min(q.right, r.right) - Math.max(q.left, r.left) >= 1 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) >= 1;
  const shown = (el: Element) => !box.contains(el) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const walk = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.nodeValue!.trim() || !shown(n.parentElement!)) continue;
    rg.selectNodeContents(n);
    if ([...rg.getClientRects()].some(over)) hits.push(n.nodeValue!.trim().slice(0, 20));
  }
  for (const el of document.querySelectorAll('main :is(a, button, input, select, summary, label)')) if (shown(el) && over(el.getBoundingClientRect())) hits.push(el.tagName);
  return hits;
});
const away = (page: Page) => page.evaluate(() => 'away' in document.querySelector<HTMLElement>('.sh-cli')!.dataset);
const scrollSteps = async (page: Page, dy: number, times: number) => {
  for (let i = 0; i < times; i++) { await page.evaluate((d) => scrollBy({ top: d, behavior: 'instant' }), dy); await page.waitForTimeout(40); }
};

for (const [w, h] of [[390, 844], [360, 740]]) {
  for (const path of ['/translations/', '/translations/nishina-wawon/', '/live/', '/live/full/', '/live/partial/', hallRows().full[0].href, '/setlists/', '/extras/', '/about/', '/gacha/']) {
    test(`N247i 鈕停在頁首不蓋字和按鈕, 往下捲收、往上捲出現 ${path} ${w}×${h}`, async ({ page, isMobile }) => {
      test.skip(!isMobile, '桌機是指令列提示');
      await page.setViewportSize({ width: w, height: h });
      await page.goto(path);
      await expect(page.locator('.sh-cli-pill')).toBeAttached();
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(async () => (await away(page)) || (await under(page)).length === 0).toBe(true);
      if (await page.evaluate(() => document.documentElement.scrollHeight - innerHeight) < 300) return;   // 扭蛋機幾乎一頁就到底
      await scrollSteps(page, 60, 5);
      expect(await away(page)).toBe(true);
      await scrollSteps(page, -40, 2);
      expect(await away(page)).toBe(false);
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      await expect.poll(async () => (await away(page)) || (await under(page)).length === 0).toBe(true);
    });
  }
}

test('N247i 鈕: 頁面內容變高、變矮時重新判斷', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機是指令列提示');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/translations/tags/ambient/');
  await expect(page.locator('.sh-cli-pill')).toBeVisible();
  await expect.poll(() => away(page)).toBe(false);
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'filler'; d.innerHTML = '<p>歌詞</p>'.repeat(60); document.querySelector('main')!.append(d); });
  await expect.poll(() => away(page)).toBe(true);
  await page.evaluate(() => document.getElementById('filler')!.remove());
  await expect.poll(() => away(page)).toBe(false);
});

test('N247i 鈕: 站內換頁的動畫還在跑的時候不判斷, 停好再看', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機是指令列提示');
  await page.setViewportSize({ width: 390, height: 844 });
  // 換頁動畫放慢到 1.5 秒, 比內容淡入 (0.5 秒) 晚停: 動畫那一層蓋著的時候看不到底下的字
  await page.addInitScript(() => document.addEventListener('astro:after-swap', () => {
    const s = document.createElement('style');
    s.textContent = '::view-transition-group(*), ::view-transition-new(*) { animation-duration: 1.5s !important; }';
    document.head.append(s);
  }));
  await page.goto('/translations/');
  await page.locator('a[href*="nishina-heavy-smoke"]').first().click();
  await expect(page).toHaveURL(/heavy-smoke/);
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(await away(page) || (await under(page)).length === 0).toBe(true);
});
