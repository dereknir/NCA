import { test, expect, type Page } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import sharp from 'sharp';

// 首頁房間: 圖是 960×540, 座標用 480×270 的單位寫, 一個單位兩格。
// 海報、月曆、鬧鐘是 room.js 畫在 canvas 上的, 格子要跟圖一樣大; 圖上那三塊只有乾淨的底, 沒畫出來就是空白的。
const DIR = 'public/img/room';
const size = async (f: string) => { const { width, height } = await sharp(`${DIR}/${f}`).metadata(); return `${width}×${height}`; };

// 這天東京 6:37 日出、16:28 日落。白天 d、薄明 h (太陽在地平線下、天還亮)、傍晚 k (天剛黑)、晚上 n 各挑一個時刻
const at = (hhmm: string) => new Date(`2026-12-10T${hhmm}:00+09:00`);
const LIGHTS = [['d', '12:00'], ['h', '16:40'], ['k', '17:00'], ['n', '21:00']] as const;

async function room(page: Page, hhmm: string) {
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });   // 直接在房間裡
  await page.clock.install({ time: at(hhmm) });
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
    const layers = ['room', 'room-off', 'loupe', 'loupe-off', 'shippo', 'room-d', 'room-d-on', 'loupe-d', 'shippo-d',
      ...['h', 'k'].flatMap((s) => [`room-${s}`, `room-${s}-on`, `loupe-${s}`, `loupe-${s}-on`, `shippo-${s}`]), ...['d', 'h', 'k', 'n'].map((s) => `city-${s}`)], edges = ['room-edge', 'room-edge-d', 'room-edge-h', 'room-edge-k'];
    for (const f of layers) expect(await size(`${f}.webp`), f).toBe('960×540');
    for (const f of edges) expect(await size(`${f}.webp`), f).toBe('962×542');
    for (const f of ['poster-d', 'poster-n', ...readdirSync(`${DIR}/posters`).map((f) => `posters/${f.replace(/\.webp$/, '')}`)]) expect(await size(`${f}.webp`), f).toBe('132×132');
    // x2/: 先放大成兩倍的同一套 (一格不是整數個點的螢幕用), 一張對一張
    const names = (d: string) => readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith('.webp') && !/^(x2|poster|win\/)/.test(f)).sort();
    expect(names(`${DIR}/x2`)).toEqual(names(DIR));
    for (const f of [...layers, 'sky/a0']) expect(await size(`x2/${f}.webp`), f).toBe('1920×1080');
    for (const f of ['window-d', 'window-sash-n', 'sky/a0-out']) expect(await size(`x2/${f}.webp`), f).toBe('1920×1600');
    for (const f of edges) expect(await size(`x2/${f}.webp`), `${f}: 外圈那一格不加厚`).toBe('1922×1082');
    const sky = readdirSync(`${DIR}/sky`).filter((f) => f.endsWith('.webp')), inside = sky.filter((f) => !f.includes('-out'));
    expect(inside.length).toBe(77);
    for (const f of inside) expect(await size(`sky/${f}`), f).toBe('960×540');
    expect(sky.filter((f) => f.includes('-out')).length, '窗外的天空一套對一套').toBe(inside.length);
    for (const f of [...sky.filter((x) => x.includes('-out')).map((x) => `sky/${x}`), ...['d', 'h', 'k', 'n', 'sash-d', 'sash-h', 'sash-n', 'frame-d', 'frame-h', 'frame-n'].map((x) => `window-${x}.webp`)]) expect(await size(f), f).toBe('960×800');
  });

  test('放大兩倍的那套就是原圖, 每一格變四格', async ({}, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    const read = async (f: string) => {
      const { data, info: i } = await sharp(`${DIR}/${f}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { px: new Uint32Array(new Uint8Array(data).buffer), w: i.width, h: i.height };
    };
    const files = readdirSync(DIR).filter((f) => /^(room|loupe|shippo|city|window)[\w-]*\.webp$/.test(f));
    expect(files.length).toBeGreaterThan(30);
    for (const f of files) {
      const [a, b] = await Promise.all([read(f), read(`x2/${f}`)]), ring = +f.startsWith('room-edge');   // 外圈那一格不加厚
      let off = 0;
      for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
        const p = a.px[((y + ring) >> 1) * a.w + ((x + ring) >> 1)], q = b.px[y * b.w + x];
        if (p !== q && (p >>> 24 || q >>> 24)) off++;   // 全透明的格子不看顏色
      }
      expect(off, `x2/${f} 跟原圖不同的格數`).toBe(0);
    }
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

  test('蓋掉燈和游標用的顏色, 跟圖上那一塊的底一樣 (四種光)', async ({ page }) => {
    for (const [set, t] of LIGHTS) {
      await page.clock.setFixedTime(at(t));
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-rm-set', set);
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

  test('牆上的畫: 到傍晚都是白天那張, 入夜才抓夜裡那張, 抓到了跟房間一起換', async ({ page }) => {
    const got = images(page), art = () => got.filter((n) => n.startsWith('poster')), html = page.locator('html');
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route(/\/posters\/.+-n\.webp/, async (r) => { await held; await r.continue(); });
    await room(page, '12:00');
    expect(art()).toEqual([expect.stringMatching(/^posters\/.+-d$/)]);
    const name = art()[0].slice(0, -2);
    await page.clock.fastForward('05:00:00');
    await expect(html).toHaveAttribute('data-rm-set', 'k');
    await page.waitForLoadState('networkidle');
    expect(art(), '傍晚用白天那張壓暗, 不必另外抓').toEqual([`${name}-d`]);
    await page.clock.fastForward('04:00:00');
    await expect.poll(() => got.includes(`${name}-n`) && got.includes('room')).toBe(true);
    await page.waitForTimeout(300);
    await expect(html, '夜裡那張還沒到, 房間先不換').toHaveAttribute('data-rm-set', 'k');
    release();
    await expect(html).toHaveAttribute('data-rm-set', 'n');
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

  test('開場的外牆和裡面的房間是同一種光, 一起換 (日出、日落前後)', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', '只看挑哪幾張, 跑一次就好');
    await page.clock.install({ time: at('16:10') });
    await page.goto('/');
    const file = (u: string) => u.match(/room\/(?:x2\/)?(.+)\.webp/)![1];
    const shown = async () => (await page.locator('html').evaluate((h) => ['out', 'sash', 'frame', 'room'].map((n) => h.style.getPropertyValue(`--rm-${n}`)))).map(file);
    expect(await shown()).toEqual(['window-d', 'window-sash-d', 'window-frame-d', 'room-d']);
    await page.clock.fastForward('30:00');   // 開著等到日落之後
    await expect.poll(shown).toEqual(['window-h', 'window-sash-h', 'window-frame-h', 'room-h']);
    const pick = async (hhmm: string) => {
      await page.clock.setFixedTime(at(hhmm));
      const u = await page.evaluate(() => { const r = (window as any).__room, { s, k } = r.now(); return r.urls(s, false, k); });
      return [u.out, u.sash, u.frame, u.room].map(file).join(' ');
    };
    const dark = 'window-sash-n window-frame-n';
    expect(await pick('06:05'), '天快亮, 燈還開著').toBe(`window-k ${dark} room-k`);
    expect(await pick('06:30'), '日出前').toBe('window-h window-sash-h window-frame-h room-h');
    expect(await pick('06:50'), '日出後').toBe('window-d window-sash-d window-frame-d room-d');
    expect(await pick('16:15'), '日落前').toBe('window-d window-sash-d window-frame-d room-d');
    expect(await pick('16:35'), '日落後').toBe('window-h window-sash-h window-frame-h room-h');
    expect(await pick('17:05'), '天剛黑').toBe(`window-k ${dark} room-k`);
    expect(await pick('21:00')).toBe(`window-n ${dark} room-off`);
  });

  test('開場那扇窗有一層淡淡的玻璃, 看得到後面的房間', async ({}, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    for (const f of ['window-sash-d', 'window-sash-h', 'window-sash-n']) {
      const { data, info: i } = await sharp(`${DIR}/${f}.webp`).raw().toBuffer({ resolveWithObject: true });
      // 一整片玻璃的範圍 (窗扇的圖上, 480×400 的單位), 中間沒有框
      for (const [x0, y0, x1, y1] of [[170, 154, 312, 245]]) {
        let lo = 255, hi = 0;
        for (let y = y0 * 2; y < y1 * 2; y++) for (let x = x0 * 2; x < x1 * 2; x++) { const a = data[(y * i.width + x) * 4 + 3]; lo = Math.min(lo, a); hi = Math.max(hi, a); }
        expect(lo, `${f}: 整塊都有`).toBeGreaterThan(0);
        expect(hi / 255, `${f}: 不擋住裡面`).toBeLessThan(.36);
      }
    }
  });
});

test.describe('窗是一整片玻璃', () => {
  const read = async (f: string) => { const { data, info } = await sharp(`${DIR}/${f}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { a: (x: number, y: number) => data[(y * info.width + x) * 4 + 3], data, w: info.width }; };
  const ROOMS = ['room', 'room-off', 'room-d', 'room-d-on', 'room-h', 'room-h-on', 'room-k', 'room-k-on'];

  test('房間的圖: 直的橫的內框都沒有, 只有望遠鏡、窗簾擋在前面', async ({}, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    for (const f of ROOMS) {
      const { a } = await read(f);
      let solid = 0;
      for (let y = 40; y < 180; y++) for (let x = 310; x < 650; x++) if (a(x, y)) solid++;   // 玻璃上面七成: 窗簾以內、望遠鏡以上
      expect(solid, `${f}: 玻璃上還有東西的格數`).toBe(0);
    }
  });

  test('窗外原本那排大樓自己一層, 四種光各一張, 墊在房間後面、天空前面', async ({ page }, info) => {
    const { a } = await read('city-d');
    expect(a(620, 236), '大樓').toBe(255);
    expect(a(620, 60), '天空那塊是空的').toBe(0);
    for (const [set, t] of LIGHTS) {
      if (info.project.name !== 'desktop' && set !== 'n') continue;
      await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
      await page.clock.setFixedTime(at(t));
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-rm-set', set);
      const urls = (await page.locator('.rm-stage').evaluate((st) => ['.rm-bg', '.rm-back'].map((q) => getComputedStyle(st.querySelector(q)!).backgroundImage).join())).match(/room\/(?:x2\/)?[\w/-]+\.webp/g)!.map((u) => u.replace(/^room\/(x2\/)?|\.webp$/g, ''));
      expect(urls.length).toBe(3);
      expect(urls[0]).toMatch(/^room/); expect(urls[1]).toBe(`city-${set}`); expect(urls[2]).toMatch(/^sky\//);
    }
  });

  test('開場的窗: 一扇, 中間沒有框; 拉開的那一截收進牆裡, 不會跑到牆上', async ({ page }) => {
    const { a } = await read('window-sash-n');
    for (const [x, y] of [[480, 398], [480, 320], [400, 398], [560, 398]]) expect(a(x, y), `${x},${y} 是玻璃`).toBeLessThan(.36 * 255);
    await page.clock.install({ time: at('12:00') });
    await page.goto('/');
    const cut = await page.locator('.rm-ol-slide').evaluate((e) => { const m = getComputedStyle(e).clipPath.match(/inset\(0px ([\d.]+)%/); return m && 480 * (1 - +m[1] / 100); });
    expect(cut, '裁在右邊窗框 (314–319) 的後面').toBeGreaterThan(314);
    expect(cut).toBeLessThan(319);
  });
});

test.describe('房間的四種光: 白天、薄明、傍晚、晚上', () => {
  // [關燈, 開燈] 的房間、放大鏡; しっぽ和外圈不分檯燈
  const USE = {
    d: { room: ['room-d', 'room-d-on'], loupe: ['loupe-d', 'loupe-d'], shippo: 'shippo-d', edge: 'room-edge-d' },
    h: { room: ['room-h', 'room-h-on'], loupe: ['loupe-h', 'loupe-h-on'], shippo: 'shippo-h', edge: 'room-edge-h' },
    k: { room: ['room-k', 'room-k-on'], loupe: ['loupe-k', 'loupe-k-on'], shippo: 'shippo-k', edge: 'room-edge-k' },
    n: { room: ['room-off', 'room'], loupe: ['loupe-off', 'loupe'], shippo: 'shippo', edge: 'room-edge' },
  };
  const lampOf = (page: Page) => page.locator('html').getAttribute('data-rm-lamp');

  test('每一種光載到自己那幾張: 現在這盞燈的和另一盞燈的, 沒有別的', async ({ page }) => {
    const got: string[] = [];
    page.on('request', (r) => { const m = r.url().match(/\/img\/room\/(?:x2\/)?((?:room|loupe|shippo)[\w-]*)\.webp/); if (m) got.push(m[1]); });
    await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
    for (const [set, t] of LIGHTS) {
      await page.clock.setFixedTime(at(t));
      got.length = 0;
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-rm-set', set);
      await page.waitForLoadState('networkidle');
      const u = USE[set];
      expect([...new Set(got)].sort(), set).toEqual([...new Set([...u.room, ...u.loupe, u.shippo, u.edge])].sort());
    }
  });

  test('檯燈開關各用哪一張寫得對, 兩種細度的檔案都在', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', '只看挑哪幾張, 跑一次就好');
    await room(page, '12:00');
    const got = await page.evaluate(() => {
      const r = (window as any).__room, was = r.soft, out: Record<string, Record<string, string>> = {};
      for (const fine of [false, true]) for (const s of ['d', 'h', 'k', 'n']) for (const on of [false, true]) { r.soft = { in: fine, out: fine }; out[`${s}/${+on}/${+fine}`] = r.urls(s, on, 's-3'); }
      r.soft = was; return out;
    });
    for (const [key, u] of Object.entries(got)) {
      const [s, on, fine] = key.split('/'), w = USE[s as 'd'], base = `/img/room/${+fine ? 'x2/' : ''}`;
      expect([u.room, u.loupe, u.shippo, u.edge], key).toEqual([w.room[+on], w.loupe[+on], w.shippo, w.edge].map((n) => `${base}${n}.webp`));
      for (const f of Object.values(u)) expect(existsSync(`public${f}`), f).toBe(true);
    }
  });

  test('跟窗外的天空同一個時間換, 一次一階 (十二月、三月、六月)', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', '只算時間, 跑一次就好');
    await room(page, '12:00');
    const days = await page.evaluate((dates) => {
      const r = (window as any).__room, real = Date.now;
      const walk = (day: string) => {
        const t0 = Date.parse(`${day}T00:00:00+09:00`), out: { s: string; k: string }[] = [];
        for (let m = 0; m < 1440; m++) { Date.now = () => t0 + m * 6e4; out.push(r.now()); }
        return out;
      };
      try { return dates.map(walk); } finally { Date.now = real; }
    }, ['2026-12-10', '2027-03-20', '2027-06-21']);
    // 天空那套的名字: r 早上、s 下午, 後面是太陽的高度 (無條件捨去的度數); a 是凌晨 2:47 前後那片夜空
    const light = (k: string) => {
      const up = k[0] === 'r', a = k.slice(1) === 'n' || k[0] === 'a' ? -99 : +k.slice(1);
      return a >= 0 ? 'd' : a >= (up ? -7 : -5) ? 'h' : a >= (up ? -10 : -9) ? 'k' : 'n';
    };
    for (const day of days) {
      expect(day.filter(({ s, k }) => s !== light(k)), '房間跟天空同一套').toEqual([]);
      expect(day.map(({ s }) => s).filter((s, i, a) => s !== a[i - 1]).join('')).toBe('nkhdhkn');
    }
  });

  test('從白天到夜裡房間一路暗下去, 早上反過來; 每一種光下玻璃裡的天都比牆亮', async ({}, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    const read = async (f: string) => {
      const { data, info: i } = await sharp(`${DIR}/${f}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { data, w: i.width, y: (k: number) => (.299 * data[k] + .587 * data[k + 1] + .114 * data[k + 2]) / 255 };
    };
    const base = await read('room-d'), glass: number[] = [], solid: number[] = [];
    for (let k = 0; k < base.data.length; k += 4) (base.data[k + 3] ? solid : glass).push(k);
    const mean = (p: Awaited<ReturnType<typeof read>>, at: number[]) => at.reduce((s, k) => s + p.y(k), 0) / at.length;
    // 窗左右兩邊的牆 (檯燈照不到的地方), 480×270 的單位
    const wall = (p: Awaited<ReturnType<typeof read>>) => {
      let top = 0;
      for (const [x0, x1] of [[104, 126], [364, 384]]) for (let y = 24; y < 240; y++) for (let x = x0 * 2; x < x1 * 2; x++) top = Math.max(top, p.y((y * p.w + x) * 4));
      return top;
    };
    const rooms = await Promise.all((['d', 'h', 'k', 'n'] as const).map((s) => read(USE[s].room[+(s === 'k' || s === 'n')])));   // 檯燈照平常的開關
    const [d, h, k, n] = rooms.map((p) => mean(p, solid));
    expect(d, '白天 → 薄明').toBeGreaterThan(h);
    expect(h, '薄明 → 傍晚').toBeGreaterThan(k);
    expect(k, '傍晚 → 夜裡').toBeGreaterThan(n);
    expect(h - k, '薄明到傍晚是最大的一階').toBeGreaterThan(Math.max(d - h, k - n));
    const skies = { d: ['s0', 's4', 'r0', 'r4', 'r36'], h: [1, 2, 3, 4, 5].map((a) => `s-${a}`).concat([1, 2, 3, 4, 5, 6, 7].map((a) => `r-${a}`)), k: [6, 7, 8, 9].map((a) => `s-${a}`).concat([8, 9, 10].map((a) => `r-${a}`)), n: ['s-10', 's-12', 'sn', 'rn', 'r-11'] };
    for (const [i, s] of (['d', 'h', 'k', 'n'] as const).entries()) {
      const top = wall(rooms[i]);
      for (const sky of skies[s]) expect(mean(await read(`sky/${sky}`), glass), `${sky} 的天要明顯比 ${s} 最亮的牆亮`).toBeGreaterThan(top * 1.15);
    }
    // 傍晚換到夜裡那一刻牆暗一階, 東西不能反過來跟著亮
    const jump = solid.filter((at) => rooms[3].y(at) - rooms[2].y(at) > .02).length / solid.length;
    expect(jump, '入夜變亮的地方').toBeLessThan(.15);
  });

  test('しっぽ、外圈、放大鏡跟著房間一起暗: 白天 > 薄明 > 傍晚', async ({}, info) => {
    test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
    const mean = async (f: string) => {
      const data = await sharp(`${DIR}/${f}.webp`).ensureAlpha().raw().toBuffer();
      let sum = 0, n = 0;
      for (let k = 0; k < data.length; k += 4) if (data[k + 3] === 255) { sum += .299 * data[k] + .587 * data[k + 1] + .114 * data[k + 2]; n++; }
      return sum / n;
    };
    const layers = (s: 'd' | 'h' | 'k') => [USE[s].shippo, USE[s].edge, ...USE[s].loupe];
    const [d, h, k] = await Promise.all((['d', 'h', 'k'] as const).map((s) => Promise.all(layers(s).map(mean))));
    for (const [i, name] of ['しっぽ', '外圈', '放大鏡 (關燈)', '放大鏡 (開燈)'].entries()) {
      expect(d[i], `${name}: 白天 → 薄明`).toBeGreaterThan(h[i]);
      expect(h[i], `${name}: 薄明 → 傍晚`).toBeGreaterThan(k[i]);
    }
  });

  test('薄明和傍晚的海報、月曆跟著房間暗, 跟圖上那張月曆紙是同一個光', async ({ page }) => {
    await room(page, '12:00');
    await page.evaluate(() => {
      const read = (sel: string) => { const c = document.querySelector<HTMLCanvasElement>(sel)!; return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; };
      (window as any).__day = { '.rm-poster': read('.rm-poster'), '.rm-cal': read('.rm-cal') }; (window as any).__read = read;
    });
    const seen: number[] = [];
    for (const [set, wait] of [['h', '04:40:00'], ['k', '20:00']]) {
      await page.clock.fastForward(wait);
      await expect(page.locator('html')).toHaveAttribute('data-rm-set', set);
      const got = await page.evaluate(async (set) => {
        const w = window as any, ratio: number[] = [], px: Uint8ClampedArray[] = [];
        for (const f of ['room-d', `room-${set}`]) {   // 月曆那張紙 (417,60)
          const i = new Image(); i.src = `/img/room/${f}.webp`; await i.decode();
          const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d')!; x.drawImage(i, -834, -120); px.push(x.getImageData(0, 0, 1, 1).data);
        }
        for (let n = 0; n < 3; n++) ratio.push(px[1][n] / px[0][n]);
        const off = (sel: string) => {
          const a = w.__day[sel], b = w.__read(sel); let worst = 0, dots = 0;
          for (let k = 0; k < a.length; k += 4) if (a[k + 3]) { dots++; for (let n = 0; n < 3; n++) worst = Math.max(worst, Math.abs(b[k + n] - a[k + n] * ratio[n])); }
          return dots > 1000 ? worst : Infinity;
        };
        return { ratio, poster: off('.rm-poster'), cal: off('.rm-cal') };
      }, set);
      for (const v of got.ratio) expect(v, `${set}: 紙有暗下來`).toBeLessThan(.9);
      expect(got.poster, `${set} 海報`).toBeLessThan(3);
      expect(got.cal, `${set} 月曆`).toBeLessThan(3);
      seen.push(got.ratio.reduce((a, b) => a + b) / 3);
    }
    expect(seen[1], '傍晚比薄明暗').toBeLessThan(seen[0] * .9);
  });

  test('檯燈: 天還亮的時候平常關著, 天黑以後開著; 自己開關過的各記各的', async ({ page }) => {
    await room(page, '12:00');
    const html = page.locator('html'), lamp = page.locator('.rm-hs[data-k="lamp"]');
    const go = async (wait: string, set: string) => { await page.clock.fastForward(wait); await expect(html).toHaveAttribute('data-rm-set', set); return lampOf(page); };
    expect(await lampOf(page), '白天').toBe('off');
    expect(await go('04:40:00', 'h'), '薄明').toBe('off');
    await lamp.click();
    await expect(html, '薄明開燈').toHaveAttribute('data-rm-lamp', 'on');
    await expect(lamp).toHaveAttribute('data-sub', '關燈');
    expect(await go('20:00', 'k'), '傍晚').toBe('on');
    await lamp.click();
    await expect(html, '傍晚關燈').toHaveAttribute('data-rm-lamp', 'off');
    expect(await go('04:00:00', 'n'), '入夜照傍晚選的').toBe('off');
    expect(await go('09:05:00', 'k'), '隔天清晨還是').toBe('off');   // 06:05
    expect(await go('25:00', 'h'), '日出前照昨天薄明選的').toBe('on');   // 06:30
    expect(await go('30:00', 'd'), '天亮也是').toBe('on');
  });

  test('讀螢幕的說明跟著光換, 早上和傍晚說法不同', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', '只看文字, 跑一次就好');
    await room(page, '16:40');
    const bg = page.locator('.rm-bg');
    await expect(bg).toHaveAttribute('aria-label', /^日落後的房間/);
    await page.clock.fastForward('20:00');
    await expect(bg).toHaveAttribute('aria-label', /^傍晚的房間.*亮著的檯燈/);
    await page.clock.fastForward('13:05:00');   // 06:05
    await expect(bg).toHaveAttribute('aria-label', /^清晨的房間/);
    await page.clock.fastForward('25:00');
    await expect(bg).toHaveAttribute('aria-label', /^日出前的房間/);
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
