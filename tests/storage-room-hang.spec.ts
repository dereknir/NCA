import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { RoomLayout, type Item, type Where } from '../src/lib/roomLayout';
import type { StorageRoom } from '../src/lib/storageRoom';
import '../src/lib/roomMoves';

// 吊的小物: 靠牆是掛著的 (後牆、左牆), 放下來自己帶小架子, 是同一件
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), THINGS = ROOM.things;
const CAT = 'tokyo-marble-01', LAMP = 'friday-kids-china-town-02', PALACE = 'friday-kids-china-town-03', BUBBLE = 'rinne-02', CLOCK = 'panda-girl-07', BEADS = 'yoru-ni-natte-01';
/** 換圖以前, 兩個燈籠固定的高度 */
const OLD = { [LAMP]: 128.824, [PALACE]: 126 };

type Win = Window & { __storage: StorageRoom; __seen: { n: number; miss: number; forms: string[] } };
const own = (page: Page, ids: string[], items: unknown[] = [], more: object = {}) => page.addInitScript(([ids, items, more]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if ((items as unknown[]).length) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items, ...more as object }));
}, [ids, items, more] as const);
/** edit: 接著打開收納箱; 兩種樣子的圖都載好 */
const open = async (page: Page, view = 'iso', edit = true, query = '?t=12:00') => {
  await page.goto(`/gacha/room/${query}`); await page.waitForFunction(() => '__storage' in window);
  await page.locator(`[data-view=${view}]`).evaluate(b => (b as HTMLElement).click()); await page.waitForFunction(v => (window as unknown as Win).__storage.view === v, view);
  if (!edit) return;
  await page.locator('#srLid').evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#sr.edit')).toBeVisible(); await page.evaluate(() => Promise.all(document.getElementById('srBox')!.getAnimations().map(a => a.finished)));
  await page.waitForFunction(() => { const s = (window as unknown as Win).__storage, L = s.layout; return L.items.every(i => [i.id, `${i.id}-stand`].every(k => !(k in s.data.things) || s.artOf(k))); });
};
const where = (page: Page, id: string) => page.evaluate(id => { const i = (window as unknown as Win).__storage.layout.items.find(i => i.id === id); return i && { on: i.on, x: i.x, y: i.y, z: i.z, k: i.k }; }, id);
/** 房間裡的一點在螢幕上的哪裡 */
const spot = (page: Page, x: number, y: number, z: number) => page.evaluate(([x, y, z]) => { const s = (window as unknown as Win).__storage, [X, Y] = s.corner(x, y, z), p = s.onScreen(X, Y, 0, 0), v = s.vp.getBoundingClientRect(); return { x: v.left + p.x, y: v.top + p.y }; }, [x, y, z]);
/** 畫面上真的畫了這一件的哪裡: 點得到的一點 */
const hold = (page: Page, id: string) => page.evaluate(id => {
  const s = (window as unknown as Win).__storage, e = s.stack.find(e => e.it?.id === id)!, v = s.vp.getBoundingClientRect(), { w, h } = e.pic;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.drawImage(e.pic.im, e.pic.sx, e.pic.sy, w, h, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data; let best = [0, 0], far = Infinity;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const f = Math.hypot(x - w / 2, y - h / 2); if (d[(y * w + x) * 4 + 3] && f < far && s.topAt(e.x + x, e.y + y)?.it?.id === id) { far = f; best = [x, y]; } }
  const p = s.onScreen(e.x + best[0], e.y + best[1], 1, 1); return { x: v.left + p.x + p.w / 2, y: v.top + p.y + p.h / 2 };
}, id);
/** 下一格畫好之後, 本人的中心畫在螢幕上的哪裡、現在在哪一面 */
const heart = (page: Page, id: string) => page.evaluate(async id => {
  await new Promise(requestAnimationFrame); const s = (window as unknown as Win).__storage, i = s.layout.items.find(i => i.id === id)!, g = s.data.things[s.layout.as(i)].grip![s.view]!, e = s.stack.find(e => e.it?.id === id)!, p = s.onScreen(e.x + e.pic.ax + g[i.k % g.length][0], e.y + e.pic.ay + g[i.k % g.length][1], 0, 0), v = s.vp.getBoundingClientRect(); return { on: i.on, x: v.left + p.x, y: v.top + p.y };
}, id);
/** 每畫完一格記一次: 手上這一件畫了沒、是哪一種樣子 */
const watch = (page: Page, id: string) => page.evaluate(id => {
  const w = window as unknown as Win, s = w.__storage, was = s.after, seen = w.__seen = { n: 0, miss: 0, forms: [] as string[] };
  s.after = () => { was?.(); const e = s.stack.find(e => e.it?.id === id), i = e?.it; seen.n++; if (!e || !i) { seen.miss++; return; } const f = i.on === 'wall' || i.on === 'left' ? i.on : 'stand'; if (seen.forms.at(-1) !== f) seen.forms.push(f); };
}, id);
const seen = (page: Page) => page.evaluate(() => (window as unknown as Win).__seen);
/** 一步一步拖, 每一步都等畫出來 */
const trail = async (page: Page, points: { x: number; y: number }[], steps = 12) => {
  let at = points[0]; for (const to of points.slice(1)) { for (let n = 1; n <= steps; n++) { await page.mouse.move(at.x + (to.x - at.x) * n / steps, at.y + (to.y - at.y) * n / steps); await page.evaluate(() => new Promise(requestAnimationFrame)); } at = to; }
};
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('nishina-storage-room')!));
const errors = (page: Page) => { const all: string[] = []; page.on('pageerror', e => all.push(e.message)); return all; };

