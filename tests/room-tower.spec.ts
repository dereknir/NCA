import { test, expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { RoomStore, floors } from '../src/lib/roomStore';
import type { RoomTower } from '../src/lib/roomTower';
import { quick } from '../src/lib/towerWalk';
import type { StorageRoom } from '../src/lib/storageRoom';
import { fullHouse } from './full-house';

// 收納房間的小樓: 點別間小人走過去、大房間換成那一間, 擺的東西留在那一間
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), THINGS = ROOM.things, TOWER = JSON.parse(readFileSync('public/img/room-tower/tower.json', 'utf8'));
const CAT = 'tokyo-marble-01', MUG = 'hot-milk-04', FIRST = 'nishina-storage-room', REST = 'nishina-storage-tower';
const all: string[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects.map((o: { id: string }) => o.id);
/** 有 n 件, 一定有貓和杯子 */
const some = (n: number) => [CAT, MUG, ...all.filter(i => i !== CAT && i !== MUG)].slice(0, n);

type Win = Window & { __storage: StorageRoom; __tower: RoomTower };
const own = (page: Page, n: number, items: unknown[] = []) => page.addInitScript(([ids, items]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if ((items as unknown[]).length) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
}, [some(n), items] as const);
const ready = (page: Page) => page.waitForFunction(() => (window as unknown as Win).__tower?.state.rooms > 0);
const open = async (page: Page, query = '') => { await page.goto('/gacha/room/' + query); await ready(page); await page.waitForTimeout(300); };
const state = (page: Page) => page.evaluate(() => (window as unknown as Win).__tower.state);
const cell = (page: Page, n: number) => page.locator('#srTower button').nth(n - 1);
/** 大房間現在擺著哪幾件 */
const inRoom = (page: Page) => page.evaluate(() => (window as unknown as Win).__storage.layout.items.map(i => i.id).sort());
const went = async (page: Page, n: number) => { await expect.poll(async () => { const s = await state(page); return s.there && s.at; }).toBe(n - 1); await expect(page.locator('#sr.leaving')).toHaveCount(0); };
const visit = async (page: Page, n: number) => { await cell(page, n).click(); await went(page, n); };
/** 打開收納箱 (布置), 等那支程式載好 */
const arrange = async (page: Page) => { if (await page.locator('#srLid').getAttribute('aria-expanded') === 'false') await page.locator('#srLid').click(); await page.waitForFunction(() => !!(window as unknown as Win).__storage.hand); await expect(page.locator('#sr.edit')).toBeVisible(); };
const saved = (page: Page, key: string) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
/** 左牆上 (離後牆 y 公分、高 z) 在螢幕的哪裡 */
const onWall = (page: Page, y = 230, z = 90) => page.evaluate(([y, z]) => { const s = (window as unknown as Win).__storage, r = document.getElementById('srCv')!.getBoundingClientRect(), [X, Y] = s.corner(0, y, z); return { x: r.left + X * s.zoom.s, y: r.top + Y * s.zoom.s }; }, [y, z]);

test('每 25 件多一間, 最多 8 間; 下一間一件鋪一塊', () => {
  expect([0, 1, 24, 25, 60, 174, 175, 199].map(n => floors(n))).toEqual([[1, 0], [1, 1], [1, 24], [2, 0], [3, 10], [7, 24], [8, 0], [8, 0]].map(([rooms, bricks]) => ({ rooms, bricks })));
});

test('走路: 越遠越快, 最久兩秒', () => {
  expect(quick(20)).toBeLessThanOrEqual(2); let was = 0;
  for (let t = .5; t < 9; t += .5) { expect(quick(t)).toBeGreaterThan(was); expect(quick(t)).toBeLessThan(t); was = quick(t); }
});

test('小樓的圖是照現在的小物做的 (不是的話重跑 scripts/gacha/build_room_tower.py)', () => {
  const of = [ROOM.views.front.v, ...Object.keys(THINGS).sort().map(k => `${k} ${THINGS[k].front.v}`)].join('\n');
  expect(createHash('sha256').update(of).digest('hex').slice(0, 8)).toBe(TOWER.of);
  expect(Object.keys(TOWER.small.things).sort()).toEqual(Object.keys(THINGS).sort());
});

test('存檔: 第一間在原本的鍵, 一件小物只在一間, 後放的算', () => {
  const box = new Map<string, string>(); Object.assign(globalThis, { localStorage: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) } });
  try {
    const s = new RoomStore(FIRST, REST), row = (id: string) => [id, 'floor', 1, 2, 0], get = (n: number) => (s.get(n)?.items ?? []).map(r => r[0]);
    s.put(0, { v: 1, view: 'iso', items: [row(CAT), row(MUG)], town: [['x', 1, 2, 0]] });
    expect([...box.keys()]).toEqual([FIRST]);   // 只有一間的人不多存
    s.put(2, { v: 1, view: 'front', items: [row(MUG)] });
    expect([get(0), get(1), get(2), s.at]).toEqual([[CAT], [], [MUG], 2]); expect(s.get(0)!.town).toEqual([['x', 1, 2, 0]]); expect(s.get(1)!.view).toBe('front');
    expect([...s.away(0, 8)]).toEqual([MUG]); expect([...s.away(0, 2)]).toEqual([]);   // 還沒開的那幾間不算
    s.put(0, { v: 1, view: 'iso', items: [row(CAT), row(MUG)] }); expect([get(0), get(2), s.at]).toEqual([[CAT, MUG], [], 0]);
    const TABLE = 'one-room-03'; s.put(1, { v: 1, items: [row(TABLE), [MUG, 'table', 1, 2, 0], row('x')] }); s.put(0, { v: 1, items: [row(TABLE)] }); expect(get(1)).toEqual(['x']);   // 矮桌搬走, 桌上的跟著收
    for (const bad of ['{', '5', '{"v":1,"rooms":3}', '{"v":1,"at":"x","rooms":[null,{"items":[3,null,["a"]]}]}']) { box.set(REST, bad); expect(() => { s.get(1); s.away(0, 8); s.put(1, { v: 1, items: [] }); }).not.toThrow(); }
  } finally { Reflect.deleteProperty(globalThis, 'localStorage'); }
});

