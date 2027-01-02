import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { RoomTower } from '../src/lib/roomTower';
import type { StorageRoom } from '../src/lib/storageRoom';
import type { TownNear } from '../src/lib/townNear';

// 收納房間只用鍵盤: 焦點一直在看得到、框得對的地方
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), THINGS = ROOM.things, MODELS: string[] = ROOM.town.home.map((h: string[]) => h[0]);
const ALL: string[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects.map((o: { id: string }) => o.id);
const CAT = 'tokyo-marble-01', MUG = 'hot-milk-04', CHARM = ALL.find(i => THINGS[i]?.tray)!, KEY = 'nishina-storage-room';
/** 轉四分之一圈差很多的一件 */
const LONG = ALL.find(i => THINGS[i]?.rest === 'floor' && THINGS[i].size[0] > 90 && THINGS[i].size[1] < 50)!;
type Win = Window & { __storage: StorageRoom; __tower: RoomTower; __town: TownNear };

test.beforeEach(({ isMobile }) => { test.skip(isMobile, '鍵盤在桌機上測'); });
const own = (page: Page, ids: string[], items: unknown[] = []) => page.addInitScript(([ids, items]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if ((items as unknown[]).length) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
}, [ids, items] as const);
const open = async (page: Page) => { await page.goto('/gacha/room/?t=12:00'); await page.waitForFunction(() => '__storage' in window && (window as unknown as Win).__tower?.state.rooms > 0); };
const arrange = async (page: Page) => { await page.locator('#srLid').focus(); await page.keyboard.press('Enter'); await expect(page.locator('#sr.edit #srBox')).toBeVisible(); await page.waitForFunction(() => !!(window as unknown as Win).__storage.hand); };
const key = (page: Page, id: string, where = '#srKeys') => page.locator(`${where} [data-id="${id}"]`);
/** 框離那一件多遠 (像素) */
const off = (page: Page, id: string) => page.evaluate(id => {
  const w = window as unknown as Win, near = w.__town?.opened ? w.__town : null, r = near ? near.rect(near.items.find(i => i.id === id)!)! : w.__storage.rect(w.__storage.layout.items.find(i => i.id === id)!)!, b = document.activeElement as HTMLElement;
  return b.dataset.id === id ? Math.round(Math.max(Math.abs(b.offsetLeft - r.x), Math.abs(b.offsetTop - r.y), Math.abs(b.offsetWidth - r.w), Math.abs(b.offsetHeight - r.h))) : `焦點在 ${b.dataset.id ?? b.id}`;
}, id);
/** 別的分頁存了 */
const elsewhere = async (page: Page, set: Record<string, unknown>) => { const two = await page.context().newPage(); await two.goto('/gacha/'); await two.evaluate(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, set); await two.close(); };

test('按 ? 打開說明: Esc 先關說明, 後面的近看和收納箱不動', async ({ page }) => {
  await own(page, [CAT, CHARM], [[CAT, 'floor', 60, 200, 0], [CHARM, 'tray', 2, 0, 0]]); await open(page); await arrange(page); await key(page, 'tray').focus(); await page.keyboard.press('Enter'); await expect(page.locator('#srNear')).toBeVisible();
  await page.keyboard.press('?'); await expect(page.locator('dialog[open]')).toHaveCount(1); await page.keyboard.press('Escape'); await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('#srNear')).toBeVisible(); await expect(page.locator('#sr.edit')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.locator('#srNear')).toBeHidden();
});

test('Enter 轉了之後, 框跟著換大小', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, [LONG], [[LONG, 'floor', 60, 150, 0]]); await open(page); await arrange(page); await key(page, LONG).focus(); await expect.poll(() => off(page, LONG)).toBeLessThan(2);
  for (let n = 0; n < 2; n++) { await page.keyboard.press('Enter'); await page.waitForTimeout(150); expect(await off(page, LONG)).toBeLessThan(2); }
});

test('電車自己開走, 框跟著走', async ({ page }) => {
  test.slow(); await own(page, MODELS); await open(page); await key(page, 'town').focus(); await page.keyboard.press('Enter'); await expect(page.locator('#srTown')).toBeVisible();
  const train = await page.waitForFunction(() => { const t = (window as unknown as Win).__town; return t?.items.find(i => i.run && Math.abs(i.run.target - i.run.x) > 5)?.id; }, null, { timeout: 20000 }).then(h => h.jsonValue()) as string, left = () => key(page, train, '#srTownKeys').evaluate(b => (b as HTMLElement).offsetLeft);
  await key(page, train, '#srTownKeys').focus(); const was = await left(); await expect.poll(async () => Math.abs(await left() - was), { timeout: 15000 }).toBeGreaterThan(30); expect(await off(page, train)).toBeLessThan(12);
});

