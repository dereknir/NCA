import { test, expect, type Locator, type Page } from '@playwright/test';

// 全站找 bug 清單的 #6 ~ #11, 一個 bug 一個測試守著
// 外部請求一律擋掉 (跟 smoke 一樣), 測試不吃網路
const SONG = '/translations/nishina-wawon/';

async function stubExternal(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    const type = route.request().resourceType();
    if (type === 'image' || type === 'font') return route.fulfill({ status: 404, body: '' });
    if (type === 'stylesheet') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (type === 'script') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    if (type === 'document') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
}

test.beforeEach(async ({ page }) => { await stubExternal(page); });

// 歌頁中間的一句: 有可以點的日文詞, 也有「這句的現場」
const lineOf = (page: Page) => page.locator('[data-song-content] .lyrics-line').filter({ has: page.locator('.ja .w') }).filter({ has: page.locator('.ll-mark') }).nth(8);
// 左下角的 N247i 鈕停在頁首會蓋到內文, 先退到畫面外; 往下捲也退開, 往上捲才滑回來 (0.18 秒)。
// 把那一句捲到畫面中間, 再往上捲一點, 等鈕滑完、停在那裡
async function pillBack(page: Page, line: Locator) {
  await expect(line).toBeAttached();
  await expect(page.locator('.sh-cli-pill')).toBeAttached();
  // 內容淡入的時候會往上移, 等它停下來: 還在動的字, click() 會先把頁面捲來捲去再點, 鈕又退開了
  await expect.poll(() => line.evaluate((el) => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.contains(el)).length)).toBe(0);
  // 等頁面收到這一次捲動再捲下一次: 兩次擠在同一格的話, 它只看得到最後停在哪, 不知道有往上捲
  const scroll = (up: number) => line.evaluate((el, up) => new Promise<void>((done) => {
    addEventListener('scroll', () => done(), { once: true });
    if (up) scrollBy({ top: -up, behavior: 'instant' }); else el.scrollIntoView({ block: 'center', behavior: 'instant' });
  }), up);
  await scroll(0); await scroll(60);
  await expect.poll(() => missed(page, '.sh-cli-pill'), 'N247i 鈕停在那裡, 點得到').toEqual([]);
}
// N247i 鈕佔的那一塊 (四角、邊、中間) 有哪幾點點下去不是 sel; 鈕自己退開了、還在滑也算
const missed = (page: Page, sel: string) => page.evaluate((sel) => {
  const pill = document.querySelector('.sh-cli-pill')!, r = pill.getBoundingClientRect(), out: string[] = [];
  if (pill.getAnimations().length || getComputedStyle(pill).opacity !== '1' || r.bottom > innerHeight) out.push('鈕沒有停在畫面上');
  for (const fx of [0, .25, .5, .75, 1]) for (const fy of [0, .5, 1]) {
    const x = r.left + 1 + (r.width - 2) * fx, y = r.top + 1 + (r.height - 2) * fy, el = document.elementFromPoint(x, y);
    if (!el?.closest(sel)) out.push(`(${Math.round(x)}, ${Math.round(y)}) 點到 ${el?.className || el?.tagName}`);
  }
  return out;
}, sel);

test('#6 手機: 日文詞小卡、這句的現場小卡蓋在左下角 N247i 按鈕上面', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手機才是底部抽屜');
  await page.goto(SONG);
  const line = lineOf(page);
  await pillBack(page, line);

  await line.locator('.ja .w').first().click();
  await expect(page.locator('.wcard')).toBeVisible();
  expect(await missed(page, '.wcard')).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.wcard')).toBeHidden();

  await line.locator('.ll-mark').click();
  await expect(page.locator('[data-ll-pop]')).toBeVisible();
  expect(await missed(page, '[data-ll-pop]')).toEqual([]);
});

