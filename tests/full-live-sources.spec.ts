import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { basePlan, plan, type FLReal, type FLShort, type FLSong } from '../src/lib/fullLive';

// 完整 Live 每一句由誰唱的順位: 現場的 shorts → 官方長片的現場 → MV 等其他版本。
// 有 shorts 唱得完整的句子不能排給長片; 長片只唱 shorts 沒拍到的句子, 以及前奏 / 間奏 / 尾奏。
// 這裡不寫死哪一首、哪一句: 真的資料全部掃過, 規則另外用假歌驗
const songs = JSON.parse(readFileSync('src/data/full_live.json', 'utf-8')).songs as FLSong[];

/** 只拿某一類影片來排, 排得到的句子 = 這一類有人唱得完整的句子 */
function sungBy(song: FLSong, keep: (s: FLShort) => boolean): boolean[] {
  const a = new Array<boolean>(song.lines.length).fill(false);
  for (const g of basePlan({ ...song, tl: undefined, shorts: song.shorts.filter(keep) })) if (!g.gap) a.fill(true, g.from, g.to + 1);
  return a;
}
const isLong = (song: FLSong, v: string) => song.shorts.some(s => s.v === v && s.long);

test('有現場 shorts 唱得完整的句子, 排出來不是長片也不是其他版本; 有現場長片的句子不是其他版本', () => {
  for (const song of songs) {
    const byShort = sungBy(song, s => s.live && !s.long), byLive = sungBy(song, s => s.live);
    // 原本的排法 (basePlan) 和實際要播的 (plan: 對得上就用照原版時間軸接好的) 都要守
    for (const [name, segs] of [['basePlan', basePlan(song)], ['plan', plan(song)]] as const) {
      for (const g of segs) {
        if (g.gap || g.fill) continue;
        for (let l = g.from; l <= g.to; l++) {
          const at = `${song.id} 第 ${l + 1} 句 (${name}: ${g.v})`;
          if (byShort[l]) expect(g.live && !isLong(song, g.v), `${at} 有 shorts 唱得完整`).toBe(true);
          else if (byLive[l]) expect(g.live, `${at} 有現場的長片`).toBe(true);
        }
      }
    }
  }
});

// 假歌: 10 句, 每句 4 秒。A 拍到第 1〜4 句, B 拍到第 7〜10 句; 長片那一塊標了第 3〜8 句 (一支就能從第 3 句唱到第 8 句)
const short = (v: string, from: number, to: number, more: Partial<FLShort> = {}): FLShort => ({
  v, title: v, views: 0, dur: (to - from + 1) * 4 + 6, live: true, type: 'live',
  am: Array.from({ length: to - from + 1 }, (_, d): [number, number] => [from + d, 1 + d * 4]), end: 1 + (to - from + 1) * 4, ...more,
});
const fake = (...shorts: FLShort[]): FLSong => ({
  id: 'a', title: 'a', lines: Array.from({ length: 10 }, (_, i) => ({ ja: `第${i + 1}句`, zh: '' })), L: new Array(10).fill(4), shorts,
});
const A = short('A', 0, 3), B = short('B', 6, 9), LONG = short('LONG', 2, 7, { long: true, dur: 3000 });
const who = (song: FLSong, bad?: Set<string>) => basePlan(song, bad).map(g => g.gap ? `缺${g.from + 1}` : `${g.v}:${g.from + 1}-${g.to + 1}`).join(' ');

test('規則: 長片只唱 shorts 沒拍到的句子, 就算它一支能連著唱過去', () => {
  expect(who(fake(A, B, LONG))).toBe('A:1-4 LONG:5-6 B:7-10');
  // 排在前面或後面結果一樣
  expect(who(fake(LONG, A, B))).toBe('A:1-4 LONG:5-6 B:7-10');
});

test('規則: 多了一支 short 拍到長片唱的句子, 那幾句自動換成 short', () => {
  expect(who(fake(A, B, LONG, short('C', 4, 4)))).toBe('A:1-4 C:5-5 LONG:6-6 B:7-10');
  expect(who(fake(A, B, LONG, short('C', 4, 5)))).toBe('A:1-4 C:5-6 B:7-10');
});

test('規則: short 沒唱完的最後一句、列在不准唱的句子, 才留給長片', () => {
  // A 的第 4 句沒唱完 (沒有確認過的結束時間, 影片也不夠長)
  const cut = short('A', 0, 3, { end: undefined, dur: 14 });
  expect(who(fake(cut, B, LONG))).toBe('A:1-3 LONG:4-6 B:7-10');
  // B 的第 7 句不准用 (overrides 的 avoid)
  expect(who(fake(A, short('B', 6, 9, { no: [6] }), LONG))).toBe('A:1-4 LONG:5-7 B:8-10');
});

test('規則: 現場的長片排在 MV 前面; 都沒有現場才用 MV, 一接得回 shorts 就換回去', () => {
  const mv = short('MV', 3, 8, { live: false, type: 'mv' });
  expect(who(fake(A, B, LONG, mv))).toBe('A:1-4 LONG:5-6 B:7-10');
  expect(who(fake(A, B, mv))).toBe('A:1-4 MV:5-6 B:7-10');
  // 長片不是現場 (錄音室音源) 的時候跟 MV 同一級, 一樣不搶 shorts 的句子
  const audio = short('AUDIO', 2, 7, { long: true, live: false, type: 'audio', dur: 240 });
  expect(who(fake(A, B, audio))).toBe('A:1-4 AUDIO:5-6 B:7-10');
});

test('規則: short 播不了的時候, 它的句子退回給長片', () => {
  expect(who(fake(A, B, LONG), new Set(['B']))).toBe('A:1-4 LONG:5-8 缺9 缺10');
  expect((basePlan(fake(A, B, LONG), new Set(['A'])).filter(g => !g.gap) as FLReal[]).map(g => `${g.v}:${g.from + 1}-${g.to + 1}`).join(' ')).toBe('LONG:3-6 B:7-10');
});
