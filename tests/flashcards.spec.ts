import { test, expect, type Page } from '@playwright/test';

// 單字卡 (/extras/flashcards/): 歌詞頁入口、翻面、分類、進度存在這台裝置、拖曳甩出去
// 牌一首歌一個檔 (/extras/flashcards/decks/<id>.json), 選到才抓: 讀卡片上的字之前先等牌到 (ready)
const SONG = 'nishina-wawon';
const PAGE = `/extras/flashcards/?song=${SONG}`;

async function stubExternal(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    const type = route.request().resourceType();
    if (type === 'image' || type === 'font') return route.fulfill({ status: 404, body: '' });
    if (type === 'stylesheet') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (type === 'script') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
}

test.beforeEach(async ({ page }) => { await stubExternal(page); });

const statText = (page: Page) => page.locator('#fc-stat').textContent();
const ready = (page: Page) => expect(page.locator('#fc-table')).toHaveAttribute('data-state', 'ready');
const DECK = /\/extras\/flashcards\/decks\/([^/]+)\.json$/;

test('歌詞頁的「單字卡」按鈕帶到那首歌的牌', async ({ page }) => {
  await page.goto(`/translations/${SONG}/`);
  const btn = page.getByRole('link', { name: '✦ 單字卡' });
  await expect(btn).toBeVisible();
  await btn.click();
  await expect(page).toHaveURL(new RegExp(`/extras/flashcards/\\?song=${SONG}`));
  await expect(page.locator('#fc-song')).toHaveValue(SONG);
});

test('點卡片翻面: 背面有讀音、這首歌的那一句 (標出詞)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(PAGE);
  const card = page.locator('#fc-card');
  await expect(card.locator('.fc-front')).toBeVisible();
  const word = (await card.locator('.fc-front').textContent())!.trim();
  expect(word.length).toBeGreaterThan(0);
  await card.click();
  await expect(card.locator('.fc-back')).toBeVisible();
  await expect(card.locator('.fc-back .fc-line mark')).toHaveCount(1);
  await expect(card.locator('.fc-back .fc-h')).toHaveText(word);
  await card.click();
  await expect(card.locator('.fc-front')).toBeVisible();
  expect(errors).toEqual([]);
});

test('鍵盤 → 記得、← 再看; 重新整理後進度還在', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });   // 不等動畫
  await page.goto(PAGE);
  await ready(page);
  const front = page.locator('#fc-card .fc-front');
  const first = await front.textContent();
  await expect(page.locator('#fc-stat')).toContainText('記得 0 /');

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#fc-stat')).toContainText('記得 1 /');
  await expect(front).not.toHaveText(first!);

  const second = await front.textContent();
  await page.keyboard.press('ArrowLeft');                  // 再看: 不算記得, 換下一張
  await expect(page.locator('#fc-stat')).toContainText('記得 1 /');
  await expect(front).not.toHaveText(second!);

  await page.reload();
  await expect(page.locator('#fc-stat')).toContainText('記得 1 /');
  await expect(front).not.toHaveText(first!);              // 記得的那張不會再出來當第一張
});

