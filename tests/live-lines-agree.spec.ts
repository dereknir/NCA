import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { basePlan, summary, type FLShort, type FLSong } from '../src/lib/fullLive';
import { type PLExtra } from '../src/lib/partialLive';
import { hallRows, type HallRow, type Seat } from '../src/lib/liveHall';

// 同一句有沒有現場, 完整 Live 和留席要講一樣的話。
// 留席的座位照實際會播的排法 (算好的接法), 完整 Live 收不收一首歌照 summary(): 兩邊各看各的資料時,
// 留席站著的句子在完整 Live 那邊可能被當成沒人唱完, 空椅補滿了歌也搬不過去。
// 這裡不寫死哪一首、哪一句: 真的資料全部掃過, 規則另外用假歌驗
const J = (p: string) => JSON.parse(readFileSync(p, 'utf-8'));
const songs = J('src/data/full_live.json').songs as FLSong[];
const extra = J('src/data/partial_live.json').songs as Record<string, PLExtra>;
const hall = hallRows(songs, extra);
const ids = (list: HallRow[]) => list.map(r => r.song.id);
/** 完整 Live 的判斷: 哪幾句有現場短片唱完 (只拿現場的短片排, 排得到的句子) */
function liveInFull(song: FLSong): boolean[] {
  const a = new Array<boolean>(song.lines.length).fill(false);
  for (const g of basePlan({ ...song, tl: undefined, shorts: song.shorts.filter(s => s.live) })) if (!g.gap) a.fill(true, g.from, g.to + 1);
  return a;
}
/** 每一段連著的空椅補一支現場短片 (剛好蓋住那幾句, 確認過唱完) */
function filled(song: FLSong, seats: Seat[]): FLSong {
  const more: FLShort[] = [];
  for (let a = 0; a < seats.length; a++) {
    if (seats[a] !== 'none') continue;
    let b = a;
    while (seats[b + 1] === 'none') b++;
    const am = Array.from({ length: b - a + 1 }, (_, d): [number, number] => [a + d, 1 + d * 4]), end = 1 + am.length * 4;
    more.push({ v: `fill-${a}`, title: '', views: 0, dur: end + 5, live: true, type: 'live', am, end });
    a = b;
  }
  return { ...song, shorts: [...song.shorts, ...more] };
}

test('留席站著的每一句, 完整 Live 的判斷也有現場', () => {
  expect(hall.partial.length + hall.full.length).toBeGreaterThan(0);
  const off: string[] = [];                                // 留席播現場、完整 Live 當成沒有的句子
  for (const r of hall.partial) {
    const full = liveInFull(songs.find(s => s.id === r.song.id)!);
    r.seats.forEach((seat, l) => { if (seat === 'live' && !full[l]) off.push(`${r.song.id} 第 ${l + 1} 句`); });
  }
  expect(off).toEqual([]);
});

test('空椅全部補上現場短片: 那首搬到完整 Live, 每一句都是現場, 其他歌不動', () => {
  const stuck: string[] = [];                              // 補滿了還搬不過去, 或搬過去了有哪一句不是現場
  for (const r of hall.partial) {
    const id = r.song.id, more = songs.map(s => s.id === id ? filled(s, r.seats) : s);
    const next = hallRows(more, extra), moved = next.full.find(x => x.song.id === id);
    const missing = summary(more.find(s => s.id === id)!).missing.map(l => l + 1);
    if (!moved) stuck.push(`${id} 還在留席${missing.length ? `, 缺第 ${missing.join('、')} 句` : ''}`);
    else if (!moved.seats.every(s => s === 'live')) stuck.push(`${id} ${moved.seats.map(s => s[0]).join('')}`);
    expect(ids(next.partial).filter(x => x !== id), id).toEqual(ids(hall.partial).filter(x => x !== id));
    expect(ids(next.full).filter(x => x !== id), id).toEqual(ids(hall.full));
  }
  expect(stuck).toEqual([]);
});

