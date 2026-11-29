import { test, expect, type Page } from '@playwright/test';

// 單字卡 (/extras/flashcards/): 歌詞頁入口、翻面、分類、進度存在這台裝置、拖曳甩出去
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
