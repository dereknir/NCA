import { test, expect } from '@playwright/test';
import { recapCounts, recapText, stopsByTour, toursOfYear } from '../src/lib/yearReview';

// 年度回顧的小計算: 用假資料測邊界 — 同一年兩個巡演、還沒有曲目資料的巡演、跨年的巡演、沒有花絮
const tours = [
  { title: '春ツアー', date: '2027.3.1 - 2027.4.30', tracks: [{}, {}] },
  { title: '秋ツアー', date: '2027.10.1 - 2027.11.3', tracks: [] },          // 剛開始, 還沒有曲目
  { title: '年越し', date: '2027.12.28 - 2028.1.10', tracks: [{}] },        // 跨年: 算 2027
  { title: '去年', date: '2026.3.29 - 2026.6.20', tracks: [{}] },
];
const byTour = { '春ツアー': [1, 2, 3], '秋ツアー': [1, 2], '去年': [1], '': [1, 2, 3, 4] };

test.describe('yearReview', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name === 'mobile', '純計算, 跑一次就好'); });

  test('這一年的巡演: 照開始那一年算, 不看有沒有曲目', () => {
    expect(toursOfYear(tours, '2027').map((t) => t.title)).toEqual(['春ツアー', '秋ツアー', '年越し']);
    expect(toursOfYear(tours, '2028')).toEqual([]);
  });

  test('花絮支數: 每個巡演分開算, 沒曲目的也算, 沒花絮的不列', () => {
    expect(recapCounts(tours, byTour, '2027')).toEqual([{ title: '春ツアー', n: 3 }, { title: '秋ツアー', n: 2 }]);
    expect(recapCounts(tours, byTour, '2026')).toEqual([{ title: '去年', n: 1 }]);
    expect(recapCounts(tours, {}, '2027')).toEqual([]);
  });

  test('文字: 一個巡演 / 多個巡演 / 沒有', () => {
    expect(recapText([{ title: '日々散漫', n: 13 }])).toBe('其中 日々散漫 巡演花絮 13 支。');
    expect(recapText(recapCounts(tours, byTour, '2027'))).toBe('其中巡演花絮: 春ツアー 3 支、秋ツアー 2 支。');
    expect(recapText([])).toBe('');
  });

  test('場次: 一個巡演一段, 只留這一年的場次, 照日期排', () => {
    const st = [
      { name: 'B', period: '2027.10.1 - 11.3', stops: [{ date: '2027-11-03', pref: '東京', venue: 'x' }, { date: '2027-10-01', pref: '大阪', venue: 'y' }] },
      { name: 'A', period: '2027.3.1 - 4.30', stops: [{ date: '2027-03-01', pref: '福岡', venue: 'z' }] },
      { name: 'C', period: '2027.12.28 - 2028.1.10', stops: [{ date: '2027-12-28', pref: '東京', venue: 'p' }, { date: '2028-01-10', pref: '愛知', venue: 'q' }] },
      { name: 'old', period: '2026.3.29 - 6.20', stops: [{ date: '2026-03-29', pref: '福岡', venue: 'w' }] },
    ];
    const got = stopsByTour(st, '2027');
    expect(got.map((t) => t.name)).toEqual(['A', 'B', 'C']);
    expect(got[1].stops.map((s) => s.date)).toEqual(['2027-10-01', '2027-11-03']);
    expect(got[2].stops).toHaveLength(1);                      // 2028 那場不算在 2027
    expect(stopsByTour(st, '2028').map((t) => t.name)).toEqual(['C']);
  });
});
