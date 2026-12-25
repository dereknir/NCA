import { test, expect, type Page } from '@playwright/test';

// N247i 的資料抓不到 (斷線 / 500 / 卡住不回) 的時候, 手機不能沒反應、不能永遠「読込中…」, 也不能丟沒接住的 JS 錯誤:
//   着うた歌單 /n247i/uta.json、一首歌 /n247i/uta/<id>.json → 一行「読込に失敗しました」/「応答がありません」+「再試行」, 左鍵「戻る」退回上一層
//   左下 N247i 鈕的程式 / 樣式載不到 → 退回指令列 (卡住的最多等 8 秒)
//   首頁拿起手機, 程式載不到 → 手機旁邊有提示, 再點一次會重抓
//   404 頁的候選清單抓不到 → 底下不是空的
// 卡住的用假時鐘 (page.clock) 跳過那 8 秒, 不真的等。
const UTA = '**/n247i/uta.json';
const SONG = '**/n247i/uta/nishina-1999.json';
const HANG = 8_500;

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
// 失敗的三種樣子: 斷線、伺服器 500、卡住不回 (攔住不放)。放行 (release) 之後再抓就會成功
type Mode = 'abort' | '500' | 'hang' | 'notcss' | 'notjs';
function breakRoute(page: Page, url: string | RegExp, mode: Mode) {
  const st = { asked: 0, broken: true, urls: [] as string[] };
  page.route(url, (route) => {
    st.asked++;
    st.urls.push(route.request().url());
    if (!st.broken) return route.continue();
    if (mode === 'abort') return route.abort('failed');
    if (mode === '500') return route.fulfill({ status: 500, contentType: 'text/html', body: 'Internal Server Error' });
    // 回 200 但內容不是樣式 (wifi 登入頁、代理塞的 HTML): 瀏覽器會發 load, 樣式表卻是空的
    if (mode === 'notcss') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>login</title>' });
    // 程式回 200 但是空的 (代理 / 快取壞掉): <script> 照樣發 load, window.N247i 卻沒有
    if (mode === 'notjs') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    // hang: 不回
  });
  return st;
}
const MSG = { abort: '読込に失敗しました', '500': '読込に失敗しました', hang: '応答がありません', notcss: '読込に失敗しました', notjs: '読込に失敗しました' } as const;

// 左下的 N247i 鈕停在頁首會蓋到內文的時候先收著: 往下捲一段再往上捲, 它就出現
async function phonePill(page: Page) {
  const pill = page.locator('.sh-cli-pill');
  await expect(pill).toBeAttached();
  for (const top of [120, 240, 180]) { await page.evaluate((t) => scrollTo({ top: t, behavior: 'instant' }), top); await page.waitForTimeout(60); }
  await expect(page.locator('.sh-cli:not([data-away])')).toHaveCount(1);
  return pill;
}
const phone = (page: Page) => page.locator('.rm-pick .n2');
const onView = (page: Page) => page.locator('.rm-pick .n2-view.on');
const softL = (page: Page) => page.locator('.rm-pick [data-k="L"]');
const softLabel = (page: Page) => page.locator('.rm-pick .n2-soft span').first();   // 左鍵上面螢幕寫的字
// 卡住等太久之後再抓會換個網址 (?r=1), 所以用 regex 連帶 query 一起攔
const PHONE_JS = /\/js\/n247i\.js(\?|$)/, PHONE_CSS = /\/css\/n247i\.css(\?|$)/;

