import { test, expect, type Page } from '@playwright/test';
import { readdirSync } from 'node:fs';
import sharp from 'sharp';

// 首頁房間: 圖是 960×540, 座標用 480×270 的單位寫, 一個單位兩格。
// 海報、月曆、鬧鐘是 room.js 畫在 canvas 上的, 格子要跟圖一樣大; 圖上那三塊只有乾淨的底, 沒畫出來就是空白的。
const DIR = 'public/img/room';
const size = async (f: string) => { const { width, height } = await sharp(`${DIR}/${f}`).metadata(); return `${width}×${height}`; };

async function room(page: Page, hhmm: string) {
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });   // 直接在房間裡
  await page.clock.install({ time: new Date(`2026-12-10T${hhmm}:00+09:00`) });
  await page.goto('/');
  for (const c of ['.rm-poster', '.rm-cal', '.rm-clock']) await expect(page.locator(c), c).toHaveClass(/\bon\b/);
}
const pixels = (page: Page, sel: string) => page.locator(sel).evaluate((c: HTMLCanvasElement) => c.toDataURL());
// 畫了幾種顏色 (空白的只有一種)
const colours = (page: Page, sel: string) => page.locator(sel).evaluate((c: HTMLCanvasElement) =>
  new Set(new Uint32Array(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.buffer)).size);

test.describe('首頁房間的圖和畫布', () => {
  test('圖的尺寸: 房間那幾層 960×540, 外圈 962×542, 備用海報 132×132, 天空每一套都有, 窗外 960×800', async ({}, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    for (const f of ['room', 'room-off', 'room-d', 'room-d-on', 'loupe', 'loupe-off', 'loupe-d', 'shippo', 'shippo-d']) expect(await size(`${f}.webp`), f).toBe('960×540');
    for (const f of ['room-edge', 'room-edge-d']) expect(await size(`${f}.webp`), f).toBe('962×542');
    expect(await size('poster.webp')).toBe('132×132');
    const sky = readdirSync(`${DIR}/sky`).filter((f) => f.endsWith('.webp')), inside = sky.filter((f) => !f.includes('-out'));
    expect(inside.length).toBe(77);
    for (const f of inside) expect(await size(`sky/${f}`), f).toBe('960×540');
    expect(sky.filter((f) => f.includes('-out')).length, '窗外的天空一套對一套').toBe(inside.length);
    for (const f of [...sky.filter((x) => x.includes('-out')).map((x) => `sky/${x}`), ...['d', 'k', 'n', 'sash-d', 'sash-n', 'frame-d', 'frame-n'].map((x) => `window-${x}.webp`)]) expect(await size(f), f).toBe('960×800');
  });

  test('三塊畫布的格數是座標的兩倍, 都畫了東西', async ({ page }) => {
    await room(page, '21:00');
    const got = await page.locator('.rm-cv').evaluateAll((cs) => cs.map((c) => {
      const v = (k: string) => +(c as HTMLElement).style.getPropertyValue(k), e = c as HTMLCanvasElement;
      return { name: c.className.match(/rm-(poster|cal|clock)/)![1], w: e.width, h: e.height, uw: v('--w'), uh: v('--h') };
    }));
    expect(got).toEqual([{ name: 'poster', w: 132, h: 132, uw: 66, uh: 66 }, { name: 'cal', w: 88, h: 108, uw: 44, uh: 54 }, { name: 'clock', w: 50, h: 16, uw: 25, uh: 8 }]);
    for (const c of ['.rm-poster', '.rm-cal', '.rm-clock']) expect(await colours(page, c), c).toBeGreaterThan(3);
  });

  test('天黑之後海報和月曆換一套顏色重畫, 鬧鐘跟著走', async ({ page }) => {
    await room(page, '12:00');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-rm-set', 'd');
    const [poster, cal, clock] = [await pixels(page, '.rm-poster'), await pixels(page, '.rm-cal'), await pixels(page, '.rm-clock')];
    await page.clock.fastForward('09:00:00');
    await expect(html).toHaveAttribute('data-rm-set', 'n');
    await expect.poll(() => pixels(page, '.rm-poster'), '海報').not.toBe(poster);
    await expect.poll(() => pixels(page, '.rm-cal'), '月曆').not.toBe(cal);
    await expect.poll(() => pixels(page, '.rm-clock'), '鬧鐘').not.toBe(clock);
  });

  test('封面或資料載不到: 海報改貼備用的那張', async ({ page }) => {
    await page.route('**/covers/w132/**', (r) => r.abort());
    await room(page, '21:00');
    const spare = await pixels(page, '.rm-poster');
    expect(await colours(page, '.rm-poster')).toBeGreaterThan(8);
    await page.route('**/n247i.json', (r) => r.fulfill({ status: 500, body: '' }));
    await page.reload();
    await expect(page.locator('.rm-poster')).toHaveClass(/\bon\b/);
    expect(await pixels(page, '.rm-poster')).toBe(spare);
  });

  test('蓋掉燈和游標用的顏色, 跟圖上那一塊的底一樣 (白天、夜裡)', async ({ page }) => {
    for (const t of ['12:00', '21:00']) {
      await page.goto(`/?t=${t}`);
      const got = await page.evaluate(async () => {
        const src = getComputedStyle(document.documentElement).getPropertyValue('--rm-room').match(/url\("?([^")]+)/)![1];
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const x = c.getContext('2d')!; x.drawImage(img, 0, 0);
        return ['.rm-led-hdd', '.rm-cursor'].map((sel) => {
          const e = document.querySelector<HTMLElement>(sel)!, p = x.getImageData(+e.style.getPropertyValue('--x') * 2, +e.style.getPropertyValue('--y') * 2, 1, 1).data;
          return [sel, getComputedStyle(e).backgroundColor, `rgb(${p[0]}, ${p[1]}, ${p[2]})`];
        });
      });
      for (const [sel, css, png] of got) expect(css, `${t} ${sel}`).toBe(png);
    }
  });
});

