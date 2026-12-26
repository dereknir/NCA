import { test, expect, type Page } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { summary, type FLSong } from '../src/lib/fullLive';
import { liveLines, partialSongs, partialSummary, planOf, playable, type PLReal, type PLSong } from '../src/lib/partialLive';
import { needText, PARTIAL_NAME } from '../src/lib/liveHall';

// 留席的播放頁 /live/partial/<id>/: 有現場的句子播現場, 其他由錄音室版唱。這裡用假播放器 (?mock=1) 看播放器本身和它發的事件。
// 要用哪一首當場照資料挑, 不寫死: 短片越審越多, 歌會搬到完整 Live
const J = (f: string) => JSON.parse(readFileSync(f, 'utf-8'));
const all = J('src/data/full_live.json').songs as FLSong[];
const songs = partialSongs(all, J('src/data/partial_live.json').songs), canPlay = songs.filter(playable);
const plan = (s: PLSong) => planOf(s) as PLReal[];
const url = (s: PLSong, q = '') => `/live/partial/${s.id}/?mock=1${q}`;
const STUDIO = '錄音室版';

const ready = new WeakSet<Page>();
async function open(page: Page, path: string) {
  if (ready.has(page)) return void await page.goto(path);
  ready.add(page);
  await page.route('**/*', r => /^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort('blockedbyclient'));
  // 播放器發的事件: 從一開頁就記, 同樣的句子連著只記一次; t = 那時候聽到的那支播到第幾秒
  await page.addInitScript(() => {
    const w = window as any; w.__ev = { seg: [], line: [], end: 0 };
    const heard = () => w.__flpMock?.probe().filter((p: any) => p.on && p.vol > 0).sort((a: any, b: any) => b.vol - a.vol)[0];
    document.addEventListener('DOMContentLoaded', () => {
      const p = document.querySelector('[data-flp]')!;
      p.addEventListener('flp:seg', e => w.__ev.seg.push((e as CustomEvent).detail));
      p.addEventListener('flp:line', e => { const l = (e as CustomEvent).detail, a = w.__ev.line; if (a.at(-1)?.l !== l) a.push({ l, t: heard()?.t ?? null, osd: document.querySelector('[data-osd-l]')!.textContent }); });
      p.addEventListener('flp:end', () => { w.__ev.end++; });
    });
  });
  await page.goto(path);
}
type Ev = { seg: { seg: number; gap: boolean; live: boolean; fill?: string; line?: number }[]; line: { l: number; t: number | null; osd: string }[]; end: number };
const events = (page: Page) => page.evaluate(() => (window as any).__ev) as Promise<Ev>;
const state = (page: Page) => page.evaluate(() => (window as any).__flpMock.state() as { k: number; paused: boolean });
const probe = (page: Page) => page.evaluate(() => (window as any).__flpMock.probe() as { v: string; t: number; on: boolean; vol: number }[]);
/** 從第 l 句開始播; 之前記的句子清掉 (同一個動作裡清, 中間不會又記到上一段的) */
const goto = (page: Page, l: number) => page.evaluate(l => {
  (window as any).__ev.line = [];
  document.querySelector('[data-flp]')!.dispatchEvent(new CustomEvent('flp:goto', { detail: l }));
}, l);
const osd = (page: Page) => page.locator('[data-osd-l]');
const cur = (page: Page) => page.locator('.flp-ln.cur');

// 有現場也有錄音室版的歌; studioAt / liveAt = 第一段由錄音室版唱的 / 第一段至少兩句的現場
const song = canPlay.find(s => plan(s).some(g => g.studio && !g.fill) && plan(s).some(g => g.live && !g.fill && g.to > g.from));
const segs = song ? plan(song) : [];
const studioAt = segs.findIndex(g => g.studio && !g.fill), liveAt = segs.findIndex(g => g.live && !g.fill && g.to > g.from);

test('只有算好接法的歌才有頁面; 標題、說明、還差幾則、分享圖都照資料', () => {
  const dir = 'dist/live/partial', pages = existsSync(dir) ? readdirSync(dir).sort() : [];
  expect(pages).toEqual(canPlay.map(s => s.id).sort());
  for (const s of all.filter(s => summary(s).complete)) expect(pages, `${s.id} 已經有完整 Live`).not.toContain(s.id);
  const text = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  for (const s of canPlay) {
    const html = text(readFileSync(`${dir}/${s.id}/index.html`, 'utf-8')), sum = partialSummary(s), card = `/og/song/${s.id}.png`;
    expect(html).toContain(`<title>${s.title} ${PARTIAL_NAME}`);
    expect(html).toContain(`${sum.lines} 句裡 ${sum.live} 句是現場片段`);
    expect(html).toContain(needText(s.need));
    expect(html).toContain(`href="/translations/${s.id}/"`);
    if (existsSync(`public${card}`)) expect(html).toMatch(new RegExp(`property="og:image" content="[^"]*${card}"`));
  }
});

