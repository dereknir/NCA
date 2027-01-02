import { test, expect, type Page } from '@playwright/test';

// 歌曲頁的「目錄」鈕 (TocDrawer.astro): 1280 以上在左邊, 比較窄的排在右上角的宇宙左邊, 跟兩個角落一起收放。
// 右邊有小橫線的時候 (1160 以上、有滑鼠) 這顆收起來, 鍵盤走到才出現 (page-rail.spec.ts); 位置還是照這裡的。
// 抽屜和側欄本身在 lyrics-fixes.spec.ts。
const SONG = '/translations/nishina-1999/';
const btn = (page: Page) => page.locator('.toc-btn');
const uni = (page: Page) => page.locator('.sh-corner-uni');

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.addInitScript(() => {
    // 沒有視窗的瀏覽器換頁以後會自己送一個 (0,0) 的滑鼠事件, 角落會以為游標在最上面
    for (const k of ['pointermove', 'mousemove']) addEventListener(k, (e) => { const m = e as MouseEvent; if (!m.clientX && !m.clientY) e.stopImmediatePropagation(); }, true);
    // 每一格看得到的「目錄」在哪裡 (左、上), 換了才記
    const log: string[] = (window as any).__places = [];
    const look = () => {
      for (const e of document.querySelectorAll('.toc-btn')) {
        const r = e.getBoundingClientRect(), at = `${Math.round(r.left)},${Math.round(r.top)}`;
        if (r.width && log.at(-1) !== at) log.push(at);
      }
      requestAnimationFrame(look);
    };
    look();
  });
});

/** 內文進場的動畫跑完 */
const rested = (page: Page) => expect.poll(() => page.evaluate(() => {
  const main = document.querySelector('main')!;
  return document.readyState === 'complete' && !document.documentElement.hasAttribute('data-astro-transition') && !main.getAnimations().some((a) => a.playState === 'running');
})).toBe(true);
/** 照寬度該在哪裡 */
const home = (page: Page) => page.evaluate(() => {
  const b = document.querySelector('.toc-btn')!, u = document.querySelector('.sh-corner-uni')!, w = b.getBoundingClientRect().width;
  return innerWidth >= 1280 ? '16,80' : `${Math.round(u.getBoundingClientRect().left - 10 - w)},12`;
});

