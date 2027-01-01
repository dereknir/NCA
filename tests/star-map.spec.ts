import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { makeSweep } from '../public/js/star-map/sweep.js';

// 歌詞星圖: 整片天空畫在一張 canvas 上, 星不是元素。要知道星在哪裡, 就用鍵盤走過去, 看 #cursor 在哪、唸哪一句。
// 除了開場那幾條, 都開「減少動態」: 直接躺好、聚成小物, 天不會自己轉, 位置不會變。要在散開的星空裡找星的, 先 up()。

test.describe.configure({ timeout: 120_000 });   // 沒有顯示卡的機器 (CI) 畫一格要零點幾秒

async function open(page: Page, tail = '', { moving = false } = {}) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.context().route('**/*', (route) => (route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient')));
  if (!moving) await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/star-map/${tail}`);
  await expect(page.locator('html')).toHaveClass(/sky-on/);
  await page.evaluate(() => document.fonts.ready);
  return errors;
}
const frames = (page: Page, n = 2) => page.evaluate((n) => new Promise<void>((done) => { const next = () => (n-- ? requestAnimationFrame(next) : done()); next(); }), n);
/** 隔開來, 下一次滾輪、下一次點才算新的一次。天空的時鐘一格最多走 .05 秒, 畫得慢的機器光等時間不夠 */
const apart = async (page: Page) => { await page.waitForTimeout(450); await frames(page, 12); };
/** 畫得很慢的電腦: 一格 0.3 秒 */
const slowly = (page: Page) => page.addInitScript(() => { window.requestAnimationFrame = (f) => window.setTimeout(() => f(performance.now()), 300); window.cancelAnimationFrame = (id) => clearTimeout(id); });
/** 鍵盤現在在哪顆星上 */
const here = (page: Page) => page.locator('#cursor').evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: e.getAttribute('aria-label') ?? '' }; });
async function walk(page: Page, key: string) { await page.keyboard.press(key); await frames(page); return here(page); }
const line = (page: Page) => page.locator('#scope .st-ja');
const looking = (page: Page) => expect(page.locator('#scope.on .st-ja')).toBeVisible();
const sky = (page: Page) => expect(page.locator('#scope')).toBeHidden();
const hash = (page: Page) => page.evaluate(() => location.hash);
/** 右下角那三格 */
const cell = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const at = (page: Page, name: string) => expect(page.locator('#bed [aria-pressed="true"]')).toHaveText(name, { timeout: 30_000 });
/** 正中間那首的名字 */
const lead = (page: Page) => page.locator('.st-name.on:visible');
/** 散成整片星空 */
async function up(page: Page) { await cell(page, '星空').click(); await expect(page.locator('#names')).toBeHidden(); await page.waitForTimeout(700); await frames(page); }
/** 走到畫面中間的一顆星 (頭不會再轉), 就是選了它, 然後把鍵盤放掉 */
async function star(page: Page, keys = ['ArrowRight', 'ArrowDown']) {
  let at = { x: 0, y: 0, text: '' };
  for (const k of keys) at = await walk(page, k);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  return at;
}
/** 連著走到的兩顆星, 都在畫面中間 (頭沒有轉, 位置都還是對的), 相隔不到 near。現在選到的是後一顆 */
async function two(page: Page, near = 1e9) {
  const { width, height } = page.viewportSize()!, inside = (p: { x: number; y: number }) => p.x > width * .23 && p.x < width * .77 && p.y > height * .23 && p.y < height * .75;
  let a = await walk(page, 'ArrowRight'), pair: (typeof a)[] = [];
  for (let i = 0; i < 80 && !pair.length; i++) {
    const b = await walk(page, ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowUp'][i % 7]);
    if (inside(a) && inside(b) && Math.hypot(a.x - b.x, a.y - b.y) < near && a.text !== b.text) pair = [a, b];
    a = b;
  }
  expect(pair).toHaveLength(2);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  return pair;
}
async function press(page: Page, isMobile: boolean, x: number, y: number) { if (isMobile) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); await frames(page); }

/* ---------- 開場 ---------- */
// 一千多顆星要先算好在哪裡搬家才能轉。全擠在同一格的話, 慢的手機第一次聚起來會頓一下
test('聚起來之前的計算分成幾格做, 算完才開始轉; 每顆都到得了', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  const N = 1200, songs = 40, unit = (v: number[]) => v.map((x) => x / Math.hypot(...v)), ball = (n: number) => { const z = 1 - 2 * ((n * .618034) % 1), r = Math.sqrt(1 - z * z); return [r * Math.cos(n * 2.4), r * Math.sin(n * 2.4), z]; };
  const middle = Array.from({ length: songs }, (_, k) => ball(k + 1)), songOf = Array.from({ length: N }, (_, i) => i % songs);
  const home = new Float64Array(N * 3), now = new Float64Array(N * 3);
  for (let i = 0; i < N; i++) { home.set(unit(middle[songOf[i]].map((c, r) => c + .1 * Math.sin(i * (r + 2)))), i * 3); now.set(ball(i + 99), i * 3); }
  const sweep = makeSweep({ now, home, songOf });
  let done = 0; const stay = { has() { done++; return false; } } as unknown as Set<number>;   // 算一顆問一次
  sweep.begin();
  sweep.plan({ angle: 1.2, axis: [0, 0, 1], seconds: 3, middle, stay, view: (x: number) => [[Math.cos(x), Math.sin(x), 0], [0, 0, 1], [Math.sin(x), -Math.cos(x), 0]], f: 900, W: 1440, H: 900, margin: 32 });
  const each = [done];
  while (sweep.x === 0 && each.length < 20) { done = 0; sweep.step(1 / 60); each.push(done); }
  expect(each.reduce((a, b) => a + b, 0)).toBe(N);
  expect(Math.max(...each), '同一格最多算幾顆').toBeLessThanOrEqual(N / 4);
  expect(each.length, '出發前最多等幾格').toBeLessThanOrEqual(7);
  for (let k = 0; k < 600 && sweep.x < 1; k++) sweep.step(1 / 60);
  expect(Math.max(...now.map((v, j) => Math.abs(v - home[j])))).toBeLessThan(1e-6);
});
test('第一次打開: 自己躺下, 地面整個離開畫面, 先說一次這是什麼; 起身地面回到原位', async ({ page }) => {
  const errors = await open(page, '', { moving: true });
  const land = page.locator('.gd-land'), html = page.locator('html'), stood = await land.boundingBox();
  await at(page, '地面');
  await expect(html).toHaveClass(/lying/, { timeout: 20_000 });
  await at(page, '星空');
  await expect(page.locator('#cap.on')).toHaveText('一顆星，一句歌詞', { timeout: 30_000 });
  await expect(html).toHaveClass(/sky-up/);
  for (const e of await page.locator('.gd-scene, .gd-front, .gd-ship').all()) await expect(e).toBeHidden();
  await expect(page.locator('#cap-ja')).not.toHaveText('一顆星，一句歌詞', { timeout: 20_000 });
  await at(page, '星座');
  await cell(page, '地面').click();
  await at(page, '地面');
  await expect(html).not.toHaveClass(/lying|sky-up/, { timeout: 30_000 });
  await expect.poll(() => land.boundingBox(), { timeout: 30_000 }).toEqual(stood);
  expect(errors).toEqual([]);
});
test('網址帶著一句: 不演開場, 直接是那一句; 第二次打開演快的, 停在星座', async ({ page }) => {
  await open(page, '#1999.0', { moving: true });
  await looking(page);
  await expect(page.locator('.st-song')).toHaveText('1999');
  await page.goto('/star-map/');
  await at(page, '星座');
  await expect(lead(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#cap-ja')).not.toHaveText('一顆星，一句歌詞');
});
test('開場躺好以後碰一下: 停在星空, 不再自己聚起來', async ({ page }) => {
  await open(page, '', { moving: true });
  await expect(page.locator('#cap.on')).toHaveText('一顆星，一句歌詞', { timeout: 30_000 });
  await expect(page.locator('#cap-ja')).not.toHaveText('一顆星，一句歌詞', { timeout: 30_000 });   // 躺好了一會兒, 還沒聚
  await page.keyboard.press('Space');
  await page.waitForTimeout(9000);
  await at(page, '星空');
  await expect(lead(page)).toBeHidden();
});
test('開場還沒躺好就碰一下: 只是快一點, 照樣到星座', async ({ page, isMobile }) => {
  await open(page, '', { moving: true });
  await expect(page.locator('html')).toHaveClass(/lying/, { timeout: 20_000 });
  await press(page, isMobile, page.viewportSize()!.width * .4, page.viewportSize()!.height * .4);
  await at(page, '星座');
  await expect(lead(page)).toBeVisible({ timeout: 20_000 });
});
test('躺下、起身的時候頁面一直一樣高, 走到頁尾不會捲出一片空的', async ({ page }) => {
  await open(page, '', { moving: true });
  const tall = () => page.evaluate(() => document.documentElement.scrollHeight), stood = await tall(), seen = new Set<number>();
  for (let i = 0; i < 40 && !(await page.locator('html.sky-up').count()); i++) { seen.add(await tall()); await page.waitForTimeout(200); }
  seen.add(await tall());
  await cell(page, '地面').click();
  for (let i = 0; i < 12; i++) { seen.add(await tall()); await page.waitForTimeout(200); }
  expect([...seen]).toEqual([stood]);
});
test('天空畫得出來, 不是空的一片', async ({ page }) => {
  const errors = await open(page);
  await frames(page, 4);
  const lit = await page.evaluate(() => {
    const from = document.querySelector<HTMLCanvasElement>('#sky')!, to = document.createElement('canvas');
    to.width = from.width; to.height = from.height;
    const g = to.getContext('2d')!; g.drawImage(from, 0, 0);
    const { data } = g.getImageData(0, 0, to.width, to.height);
    let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 330) n++;
    return n;
  });
  expect(lit).toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

/* ---------- 版面 ---------- */
for (const [width, height] of [[320, 568], [360, 740], [390, 844], [740, 360], [820, 1180], [1440, 900]]) test(`${width}×${height}: 天空剛好一個畫面, 沒有東西把頁面撐寬; 小物的名字整個在畫面裡、不互相壓到、不壓到按鈕`, async ({ page, isMobile }) => {
  test.skip(isMobile !== width < 1000, '各大小只跑一次');
  await page.setViewportSize({ width, height });
  await open(page);
  expect(await page.evaluate(() => { const r = document.querySelector('#stage')!.getBoundingClientRect(); return [innerWidth, document.documentElement.scrollWidth, r.top, r.width, r.height]; })).toEqual([width, width, 0, width, height]);
  await expect(lead(page)).toBeVisible();
  await frames(page);
  const bad = await page.evaluate(() => {
    const box = (e: Element) => e.getBoundingClientRect(), hit = (a: DOMRect, b: DOMRect, by = 0) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > by && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by;
    const names = [...document.querySelectorAll<HTMLElement>('.st-name')].filter((e) => e.offsetWidth), others = [...document.querySelectorAll('.sh-corner > a, #find button, #bed button, #cap-ja, #cap-zh')], out: string[] = [];
    names.forEach((n, i) => {
      const r = box(n);
      if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push(`${n.textContent} 出去了`);
      for (const o of others) if (hit(r, box(o))) out.push(`${n.textContent} 壓到 ${o.textContent}`);
      for (const m of names.slice(i + 1)) if (hit(r, box(m), 5)) out.push(`${n.textContent} 壓到 ${m.textContent}`);
    });
    return out;
  });
  expect(bad).toEqual([]);
});
for (const [width, height] of [[390, 844], [360, 640], [320, 568], [740, 360], [820, 1180], [1440, 900]]) test(`${width}×${height}: 望遠鏡裡的字整個在畫面內, 不蓋住那顆星; 歌名點得到, 聚成那首歌, 名字連到歌詞`, async ({ page, isMobile }) => {
  test.skip(isMobile !== width < 1000, '各大小只跑一次');
  await page.setViewportSize({ width, height });
  await open(page, '#1999.12');
  await looking(page);
  for (const e of await page.locator('#scope :is(.st-ja, .st-zh, .st-song, .st-near, .st-echo)').all()) {
    const b = (await e.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(width);
    expect(b.y).toBeGreaterThanOrEqual(0); expect(b.y + b.height).toBeLessThanOrEqual(height);
  }
  const text = (await page.locator('.st-main').boundingBox())!;
  expect(text.y > height / 2 + 8 || text.y + text.height < height / 2 - 8, '星在正中間').toBe(true);
  await page.locator('.st-song').click();
  await expect(lead(page)).toHaveAttribute('href', '/translations/nishina-1999');
  await expect.poll(() => hash(page)).toBe('');
});
// 主星的直光要十幾秒才長到最長。字排在主星上面的時候要讓到它上面; 字後面的星和雲氣要暗下來
for (const key of ['yoru-ni-natte.20', 'nekoze.6']) test(`望遠鏡: ${key} 的小字後面是暗的, 主星的光碰不到`, async ({ page }) => {
  await open(page, `#${key}`); await looking(page);
  await page.waitForTimeout(13_000); await frames(page);
  const spots = await page.evaluate(() => ['.st-zh', '.st-song'].map((q) => { const w = document.createRange(); w.selectNodeContents(document.querySelector(`#scope ${q}`)!); const r = w.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); }));
  await page.addStyleTag({ content: '#stage>:not(#sky){visibility:hidden!important}' });
  for (const [x, y, width, height] of spots) {
    const { data, info } = await sharp(await page.screenshot({ clip: { x, y, width, height } })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let lit = 0; for (let i = 0; i < data.length; i += info.channels) if (Math.max(data[i], data[i + 1], data[i + 2]) > 90) lit++;
    expect(lit / (data.length / info.channels), '字後面亮的地方佔多少').toBeLessThan(.02);
  }
});
test('手機轉方向: 天空跟著換大小, 點星一樣打得開', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有手機會轉');
  await page.setViewportSize({ width: 844, height: 390 });
  await open(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.locator('#stage').evaluate((e) => [e.clientWidth, e.clientHeight])).toEqual([390, 844]);
  await up(page);
  const s = await star(page);
  await page.touchscreen.tap(s.x, s.y);
  await looking(page);
  expect(s.text).toContain((await line(page).textContent())!);
});

