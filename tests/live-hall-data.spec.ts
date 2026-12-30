import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { basePlan, KIND, summary, type FLSong } from '../src/lib/fullLive';
import { liveLines, partialSongs, planOf, playable, segDur, usable, type PLExtra, type PLSong } from '../src/lib/partialLive';
import { hallRows, needText, type HallRow, type Seat } from '../src/lib/liveHall';

// 座位表 (src/lib/liveHall.ts): 一首歌一排, 一句一個座位, 分成完整 Live 和留席兩邊。
// 短片越審越多, 空椅會變少、歌會搬到完整 Live: 這裡不寫死哪一首、幾句, 數字都跟另一條路算出來的比;
// 規則本身 (哪些句子站著、坐著、空著, 怎麼排) 另外用假歌驗, 不靠今天的資料
const J = (p: string) => JSON.parse(readFileSync(p, 'utf-8'));
const songs = J('src/data/full_live.json').songs as FLSong[];
const extra = J('src/data/partial_live.json').songs as Record<string, PLExtra>;
const hall = hallRows(), rows: HallRow[] = [...hall.full, ...hall.partial];
const count = (r: HallRow, s: Seat) => r.seats.filter(x => x === s).length;
const ids = (list: HallRow[]) => list.map(r => r.song.id);

test('每一句一個座位; 坐著的只有完整 Live 有, 留席只有站著和空椅', () => {
  for (const r of rows) {
    expect(r.seats, r.song.id).toHaveLength(r.song.lines.length);
    expect(count(r, 'live') + count(r, 'other') + count(r, 'none'), r.song.id).toBe(r.song.lines.length);
    expect(count(r, 'live'), `${r.song.id} 一句現場都沒有`).toBeGreaterThan(0);
    if (!r.complete) expect(count(r, 'other'), r.song.id).toBe(0);
  }
});

test('座位跟實際會播的一樣: 站著的那句播現場, 坐著的播其他影片, 空椅的那句由錄音室版唱或直接跳過', () => {
  for (const r of rows) {
    // 還不能播的歌: 只拿現場的短片來排, 排得到的才算有現場 (有 MV 也不算)
    const plan = r.playable ? planOf(r.song) : basePlan({ ...r.song, tl: undefined, shorts: r.song.shorts.filter(s => s.live) });
    r.seats.forEach((seat, l) => {
      const at = `${r.song.id} 第 ${l + 1} 句`, seg = plan.find(g => !g.gap && l >= g.from && l <= g.to), g = seg && !seg.gap ? seg : undefined;
      // 站著的一定有一支標過這一句的現場短片
      if (seat === 'live') expect(r.song.shorts.some(s => s.live && s.am.some(a => a[0] === l)), at).toBe(true);
      if (r.complete) {
        expect(g ? (g.live ? 'live' : 'other') : 'none', at).toBe(seat);
        if (seat === 'none') expect(r.song.skip, `${at} 沒有影片, 也不在確認跳過的清單裡`).toContain(l);
      } else {
        expect(!g || g.v === (r.song as PLSong).ref?.v ? 'none' : 'live', at).toBe(seat);
        if (r.playable) expect(g, `${at} 沒有人唱`).toBeTruthy();
      }
    });
    if (r.complete) expect(count(r, 'other'), r.song.id).toBe(summary(r.song).nonLiveLines);
  }
});

test('完整 Live 和留席不重複, 合起來不漏; 沒列的歌一句現場都沒有', () => {
  expect(new Set(ids(rows)).size).toBe(rows.length);
  const complete = songs.filter(s => summary(s).complete).map(s => s.id);
  expect(ids(hall.full).sort()).toEqual([...complete].sort());
  expect(hall.full.every(r => r.complete) && hall.partial.every(r => !r.complete)).toBe(true);
  const left = songs.filter(s => !ids(rows).includes(s.id));
  for (const s of partialSongs(left, extra)) expect(liveLines(s).some(Boolean), s.id).toBe(false);
  expect(left.filter(s => complete.includes(s.id))).toEqual([]);
});

