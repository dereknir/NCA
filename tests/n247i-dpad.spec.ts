import { test, expect, type Page } from '@playwright/test';

// N247i 的方向鍵: 包著決定鍵的圓環, 上下左右各是一塊。跟鍵盤的方向鍵同一套:
// MENU 九宮格移動選取、清單上下移; 待受這些用不到方向的畫面按了沒事。按方向不能按到中間的決定鍵。
test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  // 不演開場; 今天的信當作讀過了 (不然 2.5 秒後跳通知, 任何鍵都變成開信)
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem('rm-intro', '1');
      localStorage.setItem('n247i-mail', new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10));
    } catch { /* */ }
  });
});

const pad = (page: Page) => page.locator('.rm-pick .n2-pad');
const view = (page: Page) => page.locator('.rm-pick .n2-view.on');
// 環寬 28px、整個 88px: 點每一塊的正中間
const AT = { U: { x: 44, y: 12 }, D: { x: 44, y: 76 }, L: { x: 12, y: 44 }, R: { x: 76, y: 44 }, C: { x: 44, y: 44 } };
const press = (page: Page, d: keyof typeof AT) => pad(page).click({ position: AT[d] });
const selected = (page: Page) => page.locator('.rm-pick .n2-menu a').evaluateAll((as) => as.findIndex((a) => a.classList.contains('sel')));

async function pickUp(page: Page) {
  await page.goto('/');
  await page.locator('[data-k="phone"]').click({ force: true });
  await expect(page.locator('.rm-pick .n2')).toHaveClass(/is-open/);
  await expect(view(page)).toHaveAttribute('data-v', 'standby');
}

test('MENU: 右、下、左、上各移一格, 選取照九宮格走; 決定鍵沒有被按到', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await pickUp(page);
  await press(page, 'C');
  await expect(view(page)).toHaveAttribute('data-v', 'menu');
  expect(await selected(page)).toBe(0);
  await press(page, 'R');
  expect(await selected(page)).toBe(1);
  await press(page, 'D');
  expect(await selected(page)).toBe(4);
  await press(page, 'L');
  expect(await selected(page)).toBe(3);
  await press(page, 'U');
  expect(await selected(page)).toBe(0);
  await press(page, 'U');                       // 第一列再往上: 繞到最後一列
  expect(await selected(page)).toBe(9);
  await expect(view(page)).toHaveAttribute('data-v', 'menu');   // 還在 MENU, 沒有哪一下變成「選択」
  expect(errors).toEqual([]);
});

test('清單: 上下移動選取; 待受畫面按方向沒有作用也不出錯', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await pickUp(page);
  for (const d of ['U', 'R', 'D', 'L'] as const) await press(page, d);
  await expect(view(page)).toHaveAttribute('data-v', 'standby');
  await press(page, 'C');                       // MENU, 第一格是着うた
  await press(page, 'C');
  const items = page.locator('.rm-pick .n2-list .it');
  await expect(items.first()).toContainText('曲');
  await expect(items.nth(0)).toHaveClass(/sel/);
  await press(page, 'D');
  await expect(items.nth(1)).toHaveClass(/sel/);
  await press(page, 'U');
  await expect(items.nth(0)).toHaveClass(/sel/);
  await press(page, 'R');                       // 清單沒有左右
  await expect(items.nth(0)).toHaveClass(/sel/);
  expect(errors).toEqual([]);
});

// 選到的那一列: 第幾列、清單捲到哪裡、有沒有被黏在上面的標題列或下緣切到
const row = (page: Page) => page.locator('.rm-pick .n2-list.on').evaluate((v) => {
  const s = v.querySelector('.it.sel')!, a = s.getBoundingClientRect(), c = v.getBoundingClientRect();
  return {
    title: v.querySelector('.hd')!.textContent, i: [...v.querySelectorAll('.it')].indexOf(s), top: v.scrollTop,
    whole: a.top >= v.querySelector('.hd')!.getBoundingClientRect().bottom - .5 && a.bottom <= c.bottom + .5,
  };
});