test('點別間: 小人走過去, 大房間換成那一間; 擺的東西留在那一間, 重新整理還在', async ({ page, isMobile }) => {
  await own(page, 60, [[CAT, 'floor', 60, 200, 0]]); await open(page);
  await expect.poll(() => state(page)).toMatchObject({ rooms: 3, bricks: 10, at: 0, inside: 0, lit: [1, 0, 0] }); await expect(cell(page, 1)).toHaveAttribute('aria-current', 'true'); await expect(page.locator('#srTower button')).toHaveCount(3);
  await visit(page, 2); await expect(cell(page, 2)).toHaveAttribute('aria-current', 'true'); await expect(page.locator('#srTower [aria-current]')).toHaveCount(1);
  expect(await inRoom(page)).toEqual([]); await expect(page.locator('#sr.edit #srBox')).toBeVisible();   // 空的房間一進去就是打開的
  await expect(page.locator(`#srBox [data-id="${CAT}"]`)).toHaveCount(0);   // 擺在第一間的不在收納箱裡
  const mug = page.locator(`#srBox [data-id="${MUG}"]`); if (isMobile) await mug.tap(); else await mug.click();
  await expect.poll(() => inRoom(page)).toEqual([MUG]);
  await visit(page, 1); expect(await inRoom(page)).toEqual([CAT]); await expect(page.locator('#srBox')).toBeHidden();
  await visit(page, 3); await expect(page.locator(`#srBox [data-id="${MUG}"]`)).toHaveCount(0);
  await visit(page, 2); expect(await inRoom(page)).toEqual([MUG]);
  await page.reload(); await ready(page); expect(await state(page)).toMatchObject({ at: 1, inside: 1, there: true }); expect(await inRoom(page)).toEqual([MUG]);
  expect((await saved(page, FIRST)).items).toEqual([[CAT, 'floor', 60, 200, 0]]);
});

