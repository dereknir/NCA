import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { plan, summary, type FLSong } from '../src/lib/fullLive';
import { liveLines, partialPlan, partialSongs, partialSummary, planOf, playable, usable, type PLExtra, type PLReal, type PLSong } from '../src/lib/partialLive';

// 留席的資料: 錄音室版當底, 有現場的句子換成現場 shorts (data/partial_live_timeline.json → src/data/partial_live.json)
// 短片越審越多, 歌會一首一首搬到完整 Live: 這裡不寫死哪一首、幾首, 數字都跟另一條路算出來的比
const J = (p: string) => JSON.parse(readFileSync(p, 'utf-8'));
const full = J('src/data/full_live.json').songs as FLSong[];
const extra = J('src/data/partial_live.json').songs as Record<string, PLExtra>;
const songs = partialSongs(full, extra);
const ready = songs.filter(playable);
const OTHER_TEMPO = new Set(['nishina-momo']);           // 現場的速度跟錄音室版差兩成: 拍子和總長本來就對不齊
const real = (s: PLSong, bad?: Set<string>, from?: number) => partialPlan(s, bad, from).map(g => { expect(g.gap, `${s.id} 有空的句子`).toBeFalsy(); return g as PLReal; });
/** 每一句照順序剛好唱一次, 都在那一段播的範圍裡; 每一段不是現場就是錄音室版 (MV 等其他影片不拿來補) */
function sungOnce(s: PLSong, segs: PLReal[], from = 0) {
  let next = from;
  for (const g of segs) {
    const at = `${s.id} ${g.v} ${g.start}`;
    expect(!!g.studio, `${at} 不是現場就是錄音室版`).toBe(!g.live);
    if (g.fill) { expect(g.cues, s.id).toEqual([]); continue; }
    expect(g.from, s.id).toBe(next);
    expect(g.cues.map(c => c[0]), s.id).toEqual(Array.from({ length: g.to - g.from + 1 }, (_, d) => g.from + d));
    for (const [l, t] of g.cues) { expect(t, `${at} 第 ${l + 1} 句`).toBeGreaterThan(g.start - 0.3); expect(t, `${at} 第 ${l + 1} 句`).toBeLessThan(g.end); }
    next = g.to + 1;
  }
  expect(next, s.id).toBe(s.lines.length);
}

test('留席的歌跟完整 Live 不重複, 每一首都算得出還差幾則', () => {
  const done = full.filter(s => summary(s).complete).map(s => s.id);
  expect(songs.map(s => s.id).filter(id => done.includes(id))).toEqual([]);
  expect(songs.length + done.length).toBe(full.length);
  for (const s of songs) {
    expect(s.need > 0, s.id).toBe(liveLines(s).includes(false));
    expect(liveLines(s), s.id).toHaveLength(s.lines.length);
  }
});

test('完整 Live 的歌走同一個入口, 排法跟原本一樣', () => {
  for (const s of full.filter(s => summary(s).complete)) expect(planOf(s), s.id).toEqual(plan(s));
});

test('頁面用的資料跟來源一致: 改了接法要重跑 build_full_live.py', () => {
  type Src = Record<string, unknown> & { hold?: boolean; segs?: unknown[] };
  const src = J('data/partial_live_timeline.json').songs as Record<string, Src>, out = extra as unknown as Record<string, Record<string, unknown>>;
  const pick = (s: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter(k => k in s).map(k => [k, s[k]]));
  expect(Object.keys(out).sort()).toEqual(Object.keys(src).sort());
  for (const [id, s] of Object.entries(src)) {
    const has = ['ref', 'at', 'rate', 'wait', 'no'].filter(k => s[k] && Object.keys(Object(s[k])).length + (typeof s[k] === 'number' ? 1 : 0));
    expect(pick(out[id], ['ref', 'at', 'rate', 'wait', 'no']), id).toEqual(pick(s, has));
    expect(out[id].tl, `${id} 的接法`).toEqual(s.segs?.length && !s.hold ? pick(s, ['base', 'segs', 'src', 'known']) : undefined);
  }
});

