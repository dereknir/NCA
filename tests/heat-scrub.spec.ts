import { test, expect, type Page } from '@playwright/test';

// 歌詞頁「現場熱度」: 手機上一根只有幾 px, 手指按住左右拖選句 (手指正下方那根), 放開跳到那句、打開小卡。
// 用 CDP 送真的觸控事件 (Playwright 的 touchscreen 只有 tap)。
const SONG = '/translations/nishina-wawon/';

// 手指的接觸面。不給的話 CDP 預設半徑 1px (直徑 2px, 比真的指尖細很多)。
// 瀏覽器把「點一下」算在按下去那根上, 條件是按下的位置還在「放開的位置 ± 半個接觸面」裡面; 2px 的接觸面動 3px 就出界,
// 改用放開的位置重新找最近的 (剛好在兩根中間 → 變成隔壁那根)。Linux 的 Chromium 會自動墊到 25px, macOS 不墊,
// 所以「只動一點點」那條只在 macOS 上失敗。這裡直接給 25px (Android Chrome 是 20–32px), 哪裡跑都一樣
const FINGER = { radiusX: 12.5, radiusY: 12.5 };

// 同一根手指的 start / move / end 要用同一個 CDP session
const sessions = new WeakMap<Page, import('@playwright/test').CDPSession>();
async function touch(page: Page, type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) {
  let cdp = sessions.get(page);
  if (!cdp) { cdp = await page.context().newCDPSession(page); sessions.set(page, cdp); }
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, ...FINGER }] });
}

async function bars(page: Page) {
  return page.evaluate(() => {
    const head = document.querySelector<HTMLElement>('[data-ll-head]')!;
    head.scrollIntoView({ block: 'center' });
    return [...head.querySelectorAll<HTMLButtonElement>('.wv-b')].map((b) => {
      const r = b.getBoundingClientRect();
      return { i: +b.dataset.i!, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, none: b.disabled };
    });
  });
}

test.describe('現場熱度: 手指左右拖選句', () => {
  test.skip(({ isMobile }) => !isMobile, '只測手機 (觸控)');

  test('拖到第 n 根, 上面顯示第 n 句; 放開打開的就是第 n 句', async ({ page }) => {
    await page.goto(SONG);
    const bs = await bars(page);
    const live = bs.filter((b) => !b.none);
    expect(live.length).toBeGreaterThan(6);
    expect(live[0].w).toBeLessThan(24);   // 一根真的小於手指 (所以才需要拖)
    const from = live[1], to = live[live.length - 3];
    await touch(page, 'touchStart', from.x, from.y);
    // 一步一步拖過去 (每步 ≤ 4px), 中途每一步選到的都是手指正下方那根
    const steps = Math.ceil(Math.abs(to.x - from.x) / 4);
    for (let k = 1; k <= steps; k++) {
      const x = from.x + ((to.x - from.x) * k) / steps;
      await touch(page, 'touchMove', x, from.y);
    }
    // pointermove 跟畫面更新對齊, 最後一步可能晚一格才到
    await expect.poll(() => page.evaluate(() => Number(document.querySelector<HTMLElement>('[data-ll-head] .wv-b.pick')?.dataset.i))).toBe(to.i);
    const lab = page.locator('[data-ll-pick]');
    await expect(lab).toBeVisible();
    await expect(lab.locator('b')).toContainText(`第 ${to.i + 1} 句`);
    const ja = await page.evaluate((i) => document.querySelectorAll('[data-song-content] .lyrics-line')[i]?.querySelector('.ja')?.textContent?.replace(/\s+/g, ' ').trim(), to.i);
    await expect(lab.locator('span')).toHaveText(ja!);

    await touch(page, 'touchEnd');
    await expect(lab).toBeHidden();
    const pop = page.locator('[data-ll-pop]');
    await expect(pop).toBeVisible();
    await expect(pop.locator('.ll-q [lang=ja]')).toHaveText(ja!);
    await expect(page.locator('[data-ll-head] .wv-b.pick')).toHaveCount(0);
  });

  test('手指停在空的根上: 選最近有短片的那根', async ({ page }) => {
    await page.goto(SONG);
    const bs = await bars(page);
    const k = bs.findIndex((b, j) => b.none && j > 1);
    test.skip(k < 0, '這首沒有空的根');
    const start = bs.find((b) => !b.none)!;
    await touch(page, 'touchStart', start.x, start.y);
    await touch(page, 'touchMove', start.x + 8, start.y);
    await touch(page, 'touchMove', bs[k].x, start.y);
    const nearest = bs.filter((b) => !b.none).sort((a, b) => Math.abs(a.x - bs[k].x) - Math.abs(b.x - bs[k].x))[0];
    await expect.poll(() => page.evaluate(() => Number(document.querySelector<HTMLElement>('[data-ll-head] .wv-b.pick')?.dataset.i))).toBe(nearest.i);
    await touch(page, 'touchEnd');
    await expect(page.locator('[data-ll-pop]')).toBeVisible();
  });

  test('只動一點點 (< 6px) 還是當成點一下, 小卡只開一次、是點到的那句', async ({ page }) => {
    await page.goto(SONG);
    const bs = (await bars(page)).filter((b) => !b.none);
    const b = bs[2];
    await touch(page, 'touchStart', b.x, b.y);
    await touch(page, 'touchMove', b.x + 3, b.y);
    await touch(page, 'touchEnd');
    await expect(page.locator('[data-ll-pick]')).toBeHidden();
    const pop = page.locator('[data-ll-pop]');
    await expect(pop).toBeVisible();
    const ja = await page.evaluate((i) => document.querySelectorAll('[data-song-content] .lyrics-line')[i]?.querySelector('.ja')?.textContent?.replace(/\s+/g, ' ').trim(), b.i);
    await expect(pop.locator('.ll-q [lang=ja]')).toHaveText(ja!);
  });

  test('聲波可以橫向拖 (touch-action: pan-y pinch-zoom), 兩指照樣能縮放', async ({ page }) => {
    await page.goto(SONG);
    const ta = await page.evaluate(() => getComputedStyle(document.querySelector('[data-ll-head] .wv')!).touchAction);
    expect(ta).toBe('pan-y pinch-zoom');
  });
});