test('不壓到太陽系、封面、標題, 和頁面上任何字和按鈕; 往下捲跟著角落收起來, 往上捲一起回來', async ({ page, isMobile }) => {
  test.slow();
  for (const width of isMobile ? [320, 360, 390, 430] : [861, 1024, 1100, 1180, 1240, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(SONG);
    await rested(page);
    await page.evaluate(() => { scrollTo({ top: 0, behavior: 'instant' }); return document.fonts.ready; });   // 同一頁再打開會停在上次捲到的地方
    await expect(uni(page), `${width}`).toBeInViewport({ ratio: 1 });
    const seen = await page.evaluate(() => {
      const b = document.querySelector('.toc-btn')!.getBoundingClientRect(), out: string[] = [], text = document.createRange();
      const meet = (r: DOMRect) => r.width && r.height && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
      for (const e of document.querySelectorAll('body *')) {
        if (e.closest('.toc-btn, .toc-drawer, .sh-hd, script, style, .sh-hero-bg') || getComputedStyle(e).visibility === 'hidden') continue;
        if (e.matches('a, button, img, h1') && meet(e.getBoundingClientRect())) out.push(e.className || e.tagName);
        for (const n of e.childNodes) if (n.nodeType === 3 && n.nodeValue!.trim()) { text.selectNodeContents(n); if ([...text.getClientRects()].some(meet)) out.push(n.nodeValue!.trim().slice(0, 12)); }
      }
      return { out, tall: b.height, inside: b.left >= 0 && b.right <= innerWidth };
    });
    expect(seen.out, `${width}`).toEqual([]);
    expect(seen.inside, `${width}`).toBe(true);
    const at = await home(page);
    expect(await btn(page).evaluate((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.top)}`; }), `${width}`).toBe(at);
    if (width >= 1280) continue;   // 左邊那一顆一直都在
    await expect(page.locator('html'), `${width} 內文會從角落底下經過`).not.toHaveClass(/hd-stay/);
    await page.evaluate(() => scrollTo({ top: 1600, behavior: 'instant' }));
    await expect(btn(page), `${width}`).not.toBeInViewport();
    await expect(uni(page)).not.toBeInViewport();
    await page.evaluate(() => scrollTo({ top: 1500, behavior: 'instant' }));
    await expect.poll(() => btn(page).evaluate((e) => e.getBoundingClientRect().top), `${width}`).toBe(12);
    await expect(uni(page)).toBeInViewport({ ratio: 1 });
  }
});

test('一出現就在定位: 直接打開、從清單點進去、下一首都是, 只有一顆, 按得開', async ({ page }) => {
  test.slow();
  const places = () => page.evaluate(() => (window as any).__places.splice(0) as string[]);
  const check = async (way: string) => {
    await expect(btn(page), way).toHaveCount(1);
    await rested(page);
    await expect.poll(() => page.locator('#toc-drawer .toc-item').count(), way).toBeGreaterThan(0);
    const at = await home(page);
    expect(await places(), way).toEqual([at]);
    await btn(page).press('Enter');
    await expect(page.locator('#toc-drawer'), way).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(page.locator('#toc-drawer'), way).not.toHaveAttribute('open', '');
    await page.evaluate(() => localStorage.removeItem('nca-toc-open'));
  };
  await page.goto(SONG);
  await check('直接打開');
  await page.goto('/translations/');
  await page.evaluate(() => { (window as any).__same = true; });
  await page.locator(`main a[href^="${SONG.slice(0, -1)}"]`).filter({ visible: true }).first().click();
  await page.waitForURL(/nishina-1999/);
  await check('從清單點進去');
  const next = page.locator('.tr-adj').last();
  await next.scrollIntoViewIfNeeded();
  await next.click();
  await page.waitForURL((u) => !/nishina-1999/.test(u.pathname));
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(btn(page)).toHaveCount(1);
  await rested(page);
  await expect.poll(() => page.locator('#toc-drawer .toc-item').count()).toBeGreaterThan(0);
  await btn(page).press('Enter');
  await expect(page.locator('#toc-drawer')).toHaveAttribute('open', '');
  await page.keyboard.press('Escape');
  // 標得出讀到哪一節
  await page.evaluate(() => { const h = document.querySelectorAll('.prose h2')[1] ?? document.querySelector('.prose h2')!; scrollTo({ top: h.getBoundingClientRect().top + scrollY - 100, behavior: 'instant' }); });
  await expect(page.locator('#toc-drawer .toc-item[aria-current="true"]')).toHaveCount(1);
});

test('按上一頁回到歌曲頁: 一出現就在定位, 圈內換頁和重新載入的都是', async ({ page }) => {
  await page.goto(SONG);
  await rested(page);
  await page.goto('/setlists/');
  await page.goBack({ waitUntil: 'commit' });
  await expect(btn(page)).toHaveCount(1);
  await rested(page);
  expect(await page.evaluate(() => (window as any).__places), '重新載入').toEqual([await home(page)]);
  await page.evaluate(() => { (window as any).__same = 0; document.addEventListener('astro:page-load', () => (window as any).__same++); });
  await page.locator('.sh-back').evaluate((e) => (e as HTMLElement).click());   // 直接按, 不讓測試工具先捲到別的地方
  await expect.poll(() => page.evaluate(() => (window as any).__same), '這兩頁之間不重新載入').toBe(1);
  await expect(btn(page)).toHaveCount(0);
  await page.evaluate(() => (window as any).__places.splice(0));
  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(() => page.evaluate(() => (window as any).__same)).toBe(2);
  await expect(btn(page)).toHaveCount(1);
  await rested(page);
  expect(await page.evaluate(() => (window as any).__places)).toEqual([await home(page)]);
});

test('鍵盤的順序: 跳到主要內容、兩個角落、目錄、內文; 「跳到主要內容」跳過目錄', async ({ page, isMobile }) => {
  test.skip(isMobile, '看鍵盤');
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto(SONG);
  await rested(page);
  const now = () => page.evaluate(() => {
    const e = document.activeElement!;
    return e.matches('.sh-skip') ? '跳過' : e.matches('.sh-corner-home') ? '房間' : e.matches('.sh-corner-uni') ? '宇宙' : e.matches('.toc-btn') ? '目錄' : e.closest('.sh-hero') ? '標題區' : e.closest('main') ? '內文' : '';
  });
  const order: string[] = [];
  for (let i = 0; i < 40 && order.at(-1) !== '內文'; i++) { await page.keyboard.press('Tab'); const at = await now(); if (at && at !== order.at(-1)) order.push(at); }
  expect(order).toEqual(['跳過', '房間', '宇宙', '目錄', '標題區', '內文']);
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.locator('.sh-skip').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  expect(await now()).toBe('內文');
});

test('宇宙選單打開時跟內文一起淡出, 按不到; 關掉再一起出來。記住打開的側欄也是', async ({ page, isMobile }) => {
  for (const [width, side] of isMobile ? [[390, false]] as const : [[1100, false], [1600, true]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript((v) => localStorage.setItem('nca-toc-open', v), side ? '1' : '0');
    await page.goto(SONG);
    await rested(page);
    const part = side ? page.locator('#toc-drawer') : btn(page), name = `${width} ${side ? '側欄' : '目錄'}`;
    if (side) await expect(part).toHaveAttribute('open', '');
    await expect(part, name).toHaveCSS('opacity', '1');
    await uni(page).click();
    await expect(page.locator('#universe')).toHaveClass(/\bon\b/);
    await expect(part, name).toHaveCSS('opacity', '0');
    expect(await part.evaluate((e) => !!e.closest('[inert]')), name).toBe(true);
    await uni(page).click();
    await expect(page.locator('html')).not.toHaveClass(/universe-on/);
    await expect(part, name).toHaveCSS('opacity', '1');
    expect(await part.evaluate((e) => !!e.closest('[inert]')), name).toBe(false);
  }
});
test('按左上的窗回房間: 目錄跟內文一起淡出', async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto(SONG);
  await rested(page);
  await page.evaluate(() => document.querySelectorAll('script[type=speculationrules]').forEach((e) => e.remove()));
  await page.route((u) => u.pathname === '/', () => {});   // 不回: 停在離開的那一刻
  await page.locator('.sh-corner-home').dispatchEvent('click');
  await expect(page.locator('html')).toHaveClass(/gd-leave/);
  await expect(btn(page)).toHaveCSS('opacity', '0');
});