test('拖著甩右 = 記得; 拖一點點放手會滑回中間', async ({ page }) => {
  await page.goto(PAGE);
  const card = page.locator('#fc-card');
  await expect(card.locator('.fc-front')).toBeVisible();
  const b = (await card.boundingBox())!;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;

  // 慢慢拖 20px 放手: 不分類, 卡片回到原位
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(cx + i * 5, cy);
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect.poll(() => card.evaluate(el => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  await expect(page.locator('#fc-stat')).toContainText('記得 0 /');
  await expect(card.locator('.fc-back')).toBeHidden();     // 拖完放手不算點一下, 不翻面

  // 拖過桌緣再放手 → 甩出去記得 (不靠測試機的速度估計)
  const tb = (await page.locator('#fc-table').boundingBox())!;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(cx + (tb.width * 0.95) * i / 6, cy);
  await page.mouse.up();
  await expect(page.locator('#fc-stat')).toContainText('記得 1 /', { timeout: 3000 });
});

test('換歌: 下拉選單換一副牌', async ({ page }) => {
  await page.goto(PAGE);
  const sel = page.locator('#fc-song');
  const other = await sel.locator('option').evaluateAll((os, cur) => os.map(o => (o as HTMLOptionElement).value).find(v => v !== cur), SONG);
  expect(other).toBeTruthy();
  await ready(page);
  const before = await statText(page);
  await sel.selectOption(other!);
  await expect(page.locator('#fc-stat')).not.toHaveText(before!);
  await expect(sel).toHaveValue(other!);
});

test('指令列打字: 空白、方向鍵照常輸入, 不翻卡、不甩卡', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機的指令列是選單');
  await page.goto(PAGE);
  await expect(page.locator('#fc-card .fc-front')).toBeVisible();
  await page.keyboard.press('/');
  const input = page.getByRole('combobox', { name: '指令列' });
  await expect(input).toBeFocused();
  await page.keyboard.type('a b');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(input).toHaveValue('a b');
  await expect(page.locator('#fc-card .fc-back')).toBeHidden();
  await expect(page.locator('#fc-stat')).toContainText('記得 0 /');
  await expect(page.locator('#fc-stat')).toContainText('剩 40 張');
});

for (const [name, raw] of [['null', 'null'], ['牌是物件', `{"${SONG}":{}}`], ['牌是字串', `{"${SONG}":"abc"}`], ['數字', '5'], ['壞掉的 JSON', '{'], ['舊的詞', `{"${SONG}":["x","y","z"]}`]] as const) {
  test(`進度壞掉 (${name}) 也能用, 數字對得上`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, ['nca-flashcards-v1', raw]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(PAGE);
    await expect(page.locator('#fc-stat')).toContainText('記得 0 / 40, 剩 40 張');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#fc-stat')).toContainText('記得 1 / 40, 剩 39 張');
    await page.reload();
    await expect(page.locator('#fc-stat')).toContainText('記得 1 / 40, 剩 39 張');
    expect(errors).toEqual([]);
  });
}

test('一副牌做完: 焦點落在「重來」, 重來後回到卡片', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(PAGE);
  await ready(page);
  await page.locator('#fc-card').focus();
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('#fc-done')).toBeVisible();
  await expect(page.locator('#fc-reset')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#fc-stat')).toContainText('記得 0 / 40');
  await expect(page.locator('#fc-card')).toBeFocused();
});

