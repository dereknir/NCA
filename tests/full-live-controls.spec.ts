import { test, expect, type Page } from '@playwright/test';

// 完整 Live 舞台底下的音量 / 靜音 / YT 連結, 舞台上面那條 OSD 的編號,
// 跟「使用者直接在 YouTube 播放器上按」(暫停 / 播放 / 靜音) 時這一頁怎麼跟著。
// 用假播放器 (?mock=1): probe() 讀得到每支播放器實際的音量; 點進播放器 = 焦點落在正在畫面上的那支。
const PAGE = '/live/full/nishina-1999/';
type Probe = { v: string; t: number; on: boolean; vol: number };
type State = { k: number; act: number; paused: boolean };
const mock = <T>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([f, a]) => (window as any).__flpMock[f as string](...(a as unknown[])), [fn, args] as const) as Promise<T>;
const state = (page: Page) => mock<State>(page, 'state');
// 正在出聲的每一支, 使用者調的音量是多少 (1 = 全開, 0.5 = 一半)。每一段另外乘了自己的 gain (不同影片調到一樣大聲,
// 見 full-live-volume.spec.ts), 這裡把它除回去: 播放器收到的是 0〜100 的整數, 所以找是哪一格算出同一個整數; 對不上任何一格就照實回報
const vols = (page: Page) => page.evaluate(() => {
  const m = (window as any).__flpMock, segs = m.segs() as { gap?: boolean; v: string; gain?: number }[];
  return (m.probe() as { v: string; on: boolean; vol: number }[]).filter((x) => x.on).map((x) => {
    const g = segs.find((s) => !s.gap && s.v === x.v)?.gain ?? 1, got = Math.round(x.vol * 100);
    for (let step = 0; step <= 10; step++) if (Math.round(100 * g * step / 10) === got) return step / 10;
    return +x.vol.toFixed(2);
  });
});

async function open(page: Page) {
  await page.route('**/*', (route) => route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient'));
  await page.goto(`${PAGE}?mock=1`);
}
/** 開播, 跳到第一段有唱歌的 (補的前奏後面那段), 等它出聲 */
async function playFirstSung(page: Page) {
  await page.locator('[data-start]').click();
  const i = await page.evaluate(() => (window as any).__flpMock.segs().findIndex((s: any) => !s.gap && !s.fill));
  await page.locator(`.flp-seg[data-i="${i}"]`).click();
  await expect.poll(async () => (await state(page)).k).toBe(i);
  await expect.poll(() => vols(page)).toEqual([1]);
  return i;
}

test.beforeEach(async ({ page }) => {
  // 每個測試從預設音量開始; 只在這個分頁第一次載入時清 (重新整理不清, 才測得到「記得」)
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem('flp-test')) return;
      sessionStorage.setItem('flp-test', '1'); localStorage.removeItem('flp-vol'); localStorage.removeItem('flp-mute');
    } catch (e) {}
  });
});

test('上面那條: CAM 編號跟「第幾段 / 總段數」只數有唱歌的段落, 補的前奏寫 INTRO', async ({ page }) => {
  await open(page);
  const segs = await page.evaluate(() => (window as any).__flpMock.segs() as { gap?: boolean; fill?: string; live: boolean }[]);
  const total = segs.filter((s) => s.gap || !s.fill).length;
  await expect(page.locator('[data-osd-r]')).toHaveText(`— / ${total}`);
  await page.locator('[data-start]').click();
  if (segs[0].fill === 'intro') {
    await expect(page.locator('[data-osd-c]')).toHaveText('INTRO');
    await expect(page.locator('[data-osd-r]')).toHaveText(`— / ${total}`);
  }
  const i = segs.findIndex((s) => !s.gap && !s.fill);
  await page.locator(`.flp-seg[data-i="${i}"]`).click();
  if (segs[i].live) await expect(page.locator('[data-osd-c]')).toHaveText('CAM 01');
  await expect(page.locator('[data-osd-r]')).toHaveText(`1 / ${total}`);
  // 影片名稱不疊在影片上, 也沒有另外一條 (Shorts 的播放器自己會顯示)
  await expect(page.locator('[data-cap]')).toHaveCount(0);
});

test('只有正在畫面上的那支播放器點得到', async ({ page }) => {
  await open(page);
  await playFirstSung(page);
  expect(await page.locator('.flp-pl').evaluateAll((els) => els.map((e) => [e.classList.contains('on'), getComputedStyle(e).pointerEvents])))
    .toEqual(expect.arrayContaining([[true, 'auto'], [false, 'none']]));
});

test('音量格: 方向鍵 / 點 / 記住; 換段 (自己接過去) 也照這個音量', async ({ page }) => {
  await open(page);
  await playFirstSung(page);
  const vol = page.locator('[data-vol]');
  await vol.focus();
  for (let n = 0; n < 5; n++) await page.keyboard.press('ArrowLeft');
  await expect(vol).toHaveAttribute('aria-valuenow', '50');
  await expect(page.locator('.flp-vol i.on')).toHaveCount(5);
  await expect.poll(() => vols(page)).toEqual([0.5]);
  // 點最右邊那格 = 100%, 再按 Home = 0
  const box = (await page.locator('.flp-vol > span').boundingBox())!;
  await page.mouse.click(box.x + box.width - 2, box.y + box.height / 2);
  await expect.poll(() => vols(page)).toEqual([1]);
  await vol.focus();
  await page.keyboard.press('Home');
  await expect.poll(() => vols(page)).toEqual([0]);
  await page.keyboard.press('End');
  for (let n = 0; n < 5; n++) await page.keyboard.press('ArrowLeft');
  // 讓它自己接到下一段: 新的那支也是 50%
  const k0 = (await state(page)).k;
  await expect.poll(async () => (await state(page)).k, { timeout: 60000 }).toBeGreaterThan(k0);
  await expect.poll(() => vols(page)).toEqual([0.5]);
  await page.reload();
  await expect(page.locator('[data-vol]')).toHaveAttribute('aria-valuenow', '50');
});