for (const mode of ['abort', '500', 'hang'] as Mode[]) {
  test(`着うた歌單 ${mode}: 一行訊息 + 再試行, 戻る 回 MENU, 再試行抓到就列出專輯; 沒有 JS 錯誤`, async ({ page }) => {
    const errors = watchErrors(page);
    if (mode === 'hang') await page.clock.install();
    const st = breakRoute(page, UTA, mode);
    await page.goto('/?n2=uta');
    await expect(phone(page)).toHaveClass(/is-open/);
    if (mode === 'hang') {
      await expect(onView(page)).toHaveAttribute('data-v', 'list');
      await expect(onView(page)).toContainText('読込中…');   // 卡住的時候至少看得到在等
      await expect.poll(() => st.asked).toBe(1);
      // 還在等的時候按決定 / 方向鍵 / 數字: 清單是空的, 不能丟 JS 錯
      await page.locator('.rm-pick [data-k="C"]').click();
      await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.keyboard.press('1');
      await expect(onView(page)).toContainText('読込中…');
      expect(errors).toEqual([]);
      await page.clock.runFor(HANG);
    }
    await expect(onView(page)).toHaveAttribute('data-v', 'list');
    await expect(onView(page)).toContainText(MSG[mode]);
    const retry = page.locator('.rm-pick .n2-list .it', { hasText: '再試行' });
    await expect(retry).toHaveCount(1);
    // 一列 24px 以上 (手指點得到)。量 CSS 的高: 畫面放不下整支手機時整支會用 zoom 縮小, 那是連按鍵一起縮的, 不在這裡管
    expect(await retry.evaluate((el) => (el as HTMLElement).offsetHeight)).toBeGreaterThanOrEqual(24);
    // 左鍵「戻る」回 MENU
    await expect(softLabel(page)).toHaveText('戻る');
    await softL(page).click();
    await expect(onView(page)).toHaveAttribute('data-v', 'menu');
    // 再從 MENU 進着うた: 還是失敗 (這次放行之前), 按「再試行」才真的抓到
    await page.locator('.rm-pick .n2-keys button').first().click();   // 1 = 着うた (選到)
    await page.locator('.rm-pick [data-k="C"]').click();              // 決定
    if (mode === 'hang') await page.clock.runFor(HANG);
    await expect(onView(page)).toContainText(MSG[mode]);
    st.broken = false;
    await retry.click();
    await expect(page.locator('.rm-pick .n2-list .hd')).toHaveText('♪ 着うた');
    await expect(page.locator('.rm-pick .n2-list .it').first()).toContainText('曲');
    expect(st.asked).toBeGreaterThanOrEqual(2);
    expect(errors).toEqual([]);
  });

  test(`着うた一首歌 ${mode}: 不會永遠「読込中…」, 戻る 回專輯清單, 再試行抓到就出歌詞; 沒有 JS 錯誤`, async ({ page }) => {
    const errors = watchErrors(page);
    if (mode === 'hang') await page.clock.install();
    const st = breakRoute(page, SONG, mode);
    await page.goto('/?n2=uta/nishina-1999');
    await expect(phone(page)).toHaveClass(/is-open/);
    if (mode === 'hang') {
      await expect(onView(page)).toContainText('読込中…');
      await expect.poll(() => st.asked).toBe(1);
      // 還在等的時候按中鍵 (解説) / 右鍵 (PC): 歌還沒到, 不能丟 JS 錯、不能跳走
      await page.locator('.rm-pick [data-k="C"]').click();
      await page.locator('.rm-pick [data-k="R"]').click();
      await page.keyboard.press('Enter');
      await expect(onView(page)).toHaveAttribute('data-v', 'song');
      await expect(onView(page)).toContainText('読込中…');
      expect(errors).toEqual([]);
      await page.clock.runFor(HANG);
    }
    await expect(onView(page)).not.toContainText('読込中…');
    await expect(onView(page)).toContainText(MSG[mode]);
    const retry = page.locator('.rm-pick .n2-list .it', { hasText: '再試行' });
    await expect(retry).toHaveCount(1);
    st.broken = false;
    await retry.click();
    await expect(onView(page)).toHaveAttribute('data-v', 'song');
    await expect(page.locator('.rm-pick .n2-song .hd')).toContainText('♪ 1999');
    await expect(page.locator('.rm-pick .n2-song .ln').first()).toBeVisible();
    expect(st.asked).toBe(2);
    // 網址跟著歌走
    expect(new URL(page.url()).searchParams.get('n2')).toBe('uta/nishina-1999');
    expect(errors).toEqual([]);
  });
}

test('一首歌失敗後按「戻る」: 回着うた專輯清單 (不是卡在失敗畫面)', async ({ page }) => {
  const errors = watchErrors(page);
  breakRoute(page, SONG, 'abort');
  await page.goto('/?n2=uta/nishina-1999');
  await expect(onView(page)).toContainText(MSG.abort);
  await softL(page).click();
  await expect(page.locator('.rm-pick .n2-list .hd')).toHaveText('♪ 着うた');
  await expect(page.locator('.rm-pick .n2-list .it').first()).toContainText('曲');
  expect(errors).toEqual([]);
});

test('一首歌還在読込中就按「戻る」: 晚到的資料不會把畫面搶回去', async ({ page }) => {
  const errors = watchErrors(page);
  let release = () => {};
  await page.route(SONG, (route) => { release = () => route.continue(); });
  await page.goto('/?n2=uta/nishina-1999');
  await expect(onView(page)).toContainText('読込中…');
  await softL(page).click();
  await expect(page.locator('.rm-pick .n2-list .hd')).toHaveText('♪ 着うた');
  release();
  await page.waitForTimeout(400);
  await expect(onView(page)).toHaveAttribute('data-v', 'list');
  await expect(page.locator('.rm-pick .n2-list .hd')).toHaveText('♪ 着うた');
  expect(errors).toEqual([]);
});

