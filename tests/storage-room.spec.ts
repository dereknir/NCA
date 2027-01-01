import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { RoomLayout, TABLE, type Item, type Where } from '../src/lib/roomLayout';
import type { StorageRoom } from '../src/lib/storageRoom';

// 收納房間 (/gacha/room/): 抽到的小物擺得進去、轉得動、收得回去、下次還在
const THINGS = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')).things;
const CAT = 'tokyo-marble-01', MUG = 'hot-milk-04', CLOCK = 'panda-girl-07';

test('擺放規則: 怎麼拖怎麼轉都不會疊在一起, 也不會跑出去', () => {
  let seed = 7; const rnd = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  const L = new RoomLayout(THINGS), ids = Object.keys(THINGS).filter(i => i !== 'sideboard');
  const add = (id: string) => { const i: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 }; if (L.spot(i)) L.add(i); };
  add(TABLE); for (let n = 0; n < 30; n++) { const id = ids[rnd(ids.length)]; if (!L.items.some(i => i.id === id)) add(id); }
  expect(L.items.length).toBeGreaterThan(20);
  const faces: Where[] = ['floor', 'table', 'top', 'wall', 1, 2, 3, 4, 5, 6, 7, 8];
  for (let n = 0; n < 1500; n++) {
    const i = L.items[rnd(L.items.length)], what = rnd(3);
    if (what === 0) L.slide(i, rnd(360), i.on === 'wall' ? Math.round(i.z) : rnd(270));
    else if (what === 1) L.turn(i, rnd(2) ? 1 : -1);
    else if (i.id !== TABLE) L.put(i, faces[rnd(faces.length)], rnd(360), rnd(270), 20);
    const bad = L.items.filter(o => !L.fits(o)).map(o => `${o.id} ${o.on}`);
    expect(bad, `第 ${n} 步`).toEqual([]);
  }
});

type Win = Window & { __storage: StorageRoom };
const own = (page: Page, ids: string[], items: unknown[] = []) => page.addInitScript(([ids, items]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if ((items as unknown[]).length) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
}, [ids, items] as const);
const open = async (page: Page, query = '') => { await page.goto('/gacha/room/' + query); await page.waitForFunction(() => '__storage' in window); };
const where = (page: Page, id: string) => page.evaluate(id => { const i = (window as unknown as Win).__storage.layout.items.find(i => i.id === id); return i && { on: i.on, x: i.x, y: i.y, z: i.z, k: i.k }; }, id);
/** 這一件在螢幕上的中心 */
const at = (page: Page, id: string) => page.evaluate(id => {
  const s = (window as unknown as Win).__storage, r = s.rect(s.layout.items.find(i => i.id === id)!)!, v = document.getElementById('srVp')!.getBoundingClientRect();
  return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 };
}, id);
const drag = async (page: Page, a: { x: number; y: number }, b: { x: number; y: number }) => {
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
};

test('從收納箱拖出來、重新整理還在、拖回去收好; 只載自己有的', async ({ page, isMobile }) => {
  test.skip(isMobile, '手指的在下面');
  const got: string[] = []; page.on('request', r => { const m = r.url().match(/gacha\/room\/(.+?)\.webp/); if (m) got.push(m[1]); });
  await own(page, [CAT, CLOCK]); await open(page);
  const thumb = page.locator(`#srBox [data-id="${CAT}"]`), t = (await thumb.boundingBox())!, v = (await page.locator('#srVp').boundingBox())!;
  await drag(page, { x: t.x + 28, y: t.y + 28 }, { x: v.x + v.width / 2, y: v.y + v.height * .8 });
  await expect.poll(async () => (await where(page, CAT))?.on).toBe('floor');   // 圖還沒載到就放手也算數
  const a = await where(page, CAT);
  await expect(thumb).toHaveCount(0);
  await page.reload(); await page.waitForFunction(() => '__storage' in window);
  expect(await where(page, CAT)).toEqual(a);
  await page.waitForLoadState('networkidle');
  expect([...new Set(got)].filter(f => !/^(room-iso.*|sideboard-iso|tokyo-marble-01-iso|panda-girl-07-iso)$/.test(f))).toEqual([]);
  const box = (await page.locator('#srBox').boundingBox())!;
  await drag(page, await at(page, CAT), { x: box.x + 200, y: box.y + 30 });
  expect(await where(page, CAT)).toBeUndefined();
  await expect(thumb).toBeVisible();
});

