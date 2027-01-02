import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import qrcode from 'qrcode-generator';

// 小物ガチャ: 資料 (objects.json)、機台的圖 (art/*.webp) 抓不到或卡住時講人話 + 「再試一次」; 像素字型抓不到照常能抽。
// 另外是規則本身: 每天 3 次存到 9、重複給撥片、撥片指定歌 / ？？？、引繼 (引繼碼、QR、帶碼的網址)。
// 還有版面: 兩欄時整頁一個畫面、兩個面板一樣高, 機台只放大整數倍; 次數用量表表示。
const PAGE = '/gacha/';
const DATA = '**/gacha/objects.json';
const FONT = '**/fonts/pixel/**/*.woff2';
const ART = /\/gacha\/art\/(machine|knob|capsule|capsule-open)(-25)?\.webp$/;   // 機台場景的圖 (撥片小圖是 <img>, 不算)
const KEY = 'nishina-gacha-objects';

// 演出用 rAF 計時, 假時鐘下不會自己走: 一律關掉演出, 只看抽不抽得出來。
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

// 載完之後機台下只剩次數, 「載入中…」不見。資料還沒到的時候點旋鈕不會動
const loaded = (page: Page) => expect(page.locator('#hint')).toBeEmpty();
// 剩幾次 = 量表亮著的格數 (一格一次)
const stock = (page: Page) => page.locator('#gauge .cells .on');

async function expectCanDraw(page: Page) {
  await loaded(page);
  await expect(page.locator('#retry')).toBeHidden();
  await expect(page.locator('#bookCount')).toHaveText(/^0 \/ \d+$/);
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  await expect(page.locator('#heroInfo h2')).not.toBeEmpty();
  await expect(page.locator('#heroInfo .song a')).toHaveAttribute('href', /^\/translations\/[a-z0-9-]+\/(#L\d+)?$/);
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysAgo = (n: number) => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), KEY);
// 開頁前先放好存檔 (只放一次, reload 不會蓋掉)
const seed = (page: Page, s: object) => page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, JSON.stringify(s)]);
type Obj = { id: string; song: string; name: string; v: string; scene?: string; ja?: string; zh?: string };
async function objects(page: Page): Promise<{ cols: number; atlas: string; songs: { id: string; title: string }[]; objects: Obj[] }> {
  return (await page.request.get('/gacha/objects.json')).json();
}

// 之後每次隨機都落在同一個地方 (0 = 第一個, 接近 1 = 最後一個)
const luck = (page: Page, at: number) => page.evaluate((v) => { Math.random = () => v; }, at);

/* ---------- 載入失敗 ---------- */

test('正常情況: 載完能抽, 沒有「再試一次」; 抽一次扣一次, 收進收藏冊', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.goto(PAGE);
  await expect(stock(page)).toHaveCount(3);
  await expectCanDraw(page);
  await expect(stock(page)).toHaveCount(2);
  await page.locator('#heroOk').click();
  await expect(page.locator('#hero')).toBeHidden();
  await expect(page.locator('#bookCount')).toHaveText(/^1 \/ \d+$/);
  await expect(page.locator('#book .th.own')).toHaveCount(1);
  expect(Object.keys((await saved(page)).own)).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('資料回 200 但內容不對: 「資料載入失敗 (資料不完整)」+ 再試一次, 點機器不會炸', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true;
  await page.route(DATA, (route) => broken ? route.fulfill({ json: { meta: {} } }) : route.continue());
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('資料載入失敗（資料不完整）。');
  await expect(page.locator('#retry')).toBeVisible();
  await clickKnob(page);
  await expect(page.locator('#hint')).toHaveText('資料載入失敗（資料不完整）。');
  await expect(page.locator('#hero')).toBeHidden();
  broken = false;
  await page.locator('#retry').click();
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('資料 500: 講人話 + 「再試一次」; 鍵盤連按重試, 焦點一直在按鈕上; 成功後能抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true, hits = 0;
  await page.route(DATA, (route) => { hits++; return broken ? route.fulfill({ status: 500, body: 'oops' }) : route.continue(); });
  await page.goto(PAGE);
  const hint = page.locator('#hint'), retry = page.locator('#retry');
  await expect(hint).toHaveText('資料載入失敗（500）。');
  await expect(retry).toHaveText('再試一次');
  const box = (await retry.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(24);
  expect(box.height).toBeGreaterThanOrEqual(24);
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeHidden();

  await retry.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => hits).toBe(2);
  await expect(hint).toHaveText('資料載入失敗（500）。');
  await expect(retry).toBeFocused();
  broken = false;
  await page.keyboard.press('Enter');
  await expectCanDraw(page);
  expect(hits).toBe(3);
  expect(errors).toEqual([]);
});

test('再試一次同時被觸發兩次: 只重抓一次, 收藏冊只建一份', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true, hits = 0;
  await page.route(DATA, (route) => { hits++; return broken ? route.abort('failed') : route.continue(); });
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('資料載入失敗（網路問題）。');
  broken = false;
  await page.evaluate(() => { const b = document.getElementById('retry')!; b.click(); b.click(); });
  await expectCanDraw(page);
  expect(hits).toBe(2);
  const { songs } = await objects(page);
  await expect(page.locator('#book .song-row')).toHaveCount(songs.length);
  expect(errors).toEqual([]);
});

