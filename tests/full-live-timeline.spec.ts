import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { plan, basePlan, summary, type FLSong, type FLReal } from '../src/lib/fullLive';

// 完整 Live 照原版時間軸接好的版本 (song.tl): 切點對過拍, 中間補上前奏 / 間奏 / 尾奏。
// 資料: data/full_live_timeline.json (scripts/experiments/live_timeline) → build_full_live.py → src/data/full_live.json
const songs = (JSON.parse(readFileSync('src/data/full_live.json', 'utf-8')).songs as FLSong[]).filter(s => summary(s).complete);
const withTl = songs.filter(s => s.tl);
const sig = (segs: ReturnType<typeof basePlan>) => JSON.stringify(segs.map(s => s.gap ? null : [s.v, s.from, s.to]));
const uses = (s: FLSong) => !!s.tl && sig(basePlan(s)) === JSON.stringify(s.tl.base);

test('有時間軸的歌: 排法對得上就採用, 每一句照順序都有人唱, 補的段落沒有歌詞', () => {
  expect(withTl.length).toBeGreaterThan(0);
  // 標記更新後排法會變, 對不上的歌自動退回原本的排法 (不算錯); 這裡只列出來, 提醒要重算
  const stale = withTl.filter(s => !uses(s)).map(s => s.id);
  if (stale.length) console.warn(`時間軸對不上現在排法的歌 (播放照原本的排法, 要重跑 live_timeline): ${stale.join(', ')}`);
  for (const s of withTl.filter(uses)) {
    const segs = plan(s) as FLReal[];
    expect(segs.length, s.id).toBe(s.tl!.segs.length);
    let next = 0;
    for (const g of segs) {
      expect(g.end - g.start, `${s.id} ${g.v}`).toBeGreaterThan(1);
      expect(g.title, `${s.id} ${g.v} 要有名稱`).not.toBe('');
      expect(g.xf ?? 0, `${s.id} ${g.v}`).toBeLessThanOrEqual(0.5);
      expect(g.pause ?? 0, `${s.id} ${g.v}`).toBeLessThanOrEqual(0.6);
      if (g.fill) expect(g.end - g.start, `${s.id} ${g.v} 補的段落太短`).toBeGreaterThan(2);
      if (g.fill) {
        expect(g.cues, s.id).toEqual([]);
        expect([g.from, g.to], s.id).toEqual([next, next - 1]);       // 掛在下一句前面
      } else {
        expect(g.from, s.id).toBe(next);
        expect(g.cues.map(c => c[0]), s.id).toEqual(Array.from({ length: g.to - g.from + 1 }, (_, d) => g.from + d));
        next = g.to + 1;
      }
    }
    expect(next, s.id).toBe(s.lines.length);
    // 能不能上架、非現場佔多少照原本的排法算 (補的不算); 長度是實際要播的
    const sum = summary(s), base = basePlan(s) as FLReal[];
    expect(sum.segs + sum.fills, s.id).toBe(segs.length);
    expect(sum.nonLive, s.id).toBe(base.filter(g => !g.live).length);
    expect(sum.duration, s.id).toBeGreaterThan(base.reduce((a, g) => a + g.end - g.start, 0) - 5);
  }
});

test('對不上就照原本的排法: 有影片播不了、從中間重排、標記變了', () => {
  const s = withTl.find(x => uses(x) && x.tl!.segs.some(g => g.f))!;
  expect(s, '至少一首有補段').toBeTruthy();
  const fill = s.tl!.segs.find(g => g.f)!;
  expect(plan(s, new Set([fill.v])).some(g => !g.gap && g.fill)).toBe(false);                   // 補段的影片播不了
  expect(plan(s, new Set(), 3).some(g => !g.gap && g.fill)).toBe(false);                        // 播到一半出錯, 從第 4 句重排
  const changed: FLSong = { ...s, tl: { ...s.tl!, base: s.tl!.base.map((b, i) => i ? b : [b[0], b[1], b[2] + 1]) as [string, number, number][] } };
  expect(sig(plan(changed))).toBe(sig(basePlan(s)));                                           // 算的時候的排法跟現在不一樣
});

const SONG = withTl.find(s => uses(s) && s.tl!.segs[0].f === 'intro' && s.tl!.segs.some(g => g.f === 'inter'))?.id;
async function open(page: Page, q = '?mock=1&speed=12', id = SONG) {
  await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient'));
  await page.goto(`/live/full/${id}/${q}`);
}
const state = (page: Page) => page.evaluate(() => (window as any).__flpMock.state() as { k: number; paused: boolean });

