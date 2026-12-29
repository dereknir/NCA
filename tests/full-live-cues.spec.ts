import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { plan, summary, type FLSong, type FLSeg, type FLReal } from '../src/lib/fullLive';

// 完整 Live 的歌詞時間 (shorts[].lc): 每一句實際開口的秒數是另外量的
// (scripts/full_live_cues.py → data/full_live_cues.json → build_full_live.py), 歌詞照它亮。
// 它只管歌詞: 排法、切點、重疊、音量都要跟沒有它的時候一模一樣。
// 同一支腳本也量換手之後前一句的尾音由下一段唱到幾秒 (songs[].keep → seg.keep), 歌詞那一句留到那時候。
test.skip(({ isMobile }) => !!isMobile, '跟版面無關, 桌機測一次');

const songs = (JSON.parse(readFileSync('src/data/full_live.json', 'utf-8')).songs as FLSong[]).filter(s => summary(s).complete);
const real = (segs: FLSeg[]) => segs.filter((g): g is FLReal => !g.gap);
/** 同一首歌, 拿掉歌詞時間和尾音 */
const bare = ({ keep, ...s }: FLSong): FLSong => ({ ...s, shorts: s.shorts.map(({ lc, ...x }) => x) });
/** 一段裡跟歌詞無關的部分 */
const cut = ({ cues, voice, keep, ...g }: FLReal) => g;

test('資料: 量過的句子都是那支影片標到的句子, 秒數在影片裡', () => {
  const measured = songs.flatMap(s => s.shorts.filter(x => x.lc).map(x => ({ s, x })));
  expect(measured.length, '上架的歌有量過歌詞時間').toBeGreaterThan(0);
  for (const { s, x } of measured) {
    const has = new Set(x.am.map(a => a[0]));
    for (const [l, t] of x.lc!) {
      expect(has.has(l), `${s.id} ${x.v} 第 ${l + 1} 句沒有標註`).toBe(true);
      expect(t, `${s.id} ${x.v} 第 ${l + 1} 句`).toBeGreaterThanOrEqual(0);
      if (!x.long && x.dur) expect(t, `${s.id} ${x.v} 第 ${l + 1} 句`).toBeLessThan(x.dur);
    }
  }
});

test('歌詞時間只動歌詞: 段落、切點、重疊、音量跟沒有它的時候一樣, 淡入算到的起音也是', () => {
  let moved = 0;
  for (const s of songs) {
    const a = real(plan(bare(s))), b = real(plan(s));
    expect(b.map(cut), s.id).toEqual(a.map(cut));
    b.forEach((g, i) => {
      expect(g.cues.map(c => c[0]), `${s.id} 第 ${i} 段亮的句子`).toEqual(a[i].cues.map(c => c[0]));
      if (!g.cues.length) return;
      expect(g.voice ?? g.cues[0][1], `${s.id} 第 ${i} 段切點那一份的起音`).toBe(a[i].cues[0][1]);
      moved += g.cues.filter((c, k) => c[1] !== a[i].cues[k][1]).length;
    });
  }
  expect(moved, '有句子的歌詞時間跟切點那一份不一樣').toBeGreaterThan(0);
});

test('一段裡的句子照順序亮: 後一句一定比前一句晚 (沒量到的句子夾在量過的中間也一樣)', () => {
  for (const s of songs) real(plan(s)).forEach((g, i) => g.cues.forEach((c, k) => {
    if (k) expect(c[1], `${s.id} 第 ${i} 段第 ${c[0] + 1} 句`).toBeGreaterThan(g.cues[k - 1][1]);
  }));
});

test('換手時的尾音: 留著的是上一段的最後一句, 在這一段裡、第一句開口之前唱完; 切入點對不上的不採用', () => {
  let n = 0;
  for (const s of songs) {
    const segs = real(plan(s));
    segs.forEach((g, i) => {
      if (!g.keep) return;
      n++;
      const what = `${s.id} 第 ${i} 段`, prev = segs[i - 1];
      expect(prev && !prev.fill, `${what}: 前面是有唱歌的段落`).toBe(true);
      expect(g.keep[0], what).toBe(prev.to);
      expect(g.keep[0], what).toBe(g.from - 1);
      expect(g.keep[1], `${what}: 唱到切入點之後`).toBeGreaterThan(g.start);
      expect(g.keep[1], `${what}: 在這一段裡唱完`).toBeLessThanOrEqual(g.end);
      if (!g.fill) expect(g.keep[1], `${what}: 第一句開口之前`).toBeLessThan(g.cues[0][1]);
    });
    // 切入點挪過 (排法變了): 量到的那一筆不能再用
    if (!s.keep) continue;
    const moved: FLSong = { ...s, keep: Object.fromEntries(Object.entries(s.keep).map(([v, a]) => [v, a.map(([l, at, to]): [number, number, number] => [l, at + 1, to + 1])])) };
    expect(real(plan(moved)).filter(g => g.keep), `${s.id}: 切入點對不上`).toEqual([]);
  }
  expect(n, '有量到尾音的接點').toBeGreaterThan(0);
});