test('機台的圖抓不到: 「圖片載入失敗」+ 再試一次, 成功後能抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  let broken = true;
  await page.route(ART, (route) => broken ? route.fulfill({ status: 404, body: '' }) : route.continue());
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('圖片載入失敗（404）。');
  await expect(page.locator('#retry')).toBeVisible();
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeHidden();
  broken = false;
  await page.locator('#retry').click();
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('資料一直不回: 20 秒後放棄, 出「再試一次」, 不會永遠停在載入中', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.clock.install();
  let stall = true;
  await page.route(DATA, (route) => stall ? undefined : route.continue());   // 卡住: 不回也不失敗
  await page.goto(PAGE);
  const hint = page.locator('#hint'), retry = page.locator('#retry');
  await expect(hint).toHaveText('載入中…');
  await page.clock.fastForward(10_000);
  await expect(hint).toHaveText('載入中…');
  await expect(retry).toBeHidden();
  await page.clock.fastForward(11_000);
  await expect(hint).toHaveText('資料載入失敗（沒有回應）。');
  await retry.click();
  await expect(hint).toHaveText('載入中…');
  await expect(retry).toBeDisabled();                                         // 重試中按鈕關著但不藏
  stall = false;
  await page.clock.fastForward(21_000);
  await expect(hint).toHaveText('資料載入失敗（沒有回應）。');          // 第二次那個請求還是卡著的那個
  await retry.click();
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('資料跟圖片都卡住: 20 秒後報資料 (主要的那個), 不是圖片', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.clock.install();
  await page.route(DATA, () => {});
  await page.route(ART, () => {});
  await page.goto(PAGE);
  await expect(page.locator('#hint')).toHaveText('載入中…');
  await page.clock.fastForward(21_000);
  await expect(page.locator('#hint')).toHaveText('資料載入失敗（沒有回應）。');
  expect(errors).toEqual([]);
});

test('像素字型抓不到: 照常能抽 (退回系統字)', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.route(FONT, (route) => route.abort('failed'));
  await page.goto(PAGE);
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

test('存檔壞掉 (不是 JSON): 當成新的開始, 不會炸', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.addInitScript((k) => localStorage.setItem(k, '{oops'), KEY);
  await page.goto(PAGE);
  await expectCanDraw(page);
  expect(errors).toEqual([]);
});

/* ---------- 規則 ---------- */

test('每天 3 次: 用完了點旋鈕抽不出來; 幾天沒來一次補齊, 最多存到 9 次', async ({ page }) => {
  const errors = watchPageErrors(page);
  await seed(page, { v: 1, own: {}, coins: 0, stock: 0, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  await expect(stock(page)).toHaveCount(0);
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeHidden();
  await expect(stock(page)).toHaveCount(0);
  await expect(page.locator('#hint')).toBeEmpty();

  await page.evaluate(([k, d]) => localStorage.setItem(k, JSON.stringify({ v: 1, own: {}, coins: 0, stock: 1, day: d })), [KEY, daysAgo(2)]);
  await page.reload();
  await expect(stock(page)).toHaveCount(7);      // 1 + 3 × 2
  await page.evaluate(([k, d]) => localStorage.setItem(k, JSON.stringify({ v: 1, own: {}, coins: 0, stock: 2, day: d })), [KEY, daysAgo(30)]);
  await page.reload();
  await expect(stock(page)).toHaveCount(9);
  expect(errors).toEqual([]);
});

test('抽到重複給一片撥片; 全部集滿時撥片按鈕關著 (沒有歌可以指定)', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  await seed(page, { v: 1, own: Object.fromEntries(all.map((o) => [o.id, 1])), coins: 0, stock: 3, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  await expect(page.locator('#heroInfo .tag')).toHaveText(/^重複/);
  await expect(page.locator('#coinN')).toHaveText('1');
  await page.locator('#heroOk').click();
  await expect(page.locator('#coinBtn')).toBeDisabled();
  expect((await saved(page)).coins).toBe(1);
  expect(errors).toEqual([]);
});

test.describe('有動畫的時候', () => {
  test.use({ reducedMotion: 'no-preference' });
  test('抽到重複: 蛋還沒開之前撥片數不變 (存檔已經記了), 結果出來才加一', async ({ page }) => {
    const errors = watchPageErrors(page);
    const { objects: all } = await objects(page);
    await seed(page, { v: 1, own: Object.fromEntries(all.map((o) => [o.id, 1])), coins: 2, stock: 3, day: today() });
    await page.goto(PAGE);
    await loaded(page);
    await clickKnob(page);
    await page.waitForTimeout(600);
    await expect(page.locator('#hero')).toBeHidden();
    await expect(page.locator('#coinN')).toHaveText('2');
    expect((await saved(page)).coins).toBe(3);
    await expect(page.locator('#hero')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#coinN')).toHaveText('3');
    expect(errors).toEqual([]);
  });

  test('用撥片指定一首歌: 蛋還沒開就先扣一片, 畫面和存檔都是', async ({ page }) => {
    const errors = watchPageErrors(page);
    const { songs, objects: all } = await objects(page);
    const song = songs.find((s) => all.filter((o) => o.song === s.id).length > 1)!, objs = all.filter((o) => o.song === song.id);
    await seed(page, { v: 1, own: { [objs[0].id]: 1 }, coins: 2, stock: 3, day: today() });
    await page.goto(PAGE);
    await loaded(page);
    await page.locator('#coinBtn').click();
    await luck(page, .999);                                                // 抽到那首的最後一個: 沒有過的, 撥片不會再加回來
    await page.locator('#pickList .btn', { hasText: song.title }).click();
    await expect(page.locator('#machine')).toHaveClass(/busy/);
    await expect(page.locator('#coinN')).toHaveText('1');
    await expect(page.locator('#hero')).toBeHidden();
    expect((await saved(page)).coins).toBe(1);
    await expect(page.locator('#hero')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#coinN')).toHaveText('1');
    await expect(stock(page)).toHaveCount(3);
    expect(errors).toEqual([]);
  });

  // 還原是整份蓋掉: 演出到一半的這一抽屬於被蓋掉的紀錄, 不出結果, 直接回到待機。紀錄剛好等於引繼碼, 不多也不少
  test('抽到重複、蛋還沒開就用引繼還原: 撥片數不會變成負的, 這一抽不出結果, 紀錄剛好是引繼碼的那一份, 接著照常能抽', async ({ page }) => {
    const errors = watchPageErrors(page);
    const { objects: all } = await objects(page);
    await seed(page, { v: 1, own: Object.fromEntries(all.map((o) => [o.id, 1])), coins: 0, stock: 3, day: today() });
    await page.goto(PAGE);
    await loaded(page);
    await page.evaluate(() => {
      const w = window as unknown as { __coins: string[] }, n = document.getElementById('coinN')!;
      w.__coins = [];
      new MutationObserver(() => w.__coins.push(n.textContent!)).observe(n, { childList: true, characterData: true, subtree: true });
    });
    await clickKnob(page);
    await page.locator('#xferOpen').click();
    await page.locator('#xferCode').fill(codeOf({ o: '101', c: 0, s: 5, d: today() }));
    await page.locator('#xferLoad').click();
    await page.locator('#xferLoad').click();
    await expect(page.locator('#xferMsg')).toHaveText('已還原');
    const odd = () => page.evaluate(() => (window as unknown as { __coins: string[] }).__coins.filter((t) => !/^\d+$/.test(t)));
    expect(await odd()).toEqual([]);
    const want = { v: 1, own: { [all[0].id]: 1, [all[2].id]: 1 }, coins: 0, stock: 5, day: today() };
    expect(await saved(page)).toEqual(want);
    await expect(page.locator('#machine')).not.toHaveClass(/busy/);
    await page.waitForTimeout(3500);                                       // 原本的演出早就該結束的時間
    await expect(page.locator('#hero')).toBeHidden();
    expect(await odd()).toEqual([]);
    await expect(page.locator('#coinN')).toHaveText('0');
    await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
    expect(await saved(page)).toEqual(want);
    await page.keyboard.press('Escape');
    await clickKnob(page);
    await expect(page.locator('#hero')).toBeVisible({ timeout: 20_000 });
    await expect(stock(page)).toHaveCount(4);
    expect(errors).toEqual([]);
  });

  test('抽到重複、蛋還沒開就還原成有撥片的紀錄: 畫面上馬上是引繼碼裡的片數, 演出不演完, 直接回到待機', async ({ page }) => {
    const { objects: all } = await objects(page);
    await seed(page, { v: 1, own: Object.fromEntries(all.map((o) => [o.id, 1])), coins: 2, stock: 3, day: today() });
    await page.goto(PAGE);
    await loaded(page);
    await page.locator('#xferOpen').click();
    await page.locator('#xferCode').fill(codeOf({ o: '11', c: 5, s: 4, d: today() }));
    await page.locator('#xferLoad').click();
    await page.keyboard.press('Escape');
    // 抽下去馬上還原 (在同一段程式裡按, 機器慢也還在演出的開頭)
    await clickKnob(page);
    await expect(page.locator('#machine')).toHaveClass(/busy/);
    await page.evaluate(() => { const load = document.getElementById('xferLoad')!; load.click(); if (document.getElementById('xferMsg')!.textContent !== '已還原') load.click(); });
    await expect(page.locator('#coinN')).toHaveText('5');
    await expect(page.locator('#machine')).not.toHaveClass(/busy/, { timeout: 2000 });      // 整段演完要 3 秒多
    await expect(page.locator('#hero')).toBeHidden();
    expect((await saved(page)).coins).toBe(5);
  });
});

test('別的分頁改了存檔、這一頁沒收到通知: 打開引繼、按複製之前都先重讀, 畫面和引繼碼是現在的', async ({ page }) => {
  const { objects: all } = await objects(page), put = (s: object) => page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(s)]);      // 同一個分頁自己寫的不會有通知
  await seed(page, { v: 1, own: { [all[0].id]: 1 }, coins: 0, stock: 3, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  await put({ v: 1, own: { [all[0].id]: 1, [all[1].id]: 2 }, coins: 1, stock: 2, day: today() });
  await expect(page.locator('#coinN')).toHaveText('0');
  await page.locator('#xferOpen').click();
  await expect(page.locator('#coinN')).toHaveText('1');
  await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
  await put({ v: 1, own: { [all[0].id]: 1, [all[1].id]: 3 }, coins: 2, stock: 1, day: today() });
  await page.locator('#xferCopy').click();
  await expect(page.locator('#xferCode')).toHaveValue(/./);
  const code = await page.locator('#xferCode').inputValue(), got = JSON.parse(Buffer.from(code.slice(5), 'base64url').toString());
  expect([got.o.replace(/0+$/, ''), got.c, got.s]).toEqual(['13', 2, 1]);
  await expect(page.locator('#coinN')).toHaveText('2');
});

test('重讀到的存檔是昨天的: 今天的次數馬上補上, 不用等按下去', async ({ page }) => {
  await seed(page, { v: 1, own: {}, coins: 0, stock: 1, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  await expect(stock(page)).toHaveCount(1);
  await page.evaluate(([k, v]) => { localStorage.setItem(k, v); dispatchEvent(new Event('storage')); }, [KEY, JSON.stringify({ v: 1, own: {}, coins: 0, stock: 2, day: daysAgo(1) })]);
  await expect(stock(page)).toHaveCount(5);
  expect(await saved(page)).toMatchObject({ stock: 5, day: today() });
});

test('QR 大小的對照表跟產生 QR 的程式算的一樣: 每一版放得下的字數、多一個字就換下一版', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '不看畫面, 跑一次就好');
  const fits = JSON.parse((await (await page.request.get(PAGE)).text()).match(/QR_FITS = (\[[\d, ]+\])/)![1]) as number[], qrcode = (await import('qrcode-generator')).default;
  const size = (chars: number) => { const q = qrcode(0, 'L'); q.addData('a'.repeat(chars), 'Byte'); q.make(); return q.getModuleCount(); };
  expect(fits).toHaveLength(20);
  for (const [v, max] of fits.entries()) expect([size(max), size(max + 1)], `第 ${v + 1} 版 ${max} 字`).toEqual([21 + 4 * v, 25 + 4 * v]);
});

test('結果已經出來、還沒收進收藏冊就用引繼還原: 結果收掉, 回到機台, 紀錄剛好是引繼碼的那一份', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  await page.goto(PAGE);
  await loaded(page);
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  await page.locator('#xferOpen').click();
  await page.locator('#xferCode').fill(codeOf({ o: '101', c: 3, s: 2, d: today() }));
  await page.locator('#xferLoad').click();
  await page.locator('#xferLoad').click();
  await expect(page.locator('#hero')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#machine')).toBeVisible();
  const want = { v: 1, own: { [all[0].id]: 1, [all[2].id]: 1 }, coins: 3, stock: 2, day: today() };
  expect(await saved(page)).toEqual(want);
  await expect(page.locator('#coinBtn')).toBeEnabled();
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  await expect(stock(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

/* ---------- 同時開好幾個分頁 ---------- */
// 存檔只有一份, 每個分頁都以存檔為準: 別的分頁改了就跟著換, 要寫之前先重讀。已經收到的小物和撥片不會少, 也不會多給
const total = (s: { own: Record<string, number> }) => Object.values(s.own).reduce((a, b) => a + b, 0);
const both = async (page: Page, url = PAGE) => { const other = await page.context().newPage(); await other.goto(url); await loaded(other); return other; };

test('另一個分頁用引繼還原: 這一頁跟著換成還原的紀錄, 再抽一次是加在還原的紀錄上', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  await seed(page, { v: 1, own: { [all[150].id]: 1 }, coins: 0, stock: 3, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  const other = await both(page, `${PAGE}#${codeOf({ o: all.map((_, i) => (i < 120 ? '1' : '0')).join(''), c: 20, s: 5, d: today() })}`);
  await other.locator('#arriveOk').click();
  await expect(other.locator('#bookCount')).toHaveText(/^120 \/ /);
  await expect(page.locator('#bookCount')).toHaveText(/^120 \/ /);
  await expect(page.locator('#coinN')).toHaveText('20');
  await expect(stock(page)).toHaveCount(5);
  await page.bringToFront();
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  const s = await saved(page);
  expect(total(s)).toBe(121);
  expect(all.slice(0, 120).filter((o) => !s.own[o.id])).toEqual([]);
  expect(s.stock).toBe(4);
  expect(s.coins).toBe(Object.keys(s.own).length === 121 ? 20 : 21);
  expect(errors).toEqual([]);
});

test('兩個分頁輪流抽: 兩邊抽到的都在, 次數一起扣, 加起來就是三次', async ({ page }) => {
  await page.goto(PAGE);
  await loaded(page);
  const other = await both(page);
  for (const [p, left] of [[page, 2], [other, 1], [page, 0]] as const) {
    await p.bringToFront();
    await clickKnob(p);
    await expect(p.locator('#hero')).toBeVisible();
    await p.locator('#heroOk').click();
    expect((await saved(p)).stock).toBe(left);
  }
  const s = await saved(page), n = Object.keys(s.own).length;
  expect(total(s)).toBe(3);
  expect(s.coins).toBe(3 - n);
  for (const p of [page, other]) {
    await expect(p.locator('#bookCount')).toHaveText(new RegExp(`^${n} /`));
    await expect(stock(p)).toHaveCount(0);
  }
  await clickKnob(other);
  await expect(other.locator('#hero')).toBeHidden();
});

// 自己這一頁寫 localStorage 不會收到通知: 用來當「別的分頁改了, 這一頁還不知道」
const change = (page: Page, s: object) => page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(s)]);

test('存檔被改過、這一頁還沒收到通知就抽: 先重讀存檔再抽', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  await page.goto(PAGE);
  await loaded(page);
  await change(page, { v: 1, own: { [all[3].id]: 2, [all[4].id]: 1 }, coins: 6, stock: 1, day: today() });
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  let s = await saved(page);
  expect(total(s)).toBe(4);
  expect([s.own[all[3].id] >= 2, s.own[all[4].id] >= 1, s.stock]).toEqual([true, true, 0]);
  await page.locator('#heroOk').click();
  // 別的分頁已經把次數用完: 這一頁不會再多抽一次
  await change(page, { ...s, stock: 1 });
  await page.reload();
  await loaded(page);
  await change(page, { ...s, stock: 0 });
  await clickKnob(page);
  await expect(stock(page)).toHaveCount(0);
  await expect(page.locator('#hero')).toBeHidden();
  s = await saved(page);
  expect(total(s)).toBe(4);
  expect(errors).toEqual([]);
});

test('指定歌的彈窗開著時, 撥片或那首歌剩下的小物在別的分頁拿走了: 不抽、不扣撥片', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { songs, objects: all } = await objects(page);
  const song = songs.find((s) => all.filter((o) => o.song === s.id).length > 1)!, objs = all.filter((o) => o.song === song.id);
  const mine = { v: 1, own: { [objs[0].id]: 1 }, coins: 1, stock: 3, day: today() };
  await seed(page, mine);
  await page.goto(PAGE);
  await loaded(page);
  for (const now of [{ ...mine, coins: 0 }, { ...mine, own: Object.fromEntries(objs.map((o) => [o.id, 1])) }]) {
    await page.locator('#coinBtn').click();
    await change(page, now);
    await page.locator('#pickList .btn', { hasText: song.title }).click();
    await expect(page.locator('#pickDlg')).toBeHidden();
    await expect(page.locator('#coinN')).toHaveText(String(now.coins));
    await expect(page.locator('#hero')).toBeHidden();
    expect(await saved(page)).toEqual(now);
    await change(page, mine);
    await page.reload();
    await loaded(page);
  }
  // 收得到通知的時候: 清單當場跟著換, 沒有撥片就關掉
  const other = await both(page);
  await page.locator('#coinBtn').click();
  await expect(page.locator('#pickList .btn')).toHaveCount(2);
  await change(other, { ...mine, own: Object.fromEntries(objs.map((o) => [o.id, 1])) });
  await expect(page.locator('#pickList .btn')).toHaveCount(1);
  await expect(page.locator('#pickList .btn')).toContainText('？？？');
  await change(other, { ...mine, coins: 0 });
  await expect(page.locator('#pickDlg')).toBeHidden();
  expect(errors).toEqual([]);
});

test('按上一頁回來 (頁面是瀏覽器留著的, 離開時收不到通知)、或切回這個分頁: 重讀存檔', async ({ page }) => {
  const { objects: all } = await objects(page);
  await page.goto(PAGE);
  await loaded(page);
  await change(page, { v: 1, own: { [all[0].id]: 1 }, coins: 1, stock: 3, day: today() });
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(page.locator('#bookCount')).toHaveText(/^1 \/ /);
  await change(page, { v: 1, own: { [all[0].id]: 1, [all[1].id]: 1 }, coins: 1, stock: 3, day: today() });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
  await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
});

// 前 n 個小物各一個的紀錄
const firstN = (all: Obj[], n: number) => ({ v: 1, own: Object.fromEntries(all.slice(0, n).map((o) => [o.id, 1])), coins: 2, stock: 3, day: today() });

test('問要不要還原的時候別的分頁又抽了: 「目前的紀錄」跟著換, 取消之後是別的分頁存的那一份', async ({ page }) => {
  const { objects: all } = await objects(page);
  const now = (n: number) => firstN(all, n);
  await seed(page, now(1));
  await page.goto(`${PAGE}#${codeOf({ o: '0001', c: 9, s: 3, d: today() })}`);
  const other = await both(page);
  await page.bringToFront();
  await expect(page.locator('#arriveSum dd')).toHaveText([`小物 1 / ${all.length}　撥片 9`, `小物 1 / ${all.length}　撥片 2`]);
  await change(other, now(4));
  await expect(page.locator('#arriveSum dd')).toHaveText([`小物 1 / ${all.length}　撥片 9`, `小物 4 / ${all.length}　撥片 2`]);
  await page.locator('#arriveNo').click();
  expect(await saved(page)).toEqual(now(4));
  await expect(page.locator('#bookCount')).toHaveText(/^4 \/ /);
});

test('引繼的彈窗開著時別的分頁又抽了: QR 和複製過的引繼碼跟著換成現在的, 自己貼在框裡的不動', async ({ page }) => {
  const { objects: all } = await objects(page);
  const code = (n: number) => codeOf({ o: all.map((_, i) => (i < n ? '1' : '0')).join(''), c: 2, s: 3, d: today() });
  await seed(page, firstN(all, 4));
  await page.goto(PAGE);
  await loaded(page);
  const other = await both(page);
  await page.bringToFront();
  await openTransfer(page);
  await page.locator('#xferCopy').click();
  await expect(page.locator('#xferCode')).toHaveValue(code(4));
  await change(other, firstN(all, 6));
  await expect(page.locator('#xferCode')).toHaveValue(code(6));
  await expectQr(page, code(6));
  // 框裡是自己貼的東西就不動它
  await page.locator('#xferCode').fill('NCA1.還沒貼完');
  await change(other, firstN(all, 7));
  await expectQr(page, code(7));
  await expect(page.locator('#xferCode')).toHaveValue('NCA1.還沒貼完');
});

test('存檔寫不進去、被清掉、或變成壞的: 這一頁已經抽到的還在, 不會因為重讀就不見; 寫得進去的時候整份放回去', async ({ page }) => {
  const errors = watchPageErrors(page);
  await seed(page, { v: 1, own: {}, coins: 0, stock: 9, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  const draw = async (at: number) => { await luck(page, at); await clickKnob(page); await page.locator('#heroOk').click(); };
  await page.evaluate(() => { const w = window as unknown as { __set: unknown }; w.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await draw(0);
  await draw(.999);
  await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
  await expect(stock(page)).toHaveCount(7);
  await page.evaluate(() => { Storage.prototype.setItem = (window as unknown as { __set: typeof Storage.prototype.setItem }).__set; });
  await draw(.5);
  expect(total(await saved(page))).toBe(3);
  for (const [i, gone] of ([null, '{oops'] as const).entries()) {
    await page.evaluate(([k, v]) => { if (v == null) localStorage.clear(); else localStorage.setItem(k!, v); dispatchEvent(new StorageEvent('storage', { key: k })); }, [KEY, gone]);
    await expect(page.locator('#bookCount')).toHaveText(new RegExp(`^${3 + i} /`));
    await draw(.2 + i / 10);
    const s = await saved(page);
    expect([total(s), s.stock]).toEqual([4 + i, 5 - i]);
  }
  expect(errors).toEqual([]);
});

test.describe('有動畫的時候, 別的分頁改了存檔', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('演出中途別的分頁也抽了一次: 演出照常, 兩邊抽到的都在; 收進收藏冊之前看不出這一抽是什麼', async ({ page }) => {
    const errors = watchPageErrors(page);
    const { objects: all } = await objects(page);
    await seed(page, { v: 1, own: { [all[0].id]: 1 }, coins: 0, stock: 3, day: today() });
    await page.goto(PAGE);
    await loaded(page);
    const other = await both(page);
    await luck(page, .999);
    await luck(other, .5);
    await page.bringToFront();
    await clickKnob(page);
    await clickKnob(other);
    // 別的分頁抽到的先出現在收藏冊; 這一頁自己的還沒開, 不算在裡面
    await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
    await expect(stock(page)).toHaveCount(1);
    await expect(page.locator('#hero')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#heroInfo h2')).toHaveText(all.at(-1)!.name);
    await page.locator('#heroOk').click();
    await expect(page.locator('#bookCount')).toHaveText(/^3 \/ /);
    expect(await saved(page)).toEqual({ v: 1, own: { [all[0].id]: 1, [all[Math.floor(all.length / 2)].id]: 1, [all.at(-1)!.id]: 1 }, coins: 0, stock: 1, day: today() });
    expect(errors).toEqual([]);
  });

  test('抽到重複、蛋還沒開, 那一片撥片就在別的分頁用掉了: 撥片數不會變成負的', async ({ page }) => {
    const { objects: all } = await objects(page);
    const own = Object.fromEntries(all.map((o) => [o.id, 1]));
    await seed(page, { v: 1, own, coins: 0, stock: 3, day: today() });
    await page.goto(PAGE);
    await loaded(page);
    const other = await both(page);
    await page.bringToFront();
    await clickKnob(page);
    const s = await saved(page);
    expect(s.coins).toBe(1);
    await change(other, { ...s, coins: 0, stock: 1 });
    await expect(stock(page)).toHaveCount(1);
    expect(await page.evaluate(() => [document.getElementById('hero')!.className, document.getElementById('coinN')!.textContent])).toEqual(['', '0']);
    await expect(page.locator('#hero')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#coinN')).toHaveText('0');
  });

  test('演出中途別的分頁用引繼還原: 這一抽跟著被蓋掉的紀錄一起不算, 回到待機, 存檔就是引繼碼的那一份', async ({ page }) => {
    const errors = watchPageErrors(page);
    const { objects: all } = await objects(page);
    await seed(page, { v: 1, own: Object.fromEntries(all.map((o) => [o.id, 1])), coins: 0, stock: 3, day: today() });
    await page.goto(PAGE);
    await loaded(page);
    const other = await both(page, `${PAGE}#${codeOf({ o: '101', c: 0, s: 5, d: today() })}`);
    await clickKnob(page);
    await other.locator('#arriveOk').click();
    await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
    await expect(page.locator('#coinN')).toHaveText('0');
    await expect(page.locator('#machine')).not.toHaveClass(/busy/);
    await page.waitForTimeout(3500);
    await expect(page.locator('#hero')).toBeHidden();
    const want = { v: 1, own: { [all[0].id]: 1, [all[2].id]: 1 }, coins: 0, stock: 5, day: today() };
    expect(await saved(page)).toEqual(want);
    await page.bringToFront();
    await clickKnob(page);
    await expect(page.locator('#hero')).toBeVisible({ timeout: 20_000 });
    expect(total(await saved(page))).toBe(3);
    expect(errors).toEqual([]);
  });
});

test('撥片: 只能指定抽過、還沒集滿的歌, 抽出來一定是那首的; ？？？ 一定是還沒遇過的歌', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { songs, objects: all } = await objects(page);
  const [a, b] = songs;                                   // a 抽過一個, b 集滿, 其他沒遇過
  const inA = all.filter((o) => o.song === a.id), inB = all.filter((o) => o.song === b.id);
  const own = { [inA[0].id]: 1, ...Object.fromEntries(inB.map((o) => [o.id, 1])) };
  await seed(page, { v: 1, own, coins: 2, stock: 0, day: today() });
  await page.goto(PAGE);
  await page.locator('#coinBtn').click();
  const choices = page.locator('#pickList .btn');
  await expect(choices).toHaveCount(2);
  await expect(choices.nth(0)).toContainText(a.title);
  await expect(choices.nth(1)).toContainText('？？？');
  await choices.nth(0).click();
  await expect(page.locator('#hero')).toBeVisible();
  expect(inA.map((o) => o.name)).toContain(await page.locator('#heroInfo h2').textContent());
  // 撥片抽一樣是真隨機: 抽到 a 已經有的那個 = 重複, 撥片拿回來一片
  const dup = (await page.locator('#heroInfo .tag').textContent())!.startsWith('重複');
  await page.locator('#heroOk').click();

  await page.locator('#coinBtn').click();
  await page.locator('#pickList .btn', { hasText: '？？？' }).click();
  await expect(page.locator('#hero')).toBeVisible();
  const name = await page.locator('#heroInfo h2').textContent();
  const got = all.find((o) => o.name === name)!;
  expect([a.id, b.id]).not.toContain(got.song);
  await expect(page.locator('#heroInfo .tag')).toHaveText(/^(NEW|〈.+〉已收齊)$/);   // 只有一個小物的歌, 抽到就收齊
  await page.locator('#heroOk').click();
  expect((await saved(page)).coins).toBe(dup ? 1 : 0);
  if (!dup) await expect(page.locator('#coinBtn')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('收藏冊: 拿到的點得開 (轉盤 + 名字), 沒拿到的是剪影、按不下去', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  await seed(page, { v: 1, own: { [all[0].id]: 1 }, coins: 0, stock: 3, day: today() });
  await page.goto(PAGE);
  await expect(page.locator('#book .th.own')).toHaveCount(1);
  await expect(page.locator('#book .th:not(.own)').first()).toBeDisabled();
  await page.locator('#book .th.own').click();
  await expect(page.locator('#itemDlg')).toBeVisible();
  await expect(page.locator('#itemInfo h2')).toHaveText(all[0].name);
  await expect.poll(() => page.locator('#itemSpin').evaluate((c: HTMLCanvasElement) =>
    c.getContext('2d')!.getImageData(0, 0, 256, 256).data.some((v, i) => i % 4 === 3 && v > 0))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#itemDlg')).toBeHidden();
  expect(errors).toEqual([]);
});

test('收藏冊: 單欄 (手機) 只列抽到過的歌, 其餘收成一列、點開才列出來; 兩欄全部列出來', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { songs, objects: all } = await objects(page);
  await seed(page, { v: 1, own: { [all[0].id]: 1 }, coins: 0, stock: 3, day: today() });
  await page.goto(PAGE);
  await expect(page.locator('#book .th.own')).toHaveCount(1);
  const rows = page.locator('#book .song-row'), rest = page.locator('#book details.rest');
  await expect(rows).toHaveCount(songs.length);
  if (page.viewportSize()!.width > 900) {
    await expect(rest).toHaveCount(0);
    await expect(rows.last()).toBeVisible();
  } else {
    await expect(rest.locator('summary')).toHaveText(`未收集${songs.length - 1} 首`);
    await expect(page.locator('#book > .song-row')).toHaveCount(1);
    await expect(rows.last()).toBeHidden();
    await rest.locator('summary').click();
    await expect(rows.last()).toBeVisible();
    // 抽一次, 收藏冊重畫之後還是打開的
    await clickKnob(page);
    await page.locator('#heroOk').click();
    await expect(rest).toHaveAttribute('open', '');
  }
  expect(errors).toEqual([]);
});

/* ---------- 引繼 ---------- */

// 引繼碼的格式 (public/gacha/index.html 的 encode): NCA1. + base64url(JSON {o, c, s, d})
const codeOf = (j: object) => 'NCA1.' + Buffer.from(JSON.stringify(j), 'utf8').toString('base64url');
const openTransfer = async (page: Page) => { await page.locator('#xferOpen').click(); await expect(page.locator('#xferDlg')).toBeVisible(); };

test('引繼碼: 複製 → 清掉網站資料 → 貼回來 (按兩次確認) 收集、撥片、次數都回來; 亂打的讀不出來', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  const own = { [all[0].id]: 2, [all[5].id]: 1, [all.at(-1)!.id]: 1 };
  await seed(page, { v: 1, own, coins: 4, stock: 6, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  await openTransfer(page);
  await page.locator('#xferCopy').click();
  const code = await page.locator('#xferCode').inputValue();
  expect(code).toMatch(/^NCA1\.[A-Za-z0-9_-]+$/);
  // 格式沒變: 跟照規格自己組出來的一樣
  expect(code).toBe(codeOf({ o: all.map((o) => (own[o.id] ?? 0).toString(36)).join(''), c: 4, s: 6, d: today() }));

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#bookCount')).toHaveText(/^0 \/ /);
  await openTransfer(page);
  await page.locator('#xferCode').fill('NCA1.亂打');
  await page.locator('#xferLoad').click();
  await expect(page.locator('#xferMsg')).toHaveText('無法讀取引繼碼，請確認是否完整貼上');

  await page.locator('#xferCode').fill(code);
  await page.locator('#xferLoad').click();
  await expect(page.locator('#xferMsg')).toContainText('再按一次');
  await expect(page.locator('#bookCount')).toHaveText(/^0 \/ /);      // 第一次只是確認, 還沒蓋
  await page.locator('#xferLoad').click();
  await expect(page.locator('#xferMsg')).toHaveText('已還原');
  await expect(page.locator('#bookCount')).toHaveText(/^3 \/ /);
  await expect(stock(page)).toHaveCount(6);
  const s = await saved(page);
  expect(s.own).toEqual(own);
  expect(s.coins).toBe(4);
  expect(errors).toEqual([]);
});

test('引繼: 入口在收藏冊標題列的右邊, 不把那一列撐高; 彈窗整個在畫面裡, 關掉之後焦點回到入口', async ({ page }) => {
  const errors = watchPageErrors(page);
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(DATA, async (r) => { await gate; await r.continue(); });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
  const open = page.locator('#xferOpen');
  await expect(open).toBeDisabled();                                    // 資料載好之前沒有紀錄可以引繼
  release();
  await loaded(page);
  await expect(open).toBeEnabled();
  await expect(open).toHaveText('引繼');
  const head = await page.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    const btn = document.getElementById('xferOpen')!, h = box('bookHead'), b = box('xferOpen'), c = box('bookCount'), t = document.querySelector('#bookHead .t')!.getBoundingClientRect();
    const p = document.getElementById('bookPanel')!, pad = parseFloat(getComputedStyle(p).paddingRight) + 2;
    btn.style.display = 'none';
    const alone = box('bookHead').height;
    btn.style.display = '';
    return { taller: h.height - alone, btn: [b.top - t.top, b.height], right: p.getBoundingClientRect().right - pad - b.right, afterCount: b.left - c.right, whole: b.top % 1 };
  });
  expect(head).toEqual({ taller: 0, btn: [0, 24], right: 0, afterCount: expect.any(Number), whole: 0 });
  expect(head.afterCount).toBeGreaterThanOrEqual(12);
  await open.click();
  const dlg = page.locator('#xferDlg');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#xferTitle')).toHaveText('引繼');
  await expect(dlg.locator('p')).toHaveText(/^收集紀錄只存在這個瀏覽器(，超過七天未開啟本站會自動清除)?。更換裝置或清除網站資料前請先複製引繼碼。$/);
  await expect(dlg.locator('#xferQr')).toBeVisible();
  const fit = await page.evaluate(() => {
    const d = document.getElementById('xferDlg')!.getBoundingClientRect(), q = document.getElementById('xferQr')!.getBoundingClientRect();
    return { dlg: d.left >= 0 && d.top >= 0 && d.right <= innerWidth && d.bottom <= innerHeight, qr: q.left >= d.left && q.right <= d.right && q.top >= d.top && q.bottom <= d.bottom,
      scroll: document.getElementById('xferDlg')!.scrollHeight <= document.getElementById('xferDlg')!.clientHeight, wide: document.documentElement.scrollWidth <= innerWidth };
  });
  expect(fit).toEqual({ dlg: true, qr: true, scroll: true, wide: true });
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await expect(open).toBeFocused();
  expect(errors).toEqual([]);
});

// iPhone 上的瀏覽器 (WebKit) 七天沒開會清掉網站存的資料: 那半句只給會被清掉的人看
test('引繼: 「超過七天未開啟本站會自動清除」只在會清資料的瀏覽器顯示', async ({ page }) => {
  await page.goto(PAGE);
  await loaded(page);
  await openTransfer(page);
  await expect(page.locator('#xferExpiry')).toBeHidden();
  await page.addInitScript(() => { (window as unknown as { GestureEvent: unknown }).GestureEvent = function () {}; });
  await page.reload();
  await loaded(page);
  await openTransfer(page);
  await expect(page.locator('#xferExpiry')).toBeVisible();
  await expect(page.locator('#xferExpiry')).toHaveText('，超過七天未開啟本站會自動清除');
});

// QR 應該長的樣子 (每一格 1 / 0), 跟畫布上實際畫的
const qrRows = (text: string) => {
  const q = qrcode(0, 'L'); q.addData(text, 'Byte'); q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (q.isDark(r, c) ? '1' : '0')).join(''));
};
const drawnQr = (page: Page) => page.locator('#xferQr').evaluate((cv: HTMLCanvasElement) => {
  const w = cv.width, d = w ? cv.getContext('2d')!.getImageData(0, 0, w, w).data : [], rows: string[] = [];
  for (let y = 0; y < w; y++) { let row = ''; for (let x = 0; x < w; x++) row += d[(y * w + x) * 4 + 3] ? '1' : '0'; rows.push(row); }
  const cs = getComputedStyle(cv);
  return { w, h: cv.height, rows, css: [parseFloat(cs.width), parseFloat(cs.height)], card: cs.backgroundColor };
});
const urlOf = (page: Page, code: string) => `${new URL(page.url()).origin}/gacha/#${code}`;
// 畫布上的 QR (去掉四周的留白) 就是這串引繼碼的網址
const expectQr = (page: Page, code: string) => expect.poll(async () => (await drawnQr(page)).rows.slice(4, -4).map((r) => r.slice(4, -4))).toEqual(qrRows(urlOf(page, code)));

test('引繼的 QR: 打開引繼才載入產生的程式; 內容是這一頁的網址加 # 和引繼碼; 一格放大整數倍 (2 到 4)、四周留白 4 格', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  let asked = 0;
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/gacha/lib/qrcode.js') asked++; });
  // 收藏全滿、撥片最多: 引繼碼最長的情況
  await seed(page, { v: 1, own: Object.fromEntries(all.map((o) => [o.id, 35])), coins: 1_000_000, stock: 9, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  await page.waitForLoadState('networkidle');
  expect(asked).toBe(0);
  await openTransfer(page);
  await expect(page.locator('#xferQr')).toBeVisible();
  expect(asked).toBe(1);
  await page.locator('#xferCopy').click();
  const code = await page.locator('#xferCode').inputValue();
  const want = qrRows(urlOf(page, code)), n = want.length, got = await drawnQr(page);
  expect([got.w, got.h]).toEqual([n + 8, n + 8]);
  const blank = '0'.repeat(n + 8);
  expect(got.rows.slice(0, 4).concat(got.rows.slice(-4))).toEqual(Array(8).fill(blank));
  expect(got.rows.slice(4, -4)).toEqual(want.map((r) => `0000${r}0000`));
  const scale = got.css[0] / got.w;
  expect([2, 3, 4]).toContain(scale);
  expect(got.css[1]).toBe(got.css[0]);
  expect(got.card).toBe('rgb(241, 231, 200)');                           // 淺色的紙卡, 深色的格子
  expect(code.length).toBeLessThanOrEqual(5 + Math.ceil((all.length + 43) / 3) * 4);
  expect(errors).toEqual([]);
});

test('引繼的 QR 用的程式跟相依套件 qrcode-generator 的原檔一模一樣 (套件更新時這一份要跟著換)', async () => {
  expect(readFileSync('public/gacha/lib/qrcode.js').equals(readFileSync('node_modules/qrcode-generator/dist/qrcode.mjs'))).toBe(true);
});

test('引繼的 QR 載不到: 彈窗照樣打開, 只是沒有 QR, 引繼碼照樣能複製', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.route('**/gacha/lib/qrcode.js', (r) => r.abort('failed'));
  await page.goto(PAGE);
  await loaded(page);
  await openTransfer(page);
  await expect(page.locator('#xferQr')).toHaveAttribute('hidden', '');
  await page.locator('#xferCopy').click();
  await expect(page.locator('#xferCode')).toHaveValue(/^NCA1\./);
  expect(errors).toEqual([]);
});

test('引繼的 QR 還沒載到: 按了彈窗馬上開, 引繼碼先能複製; QR 好了補上去, 彈窗不會跳; 四秒還沒到就把留給它的位置收掉', async ({ page }) => {
  const errors = watchPageErrors(page);
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  await page.route('**/gacha/lib/qrcode.js', async (r) => { await gate; await r.continue(); });
  await page.goto(PAGE);
  await loaded(page);
  const dlg = page.locator('#xferDlg'), qr = page.locator('#xferQr');
  await page.locator('#xferOpen').click();
  await expect(dlg).toBeVisible({ timeout: 1500 });
  await expect(qr).toBeHidden();
  await page.locator('#xferCopy').click();
  const code = await page.locator('#xferCode').inputValue();
  expect(code).toMatch(/^NCA1\./);
  await expect.poll(() => qr.getAttribute('hidden'), { timeout: 8000 }).toBe('');
  const short = (await dlg.boundingBox())!;
  // 關掉再開: 位置重新留, 這次在四秒內載到
  await page.keyboard.press('Escape');
  await page.locator('#xferOpen').click();
  await expect(dlg).toBeVisible({ timeout: 1500 });
  const before = (await dlg.boundingBox())!;
  expect(before.height).toBeGreaterThan(short.height + 100);
  await expect(qr).toBeHidden();
  release();
  await expect(qr).toBeVisible();
  await expectQr(page, code);
  expect(await dlg.boundingBox()).toEqual(before);
  expect(errors).toEqual([]);
});

test('引繼的彈窗開著時貼碼還原: 彈窗裡的 QR 和引繼碼跟著換成還原之後的紀錄', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  await seed(page, { v: 1, own: { [all[1].id]: 1 }, coins: 2, stock: 3, day: today() });
  await page.goto(PAGE);
  await loaded(page);
  await openTransfer(page);
  await expectQr(page, codeOf({ o: all.map((_, i) => (i === 1 ? '1' : '0')).join(''), c: 2, s: 3, d: today() }));
  // 舊的碼 (小物比較少、昨天的日期): 還原之後的紀錄跟貼上的那串不一樣, 框裡換成現在的
  await page.locator('#xferCode').fill(codeOf({ o: '1020', c: 7, s: 1, d: daysAgo(1) }));
  await page.locator('#xferLoad').click();
  await page.locator('#xferLoad').click();
  await expect(page.locator('#xferMsg')).toHaveText('已還原');
  const now = codeOf({ o: all.map((_, i) => '1020'[i] ?? '0').join(''), c: 7, s: 4, d: today() });
  await expect(page.locator('#xferCode')).toHaveValue(now);
  await expectQr(page, now);
  expect(errors).toEqual([]);
});

test('帶引繼碼的網址: 一進頁網址裡的碼就拿掉; 問要不要還原, 取消就什麼都不動', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  const mine = { v: 1, own: { [all[1].id]: 1, [all[2].id]: 3 }, coins: 2, stock: 1, day: today() };
  await seed(page, mine);
  const code = codeOf({ o: all.map((_, i) => (i === 0 || i === 7 ? '1' : '0')).join(''), c: 5, s: 4, d: today() });
  // 頁面上其他的程式 (站殼、統計) 開始跑的時候, 網址已經是乾淨的
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { (window as unknown as { __href: string }).__href = location.href; }));
  await page.goto(`${PAGE}#${code}`);
  await expect(page.locator('#arriveDlg')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  expect(await page.evaluate(() => (window as unknown as { __href: string }).__href)).not.toContain('NCA1');
  await expect(page.locator('#arriveMsg')).toHaveText('以引繼碼的紀錄還原，將覆蓋這個瀏覽器目前的紀錄。');
  await expect(page.locator('#arriveSum dt')).toHaveText(['引繼碼的紀錄', '目前的紀錄']);
  await expect(page.locator('#arriveSum dd')).toHaveText([`小物 2 / ${all.length}　撥片 5`, `小物 2 / ${all.length}　撥片 2`]);
  await expect(page.locator('#arriveNo')).toBeFocused();                 // 預設停在「取消」
  await page.locator('#arriveNo').click();
  await expect(page.locator('#arriveDlg')).toBeHidden();
  expect(await saved(page)).toEqual(mine);
  await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
  // 重新整理不會再問 (碼已經不在網址裡)
  await page.reload();
  await loaded(page);
  await expect(page.locator('#arriveDlg')).toBeHidden();
  expect(errors).toEqual([]);
});

test('帶引繼碼的網址: 按「還原」整份蓋掉 (不合併), 網址是乾淨的; Esc 等於取消', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  const mine = { v: 1, own: { [all[1].id]: 1, [all[2].id]: 3 }, coins: 2, stock: 1, day: today() };
  await seed(page, mine);
  const code = codeOf({ o: all.map((_, i) => (i === 0 ? '2' : i === 7 ? '1' : '0')).join(''), c: 5, s: 4, d: today() });
  await page.goto(`${PAGE}#${code}`);
  await expect(page.locator('#arriveDlg')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#arriveDlg')).toBeHidden();
  expect(await saved(page)).toEqual(mine);

  await page.goto(`${PAGE}?again#${code}`);
  await page.locator('#arriveOk').click();
  await expect(page.locator('#arriveMsg')).toHaveText('已還原。');
  await expect(page.locator('#arriveOk')).toBeHidden();
  await expect(page.locator('#arriveNo')).toHaveText('關閉');
  expect(page.url()).toMatch(/\/gacha\/\?again$/);                      // 只拿掉 # 後面, 其他的不動
  // 原本有的 all[1]、all[2] 不在碼裡: 蓋掉之後沒有了
  expect(await saved(page)).toEqual({ v: 1, own: { [all[0].id]: 2, [all[7].id]: 1 }, coins: 5, stock: 4, day: today() });
  await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
  await expect(stock(page)).toHaveCount(4);
  await page.locator('#arriveNo').click();
  await expect(page.locator('#arriveDlg')).toBeHidden();
  expect(errors).toEqual([]);
});

test('舊的引繼碼 (那時候小物比較少) 照樣能還原, 後來加的小物當作沒有', async ({ page }) => {
  const { objects: all } = await objects(page);
  await page.goto(`${PAGE}#${codeOf({ o: '1020', c: 0, s: 3, d: daysAgo(40) })}`);
  await page.locator('#arriveOk').click();
  await expect(page.locator('#arriveMsg')).toHaveText('已還原。');
  const s = await saved(page);
  expect(s.own).toEqual({ [all[0].id]: 1, [all[2].id]: 2 });
  expect(s.stock).toBe(9);                                                // 40 天沒開: 補到存滿
});

// 網址帶進來的碼是別人給的: 格式、長度、每一欄的型別和範圍有一項不對就整個不收, 紀錄不動, 網址照樣清乾淨
const o199 = '0'.repeat(199);
const BAD: [string, string][] = [
  ['不是 base64', 'NCA1.%E4%BA%82'],
  ['解出來不是 JSON', 'NCA1.' + Buffer.from('<img src=x onerror=alert(1)>').toString('base64url')],
  ['是 JSON 但不是物件', codeOf([1, 2])],
  ['null', codeOf(null as unknown as object)],
  ['少一欄', codeOf({ o: o199, c: 0, s: 3 })],
  ['多一欄', codeOf({ o: o199, c: 0, s: 3, d: '2026-12-01', x: 1 })],
  ['小物那一串有別的字', codeOf({ o: '<b>' + o199, c: 0, s: 3, d: '2026-12-01' })],
  ['撥片是負的', codeOf({ o: o199, c: -1, s: 3, d: '2026-12-01' })],
  ['撥片太多', codeOf({ o: o199, c: 1e6 + 1, s: 3, d: '2026-12-01' })],
  ['撥片不是整數', codeOf({ o: o199, c: 1.5, s: 3, d: '2026-12-01' })],
  ['撥片是字串', codeOf({ o: o199, c: '4', s: 3, d: '2026-12-01' })],
  ['次數超過能存的', codeOf({ o: o199, c: 0, s: 10, d: '2026-12-01' })],
  ['日期不存在', codeOf({ o: o199, c: 0, s: 3, d: '2026-02-31' })],
  ['日期格式不對', codeOf({ o: o199, c: 0, s: 3, d: '2026/12/01' })],
  ['太長', codeOf({ o: '1'.repeat(4000), c: 0, s: 3, d: '2026-12-01' })],
  ['只有開頭', 'NCA1.'],
];
for (const [what, code] of BAD) {
  test(`帶壞掉的引繼碼的網址 (${what}): 只說讀不出來, 紀錄不動, 網址裡的碼拿掉`, async ({ page }) => {
    const errors = watchPageErrors(page);
    const { objects: all } = await objects(page);
    const mine = { v: 1, own: { [all[1].id]: 1 }, coins: 2, stock: 1, day: today() };
    await seed(page, mine);
    await page.goto(`${PAGE}#${code}`);
    await expect(page.locator('#arriveDlg')).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
    await expect(page.locator('#arriveMsg')).toHaveText('無法讀取網址中的引繼碼。');
    await expect(page.locator('#arriveOk')).toBeHidden();
    await expect(page.locator('#arriveSum')).toBeEmpty();
    await expect(page.locator('#arriveNo')).toHaveText('關閉');
    // 碼裡的字沒有變成頁面上的東西
    expect(await page.locator('#arriveDlg').evaluate((d) => d.querySelectorAll('img, b, script').length)).toBe(0);
    await page.locator('#arriveNo').click();
    expect(await saved(page)).toEqual(mine);
    // 貼到引繼碼的框裡一樣讀不出來
    await openTransfer(page);
    await page.locator('#xferCode').fill(decodeURIComponent(code));
    await page.locator('#xferLoad').click();
    await page.locator('#xferLoad').click();
    await expect(page.locator('#xferMsg')).toHaveText('無法讀取引繼碼，請確認是否完整貼上');
    expect(await saved(page)).toEqual(mine);
    expect(errors).toEqual([]);
  });
}

// 已經開著這一頁, 在同一個分頁的網址列貼上引繼的網址: 只有 # 後面變, 瀏覽器不會重新載入
test('已經開著扭蛋頁, 同一個分頁貼上帶引繼碼的網址: 一樣把碼拿掉、問要不要還原; 再貼一次再問一次', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page);
  const mine = { v: 1, own: { [all[1].id]: 1 }, coins: 2, stock: 1, day: today() };
  await seed(page, mine);
  await page.goto(PAGE);
  await loaded(page);
  await page.evaluate(() => { (window as unknown as { __same: boolean }).__same = true; });
  const code = codeOf({ o: '101', c: 5, s: 4, d: today() });

  await page.goto(`${PAGE}#${code}`);
  await expect(page.locator('#arriveDlg')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __same?: boolean }).__same)).toBe(true);     // 沒有重新載入
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.locator('#arriveSum dd')).toHaveText([`小物 2 / ${all.length}　撥片 5`, `小物 1 / ${all.length}　撥片 2`]);
  await expect(page.locator('#arriveNo')).toBeFocused();
  await page.locator('#arriveNo').click();
  expect(await saved(page)).toEqual(mine);

  await page.goto(`${PAGE}#NCA1.亂打`);
  await expect(page.locator('#arriveMsg')).toHaveText('無法讀取網址中的引繼碼。');
  expect(new URL(page.url()).hash).toBe('');
  // 還沒關掉就再貼一次: 換成新的這一串
  await page.goto(`${PAGE}#${code}`);
  await expect(page.locator('#arriveMsg')).toHaveText('以引繼碼的紀錄還原，將覆蓋這個瀏覽器目前的紀錄。');
  await expect(page.locator('#arriveOk')).toBeVisible();
  await expect(page.locator('#arriveNo')).toBeFocused();
  await page.locator('#arriveOk').click();
  await expect(page.locator('#arriveMsg')).toHaveText('已還原。');
  expect(await saved(page)).toEqual({ v: 1, own: { [all[0].id]: 1, [all[2].id]: 1 }, coins: 5, stock: 4, day: today() });
  await expect(page.locator('#bookCount')).toHaveText(/^2 \/ /);
  expect(errors).toEqual([]);
});

test('同一個分頁貼上帶引繼碼的網址時別的彈窗開著: 先關掉, 畫面上只有一個彈窗', async ({ page }) => {
  await page.goto(PAGE);
  await loaded(page);
  await openTransfer(page);
  await page.goto(`${PAGE}#${codeOf({ o: '1', c: 0, s: 3, d: today() })}`);
  await expect(page.locator('#arriveDlg')).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
});

test('資料還沒載好就在同一個分頁貼上帶引繼碼的網址: 碼先拿掉, 載好之後問一次', async ({ page }) => {
  const { objects: all } = await objects(page);
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(DATA, async (r) => { await gate; await r.continue(); });
  await page.goto(PAGE, { waitUntil: 'domcontentloaded' });
  await page.goto(`${PAGE}#${codeOf({ o: '1', c: 0, s: 3, d: today() })}`, { waitUntil: 'commit' });
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  await expect(page.locator('#arriveDlg')).toBeHidden();
  release();
  await expect(page.locator('#arriveDlg')).toBeVisible();
  await page.locator('#arriveOk').click();
  await page.locator('#arriveNo').click();
  await expect(page.locator('#arriveDlg')).toBeHidden();
  expect((await saved(page)).own).toEqual({ [all[0].id]: 1 });
});

test('網址 # 後面不是引繼碼的: 不問、不動網址', async ({ page }) => {
  await page.goto(`${PAGE}#book`);
  await loaded(page);
  await expect(page.locator('#arriveDlg')).toBeHidden();
  expect(new URL(page.url()).hash).toBe('#book');
});

test('帶引繼碼的網址、資料第一次沒載到: 網址先清乾淨, 再試一次成功之後才問', async ({ page }) => {
  const { objects: all } = await objects(page);
  let broken = true;
  await page.route(DATA, (route) => broken ? route.fulfill({ status: 500, body: 'oops' }) : route.continue());
  await page.goto(`${PAGE}#${codeOf({ o: '1', c: 0, s: 3, d: today() })}`);
  await expect(page.locator('#hint')).toHaveText('資料載入失敗（500）。');
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.locator('#arriveDlg')).toBeHidden();
  broken = false;
  await page.locator('#retry').click();
  await expect(page.locator('#arriveDlg')).toBeVisible();
  await page.locator('#arriveOk').click();
  expect((await saved(page)).own).toEqual({ [all[0].id]: 1 });
});