for (const [width, height] of [[320, 568], [360, 640], [390, 844], [740, 360], [1024, 700], [1440, 900]]) test(`${width}×${height}: 三格開關整個在畫面裡, 每格夠大, 最長的歌詞也不會疊上去`, async ({ page, isMobile }) => {
  test.skip(isMobile !== width < 1000, '各大小只跑一次');
  await page.setViewportSize({ width, height });
  await open(page);
  for (const name of ['星座', '星空']) {
    await cell(page, name).click();
    await expect(page.locator('#cap.on')).toBeVisible();
    for (const [ja, zh] of [['君は Vivid love, vivid love, vivid love girl', '你是 Vivid love, vivid love, vivid love girl'], ['足しても2人は1にならないrelation割り切れないもんばっか馬鹿みたい', '就算加起來兩人也無法成為 1 relation 盡是些無法整除的東西 像傻瓜一樣']]) {
      const bad = await page.evaluate(([ja, zh]) => {
        const box = (q: string) => document.querySelector(q)!.getBoundingClientRect(), hit = (a: DOMRect, b: DOMRect) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom, out: string[] = [];
        document.querySelector('#cap-ja')!.textContent = ja; document.querySelector('#cap-zh')!.textContent = zh;
        const words = ['#cap-ja', '#cap-zh', '#cap-song'].map(box), cells = [...document.querySelectorAll('#bed button')];
        for (const e of cells) { const r = e.getBoundingClientRect(); if (r.width < 44 || r.height < 44) out.push(`${e.textContent} 太小`); if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push(`${e.textContent} 出去了`); }
        for (const r of [...cells.map((e) => e.getBoundingClientRect()), box('#bed [aria-pressed="true"] span')]) if (words.some((w) => hit(w, r))) out.push('壓到歌詞');
        const c = box('#cap'); if (c.top < 56 || c.bottom > innerHeight) out.push('歌詞出去了');
        return out;
      }, [ja, zh]);
      expect(bad, name).toEqual([]);
    }
  }
});