test('順序: 兩邊都照句數由少到多, 一樣多照 id; 清單頁照這個順序', () => {
  for (const list of [hall.full, hall.partial]) list.slice(1).forEach((r, i) => {
    const p = list[i], at = `${p.song.id} → ${r.song.id}`;
    expect(r.seats.length, at).toBeGreaterThanOrEqual(p.seats.length);
    if (r.seats.length === p.seats.length) expect(r.song.id > p.song.id, at).toBe(true);
  });
  const html = readFileSync('dist/live/full/index.html', 'utf-8');
  const shown = [...new Set([...html.matchAll(/href="\/live\/full\/([^"/]+)\/"/g)].map(m => m[1]))];
  expect(shown).toEqual(ids(hall.full));
});

test('連結: 完整 Live 和能播的留席連到播放頁, 其他連到歌詞頁, 每一頁都在', () => {
  for (const r of rows) {
    const id = r.song.id, can = r.complete || playable(r.song as PLSong);
    expect(r.playable, id).toBe(can);
    expect(r.href, id).toBe(r.complete ? `/live/full/${id}/` : can ? `/live/partial/${id}/` : `/translations/${id}/`);
    expect(readFileSync(`dist${r.href}index.html`, 'utf-8').length, r.href).toBeGreaterThan(0);
    expect(r.need > 0, id).toBe(!r.complete && r.seats.includes('none'));
    if (r.playable) expect([r.segs, Math.round(r.duration)], id).toEqual([
      planOf(r.song).filter(g => !g.gap && !g.fill).length,
      Math.round(planOf(r.song).reduce((a, g) => a + (g.gap ? g.len : segDur(g) - (g.xf ?? 0) + (g.pause ?? 0)), 0))]);
  }
});

test('坐著的那幾句知道播的是哪一種影片, 其他句沒有', () => {
  for (const r of rows) {
    expect(r.kinds, r.song.id).toHaveLength(r.seats.length);
    r.seats.forEach((seat, l) => {
      const at = `${r.song.id} 第 ${l + 1} 句`;
      if (seat !== 'other') return expect(r.kinds[l], at).toBeUndefined();
      const g = planOf(r.song).find(g => !g.gap && l >= g.from && l <= g.to), v = g && !g.gap ? g.v : '';
      expect(r.kinds[l], at).toBe(KIND[r.song.shorts.find(s => s.v === v)!.type] ?? '其他版本');
    });
  }
});

test('讀螢幕的名稱: 句數、有現場的句數、差幾則都跟座位一樣', () => {
  for (const r of rows) {
    const n = r.seats.length, live = count(r, 'live'), nums = r.label.slice(r.song.title.length).match(/\d+/g)!.map(Number);
    expect(r.label.startsWith(`${r.song.title}，`), r.label).toBe(true);
    if (!r.complete) { expect(nums, r.label).toEqual(r.need ? [n, live, r.need] : [n, live]); if (r.need) expect(r.label).toContain(needText(r.need)); }
    else if (live === n) { expect(nums, r.label).toEqual([n]); expect(r.label).toContain('都有現場'); }
    else { expect(nums, r.label).toEqual(count(r, 'none') ? [n, n - count(r, 'none'), live] : [n, live]); expect(r.label).not.toContain('都有現場'); }
  }
});

/** 連在一起的空椅各有幾張 */
const gaps = (r: HallRow) => (r.seats.map(s => s === 'none' ? 'n' : '-').join('').match(/n+/g) ?? []).map(g => g.length);

test('還差幾則跟空椅對得上: 不比缺口少, 一則最多補 6 句; 分享圖上還沒顯影的格子也不比它多', () => {
  for (const r of hall.partial) {
    const g = gaps(r), empty = count(r, 'none'), id = r.song.id;
    expect(r.need, `${id} 有 ${g.length} 個缺口`).toBeGreaterThanOrEqual(g.length);
    expect(r.need * 6, `${id} 有 ${empty} 張空椅`).toBeGreaterThanOrEqual(empty);
    expect(r.need, id).toBeLessThanOrEqual(empty);
    expect(r.need, id).toBe(g.reduce((a, n) => a + Math.ceil(n / 6), 0));
    // 分享圖一段一格 (scripts/og-live-partial.mjs), 錄音室版唱的那幾格是缺的
    if (r.playable) expect(planOf(r.song).filter(s => !s.gap && s.to >= s.from && !s.live).length, id).toBeLessThanOrEqual(r.need);
  }
});

/* ---------- 規則 (假歌) ---------- */
/** live / other = 哪幾句有現場 / 有其他影片 [從, 到], 從 0 起算 */
function fake(id: string, ja: string[], live: [number, number][], other: [number, number][] = []): FLSong {
  const short = (live: boolean) => ([a, b]: [number, number], k: number) => {
    const am = Array.from({ length: b - a + 1 }, (_, d): [number, number] => [a + d, 1 + d * 4]), end = 1 + am.length * 4;
    return { v: `${id}-${live ? 'live' : 'mv'}-${k}`, title: '', views: 0, dur: end + 5, live, type: live ? 'live' : 'mv', am, end };
  };
  return { id, title: id, lines: ja.map(t => ({ ja: t, zh: '' })), L: ja.map(() => 4), shorts: [...live.map(short(true)), ...other.map(short(false))] };
}
const words = (n: number) => Array.from({ length: n }, (_, i) => `第${i + 1}句`);
/** 座位寫成一串字: l 站著、o 坐著、n 空椅 */
const state = (r?: HallRow) => r?.seats.map(s => s[0]).join('');

test('規則: 有 MV 沒有現場的句子, 在留席也是空椅', () => {
  const { full, partial } = hallRows([fake('a', words(10), [[0, 1], [3, 5]], [[6, 7]])], {});
  expect(full).toEqual([]);
  expect(state(partial[0])).toBe('llnlllnnnn');
  expect(partial[0].href).toBe('/translations/a/');
});

test('規則: 還差幾則數的是空椅, 有 MV 的句子照樣算缺; 一個缺口每 6 句一則, 補上就變少', () => {
  const need = (live: [number, number][], other: [number, number][] = []) => {
    const r = hallRows([fake('a', words(20), live, other)], {}).partial[0];
    return [state(r), r.need];
  };
  // 第 9〜12 句只有 MV、第 17〜20 句什麼都沒有: 兩個缺口, 各一則。把 MV 拿掉也是一樣的數字
  expect(need([[0, 7], [12, 15]], [[8, 11]])).toEqual(['llllllllnnnnllllnnnn', 2]);
  expect(need([[0, 7], [12, 15]])).toEqual(['llllllllnnnnllllnnnn', 2]);
  expect(need([[0, 7], [8, 11], [12, 15]])).toEqual(['llllllllllllllllnnnn', 1]);
  // 連著 6 句一則, 7 句兩則, 17 句三則
  expect(need([[0, 13]])).toEqual(['llllllllllllllnnnnnn', 1]);
  expect(need([[0, 12]])).toEqual(['lllllllllllllnnnnnnn', 2]);
  expect(need([[0, 2]])).toEqual(['lllnnnnnnnnnnnnnnnnn', 3]);
  // 兩個缺口靠得再近也是各一則
  expect(need([[0, 0], [2, 2], [4, 19]])).toEqual(['lnlnllllllllllllllll', 2]);
});

test('規則: 補到短片空椅就變少, 每一句都有了就搬到完整 Live', () => {
  const before = fake('a', words(10), [[0, 1], [3, 5]]), after = fake('a', words(10), [[0, 1], [3, 5], [6, 9]]);
  expect(state(hallRows([before], {}).partial[0])).toBe('llnlllnnnn');
  expect(state(hallRows([after], {}).partial[0])).toBe('llnlllllll');
  const done = hallRows([fake('a', words(10), [[0, 1], [3, 9]], [[2, 2]])], {});
  expect(done.partial).toEqual([]);
  expect(state(done.full[0])).toBe('llolllllll');
  expect(done.full[0].kinds.map(k => k ?? '-').join('')).toBe('--MV-------');
  expect(done.full[0]).toMatchObject({ complete: true, playable: true, need: 0, href: '/live/full/a/' });
  expect(done.full[0].label).toBe('a，10 句都有影片，9 句是現場');
});

test('規則: 句數少的在前, 一樣多照 id, 跟還差幾則無關; 一句現場都沒有的不列', () => {
  const { full, partial } = hallRows([fake('long', words(24), [[0, 22]]), fake('mv', words(8), [], [[0, 7]]), fake('b', words(10), [[0, 8]]), fake('a', words(10), [[0, 1]])], {});
  expect(full).toEqual([]);
  expect(ids(partial)).toEqual(['a', 'b', 'long']);
  expect(partial[0].need).toBeGreaterThan(partial[2].need);
  const done = hallRows([fake('long', words(12), [[0, 11]]), fake('b', words(10), [[0, 9]]), fake('a', words(10), [[0, 9]])], {});
  expect([ids(done.full), done.partial]).toEqual([['a', 'b', 'long'], []]);
});

test('多審一支短片 (真的資料加一支): 那首搬到完整 Live, 其他歌不受影響', () => {
  for (const r of hall.partial) {
    const am = r.song.lines.map((_, l): [number, number] => [l, 1 + l * 4]), end = 1 + am.length * 4;
    const more = songs.map(s => s.id === r.song.id ? { ...s, shorts: [...s.shorts, { v: 'new', title: '', views: 0, dur: end + 5, live: true, type: 'live', am, end }] } : s);
    const next = hallRows(more, extra), moved = next.full.find(x => x.song.id === r.song.id);
    expect(moved?.seats.includes('none'), r.song.id).toBe(false);
    expect(ids(next.partial), r.song.id).toEqual(ids(hall.partial).filter(id => id !== r.song.id));
    expect(ids(next.full).filter(id => id !== r.song.id), r.song.id).toEqual(ids(hall.full));
  }
});

test('接法過期的歌 (補到錄音室版唱的句子) 照樣能播, 座位照當場排的', () => {
  for (const r of hall.partial.filter(r => r.playable)) {
    const s = songs.find(x => x.id === r.song.id)!, a = r.seats.indexOf('none');
    let b = a;
    while (r.seats[b + 1] === 'none') b++;                   // 第一段連著的空椅
    const am = Array.from({ length: b - a + 1 }, (_, d): [number, number] => [a + d, 1 + d * 4]), end = 1 + am.length * 4;
    const next = hallRows([{ ...s, shorts: [...s.shorts, { v: 'new', title: '', views: 0, dur: end + 5, live: true, type: 'live', am, end }] }], extra);
    const row = [...next.full, ...next.partial][0];
    expect(row.playable, s.id).toBe(true);
    expect(row.seats.slice(a, b + 1).every(x => x === 'live'), s.id).toBe(true);
    if (!row.complete) expect(usable(row.song as PLSong), s.id).toBe(false);
  }
});