test('鍵盤: 機台可以 Tab 到, Enter / 空白鍵抽; 收進收藏冊後焦點回到機台 (空白鍵放開不會順便把結果關掉)', async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.goto(PAGE);
  await expect(stock(page)).toHaveCount(3);
  await page.locator('#machine').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#hero')).toBeVisible();
  await expect(page.locator('#heroOk')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#hero')).toBeHidden();
  await expect(page.locator('#machine')).toBeFocused();
  await page.keyboard.press(' ');
  await expect(page.locator('#hero')).toBeVisible();
  await expect(page.locator('#heroOk')).toBeFocused();
  await expect(stock(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

/* ---------- 版面 ---------- */

// 兩欄 (寬於 900px): 扭蛋機和收藏冊並排, 上緣下緣都要切齊。收藏冊的高度跟著舞台, 不是各寫一個數字碰巧一樣
async function expectLevel(page: Page, when: string) {
  const [stage, book] = await page.evaluate(() => ['stagePanel', 'bookPanel'].map((id) => {
    const r = document.getElementById(id)!.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom };
  }));
  expect(book.top, `${when}: 上緣`).toBe(stage.top);
  expect(book.bottom, `${when}: 下緣`).toBe(stage.bottom);
}
const stageHeight = (page: Page) => page.locator('#stagePanel').evaluate((e) => e.getBoundingClientRect().height);

test('兩欄: 兩個面板一樣高、上下切齊; 打開和關掉引繼、抽到東西、收進收藏冊、捲動之後都一樣', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '單欄是上下排, 不比高度');
  const errors = watchPageErrors(page);
  await page.goto(PAGE);
  await loaded(page);
  await expectLevel(page, '剛載入');
  const h = await stageHeight(page);
  const list = () => page.locator('#book').evaluate((e) => ({ top: e.getBoundingClientRect().top, shown: e.clientHeight, all: e.scrollHeight }));
  const before = await list();
  // 清單占滿標題下面到面板底, 放不下的在裡面捲
  expect(before.all).toBeGreaterThan(before.shown);
  expect(await page.evaluate(() => { const b = document.getElementById('book')!.getBoundingClientRect(), p = document.getElementById('bookPanel')!.getBoundingClientRect(); return p.bottom - b.bottom; })).toBe(16);

  await page.locator('#xferOpen').click();
  await expect(page.locator('#xferQr')).toBeVisible();
  await expectLevel(page, '打開引繼');
  await page.locator('#xferCopy').click();
  await expect(page.locator('#xferCode')).toHaveValue(/^NCA1\./);
  await expectLevel(page, '複製引繼碼');
  expect(await stageHeight(page)).toBe(h);
  expect(await list()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(page.locator('#xferDlg')).toBeHidden();
  await expectLevel(page, '關掉引繼');
  expect(await stageHeight(page)).toBe(h);
  expect(await list()).toEqual(before);

  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  await expectLevel(page, '抽到東西');
  await page.locator('#heroOk').click();
  await expect(page.locator('#book .th.own')).toHaveCount(1);
  await expectLevel(page, '收進收藏冊');
  expect(await stageHeight(page)).toBe(h);

  for (const y of [0, 120, 1e6]) {
    await page.evaluate((v) => scrollTo(0, v), y);
    await expectLevel(page, `捲到 ${y}`);
  }
  expect(errors).toEqual([]);
});

test('兩欄: 抽到的東西比面板高, 舞台長高, 收藏冊跟著一樣高', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '單欄是上下排, 不比高度');
  const data = await objects(page) as { objects: Src[] };
  for (const o of data.objects) { o.ja = 'あ'.repeat(900); o.zh = '長'.repeat(900); }
  await page.route(DATA, (r) => r.fulfill({ json: data }));
  await page.goto(PAGE);
  await loaded(page);
  const h = await stageHeight(page);
  await clickKnob(page);
  await expect(page.locator('#hero')).toBeVisible();
  expect(await stageHeight(page)).toBeGreaterThan(h);
  await expectLevel(page, '舞台被撐高');
  await page.locator('#heroOk').click();
  await expect(page.locator('#hero')).toBeHidden();
  expect(await stageHeight(page)).toBe(h);
  await expectLevel(page, '收進收藏冊');
});

