import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { FLSong } from '../src/lib/fullLive';
import { partialPlan, partialSongs, partialSummary, planOf, playable, segDur, type PLReal, type PLSong } from '../src/lib/partialLive';

// 留席裡現場比錄音室版慢很多的歌: 錄音室版的段落放慢播 (partial_live.json 的 rate), 現場一律原速。
// 影片的秒數和實際的秒數不一樣快, 換段、重疊、淡入淡出、時間軸都要照那一段的倍速換算。
// 用假播放器 (?mock=1, 照真的 YouTube 播放器的行為變速)。頁面的時間由這裡管: 計時器照順序一個接一個叫, 不等真的時間,
// 一首歌從頭播到尾只要幾秒, 機器忙不忙結果都一樣。
const J = (f: string) => JSON.parse(readFileSync(f, 'utf-8'));
const extra = J('src/data/partial_live.json').songs as Record<string, { rate?: number }>;
const songs = partialSongs(J('src/data/full_live.json').songs as FLSong[], extra as never).filter(playable);
const slow = songs.filter(s => s.rate), rest = songs.filter(s => !s.rate);
const plan = (s: PLSong) => planOf(s) as PLReal[];
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** 開播放頁, 時間停在那裡, 之後由 run 往前撥 */
async function open(page: Page, s: PLSong, q = '') {
  await page.route('**/*', r => /^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort('blockedbyclient'));
  await page.addInitScript(() => {
    const w = window as any, timers = new Map<number, { at: number; f: () => void; every?: number }>();
    let now = 0, id = 0;
    const add = (f: any, ms = 0, repeat = false, a: unknown[] = []) => { const d = Math.max(1, +ms || 0); timers.set(++id, { at: now + d, f: () => f(...a), every: repeat ? d : undefined }); return id; };
    performance.now = () => now;
    w.setTimeout = (f: any, ms?: number, ...a: unknown[]) => add(f, ms, false, a); w.setInterval = (f: any, ms?: number, ...a: unknown[]) => add(f, ms, true, a);
    w.clearTimeout = w.clearInterval = w.cancelAnimationFrame = (i: number) => void timers.delete(i);
    w.requestAnimationFrame = (f: any) => add(() => f(now), 100);
    w.Worker = undefined;                                    // 另外打拍子的那顆不歸這裡的時間管, 改由頁面自己的計時器打
    w.__run = async (sec: number) => {
      for (const to = now + sec * 1000; ;) {
        let next: number | undefined;
        for (const [i, x] of timers) if (x.at <= to && (next == null || x.at < timers.get(next)!.at)) next = i;
        if (next == null) { now = to; return; }
        const x = timers.get(next)!; now = Math.max(now, x.at);
        if (x.every) x.at += x.every; else timers.delete(next);
        x.f(); await null; await null;
      }
    };
  });
  await page.goto(`/live/partial/${s.id}/?mock=1&embed=1${q}`);
  await run(page, .1);
}
const run = (page: Page, sec: number) => page.evaluate(s => (window as any).__run(s), sec);
type Now = { at: number; k: number; lat: number; clock: string; p: { v: string; t: number; vol: number; rate: number }[] };
/** 每 10 毫秒記一次在播的是哪幾支 (靜音的也算)、播到第幾秒、多大聲、幾倍速 */
const record = (page: Page) => page.evaluate(() => {
  const w = window as any; w.__now = []; w.__line = []; w.__end = 0;
  const root = document.querySelector('[data-flp]')!;
  root.addEventListener('flp:line', e => { const l = (e as CustomEvent).detail; if (l >= 0 && w.__line.at(-1) !== l) w.__line.push(l); });
  root.addEventListener('flp:end', () => { w.__end++; });
  setInterval(() => w.__now.push({ at: performance.now() / 1000, k: w.__flpMock.state().k, lat: w.__flpMock.state().lat, clock: document.querySelector('[data-now]')!.textContent,
    p: w.__flpMock.probe().filter((p: any) => p.on).map(({ v, t, vol, rate }: any) => ({ v, t, vol, rate })) }), 10);
});
const recorded = (page: Page) => page.evaluate(() => (window as any).__now as Now[]);
const heard = (x: Now, g: PLReal) => x.p.find(p => p.v === g.v && p.vol > 0);