test('按 → 之後馬上按 ←: 一定分到某一邊, 不會停在中間', async ({ page }) => {
  await page.goto(PAGE);
  const front = page.locator('#fc-card .fc-front');
  await expect(front).toBeVisible();
  const first = (await front.textContent())!;
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(60);
  await page.keyboard.press('ArrowLeft');
  await expect(front).not.toHaveText(first, { timeout: 3000 });   // 換到下一張 = 有分類
  await expect.poll(() => page.locator('#fc-card').evaluate(el => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
});

test('翻面後按鈕的名字含這首歌的那一句', async ({ page }) => {
  await page.goto(PAGE);
  await ready(page);
  const card = page.locator('#fc-card');
  await card.click();
  const line = (await card.locator('.fc-line').textContent())!;
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  expect(await card.evaluate(el => (el as HTMLElement).innerText)).toContain(line);
  await expect(page.getByRole('button', { name: new RegExp(line.slice(0, 4).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toBeVisible();
});

test('做完一副: 再看 / 翻面 / 記得 關掉, 按「重來」又能用', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(PAGE);
  await expect(page.locator('#fc-stat')).toContainText('剩 40 張');
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('#fc-done')).toBeVisible();
  await expect(page.locator('#fc-card')).toBeHidden();
  for (const id of ['#fc-again', '#fc-flip', '#fc-know']) await expect(page.locator(id)).toBeDisabled();
  await page.locator('#fc-reset').click();
  await expect(page.locator('#fc-stat')).toContainText('記得 0 / 40');
  for (const id of ['#fc-again', '#fc-flip', '#fc-know']) await expect(page.locator(id)).toBeEnabled();
});

test('拖到一半被瀏覽器接手 (pointercancel) 之後, 鍵盤 Enter 第一次就翻面', async ({ page }) => {
  await page.goto(PAGE);
  const card = page.locator('#fc-card');
  await expect(card.locator('.fc-front')).toBeVisible();
  await card.evaluate(el => {
    const r = el.getBoundingClientRect(), y = r.top + r.height / 2, x0 = r.left + r.width / 2;
    const ev = (type: string, x: number) => new PointerEvent(type, { pointerId: 7, clientX: x, clientY: y, button: 0, bubbles: true, isPrimary: true });
    el.dispatchEvent(ev('pointerdown', x0));
    el.dispatchEvent(ev('pointermove', x0 + 30));
    el.dispatchEvent(ev('pointercancel', x0 + 30));
  });
  await expect.poll(() => card.evaluate(el => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(card.locator('.fc-back')).toBeVisible();
});

test('焦點在連結上按空白鍵: 不翻卡 (照瀏覽器原本的捲頁)', async ({ page }) => {
  await page.goto(PAGE);
  await expect(page.locator('#fc-card .fc-front')).toBeVisible();
  await page.locator('main a[href], footer a[href]').last().focus();
  await page.keyboard.press(' ');
  await expect(page.locator('#fc-card .fc-back')).toBeHidden();
});

test('手機一進頁面: 「← 再看」沒有被左下角的指令列小鈕蓋住', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有手機版有左下角小鈕');
  await page.goto(PAGE);
  const btn = page.locator('#fc-again');
  await expect(btn).toBeVisible();
  const b = (await btn.boundingBox())!;
  for (const fx of [0.1, 0.5, 0.9]) {
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button')?.id ?? null, [b.x + b.width * fx, b.y + b.height / 2]);
    expect(hit).toBe('fc-again');
  }
});

test('頁面只放歌單, 牌選到才抓: HTML 裡沒有牌, 只抓現在這一副', async ({ page }) => {
  const got: string[] = [];
  page.on('request', r => { const m = new URL(r.url()).pathname.match(DECK); if (m) got.push(m[1]); });
  const res = await page.goto(PAGE);
  await ready(page);
  const html = await res!.text();
  expect(html).not.toContain('fc-data');
  expect(html.length).toBeLessThan(60_000);                // 以前 42 副內嵌是 337 KB
  expect(got).toEqual([SONG]);
  // 歌單跟 build 出來的牌對得上: 每個選項都抓得到, 張數跟括號裡的一樣
  const opts = await page.locator('#fc-song option').evaluateAll(os => os.map(o => ({ id: (o as HTMLOptionElement).value, label: o.textContent ?? '' })));
  expect(opts.length).toBeGreaterThan(30);
  for (const o of opts) {
    const r = await page.request.get(`/extras/flashcards/decks/${o.id}.json`);
    expect(r.status(), o.id).toBe(200);
    const d = await r.json();
    expect(d.id).toBe(o.id);
    expect(o.label).toBe(`${d.title} (${d.cards.length})`);
  }
  // 換過去再換回來: 這次開頁抓過的不再抓
  const other = opts.find(o => o.id !== SONG)!.id;
  await page.locator('#fc-song').selectOption(other);
  await ready(page);
  await page.locator('#fc-song').selectOption(SONG);
  await ready(page);
  expect(got).toEqual([SONG, other]);
});

test('牌抓不到 (404 / 斷線): 有訊息跟「重試」, 不是空白; 重試抓到就能用', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  let mode: '404' | 'down' | 'ok' = '404';
  await page.route(DECK, route => mode === '404' ? route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' })
    : mode === 'down' ? route.abort('internetdisconnected') : route.continue());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(PAGE);
  const err = page.locator('#fc-err'), retry = page.locator('#fc-retry'), card = page.locator('#fc-card');
  await expect(err).toBeVisible();
  await expect(err).toContainText('這副牌載入失敗 (404)');
  await expect(card).toBeHidden();
  await expect(page.locator('#fc-done')).toBeHidden();
  await expect(page.locator('#fc-song')).toHaveValue(SONG);
  const box = (await retry.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
  // 沒牌的時候: 三顆按鈕關掉, 按鍵不出事
  const btns = page.locator('.fc-btns button');
  await expect(btns).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(btns.nth(i)).toBeDisabled();
  await expect(page.locator('#fc-table')).not.toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press(' ');

  mode = 'down';
  await retry.click();
  await expect(err).toContainText('這副牌載入失敗 (網路問題)');
  await expect(card).toBeHidden();

  mode = 'ok';
  await retry.focus();
  await page.keyboard.press('Enter');
  await ready(page);
  await expect(err).toBeHidden();
  await expect(card.locator('.fc-front')).toBeVisible();
  await expect(card).toBeFocused();                        // 「重試」不見了, 焦點交給卡片
  for (let i = 0; i < 3; i++) await expect(btns.nth(i)).toBeEnabled();
  await expect(page.locator('#fc-stat')).toContainText('記得 0 / 40, 剩 40 張');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#fc-stat')).toContainText('記得 1 / 40, 剩 39 張');
  // 沒抓到的那幾次不寫進度; 抓到之後才記「上次看的」
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nca-flashcards-v1')!).last)).toBe(SONG);
  expect(errors).toEqual([]);
});

test('快速連續換歌: 慢回來的舊牌不會蓋掉最後選的那副', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(PAGE);
  await ready(page);
  const sel = page.locator('#fc-song');
  const ids = await sel.locator('option').evaluateAll((os, cur) => os.map(o => (o as HTMLOptionElement).value).filter(v => v !== cur), SONG);
  const [slow, mid, last] = ids;
  // 先選的最慢回來: slow 900ms、mid 400ms、last 馬上
  const delay: Record<string, number> = { [slow]: 900, [mid]: 400 };
  let started = 0, finished = 0;
  await page.route(DECK, async route => {
    started++;
    const id = new URL(route.request().url()).pathname.match(DECK)![1];
    const body = await (await page.request.get(route.request().url())).body();
    await new Promise(r => setTimeout(r, delay[id] ?? 0));
    await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body }).catch(() => {});   // 被下一次換歌取消的請求
    finished++;
  });
  // 前一副的請求發出去了 (還沒回來) 就換下一副
  for (const id of [slow, mid]) await Promise.all([page.waitForRequest(r => r.url().endsWith(`/decks/${id}.json`)), sel.selectOption(id)]);
  await sel.selectOption(last);
  const want = await (await page.request.get(`/extras/flashcards/decks/${last}.json`)).json();
  await ready(page);
  await expect(page.locator('#fc-stat')).toContainText(`${want.title}: 記得 0 / ${want.cards.length}`);
  await expect(page.locator('#fc-card .fc-front')).toHaveText(want.cards[0].h);
  // 等慢的那兩副都回來之後, 畫面、下拉選單、進度還是最後選的那副
  await expect.poll(() => started).toBe(3);
  await expect.poll(() => finished).toBe(3);
  await page.waitForTimeout(200);
  await expect(sel).toHaveValue(last);
  await expect(page.locator('#fc-stat')).toContainText(`${want.title}: 記得 0 / ${want.cards.length}`);
  await expect(page.locator('#fc-card .fc-front')).toHaveText(want.cards[0].h);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nca-flashcards-v1')!).last)).toBe(last);
  expect(errors).toEqual([]);
});

test('慢的那副還在抓就切回已經載好的: 被取消的請求不會把桌面變成「沒載到」', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(PAGE);
  await ready(page);
  const sel = page.locator('#fc-song'), table = page.locator('#fc-table');
  const first = (await page.locator('#fc-card .fc-front').textContent())!;
  const stat = (await statText(page))!;
  const slow = await sel.locator('option').evaluateAll((os, cur) => os.map(o => (o as HTMLOptionElement).value).find(v => v !== cur)!, SONG);
  let finished = 0;
  await page.route(DECK, async route => {
    await new Promise(r => setTimeout(r, 700));
    await route.continue().catch(() => {});                // 這時候請求已經被頁面取消了
    finished++;
  });
  await Promise.all([page.waitForRequest(r => r.url().endsWith(`/decks/${slow}.json`)), sel.selectOption(slow)]);
  // 載入中: 桌面標 aria-busy, 三顆按鈕關掉
  await expect(table).toHaveAttribute('data-state', 'loading');
  await expect(table).toHaveAttribute('aria-busy', 'true');
  for (const id of ['fc-again', 'fc-flip', 'fc-know']) await expect(page.locator('#' + id)).toBeDisabled();
  await sel.selectOption(SONG);
  await ready(page);
  await expect.poll(() => finished).toBe(1);
  await page.waitForTimeout(200);
  await ready(page);
  await expect(table).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('#fc-err')).toBeHidden();
  await expect(sel).toHaveValue(SONG);
  await expect(page.locator('#fc-stat')).toHaveText(stat);
  await expect(page.locator('#fc-card .fc-front')).toHaveText(first);
  for (const id of ['fc-again', 'fc-flip', 'fc-know']) await expect(page.locator('#' + id)).toBeEnabled();
  expect(errors).toEqual([]);
});

