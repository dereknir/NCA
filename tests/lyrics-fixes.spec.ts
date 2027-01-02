import { test, expect, type Page } from '@playwright/test';

// 歌詞頁、足跡頁幾個修過的 bug, 各留一個測試守著 (2026-11-27 全站找 bug 的前五個)
// 外部請求一律擋掉 (跟 smoke 一樣), 測試不吃網路
const SONG = '/translations/nishina-wawon/';   // 有 shorts (很多張)、有中文 id 的小節

async function stubExternal(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    const type = route.request().resourceType();
    if (type === 'image') return route.fulfill({ status: 404, body: '' });
    if (type === 'stylesheet') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (type === 'script') return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    if (type === 'document') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>' });
    if (type === 'font') return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
}

test.beforeEach(async ({ page }) => { await stubExternal(page); });

test('#1a 寬 900~1440 記住打開的目錄側欄: 左邊放不下就不還原, 不蓋住歌詞', async ({ page, isMobile }) => {
  test.skip(isMobile, '側欄只在寬螢幕還原');
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.addInitScript(() => { try { localStorage.setItem('nca-toc-open', '1'); } catch (e) {} });
  await page.goto(SONG);
  await page.waitForTimeout(300);
  await expect(page.locator('#toc-drawer')).not.toHaveAttribute('open', '');
  // 目錄鈕還是按得到, 按了用 modal 打開
  await page.locator('.toc-btn').click();
  await expect(page.locator('#toc-drawer')).toHaveAttribute('open', '');
});

