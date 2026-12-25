import { test, expect, webkit } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { liveLines, partialSongs, playable } from '../src/lib/partialLive';

// iPhone 的瀏覽器 (WebKit) 手指點窗: 第一下看是哪一句, 第二下才去。電腦上沒裝 WebKit 就跳過 (npx playwright install webkit)
const json = (f: string) => JSON.parse(readFileSync(f, 'utf-8'));
const songs = partialSongs(json('src/data/full_live.json').songs, json('src/data/partial_live.json').songs).filter(s => liveLines(s).some(Boolean));
const cells = json('src/data/street.json') as Record<string, { cells: number[][] }>;

test.use({ browserName: 'webkit' });
test.skip(() => !existsSync(webkit.executablePath()), '沒有裝 WebKit');

for (const play of [false, true]) test(`手機 WebKit: 點${play ? '播放頁上' : '街上'}的窗, 第一下出現那一句, 第二下才${play ? '播' : '去'}`, async ({ page, isMobile }) => {
  const s = songs.find(x => playable(x) === play);
  test.skip(!isMobile || !s, '手機');
  await page.route('**/*', r => /^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort('blockedbyclient'));
  await page.goto(play ? `/live/partial/${s!.id}/?mock=1` : '/live/full/');
  const i = liveLines(s!).indexOf(true), url = page.url();
  const [x, y] = await page.evaluate(([id, [x, y, w, h]]) => {
    const v = document.querySelector<HTMLElement>('.st-view')!, b = document.querySelector<HTMLElement>(`[data-id="${id}"] .st-b`)!;
    b.scrollIntoView({ block: 'center', behavior: 'instant' });
    v.scrollLeft += b.getBoundingClientRect().left + x + w / 2 - v.getBoundingClientRect().left - v.clientWidth / 2;
    const r = b.getBoundingClientRect(); return [r.left + x + w / 2, r.top + y + h / 2];
  }, [s!.id, cells[s!.id].cells[i]] as const);
  // 播放頁: 窗跟播放器說從第幾句開始 (播放器自己在 iPhone 上可能還要再按一次播放, 不在這裡測)
  await page.evaluate(() => document.querySelector('[data-flp]')?.addEventListener('flp:goto', e => { (window as any).__goto = (e as CustomEvent).detail; }));
  const goto = () => page.evaluate(() => (window as any).__goto);
  await page.waitForTimeout(300);
  await page.touchscreen.tap(x, y);
  await expect(page.locator('.st-tip span').first()).toHaveText(s!.lines[i].ja);
  await page.waitForTimeout(400);
  expect(page.url()).toBe(url);
  if (play) expect(await goto()).toBeUndefined();
  await page.touchscreen.tap(x, y);
  if (play) await expect.poll(goto).toBe(i);
  else await expect(page).toHaveURL(new RegExp(`/translations/${s!.id}/#L${i + 1}$`));
});