// 兩欄整頁剛好一個畫面 (全站頁尾接在下面, 往下捲才看得到): 頁首 56 + 一行的標題區 40 + 間距 12 + 面板 + 底下 12 (陰影 6 + 留空 6) = 視窗高, 面板高取偶數。
// 機台 (160×148) 的一格: 視窗寬 1072、高 816 以上 4px, 不然在螢幕倍率 1 是 2.5px (圖上一點剛好一個螢幕點, 其他倍率在 ground.spec.ts); 左欄只留機台的寬度, 哪一種都要點得到旋鈕
const LAYOUTS: [number, number, number][] = [[901, 700, 2.5], [1024, 768, 2.5], [1280, 720, 2.5], [1280, 668, 2.5], [1280, 620, 2.5], [901, 620, 2.5], [1071, 900, 2.5], [1404, 815, 2.5],
  [1072, 816, 4], [1404, 825, 4], [1920, 1080, 4]];
for (const [width, height, scale] of LAYOUTS) {
  test(`兩欄 ${width}×${height}: 整頁一個畫面不用捲, 機台一格 ${scale}px、上下置中, 點旋鈕才抽`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', '自己開視窗大小, 跑一次就好');
    await page.setViewportSize({ width, height });
    await page.goto(PAGE);
    await loaded(page);
    const m = await page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      const stage = box('#stagePanel'), book = box('#bookPanel'), machine = box('#machine'), status = box('#status');
      return {
        page: document.body.offsetHeight, foot: box('.site-footer').top, wide: document.documentElement.scrollWidth, view: innerHeight, vw: innerWidth,
        hero: box('.sh-hero').height, top: stage.top, bottom: stage.bottom, panel: stage.height,
        left: stage.left, right: book.right, prompt: box('.sh-prompt').left, text: box('.sh-hero-text').right,
        w: machine.width, h: machine.height, px: getComputedStyle(document.getElementById('machine')!).getPropertyValue('--mpx').trim(),
        above: machine.top - stage.top, below: stage.bottom - status.bottom, side: [machine.left - stage.left, stage.right - machine.right],
      };
    });
    expect([m.page, m.foot, m.wide], '不用捲, 頁尾從畫面下緣開始').toEqual([height, height, width]);
    expect(m.hero).toBe(40);
    expect(m.top).toBe(56 + 40 + 12);
    expect(m.panel).toBe(Math.floor((height - 120) / 2) * 2);
    expect(m.bottom + 6).toBeLessThanOrEqual(m.view);
    // 面板的左右緣跟標題區的字 (= 頁首的站名、選單) 切齊, 落在整數 px
    expect([m.left, m.right]).toEqual([m.prompt, m.text]);
    expect(m.left % 1).toBe(0);
    expect([m.w, m.h, m.px]).toEqual([160 * scale, 148 * scale, `${scale}px`]);
    expect(m.side).toEqual(scale < 3 ? [50, 50] : [10, 10]);
    expect(m.above).toBe(m.below);
    expect(m.above % 1).toBe(0);
    expect(m.above).toBeGreaterThanOrEqual(18);
    await expectLevel(page, '剛載入');

    // 旋鈕以外的地方 (機台左上角) 點了不抽
    await page.locator('#machine').click({ position: { x: 8, y: 8 } });
    await expect(stock(page)).toHaveCount(3);
    await expect(page.locator('#hero')).toBeHidden();
    // 抽說明最長的那一個: 卡片最高, 它放得下別的就放得下
    const long = (o: { scene?: string; ja?: string; zh?: string }) => Math.max((o.scene ?? '').length, (o.ja ?? '').length, (o.zh ?? '').length);
    const all = (await objects(page)).objects, most = Math.max(...all.map(long));
    await luck(page, (all.findIndex(o => long(o) === most) + .5) / all.length);
    await clickKnob(page);
    await expect(page.locator('#hero')).toBeVisible();
    await expect(stock(page)).toHaveCount(2);
    await expectLevel(page, '抽到東西');
    expect(await page.evaluate(() => [document.body.offsetHeight, document.querySelector('.site-footer')!.getBoundingClientRect().top, scrollY]), '抽到東西之後也不用捲').toEqual([height, height, 0]);
  });
}