test('小樓的那一格跟著擺法變', async ({ page }) => {
  await own(page, 30, [[CAT, 'floor', 60, 200, 0]]); await open(page);
  await arrange(page); const look = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('#srTower canvas')!; return [...c.getContext('2d')!.getImageData(7, 144, 30, 46).data].join(); }), was = await look();
  await page.evaluate(() => { const s = (window as unknown as Win).__storage; s.hand!.putAway(s.layout.items[0]); }); await expect.poll(look).not.toBe(was);
});

test('收藏盤和情景箱的東西只在第一間拿得到', async ({ page }) => {
  await own(page, 199); await open(page); const only = all.filter(i => THINGS[i]?.tray || TOWER && ROOM.town.home.some((h: string[]) => h[0] === i));
  const inBox = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#srBox [data-id]')].map(b => b.dataset.id!));
  expect((await inBox()).some(i => only.includes(i))).toBe(true); await visit(page, 5); const box = await inBox(); expect(box.length).toBeGreaterThan(150); expect(box.filter(i => only.includes(i))).toEqual([]);
  expect(await page.evaluate(() => { const { tray, town } = (window as unknown as Win).__storage.layout; return [tray, town]; })).toEqual([false, false]);
});

test('走到一半改點別間: 從現在的地方轉頭, 不跳; 大房間是最後點的那一間', async ({ page, isMobile }) => {
  test.skip(isMobile, '跑一次就好'); await own(page, 199, [[CAT, 'floor', 60, 200, 0]]); await open(page);
  const way = await page.evaluate(async () => {
    const B = document.querySelectorAll<HTMLElement>('#srTower button'), t = (window as unknown as Win).__tower, out: number[][] = [], frame = () => new Promise(r => requestAnimationFrame(r)), go = async (until: (m: { x: number; y: number }) => boolean) => { for (let n = 0; n < 400; n++) { await frame(); const m = t.state.man; out.push([m.x, m.y, performance.now()]); if (until(m)) return; } };
    B[7].click(); await go(m => m.y > 60); B[1].click(); await go(m => m.y < 48 && m.x > 90); B[0].click(); await go(() => t.state.there); return out;
  });
  // 每一步不超過他走得到的距離 (滑桿最快, 一秒六百格)
  expect(way.slice(1).filter(([x, y, t], n) => Math.hypot(x - way[n][0], y - way[n][1]) > 12 + .6 * (t - way[n][2] + 20))).toEqual([]);
  await went(page, 1); expect(await inRoom(page)).toEqual([CAT]);
});

test('不要動畫的人: 直接到, 直接換', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, 199); await open(page);
  const s = await page.evaluate(async () => { document.querySelectorAll<HTMLElement>('#srTower button')[7].click(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return (window as unknown as Win).__tower.state; });
  expect(s).toMatchObject({ at: 7, inside: 7, there: true, lit: [0, 0, 0, 0, 0, 0, 0, 1] }); await went(page, 8);
});

test('只用鍵盤: Tab 走到那一間, Enter 過去', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤在桌機上測'); await own(page, 60, [[CAT, 'floor', 60, 200, 0]]); await open(page);
  await page.locator('#srLid').focus(); await page.keyboard.press('Shift+Tab');   // 小樓在收納箱前面: 箱子打開也不用走過每一件小物
  await expect(cell(page, 3)).toBeFocused(); await expect(cell(page, 3)).toHaveAccessibleName('第 3 間'); await page.keyboard.press('Enter'); await went(page, 3); await expect(cell(page, 3)).toBeFocused();
});