test('長的清單: 往下走到底再往上走到頂, 選到的那一列每一步都整列看得到', async ({ page }) => {
  await pickUp(page);
  await press(page, 'C');
  for (const [app, name] of [[1, '着うた'], [2, 'ワンセグ']] as const) {
    await page.locator('.rm-pick .n2-menu a').nth(app - 1).evaluate((a: HTMLElement) => { if (!a.classList.contains('sel')) a.click(); a.click(); });
    const items = page.locator('.rm-pick .n2-list.on .it');
    await expect(items.nth(1)).toBeVisible();
    if (app === 1) {   // 曲數最多的那張專輯
      const n = await items.locator('.s').evaluateAll((els) => els.map((e) => +(e.textContent!.match(/(\d+)曲/)?.[1] ?? 0)));
      await items.nth(n.indexOf(Math.max(...n))).click();
      await expect(page.locator('.rm-pick .n2-list.on .hd')).not.toHaveText('♪ 着うた');
    }
    const n = await items.count(), cut: string[] = [];
    expect(n, `${name} 的清單不夠長, 測不到捲動`).toBeGreaterThan(9);
    for (const d of ['D', 'U'] as const) for (let k = 1; k < n; k++) {
      await press(page, d);
      const r = await row(page);
      expect(r.i).toBe(d === 'D' ? k : n - 1 - k);
      if (!r.whole) cut.push(`${d} 第 ${r.i + 1} 列`);
    }
    expect(cut, name).toEqual([]);
    expect((await row(page)).top).toBe(0);
    for (let k = 0; k < (app === 1 ? 2 : 1); k++) await page.locator('.rm-pick [data-k="L"]').click();   // 退回 MENU
    await expect(view(page)).toHaveAttribute('data-v', 'menu');
  }
});

test('「戻る」和 Esc 回到清單: 停在離開前的那一列, 捲動位置也一樣; 新打開的清單從第一列開始', async ({ page }) => {
  await pickUp(page);
  await press(page, 'C');
  await press(page, 'C');
  const back = page.locator('.rm-pick [data-k="L"]');
  await expect(page.locator('.rm-pick .n2-list.on .s').first()).toContainText('曲');
  // 專輯 → 第一張裡歌數夠多的, 走到第 k 首
  const songs = await page.locator('.rm-pick .n2-list.on .s').evaluateAll((els) => els.map((e) => +e.textContent!.match(/(\d+)曲/)![1]));
  const album = songs.findIndex((n, i) => i > 0 && n > 9), k = 9;
  expect(album, '找不到夠長的專輯').toBeGreaterThan(0);
  for (let i = 0; i < album; i++) await press(page, 'D');
  const atAlbum = await row(page);
  await press(page, 'C');
  await expect(page.locator('.rm-pick .n2-list.on .it')).toHaveCount(songs[album]);
  expect(await row(page)).toMatchObject({ i: 0, top: 0 });
  for (let i = 0; i < k; i++) await press(page, 'D');
  const atSong = await row(page);
  expect(atSong.top).toBeGreaterThan(0);
  for (const leave of [() => back.click(), () => page.keyboard.press('Escape')]) {
    await press(page, 'C');
    await expect(page.locator('.rm-pick .n2-song.on .hd i')).toBeVisible();
    await leave();
    await expect(view(page)).toHaveAttribute('data-v', 'list');
    await expect(page.locator('.rm-pick .n2-list.on .it')).toHaveCount(songs[album]);
    expect(await row(page)).toEqual(atSong);
  }
  await back.click();
  await expect(page.locator('.rm-pick .n2-list.on .it')).toHaveCount(songs.length);
  expect(await row(page)).toEqual(atAlbum);
  await back.click();
  await expect(view(page)).toHaveAttribute('data-v', 'menu');
  expect(await selected(page)).toBe(0);
});

test('每個方向的點擊區至少 24×24, 而且那一格正中間點到的是那個方向', async ({ page }) => {
  await pickUp(page);
  const hit = await pad(page).evaluate((el, AT) => {
    const r = el.getBoundingClientRect();
    const at = (x: number, y: number) => { const b = document.elementFromPoint(r.left + x, r.top + y) as HTMLElement | null; return b?.dataset.d || b?.dataset.k || ''; };
    const out: Record<string, boolean> = {};
    for (const [d, p] of Object.entries(AT)) {
      // 以那一塊的中心為準, 上下左右各 12px 的四個角都要是同一顆
      out[d] = [[-11, -11], [11, -11], [-11, 11], [11, 11], [0, 0]].every(([dx, dy]) => at(p.x + dx, p.y + dy) === d);
    }
    return out;
  }, AT);
  expect(hit).toEqual({ U: true, D: true, L: true, R: true, C: true });
});
