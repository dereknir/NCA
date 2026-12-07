import { test, expect } from '@playwright/test';

// 標註頁 ✏️ 未完成: 只列做到一半 (打了時間點 / 確認了歌名、還沒按完成) 的 shorts, 清單上標「進行中」;
// 跟 🤖 待審 互斥; 完成之後跳到下一支未完成的。只是點開看過的不算。

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('nishina-annotator-gh-token', 'test-token'));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.fulfill({ status: 204, body: '' }));
});

async function seed(page: import('@playwright/test').Page) {
  await page.goto('/annotate/');
  await page.waitForFunction(() => (window as any).eval('typeof S !== "undefined" && S.queue && Object.keys(S.queue).length > 0'));
  await page.waitForLoadState('networkidle');
  return page.evaluate(() => {
    const g = window as any, S = g.eval('S');
    const songItems = (Object.values(S.queue).flat() as any[]).filter((x) => x.songId && S.songs[x.songId]);
    for (const v of Object.keys(S.ann)) if (S.ann[v].status === 'pending') S.ann[v].status = 'done';   // 只留測試塞的
    const [a, b, c, d] = songItems;
    S.ann[a.videoId] = { songId: a.songId, anchors: [], status: 'pending', songConfirmed: true, versionType: 'live', instrumental: false };
    S.ann[b.videoId] = { songId: b.songId, anchors: [{ t: 2, line: 1 }], status: 'pending', versionType: null, instrumental: false };
    S.ann[c.videoId] = { songId: c.songId, anchors: [], status: 'pending', versionType: null, instrumental: false };   // 只點開過
    S.ann[d.videoId] = { songId: d.songId, anchors: [{ t: 1, line: 1 }], status: 'auto', source: 'auto', autoGrade: 'B', versionType: null, instrumental: false };
    S.player = { seekTo() {}, playVideo() {}, pauseVideo() {}, getCurrentTime: () => 0, getDuration: () => 20,
                 getPlayerState: () => 2, loadVideoById() {}, setPlaybackRate() {} };
    S.ready = true;
    g.eval('updateProgress')(); g.eval('renderQueue')();
    return { wip: [a.videoId, b.videoId], touched: c.videoId, auto: d.videoId };
  });
}

test('只列做到一半的, 標「進行中」, 跟待審互斥, 完成後跳下一支未完成', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.dismiss());
  const ids = await seed(page);

  await expect(page.locator('#wipCount')).toHaveText('2');
  await page.locator('#wipBtn').click();
  await expect(page.locator('#wipBtn')).toHaveAttribute('aria-pressed', 'true');

  const rows = page.locator('#queuePanel .short-item');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('#queuePanel .badge.wip')).toHaveCount(2);
  for (const v of ids.wip) await expect(page.locator(`#queuePanel .short-item img[src*="${v}"]`)).toHaveCount(1);
  await expect(page.locator(`#queuePanel .short-item img[src*="${ids.touched}"]`)).toHaveCount(0);
  const cur = await page.evaluate(() => (window as any).eval('S').cur?.videoId);
  expect(ids.wip).toContain(cur);                                    // 打開時直接跳到一支未完成的

  // 完成這支 → 跳到另一支未完成的
  await page.evaluate(() => (window as any).eval('finishCurrent')('done'));
  const next = await page.evaluate(() => (window as any).eval('S').cur?.videoId);
  expect(next).not.toBe(cur);
  expect(ids.wip).toContain(next);
  await expect(page.locator('#wipCount')).toHaveText('1');

  // 開 🤖 待審 → ✏️ 未完成 自動關掉
  await page.locator('#reviewBtn').click();
  await expect(page.locator('#wipBtn')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator(`#queuePanel .short-item img[src*="${ids.auto}"]`)).toHaveCount(1);
  // 再開 ✏️ 未完成 → 🤖 待審 關掉
  await page.locator('#wipBtn').click();
  await expect(page.locator('#reviewBtn')).not.toHaveClass(/\bon\b/);
  await expect(rows).toHaveCount(1);
  expect(errors).toEqual([]);
});