test('手機: 八間都點得到, 通道和旁邊的空地也算, 每格至少 38 高, 不互相蓋到', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手指'); await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, 199); await open(page); await page.waitForTimeout(400);
  const t = (await page.locator('#srTower').boundingBox())!; expect(t.width).toBe(139); expect(t.x + t.width).toBeLessThanOrEqual(390 - 12);
  const r = await page.locator('#srTower button').evaluateAll(b => b.map(e => { const q = e.getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; }));
  for (const [n, a] of r.entries()) { expect(a[2] - a[0]).toBeGreaterThanOrEqual(60); expect(a[3] - a[1]).toBeGreaterThanOrEqual(38); for (const b of r.slice(n + 1)) expect(Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0).toBe(false); }
  // 房間中間、通道、外面的梯子和吊籃 (從左下角算)
  for (const [n, x, y] of [[2, 95, 20], [1, 33, 20], [8, 38, 155], [3, 100, 62], [4, 38, 68], [5, 38, 110], [6, 108, 105], [7, 110, 145], [4, 5, 60], [3, 133, 70], [5, 66, 100], [7, 83, 140], [2, 124, 30], [8, 68, 150]]) {
    await page.touchscreen.tap(t.x + x, t.y + 190 - y); await expect.poll(async () => (await state(page)).at, `(${x}, ${y})`).toBe(n - 1); await went(page, n);
  }
});

test('小樓不擋到房間', async ({ page, isMobile }) => {
  test.skip(isMobile, '自己改視窗大小'); await own(page, 199); await open(page);
  for (const [width, height] of [[2048, 1000], [1536, 730], [1440, 900], [1280, 720], [1024, 768], [700, 900], [820, 1180], [690, 520], [390, 844], [390, 664], [844, 390]]) {
    await page.setViewportSize({ width, height });
    for (const view of ['iso', 'front']) {
      await page.locator(`[data-view=${view}]`).click(); await expect(page.locator(`[data-view=${view}]`)).toHaveAttribute('aria-pressed', 'true'); await page.waitForTimeout(100);
      const over = await page.evaluate(() => {   // 房間的圖和小樓的範圍疊到的地方, 有幾個點真的畫了房間
        const cv = document.getElementById('srCv') as HTMLCanvasElement, r = cv.getBoundingClientRect(), t = document.getElementById('srTower')!.getBoundingClientRect(), s = cv.width / r.width, x = Math.max(r.left, t.left), y = Math.max(r.top, t.top), w = Math.min(r.right, t.right) - x, h = Math.min(r.bottom, t.bottom) - y;
        return w < 1 || h < 1 ? 0 : cv.getContext('2d')!.getImageData((x - r.left) * s, (y - r.top) * s, w * s, h * s).data.filter((v, n) => n % 4 === 3 && v).length;
      });
      expect(over, `${width}×${height} ${view}`).toBe(0);
      const box = await page.evaluate(() => { const t = document.getElementById('srTower')!.getBoundingClientRect(), f = document.getElementById('srFoot')!.getBoundingClientRect(); return [t.left >= f.right || t.right <= f.left, t.right <= innerWidth, document.documentElement.scrollWidth <= innerWidth]; }); expect(box, `${width}×${height}`).toEqual([true, true, true]);
    }
    if (width >= 1440) expect(await page.evaluate(() => { const r = document.getElementById('srTower')!.getBoundingClientRect(); return [r.width, r.height, innerWidth - r.right, innerHeight - r.bottom]; }), `${width}×${height}: 兩倍大, 貼著右下角`).toEqual([278, 404, 20, 14]);
  }
});