test('頁面上: 補的段落有自己的名稱、不佔段號, 歌詞裡是一行記號', async ({ page }) => {
  test.skip(!SONG, '沒有前奏 + 間奏都補的歌');
  await open(page);
  const items = page.locator('.flp-it');
  await expect(items.first().locator('b')).toHaveText(/^前奏/);
  expect(await page.locator('.flp-it.is-fill b', { hasText: '間奏' }).count()).toBeGreaterThan(0);
  // 段號只數有唱歌的: 前奏後面那一段是第 1 段
  await expect(items.nth(1).locator('b')).toHaveText(/^第 1 段/);
  const fills = await page.locator('.flp-it.is-fill').count();
  expect(await page.locator('.flp-fill').count()).toBe(fills);
  // 時間軸: 每一段一格, 補的是細的那種
  expect(await page.locator('.flp-seg').count()).toBe(await items.count());
  expect(await page.locator('.flp-seg.is-fill').count()).toBe(fills);
  expect(await page.locator('.flp-ln').count()).toBe(await page.evaluate(() => JSON.parse(document.querySelector<HTMLElement>('[data-flp]')!.dataset.song!).lines.length));
});

test('播放: 前奏沒有哪一句亮著, 播完自己接到第 1 段, 一路往下不卡住', async ({ page }) => {
  test.skip(!SONG, '沒有前奏 + 間奏都補的歌');
  await open(page);
  await page.locator('[data-start]').click();
  await expect.poll(async () => (await state(page)).k).toBe(0);
  await expect(page.locator('.flp-ln.cur')).toHaveCount(0);
  await expect.poll(async () => (await state(page)).k, { timeout: 20000 }).toBeGreaterThanOrEqual(1);
  await expect(page.locator('.flp-ln.cur')).toHaveCount(1);
  await expect.poll(async () => (await state(page)).k, { timeout: 30000 }).toBeGreaterThanOrEqual(3);
  await expect(page.locator('[data-start]')).toBeHidden();
  // 點歌詞裡的間奏記號可以跳過去
  await page.locator('.flp-fill').nth(1).click();
  const n = +(await page.locator('.flp-fill').nth(1).getAttribute('data-n'))!;
  await expect.poll(async () => (await state(page)).k).toBe(n);
});

// 現場影片從前奏或間奏開始放的段落 (最長的前面有 19 秒音樂): 歌詞要等唱到第一句才亮 (起音前 0.1 秒), 一換段就亮會早十幾秒
const opening = songs.flatMap(s => (plan(s) as FLReal[]).map((g, i) => ({ id: s.id, g, i, lead: g.fill ? 0 : g.cues[0][1] - g.start })))
  .filter(x => x.lead > 6).sort((a, b) => a.lead - b.lead);
for (const [name, x] of [['整首的第一段', opening.find(x => x.i === 0)], ['中間的段落', opening.find(x => x.i > 0)]] as const) test(`一段的前面帶著前奏或間奏, 唱到第一句才亮: ${name}`, async ({ page }) => {
  test.skip(!x, '沒有這樣的段落');
  const { id, g, i, lead } = x!, cue = g.cues[0][1];
  // 每換一句記一次: 那時候聽到的影片播到第幾秒、歌詞上亮著的是哪一句 (有的句子只亮不到一秒, 事後再看會錯過)
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const w = window as any; w.__lit = [];
    document.querySelector('[data-flp]')!.addEventListener('flp:line', e => {
      const l = (e as CustomEvent).detail; if (w.__lit.at(-1)?.l === l) return;
      w.__lit.push({ l, t: w.__flpMock.probe().filter((p: any) => p.on && p.vol > 0).sort((a: any, b: any) => b.vol - a.vol)[0]?.t, cur: document.querySelector<HTMLElement>('.flp-ln.cur')?.dataset.l });
    });
  }));
  const lit = () => page.evaluate(() => (window as any).__lit as { l: number; t: number; cur?: string }[]);
  await open(page, '?mock=1&speed=4', id);
  await page.locator('[data-start]').click();
  await page.evaluate(i => { (window as any).__lit = []; document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.click(); }, i);
  await expect.poll(async () => (await lit()).length, { timeout: lead * 250 + 8000 }).toBeGreaterThan(1);
  const [music, first] = await lit();
  expect([music.l, music.cur], '還沒唱').toEqual([-1, undefined]);
  expect([first.l, first.cur]).toEqual([g.from, String(g.from)]);
  expect(first.t, '太早亮').toBeGreaterThan(cue - .1 - .3);
  expect(first.t, '太晚亮').toBeLessThan(cue + 1);
});