test('規則: 掛著、放下來各是一種大小; 左牆的拉門、開關前面不行', () => {
  const L = new RoomLayout(THINGS), put = (id: string, on: Where, x: number, v: number, reach = 0) => { const i: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 }; return L.put(i, on, x, v, reach) && i; };
  const stands = Object.keys(THINGS).filter(id => id.endsWith('-stand')); expect(stands).toHaveLength(12);
  for (const s of stands) { const id = s.slice(0, -6); expect(L.hung(id) && L.stands(id), id).toBe(true); for (const on of ['wall', 'left', 'floor'] as Where[]) expect(put(id, on, 60, 100, 200), `${id} ${on}`).toBeTruthy(); }
  const left = put(LAMP, 'left', 60, 100) as Item; expect(left).toMatchObject({ on: 'left', x: 0, y: 60, z: 100, k: 3 });
  const [w, d, h] = THINGS[LAMP].size; expect(L.box(left)).toEqual([0, 60, 100, d, 60 + w, 100 + h]);
  expect(L.as({ id: LAMP, on: 'floor' })).toBe(`${LAMP}-stand`); expect(L.as({ id: LAMP, on: 'left' })).toBe(LAMP); expect(L.as({ id: CAT, on: 'floor' })).toBe(CAT);
  // 拉門 (178–266) 和開關那根柱子 (166–178) 前面: 自己靠到最近能掛的地方
  for (let y = 130; y < 270; y += 7) { const i = put(CLOCK, 'left', y, 110) as Item; expect(i.y + THINGS[CLOCK].size[0] <= 166 || i.z >= 190, `${y}`).toBe(true); }
  expect((put(CLOCK, 'left', 210, 194) as Item).y).toBe(210);   // 門上面的白牆可以
  // 高度自由; 珠簾太長, 只有一個高度, 也放不下來
  for (const z of [30, 77, 120]) expect((put(LAMP, 'wall', 40, z) as Item).z).toBe(z);
  for (const z of [0, 60, 200]) expect((put(BEADS, 'wall', 40, z) as Item).z).toBe(15);
  expect(L.takes(BEADS, 'floor')).toBe(false); expect(L.takes(BEADS, 'left')).toBe(true); expect(L.takes(CLOCK, 'floor')).toBe(false);
  for (const id of ['bugs-04', 'one-room-02', 'slow-motion-03', 'in-your-eyes-02']) expect(L.takes(id, 'left'), id).toBe(false);
  // 格子和櫃頂: 小的可以, 燈籠不行
  for (const on of [2, 7] as Where[]) { expect(L.takes(BUBBLE, on)).toBe(true); expect(L.takes(LAMP, on)).toBe(false); } expect(L.takes(BUBBLE, 'top')).toBe(true); expect(L.takes(LAMP, 'top')).toBe(false);
});