test('#1 寬螢幕記住打開的目錄側欄: 點得到側欄的連結與關閉鈕, 不會點到歌詞或波形條', async ({ page, isMobile }) => {
  test.skip(isMobile, '側欄只在寬螢幕還原');
  await page.setViewportSize({ width: 1600, height: 800 });
  await page.addInitScript(() => { try { localStorage.setItem('nca-toc-open', '1'); } catch (e) {} });
  await page.goto(SONG);
  const drawer = page.locator('#toc-drawer');
  await expect(drawer).toHaveAttribute('open', '');
  // 側欄不蓋住歌詞行的開頭。側欄是滑進來的 (.24s), 機器忙的時候量到半路的位置會誤判, 所以等它停好再比
  await expect.poll(() => page.evaluate(() => {
    const d = document.querySelector('#toc-drawer')!.getBoundingClientRect();
    const l = document.querySelector('.lyrics-line')!.getBoundingClientRect();
    return d.right - l.left;
  }), { timeout: 3000 }).toBeLessThanOrEqual(0);
  // 捲進歌詞中段 (頁首底下的波形條會黏出來), 側欄底下就是歌詞
  await page.evaluate(() => { const el = document.querySelector('#L5') ?? document.querySelector('.lyrics-line')!; scrollTo(0, el.getBoundingClientRect().top + scrollY - 300); });
  await page.waitForTimeout(400);
  const blocked = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll<HTMLElement>('#toc-drawer .toc-item').forEach((a) => {
      const r = a.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !a.contains(hit)) out.push(`${a.textContent} → ${hit?.tagName}.${hit?.className}`);
    });
    return out;
  });
  expect(blocked).toEqual([]);
  // 側欄的關閉鈕沒被頁首蓋住
  const closeHit = await page.evaluate(() => {
    const c = document.querySelector('#toc-drawer .toc-close')!, r = c.getBoundingClientRect();
    return c.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(closeHit).toBe(true);
  // 真的點一下: 網址換成那一節
  await page.locator('#toc-drawer .toc-item').last().click({ timeout: 3000 });
  await expect(page).toHaveURL(/#/);
});

test('寬螢幕還原目錄側欄: 焦點留在頁面, 空白鍵照樣往下捲, 側欄不會關掉', async ({ page, isMobile }) => {
  test.skip(isMobile, '側欄只在寬螢幕還原');
  await page.setViewportSize({ width: 1600, height: 800 });
  await page.addInitScript(() => { try { localStorage.setItem('nca-toc-open', '1'); } catch (e) {} });
  await page.goto(SONG);
  const drawer = page.locator('#toc-drawer');
  await expect(drawer).toHaveAttribute('open', '');
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press('Space');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
  await expect(drawer).toHaveAttribute('open', '');
  // 自己按目錄鈕打開的時候, 焦點照舊進到目錄裡
  await drawer.locator('.toc-close').click();
  await page.locator('.toc-btn').click();
  await expect(drawer.locator('.toc-item:focus')).toHaveCount(1);
});

test('#2 有 shorts 的歌: 只看歌詞 (H) 會把 shorts 架藏起來', async ({ page }) => {
  await page.goto(SONG);
  await expect(page.locator('.lyr-modes')).toBeVisible();
  const shelf = page.locator('article .shelf');
  await expect(shelf).toBeVisible();
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('h');
  await expect(page.locator('html')).toHaveClass(/lyr-focus/);
  await expect(shelf).toBeHidden();
  await expect(page.locator('#L1')).toBeVisible();
  await page.keyboard.press('h');
  await expect(shelf).toBeVisible();
});

test('#3 目錄會標出現在讀到的那一節 (中文 id)', async ({ page }) => {
  await page.goto(SONG);
  await page.waitForFunction(() => document.querySelectorAll('#toc-drawer .toc-item').length > 0);
  await page.evaluate(() => {
    const h = [...document.querySelectorAll('.prose h2')].find((x) => x.id === '翻譯筆記')!;
    window.scrollTo(0, h.getBoundingClientRect().top + scrollY - 100);
  });
  const cur = page.locator('#toc-drawer .toc-item[aria-current="true"]');
  await expect(cur).toHaveCount(1);
  await expect(cur).toHaveText('翻譯筆記');
});

test('手機: 介紹 → 歌詞 → 各版本, 電腦: 各版本在歌詞前面; 目錄的順序跟著', async ({ page, isMobile }) => {
  await page.goto(SONG);
  await expect(page.locator('#toc-btn')).toHaveAttribute('data-ready', '1');
  const order = isMobile ? ['歌曲介紹', '歌詞 / 翻譯', '現場 & 版本', '翻譯筆記'] : ['歌曲介紹', '現場 & 版本', '歌詞 / 翻譯', '翻譯筆記'];
  expect((await page.locator('.toc-list .toc-item-l2').allTextContents()).slice(0, 4)).toEqual(order);
  const tops = await page.evaluate(() => ['.shelf', '.lyrics-line', '.lyrics-section'].map(s => document.querySelector('article ' + s)!.getBoundingClientRect()).map(r => [r.top, r.bottom]));
  if (isMobile) expect(tops[0][0], '各版本在整段歌詞後面').toBeGreaterThan(tops[2][1]);
  else expect(tops[0][1], '各版本在第一句前面').toBeLessThan(tops[1][0]);
  // 網址指到某一句: 照樣停在那一句
  await page.goto('about:blank');
  await page.goto(SONG + '#L12');
  await expect(page.locator('#L12')).toHaveClass(/is-hit/);
  await expect(page.locator('#L12')).toBeInViewport();
});

test('#4 桌機 shorts 架超出時, 一開始就看得到右箭頭', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有箭頭 (用滑的)');
  await page.goto(SONG);
  const row = page.locator('article .shelf .shelf-row');
  await expect(row).toBeVisible();
  const overflows = await row.evaluate((el) => el.scrollWidth > el.clientWidth + 4);
  expect(overflows).toBe(true);
  await expect(page.locator('article .shelf .shelf-arrow-right')).toBeVisible();
  await expect(page.locator('article .shelf .shelf-arrow-left')).toBeHidden();
});

