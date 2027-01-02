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
// window.__yt.from = 每次 loadVideoById 要它從第幾秒開始 (跟 loads 同一個順序)
// window.__yt.calls = 每支被叫過的動作 ('第幾支:方法', get* 不記): 用來等「預載那支停好了」「下一段被按了播放」這種畫面上看不出來的時間點
// 每支 onReady 的時候另外 console.debug('__yt:ready'): 有的測試那段時間不能碰頁面, 只能在 node 這邊聽
const FAKE_YT = `window.__yt = window.__yt || { made: 0, destroyed: 0, loads: [], ready: [], dead: [], active: [], players: [], by: [], from: [], calls: [] };
window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); f.title = 'YouTube video player'; f.src = 'about:blank'; el.replaceWith(f);
  let vid = '', pos = 0, at = 0, on = false, st = -1;
  const cur = () => on ? pos + (performance.now() - at) / 1000 : pos;
  const id = window.__yt.made++;
  window.__yt.players.push({ events: o.events, target: this });
  this.loadVideoById = (a) => { window.__yt.loads.push(a.videoId); window.__yt.by.push(id); window.__yt.from.push(a.startSeconds || 0); vid = a.videoId; pos = a.startSeconds || 0; on = false; st = -1;
    setTimeout(() => { if (vid === a.videoId) { on = true; at = performance.now(); st = 1; } }, window.__ytStartMs ?? 100); };
  this.playVideo = () => { if (!on && vid && !window.__ytStuck) { on = true; at = performance.now(); st = 1; } };
  this.pauseVideo = () => { if (on) { pos = cur(); on = false; st = 2; } };
  this.seekTo = (s) => { pos = s; at = performance.now(); };
  this.mute = this.unMute = this.setVolume = () => {};
  this.getPlayerState = () => st; this.getCurrentTime = () => cur(); this.getDuration = () => 600; this.getIframe = () => f;
  let gone = false;
  for (const m of Object.keys(this)) { const fn = this[m];
    this[m] = (...a) => { if (gone) { window.__yt.dead.push(m); throw new Error('用到已拆掉的播放器: ' + m); }
      if (m.slice(0, 3) !== 'get') window.__yt.calls.push(id + ':' + m); return fn(...a); }; }
  this.destroy = () => { gone = true; window.__yt.destroyed++; f.remove(); };
  const ready = () => { window.__yt.active.push(navigator.userActivation && navigator.userActivation.isActive); o.events.onReady({ target: this }); console.debug('__yt:ready'); };
  if (window.__ytNoReady) window.__yt.ready.push(ready); else setTimeout(ready);
} }; window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

// 'noplayer' = 真的 iframe_api 的第一步: 先放一個還沒有 Player 的 window.YT, 再自己去抓 widget (這裡當它沒抓到)
type Mode = 'ok' | 'abort' | 'never' | 'noplayer';
/** 外站全部換掉, 回傳「發出過的外站請求」跟一個可以中途改的 iframe_api 模式; hold 放一個 Promise 就等它好了才回 iframe_api (abort 也是等它好了才斷) */
async function stub(page: Page, mode: Mode = 'ok') {
  const seen: string[] = [];
  const ctl = { mode, seen, hold: null as Promise<void> | null, api: () => seen.filter((u) => u.startsWith(API)).length };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
    const url = route.request().url();
    seen.push(url);
    if (url.startsWith(API)) {
      await ctl.hold;
      if (ctl.mode === 'abort') return route.abort('failed');
      const body = ctl.mode === 'never' ? '' : ctl.mode === 'noplayer' ? 'window.YT = { loading: 1, loaded: 0 };' : FAKE_YT;
      return route.fulfill({ status: 200, contentType: 'text/javascript', body });
    }
    // 縮圖給一張 1×1 的真圖 (封面那張 <img> 抓不到會被拿掉, 見「縮圖抓不到」那條)
    if (THUMB.test(url)) return route.fulfill({ status: 200, contentType: 'image/gif', body: GIF });
    return route.fulfill({ status: 404, body: '' });
  });
  return ctl;
}
const yt = (page: Page) => page.evaluate(() => (window as any).__yt as { made: number; destroyed: number; loads: string[]; dead: string[]; active: boolean[]; by: number[]; from: number[]; calls: string[] } | undefined);
/** 替第 i 支 (照建的順序) 假播放器發一個事件, 跟真的 YouTube 一樣帶 target; 那支沒掛這個事件就直接丟例外 (不會靜靜什麼都沒做) */
const emit = (page: Page, i: number, ev: 'onError' | 'onAutoplayBlocked', data?: number) =>
  page.evaluate(([i, ev, data]) => { const p = (window as any).__yt.players[i as number]; p.events[ev as string]({ target: p.target, data }); }, [i, ev, data] as const);
const apiScripts = (page: Page) => page.locator('script[src*="youtube.com/iframe_api"]');
/* ---------- 假時鐘 ----------
 * 以前只 install() 再 fastForward(): 假時鐘照樣跟著真的時間走, 機器忙的時候中間多出來的幾百 ms ~ 幾秒也算進去,
 * 「還沒到 12 秒」那種斷言就會偶發紅; 反過來「先真的等 300 ms 讓看門狗記下位置」機器忙的時候也可能不夠。
 * 現在整個接管: freeze() 之後頁面的時間 (setTimeout / performance.now / Date) 完全停住, 只有 skip() / run() 才會走、走多少就是多少:
 *   skip(ms) = 直接跳過去 (到期的計時器各跑一次), 等 12 秒 / 30 秒用這個
 *   run(ms)  = 一格一格走過去 (每個計時器、每一格動畫都照時間跑; 很慢, 假的 1 秒要真的零點幾秒), 只拿來走 0.1 秒左右
 * 播放器的拍子: 頁面上那顆 Worker 不歸假時鐘管, 照真的時間一直打, 但時間停著的時候多打幾拍結果都一樣。
 * 看門狗的「上次有動」是開播 / 按繼續之後第一拍記的 → 之後要先 run(100) (裡面主執行緒那顆備用計時器一定會補一拍) 再 skip,
 * 不然機器忙、Worker 那一拍還沒來就跳過去, 12 秒會從跳完才開始算。這樣記的時間最多晚 0.1 秒, 所以斷言都卡在 12 秒的前後 0.2~0.3 秒。
 * 假播放器的 onReady / 開播也是 setTimeout, 停住之後要走一下它們才會來。
 * (還留著的幾個 waitForTimeout 都是「多等一下確認沒有發生」: 機器忙只會讓它等得不夠久, 不會因此紅) */
async function freeze(page: Page) { await page.clock.pauseAt(Date.now() + 3600_000); }
const skip = (page: Page, ms: number) => page.clock.fastForward(ms);
const run = (page: Page, ms: number) => page.clock.runFor(ms);
/** 時間停著的時候等假播放器建好, 再走 0.1 秒: 它們的 onReady 來 (頁面照原本要去的那段開播)、看門狗記下第一拍 */
async function boot(page: Page, made = 2) {
  await expect.poll(async () => (await yt(page))?.made ?? 0).toBe(made);
  await run(page, 100);
}
// 這首歌會用到的影片: shorts, 加上補前奏 / 間奏 / 尾奏用的 (不在 shorts 裡的長片、錄音室版)
const segs = (page: Page) => page.evaluate(() => {
  const s = JSON.parse(document.querySelector<HTMLElement>('[data-flp]')!.dataset.song!);
  return [...s.shorts.map((x: { v: string }) => x.v), ...Object.keys(s.tl?.src ?? {})] as string[];
});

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

test('縮圖抓不到 (擋廣告 / 連不到 ytimg): 封面不留破圖示, 只剩底下的格子, 播放鈕照常', async ({ page }) => {
  await stub(page);
  await page.route(/ytimg\.com/, (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto(PAGE, { waitUntil: 'load' });
  await expect(page.locator('[data-cover]')).toBeVisible();
  await expect(page.locator('[data-cover] img')).toHaveCount(0);
  await expect(page.locator('[data-start]')).toContainText('播放');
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
  await freeze(page);
  await start.click();
  await expect(start).toHaveAttribute('aria-busy', 'true');
  await expect(start).toContainText('載入中');
  await skip(page, 29_500);
  expect(await start.innerText(), '還沒到 30 秒就放棄了').toContain('載入中');
  expect(await start.getAttribute('aria-busy')).toBe('true');
  await skip(page, 1000);
  await run(page, 100);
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
  // 兩支 onReady 都來了才能再碰頁面: 不用猜「等 1 秒應該夠」(機器忙的時候不夠, 一碰頁面點擊又變成沒過期), 聽假播放器印的那一行
  let n = 0;
  const bothReady = new Promise<void>((r) => page.on('console', (m) => { if (m.text() === '__yt:ready' && ++n === 2) r(); }));
  const seg = page.locator('.flp-seg:not(.gap)').nth(1);
  const i = await seg.getAttribute('data-i');
  await seg.click();
  const start = page.locator('[data-start]');
  await new Promise((r) => setTimeout(r, 6500));
  release();
  await bothReady;                                        // iframe_api 回來、兩支 onReady (這段也不能碰頁面)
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

// Mac 的 Safari: 兩支播放器都要在點擊的同步流程裡碰過才准有聲播放 → 載好一律請使用者再按一次 (那一下把兩支都解鎖)
test('Mac 的 Safari: 載好不自己開播, 顯示「再按一次播放」', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' });
  const page = await ctx.newPage();
  const net = await stub(page);
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await expect(start).toContainText('▶ 播放');
  expect(net.api(), '電腦照舊: 按了才載').toBe(0);
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(start).toContainText('再按一次播放');
  expect((await yt(page))!.loads).toEqual([]);
  await start.click();
  await expect(start).toBeHidden();
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  expect(net.api()).toBe(1);
  await ctx.close();
});

// iPhone、iPad: 開頁就先載, 載好了才給按, 按一下就播。載不到也要看得出來、能再試
for (const path of [PAGE, '/live/partial/nishina-one-room/'])
  test(`iPhone: 開頁先載播放器, 按一次就播 (${path})`, async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const page = await ctx.newPage();
    const net = await stub(page, 'abort');
    let go!: () => void;
    net.hold = new Promise<void>(r => { go = r; });
    await page.goto(path);
    const start = page.locator('[data-start]'), play = page.locator('[data-play]');
    await expect(start).toContainText('載入中');
    await expect(start).toBeDisabled();
    await expect(play).toBeDisabled();
    await expect(page.locator('.hall'), '還沒按播放, 廳不要先開演').not.toHaveAttribute('data-on');
    go();                                                  // 沒有網路: 馬上說, 按了重載
    await expect(start).toContainText('連不上 YouTube');
    net.mode = 'ok';
    await start.tap();
    await expect(start).toHaveText('▶ 播放');
    await expect(play).toBeEnabled();
    expect((await yt(page))!.loads, '沒按播放不會自己開播').toEqual([]);
    await start.tap();
    await expect(start).toBeHidden();
    await expect(page.locator('.flp-pl.on')).toHaveCount(1);
    expect((await yt(page))!.made).toBe(2);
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

// 控制列中間那顆: 以前按了之後 YouTube 還在載, 它照樣寫「▶ 播放」, 再按也沒有新反應 (鍵盤 / 報讀器不知道正在載)。
// 現在載入中是 aria-busy + 「載入中」, 載好 / 載不到都交回原本的流程; 換字的時候按鈕大小、位置都不能動
// (按的時候頁面會捲, 所以量的是在整頁裡的位置; 字型 / 縮圖剛到的時候版面還會動, 先等它停下來再量「按之前」)
const rect = (page: Page) => page.locator('[data-play]').evaluate((e) => { const r = e.getBoundingClientRect(); return [r.x + scrollX, r.y + scrollY, r.width, r.height]; });
const sameRect = (a: number[], b: number[], why: string) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${why}: [x, y, w, h] ${a} → ${b}`).toBeLessThan(0.5));
async function settled(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  let last = '';
  await expect.poll(async () => { const now = JSON.stringify(await page.locator('.flp-ctl button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [r.x + scrollX, r.y + scrollY, r.width, r.height]; }))); const same = now === last; last = now; return same; }, { intervals: [200] }).toBe(true);
}

test('控制列中間那顆: 載入中是 aria-busy +「載入中」, 再按不重複建; 載好就開播變「暫停」, 大小位置不動', async ({ page }) => {
  const net = await stub(page);
  let release!: () => void;
  net.hold = new Promise<void>((r) => { release = r; });
  await page.goto(PAGE);
  const play = page.locator('[data-play]'), start = page.locator('[data-start]');
  await expect(play).toHaveText('▶ 播放');
  await expect(play).not.toHaveAttribute('aria-busy', 'true');
  await settled(page);
  const before = await rect(page);
  await play.focus();
  await page.keyboard.press('Enter');
  await expect(play).toHaveAttribute('aria-busy', 'true');
  await expect(play).toHaveText('載入中');
  await expect(start).toHaveAttribute('aria-busy', 'true');
  await expect(start).not.toHaveAccessibleName(/_/);               // 閃的底線是裝飾, 不能被念成「…_」
  await expect(play).toHaveAccessibleName('載入中');               // 撐寬度那個看不到的字不能被報讀器念出來
  sameRect(before, await rect(page), '載入中');
  // 載入中再按 (滑鼠、鍵盤都試): 不會再抓 iframe_api、不會建播放器, 還是載入中
  await play.click();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(net.api()).toBe(1);
  expect((await yt(page))?.made ?? 0).toBe(0);
  await expect(play).toHaveAttribute('aria-busy', 'true');
  await expect(play).toHaveText('載入中');
  release();
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(play).not.toHaveAttribute('aria-busy', 'true');
  await expect(play).toHaveText('⏸ 暫停');
  await expect(start).toBeHidden();
  await expect(play).toHaveAccessibleName('⏸ 暫停');
  sameRect(before, await rect(page), '載好');
  const y = (await yt(page))!;
  expect(y.made).toBe(2);
  expect(y.loads.length).toBe(1);
  expect(net.api()).toBe(1);
  const box = (await play.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
});

test('控制列中間那顆: 載不到 (連不上) 之後拿掉 aria-busy、退回「▶ 播放」, 按它就是再試一次', async ({ page }) => {
  const net = await stub(page, 'abort');
  let release!: () => void;
  net.hold = new Promise<void>((r) => { release = r; });
  await page.goto(PAGE);
  const play = page.locator('[data-play]'), start = page.locator('[data-start]');
  await settled(page);
  const before = await rect(page);
  await play.click();
  await expect(play).toHaveAttribute('aria-busy', 'true');
  await expect(play).toHaveText('載入中');
  release();
  await expect(start).toContainText('再試一次');
  await expect(play).not.toHaveAttribute('aria-busy', 'true');
  await expect(play).toHaveText('▶ 播放');
  sameRect(before, await rect(page), '載不到');
  // 再試一次也一樣有載入中, 這次載好就開播
  net.mode = 'ok';
  net.hold = new Promise<void>((r) => { release = r; });
  await play.click();
  await expect(play).toHaveAttribute('aria-busy', 'true');
  await expect(play).toHaveText('載入中');
  release();
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(play).toHaveText('⏸ 暫停');
  await expect(play).not.toHaveAttribute('aria-busy', 'true');
  expect(net.api()).toBe(2);
});

test('控制列中間那顆: 播放器一直沒好, 30 秒放棄後也退回「▶ 播放」', async ({ page }) => {
  await stub(page, 'never');
  await page.clock.install();
  await page.goto(PAGE);
  const play = page.locator('[data-play]'), start = page.locator('[data-start]');
  await freeze(page);
  await play.click();
  await expect(play).toHaveAttribute('aria-busy', 'true');
  await expect(play).toHaveText('載入中');
  await skip(page, 30_500);
  await run(page, 100);
  await expect(start).toContainText('載太久');
  await expect(play).not.toHaveAttribute('aria-busy', 'true');
  await expect(play).toHaveText('▶ 播放');
});

// 窄的手機、N247i ワンセグ 裡的精簡版 (?embed=1, 按鈕不換行、左右只留 4px): 「載入中」跟「▶ 播放」換來換去, 三顆的寬度都不能跟著變
for (const [name, url, w, h] of [['320 寬手機', PAGE, 320, 640], ['ワンセグ 直的', `${PAGE}?embed=1`, 320, 568], ['ワンセグ 橫的', `${PAGE}?embed=1`, 640, 360]] as const) {
  test(`控制列中間那顆換成「載入中」時三顆都不跳 (${name})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await stub(page, 'never');
    await page.goto(url);
    const all = () => page.locator('.flp-ctl button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [r.x + scrollX, r.y + scrollY, r.width, r.height]; }));
    await settled(page);
    const before = await all();
    await page.locator('[data-play]').click();
    await expect(page.locator('[data-play]')).toHaveText('載入中');
    const during = await all();
    before.forEach((r, i) => sameRect(r, during[i], `第 ${i + 1} 顆`));
    expect(Math.min(during[1][2], during[1][3])).toBeGreaterThanOrEqual(24);
  });
}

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
  await freeze(page);
  await start.click();
  await boot(page);
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(start).toBeHidden();
  await skip(page, 31_000);
  await run(page, 100);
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
  await freeze(page);
  await start.click();
  await boot(page);                                       // 開播 (時間過了 0.1 秒)
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await skip(page, 8800);                                 // 開播後 8.9 秒: 早就過了 5 秒、影片還沒開始 (還在 -1)
  // 看當下 (時間停著, 不會等一下又變)
  expect(await start.isVisible(), '影片還在載就跳出「點一下繼續」').toBe(false);
  expect(await page.locator('[data-play]').innerText()).toContain('暫停');
  expect(await page.locator('[data-now]').innerText()).toBe('0:00');
  await skip(page, 600);                                  // 9.5 秒: 影片開始了
  await skip(page, 2000);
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
  await freeze(page);
  await start.click();
  await boot(page);                                       // 開播 (時間過了 0.1 秒)
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await skip(page, 11_700);                               // 開播後 11.8 秒
  expect(await start.isVisible(), '還沒到 12 秒就跳出「點一下繼續」').toBe(false);
  expect(await page.locator('[data-play]').innerText()).toContain('暫停');
  await skip(page, 500);                                  // 12.3 秒
  await expect(start).toBeVisible();
  await expect(start).toContainText('點一下繼續');
  await expect(page.locator('[data-play]')).toContainText('繼續');
});

// 播放器建了 (iframe 都放上去了) 但 onReady 一直沒來: 30 秒後「再試一次」要真的重來 —
// 以前看到「已經有播放器」就只是再等 30 秒, 按幾次都一樣
test('播放器建了但一直沒好: 「再試一次」會拆掉重建, 被拆掉那批晚到的 onReady 不算數', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytNoReady = true; });
  const net = await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]');
  await freeze(page);
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await expect(start).toContainText('載入中');
  await skip(page, 31_000);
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
  await skip(page, 1000);
  await run(page, 100);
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
  await freeze(page);
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await skip(page, 31_000);
  await expect(start).toContainText('再試一次');
  // 放棄之後那兩支才回 onReady
  await page.evaluate(() => { const r = (window as any).__yt.ready; r.shift()(); r.shift()(); });
  await skip(page, 1000);
  await run(page, 100);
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
  await freeze(page);
  await start.click();
  await expect(start).toHaveAttribute('aria-busy', 'true');
  await skip(page, 31_000);
  await expect(start).toContainText('再試一次');
  release();   // 放棄之後 iframe_api 才回來
  await expect.poll(() => page.evaluate(() => !!(window as any).YT?.Player)).toBe(true);
  await skip(page, 1000);
  await run(page, 100);
  expect((await yt(page))?.made ?? 0, '放棄之後不該再建播放器').toBe(0);
  await expect(page.locator('.flp-pl iframe')).toHaveCount(0);
  expect(await start.isVisible(), '「再試一次」不見了').toBe(true);
  await expect(start).toContainText('再試一次');
  await expect(play).not.toContainText('暫停');
  await expect(page.locator('.flp-pl.on')).toHaveCount(0);
  // 再試一次: YT.Player 已經在, 不用重抓 iframe_api, 直接建、直接播
  await start.click();
  await boot(page);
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
  await freeze(page);
  await start.click();
  await expect.poll(() => page.evaluate(() => !!(window as any).YT && !(window as any).YT.Player)).toBe(true);
  await skip(page, 31_000);
  await expect(start).toContainText('再試一次');
  await expect(page.locator('.flp-pl iframe')).toHaveCount(0);
  // 還是一樣: 再重試一次, 頁面上只留一支 iframe_api 的 <script>
  await start.click();
  await expect.poll(() => net.api()).toBe(2);
  await expect(apiScripts(page)).toHaveCount(1);
  await skip(page, 31_000);
  await expect(start).toContainText('再試一次');
  // 這次 widget 到了
  net.mode = 'ok';
  await start.click();
  await boot(page);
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
  await freeze(page);
  await start.click();
  await boot(page);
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
  await skip(page, 2000);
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
  await freeze(page);
  await start.click();
  await boot(page);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await emit(page, (await yt(page))!.by[0], 'onAutoplayBlocked');
  await expect(start).toContainText('點一下繼續');
  await play.click();
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  await skip(page, 2000);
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
  await freeze(page);
  await start.click();
  await boot(page);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await skip(page, 12_300);
  await expect(start).toBeVisible();
  await expect(start).toContainText('點一下繼續');
  await expect(play).toContainText('繼續');
  expect((await yt(page))!.loads.length).toBe(1);
  await start.click();
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  await run(page, 100);
  await skip(page, 2000);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00');
  // 已經在走了: 再過 13 秒也不會又被看門狗停下來、不會被當成壞的換掉
  await skip(page, 13_000);
  await run(page, 100);
  expect(await start.isVisible(), '在播了還跳出「點一下繼續」').toBe(false);
  expect(await play.innerText()).toContain('暫停');
  // 這 13 秒裡可能已經在預載下一段 (loads 會多), 所以看時間軸: 第一段還是原本那支, 沒被當成壞的排掉
  const first = (await yt(page))!.loads[0];
  expect(await page.locator('.flp-seg[data-i="0"]').getAttribute('data-v')).toBe(first);
});

// 點了「點一下繼續」還是不動: 不是瀏覽器擋, 是這支影片壞了 → 再等 12 秒就換別人拍的同一句, 不會一直叫使用者點
test('點了「點一下繼續」還是播不起來: 再過 12 秒把這支當壞的, 換另一支影片接著播', async ({ page }) => {
  await page.addInitScript(() => { (window as any).__ytStartMs = 1e9; (window as any).__ytStuck = true; });
  await stub(page);
  await page.clock.install();
  await page.goto(PAGE);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await freeze(page);
  await start.click();
  await boot(page);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await skip(page, 12_300);
  await expect(start).toContainText('點一下繼續');
  await start.click();
  await expect(start).toBeHidden();
  await run(page, 100);                                   // 看門狗記下點完的第一拍
  await skip(page, 11_700);                               // 點完 11.8 秒 (時間是停住的, 不會多算)
  expect((await yt(page))!.loads.length, '點完還沒到 12 秒就換影片').toBe(1);
  expect(await start.isVisible()).toBe(false);
  await skip(page, 500);                                  // 12.3 秒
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
  const again = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.flp-seg:not(.gap)')].map((e) => e.dataset.v));
  expect(again.length).toBeGreaterThan(0);
  expect(again.filter((v) => v === y.loads[0]), '壞掉的影片還排在時間軸上').toEqual([]);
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
  await freeze(page);
  await start.click();
  await boot(page);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  await emit(page, (await yt(page))!.by[0], 'onAutoplayBlocked');
  await expect(start).toContainText('點一下繼續');
  await start.click();
  await expect(start).toBeHidden();
  await skip(page, 2000);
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
  await freeze(page);
  await start.click();
  await expect(page.locator('.flp-pl iframe')).toHaveCount(2);
  await skip(page, 31_000);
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
  await run(page, 150);                                   // 假播放器 load 完 0.1 秒開始播
  await skip(page, 1500);
  await expect(page.locator('[data-now]')).not.toHaveText('0:00');
  // 舊的兩支這時候才報被擋 / 報錯
  for (const i of [0, 1]) { await emit(page, i, 'onAutoplayBlocked'); await emit(page, i, 'onError', 150); }
  await skip(page, 1000);
  await run(page, 100);
  expect(await start.isVisible(), '舊播放器的事件讓「點一下繼續」跳出來').toBe(false);
  expect(await play.innerText()).toContain('暫停');
  const y = (await yt(page))!;
  expect(y.loads.length, '舊播放器的 onError 讓新的這批換影片了').toBe(1);
  expect(y.dead, '用到已拆掉的播放器').toEqual([]);
  // 對照: 同樣的事件由新的這批正在播的那支發, 就真的會跳 (確定上面不是事件根本沒送到)
  await emit(page, by[0], 'onAutoplayBlocked');
  await expect(start).toContainText('點一下繼續');
});

/* ---------- 背景預載的下一段 (備用那支) 報錯 / 被擋 ----------
 * 這段快播完前 2.5 秒, 另一支播放器靜音載下一段、播起來就停回切入點等; 切點前一點點才對它按播放。
 * 時間整個停住, 用假播放器被叫過的動作 (__yt.calls) 認「開始預載了」「停好了」「被按播放了」, 不靠等幾秒 */
/** 正在播的那一段離切點還有幾秒 (時間軸格子的 --w 是這段多長, 假播放器記得它從第幾秒開始)。
 * i = 第幾段 (從 0 算), 預設第 1 段; 只能用在「一開播就是這段」的時候 (第一次 load 的就是它, 從它的切入點開始) */
const left = (page: Page, i = 0) => page.evaluate((i) => {
  const y = (window as any).__yt, len = parseFloat(document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.style.getPropertyValue('--w'));
  return y.from[0] + len - y.players[y.by[0]].target.getCurrentTime();
}, i);
/** 時間停著, 一次走 step ms, 走到 ok 為止 (最多 n 次) */
async function stepUntil(page: Page, ok: (y: NonNullable<Awaited<ReturnType<typeof yt>>>) => boolean, what: string, step = 100, n = 10) {
  for (let i = 0; i < n; i++) { if (ok((await yt(page))!)) return; await run(page, step); }
  expect(ok((await yt(page))!), `走了 ${step * n} ms 還沒等到: ${what}`).toBe(true);
}
/** 開播、走到下一段已經在備用那支預載好、停在切入點等 (離切點還有 2 秒左右); 回傳正在播的 / 備用的是第幾支 */
async function preloaded(page: Page) {
  await page.clock.install();
  await page.goto(PAGE);
  await freeze(page);
  await page.locator('[data-start]').click();
  await boot(page);
  await run(page, 150);                                   // 假播放器 load 完 0.1 秒開始播
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  const r = await left(page);
  expect(r, '第 1 段太短, 這個測試走不到預載').toBeGreaterThan(4);
  await skip(page, (r - 2.8) * 1000);                     // 離切點 2.8 秒: 還沒開始預載
  await run(page, 100);
  expect((await yt(page))!.loads.length, '還沒到切點前 2.5 秒就預載了').toBe(1);
  await stepUntil(page, (y) => y.loads.length === 2, '下一段開始預載');
  const y = (await yt(page))!, cur = y.by[0], spare = y.by[1];
  expect(spare, '下一段要載在備用那支').toBe(1 - cur);
  await stepUntil(page, (y) => y.calls.includes(`${spare}:seekTo`), '預載那支播起來、被停回切入點');
  expect(await left(page)).toBeGreaterThan(1.5);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  return { cur, spare };
}
// 時間軸第 i 格是哪支影片 (補的前奏 / 間奏沒有縮圖, 所以看 data-v 不看縮圖)
const vid = (page: Page, i: number) => page.locator(`.flp-seg[data-i="${i}"]`).getAttribute('data-v');

test('預載中的下一段報錯 (onError): 現在這段照播, 下一段馬上換別支重新預載, 到切點直接接上', async ({ page }) => {
  await stub(page);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  const { spare } = await preloaded(page);
  const badV = (await yt(page))!.loads[1];
  expect(await vid(page, 1), '預載的應該就是時間軸上的第 2 段').toBe(badV);
  await emit(page, spare, 'onError', 150);
  // 現在這段不受影響
  expect(await start.isVisible(), '預載那支報錯就把正在播的停下來').toBe(false);
  expect(await play.innerText()).toContain('暫停');
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  // 壞掉的那支從後面的時間軸排掉
  const after = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.flp-seg:not(.gap)')].map((e) => e.dataset.v));
  expect(after.filter((v) => v === badV), '壞掉的影片還排在時間軸上').toEqual([]);
  expect(await vid(page, 0)).toBe((await yt(page))!.loads[0]);   // 正在播的第 1 段沒被換掉
  // 不等切過去才發現: 馬上在備用那支重新預載換上來的那支
  await stepUntil(page, (y) => y.loads.length === 3, '換一支重新預載');
  let y = (await yt(page))!;
  expect(y.loads[2], '重新預載的還是壞掉那支').not.toBe(badV);
  expect(y.by[2]).toBe(spare);
  expect(await vid(page, 1)).toBe(y.loads[2]);
  expect(await segs(page)).toContain(y.loads[2]);
  // 過了切點: 接上的是換上來的那支, 不用再載一次, 也沒停下來
  await run(page, 300);
  await skip(page, (await left(page)) * 1000 + 500);
  await run(page, 100);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  const now = await page.locator('[data-now]').innerText();
  await skip(page, 2000);
  await run(page, 100);
  await expect(page.locator('[data-now]')).not.toHaveText(now);               // 換上來的那支真的在走
  y = (await yt(page))!;
  expect(y.loads.filter((v) => v === badV).length, '壞掉那支又被載了一次').toBe(1);
  expect(y.dead, '用到已拆掉的播放器').toEqual([]);
});

// 預載那支是靜音在背景載的, 還沒輪到它出聲: 這時候它報被擋不關現在這段的事
test('預載中的下一段報 onAutoplayBlocked (還沒輪到它出聲): 不會跳「點一下繼續」, 到切點照樣接上', async ({ page }) => {
  await stub(page);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  const { spare } = await preloaded(page);
  await emit(page, spare, 'onAutoplayBlocked');
  expect(await start.isVisible(), '還沒出聲的預載那支被擋就跳出「點一下繼續」').toBe(false);
  expect(await play.innerText()).toContain('暫停');
  await run(page, 100);
  expect(await start.isVisible()).toBe(false);
  const pre = (await yt(page))!.loads[1];
  await skip(page, (await left(page)) * 1000 + 500);
  await run(page, 100);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  const y = (await yt(page))!;
  expect(y.loads.slice(0, 2), '預載好的那支被丟掉重載了').toEqual([y.loads[0], pre]);
  expect(y.loads.filter((v) => v === pre).length).toBe(1);
  expect(await vid(page, 1)).toBe(pre);
});

// 切點前對預載那支按了播放、瀏覽器不准它出聲 (Safari: 這支沒在點擊裡碰過): 不能悶著頭切過去變成沒聲音, 要停下來請使用者點
test('切點前對預載那支按了播放卻被擋 (onAutoplayBlocked): 停下來出「點一下繼續」, 點了從下一段接著播', async ({ page }) => {
  await stub(page);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  const { spare } = await preloaded(page);
  // 從現在起假播放器的 playVideo() 沒有用 (被擋就是這樣: 叫了不會動)
  await page.evaluate(() => { (window as any).__ytStuck = true; });
  await skip(page, ((await left(page)) - 0.4) * 1000);    // 離切點 0.4 秒: 還沒按 (最早切點前 0.18 秒才按)
  await run(page, 50);
  expect((await yt(page))!.calls, '太早就對預載那支按播放').not.toContain(`${spare}:playVideo`);
  await stepUntil(page, (y) => y.calls.includes(`${spare}:playVideo`), '對預載那支按播放', 20, 30);
  expect(await left(page), '按播放的時候應該還沒過切點').toBeGreaterThan(0);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  expect(await start.isVisible()).toBe(false);
  await emit(page, spare, 'onAutoplayBlocked');
  await expect(start).toBeVisible();
  await expect(start).toContainText('點一下繼續');
  await expect(play).toContainText('繼續');
  await run(page, 100);
  await skip(page, 1000);                                  // 停著的時候時間過了也不會自己切到下一段
  await run(page, 100);
  expect(await start.isVisible()).toBe(true);
  expect(await page.locator('.flp-seg.cur').getAttribute('data-i')).toBe('0');
  // 點了 (這一下點擊裡播放器就解鎖了): 接到下一段, 用的是原本預載好的那支, 不用重載
  await page.evaluate(() => { (window as any).__ytStuck = false; });
  await start.click();
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  await run(page, 100);
  await skip(page, 1000);
  await run(page, 100);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
  const now = await page.locator('[data-now]').innerText();
  await skip(page, 2000);
  await run(page, 100);
  await expect(page.locator('[data-now]')).not.toHaveText(now);
  expect(await start.isVisible(), '接上之後又跳出「點一下繼續」').toBe(false);
  const y = (await yt(page))!;
  expect(y.loads.length, '預載好的那支被丟掉重載了').toBe(2);
  expect(y.dead, '用到已拆掉的播放器').toEqual([]);
});

/* ---------- 預載的下一段從頭到尾沒播起來 (N101) ----------
 * 上面幾條的預載那支都有播起來、停回切入點等。這裡是它在背景靜音載的時候就被瀏覽器擋了 (onAutoplayBlocked 那時候就來了,
 * 還沒輪到它出聲所以當下不理它), 之後一直停在 -1。到了切點切過去, 畫面上是一支不會動的播放器, 沒有聲音。
 * 假播放器: __ytStartMs = 1e9 → load 之後一直停在 -1; __ytStuck → 程式自己叫的 playVideo() 也沒有用 (要使用者那一下點擊才會動) */
const nowMs = (page: Page) => page.evaluate(() => performance.now());
/** 開播、走到離切點 2.8 秒 (還沒預載), 之後載進來的影片照 startMs 才開播; 再走到下一段開始預載。回傳備用那支是第幾支。
 * i = 從第幾段開播 (從 0 算; 不是 0 就直接點時間軸上那一格開播) */
async function preloading(page: Page, startMs: number, i = 0) {
  await page.clock.install();
  await page.goto(PAGE);
  await freeze(page);
  await page.locator(i ? `.flp-seg[data-i="${i}"]` : '[data-start]').click();
  await boot(page);
  await run(page, 150);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', String(i));
  const r = await left(page, i);
  expect(r, `第 ${i + 1} 段太短, 這個測試走不到預載`).toBeGreaterThan(4);
  await skip(page, (r - 2.8) * 1000);
  await run(page, 100);
  expect((await yt(page))!.loads.length, '還沒到切點前 2.5 秒就預載了').toBe(1);
  await page.evaluate((ms) => { (window as any).__ytStartMs = ms; }, startMs);
  await stepUntil(page, (y) => y.loads.length === 2, '下一段開始預載');
  const y = (await yt(page))!;
  expect(y.by[1], '下一段要載在備用那支').toBe(1 - y.by[0]);
  return y.by[1];
}
/** 從現在一次走 250 ms (假時鐘), 走到「點一下繼續」出來或超過 max 秒; 回傳出來的時候離 cutAt (頁面時間, ms) 幾秒, 沒出來就是 null */
async function promptAfter(page: Page, cutAt: number, max: number) {
  const start = page.locator('[data-start]');
  for (;;) {
    if (await start.isVisible()) return ((await nowMs(page)) - cutAt) / 1000;
    if ((await nowMs(page)) - cutAt > max * 1000) return null;
    await skip(page, 200);
    await run(page, 50);
  }
}

test('預載的下一段在背景就被擋 (onAutoplayBlocked)、一直沒播起來: 過了切點 1 秒內就出「點一下繼續」, 不用等 12 秒, 點了接著播', async ({ page }) => {
  await stub(page);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  const spare = await preloading(page, 1e9);
  await page.evaluate(() => { (window as any).__ytStuck = true; });
  await run(page, 100);
  await emit(page, spare, 'onAutoplayBlocked');           // 靜音預載就被擋: 這時候現在這段還在播, 不該打斷它
  expect(await start.isVisible(), '現在這段還沒播完就被停下來').toBe(false);
  expect(await play.innerText()).toContain('暫停');
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  const cutAt = (await nowMs(page)) + (await left(page)) * 1000;
  // 切點前 0.3 秒: 還在播第 1 段, 沒有提早停
  await skip(page, (await left(page)) * 1000 - 300);
  await run(page, 50);
  expect(await start.isVisible(), '還沒到切點就停下來').toBe(false);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
  const sec = await promptAfter(page, cutAt, 15);
  test.info().annotations.push({ type: '切點後幾秒出「點一下繼續」', description: sec == null ? '15 秒內沒出' : sec.toFixed(2) });
  console.log(`[N101] 預載被擋: 切點後 ${sec == null ? '15 秒內沒出' : sec.toFixed(2) + ' 秒出'}「點一下繼續」`);
  expect(sec, '過了切點 15 秒都沒有「點一下繼續」').not.toBeNull();
  expect(sec!, '切點後幾秒才出「點一下繼續」').toBeLessThanOrEqual(1);
  await expect(start).toContainText('點一下繼續');
  await expect(play).toContainText('繼續');
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
  // 點了: 用原本預載的那支接著播第 2 段, 不重載、沒被當成壞的換掉
  const pre = (await yt(page))!.loads[1];
  await page.evaluate(() => { (window as any).__ytStuck = false; });
  await start.click();
  await expect(start).toBeHidden();
  await expect(play).toContainText('暫停');
  await run(page, 100);
  const now = await page.locator('[data-now]').innerText();
  await skip(page, 2000);
  await run(page, 100);
  await expect(page.locator('[data-now]')).not.toHaveText(now);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
  expect(await start.isVisible(), '接上之後又跳出「點一下繼續」').toBe(false);
  const y = (await yt(page))!;
  expect(y.loads, '預載的那支被丟掉重載 / 換成別支').toEqual([y.loads[0], pre]);
  expect(await vid(page, 1)).toBe(pre);
  expect(y.dead, '用到已拆掉的播放器').toEqual([]);
});

// 對照: 沒被擋、只是載得慢 (過了切點才播起來) 的預載不能被當成被擋 — 不出「點一下繼續」, 它一好就自己接上
test('預載的下一段只是載得慢 (切點過後才播起來, 沒報被擋): 不會跳「點一下繼續」, 好了自己接上', async ({ page }) => {
  await stub(page);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  await preloading(page, 4000);                           // 切點前 2.5 秒開始載, 4 秒後才開播 = 切點後 1.5 秒左右 (已經切過去在等它了)
  await page.evaluate(() => { (window as any).__ytStuck = true; });   // 還沒載好的時候叫 playVideo() 沒有用, 它載好才自己開播
  const cutAt = (await nowMs(page)) + (await left(page)) * 1000;
  const sec = await promptAfter(page, cutAt, 2.5);
  expect(sec, '只是載得慢就跳出「點一下繼續」').toBeNull();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
  await expect(play).toContainText('暫停');
  const now = await page.locator('[data-now]').innerText();
  await skip(page, 2000);
  await run(page, 100);
  await expect(page.locator('[data-now]')).not.toHaveText(now);
  expect(await start.isVisible()).toBe(false);
  expect((await yt(page))!.loads.length, '慢的那支被丟掉重載了').toBe(2);
});

// 對照: 預載被擋但瀏覽器沒有報 onAutoplayBlocked (只是一直停在 -1) — 這跟慢網路分不出來, 照舊靠看門狗等 12 秒。
// 量一下實際是切點後幾秒, 記下來 (不是要它變快, 是不要有人以為這條也在 1 秒內)
test('預載的下一段一直沒播起來、也沒報被擋: 照舊由看門狗在切過去 12 秒後出「點一下繼續」', async ({ page }) => {
  await stub(page);
  const start = page.locator('[data-start]');
  await preloading(page, 1e9);
  await page.evaluate(() => { (window as any).__ytStuck = true; });
  const cutAt = (await nowMs(page)) + (await left(page)) * 1000;
  const sec = await promptAfter(page, cutAt, 16);
  console.log(`[N101] 預載沒動也沒報被擋: 切點後 ${sec == null ? '16 秒內沒出' : sec.toFixed(2) + ' 秒出'}「點一下繼續」`);
  expect(sec, '16 秒內都沒有「點一下繼續」').not.toBeNull();
  expect(sec!).toBeGreaterThan(11.5);
  // 12 秒 (看門狗) + 看門狗記位置最多晚 0.1 秒 + 量的時候一步 0.25 秒。這一段 end = safe, 沒有多播等它 (HOLD) 的空間, 所以不用再加 1.2 秒
  expect(sec!).toBeLessThan(13);
  await expect(start).toContainText('點一下繼續');
});

/* ---------- 預載被擋之後, 是使用者自己點過去的 (N101) ----------
 * 上面第一條是計時器到切點自己切過去: 沒有人點, playVideo() 沒用, 所以馬上出提示。
 * 使用者自己點過去的不一樣: 那一下點擊裡的 playVideo() 瀏覽器會放行 (假播放器: __ytStuck 沒開 = playVideo() 有用), 不該再叫他點第二次。
 * 沒報被擋的那組是對照 (本來就不會出提示) */
for (const blocked of [false, true]) {
  test(`預載中 (還沒播起來)${blocked ? '報了被擋' : '沒報被擋'}, 使用者自己按「下一段」: 那一下點擊裡就播得起來, 不該再出「點一下繼續」`, async ({ page }) => {
    await stub(page);
    const start = page.locator('[data-start]'), play = page.locator('[data-play]');
    const spare = await preloading(page, 1e9);
    await run(page, 100);
    if (blocked) await emit(page, spare, 'onAutoplayBlocked');
    await page.locator('[data-next]').click();              // 使用者的點擊: 裡面的 playVideo() 有用 (__ytStuck 沒開)
    await run(page, 100);
    await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
    expect(await start.isVisible(), '使用者才剛點過, 又跳「點一下繼續」要他再點一次').toBe(false);
    await expect(play).toContainText('暫停');
    const now = await page.locator('[data-now]').innerText();
    await skip(page, 2000);
    await run(page, 100);
    await expect(page.locator('[data-now]')).not.toHaveText(now);
    expect((await yt(page))!.loads.length).toBe(2);
  });

  test(`預載中${blocked ? '報了被擋' : '沒報被擋'}, 切點前 0.3 秒暫停再按繼續 (直接接下一段): 不該再出「點一下繼續」`, async ({ page }) => {
    await stub(page);
    const start = page.locator('[data-start]'), play = page.locator('[data-play]');
    const spare = await preloading(page, 1e9);
    await run(page, 100);
    if (blocked) await emit(page, spare, 'onAutoplayBlocked');
    await skip(page, (await left(page)) * 1000 - 300);
    await run(page, 30);
    await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '0');
    await play.click();
    await expect(play).toContainText('繼續');
    await run(page, 100);
    await play.click();
    await run(page, 100);
    await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
    expect(await start.isVisible(), '使用者才剛按繼續, 又跳「點一下繼續」').toBe(false);
    await expect(play).toContainText('暫停');
  });
}

// 被擋的旗標只管「到現在都沒播起來」的預載: 報了被擋、後來其實播起來停好了的, 要照常接 (不能因為報過一次就硬跳提示)
test('預載先報被擋、1.5 秒後其實播起來停好了: 照常接上, 不出「點一下繼續」, 不重載', async ({ page }) => {
  await stub(page);
  const start = page.locator('[data-start]'), play = page.locator('[data-play]');
  const spare = await preloading(page, 1500);
  await run(page, 100);
  await emit(page, spare, 'onAutoplayBlocked');
  await stepUntil(page, (y) => y.calls.includes(`${spare}:seekTo`), '預載那支後來播起來、被停回切入點', 100, 20);
  expect(await left(page)).toBeGreaterThan(0.5);
  const cutAt = (await nowMs(page)) + (await left(page)) * 1000;
  const sec = await promptAfter(page, cutAt, 3);
  expect(sec, '後來有播起來的預載還是跳「點一下繼續」').toBeNull();
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '1');
  await expect(play).toContainText('暫停');
  const y = (await yt(page))!;
  expect(y.calls.filter((c) => c === `${spare}:playVideo`).length, '沒走「停好 → 切點前按播放」那條路').toBe(1);
  expect(y.loads.length).toBe(2);
  expect(await start.isVisible()).toBe(false);
});

// 下一段還沒準備好的時候, 這段平常會多播一點等它 (最多到 safe / end + 1.2 秒)。報了被擋的等也不會來, 所以在 end 就切、馬上出提示。
// 第 1、2 段 end = safe, 本來就沒有多播的空間, 量不出差別; 要在 safe 比 end 晚的段上量 → 從第 3 段開播 (end 30.04 / safe 31.5), 看它換第 4 段
test('預載被擋、這段後面還有多播的空間 (safe 比 end 晚): 在 end 就切過去出「點一下繼續」, 不多播 1.2 秒等它', async ({ page }) => {
  await stub(page);
  const start = page.locator('[data-start]');
  const spare = await preloading(page, 1e9, 2);
  await page.evaluate(() => { (window as any).__ytStuck = true; });
  await run(page, 100);
  await emit(page, spare, 'onAutoplayBlocked');
  expect(await start.isVisible(), '現在這段還沒播完就被停下來').toBe(false);
  const cutAt = (await nowMs(page)) + (await left(page, 2)) * 1000;
  await skip(page, (await left(page, 2)) * 1000 - 300);
  await run(page, 50);
  expect(await start.isVisible(), '還沒到切點就停下來').toBe(false);
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '2');
  const sec = await promptAfter(page, cutAt, 15);
  console.log(`[N101] 預載被擋 (第 3 段, 有多播空間): 切點後 ${sec == null ? '15 秒內沒出' : sec.toFixed(2) + ' 秒出'}「點一下繼續」`);
  expect(sec, '過了切點 15 秒都沒有「點一下繼續」').not.toBeNull();
  expect(sec!, '多播了才切 (多播的話是 1.2 秒左右)').toBeLessThanOrEqual(0.6);   // 量的時候一步 0.25 秒
  await expect(page.locator('.flp-seg.cur')).toHaveAttribute('data-i', '3');
  await expect(start).toContainText('點一下繼續');
});
