import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { Night } from '../src/lib/roomNight';
import type { RoomTower } from '../src/lib/roomTower';
import type { StorageRoom } from '../src/lib/storageRoom';

// 收納房間開頁只載畫得出房間的程式, 其他的碰到才載。載得再慢, 第一下都要算
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), THINGS = ROOM.things, TRAIN = ROOM.town.home[0][0] as string;
const ALL: string[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects.map((o: { id: string }) => o.id);
const CAT = 'tokyo-marble-01', CHARM = ALL.find(i => THINGS[i]?.tray)!;
type Win = Window & { __storage: StorageRoom; __tower: RoomTower; __night: Night };

const own = (page: Page, ids: string[], items: unknown[] = []) => page.addInitScript(([ids, items]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if ((items as unknown[]).length) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
}, [ids, items] as const);
const open = async (page: Page, t = '12:00') => { await page.goto(`/gacha/room/?t=${t}`); await page.waitForFunction(() => (window as unknown as Win).__tower?.state.rooms > 0 && '__night' in window); };
/** 載過哪幾份程式 (檔名去掉後面的雜湊) */
const code = (page: Page) => page.evaluate(() => performance.getEntriesByType('resource').map(r => /_astro\/(\w+)\.[^/]*\.js/.exec(r.name)?.[1]).filter(Boolean) as string[]);
/** 接下來的網路是 3G, 電腦慢四倍 */
const slow = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page); await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 5e4, uploadThroughput: 5e4 }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
};
/** 點一下就走, 不先滑過去等 */
const tap = async (page: Page, { x, y }: { x: number; y: number }, touch: boolean) => touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
const middle = async (page: Page, q: string) => { const b = (await page.locator(q).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

test('開頁: 沒有小物的只載空房間, 有小物的多載擺法; 近看、換間、布置都等碰到', async ({ page, context, isMobile }) => {
  await open(page); let got = await code(page); for (const f of ['roomThings', 'roomPlay', 'roomEdit', 'towerWalk', 'trayNear', 'townNear']) expect(got, f).not.toContain(f);
  const two = await context.newPage(); await own(two, [CAT], [[CAT, 'floor', 150, 200, 0]]); await open(two); got = await code(two); expect(got).toContain('roomThings'); for (const f of ['roomPlay', 'roomEdit', 'towerWalk']) expect(got, f).not.toContain(f);
  await tap(two, await middle(two, '.sr-view'), isMobile); await expect.poll(async () => { const c = await code(two); return c.includes('roomPlay') && c.includes('towerWalk'); }).toBe(true);
});

test('慢的網路, 第一下就點收納箱: 打得開', async ({ page, isMobile }) => {
  await own(page, [CAT, CHARM], [[CAT, 'floor', 150, 200, 0]]); await open(page); await slow(page); await tap(page, await middle(page, '#srLid'), isMobile);
  await expect(page.locator('#srBox')).toBeVisible(); await expect(page.locator('#sr.edit')).toBeVisible({ timeout: 15000 });
});

test('慢的網路, 第一下就點情景箱: 靠近看得到', async ({ page, isMobile }) => {
  await own(page, [CAT, TRAIN], [[CAT, 'floor', 150, 200, 0]]); await open(page); await slow(page);
  const at = await page.evaluate(() => { const r = (window as unknown as Win).__storage.nearRect('town')!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; });
  await tap(page, at, isMobile); await expect(page.locator('#srTown')).toBeVisible({ timeout: 15000 });
});

test('慢的網路, 第一下就點小樓: 人走過去, 房間換好', async ({ page, isMobile }) => {
  await own(page, [CAT, ...ALL.filter(i => i !== CAT)].slice(0, 60), [[CAT, 'floor', 150, 200, 0]]); await open(page); await slow(page);
  await tap(page, await middle(page, '#srTower button >> nth=1'), isMobile);
  await expect.poll(() => page.evaluate(() => { const s = (window as unknown as Win).__tower.state; return s.there && s.at; }), { timeout: 15000 }).toBe(1); await expect(page.locator('#sr.leaving')).toHaveCount(0, { timeout: 15000 });
  expect(await page.evaluate(() => (window as unknown as Win).__storage.layout.items.length)).toBe(0);
});

test('慢的網路, 第一下就拉吊燈: 會亮', async ({ page, isMobile }) => {
  await own(page, [CAT], [[CAT, 'floor', 150, 200, 0]]); await open(page, '21:00'); await slow(page); await tap(page, await middle(page, '#srVp button[aria-label^="吊燈的拉繩"]'), isMobile);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__night.step), { timeout: 15000 }).toBe(1);
});