test('#4 桌機 shorts 架: 視窗寬度變了箭頭跟著換, 清單和歌曲頁來回不會越掛越多監聽', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有箭頭 (用滑的)');
  await page.addInitScript(() => {
    const w = window as unknown as { __resize: number }, add = window.addEventListener;
    w.__resize = 0;
    window.addEventListener = function (this: Window, type: string, fn: EventListener, opt?: AddEventListenerOptions) {
      if (type === 'resize') { w.__resize++; opt?.signal?.addEventListener('abort', () => { w.__resize--; }); }
      return add.call(this, type, fn, opt);
    } as typeof window.addEventListener;
  });
  await page.goto('/translations/');
  const row = page.locator('article .shelf .shelf-row'), seen: number[] = [];
  for (let i = 0; i < 3; i++) {
    await page.locator('main a[href^="/translations/nishina-momo"]').first().click();
    await expect(row).toBeVisible();
    await expect(page.locator('#toc-drawer .toc-item').first()).toBeAttached();   // 這一頁的程式都跑過了
    seen.push(await page.evaluate(() => (window as unknown as { __resize: number }).__resize));
    if (i < 2) { await page.evaluate(() => history.back()); await expect(row).toHaveCount(0); }
  }
  expect(new Set(seen).size, `每一趟以後掛著的 resize: ${seen}`).toBe(1);

  // 只留放得下的幾張: 變窄才超出
  await row.evaluate((el) => { const end = el.getBoundingClientRect().right; for (const c of [...el.children]) if (c.getBoundingClientRect().right > end) c.remove(); });
  const right = page.locator('article .shelf .shelf-arrow-right');
  for (const [width, visible] of [[900, 'true'], [1440, 'false'], [900, 'true']] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(right).toHaveAttribute('data-visible', visible);
  }
});

test('#5 足跡頁: 公演、出演都關掉不丟錯, 數字跟著變', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/live/footprint/');
  const facts = page.locator('#facts');
  await expect(facts).not.toBeEmpty();
  await page.locator('#lyOne').click();
  await page.locator('#lyApp').click();
  expect(errors).toEqual([]);
  await expect(facts).toContainText('0 縣');
  await expect(facts).not.toContainText('場次最多');
  // 再打開一個, 數字回來
  await page.locator('#lyApp').click();
  expect(errors).toEqual([]);
  await expect(facts).toContainText('場次最多');
});

// 一句折成兩行的時候: 只折在詞組之間, 可以點的詞還在, 字沒有變, 也沒有凸出去
test('手機上的歌詞不折在詞的中間', async ({ page, isMobile }) => {
  test.skip(!isMobile, '電腦版一行放得下');
  for (const [song, n, want] of [['debbie', 6, '欲しがるように／弱っていってあげる'], ['panda-girl', 12, '才沒沒沒沒沒沒有這回事吧／今天也搞錯了愛的定義'],
    ['friday-kids-china-town', 31, '表裏イッタイ／ボクノナニヲシッテンノ？']] as const) {
    await page.goto(`/translations/nishina-${song}/`);
    await expect(page.locator('.lyrics-line .ja .w').first()).toBeAttached();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      const got = await page.evaluate(() => [...document.querySelectorAll('[data-song-content] .lyrics-line')].map((line) => [...line.querySelectorAll<HTMLElement>('.ja, .zh')].map((el) => {
        const rows: string[] = [], right = el.getBoundingClientRect().right;
        let top = -99, out = false, tall = false;
        for (const nb of el.querySelectorAll('.nb')) {
          const r = nb.getBoundingClientRect();
          if (r.top - top > 12) { rows.push(''); top = r.top; }
          rows[rows.length - 1] += nb.textContent;
          out ||= r.right > right + 1; tall ||= r.height > 60;
        }
        return { rows: rows.join('／'), out, tall };
      })));
      expect(got[n - 1].map((l) => l.rows), `${song} ${width}`).toContain(want);
      expect(got.flat().filter((l) => l.out || l.tall), `${song} ${width}`).toEqual([]);
    }
    const lost = await page.evaluate(() => {
      const said = new Set([...document.querySelectorAll('[data-song-content] .lyrics-line .ja')].map((el) => el.textContent));
      return Object.keys(JSON.parse(document.querySelector('[data-lyric-words]')!.textContent!).toks).filter((t) => !said.has(t));
    });
    expect(lost, song).toEqual([]);
  }
});

// 瀏覽器的尋找 (Ctrl+F) 要跨得過折行的地方
test('中文歌詞整句都找得到', async ({ page }) => {
  await page.goto('/translations/nishina-panda-girl/');
  const lost = await page.evaluate(() => [...document.querySelectorAll('[data-song-content] .lyrics-line .zh')].map((el) => el.textContent!.trim()).filter((t) => {
    getSelection()!.collapse(document.querySelector('[data-song-content]'), 0);
    return !(window as unknown as { find(t: string): boolean }).find(t);
  }));
  expect(lost).toEqual([]);
});