test('兩欄, 視窗比 620 矮: 不縮機台, 面板維持最矮的 500, 整頁可以捲', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '自己開視窗大小, 跑一次就好');
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto(PAGE);
  await loaded(page);
  const m = await page.evaluate(() => ({ page: document.body.offsetHeight, foot: document.querySelector('.site-footer')!.getBoundingClientRect().top, panel: document.getElementById('stagePanel')!.getBoundingClientRect().height,
    w: document.getElementById('machine')!.getBoundingClientRect().width }));
  expect(m).toEqual({ page: 620, foot: 620, panel: 500, w: 400 });
  await expectLevel(page, '剛載入');
});

// 1920×1080 的筆電放大 150%, 視窗大約 1280×620: 說明最長的那幾個抽到了也要整頁放得下, 按鈕看得到; 後面的地面照機台擺, 抽到的時候不能動
for (const [scale, height] of [[1, 620], [1.25, 620], [1.5, 620], [1.25, 660], [2, 620]]) test(`1280×${height} 螢幕 ${scale} 倍: 抽到說明最長的 25 個, 新的、重複的都不用捲`, async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop', '自己開視窗大小, 跑一次就好');
  const context = await browser.newContext({ deviceScaleFactor: scale, viewport: { width: 1280, height }, reducedMotion: 'reduce', serviceWorkers: 'block' }), page = await context.newPage();
  await page.goto(PAGE); await loaded(page);
  const all = (await objects(page)).objects, long = (o: { scene?: string; ja?: string; zh?: string }) => Math.max((o.scene ?? '').length, (o.ja ?? '').length, (o.zh ?? '').length);
  const most = all.map((o, i) => [long(o), i]).sort((a, b) => b[0] - a[0]).slice(0, 25).map(([, i]) => (i + .5) / all.length);
  const out = await page.evaluate(async ([key, most]) => {
    const frame = () => new Promise((r) => requestAnimationFrame(r)), machine = document.getElementById('machine')!, real = Math.random, ground = () => parseFloat(document.documentElement.style.getPropertyValue('--gy')), before = ground();
    const got: { scroll: number; button: number; again: boolean; moved: number }[] = [];
    for (const at of [...most, ...most]) {
      const own = JSON.parse(localStorage.getItem(key) ?? 'null'); if (own) { own.stock = 9; localStorage.setItem(key, JSON.stringify(own)); }
      Math.random = () => at; machine.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); Math.random = real;
      for (let t = 0; t < 30 && !document.querySelector('#hero.show'); t++) await frame();
      await frame();
      got.push({ scroll: document.body.offsetHeight - innerHeight, button: innerHeight - document.getElementById('heroOk')!.getBoundingClientRect().bottom, again: !!document.querySelector('#heroInfo .tag.coin'), moved: Math.abs(ground() - before) });
      document.getElementById('heroOk')!.click(); await frame();
    }
    return got;
  }, [KEY, most] as const);
  expect(out.filter((o) => o.again)).toHaveLength(25);
  expect(out.filter((o) => o.scroll > 0 || o.button < 12), '要捲、或按鈕太靠邊').toEqual([]);
  expect(Math.max(...out.map((o) => o.moved)), '地面動了幾 px').toBeLessThan(.1);
  await context.close();
});