test('靜音鈕: 正在播的跟之後換上來的都沒聲音, 取消後回來; 重新整理還記得', async ({ page }) => {
  await open(page);
  await playFirstSung(page);
  const mute = page.locator('[data-mute]');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => vols(page)).toEqual([0]);
  await page.locator('[data-next]').click();
  await expect.poll(async () => (await vols(page)).length).toBe(1);
  await expect.poll(() => vols(page)).toEqual([0]);
  await page.reload();
  await expect(page.locator('[data-mute]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-mute]').click();
  await expect(page.locator('[data-mute]')).toHaveAttribute('aria-pressed', 'false');
});

test('在 YouTube 播放器上按暫停 / 播放: 跟著停、跟著繼續, 不跳「點一下繼續」', async ({ page }) => {
  await open(page);
  await playFirstSung(page);
  await page.locator('.flp-pl.on > div').focus();                     // 點進播放器
  await mock(page, 'ytPause');
  await expect.poll(async () => (await state(page)).paused).toBe(true);
  await expect(page.locator('[data-play]')).toHaveText('▶ 繼續');
  await page.waitForTimeout(2000);                                    // 系統暫停的話 1.5 秒會跳「點一下繼續」, 這裡不該
  await expect(page.locator('[data-start]')).toBeHidden();
  await expect.poll(() => vols(page)).toEqual([]);
  await mock(page, 'ytPlay');                                         // 在播放器上再按播放
  await expect.poll(async () => (await state(page)).paused).toBe(false);
  await expect(page.locator('[data-play]')).toHaveText('⏸ 暫停');
  const t0 = (await mock<Probe[]>(page, 'probe')).find((x) => x.on)!.t;
  await page.waitForTimeout(800);
  expect((await mock<Probe[]>(page, 'probe')).find((x) => x.on)!.t, '按了播放卻又被停掉').toBeGreaterThan(t0 + 0.3);
});

test('不是在播放器上按的暫停 (系統 / 媒體鍵): 照舊 1.5 秒後請使用者點一下', async ({ page }) => {
  await open(page);
  await playFirstSung(page);
  await page.locator('[data-vol]').focus();                           // 焦點不在播放器裡
  await mock(page, 'sysPause');
  await expect(page.locator('[data-start]')).toBeVisible({ timeout: 5000 });
  await expect(page.locator('[data-start]')).toContainText('點一下繼續');
});

test('在 YouTube 播放器上按靜音: 這邊的靜音鈕跟著變, 換段也靜音; 在播放器上取消也同步回來', async ({ page }) => {
  await open(page);
  await playFirstSung(page);
  await page.waitForTimeout(1000);                                    // 剛開播時這邊才動過靜音, 那一陣子不同步 (見 heardAt)
  await page.locator('.flp-pl.on > div').focus();
  await mock(page, 'ytMute', true);
  await expect(page.locator('[data-mute]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-next]').click();
  await expect.poll(async () => (await vols(page)).length).toBe(1);
  await expect.poll(() => vols(page)).toEqual([0]);
  await page.waitForTimeout(1000);
  await page.locator('.flp-pl.on > div').focus();
  await mock(page, 'ytMute', false);
  await expect(page.locator('[data-mute]')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => vols(page)).toEqual([1]);
});

test('在 YouTube 播放器上先暫停、再按靜音、再播放: 繼續播的時候還是靜音', async ({ page }) => {
  await open(page);
  await playFirstSung(page);
  await page.waitForTimeout(1000);
  await page.locator('.flp-pl.on > div').focus();
  await mock(page, 'ytPause');
  await expect.poll(async () => (await state(page)).paused).toBe(true);
  await mock(page, 'ytMute', true);
  await expect(page.locator('[data-mute]')).toHaveAttribute('aria-pressed', 'true');
  await mock(page, 'ytPlay');
  await expect.poll(async () => (await state(page)).paused).toBe(false);
  await page.waitForTimeout(800);
  await expect(page.locator('[data-mute]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => vols(page)).toEqual([0]);
});

test('YT 連結: 開正在播的那支, 這邊先暫停', async ({ page, context }) => {
  await open(page);
  await context.route('**/www.youtube.com/**', (route) => route.abort());   // 新分頁不要真的去 YouTube
  await playFirstSung(page);
  const { k } = await state(page);
  const v = await page.evaluate((n) => (window as any).__flpMock.segs()[n].v, k);
  const [tab] = await Promise.all([context.waitForEvent('page'), page.locator('[data-yt]').click()]);
  await expect(page.locator('[data-yt]')).toHaveAttribute('href', new RegExp(v));
  await expect.poll(async () => (await state(page)).paused).toBe(true);
  await tab.close();
});