/** 等六秒: 第一班的時間過了才改 */
test('改回要動畫: 電車會自己再開', async ({ page }) => {
  test.slow(); await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, MODELS); await open(page); await key(page, 'town').focus(); await page.keyboard.press('Enter'); await expect(page.locator('#srTown')).toBeVisible(); await page.waitForTimeout(6000);
  const runs = () => page.evaluate(() => (window as unknown as Win).__town.items.some(i => i.run)); expect(await runs()).toBe(false); await page.emulateMedia({ reducedMotion: 'no-preference' }); await expect.poll(runs, { timeout: 8000 }).toBe(true);
});

test('收納箱裡按 Enter, 沒有地方放: 焦點還在那一件', async ({ page }) => {
  await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0]]); await open(page); await arrange(page); await page.evaluate(() => { (window as unknown as Win).__storage.layout.spot = () => false; });
  const mug = page.locator(`#srBox [data-id="${MUG}"]`); await mug.focus(); await page.keyboard.press('Enter'); await expect(mug).toHaveClass(/no/); await expect(mug).toBeFocused();
});

test('放大之後 Tab 到開關和拉繩: 畫面移過去看得到', async ({ page }) => {
  await own(page, [CAT], [[CAT, 'floor', 300, 230, 0]]); await open(page); for (let n = 0; n < 4; n++) await page.locator('#srIn').evaluate(b => (b as HTMLElement).click());
  for (const name of ['牆上的開關', /^吊燈的拉繩/]) {
    await key(page, CAT).focus(); await page.waitForTimeout(100); const b = page.getByRole('button', { name }); await b.focus(); await page.waitForTimeout(100);
    const [r, v] = [await b.boundingBox(), await page.locator('#srVp').boundingBox()]; expect(r!.x).toBeGreaterThanOrEqual(v!.x); expect(r!.y).toBeGreaterThanOrEqual(v!.y); expect(r!.x + r!.width).toBeLessThanOrEqual(v!.x + v!.width); expect(r!.y + r!.height).toBeLessThanOrEqual(v!.y + v!.height);
    expect(await page.locator('#srVp').evaluate(v => [v.scrollLeft, v.scrollTop])).toEqual([0, 0]);
  }
});

test('別的分頁動了東西: 焦點不掉; 那一件搬走框跟著, 收走了就到收納箱, 那一間關了就到還在的那一間', async ({ page }) => {
  await own(page, [CAT, MUG, ...ALL.filter(i => THINGS[i])].slice(0, 30), [[CAT, 'floor', 60, 200, 0]]); await open(page); await arrange(page); const mug = page.locator(`#srBox [data-id="${MUG}"]`); await mug.focus();
  await elsewhere(page, { [KEY]: { v: 1, items: [[CAT, 'floor', 200, 200, 0]] } }); await expect.poll(() => page.evaluate(() => (window as unknown as Win).__storage.layout.items[0].x)).toBe(200); await expect(mug).toBeFocused();
  await key(page, CAT).focus(); await elsewhere(page, { [KEY]: { v: 1, items: [[CAT, 'floor', 100, 220, 0]] } }); await expect.poll(() => off(page, CAT)).toBeLessThan(2); expect(await page.evaluate(() => (window as unknown as Win).__storage.layout.items[0].x)).toBe(100);
  await elsewhere(page, { [KEY]: { v: 1, items: [] } }); await expect(page.locator('#srLid')).toBeFocused();
  await page.locator('#srTower button').nth(1).focus(); await elsewhere(page, { 'nishina-gacha-objects': { v: 1, own: { [CAT]: 1 }, coins: 0, stock: 3, day: '2027-01-01' } }); await expect(page.locator('#srTower button')).toHaveCount(1); await expect(page.locator('#srTower button')).toBeFocused();
});

test('按住 Enter: 只算一下', async ({ page }) => {
  await own(page, [CAT, CHARM], [[CAT, 'floor', 60, 200, 0], [CHARM, 'tray', 2, 0, 0]]); await open(page); await key(page, 'tray').focus(); await page.waitForTimeout(500);
  for (let n = 0; n < 12; n++) { await page.keyboard.down('Enter'); await page.waitForTimeout(80); } await page.keyboard.up('Enter'); await expect(page.locator('#srNear')).toBeVisible(); await page.waitForTimeout(400); await expect(page.locator('#srDlg')).toBeHidden();
});
