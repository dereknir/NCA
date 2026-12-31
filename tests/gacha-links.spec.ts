import { test, expect } from '@playwright/test';

// 抽到小物以後的那顆按鈕: 有完整 Live 的歌連到現場, 沒有的連到歌詞 (public/gacha/objects.json 的 full)。
// 歌的現場片段會重新標註, 完整 Live 的頁可能因此少一首, 這裡確認連過去的頁都還在。
test('小物的「聽這首的現場」「看這首的歌詞」連過去的頁都在', async ({ request, isMobile }) => {
  test.skip(isMobile, '跟畫面大小無關, 跑一次就夠');
  const { songs } = await (await request.get('/gacha/objects.json')).json() as { songs: { id: string; full: boolean }[] };
  expect(songs.length).toBeGreaterThan(40);
  const gone = (await Promise.all(songs.map(async (s) => {
    const url = s.full ? `/live/full/${s.id}/` : `/translations/${s.id}/`, r = await request.get(url);
    return r.ok() ? '' : `${url} ${r.status()}`;
  }))).filter(Boolean);
  expect(gone).toEqual([]);
});
