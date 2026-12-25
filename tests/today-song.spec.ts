import { test, expect, type Page } from '@playwright/test';

// 今日の一曲: 牆上的畫、N247i 的待受和ワンセグ用同一份 (/n247i.json)。完整 Live 的歌之外, 未完 Live 裡可以播的歌也輪得到,
// 連結、名牌、按鍵上的字要跟著換成那一種。
interface Song { id: string; title: string; page: string; kind: string; album: string }

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem('rm-intro', '1');
      localStorage.setItem('n247i-mail', new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10));
    } catch { /* */ }
  });
});

const load = async (page: Page) => await (await page.request.get('/n247i.json')).json() as { songs: Song[]; upcoming: unknown[] };
/** 今天只輪得到這一首 */
const only = (page: Page, data: { songs: Song[]; upcoming: unknown[] }, song: Song) =>
  page.route('**/n247i.json', (r) => r.fulfill({ json: { ...data, songs: [song] } }));

test('輪得到的歌: 不重複, 每一首的播放頁都打得開, 兩種都有', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
  const { songs } = await load(page);
  expect(new Set(songs.map((s) => s.id)).size).toBe(songs.length);
  expect([...new Set(songs.map((s) => s.kind))].sort()).toEqual(['完整 Live', '未完 Live']);
  for (const s of songs) {
    expect(s.page, s.id).toBe(`/live/${s.kind === '完整 Live' ? 'full' : 'partial'}/${s.id}/`);
    expect((await page.request.get(s.page)).status(), s.page).toBe(200);
  }
});

for (const kind of ['完整 Live', '未完 Live']) {
  test(`今天輪到${kind}的歌: 牆上的畫連到播放頁, 手機右鍵打開同一首`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const data = await load(page), song = data.songs.find((s) => s.kind === kind)!;
    await only(page, data, song);
    await page.goto('/');
    const wall = page.locator('[data-k="poster"]');
    await expect(wall).toHaveAttribute('href', song.page);
    await expect(wall).toHaveAttribute('data-sub', `${song.title} · ${kind}`);
    await expect(wall).toHaveAttribute('aria-label', `今日の一曲：${song.title} 的${kind}`);

    await page.locator('[data-k="phone"]').click({ force: true });
    await expect(page.locator('.rm-pick .n2-view.on')).toHaveAttribute('data-v', 'standby');
    const right = page.locator('.rm-pick .n2-soft span').nth(2);
    await expect(right).toHaveText(kind.replace(' ', ''));
    await page.keyboard.press('Escape');

    await page.goto(`/?n2=seg/${song.id}`);
    const tv = page.locator('.n2-tv');
    await expect(tv).toContainText(`${kind}「${song.title}」`);
    await expect(tv.locator('iframe')).toHaveAttribute('src', `${song.page}?embed=1`);
    const inside = page.frameLocator('.n2-tv iframe');
    await expect(inside.locator('.flp-stage')).toBeVisible();
    await expect(inside.locator('.flp-list')).toBeHidden();
    await expect(inside.locator('.st-solo')).toBeHidden();
    expect(errors).toEqual([]);
  });
}