test('按播放之前: 舞台上寫第一段是什麼 (從錄音室版開始的歌寫錄音室版), 沒有哪一句亮著', async ({ page }) => {
  test.skip(!canPlay.length, '還沒有能播的歌');
  for (const s of canPlay) {
    await open(page, url(s));
    const studio = !!plan(s)[0].studio;
    await expect(osd(page), s.id).toHaveText(studio ? STUDIO : 'LIVE');
    if (studio) await expect(osd(page), s.id).not.toHaveClass(/\brec\b/); else await expect(osd(page), s.id).toHaveClass(/\brec\b/);
    await expect(cur(page), s.id).toHaveCount(0);
    expect(await events(page), s.id).toEqual({ seg: [], line: [], end: 0 });
  }
});

test('現場和錄音室版: 舞台寫的、清單的標籤、換段的事件、音量倍數都對', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  await open(page, url(song!));
  // 清單和歌詞: 錄音室版的段落標出來, 現場的不標
  const tags = await page.locator('.flp-it').evaluateAll(a => a.map(e => e.querySelector('.flp-kind')?.textContent ?? ''));
  expect(tags).toEqual(segs.map(g => g.studio ? STUDIO : ''));
  await page.locator('[data-start]').click();
  for (const i of [liveAt, studioAt]) {
    const g = segs[i];
    await page.locator(`.flp-seg[data-i="${i}"]`).click();
    await expect(osd(page)).toHaveText(g.studio ? STUDIO : 'LIVE');
    expect((await events(page)).seg.at(-1)).toEqual({ seg: i, gap: false, live: g.live });
    await expect(cur(page)).toHaveAttribute('data-l', String(g.from), { timeout: 30_000 });
    // 音量乘上量好的倍數 (現場和錄音室版差很多, 不乘的話換段會忽大忽小)
    await expect.poll(async () => (await probe(page)).filter(p => p.on && p.vol > 0).map(p => [p.v, p.vol])).toEqual([[g.v, Math.round(100 * (g.gain ?? 1)) / 100]]);
  }
});

test('一段的前面帶著前奏或間奏: 唱到第一句之前歌詞不亮, 事件是 -1', async ({ page }) => {
  const late = canPlay.map(s => ({ s, i: plan(s).findIndex(g => !g.fill && g.cues[0][1] - g.start > 6) })).filter(x => x.i >= 0);
  test.skip(!late.length, '沒有這樣的段落');
  test.setTimeout(30_000 + late.reduce((a, { s, i }) => a + (plan(s)[i].cues[0][1] - plan(s)[i].start) * 250 + 8000, 0));
  for (const { s, i } of late) {
    const g = plan(s)[i], cue = g.cues[0][1];
    await open(page, url(s, '&speed=4'));
    await page.locator('[data-start]').click();
    await page.locator(`.flp-seg[data-i="${i}"]`).click();
    await expect.poll(async () => (await events(page)).line.at(-1)?.l, { message: `${s.id} 還沒唱` }).toBe(-1);
    await expect(cur(page), `${s.id} 還沒唱`).toHaveCount(0);
    await expect(cur(page), s.id).toHaveAttribute('data-l', String(g.from), { timeout: (cue - g.start) * 250 + 8000 });
    const at = (await events(page)).line.findLast(x => x.l === g.from)!.t!;
    expect(at, `${s.id} 太早亮`).toBeGreaterThan(cue - 1.5 - .3);
    expect(at, `${s.id} 太晚亮`).toBeLessThan(cue + 1);
  }
});

test('現場的影片放不出來: 換別支唱同一句, 沒有就由錄音室版接手, 不留空的', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  const bad = segs[liveAt], next = (planOf(song!, new Set([bad.v]), bad.from) as PLReal[])[0];
  await open(page, url(song!, `&fail=${bad.v}`));
  await page.locator('[data-start]').click();
  await page.locator(`.flp-seg[data-i="${liveAt}"]`).click();
  await expect.poll(async () => (await probe(page)).find(p => p.on && p.vol > 0)?.v).toBe(next.v);
  await expect(osd(page)).toHaveText(next.studio ? STUDIO : 'LIVE');
  await expect(page.locator('.flp-seg.gap')).toHaveCount(0);
  expect(await page.locator('.flp-seg').evaluateAll((a, [v, i]) => a.slice(+i).filter(e => (e as HTMLElement).dataset.v === v).length, [bad.v, liveAt] as const), '後面不再用那支').toBe(0);
});

