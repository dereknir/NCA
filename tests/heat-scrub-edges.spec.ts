import { test, expect, type Page } from '@playwright/test';
// N46 審查補的邊角: 拖完補發的 click、拖完馬上點別根、直的拖捲頁、紙張模式看得出選中、滑鼠拖不選句
const SONG = '/translations/nishina-wawon/';
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0, timestamp?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }], timestamp });
}
async function liveBars(page: Page, block: ScrollLogicalPosition = 'center') {
  return page.evaluate((block) => {
    const head = document.querySelector<HTMLElement>('[data-ll-head]')!;
    head.scrollIntoView({ block });
    return [...head.querySelectorAll<HTMLButtonElement>('.wv-b:not(:disabled)')].map((b) => {
      const r = b.getBoundingClientRect(); return { i: +b.dataset.i!, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  }, block);
}
const popJa = (page: Page) => page.locator('[data-ll-pop] .ll-q [lang=ja]');
const lineJa = (page: Page, i: number) => page.evaluate((i) => document.querySelectorAll('[data-song-content] .lyrics-line')[i]?.querySelector('.ja')?.textContent?.replace(/\s+/g, ' ').trim(), i);

test.describe('現場熱度: 拖曳的邊角', () => {
  test.skip(({ isMobile }) => !isMobile, '只測手機 (觸控)');

  test('小幅拖 (在點擊容許範圍內) 放開: 補發的 click 不會落到捲過去之後的歌詞上', async ({ page }) => {
    await page.goto(SONG);
    const touch = await finger(page);
    for (const k of [2, 5, 8, 11, 14]) {
      const b = (await liveBars(page))[k];
      await page.evaluate(() => { (window as any).__leak = 0; document.addEventListener('click', () => { (window as any).__leak++; }, { once: true }); });
      await touch('touchStart', b.x, b.y); await touch('touchMove', b.x + 9, b.y);
      const pickedNow = () => page.evaluate(() => Number(document.querySelector<HTMLElement>('[data-ll-head] .wv-b.pick')?.dataset.i ?? -1));
      await expect.poll(pickedNow).toBeGreaterThanOrEqual(0);
      const picked = await pickedNow();
      await touch('touchEnd');
      await expect(popJa(page)).toHaveText((await lineJa(page, picked))!);
      expect(await page.evaluate(() => (window as any).__leak), `bar ${b.i}`).toBe(0);
      await expect(page.locator('.wcard:not([hidden])')).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
  });

  test('拖完馬上點另一根: 不會被吃掉', async ({ page }) => {
    await page.goto(SONG);
    const touch = await finger(page);
    const bs = await liveBars(page);
    await touch('touchStart', bs[6].x, bs[6].y);
    for (let k = 1; k <= 8; k++) await touch('touchMove', bs[6].x + (bs[0].x - bs[6].x) * k / 8, bs[6].y);
    await touch('touchEnd');
    await expect(popJa(page)).toHaveText((await lineJa(page, bs[0].i))!);
    const now = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-ll-head] .wv-b:not(:disabled)')].map((b) => { const r = b.getBoundingClientRect(); return { i: +b.dataset.i!, x: r.left + r.width / 2, y: r.top + r.height / 2 }; }));
    expect(now[4].y).toBeGreaterThan(0);   // 聲波還在畫面上
    await page.touchscreen.tap(now[4].x, now[4].y);
    await expect(popJa(page)).toHaveText((await lineJa(page, now[4].i))!);
  });

  // 手指剛放開又點 (約 0.1 秒內), 瀏覽器有時候只送按下和放開, 不補 click
  test('點了但瀏覽器沒有補 click: 照樣跳到手指點的那根, 只跳一次', async ({ page }) => {
    await page.goto(SONG);
    await page.evaluate(() => { (window as any).__no = true; addEventListener('click', (e) => { if ((window as any).__no) e.stopImmediatePropagation(); }, true); });
    const [, , , b] = await liveBars(page);
    await page.touchscreen.tap(b.x, b.y);
    await expect(popJa(page)).toHaveText((await lineJa(page, b.i))!);
    // 平常有 click 的: 照舊, 不會再跳第二次 (再跳一次焦點會回到小卡的第一顆)
    await page.evaluate(() => { (window as any).__no = false; });
    await page.keyboard.press('Escape');      // 手機的小卡是底部抽屜, 開著會蓋到聲波
    const c = (await liveBars(page))[5];
    await page.touchscreen.tap(c.x, c.y);
    await expect(popJa(page)).toHaveText((await lineJa(page, c.i))!);
    await page.locator('[data-ll-pop] [data-p=close]').focus();
    await page.waitForTimeout(150);
    await expect(page.locator('[data-ll-pop] [data-p=close]')).toBeFocused();
  });

  // 甩出去還在滑的時候按一下, 瀏覽器只當成停住, 不送 click: 不能當成點了那一根
  test('頁面還在滑, 用手指按在聲波上停住: 停在那裡, 不跳到那句、不打開小卡', async ({ page }) => {
    await page.goto(SONG);
    const touch = await finger(page), wave = () => page.evaluate(() => { const r = document.querySelector('[data-ll-head] .wv')!.getBoundingClientRect(); return { x: r.left + r.width * .6, y: r.top + 8, at: scrollY }; });
    await page.evaluate(() => {
      const w = window as any; w.__tap = []; for (const k of ['pointerup', 'click']) addEventListener(k, (e) => w.__tap.push(`${k} ${!!(e.target as Element).closest('[data-ll-head] .wv')}`), true);
      scrollTo(0, document.querySelector('[data-ll-head] .wv')!.getBoundingClientRect().top + scrollY - 860);
    });
    // 每一下帶自己的時間 (隔 30ms): 照送到的時間算的話, 機器忙的時候會擠在一起或隔太久, 瀏覽器算不出甩的速度, 頁面就不會滑
    let y = 700, t = Date.now() / 1000; await touch('touchStart', 195, y, t);
    for (let i = 0; i < 8; i++) { await touch('touchMove', 195, y -= 35, t += .03); await page.waitForTimeout(16); }
    await touch('touchEnd', 0, 0, t + .005); await page.waitForTimeout(160);
    const a = await wave(); await touch('touchStart', a.x, a.y); await page.waitForTimeout(40);   // 量完到按下去之間聲波還在往上移, 所以按靠上緣的地方
    const held = (await wave()).at; await touch('touchEnd');
    expect(held, '按下去的時候還在滑 (不然這個測試沒測到東西)').toBeGreaterThan(a.at);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as any).__tap), '手指在聲波上放開, 瀏覽器沒有送 click').toEqual(['pointerup true']);
    expect((await wave()).at).toBe(held);
    await expect(page.locator('[data-ll-pop]')).toBeHidden();
  });

  test('直的拖: 照樣捲頁, 沒有選句、沒有標籤、沒有打開小卡', async ({ page }) => {
    await page.goto(SONG);
    const touch = await finger(page);
    const b = (await liveBars(page))[5];
    const y0 = await page.evaluate(() => scrollY);
    await touch('touchStart', b.x, b.y);
    for (let k = 1; k <= 10; k++) await touch('touchMove', b.x + k, b.y - k * 12);
    await touch('touchEnd');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y0 + 40);
    await expect(page.locator('[data-ll-head] .wv-b.pick')).toHaveCount(0);
    await expect(page.locator('[data-ll-pick]')).toBeHidden();
    await expect(page.locator('[data-ll-pop]')).toBeHidden();
  });

  test('紙本: 選到的那根看得出來', async ({ page }) => {
    await page.goto(SONG);
    await page.evaluate(() => { document.documentElement.dataset.paper = 'on'; });
    const touch = await finger(page);
    const bs = await liveBars(page);
    await touch('touchStart', bs[2].x, bs[2].y);
    for (let k = 1; k <= 6; k++) await touch('touchMove', bs[2].x + (bs[10].x - bs[2].x) * k / 6, bs[2].y);
    const c = await page.evaluate(() => {
      const p = document.querySelector('[data-ll-head] .wv-b.pick')!, o = p.nextElementSibling!.matches('.none') ? p.previousElementSibling! : p.nextElementSibling!;
      return [getComputedStyle(p.querySelector('.l')!).backgroundColor, getComputedStyle(o.querySelector('.l')!).backgroundColor, getComputedStyle(document.querySelector('[data-ll-pick] b')!).color];
    });
    expect(c[0]).not.toBe(c[1]);
    expect(c[2]).not.toBe('rgb(232, 201, 74)');   // 淡金字在米色紙上 1.6:1
    await touch('touchEnd');
  });
});

test('桌機: 滑鼠按住拖不會選句, 點一下照舊', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.goto(SONG);
  const bs = await liveBars(page);
  await page.mouse.move(bs[2].x, bs[2].y); await page.mouse.down();
  await page.mouse.move(bs[12].x, bs[2].y, { steps: 10 });
  await expect(page.locator('[data-ll-head] .wv-b.pick')).toHaveCount(0);
  await expect(page.locator('[data-ll-pick]')).toBeHidden();
  await page.mouse.up();
  await page.keyboard.press('Escape');
  const again = await liveBars(page);
  await page.mouse.click(again[3].x, again[3].y);
  await expect(popJa(page)).toHaveText((await lineJa(page, again[3].i))!);
});