test('#6 手機: 從列表站內換頁進歌頁, 小卡一樣蓋在 N247i 按鈕上面', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手機才是底部抽屜');
  await page.goto('/translations/');
  await page.locator('a[href="/translations/nishina-wawon"]:visible').first().click();
  await expect(page).toHaveURL(/nishina-wawon/);
  const line = lineOf(page);
  await pillBack(page, line);
  await line.locator('.ll-mark').click();
  await expect(page.locator('[data-ll-pop]')).toBeVisible();
  expect(await missed(page, '[data-ll-pop]')).toEqual([]);
});

test('#7 /gacha 沒有斜線也能載入: 腳本、資料、圖都用絕對路徑', async ({ page }) => {
  const bad: string[] = [];
  page.on('response', (r) => { if (r.url().startsWith('http://127.0.0.1') && r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', (e) => bad.push(`pageerror: ${e.message}`));
  const data = page.waitForResponse((r) => r.url().endsWith('/gacha/objects.json'));
  await page.goto('/gacha');
  expect((await data).ok()).toBe(true);
  await expect(page.locator('#gauge .cells i')).toHaveCount(9);   // 資料載完, 次數的量表才畫出來
  await page.waitForTimeout(500);
  expect(bad).toEqual([]);
});

test('舊的歌詞卡扭蛋拿掉了: 卡池、引擎、demo 頁的網址都打不開', async ({ request }) => {
  for (const u of ['/gacha/backpack-test.html', '/gacha/pool.json', '/gacha/live_pool.json', '/gacha/engine.js', '/gacha/backpack.js'])
    expect((await request.get(u)).status(), u).toBe(404);
});

test('#8 歌詞列表: 選了專輯點進一首歌, 按上一頁回來篩選還在', async ({ page }) => {
  await page.goto('/translations/');
  const tab = page.locator('[data-song-tabs] button[data-tab]:not([data-tab=""])').nth(1);
  const name = (await tab.getAttribute('data-tab'))!;
  await tab.click();
  await expect(tab).toHaveAttribute('aria-pressed', 'true');
  const row = page.locator(`[data-song-rows] a[data-tab="${name}"]`).first();
  const href = (await row.getAttribute('href'))!;
  await row.click();
  await expect(page).toHaveURL(new RegExp(href + '/?$'));
  await page.goBack();
  await expect(page.locator('[data-song-tabs]')).toBeVisible();
  await expect(page.locator(`[data-song-tabs] button[data-tab="${name}"]`)).toHaveAttribute('aria-pressed', 'true');
  // 別張專輯的歌是藏起來的
  const shown = await page.$$eval('[data-song-rows] a', (as) => [...new Set(as.filter((a) => !(a as HTMLElement).hidden).map((a) => (a as HTMLElement).dataset.tab))]);
  expect(shown).toEqual([name]);
  // 重新整理也還在 (網址帶著)
  await page.reload();
  await expect(page.locator(`[data-song-tabs] button[data-tab="${name}"]`)).toHaveAttribute('aria-pressed', 'true');
});

test('#9 指令列: 打 / 指令不重複, /live/full 打得開, 選單上沒有另外列的留席也找得到', async ({ page }) => {
  await page.goto('/about/');
  await page.waitForFunction(() => !!(window as any).__shellCli);
  await page.keyboard.press('/');
  const input = page.locator('.sh-cli input');
  await expect(input).toBeFocused();
  await input.fill('/');
  const keys = await page.$$eval('#sh-cli-out a > span:first-child', (s) => s.map((x) => x.textContent!.trim()));
  expect(keys.length).toBeGreaterThan(5);
  expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  expect(keys).toContain('/live');
  expect(keys).toContain('/live/full');

  await input.fill('/live/full');
  await expect(page.locator('#sh-cli-out a').first()).toContainText('/live/full');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/live\/full\/$/);

  for (const word of ['/live/partial', '留席']) {
    await page.goto('/about/');
    await page.waitForFunction(() => !!(window as any).__shellCli);
    await page.keyboard.press('/');
    await input.fill(word);
    await expect(page.locator('#sh-cli-out a').first()).toHaveAttribute('href', '/live/partial/');
    await input.press('Enter');
    await expect(page).toHaveURL(/\/live\/partial\/$/);
  }
});

test('#10 /star-map/ 站名、右上角跟其他靜態頁同一個位置', async ({ page }) => {
  const boxes = async (url: string) => {
    await page.goto(url);
    return page.evaluate(() => {
      const r = (s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round); };
      return { hd: r('.sh-hd'), logo: r('.sh-corner-home'), uni: r('.sh-corner-uni') };
    });
  };
  const ref = await boxes('/kwic/');
  const star = await boxes('/star-map/');
  expect(star).toEqual(ref);
});

test('年表的搜尋框: 有字才出現清除鈕, 按了回到完整的年表、焦點留在搜尋框', async ({ page }) => {
  await page.goto('/live/timeline/');
  const q = page.locator('#q'), clr = page.getByRole('button', { name: '清除' });
  await expect(clr).toBeHidden();
  const all = await page.locator('#tl .item').count();
  await q.fill('ホール');
  await expect(clr).toBeVisible();
  await expect(page).toHaveURL(/\?q=/);
  expect(await page.locator('#tl .item').count()).toBeLessThan(all);
  await clr.click();
  await expect(q).toHaveValue('');
  await expect(q).toBeFocused();
  await expect(clr).toBeHidden();
  await expect(page).not.toHaveURL(/\?q=/);
  await expect(page.locator('#tl .item')).toHaveCount(all);
});

test.describe('#11 手機點擊區至少 24px', () => {
  test.skip(({ isMobile }) => !isMobile, '只看手機');

  test('timeline「今日のにしな」的切換圓點', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-18T12:00:00+09:00'));   // 這天有兩則 (2021、2022 的 MERRY ROCK PARADE), 會出現圓點
    await page.goto('/live/timeline/');
    const dots = page.locator('#today .dot');
    await expect(dots.first()).toBeVisible();
    expect(await dots.count()).toBeGreaterThan(1);
    for (const b of await dots.all()) {
      const r = (await b.boundingBox())!;
      expect(r.width).toBeGreaterThanOrEqual(24);
      expect(r.height).toBeGreaterThanOrEqual(24);
    }
    await dots.nth(1).click();
    await expect(dots.nth(1)).toHaveClass(/\bon\b/);
  });

  test('完整 Live 的段落', async ({ page }) => {
    await page.goto('/live/full/nishina-bugs/');   // 段落最多、最窄的一場
    // 補的前奏 / 間奏 / 尾奏是細的格子, 不算: 右邊清單跟歌詞裡的記號是同一個入口, 那邊夠大
    const segs = page.locator('.flp-seg:not(.is-fill)');
    await expect(segs.first()).toBeVisible();
    const sizes = await segs.evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); }));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(24);
    // 段落沒有擠出軌道
    const over = await page.evaluate(() => { const t = document.querySelector('[data-track]')!; return t.scrollWidth - t.clientWidth; });
    expect(over).toBeLessThanOrEqual(0);
  });

  test('完整 Live 的段落: 320 寬也不擠出軌道', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/live/full/nishina-bugs/');
    await expect(page.locator('.flp-seg').first()).toBeVisible();
    const over = await page.evaluate(() => { const t = document.querySelector('[data-track]')!; return t.scrollWidth - t.clientWidth; });
    expect(over).toBeLessThanOrEqual(0);
  });

  test('現場熱度條: 點在沒有短片的那根上, 也跳到最近有短片的那根', async ({ page }) => {
    await page.goto(SONG);
    const pt = await page.evaluate(() => {
      const bs = [...document.querySelectorAll<HTMLButtonElement>('[data-ll-head] .wv-b')];
      const d = bs.find((b) => b.disabled);
      if (!d) return null;
      d.scrollIntoView({ block: 'center' });
      const r = d.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    test.skip(!pt, '這首沒有空的根');
    await page.mouse.click(pt!.x, pt!.y);
    await expect(page.locator('[data-ll-pop]')).toBeVisible();
  });

  test('現場熱度條: 點在兩根之間也算點到最近那根', async ({ page }) => {
    await page.goto(SONG);
    const gap = await page.evaluate(() => {
      const bs = [...document.querySelectorAll<HTMLButtonElement>('[data-ll-head] .wv-b')];
      for (let i = 0; i + 1 < bs.length; i++) {
        if (bs[i].disabled || bs[i + 1].disabled) continue;
        const a = bs[i].getBoundingClientRect(), b = bs[i + 1].getBoundingClientRect();
        if (b.left - a.right < 1) continue;
        bs[i].scrollIntoView({ block: 'center' });
        const a2 = bs[i].getBoundingClientRect(), b2 = bs[i + 1].getBoundingClientRect();
        return { x: (a2.right + b2.left) / 2, y: a2.top + a2.height / 2, h: a2.height };
      }
      return null;
    });
    expect(gap).not.toBeNull();
    expect(gap!.h).toBeGreaterThanOrEqual(24);
    await page.mouse.click(gap!.x, gap!.y);
    await expect(page.locator('[data-ll-pop]')).toBeVisible();
  });
});