// 影片實際比資料短 (片尾播不到排定的結束點): 接點要跟著往前挪, 拍子才不會往前跳。
// 真的 YouTube 上 139 個接點有 49 個是這樣 (中位數少 0.15 秒, 最多 0.64 秒)。&short= 讓每支影片都再短這麼多。
// 這裡照播放器的規則 (clip() / splice()) 算每個接點該怎麼補, 再用假播放器真的播一次, 量聽到的對不對。
const PAD = 0.1, PAD_MIN = 0.03, HOLE = 0.05;
type Junction = { id: string; i: number; a: FLReal; b: FLReal; short: number; shift: number; rest: number; pad: number; pause: number };
const junctions = (cut: number): Junction[] => withTl.filter(uses).flatMap(s => {
  const segs = plan(s) as FLReal[], dur = (v: string) => s.shorts.find(x => x.v === v)?.dur ?? s.tl!.src?.[v]?.dur ?? Infinity;
  return segs.slice(0, -1).map((a, i) => {
    const b = segs[i + 1], D = dur(a.v) - cut, p0 = b.pause ?? 0;
    // 片尾前留 0.1 秒; 下一段補不上少播的 (它從影片開頭起) / 前面本來就要空一小段的, 只留一拍
    const pad = p0 || a.end - (D - PAD) > b.start + 0.02 ? PAD_MIN : PAD;
    const short = Math.max(0, a.end - (D - pad)), shift = Math.min(short, b.start), rest = short - shift;
    // 補不上的 (rest): 下一段晚 rest 秒進來拍子才準。本來就要空的, 加進空白; 本來連著的, 扣掉重疊中間會靜 rest − xf 秒,
    // 滿 0.05 秒才照做, 不滿的只拿重疊去抵 (上一段一停就接, 拍子早一點點)
    const ov = b.xf ?? 0, add = rest <= 0.02 ? 0 : p0 || rest - ov >= HOLE ? rest : Math.min(rest, ov);
    return { id: s.id, i, a, b, short, shift, rest, pad, pause: p0 + add };
  }).filter(j => j.a.v !== j.b.v && (j.b.xf != null || !!j.b.pause) && j.short > 0.02 && j.short <= 1);
});
const shortest = (list: Junction[]) => list.sort((x, y) => (x.a.end - x.a.start) - (y.a.end - y.a.start))[0];
const CUT = junctions(0.4), ASIS = junctions(0);
const holed = shortest(CUT.filter(j => !!j.b.pause && j.rest > 0.3));
const CASES: { name: string; q: string; speed: number; j?: Junction; loop?: boolean; seamless?: boolean }[] = [
  { name: '下一段前面夠長 → 整個提早開始', q: '&short=0.4', speed: 4, j: shortest(CUT.filter(j => j.b.xf != null && j.rest === 0 && j.shift > 0.3)) },
  { name: '下一段從影片開頭起, 少的那段影片裡真的沒有 → 留等長的空白', q: '&short=0.4', speed: 4, j: shortest(CUT.filter(j => j.b.xf != null && !j.b.pause && j.rest > 0.3)) },
  { name: '下一段前面本來就要空一小段 → 空白加長, 不重疊', q: '&short=0.4', speed: 4, j: holed },
  { name: '片尾會自己跳回開頭的影片 (嵌入的 Shorts) → 空白照留, 聽不到開頭', q: '&short=0.4&loopend', speed: 4, j: holed, loop: true },
  // 不快轉: 要量有沒有聽得到的空白 (快轉時一拍的音量是好幾倍長, 量不準)
  { name: '下一段從影片開頭起, 兩段其實連著 → 播到片尾前一拍, 一停就接, 不留空白', q: '', speed: 1, seamless: true,
    j: shortest(ASIS.filter(j => j.b.xf != null && !j.b.pause && j.pad === PAD_MIN && j.rest > 0.02 && j.rest - j.b.xf < HOLE)) },
];
type Probe = { v: string; t: number; on: boolean; vol: number };
for (const { name, q, speed, j, loop, seamless } of CASES) test(`上一段播不到排定的結束點, 拍子照樣對得上: ${name}`, async ({ page }) => {
  test.skip(!j, '資料裡沒有這種接點');
  const { id, i, a, b } = j!, len = a.end - a.start;
  test.setTimeout(len / speed * 1000 + 30000);
  await open(page, `?mock=1&speed=${speed}${q}`, id);
  // 每 ~4 ms 記一次兩支播放器真正播到哪、有沒有聲音
  await page.evaluate(() => {
    const w = window as any; w.__rec = [];
    setInterval(() => w.__rec.push({ w: performance.now(), p: w.__flpMock.probe() }), 1);
  });
  await page.locator(`.flp-ln[data-n="${i}"], .flp-fill[data-n="${i}"]`).first().click();   // 從接點前那一段播起 (歌詞兩種版面都點得到)
  await expect.poll(async () => (await state(page)).k, { timeout: len / speed * 1000 + 15000 }).toBe(i + 1);
  await page.waitForTimeout(300);
  const rec = await page.evaluate(() => (window as any).__rec as { w: number; p: Probe[] }[]);
  const got = await page.evaluate(n => { const s = (window as any).__flpMock.segs()[n]; return { start: s.start as number, pause: (s.pause ?? 0) as number }; }, i + 1);
  const of = (r: { p: Probe[] }, v: string) => r.p.find(x => x.v === v);
  // 實際聽到的: 下一段出聲的那一刻, 它的位置跟上一段 (停了就照原速往後推) 差多少。排定是 b 的 start + xf 對 a 的 end (+ 空白)
  const jb = rec.findIndex(r => { const x = of(r, b.v); return !!x && x.on && x.vol > 0; });
  expect(jb, '下一段有出聲').toBeGreaterThan(0);
  // 上一段最後一筆還在片尾附近播著的 (片尾自己跳回開頭的影片, 被停住之前可能已經跳回去: 那幾筆的位置在開頭, 不能拿來推)
  const nearEnd = (r: { p: Probe[] }) => { const x = of(r, a.v); return !!x && x.on && x.t > a.end - 2; };
  let ja = jb;
  while (ja >= 0 && !nearEnd(rec[ja])) ja--;
  expect(ja, '上一段播過').toBeGreaterThanOrEqual(0);
  const tb = of(rec[jb], b.v)!.t, ta = of(rec[ja], a.v)!.t + (rec[jb].w - rec[ja].w) / 1000 * speed;
  const err = (tb - b.start - (b.xf ?? 0)) - (ta - a.end - (b.pause ?? 0));
  // 沒留空白的 (兩段連著): 少播的那一點點就是跳過去了, 下一段早這麼多
  const want = j!.rest <= 0.02 ? 0 : j!.rest - (j!.pause - (b.pause ?? 0));
  expect(Math.abs(err - want), `${id} ${i}>${i + 1} 接點偏了 ${(err * 1000).toFixed(0)} ms, 應該是 ${(want * 1000).toFixed(0)} ms (完全沒補的話 ${(j!.short * 1000).toFixed(0)} ms)`).toBeLessThan(Math.max(0.06, 0.03 * speed));   // 假播放器按了 10 ms 就出聲, 播放器一開始當 60 ms 算: 第一個接點本來就會早一點
  // 怎麼補的: 下一段提早開始; 它前面沒那麼多 (影片開頭) 的, 剩下的變成空白 (或不留, 見上面的規則)
  expect(got.start).toBeCloseTo(b.start - j!.shift, 2);
  expect(got.pause).toBeCloseTo(j!.pause, 2);
  // 上一段最後一次有聲音 → 下一段出聲, 中間靜了多久
  let jo = jb;
  while (jo >= 0 && !(of(rec[jo], a.v)?.on && of(rec[jo], a.v)!.vol > 0.02)) jo--;
  const gap = (rec[jb].w - rec[Math.max(0, jo)].w) / 1000 * speed;
  if (seamless) expect(gap, `${id} ${i}>${i + 1} 中間靜了 ${(gap * 1000).toFixed(0)} ms`).toBeLessThan(0.06);
  // 片尾自己跳回開頭的: 過了片尾之後不能再聽到這支的前面
  if (loop) {
    const near = rec.findIndex(r => { const x = of(r, a.v); return !!x && x.on && x.t > a.end - 2; });
    const again = rec.slice(near).filter(r => { const x = of(r, a.v); return !!x && x.on && x.vol > 0 && x.t < a.end - 2; });
    expect(again.length, `${id} ${i}>${i + 1} 片尾之後又聽到開頭 ${again.length} 筆`).toBe(0);
  }
});

