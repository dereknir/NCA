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
  await own(page, [CAT, MUG]); await open(page);
  await expect(page.locator('[data-view=front]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator(`#srBox [data-id="${CAT}"]`).tap();
  await expect.poll(() => where(page, CAT)).toBeTruthy();
  const a = (await where(page, CAT))!, p = await at(page, CAT), cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] });
  await touch('touchStart', p.x, p.y); for (let n = 1; n <= 8; n++) await touch('touchMove', p.x + n * 8, p.y + n * 3); await touch('touchEnd');
  const b = (await where(page, CAT))!;
  expect(b.x).toBeGreaterThan(a.x + 20); expect(b.y).toBeGreaterThan(a.y);
  // 從收納箱往上拖進房間, 再拖回收納箱
  const box = (await page.locator('#srBox').boundingBox())!, t = (await page.locator(`#srBox [data-id="${MUG}"]`).boundingBox())!, v = (await page.locator('#srVp').boundingBox())!;
  const swipe = async (x0: number, y0: number, x1: number, y1: number) => {
    await touch('touchStart', x0, y0); for (let n = 1; n <= 10; n++) await touch('touchMove', x0 + (x1 - x0) * n / 10, y0 + (y1 - y0) * n / 10); await touch('touchEnd');
  };
  await swipe(t.x + 28, t.y + 28, v.x + 60, v.y + v.height - 40);
  await expect.poll(async () => (await where(page, MUG))?.on).toBe('floor');
  const m = await at(page, MUG); await swipe(m.x, m.y, box.x + 150, box.y + 60);
  expect(await where(page, MUG)).toBeUndefined();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('長邊櫃八格: 靠著前緣放, 只從自己那一格的開口看得到; 比格子高的放不進去', async ({ page, isMobile }) => {
  test.skip(isMobile, '只看畫出來的圖, 跑一次就好');
  await own(page, [MUG]); await open(page, '?own=all');
  const bad = await page.evaluate(async mug => {
    const s = (window as unknown as Win).__storage, L = s.layout, out: string[] = [], views = (await (await fetch('/gacha/room/room.json')).json()).views, cv = document.getElementById('srCv') as HTMLCanvasElement;
    for (const [id, t] of Object.entries(L.kinds)) for (const k of [0, 1]) if (t.size[2] > 26.75 && L.takes(id, 1, k)) out.push(`${id} 太高`);
    for (const view of ['iso', 'front'] as const) {
      L.items = []; await s.fetch(mug, view); await s.show(view); s.draw();
      const shot = () => cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data, empty = shot(), [ax, ay] = views[view].at, front = 46;
      for (let n = 1; n <= 8; n++) {
        const it = { id: mug, on: 'floor' as Where, x: 0, y: 0, z: 0, k: 0 }; L.items = [];
        if (!L.put(it, n, 189 + (n - 1) % 4 * 40.75 + 8, 0, 0)) { out.push(`${view} 第 ${n} 格放不進去`); continue; }
        L.add(it); s.draw();
        const now = shot(), x0 = 189 + (n - 1) % 4 * 40.75; let low = 99, seen = 0;
        for (let q = 0; q < now.length; q += 4) if (now[q] !== empty[q] || now[q + 1] !== empty[q + 1] || now[q + 2] !== empty[q + 2]) {
          // 這個像素穿過格子開口那一面 (y = 46) 的哪裡
          const px = q / 4 % cv.width, py = Math.floor(q / 4 / cv.width), x = (px - ax) / 2 + (view === 'iso' ? front : 0);
          const z = (view === 'iso' ? (ay + x + front - py) / 2.5 : (ay + .8 * front + 6.4 - py) / 2) - it.z;
          seen++; low = Math.min(low, z); if (x < x0 - 1 || x > x0 + 39.75 || z < -1 || z > 27.75) { out.push(`${view} 第 ${n} 格畫到外面 ${x - x0},${z}`); break; }
        }
        if (seen < 200 || low > 3) out.push(`${view} 第 ${n} 格沒靠前緣: 離底板 ${low} 公分, ${seen} 個像素`);
      }
    }
    return out;
  }, MUG);
  expect(bad).toEqual([]);
});

test('點小物看出處: 轉盤、歌詞、連結; 沒點之前不載', async ({ page }) => {
  const got: string[] = []; page.on('request', r => got.push(new URL(r.url()).pathname));
  await own(page, [CAT], [[CAT, 'floor', 150, 180, 0]]); await open(page);
  expect(got).not.toContain('/gacha/item.js');
  const c = await at(page, CAT); await page.mouse.click(c.x, c.y);
  const dlg = page.locator('#srDlg'); await expect(dlg).toBeVisible();
  await expect(dlg.locator('h2')).toHaveText('野貓');
  await expect(dlg.locator('a').first()).toHaveAttribute('href', /\/translations\/nishina-tokyo-marble\/#L19/);
  await expect.poll(() => page.evaluate(() => (document.getElementById('srSpin') as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 256, 256).data.some(v => v > 0))).toBe(true);
  await dlg.locator('.sh-x').click(); await expect(dlg).toBeHidden();
  expect((await where(page, CAT))).toMatchObject({ x: 150, y: 180, k: 0 });
});

test('只用鍵盤: 拿出來、移動、轉、換到櫃頂、收回去', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤在桌機上測');
  await own(page, [CAT, MUG]); await open(page);
  await page.locator(`#srBox [data-id="${MUG}"]`).focus(); await page.keyboard.press('Enter');
  const key = page.locator(`#srKeys [data-id="${MUG}"]`); await expect(key).toBeFocused();
  await page.keyboard.press('PageDown'); await expect.poll(async () => (await where(page, MUG))?.on).not.toBe('top');
  for (let n = 0; n < 9; n++) await page.keyboard.press('PageDown');
  const a = (await where(page, MUG))!; expect(a.on).toBe('floor');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('r');
  const b = (await where(page, MUG))!; expect(b.k).toBe(1); expect(b.x).toBeGreaterThan(a.x);
  await page.keyboard.press('Delete'); expect(await where(page, MUG)).toBeUndefined();
  await expect(page.locator(`#srBox [data-id="${MUG}"]`)).toBeFocused();
});

test('存檔: 壞掉的跳過, 現在沒有的小物留著不刪, 扭蛋的紀錄不動', async ({ page }) => {
  await own(page, [CAT, TABLE, MUG], [[MUG, 'table', 150, 140, 0], [CAT, 'floor', 'x', 1, 0], [CLOCK, 'wall', 40, 100, 0], null, [TABLE, 'floor', 125, 117, 0], [CAT, 'floor', 20, 200, 2]]);
  await open(page);
  expect(await where(page, MUG)).toMatchObject({ on: 'table', x: 150, y: 140, z: 35 });   // 桌子排在後面也先放
  expect(await where(page, CAT)).toMatchObject({ x: 20, y: 200, k: 2 });
  expect(await where(page, CLOCK)).toBeUndefined();
  const gacha = await page.evaluate(() => localStorage.getItem('nishina-gacha-objects'));
  await page.locator('[data-view=iso]').click(); await page.locator('[data-view=front]').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('nishina-storage-room')!).view)).toBe('front');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('nishina-storage-room')!).items);
  expect(saved).toContainEqual([CLOCK, 'wall', 40, 100, 0]); expect(saved).toHaveLength(4);
  expect(await page.evaluate(() => localStorage.getItem('nishina-gacha-objects'))).toBe(gacha);
});