/* ---------- 三格開關 ---------- */
// 小塔有大小兩種, 用哪一種寫在樣式裡。圖、按鈕、名字要是同一種: 畫著哪一層, 按下去就到哪一層
async function towerFits(page: Page, isMobile: boolean) {
  for (const from of ['星座', '地面']) for (const to of ['地面', '星空', '星座']) for (const part of [.2, .8]) {
    await cell(page, from).dispatchEvent('click'); await at(page, from); await frames(page);
    const t = await page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#bed canvas')!, r = c.getBoundingClientRect(), b = document.querySelector('#bed')!.getBoundingClientRect(), n = document.querySelector('#bed [aria-pressed="true"] span')!.getBoundingClientRect(); return { rows: c.height, x: r.x + r.width / 2, y: r.y, u: r.height / c.height, off: Math.abs(r.top - b.top) + Math.abs(r.bottom - b.bottom), name: [n.top - b.top, b.bottom - n.bottom] }; });
    expect(t.off, '圖剛好填滿那個框').toBeLessThan(.5);
    expect(Math.min(...t.name), '名字在塔的高度裡面').toBeGreaterThanOrEqual(0);
    const [top, end] = ({ 112: { 地面: [74, 112], 星空: [43, 74], 星座: [0, 43] }, 150: { 地面: [101, 145], 星空: [57, 101], 星座: [0, 57] } } as Record<number, Record<string, number[]>>)[t.rows][to];
    await press(page, isMobile, t.x, t.y + (top + (end - top) * part) * t.u);
    if (to !== from) await at(page, to);
  }
}
for (const [width, height] of [[844, 390], [932, 430], [1280, 490], [840, 1000], [1440, 900]]) test(`${width}×${height}: 小塔畫著哪一層, 按下去就到哪一層`, async ({ page, isMobile }) => {
  test.skip(isMobile !== width < 1000, '各大小只跑一次');
  await page.setViewportSize({ width, height });
  await open(page); await towerFits(page, isMobile);
});
test('手機直的轉成橫的: 小塔的圖、按鈕、名字一起換; 火箭不頂到標題, 放大鏡在天王星前面也看得到', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有手機會轉');
  await open(page); await page.setViewportSize({ width: 844, height: 390 }); await frames(page, 3);
  await towerFits(page, isMobile);
  await cell(page, '地面').dispatchEvent('click'); await at(page, '地面'); await frames(page, 3);
  const box = await page.evaluate(() => { const w = document.createRange(); w.selectNodeContents(document.querySelector('.sh-title')!); const a = w.getBoundingClientRect(), b = document.querySelector('.gd-ship')!.getBoundingClientRect(); return [Math.max(a.left - b.right, b.left - a.right), Math.max(a.top - b.bottom, b.top - a.bottom)]; });
  expect(Math.max(...box), '火箭和標題隔開').toBeGreaterThan(4);
  const { data, info } = await sharp(await page.locator('#find button').screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let dark = 0, light = 0; for (let i = 0; i < data.length; i += info.channels) { const [r, g, b] = [data[i], data[i + 1], data[i + 2]]; if (r + g + b < 60) dark++; else if (Math.abs(r - 195) + Math.abs(g - 204) + Math.abs(b - 228) < 20) light++; }
  expect(light).toBeGreaterThan(40); expect(dark, '淺色的線外面有一圈深的').toBeGreaterThan(light);
});
test('小塔的圖抓不到: 三個名字都寫出來, 照樣能按', async ({ page }) => {
  await page.route('**/star-map/tower.webp', (r) => r.abort());
  const errors = await open(page);
  await expect(page.locator('#bed.bare.on')).toBeVisible();
  for (const name of ['地面', '星空', '星座']) { await expect(page.locator('#bed span', { hasText: name })).toHaveCSS('opacity', '1'); await cell(page, name).click(); await at(page, name); }
  expect(errors).toEqual([]);
});
test('三格開關: 按哪一格就去哪一格; 望遠鏡裡亮著進來之前的那一格, 按它退出來, 按別格直接過去', async ({ page }) => {
  const errors = await open(page), html = page.locator('html');
  await at(page, '星座'); await expect(lead(page)).toBeVisible();
  await cell(page, '星空').click(); await at(page, '星空'); await expect(lead(page)).toBeHidden(); await expect(html).toHaveClass(/lying/);
  await cell(page, '地面').click(); await at(page, '地面'); await expect(html).not.toHaveClass(/lying|sky-up/);
  await cell(page, '星座').click(); await at(page, '星座'); await expect(lead(page)).toBeVisible();   // 從地面直接到星座
  await page.locator('#cap-line').click(); await looking(page); await at(page, '星座');
  await cell(page, '星座').click(); await sky(page); await at(page, '星座'); await expect(lead(page)).toBeVisible();
  await page.locator('#cap-line').click(); await looking(page);
  await cell(page, '星空').click(); await sky(page); await at(page, '星空'); await expect(lead(page)).toBeHidden();
  await page.locator('#cap-line').click(); await looking(page); await at(page, '星空');
  await cell(page, '地面').click(); await sky(page); await at(page, '地面'); await expect(html).not.toHaveClass(/lying|sky-up/);
  expect(errors).toEqual([]);
});