test('可以播的歌 = 接好了、沒有先壓著、還沒進完整 Live 的', () => {
  const made = J('data/partial_live_timeline.json').songs as Record<string, { segs?: unknown[]; hold?: boolean }>;
  const want = full.filter(s => made[s.id]?.segs?.length && !made[s.id].hold && !summary(s).complete).map(s => s.id);
  expect(ready.map(s => s.id)).toEqual(want);
});

test('可以播的歌: 每一句都有人唱, 接點和音量在範圍內, 總長等於錄音室版有聲音的長度', () => {
  // 多審到一支 short 補到錄音室版唱的句子, 算好的接法就過期, 播放改成當場排的 (不算錯); 這裡只列出來, 提醒要重算
  const stale = ready.filter(s => !usable(s)).map(s => s.id);
  if (stale.length) console.warn(`接法過期的歌 (播放改用當場排的, 要重跑 partial_live): ${stale.join(', ')}`);
  for (const s of ready.filter(usable)) {
    const segs = real(s), sum = partialSummary(s);
    expect(segs.length, s.id).toBe(s.tl!.segs.length);
    sungOnce(s, segs);
    for (const g of segs) {
      const at = `${s.id} ${g.v} ${g.start}`;
      expect(!!g.studio, at).toBe(g.v === s.ref!.v);
      expect(g.end - g.start, `${at} 太短, 下一段來不及預載`).toBeGreaterThan(2.5);
      expect(g.end, at).toBeLessThanOrEqual(g.studio ? s.ref!.dur : (s.shorts.find(x => x.v === g.v)?.dur ?? Infinity) + 0.05);
      expect(g.pause ?? 0, at).toBeLessThanOrEqual(OTHER_TEMPO.has(s.id) ? 1 : 0.6);
      expect(g.xf ?? 0, at).toBeLessThanOrEqual(0.5);
      expect(g.gain ?? 1, at).toBeGreaterThanOrEqual(0.45);
      expect(g.gain ?? 1, at).toBeLessThanOrEqual(1);
    }
    if (!OTHER_TEMPO.has(s.id)) expect(Math.abs(sum.duration - (s.ref!.e - s.ref!.s)), s.id).toBeLessThan(2);
    expect(sum.live, s.id).toBe(liveLines(s).filter(Boolean).length);
    expect(s.at!.every((t, i) => !i || t > s.at![i - 1]), `${s.id} 句子時間要遞增`).toBe(true);
  }
});

test('當場排的也有音量倍數: 量過的影片照量過的, 新的影片用中間值', () => {
  for (const s of ready.filter(usable)) {
    const level = new Map(real(s).map(g => [g.v, g.gain ?? 1])), base = real(s, new Set(), 1);
    for (const g of base) if (level.has(g.v)) expect(g.gain ?? 1, `${s.id} ${g.v}`).toBe(level.get(g.v));
    for (const g of base) { expect(g.gain ?? 1, s.id).toBeGreaterThanOrEqual(0.45); expect(g.gain ?? 1, s.id).toBeLessThanOrEqual(1); }
  }
});

test('影片播不了、從中間重排、標了新的 shorts: 當場重排, 沒有現場的句子還是錄音室版唱', () => {
  for (const s of ready) {
    const live = s.tl!.base.find(b => b[0] !== s.ref!.v)!;
    const lost = real(s, new Set([live[0]]));
    expect(lost.some(g => g.v === live[0]), s.id).toBe(false);
    sungOnce(s, lost);
    sungOnce(s, real(s, new Set(), 3), 3);
    const lit = liveLines(s), a = lit.indexOf(false);        // 第一段沒有現場的句子, 補一支新的 shorts 進去
    if (a < 0) continue;
    let b = a; while (lit[b + 1] === false) b++;
    const am = Array.from({ length: b - a + 1 }, (_, d): [number, number] => [a + d, 1 + d * 3]), end = 1 + am.length * 3;
    const more = real({ ...s, shorts: [...s.shorts, { v: 'new', title: 'new', views: 0, dur: end + 10, live: true, type: 'live', am, end }] });
    expect(more.filter(g => g.v === 'new').map(g => [g.from, g.to]), s.id).toEqual([[a, b]]);
    sungOnce(s, more);
  }
});