test('規則: 怎麼拖怎麼轉都不會疊在一起, 左牆的也是', () => {
  let seed = 11; const rnd = (n: number) => (seed = seed * 48271 % 2147483647) % n, L = new RoomLayout(THINGS);
  const ids = Object.keys(THINGS).filter(i => !i.endsWith('-stand') && L.hung(i)); for (const id of ids) { const i: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 }; if (L.spot(i) || L.put(i, 'left', 60, 100, 200)) L.add(i); }
  expect(L.items.length).toBeGreaterThan(15); const faces: Where[] = ['floor', 'top', 'wall', 'left', 1, 6];
  for (let n = 0; n < 900; n++) {
    const i = L.items[rnd(L.items.length)], what = rnd(4); if (what === 0) L.slide(i, rnd(360), rnd(270)); else if (what === 1) L.turn(i, 1); else if (what === 2) L.hop(i, rnd(360), rnd(270)); else L.put(i, faces[rnd(faces.length)], rnd(360), rnd(270), 20);
    expect(L.items.filter(o => !L.fits(o)).map(o => `${o.id} ${o.on}`), `第 ${n} 步`).toEqual([]);
  }
});

for (const view of ['iso', 'front']) test(`牆 → 地 → 牆: 換樣子, 每一格都有畫到它 (${view})`, async ({ page, isMobile }) => {
  test.skip(isMobile && view === 'iso', '手機放大之前太小'); const bad = errors(page);
  await own(page, [LAMP, CAT], [[LAMP, 'wall', 60, 110, 0]], { hang: 1 }); await open(page, view); await watch(page, LAMP);
  const [w, d] = THINGS[`${LAMP}-stand`].size, from = await hold(page, LAMP), body = await heart(page, LAMP);
  const goal = view === 'iso' ? [220, 200] : [110, 300];   // 底座的中心要去的地方。正面站不到那麼前面, 夾在房間的前緣
  const to = await page.evaluate(([id, x, y]) => { const s = (window as unknown as Win).__storage, g = s.data.things[`${id}-stand`].grip![s.view]![0], [X, Y] = s.corner(x as number, y as number, 0), p = s.onScreen(X + g[0], Y + g[1], 0, 0), v = s.vp.getBoundingClientRect(); return { x: v.left + p.x, y: v.top + p.y }; }, [LAMP, goal[0] - w / 2, goal[1] - d / 2] as const);
  const floor = { x: from.x + to.x - body.x, y: from.y + to.y - body.y }; await page.mouse.move(from.x, from.y); await page.mouse.down(); await trail(page, [from, floor], 30);
  let got = await seen(page); expect(got.forms).toEqual(['wall', 'stand']); expect(got.miss).toBe(0); expect(got.n).toBeGreaterThan(20); expect((await where(page, LAMP))?.on).toBe('floor');
  // 手上是本人, 底座在它下面的地上
  const at = (await where(page, LAMP))!; expect(Math.hypot(at.x + w / 2 - goal[0], at.y + d / 2 - Math.min(goal[1], 270 - d / 2))).toBeLessThan(6);
  const wall = await spot(page, 110, 0, 150); await trail(page, [floor, wall], 30); await page.mouse.up();
  got = await seen(page); expect(got.forms).toEqual(['wall', 'stand', 'wall']); expect(got.miss).toBe(0); expect(await where(page, LAMP)).toMatchObject({ on: 'wall', y: 0, k: 0 }); expect(bad).toEqual([]);
});

const HANGS = Object.keys(THINGS).filter(id => id.endsWith('-stand')).map(id => id.slice(0, -6));

