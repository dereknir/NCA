import { test, expect } from '@playwright/test';

// 標註頁 🤖 待審: e (手機是「≈估 →」按鈕) 跳到下一句 ≈估 (機器估計的句子), 選中它並從前 1 秒播;
// 到最後一句繞回第一句; 我調過時間的那句就不再算 ≈估。
// 外站一律擋掉; 播放器換成假的, 只記 seekTo 的位置。

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('nishina-annotator-gh-token', 'test-token'));   // 過門: 沒 token 只看得到門
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.fulfill({ status: 204, body: '' }));
});

async function seed(page: import('@playwright/test').Page) {
  await page.goto('/annotate/');
  await page.waitForFunction(() => (window as any).eval('typeof S !== "undefined" && S.queue && Object.keys(S.queue).length > 0'));
  await page.waitForLoadState('networkidle');   // auto_anchors.json 晚到會把 S.auto 整份換掉 → 等它載完再塞測試資料
  return page.evaluate(() => {
    const g = window as any, S = g.eval('S');
    const it = (Object.values(S.queue).flat() as any[]).find((x) => x.songId && S.songs[x.songId]);
    const sug = [
      { t: 1.5, line: 1, score: 90 },
      { t: 4.2, line: 2, est: true },
      { t: 7.9, line: 3, score: 88 },
      { t: 11.3, line: 4, est: true },
    ];
    S.ann[it.videoId] = { songId: it.songId, anchors: sug.map(({ t, line }) => ({ t, line })), status: 'auto', source: 'auto', autoGrade: 'B', versionType: null, instrumental: false };
    S.auto[it.videoId] = { songId: it.songId, anchors: sug, grade: 'B', confidence: 70 };
    S.seeks = [];
    S.player = { seekTo: (t: number) => S.seeks.push(t), playVideo() {}, pauseVideo() {}, getCurrentTime: () => 0,
                 getDuration: () => 20, getPlayerState: () => 2, loadVideoById() {}, setPlaybackRate() {} };
    S.ready = true;
    g.eval('loadShort')(it);
    return it.videoId as string;
  });
}

const state = (page: import('@playwright/test').Page) =>
  page.evaluate(() => { const S = (window as any).eval('S'); return { sel: S.selLine, seek: S.seeks[S.seeks.length - 1] }; });

test('e 依序跳到 ≈估 的句子、繞回第一句, 選中的那句 [ ] 直接能調', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seed(page);
  const mobile = info.project.name === 'mobile';
  const jump = async () => {
    if (mobile) await page.locator('.touch-bar [data-t="est"]').click();
    else await page.keyboard.press('e');
  };

  if (!mobile) await expect(page.locator('#autoEst')).toContainText('跳下一句 ≈估 (2)');
  await jump();
  expect(await state(page)).toEqual({ sel: 2, seek: 3.2 });            // 從那句前 1 秒播
  await expect(page.locator('#toast')).toContainText('≈估 1 / 2: 第 2 句');
  await expect(page.locator('.anchor-row.sel')).toHaveCount(1);
  await expect(page.locator('.anchor-row.sel .est')).toHaveCount(1);
  await expect(page.locator('#bar .tk.sel')).toHaveText('2');

  await jump();
  expect((await state(page)).sel).toBe(4);
  await jump();
  expect((await state(page)).sel).toBe(2);                              // 繞回第一句

  // 調過時間的就不再是 ≈估: 只剩第 4 句
  if (mobile) await page.locator('.touch-bar [data-t="nudge+"]').click();
  else await page.keyboard.press(']');
  await expect(page.locator('#bar .tk.est')).toHaveCount(1);
  if (!mobile) await expect(page.locator('#autoEst')).toContainText('跳下一句 ≈估 (1)');
  await jump();
  expect((await state(page)).sel).toBe(4);
  await jump();
  expect((await state(page)).sel).toBe(4);

  if (mobile) {
    const box = await page.locator('.touch-bar [data-t="est"]').boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(24);
    expect(box!.width).toBeGreaterThanOrEqual(24);
  } else {
    await page.locator('#autoEst').click();                             // 桌機面板上的按鈕也能用
    expect((await state(page)).sel).toBe(4);
  }
  expect(errors).toEqual([]);
});

test('沒有 ≈估 的片段: e 只提示, 不動選取也不跳', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => {
    const S = (window as any).eval('S');
    S.auto[S.cur.videoId].anchors.forEach((a: any) => { delete a.est; });
    (window as any).eval('renderAutoPanel')(); (window as any).eval('renderAnchors')();
  });
  await expect(page.locator('#autoEst')).toHaveCount(0);
  await page.evaluate(() => (window as any).eval('nextEst')());
  expect(await state(page)).toEqual({ sel: null, seek: undefined });
  await expect(page.locator('#toast')).toContainText('這支沒有 ≈估 的句子');
});

test('e 不改任何標註: anchors 時間、status、source 都跟跳之前一樣', async ({ page }) => {
  const vid = await seed(page);
  const snap = () => page.evaluate((v) => JSON.stringify((window as any).eval('S').ann[v]), vid);
  const before = await snap();
  for (let i = 0; i < 5; i++) await page.keyboard.press('e');
  expect(await snap()).toBe(before);
  expect(JSON.parse(before).status).toBe('auto');
});

test('在輸入框打字時按 e 不會跳 (跟其他快捷鍵一樣擋 INPUT)', async ({ page }) => {
  await seed(page);
  await page.evaluate(() => {
    const i = document.createElement('input'); i.id = 'tmpInput'; document.body.appendChild(i);
  });
  await page.locator('#tmpInput').focus();
  await page.keyboard.press('e');
  await expect(page.locator('#tmpInput')).toHaveValue('e');
  expect(await state(page)).toEqual({ sel: null, seek: undefined });
  await page.keyboard.press('Control+e');                               // ⌘/ctrl+e 也不算
  await page.locator('#tmpInput').blur();
  await page.keyboard.press('Control+e');
  expect(await state(page)).toEqual({ sel: null, seek: undefined });
});

test('盲標中: ≈估 不標、e 無效、手機按鈕藏起來 (不洩漏機器答案)', async ({ page }) => {
  await seed(page);
  const res = await page.evaluate(() => {
    const g = window as any, S = g.eval('S');
    const it = (Object.values(S.queue).flat() as any[]).find((x) => x.songId && S.songs[x.songId] && g.eval('blindPick')(x.videoId));
    const sug = [{ t: 1.5, line: 1, score: 90 }, { t: 4.2, line: 2, est: true }];
    S.ann[it.videoId] = { songId: it.songId, anchors: sug.map(({ t, line }) => ({ t, line })), status: 'auto', source: 'auto', autoGrade: 'B', versionType: null, instrumental: false };
    S.auto[it.videoId] = { songId: it.songId, anchors: sug, grade: 'B', confidence: 70 };
    S.blind = true;
    g.eval('loadShort')(it);
    // 從零打的點剛好落在機器 ≈估 的位置
    S.ann[it.videoId].anchors = [{ t: 4.2, line: 2 }];
    g.eval('renderAnchors')();
    return { blind: S.ann[it.videoId].blind, status: S.ann[it.videoId].status };
  });
  expect(res).toEqual({ blind: true, status: 'pending' });
  await expect(page.locator('.anchor-row .est')).toHaveCount(0);
  await expect(page.locator('#bar .tk.est')).toHaveCount(0);
  await expect(page.locator('#autoEst')).toHaveCount(0);
  await expect(page.locator('.touch-bar [data-t="est"]')).toBeHidden();
  await page.keyboard.press('e');
  expect(await state(page)).toEqual({ sel: null, seek: undefined });
});