test('唱片櫃: 平板寬度的長歌名折行, 不切成「…」', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '自己設寬度, 跑一次就好');
  await page.addInitScript(() => localStorage.setItem('tr-view', 'shelf'));
  await page.goto('/translations/');
  for (const width of [768, 820, 900, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const cut = await page.locator('.tr-trk .tt').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis').map((e) => e.textContent));
    expect(cut, `${width} 寬`).toEqual([]);
  }
});

test('舞台: 手機橫放時影片在左、歌詞在右, 歌詞欄有高度', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '手機的版面');
  await page.route(/youtube|ytimg/, (r) => r.abort());
  await page.goto('/translations/nishina-plum/');
  const id = await page.locator('#live-stage').evaluate((e) => { const s = JSON.parse((e as HTMLElement).dataset.shorts!)[0]; return s.id ?? s.videoId; });
  for (const [width, height] of [[844, 390], [667, 375]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`/translations/nishina-plum/#live=${id}`);
    await page.reload();
    await expect(page.locator('#live-stage')).toHaveAttribute('open', '');
    const video = (await page.locator('.stage-video-col').boundingBox())!, lyrics = (await page.locator('.stage-lyrics').boundingBox())!;
    expect(lyrics.height, `${width}×${height}`).toBeGreaterThan(200);
    expect(lyrics.width, `${width}×${height}`).toBeGreaterThan(300);
    expect(lyrics.x).toBeGreaterThanOrEqual(video.x + video.width);
    expect(lyrics.y + lyrics.height).toBeLessThanOrEqual(height);
  }
});