/* ---------- 點星 ---------- */
test('點一下是選: 底下換成那一句, 還在原地; 再點一下才湊近', async ({ page, isMobile }) => {
  await open(page); await up(page);
  const [a, b] = await two(page), cap = page.locator('#cap-ja');
  expect(b.text).toContain((await cap.textContent())!);
  await press(page, isMobile, a.x, a.y);
  await expect.poll(async () => a.text.startsWith((await cap.textContent())!)).toBe(true);
  await sky(page);
  expect(await hash(page)).toBe('');
  await press(page, isMobile, a.x, a.y);
  await looking(page);
  expect(a.text).toContain((await line(page).textContent())!);
});
test('星座: 正中間那首的名字是連結, 按下去就是它的歌詞', async ({ page }) => {
  await open(page);
  const to = (await lead(page).getAttribute('href'))!, box = (await lead(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await frames(page, 4); await page.mouse.up();
  await page.waitForURL(`**${to}*`);
});
test('站在地面: 點一下天空就躺下; 滾輪往上也是', async ({ page, isMobile }) => {
  await open(page);
  await cell(page, '地面').click();
  await at(page, '地面');
  await press(page, isMobile, page.viewportSize()!.width * .4, page.viewportSize()!.height * .35);
  await at(page, '星空');
  if (isMobile) return;
  await cell(page, '地面').click();
  await at(page, '地面');
  await apart(page);
  await page.mouse.move(600, 300); await page.mouse.wheel(0, -120);
  await at(page, '星空');
});
test('站著的時候: 碰到星球、斷崖、地面的星整顆不畫, 不切一半; 剛好在上面一點的照樣有', async ({ page }) => {
  await open(page);
  await cell(page, '地面').click(); await at(page, '地面');
  await page.waitForTimeout(600); await frames(page);
  // 有沒有地面、有沒有星各拍一張: 相減就知道每顆星原本多大、露出來多少
  const GONE = '{visibility:hidden!important}', LAND = `.gd-scene,.gd-scene *,.gd-front,.gd-front *,.gd-thing${GONE}`, SKY = `#sky${GONE}`;
  await page.addStyleTag({ content: `.sh-hero,.sh-corner,.sh-cli,#bed,#find,#cap,footer,#stage>:not(#sky):not([class*=gd-])${GONE}` });
  const shot = async (css: string) => {
    const style = css ? await page.addStyleTag({ content: css }) : null, png = await page.screenshot();
    await style?.evaluate((e) => (e as Element).remove());
    return sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  };
  // 地面的形狀是量出來的: 躺著的時候量一次 (一打開就躺著), 站著改視窗大小的時候再量一次
  for (const when of ['打開', '改過大小']) {
    if (when === '改過大小') { const { width, height } = page.viewportSize()!; await page.setViewportSize({ width: width - 20, height: height - 30 }); await page.waitForTimeout(600); await frames(page); }
    // 星還在慢慢變暗的時候拍, 幾張的大小會對不起來: 拍完再拍一次第一張, 一模一樣才算數
    let set: Awaited<ReturnType<typeof shot>>[] = [];
    await expect(async () => { set = [await shot(''), await shot(SKY), await shot(LAND), await shot(LAND + SKY)]; expect((await shot('')).data.equals(set[0].data)).toBe(true); }).toPass({ timeout: 60_000 });
    const [all, land, stars, none] = set, { width: W, height: H } = all.info;
    const differ = (a: typeof all, b: typeof all) => Uint8Array.from({ length: W * H }, (_, i) => +([0, 1, 2].reduce((n, c) => n + Math.abs(a.data[i * 3 + c] - b.data[i * 3 + c]), 0) > 40));
    const whole = differ(stars, none), part = differ(all, land), ground = differ(land, none), ratio = W / page.viewportSize()!.width;
    const top = Array.from({ length: W }, (_, x) => { for (let y = 0; y < H; y++) if (ground[y * W + x]) return y; return H; });
    const seen = new Uint8Array(W * H), cut: string[] = []; let just = 0;
    for (let i = 0; i < W * H; i++) if (whole[i] && !seen[i]) {
      const star = [i]; seen[i] = 1;
      for (let n = 0; n < star.length; n++) { const x = star[n] % W, y = Math.floor(star[n] / W); for (let b = -2; b < 3; b++) for (let a = -2; a < 3; a++) { const q = (y + b) * W + x + a; if (x + a >= 0 && x + a < W && y + b >= 0 && y + b < H && whole[q] && !seen[q]) { seen[q] = 1; star.push(q); } } }
      const left = star.filter((q) => part[q]).length, over = (top[i % W] - Math.floor(star.at(-1)! / W)) / ratio;
      if (left && left < star.length) cut.push(`${i % W},${Math.floor(i / W)}: ${left}/${star.length}`);
      if (left && over > 8 && over < 140) just++;
    }
    expect(cut, `${when}: 切一半的`).toEqual([]);
    expect(just, `${when}: 地面上緣往上 140px 裡面的星`).toBeGreaterThan(8);
  }
});

test('星座: 點別首的名字轉到中間; 在望遠鏡裡看到別首歌去了, 退出來就是那一首', async ({ page }) => {
  await open(page);
  const other = page.locator('.st-name:not(.on):visible').first(), title = (await other.textContent())!;
  await other.click();
  await expect(lead(page)).toHaveText(title);
  await page.locator('#cap-line').click(); await looking(page);
  const far = page.locator('.st-echo').first();
  if (!(await far.count())) return;
  const next = (await far.locator('span').textContent())!;
  await far.click();
  await expect(page.locator('#scope.on .st-song')).toHaveText(next);
  await page.keyboard.press('Escape');
  await expect(lead(page)).toHaveText(next);
  await at(page, '星座');
});
test('底下那句歌詞: 鍵盤也打得開, Esc 回來還在那一句; 報讀只有一顆按鈕唸它', async ({ page }) => {
  await open(page);
  await expect(page.locator('#cap.on')).toBeVisible();
  const text = await page.locator('#cap-ja').textContent(), same = page.getByRole('button', { name: text! });
  await expect(same).toHaveCount(1); await expect(same).toHaveAttribute('id', 'cursor');
  await expect(page.locator('#cap-line')).toHaveAttribute('tabindex', '-1');
  await page.locator('#cursor').focus();
  await page.keyboard.press('Enter');
  await looking(page);
  await expect(line(page)).toHaveText(text!);
  await page.keyboard.press('Escape');
  await sky(page);
  await expect(page.locator('#cap-ja')).toHaveText(text!);
  await expect(page.locator('#cursor')).toBeFocused();
});
test('滑鼠: 天空上是張開的手, 按住是抓住的手; 從歌詞上面也拖得動天空, 放手不算點', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有滑鼠');
  await open(page); await up(page);
  const hand = (q: string) => page.locator(q).evaluate((e) => getComputedStyle(e).cursor), b = (await page.locator('#cap-line').boundingBox())!, x = b.x + b.width / 2, y = b.y + 12;
  await page.mouse.move(700, 70);
  expect(await hand('#stage')).toBe('grab');
  await page.mouse.down(); expect(await hand('#stage')).toBe('grabbing'); await page.mouse.up();
  const s = await star(page), dx = s.x < 720 ? 90 : -90, dy = s.y < 450 ? 30 : -60;   // 往中間拖
  await page.mouse.move(x, y); expect(await hand('#cap-line')).toBe('pointer');
  await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 6 }); expect(await hand('#cap-line')).toBe('grabbing'); await page.mouse.up();
  await frames(page); await sky(page);
  await page.locator('#cursor').focus(); await frames(page);
  const now = await here(page);
  expect(now.text).toBe(s.text);
  expect(Math.hypot(now.x - s.x, now.y - s.y), '天空有跟著走').toBeGreaterThan(30);
});
test('點星旁邊 14px 也打得開那一句, 有翻譯、有歌名, 網址帶著它; 點圓外面回到天空', async ({ page, isMobile }) => {
  const errors = await open(page); await up(page); const s = await star(page);
  await press(page, isMobile, s.x + 3, s.y + 2);
  await looking(page);
  expect(s.text).toBe([await line(page).textContent(), await page.locator('.st-zh').textContent(), await page.locator('.st-song').textContent()].filter(Boolean).join('。'));
  expect(await hash(page)).toMatch(/^#[a-z0-9-]+\.\d+$/);
  await press(page, isMobile, 12, page.viewportSize()!.height - 100);
  await sky(page);
  expect(await hash(page)).toBe('');
  expect(errors).toEqual([]);
});
test('兩顆星靠很近: 點哪一顆就是哪一顆', async ({ page, isMobile }) => {
  for (const which of [0, 1]) {   // 走法每次一樣, 兩次走到的是同一對
    await open(page); await up(page);
    const pair = await two(page, 30);
    if (!which) { await press(page, isMobile, pair[0].x, pair[0].y); await expect.poll(async () => pair[0].text.startsWith((await page.locator('#cap-ja').textContent())!)).toBe(true); }   // 走到的是後一顆: 前一顆要先選
    await press(page, isMobile, pair[which].x, pair[which].y);
    await looking(page);
    expect(pair[which].text).toContain((await line(page).textContent())!);
  }
});
test('手機: 拖曳、拖回原處、兩指放手都不算點; 按很久才放算', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手指才有');
  await open(page); await up(page);
  const s = await star(page), cdp = await page.context().newCDPSession(page);
  const touch = (type: string, ...at: [number, number][]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
  await touch('touchStart', [s.x, s.y]); await touch('touchMove', [s.x + 40, s.y + 10]); await touch('touchMove', [s.x, s.y]); await touch('touchEnd');
  await frames(page); await sky(page);
  await touch('touchStart', [s.x, s.y]); await touch('touchStart', [s.x, s.y], [s.x + 80, s.y]); await touch('touchEnd');
  await frames(page); await sky(page);
  const again = await star(page, ['ArrowLeft']);
  await touch('touchStart', [again.x, again.y]); await page.waitForTimeout(700); await touch('touchEnd');
  await looking(page);
  expect(again.text).toContain((await line(page).textContent())!);
});
test('拖曳: 按著的那顆星跟著手走', async ({ page, isMobile }) => {
  test.skip(isMobile, '用滑鼠量');
  await open(page); await up(page);
  const s = await star(page, ['ArrowUp']), x = s.x + (s.x < 720 ? 90 : -90), y = s.y + (s.y < 450 ? 60 : -60);   // 往中間拖: 往外會碰到不能再轉的邊
  await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.move(x, y, { steps: 6 }); await page.mouse.up();
  await frames(page);
  await page.mouse.click(x, y);
  await looking(page);
  expect(s.text).toContain((await line(page).textContent())!);
});
/** 按住從 (x0, y0) 推到 (x1, y1), 停住再放 (不帶慣性) */
async function push(page: Page, [x0, y0]: number[], [x1, y1]: number[]) {
  await page.mouse.move(x0, y0); await page.mouse.down();
  for (let i = 1; i <= 2; i++) await page.mouse.move(x0 + (x1 - x0) * i / 2, y0 + (y1 - y0) * i / 2);
  await frames(page); await page.mouse.up(); await frames(page, 3);
}
for (const [way, dx, dy, all] of [['左', -1, 0, true], ['上', 0, -1, false], ['斜的', .8, .6, true]] as const) test(`星座: 往${way}一直推都推得動${all ? ', 每一首都看得到' : ''}; 放手以後有一首剛好在正中間, 底下是它的歌詞`, async ({ page, isMobile }) => {
  const every = all && !(isMobile && way === '斜的');   // 手機一次只推得到一首, 看完 43 首要推四十次: 往左那條推完就好
  if (every) test.setTimeout(300_000);
  await page.setViewportSize(isMobile ? { width: 320, height: 568 } : { width: 900, height: 520 });   // 推很多次, 畫面小一點比較快
  const errors = await open(page), { width, height } = page.viewportSize()!, r = Math.min(width, height) * .36, seen = new Set<string>(), heroes = new Set<string>();
  await at(page, '星座');
  for (let n = 0; n < (every ? 80 : 12) && seen.size < 43; n++) {
    const before = await page.locator('#cap-ja').textContent();
    await push(page, [width / 2 - dx * r, height * .45 - dy * r], [width / 2 + dx * r, height * .45 + dy * r]);
    const look = async () => { for (const t of await page.locator('.st-name:visible').allTextContents()) seen.add(t); };
    await look(); await expect(lead(page)).toHaveCount(1); await look();   // 推到一半看得到的、停好以後看得到的都算
    const box = (await lead(page).boundingBox())!, name = (await lead(page).textContent())!;
    expect(Math.abs(box.x + box.width / 2 - width / 2), name).toBeLessThan(10);   // 主角的名字後面有箭頭, 差一點點
    expect(heroes.has(name) || await page.locator('#cap-ja').textContent() !== before, name).toBe(true);
    heroes.add(name);
  }
  if (every) expect(seen.size).toBe(43);
  expect(heroes.size).toBeGreaterThan(5);
  await expect(page.locator('.gd-land')).toBeHidden();
  expect(errors).toEqual([]);
});
test('推過天空再起身: 地面回到原位', async ({ page }) => {
  await open(page);
  const { width, height } = page.viewportSize()!, land = page.locator('.gd-land');
  await cell(page, '地面').click(); await expect(page.locator('html')).not.toHaveClass(/lying|sky-up/);
  const stood = await land.boundingBox();
  await cell(page, '星座').click(); await at(page, '星座');
  for (let i = 0; i < 4; i++) await push(page, [width * .3, height * .2], [width * .7, height * .6]);
  await expect(land).toBeHidden();
  await cell(page, '地面').click(); await expect(page.locator('html')).not.toHaveClass(/lying|sky-up/);
  await expect.poll(() => land.boundingBox()).toEqual(stood);
});
/** 旁邊一首看得到的小物: 名字上面就是它的身體 */
async function dim(page: Page) {
  const { width, height } = page.viewportSize()!;
  for (const a of await page.locator('.st-name:visible:not(.on)').all()) {
    const b = (await a.boundingBox())!, x = b.x + b.width / 2, y = b.y - 30;
    if (x > 40 && x < width - 80 && y > 90 && y < height - 190) return { x, y, name: (await a.textContent())! };
  }
  throw new Error('旁邊沒有看得到的小物');
}
test('按小物的身體: 暗的到中間亮起來, 亮的按在哪裡都湊近一句; 連按兩下只算選了它', async ({ page, isMobile }) => {
  const errors = await open(page);
  await at(page, '星座'); await expect(lead(page)).toBeVisible();
  const one = await dim(page);
  await press(page, isMobile, one.x, one.y);
  await expect(lead(page)).toHaveText(one.name);
  expect(await hash(page)).toBe('');
  await apart(page);
  const name = (await lead(page).boundingBox())!;
  await press(page, isMobile, name.x + name.width / 2, name.y - 30);
  await looking(page);
  await expect(page.locator('#scope')).toContainText(one.name);
  await page.keyboard.press('Escape'); await at(page, '星座'); await expect(lead(page)).toBeVisible();
  const other = await dim(page);
  for (let i = 0; i < 2; i++) if (isMobile) await page.touchscreen.tap(other.x, other.y); else await page.mouse.click(other.x, other.y);
  await expect(lead(page)).toHaveText(other.name);
  await expect(page.locator('#scope')).toBeHidden();
  expect(errors).toEqual([]);
});
test('按小物的身體: 畫得很慢的電腦, 連按兩下中間隔得久, 也只算選了它', async ({ page, isMobile }) => {
  await slowly(page);
  await open(page);
  await at(page, '星座'); await expect(lead(page)).toBeVisible();
  const { x, y, name } = await dim(page), tap = () => isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
  await tap(); await page.waitForTimeout(700); await tap();   // 才過兩三格, 還沒轉到中間
  await expect(lead(page)).toHaveText(name, { timeout: 20_000 });
  await frames(page, 5);
  await expect(page.locator('#scope')).toBeHidden();
});
test('滑鼠碰到星: 那一句出現在旁邊, 整個在畫面裡', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有滑鼠');
  await open(page); await up(page);
  const [s] = await two(page);   // 選到的那一句底下已經有了, 旁邊不再寫: 碰前一顆
  await page.mouse.move(s.x + 1, s.y);
  await expect(page.locator('#tip')).toBeVisible();
  expect(s.text).toContain((await page.locator('#tip b').textContent())!);
  const b = (await page.locator('#tip').boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(1440);
});
test('滾輪: 往上一層一層進去, 往下一層一層退; 站起來以後又是捲頁面', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有滾輪');
  await open(page);
  const roll = async (d: number) => { await apart(page); await page.mouse.wheel(0, d); };
  await cell(page, '地面').click(); await at(page, '地面');
  await page.mouse.move(700, 300);
  await roll(-120); await at(page, '星空');
  await roll(-120); await at(page, '星座'); await sky(page);
  await roll(-120); await looking(page);
  await roll(120); await sky(page); await at(page, '星座');
  await roll(120); await at(page, '星空');
  await roll(120); await at(page, '地面');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await roll(300);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(30);
});
test('滾輪: 觸控板一滑帶出來的一長串只走一層; 還在躺下的時候再滾, 不會跳過星空', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有滾輪');
  await open(page);
  await cell(page, '地面').click(); await at(page, '地面');
  await page.mouse.move(700, 300); await apart(page);
  for (let i = 0; i < 25; i++) await page.mouse.wheel(0, -14);
  await frames(page); await at(page, '星空');
  await cell(page, '地面').click(); await at(page, '地面');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.mouse.move(700, 300); await apart(page);
  for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(400); }
  await at(page, '星空');
  await page.mouse.wheel(0, 120);   // 反方向的隨時可以回頭
  await at(page, '地面');
});
test('滾輪: 畫得很慢的電腦, 一長串滾動中間隔得久, 也只走一層', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有滾輪');
  await slowly(page);
  await open(page);
  await cell(page, '地面').click(); await at(page, '地面');
  await page.mouse.move(700, 300); await frames(page);
  for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, -60); await page.waitForTimeout(320); }
  await at(page, '星空'); await frames(page); await at(page, '星空');
});
test('手機: 兩指張開進一層, 收攏退一層; 一次只走一層', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手指才有');
  await open(page); await up(page);
  const cdp = await page.context().newCDPSession(page);
  const fingers = async (from: number, to: number) => {
    const two = (d: number) => [{ x: 190 - d, y: 300, id: 0 }, { x: 190 + d, y: 300, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: two(from) });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: two(from + (to - from) * i / 8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await frames(page);
  };
  await fingers(30, 150); await at(page, '星座'); await sky(page);
  await fingers(30, 150); await looking(page);
  await fingers(150, 30); await sky(page); await at(page, '星座');
  await fingers(150, 30); await at(page, '星空');
});

