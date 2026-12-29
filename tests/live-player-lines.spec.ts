import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { summary, type FLSong } from '../src/lib/fullLive';
import { partialSongs, planOf, playable, type PLReal } from '../src/lib/partialLive';

// 完整 Live 和留席的播放器: 指定一句之後從哪裡開始播、標的是不是正在唱的那一句、每一段是不是現場。
// 用假播放器 (?mock=1)。真的播放器開播時回報的時間會退回來一點 (&rewind=), 標示不能跟著先跳到別句再跳回來。
// 頁面的時間停住, 由測試往前撥 (run): 機器忙不忙, 換句的時間都一樣。
// 要測的句子當場照資料挑, 不寫死: 短片越審越多, 排法會變
test.skip(({ isMobile }) => !!isMobile, '跟版面無關, 桌機測一次');
test.describe.configure({ timeout: 90_000 });

const J = (f: string) => JSON.parse(readFileSync(f, 'utf-8'));
const all = J('src/data/full_live.json').songs as FLSong[];
const songs = [...all.filter(s => summary(s).complete).map(s => ({ dir: 'full', s })),
  ...partialSongs(all, J('src/data/partial_live.json').songs).filter(playable).map(s => ({ dir: 'partial', s }))];
const plans = songs.map(({ dir, s }) => ({ path: `/live/${dir}/${s.id}/`, ref: dir === 'partial', song: s, segs: planOf(s) }));

// 播放器的規則: 每一句在唱之前 0.1 秒亮, 一段的第一句也是 (之前是 -1); 完整 Live 和留席一樣。
// 換過來的時候前一句的尾音還在唱 (g.keep = [前一句, 唱到這支影片的第幾秒]): 第一句亮之前先亮著前一句, 唱完才是 -1
// 指定從一段的第一句開始聽、它前面帶的音樂又超過 3 秒: 只留唱之前的 1.5 秒
const ONSET = .1, LEAD_IN = 1.5, LONG_LEAD = 3;
const LOAD = .4;            // 假播放器載入多久 (秒)
/** 一句: 在哪一頁的第 n 段 (g)、影片第幾秒開始唱 (cue)、它前面帶多久音樂 (lead)、同一段的下一句幾時唱 (next) */
interface Spot { path: string; ref: boolean; n: number; g: PLReal; l: number; cue: number; lead: number; next: number }
const spots: Spot[] = plans.flatMap(({ path, ref, segs }) => segs.flatMap((g, n) => g.gap || g.fill ? [] : g.cues.map(([l, cue], i) =>
  ({ path, ref, n, g: g as PLReal, l, cue, lead: cue - g.start, next: g.cues[i + 1]?.[1] ?? Infinity }))));
const isFirst = (x: Spot) => x.l === x.g.from;
/** 從這一句開始聽 (flp:goto) 要從影片的第幾秒播 */
const startOf = (x: Spot) => !isFirst(x) ? Math.max(x.g.start, x.cue - ONSET) : x.l > 0 && x.lead > LONG_LEAD ? x.cue - LEAD_IN : x.g.start;
/** 這一段從第 from 秒播下去, 依序亮哪幾句、各在第幾秒亮 */
function order({ g }: Pick<Spot, 'g'>, from: number) {
  const a = g.cues.map(([l, c]) => ({ l, t: c - ONSET })), i = a.findLastIndex(x => x.t <= from + 1e-6);
  if (i < 0 && g.keep && from < g.keep[1]) return [{ l: g.keep[0], t: from }, ...(g.keep[1] < a[0].t ? [{ l: -1, t: g.keep[1] }] : []), ...a];
  return [{ l: i < 0 ? -1 : a[i].l, t: from }, ...a.slice(i + 1)];
}