test('慢的網路, 第一下就點小物: 看得到出處; 程式還沒到又點了收納箱, 兩下都算', async ({ page, isMobile }) => {
  await own(page, [CAT], [[CAT, 'floor', 150, 200, 0]]); await open(page); await page.route(/roomPlay[^/]*\.js/, async r => { await new Promise(f => setTimeout(f, 1200)); await r.continue(); });
  const at = await page.evaluate(id => { const s = (window as unknown as Win).__storage, r = s.rect(s.layout.items.find(i => i.id === id)!)!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, CAT);
  await tap(page, at, isMobile); await tap(page, await middle(page, '#srLid'), isMobile); await expect(page.locator('#srDlg')).toBeHidden();
  await expect(page.locator('#srDlg')).toBeVisible({ timeout: 10000 }); await expect(page.locator('#srLid')).toHaveAttribute('aria-expanded', 'true');
});

test('都沒碰, 閒下來也會先載好: 之後沒有網路一樣換得了間、存得住', async ({ page, context }) => {
  await own(page, [CAT, ...ALL.filter(i => i !== CAT)].slice(0, 30), [[CAT, 'floor', 150, 200, 0]]); await open(page); await expect.poll(async () => { const c = await code(page); return c.includes('roomPlay') && c.includes('towerWalk'); }, { timeout: 12000 }).toBe(true);
  await context.setOffline(true); await page.locator('#srTower button').nth(1).click(); await expect.poll(() => page.evaluate(() => { const s = (window as unknown as Win).__tower.state; return s.there && s.at; })).toBe(1);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('nishina-storage-tower')!)?.at)).toBe(1);
});

test('空的房間開著, 別的分頁抽到第一件: 收納箱裡就有, 拿得出來', async ({ page, context }) => {
  await open(page); await expect(page.locator('#srBox a')).toBeVisible(); const two = await context.newPage(); await two.goto('/gacha/room/?t=12:00');
  await two.evaluate(id => localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: { [id]: 1 }, coins: 0, stock: 3, day: '2027-01-01' })), CAT); await two.close();
  await expect(page.locator(`#srBox [data-id="${CAT}"]`)).toBeVisible(); if (!await page.locator('#sr.edit').count()) await page.locator('#srLid').click(); await expect(page.locator('#sr.edit')).toBeVisible();
  await page.locator(`#srBox [data-id="${CAT}"]`).click(); await expect.poll(() => page.evaluate(() => (window as unknown as Win).__storage.layout.items.map(i => i.id))).toEqual([CAT]);
});

test('櫃頂擺滿了又有收藏盤的存檔: 房間照樣打得開, 擋到的挪到別的地方', async ({ page }) => {
  const top = ALL.filter(i => THINGS[i] && !THINGS[i].tray && ['tabletop', 'flat'].includes(THINGS[i].rest) && THINGS[i].size[0] >= 25 && THINGS[i].size[0] <= 40 && THINGS[i].size[1] >= 22 && THINGS[i].size[1] <= 40), items: unknown[][] = []; let x = 187;
  for (const id of top) { const w = THINGS[id].size[0]; if (x + w <= 352) { items.push([id, 'top', x, 4, 0]); x = Math.ceil(x + w); } }
  expect(items.length).toBeGreaterThan(3); items.push([CHARM, 'tray', 0, 0, 0]); await own(page, items.map(i => i[0] as string), items); await open(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__storage.layout.items.map(i => i.id).sort())).toEqual(items.map(i => i[0]).sort());
});

