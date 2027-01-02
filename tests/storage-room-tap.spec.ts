import { test, expect, type Page } from '@playwright/test';
import type { RoomTower } from '../src/lib/roomTower';
import type { StorageRoom } from '../src/lib/storageRoom';

// 收納房間用手指點: 點一下只做一件事, 放開之後瀏覽器補的那一下不算
const DOLLS = 'are-ga-koi-01', CLOCK = 'panda-girl-07';
type Win = Window & { __storage: StorageRoom; __tower: RoomTower };

const own = (page: Page, ids: string[], items: unknown[]) => page.addInitScript(([ids, items]) => {
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' })); localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
}, [ids, items] as const);
const open = async (page: Page, view: string) => { await page.goto('/gacha/room/?t=12:00'); await page.waitForFunction(() => '__storage' in window && (window as unknown as Win).__tower?.state.rooms > 0); const b = page.locator(`#srViews [data-view="${view}"]`); if (await b.count()) await b.evaluate(b => (b as HTMLElement).click()); await page.waitForTimeout(400); };
/** 那一件在畫面上的中間 */
const spot = (page: Page, id: string) => page.evaluate(id => { const s = (window as unknown as Win).__storage, r = s.rect(s.layout.items.find(i => i.id === id)!)!, v = s.vp.getBoundingClientRect(); return [v.left + r.x + r.w / 2, v.top + r.y + r.h / 2]; }, id);
test.beforeEach(({ isMobile }, { title }) => { test.skip(isMobile === /桌機/.test(title), '手指在手機上測'); });

/** 點在那一件上, 手指停一下才放開 */
const tap = async (page: Page, x: number, y: number) => { const c = await page.context().newCDPSession(page); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(40); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await c.detach(); };

for (const [name, width, height, view, id, side, x, y] of [['直的, 牆上', 412, 915, 'front', CLOCK, 'wall', 30, 190], ['橫的, 地上', 915, 412, 'iso', DOLLS, 'floor', 300, 230]] as const) test(`手指點小物: 小卡不會一開就關 (${name})`, async ({ page }) => {
  await page.setViewportSize({ width, height }); await own(page, [id], [[id, side, x, y, 0]]); await open(page, view); const [px, py] = await spot(page, id);
  for (let n = 0; n < 4; n++) {
    await tap(page, px, py); await page.waitForTimeout(600); await expect(page.locator('#srDlg')).toBeVisible();
    const c = (await page.locator('#srDlg').boundingBox())!; expect(px < c.x || px > c.x + c.width || py < c.y || py > c.y + c.height).toBe(true);   // 點的地方在小卡外面
    await tap(page, px, py); await expect(page.locator('#srDlg')).toBeHidden(); await page.waitForTimeout(400);   // 再點一下外面才關
  }
});

test('手指點小物: 剛好在小卡的連結底下, 不會被帶去那一頁', async ({ page }) => {
  await page.setViewportSize({ width: 915, height: 412 }); await own(page, [DOLLS], [[DOLLS, 'floor', 312, 84, 0]]); await open(page, 'front'); const url = page.url(), [px, py] = await spot(page, DOLLS), dlg = page.locator('#srDlg');
  await tap(page, px, py); await expect(dlg).toBeVisible(); await page.waitForTimeout(500);
  const at = await page.evaluate(id => { const s = (window as unknown as Win).__storage, v = s.vp.getBoundingClientRect(); for (const a of document.querySelectorAll('#srDlg a')) { const r = a.getBoundingClientRect(); for (let y = r.top + 1; y < r.bottom; y++) for (let x = r.left + 1; x < r.right; x++) { const [ax, ay] = (s as unknown as { artXY(x: number, y: number): number[] }).artXY(x, y).map(Math.floor); if ((s as unknown as { topAt(x: number, y: number): { it?: { id: string } } | null }).topAt(ax, ay)?.it?.id === id && v.left < x) return [x, y]; } } return null; }, DOLLS);
  expect(at).not.toBeNull(); await page.keyboard.press('Escape'); await expect(dlg).toBeHidden(); await page.waitForTimeout(400);
  await tap(page, at![0], at![1]); await page.waitForTimeout(900); expect(page.url()).toBe(url); await expect(dlg).toBeVisible();
});

test('橫的手機: 放大、縮小按得到, 沒有被星球和標誌蓋住', async ({ page }) => {
  await own(page, [DOLLS], [[DOLLS, 'floor', 312, 84, 0]]); await page.setViewportSize({ width: 915, height: 412 }); await open(page, 'front');
  for (const [width, height] of [[667, 375], [844, 390], [860, 400], [861, 400], [915, 412], [932, 430]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(200);
    expect(await page.evaluate(() => [...document.querySelectorAll('#srBar button')].filter(b => b.checkVisibility()).flatMap(b => { const r = b.getBoundingClientRect(); return [.1, .5, .9].filter(f => !b.contains(document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2))).map(f => `${b.id || b.textContent} ${f}`); })), `${width}x${height}`).toEqual([]);
  }
});

/** 每一種大小: 第一下放大至少大一成, 再縮小就回到整張 */
const steps = async (page: Page, sizes: number[][]) => {
  await own(page, [DOLLS], [[DOLLS, 'floor', 312, 84, 0]]); await open(page, 'front'); const zoom = () => page.evaluate(() => (window as unknown as { __storage: { zoom: { s: number } } }).__storage.zoom.s), press = (id: string) => page.locator(id).evaluate(b => (b as HTMLElement).click());
  for (const view of ['front', 'iso']) for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height }); await page.locator(`#srViews [data-view="${view}"]`).evaluate(b => (b as HTMLElement).click()); await page.waitForTimeout(500); const all = await zoom();
    await press('#srIn'); expect(await zoom() / all, `${view} ${width}x${height}`).toBeGreaterThan(1.1); await press('#srOut'); expect(await zoom()).toBeCloseTo(all, 5); await expect(page.locator('#srOut')).toHaveAttribute('aria-disabled', 'true');
  }
};
test('桌機: 第一下放大就看得出來, 縮小回到整張', async ({ page }) => { test.slow(); await steps(page, [[1280, 720], [1366, 768], [1440, 900], [1536, 730], [1920, 950], [2048, 1000]]); });
test('手機: 第一下放大就看得出來, 縮小回到整張', async ({ page }) => { test.slow(); await steps(page, [[360, 640], [390, 844], [412, 915], [414, 896], [430, 932], [915, 412]]); });
