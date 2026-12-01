import { test, expect, type Page } from '@playwright/test';

// 歌詞頁兩個會用到 YouTube 播放器的地方 (點短片開的舞台、「連播這句」): iframe_api 載不到時要有字、能重試。
// 不連真的 YouTube: iframe_api 用 route 換成假的, 其他外站回空的。要等的地方用假時鐘 (page.clock), 不真的等。
const PAGE = '/translations/nishina-1999/';
const API = 'https://www.youtube.com/iframe_api';

// 假的 IFrame API: 把 div 換成 iframe、非同步叫 onReady。window.__yt 記建了幾支、拆了幾支、load 過什麼。
// window.__ytNoReady = true → 播放器建了但不叫 onReady (iframe 卡住)
// 開頭跟真的一樣: window.YT 已經在 loading (上次 iframe_api 有到: 播放器那包沒到、或已經好了) 就什麼都不做
// → 重抓前沒把 window.YT 清掉等於沒抓; 兩支都到時第二支不會再覆寫 Player、再叫一次回呼
const FAKE_YT = `(function () {
if (window.YT && window.YT.loading) return;
window.__yt = window.__yt || { made: 0, destroyed: 0, loads: [] };
window.YT = { loading: 1, loaded: 1, Player: function (el, o) {
  const f = document.createElement('iframe'); f.title = 'YouTube video player'; f.src = 'about:blank'; el.replaceWith(f);
  window.__yt.made++;
  this.loadVideoById = (a) => { window.__yt.loads.push(typeof a === 'string' ? a : a.videoId); };
  this.playVideo = this.pauseVideo = this.stopVideo = this.seekTo = () => {};
  this.getPlayerState = () => -1; this.getCurrentTime = () => 0; this.getDuration = () => 60; this.getIframe = () => f;
  this.destroy = () => { window.__yt.destroyed++; f.remove(); };
  const ready = () => o.events.onReady({ target: this });
  if (window.__ytNoReady) (window.__yt.ready = window.__yt.ready || []).push(ready); else setTimeout(ready);
} }; window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
})();`;

// 'never' = 請求一直不回; 'noplayer' = iframe_api 有到, 但它再去抓的那包沒到 (window.YT 有、Player 沒有)
type Mode = 'ok' | 'abort' | 'never' | 'noplayer';
async function stub(page: Page, mode: Mode) {
  // 卡住的那個請求: 同一個網址 Chromium 會讓後面的排在它後面等 (快取鎖), 所以重試前用 giveUp() 讓它斷掉 (回空的)
  // kill() = 卡住的那個請求這時才斷線; arrive() = 卡住的那個這時才到 (回假的 API)
  const stuck: ((how?: 'kill' | 'ok') => void)[] = [];
  const ctl = { mode, n: 0, urls: [] as string[], giveUp: () => { stuck.splice(0).forEach((f) => f()); }, kill: () => { stuck.splice(0).forEach((f) => f('kill')); }, arrive: () => { stuck.splice(0).forEach((f) => f('ok')); } };
  (ctl as any).first = () => { stuck.shift()?.('kill'); };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
    if (!route.request().url().startsWith(API)) return route.fulfill({ status: 404, body: '' });
    ctl.n++; ctl.urls.push(route.request().url());
    if (ctl.mode === 'abort') return route.abort('failed');
    if (ctl.mode === 'never') { stuck.push((how) => { (how === 'kill' ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'text/javascript', body: how === 'ok' ? FAKE_YT : '' })).catch(() => {}); }); return; }
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: ctl.mode === 'noplayer' ? 'window.YT = { loading: 1, loaded: 0 };' : FAKE_YT });
  });
  return ctl;
}
const yt = (page: Page) => page.evaluate(() => (window as any).__yt as { made: number; destroyed: number; loads: string[] } | undefined);

async function openStage(page: Page) {
  await page.clock.install();
  await page.goto(PAGE, { waitUntil: 'load' });
  const card = page.locator('[data-video-id]').first();
  const id = (await card.getAttribute('data-video-id'))!;
  await card.click();
  await expect(page.locator('dialog.live-stage, [data-open="true"]').first()).toBeVisible();
  return id;
}
const err = (page: Page) => page.locator('.stage-error');
const retry = (page: Page) => page.locator('.stage-error-retry');