test('full_live.json 的切點都有出處; 留席量的只補句長判斷不了的最後一句, 沒拍全的句尾不補', () => {
  type Cut = { on?: [number, ...number[]][]; tail?: [number, ...unknown[]] };
  const mine = J('data/full_live_vocals.json') as Record<string, Record<string, Cut>>;
  const theirs = J('data/partial_live_vocals.json') as Record<string, Record<string, Cut>>;
  const no = Object.fromEntries(Object.entries(J('data/partial_live_timeline.json').songs as Record<string, { no?: Record<string, number[]> }>).map(([id, s]) => [id, s.no ?? {}]));
  let own = 0;
  for (const s of songs) for (const sh of s.shorts.filter(x => !x.long)) {
    const at = `${s.id} ${sh.v}`, here = new Set(sh.am.map(a => a[0])), [last, t] = sh.am[sh.am.length - 1], cut = mine[s.id]?.[sh.v];
    if (cut) {                                                // 完整 Live 自己量過的: 照它的
      const vo = (cut.on ?? []).filter(o => here.has(o[0]));
      expect([sh.vo, sh.vt], at).toEqual([vo.length ? vo : undefined, cut.tail && cut.tail[0] === last ? cut.tail : undefined]);
      own++;
      continue;
    }
    expect(sh.vo, `${at} 沒量過起音`).toBeUndefined();
    if (!sh.vt) continue;
    expect(sh.vt, `${at} 的唱完時間跟留席量的不一樣`).toEqual(theirs[s.id]?.[sh.v]?.tail);
    expect(sh.vt[0], at).toBe(last);
    expect(no[s.id]?.[sh.v] ?? [], `${at} 留席量到這句沒拍全`).not.toContain(last);
    expect(!!sh.dur && sh.dur >= t + s.L[last] - 0.3, `${at} 影片夠長, 照句長判斷就好`).toBe(false);
  }
  expect(own).toBeGreaterThan(0);
});

/* ---------- 規則 (假歌) ---------- */
/** 10 句、每句 4 秒。第 1〜4 句一支現場短片: 影片在第 4 句起音後 1.5 秒就結束, 照句長估不夠長 */
function fake(last: Partial<FLShort>, rest: FLShort[] = []): FLSong {
  const head: FLShort = { v: 'head', title: '', views: 0, dur: 14.5, live: true, type: 'live', am: [[0, 1], [1, 5], [2, 9], [3, 13]], ...last };
  return { id: 'a', title: 'a', lines: Array.from({ length: 10 }, (_, i) => ({ ja: `第${i + 1}句`, zh: '' })), L: new Array(10).fill(4), shorts: [head, ...rest] };
}
const state = (r?: HallRow) => r?.seats.map(s => s[0]).join('');
const tail: FLShort = { v: 'tail', title: '', views: 0, dur: 30, live: true, type: 'live', am: [[4, 1], [5, 5], [6, 9], [7, 13], [8, 17], [9, 21]], end: 25 };

test('規則: 影片裡的最後一句, 照句長估不夠長就不算唱完; 量到唱完時間 (人聲沒有唱到影片結束) 才算', () => {
  // 沒量過: 第 4 句不算, 補到第 5〜10 句也還缺一句, 留在留席
  const bare = hallRows([fake({}, [tail])], {});
  expect([state(bare.partial[0]), bare.full.length]).toEqual(['lllnllllll', 0]);
  expect(summary(fake({}, [tail])).missing).toEqual([3]);
  // 量到第 4 句在 14.2 秒唱完, 後面沒有人聲: 算唱完, 整首搬到完整 Live
  const cut = hallRows([fake({ vt: [3, 14.2, null, 0, 0, 0.3] }, [tail])], {});
  expect([cut.partial.length, state(cut.full[0])]).toEqual([0, 'llllllllll']);
  // 人聲一路唱到影片結束: 沒唱完
  const short = hallRows([fake({ vt: [3, 14.5, null, 1, 0, 0.3] }, [tail])], {});
  expect([state(short.partial[0]), short.full.length]).toEqual(['lllnllllll', 0]);
});

test('規則: 量到唱完時間的那一句留席站著, 其他空椅補滿就搬到完整 Live', () => {
  const song = fake({ vt: [3, 14.2, null, 0, 0, 0.3] });
  const row = hallRows([song], {}).partial[0];
  expect(state(row)).toBe('llllnnnnnn');
  expect(liveInFull(song).slice(0, 4)).toEqual([true, true, true, true]);
  const done = hallRows([filled(song, row.seats)], {});
  expect([done.partial.length, state(done.full[0])]).toEqual([0, 'llllllllll']);
});