test('近看的時候重新整理, 其他程式還沒載到: 按一次上一頁就離開', async ({ page, isMobile }) => {
  await own(page, [CAT, CHARM], [[CHARM, 'tray', 2, 0, 0]]); await page.goto('/gacha/'); await open(page); const depth = () => page.evaluate(() => history.state?.depth ?? 0);
  const r = await page.evaluate(() => { const { x, y, w, h } = (window as unknown as Win).__storage.nearRect('tray')!, v = document.querySelector('.sr-view')!.getBoundingClientRect(); return { x: v.x + x + w / 2, y: v.y + y + h / 2 }; });
  await tap(page, r, isMobile); await expect(page.locator('#srNear')).toBeVisible(); await expect.poll(depth).toBe(1);
  await page.route(/_astro\/roomPlay\./, async r => { await new Promise(f => setTimeout(f, 6000)); await r.continue().catch(() => {}); });
  await page.reload(); await page.waitForFunction(() => '__storage' in window); await expect.poll(depth, { timeout: 2000 }).toBe(0);
  await page.evaluate(() => history.back()); await page.waitForURL(/\/gacha\/$/, { timeout: 5000 });
});

// 開頁少了哪一個檔都不能留著空房間
const shown = (page: Page) => page.evaluate(() => { const c = document.getElementById('srCv') as HTMLCanvasElement, s = (window as unknown as Win).__storage; return c.width > 300 && c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0) && s ? s.layout.items.map(i => i.id) : []; }).catch(() => [] as string[]);
for (const [what, file] of [['尺寸表', /gacha\/room\/room\.json/], ['小物名單', /gacha\/objects\.json/], ['擺放的程式', /_astro\/roomThings\./], ['房間的圖', /gacha\/room\/room-(iso|front)\.webp/]] as const) test(`開頁的時候${what}斷了一次: 自己會好, 不用按`, async ({ page }) => {
  let n = 0; await page.route(file, r => n++ ? r.continue() : r.abort('connectionreset')); await own(page, [CAT], [[CAT, 'floor', 150, 200, 0]]); await page.goto('/gacha/room/?t=12:00');
  await expect.poll(() => shown(page), { timeout: 10000 }).toEqual([CAT]); await expect(page.locator('#srBox .sh-btn')).toHaveCount(0); expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test('開頁的時候尺寸表一直沒有回應: 自己重新整理一次; 又沒有回應就有按鈕, 之後到了照樣開好', async ({ page, isMobile }) => {
  test.skip(isMobile, '跑一次就好'); test.setTimeout(70_000); let n = 0, come = () => {}; const held = new Promise<void>(f => { come = f; }); await page.route(/gacha\/room\/room\.json/, async r => { n++; await held; await r.continue().catch(() => {}); });
  await own(page, [CAT, CHARM], [[CAT, 'floor', 150, 200, 0]]); await page.goto('/gacha/room/?t=12:00'); await expect(page.locator('#srBox .sh-btn')).toHaveText('再試一次', { timeout: 50000 }); expect(n).toBe(2);
  come(); await expect.poll(() => shown(page), { timeout: 8000 }).toEqual([CAT]); await expect(page.locator('#srBox .sh-btn')).toHaveCount(0); await page.locator('#srLid').click(); await expect(page.locator(`#srBox [data-id="${CHARM}"]`)).toBeVisible();
});

test('一件小物的圖很慢: 房間和其他的先出來, 到了再補上', async ({ page }) => {
  const MUG = 'hot-milk-04'; let come = () => {}; const held = new Promise<void>(f => { come = f; }); await page.route(/room\/hot-milk-04-(iso|front)\.webp/, async r => { await held; await r.continue().catch(() => {}); });
  await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0], [MUG, 'floor', 200, 200, 0]]); await page.goto('/gacha/room/?t=12:00'); await expect.poll(() => shown(page), { timeout: 8000 }).toEqual([CAT, MUG]);
  const has = (id: string) => page.evaluate(id => (window as unknown as Win).__storage.stack.some(s => s.of.id === id), id); expect(await has(CAT)).toBe(true); expect(await has(MUG)).toBe(false); come(); await expect.poll(() => has(MUG)).toBe(true);
});