/* ---------- 右下角的小塔 ---------- */
test('小塔: 圖還沒到, 字也先不出現; 到了一起出現。抓不到圖的話字照樣在', async ({ page }) => {
  const shown = () => page.locator('#bed [aria-pressed=true] span').evaluate(e => getComputedStyle(e).opacity);
  let send = () => {}; const wait = new Promise<void>(done => { send = done; });
  await page.route('**/star-map/tower.webp', async r => { await wait; await r.continue(); });
  await page.goto('/star-map/');
  await expect(page.locator('html')).toHaveClass(/sky-on/);
  expect(await shown()).toBe('0');
  send();
  await expect.poll(shown).toBe('1');
  await expect(page.locator('#bed canvas')).toBeVisible();
  await page.unroute('**/star-map/tower.webp');
  await page.route('**/star-map/tower.webp', r => r.abort());
  await page.goto('/star-map/');
  await expect.poll(shown).toBe('1');
});
test('小塔: 每一層畫出來不一樣; 換首歌, 罩子裡的小物跟著換; 停著就不再畫', async ({ page }) => {
  await open(page);
  const tower = page.locator('#bed canvas'), look = () => tower.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await expect(tower).toBeVisible();
  const seen = new Set<string>();
  for (const name of ['星座', '星空', '地面']) { await cell(page, name).click(); await at(page, name); await page.mouse.move(300, 300); await page.evaluate(() => (document.activeElement as HTMLElement).blur()); await frames(page, 4); seen.add(await look()); }
  expect(seen.size).toBe(3);
  const before = await look(); await page.waitForTimeout(1200); expect(await look()).toBe(before);
  await cell(page, '星座').click(); await at(page, '星座'); await frames(page, 4);
  const melon = await look();
  await page.locator('.st-name:not(.on):visible').first().click(); await frames(page, 30);
  expect(await look()).not.toBe(melon);
});