// 正面看地板比高的架子淺, 站不到本人的正下方, 會被夾回房間裡: 正面只量站得下的
// 後牆從 80 公分開始: 再靠牆角, 手機上會碰到吊燈的拉繩; 再過去, 襯衫的架子會碰到櫃子
for (const [view, wall] of [['iso', 'wall'], ['iso', 'left'], ['front', 'wall']] as const) test(`從牆慢慢拖到地: 手一直抓著本人, 不會跳 (${view}, ${wall})`, async ({ page, context, isMobile }) => {
  test.setTimeout(60_000); await own(page, HANGS, [[HANGS[0], 'wall', 40, 110, 0]], { hang: 1 }); await open(page, view); const cdp = isMobile ? await context.newCDPSession(page) : null;
  const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const ids = view === 'front' ? HANGS.filter(id => id !== LAMP) : HANGS, far: string[] = [];
  for (const id of ids) {
    await page.evaluate(async ([id, wall]) => { const s = (window as unknown as Win).__storage, L = s.layout; await Promise.all([s.fetch(id), s.fetch(`${id}-stand`)]); L.items = []; const i = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 } as Item; L.put(i, wall as Where, wall === 'wall' ? 80 : 40, 15, 200); L.add(i); s.paint(); await new Promise(requestAnimationFrame); }, [id, wall] as const);
    const at = await hold(page, id); let was = await heart(page, id), y = at.y, down = 0; expect(was.on, id).toBe(wall);
    if (cdp) { await finger('touchStart', at.x, at.y); await finger('touchMove', at.x - 12, at.y); } else { await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x - 12, at.y); }
    was = await heart(page, id);
    for (let n = 0; n < 60 && down < 6; n++) {
      y += 4; await (cdp ? finger('touchMove', at.x - 12, y) : page.mouse.move(at.x - 12, y)); const now = await heart(page, id), d = Math.hypot(now.x - was.x, now.y - was.y); if (d > 4 + 4) far.push(`${id} ${was.on}→${now.on} ${d.toFixed(0)}`); was = now; if (now.on === 'floor') down++;
    }
    await (cdp ? finger('touchEnd') : page.mouse.up()); expect(down, `${id} 放得到地上`).toBe(6);
  }
  expect(far).toEqual([]);
});

test('後牆低低地拖到左牆的深處: 換一面牆, 不會變成站在地上', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [LAMP], [[LAMP, 'wall', 60, 40, 0]], { hang: 1 }); await open(page); await watch(page, LAMP);
  const from = await hold(page, LAMP); await page.mouse.move(from.x, from.y); await page.mouse.down(); await trail(page, [from, await spot(page, 0, 60, 60), await spot(page, 0, 130, 60)], 20); await page.mouse.up();
  expect((await seen(page)).forms).toEqual(['wall', 'left']); expect((await where(page, LAMP))?.on).toBe('left');
});

test('在牆腳來回一個像素: 最多換一次, 不會一直閃', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [LAMP], [[LAMP, 'wall', 60, 110, 0]], { hang: 1 }); await open(page); await watch(page, LAMP);
  const from = await hold(page, LAMP), foot = await spot(page, 90, 0, 0); await page.mouse.move(from.x, from.y); await page.mouse.down(); await trail(page, [from, { x: foot.x, y: foot.y - 12 }]);
  for (let y = -12; y <= 12; y++) { const was = (await seen(page)).forms.length; for (let n = 0; n < 6; n++) await trail(page, [foot, { x: foot.x, y: foot.y + y + n % 2 }], 1); expect((await seen(page)).forms.length - was, `${y}`).toBeLessThanOrEqual(1); }
  expect((await seen(page)).forms).toEqual(['wall', 'stand']); await page.mouse.up();
});

test('掛上去的那一刻, 本人留在原來的地方', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [LAMP], [[LAMP, 'floor', 80, 20, 0]], { hang: 1 }); await open(page);
  const heart = () => page.evaluate(id => { const s = (window as unknown as Win).__storage, i = s.layout.items.find(i => i.id === id)!, t = s.data.things[s.layout.as(i)], g = t.grip![s.view]!, [x, y] = s.corner(i.x, i.y, i.z); return { on: i.on, x: x + g[i.k % g.length][0], y: y + g[i.k % g.length][1] }; }, LAMP);
  const from = await page.evaluate(id => { const s = (window as unknown as Win).__storage, i = s.layout.items.find(i => i.id === id)!, g = s.data.things[`${id}-stand`].grip!.iso![0], [x, y] = s.corner(i.x, i.y, i.z), p = s.onScreen(x + g[0], y + g[1], 0, 0), v = s.vp.getBoundingClientRect(); return { x: v.left + p.x, y: v.top + p.y }; }, LAMP);
  await page.mouse.move(from.x, from.y); await page.mouse.down(); let was = await heart(), most = 0;
  for (let n = 1; n < 80 && was.on !== 'wall'; n++) { await trail(page, [from, { x: from.x, y: from.y - n }], 1); const now = await heart(); if (now.on === 'wall') most = Math.hypot(now.x - was.x, now.y - was.y); was = now; }
  await page.mouse.up(); expect(was.on).toBe('wall'); expect(most).toBeGreaterThan(0); expect(most).toBeLessThan(8);
});