test('倍速只在錄音室版的段落, 段落長度和整首長度照倍速換算; 其他歌沒有這個欄位', () => {
  const made = J('data/partial_live_timeline.json').songs as Record<string, { rate?: number }>;
  for (const s of songs) {
    expect(s.rate, s.id).toBe(made[s.id].rate);
    for (const segs of [plan(s), partialPlan(s, new Set(), 1) as PLReal[]]) for (const g of segs) {
      expect('rate' in g, `${s.id} ${g.v}`).toBe(!!s.rate && !!g.studio);
      expect(segDur(g), `${s.id} ${g.v}`).toBeCloseTo((g.end - g.start) / (g.studio ? s.rate ?? 1 : 1), 6);
    }
    expect(partialSummary(s).duration, s.id).toBeCloseTo(plan(s).reduce((a, g) => a + segDur(g) - (g.xf ?? 0) + (g.pause ?? 0), 0), 6);
    if (s.rate) { expect(s.rate, s.id).toBeGreaterThanOrEqual(.5); expect(s.rate, s.id).toBeLessThan(1); }
  }
});

for (const refused of [false, true]) test(`放慢的歌從頭播到尾: ${refused ? '播放器不收這個倍速就照原速, ' : '錄音室版放慢、現場原速, '}每個接點重疊的長度都對, 中間不斷, 一句都不少`, async ({ page, isMobile }) => {
  test.skip(!slow.length || !!isMobile, '沒有放慢的歌, 或跟版面無關 (桌機測一次)');
  test.setTimeout(30_000 + slow.length * 30_000);
  const rate = (g: PLReal) => refused ? 1 : g.rate ?? 1;
  for (const s of slow) {
    const segs = plan(s);
    await open(page, s, refused ? '&norate' : '');
    await record(page);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-start]')!.click());
    await run(page, partialSummary(s).duration + 5);
    const log = await recorded(page), at = segs.map((_, n) => log.findIndex(x => x.k === n));
    expect(await page.evaluate(() => [(window as any).__line, (window as any).__end]), s.id).toEqual([s.lines.map((_, l) => l), 1]);
    for (const [n, b] of segs.entries()) {
      const what = `${s.id} 第 ${n + 1} 段`, mine = log.filter(x => x.k === n && heard(x, b));
      // 每一刻聽得到的都是那一段的倍速, 不會有一小段是別的
      expect([...new Set(mine.map(x => heard(x, b)!.rate))], `${what} 的倍速`).toEqual([rate(b)]);
      if (!n) continue;
      // 前一段照它的倍速要播到幾時 → 後一段在那之前剛好一個重疊的時候開始播, 前面要空一小段的就晚那麼久 (先靜音載好、停在切入點的不算)。
      // 播放器估「按了播放多久才出聲」(lat) 照那個提早按; 假的這支是 0.01 秒, 差的那一點要扣掉
      const a = segs[n - 1], x0 = log[at[n] - 100], has = (i: number) => log[i]?.p.some(p => p.v === b.v);
      let i = at[n]; while (has(i - 1)) i--;
      const p = log[i].p.find(p => p.v === b.v)!, endAt = x0.at + (a.end - heard(x0, a)!.t) / rate(a), startAt = log[i].at - (p.t - b.start) / rate(b);
      const late = startAt + log[i - 5].lat - .01 - endAt, want = (b.pause ?? 0) - (b.xf ?? 0);
      expect(Math.abs(late - want), `${what}: 前一段停了 ${late.toFixed(3)} 秒之後開始 (負的 = 重疊), 應該是 ${want}`).toBeLessThan(.012);
      // 前一段在排定的地方停
      const out = heard(log.slice(0, at[n] + 60).findLast(x => heard(x, a))!, a)!.t;
      expect(out, `${what}: 前一段停在哪`).toBeGreaterThan(a.end - .06); expect(out, what).toBeLessThan(a.end + .01);
      if (!b.pause) expect(log.slice(at[n] - 100, at[n] + 100).filter(x => !x.p.some(p => p.vol > 0)).length, `${what}: 接點前後安靜了幾次 (一次 10 毫秒)`).toBeLessThanOrEqual(3);
    }
  }
});