/* ---------- 鍵盤、報讀 ---------- */
test('鍵盤: Tab 一站走到天空, 方向鍵換星, Enter 打開, Esc 退回同一顆星; 換到的每一句都唸得到', async ({ page }) => {
  const errors = await open(page), cursor = page.locator('#cursor'); await up(page);
  await page.locator('#find button').focus();
  await page.keyboard.press('Tab');
  await expect(cursor).toBeFocused();
  const seen = new Set<string>(), { width, height } = page.viewportSize()!;
  for (const k of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowRight']) {
    const s = await walk(page, k);
    seen.add(s.text);
    expect(s.x).toBeGreaterThan(0); expect(s.x).toBeLessThan(width); expect(s.y).toBeGreaterThan(0); expect(s.y).toBeLessThan(height);
    await expect(page.locator('#sky-live')).toHaveText(s.text);
  }
  expect(seen.size).toBeGreaterThan(5);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  const s = await here(page);
  await page.keyboard.press('Enter');
  await looking(page);
  expect(s.text).toContain((await line(page).textContent())!);
  await page.keyboard.press('Escape');
  await sky(page);
  await expect(cursor).toBeFocused();
  expect((await here(page)).text).toBe(s.text);
  await page.keyboard.press(' ');
  await looking(page);
  // 望遠鏡裡方向鍵換到旁邊的一句
  const before = await hash(page);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => hash(page)).not.toBe(before);
  // Alt 加方向鍵是瀏覽器的上一頁, 不能吃掉
  const now = await hash(page);
  await cursor.evaluate((e) => { (window as any).kept = e.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true })); });
  expect(await page.evaluate(() => (window as any).kept)).toBe(true);
  expect(await hash(page)).toBe(now);
  expect(errors).toEqual([]);
});
test('鍵盤: 躺著的時候方向鍵直接能用; Esc 一層一層退到站著', async ({ page }) => {
  await open(page);
  expect((await walk(page, 'ArrowRight')).text).not.toBe('');
  await expect(page.locator('#cursor')).toBeFocused();
  await expect(lead(page)).toBeVisible();
  await page.waitForTimeout(700);
  await page.keyboard.press('Escape');
  await at(page, '星空');
  await expect(lead(page)).toBeHidden();
  await expect(page.locator('html')).toHaveClass(/lying/);
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).not.toHaveClass(/lying|sky-up/);
  await at(page, '地面');
  await cell(page, '星空').press('Enter');
  await expect(page.locator('html')).toHaveClass(/lying/);
});

