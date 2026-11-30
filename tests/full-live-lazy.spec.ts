import { test, expect, type Page } from '@playwright/test';

// 完整 Live: YouTube 的 iframe API 跟兩支播放器等按了才載 (一開頁就建要多抓 1.3 MB 左右, 慢網路整頁 20 秒)。
// 這裡不連真的 YouTube: iframe_api 用 route 換成假的 (會動的假播放器), 其他外站一律回空的。
const PAGE = '/live/full/nishina-1999/';
const API = 'https://www.youtube.com/iframe_api';
// 播放器那一側的網域: 開頁時一個都不該碰 (縮圖 i.ytimg.com / img.youtube.com 另外算)
const PLAYER_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|googlevideo\.com|ggpht\.com|doubleclick\.net|google\.com|gstatic\.com)$/;
const THUMB = /^https:\/\/i\.ytimg\.com\/vi\/[\w-]+\/(hq|mq)default\.jpg$/;

// 假的 IFrame API: 跟真的一樣把 div 換成 iframe、非同步叫 onReady; loadVideoById 之後 0.1 秒開始「播」(時間會走)。
// window.__yt 記下建了幾支、拆了幾支、load 過哪些影片。測試可以先設:
//   window.__ytStartMs = load 之後停在 -1 多久才開播 (慢網路冷啟動; 預設 100)
//   window.__ytNoReady = true → 播放器建了但不叫 onReady (iframe 卡住), 之後用 window.__yt.ready.shift()() 一支一支補叫
// destroy 之後再叫它任何方法就丟例外, 並記在 window.__yt.dead (真的 YouTube 拆掉的播放器再用也是壞的; 抓「用到已拆掉的播放器」)。
//   window.__ytStuck = true → playVideo() 沒有用 (點了「點一下繼續」還是播不起來的那種壞影片)
// window.__yt.active = 每支 onReady 當下 navigator.userActivation.isActive 是多少 (確認測試真的等到點擊過期)
// window.__yt.players = 每支建的時候拿到的 events 跟它自己 (照建的順序): 測試用 emit() 替它發 onError / onAutoplayBlocked
// window.__yt.by = 每次 loadVideoById 是第幾支播放器被叫的 (跟 loads 同一個順序; 用來知道現在是哪一支在播)
const FAKE_YT = `window.__yt = window.__yt || { made: 0, destroyed: 0, loads: [], ready: [], dead: [], active: [], players: [], by: [] };
window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); f.title = 'YouTube video player'; f.src = 'about:blank'; el.replaceWith(f);
  let vid = '', pos = 0, at = 0, on = false, st = -1;
  const cur = () => on ? pos + (performance.now() - at) / 1000 : pos;
  const id = window.__yt.made++;
  window.__yt.players.push({ events: o.events, target: this });
  this.loadVideoById = (a) => { window.__yt.loads.push(a.videoId); window.__yt.by.push(id); vid = a.videoId; pos = a.startSeconds || 0; on = false; st = -1;
    setTimeout(() => { if (vid === a.videoId) { on = true; at = performance.now(); st = 1; } }, window.__ytStartMs ?? 100); };
  this.playVideo = () => { if (!on && vid && !window.__ytStuck) { on = true; at = performance.now(); st = 1; } };
  this.pauseVideo = () => { if (on) { pos = cur(); on = false; st = 2; } };
  this.seekTo = (s) => { pos = s; at = performance.now(); };
  this.mute = this.unMute = this.setVolume = () => {};
  this.getPlayerState = () => st; this.getCurrentTime = () => cur(); this.getDuration = () => 600; this.getIframe = () => f;
  let gone = false;
  for (const m of Object.keys(this)) { const fn = this[m];
    this[m] = (...a) => { if (gone) { window.__yt.dead.push(m); throw new Error('用到已拆掉的播放器: ' + m); } return fn(...a); }; }
  this.destroy = () => { gone = true; window.__yt.destroyed++; f.remove(); };
  const ready = () => { window.__yt.active.push(navigator.userActivation && navigator.userActivation.isActive); o.events.onReady({ target: this }); };
  if (window.__ytNoReady) window.__yt.ready.push(ready); else setTimeout(ready);
} }; window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;

// 'noplayer' = 真的 iframe_api 的第一步: 先放一個還沒有 Player 的 window.YT, 再自己去抓 widget (這裡當它沒抓到)
type Mode = 'ok' | 'abort' | 'never' | 'noplayer';
/** 外站全部換掉, 回傳「發出過的外站請求」跟一個可以中途改的 iframe_api 模式; hold 放一個 Promise 就等它好了才回 iframe_api */
async function stub(page: Page, mode: Mode = 'ok') {
  const seen: string[] = [];
  const ctl = { mode, seen, hold: null as Promise<void> | null, api: () => seen.filter((u) => u.startsWith(API)).length };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
    const url = route.request().url();
    seen.push(url);
    if (url.startsWith(API)) {
      if (ctl.mode === 'abort') return route.abort('failed');
      await ctl.hold;
      const body = ctl.mode === 'never' ? '' : ctl.mode === 'noplayer' ? 'window.YT = { loading: 1, loaded: 0 };' : FAKE_YT;
      return route.fulfill({ status: 200, contentType: 'text/javascript', body });
    }
    return route.fulfill({ status: 404, body: '' });
  });
  return ctl;
}
const yt = (page: Page) => page.evaluate(() => (window as any).__yt as { made: number; destroyed: number; loads: string[]; dead: string[]; active: boolean[]; by: number[] } | undefined);
/** 替第 i 支 (照建的順序) 假播放器發一個事件, 跟真的 YouTube 一樣帶 target; 那支沒掛這個事件就直接丟例外 (不會靜靜什麼都沒做) */
const emit = (page: Page, i: number, ev: 'onError' | 'onAutoplayBlocked', data?: number) =>
  page.evaluate(([i, ev, data]) => { const p = (window as any).__yt.players[i as number]; p.events[ev as string]({ target: p.target, data }); }, [i, ev, data] as const);
const apiScripts = (page: Page) => page.locator('script[src*="youtube.com/iframe_api"]');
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

// 下面那排中間那顆以前一開頁就寫「⏸ 暫停」, 還沒開播時按了什麼都不會發生 (鍵盤 / 報讀器按了沒有任何回饋)。
// 現在沒在播的時候它就是播放鈕, 開播後才變暫停
test('還沒開播: 控制列中間那顆是「播放」, 按了會載、會播, 之後才變「暫停」', async ({ page }) => {
  const net = await stub(page);
  await page.goto(PAGE);
  const play = page.locator('[data-play]');
  await expect(play).toContainText('播放');
  await expect(play).not.toContainText('暫停');
  await play.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(page.locator('[data-start]')).toBeHidden();
  await expect(play).toContainText('暫停');
  expect(net.api()).toBe(1);
  // 開播後照舊: 按一下暫停、再按繼續
  await play.click();
  await expect(play).toContainText('繼續');
  await play.click();
  await expect(play).toContainText('暫停');
  const box = (await play.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
});

test('控制列中間那顆: 載不到時按它等於「再試一次」; 播完變回「播放」, 再按從第一段重聽', async ({ page }) => {
  const net = await stub(page, 'abort');
  await page.goto(PAGE);
  const play = page.locator('[data-play]'), start = page.locator('[data-start]');
  await play.click();
  await expect(start).toContainText('再試一次');
  net.mode = 'ok';
  await play.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(play).toContainText('暫停');
  // 跳到最後一段再按下一段 = 播完
  await page.locator('.flp-seg').last().click();
  await page.locator('[data-next]').click();
  await expect(start).toContainText('再聽一次');
  await expect(play).toContainText('播放');
  await play.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
});

// 「再試一次」的畫面上不一定按那顆大的: 直接點時間軸的片段也是重試, 而且載好去的是點的那一段
test('載不到的時候點時間軸的片段: 等於「再試一次」, 載好直接去那一段', async ({ page }) => {
  const net = await stub(page, 'abort');
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(start).toContainText('再試一次');
  expect(net.api()).toBe(1);
  net.mode = 'ok';
  const seg = page.locator('.flp-seg:not(.gap)').nth(2);
  const i = await seg.getAttribute('data-i');
  await seg.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', i!);
  await expect(start).toBeHidden();
  expect(net.api()).toBe(2);
  const y = (await yt(page))!;
  expect(y.made).toBe(2);
  expect(y.loads.length).toBe(1);                         // 沒有先去播第 1 段再跳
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

// 慢網路: 按了播放、iframe API 過 6 秒多才到, 那一下點擊早就過期 (isActive 只撐 5 秒左右)。以前看 isActive → 跳「再按一次播放」,
// 慢網路的人每次都要按兩次。Chrome / Firefox 准不准有聲播放看的是這一頁有沒有被按過 (hasBeenActive, 不會過期) → 照樣只按一次。
// 這裡是真的等 6.5 秒 (點擊過期是瀏覽器自己算的, 假時鐘快轉不了)。從按下去到播放器好了這中間不能碰 page.evaluate / expect(locator):
// Playwright 在頁面裡跑東西會被瀏覽器當成又按了一次, 點擊就不會過期 → 只在 node 這邊乾等, 最後用 __yt.active 確認真的過期了
test('載入花了 6 秒多 (點擊早就過期): 還是只按一次就開播, 不會跳「再按一次播放」', async ({ page }) => {
  const net = await stub(page);
  let release!: () => void;
  net.hold = new Promise<void>((r) => { release = r; });
  await page.goto(PAGE);
  const seg = page.locator('.flp-seg:not(.gap)').nth(1);
  const i = await seg.getAttribute('data-i');
  await seg.click();
  const start = page.locator('[data-start]');
  await new Promise((r) => setTimeout(r, 6500));
  release();
  await new Promise((r) => setTimeout(r, 1000));          // iframe_api 回來、兩支 onReady (這段也不能碰頁面)
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', i!);
  await expect(start).toBeHidden();
  await expect(page.locator('[data-say]')).toHaveText('');
  const y = (await yt(page))!;
  expect(y.active, '播放器好的時候點擊應該已經過期 (不然這個測試沒測到東西)').toEqual([false, false]);
  expect(y.loads.length).toBe(1);
  expect(net.api()).toBe(1);
  // 真的在走, 沒有卡在「點一下繼續」
  await expect(page.locator('[data-now]')).not.toHaveText('0:00', { timeout: 8000 });
  await expect(start).toBeHidden();
});

// 這一頁從來沒被按過 (hasBeenActive = false, 例如不是使用者按的點擊): 不能自己開播 (會被擋),
// 要換成看得懂的「再按一次播放」, 而且記得原本要去哪一段
test('這一頁沒被按過就載好了: 顯示「再按一次播放」, 再按就從原本點的那段開始', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userActivation', { configurable: true, get: () => ({ isActive: false, hasBeenActive: false }) });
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
  // 開播了: 「再按一次播放」那句過期的話要清掉, 報讀器不會回頭又念到
  await expect(page.locator('[data-say]')).toHaveText('');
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

test('載入中點別段: 播放器好了去的是後來點的那段, 不是第一次按的', async ({ page }) => {
  const net = await stub(page);
  let release!: () => void;
  net.hold = new Promise<void>((r) => { release = r; });
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();                                    // 先按播放 (第 1 段)
  await expect(start).toHaveAttribute('aria-busy', 'true');
  const seg = page.locator('.flp-seg:not(.gap)').nth(2);
  const i = await seg.getAttribute('data-i');
  await seg.click();                                      // 還在載, 改點別段
  await expect(start).toContainText('載入中');
  release();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', i!);
  await expect(start).toBeHidden();
  const y = (await yt(page))!;
  expect(y.made).toBe(2);
  expect(y.loads.length).toBe(1);                         // 沒有先去播第 1 段再跳
  expect(net.api()).toBe(1);
});

test('載好開播之後過 31 秒: 不會跳出「載太久」(30 秒的計時有清掉)', async ({ page }) => {
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(start).toBeHidden();
  await page.clock.fastForward(31_000);
  await page.waitForTimeout(300);
  await expect(start).not.toContainText('載太久');
  await expect(start).not.toContainText('再試一次');
  await expect(start).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[data-say]')).toHaveText('');
  await expect(page.locator('.flp-seg.cur')).toHaveCount(1);     // 還在播
  await expect(page.locator('[data-play]')).toContainText('暫停');
});

// 慢網路第一支影片: 真的 YouTube 會停在 -1 五到八秒才開始。以前第一次開播的看門狗只等 5 秒 → 誤跳「點一下繼續」,
// 再點還沒好就把這支當成壞的。現在跟平常一樣等 12 秒
test('第一次開播慢 (停在 -1 九秒): 不會誤跳「點一下繼續」, 等到了就照播', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytStartMs = 9000; });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await page.waitForTimeout(300);                         // 讓看門狗先記下「停在這裡」
  await page.clock.fastForward(6500);                     // 過了 5 秒、影片還沒開始 (還在 -1)
  await page.waitForTimeout(300);
  // 看當下 (不用會重試的 expect: 誤跳之後影片一開始它又會自己收起來, 等一下就看不出來了)
  expect(await start.isVisible(), '影片還在載就跳出「點一下繼續」').toBe(false);
  expect(await page.locator('[data-play]').innerText()).toContain('暫停');
  await page.clock.fastForward(3000);                     // 影片終於開始
  await page.waitForTimeout(300);
  await page.clock.fastForward(2000);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00');
  await expect(start).toBeHidden();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  expect((await yt(page))!.loads.length).toBe(1);         // 沒被當成壞的換掉
});

test('第一次開播真的一直沒動: 過 12 秒才換成「點一下繼續」', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytStartMs = 1e9; });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await page.waitForTimeout(300);
  await page.clock.fastForward(11_000);
  await page.waitForTimeout(300);
  expect(await start.isVisible(), '還沒到 12 秒就跳出「點一下繼續」').toBe(false);
  await page.clock.fastForward(2000);
  await expect(start).toBeVisible();
  await expect(start).toContainText('點一下繼續');
});

// 播放器建了 (iframe 都放上去了) 但 onReady 一直沒來: 30 秒後「再試一次」要真的重來 —
// 以前看到「已經有播放器」就只是再等 30 秒, 按幾次都一樣
test('播放器建了但一直沒好: 「再試一次」會拆掉重建, 被拆掉那批晚到的 onReady 不算數', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytNoReady = true; });
  const net = await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(start).toContainText('載入中');
  await page.clock.fastForward(31_000);
  await expect(start).toContainText('再試一次');
  await expect(start).toContainText('載太久');
  // 重試: 舊的兩支拆掉、重建兩支 (這次還是沒好)
  await start.click();
  await expect.poll(async () => (await yt(page))!.made).toBe(4);
  expect((await yt(page))!.destroyed).toBe(2);
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(start).toHaveAttribute('aria-busy', 'true');
  // 被拆掉的那兩支現在才回 onReady: 不能當成好了 (那兩支已經不在了, 叫它播會整個壞掉)
  await page.evaluate(() => { const r = (window as any).__yt.ready; r.shift()(); r.shift()(); });
  await page.waitForTimeout(200);
  await expect(start).toContainText('載入中');
  expect((await yt(page))!.loads).toEqual([]);
  // 新的兩支好了 → 開播
  await page.evaluate(() => { const r = (window as any).__yt.ready; r.shift()(); r.shift()(); });
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(page.locator('[data-say]')).toHaveText('');
  expect((await yt(page))!.loads.length).toBe(1);
  expect(net.api()).toBe(1);                              // iframe_api 本身有載到, 不用再抓
  expect((await yt(page))!.dead, '用到已拆掉的播放器').toEqual([]);
});

// 等了 30 秒放棄、畫面上是「再試一次」, 這時候那兩支才好 (onReady 晚到): 以前會當成載好了、自己從第一段開播 —
// 畫面上明明寫載不到, 聲音卻自己出來。放棄的那批晚到的事件一律不算, 要等使用者自己按
test('等太久放棄之後播放器才好 (onReady 晚到): 停在「再試一次」不會自己開播, 點片段重試去那一段', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytNoReady = true; });
  const net = await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await page.clock.fastForward(31_000);
  await expect(start).toContainText('再試一次');
  // 放棄之後那兩支才回 onReady
  await page.evaluate(() => { const r = (window as any).__yt.ready; r.shift()(); r.shift()(); });
  await page.waitForTimeout(300);
  await page.clock.fastForward(1000);
  await page.waitForTimeout(200);
  expect(await start.isVisible(), '「再試一次」不見了').toBe(true);
  await expect(start).toContainText('再試一次');
  await expect(start).toContainText('載太久');
  await expect(play).toContainText('播放');
  await expect(play).not.toContainText('暫停');
  await expect(page.locator('.flp-seg.cur')).toHaveCount(0);
  await expect(page.locator('.flp-pl.on')).toHaveCount(0);
  expect((await yt(page))!.loads, '放棄之後自己開播了').toEqual([]);
  // 這時候點時間軸的片段 = 再試一次: 重建兩支, 好了去點的那一段
  const seg = page.locator('.flp-seg:not(.gap)').nth(2);
  const i = await seg.getAttribute('data-i');
  await seg.click();
  await expect.poll(async () => (await yt(page))!.made).toBe(4);
  expect((await yt(page))!.destroyed).toBe(2);
  await expect(start).toHaveAttribute('aria-busy', 'true');
  await page.evaluate(() => { const r = (window as any).__yt.ready; r.shift()(); r.shift()(); });
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', i!);
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  const y = (await yt(page))!;
  expect(y.loads.length).toBe(1);
  expect(y.dead, '用到已拆掉的播放器').toEqual([]);
  expect(net.api()).toBe(1);
});

test('等太久放棄之後 iframe_api 才到: 不建播放器、不會自己開播, 按「再試一次」馬上就播', async ({ page }) => {
  const net = await stub(page);
  let release!: () => void;
  net.hold = new Promise<void>((r) => { release = r; });
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await page.clock.fastForward(31_000);
  await expect(start).toContainText('再試一次');
  release();   // 放棄之後 iframe_api 才回來
  await expect.poll(() => page.evaluate(() => !!(window as any).YT?.Player)).toBe(true);
  await page.waitForTimeout(300);
  await page.clock.fastForward(1000);
  await page.waitForTimeout(200);
  expect((await yt(page))?.made ?? 0, '放棄之後不該再建播放器').toBe(0);
  await expect(page.locator('.flp-pl iframe')).toHaveCount(0);
  expect(await start.isVisible(), '「再試一次」不見了').toBe(true);
  await expect(start).toContainText('再試一次');
  await expect(play).not.toContainText('暫停');
  await expect(page.locator('.flp-pl.on')).toHaveCount(0);
  // 再試一次: YT.Player 已經在, 不用重抓 iframe_api, 直接建、直接播
  await start.click();
  await expect.poll(async () => (await yt(page))!.made).toBe(2);
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  const y = (await yt(page))!;
  expect(y.loads.length).toBe(1);
  expect(y.dead, '用到已拆掉的播放器').toEqual([]);
  expect(net.api()).toBe(1);
});

// iframe_api 有載到、放了 window.YT, 但它自己再去抓的 widget 沒到 (沒有 YT.Player): 重試要把卡住的 YT 清掉重抓
test('window.YT 在但沒有 YT.Player: 30 秒後重試會重抓 iframe_api, <script> 不會越疊越多', async ({ page }) => {
  const net = await stub(page, 'noplayer');
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect.poll(() => page.evaluate(() => !!(window as any).YT && !(window as any).YT.Player)).toBe(true);
  await page.clock.fastForward(31_000);
  await expect(start).toContainText('再試一次');
  await expect(page.locator('.flp-pl iframe')).toHaveCount(0);
  // 還是一樣: 再重試一次, 頁面上只留一支 iframe_api 的 <script>
  await start.click();
  await expect.poll(() => net.api()).toBe(2);
  await expect(apiScripts(page)).toHaveCount(1);
  await page.clock.fastForward(31_000);
  await expect(start).toContainText('再試一次');
  // 這次 widget 到了
  net.mode = 'ok';
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(start).toBeHidden();
  await expect(apiScripts(page)).toHaveCount(1);
  expect(net.api()).toBe(3);
  expect((await yt(page))!.made).toBe(2);                 // onYouTubeIframeAPIReady 沒有一層包一層、重複建
});

/* ---------- 開播被瀏覽器擋下 / 影片壞掉的退路 ----------
 * 現在是「這一頁被按過就直接開播」, 萬一瀏覽器還是擋 (例如 Firefox 自己把自動播放關掉的人), 只剩 onAutoplayBlocked 跟看門狗接著出「點一下繼續」。
 * 下面用 __ytStartMs = 1e9 當「被擋住的影片」: load 之後一直停在 -1, 要等使用者那一下點擊裡的 playVideo() 才會動 */
test('開播被瀏覽器擋下 (onAutoplayBlocked): 馬上換成「點一下繼續」不用等 12 秒, 點了就開播', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytStartMs = 1e9; });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  const by = (await yt(page))!.by;
  expect(by.length).toBe(1);
  await emit(page, by[0], 'onAutoplayBlocked');           // 正在播的那一支被擋
  await expect(start).toBeVisible();
  await expect(start).toContainText('點一下繼續');
  await expect(start).toBeEnabled();
  await expect(start).not.toHaveAttribute('aria-busy', 'true');
  await expect(play).toContainText('繼續');
  await expect(page.locator('[data-now]')).toHaveText('0:00');
  // 點了: 在這一下點擊裡叫它播 → 真的走起來, 用的還是同一支影片 (沒被當成壞的換掉、也沒重新載)
  await start.click();
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  await page.waitForTimeout(300);
  await page.clock.fastForward(2000);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00');
  await expect(start).toBeHidden();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  const y = (await yt(page))!;
  expect(y.loads.length).toBe(1);
  expect(y.made).toBe(2);
});

test('被擋之後用控制列中間那顆「繼續」也能開播, 不一定要按舞台上那顆', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytStartMs = 1e9; });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await emit(page, (await yt(page))!.by[0], 'onAutoplayBlocked');
  await expect(start).toContainText('點一下繼續');
  await play.click();
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  await page.waitForTimeout(300);
  await page.clock.fastForward(2000);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00');
  expect((await yt(page))!.loads.length).toBe(1);
});

// 備用那支 (在背景、還沒輪到它出聲) 報被擋跟現在這段無關: 不能因為它就把好好在播的停下來
test('備用那支播放器報 onAutoplayBlocked: 正在播的不受影響, 不會跳「點一下繼續」', async ({ page }) => {
  await stub(page);
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(page.locator('[data-now]')).not.toHaveText('0:00', { timeout: 8000 });
  const by = (await yt(page))!.by;
  expect(by.length).toBe(1);
  await emit(page, 1 - by[0], 'onAutoplayBlocked');
  await page.waitForTimeout(500);
  expect(await start.isVisible(), '備用那支被擋就跳出「點一下繼續」').toBe(false);
  expect(await play.innerText()).toContain('暫停');
});

// 看門狗那條 (瀏覽器擋了但沒發 onAutoplayBlocked): 12 秒出「點一下繼續」那半已經有測試, 這裡看點下去之後
test('一直沒開始、12 秒後出「點一下繼續」: 點了就開播, 之後不會再跳出來', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytStartMs = 1e9; });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await page.waitForTimeout(300);                         // 讓看門狗先記下「停在這裡」
  await page.clock.fastForward(13_000);
  await expect(start).toBeVisible();
  await expect(start).toContainText('點一下繼續');
  await expect(play).toContainText('繼續');
  expect((await yt(page))!.loads.length).toBe(1);
  await start.click();
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  await page.waitForTimeout(300);
  await page.clock.fastForward(2000);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00');
  // 已經在走了: 再過 13 秒也不會又被看門狗停下來、不會被當成壞的換掉
  await page.waitForTimeout(300);
  await page.clock.fastForward(13_000);
  await page.waitForTimeout(300);
  expect(await start.isVisible(), '在播了還跳出「點一下繼續」').toBe(false);
  expect(await play.innerText()).toContain('暫停');
  // 這 13 秒裡可能已經在預載下一段 (loads 會多), 所以看時間軸: 第一段還是原本那支, 沒被當成壞的排掉
  const first = (await yt(page))!.loads[0];
  expect(await page.locator('.flp-seg[data-i="0"]').evaluate((e) => (e as HTMLElement).style.backgroundImage)).toContain(`/${first}/`);
});

// 點了「點一下繼續」還是不動: 不是瀏覽器擋, 是這支影片壞了 → 再等 12 秒就換別人拍的同一句, 不會一直叫使用者點
test('點了「點一下繼續」還是播不起來: 再過 12 秒把這支當壞的, 換另一支影片接著播', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytStartMs = 1e9; (window as any).__ytStuck = true; });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await page.waitForTimeout(300);
  await page.clock.fastForward(13_000);
  await expect(start).toContainText('點一下繼續');
  await start.click();
  await expect(start).toBeHidden();
  await page.waitForTimeout(300);
  // 假時鐘沒有停住真的時間 (真的幾百 ms 也會算進去), 所以只快轉 8 秒: 機器忙的時候離 12 秒還有 3 秒多的餘裕
  await page.clock.fastForward(8_000);
  await page.waitForTimeout(300);
  expect((await yt(page))!.loads.length, '點完還沒到 12 秒就換影片').toBe(1);
  expect(await start.isVisible()).toBe(false);
  await page.clock.fastForward(5000);
  await expect.poll(async () => (await yt(page))!.loads.length).toBe(2);
  const y = (await yt(page))!;
  expect(y.loads[1], '換到的還是同一支壞掉的影片').not.toBe(y.loads[0]);
  expect(y.by[1]).not.toBe(y.by[0]);                      // 換另一支播放器接
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  expect(y.dead, '用到已拆掉的播放器').toEqual([]);
});

/* ---------- onError: 影片播不了 (被下架 / 不准嵌入) ---------- */
test('正在播的影片報錯 (onError): 換另一支影片從同一句接著播, 不會停在那裡', async ({ page }) => {
  await stub(page);
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  const before = (await yt(page))!;
  expect(before.loads.length).toBe(1);
  await emit(page, before.by[0], 'onError', 150);
  await expect.poll(async () => (await yt(page))!.loads.length).toBe(2);
  const y = (await yt(page))!;
  expect(y.loads[1], '換到的還是同一支壞掉的影片').not.toBe(y.loads[0]);
  expect(y.by[1]).not.toBe(y.by[0]);
  expect(await segs(page)).toContain(y.loads[1]);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  await expect(page.locator('[data-now]')).not.toHaveText('0:00', { timeout: 8000 });   // 換上來的那支真的在走
  // 壞掉的那支不會再被排回來
  const again = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.flp-seg:not(.gap)')].map((e) => e.style.backgroundImage));
  expect(again.length).toBeGreaterThan(0);
  expect(again.filter((b) => b.includes(`/${y.loads[0]}/`)), '壞掉的影片還排在時間軸上').toEqual([]);
});

test('暫停的時候影片報錯: 先不動 (不會自己出聲), 按「繼續」才換另一支', async ({ page }) => {
  await stub(page);
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(play).toContainText('暫停');
  await play.click();
  await expect(play).toContainText('繼續');
  const before = (await yt(page))!;
  await emit(page, before.by[0], 'onError', 150);
  await page.waitForTimeout(500);
  expect((await yt(page))!.loads.length, '暫停中就自己換影片開播了').toBe(1);
  expect(await play.innerText()).toContain('繼續');
  await play.click();
  await expect.poll(async () => (await yt(page))!.loads.length).toBe(2);
  const y = (await yt(page))!;
  expect(y.loads[1]).not.toBe(y.loads[0]);
  await expect(play).toContainText('暫停');
  await expect(start).toBeHidden();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
});

/* ---------- 沒有 navigator.userActivation 的瀏覽器 (舊版 Firefox / 舊 Chromium) ----------
 * 沒辦法問「這一頁有沒有被按過」: 當成按過, 直接開播 (只按一次); 真的被擋再由上面那條「點一下繼續」接 */
test('瀏覽器沒有 navigator.userActivation: 照樣只按一次就開播, 不會跳「再按一次播放」', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userActivation', { configurable: true, get: () => undefined });
  });
  const net = await stub(page);
  await page.goto(PAGE);
  expect(await page.evaluate(() => (navigator as any).userActivation), '這個測試要在沒有 userActivation 的頁面上跑').toBeUndefined();
  const seg = page.locator('.flp-seg:not(.gap)').nth(1);
  const i = await seg.getAttribute('data-i');
  await seg.click();
  const start = page.locator('[data-start]');
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', i!);
  await expect(start).toBeHidden();
  await expect(page.locator('[data-say]')).toHaveText('');
  await expect(page.locator('[data-play]')).toContainText('暫停');
  const y = (await yt(page))!;
  expect(y.active, '假播放器看到的 userActivation 也要是沒有').toEqual([undefined, undefined]);
  expect(y.loads.length).toBe(1);
  expect(net.api()).toBe(1);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00', { timeout: 8000 });
});

test('沒有 navigator.userActivation 又被瀏覽器擋: 一樣接到「點一下繼續」, 點了開播', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userActivation', { configurable: true, get: () => undefined });
    (window as any).__ytStartMs = 1e9;
  });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await start.click();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await emit(page, (await yt(page))!.by[0], 'onAutoplayBlocked');
  await expect(start).toContainText('點一下繼續');
  await start.click();
  await expect(start).toBeHidden();
  await page.waitForTimeout(300);
  await page.clock.fastForward(2000);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00');
});

/* ---------- 第幾批 (gen): 被拆掉那批播放器晚到的事件不算數 ---------- */
// 這條守的是結果 (舊那批的事件不影響新的), 不是哪一層擋的: 現在有 gen 跟「是不是現在這支」兩層, 單拿掉 gen 那層它還是綠, 兩層都拿掉才紅
test('重試之後, 被拆掉那批播放器晚到的 onAutoplayBlocked / onError: 不會把新的這批停下來或換影片', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytNoReady = true; });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await page.clock.fastForward(31_000);
  await expect(start).toContainText('再試一次');
  await start.click();
  await expect.poll(async () => (await yt(page))!.made).toBe(4);
  // 舊的兩支 (0, 1) 的 onReady 丟掉不叫, 新的兩支 (2, 3) 好了 → 開播
  await page.evaluate(() => { const r = (window as any).__yt.ready; r.shift(); r.shift(); r.shift()(); r.shift()(); });
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await expect(play).toContainText('暫停');
  const by = (await yt(page))!.by;
  expect(by.length).toBe(1);
  expect(by[0], '在播的應該是新的那批').toBeGreaterThanOrEqual(2);
  // 等它真的走起來再發 (假播放器跟真的一樣, 剛 load 完那 0.1 秒下的暫停壓不住 → 這時候被停下來會自己又播起來, 看不出差別)
  await page.waitForTimeout(300);
  await page.clock.fastForward(1500);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00');
  // 舊的兩支這時候才報被擋 / 報錯
  for (const i of [0, 1]) { await emit(page, i, 'onAutoplayBlocked'); await emit(page, i, 'onError', 150); }
  await page.waitForTimeout(300);
  await page.clock.fastForward(1000);
  await page.waitForTimeout(200);
  expect(await start.isVisible(), '舊播放器的事件讓「點一下繼續」跳出來').toBe(false);
  expect(await play.innerText()).toContain('暫停');
  const y = (await yt(page))!;
  expect(y.loads.length, '舊播放器的 onError 讓新的這批換影片了').toBe(1);
  expect(y.dead, '用到已拆掉的播放器').toEqual([]);
  // 對照: 同樣的事件由新的這批正在播的那支發, 就真的會跳 (確定上面不是事件根本沒送到)
  await emit(page, by[0], 'onAutoplayBlocked');
  await expect(start).toContainText('點一下繼續');
});
