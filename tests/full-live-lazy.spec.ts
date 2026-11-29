import { test, expect, type Page } from '@playwright/test';

// 完整 Live: YouTube 的 iframe API 跟兩支播放器等按了才載 (一開頁就建要多抓 1.3 MB 左右, 慢網路整頁 20 秒)。
// 這裡不連真的 YouTube: iframe_api 用 route 換成假的 (會動的假播放器), 其他外站一律回空的。
const PAGE = '/live/full/nishina-1999/';
const API = 'https://www.youtube.com/iframe_api';
// 播放器那一側的網域: 開頁時一個都不該碰 (縮圖 i.ytimg.com / img.youtube.com 另外算)
const PLAYER_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|googlevideo\.com|ggpht\.com|doubleclick\.net|google\.com|gstatic\.com)$/;
const THUMB = /^https:\/\/i\.ytimg\.com\/vi\/[\w-]+\/(hq|mq)default\.jpg$/;

// 假的 IFrame API: 跟真的一樣把 div 換成 iframe、非同步叫 onReady; loadVideoById 之後 0.1 秒開始「播」(時間會走)。
// window.__yt 記下建了幾支、load 過哪些影片。
const FAKE_YT = `window.__yt = { made: 0, loads: [] };
window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); f.title = 'YouTube video player'; f.src = 'about:blank'; el.replaceWith(f);
  let vid = '', pos = 0, at = 0, on = false, st = -1;
  const cur = () => on ? pos + (performance.now() - at) / 1000 : pos;
  window.__yt.made++;
  this.loadVideoById = (a) => { window.__yt.loads.push(a.videoId); vid = a.videoId; pos = a.startSeconds || 0; on = false; st = -1;
    setTimeout(() => { if (vid === a.videoId) { on = true; at = performance.now(); st = 1; } }, 100); };
  this.playVideo = () => { if (!on && vid) { on = true; at = performance.now(); st = 1; } };
  this.pauseVideo = () => { if (on) { pos = cur(); on = false; st = 2; } };
  this.seekTo = (s) => { pos = s; at = performance.now(); };
  this.mute = this.unMute = this.setVolume = () => {};
  this.getPlayerState = () => st; this.getCurrentTime = () => cur(); this.getDuration = () => 600; this.getIframe = () => f;
  setTimeout(() => o.events.onReady({ target: this }));
} }; window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;

type Mode = 'ok' | 'abort' | 'never';
/** 外站全部換掉, 回傳「發出過的外站請求」跟一個可以中途改的 iframe_api 模式 */
async function stub(page: Page, mode: Mode = 'ok') {
  const seen: string[] = [];
  const ctl = { mode, seen, api: () => seen.filter((u) => u.startsWith(API)).length };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    const url = route.request().url();
    seen.push(url);
    if (url.startsWith(API)) {
      if (ctl.mode === 'abort') return route.abort('failed');
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: ctl.mode === 'never' ? '' : FAKE_YT });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  return ctl;
}
const yt = (page: Page) => page.evaluate(() => (window as any).__yt as { made: number; loads: string[] } | undefined);
const segs = (page: Page) => page.evaluate(() => JSON.parse(document.querySelector<HTMLElement>('[data-flp]')!.dataset.song!).shorts.map((s: { v: string }) => s.v) as string[]);

test('剛開頁: 不碰 YouTube 播放器 (只有縮圖), 舞台上是封面 + 播放鈕', async ({ page }) => {
  const net = await stub(page);
  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  const hosts = net.seen.map((u) => new URL(u).hostname);
  expect(hosts.filter((h) => PLAYER_HOSTS.test(h)), '開頁就連到 YouTube 播放器那一側').toEqual([]);
  // ytimg 只准是縮圖 (封面 / 清單 / 時間軸格子)
  const ytimg = net.seen.filter((u) => /ytimg\.com|img\.youtube\.com/.test(u));
  expect(ytimg.filter((u) => !THUMB.test(u)), '縮圖以外的 ytimg 請求').toEqual([]);
  expect(net.api()).toBe(0);
  await expect(page.locator('.flp-pl iframe')).toHaveCount(0);
  expect(await page.evaluate(() => 'YT' in window && !!(window as any).YT)).toBe(false);
  // 封面: 第一段的縮圖 + 看得到、點得到的播放鈕
  const start = page.locator('[data-start]');
  await expect(start).toBeVisible();
  await expect(start).toBeEnabled();
  await expect(start).toContainText('播放');
  await expect(page.locator('[data-cover]')).toBeVisible();
  await expect(page.locator('[data-cover] img')).toHaveAttribute('src', THUMB);
  const box = (await start.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
});

test('按播放: 這時候才載 iframe API、建兩支播放器, 不用按第二次就開播', async ({ page }) => {
  const net = await stub(page);
  await page.goto(PAGE);
  await page.waitForLoadState('networkidle').catch(() => {});
  expect(net.api()).toBe(0);
  await page.locator('[data-start]').click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  expect(net.api()).toBe(1);
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(page.locator('[data-start]')).toBeHidden();
  await expect(page.locator('[data-cover]')).toBeHidden();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  const y = (await yt(page))!;
  expect(y.made).toBe(2);
  expect(await segs(page)).toContain(y.loads[0]);
  // 真的在走: 時間軸的時間會動, 沒有卡在「點一下繼續」
  await expect(page.locator('[data-now]')).not.toHaveText('0:00', { timeout: 8000 });
  await expect(page.locator('[data-start]')).toBeHidden();
  // 再按別段不會再載一次
  await page.locator('[data-next]').click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
  expect(net.api()).toBe(1);
  expect((await yt(page))!.made).toBe(2);
});

test('iframe API 載不到: 看得懂的錯誤 + 再試一次, 修好後重試就能播', async ({ page }) => {
  const net = await stub(page, 'abort');
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(start).toContainText('再試一次');
  await expect(start).toContainText('連不上 YouTube');
  await expect(start).toBeVisible();
  await expect(start).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[data-say]')).toContainText('連不上 YouTube');   // 報讀器也聽得到
  await expect(page.locator('.flp-pl iframe')).toHaveCount(0);
  expect(net.api()).toBe(1);
  // 還是連不上: 再按還是同一個狀態, 不會卡在載入中
  await start.click();
  await expect.poll(() => net.api()).toBe(2);
  await expect(start).toContainText('再試一次');
  // 網路好了
  net.mode = 'ok';
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(start).toBeHidden();
  expect(net.api()).toBe(3);
});

test('iframe API 有回應但播放器一直沒好: 30 秒後也是「再試一次」, 不會一直轉', async ({ page }) => {
  const net = await stub(page, 'never');
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(start).toHaveAttribute('aria-busy', 'true');
  await expect(start).toContainText('載入中');
  await page.clock.fastForward(31_000);
  await expect(start).toContainText('再試一次');
  await expect(start).toContainText('載太久');
  await expect(start).not.toHaveAttribute('aria-busy', 'true');
  expect(net.api()).toBe(1);
});

test('還沒載的時候用鍵盤按播放 (Enter) 也會載、會播', async ({ page }) => {
  const net = await stub(page);
  await page.goto(PAGE);
  await page.locator('[data-start]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  expect(net.api()).toBe(1);
});

test('還沒載的時候用鍵盤選時間軸的格子 (空白鍵): 載好直接去那一段', async ({ page }) => {
  const net = await stub(page);
  await page.goto(PAGE);
  const seg = page.locator('.flp-seg:not(.gap)').nth(2);
  const i = await seg.getAttribute('data-i');
  await seg.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', i!);
  expect(net.api()).toBe(1);
});

test('還沒載的時候點歌詞: 載好從那一句的段落開始', async ({ page }) => {
  const net = await stub(page);
  await page.goto(PAGE);
  await page.waitForLoadState('networkidle').catch(() => {});
  expect(net.api()).toBe(0);
  const line = page.locator('.flp-ln[data-n]').first();
  const n = await line.getAttribute('data-n');
  await line.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', n!);
  await expect(page.locator('.flp-ln.cur')).toHaveCount(1);
  expect(net.api()).toBe(1);
  expect((await yt(page))!.loads.length).toBeGreaterThan(0);
});

// 載太久, 好的時候那一下點擊已經不算數 (navigator.userActivation.isActive = false): 不能自己開播 (會被擋),
// 要換成看得懂的「再按一次播放」, 而且記得原本要去哪一段
test('播放器好的時候點擊已經過期: 顯示「再按一次播放」, 再按就從原本點的那段開始', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userActivation', { configurable: true, get: () => ({ isActive: false, hasBeenActive: true }) });
  });
  const net = await stub(page);
  await page.goto(PAGE);
  const seg = page.locator('.flp-seg:not(.gap)').nth(1);
  const i = await seg.getAttribute('data-i');
  await seg.click();
  const start = page.locator('[data-start]');
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(start).toContainText('再按一次播放');
  await expect(start).toBeVisible();
  await expect(start).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[data-say]')).toContainText('再按一次播放');
  // 還沒開播: 沒有段落在播, 也還沒對播放器下 load
  await expect(page.locator('.flp-seg.cur')).toHaveCount(0);
  expect((await yt(page))!.loads).toEqual([]);
  await start.click();
  await expect(start).toBeHidden();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', i!);
  expect((await yt(page))!.loads.length).toBeGreaterThan(0);
  expect(net.api()).toBe(1);
});

// Safari / iPhone: 兩支播放器都要在點擊的同步流程裡碰過才准有聲播放 → 載好一律請使用者再按一次 (那一下把兩支都解鎖)
test('Safari (iPhone) 的 UA: 載好不自己開播, 顯示「再按一次播放」', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  const net = await stub(page);
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.tap();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(start).toContainText('再按一次播放');
  expect((await yt(page))!.loads).toEqual([]);
  await start.tap();
  await expect(start).toBeHidden();
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  expect(net.api()).toBe(1);
  await ctx.close();
});

test('載入中再按一次播放鈕不會重複載', async ({ page }) => {
  const net = await stub(page, 'never');
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(start).toHaveAttribute('aria-busy', 'true');
  await start.click();
  await start.click();
  await page.waitForTimeout(300);
  expect(net.api()).toBe(1);
  await expect(start).toContainText('載入中');
});