test('拉門: 指到拉開一點, 點了走到同一層的隔壁; 布置的時候也行; 門前的東西先算', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠'); await own(page, 60, [[CAT, 'floor', 60, 200, 0]]); await open(page);
  const door = await onWall(page), vp = page.locator('#srVp'), look = () => page.evaluate(() => (document.getElementById('srCv') as HTMLCanvasElement).toDataURL()), shut = await look();
  await page.mouse.move(door.x, door.y); await expect(vp).toHaveClass(/on-tray/); await expect.poll(look).not.toBe(shut); await page.mouse.move(5, 300); await expect.poll(look).toBe(shut);
  await page.mouse.click(door.x, door.y); await went(page, 2); expect(await inRoom(page)).toEqual([]); await expect(page.locator('#sr.edit')).toBeVisible();
  await page.mouse.click(door.x, door.y); await went(page, 1); expect(await inRoom(page)).toEqual([CAT]);
  // 貓搬到門前面: 點到牠就是牠
  await arrange(page); await page.evaluate(id => { const s = (window as unknown as Win).__storage, i = s.layout.items.find(i => i.id === id)!; if (!s.layout.put(i, 'floor', 2, 215, 20)) throw new Error('放不下'); s.draw(); }, CAT);
  const cat = await page.evaluate(id => { const s = (window as unknown as Win).__storage, r = s.rect(s.layout.items.find(i => i.id === id)!)!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, CAT), k = await page.evaluate(() => (window as unknown as Win).__storage.layout.items[0].k);
  await page.mouse.click(cat.x, cat.y); await expect.poll(() => page.evaluate(() => (window as unknown as Win).__storage.layout.items[0].k)).not.toBe(k); expect((await state(page)).at).toBe(0);
  // 正面看不到那扇門; 第三間的隔壁還沒蓋好
  await page.locator('[data-view=front]').click(); await expect(page.locator('[data-view=front]')).toHaveAttribute('aria-pressed', 'true'); await page.mouse.move(door.x, door.y); await expect(vp).not.toHaveClass(/on-tray/); await page.locator('[data-view=iso]').click(); await expect(page.locator('[data-view=iso]')).toHaveAttribute('aria-pressed', 'true');
  await visit(page, 3); await page.mouse.move(door.x + 3, door.y); await expect(vp).not.toHaveClass(/on-tray/); await page.mouse.click(door.x, door.y); await page.waitForTimeout(200); expect((await state(page)).at).toBe(2);
});

test('拉門用手指: 點了走過去, 在門上滑是捲頁面', async ({ page, isMobile }) => {
  test.skip(!isMobile, '觸控'); await own(page, 60, [[CAT, 'floor', 60, 200, 0]]); await open(page); await page.locator('[data-view=iso]').tap(); await expect(page.locator('[data-view=iso]')).toHaveAttribute('aria-pressed', 'true');
  const d = await onWall(page), cdp = await page.context().newCDPSession(page), touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: d.x, y }] });
  await touch('touchStart', d.y); for (let n = 1; n < 6; n++) await touch('touchMove', d.y - n * 10); await touch('touchEnd'); await page.waitForTimeout(200); expect((await state(page)).at).toBe(0);
  await page.evaluate(() => scrollTo(0, 0)); const q = await onWall(page); await page.touchscreen.tap(q.x, q.y); await went(page, 2);
});

test('八間都開、前三間擺滿: 每一間照存的, 沒有一件在兩間; 走過一圈, 擺法都沒變, 重開還在那一間', async ({ page }) => {
  await fullHouse(page); await open(page); const rows = async () => { const a = await saved(page, FIRST), b = await saved(page, REST); return [a, ...b.rooms.slice(1, 3)].map((r: { items: unknown[][] }) => r.items.map(i => [i[0], i[1], i[4]]).sort()); }, was = await rows();
  expect((await state(page)).rooms).toBe(8); const here = async (n: number) => { await visit(page, n); return inRoom(page); }, got: string[][] = [await inRoom(page)];
  for (const n of [2, 3, 4]) got.push(await here(n)); expect(got.map(g => g.length > 8)).toEqual([true, true, true, false]); expect(new Set(got.flat()).size).toBe(got.flat().length);
  await page.reload(); await ready(page); expect((await state(page)).at).toBe(3); expect(await rows()).toEqual(was);
});

test('別的分頁剛存檔、小樓還在重新載, 這時候換間: 人在換過去的那一間', async ({ page, isMobile }) => {
  test.skip(isMobile, '跑一次就好'); await own(page, 60, [[CAT, 'floor', 60, 200, 0]]); await open(page); expect((await state(page)).rooms).toBe(3); await visit(page, 2); await visit(page, 1);   // 先走一趟, 換間的程式都載好
  await page.evaluate(k => { dispatchEvent(new StorageEvent('storage', { key: k })); document.querySelectorAll<HTMLElement>('#srTower button')[2].click(); }, REST);
  await page.waitForTimeout(1500); expect((await state(page)).at).toBe(2); await expect(page.locator('#srTower button').nth(2)).toHaveAttribute('aria-current', 'true');
});

