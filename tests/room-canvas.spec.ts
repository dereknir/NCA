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
  test('圖的尺寸: 房間那幾層 960×540, 外圈 962×542, 牆上的畫 132×132, 天空每一套都有, 窗外 960×800', async ({}, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    for (const f of ['room', 'room-off', 'room-d', 'room-d-on', 'loupe', 'loupe-off', 'loupe-d', 'shippo', 'shippo-d']) expect(await size(`${f}.webp`), f).toBe('960×540');
    for (const f of ['room-edge', 'room-edge-d']) expect(await size(`${f}.webp`), f).toBe('962×542');
    for (const f of ['poster-d', 'poster-n', ...readdirSync(`${DIR}/posters`).map((f) => `posters/${f.replace(/\.webp$/, '')}`)]) expect(await size(`${f}.webp`), f).toBe('132×132');
    // x2/: 先放大成兩倍的同一套 (一格不是整數個點的螢幕用), 一張對一張
    const names = (d: string) => readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith('.webp') && !/^(x2|poster)/.test(f)).sort();
    expect(names(`${DIR}/x2`)).toEqual(names(DIR));
    for (const f of ['room', 'room-d', 'shippo-d', 'sky/a0']) expect(await size(`x2/${f}.webp`), f).toBe('1920×1080');
    for (const f of ['window-d', 'window-sash-n', 'sky/a0-out']) expect(await size(`x2/${f}.webp`), f).toBe('1920×1600');
    expect(await size('x2/room-edge.webp'), '外圈那一格不加厚').toBe('1922×1082');
    const sky = readdirSync(`${DIR}/sky`).filter((f) => f.endsWith('.webp')), inside = sky.filter((f) => !f.includes('-out'));
    expect(inside.length).toBe(77);
    for (const f of inside) expect(await size(`sky/${f}`), f).toBe('960×540');
    expect(sky.filter((f) => f.includes('-out')).length, '窗外的天空一套對一套').toBe(inside.length);
    for (const f of [...sky.filter((x) => x.includes('-out')).map((x) => `sky/${x}`), ...['d', 'h', 'k', 'n', 'sash-d', 'sash-h', 'sash-n', 'frame-d', 'frame-h', 'frame-n'].map((x) => `window-${x}.webp`)]) expect(await size(f), f).toBe('960×800');
  });

  test('三塊畫布的格數是座標的兩倍 (圖換成放大兩倍的那套時也跟著兩倍), 都畫了東西', async ({ page }) => {
    await room(page, '21:00');
    const q = await page.locator('html').evaluate((h) => h.classList.contains('rm-soft') ? 2 : 1);
    const got = await page.locator('.rm-cv').evaluateAll((cs, q) => cs.map((c) => {
      const v = (k: string) => +(c as HTMLElement).style.getPropertyValue(k), e = c as HTMLCanvasElement;
      return { name: c.className.match(/rm-(poster|cal|clock)/)![1], w: e.width / q, h: e.height / q, uw: v('--w'), uh: v('--h') };
    }), q);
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
    await page.route('**/img/room/posters/**', (r) => r.abort());
    await room(page, '21:00');
    const spare = await pixels(page, '.rm-poster');
    expect(await colours(page, '.rm-poster')).toBeGreaterThan(8);
    await page.route('**/n247i.json', (r) => r.fulfill({ status: 500, body: '' }));
    await page.reload();
    await expect(page.locator('.rm-poster')).toHaveClass(/\bon\b/);
    expect(await pixels(page, '.rm-poster')).toBe(spare);
  });

  test('每一首輪得到的歌, 牆上的畫白天、夜裡各一張, 夜裡那張比較暗, 都不是純黑純白', async ({ request }, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    const { songs } = await (await request.get('/n247i.json')).json() as { songs: { id: string; poster: string | null }[] };
    expect(songs.length).toBeGreaterThan(0);
    for (const src of new Set(songs.map((s) => s.poster))) {
      expect(src).toMatch(/^\/img\/room\/posters\/[\w-]+$/);
      const mean: number[] = [];
      for (const t of ['d', 'n']) {
        const r = await request.get(`${src}-${t}.webp`);
        expect(r.status(), `${src}-${t}`).toBe(200);
        const img = sharp(await r.body()), { width, height } = await img.metadata(), { channels } = await img.stats();
        expect(`${width}×${height}`, `${src}-${t}`).toBe('132×132');
        const v = channels.slice(0, 3);
        expect(Math.max(...v.map((c) => c.max)), `${src}-${t}: 最亮的是紙, 不是發光的白`).toBeLessThan(t === 'd' ? 248 : 185);
        expect(Math.min(...v.map((c) => c.min)), `${src}-${t}: 最黑的是墨`).toBeGreaterThan(0);
        mean.push(v.reduce((a, c) => a + c.mean, 0));
      }
      expect(mean[1], `${src}: 夜裡比白天暗`).toBeLessThan(mean[0] * .85);
    }
  });

  test('蓋掉燈和游標用的顏色, 跟圖上那一塊的底一樣 (白天、夜裡)', async ({ page }) => {
    for (const t of ['12:00', '21:00']) {
      await page.goto(`/?t=${t}`);
      const got = await page.evaluate(async () => {
        const src = getComputedStyle(document.documentElement).getPropertyValue('--rm-room').match(/url\("?([^")]+)/)![1];
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const x = c.getContext('2d')!, u = img.width / 480; x.drawImage(img, 0, 0);
        return ['.rm-led-hdd', '.rm-cursor'].map((sel) => {
          const e = document.querySelector<HTMLElement>(sel)!, p = x.getImageData(+e.style.getPropertyValue('--x') * u, +e.style.getPropertyValue('--y') * u, 1, 1).data;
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
    page.on('request', (r) => { const m = r.url().match(/\/img\/room\/(?:x2\/)?(.+)\.webp/); if (m) got.push(m[1]); });
    return got;
  };

  test('已經在房間裡: 不載窗外那幾張', async ({ page }) => {
    const got = images(page);
    await room(page, '12:00');
    await expect.poll(() => got.includes('room-d-on'), '另一盞燈的圖有先備著').toBe(true);
    await page.waitForLoadState('networkidle');
    expect(got.filter((n) => n.startsWith('window-') || n.endsWith('-out'))).toEqual([]);
  });

  test('牆上的畫: 先抓現在天色的那張, 另一張之後才抓; 天黑換一張', async ({ page }) => {
    const got = images(page), art = () => got.filter((n) => n.startsWith('poster'));
    await room(page, '12:00');
    expect(art()[0]).toMatch(/^posters\/.+-d$/);
    const name = art()[0].slice(0, -2);
    await page.clock.fastForward(3000);
    await expect.poll(art, '另一張先備著').toEqual([`${name}-d`, `${name}-n`]);
    await page.clock.fastForward('09:00:00');
    await expect(page.locator('html')).toHaveAttribute('data-rm-set', 'n');
    // 畫布上就是那張圖, 一點對一格
    await expect.poll(() => page.locator('.rm-poster').evaluate(async (c: HTMLCanvasElement, src) => {
      const i = new Image(); i.src = src; await i.decode();
      const o = document.createElement('canvas'); o.width = o.height = 132; const x = o.getContext('2d')!; x.drawImage(i, 0, 0);
      const a = x.getImageData(0, 0, 132, 132).data, z = c.width / 132, b = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let off = 0;
      for (let k = 0; k < 132 * 132; k++) { const j = ((Math.floor(k / 132) * z) * c.width + (k % 132) * z) * 4; for (let n = 0; n < 3; n++) if (Math.abs(a[k * 4 + n] - b[j + n]) > 1) off++; }
      return off;
    }, `/img/room/${name}-n.webp`), '夜裡那張').toBe(0);
    expect(new Set(art()).size, '沒有再抓別的').toBe(2);
  });

  test('開場: 窗外、窗外的天、窗扇、窗框一起先抓', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-10T21:00:00+09:00') });
    await page.goto('/');
    const pre = await page.locator('link[rel="preload"][as="image"]').evaluateAll((l) => l.map((e) => (e as HTMLLinkElement).href.split('/img/room/')[1].replace('x2/', '')));
    for (const n of ['window-n.webp', 'window-sash-n.webp', 'window-frame-n.webp']) expect(pre).toContain(n);
    expect(pre.some((n) => /^sky\/.+-out\.webp$/.test(n ?? ''))).toBe(true);
  });

  test('開場的外牆: 太陽在地平線下、天還亮的時候是沒有斜影的那張 (日出、日落前後), 房間裡照舊用白天', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', '只看挑哪幾張, 跑一次就好');
    const at = (hhmm: string) => new Date(`2026-12-10T${hhmm}:00+09:00`);   // 這天東京 6:37 日出、16:28 日落
    await page.clock.install({ time: at('16:10') });
    await page.goto('/');
    const file = (u: string) => u.match(/room\/(?:x2\/)?(.+)\.webp/)![1];
    const shown = async () => (await page.locator('html').evaluate((h) => ['out', 'sash', 'frame', 'room'].map((n) => h.style.getPropertyValue(`--rm-${n}`)))).map(file);
    expect(await shown()).toEqual(['window-d', 'window-sash-d', 'window-frame-d', 'room-d']);
    await page.clock.fastForward('30:00');   // 開著等到日落之後
    await expect.poll(shown).toEqual(['window-h', 'window-sash-h', 'window-frame-h', 'room-d']);
    const pick = async (hhmm: string) => {
      await page.clock.setFixedTime(at(hhmm));
      const u = await page.evaluate(() => { const r = (window as any).__room, { s, k } = r.now(); return r.urls(s, false, k); });
      return [u.out, u.sash, u.frame, u.room].map(file).join(' ');
    };
    const dark = 'window-sash-n window-frame-n room-off';
    expect(await pick('06:05'), '天快亮, 燈還開著').toBe(`window-k ${dark}`);
    expect(await pick('06:30'), '日出前').toBe('window-h window-sash-h window-frame-h room-d');
    expect(await pick('06:50'), '日出後').toBe('window-d window-sash-d window-frame-d room-d');
    expect(await pick('16:15'), '日落前').toBe('window-d window-sash-d window-frame-d room-d');
    expect(await pick('16:35'), '日落後').toBe('window-h window-sash-h window-frame-h room-d');
    expect(await pick('17:05'), '天剛黑').toBe(`window-k ${dark}`);
    expect(await pick('21:00')).toBe(`window-n ${dark}`);
  });

  test('開場那扇窗有一層淡淡的玻璃, 看得到後面的房間', async ({}, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    for (const f of ['window-sash-d', 'window-sash-h', 'window-sash-n']) {
      const { data, info: i } = await sharp(`${DIR}/${f}.webp`).raw().toBuffer({ resolveWithObject: true });
      // 上下兩塊玻璃的範圍 (窗扇的圖上, 480×400 的單位)
      for (const [x0, y0, x1, y1] of [[170, 154, 239, 198], [170, 200, 239, 245]]) {
        let lo = 255, hi = 0;
        for (let y = y0 * 2; y < y1 * 2; y++) for (let x = x0 * 2; x < x1 * 2; x++) { const a = data[(y * i.width + x) * 4 + 3]; lo = Math.min(lo, a); hi = Math.max(hi, a); }
        expect(lo, `${f}: 整塊都有`).toBeGreaterThan(0);
        expect(hi / 255, `${f}: 不擋住裡面`).toBeLessThan(.36);
      }
    }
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

test('一格不是整數個點的螢幕用先放大兩倍的圖, 視窗大小變了跟著換', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '自己設螢幕大小, 跑一次就好');
  await room(page, '12:00');   // 1440×900: 一格 1.5 點
  const look = () => page.evaluate(() => {
    const h = document.documentElement, bg = getComputedStyle(document.querySelector('.rm-bg')!);
    return { x2: h.style.getPropertyValue('--rm-room').includes('/x2/'), render: bg.imageRendering, poster: document.querySelector<HTMLCanvasElement>('.rm-poster')!.width };
  });
  const soft = { x2: true, render: 'auto', poster: 264 }, sharp = { x2: false, render: 'pixelated', poster: 132 };
  expect(await look()).toEqual(soft);
  await page.setViewportSize({ width: 1920, height: 1136 });   // 一格 2 點
  await expect.poll(look).toEqual(sharp);
  for (const c of ['.rm-poster', '.rm-cal', '.rm-clock']) expect(await colours(page, c), `${c} 換大小之後有重畫`).toBeGreaterThan(3);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(look).toEqual(soft);
});

test('一格不是整數個點時, 每一格畫出來一樣寬', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '自己設螢幕大小, 跑一次就好');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await room(page, '12:00');
  // 地板那一塊 (沒有會動的東西): 螢幕上的 3×3 點 = 圖上的 2×2 格, 照面積平均
  const at = { x: 330, y: 780, w: 300, h: 60 }, top = (900 - 810) / 2;
  const shot = await sharp(await page.screenshot({ clip: { x: at.x, y: at.y, width: at.w, height: at.h } })).removeAlpha().raw().toBuffer();
  const src = await sharp(`${DIR}/room-d.webp`).removeAlpha().extract({ left: at.x / 1.5, top: (at.y - top) / 1.5, width: at.w / 1.5, height: at.h / 1.5 }).raw().toBuffer();
  const W = at.w / 1.5, part = [[[0, 1]], [[0, .5], [1, .5]], [[1, 1]]];   // 三點裡的第幾點 = 哪幾格各佔多少
  let sum = 0;
  for (let y = 0; y < at.h; y++) for (let x = 0; x < at.w; x++) for (let c = 0; c < 3; c++) {
    let want = 0;
    for (const [j, wy] of part[y % 3]) for (const [i, wx] of part[x % 3]) want += wy * wx * src[((Math.floor(y / 3) * 2 + j) * W + Math.floor(x / 3) * 2 + i) * 3 + c];
    sum += Math.abs(want - shot[(y * at.w + x) * 3 + c]);
  }
  expect(sum / shot.length, '跟平均縮小的差 (0–255)').toBeLessThan(2);
});