test('說明開著的時候, Esc 只關說明: 星座還是星座', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有鍵盤');
  await open(page); await at(page, '星座');
  await page.keyboard.press('?');
  await expect(page.locator('dialog:modal')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog:modal')).toHaveCount(0);
  await at(page, '星座'); await expect(lead(page)).toBeVisible();
  await page.keyboard.press('Escape'); await at(page, '星空');
});

/* ---------- 搜尋 ---------- */
test('搜尋: 只列找得到的句子, 上下鍵和 Enter 選一句就打開它; Esc 只收搜尋', async ({ page }) => {
  const errors = await open(page), input = page.locator('#find input'), button = page.locator('#find button');
  await button.click();
  await expect(input).toBeFocused();
  await input.fill('僕');   // 中文翻譯不會有這個字: 列出來的都是日文有它的
  const rows = page.locator('#find li:not(.song)');
  expect(await rows.count()).toBeGreaterThan(5);
  for (const t of await rows.locator('b').allTextContents()) expect(t).toContain('僕');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await expect(page.locator('#find li[aria-selected="true"]')).toHaveCount(1);
  await expect(input).toHaveAttribute('aria-activedescendant', (await page.locator('#find li[aria-selected="true"]').getAttribute('id'))!);
  const want = await page.locator('#find li[aria-selected="true"] b').textContent();
  await page.keyboard.press('Enter');
  await expect(input).toBeHidden();
  await looking(page);
  await expect(line(page)).toHaveText(want!);
  await button.click();
  await input.fill('zzzqqq');
  await expect(page.locator('#find p')).toHaveText('沒有符合的句子');
  const note = (await page.locator('#find p').boundingBox())!, { width, height } = page.viewportSize()!;
  expect(note.x).toBeGreaterThanOrEqual(0); expect(note.x + note.width).toBeLessThanOrEqual(width); expect(note.y + note.height).toBeLessThanOrEqual(height);
  const over = await page.evaluate(() => { const hit = (a: DOMRect, b: DOMRect) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom, at = (q: string) => document.querySelector(q)!.getBoundingClientRect(); return [...document.querySelectorAll('.sh-corner > a')].filter((a) => hit(a.getBoundingClientRect(), at('#find input')) || hit(a.getBoundingClientRect(), at('#find p'))).length; });
  expect(over, '搜尋框和角落的按鈕疊在一起').toBe(0);
  await page.keyboard.press('Escape');
  await expect(input).toBeHidden();
  await expect(button).toBeFocused();
  await expect(page.locator('html')).toHaveClass(/lying/);
  expect(errors).toEqual([]);
});
test('搜尋: 用中文找得到, 選歌名就聚成那首歌', async ({ page }) => {
  await open(page);
  await page.locator('#find button').click();
  await page.locator('#find input').fill('夜');
  await page.locator('#find li.song', { hasText: '夜になって' }).click();
  await expect(lead(page)).toContainText('夜になって');
  await page.locator('#find button').click();
  expect(await page.locator('#find input').evaluate((e: HTMLInputElement) => e.value.slice(e.selectionStart!, e.selectionEnd!)), '上次的字全選起來').toBe('夜');
  await page.locator('#find input').fill('閃耀著');
  await expect(page.locator('#find li b').first()).toHaveText('光って飛び散って壊れていく');
});

