import { test, expect } from '@playwright/test';

// 完整 Live 的兩支 YouTube 播放器 (輪流接力): iframe title 本來兩支都是「YouTube video player」, 報讀器分不出來。
// 各自要有不一樣、看得懂的名字; 沒在畫面上的那支 inert (報讀器、Tab 都跳過)。
const PAGE = '/live/full/nishina-1999/';

// 假的 IFrame API: 跟真的一樣把 div 換成 title="YouTube video player" 的 iframe, 再非同步叫 onReady
// (真的之後每次換影片還會把 title 改成影片名稱, 下面用 setAttribute 模擬)
const FAKE_YT = `window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); f.title = 'YouTube video player'; f.src = 'about:blank'; el.replaceWith(f);
  for (const m of ['loadVideoById', 'seekTo', 'pauseVideo', 'playVideo', 'mute', 'unMute', 'setVolume']) this[m] = () => {};
  this.getPlayerState = () => -1; this.getCurrentTime = () => 0; this.getDuration = () => 0; this.getIframe = () => f;
  setTimeout(() => o.events.onReady({ target: this }));
} }; window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;

test('兩支播放器的 iframe title 不一樣、帶歌名, 沒在播的那支 inert', async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    if (route.request().url().startsWith('https://www.youtube.com/iframe_api'))
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_YT });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto(PAGE);
  const frames = page.locator('.flp-pl iframe');
  // 播放器按了才載 (見 full-live-lazy.spec.ts): 還沒按播放沒有 iframe, 兩支都不在畫面上
  await expect(frames).toHaveCount(0);
  expect(await page.locator('.flp-pl').evaluateAll((els) => els.map((e) => (e as HTMLElement).inert))).toEqual([true, true]);
  await page.locator('[data-start]').click();
  await expect(frames).toHaveCount(2);
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  await expect(frames.first()).not.toHaveAttribute('title', 'YouTube video player');
  const titles = await frames.evaluateAll((fs) => fs.map((f) => f.getAttribute('title') ?? ''));
  const song = await page.locator('h1').innerText();
  expect(new Set(titles).size).toBe(2);
  for (const t of titles) expect(t).toContain(song.trim());
  // 真的 widget API 換影片時會把 title 改成影片名稱: 要被設回來
  await frames.first().evaluate((f) => f.setAttribute('title', 'some short title'));
  await expect(frames.first()).toHaveAttribute('title', titles[0]);
  // 開播之後: 只有畫面上那支不是 inert
  const st = await page.locator('.flp-pl').evaluateAll((els) => els.map((e) => [e.classList.contains('on'), (e as HTMLElement).inert]));
  for (const [on, inert] of st) expect(inert).toBe(!on);
});

test('播放中: 只有畫面上那支不是 inert', async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto(PAGE + '?mock=1');
  await page.locator('[data-start]').click();
  await expect(page.locator('.flp-pl.on')).toHaveCount(1);
  const st = await page.locator('.flp-pl').evaluateAll((els) => els.map((e) => [e.classList.contains('on'), (e as HTMLElement).inert]));
  for (const [on, inert] of st) expect(inert).toBe(!on);
});