test('站著點四下轉一圈回到原樣; 掛著的點一下只晃', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [LAMP, PALACE], [[LAMP, 'floor', 120, 150, 0], [PALACE, 'wall', 40, 100, 0]], { hang: 1 }); await open(page); const was = await where(page, LAMP), ks: number[] = [];
  for (let n = 0; n < 4; n++) { const p = await hold(page, LAMP); await page.mouse.click(p.x, p.y); await page.waitForTimeout(450); ks.push((await where(page, LAMP))!.k); }
  expect(ks).toEqual([1, 2, 3, 0]); const now = (await where(page, LAMP))!; expect(Math.hypot(now.x - was!.x, now.y - was!.y)).toBeLessThanOrEqual(2);
  const p = await hold(page, PALACE), before = await where(page, PALACE); await page.mouse.click(p.x, p.y); expect(await where(page, PALACE)).toEqual(before);
});

test('左牆掛得上, 拉門前掛不上, 正面看不到也走不到; 重新整理還在', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [LAMP, CLOCK], [[LAMP, 'floor', 80, 120, 0], [CLOCK, 'wall', 60, 110, 0]], { hang: 1 }); await open(page); await watch(page, LAMP);
  let p = await hold(page, LAMP); await page.mouse.move(p.x, p.y); await page.mouse.down(); await trail(page, [p, await spot(page, 0, 90, 200)], 30); await page.mouse.up();
  expect(await seen(page)).toMatchObject({ miss: 0, forms: ['stand', 'left'] }); const at = (await where(page, LAMP))!; expect(at).toMatchObject({ on: 'left', x: 0, k: 3 }); expect(at.y + THINGS[LAMP].size[0]).toBeLessThanOrEqual(166);
  // 只能掛的: 後牆 → 左牆, 拉到門前面就停在門邊
  p = await hold(page, CLOCK); await page.mouse.move(p.x, p.y); await page.mouse.down(); await trail(page, [p, await spot(page, 0, 60, 60), await spot(page, 0, 220, 60)], 20); await page.mouse.up();
  const clock = (await where(page, CLOCK))!; expect(clock.on).toBe('left'); expect(clock.y + THINGS[CLOCK].size[0]).toBe(166);
  const s = await saved(page); expect(s.hang).toBe(1); expect(s.items).toContainEqual([LAMP, 'left', at.y, at.z, 3]);
  await page.locator('[data-view=front]').click(); await page.waitForFunction(() => (window as unknown as Win).__storage.view === 'front');
  expect(await page.evaluate(() => (window as unknown as Win).__storage.stack.filter(e => e.it).length)).toBe(0); await expect(page.locator('#srKeys [data-id]')).toHaveCount(0);
  await page.locator('[data-view=iso]').click(); await expect(page.locator('#srKeys [data-id]')).toHaveCount(2);
  await page.reload(); await page.waitForFunction(() => '__storage' in window); expect(await where(page, LAMP)).toEqual(at); expect(await where(page, CLOCK)).toEqual(clock);
});

test('左牆的影子畫在牆上', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [CLOCK], [[CLOCK, 'left', 80, 100, 3]], { hang: 1 }); await open(page, 'iso', false);
  const dark = await page.evaluate(id => {
    const s = (window as unknown as Win).__storage, i = s.layout.items.find(i => i.id === id)!, shot = () => { s.draw(); return s.ctx.getImageData(0, 0, s.cv.width, s.cv.height).data; }, a = shot(); s.layout.items = []; const b = shot(); s.layout.items = [i];
    const e = (s.draw(), s.stack.find(e => e.it === i)!), m = s.artOf(id)!.extra[1], [X, Y] = s.corner(0, i.y, i.z); let n = 0, up = 0;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const u = X - m.ax + x, v = Y - m.ay + y, o = (v * s.cv.width + u) * 4; if (u >= e.x && v >= e.y && u < e.x + e.pic.w && v < e.y + e.pic.h) continue; const d = a[o] + a[o + 1] + a[o + 2] - b[o] - b[o + 1] - b[o + 2]; if (d < 0) n++; if (d > 0) up++; } return { n, up };
  }, CLOCK);
  expect(dark.n).toBeGreaterThan(20); expect(dark.up).toBe(0);
});

