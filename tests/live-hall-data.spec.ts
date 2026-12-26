import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { basePlan, summary, type FLSong } from '../src/lib/fullLive';
import { liveLines, partialSongs, planOf, playable, usable, type PLExtra, type PLSong } from '../src/lib/partialLive';
import { hallRows, needText, type HallRow, type Seat } from '../src/lib/liveHall';

// 座位表 (src/lib/liveHall.ts): 一首歌一排, 一句一個座位, 分成完整 Live 和留席兩區。
// 短片越審越多, 空椅會變少、歌會搬到完整 Live: 這裡不寫死哪一首、幾句, 數字都跟另一條路算出來的比;
// 規則本身 (空椅寫哪一句、怎麼排) 另外用假歌驗, 不靠今天的資料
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

test('順序: 完整 Live 跟清單頁一樣; 留席差得少的在前, 一樣多就看現場的比例', () => {
  const html = readFileSync('dist/live/full/index.html', 'utf-8');
  const shown = [...new Set([...html.matchAll(/href="\/live\/full\/([^"/]+)\/"/g)].map(m => m[1]))];
  expect(ids(hall.full)).toEqual(shown);
  hall.partial.slice(1).forEach((r, i) => {
    const p = hall.partial[i], at = `${p.song.id} → ${r.song.id}`;
    expect(r.need, at).toBeGreaterThanOrEqual(p.need);
    if (r.need === p.need) expect(count(r, 'live') / r.seats.length, at).toBeLessThanOrEqual(count(p, 'live') / p.seats.length);
  });
});

test('連結: 完整 Live 和能播的留席連到播放頁, 其他連到歌詞頁, 每一頁都在', () => {
  for (const r of rows) {
    const id = r.song.id, can = r.complete || playable(r.song as PLSong);
    expect(r.playable, id).toBe(can);
    expect(r.href, id).toBe(r.complete ? `/live/full/${id}/` : can ? `/live/partial/${id}/` : `/translations/${id}/`);
    expect(readFileSync(`dist${r.href}index.html`, 'utf-8').length, r.href).toBeGreaterThan(0);
    expect(r.need > 0, id).toBe(!r.complete);
    if (r.playable) expect([r.segs, Math.round(r.duration)], id).toEqual([
      planOf(r.song).filter(g => !g.gap && !g.fill).length,
      Math.round(planOf(r.song).reduce((a, g) => a + (g.gap ? g.len : g.end - g.start - (g.xf ?? 0) + (g.pause ?? 0)), 0))]);
  }
});

test('空椅: 連在一起的算一段, 段落不重疊、不漏, 寫的是那一段裡的句子', () => {
  for (const r of rows) {
    const inside = r.empty.flatMap(e => Array.from({ length: e.to - e.from + 1 }, (_, d) => e.from + d));
    expect(inside, r.song.id).toEqual(r.seats.flatMap((s, l) => s === 'none' ? [l] : []));
    r.empty.slice(1).forEach((e, i) => expect(e.from, `${r.song.id} 兩段應該併成一段`).toBeGreaterThan(r.empty[i].to + 1));
    for (const e of r.empty) {
      const more = e.text.endsWith('…'), text = more ? e.text.slice(0, -1) : e.text;
      const at = r.song.lines.findIndex((l, i) => i >= e.from && i <= e.to && l.ja === text);
      expect(at, `${r.song.id} ${e.text}`).toBeGreaterThanOrEqual(e.from);
      expect(more, `${r.song.id} ${e.text} 後面還有句子才加「…」`).toBe(at < e.to);
    }
  }
});

test('讀螢幕的名稱: 句數、有現場的句數、差幾則都跟座位一樣', () => {
  for (const r of rows) {
    const n = r.seats.length, live = count(r, 'live'), nums = r.label.slice(r.song.title.length).match(/\d+/g)!.map(Number);
    expect(r.label.startsWith(`${r.song.title}，`), r.label).toBe(true);
    if (!r.complete) { expect(nums, r.label).toEqual([n, live, r.need]); expect(r.label).toContain(needText(r.need)); }
    else if (live === n) { expect(nums, r.label).toEqual([n]); expect(r.label).toContain('都有現場'); }
    else { expect(nums, r.label).toEqual(count(r, 'none') ? [n, n - count(r, 'none'), live] : [n, live]); expect(r.label).not.toContain('都有現場'); }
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
const texts = (r?: HallRow) => r?.empty.map(e => [e.from, e.to, e.text]);

test('規則: 空椅寫第一句, 後面還有才加「…」; 有 MV 沒有現場的句子在留席也是空椅', () => {
  const { full, partial } = hallRows([fake('a', words(10), [[0, 1], [3, 5]], [[6, 7]])], {});
  expect(full).toEqual([]);
  expect(partial[0].seats.map(s => s[0]).join('')).toBe('llnlllnnnn');
  expect(texts(partial[0])).toEqual([[2, 2, '第3句'], [6, 9, '第7句…']]);
  expect(partial[0].href).toBe('/translations/a/');
});

test('規則: 補到短片空椅就變少, 每一句都有了就搬到完整 Live', () => {
  const before = fake('a', words(10), [[0, 1], [3, 5]]), after = fake('a', words(10), [[0, 1], [3, 5], [6, 9]]);
  expect(texts(hallRows([before], {}).partial[0])).toEqual([[2, 2, '第3句'], [6, 9, '第7句…']]);
  expect(texts(hallRows([after], {}).partial[0])).toEqual([[2, 2, '第3句']]);
  const done = hallRows([fake('a', words(10), [[0, 1], [3, 9]], [[2, 2]])], {});
  expect(done.partial).toEqual([]);
  expect(done.full[0].seats.map(s => s[0]).join('')).toBe('llolllllll');
  expect(done.full[0]).toMatchObject({ complete: true, playable: true, need: 0, href: '/live/full/a/', empty: [] });
  expect(done.full[0].label).toBe('a，10 句都有影片，9 句是現場');
});

test('規則: 一首裡指定要寫的句子, 在空椅裡才用; 補到短片之後照一般的寫法', () => {
  const id = 'nishina-glory', line = '素知らぬ顔して花は揺れ', ja = words(12); ja[5] = line;
  expect(texts(hallRows([fake(id, ja, [[0, 1], [9, 9]])], {}).partial[0])).toEqual([[2, 8, `${line}…`], [10, 11, '第11句…']]);
  expect(texts(hallRows([fake(id, ja, [[0, 1], [6, 9]])], {}).partial[0])).toEqual([[2, 5, line], [10, 11, '第11句…']]);
  expect(texts(hallRows([fake(id, ja, [[0, 1], [5, 9]])], {}).partial[0])).toEqual([[2, 4, '第3句…'], [10, 11, '第11句…']]);
  expect(texts(hallRows([fake('b', ja, [[0, 1], [9, 9]])], {}).partial[0])![0]).toEqual([2, 8, '第3句…']);
});

test('規則: 差得少的在前, 一樣多就看現場的比例, 一句現場都沒有的不列', () => {
  const list = [fake('far', words(24), [[0, 1]]), fake('mv', words(8), [], [[0, 7]]), fake('low', words(10), [[0, 5]]), fake('high', words(10), [[0, 7]])];
  const { full, partial } = hallRows(list, {});
  expect(full).toEqual([]);
  expect(ids(partial)).toEqual(['high', 'low', 'far']);
  expect(partial[0].need).toBe(partial[1].need);
  expect(partial[2].need).toBeGreaterThan(partial[1].need);
});

test('多審一支短片 (真的資料加一支): 那首搬到完整 Live, 其他歌不受影響', () => {
  for (const r of hall.partial) {
    const am = r.song.lines.map((_, l): [number, number] => [l, 1 + l * 4]), end = 1 + am.length * 4;
    const more = songs.map(s => s.id === r.song.id ? { ...s, shorts: [...s.shorts, { v: 'new', title: '', views: 0, dur: end + 5, live: true, type: 'live', am, end }] } : s);
    const next = hallRows(more, extra), moved = next.full.find(x => x.song.id === r.song.id);
    expect(moved?.empty, r.song.id).toEqual([]);
    expect(ids(next.partial), r.song.id).toEqual(ids(hall.partial).filter(id => id !== r.song.id));
    expect(ids(next.full).filter(id => id !== r.song.id), r.song.id).toEqual(ids(hall.full));
  }
});

test('接法過期的歌 (補到錄音室版唱的句子) 照樣能播, 座位照當場排的', () => {
  for (const r of hall.partial.filter(r => r.playable)) {
    const s = songs.find(x => x.id === r.song.id)!, a = r.seats.indexOf('none'), b = r.empty[0].to;
    const am = Array.from({ length: b - a + 1 }, (_, d): [number, number] => [a + d, 1 + d * 4]), end = 1 + am.length * 4;
    const next = hallRows([{ ...s, shorts: [...s.shorts, { v: 'new', title: '', views: 0, dur: end + 5, live: true, type: 'live', am, end }] }], extra);
    const row = [...next.full, ...next.partial][0];
    expect(row.playable, s.id).toBe(true);
    expect(row.seats.slice(a, b + 1).every(x => x === 'live'), s.id).toBe(true);
    if (!row.complete) expect(usable(row.song as PLSong), s.id).toBe(false);
  }
});