test('按住再橫拖轉方向; 桌上的東西跟著桌子走', async ({ page, isMobile }) => {
  test.skip(isMobile, '手指的在下面');
  await own(page, [TABLE, MUG], [[TABLE, 'floor', 125, 117, 0], [MUG, 'table', 150, 140, 0]]); await open(page);
  const m = await at(page, MUG);
  await page.mouse.move(m.x, m.y); await page.mouse.down(); await page.waitForTimeout(400);
  await page.mouse.move(m.x + 40, m.y, { steps: 4 }); await page.mouse.up();
  expect((await where(page, MUG))?.k).toBe(3);
  const was = (await where(page, MUG))!, t = await at(page, TABLE);
  await drag(page, { x: t.x + 40, y: t.y }, { x: t.x + 90, y: t.y + 20 });
  const tb = (await where(page, TABLE))!, now = (await where(page, MUG))!;
  expect(tb.x).not.toBe(125);
  expect([now.x - was.x, now.y - was.y]).toEqual([tb.x - 125, tb.y - 117]);
});

test('拖上矮桌、長邊櫃頂、格子裡, 掛鐘只在牆上', async ({ page, isMobile }) => {
  test.skip(isMobile, '手指的在下面');
  await own(page, [TABLE, MUG, CLOCK], [[TABLE, 'floor', 60, 150, 0], [MUG, 'floor', 200, 200, 0], [CLOCK, 'wall', 40, 100, 0]]); await open(page);
  for (const view of ['front', 'iso']) {
    await page.locator(`[data-view=${view}]`).click(); await expect(page.locator(`[data-view=${view}]`)).toHaveAttribute('aria-pressed', 'true');
    for (const [on, x, y] of [['table', 95, 185], ['top', 260, 20], [2, 245, 25], [7, 285, 25], ['floor', 250, 180]] as [Where, number, number][]) {
      // 目標: 同一件東西放在那裡時畫在哪裡
      const to = await page.evaluate(([id, on, x, y]) => {
        const s = (window as unknown as Win).__storage, i = s.layout.items.find(i => i.id === id)!, was = { ...i };
        if (!s.layout.put(i, on as Where, x as number, y as number, 2)) throw new Error('放不下');
        const r = s.rect(i)!, v = document.getElementById('srVp')!.getBoundingClientRect(); Object.assign(i, was);
        return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 };
      }, [MUG, on, x, y] as const);
      await drag(page, await at(page, MUG), to);
      const m = (await where(page, MUG))!;
      expect(m.on, `${view} ${on}`).toBe(on); expect(Math.abs(m.x - x), `${view} ${on} x`).toBeLessThan(5);
    }
    const c = await at(page, CLOCK); await drag(page, c, { x: c.x + 30, y: c.y + 300 });
    expect((await where(page, CLOCK))?.on).toBe('wall');
  }
});

test('手機: 正面視角, 點一下拿出來, 手指拖得動, 沒有橫向捲軸', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機的在上面');
  await own(page, [CAT]); await open(page);
  await expect(page.locator('[data-view=front]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator(`#srBox [data-id="${CAT}"]`).tap();
  await expect.poll(() => where(page, CAT)).toBeTruthy();
  const a = (await where(page, CAT))!, p = await at(page, CAT), cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] });
  await touch('touchStart', p.x, p.y); for (let n = 1; n <= 8; n++) await touch('touchMove', p.x + n * 8, p.y + n * 3); await touch('touchEnd');
  const b = (await where(page, CAT))!;
  expect(b.x).toBeGreaterThan(a.x + 20); expect(b.y).toBeGreaterThan(a.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('箱子的玩法: 點開、點一件放進房間, 拖到箱子上收好', async ({ page, isMobile }) => {
  await own(page, [CAT, MUG]); await open(page, '?box=b');
  const box = page.locator('#srBox'), chest = page.locator('#srChest');
  await expect(box).toBeHidden(); await chest.click(); await expect(box).toBeVisible();
  await box.locator(`[data-id="${CAT}"]`).click();
  await expect.poll(() => where(page, CAT)).toBeTruthy();
  await expect(box.locator('button')).toHaveCount(1);
  await chest.click(); await expect(box).toBeHidden();
  if (isMobile) return;
  const c = (await chest.boundingBox())!;
  await drag(page, await at(page, CAT), { x: c.x + c.width / 2, y: c.y + c.height / 2 });
  expect(await where(page, CAT)).toBeUndefined();
});