test('以前存的燈籠: 本人還在原來的地方; 只換算一次, 沒有的那件也換算過才留著', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測');
  await own(page, [LAMP, PALACE], [[LAMP, 'wall', 80, OLD[LAMP], 0], [PALACE, 'wall', 30, OLD[PALACE], 0], [BEADS, 'wall', 80, 15, 0]]); await open(page, 'iso', false);
  for (const [id, x] of [[LAMP, 80], [PALACE, 30]] as const) { const at = (await where(page, id))!, [dx, dz] = THINGS[id].was; expect(at.x).toBe(x + dx); expect(Math.abs(at.z - OLD[id] - dz)).toBeLessThan(.5); }
  const first = [await where(page, LAMP), await where(page, PALACE)];
  await page.locator('#srLid').click(); await expect(page.locator('#sr.edit')).toBeVisible(); await page.evaluate(() => (window as unknown as Win).__storage.on.changed()); expect((await saved(page)).hang).toBe(1);
  await page.reload(); await page.waitForFunction(() => '__storage' in window); expect([await where(page, LAMP), await where(page, PALACE)]).toEqual(first);
});

test('以前存的燈籠畫在原來的地方 (斜角); 掛在長押下的以前不看存的高度', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); const SHIRT = 'haru-ichiban-03', RED = { [LAMP]: [681, 761, 328, 414, 3], [PALACE]: [592, 660, 254, 317, 1] };   // 換圖以前紅色的部分畫在哪裡 (左右上下), 差幾個像素以內
  await own(page, [LAMP, PALACE, SHIRT], [[LAMP, 'wall', 80, OLD[LAMP], 0], [PALACE, 'wall', 30, OLD[PALACE], 0], [SHIRT, 'wall', 120, 0, 0]]); await open(page, 'iso', false);
  const red = await page.evaluate(() => Object.fromEntries((window as unknown as Win).__storage.stack.filter(e => e.it).map(e => {
    const { w, h } = e.pic, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.drawImage(e.pic.im, e.pic.sx, e.pic.sy, w, h, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data, xs: number[] = [], ys: number[] = [];
    for (let n = 0; n < w * h; n++) if (d[n * 4 + 3] && d[n * 4] > 140 && d[n * 4 + 1] < 90 && d[n * 4 + 2] < 90) { xs.push(e.x + n % w); ys.push(e.y + Math.floor(n / w)); }
    return [e.it!.id, [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]]; })));
  for (const [id, [l, r, t, b, most]] of Object.entries(RED)) red[id].forEach((v, n) => expect(Math.abs(v - [l, r, t, b][n]), `${id} ${n}`).toBeLessThanOrEqual(most));
  expect((await where(page, SHIRT))?.z).toBe(Math.round(188 - THINGS[SHIRT].hook));
});

test('從收納箱拖出來: 一進房間是掛著的, 拖到地上換成架子', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [LAMP, CAT], [[CAT, 'floor', 200, 200, 0]]); await open(page); const b = (await page.locator(`#srBox [data-id="${LAMP}"]`).boundingBox())!, from = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; await page.evaluate(id => Promise.all([id, `${id}-stand`].map(k => (window as unknown as Win).__storage.fetch(k))), LAMP);
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await trail(page, [from, await spot(page, 60, 0, 110)], 20); expect((await where(page, LAMP))?.on).toBe('wall'); await trail(page, [await spot(page, 60, 0, 110), await spot(page, 120, 150, 0)], 20); await page.mouse.up(); expect((await where(page, LAMP))?.on).toBe('floor');
});

test('鍵盤: 方向鍵沿著牆走, PageUp、PageDown 換面', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [LAMP], [[LAMP, 'left', 60, 90, 3]], { hang: 1 }); await open(page); const key = page.locator(`#srKeys [data-id="${LAMP}"]`); await key.focus();
  await page.keyboard.press('ArrowLeft'); expect(await where(page, LAMP)).toMatchObject({ y: 65, z: 90 }); await page.keyboard.press('ArrowUp'); expect(await where(page, LAMP)).toMatchObject({ y: 65, z: 95 }); await expect(key).toHaveAccessibleName(/左邊的牆上/);
  await page.keyboard.press('PageDown'); expect((await where(page, LAMP))?.on).toBe('wall'); await page.keyboard.press('PageDown'); expect((await where(page, LAMP))?.on).toBe('floor'); await page.keyboard.press('r'); expect((await where(page, LAMP))?.k).not.toBe(0);
  await page.keyboard.press('PageUp'); expect((await where(page, LAMP))?.on).toBe('wall'); await page.keyboard.press('PageUp'); expect((await where(page, LAMP))?.on).toBe('left'); await page.keyboard.press('PageUp'); expect((await where(page, LAMP))?.on).toBe('left');
  await page.locator('[data-view=front]').click(); await page.waitForFunction(() => (window as unknown as Win).__storage.view === 'front'); await expect(key).toHaveCount(0);
});

