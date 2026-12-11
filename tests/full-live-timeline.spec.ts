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
async function open(page: Page, q = '?mock=1&speed=12') {
  await page.route('**/*', route => route.request().url().startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient'));
  await page.goto(`/live/full/${SONG}/${q}`);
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