test('錄音室版放不出來: 沒有現場的句子空過去, 事件帶著是哪一句, 歌詞照樣停在那一句', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  await open(page, url(song!, `&fail=${segs[studioAt].v}`));
  await page.locator('[data-start]').click();
  if (!segs[0].studio) await page.locator(`.flp-seg[data-i="${studioAt}"]`).click();
  const gaps = page.locator('.flp-seg.gap');
  await expect.poll(() => gaps.count()).toBeGreaterThan(0);
  for (const g of [gaps.last(), gaps.first()]) {
    const i = +(await g.getAttribute('data-i'))!, l = +(await page.locator(`.flp-ln.gap[data-n="${i}"]`).first().getAttribute('data-l'))!;
    await g.click();
    await expect(osd(page)).toHaveText('NO SIGNAL');
    expect((await events(page)).seg.findLast(x => x.seg === i)).toEqual({ seg: i, gap: true, live: false, line: l });
    await expect(cur(page)).toHaveAttribute('data-l', String(l));
    expect(liveLines(song!)[l], `第 ${l + 1} 句有現場, 不應該空著`).toBe(false);
  }
});

test('flp:goto 從那一句開始: 段落中間的句子從它起音前一點點開始, 暫停中也直接播, 沒有的句子不理', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  await open(page, url(song!));
  await goto(page, song!.lines.length + 5);
  await goto(page, -1);
  await expect(page.locator('[data-start]')).toBeVisible();
  expect((await state(page)).k).toBe(-1);
  const play = page.locator('[data-play]'), live = segs[liveAt], studio = segs[studioAt], mid = [live.from + 1, liveAt];
  // 整首的第一句要聽完前奏才唱到: 時間照前奏的長度多留, 暫停中的那次跳到那一段的最後一句 (不用再等)
  const lead = (studio.cues[0][1] - studio.start) * 1000;
  test.setTimeout(30_000 + lead * 2);
  for (const [n, [l, i]] of [mid, [studio.from, studioAt], [live.to, liveAt], mid, [studio.from || studio.to, studioAt]].entries()) {
    const paused = n > 2, what = `第 ${l + 1} 句${paused ? ' (暫停中)' : ''}`;             // 後兩次先按暫停: 同一段的句子、別段的句子
    if (paused) {
      await play.click();
      expect((await state(page)).paused, what).toBe(true);
    }
    const g = segs[i], cue = g.cues.find(c => c[0] === l)![1];
    const from = l > g.from ? cue : l > 0 && cue - g.start > 3 ? cue - 1.5 : g.start;       // 段落的第一句 = 從段落開頭, 前面帶的音樂太長就只留 1.5 秒
    await goto(page, l);
    await expect.poll(async () => (await state(page)).k, what).toBe(i);
    await expect.poll(async () => (await probe(page)).find(p => p.on && p.vol > 0)?.v, what).toBe(g.v);
    const t = (await probe(page)).find(p => p.on && p.vol > 0)!.t;
    expect(t, what).toBeGreaterThan(from - .5); expect(t, what).toBeLessThan(from + 4);
    await expect(play, what).toHaveText('⏸ 暫停');
    // 直接亮在那一句, 不先閃到前一句 (段落前面帶著音樂的先是 -1)
    await expect.poll(async () => (await events(page)).line.find(x => x.l >= 0)?.l, { timeout: 30_000 + lead }).toBe(l);
  }
});

test('網址帶 #L 就從那一句開始: 歌詞先停在那一句, 按播放才出聲; 沒有的句子照樣從頭', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  const l = segs[liveAt].to;
  await open(page, url(song!) + `#L${l + 1}`);
  await expect(cur(page)).toHaveAttribute('data-l', String(l));
  expect((await state(page)).k).toBe(-1);
  await page.locator('[data-start]').click();
  await expect.poll(async () => (await events(page)).line[0]?.l).toBe(l);
  expect((await events(page)).seg).toEqual([{ seg: liveAt, gap: false, live: true }]);
  await page.goto('about:blank');
  await open(page, url(song!) + `#L${song!.lines.length + 1}`);
  await expect(cur(page)).toHaveCount(0);
  await page.locator('[data-start]').click();
  await expect.poll(async () => (await state(page)).k).toBe(0);
});