// 翻譯頁那一圈換頁不會整頁載入, 網址一樣的樣式和程式留著舊的。換版以前就開著的分頁, 新的內容會配到舊的頁首樣式, 角落的字疊在一起
test('換版以前就開著的翻譯頁: 點下一頁整頁重載一次, 沒換版的照常在圈內換', async ({ page }) => {
  const at = (u: URL | string) => new URL(u).pathname.replace(/\/$/, ''), song = SONG.slice(0, -1), loads: string[] = [];
  page.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads.push(at(r.url())); });
  const toSong = async () => {
    await page.goto('/translations/');
    await page.evaluate(() => { (window as any).__kept = true; });
    loads.length = 0;
    await page.locator(`a[href^="${song}"]`).first().evaluate((a: HTMLAnchorElement) => a.click());
    await page.waitForURL((u) => at(u) === song);
    await expect(page.locator('[data-song-content]')).toBeVisible();
  };
  await toSong();
  await page.waitForLoadState('networkidle');
  expect(loads, '沒換版').toEqual([]);
  expect(await page.evaluate(() => (window as any).__kept)).toBe(true);

  await page.route((u) => at(u) === song, async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace(/(__shellV !?=+ ')\w+/g, '$1another') });
  });
  await toSong();
  await expect.poll(() => page.evaluate(() => (window as any).__kept ?? 'reloaded').catch(() => '')).toBe('reloaded');
  await page.waitForLoadState('networkidle');
  expect(loads, '換了版, 只重載一次').toEqual([song]);
  expect(await page.evaluate(() => (window as any).__shellV)).toBe('another');
});