test('兩個分頁: 那邊把東西搬到第二間, 這邊就不在了; 抽到新的多一間', async ({ page, context, isMobile }) => {
  test.skip(isMobile, '跑一次就好'); await own(page, 49, [[CAT, 'floor', 60, 200, 0], [MUG, 'floor', 200, 200, 0]]); await open(page); const two = await context.newPage(); await own(two, 49); await open(two); await arrange(two);
  await two.evaluate(id => { const s = (window as unknown as Win).__storage; s.hand!.putAway(s.layout.items.find(i => i.id === id)!); }, MUG); await visit(two, 2); await two.locator(`#srBox [data-id="${MUG}"]`).click(); await expect.poll(() => inRoom(two)).toEqual([MUG]);
  await expect.poll(() => inRoom(page)).toEqual([CAT]); expect((await state(page)).at).toBe(0); await expect(page.locator(`#srBox [data-id="${MUG}"]`)).toHaveCount(0);
  await two.evaluate(id => { const k = 'nishina-gacha-objects', s = JSON.parse(localStorage.getItem(k)!); s.own[id] = 1; localStorage.setItem(k, JSON.stringify(s)); }, all.find(i => !some(49).includes(i))!);
  await expect.poll(async () => (await state(page)).rooms).toBe(3); await visit(page, 2); expect(await inRoom(page)).toEqual([MUG]);
});

test('圖載不到: 沒有小樓, 房間照常', async ({ page }) => {
  await page.route('**/img/room-tower/**', r => r.abort()); await own(page, 60, [[CAT, 'floor', 60, 200, 0]]); await page.goto('/gacha/room/'); await page.waitForFunction(() => '__storage' in window); await page.waitForTimeout(500);
  expect(await inRoom(page)).toEqual([CAT]); await page.locator('#srLid').click(); await expect(page.locator('#srBox')).toBeVisible(); await expect(page.locator('#srTower button')).toHaveCount(0);
});

test('桌機放大房間時小樓先收起來, 縮回來再出現; 靠近看情景箱的時候也是', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機放大不會畫到小樓那裡'); await own(page, 199); await open(page); const t = page.locator('#srTower');
  await page.locator('#srIn').click(); await expect(t).toBeHidden(); await page.locator('#srOut').click(); await expect(t).toBeVisible();
  await page.evaluate(() => document.querySelector<HTMLElement>('#srKeys [data-id="town"]')!.click()); await expect(page.locator('#srTown')).toBeVisible(); await expect(t).toBeHidden(); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await expect(t).toBeVisible();
});

/* ---------- 慢的網路、同時發生的事: 東西不會變兩份 ---------- */
const slow = (page: Page, what: RegExp, ms: number) => page.route(what, async r => { await new Promise(q => setTimeout(q, ms)); await r.continue().catch(() => {}); });
/** 這一件在螢幕的哪裡 */
const spot = (page: Page, id: string) => page.evaluate(id => { const s = (window as unknown as Win).__storage, r = s.rect(s.layout.items.find(i => i.id === id)!)!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, id);

test('滑到收納箱馬上點開: 布置的程式只接一次, 拖出來的是一件, 轉一下是四分之一圈', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠'); await slow(page, /roomEdit/, 400); await own(page, 20, [[CAT, 'floor', 60, 200, 0]]); await open(page);
  const lid = (await page.locator('#srLid').boundingBox())!; await page.mouse.move(lid.x + 40, lid.y + 40); await page.mouse.down(); await page.mouse.up(); await arrange(page); await page.waitForTimeout(700);
  const b = (await page.locator(`#srBox [data-id="${MUG}"]`).boundingBox())!, v = (await page.locator('#srVp').boundingBox())!; await page.mouse.move(b.x + 28, b.y + 28); await page.mouse.down(); await page.mouse.move(b.x + 28, b.y - 10, { steps: 3 }); await page.mouse.move(v.x + v.width / 2, v.y + v.height * .7, { steps: 8 }); await page.mouse.up();
  await expect.poll(() => inRoom(page)).toEqual([CAT, MUG].sort()); expect((await saved(page, FIRST)).items).toHaveLength(2);
  const k = () => page.evaluate(id => (window as unknown as Win).__storage.layout.items.find(i => i.id === id)!.k, CAT), was = await k(); await page.locator(`#srKeys [data-id="${CAT}"]`).focus(); await page.keyboard.press('r'); expect(Math.abs(await k() - was) % 2).toBe(1);
});