test('歌單還在読込中就按「戻る」: 晚到的資料不會把 MENU 搶回去', async ({ page }) => {
  const errors = watchErrors(page);
  let release = () => {};
  await page.route(UTA, (route) => { release = () => route.continue(); });
  await page.goto('/?n2=uta');
  await expect(onView(page)).toContainText('読込中…');
  await softL(page).click();
  await expect(onView(page)).toHaveAttribute('data-v', 'menu');
  release();
  await page.waitForTimeout(400);
  await expect(onView(page)).toHaveAttribute('data-v', 'menu');
  // 之後再進去: 剛才那份已經到了, 直接列出專輯
  await page.locator('.rm-pick [data-k="C"]').click();
  await expect(page.locator('.rm-pick .n2-list .it').first()).toContainText('曲');
  expect(errors).toEqual([]);
});

test('手機: 左下 N247i 鈕 → MENU → 着うた, 歌單抓不到時一樣有訊息跟再試行', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機左下是指令列');
  const errors = watchErrors(page);
  const st = breakRoute(page, UTA, 'abort');
  await page.goto('/translations/');
  await (await phonePill(page)).click();
  const ov = page.locator('.n2-overlay');
  await expect(ov.locator('.n2-view.on')).toHaveAttribute('data-v', 'menu');
  await ov.locator('.n2-menu a').first().click();   // 第 1 格 (着うた) 一開始就是選著的, 點一下就打開
  await expect(ov.locator('.n2-view.on')).toContainText(MSG.abort);
  st.broken = false;
  await ov.locator('.n2-list .it', { hasText: '再試行' }).click();
  await expect(ov.locator('.n2-list .hd')).toHaveText('♪ 着うた');
  await expect(ov.locator('.n2-list .it').first()).toContainText('曲');
  expect(errors).toEqual([]);
});

/* ---------- 小毛病 ---------- */

test('手機: N247i 的程式卡住 → 8 秒後退回指令列; 之後再按會重抓, 抓到就開手機', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機左下是指令列');
  const errors = watchErrors(page);
  await page.clock.install();
  const st = breakRoute(page, PHONE_JS, 'hang');
  await page.goto('/translations/');
  const pill = await phonePill(page);
  await pill.click();
  await expect.poll(() => st.asked).toBe(1);
  await page.clock.runFor(HANG);
  await expect(page.locator('.sh-cli')).toHaveClass(/open/);
  await expect(page.locator('.n2-overlay')).toHaveCount(0);
  await page.locator('.sh-cli .esc').click();
  st.broken = false;
  await pill.click();
  await expect(page.locator('.n2-overlay .n2-view.on')).toHaveAttribute('data-v', 'menu');
  expect(st.asked).toBe(2);
  expect(errors).toEqual([]);
});

test('手機: N247i 還在載的時候連按兩下左下鈕 → 載好只開一支 (不會兩支疊在一起)', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機左下是指令列');
  const errors = watchErrors(page);
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  let asked = 0;
  await page.route(PHONE_JS, async (route) => { asked++; await held; await route.continue(); });
  await page.goto('/translations/');
  const pill = await phonePill(page);
  await pill.click();
  await expect.poll(() => asked).toBe(1);
  await pill.click();
  release();
  await expect(page.locator('.n2-overlay .n2-view.on').first()).toHaveAttribute('data-v', 'menu');
  await page.waitForTimeout(300);
  await expect(page.locator('.n2-overlay')).toHaveCount(1);
  expect(asked).toBe(1);
  expect(errors).toEqual([]);
});

