import { test, expect, type Page, type Route } from '@playwright/test';

// ガチャ頁的四種請求 (卡池 pool.json、卡面 / 機台的圖 art/*.png、LIVE 池 live_pool.json、像素字型) 失敗或卡住不回時:
// 卡池跟圖抓不到 → 講人話 + 「再試一次」; 另外兩種沒有也能抽, 不能拖住整頁。
const PAGE = '/gacha/';
const POOL = '**/gacha/pool.json';
const LIVE = '**/gacha/live_pool.json';
const FONT = '**/fonts/pixel/*.woff2';
const ART = '**/gacha/art/*.png';

// 演出用 rAF 計時, 假時鐘下不會自己走: 一律關掉演出, 只看抽不抽得出來。
// 時間用 fastForward 跳 (runFor 會把機器待機動畫的每一格都跑過, 很慢)
test.use({ reducedMotion: 'reduce' });

function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

// 旋鈕在機台場景 (160×148) 的 (64, 108) (public/gacha/machine.js 的 KNOB_HIT)
async function clickKnob(page: Page) {
  const box = (await page.locator('#machine').boundingBox())!;
  await page.locator('#machine').click({ position: { x: (64.5 / 160) * box.width, y: (108.5 / 148) * box.height } });
}

async function expectCanDraw(page: Page) {
  await expect(page.locator('#hint')).toContainText('點機器抽一張');
  await expect(page.locator('#retry')).toBeHidden();
  await expect(page.locator('#bookCount')).toHaveText(/^0 \/ \d+$/);
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  await expect(page.locator('#heroRarity')).toHaveText(/^稀有度 (N|R|SR|LIVE)$/);
  await expect(page.locator('#heroSong a')).toHaveAttribute('href', /^\/translations\/[a-z0-9-]+$/);
}

// 6 個像素字型都真的進了 document.fonts
const pixelFonts = (page: Page) => page.evaluate(() =>
  [...document.fonts].filter((f) => /^(JP|TC)\d+$/.test(f.family) && f.status === 'loaded').length);
// 機率固定成 0 → 一定抽最高那級; LIVE 池有注入才會是 LIVE
const rigLive = (page: Page) => page.evaluate(() => { Math.random = () => 0; });
const logLength = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('nishina-gacha-log') || '[]').length);