test('兩欄: 標題區只有提示列一行, 頁名留給讀螢幕的人, 沒有行星', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '單欄的標題區另外看');
  await page.goto(PAGE);
  await loaded(page);
  const hero = page.locator('.sh-hero');
  await expect(hero.locator('.sh-prompt')).toBeVisible();
  await expect(hero.getByText('個小物'), '數量收藏冊已經有了, 標題區不再寫一次').toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: '小物ガチャ' })).toHaveCount(1);
  expect(await hero.locator('.sh-title').evaluate((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; })).toEqual([1, 1]);
  await expect(hero.locator('.sh-orb')).toHaveCount(0);
});

test('兩欄: 收藏冊夠寬就把歌排成兩排, 不夠寬一排; 縮圖一樣大', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '自己開視窗大小, 跑一次就好');
  const columns = () => page.evaluate(() => {
    const rows = [...document.querySelectorAll('#book .song-row')].map((e) => Math.round(e.getBoundingClientRect().left));
    const th = document.querySelector('#book .th')!.getBoundingClientRect();
    return { columns: new Set(rows).size, th: [th.width, th.height] };
  });
  await page.setViewportSize({ width: 1280, height: 720 });      // 小的機台, 收藏冊 510 寬
  await page.goto(PAGE);
  await loaded(page);
  expect(await columns()).toEqual({ columns: 2, th: [52, 52] });
  await page.setViewportSize({ width: 1404, height: 825 });      // 一格 4px 的機台, 收藏冊 350 寬
  await expect.poll(columns).toEqual({ columns: 1, th: [52, 52] });
});