for (const mode of ['abort', '500', 'hang'] as Mode[]) {
  test(`手機: N247i 的樣式 ${mode} → 不開沒排版的手機, 退回指令列; 再按一次會重抓樣式 (不是拿空的那張充數)`, async ({ page, isMobile }) => {
    test.skip(!isMobile, '桌機左下是指令列');
    const errors = watchErrors(page);
    if (mode === 'hang') await page.clock.install();
    const st = breakRoute(page, PHONE_CSS, mode);
    await page.goto('/translations/');
    const pill = await phonePill(page);
    await pill.click();
    await expect.poll(() => st.asked).toBe(1);
    if (mode === 'hang') await page.clock.runFor(HANG);
    await expect(page.locator('.sh-cli')).toHaveClass(/open/);
    await expect(page.locator('.n2-overlay')).toHaveCount(0);
    // 伺服器回 404 / 500 的時候瀏覽器會掛一張空的樣式表進 document.styleSheets, 不能被它騙過: 再按一次要真的再抓, 不能開出沒排版的手機
    await page.locator('.sh-cli .esc').click();
    await pill.click();
    await expect.poll(() => st.asked).toBe(2);
    if (mode === 'hang') await page.clock.runFor(HANG);
    await expect(page.locator('.sh-cli')).toHaveClass(/open/);
    await expect(page.locator('.n2-overlay')).toHaveCount(0);
    // 放行之後抓到就開 (有排版: 選單是格子, 不是一長串字)
    await page.locator('.sh-cli .esc').click();
    st.broken = false;
    await pill.click();
    await expect(page.locator('.n2-overlay .n2-view.on')).toHaveAttribute('data-v', 'menu');
    expect(await page.locator('.n2-overlay .n2-menu').evaluate((el) => getComputedStyle(el).display)).toBe('grid');
    expect(errors).toEqual([]);
  });
}

for (const mode of ['abort', 'hang', 'notjs'] as Mode[]) {
  test(`首頁拿起手機, 程式 ${mode} → 手機旁有提示; 再點一次會重抓, 抓到就拿得起來`, async ({ page }) => {
    const errors = watchErrors(page);
    if (mode === 'hang') await page.clock.install();
    const st = breakRoute(page, PHONE_JS, mode);
    await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });   // 直接站在房間裡 (不從窗外進去)
    await page.goto('/');
    const spot = page.locator('.rm-hs[data-k="phone"]');
    await spot.dispatchEvent('click');   // 熱點是透明的, 直接送 click (跟真的點一樣走 ACTS.phone)
    await expect.poll(() => st.asked).toBe(1);
    if (mode === 'hang') await page.clock.runFor(HANG);
    const tip = page.locator('.rm-tip');
    await expect(tip).toHaveClass(/show/);
    await expect(tip).toContainText('載入失敗');
    await expect(page.locator('.rm-pick')).toHaveCount(0);
    st.broken = false;
    await spot.dispatchEvent('click');
    await expect(page.locator('.rm-pick .n2')).toHaveClass(/is-open/);
    expect(st.asked).toBe(2);
    expect(errors).toEqual([]);
  });
}

// 首頁拿起手機, 樣式那一半壞掉: 不能拿起沒排版的手機; 卡住的那次瀏覽器不會放掉, 再點要換網址 (?r=1) 真的重抓
for (const mode of ['abort', '500', 'hang', 'notcss'] as Mode[]) {
  test(`首頁拿起手機, 樣式 ${mode} → 手機旁有提示、不拿起沒排版的手機; 再點一次會重抓樣式, 抓到就拿得起來`, async ({ page }) => {
    const errors = watchErrors(page);
    if (mode === 'hang') await page.clock.install();
    const st = breakRoute(page, PHONE_CSS, mode);
    await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
    await page.goto('/');
    const spot = page.locator('.rm-hs[data-k="phone"]');
    await spot.dispatchEvent('click');
    await expect.poll(() => st.asked).toBe(1);
    if (mode === 'hang') await page.clock.runFor(HANG);
    const tip = page.locator('.rm-tip');
    await expect(tip).toContainText('載入失敗');
    await expect(page.locator('.rm-pick')).toHaveCount(0);
    // 404 / 500 的空樣式表、卡住那支 <link> 都要拿掉, 頁面上不能留著一張假的
    await expect(page.locator('link[href^="/css/n247i.css"]')).toHaveCount(0);
    st.broken = false;
    await spot.dispatchEvent('click');
    await expect(page.locator('.rm-pick .n2')).toHaveClass(/is-open/);
    expect(st.asked).toBe(2);
    // 卡住過才換網址; 斷線 / 500 那次請求已經結束, 同一個網址再抓就好
    if (mode === 'hang') expect(new URL(st.urls[1]).search).toBe('?r=1');
    expect(await page.locator('.rm-pick .n2-menu').evaluate((el) => getComputedStyle(el).display)).toBe('grid');
    expect(errors).toEqual([]);
  });
}