test('正常情況: 載完能抽, 沒有「再試一次」; LIVE 池跟像素字都有進來, 抽一次只記一筆', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toContainText('點機器抽一張');
  expect(await pixelFonts(page)).toBe(6);
  await rigLive(page);
  await expectCanDraw(page);
  await expect(page.locator('#heroRarity')).toHaveText('稀有度 LIVE');
  expect(await logLength(page)).toBe(1);
  await expect(page.locator('#backpack > *')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('斷網開頁 (卡池、LIVE 池、字型全掛) → 再試一次成功後, LIVE 池跟像素字也一起回來', async ({ page }) => {
  const errors = watchPageErrors(page);
  let offline = true;
  for (const u of [POOL, LIVE, FONT]) await page.route(u, (route) => offline ? route.abort('failed') : route.continue());
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('卡池載入失敗 (網路問題)。');
  expect(await pixelFonts(page)).toBe(0);
  offline = false;
  await page.locator('#retry').click();
  await expect(page.locator('#hint')).toContainText('點機器抽一張');
  expect(await pixelFonts(page)).toBe(6);
  await rigLive(page);
  await expectCanDraw(page);
  await expect(page.locator('#heroRarity')).toHaveText('稀有度 LIVE');
  expect(await logLength(page)).toBe(1);
  await expect(page.locator('#backpack > *')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('卡池回 200 但內容不是卡池: 一樣「卡池載入失敗」+ 再試一次, 點機器不會炸', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true;
  await page.route(POOL, (route) => broken ? route.fulfill({ json: { meta: {} } }) : route.continue());
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('卡池載入失敗 (資料不完整)。');
  await expect(page.locator('#retry')).toBeVisible();
  await clickKnob(page);
  await expect(page.locator('#hint')).toHaveText('卡池載入失敗 (資料不完整)。');
  await expect(page.locator('#hero')).toBeHidden();
  broken = false;
  await page.locator('#retry').click();
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('再試一次同時被觸發兩次: 只重抓一次, 圖鑑只建一個', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true, hits = 0;
  await page.route(POOL, (route) => { hits++; return broken ? route.abort('failed') : route.continue(); });
  await page.goto(PAGE);
  await expect(page.locator('#retry')).toBeVisible();
  broken = false;
  await page.evaluate(() => { const b = document.getElementById('retry')!; b.click(); b.click(); });
  await expectCanDraw(page);
  expect(hits).toBe(2);
  await expect(page.locator('#backpack > *')).toHaveCount(1);
  expect(await logLength(page)).toBe(1);
  expect(errors).toEqual([]);
});

test('卡池 500: 講人話 + 「再試一次」, 按了真的重抓, 成功後能抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true, hits = 0;
  await page.route(POOL, (route) => { hits++; return broken ? route.fulfill({ status: 500, body: 'oops' }) : route.continue(); });
  await page.goto(PAGE);
  const hint = page.locator('#hint'), retry = page.locator('#retry');
  await expect(hint).toHaveText('卡池載入失敗 (500)。');
  await expect(hint).not.toContainText('http server');
  await expect(retry).toBeVisible();
  await expect(retry).toHaveText('再試一次');
  const box = (await retry.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(24);
  expect(box.height).toBeGreaterThanOrEqual(24);
  // 這時候點機器不會有事 (也不會炸)
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeHidden();

  // 鍵盤連續重試: 還是壞的 → 回到同一個畫面, 焦點還在按鈕上, 不用重新找
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => hits).toBe(2);
  await expect(hint).toHaveText('卡池載入失敗 (500)。');
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => hits).toBe(3);
  await expect(hint).toHaveText('卡池載入失敗 (500)。');
  await expect(retry).toBeFocused();

  broken = false;
  await page.keyboard.press('Enter');
  await expectCanDraw(page);
  expect(hits).toBe(4);
  expect(errors).toEqual([]);
});

test('卡池連不上 (網路斷): 一樣出「再試一次」', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true;
  await page.route(POOL, (route) => broken ? route.abort('failed') : route.continue());
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('卡池載入失敗 (網路問題)。');
  broken = false;
  await page.locator('#retry').click();
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('卡面 / 機台的圖抓不到: 「圖片載入失敗」+ 再試一次, 成功後能抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true;
  await page.route(ART, (route) => broken ? route.fulfill({ status: 404, body: '' }) : route.continue());
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('圖片載入失敗 (404)。');
  await expect(page.locator('#retry')).toBeVisible();
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeHidden();
  broken = false;
  await page.locator('#retry').click();
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('卡池一直不回 (網路卡住): 20 秒後放棄, 出「再試一次」, 不會永遠停在載入中', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.clock.install();
  let stall = true;
  await page.route(POOL, (route) => stall ? undefined : route.continue());   // 卡住: 不回也不失敗
  await page.goto(PAGE);
  const hint = page.locator('#hint'), retry = page.locator('#retry');
  await expect(hint).toHaveText('載入中…');
  await page.clock.fastForward(10_000);
  await expect(hint).toHaveText('載入中…');                                  // 慢網路還在等
  await expect(retry).toBeHidden();
  await page.clock.fastForward(11_000);
  await expect(hint).toHaveText('卡池載入失敗 (等太久沒有回應)。');
  await expect(retry).toBeVisible();

  // 重試又卡住: 回到載入中, 再 20 秒一樣出重試 (不會因為上一輪的計時器提早跳)
  await retry.click();
  await expect(hint).toHaveText('載入中…');
  await expect(retry).toBeDisabled();                                         // 重試中按鈕關著但不藏
  await page.clock.fastForward(15_000);
  await expect(hint).toHaveText('載入中…');
  await page.clock.fastForward(6_000);
  await expect(hint).toHaveText('卡池載入失敗 (等太久沒有回應)。');

  stall = false;
  await retry.click();
  await expectCanDraw(page);
  // 之後時間再走, 畫面不會被舊的計時器弄亂
  await page.clock.fastForward(30_000);
  await expect(page.locator('#hero')).toBeVisible();
  await expect(retry).toBeHidden();
  await expect(hint).not.toContainText('載入');
  expect(errors).toEqual([]);
});

test('卡池跟圖片都卡住: 20 秒後報卡池 (主要的那個), 不是圖片', async ({ page }) => {
  // 兩邊都是 20 秒; 圖片晚到 (機器忙) 時兩個計時器幾乎同時到, 以前會看誰先跳 → 測試偶爾紅
  const errors = watchPageErrors(page);
  await page.clock.install();
  await page.route(POOL, () => {});   // 都不回也不失敗
  await page.route(ART, () => {});
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('載入中…');
  await page.clock.fastForward(21_000);
  await expect(page.locator('#hint')).toHaveText('卡池載入失敗 (等太久沒有回應)。');
  await expect(page.locator('#retry')).toBeVisible();
  expect(errors).toEqual([]);
});

test('只有圖片卡住: 20 秒後報圖片, 再試一次會真的重抓', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.clock.install();
  let stall = true;
  await page.route(ART, (route) => stall ? undefined : route.continue());
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('載入中…');
  await page.clock.fastForward(21_000);
  await expect(page.locator('#hint')).toHaveText('圖片載入失敗 (等太久沒有回應)。');
  stall = false;
  await page.locator('#retry').click();
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('LIVE 池卡住: 不拖住整頁, 等一下就照常能抽; 晚到的照樣放進 LIVE 池', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.clock.install();
  const held: Route[] = [];
  await page.route(LIVE, (route) => { held.push(route); });
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('載入中…');
  await page.clock.fastForward(9_000);
  await rigLive(page);
  await expectCanDraw(page);
  await expect(page.locator('#heroRarity')).not.toHaveText('稀有度 LIVE');           // LIVE 池還沒到, 降級
  await page.locator('#heroKeep').click();
  await expect(page.locator('#hint')).toHaveText('再點機器抽下一張');

  const arrived = page.waitForResponse((r) => r.url().endsWith('/gacha/live_pool.json'));
  for (const r of held) await r.continue();
  await (await arrived).finished();
  await expect(async () => {
    if (await page.locator('#hero').isVisible()) await page.locator('#heroKeep').click();
    await expect(page.locator('#hero')).toBeHidden();
    await clickKnob(page);
    await expect(page.locator('#heroRarity')).toHaveText('稀有度 LIVE', { timeout: 1000 });
  }).toPass();
  expect(errors).toEqual([]);
});

test('LIVE 池 500: 照常能抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.route(LIVE, (route) => route.fulfill({ status: 500, body: 'oops' }));
  await page.goto(PAGE);
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('像素字型卡住: 不拖住整頁, 等一下就照常能抽; 晚到之後縮圖跟開著的卡會重畫', async ({ page, request }) => {
  const errors = watchPageErrors(page);
  // 圖鑑裡先有一張, 才有縮圖可以比
  const pool = await (await request.get('/gacha/pool.json')).json();
  const song = pool.pool[0];
  await page.addInitScript((id) => {
    if (!localStorage.getItem('nishina-gacha-log'))
      localStorage.setItem('nishina-gacha-log', JSON.stringify([{ id, rarity: 'N', seed: 7, ts: 1 }]));
  }, `${song.id}#${song.lines[0].i}`);
  await page.clock.install();
  const held: Route[] = [];
  await page.route(FONT, (route) => { held.push(route); });
  // 字型卡住的時候 load 事件不會來 (站殼 CSS 也在等同一批字型), 不能等它
  await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#hint')).toHaveText('載入中…');
  await page.clock.fastForward(9_000);
  await expect(page.locator('#hint')).toContainText('點機器抽一張');
  expect(await pixelFonts(page)).toBe(0);
  const slot = page.locator('#backpack .bp-slot.has-art').first();
  await expect(slot).toBeVisible();
  const thumb = () => slot.evaluate((e) => (e as HTMLElement).style.backgroundImage);
  const hero = () => page.locator('#heroCard').evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  const thumb0 = await thumb(), hero0 = await hero();
  expect(thumb0).toContain('data:image/png');

  for (const r of held.splice(0)) await r.continue();
  await expect.poll(async () => { for (const r of held.splice(0)) await r.continue(); return pixelFonts(page); }).toBe(6);
  await expect.poll(thumb).not.toBe(thumb0);
  await expect.poll(hero).not.toBe(hero0);
  expect(await logLength(page)).toBe(2);                                      // 重畫不會多記一筆
  expect(errors).toEqual([]);
});

test('像素字型抓不到: 照常能抽 (退回系統字)', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.route(FONT, (route) => route.abort('failed'));
  await page.goto(PAGE);
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});