// 次數的量表: 9 格 (最多存 9 次) 分三組 (一天補 3 次), 亮的是剩下的次數; 旁邊標下一次補的時間和補幾次, 存滿就不標
const GAUGE: [number, number, string | null][] = [[0, 0, '+3'], [3, 0, '+3'], [5, 0, '+3'], [7, 0, '+2'], [8, 0, '+1'], [9, 0, null], [2, 1, '+3'], [1, 5, null]];
for (const [left, days, next] of GAUGE) {
  const now = Math.min(9, left + 3 * days);
  test(`量表: ${days ? `${days} 天前剩 ${left} 次, 今天打開` : `剩 ${left} 次`} → 亮 ${now} 格${next ? `, 標 00:00 ${next}` : ', 存滿不標'}`, async ({ page }) => {
    await seed(page, { v: 1, own: {}, coins: 0, stock: left, day: daysAgo(days) });
    await page.goto(PAGE);
    await loaded(page);
    const gauge = page.locator('#gauge');
    await expect(gauge.locator('.cells i')).toHaveCount(9);
    await expect(stock(page)).toHaveCount(now);
    // 亮的一定是前面連續的那幾格
    expect(await gauge.locator('.cells i').evaluateAll((cells) => cells.map((c) => c.classList.contains('on')).lastIndexOf(true))).toBe(now - 1);
    await expect(gauge.locator('.cells i.day')).toHaveCount(2);
    await expect(gauge).toHaveAttribute('aria-label', `今天還能抽 ${now} 次，最多累積 9 次，每日 00:00 補充 3 次`);
    if (next) await expect(page.locator('#gaugeNext')).toHaveText(`00:00 ${next}`);
    else await expect(page.locator('#gaugeNext')).toBeHidden();
  });
}