test('沒載到之後網路回來 (online 事件): 不用按「重試」自己再抓一次', async ({ page }) => {
  let fail = true, hits = 0;
  await page.route(DECK, route => { hits++; return fail ? route.abort('internetdisconnected') : route.continue(); });
  await page.goto(PAGE);
  await expect(page.locator('#fc-err')).toBeVisible();
  expect(hits).toBe(1);
  fail = false;
  await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
  await ready(page);
  await expect(page.locator('#fc-err')).toBeHidden();
  await expect(page.locator('#fc-stat')).toContainText('記得 0 / 40, 剩 40 張');
  expect(hits).toBe(2);
  // 已經有牌的時候再來一次 online 不重抓
  await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
  await page.waitForTimeout(200);
  expect(hits).toBe(2);
});

for (const [name, mutate] of [
  ['有一張是 null', (d: any) => { d.cards[3] = null; }],
  ['有一張沒有正面的字', (d: any) => { delete d.cards[0].h; }],
  ['原形不是字串', (d: any) => { d.cards[1].k = 7; }],
  ['出現幾句不是數字', (d: any) => { d.cards[0].n = '<img src=x onerror=alert(1)>'; }],
  ['cards 是空的', (d: any) => { d.cards = []; }],
] as const) {
  test(`牌的檔案壞掉 (${name}): 當成沒載到, 不卡在載入中`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    let bad = true;
    await page.route(DECK, async route => {
      const d = await (await page.request.get(route.request().url())).json();
      if (bad) mutate(d);
      await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(d) });
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(PAGE);
    await expect(page.locator('#fc-table')).toHaveAttribute('data-state', 'error');
    await expect(page.locator('#fc-err')).toContainText('這副牌載入失敗 (網路問題)');
    await expect(page.locator('#fc-card')).toBeHidden();
    bad = false;
    await page.locator('#fc-retry').click();
    await ready(page);
    await expect(page.locator('#fc-stat')).toContainText('記得 0 / 40, 剩 40 張');
    expect(errors).toEqual([]);
  });
}

