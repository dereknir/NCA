import { test, expect, type Page } from '@playwright/test';

// 歌詞頁兩個會用到 YouTube 播放器的地方 (點短片開的舞台、「連播這句」): iframe_api 載不到時要有字、能重試。
// 不連真的 YouTube: iframe_api 用 route 換成假的, 其他外站回空的。要等的地方用假時鐘 (page.clock), 不真的等。
const PAGE = '/translations/nishina-1999/';
const API = 'https://www.youtube.com/iframe_api';

// 假的 IFrame API: 把 div 換成 iframe、非同步叫 onReady。window.__yt 記建了幾支、拆了幾支、load 過什麼。
// window.__ytNoReady = true → 播放器建了但不叫 onReady (iframe 卡住)
const FAKE_YT = `window.__yt = window.__yt || { made: 0, destroyed: 0, loads: [] };
window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); f.title = 'YouTube video player'; f.src = 'about:blank'; el.replaceWith(f);
  window.__yt.made++;
  this.loadVideoById = (a) => { window.__yt.loads.push(typeof a === 'string' ? a : a.videoId); };
  this.playVideo = this.pauseVideo = this.stopVideo = this.seekTo = () => {};
  this.getPlayerState = () => -1; this.getCurrentTime = () => 0; this.getDuration = () => 60; this.getIframe = () => f;
  this.destroy = () => { window.__yt.destroyed++; f.remove(); };
  if (!window.__ytNoReady) setTimeout(() => o.events.onReady({ target: this }));
} }; window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;

// 'never' = 請求一直不回; 'noplayer' = iframe_api 有到, 但它再去抓的那包沒到 (window.YT 有、Player 沒有)
type Mode = 'ok' | 'abort' | 'never' | 'noplayer';
async function stub(page: Page, mode: Mode) {
  // 卡住的那個請求: 同一個網址 Chromium 會讓後面的排在它後面等 (快取鎖), 所以重試前用 giveUp() 讓它斷掉 (回空的)
  const stuck: (() => void)[] = [];
  const ctl = { mode, n: 0, giveUp: () => { stuck.splice(0).forEach((f) => f()); } };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
    if (!route.request().url().startsWith(API)) return route.fulfill({ status: 404, body: '' });
    ctl.n++;
    if (ctl.mode === 'abort') return route.abort('failed');
    if (ctl.mode === 'never') { stuck.push(() => { route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }).catch(() => {}); }); return; }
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
  async function openChain(page: Page) {
    await page.clock.install();
    await page.goto(PAGE, { waitUntil: 'load' });
    // 找一句有兩支以上短片的 (才有「連播這句」)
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
    await expect(page.locator('[data-ll-box] .ll-vid iframe')).toHaveCount(1);
    await expect.poll(async () => (await yt(page))?.loads.length).toBe(1);
    await expect(now(page)).not.toContainText('失敗');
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