test.describe('首頁房間的圖只載用得到的', () => {
  const images = (page: Page) => {
    const got: string[] = [];
    page.on('request', (r) => { const m = r.url().match(/\/img\/room\/(.+)\.webp/); if (m) got.push(m[1]); });
    return got;
  };

  test('已經在房間裡: 不載窗外那幾張', async ({ page }) => {
    const got = images(page);
    await room(page, '12:00');
    await expect.poll(() => got.includes('room-d-on'), '另一盞燈的圖有先備著').toBe(true);
    await page.waitForLoadState('networkidle');
    expect(got.filter((n) => n.startsWith('window-') || n.endsWith('-out'))).toEqual([]);
  });

  test('開場: 窗外、窗外的天、窗扇、窗框一起先抓', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-10T21:00:00+09:00') });
    await page.goto('/');
    const pre = await page.locator('link[rel="preload"][as="image"]').evaluateAll((l) => l.map((e) => (e as HTMLLinkElement).href.split('/img/room/')[1]));
    for (const n of ['window-n.webp', 'window-sash-n.webp', 'window-frame-n.webp']) expect(pre).toContain(n);
    expect(pre.some((n) => /^sky\/.+-out\.webp$/.test(n ?? ''))).toBe(true);
  });
});

test('直的螢幕: 左右滑的提示進房間後還在, 真的滑過才拿掉', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '橫的螢幕沒有這個提示');
  await room(page, '12:00');
  const hint = page.locator('.rm-swipe'), pan = page.locator('.rm-pan');
  expect(await pan.evaluate((e) => e.scrollLeft), '一開始停在手機那邊').toBeGreaterThan(0);
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  await expect(hint).toHaveCount(1);
  await pan.evaluate((e) => { e.scrollLeft -= 60; });
  await expect(hint).toHaveCount(0);
});