// 真的播放器要按了才載 (?mock=1 一開頁就有, 走不到這條路): 這裡用假的 iframe_api, 記下叫它播哪一支、從第幾秒開始
const YT_API = `window.__loads = []; window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); el.replaceWith(f); let t = 0, at = 0, on = false;
  const now = () => on ? t + (performance.now() - at) / 1000 : t, play = () => { if (!on) { on = true; at = performance.now(); } };
  this.loadVideoById = a => { window.__loads.push({ v: a.videoId, at: a.startSeconds || 0 }); t = a.startSeconds || 0; on = false; play(); };
  this.playVideo = play; this.pauseVideo = () => { t = now(); on = false; }; this.seekTo = s => { t = s; at = performance.now(); };
  this.mute = this.unMute = this.setVolume = this.destroy = () => {};
  this.getPlayerState = () => on ? 1 : 2; this.getCurrentTime = now; this.getDuration = () => 600; this.getIframe = () => f;
  setTimeout(() => o.events.onReady({ target: this }), 200);
} }; window.onYouTubeIframeAPIReady?.();`;

test('播放器還沒載就指定從哪一句開始 (#L 或 flp:goto): 載好之後直接從那一句播', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  const g = segs[liveAt], l = g.to, path = `/live/partial/${song!.id}/`;
  const first = () => page.evaluate(() => (window as any).__loads?.[0]), want = { v: g.v, at: expect.closeTo(g.cues.find(c => c[0] === l)![1] - .1, 2) };
  await open(page, `${path}#L${l + 1}`);
  await page.route('https://www.youtube.com/iframe_api*', r => r.fulfill({ contentType: 'text/javascript', body: YT_API }));
  await page.locator('[data-start]').click();
  await expect.poll(first, '#L').toEqual(want);
  await expect(cur(page)).toHaveAttribute('data-l', String(l));

  await page.goto('about:blank');
  await open(page, path);
  await page.locator('h1').click();                        // 這一頁點過東西了, 播放器好了就直接播, 不用再按一次
  await goto(page, l);
  await expect.poll(first, 'flp:goto').toEqual(want);
  await expect.poll(async () => (await events(page)).line[0]?.l).toBe(l);
});

test('從頭快轉播完: 段落照順序、每一句都亮過、現場和錄音室版沒有弄反, 播完發 flp:end', async ({ page, isMobile }) => {
  test.skip(!song || !!isMobile, '桌機測一次');
  test.setTimeout(partialSummary(song!).duration / 8 * 1000 + 45_000);
  await open(page, url(song!, '&speed=8'));
  await page.locator('[data-start]').click();
  await page.waitForFunction(() => (window as any).__ev.end > 0, null, { timeout: partialSummary(song!).duration / 8 * 1000 + 30_000 });
  const ev = await events(page), lit = liveLines(song!), sung = ev.line.filter(x => x.l >= 0);
  expect(ev.seg.map(x => x.seg)).toEqual(segs.map((_, i) => i));
  expect(ev.seg.map(x => x.fill ?? '')).toEqual(segs.map(g => g.fill ?? ''));
  expect(ev.seg.map(x => x.live), '現場的段落 (補的也算)').toEqual(segs.map(g => g.live));
  expect(ev.end).toBe(1);
  const seen = sung.map(x => x.l), miss = lit.map((_, i) => i).filter(i => !seen.includes(i));
  expect(seen, '句子要照順序').toEqual([...seen].sort((a, b) => a - b));
  expect(miss.length, `沒亮過: ${miss.map(i => i + 1).join(' ')}`).toBeLessThanOrEqual(2);    // 快轉 8 倍, 很短的句子可能一拍跳過
  expect(sung.filter(x => (x.osd === 'LIVE') !== lit[x.l]).map(x => x.l + 1), '現場 / 錄音室版跟資料不一樣的句子').toEqual([]);
  await expect(cur(page)).toHaveCount(0);
  await expect(page.locator('[data-start]')).toContainText('再聽一次');
  expect((await state(page)).k).toBe(-1);
});

test('手機ワンセグ用的 ?embed=1: 只留舞台和歌詞, 單鍵跳頁關掉', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  await open(page, url(song!, '&embed=1'));
  for (const s of ['.flp-stage', '.flp-lyr']) await expect(page.locator(s)).toBeVisible();
  for (const s of ['.flp-list', '.flp-track', 'h1', 'footer']) await expect(page.locator(s).first(), s).toBeHidden();
  expect(await page.evaluate(() => (window as any).__shellNoKeys)).toBe(true);
});

for (const width of [320, 390, 820, 1280, 1440]) test(`${width} 寬: 頁面不左右捲`, async ({ page, isMobile }) => {
  test.skip(!song || !!isMobile, '寬度自己設');
  await page.setViewportSize({ width, height: 900 });
  await open(page, url(song!));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});
