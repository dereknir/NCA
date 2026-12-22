import { test, expect } from '@playwright/test';
import { allHits, listenMinutes, lyricVisits, rising, shares, countryName, refName, weekly, hour } from '../api/_stats.js';

// 「本週 NCA」的統計計算 (api/_stats.js), 用假的 GoatCounter 回應測; 不連網路

test('聆聽分鐘: listen-<歌>-<n> 各分鐘的人數加起來; 別的事件、頁面不算', () => {
  const m = listenMinutes([
    { path: 'listen-nishina-plum-1', count: 10, event: true },
    { path: 'listen-nishina-plum-2', count: 8, event: true },
    { path: 'listen-nishina-1999-1', count: 3, event: true },
    { path: 'listen-nishina-1999-12', count: 1, event: true },
    { path: 'gacha-draw', count: 50, event: true },
    { path: '/translations/nishina-plum/', count: 99 },
  ]);
  expect(m).toEqual({ 'nishina-plum': 18, 'nishina-1999': 4 });
});

test('歌詞頁: /translations/<歌>/ 的訪次 (有沒有斜線都算), 事件和別的頁不算', () => {
  const m = lyricVisits([
    { path: '/translations/nishina-plum/', count: 5 },
    { path: '/translations/nishina-plum', count: 2 },
    { path: '/translations/', count: 40 },
    { path: '/live/full/nishina-plum/', count: 9 },
    { path: '/translations/nishina-centi/', count: 1, event: true },
  ]);
  expect(m).toEqual({ 'nishina-plum': 7 });
});

test('突然變多: 至少 5 次、至少上週兩倍、增加最多; 前 5 名的不算', () => {
  expect(rising({ a: 30, b: 12, c: 4 }, { a: 25, b: 2, c: 0 })).toEqual({ song: 'b', now: 12, before: 2 });
  expect(rising({ a: 30, b: 12 }, { a: 25, b: 2 }, ['b'])).toBeNull();
  expect(rising({ a: 9 }, { a: 5 })).toBeNull();          // 沒到兩倍
  expect(rising({ a: 6 }, {})).toEqual({ song: 'a', now: 6, before: 0 });
});

test('百分比: 前 5 名 + 其他, 同名合併', () => {
  const s = shares([
    { id: 'TW', name: 'Taiwan', count: 60 }, { id: 'JP', name: 'Japan', count: 20 }, { id: 'HK', name: 'Hong Kong', count: 8 },
    { id: 'US', name: 'United States', count: 5 }, { id: 'MY', name: 'Malaysia', count: 4 }, { id: 'DE', name: 'Germany', count: 2 },
    { id: 'XX', name: 'Atlantis', count: 1 },
  ], 5, countryName);
  expect(s).toEqual([
    { name: '台灣', pct: 60 }, { name: '日本', pct: 20 }, { name: '香港', pct: 8 }, { name: '美國', pct: 5 }, { name: '馬來西亞', pct: 4 },
    { name: '其他', pct: 3 },
  ]);
  expect(shares([{ name: 't.co', count: 3 }, { name: 'x.com', count: 1 }, { name: 'www.instagram.com', count: 4 }], 5, refName))
    .toEqual([{ name: 'X', pct: 50 }, { name: 'Instagram', pct: 50 }]);
  expect(shares([], 5)).toEqual([]);
});

test('分頁: 有 more 就把拿過的 path_id 排除掉再要', async () => {
  const asked: string[] = [];
  const get = async (p: string) => {
    asked.push(p);
    return p.includes('exclude_paths') ? { hits: [{ path: '/b', path_id: 2, count: 1 }], more: false } : { hits: [{ path: '/a', path_id: 1, count: 3 }], more: true };
  };
  const hits = await allHits(get, '2026-12-15T00:00:00Z', '2026-12-22T00:00:00Z');
  expect(hits.map((h: { path: string }) => h.path)).toEqual(['/a', '/b']);
  expect(asked[1]).toContain('exclude_paths=1');
});

test('整份面板資料', async () => {
  const now = Date.parse('2026-12-22T03:30:00Z');
  const get = async (p: string) => {
    if (p.startsWith('/stats/hits')) {
      const thisWeek = p.includes(`start=${encodeURIComponent(hour(now - 7 * 864e5))}`);
      return { more: false, hits: thisWeek ? [
        { path: 'listen-nishina-plum-1', path_id: 1, count: 4, event: true }, { path: 'listen-nishina-plum-2', path_id: 2, count: 3, event: true },
        { path: '/translations/nishina-plum/', path_id: 3, count: 20 }, { path: '/translations/nishina-centi/', path_id: 4, count: 8 },
      ] : [{ path: '/translations/nishina-plum/', path_id: 3, count: 18 }] };
    }
    if (p.startsWith('/stats/locations')) return { stats: [{ id: 'TW', name: 'Taiwan', count: 3 }, { id: 'JP', name: 'Japan', count: 1 }] };
    if (p.startsWith('/stats/toprefs')) return { stats: [{ name: 't.co', count: 1 }] };
    throw new Error(p);
  };
  const d = await weekly(get, now);
  expect(d.range).toEqual({ start: '2026-12-15T03:00:00Z', end: '2026-12-22T03:00:00Z' });
  expect(d.listen).toEqual([{ song: 'nishina-plum', min: 7 }]);
  expect(d.lyrics).toEqual([{ song: 'nishina-plum', n: 20 }, { song: 'nishina-centi', n: 8 }]);
  expect(d.rising).toBeNull();                                    // centi 已經在前 5 名
  expect(d.countries).toEqual([{ name: '台灣', pct: 75 }, { name: '日本', pct: 25 }]);
  expect(d.refs).toEqual([{ name: 'X', pct: 100 }]);
});

test('還沒有任何資料 (GoatCounter 回空的清單): 每一欄都是空的, 不會壞', async () => {
  const d = await weekly(async (p: string) => (p.startsWith('/stats/hits') ? { hits: [], total: 0, more: false } : { stats: [], more: false }),
    Date.parse('2026-12-22T05:00:00Z'));
  expect(d.ok).toBe(true);
  expect(d.listen).toEqual([]); expect(d.lyrics).toEqual([]); expect(d.rising).toBeNull();
  expect(d.countries).toEqual([]); expect(d.refs).toEqual([]);
});