test('出演足跡: 每一顆章都叫得出是哪一場, 按了報讀器知道蓋了沒', async ({ page, isMobile }) => {
  const all = page.locator('#side button.stx');
  for (const pick of isMobile ? ['東京'] : ['', '東京']) {      // 手機沒選縣的時候沒有清單
    await page.goto('/live/footprint/' + (pick && '?pref=' + encodeURIComponent(pick)));
    await expect(all.first()).toBeVisible();
    const rows = await all.evaluateAll((list) => list.map((b) => ({ name: b.getAttribute('aria-label') ?? '', show: b.closest('.ev')!.querySelector('a')!.textContent!.trim() })));
    for (const r of rows) expect(r.name, r.show).toMatch(/^參加過 \d{4}\.\d/);
    for (const r of rows) expect(r.name).toContain(r.show);
    expect(new Set(rows.map((r) => r.name)).size, '名稱都不一樣').toBe(rows.length);
  }
  const one = all.first(), name = (await one.getAttribute('aria-label'))!;
  await expect(one).toHaveAttribute('aria-pressed', 'false');
  await one.click();
  await expect(page.getByRole('button', { name, exact: true, pressed: true })).toBeFocused();
});

test('停在頁面中間重新整理: 角落不壓在字上, 也不會自己跑出來', async ({ page }, info) => {
  if (info.project.name === 'desktop') await page.setViewportSize({ width: 1024, height: 768 });      // 內容伸到角落底下的寬度
  await page.addInitScript(() => {
    const seen: string[] = (window as any).__seen = [];
    const look = () => {
      const box = document.querySelector<HTMLElement>('.sh-corner');
      if (box?.dataset.wired && scrollY >= 16 && box.firstElementChild!.getBoundingClientRect().bottom > 0) seen.push(`${Math.round(scrollY)} ${document.documentElement.className}`);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  for (const path of [SONG, '/about/']) {
    await page.goto(path);
    await page.evaluate(() => scrollTo(0, 700));
    await expect(page.locator('html')).toHaveClass(/hd-away/);
    await page.reload();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(600);
    await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as any).__seen), path).toEqual([]);
    // 之後人往回捲, 角落照樣回來; 有滑的過程
    await page.mouse.wheel(0, 0); await page.evaluate(() => scrollBy(0, -120));
    await expect(page.locator('html')).toHaveClass(/hd-on/);
    expect(await page.locator('.sh-corner').evaluate((e) => parseFloat(getComputedStyle(e).transitionDuration))).toBeGreaterThan(0);
  }
});

test('播放頁往回捲: 「歌詞翻譯」那一行還看得到, 角落就不出來蓋住它; 回到最上面才回來', async ({ page }) => {
  const id = (await (await page.request.get('/live/full/')).text()).match(/href="\/live\/full\/([\w-]+)\/"/)![1];
  await page.goto(`/live/full/${id}/?mock=1`);
  await page.mouse.move(200, 500);      // 沒有開視窗的瀏覽器會補一個 (0,0) 的滑鼠事件, 等於游標在最上面, 角落就出來了
  const corner = () => page.locator('.sh-corner > :first-child').evaluate((e) => Math.round(e.getBoundingClientRect().bottom)), line = page.locator('.sh-hero--line');
  const to = async (y: number) => { await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y); await page.waitForTimeout(450); };
  await page.waitForTimeout(400);
  const end = await line.evaluate((e) => Math.floor(e.getBoundingClientRect().bottom + scrollY));
  await to(end + 400); expect(await corner(), '往下捲收起來').toBeLessThanOrEqual(0);
  await to(end + 200); expect(await corner(), '那一行還在上面看不到: 往回捲就回來').toBeGreaterThan(0);
  for (const y of [end - 20, Math.round(end / 2), 12]) { await to(y); expect(await corner(), `捲到 ${y}`).toBeLessThanOrEqual(0); }
  await to(0); expect(await corner(), '最上面').toBeGreaterThan(0);
});