test('晚上: 放下來之後, 光從架子上的燈籠出來', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, [LAMP, PALACE], [[LAMP, 'wall', 40, 100, 0], [PALACE, 'left', 60, 100, 3]], { hang: 1 }); await open(page, 'iso', true, '?t=21:00');
  const lamps = () => page.evaluate(() => { const n = (window as unknown as { __night: { lights: { job: unknown; lights: Map<string, { lamps: { t: { id: string }; at: number[] }[] }> } } }).__night.lights, s = (window as unknown as Win).__storage; return n?.job ? null : n?.lights.get('iso')?.lamps.map(l => { const i = s.layout.items.find(i => i.id === l.t.id)!, t = s.data.things[s.layout.as(i)], g = t.grip!.iso!, [x, y] = s.corner(i.x, i.y, i.z), [u, v] = s.corner(...l.at as [number, number, number]); return { id: l.t.id, z: l.at[2], off: Math.hypot(x + g[i.k % g.length][0] - u, y + g[i.k % g.length][1] - v) }; }).sort((a, b) => a.id < b.id ? -1 : 1); });
  await expect.poll(async () => (await lamps())?.length, { timeout: 20000 }).toBe(2); const up = (await lamps())!; for (const l of up) expect(l.off, l.id).toBeLessThan(20);
  await page.evaluate(id => { const s = (window as unknown as Win).__storage; s.layout.put(s.layout.items.find(i => i.id === id)!, 'floor', 120, 150, 0); s.paint(); }, LAMP);
  await expect.poll(async () => (await lamps())?.[0].z ?? up[0].z, { timeout: 20000 }).not.toBe(up[0].z); const down = (await lamps())!; expect(down[0].off).toBeLessThan(20); expect(down[0].z).toBeGreaterThan(80); expect(down[1]).toEqual(up[1]);
});

test('手機: 正面把燈籠從牆上拖到地上再拖回去', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手機測'); await own(page, [LAMP], [[LAMP, 'wall', 60, 110, 0]], { hang: 1 }); await open(page, 'front'); await watch(page, LAMP); const cdp = await page.context().newCDPSession(page);
  const touch = async (points: { x: number; y: number }[]) => { let at = points[0]; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }); for (const to of points.slice(1)) { for (let n = 1; n <= 16; n++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + (to.x - at.x) * n / 16, y: at.y + (to.y - at.y) * n / 16 }] }); await page.evaluate(() => new Promise(requestAnimationFrame)); } at = to; } await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  await touch([await hold(page, LAMP), await spot(page, 120, 200, 0)]); expect((await where(page, LAMP))?.on).toBe('floor'); await touch([await hold(page, LAMP), await spot(page, 120, 0, 200)]);
  expect((await where(page, LAMP))?.on).toBe('wall'); expect(await seen(page)).toMatchObject({ miss: 0, forms: ['wall', 'stand', 'wall'] });
});

test('以前緊貼著燈籠、氣球掛的: 換算之後兩件都還在牆上', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); const SHIRT = 'haru-ichiban-03';
  await own(page, [PALACE, SHIRT], [[PALACE, 'wall', 30, OLD[PALACE], 0], [SHIRT, 'wall', 60, 103.5, 0]]); await open(page, 'iso', false);
  expect(await where(page, SHIRT)).toMatchObject({ on: 'wall', x: 60 }); expect(await where(page, PALACE)).toMatchObject({ on: 'wall' });
});

test('從收納箱拖到地上, 架子的圖還沒載到就放手: 載到之後站在那裡', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await page.route('**/*-stand-iso.webp*', async r => { await new Promise(f => setTimeout(f, 1500)); await r.continue(); });
  await own(page, [LAMP, CAT], [[CAT, 'floor', 200, 200, 0]]); await open(page); const b = (await page.locator(`#srBox [data-id="${LAMP}"]`).boundingBox())!, from = { x: b.x + b.width / 2, y: b.y + b.height / 2 }, to = await spot(page, 120, 140, 0);
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await trail(page, [from, to], 8); await page.mouse.up();
  await expect.poll(() => where(page, LAMP)).toMatchObject({ on: 'floor' }); await expect.poll(async () => (await saved(page)).items.length).toBe(2);
});
