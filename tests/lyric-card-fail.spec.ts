import { test, expect, type Page, type Route } from '@playwright/test';

// 歌詞頁「抄到紙上」: 卡片程式 (/_astro/lyricCard.*.js) 或手寫字型載不到時, 不能永遠停在「拿紙筆中…」。
// 外站一律不連 (Google Fonts 用 route 換掉); 要等的地方用假時鐘 (page.clock), 不真的等。
const PAGE = '/translations/nishina-1999/';
const CHUNK = /\/_astro\/lyricCard\.[^/]+\.js/;
const GF_CSS = /^https:\/\/fonts\.googleapis\.com\//;
const EXT = /^https?:\/\/(?!127\.0\.0\.1|localhost)/;

const card = (page: Page) => page.locator('[data-cp-card]');
const wait = (page: Page) => card(page).locator('.cp-wait');
const retry = (page: Page) => card(page).locator('[data-a=retry]');
const save = (page: Page) => card(page).locator('[data-a=save]');

/** 記下頁面丟出來的 JS 錯 */
function errors(page: Page) {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  return errs;
}
async function openCard(page: Page) {
  await page.clock.install();
  await page.goto(PAGE, { waitUntil: 'load' });
  await page.locator('[data-song-content] .ln-pen').first().click();
  await page.locator('[data-cp-bar] [data-a=card]').click();
  await expect(card(page)).toBeVisible();
}
/** 畫好了: 字收掉、下載鈕出現而且真的有圖、紙上有畫東西 */
async function drawn(page: Page) {
  await expect(wait(page)).toBeHidden();
  await expect(save(page)).toBeVisible();
  await expect(save(page)).toHaveAttribute('href', /^data:image\/png;base64,.{2000,}/);
  const ink = await card(page).locator('canvas').evaluate((cv: HTMLCanvasElement) => {
    const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 4 * 97) if (d[i + 3] === 255 && d[i] < 120) n++;
    return n;
  });
  expect(ink, '紙上要有深色的筆畫').toBeGreaterThan(20);
}
/** 沒拿到: 有訊息、有夠大的「再試一次」、沒有下載鈕可以按 */
async function failed(page: Page) {
  await expect(wait(page).locator('p')).toContainText('沒拿到紙筆');
  await expect(retry(page)).toBeVisible();
  const box = (await retry(page).boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
  await expect(save(page)).toBeHidden();
  await expect(card(page).locator('[data-a=share]')).toBeHidden();
}

// 有的 Chromium 會把抓失敗的模組記住 (同一個網址再 import 不重抓; GitHub CI 上就是這樣), 有的不會。
// 兩種都跑: 預設那種, 加上強制「記住失敗」的那種 (關掉 ModuleMapDoNotCacheFailedFetch)。
const closers: (() => Promise<void>)[] = [];
test.afterEach(async () => { await Promise.all(closers.splice(0).map((c) => c())); });
for (const caching of [false, true]) for (const how of ['abort', '500'] as const) {
  test(`卡片程式載不到 (${how}${caching ? ', 瀏覽器記住失敗的模組' : ''}): 出「沒拿到紙筆」+ 再試一次, 不丟 JS 錯; 再試一次後畫得出來`, async ({ page: dflt, browser }, info) => {
    let page = dflt;
    if (caching) {
      const b = await browser.browserType().launch({ args: ['--disable-blink-features=ModuleMapDoNotCacheFailedFetch'] });
      page = await (await b.newContext({ ...info.project.use })).newPage();
      closers.push(() => b.close());   // 測試結束一起關掉
    }
    const errs = errors(page);
    await page.route(EXT, (r) => r.fulfill({ status: 404, body: '' }));
    let bad = true, n = 0;
    await page.route(CHUNK, (r) => { n++; return !bad ? r.continue() : how === 'abort' ? r.abort('failed') : r.fulfill({ status: 500, body: 'oops' }); });
    await openCard(page);
    await failed(page);
    expect(n).toBe(1);
    // 還是壞的: 再按一次還是同一個結果, 而且真的有重抓
    await retry(page).click();
    await expect.poll(() => n).toBe(2);
    await failed(page);
    bad = false;
    await retry(page).click();
    await drawn(page);
    expect(n).toBe(3);
    expect(errs).toEqual([]);
  });
}

test('卡片程式卡住不回: 12 秒後出「沒拿到紙筆」; 之後通了再試一次畫得出來', async ({ page }) => {
  const errs = errors(page);
  await page.route(EXT, (r) => r.fulfill({ status: 404, body: '' }));
  const stuck: Route[] = [];
  let hang = true;
  await page.route(CHUNK, (r) => { if (hang) stuck.push(r); else return r.continue(); });
  await openCard(page);
  await expect.poll(() => stuck.length).toBe(1);
  await page.clock.runFor(7_000);                         // 假時鐘平常也跟著真的時間走, 留寬一點
  await expect(wait(page).locator('p')).toHaveText('拿紙筆中…');
  await expect(save(page)).toBeHidden();                  // 還沒有圖: 沒有下載鈕
  await page.clock.runFor(5_500);
  await failed(page);
  hang = false; await Promise.all(stuck.splice(0).map((r) => r.continue()));
  await retry(page).click();
  await drawn(page);
  expect(errs).toEqual([]);
});

test('Google Fonts 的 CSS 卡住不回: 5 秒後先用系統字畫出來', async ({ page }) => {
  const errs = errors(page);
  await page.route(EXT, (r) => r.fulfill({ status: 404, body: '' }));
  let n = 0;
  await page.route(GF_CSS, () => { n++; });               // 不回
  await openCard(page);
  await expect.poll(() => n).toBe(1);
  // 時鐘停住, 之後時間只由 runFor 推 (不會被機器忙不忙影響)
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 500);
  await page.clock.runFor(4_000);
  await expect(wait(page)).toBeVisible();
  await expect(wait(page).locator('p')).toHaveText('拿紙筆中…');
  await expect(save(page)).toBeHidden();
  await page.clock.runFor(1_000);
  await drawn(page);
  // 等不到過一次就記住: 切選項重畫不再等 5 秒 (時鐘停著, 一毫秒都沒過也畫得出來)
  await card(page).locator('[data-o=ro]').check();
  await drawn(page);
  expect(errs).toEqual([]);
});