test('放慢的歌的時間: 總長、播到幾分幾秒都是實際的秒數', async ({ page, isMobile }) => {
  const s = slow[0];
  test.skip(!s || !!isMobile, '沒有放慢的歌, 或跟版面無關 (桌機測一次)');
  const segs = plan(s), n = segs.findIndex(g => g.studio && segDur(g) > 12), before = segs.slice(0, n).reduce((a, g) => a + segDur(g), 0);
  await open(page, s);
  await expect(page.locator('[data-all]')).toHaveText(fmt(segs.reduce((a, g) => a + segDur(g), 0)));
  await record(page);
  await page.evaluate(i => document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.click(), n);
  await run(page, 12);
  const log = await recorded(page), on = log.find(x => heard(x, segs[n]))!, end = log.at(-1)!, secs = (c: string) => +c.split(':')[0] * 60 + +c.split(':')[1];
  expect(end.at - on.at).toBeGreaterThan(10);
  expect(Math.abs(secs(end.clock) - (before + end.at - on.at)), '時間軸上的秒數').toBeLessThan(1.2);
  expect((heard(end, segs[n])!.t - heard(on, segs[n])!.t) / (end.at - on.at), '影片走多快').toBeCloseTo(s.rate!, 2);
});

// 真的播放器那條路: 假的 iframe_api 記下每一次載入和倍速。換影片以後倍速會留著 (真的播放器就是這樣), 所以每次載都要設
const YT_API = `window.__calls = []; window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); el.replaceWith(f); let t = 0, at = 0, on = false, rate = 1;
  const now = () => on ? t + (performance.now() - at) / 1000 * rate : t, play = () => { if (!on) { on = true; at = performance.now(); } };
  this.loadVideoById = a => { window.__calls.push({ v: a.videoId }); t = a.startSeconds || 0; on = false; play(); };
  this.playVideo = play; this.pauseVideo = () => { t = now(); on = false; }; this.seekTo = s => { t = s; at = performance.now(); };
  this.mute = this.unMute = this.setVolume = this.destroy = () => {};
  this.setPlaybackRate = r => { t = now(); at = performance.now(); rate = r; window.__calls.push({ rate: r }); }; this.getPlaybackRate = () => rate;
  this.getPlayerState = () => on ? 1 : 2; this.getCurrentTime = now; this.getDuration = () => 600; this.getIframe = () => f;
  setTimeout(() => o.events.onReady({ target: this }), 200);
} }; window.onYouTubeIframeAPIReady?.();`;

test('真的播放器: 放慢的歌每次載影片都設好倍速 (現場設回原速), 其他歌完全不碰倍速', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關, 桌機測一次');
  await page.route('**/*', r => /^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort('blockedbyclient'));
  await page.route('https://www.youtube.com/iframe_api*', r => r.fulfill({ contentType: 'text/javascript', body: YT_API }));
  for (const s of [...slow.slice(0, 1), ...rest.slice(0, 1)]) {
    const segs = plan(s), two = [segs.findIndex(g => g.studio), segs.findIndex(g => g.live), segs.findLastIndex(g => g.studio)];
    await page.goto(`/live/partial/${s.id}/`);
    await page.locator('[data-start]').click();
    await expect.poll(() => page.evaluate(() => (window as any).__calls?.length ?? 0)).toBeGreaterThan(0);
    for (const i of two) await page.locator(`.flp-seg[data-i="${i}"]`).click();
    const want = [0, ...two].flatMap(i => [{ v: segs[i].v }, ...(s.rate ? [{ rate: segs[i].rate ?? 1 }] : [])]);
    expect(await page.evaluate(() => (window as any).__calls), s.id).toEqual(want);
  }
});
