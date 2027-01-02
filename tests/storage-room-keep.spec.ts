import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { RoomTower } from '../src/lib/roomTower';
import type { StorageRoom } from '../src/lib/storageRoom';
import type { TownNear } from '../src/lib/townNear';
import type { TrayNear } from '../src/lib/trayNear';

// 收納房間: 每一件小物永遠剛好在一個地方。擺在哪一間、情景箱、收藏盤、收納箱都算, 不會不見, 也不會變兩個
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), THINGS = ROOM.things, MODELS: string[] = ROOM.town.home.map((h: string[]) => h[0]);
const ALL: string[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects.map((o: { id: string }) => o.id);
const CAT = 'tokyo-marble-01', MUG = 'hot-milk-04', TABLE = 'one-room-03', CHARMS = ALL.filter(i => THINGS[i]?.tray), KEY = 'nishina-storage-room', REST = 'nishina-storage-tower';
type Win = Window & { __storage: StorageRoom; __tower: RoomTower; __tray?: TrayNear; __town?: TownNear };

const own = (page: Page, ids: string[], items: unknown[] = []) => page.addInitScript(([ids, items]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if ((items as unknown[]).length) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
}, [ids, items] as const);
const ready = (page: Page) => page.waitForFunction(() => '__storage' in window && (window as unknown as Win).__tower?.state.rooms > 0);
const open = async (page: Page) => { await page.goto('/gacha/room/?t=12:00'); await ready(page); };
const inRoom = (page: Page) => page.evaluate(() => (window as unknown as Win).__storage.layout.items.map(i => i.id).sort());
const saved = (page: Page, key = KEY) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
const thumb = (page: Page, id: string) => page.locator(`#srBox [data-id="${id}"]`);
const arrange = async (page: Page) => { if (await page.locator('#srLid').getAttribute('aria-expanded') === 'false') await page.locator('#srLid').evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#sr.edit #srBox')).toBeVisible(); await page.waitForFunction(() => !!(window as unknown as Win).__storage.hand); };
const late = (page: Page, file: RegExp, ms: number) => page.route(file, async r => { await new Promise(f => setTimeout(f, ms)); await r.continue().catch(() => {}); });

test('擺放的程式還沒載到就換視角: 擺好的都還在, 視角照他選的', async ({ page, isMobile }) => {
  await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0], [MUG, 'floor', 200, 200, 0]]); await late(page, /_astro\/roomThings\./, 2500);
  await page.goto('/gacha/room/?t=12:00'); const other = page.locator('[data-view]').nth(isMobile ? 0 : 1), view = await other.getAttribute('data-view');
  await page.waitForTimeout(900); await other.click(); await ready(page); await expect(page.locator(`[data-view="${view}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await saved(page)).view).toBe(view); expect(await inRoom(page)).toEqual([MUG, CAT].sort()); expect((await saved(page)).items).toHaveLength(2);
});

test('擺放的程式還沒載到就打開收納箱: 載好之後點得出來', async ({ page }) => {
  await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0]]); await late(page, /_astro\/roomThings\./, 2000);
  await page.goto('/gacha/room/?t=12:00'); await page.waitForTimeout(900); await page.locator('#srLid').click(); await ready(page);
  await expect(page.locator('#sr.edit')).toBeVisible(); await expect.poll(() => page.evaluate(() => !!(window as unknown as Win).__storage.hand)).toBe(true); await thumb(page, MUG).click(); await expect.poll(() => inRoom(page)).toEqual([MUG, CAT].sort());
});

test('點出來、圖還在載, 別的分頁擺了同一件: 只有一個, 在那邊擺的地方', async ({ page, context }) => {
  await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0]]); await open(page); await arrange(page); const two = await context.newPage(); await two.goto('/gacha/');
  await page.evaluate(id => { const s = (window as unknown as Win).__storage, get = s.fetch.bind(s); s.fetch = async (i, v) => { const a = await get(i, v); if (i === id) await new Promise<void>(f => { addEventListener('art', () => f(), { once: true }); }); return a; }; }, MUG);   // 這一件的圖等叫了才到
  await thumb(page, MUG).evaluate(b => (b as HTMLElement).click());
  await two.evaluate(([k, id]) => { const s = JSON.parse(localStorage.getItem(k)!); s.items.push([id, 'floor', 200, 200, 0]); localStorage.setItem(k, JSON.stringify(s)); }, [KEY, MUG]);
  await expect.poll(() => inRoom(page)).toEqual([MUG, CAT].sort()); await page.evaluate(() => dispatchEvent(new Event('art'))); await page.waitForTimeout(500);
  expect(await inRoom(page)).toEqual([MUG, CAT].sort()); expect((await saved(page)).items).toEqual([[CAT, 'floor', 60, 200, 0], [MUG, 'floor', 200, 200, 0]]);
});

test('手指從收納箱拖出來、圖還在載, 第二根手指碰到: 那一件回到收納箱, 看得到', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手指'); await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0]]); await open(page); await arrange(page); await page.waitForTimeout(400);
  await page.evaluate(id => { const s = (window as unknown as Win).__storage, get = s.fetch.bind(s); s.fetch = async (i, v) => { const a = await get(i, v); if (i === id) { await new Promise(f => setTimeout(f, 900)); } return a; }; }, MUG);
  const r = (await thumb(page, MUG).boundingBox())!, v = (await page.locator('#srVp').boundingBox())!, touch = fingers(await page.context().newCDPSession(page));
  const a = { x: r.x + 20, y: r.y + 20 }, b = { x: v.x + 190, y: v.y + 200 }; await touch('touchStart', [a]); for (let n = 1; n <= 6; n++) await touch('touchMove', [{ x: a.x + (b.x - a.x) * n / 6, y: a.y + (b.y - a.y) * n / 6 }]);
  await touch('touchStart', [b, { x: v.x + 60, y: v.y + 60 }]); await touch('touchEnd', []); await page.waitForTimeout(1300); expect(await inRoom(page)).toEqual([CAT]); await expect(thumb(page, MUG)).toBeVisible();
});

test('按上一頁回來 (瀏覽器留著的那一頁, 離開時收不到通知): 擺法和新抽到的都是現在的', async ({ page }) => {
  await own(page, [CAT], [[CAT, 'floor', 60, 200, 0]]); await open(page);
  await page.evaluate(([k, cat, mug]) => { localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: { [cat]: 1, [mug]: 1 }, coins: 0, stock: 3, day: '2027-01-01' })); localStorage.setItem(k, JSON.stringify({ v: 1, items: [[cat, 'floor', 60, 200, 0], [mug, 'floor', 200, 200, 0]] })); dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }, [KEY, CAT, MUG]);
  await expect.poll(() => inRoom(page)).toEqual([MUG, CAT].sort()); await page.locator('[data-view][aria-pressed="false"]').click(); await expect.poll(async () => (await saved(page)).view).toBeTruthy(); expect((await saved(page)).items).toHaveLength(2);
});

const fingers = (cdp: CDPSession) => (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', pts: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: Math.round(p.x), y: Math.round(p.y), id })) });
