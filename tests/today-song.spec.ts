import { test, expect, type Page } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { PARTIAL_NAME } from '../src/lib/liveHall';
import { todaySongs } from '../src/lib/todaySongs';
import { isMoved } from './moved';

// 今日の一曲: 牆上的畫、N247i 的待受和ワンセグ用同一份 (/n247i.json)。完整 Live 的歌之外, 留席裡可以播的歌也輪得到,
// 連結、名牌、按鍵上的字、信裡寫的要跟著換成那一種。留席的歌會一首一首湊齊搬走, 哪一種沒有歌就跳過那一種
interface Song { id: string; title: string; page: string; kind: string; album: string }
const FULL = '完整 Live';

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

test('輪得到的歌: 不重複, 跟播放頁一首對一頁, 每一頁都打得開', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好');
  const { songs } = await load(page);
  expect(songs.map((s) => [s.id, s.page, s.kind])).toEqual(todaySongs().map((s) => [s.song.id, s.page, s.kind]));
  expect(new Set(songs.map((s) => s.id)).size).toBe(songs.length);
  const pages = ['full', 'partial'].flatMap((k) => existsSync(`dist/live/${k}`)
    ? readdirSync(`dist/live/${k}`, { withFileTypes: true }).filter((d) => d.isDirectory() && !isMoved(`dist/live/${k}/${d.name}/index.html`)).map((d) => `/live/${k}/${d.name}/`) : []);
  expect(songs.map((s) => s.page).sort()).toEqual(pages.sort());
  for (const s of songs) {
    expect(s.page, s.id).toBe(`/live/${s.kind === FULL ? 'full' : 'partial'}/${s.id}/`);
    expect([FULL, PARTIAL_NAME], s.id).toContain(s.kind);
    expect((await page.request.get(s.page)).status(), s.page).toBe(200);
  }
});

for (const kind of [FULL, PARTIAL_NAME]) {
  test(`今天輪到${kind}的歌: 牆上的畫連到播放頁, 手機的右鍵、信和ワンセグ都是同一首`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const data = await load(page), song = data.songs.find((s) => s.kind === kind);
    test.skip(!song, `沒有${kind}的歌`);
    await only(page, data, song!);
    await page.goto('/');
    const wall = page.locator('[data-k="poster"]');
    await expect(wall).toHaveAttribute('href', song!.page);
    await expect(wall).toHaveAttribute('data-sub', `${song!.title} · ${kind}`);
    await expect(wall).toHaveAttribute('aria-label', `今日の一曲：${song!.title} 的${kind}`);

    await page.locator('[data-k="phone"]').click({ force: true });
    const view = page.locator('.rm-pick .n2-view.on'), right = page.locator('.rm-pick .n2-soft span').nth(2);
    await expect(view).toHaveAttribute('data-v', 'standby');
    await expect(right).toHaveText(kind.replace(' ', ''));
    await page.locator('.rm-pick [data-k="L"]').click();      // メール: 有錄音室版的歌要講清楚, 不說整首都是現場
    await expect(view).toHaveAttribute('data-v', 'mail');
    await expect(view).toContainText(`「${song!.title}」`);
    await expect(view).toContainText(kind === FULL ? 'ライブ映像を最初から最後まで' : 'ライブ映像のない部分はスタジオ音源で補い');
    await page.keyboard.press('Escape');

    await page.goto(`/?n2=seg/${song!.id}`);
    const tv = page.locator('.n2-tv');
    await expect(tv).toContainText(`${kind}「${song!.title}」`);
    await expect(tv.locator('iframe')).toHaveAttribute('src', `${song!.page}?embed=1`);
    const inside = page.frameLocator('.n2-tv iframe');
    await expect(inside.locator('.flp-stage')).toBeVisible();
    await expect(inside.locator('.flp-list')).toBeHidden();
    expect(errors).toEqual([]);
  });
}

test('資料在 新着メール 響的時候才到: 三顆鍵還是開信的字, 按下去是今天這首的信', async ({ page }) => {
  const data = await load(page), song = data.songs[0];
  let send = () => {};
  const late = new Promise<void>((ok) => { send = ok; });
  await page.route('**/n247i.json', async (r) => { await late; await r.fulfill({ json: { ...data, songs: [song] } }); });
  await page.addInitScript(() => { try { localStorage.removeItem('n247i-mail'); } catch { /* */ } });       // 今天的信還沒看過
  await page.goto('/');
  await page.locator('[data-k="phone"]').click({ force: true });
  const ring = page.locator('.rm-pick .n2-ring'), soft = page.locator('.rm-pick .n2-soft span');
  await expect(ring).toHaveClass(/on/, { timeout: 10_000 });
  await expect(soft).toHaveText(['', '開く', '']);
  send();
  await expect(page.locator('.rm-pick .n2-np-card')).toBeAttached();       // 資料到了, 待受才畫得出來
  await expect(ring).toHaveClass(/on/);
  await expect(soft).toHaveText(['', '開く', '']);
  await page.locator('.rm-pick [data-k="R"]').click();      // 平常是打開今天這首; 響的時候照樣是開信
  await expect(page.locator('.rm-pick .n2-view.on')).toHaveAttribute('data-v', 'mail');
  await expect(page.locator('.rm-pick .n2-view.on')).toContainText(`「${song.title}」`);
  await expect(soft).toHaveText(['戻る', '', song.kind.replace(' ', '')]);
});

test('ワンセグ的清單: 每一首都在, 完整 Live 的右邊寫專輯, 留席的寫留席', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-k="phone"]').click({ force: true });
  await expect(page.locator('.rm-pick .n2-np-card')).toBeAttached();       // 資料到了, 待受才畫得出來
  await page.locator('.rm-pick [data-k="C"]').click();
  await page.keyboard.press('2');
  await page.keyboard.press('Enter');
  await expect(page.locator('.rm-pick .n2-view.on')).toHaveAttribute('data-v', 'list');
  const rows = await page.locator('.rm-pick .n2-list .it').evaluateAll((a) => a.map((e) => [e.querySelector('.l')!.textContent, e.querySelector('.s')?.textContent ?? '']));
  expect(rows).toEqual((await load(page)).songs.map((s) => [s.title, s.kind === FULL ? s.album : s.kind]));
});