test('字型檔 (gstatic) 卡住不回: 5 秒後先用系統字畫出來', async ({ page }) => {
  const errs = errors(page);
  await page.route(EXT, (r) => r.fulfill({ status: 404, body: '' }));
  await page.route(GF_CSS, (r) => r.fulfill({ status: 200, contentType: 'text/css',
    body: '@font-face{font-family:"Klee One";src:url(https://fonts.gstatic.com/s/x.woff2) format("woff2")}@font-face{font-family:"LXGW WenKai TC";src:url(https://fonts.gstatic.com/s/y.woff2) format("woff2")}' }));
  let n = 0;
  await page.route(/^https:\/\/fonts\.gstatic\.com\//, () => { n++; });   // 不回
  await openCard(page);
  await expect.poll(() => n).toBeGreaterThan(0);
  await page.clock.runFor(5_500);
  await drawn(page);
  expect(errs).toEqual([]);
});

test('正常 (字型抓不到, 馬上失敗): 直接畫出來, 沒有錯誤訊息', async ({ page }) => {
  const errs = errors(page);
  await page.route(EXT, (r) => r.fulfill({ status: 404, body: '' }));
  await openCard(page);
  await drawn(page);
  await expect(retry(page)).toBeHidden();
  // 切選項會重畫, 畫完一樣有圖
  await card(page).locator('[data-o=ro]').check();
  await drawn(page);
  expect(errs).toEqual([]);
});

test('字型很快就到: 5 秒後換一段重抄, 還是會等新的字 (不會被當成「字型慢」直接用系統字)', async ({ page }) => {
  const errs = errors(page);
  await page.route(EXT, (r) => r.fulfill({ status: 404, body: '' }));
  await openCard(page);
  await drawn(page);
  // 記下之後每次畫有沒有去要字型
  await page.evaluate(() => {
    const w = window as unknown as { fontLoads: number };
    w.fontLoads = 0;
    const orig = document.fonts.load.bind(document.fonts);
    document.fonts.load = (...a: Parameters<FontFaceSet['load']>) => { w.fontLoads++; return orig(...a); };
  });
  await page.clock.runFor(6_000);
  await card(page).locator('[data-o=ro]').check();
  await drawn(page);
  expect(await page.evaluate(() => (window as unknown as { fontLoads: number }).fontLoads)).toBeGreaterThan(0);
  expect(errs).toEqual([]);
});