test('量表: 單欄、兩欄都用量表, 沒有另外一句次數的字和頁尾的規則說明; 抽一次少一格; 兩欄整列維持一行', async ({ page }) => {
  await page.goto(PAGE);
  await loaded(page);
  await expect(page.locator('#gauge')).toBeVisible();
  await expect(page.locator('#status')).not.toContainText('今天還能抽');
  await expect(page.locator('footer:not(.site-footer)')).toHaveCount(0);
  await clickKnob(page);
  await page.locator('#heroOk').click();
  await expect(stock(page)).toHaveCount(2);
  const cells = await page.locator('#gauge .cells i').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }));
  expect(cells.every(([w, h]) => w === 12 && h === 20)).toBe(true);
  if (page.viewportSize()!.width > 900) {
    const tops = await page.locator('#status > *').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
    expect(new Set(tops).size, '量表、撥片數、按鈕在同一行').toBe(1);
  }
});

test('量表: 高對比模式 (系統換掉所有顏色) 下, 亮的格子是實心、暗的是空心, 看得出剩幾次', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto(PAGE);
  await loaded(page);
  const look = (sel: string) => page.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e); return { fill: c.backgroundColor, edge: c.borderTopColor }; });
  const on = await look('#gauge .cells .on'), off = await look('#gauge .cells i:not(.on)');
  expect(on.fill).toBe(on.edge);
  expect(off.fill).not.toBe(off.edge);
  expect(on.fill).not.toBe(off.fill);
});

test('引繼的 QR: 高對比模式下一樣是淺底深格, 掃得到', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto(PAGE);
  await loaded(page);
  await openTransfer(page);
  await expect(page.locator('#xferQr')).toBeVisible();
  await expect(page.locator('#xferQr')).toHaveCSS('background-color', 'rgb(241, 231, 200)');
});

// 單欄的標題區跟完整 Live 播放頁在手機上的排法一樣: 提示列一行, 資訊折到下一行靠右
for (const [width, height] of [[390, 844], [360, 740]]) {
  test(`單欄 ${width}×${height}: 標題區只有提示列一行, 沒有行星; 量表整個在面板裡, 沒有橫向捲軸`, async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', '自己開視窗大小, 跑一次就好');
    await page.setViewportSize({ width, height });
    await page.goto(PAGE);
    await loaded(page);
    await expect(page.locator('.sh-hero .sh-orb')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: '小物ガチャ' })).toHaveCount(1);
    const m = await page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      const gauge = box('#gauge'), stage = box('#stagePanel');
      return { hero: box('.sh-hero').height, title: box('.sh-title').width,
        gauge: [gauge.left - stage.left, stage.right - gauge.right], wide: document.documentElement.scrollWidth, status: box('#status').bottom, view: innerHeight };
    });
    expect(m.hero).toBe(40);
    expect(m.title).toBe(1);
    expect(Math.min(...m.gauge), '量表離面板左右緣').toBeGreaterThanOrEqual(18);
    expect(m.wide).toBe(width);
    expect(m.status, '次數列在第一個畫面裡').toBeLessThan(m.view);
  });
}

// 視窗大小變了, 星空照新的大小重畫: 不重新整理把視窗拉到手機那麼窄, 一格還是方的, 不會變成又窄又高的一條線
test('不重新整理從兩欄拉窄到手機的寬度再拉回來: 星空的一格一直是方的, 一直看得到', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '自己開視窗大小, 跑一次就好');
  await page.setViewportSize({ width: 1404, height: 825 });
  await page.goto(PAGE);
  const sky = page.locator('.gd-scene canvas');
  // 一格的寬 ÷ 高, 還有畫布有沒有跟上畫面的寬
  const cell = () => sky.evaluate((c: HTMLCanvasElement) => { const b = c.getBoundingClientRect(); return (b.width / c.width) / (b.height / c.height); });
  const short = () => sky.evaluate((c: HTMLCanvasElement) => Math.abs(innerWidth - c.getBoundingClientRect().width));
  for (const [width, height] of [[1404, 825], [800, 825], [390, 844], [1404, 825]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(short, { message: `${width}` }).toBeLessThan(3);
    expect(await cell(), `${width}`).toBeCloseTo(1, 1);
    await expect(sky).toBeVisible();
  }
});

test('單欄 768×1024: 舞台再寬機台也不放到最大, 面板不撐到視窗高, 收藏冊排在下面', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '自己開視窗大小, 跑一次就好');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(PAGE);
  await loaded(page);
  const m = await page.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    return { w: box('machine').width, h: box('machine').height, stage: box('stagePanel'), bookTop: box('bookPanel').top };
  });
  expect([m.w, m.h]).toEqual([400, 370]);
  expect(m.stage.width).toBeGreaterThan(640 + 36);
  expect(m.stage.height).toBeLessThan(580);   // 機台 444 + 提示 + 次數列 (墊了底) + 面板的框和內距 = 568
  expect(m.bookTop).toBeGreaterThanOrEqual(m.stage.bottom);
});

/* ---------- 出處 ---------- */

type Src = Obj & { ja?: string; zh?: string; l?: number; scene?: string; title?: boolean };

test('每個小物都有出處: 歌詞那一句 (有第幾句)、MV 裡的那一幕、或歌名本身, 而且歌詞句是乾淨的一句', async ({ page }) => {
  const { objects: all } = await objects(page) as { objects: Src[] };
  for (const o of all) {
    const kinds = [o.ja ? 'line' : '', o.scene ? 'scene' : '', o.title ? 'title' : ''].filter(Boolean);
    expect(kinds, o.id).toHaveLength(1);
    if (o.ja) {
      expect(o.l, o.id).toBeGreaterThan(0);
      expect(o.ja, o.id).not.toMatch(/\n/);
    }
  }
});

test('收藏冊: 歌名連到歌詞頁的那一句 (#L), 打開就是同一句; MV 才有的小物寫 MV 裡的這一幕', async ({ page }) => {
  const errors = watchPageErrors(page);
  const { objects: all } = await objects(page) as { objects: Src[] };
  const withLine = all.find((o) => o.l && o.l > 5)!, withScene = all.find((o) => o.scene)!;
  await seed(page, { v: 1, own: { [withLine.id]: 1, [withScene.id]: 1 }, coins: 0, stock: 3, day: today() });
  await page.goto(PAGE);

  await page.locator(`#book .th.own[aria-label="${withScene.name}"]`).click();
  await expect(page.locator('#itemInfo .line')).toContainText('MV 裡的這一幕');
  await expect(page.locator('#itemInfo .line')).toContainText(withScene.scene!);
  await page.keyboard.press('Escape');

  await page.locator(`#book .th.own[aria-label="${withLine.name}"]`).click();
  const link = page.locator('#itemInfo .song a');
  await expect(link).toHaveAttribute('href', `/translations/${withLine.song}/#L${withLine.l}`);
  await expect(page.locator('#itemInfo .line [lang=ja]')).toHaveText(withLine.ja!);
  await link.click();
  await expect(page.locator(`#L${withLine.l} .ja`)).toHaveText(withLine.ja!);
  expect(errors).toEqual([]);
});

test('收藏冊: 只看正面的小物 (still) 拖了不轉, 其他的照拖的距離轉', async ({ page }) => {
  // 資料裡不一定有只看正面的小物: 攔下來自己標一件, 兩種都驗得到
  const data = await objects(page) as { objects: (Obj & { still?: boolean })[] };
  const [other, still] = data.objects;
  delete other.still; still.still = true;
  await page.route(DATA, (r) => r.fulfill({ json: data }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seed(page, { v: 1, own: { [still.id]: 1, [other.id]: 1 }, coins: 0, stock: 3, day: today() });
  await page.goto(PAGE);
  const cv = page.locator('#itemSpin');
  const shot = () => cv.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const drag = async () => {
    const b = (await cv.boundingBox())!, y = b.y + b.height / 2;
    await page.mouse.move(b.x + b.width * .3, y); await page.mouse.down();
    await page.mouse.move(b.x + b.width * .6, y, { steps: 4 }); await page.mouse.up();
  };
  for (const o of [other, still, other]) {
    await page.locator(`#book .th.own[aria-label="${o.name}"]`).first().click();
    await expect(cv).toHaveAttribute('aria-label', o.still ? o.name : `${o.name} 的 360 度轉盤`);
    await expect.poll(() => cv.evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, 256, 256).data.some((v) => v > 0))).toBe(true);
    const front = await shot();
    await drag();
    expect(await shot() === front, o.name).toBe(!!o.still);
    await page.keyboard.press('Escape');
  }
});

const png = (name: string) => readFileSync(`public/gacha/obj/${name}.png`);

test('小物的圖換了, 來過的人也看得到新的: 每張圖的網址帶著自己的版本, 版本跟圖檔對得上; 資料每次都確認有沒有新的', async ({ page }) => {
  const { atlas, objects: all } = await objects(page);
  const ver = (name: string) => createHash('sha256').update(png(name)).digest('hex').slice(0, 8);
  const stale = [['atlas', atlas], ...all.map((o) => [o.id, o.v])].filter(([name, v]) => v !== ver(name)).map(([name]) => name);
  expect(stale, '圖換過之後要重跑 scripts/gacha/build_objects.py').toEqual([]);

  const [a, b] = all, urls = new Set<string>();
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/gacha/obj/')) urls.add(u.pathname + u.search); });
  const data = page.waitForRequest(DATA);
  await seed(page, { v: 1, own: { [a.id]: 1, [b.id]: 1 }, coins: 0, stock: 3, day: today() });
  await page.goto(PAGE);
  expect((await (await data).allHeaders())['cache-control']).toBe('max-age=0');     // fetch 的 cache: 'no-cache'
  for (const o of [a, b]) {
    await page.locator(`#book .th.own[aria-label="${o.name}"]`).first().click();
    await expect(page.locator('#itemDlg')).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await expect.poll(() => [...urls]).toEqual([['atlas', atlas], [a.id, a.v], [b.id, b.v]].map(([name, v]) => `/gacha/obj/${name}.png?v=${v}`));
});

test('小物的圖沒有壞掉: 每張轉盤都是 48 格、每格 128px, 收藏冊的縮圖放得下全部', async ({ page }) => {
  const { cols, objects: all } = await objects(page);
  // 寬高寫在檔頭 (IHDR), 檔案最後一塊一定是 IEND (寫到一半的檔案沒有)
  const size = (name: string) => {
    const b = png(name);
    return b.length > 44 && b.toString('latin1', b.length - 8, b.length - 4) === 'IEND' ? `${b.readUInt32BE(16)}×${b.readUInt32BE(20)}` : '壞檔';
  };
  expect(all.map((o) => [o.id, size(o.id)]).filter(([, s]) => s !== `${48 * 128}×128`)).toEqual([]);
  expect(size('atlas')).toBe(`${cols * 96}×${Math.ceil(all.length / cols) * 96}`);
});