test('檔案裡的 id 跟要的不一樣: 進度、「上次看的」還是記在選的那首底下', async ({ page }) => {
  await page.route(DECK, async route => {
    const d = await (await page.request.get(route.request().url())).json();
    d.id = 'someone-else';
    await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(d) });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(PAGE);
  await ready(page);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#fc-stat')).toContainText('記得 1 / 40, 剩 39 張');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('nca-flashcards-v1')!));
  expect(saved.last).toBe(SONG);
  expect(saved[SONG]).toHaveLength(1);
  expect(saved['someone-else']).toBeUndefined();
  await expect(page.locator('#fc-song')).toHaveValue(SONG);
  await page.reload();
  await expect(page.locator('#fc-stat')).toContainText('記得 1 / 40, 剩 39 張');
});

test('牌的請求一直不回 (網路卡住): 20 秒後放棄, 出「重試」, 不會永遠停在載入中', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.install();
  let stall = true;
  await page.route(DECK, route => stall ? undefined : route.continue());   // 卡住: 不回也不失敗
  await page.goto(PAGE);
  const table = page.locator('#fc-table');
  await expect(table).toHaveAttribute('data-state', 'loading');
  await page.clock.runFor(10_000);
  await expect(table).toHaveAttribute('data-state', 'loading');            // 慢網路還在等
  await page.clock.runFor(11_000);
  await expect(table).toHaveAttribute('data-state', 'error');
  await expect(page.locator('#fc-err')).toContainText('這副牌載入失敗 (等太久沒有回應)');
  await expect(page.locator('#fc-retry')).toBeVisible();
  stall = false;
  await page.locator('#fc-retry').click();
  await ready(page);
  await expect(page.locator('#fc-stat')).toContainText('記得 0 / 40, 剩 40 張');
  expect(errors).toEqual([]);
});