// 左下 N247i 鈕: 程式回 200 卻是空的 → 退回指令列; 放行後再按會重抓, 不會卡在「已經載好」
test('手機: N247i 的程式回 200 但是空的 → 退回指令列; 放行後再按會重抓', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機左下是指令列');
  const errors = watchErrors(page);
  const st = breakRoute(page, PHONE_JS, 'notjs');
  await page.goto('/translations/');
  const pill = await phonePill(page);
  await pill.click();
  await expect.poll(() => st.asked).toBe(1);
  await expect(page.locator('.sh-cli')).toHaveClass(/open/);
  await expect(page.locator('.n2-overlay')).toHaveCount(0);
  await page.locator('.sh-cli .esc').click();
  st.broken = false;
  await pill.click();
  await expect(page.locator('.n2-overlay .n2-view.on')).toHaveAttribute('data-v', 'menu');
  expect(st.asked).toBe(2);
  expect(errors).toEqual([]);
});

// 左下 N247i 鈕: 樣式回 200 卻不是樣式 (wifi 登入頁之類) → 不開沒排版的手機, 退回指令列; 放行後再按就開
test('手機: N247i 的樣式回 200 但不是樣式 → 不開沒排版的手機, 退回指令列; 放行後再按會重抓', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機左下是指令列');
  const errors = watchErrors(page);
  const st = breakRoute(page, PHONE_CSS, 'notcss');
  await page.goto('/translations/');
  const pill = await phonePill(page);
  await pill.click();
  await expect.poll(() => st.asked).toBe(1);
  await expect(page.locator('.sh-cli')).toHaveClass(/open/);
  await expect(page.locator('.n2-overlay')).toHaveCount(0);
  await expect(page.locator('link[href^="/css/n247i.css"]')).toHaveCount(0);
  await page.locator('.sh-cli .esc').click();
  st.broken = false;
  await pill.click();
  await expect(page.locator('.n2-overlay .n2-view.on')).toHaveAttribute('data-v', 'menu');
  expect(st.asked).toBe(2);
  expect(await page.locator('.n2-overlay .n2-menu').evaluate((el) => getComputedStyle(el).display)).toBe('grid');
  expect(errors).toEqual([]);
});

for (const mode of ['abort', '500', 'hang'] as Mode[]) {
  test(`404 頁的候選清單 ${mode} → 「你要找的可能是」底下不是空的`, async ({ page }) => {
    const errors = watchErrors(page);
    if (mode === 'hang') await page.clock.install();
    const st = breakRoute(page, '**/site-index.json', mode);
    await page.goto('/translations/nishina-1998/');
    await expect(page.locator('#nfPath')).toHaveText('/translations/nishina-1998/');
    await expect.poll(() => st.asked).toBeGreaterThan(0);
    if (mode === 'hang') await page.clock.runFor(HANG);
    await expect(page.locator('#nfList')).toContainText('抓不到');
    await expect(page.locator('#nfList a[href="/"]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

// 等太久放棄之後, 上一次那支卡住的請求才回失敗: 晚到的 error 不能把這一次正在抓的那份清掉 (清掉的話再點會多掛一支 <script>, 跟這次的搶)
test('首頁拿起手機, 程式卡住放棄後舊請求才失敗 → 不會清掉重抓中的那次, 再點不會多掛一支', async ({ page }) => {
  const errors = watchErrors(page);
  await page.clock.install();
  const held: import('@playwright/test').Route[] = [];
  let asked = 0;
  await page.route(PHONE_JS, (route) => { asked++; held.push(route); });
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
  await page.goto('/');
  const spot = page.locator('.rm-hs[data-k="phone"]');
  await spot.dispatchEvent('click');
  await expect.poll(() => asked).toBe(1);
  await page.clock.runFor(HANG);
  await expect(page.locator('.rm-tip')).toContainText('載入失敗');
  await spot.dispatchEvent('click');            // 第二次: 換網址 ?r=1 重抓, 也先攔著
  await expect.poll(() => asked).toBe(2);
  await held[0].abort('failed');                // 第一次那支這時才回失敗
  await page.waitForTimeout(300);
  await spot.dispatchEvent('click');            // 第二次還在抓: 再點不該又掛一支
  await page.waitForTimeout(300);
  expect(asked).toBe(2);
  // 同一個網址瀏覽器會黏在還在抓的那次後面, 光數請求看不出來; 頁面上只能有一支 n247i.js 在等
  expect(await page.locator('script[src*="/js/n247i.js"]').count()).toBe(1);
  await held[1].continue();
  await expect(page.locator('.rm-pick .n2')).toHaveClass(/is-open/);
  expect(errors).toEqual([]);
});