/** 出了錯誤訊息之後: 有「再試一次」跟 YouTube 連結; 放行再試 → 真的重抓、建出播放器、載這支 */
async function retryWorks(page: Page, net: { mode: Mode; n: number; giveUp: () => void }, id: string, before: number) {
  await expect(retry(page)).toBeVisible();
  const box = (await retry(page).boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
  await expect(page.locator('.stage-error-link')).toHaveAttribute('href', new RegExp(`youtube\\.com/shorts/${id}$`));
  net.mode = 'ok'; net.giveUp();
  await retry(page).click();
  await expect(err(page)).toBeHidden();
  await expect.poll(() => net.n, '再試一次要真的重抓 iframe_api').toBe(before + 1);
  await expect(page.locator('.stage-video-shell iframe')).toHaveCount(1);
  await expect.poll(async () => (await yt(page))?.loads).toEqual([id]);
  await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(1);
}

test.describe('舞台 (點短片): YouTube 播放器載不到', () => {
  test('連不上: 出訊息 + 再試一次 + 到 YouTube 觀看; 再試一次後建出播放器', async ({ page }) => {
    const net = await stub(page, 'abort');
    const id = await openStage(page);
    await expect(err(page)).toBeVisible();
    await expect(page.locator('.stage-error-msg')).toHaveText('連不上 YouTube，播放器載不進來');
    expect(net.n).toBe(1);
    await retryWorks(page, net, id, 1);
  });

  test('請求卡住不回: 等的時候有「載入中」, 20 秒後出訊息; 再試一次後建出播放器', async ({ page }) => {
    const net = await stub(page, 'never');
    const id = await openStage(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(14_000);                       // 假時鐘平常也跟著真的時間走, 留寬一點
    await expect(err(page)).toBeHidden();
    expect(await page.locator('#stage-player').evaluate((el) => getComputedStyle(el, '::before').content)).toContain('載入中');
    await page.clock.runFor(6_500);
    await expect(err(page)).toBeVisible();
    await expect(page.locator('.stage-error-msg')).toHaveText('YouTube 播放器載太久了');
    await retryWorks(page, net, id, 1);
    // 之後不會又跳出「載太久了」
    await page.clock.runFor(25_000);
    await expect(err(page)).toBeHidden();
  });

  test('iframe_api 有到但播放器那包沒到: 20 秒後出訊息; 再試一次會重抓', async ({ page }) => {
    const net = await stub(page, 'noplayer');
    const id = await openStage(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(20_500);
    await expect(page.locator('.stage-error-msg')).toHaveText('YouTube 播放器載太久了');
    await retryWorks(page, net, id, 1);
  });

  test('播放器建了但一直沒好: 20 秒後出訊息, 拆掉重建', async ({ page }) => {
    const net = await stub(page, 'ok');
    await page.addInitScript(() => { (window as any).__ytNoReady = true; });
    const id = await openStage(page);
    await expect.poll(async () => (await yt(page))?.made).toBe(1);
    await page.clock.runFor(20_500);
    await expect(page.locator('.stage-error-msg')).toHaveText('YouTube 播放器載太久了');
    expect((await yt(page))!.destroyed).toBe(1);
    await page.evaluate(() => { (window as any).__ytNoReady = false; });
    await expect(retry(page)).toBeVisible();
    await retry(page).click();
    await expect(err(page)).toBeHidden();
    await expect(page.locator('.stage-video-shell iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads).toEqual([id]);
    expect(net.n, 'API 已經在了, 不用重抓').toBe(1);
  });

  test('出錯誤訊息的時候: 關閉鈕沒被蓋住, 點得到、關得掉; 底下不疊「載入中」', async ({ page }) => {
    await stub(page, 'abort');
    await openStage(page);
    await expect(err(page)).toBeVisible();
    expect(await page.locator('#stage-player').evaluate((el) => getComputedStyle(el, '::before').content)).toBe('none');
    // 「再試一次」「到 YouTube 觀看」要在錯誤框裡面, 而且兩邊都要留一點白: 手機影片框只有 120~180px 寬, 以前連結兩邊只剩 8px、貼到邊
    // (這裡的替身字比真手機的窄, 真手機看起來更滿; 字再寬也只會折行, 不會超出框)
    // 手機多量幾個寬: 390 剛好一行放得下、375 / 360 / 320 會折行撐到 max-width, 貼不貼邊要在這幾個寬看才準
    const sizes = test.info().project.name === 'mobile'
      ? [[390, 844], [375, 667], [360, 640], [320, 568], [667, 375]]   // 最後一個是手機橫放
      : [page.viewportSize()!].map((v) => [v.width, v.height]);
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      const frame = (await err(page).boundingBox())!;
      for (const sel of ['.stage-error-retry', '.stage-error-link']) {
        const b = (await page.locator(sel).boundingBox())!;
        expect(b.x - frame.x, `${w}x${h} ${sel} 左邊貼到框`).toBeGreaterThanOrEqual(10);
        expect(frame.x + frame.width - (b.x + b.width), `${w}x${h} ${sel} 右邊貼到框`).toBeGreaterThanOrEqual(10);
        expect(Math.min(b.width, b.height), `${w}x${h} ${sel} 太小按不到`).toBeGreaterThanOrEqual(24);
      }
      // 矮手機 / 橫放: 內容比框高的話要能捲 (不是往上凸出去疊到版本 tabs); 放得下就要置中
      const msg = (await page.locator('.stage-error-msg').boundingBox())!;
      const link = (await page.locator('.stage-error-link').boundingBox())!;
      const ov = await err(page).evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, sw: el.scrollWidth, cw: el.clientWidth, st: el.scrollTop, y: getComputedStyle(el).overflowY }));
      expect(msg.x, `${w}x${h} 訊息凸出框的左邊`).toBeGreaterThanOrEqual(frame.x - 0.5);
      expect(msg.y + ov.st, `${w}x${h} 訊息凸出框的上面`).toBeGreaterThanOrEqual(frame.y - 0.5);
      if (ov.sh > ov.ch || ov.sw > ov.cw) expect(ov.y, `${w}x${h} 內容比框大又不能捲`).toBe('auto');
      else expect(Math.abs((msg.y - frame.y) - (frame.y + frame.height - (link.y + link.height))), `${w}x${h} 放得下時要上下置中`).toBeLessThanOrEqual(2);
    }
    if (test.info().project.name === 'mobile') { await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(100); }
    // 訊息只蓋影片那一塊: 縮圖、歌詞也還點得到
    await page.locator('.stage-strip .stage-thumb').first().click({ trial: true, timeout: 3000 });
    await page.locator('#stage-lyrics').click({ trial: true, timeout: 3000, position: { x: 20, y: 20 } });
    await page.locator('.stage-close').click({ timeout: 3000 });
    await expect(page.locator('.stage-close')).toBeHidden();
    expect(await page.evaluate(() => !!document.querySelector('dialog[open]'))).toBe(false);
  });

  test('手機橫放 (844×390 / 740×360 / 667×375 / 568×320, 加上瀏覽器扣掉網址列的高度): 「到 YouTube 觀看」「再試一次」每個字都在藥丸裡, 「YouTube」不斷成兩行, 按得到', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', '只有手機會窄到 80px');
    await stub(page, 'abort');
    await openStage(page);
    await expect(err(page)).toBeVisible();
    // 740×360 是常見的 Android 橫放, 568×320 是最小的 (iPhone SE 一代); 這兩個的影片框比 844×390 更窄
    // 後面幾組是手機瀏覽器橫放扣掉網址列的高度 (iPhone Safari ~340、Android Chrome ~300), 比整支手機的尺寸更窄
    for (const [w, h] of [[844, 390], [740, 360], [667, 375], [568, 320], [844, 340], [740, 340], [740, 304], [568, 280]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      for (const sel of ['.stage-error-link', '.stage-error-retry']) {
        await expect(page.locator(sel), `${w}x${h} ${sel}`).toBeVisible();
        // 藥丸的內容區 (扣掉框線) vs 裡面每個字畫出來的每一段 (用 Range 的 getClientRects: 溢出的字 scrollWidth 有時量不到;
        // 字被折成兩段時 getBoundingClientRect 會把兩段併成一塊, 看不出來, 所以一段一段量, 也數段數)
        const m = await page.locator(sel).evaluate((a) => {
          const cs = getComputedStyle(a), r = a.getBoundingClientRect();
          const box = {
            l: r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), r: r.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight),
            t: r.top + parseFloat(cs.borderTopWidth), b: r.bottom - parseFloat(cs.borderBottomWidth),
          };
          const tw = document.createTreeWalker(a, NodeFilter.SHOW_TEXT), words: { w: string; parts: { l: number; r: number; t: number; b: number }[] }[] = [];
          for (let t = tw.nextNode() as Text | null; t; t = tw.nextNode() as Text | null) {
            for (const mm of t.data.matchAll(/\S+/g)) {
              const rg = document.createRange(); rg.setStart(t, mm.index!); rg.setEnd(t, mm.index! + mm[0].length);
              words.push({ w: mm[0], parts: [...rg.getClientRects()].map((q) => ({ l: q.left, r: q.right, t: q.top, b: q.bottom })) });
            }
          }
          return { box, words, pill: { w: r.width, h: r.height } };
        });
        expect(m.words.length, `${w}x${h} ${sel} 沒有字`).toBeGreaterThan(0);
        for (const x of m.words) {
          if (x.w === 'YouTube') expect(x.parts.length, `${w}x${h} 「YouTube」被折成兩段`).toBe(1);
          for (const q of x.parts) {
            const why = `${w}x${h} ${sel} 「${x.w}」凸出藥丸 (內容區 ${(m.box.r - m.box.l).toFixed(1)}×${(m.box.b - m.box.t).toFixed(1)}px, 字 ${(q.r - q.l).toFixed(1)}px)`;
            expect(q.l, why).toBeGreaterThanOrEqual(m.box.l - 0.5);
            expect(q.r, why).toBeLessThanOrEqual(m.box.r + 0.5);
            expect(q.t, why).toBeGreaterThanOrEqual(m.box.t - 0.5);
            expect(q.b, why).toBeLessThanOrEqual(m.box.b + 0.5);
          }
        }
        expect(Math.min(m.pill.w, m.pill.h), `${w}x${h} ${sel} 藥丸太小按不到`).toBeGreaterThanOrEqual(24);
        const frame = (await err(page).boundingBox())!, b = (await page.locator(sel).boundingBox())!;
        expect(b.x, `${w}x${h} ${sel} 藥丸凸出框`).toBeGreaterThanOrEqual(frame.x);
        expect(b.x + b.width, `${w}x${h} ${sel} 藥丸凸出框`).toBeLessThanOrEqual(frame.x + frame.width);
      }
      // 上面那句「連不上 YouTube，…」裡的 YouTube 也不能斷成兩行
      const msgParts = await page.locator('.stage-error-msg').evaluate((p) => {
        const t = p.firstChild as Text, i = t.data.indexOf('YouTube');
        const rg = document.createRange(); rg.setStart(t, i); rg.setEnd(t, i + 7);
        return rg.getClientRects().length;
      });
      expect(msgParts, `${w}x${h} 訊息的「YouTube」被折成兩段`).toBe(1);
    }
  });

  test('最矮的手機橫放 (568×320 / 740×304 / 844×340 / 740×340 / 667×331): 錯誤框不疊到 LIVE / MV tabs, 兩顆藥丸不用捲就看得到', async ({ page }) => {
    test.skip(test.info().project.name !== 'mobile', '只有手機會這麼矮');
    await stub(page, 'abort');
    await openStage(page);
    await expect(err(page)).toBeVisible();
    // 844×340 / 740×340 是 iPhone 橫放扣掉網址列的高度; 667×331 是邊界 (以前的條件 330 以下剛好沒包到)
    for (const [w, h] of [[568, 320], [740, 304], [844, 340], [740, 340], [667, 331]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      const frame = (await err(page).boundingBox())!;
      // tabs 的下緣: 一顆一顆量 (tabs 會折行), 取最下面的
      const tabBottom = await page.locator('.stage-tab').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().bottom)));
      expect(tabBottom, `${w}x${h} 沒量到 tabs`).toBeGreaterThan(0);
      expect(frame.y, `${w}x${h} 錯誤框上緣 ${frame.y.toFixed(1)} 疊到 tabs (下緣 ${tabBottom.toFixed(1)})`).toBeGreaterThanOrEqual(tabBottom);
      const ov = await err(page).evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, st: el.scrollTop }));
      expect(ov.st, `${w}x${h} 框被捲過`).toBe(0);
      expect(ov.sh, `${w}x${h} 內容比框高, 要捲才看得到`).toBeLessThanOrEqual(ov.ch + 1);
      for (const sel of ['.stage-error-msg', '.stage-error-retry', '.stage-error-link']) {
        const b = (await page.locator(sel).boundingBox())!;
        const why = `${w}x${h} ${sel} 不在框裡看得到的地方 (框 y ${frame.y.toFixed(1)}~${(frame.y + frame.height).toFixed(1)}, 它 y ${b.y.toFixed(1)}~${(b.y + b.height).toFixed(1)})`;
        expect(b.y, why).toBeGreaterThanOrEqual(frame.y - 0.5);
        expect(b.y + b.height, why).toBeLessThanOrEqual(frame.y + frame.height + 0.5);
        expect(b.x, why).toBeGreaterThanOrEqual(frame.x - 0.5);
        expect(b.x + b.width, why).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
        expect(b.y + b.height, `${w}x${h} ${sel} 掉到畫面外`).toBeLessThanOrEqual(h);
        if (sel !== '.stage-error-msg') expect(Math.min(b.width, b.height), `${w}x${h} ${sel} 太小按不到`).toBeGreaterThanOrEqual(24);
      }
    }
    // 量完再試點: trial click 會把東西捲進畫面, 先點的話下一個尺寸量到的是捲過的位置
    for (const [w, h] of [[568, 320], [740, 304], [844, 340], [740, 340], [667, 331]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      // 兩顆藥丸真的點得到 (沒被別的東西蓋住)
      await retry(page).click({ trial: true, timeout: 3000 });
      await page.locator('.stage-error-link').click({ trial: true, timeout: 3000 });
      // 縮圖也還點得到
      await page.locator('.stage-strip .stage-thumb').first().click({ trial: true, timeout: 3000 });
    }
  });

  test('卡住時不等它斷, 直接再試一次: 真的發出第 2 個請求; 舊的那個之後才斷線也不會把新的弄掉', async ({ page }) => {
    const net = await stub(page, 'never');
    const id = await openStage(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(20_500);
    await expect(retry(page)).toBeVisible();
    net.mode = 'ok';                                       // 舊的還卡著, 不放
    await retry(page).click();
    await expect.poll(() => net.n, '網址要不一樣才不會排在卡住的後面').toBe(2);
    await expect(page.locator('.stage-video-shell iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads).toEqual([id]);
    net.kill();                                            // 第 1 個這時才斷
    await page.waitForTimeout(300);
    await expect(err(page)).toBeHidden();
    await expect(page.locator('.stage-video-shell iframe')).toHaveCount(1);
  });

  test('舊的請求斷線晚到, 新的一輪還在載: 不會被誤判成連不上', async ({ page }) => {
    const net = await stub(page, 'never');
    await openStage(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(20_500);
    await expect(retry(page)).toBeVisible();
    await retry(page).click();                             // 第 2 個也卡著
    await expect.poll(() => net.n).toBe(2);
    await page.evaluate(() => document.querySelectorAll('script[src*="youtube.com/iframe_api"]').length).then((k) => expect(k).toBe(1));
    // 只讓第 1 個斷線
    const first = (net as any).first as () => void; first();
    await page.waitForTimeout(400);
    await expect(err(page)).toBeHidden();
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(1);
  });

  test('慢網路: API 15 秒才到、播放器再 10 秒才好 (共 25 秒): 不會在 20 秒被拆掉', async ({ page }) => {
    const net = await stub(page, 'never');
    await page.addInitScript(() => { (window as any).__ytNoReady = true; });
    const id = await openStage(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(15_000);
    net.arrive();
    await expect.poll(async () => (await yt(page))?.made).toBe(1);
    await page.clock.runFor(10_000);
    await expect(err(page)).toBeHidden();
    expect((await yt(page))!.destroyed).toBe(0);
    await page.evaluate(() => (window as any).__yt.ready.shift()());
    await expect.poll(async () => (await yt(page))?.loads).toEqual([id]);
    await page.clock.runFor(25_000);
    await expect(err(page)).toBeHidden();
  });

  test('還在載就關掉: 之後不會在關著的舞台裡跳錯誤, 再打開會重新載', async ({ page }) => {
    const net = await stub(page, 'never');
    const id = await openStage(page);
    await expect.poll(() => net.n).toBe(1);
    await page.locator('.stage-close').click();
    await page.clock.runFor(25_000);
    expect(await err(page).evaluate((el) => (el as HTMLElement).hidden)).toBe(true);
    net.mode = 'ok';
    await page.locator('[data-video-id]:not(.stage-thumb)').first().click();
    await expect.poll(async () => (await yt(page))?.loads).toEqual([id]);
    expect(net.n).toBe(2);
  });

  test('正常: 不出錯誤區塊, 播放器載這支', async ({ page }) => {
    const net = await stub(page, 'ok');
    const id = await openStage(page);
    await expect.poll(async () => (await yt(page))?.loads).toEqual([id]);
    await page.clock.runFor(25_000);
    await expect(err(page)).toBeHidden();
    expect(net.n).toBe(1);
  });
});

test.describe('連播這句: YouTube 播放器載不到', () => {
  /** 找一句有兩支以上短片的 (才有「連播這句」), 按下去 */
  async function pickChain(page: Page) {
    const marks = page.locator('[data-song-content] .ll-mark');
    const n = await marks.count();
    for (let i = 0; i < n; i++) {
      await marks.nth(i).click();
      if (await page.locator('[data-ll-pop] [data-p=chain]').count()) break;
      await page.keyboard.press('Escape');
    }
    await page.locator('[data-ll-pop] [data-p=chain]').click();
    await expect(page.locator('[data-ll-box]')).toBeVisible();
  }
  async function openChain(page: Page) {
    await page.clock.install();
    await page.goto(PAGE, { waitUntil: 'load' });
    await pickChain(page);
  }
  const now = (page: Page) => page.locator('[data-ll-box] .ll-now');

  test('連不上: 出失敗訊息; 按「再一次」會重新抓 iframe_api 並開播', async ({ page }) => {
    const net = await stub(page, 'abort');
    await openChain(page);
    await expect(now(page)).toContainText('YouTube 播放器載入失敗');
    expect(net.n).toBe(1);
    // 還是連不上: 再按還是會重抓 (不是記住上次的失敗)
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await expect.poll(() => net.n).toBe(2);
    await expect(now(page)).toContainText('YouTube 播放器載入失敗');
    net.mode = 'ok';
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await expect.poll(() => net.n).toBe(3);
    expect(net.urls).toEqual([API, `${API}?r=1`, `${API}?r=2`]);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
    await expect(now(page)).not.toContainText('失敗');
  });

  test('卡住不回, 不等它斷直接按「再一次」: 真的再發一個請求 (網址帶 ?r=次數), 失敗的那支 script 拿掉; 第 3 次到了就開播', async ({ page }) => {
    const net = await stub(page, 'never');
    await openChain(page);
    await expect.poll(() => net.n).toBe(1);
    expect(net.urls[0]).toBe(API);
    await page.clock.runFor(16_000);
    await expect(now(page)).toContainText('YouTube 播放器載入失敗');
    await expect(page.locator('script[src*="youtube.com/iframe_api"]'), '失敗的那支要拿掉, 不然下次以為還在載').toHaveCount(0);
    // 第 1 個還卡著, 不放: 網址不一樣才不會排在它後面等
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await expect(now(page)).toHaveText('載入中…');
    await expect.poll(() => net.n, '再按要真的再發一個請求').toBe(2);
    expect(net.urls[1]).toBe(`${API}?r=1`);
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(1);
    // 第 2 個也卡住: 再失敗、再按 → ?r=2
    await page.clock.runFor(16_000);
    await expect(now(page)).toContainText('YouTube 播放器載入失敗');
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await expect.poll(() => net.n).toBe(3);
    expect(net.urls[2]).toBe(`${API}?r=2`);
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(1);
    // 第 3 個到了 (前兩個這時才斷線也不影響): 建出播放器、開播
    (net as any).first(); (net as any).first();
    await page.waitForTimeout(300);
    await expect(now(page)).toHaveText('載入中…');
    net.arrive();
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
    await expect(now(page)).not.toContainText('失敗');
    expect(net.n).toBe(3);
  });

  test('舞台還在載就關掉, 再按「連播這句」: 不會搭舞台那支卡住的 script, 自己重抓', async ({ page }) => {
    const net = await stub(page, 'never');
    await page.clock.install();
    await page.goto(PAGE, { waitUntil: 'load' });
    await page.locator('[data-video-id]').first().click();
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(5_000);
    await page.locator('.stage-close').click();
    await expect(page.locator('script[src*="youtube.com/iframe_api"]'), '舞台關掉時自己那支沒結果的 script 要拿掉').toHaveCount(0);
    net.mode = 'ok';
    const marks = page.locator('[data-song-content] .ll-mark');
    const n = await marks.count();
    for (let i = 0; i < n; i++) {
      await marks.nth(i).click();
      if (await page.locator('[data-ll-pop] [data-p=chain]').count()) break;
      await page.keyboard.press('Escape');
    }
    await page.locator('[data-ll-pop] [data-p=chain]').click();
    await expect.poll(() => net.n, '連播這句要自己發請求, 不是等舞台那支').toBe(2);
    expect(net.urls[1], '編號跟舞台共用: 網址要跟舞台卡住的那個不一樣, 不然會排在它後面').toBe(`${API}?r=1`);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
  });

  test('還在載 (15 秒內) 連按「再一次」: 不會多發請求; API 到了也只建 1 支、只載 1 次', async ({ page }) => {
    // 播放器建好後先不叫 onReady (真的 iframe 要好幾秒才好): 連按多跑的那幾輪 chain 這時醒來, 沒擋的話會各建一支
    await page.addInitScript(() => { (window as any).__ytNoReady = true; });
    const net = await stub(page, 'never');
    await openChain(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(5_000);
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await page.clock.runFor(2_000);
    expect(net.n).toBe(1);
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(1);
    await expect(now(page)).toHaveText('載入中…');
    // API 這時才到: 連按過也只建 1 支播放器 (多按一次不會多跑一輪 chain → 多建一支)
    net.arrive();
    await expect.poll(async () => (await yt(page))?.made).toBe(1);
    await page.waitForTimeout(500);
    expect((await yt(page))!.made, '連按幾次都只建 1 支').toBe(1);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    // 播放器好了: 只載 1 次
    await page.evaluate(() => (window as any).__yt.ready.forEach((f: () => void) => f()));
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
    await page.waitForTimeout(300);
    expect((await yt(page))!.loads.length, '連按幾次都只載 1 次').toBe(1);
    expect((await yt(page))!.made).toBe(1);
    await expect(now(page)).not.toContainText('失敗');
  });

  test('還在載 (15 秒內) 連按「再一次」: 不會把 15 秒重算 (還是從第一次按起算)', async ({ page }) => {
    const net = await stub(page, 'never');
    await openChain(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(5_000);
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await expect(now(page)).toHaveText('載入中…');
    // 第一次按起算 16 秒: 要已經失敗了 (連按那兩下要是各開一輪新的等待, 這時才 11 秒, 會多等到 20 秒)
    // 這裡不能用會自己等的 toContainText: 假時鐘平常跟著真的時間走, 等個 4 秒就追到 20 秒, 沒擋也會綠
    await page.clock.runFor(11_000);
    expect(await now(page).textContent(), '15 秒要從第一次按起算, 連按不重算').toContain('YouTube 播放器載入失敗');
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(0);
    expect(net.n).toBe(1);
  });

  test('等的時候按「完整版」: 舞台搭連播那支 script (不多發請求); API 到了只有舞台在播, 關著的連播框不建播放器', async ({ page }) => {
    const net = await stub(page, 'never');
    await openChain(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(3_000);
    await page.locator('[data-ll-box] [data-c=full]').click();
    await expect(page.locator('[data-ll-box]')).toBeHidden();
    await expect(page.locator('dialog.live-stage, [data-open="true"]').first()).toBeVisible();
    const id = await page.evaluate(() => document.querySelector<HTMLElement>('.stage-thumb[aria-current]')?.dataset.videoId || '');
    await page.waitForTimeout(200);
    expect(net.n, '舞台要搭連播那支, 不要再發一個').toBe(1);
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(1);
    net.arrive();
    await expect(page.locator('.stage-video-shell iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
    await page.waitForTimeout(300);
    expect((await yt(page))!.made, '關著的連播框不該建播放器 (會跟舞台一起播)').toBe(1);
    expect((await yt(page))!.loads.length, '只有舞台載這支').toBe(1);
    expect(id, '舞台要有正在播的那支').toBeTruthy();
    expect((await yt(page))!.loads).toEqual([id]);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(0);
    await expect(err(page)).toBeHidden();
    await page.clock.runFor(25_000);
    await expect(err(page), '舞台搭的那支有到, 之後不會跳「載太久了」').toBeHidden();
  });

  test('等的時候按「完整版」, 舞台搭的那支 script 之後連不上 (斷線): 舞台馬上出「連不上」, 不是等到 20 秒的「載太久了」', async ({ page }) => {
    const net = await stub(page, 'never');
    await openChain(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(3_000);
    await page.locator('[data-ll-box] [data-c=full]').click();
    await expect(page.locator('dialog.live-stage, [data-open="true"]').first()).toBeVisible();
    await page.waitForTimeout(200);
    expect(net.n).toBe(1);
    net.kill();                                            // 連播掛的那支 (舞台在搭) 這時斷線
    await expect(err(page)).toBeVisible();
    await expect(page.locator('.stage-error-msg')).toHaveText('連不上 YouTube，播放器載不進來');
    await expect(retry(page)).toBeVisible();
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(0);
    // 再試一次: 舞台自己重抓 (網址帶編號), 建出播放器
    net.mode = 'ok';
    await retry(page).click();
    await expect(err(page)).toBeHidden();
    await expect.poll(() => net.n).toBe(2);
    await expect(page.locator('.stage-video-shell iframe')).toHaveCount(1);
    await page.clock.runFor(25_000);
    await expect(err(page)).toBeHidden();
  });

  test('等的時候按「完整版」, 舞台搭的那支一直卡著不回: 連播 15 秒拿掉 script 也不算連不上, 舞台照自己的 20 秒出「載太久了」', async ({ page }) => {
    const net = await stub(page, 'never');
    await openChain(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(3_000);
    await page.locator('[data-ll-box] [data-c=full]').click();
    await expect(page.locator('dialog.live-stage, [data-open="true"]').first()).toBeVisible();
    await page.clock.runFor(13_000);                       // 連播那邊 15 秒到了, 把它掛的 script 拿掉
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(0);
    await expect(err(page)).toBeHidden();
    await page.clock.runFor(8_000);                        // 舞台自己的 20 秒
    await expect(err(page)).toBeVisible();
    await expect(page.locator('.stage-error-msg')).toHaveText('YouTube 播放器載太久了');
  });

  test('iframe_api 有到但播放器那包沒到: 15 秒後出失敗訊息; 按「再一次」會重抓 (window.YT 清掉, 不然新的那支什麼都不做)', async ({ page }) => {
    const net = await stub(page, 'noplayer');
    await openChain(page);
    await expect.poll(() => net.n).toBe(1);
    await page.clock.runFor(16_000);
    await expect(now(page)).toContainText('YouTube 播放器載入失敗');
    await expect(page.locator('script[src*="youtube.com/iframe_api"]')).toHaveCount(0);
    net.mode = 'ok';
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await expect.poll(() => net.n, '再按要真的重抓').toBe(2);
    expect(net.urls[1]).toBe(`${API}?r=1`);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
    await expect(now(page)).not.toContainText('失敗');
  });

  test('iframe_api 有到但播放器一直沒好 (onReady 不來): 15 秒後出失敗訊息; 按「再一次」拆掉重建、開播', async ({ page }) => {
    await page.addInitScript(() => { (window as any).__ytNoReady = true; });
    await stub(page, 'ok');
    await openChain(page);
    await expect.poll(async () => (await yt(page))?.made).toBe(1);
    await expect(now(page)).toHaveText('載入中…');
    await page.clock.runFor(16_000);
    await expect(now(page), '不能永遠停在「載入中」').toContainText('YouTube 播放器載入失敗');
    expect((await yt(page))!.destroyed).toBe(1);
    await expect(page.locator('[data-ll-box] .ll-vid [data-ll-player]'), '放回空的 div, 重試才有地方建').toHaveCount(1);
    // 這次會好
    await page.evaluate(() => { (window as any).__ytNoReady = false; });
    await page.locator('[data-ll-box] [data-c=replay]').click();
    await expect.poll(async () => (await yt(page))?.made).toBe(2);
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    await expect(now(page)).not.toContainText('失敗');
    // 被拆掉那支晚到的 onReady: 不算, 不會多播
    await page.evaluate(() => (window as any).__yt.ready?.forEach((f: () => void) => f()));
    await page.waitForTimeout(200);
    expect((await yt(page))!.loads.length).toBe(1);
  });

  test('播放器還在建 (onReady 沒來) 就關掉、再按「連播這句」: 共用還在建的那支, 不會再建一支', async ({ page }) => {
    // 沒共用的話: 第二支會把第一支的 iframe 換掉 (第一支永遠不會好), 第一支 15 秒到了又把第二支正在播的拆掉
    await page.addInitScript(() => { (window as any).__ytNoReady = true; });
    await stub(page, 'ok');
    await openChain(page);
    await expect.poll(async () => (await yt(page))?.made).toBe(1);
    await page.locator('[data-ll-box] [data-c=close]').click();
    await expect(page.locator('[data-ll-box]')).toBeHidden();
    await pickChain(page);
    await expect(now(page)).toHaveText('載入中…');
    await page.waitForTimeout(300);
    expect((await yt(page))!.made, '還在建的那支要共用, 不要再建一支').toBe(1);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    // 那支好了: 第二次開的這框接著播
    await page.evaluate(() => (window as any).__yt.ready.forEach((f: () => void) => f()));
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
    await page.clock.runFor(16_000);
    expect((await yt(page))!.destroyed, '第一輪的 15 秒到了不能把正在播的拆掉').toBe(0);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    await expect(now(page)).not.toContainText('失敗');
  });

  test('還在載就關掉: 之後播放器才好, 不會在關著的框裡自己開始放', async ({ page }) => {
    await page.addInitScript(() => { (window as any).__ytNoReady = true; });
    await stub(page, 'ok');
    await openChain(page);
    await expect.poll(async () => (await yt(page))?.made).toBe(1);
    await page.locator('[data-ll-box] [data-c=close]').click();
    await expect(page.locator('[data-ll-box]')).toBeHidden();
    await page.evaluate(() => (window as any).__yt.ready.forEach((f: () => void) => f()));
    await page.waitForTimeout(300);
    expect((await yt(page))!.loads, '關掉了就不要載影片 (會在背景出聲)').toEqual([]);
  });

  test('卡住不回: 15 秒後出失敗訊息; 關掉再按「連播這句」會重新抓', async ({ page }) => {
    const net = await stub(page, 'never');
    await openChain(page);
    await expect(now(page)).toHaveText('載入中…');
    await page.clock.runFor(16_000);
    await expect(now(page)).toContainText('YouTube 播放器載入失敗');
    expect(net.n).toBe(1);
    await page.locator('[data-ll-box] [data-c=close]').click();
    await expect(page.locator('[data-ll-box]')).toBeHidden();
    net.mode = 'ok'; net.giveUp();
    const marks = page.locator('[data-song-content] .ll-mark');
    const n = await marks.count();
    for (let i = 0; i < n; i++) {
      await marks.nth(i).click();
      if (await page.locator('[data-ll-pop] [data-p=chain]').count()) break;
      await page.keyboard.press('Escape');
    }
    await page.locator('[data-ll-pop] [data-p=chain]').click();
    await expect.poll(() => net.n, '再按要真的重抓').toBe(2);
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
  });
});