test('圖很慢的時候來回點: 只換最後那一次, 手上的東西不會被打斷、不會變兩件', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠'); await page.addInitScript(([k, cat, mug]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ v: 1, at: 0, view: 'iso', rooms: [null, { v: 1, items: [[cat, 'floor', 60, 200, 0], [mug, 'floor', 200, 200, 0]] }] })); }, [REST, CAT, MUG]);
  await own(page, 60); await page.route(new RegExp(`/${MUG}[^/]*\\.webp`), async r => { await new Promise(q => setTimeout(q, 6000)); await r.continue().catch(() => {}); }); await open(page);
  await cell(page, 2).click(); await page.waitForTimeout(900); await cell(page, 1).click(); await cell(page, 2).click(); await expect.poll(() => inRoom(page), { timeout: 8000, intervals: [30] }).toContain(CAT); await arrange(page);
  const c = await spot(page, CAT); await page.mouse.move(c.x, c.y); await page.mouse.down(); for (let n = 0; n < 24; n++) { await page.mouse.move(c.x + 2 * n, c.y + n, { steps: 1 }); await page.waitForTimeout(70); } await page.mouse.up();
  expect(await inRoom(page)).toEqual([CAT, MUG].sort()); expect((await saved(page, REST)).rooms[1].items.map((r: unknown[]) => r[0]).sort()).toEqual([CAT, MUG].sort()); await expect(page.locator('#sr.edit')).toBeVisible();
});

test('收藏盤近看還在載就去了別間: 不會在那一間打開', async ({ page }) => {
  await slow(page, /trayNear/, 700); await own(page, 60); await open(page);
  await page.evaluate(() => document.querySelector<HTMLElement>('#srKeys [data-id="tray"]')!.click()); await visit(page, 2); await page.waitForTimeout(900);
  await expect(page.locator('#srNear')).toBeHidden(); await expect(page.locator('#srTower')).toBeVisible(); await visit(page, 1);
});

test('手上拿著東西的時候件數變少, 這一間關了: 放下就回第一間, 小樓照常', async ({ page, context, isMobile }) => {
  test.skip(isMobile, '滑鼠'); const errs: string[] = []; page.on('pageerror', e => errs.push(e.message));
  await page.addInitScript(([k, cat]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ v: 1, at: 7, view: 'iso', rooms: [...Array(7).fill(null), { v: 1, items: [[cat, 'floor', 150, 150, 0]] }] })); }, [REST, CAT]);
  await own(page, 199); await open(page); expect((await state(page)).at).toBe(7); await arrange(page); const two = await context.newPage(); await two.goto('/gacha/objects.json'); await page.bringToFront();
  const c = await spot(page, CAT); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x - 40, c.y, { steps: 4 });
  await two.evaluate(ids => localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries(ids.map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' })), some(30)); await expect.poll(async () => (await state(page)).rooms).toBe(2); await page.mouse.up();
  await went(page, 1); await expect(page.locator(`#srBox [data-id="${CAT}"]`)).toHaveCount(1); await visit(page, 2); await visit(page, 1); expect(errs).toEqual([]);
});

test('小樓的圖載不到, 上次停在第二間: 回第一間', async ({ page }) => {
  await page.route('**/img/room-tower/**', r => r.abort()); await page.addInitScript(([k, mug]) => localStorage.setItem(k, JSON.stringify({ v: 1, at: 1, rooms: [null, { v: 1, items: [[mug, 'floor', 200, 200, 0]] }] })), [REST, MUG]);
  await own(page, 60, [[CAT, 'floor', 60, 200, 0]]); await page.goto('/gacha/room/'); await expect.poll(() => page.evaluate(() => (window as unknown as Win).__storage?.layout.items.map(i => i.id))).toEqual([CAT]); await expect(page.locator('#sr.leaving')).toHaveCount(0);
});