type Lit = { l: number; t: number | null };
type Rec = { lit: Lit[]; said: Lit[]; seg: { seg: number; gap: boolean; live: boolean; fill?: string; line?: number }[]; from?: { v: string; t: number } };
const ready = new WeakSet<Page>();
/** 開一頁, 時間停在那裡 */
async function open(page: Page, path: string) {
  if (ready.has(page)) await page.goto('about:blank');
  else {
    ready.add(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/*', r => /^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort('blockedbyclient'));
    // 歌詞欄亮的句子 (lit) 和事件說的句子 (said), 有變就記; l = 第幾句 (-1 = 沒有哪一句), t = 那一刻影片真的播到第幾秒。
    // from = 換到這一段時, 叫播放器放哪一支、從第幾秒開始
    await page.addInitScript(() => {
      const w = window as any;
      w.Worker = undefined;                                  // 另外打拍子的那顆不歸這裡的時間管: 拿掉, 改由頁面自己的計時器打
      // 畫面上那支播到哪 (還沒開始 = null)
      w.__at = () => { const m = w.__flpMock, s = m?.state(), p = m?.probe()[s.act]; return s && s.k >= 0 && p.on ? p.t : null; };
      const put = (a: Lit[], l: number) => { if (a.at(-1)?.l !== l) a.push({ l, t: w.__at() }); };
      w.__rec = { lit: [], said: [], seg: [] };
      w.__cur = () => +(document.querySelector<HTMLElement>('.flp-ln.cur')?.dataset.l ?? -1);
      document.addEventListener('DOMContentLoaded', () => {
        const root = document.querySelector('[data-flp]')!;
        new MutationObserver(() => put(w.__rec.lit, w.__cur())).observe(root.querySelector('[data-lyr-in]')!, { subtree: true, attributeFilter: ['class'] });
        root.addEventListener('flp:line', e => put(w.__rec.said, (e as CustomEvent).detail));
        root.addEventListener('flp:seg', e => {
          const m = w.__flpMock, p = m?.probe()[m.state().act];
          w.__rec.seg.push((e as CustomEvent).detail); w.__rec.from = p && { v: p.v, t: p.t };
        });
      });
    });
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 3600_000);
  }
  await page.goto(path, { waitUntil: 'domcontentloaded' });
}
/** 往前走幾秒 */
const run = (page: Page, s: number) => page.clock.runFor(Math.round(s * 1000));
/** 從第幾句開始 (flp:goto), 或按一個地方; 之前記的清掉。回傳按下去當下亮著哪一句 (播放器還沒回報任何東西) */
const go = (page: Page, to: number | string) => page.evaluate(to => {
  const w = window as any; w.__rec = { lit: [], said: [], seg: [] };
  if (typeof to === 'number') document.querySelector('[data-flp]')!.dispatchEvent(new CustomEvent('flp:goto', { detail: to }));
  else document.querySelector<HTMLElement>(to)!.click();
  w.__rec.lit.unshift({ l: w.__cur(), t: null });
  return w.__cur() as number;
}, to);
const rec = (page: Page) => page.evaluate(() => (window as any).__rec) as Promise<Rec>;
const seen = (a: Lit[]) => a.map(x => x.l);
/** 亮的順序就是 want 的順序 (至少走到第 n 個, 沒有往回、沒有多的), 每次換句都準時: 照影片真的播到的地方算, 差不到 off 秒 (沒寫就是 0.1) */
function inOrder(got: Lit[], want: { l: number; t: number; off?: number }[], n: number, what: string) {
  expect(seen(got), `${what} 的順序`).toEqual(want.slice(0, Math.max(n, got.length)).map(x => x.l));
  got.slice(1).forEach((x, i) => {
    const { t, off = .1 } = want[i + 1];
    expect(Math.abs(x.t! - t), `${what}: 第 ${x.l + 1} 句在 ${x.t} 秒亮, 應該是 ${t.toFixed(2)} 秒`).toBeLessThan(off);
  });
}

// 跳過去之後要盯著看的句子: 每一種各一句, 看到標示換一次為止, 換得快的優先。開頭 1 秒內的不挑 (前面沒有東西可以退)
const wait = (x: Spot) => (order(x, startOf(x))[1]?.t ?? Infinity) - startOf(x);
const pick = (ok: (x: Spot) => boolean) => spots.filter(x => Number.isFinite(wait(x)) && startOf(x) > 1 && ok(x)).sort((a, b) => wait(a) - wait(b))[0] as Spot | undefined;
const STEADY: [string, Spot | undefined][] = [
  ['下一句來得最快的', pick(x => !isFirst(x))],
  ['現場段落中間的句子', pick(x => !isFirst(x) && x.g.live && x.next - x.cue > 1.5)],
  ['錄音室版段落中間的句子', pick(x => !isFirst(x) && !!x.g.studio && x.next - x.cue > 1.5)],
  ['完整 Live 段落的第一句', pick(x => isFirst(x) && !x.ref && x.lead <= LONG_LEAD)],
  ['留席段落的第一句, 前面帶一小段音樂', pick(x => isFirst(x) && x.ref && x.lead > 2 && x.lead <= LONG_LEAD)],
  ['段落的第一句, 前面帶的音樂很長', pick(x => isFirst(x) && x.l > 0 && x.lead > LONG_LEAD)],
];

for (const back of [0, .1, .3, .6]) test(`跳到某一句: 開播時回報的時間${back ? `退回 ${back} 秒` : '很準'}, 標示直接停在那一句, 之後照時間往下`, async ({ page }) => {
  for (const [name, x] of STEADY) {
    if (!x) continue;
    const want: { l: number; t: number; off?: number }[] = order(x, startOf(x)), what = `${name} (${x.path} 第 ${x.l + 1} 句)`;
    // 開播到第一次回報時間之前 (0.25 秒), 播放器說的是要求的秒數往前估, 影片其實退了 back 秒: 這時候就該亮的句子會早這麼多
    if (want[0].l < 0 && wait(x) < .3) want[1] = { ...want[1], off: back + .15 };
    await open(page, `${x.path}?mock=1&embed=1&rewind=${back}`);
    expect(await go(page, x.l), `${what}: 一按就亮`).toBe(want[0].l);
    await run(page, LOAD + back + wait(x) + .3);
    const r = await rec(page);
    inOrder(r.lit, want, 2, `${what} 歌詞`); inOrder(r.said, want, 2, `${what} 事件`);
  }
});

// 從一段的倒數第三句一路播到下一段的第三句, 中間自己接過去 (最快播完的那一處)。
// 上一支播到的秒數比新的一段還後面的才挑: 接過去時還照著上一支的時間, 就會先亮到後面的句子
const across = plans.flatMap(({ path, segs }) => spots.filter(x => x.path === path && !isFirst(x) && x.g.to - x.l === 2).flatMap(x => {
  const nx = segs[x.n + 1], y = nx && !nx.gap && !nx.fill && nx.cues.length > 3 ? spots.find(y => y.path === path && y.n === x.n + 1) : undefined;
  return y && x.g.end > y.g.cues[1][1] ? [{ x, y, len: x.g.end - x.cue + y.g.cues[2][1] - y.g.start }] : [];
})).sort((a, b) => a.len - b.len);
for (const [how, at] of [['兩段接在一起', across.find(a => !a.y.g.pause)], ['兩段中間空一小拍', across.find(a => a.y.g.pause)]] as const) test(`平常播下去 (${how}): 回報的時間每次都退一點點, 標示照順序一句一句往下, 自己接到下一段也一樣`, async ({ page }) => {
  test.skip(!at, '沒有這樣的接點');
  const { x, y, len } = at!, [join, ...rest] = order(y, y.g.start);
  // 接過去的那一句: 新的一段先出聲才換過去, 事件再晚一拍, 本來就差 0.1 秒左右
  // 前一句的尾音由下一段接著唱的: 接過去還是同一句, 不算換句
  const want = [...order(x, startOf(x)), ...(join.l === x.g.to ? [] : [{ ...join, off: .15 }]), ...rest];
  await open(page, `${x.path}?mock=1&embed=1&rewind=.3`);
  await go(page, x.l);
  await run(page, LOAD + len + 1);
  const r = await rec(page), n = want.findIndex(w => w.l === y.g.cues[2][0]) + 1;
  expect(r.seg.map(s => s.seg)).toEqual([x.n, y.n]);
  inOrder(r.lit, want, n, '歌詞');
  // 接過去之後不到 0.3 秒就開口: 歌詞欄熄一下就亮, 事件一拍才發一次, 來不及說 -1 也算對 (接過去的那一句因此是下一段的第一句)
  const quick = join.l < 0 && rest[0].t - join.t < .3, sung = <T extends { l: number }>(a: T[]) => a.filter(w => w.l >= 0);
  if (quick) inOrder(sung(r.said), sung(want).map(w => w.l === rest[0].l ? { ...w, off: .15 } : w), n - 1, '事件');
  else inOrder(r.said, want, n, '事件');
});

// 還沒穩定的時候又做別的事: 同一頁裡兩段都有中間的句子可以跳
const pair = (() => {
  for (const { path } of plans) {
    const mid = spots.filter(x => x.path === path && !isFirst(x) && x.cue > 2 && x.next - x.cue > 2 && x.next - x.cue < 5);
    const a = mid[0], b = mid.find(x => x.n !== a.n);
    if (b) return { path, a, b };
  }
})();
// 按下去之後過了幾秒: 什麼都還沒回報、只回報了 0、回報了要求的秒數、剛開播 (時間還沒退回來)、剛退回來
const MOMENTS = [.01, .06, .3, LOAD + .08, LOAD + .3];

test('標示還沒穩定的時候又跳到別句、點時間軸、清單、歌詞: 馬上亮新的, 之前那一句不會再冒出來', async ({ page }) => {
  test.skip(!pair, '沒有這樣的歌');
  const { path, a, b } = pair!, first = order(a, a.g.start);
  await open(page, `${path}?mock=1&rewind=.6`);
  for (const at of MOMENTS) {
    const what = `按下去 ${at} 秒之後`;
    expect(await go(page, a.l), what).toBe(a.l);
    await run(page, at);
    expect(await go(page, b.l), `${what}再跳一次`).toBe(b.l);
    await run(page, LOAD + 1.2);
    expect(seen((await rec(page)).lit), `${what}再跳一次`).toEqual([b.l]);
    // 時間軸 / 清單 / 歌詞都是從段落開頭播
    const to = ['.flp-seg', '.flp-it', '.flp-ln'][MOMENTS.indexOf(at) % 3];
    await go(page, b.l);
    await run(page, at);
    expect(await go(page, `${to}[data-${to === '.flp-ln' ? 'n' : 'i'}="${a.n}"]`), `${what}點 ${to}`).toBe(first[0].l);
    await run(page, LOAD + 1.2);
    inOrder((await rec(page)).lit, first, 1, `${what}點 ${to}`);
  }
});

test('標示還沒穩定的時候暫停再播: 停在同一句, 繼續之後下一句照時間亮', async ({ page }) => {
  test.skip(!pair, '沒有這樣的歌');
  const { path, a } = pair!, want = order(a, startOf(a)), play = page.locator('[data-play]');
  for (const at of MOMENTS) {
    const what = `按下去 ${at} 秒之後暫停`;
    await open(page, `${path}?mock=1&rewind=.6`);
    await go(page, a.l);
    await run(page, at);
    await play.click();
    await expect(play, what).toHaveText('▶ 繼續');
    await run(page, 1);
    expect(seen((await rec(page)).lit), what).toEqual([a.l]);
    await play.click();
    await run(page, LOAD + .6 + wait(a) + .5);
    const r = await rec(page);
    inOrder(r.lit, want, 2, what); inOrder(r.said, want, 2, `${what}, 事件`);
  }
});

// 開頭要淡入的段落 (第一句前面有換氣): 淡入最久 0.12 秒
const soft = plans.flatMap(({ path, segs }) => segs.flatMap((g, n) => !g.gap && !g.fill && g.cues.length && (g.xf ?? (g.voice ?? g.cues[0][1]) - g.start - .05) >= .12 && g.end - g.start > 3 ? [{ path, n }] : []))[0];
test('跳到一段, 還沒出聲就暫停再繼續: 一出聲音量就照淡入上來, 不會小聲一陣子', async ({ page }) => {
  test.skip(!soft, '沒有開頭要淡入的段落');
  const play = page.locator('[data-play]');
  for (const at of [.06, .3]) {                              // 假播放器 0.4 秒才載好, 這兩個時間都還沒出聲
    const what = `${soft!.path} 第 ${soft!.n} 段, 按下去 ${at} 秒暫停`;
    await open(page, `${soft!.path}?mock=1&embed=1`);
    await go(page, `.flp-seg[data-i="${soft!.n}"]`);
    await run(page, at);
    await play.click();
    await run(page, 1);
    await play.click();
    // 每 10 毫秒看一次畫面上那一支: 還沒出聲是 -1, 出聲了就是它的音量
    const vols: number[] = [];
    for (let i = 0; i < 80; i++) {
      await run(page, .01);
      vols.push(await page.evaluate(() => { const m = (window as any).__flpMock, p = m.probe()[m.state().act]; return p.on ? p.vol : -1; }));
    }
    const heard = vols.findIndex(v => v >= 0), full = vols.at(-1)!;
    expect(heard, `${what}: 繼續之後有出聲`).toBeGreaterThanOrEqual(0);
    expect(full, `${what}: 最後的音量`).toBeGreaterThan(0);
    expect((vols.findIndex(v => v >= full) - heard) * 10, `${what}: 出聲之後幾毫秒音量到滿 (${vols.slice(heard, heard + 30).join(' ')})`).toBeLessThanOrEqual(180);
  }
});

/** 現在標的那一句 = 影片真的播到的那一句。回傳 [標的, 播到第幾秒] */
async function onTime(page: Page, x: Spot) {
  const [cur, t] = await page.evaluate(() => [(window as any).__cur(), (window as any).__at()] as [number, number]);
  expect([order(x, t - .1)[0].l, order(x, t + .1)[0].l], `真的播到 ${t} 秒`).toContain(cur);
  return [cur, t];
}

test('剛開播頁面就卡住兩秒多: 一恢復就標到真的播到的那一句', async ({ page }) => {
  const x = spots.find(x => !isFirst(x) && x.cue > 2 && x.next - x.cue > 1 && x.next - x.cue < 2);
  test.skip(!x, '沒有這樣的句子');
  await open(page, `${x!.path}?mock=1&embed=1`);
  await go(page, x!.l);
  await run(page, LOAD + .001);
  await page.clock.fastForward(2400);                       // 時間一下子過去, 到期的計時器只各跑一次
  await run(page, .05);
  const [cur] = await onTime(page, x!);
  expect(cur).toBeGreaterThan(x!.l);
});

// 影片沒有從要求的地方開始 (從影片開頭播, 或差了好幾秒): 真的播到哪就標到哪, 不會一直停在要去的那一句
for (const [q, how] of [['&from0', '從影片開頭播'], ['&rewind=6', '早了 6 秒']]) test(`影片沒有從要求的地方開始 (${how}): 標示會跟到真的播到的地方`, async ({ page }) => {
  const x = spots.find(x => x.l - x.g.from >= 3 && x.cue - x.g.start > 10);
  test.skip(!x, '沒有夠長的段落');
  await open(page, `${x!.path}?mock=1&embed=1${q}`);
  expect(await go(page, x!.l)).toBe(x!.l);
  await run(page, LOAD + 2);
  const [cur, t] = await onTime(page, x!);
  expect(t).toBeLessThan(x!.cue - 3);
  expect(cur).toBeLessThan(x!.l);
});

// 早了 2 到 5 秒: 比播放器自己估錯的那一點點多, 又還沒多到整段不一樣。一樣要跟到真的播到的地方, 不能停在要去的那一句等它
for (const back of [2, 3.5, 5]) test(`影片比要求的地方早了 ${back} 秒開始: 標示跟到真的播到的那一句`, async ({ page }) => {
  const after = 1.7, at = (x: Spot) => startOf(x) - back + after;      // 開播 1.7 秒之後影片真的播到第幾秒
  const x = spots.find(x => !isFirst(x) && at(x) > x.g.start + .5 && order(x, at(x) - .2)[0].l === order(x, at(x) + .2)[0].l && order(x, at(x))[0].l < x.l);
  test.skip(!x, '沒有這樣的句子');
  await open(page, `${x!.path}?mock=1&embed=1&rewind=${back}`);
  expect(await go(page, x!.l)).toBe(x!.l);
  await run(page, LOAD + after);
  const [cur, t] = await onTime(page, x!);
  expect(t, '影片真的早了').toBeLessThan(startOf(x!));
  expect(cur, `${x!.path} 第 ${x!.l + 1} 句: 還沒唱到`).toBeLessThan(x!.l);
});

// 真的播放器要按了才載 (?mock=1 走不到那條路): 用假的 iframe_api, 照開播時可能回報的順序演。
// ms = 載入之後幾毫秒, at = 要求的秒數; 回 [狀態, 時間], [] = 還讀不到。沒有新的回報時, 它自己最多往前估 1 秒
const REPORTS: Record<string, string> = {
  '先回報 0, 再回報要求的秒數, 開播之後退回來': 'ms < 40 ? [] : ms < 180 ? [3, 0] : ms < 450 ? [-1, at] : ms < 900 ? [1, at + (ms - 450) / 1000] : [1, at - .3 + (ms - 900) / 1000]',
  '先回報這支播放器上一次播到哪裡': 'ms < 40 ? [] : ms < 1200 ? [1, at + 60 + Math.min(1, ms / 1000)] : ms < 1350 ? [-1, 0] : [1, at + (ms - 1350) / 1000]',
  '回報播放中了, 時間還停在 0': 'ms < 40 ? [] : ms < 900 ? [1, 0] : [1, at + (ms - 900) / 1000]',
  '緩衝的時候先回報 0, 再回報前面的地方': 'ms < 40 ? [] : ms < 180 ? [3, 0] : ms < 700 ? [3, at - 4] : [1, at + (ms - 700) / 1000]',
};
const fakeApi = (report: string) => `window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); el.replaceWith(f); let at = 0, t0 = 0;
  const now = () => { const ms = performance.now() - t0; return t0 ? ${report} : []; };
  this.loadVideoById = a => { (window.__loads ??= []).push(a); at = a.startSeconds || 0; t0 = performance.now(); };
  this.playVideo = this.pauseVideo = this.seekTo = this.mute = this.unMute = this.setVolume = this.destroy = () => {};
  this.getPlayerState = () => now()[0]; this.getCurrentTime = () => now()[1]; this.getDuration = () => 6000; this.getIframe = () => f;
  setTimeout(() => o.events.onReady({ target: this }), 50);
} }; window.onYouTubeIframeAPIReady?.();`;
/** 開頁 (播放器照 report 回報), 還沒載播放器就指定從第 l 句開始, 然後走幾秒 */
async function cold(page: Page, x: Spot, report: string, s: number) {
  await open(page, x.path);
  await page.route('https://www.youtube.com/iframe_api*', r => r.fulfill({ contentType: 'text/javascript', body: fakeApi(report) }));
  await page.locator('.flp-osd').click();                  // 這一頁點過東西了, 播放器載好就直接播, 不用再按一次
  await go(page, x.l);
  await expect.poll(() => page.evaluate(() => !!(window as any).YT?.Player)).toBe(true);
  await run(page, s);
  return rec(page);
}
// 同一頁跳兩次, 不同段的優先
const twice = plans.map(({ path }) => {
  const a = spots.filter(x => x.path === path && !isFirst(x) && x.cue > 6 && x.next - x.cue > 2.6 && Number.isFinite(x.next));
  return [a[0], a.findLast(x => x.n !== a[0].n) ?? a[1]];
}).find(a => a[1]);
for (const [name, report] of Object.entries(REPORTS)) test(`播放器開播時${name}: 標示一直停在指定的那一句, 不會跳到別段`, async ({ page }) => {
  test.skip(!twice, '沒有這樣的句子');
  const [x, y] = twice!, check = (r: Rec, { n, l }: Spot, what: string) => {
    expect(r.seg.map(s => s.seg), `${what}: 段落`).toEqual([n]);
    expect(seen(r.lit).filter((l, i) => i || l >= 0), `${what}: 歌詞`).toEqual([l]);      // 播放器載好之前歌詞還沒有亮
    expect(seen(r.said), `${what}: 事件`).toEqual([l]);
  };
  check(await cold(page, x, report, 3), x, `${x.path} 第 ${x.l + 1} 句`);
  await go(page, y.l);
  await run(page, 3);
  check(await rec(page), y, `再跳到第 ${y.l + 1} 句`);
});

test('播放器還在回報上一次播到哪裡的時候暫停再繼續: 留在指定的那一句, 不會直接跳到下一段', async ({ page }) => {
  // 上一次播到的地方 (多 60 秒) 比這一段的結尾還後面: 照它算就會以為這一段已經播完
  const x = spots.find(x => !isFirst(x) && x.cue > 6 && x.g.end - x.cue < 55 && x.next - x.cue > 2.6 && Number.isFinite(x.next) && plans.find(p => p.path === x.path)!.segs.length > x.n + 1);
  test.skip(!x, '沒有這樣的句子');
  const play = page.locator('[data-play]');
  await cold(page, x!, REPORTS['先回報這支播放器上一次播到哪裡'], .3);
  await play.click();
  await run(page, .2);
  await play.click();
  await run(page, 2.5);
  const r = await rec(page);
  expect(r.seg.map(s => s.seg), `${x!.path} 第 ${x!.l + 1} 句: 段落`).toEqual([x!.n]);
  expect(seen(r.lit).filter((l, i) => i || l >= 0), '歌詞').toEqual([x!.l]);
  expect(seen(r.said), '事件').toEqual([x!.l]);
});

// 完整 Live、留席各一句: 在段落的中間, 那支影片放不出來的時候還有別的可以接 (別支短片、MV 或錄音室版)
const broken = [false, true].flatMap(ref => {
  for (const x of spots) {
    if (x.ref !== ref || isFirst(x) || x.cue - x.g.start < 2) continue;
    const next = planOf(plans.find(p => p.path === x.path)!.song, new Set([x.g.v]), x.l)[0];
    if (next && !next.gap) return [{ x, next }];
  }
  return [];
});
test('指定的那一句, 影片放不出來: 換一支從那一句接, 不是從那一段的第一句重來', async ({ page }) => {
  test.skip(!broken.length, '沒有這樣的句子');
  for (const { x, next } of broken) {
    const what = `${x.path} 第 ${x.l + 1} 句 (第 ${x.n} 段從第 ${x.g.from + 1} 句開始)`;
    await open(page, `${x.path}?mock=1&embed=1&fail=${x.g.v}`);
    expect(await go(page, x.l), `${what}: 一按就亮`).toBe(x.l);
    await run(page, .3 + LOAD + .3);                        // 假播放器 0.3 秒後說放不出來
    const r = await rec(page), now = await page.evaluate(() => { const m = (window as any).__flpMock, g = m.segs()[m.state().k]; return { from: g.from, v: g.v, heard: m.probe().find((p: any) => p.on && p.vol > 0)?.v }; });
    expect(now, what).toEqual({ from: x.l, v: next.v, heard: next.v });
    expect(r.seg.map(s => s.seg), `${what}: 前面唱過的留成一段, 接手的是下一段`).toEqual([x.n, x.n + 1]);
    expect([...seen(r.lit), ...seen(r.said)].filter(l => l >= 0 && l < x.l), `${what}: 沒有亮到前面的句子`).toEqual([]);
  }
});

// 換過去的時候前一句的尾音還在唱, 由下一段的影片接著唱 (下一段是有唱歌的 / 補的間奏、尾奏各找一處, 尾音最長的)。
// 歌詞跟著段落一起換的話, 人還在唱那一句就熄了
const tails = plans.filter(p => !p.ref).flatMap(({ path, segs }) => segs.flatMap((y, n) => {
  const x = segs[n - 1];
  return !y.gap && y.keep && x && !x.gap && !x.fill ? [{ path, n, x, y, len: y.keep[1] - y.start }] : [];
})).sort((a, b) => b.len - a.len);
for (const [how, at] of [['下一段接著唱下一句', tails.find(a => !a.y.fill)], ['下一段是補的間奏或尾奏', tails.find(a => a.y.fill)]] as const) test(`換段的時候前一句還沒唱完 (${how}): 那一句留到唱完才熄, 舞台上的 INTERLUDE / OUTRO 也等唱完才寫`, async ({ page }) => {
  test.skip(!at, '沒有這樣的接點');
  const { path, n, x, y } = at!, last = x.to, [l0, c0] = x.cues.at(-1)!, from = last > x.from ? Math.max(x.start, c0 - ONSET) : x.start;
  const osd = () => page.evaluate(() => document.querySelector('[data-osd-c]')!.textContent);
  const WORD = { intro: 'INTRO', inter: 'INTERLUDE', outro: 'OUTRO' };
  expect(l0).toBe(last); expect(y.keep![0], '留著的是上一段的最後一句').toBe(last);
  await open(page, `${path}?mock=1&embed=1`);
  await go(page, last > x.from ? last : `.flp-seg[data-i="${n - 1}"]`);
  // 播到換過去之後、尾音唱到一半
  const half = (y.keep![1] - y.start) / 2;
  await run(page, LOAD + (x.end - from) + half);
  let r = await rec(page);
  expect(r.seg.map(s => s.seg), `${path} 第 ${n} 段: 已經換過去`).toEqual([n - 1, n]);
  expect(seen(r.lit).at(-1), '換過去了, 歌詞還亮著前一句').toBe(last);
  expect(seen(r.said).at(-1), '事件也還是前一句').toBe(last);
  if (y.fill) expect(await osd(), '還在唱: 先不寫').toBe('');
  // 唱完: 熄掉 (下一句緊接著開口的直接亮下一句), 時間照下一段的影片算
  const next = y.fill || y.keep![1] < y.cues[0][1] - ONSET ? { l: -1, t: y.keep![1] } : { l: y.from, t: y.cues[0][1] - ONSET };
  await run(page, half + .4);
  r = await rec(page);
  for (const [name, a] of [['歌詞', r.lit], ['事件', r.said]] as const) {
    const i = a.findLastIndex(e => e.l === last), then = a[i + 1];
    expect(then?.l, `${name}: 唱完之後`).toBe(next.l);
    expect(Math.abs(then.t! - next.t), `${name}: 在下一段的 ${then.t} 秒熄, 應該是 ${next.t.toFixed(2)} 秒`).toBeLessThan(.15);
  }
  if (y.fill) expect(await osd(), '唱完才寫').toBe(WORD[y.fill]);
});

const long = spots.filter(x => isFirst(x) && x.l > 0 && x.lead > LONG_LEAD);
test('flp:goto 到前面帶著長音樂的句子: 從唱之前 1.5 秒開始, 不從段落開頭等; 那一句等開口才亮', async ({ page }) => {
  test.skip(!long.length, '沒有這樣的句子');
  for (const x of long) {
    const what = `${x.path} 第 ${x.l + 1} 句`, want = order(x, x.cue - LEAD_IN);
    await open(page, `${x.path}?mock=1&embed=1`);
    expect(await go(page, x.l), `${what}: 還沒開口, 先不亮`).toBe(want[0].l);
    expect((await rec(page)).from, `${what}: ${x.cue} 秒唱`).toEqual({ v: x.g.v, t: expect.closeTo(x.cue - LEAD_IN, 2) });
    await run(page, LOAD + .5);
    expect(seen((await rec(page)).said), `${what}: 還沒開口`).toEqual([want[0].l]);
    await run(page, LEAD_IN - .5 + .3);
    const r = await rec(page);
    inOrder(r.lit, want, 2, `${what} 歌詞`); inOrder(r.said, want, 2, `${what} 事件`);
  }
});

test('播放器還沒載就指定前面帶著長音樂的句子: 載好之後一樣從唱之前 1.5 秒開始', async ({ page }) => {
  test.skip(!long.length, '沒有這樣的句子');
  const r = await cold(page, long[0], '[1, at + ms / 1000]', .5);
  expect(await page.evaluate(() => (window as any).__loads)).toEqual([{ videoId: long[0].g.v, startSeconds: expect.closeTo(long[0].cue - LEAD_IN, 2) }]);
  expect(seen(r.said), '還沒開口').toEqual([-1]);
  await run(page, LEAD_IN);
  expect(seen((await rec(page)).said), '開口了').toEqual([-1, long[0].l]);
});

test('其他從段落開頭播的照舊: 點歌詞 (段落中間的句子也是)、清單、時間軸、鍵盤、#L; 前面音樂不長的句子和整首的第一句也是', async ({ page }) => {
  const from = async (x: Spot, how: string) => expect((await rec(page)).from, `${x.path} 第 ${x.l + 1} 句 ${how}`).toEqual({ v: x.g.v, t: expect.closeTo(x.g.start, 2) });
  for (const ref of [false, true]) {
    const mid = spots.find(x => x.ref === ref && !isFirst(x) && x.lead > 2);       // 離段落開頭夠遠, 分得出從哪裡播
    if (mid) {
      await open(page, `${mid.path}?mock=1`);
      expect(await go(page, `.flp-ln[data-l="${mid.l}"]`), `${mid.path} 點第 ${mid.l + 1} 句`).toBe(order(mid, mid.g.start)[0].l);
      await from(mid, '點歌詞');
    }
    const x = long.find(x => x.ref === ref);
    if (!x) continue;
    await open(page, `${x.path}?mock=1`);
    for (const at of [`.flp-ln[data-l="${x.l}"]`, `.flp-it[data-i="${x.n}"]`, `.flp-seg[data-i="${x.n}"]`]) { await go(page, at); await from(x, at); }
    await go(page, '.flp-it');
    await page.locator(`.flp-it[data-i="${x.n}"]`).focus();
    await page.keyboard.press('Enter');
    await from(x, '清單上按 Enter');
    await open(page, `${x.path}?mock=1#L${x.l + 1}`);
    await page.locator('[data-start]').click();
    await from(x, '#L');
  }
  // 剛好不到 3 秒的, 和整首的第一句 (前奏在同一段裡)
  const near = spots.filter(x => isFirst(x) && x.l > 0 && x.lead <= LONG_LEAD).sort((a, b) => b.lead - a.lead)[0];
  for (const x of [near, ...spots.filter(x => x.l === 0 && x.lead > LONG_LEAD)]) {
    if (!x) continue;
    await open(page, `${x.path}?mock=1`);
    await go(page, x.l);
    await from(x, 'flp:goto');
  }
});

// 每一種段落各一個: 唱歌的 / 補的前奏、間奏、尾奏 × 現場 / 不是現場
const kinds = new Map<string, { path: string; i: number; live: boolean; sung: boolean }>();
for (const { path, ref, segs } of plans) segs.forEach((g, i) => {
  const live = !g.gap && g.live, key = `${ref ? '留席' : '完整 Live'} ${g.gap ? '空著' : g.fill ?? '唱歌'} ${live ? '現場' : '不是現場'}`;
  if (!kinds.has(key)) kinds.set(key, { path, i, live, sung: !g.gap && (!g.fill || !!g.keep) });
});
test('flp:seg 的 live: 取自現場影片的段落是 true, 其他是 false, 補的前奏、間奏、尾奏也一樣 (沒有在唱的段落不發 flp:line, 開頭還在唱前一句的除外)', async ({ page }) => {
  expect(new Set([...kinds.values()].map(x => x.live)).size, '現場和不是現場的都要有').toBe(2);
  for (const [key, { path, i, live, sung }] of kinds) {
    const what = `${key} (${path} 第 ${i} 段)`;
    await open(page, `${path}?mock=1`);
    await go(page, `.flp-seg[data-i="${i}"]`);
    await run(page, LOAD + .1);
    const r = await rec(page);
    expect(r.seg.map(x => [x.seg, x.live]), what).toEqual([[i, live]]);
    expect(r.said.length > 0, `${what}: 有沒有說唱到第幾句`).toBe(sung);
  }
});

test('網址帶 #L, 還沒按播放: 舞台左上寫的是會從哪一段開始的那一段', async ({ page }) => {
  // 完整 Live、留席各找兩句: 一句現場、一句不是, 都不在第一段 (跟第一段不一樣的優先, 才分得出來寫的是哪一段)
  const name = (g?: (typeof plans)[number]['segs'][number]) => !g || g.gap || g.live ? 'LIVE' : g.kind;
  const osd = page.locator('[data-osd-l]');
  for (const ref of [false, true]) for (const live of [true, false]) {
    const list = spots.filter(x => x.ref === ref && x.g.live === live && x.n > 0), of = (x: Spot) => plans.find(p => p.path === x.path)!.segs[0];
    const x = list.find(x => name(of(x)) !== name(x.g)) ?? list[0];
    if (!x) continue;
    await open(page, `${x.path}?mock=1#L${x.l + 1}`);
    const check = async (when: string) => {
      await expect(osd, `${x.path} 第 ${x.l + 1} 句 ${when}`).toHaveText(name(x.g));
      if (live) await expect(osd).toHaveClass(/\brec\b/); else await expect(osd).not.toHaveClass(/\brec\b/);
    };
    await check('還沒播');
    expect(await page.evaluate(() => (window as any).__flpMock.state().k), '還沒播').toBe(-1);
    await page.locator('[data-start]').click();
    await check('播了');
    expect((await rec(page)).seg.map(s => s.seg)).toEqual([x.n]);
  }
});