/* ---------- 網址 ---------- */
test('上一頁: 從望遠鏡回到天空; 重新整理還在那一句; 換了幾句也只退一次', async ({ page, isMobile }) => {
  await open(page); await up(page);
  const s = await star(page);
  await press(page, isMobile, s.x, s.y);
  await looking(page);
  await page.locator('#cursor').focus();
  const first = await hash(page);
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => hash(page)).not.toBe(first);
  const second = await hash(page), text = await line(page).textContent();
  await page.reload();
  await looking(page);
  await expect(line(page)).toHaveText(text!);
  expect(await hash(page)).toBe(second);
  await page.goBack();
  await sky(page);
  expect(await page.evaluate(() => location.pathname + location.hash)).toBe('/star-map/');
});

/* ---------- 畫不出來的時候 ---------- */
test('顯示卡編不過畫星的程式: 一樣換成歌詞清單', async ({ page }) => {
  await page.addInitScript(() => { const p = WebGL2RenderingContext.prototype, put = p.shaderSource; p.shaderSource = function (s, text) { put.call(this, s, `${text}\n!`); }; });
  await page.goto('/star-map/');
  await expect(page.locator('.st-plain li').first()).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/no-gl/);
});
test('沒有 WebGL: 一份依歌排的歌詞, 能搜尋、能點到歌詞頁; 地面照樣在, 頁尾不壓到', async ({ page }) => {
  await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; (HTMLCanvasElement.prototype as any).getContext = function (kind: string, ...rest: unknown[]) { return /webgl/.test(kind) ? null : (get as any).call(this, kind, ...rest); }; });
  await page.goto('/star-map/');
  const rows = page.locator('.st-plain li');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(1000);
  await expect(page.locator('.gd-land')).toBeVisible();
  await page.locator('.st-plain input').fill('僕');
  const shown = page.locator('.st-plain li:visible');
  expect(await shown.count()).toBeLessThan(200);
  for (const t of await shown.locator('b').allTextContents()) expect(t).toContain('僕');
  await expect(page.locator('.st-plain h2:visible a').first()).toHaveAttribute('href', /^\/translations\/nishina-/);
  await page.locator('.st-plain input').fill('zzzqqq');
  await expect(page.locator('.st-plain > p')).toHaveText('沒有符合的句子');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
});
test('沒有 WebGL: 歌詞的左邊跟標題對齊', async ({ page }) => {
  await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; (HTMLCanvasElement.prototype as any).getContext = function (kind: string, ...rest: unknown[]) { return /webgl/.test(kind) ? null : (get as any).call(this, kind, ...rest); }; });
  await page.goto('/star-map/'); await expect(page.locator('.st-plain li').first()).toBeVisible();
  const left = await page.evaluate(() => ['.sh-title', '.st-plain input', '.st-plain h2 a', '.st-plain li b'].map((q) => document.querySelector(q)!.getBoundingClientRect().left));
  expect(Math.max(...left) - Math.min(...left)).toBeLessThan(1);
});
test('銀河的圖抓不到: 只少銀河, 星圖照開; 小物的圖抓不到才換成歌詞清單', async ({ page }) => {
  await page.route('**/star-map/milky-way.webp', (r) => r.abort());
  const errors = await open(page);
  await expect(lead(page)).toBeVisible(); await expect(page.locator('.st-plain')).toHaveCount(0);
  await star(page); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter'); await looking(page);
  expect(errors).toEqual([]);
  await page.route('**/star-map/figures.webp', (r) => r.abort());
  await page.goto('/404.html'); await page.goto('/star-map/');
  await expect(page.locator('.st-plain li').first()).toBeVisible();
});
test('拖到另一種倍率的螢幕, 視窗大小沒變: 格子照新的螢幕點重算', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機不會換螢幕');
  await page.addInitScript(() => { const ask = window.matchMedia; (window as any).asked = []; window.matchMedia = (q) => { const m = ask.call(window, q); if (/^\(resolution: ?[\d.]+dppx\)$/.test(q)) (window as any).asked.push(m); return m; }; });
  const swap = (to: number) => page.evaluate((to) => { Object.defineProperty(window, 'devicePixelRatio', { value: to, configurable: true }); for (const m of (window as any).asked.splice(0)) m.dispatchEvent(new Event('change')); }, to);
  const grid = (q: string) => page.locator(q).first().evaluate((c) => c.getBoundingClientRect().width / (c as HTMLCanvasElement).width);
  await open(page);
  expect(await grid('#sky')).toBeCloseTo(2, 3);
  for (const [to, size] of [[1.25, 1.6], [2, 2], [1.5, 2], [1.25, 1.6]]) { await swap(to); await frames(page, 3); expect(await grid('#sky'), `換到 ${to}`).toBeCloseTo(size, 3); }
  for (const [path, q] of [['/about/', '.sh-hero-bg canvas'], ['/gacha/', '.gd-scene canvas']]) {
    await page.goto(path, { waitUntil: 'networkidle' });
    expect(await grid(q), path).toBeCloseTo(2, 3);
    await swap(1.25); await frames(page, 3);
    expect(await grid(q), `${path} 換到 1.25`).toBeCloseTo(1.6, 3);
  }
});
test('顯示卡把畫面收走又還回來: 天空重新畫出來', async ({ page }) => {
  const errors = await open(page);
  const lit = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#sky')!, g = c.getContext('webgl2')!, d = new Uint8Array(c.width * c.height * 4); g.readPixels(0, 0, c.width, c.height, g.RGBA, g.UNSIGNED_BYTE, d); let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 150) n++; return n; });
  await frames(page, 3);
  const full = await lit();
  await page.evaluate(() => { const x = (window as any).kill = document.querySelector<HTMLCanvasElement>('#sky')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!; x.loseContext(); });
  await page.waitForTimeout(200);
  await page.evaluate(() => (window as any).kill.restoreContext());
  await expect.poll(lit, { timeout: 10_000 }).toBeGreaterThan(full * .8);
  expect(errors).toEqual([]);
});
