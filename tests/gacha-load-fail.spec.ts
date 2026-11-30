import { test, expect, type Page } from '@playwright/test';

// ガチャ頁的三種請求 (卡池 pool.json、LIVE 池 live_pool.json、像素字型) 失敗或卡住不回時:
// 卡池抓不到 → 講人話 + 「再試一次」; 另外兩種沒有也能抽, 不能拖住整頁。
const PAGE = '/gacha/';
const POOL = '**/gacha/pool.json';
const LIVE = '**/gacha/live_pool.json';
const FONT = '**/fonts/pixel/*.woff2';

// 演出用 rAF 計時, 假時鐘下不會自己走: 一律關掉演出, 只看抽不抽得出來。
// 時間用 fastForward 跳 (runFor 會把機器待機動畫的每一格都跑過, 很慢)
test.use({ reducedMotion: 'reduce' });

function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

// 旋鈕在機器畫面 (120×110) 的 (52, 66)
async function clickKnob(page: Page) {
  const box = (await page.locator('#machine').boundingBox())!;
  await page.locator('#machine').click({ position: { x: (52.5 / 120) * box.width, y: (66.5 / 110) * box.height } });
}

async function expectCanDraw(page: Page) {
  await expect(page.locator('#hint')).toContainText('點機器抽一張');
  await expect(page.locator('#retry')).toBeHidden();
  await expect(page.locator('#bookCount')).toHaveText(/^0 \/ \d+$/);
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  await expect(page.locator('#heroRarity')).toHaveText(/^(N|R|SR|LIVE)$/);
  await expect(page.locator('#heroSong a')).toHaveAttribute('href', /^\/translations\/[a-z0-9-]+$/);
}

test('正常情況: 載完能抽, 沒有「再試一次」', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.goto(PAGE);
  await expectCanDraw(page);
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

  // 還是壞的: 再按一次照樣回到同一個畫面
  await retry.click();
  await expect.poll(() => hits).toBe(2);
  await expect(hint).toHaveText('卡池載入失敗 (500)。');
  await expect(retry).toBeVisible();

  broken = false;
  await retry.focus();
  await page.keyboard.press('Enter');          // 鍵盤也按得到
  await expectCanDraw(page);
  expect(hits).toBe(3);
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
  await expect(retry).toBeHidden();
  await page.clock.fastForward(19_000);
  await expect(hint).toHaveText('載入中…');
  await page.clock.fastForward(2_000);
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

test('LIVE 池一直不回: 不拖住整頁, 等一下就照常能抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.clock.install();
  await page.route(LIVE, () => undefined);
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('載入中…');
  await page.clock.fastForward(9_000);
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('LIVE 池 500: 照常能抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.route(LIVE, (route) => route.fulfill({ status: 500, body: 'oops' }));
  await page.goto(PAGE);
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('像素字型一直不回: 不拖住整頁, 等一下就照常能抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.clock.install();
  await page.route(FONT, () => undefined);
  // 字型卡住的時候 load 事件不會來 (站殼 CSS 也在等同一批字型), 不能等它
  await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#hint')).toHaveText('載入中…');
  await page.clock.fastForward(9_000);
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('像素字型抓不到: 照常能抽 (退回系統字)', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.route(FONT, (route) => route.abort('failed'));
  await page.goto(PAGE);
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});
