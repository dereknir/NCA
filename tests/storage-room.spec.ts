import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { RoomLayout, TABLE, TRAY, cellAt, trayCell, type Item, type Row, type Where } from '../src/lib/roomLayout';
import type { NearKind, StorageRoom } from '../src/lib/storageRoom';
import { EVERY, ROOMS } from './full-house';
import '../src/lib/roomMoves';
import '../src/lib/townMoves';
import { TownLayout } from '../src/lib/townLayout';
import '../src/lib/townMoves';
import type { TownNear } from '../src/lib/townNear';
import type { TrayNear } from '../src/lib/trayNear';

// 收納房間 (/gacha/room/): 抽到的小物擺得進去、轉得動、收得回去、下次還在
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), THINGS = ROOM.things;
const CAT = 'tokyo-marble-01', MUG = 'hot-milk-04', CLOCK = 'panda-girl-07';

test('擺放規則: 怎麼拖怎麼轉都不會疊在一起, 也不會跑出去', () => {
  let seed = 7; const rnd = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  const L = new RoomLayout(THINGS), ids = Object.keys(THINGS).filter(i => !['sideboard', 'tray', 'town'].includes(i) && !i.endsWith('-stand') && !THINGS[i].tray);
  const add = (id: string) => { const i: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 }; if (L.spot(i)) L.add(i); };
  add(TABLE); for (let n = 0; n < 30; n++) { const id = ids[rnd(ids.length)]; if (!L.items.some(i => i.id === id)) add(id); }
  expect(L.items.length).toBeGreaterThan(20);
  const faces: Where[] = ['floor', 'table', 'top', 'wall', 'left', 1, 2, 3, 4, 5, 6, 7, 8];
  for (let n = 0; n < 1500; n++) {
    const i = L.items[rnd(L.items.length)], what = rnd(3);
    if (what === 0) L.slide(i, rnd(360), rnd(270));
    else if (what === 1) L.turn(i, rnd(2) ? 1 : -1);
    else if (i.id !== TABLE) L.put(i, faces[rnd(faces.length)], rnd(360), rnd(270), 20);
    const bad = L.items.filter(o => !L.fits(o)).map(o => `${o.id} ${o.on}`);
    expect(bad, `第 ${n} 步`).toEqual([]);
  }
});

type Win = Window & { __storage: StorageRoom; __tray: TrayNear; __town: TownNear };
const own = (page: Page, ids: string[], items: unknown[] = []) => page.addInitScript(([ids, items]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if ((items as unknown[]).length) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
}, [ids, items] as const);
/** 放大、滑出來的動畫播完 (機器忙的時候會晚) */
const settled = (page: Page, id: string) => page.evaluate(async id => { await Promise.all(document.getElementById(id)!.getAnimations().map(a => a.finished)); }, id);
const lid = (page: Page) => page.locator('#srLid');
/** 打開收納箱 (布置); 蓋上 (觀賞) */
const arrange = async (page: Page) => { if (await lid(page).getAttribute('aria-expanded') === 'false') await lid(page).evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#sr.edit')).toBeVisible(); await expect(page.locator('#srBox')).toBeVisible(); await settled(page, 'srBox'); };
const look = async (page: Page) => { if (await lid(page).getAttribute('aria-expanded') === 'true') await lid(page).evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#srBox')).toBeHidden(); };
/** edit: 接著打開收納箱 */
const ready = async (page: Page, edit = true) => { await page.waitForFunction(() => '__storage' in window); if (edit) await arrange(page); };
/** 平常都當成中午, 幾點跑都一樣; 晚上的在最後面 */
const open = async (page: Page, query = '', edit = true) => { await page.goto(`/gacha/room/${query}${/[?&]t=/.test(query) ? '' : `${query ? '&' : '?'}t=12:00`}`); await ready(page, edit); };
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
  await page.reload(); await ready(page);
  expect(await where(page, CAT)).toEqual(a);
  await page.waitForLoadState('networkidle');
  expect([...new Set(got)].filter(f => !/^(room-iso.*|sideboard-iso|tokyo-marble-01-iso|panda-girl-07-iso|night\/(lamp-(iso|front)))$/.test(f))).toEqual([]);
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
  await page.waitForTimeout(500);   // 進場動畫完再點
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
  await own(page, EVERY); await open(page);
  const bad = await page.evaluate(async mug => {
    const s = (window as unknown as Win).__storage, L = s.layout, out: string[] = [], views = (await (await fetch('/gacha/room/room.json')).json()).views, cv = document.getElementById('srCv') as HTMLCanvasElement;
    for (const id of Object.keys(L.kinds)) for (const k of [0, 1]) if (L.kinds[L.as({ id, on: 1 })].size[2] > 26.75 && L.takes(id, 1, k)) out.push(`${id} 太高`);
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
  await own(page, [CAT], [[CAT, 'floor', 150, 180, 0]]); await open(page, '', false);
  expect(got).not.toContain('/gacha/item.js'); expect(got.filter(f => f.includes('roomEdit'))).toEqual([]);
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

/* ---------- 圖慢、圖壞、連點、兩個分頁 ---------- */
const painted = (page: Page, id: string) => page.evaluate(id => {   // 這一件佔的那塊, 有沒有跟拿掉它的時候不一樣
  const s = (window as unknown as Win).__storage, L = s.layout, it = L.items.find(i => i.id === id)!, r = s.rect(it), cv = document.getElementById('srCv') as HTMLCanvasElement; if (!r) return false;
  const shot = () => { s.draw(); return cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data; }, now = shot(), was = L.items;
  L.items = was.filter(i => i !== it); const without = shot(); L.items = was; s.draw();
  return now.some((v, n) => v !== without[n]);
}, id);
const ids = (page: Page) => page.evaluate(() => [(window as unknown as Win).__storage.layout.items.map(i => i.id), JSON.parse(localStorage.getItem('nishina-storage-room') ?? '{"items":[]}').items.map((r: unknown[]) => r[0])]);

test('收納箱: 拖完一件, 下一次點就拿得出來; 連點不會多拿; 沒地方放的晃一下', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠的操作');
  await own(page, [CAT, MUG, 'clover-01', CLOCK, 'hitorigoto-02']); await open(page);
  const t = (await page.locator(`#srBox [data-id="${CAT}"]`).boundingBox())!, v = (await page.locator('#srVp').boundingBox())!;
  await drag(page, { x: t.x + 28, y: t.y + 28 }, { x: v.x + v.width / 2, y: v.y + v.height * .8 });
  await expect.poll(async () => (await where(page, CAT))?.on).toBe('floor');
  await page.locator(`#srBox [data-id="${MUG}"]`).click();
  await expect.poll(() => where(page, MUG)).toBeTruthy();
  await page.waitForTimeout(600);
  await page.locator('#srBox button').first().dblclick(); await page.waitForTimeout(200);
  expect((await ids(page))[0]).toHaveLength(3);
  // 說明: 連點兩下不會開了又關
  await look(page); const c = await at(page, CAT); await page.mouse.dblclick(c.x, c.y);
  await expect(page.locator('#srDlg')).toBeVisible(); await page.waitForTimeout(200); await expect(page.locator('#srDlg')).toBeVisible();
});

test('圖慢: 同一件不會拿出兩件, 換視角時拿出來的載到就畫', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠的操作');
  await page.route(/gacha\/room\/(hot-milk-04|tokyo-marble-01|clover-01)-/, async r => { await new Promise(f => setTimeout(f, 700)); await r.continue(); });
  await own(page, [CAT, MUG, 'clover-01'], [[CAT, 'floor', 20, 200, 0]]); await open(page);
  await page.evaluate(id => { const s = (window as unknown as Win).__storage; void s.hand!.putOut(id); void s.hand!.putOut(id); }, MUG);
  await expect.poll(() => where(page, MUG)).toBeTruthy();
  await page.locator('[data-view=front]').click(); await page.locator('#srBox [data-id="clover-01"]').click();
  await expect(page.locator('[data-view=front]')).toHaveAttribute('aria-pressed', 'true');
  for (const id of [CAT, MUG, 'clover-01']) await expect.poll(() => painted(page, id), id).toBe(true);
  for (const list of await ids(page)) expect(list.sort()).toEqual([CAT, MUG, 'clover-01'].sort());
});

test('圖壞了: 少一張只少那一件; 換視角失敗了, 同一個鈕再按就重試; 資料載不到有得重來', async ({ page }) => {
  let broken = true;
  await page.route(/gacha\/room\/(clover-01-|room-(iso|front)-dark)/, r => broken && (r.request().url().includes('clover') || got) ? r.abort() : r.continue());
  let got = false;
  await own(page, [CAT, 'clover-01'], [[CAT, 'floor', 20, 200, 0], ['clover-01', 'floor', 150, 200, 0]]); await open(page);
  expect(await painted(page, CAT)).toBe(true);
  const other = page.locator('.sr-bar [data-view][aria-pressed=false]'), view = (await other.getAttribute('data-view'))!, btn = page.locator(`[data-view=${view}]`);
  got = true; await btn.click(); await page.waitForTimeout(300); await expect(btn).toHaveAttribute('aria-pressed', 'false');
  broken = false; await btn.click(); await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => painted(page, 'clover-01'), { timeout: 8000 }).toBe(true);
  let asked = 0; await page.route('**/gacha/room/room.json', r => { asked++; return r.abort(); }); await page.reload();
  await expect(page.locator('#srBox button')).toHaveText('再試一次'); await page.waitForTimeout(1500); expect(asked, '自己只多試一次').toBe(2);
  await page.unroute('**/gacha/room/room.json'); await page.locator('#srBox button').click(); await expect.poll(() => painted(page, CAT).catch(() => false), { timeout: 8000 }).toBe(true);
});

test('2 倍螢幕: 沒按過放大, 房間就跟著視窗; 放大之後鍵盤走到的那一件看得到', async ({ browser, isMobile, baseURL }) => {
  test.skip(isMobile, '自己開視窗');
  const context = await browser.newContext({ baseURL, deviceScaleFactor: 2, viewport: { width: 1440, height: 789 } }), page = await context.newPage();
  await own(page, [CAT, TABLE], [[CAT, 'floor', 20, 220, 0], [TABLE, 'floor', 125, 117, 0]]); await open(page);
  const room = () => page.evaluate(() => { const s = (window as unknown as Win).__storage, v = document.getElementById('srVp')!; return { h: 1281 * s.zoom.s, vh: v.clientHeight }; });
  for (const size of [{ width: 1440, height: 650 }, { width: 1900, height: 1050 }]) {
    await page.setViewportSize(size); await expect(async () => { const { h, vh } = await room(); expect(h, `${size.height}`).toBeLessThanOrEqual(vh + 1); expect(h, `${size.height}`).toBeGreaterThan(vh * .78); expect(vh).toBeLessThanOrEqual(size.height); }).toPass({ timeout: 3000 });
  }
  for (let n = 0; n < 8; n++) await page.locator('#srIn').evaluate(b => (b as HTMLElement).click());
  await expect(page.locator('#srIn')).toHaveAttribute('aria-disabled', 'true');
  for (const id of [CAT, TABLE]) {
    await page.locator(`#srKeys [data-id="${id}"]`).focus();
    const { x, y } = await at(page, id), v = (await page.locator('#srVp').boundingBox())!;
    expect(x > v.x && x < v.x + v.width && y > v.y && y < v.y + v.height, id).toBe(true);
  }
  await expect(page.locator(`#srKeys [data-id="${CAT}"]`)).toHaveAttribute('aria-label', '野貓，地上');
  await context.close();
});

test('橫的手機: 房間和收納箱同時看得到, 往左拖得出來', async ({ browser, isMobile, baseURL }) => {
  test.skip(!isMobile, '觸控');
  const context = await browser.newContext({ baseURL, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }), page = await context.newPage();
  await own(page, [CAT, MUG]); await open(page);
  await expect(async () => {   // 進場的時候整頁會滑一下
    for (const q of ['#srVp', '#srBox']) { const b = (await page.locator(q).boundingBox())!; expect(b.y + b.height, q).toBeLessThanOrEqual(390); expect(b.x + b.width, q).toBeLessThanOrEqual(844); }
  }).toPass({ timeout: 5000 });
  const t = (await page.locator(`#srBox [data-id="${CAT}"]`).boundingBox())!, v = (await page.locator('#srVp').boundingBox())!, cdp = await context.newCDPSession(page);
  const touch = (type: string, x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const [x1, y1] = [v.x + v.width / 2, v.y + v.height * .8];
  await touch('touchStart', t.x + 28, t.y + 28); for (let n = 1; n <= 10; n++) await touch('touchMove', t.x + 28 + (x1 - t.x - 28) * n / 10, t.y + 28 + (y1 - t.y - 28) * n / 10); await touch('touchEnd');
  await expect.poll(async () => (await where(page, CAT))?.on).toBe('floor');
  await context.close();
});

test('兩個分頁: 別的分頁動了東西, 這邊的縮放不變; 手上拿著的時候, 兩邊的都留著', async ({ page, context, isMobile }) => {
  test.skip(isMobile, '滑鼠的操作');
  await own(page, [CAT, MUG, 'clover-01'], [[CAT, 'floor', 150, 200, 0]]); await open(page);
  const two = await context.newPage(); await two.goto('/gacha/room/?t=12:00'); await ready(two);
  await page.locator('#srIn').click(); const s = await page.evaluate(() => (window as unknown as Win).__storage.zoom.s);
  await two.locator(`#srBox [data-id="${MUG}"]`).click();
  await expect.poll(() => where(page, MUG)).toBeTruthy();
  expect(await page.evaluate(() => (window as unknown as Win).__storage.zoom.s)).toBe(s);
  await page.locator('#srOut').click();
  const c = await at(page, CAT); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x - 60, c.y, { steps: 4 });
  await two.evaluate(() => (window as unknown as Win).__storage.hand!.putOut('clover-01')); await page.waitForTimeout(200);
  await page.mouse.up();
  for (const p of [page, two]) await expect.poll(async () => (await ids(p)).map(l => l.length)).toEqual([3, 3]);
  expect((await where(page, CAT))!.x).not.toBe(150);
  expect(await where(two, CAT)).toEqual(await where(page, CAT));
});

test('中間隔著東西, 後面的空地也到得了; 桌子帶著桌上的一起', () => {
  const L = new RoomLayout(THINGS), add = (id: string, on: Where, x: number, y: number) => { const i: Item = { id, on, x: 0, y: 0, z: 0, k: 0 }; expect(L.put(i, on, x, y, 3), id).toBe(true); L.add(i); return i; };
  const t = add(TABLE, 'floor', 125, 117), m = add(MUG, 'table', 150, 140), c = add(CAT, 'floor', 20, 230);
  expect(L.hop(c, 140, 20)).toBe(true); expect([c.x, c.y]).toEqual([140, 20]);
  expect(L.hop(t, 20, 150)).toBe(true); expect([m.x - t.x, m.y - t.y]).toEqual([25, 23]);
  const was = { ...t }; expect(L.hop(t, 250, 0)).toBe(false); expect(t).toEqual(was);   // 長邊櫃擋著: 不動
  expect(L.items.every(i => L.fits(i))).toBe(true);
});

/* ---------- 收藏盤 ---------- */
const YARN = 'momo-02', BOX = 'himitsu-kichi-01', CUBE = 'wawon-01', RING = 'darling-03', GEM = 'eden-02', MATCH = 'yoru-ni-natte-03', MARBLE = 'tokyo-marble-04';
const SMALL = Object.keys(THINGS).filter(i => THINGS[i].tray);
/** 這一件在收藏盤的哪裡 (公分) */
const spotIn = (page: Page, id: string) => page.evaluate(id => { const i = (window as unknown as Win).__storage.layout.items.find(i => i.id === id && i.on === 'tray'); return i && [i.u!, i.v!]; }, id);
const cellOf = async (page: Page, id: string) => { const p = await spotIn(page, id); return p && cellAt(p[0], p[1]); };
/** 預設的位置放在第 cell 格 */
const seatIn = (id: string, cell: number = THINGS[id].tray.cell) => { const c = trayCell(cell), t = THINGS[id].tray; return [c.x + t.dx, c.y + t.dy].map(n => Math.round(n * 20) / 20); };
/** 收藏盤在房間裡的中心 */
const tray = (page: Page) => page.evaluate(() => { const r = (window as unknown as Win).__storage.nearRect('tray')!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; });
/** 近看照原本的圖 (轉著看的格子載不到的時候), 只有一個角度 */
const flat = (page: Page) => page.route('**/turn/turn.json', r => r.abort());
/** 近看停好了 (拖著轉的, 放手還會滑一下) */
const still = (page: Page) => page.waitForFunction(() => { const w = window as unknown as Record<string, { dial?: { busy: boolean } } | undefined>; return !w.__tray?.dial?.busy && !w.__town?.dial?.busy; });
/** 近看裡, 這一件 (放在盤子上的 at 的話) 的中心 */
const close = (page: Page, id: string, at?: number[]) => page.evaluate(([id, at]) => {
  const t = (window as unknown as Win).__tray, i = t.items.find(i => i.id === id) ?? { id } as Item, r = t.rect(at ? { ...i, u: at[0], v: at[1] } : i)!, v = document.getElementById('srNear')!.getBoundingClientRect();
  return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 };
}, [id, at] as const);
const openTray = async (page: Page) => { const c = await tray(page); await page.mouse.click(c.x, c.y); await expect(page.locator('#srNear')).toBeVisible(); await page.waitForFunction(() => { const t = (window as unknown as Win).__tray; return t?.items.every(i => t.rect(i)); }); await settled(page, 'srNear'); await page.waitForTimeout(300); };

/** 收藏盤上的每一件都在某一格裡面, 而且不疊在一起 */
const neat = (items: { id: string; u?: number; v?: number }[]) => {
  const box = items.map(i => { const [w, d] = THINGS[i.id].size; return [i.u!, i.v!, i.u! + w, i.v! + d]; }), e = 1e-6;
  return box.every(([a, b, c, d], n) => Array.from({ length: 12 }, (_, n) => trayCell(n)).some(t => a >= t.x - e && b >= t.y - e && c <= t.x + TRAY.cw + e && d <= t.y + TRAY.cd + e) && box.every(([p, q, r, s], m) => m === n || a >= r - e || p >= c - e || b >= s - e || q >= d - e));
};
test('收藏盤的規則: 格子裡哪裡都能放, 一格好幾件; 不超出格子、不疊, 放不下就在最近放得下的地方', () => {
  expect(SMALL).toHaveLength(14);
  const L = new RoomLayout(THINGS); L.tray = true; let seed = 3; const rnd = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  for (const id of SMALL) for (const on of ['floor', 'table', 'top', 'wall', 3] as Where[]) expect(L.takes(id, on), `${id} ${on}`).toBe(false);
  expect(L.takes(CAT, 'tray')).toBe(false);
  for (const id of SMALL) { const i: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: 0 }; expect(L.spot(i), id).toBe(true); L.add(i); expect([i.u, i.v], id).toEqual(seatIn(id)); }
  // 每 0.1 公分找一次: 沒有比它選的更近的
  const free = (i: Item, u: number, v: number) => { const [w, d] = THINGS[i.id].size, by = L.items.filter(o => o !== i).map(o => [o.u!, o.v!, o.u! + THINGS[o.id].size[0], o.v! + THINGS[o.id].size[1]]), e = .051; let best = Infinity;
    for (let n = 0; n < 12; n++) { const c = trayCell(n); for (let x = c.x; x <= c.x + TRAY.cw - w + 1e-6; x += .1) for (let y = c.y; y <= c.y + TRAY.cd - d + 1e-6; y += .1) { const r = Math.hypot(x - u, y - v); if (r < best && !by.some(b => x + w > b[0] + e && x < b[2] - e && y + d > b[1] + e && y < b[3] - e)) best = r; } }
    return best; };
  for (let n = 0; n < 600; n++) {
    const i = L.items[rnd(14)], u = rnd(460) / 10 - 2, v = rnd(320) / 10 - 2; expect(L.seat(i, u, v)).toBe(true);
    expect(neat(L.items), `第 ${n} 步`).toBe(true); expect(L.items.every(i => L.fits(i))).toBe(true);
    if (n % 12 === 0) expect(Math.hypot(i.u! - u, i.v! - v), `第 ${n} 步 ${i.id}`).toBeLessThan(free(i, u, v) + .15);
    expect(L.items.every(i => i.x >= TRAY.x && i.y >= TRAY.y && i.x + THINGS[i.id].size[0] <= TRAY.x + TRAY.w + .5 && i.y + THINGS[i.id].size[1] <= TRAY.y + TRAY.d + .5)).toBe(true);
  }
  // 存起來再讀, 一件都不動
  const M = new RoomLayout(THINGS); M.tray = true; expect(M.lay(L.items.map(i => [i.id, ...L.spotOf(i), i.k] as Row))).toEqual([]); for (const i of L.items) expect(M.items.find(o => o.id === i.id)).toEqual(i);
  L.tray = false; expect(L.spot({ id: YARN, on: 'floor', x: 0, y: 0, z: 0, k: 0 })).toBe(false);
});

test('收藏盤: 一格裡放得下戒指、鑽石、彈珠和拼圖; 以前存的第幾格, 東西留在原來的地方', () => {
  const L = new RoomLayout(THINGS); L.tray = true; const old: Row[] = [[YARN, 'tray', 11, 0, 0], [MATCH, 'tray', 0, 0, 0], [RING, 'tray', 5, 0, 0], [GEM, 'tray', 5, 0, 0], [MARBLE, 'tray', 5, 0, 0], ['mashiro-04', 'tray', 2, 0, 0]];
  expect(L.lay(old)).toEqual([]); for (const [id, , cell] of old) { const i = L.items.find(i => i.id === id)!; expect([i.u, i.v], id).toEqual(seatIn(id, cell)); }
  const c = trayCell(6); for (const [id, x, y] of [[RING, .2, .2], [GEM, 4, .2], [MARBLE, .2, 4]] as const) expect(L.seat(L.items.find(i => i.id === id)!, c.x + x, c.y + y)).toBe(true);
  const p: Item = { id: 'momo-03', on: 'floor', x: 0, y: 0, z: 0, k: 0 }; expect(L.seat(p, c.x + 5, c.y + 5)).toBe(true); L.add(p);
  expect([RING, GEM, MARBLE, 'momo-03'].map(id => { const i = L.items.find(i => i.id === id)!; return cellAt(i.u!, i.v!); })).toEqual([6, 6, 6, 6]); expect(neat(L.items)).toBe(true);
});

test('收藏盤: 沒有小東西就沒有盤子; 從收納箱拖到盤子上落進那一格, 靠近看, 存得住', async ({ page, isMobile }) => {
  test.skip(isMobile, '手指的在下面');
  const got: string[] = []; page.on('request', r => { const m = r.url().match(/gacha\/room\/(tray.*?)\.(webp|json)/); if (m) got.push(m[1]); });
  await own(page, [CAT]); await open(page); expect(await page.evaluate(() => (window as unknown as Win).__storage.layout.tray)).toBe(false); expect(got).toEqual([]);
  await page.evaluate(ids => localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries(ids.map(i => [i, 1])) })), [CAT, YARN, BOX, RING]);
  await page.reload(); await ready(page); await page.waitForLoadState('networkidle');
  expect([...new Set(got)]).toEqual(['tray-iso']);   // 近看的圖還沒載
  await expect(page.locator('#srBox .tray button')).toHaveCount(3);
  // 放在別的地方: 回收納箱
  const t = (await page.locator(`#srBox [data-id="${YARN}"]`).boundingBox())!, v = (await page.locator('#srVp').boundingBox())!, from = { x: t.x + 28, y: t.y + 28 };
  await drag(page, from, { x: v.x + v.width / 2, y: v.y + v.height * .8 }); expect(await where(page, YARN)).toBeUndefined(); await expect(page.locator('#srNear')).toBeHidden();
  await drag(page, from, await tray(page));
  await expect.poll(() => cellOf(page, YARN)).not.toBeUndefined(); await expect(page.locator('#srNear')).toBeVisible();
  // 近看開著, 直接從收納箱拖進格子
  await page.waitForFunction(id => { const t = (window as unknown as Win).__tray; return !!t?.rect(t.items.find(i => i.id === id)!); }, YARN); await page.waitForTimeout(300);
  const b = (await page.locator(`#srBox [data-id="${BOX}"]`).boundingBox())!;
  await page.evaluate(id => (window as unknown as Win).__tray.fetch(id), BOX);
  await drag(page, { x: b.x + 28, y: b.y + 28 }, await close(page, BOX, seatIn(BOX, 7))); expect(await cellOf(page, BOX)).toBe(7);
  const at = [await spotIn(page, YARN), await spotIn(page, BOX)]; await page.keyboard.press('Escape'); await expect(page.locator('#srNear')).toBeHidden();
  await page.reload(); await ready(page);
  expect([await spotIn(page, YARN), await spotIn(page, BOX)]).toEqual(at);
});

test('收藏盤近看: 拖到哪裡就放在哪裡, 擠不下的在旁邊; 拖到收納箱收起來, 點一下看出處, 點旁邊回房間', async ({ page, isMobile }) => {
  test.skip(isMobile, '手指的在下面');
  await own(page, [CAT, ...SMALL], [[CAT, 'floor', 60, 200, 0], ...SMALL.map(i => [i, 'tray', THINGS[i].tray.cell, 0, 0])]); await open(page); await openTray(page);
  expect(await page.evaluate(() => (window as unknown as Win).__tray.items.length)).toBe(14);
  // 戒指搬到拼圖那一格的角落, 一格兩件
  const c11 = trayCell(11), to = [c11.x + 6, c11.y + 5.5]; await drag(page, await close(page, RING), await close(page, RING, to)); const r = (await spotIn(page, RING))!; expect(Math.hypot(r[0] - to[0], r[1] - to[1])).toBeLessThan(.15); expect(await cellOf(page, 'momo-03')).toBe(11);
  // 毛線球那一格滿了: 火柴落在別的地方, 毛線球不動
  await drag(page, await close(page, MATCH), await close(page, MATCH, seatIn(MATCH, 0))); expect(await spotIn(page, YARN)).toEqual(seatIn(YARN)); expect(await cellOf(page, MATCH)).not.toBe(0);
  expect(neat(await page.evaluate(() => (window as unknown as Win).__tray.items.map(i => ({ id: i.id, u: i.u, v: i.v }))))).toBe(true);
  await drag(page, await close(page, CUBE), { x: 130, y: 120 }); expect(await spotIn(page, CUBE)).toEqual(seatIn(CUBE));   // 放在盤子外面: 回原本的地方
  const c = await close(page, GEM); await look(page); await page.mouse.click(c.x, c.y); await expect(page.locator('#srDlg h2')).toHaveText('鑽石');
  await page.keyboard.press('Escape'); await expect(page.locator('#srDlg')).toBeHidden(); await expect(page.locator('#srNear')).toBeVisible(); await arrange(page);   // 一次只關一層
  const box = (await page.locator('#srBox').boundingBox())!; await drag(page, await close(page, CUBE), { x: box.x + 300, y: box.y + 30 });
  expect(await cellOf(page, CUBE)).toBeUndefined(); await expect(page.locator(`#srBox [data-id="${CUBE}"]`)).toBeVisible();
  await page.mouse.click(20, 400); await expect(page.locator('#srNear')).toBeHidden();
  const k = await at(page, CAT); await drag(page, k, { x: k.x + 60, y: k.y - 10 }); expect((await where(page, CAT))!.x).not.toBe(60);   // 房間照常能動
});

test('收藏盤近看: 影子和前面的隔板照它站的地方; 靠前緣就被擋住腳', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); const FRUIT = 'mashiro-04'; await own(page, [BOX, FRUIT], [[BOX, 'tray', 4, 0, 0], [FRUIT, 'tray', 3, 0, 0]]); await open(page); await openTray(page);
  /** 只有這一件, 放在第 6 格裡的 (x, y); 跟空盤子比, 變了的像素超出它的圖多少 */
  const look = (id: string, x: number, y: number) => page.evaluate(async ([id, u, v]) => {
    const { __tray: t, __storage: s } = window as unknown as Win, cv = document.getElementById('srNearCv') as HTMLCanvasElement, shot = async () => { t.paint(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data; };
    const was = s.layout.items, i = was.find(i => i.id === id)!; s.layout.items = []; const bare = await shot(); s.layout.items = [i]; s.layout.seat(i, u, v); const now = await shot(), r = t.rect(i)!, b = cv.getBoundingClientRect(), p = document.getElementById('srNear')!.getBoundingClientRect(), k = cv.width / b.width, X = (r.x + p.left - b.left) * k, Y = (r.y + p.top - b.top) * k;
    let right = 0, low = 0; for (let n = 0; n < now.length; n += 4) if (now[n] !== bare[n] || now[n + 1] !== bare[n + 1] || now[n + 2] !== bare[n + 2]) { right = Math.max(right, n / 4 % cv.width - X); low = Math.max(low, Math.floor(n / 4 / cv.width) - Y); }
    s.layout.items = was; return { right: right - r.w * k, low: low - r.h * k };
  }, [id, trayCell(5).x + x, trayCell(5).y + y] as const);
  const back = await look(BOX, .8, 0), front = await look(BOX, .8, 3.8); expect(Math.abs(back.low)).toBeLessThan(12); expect(front.low).toBeLessThan(-15);   // 後面看得到整個, 前面腳被隔板擋住
  for (const x of [0, 2]) expect((await look(FRUIT, x, 2)).right).toBeGreaterThan(40);   // 影子在右邊, 跟著走
});

test('收藏盤: 以前擺在房間裡的小東西搬進盤子, 占到盤子位置的挪開', async ({ page, isMobile }) => {
  test.skip(isMobile, '只看存檔');
  await own(page, [MUG, YARN, GEM], [[YARN, 'floor', 200, 200, 2], [GEM, 'top', 300, 20, 0], [MUG, 'top', 305, 20, 0]]); await open(page);
  expect(await spotIn(page, YARN)).toEqual(seatIn(YARN)); expect(await spotIn(page, GEM)).toEqual(seatIn(GEM));
  const m = (await where(page, MUG))!; expect(m.on).toBe('top'); expect(m.x + 8 <= TRAY.x || m.x >= TRAY.x + TRAY.w || m.y + 8 <= TRAY.y || m.y >= TRAY.y + TRAY.d).toBe(true);
});

test('收藏盤只用鍵盤: 打開、換格、收起來、回房間', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤在桌機上測');
  await own(page, [YARN, BOX]); await open(page);
  await page.locator(`#srBox [data-id="${BOX}"]`).focus(); await page.keyboard.press('Enter');
  const key = page.locator(`#srNearKeys [data-id="${BOX}"]`); await expect(key).toBeFocused(); expect(await spotIn(page, BOX)).toEqual(seatIn(BOX));
  const [u, v] = seatIn(BOX); await page.keyboard.press('ArrowUp'); expect(await spotIn(page, BOX)).toEqual([u, v - 1]); await page.keyboard.press('Shift+ArrowDown'); expect((await spotIn(page, BOX))![1]).toBeCloseTo(v - .8);
  for (let n = 0; n < 2; n++) await page.keyboard.press('ArrowRight'); expect(await spotIn(page, BOX)).toEqual([expect.closeTo(trayCell(5).x), expect.closeTo(v - .8)]);   // 到了邊就跳過隔板
  await expect(key).toHaveAttribute('aria-label', '火柴盒，收藏盤第 6 格');
  await page.keyboard.press('Escape'); const spot = page.locator('#srKeys [data-id="tray"]'); await expect(spot).toBeFocused();
  await page.keyboard.press('Enter'); await expect(key).toBeFocused();
  await page.keyboard.press('Delete'); expect(await cellOf(page, BOX)).toBeUndefined(); await expect(page.locator(`#srBox [data-id="${BOX}"]`)).toBeFocused();
});

test('收藏盤用手指: 從收納箱滑進盤子, 近看裡換格', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機的在上面');
  await own(page, [YARN, BOX]); await open(page); await page.waitForTimeout(500);
  const cdp = await page.context().newCDPSession(page), touch = (type: string, x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const swipe = async (a: { x: number; y: number }, b: { x: number; y: number }) => { await touch('touchStart', a.x, a.y); for (let n = 1; n <= 10; n++) await touch('touchMove', a.x + (b.x - a.x) * n / 10, a.y + (b.y - a.y) * n / 10); await touch('touchEnd'); };
  const t = (await page.locator(`#srBox [data-id="${YARN}"]`).boundingBox())!, to = await tray(page);
  await swipe({ x: t.x + 28, y: t.y + 28 }, { x: to.x - 10, y: to.y + 18 });   // 差一點點也算
  await expect.poll(() => cellOf(page, YARN)).not.toBeUndefined(); await expect(page.locator('#srNear')).toBeVisible();
  await page.waitForFunction(() => { const t = (window as unknown as Win).__tray; return t?.items.length > 0 && t.items.every(i => t.rect(i)); }); await page.waitForTimeout(300);
  await swipe(await close(page, YARN), await close(page, YARN, seatIn(YARN, 11))); expect(await cellOf(page, YARN)).toBe(11);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.locator('#srBack').tap(); await expect(page.locator('#srNear')).toBeHidden();
});

for (const [t, tag] of [['12:00', '-d'], ['22:00', '']] as const) test(`首頁書桌下的收納箱 (${t}): 滑過去、鍵盤選到就掀開, 圖先載好; 點了到收納房間`, async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠和鍵盤');
  const got: string[] = []; page.on('requestfinished', r => { const m = r.url().match(/\/img\/room\/(?:x2\/)?(box[\w-]*)\.webp/); if (m) got.push(m[1]); });
  await page.addInitScript(() => sessionStorage.setItem('rm-intro', '1')); await page.goto('/?t=' + t);
  const spot = page.locator('.rm-hs[data-k="box"]'), open = () => page.evaluate(() => getComputedStyle(document.querySelector('.rm-box')!, '::after').opacity);
  await expect.poll(() => got).toEqual(expect.arrayContaining([`box${tag}`, `box-open${tag}`]));   // 晚上另外先載關燈的那一組
  expect(await open()).toBe('0');
  await spot.hover(); expect(await open()).toBe('1');
  await page.mouse.move(5, 5); await expect.poll(open).toBe('0');
  await page.keyboard.press('Tab'); await spot.focus(); await expect.poll(open).toBe('1');
  await spot.click(); await page.waitForURL(/\/gacha\/room\/$/);
});

/* ---------- 情景箱 ---------- */
const CAR = 'suisen-02', TRAIN = 'centi-03', INOKASHIRA = 'its-a-piece-of-cake-01', TORII = 'friday-kids-china-town-05', TOWN13: string[] = ROOM.town.home.map((h: [string]) => h[0]);
const model = (page: Page, id: string) => page.evaluate(id => { const i = (window as unknown as Win).__storage.town.items.find(i => i.id === id); return i && [i.x, i.y, i.k]; }, id);
/** 近看裡, 這一件 (在 (x, y) 的話) 的中心 */
const inTown = (page: Page, id: string, to?: [number, number]) => page.evaluate(([id, to]) => {
  const t = (window as unknown as Win).__town, T = (window as unknown as Win).__storage.town, i = T.items.find(i => i.id === id)!, c = { ...i, run: null }; if (to) { c.x = to[0]; c.y = to[1]; T.put(c); }
  const r = t.rect(c)!, v = document.getElementById('srTown')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 };
}, [id, to] as const);
const openTown = async (page: Page) => {
  const c = await page.evaluate(() => { const r = (window as unknown as Win).__storage.nearRect('town')!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; });
  await page.mouse.click(c.x, c.y); await expect(page.locator('#srTown')).toBeVisible(); await page.waitForFunction(() => { const t = (window as unknown as Win).__town; return t?.items.every(i => t.rect(i)); }); await settled(page, 'srTown'); await page.waitForTimeout(300);
};

test('情景箱的規則: 預設的位置都放得下; 怎麼拖怎麼轉都不重疊; 電車靠近軌道就落上去', () => {
  const T = new TownLayout(ROOM.town), all = new Set(TOWN13); let seed = 5; const rnd = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  expect(TOWN13).toHaveLength(13); T.fill(all, []); expect(T.items.map(i => [i.id, i.x, i.y, i.k])).toEqual(ROOM.town.home);
  for (let n = 0; n < 1500; n++) {
    const i = T.items[rnd(13)], was = { ...i };
    if (rnd(3)) { if (!T.move(i, rnd(160) / 2, rnd(80) / 2)) { Object.assign(i, was); T.put(i); } } else T.rotate(i, rnd(2) ? 1 : -1);
    expect(T.items.filter(o => !T.valid(o)).map(o => o.id), `第 ${n} 步`).toEqual([]);
  }
  const saved = T.items.map(i => [i.id, i.x, i.y, i.k]); T.fill(all, saved); expect(T.items.map(i => [i.id, i.x, i.y, i.k])).toEqual(saved);
  T.fill(new Set([TRAIN]), [[TRAIN, 10, 30, 0]]); const t = T.items[0]; expect(t.track).toBeNull();
  expect(T.move(t, 20, 22)).toBe(true); expect(t.track?.name).toBe('main'); expect(t.y + 2.3).toBeCloseTo(25.5);
  expect(T.move(t, 60, 24)).toBe(true); expect(t.x + 31.3).toBeLessThanOrEqual(78.2);   // 車止前面停住
  T.fill(all, [[CAR, 50, 1, 0], ['nope', 1, 1, 0], [TRAIN, 'x', 1, 0], null]); expect(T.items).toHaveLength(13); expect(T.items.filter(i => !T.valid(i))).toEqual([]);   // 預設的位置被占了: 找空位
});

test('情景箱: 有哪幾件就出現哪幾件, 不進收納箱; 近看點開才載; 拖了存得住', async ({ page, isMobile }) => {
  await flat(page);
  test.skip(isMobile, '手指的在下面');
  const got: string[] = []; page.on('request', r => { const m = r.url().match(/gacha\/room\/(town.*?)\.(webp|json)/); if (m) got.push(m[1]); });
  await own(page, [CAT]); await open(page); expect(await page.evaluate(() => (window as unknown as Win).__storage.layout.town)).toBe(false); expect(got).toEqual([]);
  await page.evaluate(ids => { localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries(ids.map(i => [i, 1])) })); localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items: [['hot-milk-04', 'top', 340, 20, 0]], town: [['glory-01', 5, 5, 0]] })); }, [CAT, MUG, CAR, TORII]);
  await page.reload(); await ready(page); await page.waitForLoadState('networkidle');
  expect([...new Set(got)]).toEqual(['town-iso']);
  expect((await page.evaluate(() => (window as unknown as Win).__storage.town.items.map(i => i.id))).sort()).toEqual([TORII, CAR].sort());
  await expect(page.locator('#srBox button')).toHaveCount(1);   // 只有貓: 小鎮的模型不在收納箱, 杯子在櫃頂
  const m = (await where(page, MUG))!; expect([m.on, m.x, m.y]).toEqual(['top', 340, 20]);
  await openTown(page); expect(got.filter(f => f.startsWith('town/') && !f.startsWith('town/turn')).sort()).toEqual(['town/back', 'town/front', 'town/' + TORII, 'town/scenery', 'town/shade', 'town/' + CAR, 'town/town'].sort());
  await drag(page, await inTown(page, CAR), await inTown(page, CAR, [60, 34])); const at = (await model(page, CAR))!; expect(Math.abs(at[0] - 60)).toBeLessThan(2);
  await drag(page, await inTown(page, CAR), await inTown(page, CAR, [30, 22])); expect(await model(page, CAR)).toEqual(at);   // 道床上放不下: 回原位
  const c = await inTown(page, CAR); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.waitForTimeout(400); await page.mouse.move(c.x + 40, c.y, { steps: 4 }); await page.mouse.up(); expect((await model(page, CAR))![2]).toBe(3);
  await look(page); const t = await inTown(page, CAR); await page.mouse.click(t.x, t.y); await expect(page.locator('#srDlg h2')).toHaveText('白色轎車'); await page.keyboard.press('Escape'); await expect(page.locator('#srDlg')).toBeHidden();
  const end = await model(page, CAR); await page.mouse.click(20, 300); await expect(page.locator('#srTown')).toBeHidden();
  await page.reload(); await ready(page); expect(await model(page, CAR)).toEqual(end);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('nishina-storage-room')!).town.find((r: string[]) => r[0] === 'glory-01'))).toEqual(['glory-01', 5, 5, 0]);   // 沒有抽到的紀錄留著
});

test('情景箱: 主線的電車自己開, 等柵欄放下; 關掉就停; 不要動畫的人看到的是停著的', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測');
  await own(page, [TRAIN, INOKASHIRA]); await open(page); await openTown(page); const side = await model(page, INOKASHIRA);
  await expect.poll(async () => (await model(page, TRAIN))![0], { timeout: 15000 }).toBeLessThan(45); expect(await model(page, INOKASHIRA)).toEqual(side);
  await page.keyboard.press('Escape'); const x = await model(page, TRAIN); await page.waitForTimeout(800); expect(await model(page, TRAIN)).toEqual(x);
  await page.emulateMedia({ reducedMotion: 'reduce' }); await openTown(page); await page.waitForTimeout(2500); expect(await model(page, TRAIN)).toEqual(x);
});

/** 電車和平交道現在的樣子 */
const cars = (page: Page) => page.evaluate(() => { const t = (window as unknown as Win).__town as unknown as { gate: { angle: number; lamp: string } }, T = (window as unknown as Win).__storage.town; return { ...t.gate, cars: Object.fromEntries(T.items.map(i => [i.id, { x: i.x, on: i.track?.name ?? null, go: !!i.run }])), bad: T.items.filter(i => !T.valid(i)).map(i => i.id) }; });

test('情景箱的電車: 拿離軌道就停, 放回去再開; 關在平交道上, 打開等柵欄放下才走', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); test.slow();
  await page.clock.install(); await own(page, [TRAIN, INOKASHIRA]); await open(page); await openTown(page);
  const up = (await cars(page)).angle;
  // 開到一半拿到馬路上
  await page.clock.runFor(10000); let n = await cars(page); expect(n.angle).toBe(0); expect(n.cars[TRAIN].go).toBe(true); expect(n.cars[TRAIN].x).toBeLessThan(46);
  await drag(page, await inTown(page, TRAIN), await inTown(page, TRAIN, [2, 31])); n = await cars(page); expect(n.cars[TRAIN]).toMatchObject({ on: null, go: false });
  const off = n.cars[TRAIN].x; await page.clock.runFor(12000); n = await cars(page); expect(n.cars[TRAIN].x).toBe(off); expect(n.lamp).toBe('off'); expect(n.angle).toBe(up);
  await drag(page, await inTown(page, TRAIN), await inTown(page, TRAIN, [46, 23.2])); expect((await cars(page)).cars[TRAIN].on).toBe('main');
  // 停在平交道上的時候關掉
  await page.clock.runFor(10000); n = await cars(page); expect(n.cars[TRAIN].go).toBe(true); expect(n.cars[TRAIN].x).toBeLessThan(44); expect(n.cars[TRAIN].x + 31.3).toBeGreaterThan(46.2);
  await page.locator('#srBack').click(); await expect(page.locator('#srTown')).toBeHidden(); const x = (await model(page, TRAIN))![0];
  await page.reload(); await ready(page); expect((await model(page, TRAIN))![0]).toBe(x);
  await openTown(page); await page.clock.runFor(3000); n = await cars(page); expect(n.cars[TRAIN].x).toBe(x); expect(n.lamp).not.toBe('off');
  await page.clock.runFor(25000); n = await cars(page); expect(n.cars[TRAIN].x).not.toBe(x); expect(n.bad).toEqual([]);
});

test('情景箱: 兩台電車都在主線時輪流開, 不相撞', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); test.slow();
  await page.clock.install(); await own(page, [TRAIN, INOKASHIRA]); await page.addInitScript(([a, b]) => localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items: [], town: [[a, 46.5, 23.2, 0], [b, 1.8, 23.3, 3]] })), [TRAIN, INOKASHIRA]);
  await open(page); await openTown(page);
  const seen: Record<string, Set<number>> = { [TRAIN]: new Set(), [INOKASHIRA]: new Set() };
  for (let k = 0; k < 16; k++) { await page.clock.runFor(2500); const n = await cars(page); expect(n.bad).toEqual([]); for (const id of [TRAIN, INOKASHIRA]) { expect(n.cars[id].on).toBe('main'); seen[id].add(n.cars[id].x); } }
  expect(seen[TRAIN].size).toBeGreaterThan(3); expect(seen[INOKASHIRA].size).toBeGreaterThan(3);
});

test('小鎮的車靠左開', () => {
  const home = Object.fromEntries((ROOM.town.home as [string, number, number, number][]).map(h => [h[0], h])), mid = 35.3, lane = (id: string) => home[id][2] + ROOM.town.turns[id][home[id][3]].fp[1] / 2;
  expect([home[CAR][3], lane(CAR) < mid]).toEqual([0, true]); expect([home['centi-02'][3], lane('centi-02') > mid]).toEqual([3, true]);   // 往右開的在裡面那一線, 往左開的在靠鏡頭那一線
  expect(home['slow-motion-02'][3]).toBe(2);   // 停在裡面那一側的旅行車, 車頭跟那一線同方向
});

const VASE = 'weekly-02', FULL = [[MUG, 'top', 220, 20, 0], [VASE, 'top', 309, 10, 0]];   // 擺在情景箱、收藏盤要站的地方
const shown = (page: Page) => page.evaluate(() => { const L = (window as unknown as Win).__storage.layout; return [L.tray, L.town]; });
const inBox = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#srBox button')].map(b => b.dataset.id!).sort());
const spots = async (page: Page) => [(await where(page, MUG))?.x, (await where(page, VASE))?.x];
/** 收納箱裡的一件; 情景箱 (在的話) 會站的地方 */
const thumbAt = async (page: Page, id: string) => { const b = (await page.locator(`#srBox [data-id="${id}"]`).boundingBox())!; return { x: b.x + 28, y: b.y + 28 }; };
const caseAt = (page: Page) => page.evaluate(() => { const s = (window as unknown as Win).__storage as unknown as { corner(x: number, y: number, z: number): [number, number]; onScreen(x: number, y: number, w: number, h: number): { x: number; y: number } }, r = s.onScreen(...s.corner(246, 25, 80), 0, 0), v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x, y: v.top + r.y }; });

test('櫃頂擺了東西, 收藏盤和情景箱先不出現; 自己把第一件拿出來才擺上去, 沒放進去就收回去', async ({ page, isMobile }) => {
  test.skip(isMobile, '手指的在下面');
  await own(page, [CAT, MUG, VASE, YARN, CAR, TORII], FULL); await open(page);
  for (let n = 0; n < 2; n++) { expect(await shown(page)).toEqual([false, false]); expect(await spots(page)).toEqual([220, 309]); expect(await inBox(page)).toEqual([CAT, YARN, CAR, TORII].sort()); await page.reload(); await ready(page); }
  await page.waitForTimeout(300); const v = (await page.locator('#srVp').boundingBox())!, floor = { x: v.x + v.width / 2, y: v.y + v.height * .8 };
  // 拿出來又放掉: 跟原來一樣
  for (const id of [YARN, CAR]) { await drag(page, await thumbAt(page, id), floor); expect(await shown(page), id).toEqual([false, false]); expect(await spots(page), id).toEqual([220, 309]); expect((await inBox(page)).length).toBe(4); }
  await drag(page, await thumbAt(page, CAR), await caseAt(page)); await expect(page.locator('#srTown')).toBeVisible();
  expect(await shown(page)).toEqual([false, true]); expect((await page.evaluate(() => (window as unknown as Win).__storage.town.items.map(i => i.id))).sort()).toEqual([CAR, TORII].sort()); expect(await inBox(page)).toEqual([CAT, YARN].sort());
  const [mug, vase] = await spots(page); expect(mug).not.toBe(220); expect(vase).toBe(309); await page.keyboard.press('Escape'); await expect(page.locator('#srTown')).toBeHidden();
  await page.locator(`#srBox [data-id="${YARN}"]`).click(); await expect(page.locator('#srNear')).toBeVisible(); expect(await cellOf(page, YARN)).toBe(0); const end = await spots(page); expect(end[1]).not.toBe(309); expect(end).not.toContain(undefined);
  await page.reload(); await ready(page); expect(await shown(page)).toEqual([true, true]); expect(await spots(page)).toEqual(end);
});

/** 收納箱裡: 收藏盤 5 件、情景箱 7 件、其他的全部 */
const sorted = (page: Page) => page.addInitScript(([tray, town]) => localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items: (tray as string[]).slice(5).map((id, n) => [id, 'tray', n, 0, 0]), boxed: (town as string[]).slice(0, 7) })), [Object.keys(THINGS).filter(i => THINGS[i].tray), TOWN13]);

test('收納箱分三塊: 收藏盤、情景箱、其他, 名字念得出屬於哪裡; 一件都沒有的那一塊不出現', async ({ page }) => {
  await own(page, [CAT, TORII, YARN, MUG, VASE, CAR, RING], FULL); await open(page);
  const list = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#srBox > div')].map(d => [d.className, ...[...d.children].map(b => b.ariaLabel!.split('，')[1] ?? '')]));
  expect(await list()).toEqual([['tray', '收藏盤', '收藏盤'], ['town', '情景箱', '情景箱'], ['', '']]);
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#srBox .town button')].map(b => b.dataset.id!).sort())).toEqual([CAR, TORII].sort());
  await page.evaluate(ids => localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries(ids.map(i => [i, 1])) })), [CAT, MUG, VASE, RING]); await page.reload(); await ready(page);
  expect((await list()).map(d => d[0])).not.toContain('town');
});

test('收納箱的三塊都是完整的長方形, 中間的縫一樣寬; 夠寬的時候兩個內盒並排, 上下的小物對齊', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, EVERY); await sorted(page); await open(page);
  for (const [width, height] of isMobile ? [[390, 844], [375, 667], [844, 390]] : [[2048, 1000], [1440, 800], [1280, 800], [1024, 768]]) {
    const name = `${width}×${height}`; await page.setViewportSize({ width, height }); await page.waitForTimeout(200);
    const [tray, town, rest] = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#srBox > div')].map(d => { const r = d.getBoundingClientRect(), all = [...d.children].map(b => b.getBoundingClientRect()); return { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width, h: r.height, cell: all[0].width, xs: [...new Set(all.map(b => Math.round(b.x)))].sort((a, b) => a - b), out: all.filter(b => b.left < r.left + 2.9 || b.top < r.top + 2.9 || b.right > r.right - 2.9 || b.bottom > r.bottom - 2.9).length }; }));
    for (const d of [tray, town]) { expect((d.w - 6) % d.cell, `${name} 的寬`).toBeCloseTo(0, 1); expect((d.h - 6) % 56, `${name} 的高`).toBeCloseTo(0, 1); }
    for (const d of [tray, town, rest]) expect(d.out, `${name} 超出自己那一塊`).toBe(0);
    const gap = (a: typeof tray, b: typeof tray) => Math.max(b.x - a.r, b.y - a.b); expect(gap(tray, town), `${name} 的縫`).toBeCloseTo(6, 1); expect(gap(town, rest), `${name} 的縫`).toBeCloseTo(6, 1);
    const edge = await page.evaluate(() => { const b = document.getElementById('srBox')!, o = b.getBoundingClientRect(), g = b.firstElementChild!.getBoundingClientRect(); return [g.y - o.y - 2, o.y + 2 + b.clientHeight - g.bottom]; }); expect(edge[0], `${name} 上面的縫`).toBeGreaterThan(5.9); if (isMobile && height > width) expect(edge[1], `${name} 上下一樣寬`).toBeCloseTo(edge[0], 0);
    if (width === 2048) { expect([town.y, town.h, town.w]).toEqual([tray.y, tray.h, tray.w]); expect(rest.xs).toEqual([...tray.xs, ...town.xs]); }
  }
});

test('收納箱: 近看情景箱的時候捲到玻璃那一塊, 回房間捲回原本的地方', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); if (!isMobile) await page.setViewportSize({ width: 1440, height: 800 }); await own(page, EVERY); await sorted(page); await open(page);
  const off = () => page.evaluate(() => { const b = document.getElementById('srBox')!, o = b.getBoundingClientRect(), g = b.querySelector('.town')!.getBoundingClientRect(); return [b.scrollLeft, b.scrollTop, Math.round(g.x - o.x), Math.round(g.y - o.y)]; }), was = await off();
  await openTown(page); const now = await off(); expect(now[2]).toBeLessThan(20); expect(now[3]).toBeLessThan(20); await page.locator('#srBack').click(); await expect(page.locator('#srTown')).toBeHidden(); expect(await off()).toEqual(was);
});

test('收納箱: 近看哪一個, 那一塊亮著; 拖的時候別的不動, 放手才重排', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠'); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width: 2048, height: 1000 }); await own(page, EVERY); await sorted(page); await open(page);
  const lit = () => page.evaluate(() => [...document.querySelectorAll('#srBox > div')].map(d => getComputedStyle(d).opacity)); expect(await lit()).toEqual(['1', '1', '1']);
  await openTown(page); expect(await lit()).toEqual(['0.4', '1', '0.4']); await page.keyboard.press('Escape'); await expect(page.locator('#srTown')).toBeHidden();
  await openTray(page); expect(await lit()).toEqual(['1', '0.4', '0.4']); await page.keyboard.press('Escape'); await expect(page.locator('#srNear')).toBeHidden(); expect(await lit()).toEqual(['1', '1', '1']);
  const where1 = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#srBox button')].slice(1, 20).map(b => { const r = b.getBoundingClientRect(); return [b.dataset.id, r.x, r.y].join(); })), was = await where1(), b = (await page.locator('#srBox button').first().boundingBox())!;
  await page.mouse.move(b.x + 28, b.y + 28); await page.mouse.down(); await page.mouse.move(b.x + 500, b.y - 300, { steps: 6 }); await expect(page.locator('#srGhost')).toBeVisible(); expect(await where1()).toEqual(was);
  await page.mouse.move(b.x + 28, b.y + 28, { steps: 6 }); await page.mouse.up(); await expect(page.locator('#srBox button:visible').first()).toBeVisible(); expect(await where1()).toEqual(was);
});

test('情景箱的小物: 拖回收納箱收起來, 重新整理還在收納箱, 再拖進去', async ({ page, isMobile }) => {
  test.skip(isMobile, '手指的在下面');
  const town = () => page.evaluate(() => (window as unknown as Win).__storage.town.items.map(i => i.id).sort()), stop = () => page.waitForTimeout(300);
  const mid = (id: string) => page.evaluate(id => { const t = (window as unknown as Win).__town, r = t.rect(t.items.find(i => i.id === id)!)!, v = document.getElementById('srTown')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, id);
  const drawn = (id: string) => page.waitForFunction(id => { const t = (window as unknown as Win).__town, i = t?.items.find(i => i.id === id); return !!i && !!t.rect(i); }, id);
  const near = async () => { if (await page.locator('#srTown').isHidden()) await page.locator('#srKeys [data-id="town"]').evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#srTown')).toBeVisible(); await stop(); };
  await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, [CAT, CAR, TORII]); await open(page); await near(); await drawn(CAR);
  expect(await inBox(page)).toEqual([CAT]); const box = (await page.locator('#srBox').boundingBox())!;
  await drag(page, await mid(CAR), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  expect(await town()).toEqual([TORII]); await expect(page.locator(`#srBox .town [data-id="${CAR}"]`)).toBeVisible();
  // 全部收起來, 空的箱子還在; 後來抽到的自己擺進去, 收起來的不會
  await page.locator(`#srTownKeys [data-id="${TORII}"]`).focus(); await page.keyboard.press('Delete'); expect(await town()).toEqual([]); await expect(page.locator(`#srBox [data-id="${TORII}"]`)).toBeFocused();
  await page.reload(); await ready(page); expect(await shown(page)).toEqual([false, true]); expect(await town()).toEqual([]); expect(await inBox(page)).toEqual([CAT, CAR, TORII].sort());
  await page.evaluate(id => { const k = 'nishina-gacha-objects', s = JSON.parse(localStorage.getItem(k)!); s.own[id] = 1; localStorage.setItem(k, JSON.stringify(s)); }, TRAIN);
  await page.reload(); await ready(page); expect(await town()).toEqual([TRAIN]);
  // 近看開著, 從收納箱拖進去; 放在外面的回收納箱。點一下也放得進去
  await near(); await drawn(TRAIN); const v = (await page.locator('#srTown').boundingBox())!;
  await drag(page, await thumbAt(page, CAR), { x: v.x + v.width - 8, y: v.y + 8 }); expect(await town()).toEqual([TRAIN]);
  await drag(page, await thumbAt(page, CAR), { x: v.x + v.width / 2, y: v.y + v.height / 2 }); expect(await town()).toEqual([CAR, TRAIN].sort()); const at = await page.evaluate(id => { const i = (window as unknown as Win).__storage.town.items.find(i => i.id === id)!; return [i.x, i.y, i.k]; }, CAR);
  await stop(); await page.locator(`#srBox [data-id="${TORII}"]`).click(); await expect.poll(town).toEqual([CAR, TORII, TRAIN].sort());
  await page.reload(); await ready(page); expect(await town()).toEqual([CAR, TORII, TRAIN].sort()); expect(await inBox(page)).toEqual([CAT]);
  expect(await page.evaluate(id => { const i = (window as unknown as Win).__storage.town.items.find(i => i.id === id)!; return [i.x, i.y, i.k]; }, CAR)).toEqual(at);
});

test('情景箱的小物: 十三件都在的時候, 大的收起來再隨手一放, 也回得去', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟桌機同一段'); const BIG = 'its-a-piece-of-cake-05';
  await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, TOWN13); await open(page); await page.locator('#srKeys [data-id="town"]').evaluate(b => (b as HTMLElement).click()); await page.waitForFunction(() => { const t = (window as unknown as Win).__town; return t?.items.length === 13 && t.items.every(i => t.rect(i)); }); await page.waitForTimeout(300);
  await page.locator(`#srTownKeys [data-id="${BIG}"]`).focus(); await page.keyboard.press('Delete'); expect(await inBox(page)).toEqual([BIG]); const v = (await page.locator('#srTown').boundingBox())!;
  await drag(page, await thumbAt(page, BIG), { x: v.x + v.width / 2, y: v.y + v.height / 2 });
  expect(await page.evaluate(() => { const T = (window as unknown as Win).__storage.town; return [T.items.length, T.items.filter(i => !T.valid(i)).length]; })).toEqual([13, 0]);
});

test('情景箱的小物: 手指拖回收納箱', async ({ page, isMobile }) => {
  test.skip(!isMobile, '滑鼠的在上面');
  await own(page, [CAT, CAR, TORII]); await open(page); await page.locator('#srKeys [data-id="town"]').evaluate(b => (b as HTMLElement).click()); await page.waitForFunction(id => { const t = (window as unknown as Win).__town, i = t?.items.find(i => i.id === id); return !!i && !!t.rect(i); }, CAR); await page.waitForTimeout(400);
  const a = await page.evaluate(id => { const t = (window as unknown as Win).__town, r = t.rect(t.items.find(i => i.id === id)!)!, v = document.getElementById('srTown')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, CAR), r = (await page.locator('#srBox').boundingBox())!, b = { x: r.x + 90, y: r.y + 30 };
  const cdp = await page.context().newCDPSession(page), touch = (type: string, x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', a.x, a.y); for (let n = 1; n <= 10; n++) await touch('touchMove', a.x + (b.x - a.x) * n / 10, a.y + (b.y - a.y) * n / 10); await touch('touchEnd');
  await expect(page.locator(`#srBox .town [data-id="${CAR}"]`)).toBeVisible(); expect(await page.evaluate(() => (window as unknown as Win).__storage.town.items.map(i => i.id))).toEqual([TORII]);
});

test('櫃頂擺了東西: 只用鍵盤也能把第一件模型放進情景箱', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤在桌機上測');
  await own(page, [MUG, CAR], [FULL[0]]); await open(page); await page.locator(`#srBox [data-id="${CAR}"]`).focus(); await page.keyboard.press('Enter');
  await expect(page.locator(`#srTownKeys [data-id="${CAR}"]`)).toBeFocused(); expect(await shown(page)).toEqual([false, true]);
});

test('櫃頂擺了東西: 手指把第一件模型拖到櫃頂', async ({ page, isMobile }) => {
  test.skip(!isMobile, '滑鼠的在上面');
  await own(page, [MUG, CAR], [FULL[0]]); await open(page); await page.waitForTimeout(500); const a = await thumbAt(page, CAR), b = await caseAt(page);
  const cdp = await page.context().newCDPSession(page), touch = (type: string, x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', a.x, a.y); for (let n = 1; n <= 10; n++) await touch('touchMove', a.x + (b.x - a.x) * n / 10, a.y + (b.y - a.y) * n / 10); await touch('touchEnd');
  await expect(page.locator('#srTown')).toBeVisible(); expect(await shown(page)).toEqual([false, true]); expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('點出來的東西看得到, 盡量不擋住別件', () => {
  const all = Object.keys(THINGS).filter(i => !['sideboard', 'tray', 'town'].includes(i) && !i.endsWith('-stand') && !THINGS[i].tray); let seed = 5, lost = 0, count = 0; const rnd = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  for (let n = 0; n < 40; n++) {
    const L = new RoomLayout(THINGS); L.tray = L.town = true;
    for (let m = 0; m < 12; m++) {
      const i: Item = { id: all[rnd(all.length)], on: 'floor', x: 0, y: 0, z: 0, k: 0 }; if (L.items.some(o => o.id === i.id) || !L.spot(i)) continue; L.add(i);
      if (i.on !== 'wall') expect(L.hidden(i, L.items.filter(o => o !== i)), `第 ${n} 間 ${i.id}`).toBeLessThan(.7);   // 剛拿出來的這一件
    }
    for (const i of L.items.filter(i => i.on !== 'wall')) { count++; if (L.hidden(i, L.items.filter(o => o !== i)) > .7) lost++; }
  }
  expect(lost / count).toBeLessThan(.05);   // 一米五以上的家具晚來, 難免擋到幾件小的
});

test('貓頭鷹和蠟燭都點出來: 兩件都看得到', async ({ page }) => {
  const OWL = 'cranberry-jam-01', CANDLE = 'darling-01'; await own(page, [OWL, CANDLE, YARN, CAR]); await open(page);
  for (const id of [OWL, CANDLE]) { await page.locator(`#srBox [data-id="${id}"]`).click(); await expect.poll(() => where(page, id)).toBeTruthy(); } await page.waitForTimeout(200);
  /** 拿掉這一件, 畫面上有幾成像素會變 */
  const seen = (id: string) => page.evaluate(id => {
    const s = (window as unknown as Win).__storage as unknown as { layout: { items: Item[] }; draw(): void; cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; body(i: Item): { im: HTMLImageElement; sx: number; sy: number; w: number; h: number } }, all = s.layout.items, it = all.find(i => i.id === id)!, b = s.body(it), get = () => s.ctx.getImageData(0, 0, s.cv.width, s.cv.height).data;
    const g = new OffscreenCanvas(b.w, b.h).getContext('2d')!; g.drawImage(b.im, b.sx, b.sy, b.w, b.h, 0, 0, b.w, b.h); const own = g.getImageData(0, 0, b.w, b.h).data.filter((v, n) => n % 4 === 3 && v > 128).length;
    s.draw(); const a = get(); s.layout.items = all.filter(i => i !== it); s.draw(); const c = get(); s.layout.items = all; s.draw(); let n = 0; for (let p = 0; p < a.length; p += 4) if (a[p] !== c[p] || a[p + 1] !== c[p + 1] || a[p + 2] !== c[p + 2]) n++; return n / own;
  }, id);
  for (const id of [OWL, CANDLE]) expect(await seen(id), id).toBeGreaterThan(.6);
});

test('拖東西的時候只重算手上那一件的影子: 跟整張重畫的一樣', async ({ page }) => {
  await own(page, EVERY.filter(i => THINGS[i] && !THINGS[i].tray), ROOMS[1]); await open(page); await page.waitForLoadState('networkidle');
  for (const view of ['iso', 'front']) {
    await page.click(`[data-view=${view}]`); await expect(page.locator(`[data-view=${view}]`)).toHaveAttribute('aria-pressed', 'true'); await page.waitForTimeout(200);
    const r = await page.evaluate(() => {
      const s = (window as unknown as Win).__storage as unknown as { layout: RoomLayout; draw(): void; cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D; held: unknown; still: { key: string } }, get = () => s.ctx.getImageData(0, 0, s.cv.width, s.cv.height).data; let most = 0, reused = 0, n = 0;
      for (const id of s.layout.items.map(i => i.id)) {
        const it = s.layout.items.find(i => i.id === id)!, was = s.layout.items.map(i => ({ ...i })); s.held = it; s.draw(); const key = s.still.key;
        s.layout.slide(it, it.x + 9, (it.on === 'wall' ? it.z : it.y) + 5); s.draw(); n++; if (key && key === s.still.key) reused++;
        const a = get(); s.held = null; s.draw(); const b = get(); for (let q = 0; q < a.length; q++) most = Math.max(most, Math.abs(a[q] - b[q])); s.layout.items = was;
      }
      s.draw(); return { most, reused, n };
    });
    expect(r.most, view).toBeLessThanOrEqual(1); expect(r.reused, view).toBe(r.n); expect(r.n).toBeGreaterThan(15);
  }
});

test('手機的收納箱: 扭蛋的連結一行、在中間; 東西少的時候橫著排', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手機的版面');
  await open(page); const a = (await page.locator('#srBox a').boundingBox())!, b = (await page.locator('#srBox').boundingBox())!; expect(a.height).toBeLessThan(60); expect(Math.abs(a.x + a.width / 2 - b.x - b.width / 2)).toBeLessThan(6); expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThan(6);
  await page.evaluate(ids => localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries(ids.map(i => [i, 1])) })), [CAT, MUG, CLOCK]); await page.reload(); await ready(page); await page.waitForTimeout(200);
  expect(new Set(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#srBox button')].map(b => b.offsetTop))).size).toBe(1);
  await page.evaluate(ids => localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries(ids.map(i => [i, 1])) })), EVERY); await open(page); await page.waitForTimeout(200); expect(await page.evaluate(() => { const b = document.getElementById('srBox')!; return [b.scrollWidth > b.clientWidth, b.scrollHeight > b.clientHeight]; })).toEqual([true, false]);
});

test('收納箱空了就放扭蛋的連結: 只抽到街景模型、東西都擺出去了', async ({ page }) => {
  await own(page, [CAR]); await open(page); await expect(page.locator('#srBox a')).toHaveAttribute('href', '/gacha/'); await expect(page.locator('#srBox button')).toHaveCount(0);
  await page.evaluate(ids => localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries(ids.map(i => [i, 1])) })), [CAR, CAT]); await page.reload(); await ready(page);
  await expect(page.locator('#srBox button')).toHaveCount(1); await expect(page.locator('#srBox a')).toHaveCount(0);
  await page.locator('#srBox button').click(); await expect(page.locator('#srBox button')).toHaveCount(0); await expect(page.locator('#srBox a')).toBeVisible(); expect(await where(page, CAT)).toBeTruthy();
});

test('情景箱拖模型: 影子在會落下的地方, 放不下就沒有; 房間裡按住的東西抬起來', async ({ page, isMobile }) => {
  await flat(page);
  test.skip(isMobile, '滑鼠的操作');
  await own(page, [MUG, CAR, CAT], [[CAT, 'floor', 150, 200, 0]]); await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page); await page.waitForTimeout(400);
  const c = await at(page, CAT), top = () => page.evaluate(id => { const s = (window as unknown as Win).__storage as unknown as { stack: { it: Item | null; y: number }[]; zoom: { s: number } }; return s.stack.find(e => e.it?.id === id)!.y * s.zoom.s; }, CAT);
  const y = await top(); await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.waitForTimeout(400); expect(y - await top()).toBeGreaterThan(5); await page.mouse.move(c.x + 10, c.y); await page.mouse.up(); await page.waitForTimeout(100); expect(await top()).toBe(y);
  await openTown(page);
  /** 手上這一件佔地的正中間有沒有影子 */
  const dark = () => page.evaluate(id => { const t = (window as unknown as Win).__town as unknown as { shadow: CanvasRenderingContext2D; near: { at: [number, number] }; height(i: unknown): number; items: { id: string; box: number[] }[] }, i = t.items.find(i => i.id === id)!, [x0, y0, x1, y1] = i.box, X = 12 + (x0 + x1) * 6, Y = 12 + (y0 + y1) * 6; return t.shadow.getImageData(Math.round(X - Y + t.near.at[0]), Math.round((X + Y) / 2 - t.height(i) + t.near.at[1]), 1, 1).data[3] > 0; }, CAR);
  const a = await inTown(page, CAR), good = await inTown(page, CAR, [60, 34]), bad = await inTown(page, CAR, [30, 22]); await page.evaluate(id => { const T = (window as unknown as Win).__storage.town; T.put(T.items.find(i => i.id === id)!); }, CAR);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(good.x, good.y, { steps: 6 }); await page.waitForTimeout(80); expect(await dark()).toBe(true);
  await page.mouse.move(bad.x, bad.y, { steps: 6 }); await page.waitForTimeout(80); expect(await dark()).toBe(false); await page.mouse.up();
});

test('櫃頂後來多了情景箱、收藏盤: 只挪擋到的, 地上和桌上的都在原位', () => {
  const rows = (L: RoomLayout) => L.items.map(i => [i.id, ...L.spotOf(i), i.k] as Row), lay = (list: Row[], more: boolean) => { const L = new RoomLayout(THINGS); L.tray = L.town = more; const left = L.lay(list); return { L, left }; };
  const seen: Row[] = [['tsukushi-01', 'top', 200, 10, 0], ['weekly-02', 'top', 309, 10, 0], ['heavy-smoke-02', 'top', 214, 26, 0], ['u-plus-01', 'floor', 129, 161, 0]];
  const a = lay(seen, true); expect(a.left).toEqual([]); expect(rows(a.L)).toContainEqual(seen[3]);
  const all = Object.keys(THINGS).filter(i => !['sideboard', 'tray', 'town'].includes(i) && !i.endsWith('-stand') && !THINGS[i].tray); let seed = 11, moved = 0; const rnd = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  for (let n = 0; n < 150; n++) {
    const L = new RoomLayout(THINGS); for (let m = 0; m < 14; m++) { const id = all[rnd(all.length)], i: Item = { id, on: 'floor', x: 0, y: 0, z: 0, k: rnd(4) }; if (!L.items.some(o => o.id === id) && (L.put(i, 'top', 190 + rnd(150), rnd(40), 20) || L.spot(i))) L.add(i); }
    const was = rows(L).sort((p, q) => +(q[0] === TABLE) - +(p[0] === TABLE)), { L: M, left } = lay(was, true), now = rows(M);
    for (const r of was) if (r[1] !== 'top') expect(now, `第 ${n} 間`).toContainEqual(r);
    expect(left.filter(r => r[1] !== 'top')).toEqual([]); moved += now.filter(r => !was.some(o => String(o) === String(r))).length;
  }
  expect(moved).toBeGreaterThan(50);
});

test('小鎮排過之後抽到大的: 有空位才自己擺進去, 別的不動; 從收納箱放的時候只挪擋到的那幾件', () => {
  for (const big of ['haru-ichiban-01', 'its-a-piece-of-cake-05', 'nekoze-05', INOKASHIRA]) for (const drags of [3, 8]) for (let n = 1; n <= 12; n++) {
    const T = new TownLayout(ROOM.town), all = new Set(TOWN13); let seed = n * 977; const rnd = (n: number) => (seed = seed * 48271 % 2147483647) % n;
    T.fill(new Set(TOWN13.filter(i => i !== big)), []); for (let m = 0; m < drags; m++) for (let t = 0; t < 40; t++) { const i = T.items[rnd(12)], was = { ...i }; if (T.move(i, rnd(160) / 2, rnd(80) / 2)) break; Object.assign(i, was); T.put(i); }
    const was = new Map(T.items.map(i => [i.id, { ...i }])); T.fill(all, T.items.map(i => [i.id, i.x, i.y, i.k]));
    const name = `${big} ${drags} ${n}`; for (const [id, o] of was) { const i = T.items.find(i => i.id === id)!; expect([i.x, i.y, i.k], `${name}: ${id}`).toEqual([o.x, o.y, o.k]); }
    if (!T.items.some(i => i.id === big)) expect(T.join(T.spare(big)), name).toBe(true);
    expect(T.items, name).toHaveLength(13); expect(T.items.filter(i => !T.valid(i)), name).toEqual([]);
    const b = T.items.find(i => i.id === big)!.box, over = (c: number[]) => b[0] < c[2] - 1e-6 && c[0] < b[2] - 1e-6 && b[1] < c[3] - 1e-6 && c[1] < b[3] - 1e-6;
    for (const i of T.items) { const o = was.get(i.id); if (o && !over(o.box)) expect([i.x, i.y, i.k], `${name}: ${i.id}`).toEqual([o.x, o.y, o.k]); }
  }
});

test('兩個分頁, 這邊開著情景箱、手上拿著模型: 另一頁剛擺的和這邊剛拖的都留著', async ({ page, context, isMobile }) => {
  test.skip(isMobile, '滑鼠的操作');
  await own(page, [CAT, CAR, TRAIN], [[CAT, 'floor', 100, 200, 0]]); await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page);
  const two = await context.newPage(); await two.goto('/gacha/room/?t=12:00'); await ready(two);
  const other = (x: number) => two.evaluate(([id, x]) => { const r = (window as unknown as Win).__storage, i = r.layout.items.find(i => i.id === id)!; r.layout.hop(i, x as number, 200); (r as unknown as { on: { changed(i: Item): void } }).on.changed(i); }, [CAT, x] as const);
  const cat = async (x: number) => { for (const p of [page, two]) await expect.poll(async () => (await where(p, CAT))?.x).toBe(x); expect(await page.evaluate(id => JSON.parse(localStorage.getItem('nishina-storage-room')!).items.find((r: string[]) => r[0] === id)[2], CAT)).toBe(x); };
  const hold = async (to: [number, number]) => { const a = await inTown(page, CAR), b = await inTown(page, CAR, to); await page.evaluate(id => { const T = (window as unknown as Win).__storage.town; T.put(T.items.find(i => i.id === id)!); }, CAR); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); };
  const near = (x: number) => async () => Math.abs((await model(page, CAR))![0] - x) < 2;
  await openTown(page);
  // 拿著的時候電車到站 (會存檔), 再正常放手
  await hold([60, 34]); await other(160); await page.waitForTimeout(150); await page.evaluate(() => (window as unknown as { __town: { on: { save(): void } } }).__town.on.save()); await page.mouse.up();
  await cat(160); expect(await near(60)()).toBe(true); await expect.poll(async () => (await model(two, CAR))![0]).toBe((await model(page, CAR))![0]);
  // 拿著的時候按 Esc 回房間
  await hold([24, 34]); await other(220); await page.waitForTimeout(150); await page.keyboard.press('Escape'); await page.mouse.up(); await expect(page.locator('#srTown')).toBeHidden();
  await cat(220); expect(await near(24)()).toBe(true);
  // 正在開的車不跳回去
  await page.emulateMedia({ reducedMotion: 'no-preference' }); await openTown(page); await expect.poll(async () => (await model(page, TRAIN))![0], { timeout: 15000 }).toBeLessThan(44);
  const x = (await model(page, TRAIN))![0]; await other(100); await cat(100); expect((await model(page, TRAIN))![0]).toBeLessThanOrEqual(x);
});

test('收藏盤還在載就拖、拖到一半按 Esc、載失敗: 手上看得到, 東西還在收納箱, 不關掉別的近看', async ({ page, isMobile }) => {
  await flat(page);
  test.skip(isMobile, '滑鼠的操作');
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); let go: (ok: boolean) => void = () => {};
  await page.route('**/room/tray/tray.json', async r => { if (await new Promise<boolean>(f => { go = f; })) await r.continue(); else await r.abort(); });
  await own(page, ['mashiro-04', CAR]); await open(page); const one = page.locator(`#srBox [data-id="mashiro-04"]`), open1 = async (kind: NearKind) => { const c = await page.evaluate(k => { const r = (window as unknown as Win).__storage.nearRect(k)!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, kind); await page.mouse.click(c.x, c.y); };
  const pull = async () => { const b = (await one.boundingBox())!; await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(700, 400, { steps: 6 }); };
  await open1('tray'); await expect(page.locator('#srNear')).toBeVisible(); await pull(); await expect(page.locator('#srGhost')).toBeVisible();
  await page.keyboard.press('Escape'); await page.mouse.up(); await expect(page.locator('#srNear')).toBeHidden(); await expect(page.locator('#srGhost')).toBeHidden(); await expect(one).toHaveCSS('visibility', 'visible');
  await openTown(page); go(false); await page.waitForTimeout(300); await expect(page.locator('#srTown')).toBeVisible(); await page.keyboard.press('Escape');
  await open1('tray'); await page.waitForTimeout(200); go(true); await page.waitForFunction(() => { const c = document.getElementById('srNearCv') as HTMLCanvasElement; return c.width > 400; }); await pull(); await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(one).toHaveCSS('visibility', 'visible'); expect(errors).toEqual([]);
});

test('情景箱: 車不能停在人身上', () => {
  const T = new TownLayout(ROOM.town), people = T.fixed.filter(f => f.kind === 'person'); expect(people.length).toBeGreaterThan(0);
  for (const id of TOWN13) { T.fill(new Set([id]), []); const i = T.items[0]; for (const p of people) for (const k of [0, 1, 2, 3]) if (ROOM.town.turns[id][k]) { i.k = k; const [w, d] = T.turn(i).fp; if (T.move(i, p.box[0] - w / 2, p.box[1] - d / 2)) expect(i.box[0] < p.box[2] - 1e-6 && p.box[0] < i.box[2] - 1e-6 && i.box[1] < p.box[3] - 1e-6 && p.box[1] < i.box[3] - 1e-6, `${id} ${k}`).toBe(false); } }
  const [x, y] = [people[1].box[0] - 3, people[1].box[1] - 1]; T.fill(new Set([CAR]), [[CAR, x, y, 0]]); expect(T.valid(T.items[0])).toBe(true); expect(Math.hypot(T.items[0].x - x, T.items[0].y - y)).toBeLessThan(14);   // 以前停在人身上的: 挪到旁邊
});

test('收藏盤: 點戒指中間的洞就是戒指', async ({ page }) => {
  const ring = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects.find((o: { id: string }) => o.id === 'darling-03').name;
  const small = Object.keys(THINGS).filter(i => THINGS[i].tray); await own(page, small); await page.addInitScript(l => localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items: l.map((i: string) => [i, 'tray', -1, 0, 0]) })), small); await open(page, '', false); await openTray(page);
  const at = await page.evaluate(() => { const t = (window as unknown as Win).__tray, r = t.rect(t.items.find(i => i.id === 'darling-03')!)!, v = document.getElementById('srNear')!.getBoundingClientRect(); return { x: v.left + r.x, y: v.top + r.y, w: r.w, h: r.h }; });
  for (const [u, v] of [[.5, .35], [.45, .45], [.55, .4]]) { await page.mouse.click(at.x + at.w * u, at.y + at.h * v); await expect(page.locator('#srDlg')).toBeVisible(); await expect(page.locator('#srDlg h2')).toHaveText(ring); await page.keyboard.press('Escape'); await expect(page.locator('#srDlg')).toBeHidden(); }
});

for (const on of ['房間', '情景箱', '收藏盤']) test(`兩指放大 (${on}): 第二指碰到就放回原位, 換成那裡自己放大縮小, 整頁不放大`, async ({ page, isMobile }) => {
  test.skip(!isMobile, '手指'); const LIGHTER = 'mashiro-04';
  await own(page, [CAT, CAR, LIGHTER], [[CAT, 'floor', 60, 200, 0], [LIGHTER, 'tray', 1, 0, 0]]); await open(page); await page.waitForTimeout(500);
  const cdp = await page.context().newCDPSession(page), touch = (type: string, ...p: number[][]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: p.map(([x, y], id) => ({ x, y, id })) });
  const state = () => page.evaluate(() => { const r = (window as unknown as Win).__storage; return JSON.stringify([r.layout.items.map(i => [i.id, ...r.layout.spotOf(i), i.k]).sort(), r.town.items.map(i => [i.id, i.x, i.y, i.k])]); });
  const pinch = async (c: { x: number; y: number }) => {
    const zoom = () => page.evaluate(on => { const w = window as unknown as Win; return (on === '房間' ? w.__storage : on === '情景箱' ? w.__town : w.__tray).zoom.s; }, on), all = await zoom(), was = await state(); await touch('touchStart', [c.x, c.y]); for (let n = 1; n <= 4; n++) await touch('touchMove', [c.x - n * 5, c.y - n * 4]); const a = [c.x - 20, c.y - 16], b = [c.x + 30, c.y + 30];
    await touch('touchStart', a, b); for (let n = 1; n <= 8; n++) await touch('touchMove', [a[0] - n * 5, a[1] - n * 5], [b[0] + n * 8, b[1] + n * 8]); const big = await zoom();
    for (let n = 7; n >= 0; n--) await touch('touchMove', [a[0] - n * 5, a[1] - n * 5], [b[0] + n * 8, b[1] + n * 8]); for (let n = 1; n <= 4; n++) await touch('touchMove', [a[0] + n * 4, a[1] + n * 4], [b[0] - n * 4, b[1] - n * 4]); await touch('touchEnd'); await page.waitForTimeout(200);
    expect(await state()).toBe(was); expect(big).toBeGreaterThan(all * 1.1); expect(await zoom()).toBeCloseTo(all, 5); expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  };
  if (on === '房間') await pinch(await at(page, CAT));
  else if (on === '情景箱') { await openTown(page); await pinch(await inTown(page, CAR)); }
  else { await openTray(page); await pinch(await page.evaluate(() => { const t = (window as unknown as Win).__tray, r = t.rect(t.items[0])!, v = document.getElementById('srNear')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; })); }
});

test('近看: 按上一頁回房間, 再按才離開; 關掉再按上一頁不會多按一次; 收藏盤的東西排前面', async ({ page, isMobile }) => {
  await own(page, [CAT, MUG, CLOCK, 'clover-01', 'mashiro-04', CAR]); await page.goto('/gacha/'); await open(page); const near = page.locator('#srNear'), town = page.locator('#srTown');
  const first = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#srBox button')].map(b => ({ b, r: b.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)[0].b.dataset.id); expect(await first()).toBe('mashiro-04');
  await openTray(page); expect(await first()).toBe('mashiro-04'); await page.goBack(); await expect(near).toBeHidden(); expect(new URL(page.url()).pathname).toBe('/gacha/room/');
  await openTown(page); if (isMobile) await page.locator('#srBack').tap(); else await page.keyboard.press('Escape'); await expect(town).toBeHidden(); await page.waitForTimeout(200);
  await page.goBack(); await page.waitForURL(/\/gacha\/$/);
});

test('近看: 小卡開著按上一頁先關小卡; 近看時重新整理, 按一次上一頁就離開', async ({ page }) => {
  await own(page, [CAT, 'mashiro-04'], [['mashiro-04', 'tray', 2, 0, 0]]); await page.goto('/gacha/'); await open(page, '', false); const near = page.locator('#srNear'), dlg = page.locator('#srDlg');
  await openTray(page); const c = await close(page, 'mashiro-04'); await page.mouse.click(c.x, c.y); await expect(dlg).toBeVisible();
  await page.evaluate(() => history.back()); await expect(dlg).toBeHidden(); await expect(near).toBeVisible();
  await page.evaluate(() => history.back()); await expect(near).toBeHidden(); expect(new URL(page.url()).pathname).toBe('/gacha/room/');
  await openTray(page); await page.reload(); await ready(page, false); await expect.poll(() => page.evaluate(() => history.state?.near ?? null)).toBeNull();
  await page.evaluate(() => history.back()); await page.waitForURL(/\/gacha\/$/);
});

test('小卡: 怎麼關都只退自己那一步; 按上一頁一次關一層, 不在這時候補紀錄 (Chrome 會跳過)', async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as { added: number }, push = history.pushState.bind(history); w.added = 0; let busy = false; addEventListener('popstate', () => { busy = true; setTimeout(() => { busy = false; }, 100); }, true); history.pushState = (...a) => { if (busy) w.added++; push(...a); }; });
  await own(page, [CAT, 'mashiro-04'], [['mashiro-04', 'tray', 2, 0, 0], [CAT, 'floor', 150, 200, 0]]); await page.goto('/gacha/'); await open(page, '', false); await page.waitForTimeout(500); const near = page.locator('#srNear'), dlg = page.locator('#srDlg');
  const depth = () => page.evaluate(() => history.state?.depth ?? 0), back = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(200); };
  const card = async (inTray: boolean) => { const c = inTray ? await close(page, 'mashiro-04') : await at(page, CAT); await page.mouse.click(c.x, c.y); await expect(dlg).toBeVisible(); await expect.poll(depth).toBe(inTray ? 2 : 1); };
  for (const inTray of [false, true]) {
    if (inTray) await openTray(page);
    for (const how of ['x', 'esc', 'beside', 'back']) {
      await card(inTray); if (how === 'x') await page.locator('#srDlg .sh-x').click(); else if (how === 'esc') await page.keyboard.press('Escape'); else if (how === 'beside') await page.mouse.click(4, 300); else await back();
      await expect(dlg, how).toBeHidden(); await expect.poll(depth, how).toBe(+inTray); expect(await near.isVisible(), how).toBe(inTray); await page.waitForTimeout(250);
    }
  }
  await card(true); await back(); await expect(dlg).toBeHidden(); await back(); await expect(near).toBeHidden(); expect(await page.evaluate(() => (window as unknown as { added: number }).added)).toBe(0);
  await openTray(page); await card(true); await page.reload(); await ready(page, false); await expect.poll(depth).toBe(0);   // 兩層都開著重新整理
  await openTray(page); await card(true); await page.evaluate(() => { document.querySelector<HTMLElement>('#srDlg .sh-x')!.click(); document.getElementById('srBack')!.click(); }); await expect(near).toBeHidden(); await expect.poll(depth).toBe(0); await page.waitForTimeout(300); expect(new URL(page.url()).pathname).toBe('/gacha/room/');   // 連著關兩層, 不會多退
  await page.evaluate(() => history.back()); await page.waitForURL(/\/gacha\/$/);
});

test('桌機放大後畫到視窗邊, 沒有左右捲; 橫的手機小卡的字看得到', async ({ page, isMobile }) => {
  await own(page, [CAT], [[CAT, 'floor', 150, 200, 0]]); if (isMobile) await page.setViewportSize({ width: 844, height: 390 }); await open(page, '', false); await page.waitForTimeout(400);
  if (isMobile) { await page.evaluate(() => document.querySelector<HTMLElement>('#srKeys button:last-child')!.click()); await expect(page.locator('#srDlg')).toBeVisible(); await page.waitForTimeout(300); expect(await page.evaluate(() => { const d = document.getElementById('srDlg')!; return d.scrollHeight - d.clientHeight; })).toBeLessThanOrEqual(1); return; }
  const v = (await page.locator('#srVp').boundingBox())!; expect([v.x, v.x + v.width]).toEqual([0, await page.evaluate(() => document.documentElement.clientWidth)]);
  for (let n = 0; n < 3; n++) await page.evaluate(() => document.getElementById('srIn')!.click()); expect(await page.evaluate(() => { scrollTo(50, 0); return [scrollX, document.documentElement.scrollWidth - document.documentElement.clientWidth]; })).toEqual([0, 0]);
});

test('小卡: 打開時不框住關閉鈕, Tab 才到; 第一次用鍵盤放進收藏盤, 框在那一件上', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機'); await own(page, [CAT, 'mashiro-04'], [[CAT, 'floor', 60, 200, 0]]); await open(page, '', false); await page.waitForTimeout(400);
  const c = await at(page, CAT), x = page.locator('#srDlg .x'); await page.mouse.click(c.x, c.y); await expect(page.locator('#srDlg')).toBeVisible(); await expect(x).not.toBeFocused(); await page.keyboard.press('Tab'); await expect(x).toBeFocused(); await page.keyboard.press('Escape');
  await page.route('**/room/tray/mashiro-04.webp*', async r => { await new Promise(f => setTimeout(f, 700)); await r.continue(); }); await arrange(page);
  await page.locator('#srBox [data-id="mashiro-04"]').focus(); await page.keyboard.press('Enter'); const key = page.locator('#srNearKeys [data-id="mashiro-04"]'); await expect(key).toBeFocused();
  await expect.poll(() => page.evaluate(() => { const t = (window as unknown as Win).__tray, r = t.rect(t.items[0]), b = document.querySelector('#srNearKeys [data-id="mashiro-04"]') as HTMLElement; return !!r && Math.abs(b.offsetLeft - r.x) < 2 && Math.abs(b.offsetTop - r.y) < 2 && r.x > 50; })).toBe(true);
});

test('放大到圖蓋住右上角時按鈕墊底色; 重新整理停在最上面', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機'); await own(page, [CAT, 'mashiro-04']); await open(page); const bar = page.locator('#srBar'), press = (id: string) => page.evaluate(id => document.getElementById(id)!.click(), id); await expect(bar).not.toHaveClass(/back/);
  for (const near of [false, true]) { if (near) { await openTray(page); await expect(bar).not.toHaveClass(/back/); } for (let n = 0; n < 4; n++) await press('srIn'); await expect(bar).toHaveClass(/back/); for (let n = 0; n < 8; n++) await press('srOut'); await expect(bar).not.toHaveClass(/back/); }
  for (let n = 0; n < 3; n++) { await page.reload(); await page.waitForTimeout(900); expect(await page.evaluate(() => scrollY)).toBe(0); }
});

test('擺滿的房間: 照存的樣子出現; 再拿一件出來, 別的都沒動, 存起來', async ({ page }) => {
  const spots = () => page.evaluate(() => { const L = (window as unknown as Win).__storage.layout; return L.items.map(i => [i.id, ...L.spotOf(i), i.k] as unknown[]); }), flat = (l: unknown[][]) => l.map(r => r[1] === 'wall' ? [r[0], r[1], r[2], r[4]] : r).sort();   // 掛著的, 高度由掛勾決定
  await own(page, EVERY.filter(i => THINGS[i] && !THINGS[i].tray)); await page.goto('/offline.html');
  for (const [n, want] of ROOMS.entries()) {
    await page.evaluate(items => localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, view: 'iso', items })), want); await open(page); expect(flat(await spots()), `第 ${n + 1} 組`).toEqual(flat(want)); const was = await spots();
    await page.locator('#srBox button:not(.soon)').first().focus(); await page.keyboard.press('Enter'); await expect.poll(async () => (await spots()).length).toBe(want.length + 1);
    const now = await spots(), ids = new Set(want.map(r => r[0])); expect(now.filter(r => ids.has(r[0])).sort()).toEqual(was.sort()); await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('nishina-storage-room')!).items.length)).toBe(want.length + 1);
  }
});

test('網址加 own=all、room=all 沒有用: 沒抽過的人還是空的房間', async ({ page }) => {
  await open(page, '?own=all&room=all', false); expect(await page.evaluate(() => (window as unknown as Win).__storage.layout.items.length)).toBe(0); await expect(page.locator('#srBox button')).toHaveCount(0); await expect(page.locator('#srBox a')).toBeVisible(); expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('nishina-storage')))).toEqual([]);
});

test('情景箱只用鍵盤: 打開、移動、轉、回房間', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤在桌機上測');
  await own(page, [CAR, MUG]); await open(page); const spot = page.locator('#srKeys [data-id="town"]'); await expect(spot).toHaveAttribute('aria-label', '情景箱');
  await spot.focus(); await page.keyboard.press('Enter'); const key = page.locator(`#srTownKeys [data-id="${CAR}"]`); await expect(key).toBeFocused();
  const a = (await model(page, CAR))!; await page.keyboard.press('ArrowRight'); expect((await model(page, CAR))![0]).toBe(a[0] + 2); await page.keyboard.press('r'); expect((await model(page, CAR))![2]).toBe(1);
  await page.keyboard.press('Escape'); await expect(page.locator('#srTown')).toBeHidden(); await expect(spot).toBeFocused();
});

test('情景箱用手指: 點開、拖、按房間回去', async ({ page, isMobile }) => {
  test.skip(!isMobile, '桌機的在上面');
  await own(page, TOWN13); await open(page); await page.waitForTimeout(500); await openTown(page);
  const cdp = await page.context().newCDPSession(page), touch = (type: string, x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const a = await inTown(page, CAR), b = await inTown(page, CAR, [60, 35]); await touch('touchStart', a.x, a.y); for (let n = 1; n <= 10; n++) await touch('touchMove', a.x + (b.x - a.x) * n / 10, a.y + (b.y - a.y) * n / 10); await touch('touchEnd');
  expect(Math.abs((await model(page, CAR))![0] - 60)).toBeLessThan(4); expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.locator('#srBack').tap(); await expect(page.locator('#srTown')).toBeHidden();
});

/* ---------- 觀賞、布置 ---------- */
const LAMP = 'yonagi-02', WAGON = 'slow-motion-02';
/** 房間、收藏盤、小鎮現在的擺法 */
const all = (page: Page) => page.evaluate(() => { const r = (window as unknown as Win).__storage; return JSON.stringify([r.layout.items.map(i => [i.id, ...r.layout.spotOf(i), i.k]), r.town.items.map(i => [i.id, i.x, i.y, i.k])]); });
const SET: unknown[] = [[CAT, 'floor', 150, 180, 0], [CLOCK, 'wall', 60, 110, 0], ['mashiro-04', 'tray', 2, 0, 0]], SETS = [CAT, CLOCK, MUG, 'mashiro-04', WAGON];
/** 三個地方各一件: 怎麼打開、它在哪裡 */
const PLACES: [string, (page: Page) => Promise<unknown>, (page: Page) => Promise<{ x: number; y: number }>][] = [['房間', async () => {}, p => at(p, CAT)], ['收藏盤', p => openTray(p), p => close(p, 'mashiro-04')], ['情景箱', p => openTown(p), p => inTown(p, WAGON)]];

for (const [name, go, spot] of PLACES) test(`觀賞 (${name}): 拖不動小物、按住也不轉它, 點一下看出處; 打開收納箱才能布置`, async ({ page, isMobile }) => {
  test.skip(isMobile, '手指的在下面'); await page.emulateMedia({ reducedMotion: 'reduce' });
  await own(page, SETS, SET); await open(page, '', false); await expect(page.locator('#srBox')).toBeHidden(); await expect(lid(page)).toHaveAttribute('aria-expanded', 'false'); await go(page);
  const was = await all(page), dlg = page.locator('#srDlg');
  let c = await spot(page); await drag(page, c, { x: c.x + 90, y: c.y + 30 }); expect(await all(page)).toBe(was); await expect(dlg).toBeHidden();
  await still(page); c = await spot(page);      // 近看拖的是整個箱子, 轉到別的角度了
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.waitForTimeout(400); await page.mouse.move(c.x + 60, c.y, { steps: 4 }); await expect(page.locator(name === '房間' ? '.sr-vp.holding, .sr-vp.panning' : '.sr-vp.holding')).toHaveCount(0); await page.mouse.up(); expect(await all(page)).toBe(was); await expect(dlg).toBeHidden();
  await still(page); c = await spot(page); await page.mouse.click(c.x, c.y); await expect(dlg).toBeVisible(); await page.keyboard.press('Escape'); await expect(dlg).toBeHidden(); expect(await all(page)).toBe(was);
  await lid(page).click(); await expect(page.locator('#srBox')).toBeVisible(); await expect(page.locator('#sr.edit')).toBeVisible();
  await page.mouse.click(c.x, c.y); await page.waitForTimeout(100); await expect(dlg).toBeHidden(); if (name !== '收藏盤') expect(await all(page)).not.toBe(was);   // 收藏盤上的還沒有別的方向
  await lid(page).click(); await expect(page.locator('#srBox')).toBeHidden(); await page.mouse.click(c.x, c.y); await expect(dlg).toBeVisible();
});

test('一件都沒擺就是打開的, 擺了下次進來是蓋著的; Esc 一次關一層', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤'); await own(page, SETS); await open(page, '', false); await expect(page.locator('#srBox')).toBeVisible(); await arrange(page);
  await page.locator(`#srBox [data-id="${CAT}"]`).click(); await expect.poll(() => where(page, CAT)).toBeTruthy(); await page.reload(); await ready(page, false); await expect(page.locator('#srBox')).toBeHidden();
  const near = page.locator('#srNear'), box = page.locator('#srBox'), esc = () => page.keyboard.press('Escape');
  await arrange(page); await openTray(page); await esc(); await expect(near).toBeHidden(); await expect(box).toBeVisible(); await esc(); await expect(box).toBeHidden();   // 先打開箱子, 再近看
  await openTray(page); await arrange(page); await esc(); await expect(box).toBeHidden(); await expect(near).toBeVisible(); await esc(); await expect(near).toBeHidden();   // 近看的時候才打開箱子
  await arrange(page); await box.locator('button').first().focus(); await esc(); await expect(lid(page)).toBeFocused(); await page.keyboard.press('Enter'); await expect(box).toBeVisible();
});

/** 點下去之後每一格畫面裡, 這一件畫成什麼樣子 (雜湊), 直到停下來。動畫放慢四倍, 機器慢也數得到 */
const film = async (page: Page, cv: string, c: { x: number; y: number }, r: number) => {
  const on = page.evaluate(([cv, x, y, r]) => new Promise<number[]>(done => {
    const el = document.getElementById(cv as string) as HTMLCanvasElement, b = el.getBoundingClientRect(), s = el.width / b.width, out: number[] = [], real = performance.now.bind(performance), from = real(); performance.now = () => from + (real() - from) / 4;
    const look = () => { const d = el.getContext('2d')!.getImageData((+x - b.left - +r) * s, (+y - b.top - +r) * s, 2 * +r * s, 2 * +r * s).data; let h = 7; for (let n = 0; n < d.length; n += 4) h = Math.imul(h ^ (d[n] + d[n + 1] * 256 + d[n + 2] * 65536), 16777619); out.push(h); if (real() - from < 1900) requestAnimationFrame(look); else { performance.now = real; done(out); } }; look();
  }), [cv, c.x, c.y, r] as const);
  await page.mouse.click(c.x, c.y); return new Set(await on).size;
};
test('布置: 點一下看得出轉過去的樣子; 掛著的、盤子上的晃一下, 位置不變; 不要動畫的直接到', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, SETS, SET); await open(page); await page.waitForTimeout(300);
  expect(await film(page, 'srCv', await at(page, CAT), 60)).toBeGreaterThan(5); expect((await where(page, CAT))!.k).toBe(1);
  const was = await all(page); expect(await film(page, 'srCv', await at(page, CLOCK), 40)).toBeGreaterThan(3); expect(await all(page)).toBe(was);
  await openTray(page); expect(await film(page, 'srNearCv', await close(page, 'mashiro-04'), 50)).toBeGreaterThan(3); expect(await all(page)).toBe(was); await page.keyboard.press('Escape');
  await openTown(page); expect(await film(page, 'srTownCv', await inTown(page, WAGON), 60)).toBeGreaterThan(5); expect((await model(page, WAGON))![2]).toBe(3); await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForFunction(() => matchMedia('(prefers-reduced-motion: reduce)').matches); await page.waitForTimeout(100); expect(await film(page, 'srCv', await at(page, CAT), 60)).toBeLessThanOrEqual(3); expect((await where(page, CAT))!.k).toBe(2);
});

test('小鎮照預設擺好的時候, 13 件點一下都會轉; 桌子轉半圈, 桌上的也到對面', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, EVERY); await open(page); await openTown(page); await arrange(page);
  const stuck = await page.evaluate(ids => { const t = (window as unknown as Win).__town as unknown as { on: { turn(i: unknown, dk: number): number }; items: { id: string; k: number }[] }; return ids.filter(id => { const i = t.items.find(i => i.id === id)!, k = i.k, n = t.on.turn(i, 1), ok = n && i.k === (k + n) % 4; t.on.turn(i, -n); return !ok; }); }, TOWN13); expect(stuck).toEqual([]);
  const L = new RoomLayout(THINGS), t: Item = { id: TABLE, on: 'floor', x: 0, y: 0, z: 0, k: 0 }, m: Item = { id: MUG, on: 'table', x: 0, y: 0, z: 0, k: 0 }; L.put(t, 'floor', 100, 130, 0); L.add(t); L.put(m, 'table', 120, 165, 2); L.add(m);
  const mid = () => { const [w, d] = L.dims(MUG, m.k); return [m.x + w / 2 - t.x - 40, m.y + d / 2 - t.y - 40]; }, a = mid(); expect(L.turn(t, 2)).toBe(true); const b = mid(); expect([m.k, t.k]).toEqual([2, 2]); expect(Math.hypot(a[0] + b[0], a[1] + b[1])).toBeLessThan(2.5);
});

test('觀賞只用鍵盤: Enter 看出處, 方向鍵、R、Delete 都不動; 打開之後 Enter 是轉', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤在桌機上測'); await own(page, SETS, SET); await open(page, '', false);
  const key = page.locator(`#srKeys [data-id="${CAT}"]`), was = await all(page); await key.focus(); await expect(key).not.toHaveAttribute('aria-keyshortcuts'); for (const k of ['ArrowRight', 'r', 'PageUp', 'Delete']) await page.keyboard.press(k); expect(await all(page)).toBe(was);
  await page.keyboard.press('Enter'); await expect(page.locator('#srDlg')).toBeVisible(); await page.keyboard.press('Escape'); await arrange(page); await expect(key).toHaveAttribute('aria-keyshortcuts', /ArrowUp/);
  await key.focus(); await page.keyboard.press('Enter'); expect((await where(page, CAT))!.k).toBe(1); await expect(page.locator('#srDlg')).toBeHidden();
  // 不要動畫的時候也要馬上畫成轉過去的樣子
  const shot = () => page.evaluate(() => (document.getElementById('srCv') as HTMLCanvasElement).toDataURL()); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForTimeout(500); const before = await shot(); await page.keyboard.press('Enter'); await page.waitForTimeout(300); expect(await shot()).not.toBe(before);
});

for (const [name, go, spot] of PLACES) test(`手機觀賞 (${name}): 壓在東西上滑, 頁面和東西都不動; 布置才拖得走`, async ({ page, isMobile }) => {
  test.skip(!isMobile, '觸控'); await own(page, SETS, SET); await open(page, '', false); await page.waitForTimeout(500); await go(page); expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeGreaterThan(40);
  const cdp = await page.context().newCDPSession(page), touch = (type: string, x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const swipe = async (dx: number, dy: number) => { const c = await spot(page); await touch('touchStart', c.x, c.y); for (let n = 1; n <= 12; n++) { await touch('touchMove', c.x + dx * n / 12, c.y + dy * n / 12); await page.waitForTimeout(16); } await touch('touchEnd'); await page.waitForTimeout(150); };
  const was = await all(page); await swipe(0, -90); expect(await page.evaluate(() => scrollY)).toBe(0); expect(await all(page)).toBe(was); await swipe(60, 0); expect(await all(page)).toBe(was); await expect(page.locator('#srDlg')).toBeHidden();
  await still(page); await arrange(page); await page.waitForTimeout(100); await swipe(name === '收藏盤' ? -30 : 50, name === '房間' ? 30 : 0); expect(await all(page)).not.toBe(was); expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('放大之後拖的是畫面, 壓在東西上也是', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠'); await own(page, SETS, SET); await open(page, '', false); for (let n = 0; n < 4; n++) await page.locator('#srIn').evaluate(b => (b as HTMLElement).click());
  await page.evaluate(id => { const s = (window as unknown as Win).__storage; s.reveal(s.layout.items.find(i => i.id === id)!); }, CAT); const was = await all(page), c = await at(page, CAT); await drag(page, c, { x: c.x - 80, y: c.y - 40 });
  const d = await at(page, CAT); expect(d.x).toBeLessThan(c.x - 40); expect(await all(page)).toBe(was);
});

/* ---------- 接點: 另外載的程式接在這裡 (晚上、單件轉的樣子、小樓) ---------- */
test('接點: 沒有影子的那張圖、每一格是哪一件; 每畫完一次都叫得到', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟手機一樣'); await own(page, SETS, SET); await open(page, '', false); await page.waitForLoadState('networkidle');
  const r = await page.evaluate(id => {
    const s = (window as unknown as Win).__storage, W = s.ctx.canvas.width, H = s.ctx.canvas.height, get = (g: CanvasRenderingContext2D) => g.getImageData(0, 0, W, H).data; let calls = 0;
    s.after = null; s.draw(); const sun = get(s.ctx), bare = s as unknown as { bare: boolean }; bare.bare = true; s.draw(); const flat = get(s.ctx); bare.bare = false; s.draw(); const again = get(s.ctx); s.after = () => { calls++; }; s.draw(); s.after = null;
    let darker = 0, lighter = 0, moved = 0; for (let n = 0; n < sun.length; n += 4) { const d = sun[n] + sun[n + 1] + sun[n + 2] - flat[n] - flat[n + 1] - flat[n + 2]; if (d < -9) darker++; else if (d > 9) lighter++; if (sun[n] !== again[n]) moved++; }
    return { darker, lighter, moved, calls, last: s.stack.filter(e => e.it?.id === id).length, near: s.stack.filter(e => e.near).map(e => e.near) };
  }, CAT);
  expect(r.darker).toBeGreaterThan(500); expect(r).toMatchObject({ lighter: 0, moved: 0, calls: 1, last: 1 }); expect(r.near).toContain('tray'); expect(r.near).toContain('town');
});

test('接點: 單件轉的中間畫面可以換別人畫', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, SETS, SET); await open(page); await page.waitForLoadState('networkidle');
  await page.evaluate(() => { const w = window as unknown as Win & { asked: unknown[][] }; w.asked = []; w.__storage.between = q => { w.asked.push([q.id, q.view, q.from, q.to, q.t]); return null; }; });
  const c = await at(page, CAT); await page.mouse.click(c.x, c.y); await page.waitForTimeout(600);
  const asked = await page.evaluate(() => (window as unknown as { asked: [string, string, number, number, number][] }).asked); expect(asked.length).toBeGreaterThan(2);
  expect(new Set(asked.map(a => a.slice(0, 4).join()))).toEqual(new Set([`${CAT},iso,0,1`])); const t = asked.map(a => a[4]); expect(t).toEqual([...t].sort((a, b) => a - b)); expect((await where(page, CAT))!.k).toBe(1);
});

test('接點: 換一組擺法就整間重畫, 存到那一間; 換回來還在', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await own(page, SETS, SET); await open(page); await openTown(page); const was = await all(page);
  type Store = { own(): (id: string) => boolean; read(): unknown; write(s: object): void }; type W2 = { __swap(s: Store): Store; home: Store; wrote: { items: unknown[][] } };
  await page.evaluate(id => { const w = window as unknown as W2; w.wrote = { items: [] }; w.home = w.__swap({ own: () => i => i === id, read: () => ({ v: 1, items: [[id, 'floor', 100, 200, 1]] }), write: s => { w.wrote = s as W2['wrote']; } }); }, MUG);
  await expect(page.locator('#srTown')).toBeHidden(); expect(await page.evaluate(() => { const L = (window as unknown as Win).__storage.layout; return [L.items.map(i => i.id), L.tray, L.town]; })).toEqual([[MUG], false, false]);
  const kept = await page.evaluate(() => localStorage.getItem('nishina-storage-room')); await page.waitForTimeout(300); const c = await at(page, MUG); await drag(page, c, { x: c.x + 60, y: c.y + 30 }); expect(await page.evaluate(() => (window as unknown as W2).wrote.items.map(i => i[0]))).toEqual([MUG]); expect(await page.evaluate(() => localStorage.getItem('nishina-storage-room'))).toBe(kept);
  await page.evaluate(() => { const w = window as unknown as W2; w.__swap(w.home); }); expect(await all(page)).toBe(was); await expect(page.locator('#srBox [data-id="hot-milk-04"]')).toBeVisible();
});

/* ---------- 桌機一頁不捲動 ---------- */
const TABLETS = [[1180, 820], [820, 1180], [1366, 1024], [1368, 768], [844, 390], [667, 375]];   // 最後兩個是橫的手機
const SCREENS = [[2048, 1000], [1920, 950], [1536, 730], [1440, 790], [1366, 650], [1280, 600], [1440, 900], [1280, 800], [1024, 768], [1728, 992], [1680, 930], [1600, 941], [1920, 1080], [1024, 726], [900, 600], [700, 481], [1000, 1000]];
/** 擺得滿滿的: 收納箱要捲, 盤子和小鎮都在 */
for (const view of ['iso', 'front']) test(`桌機、平板一頁 (${view}): 不捲, 房間、近看、箱子、小物、按鈕、指令鈕都不重疊; 房間用滿高度`, async ({ page, isMobile }) => {
  test.setTimeout(90_000); const screens = isMobile ? TABLETS : SCREENS; await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width: screens[0][0], height: screens[0][1] }); await own(page, EVERY, SET); await open(page, '', false); await page.click(`[data-view=${view}]`); await page.waitForTimeout(300);
  const clash = (cv: string) => page.evaluate(cv => {
    const el = document.getElementById(cv) as HTMLCanvasElement, c = el.getBoundingClientRect(), k = el.width / c.width, g = el.getContext('2d')!, out: string[] = [], box: [string, DOMRect][] = [];
    for (const q of ['.sh-corner-home', '.sh-corner-uni', '#srBar', '.sh-cli-pill', '#srLid', '#srBox']) { const r = document.querySelector(q)!.getBoundingClientRect(); if (r.width) box.push([q, q === '#srLid' ? new DOMRect(r.x, r.bottom - 96, r.width, 96) : r]); }   // 掀開的蓋子比按鈕高
    box.forEach(([a, r], n) => {
      for (const [b, o] of box.slice(n + 1)) if (r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom) out.push(`${a} × ${b}`);
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`${a} 超出畫面`);
      const x = Math.max(0, (r.x - c.x) * k), y = Math.max(0, (r.y - c.y) * k), w = Math.min(el.width, (r.right - c.x) * k) - x, h = Math.min(el.height, (r.bottom - c.y) * k) - y;
      if (w >= 1 && h >= 1 && g.getImageData(x, y, w, h).data.some((v, i) => i % 4 === 3 && v > 0)) out.push(`${a} × ${cv}`);
    });
    if ((innerHeight > 480 && document.documentElement.scrollHeight > innerHeight) || document.documentElement.scrollWidth > innerWidth) out.push('要捲'); return out;
  }, cv);
  const bad: string[] = [], look1 = async (what: string, cv: string) => { for (const [width, height] of screens) { await page.setViewportSize({ width, height }); await page.waitForTimeout(120); let now = await clash(cv); for (let n = 0; now.length && n < 9; n++) { await page.waitForTimeout(100); now = await clash(cv); }   /* 剛換大小的那一下不算 */ for (const t of now) bad.push(`${what} ${width}×${height}: ${t}`); } };
  await look1('觀賞', 'srCv'); if (!isMobile) for (const [w, h] of SCREENS.slice(0, 6)) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(80); const r = (await page.locator('#srCv').boundingBox())!; expect(r.height, `${w}×${h} 的房間`).toBeGreaterThan(h * .8); }
  await arrange(page); await look1('布置', 'srCv');
  const near = async (name: string, kind: NearKind, cv: string) => { await page.evaluate(k => (document.querySelector(`#srKeys [data-id="${k}"]`) as HTMLElement).click(), kind); await expect(page.locator(`#${cv}`)).toBeVisible(); await page.waitForTimeout(400); await look1(name, cv); await page.keyboard.press('Escape'); await expect(page.locator(`#${cv}`)).toBeHidden(); };
  await near('收藏盤', 'tray', 'srNearCv'); await near('情景箱', 'town', 'srTownCv'); expect(bad).toEqual([]);
});

test('桌機一頁: 放大之後, 被箱子和小物蓋住的角落移得出來', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機的版面'); await page.setViewportSize({ width: 1536, height: 730 }); await own(page, EVERY, [[CAT, 'floor', 2, 225, 0]]); await open(page); await page.click('[data-view=front]'); for (let n = 0; n < 3; n++) await page.click('#srIn');
  for (let n = 0; n < 4; n++) await drag(page, { x: 700, y: 500 }, { x: 1200, y: 200 });
  const c = await at(page, CAT), b = (await page.locator('#srBox').boundingBox())!; expect(c.x).toBeGreaterThan(b.x + b.width); expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id, c)).toBe('srCv');
});

test('桌機沒有頁尾: 裡面的連結在宇宙選單或關於本站都找得到; 選單載不到的時候頁尾照樣出來', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機有頁尾'); await open(page, '', false); await expect(page.locator('.site-footer')).toBeHidden();
  const foot = await page.evaluate(() => [...document.querySelectorAll<HTMLAnchorElement>('.site-footer a')].map(a => a.getAttribute('href')!)); expect(foot.length).toBeGreaterThan(10);
  await page.locator('.sh-corner-uni').click(); await expect(page.locator('#universe.on')).toBeVisible(); const menu = await page.evaluate(() => [...document.querySelectorAll('#universe a')].map(a => a.getAttribute('href')));
  const about = await (await page.request.get('/about/')).text(); const clean = (h: string) => h.replace(/\/$/, ''); expect(foot.filter(h => h !== '/' && !menu.some(m => m && clean(m) === clean(h)) && !about.includes(`href="${h}"`))).toEqual([]);
  await page.route('**/universe.js*', r => r.abort()); await page.reload(); await page.waitForTimeout(300); await page.locator('.sh-corner-uni').click(); await expect(page.locator('.site-footer .sf-more')).toBeVisible();
});

/* ---------- 進出布置 ---------- */
/** 這一件的輪廓外面一圈, 有幾成是亮邊的顏色 */
const edged = (page: Page, id: string) => page.evaluate(id => {
  const s = (window as unknown as Win).__storage, e = s.stack.find(e => e.it?.id === id)!, p = e.pic, g = new OffscreenCanvas(p.w, p.h).getContext('2d')!; g.drawImage(p.im, p.sx, p.sy, p.w, p.h, 0, 0, p.w, p.h);
  const a = g.getImageData(0, 0, p.w, p.h).data, on = s.ctx.getImageData(e.x - 1, e.y, p.w + 1, p.h).data; let all = 0, hit = 0;
  for (let y = 0; y < p.h; y++) { const x = Array.from({ length: p.w }, (_, x) => a[(y * p.w + x) * 4 + 3]).findIndex(v => v > 0); if (x < 0) continue; const n = (y * (p.w + 1) + x) * 4; all++; if (on[n] > 250 && on[n + 1] > 245 && Math.abs(on[n + 2] - 230) < 6) hit++; } return hit / all;
}, id);
test('打開收納箱: 東西一件一件跳一下, 之後一直有亮邊, 外面暗一階; 蓋上就都沒有。不要動畫的人不跳, 亮邊照樣有', async ({ page, isMobile }) => {
  await own(page, SETS, SET); await open(page, '', false); await page.waitForLoadState('networkidle'); const dim = () => page.evaluate(() => +getComputedStyle(document.querySelector('.gd-scene')!, '::after').opacity), was = await all(page);
  /** 按下箱子之後, 這一件離原本的地方最高多少 (螢幕像素); 幾毫秒之後不動了 */
  const hop = (id: string) => page.evaluate(id => new Promise<[number, number]>(done => {
    const s = (window as unknown as Win).__storage, y = () => s.stack.find(e => e.it?.id === id)!.y * s.zoom.s, y0 = y(), from = performance.now(); let up = 0, last = 0;
    document.getElementById('srLid')!.click(); const look = () => { const d = y0 - y(); up = Math.max(up, d); if (d > .5) last = performance.now() - from; if (performance.now() - from < 1500) requestAnimationFrame(look); else done([up, last]); }; look();
  }), id);
  expect(await edged(page, CAT)).toBeLessThan(.2); const [up, ms] = await hop(CAT); expect(up).toBeGreaterThan(4); expect(up).toBeLessThan(14); expect(ms).toBeLessThan(1100); expect(await all(page)).toBe(was);
  expect(await edged(page, CAT)).toBeGreaterThan(.9); await expect.poll(dim).toBeCloseTo(.5, 1); await expect(page.locator('#srBox')).toBeVisible();
  const [down] = await hop(CAT); expect(down).toBeGreaterThan(1); expect(await edged(page, CAT)).toBeLessThan(.2); await expect.poll(dim).toBe(0); await expect(page.locator('#srBox')).toBeHidden(); expect(await all(page)).toBe(was);
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForTimeout(100); expect((await hop(CAT))[0]).toBe(0); expect(await edged(page, CAT)).toBeGreaterThan(.9); if (!isMobile) await expect(page.locator('#sr.edit')).toBeVisible();
});

test('還蓋著就想拖東西: 東西不動, 箱子的蓋子掀一下; 拖空白的地方、打開之後不會。游標: 指、張開的手、握住的手', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠'); await own(page, SETS, SET); await open(page, '', false); await page.waitForLoadState('networkidle'); const c = await at(page, CAT), was = await all(page), tug = page.locator('#srLid.tug'), cursor = () => page.evaluate(() => getComputedStyle(document.getElementById('srVp')!).cursor);
  await page.mouse.move(c.x, c.y); expect(await cursor()).toBe('pointer'); await drag(page, c, { x: c.x + 50, y: c.y }); await expect(tug).toHaveCount(1); expect(await all(page)).toBe(was); await expect(tug).toHaveCount(0);
  const v = (await page.locator('#srVp').boundingBox())!; await drag(page, { x: v.x + v.width - 30, y: v.y + 200 }, { x: v.x + v.width - 90, y: v.y + 200 }); expect(await tug.count()).toBe(0);
  /** 蓋上過一次之後再拖: 晃完不會又播一次蓋上的動畫 */
  await arrange(page); await page.click('#srLid'); await page.waitForTimeout(700); await drag(page, c, { x: c.x + 50, y: c.y }); await expect(tug).toHaveCount(1); await expect(tug).toHaveCount(0); expect(await page.evaluate(() => document.getAnimations().filter(a => (a.effect as KeyframeEffect).target?.id === 'srLid').length)).toBe(0);
  /** 近看拖的是整個箱子, 收納箱的蓋子不動, 東西也不動 */
  for (const [kind, cv] of [['tray', 'srNearCv'], ['town', 'srTownCv']]) {
    await page.evaluate(k => (document.querySelector(`#srKeys [data-id="${k}"]`) as HTMLElement).click(), kind); await expect(page.locator(`#${cv}`)).toBeVisible(); await page.waitForTimeout(500);
    const b = await page.evaluate(k => { const r = document.querySelector(k === 'tray' ? '#srNearKeys button' : '#srTownKeys button')!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, kind);
    await drag(page, b, { x: b.x + 40, y: b.y }); expect(await tug.count(), kind).toBe(0); await still(page); expect(await all(page)).toBe(was); await page.keyboard.press('Escape'); await expect(page.locator(`#${cv}`)).toBeHidden();
  }
  await arrange(page); await page.waitForTimeout(700); await page.mouse.move(c.x, c.y + 1); await expect.poll(cursor).toBe('grab'); await page.mouse.down(); await page.mouse.move(c.x + 30, c.y + 10, { steps: 4 }); expect(await cursor()).toBe('grabbing'); await page.mouse.up(); expect(await tug.count()).toBe(0); expect(await all(page)).not.toBe(was);
});

test('蓋上之後滑鼠還停在箱子上: 蓋子是關好的; 移開再滑過來才掀起一點', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠'); await own(page, SETS, SET); await open(page, '', false); await page.waitForLoadState('networkidle'); const frame = () => page.evaluate(() => getComputedStyle(document.getElementById('srLid')!, '::after').backgroundPositionX), b = (await page.locator('#srLid').boundingBox())!, [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  await page.mouse.move(x, y); await expect.poll(frame).toBe('-96px'); await page.mouse.click(x, y); await expect.poll(frame).toBe('-480px'); await page.mouse.click(x, y); await expect(page.locator('#srBox')).toBeHidden(); await page.waitForTimeout(500);
  expect(await frame()).toBe('0px'); await page.mouse.move(x, y - 200); await page.mouse.move(x, y); await expect.poll(frame).toBe('-96px');
});

test('蓋子每一次打開、蓋上都一格一格動, 不是只有第一次', async ({ page, isMobile }) => {
  await own(page, SETS, SET); await open(page, '', false); await page.waitForLoadState('networkidle');
  /** 按下去之後蓋子經過哪幾格 (慢的機器會漏格; 沒有播的話只有一格) */
  const run = () => page.evaluate(() => new Promise<string[]>(done => {
    const lid = document.getElementById('srLid')!, seen: string[] = [], from = performance.now(); lid.click();
    const look = () => { const x = getComputedStyle(lid, '::after').backgroundPositionX; if (seen.at(-1) !== x) seen.push(x); if (performance.now() - from < 700) requestAnimationFrame(look); else done(seen); }; look();
  }));
  for (let n = 0; n < 2; n++) { const up = await run(); expect(up.length, `第 ${n + 1} 次打開`).toBeGreaterThan(2); expect(up.at(-1)).toBe('-480px'); const down = await run(); expect(down.length, `第 ${n + 1} 次蓋上`).toBeGreaterThan(2); expect(parseInt(down.at(-1)!)).toBe(0); }
  if (isMobile) await expect(page.locator('#srBox')).toBeHidden();
});

test('拿著東西的時候, 游標在哪裡都是握住的手', async ({ page, isMobile }) => {
  test.skip(isMobile, '滑鼠'); await own(page, [CAT, YARN, CLOCK, MUG], [[CAT, 'floor', 60, 200, 0]]); await open(page); await page.waitForTimeout(700);
  const under = (x: number, y: number) => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, [x, y]), mid = async (q: string) => { const b = (await page.locator(q).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const; };
  const places = [await mid('#srBox button >> nth=0'), await mid('#srLid'), await mid('#srIn'), await mid('#srVp')], carry = async (from: readonly [number, number]) => {
    await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(from[0] + 30, from[1] - 30, { steps: 4 }); for (const at of places) { await page.mouse.move(...at, { steps: 3 }); expect(await under(...at)).toBe('grabbing'); }
    await page.mouse.move(...places[1]); await page.mouse.up(); await expect.poll(() => under(...places[2])).toBe('pointer');
  };
  await carry(await mid(`#srBox [data-id="${CLOCK}"]`)); const c = await at(page, CAT); await carry([c.x, c.y]);
});

test('布置的程式載得慢, 滑過去馬上按: 只會有一份 (方向鍵走一步是一步)', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤'); await own(page, [CAT], [[CAT, 'floor', 60, 200, 0]]); await page.route(/roomEdit[^/]*\.js/, async r => { await new Promise(f => setTimeout(f, 400)); await r.continue(); });
  await open(page, '', false); await page.locator('#srLid').hover(); await page.waitForTimeout(100); await page.locator('#srLid').click(); await expect(page.locator('#sr.edit')).toBeVisible(); await page.waitForTimeout(700);
  const was = (await where(page, CAT))!; await page.locator(`#srKeys [data-id="${CAT}"]`).focus(); await page.keyboard.press('ArrowRight'); expect((await where(page, CAT))!.x - was.x).toBe(5);
});

test('放大縮小之後亮邊馬上換成那個大小的粗細; 視窗拉窄再拉寬, 房間還在中間', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機的版面'); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width: 1280, height: 600 }); await own(page, SETS, [[CAT, 'floor', 60, 200, 0]]); await open(page); await page.waitForTimeout(300);
  /** 貓左邊的亮邊有幾個螢幕像素寬 */
  const thick = () => page.evaluate(id => { const s = (window as unknown as Win).__storage, e = s.stack.find(e => e.it?.id === id)!, d = s.ctx.getImageData(e.x - 8, e.y, 8 + e.pic.w, e.pic.h).data, w = 8 + e.pic.w; let most = 0;
    for (let y = 0; y < e.pic.h; y++) { let n = 0; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (d[i] > 250 && d[i + 1] > 245 && Math.abs(d[i + 2] - 230) < 6) n++; else if (n) break; } if (y === e.pic.h >> 1) most = n; } return most * s.zoom.s; }, CAT);
  for (let n = 0; n < 2; n++) { await page.click('#srIn'); await page.waitForTimeout(100); const t = await thick(); expect(t).toBeGreaterThan(0); expect(t).toBeLessThanOrEqual(3); }
  const middle = () => page.evaluate(() => { const { zoom: z } = (window as unknown as Win).__storage, v = document.getElementById('srVp')!, c = document.getElementById('srCv') as HTMLCanvasElement; return [(v.clientWidth / 2 - z.tx) / z.s / c.width, (v.clientHeight / 2 - z.ty) / z.s / c.height]; });
  await page.setViewportSize({ width: 2048, height: 1000 }); await page.waitForTimeout(150); let m = await middle(); expect(m[0]).toBeCloseTo(.5, 1);
  await page.setViewportSize({ width: 1100, height: 950 }); await page.waitForTimeout(150); await page.setViewportSize({ width: 2048, height: 1000 }); await page.waitForTimeout(150); m = await middle(); expect(m[0]).toBeCloseTo(.5, 1); expect(m[1]).toBeCloseTo(.5, 1);
});

test('手指從東西上往上、往旁邊拖: 頁面不動, 蓋子掀一下', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手指'); await own(page, SETS, SET); await open(page, '', false); await page.waitForLoadState('networkidle'); const c = await at(page, CAT), cdp = await page.context().newCDPSession(page), tug = page.locator('#srLid.tug');
  const swipe = async (dx: number, dy: number) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [c] }); for (let n = 1; n <= 12; n++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x + dx * n, y: c.y + dy * n }] }); await page.waitForTimeout(16); } await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  for (const [dx, dy] of [[0, -10], [7, 0]]) { await swipe(dx, dy); await expect(tug).toHaveCount(1); expect(await page.evaluate(() => scrollY)).toBe(0); await expect(tug).toHaveCount(0); }
});

/* ---------- 晚上: 天色、窗外、會亮的小物、月光、天花板的吊燈 ---------- */
type NightWin = Win & { __night: { step: number; tone: string; lights: { cur: { lit: { light: HTMLCanvasElement } } | null; job: unknown } | null; dusk(ms: number): Promise<boolean>; turn(step: number): Promise<void> } };
const DESK = 'yoru-ni-natte-02', NIGHT: unknown[][] = [[TABLE, 'floor', 60, 150, 0], [DESK, 'floor', 200, 150, 0], [CAT, 'floor', 150, 230, 0]];
/** 光圖算好、燈也不閃了 */
const calm = (page: Page) => expect.poll(() => page.evaluate(async () => { const n = (window as unknown as NightWin).__night; await new Promise(r => setTimeout(r, 120)); return !!n && !n.lights?.job && (n.tone === 'd' || !!n.lights?.cur); }), { timeout: 15000 }).toBe(true);
/** 房間裡 (x, y, z) 那一點畫出來的顏色 (公分) */
const colour = (page: Page, x: number, y: number, z: number) => page.evaluate(([x, y, z]) => { const s = (window as unknown as Win).__storage, [X, Y] = s.corner(x, y, z); return [...s.ctx.getImageData(X, Y, 1, 1).data.slice(0, 3)]; }, [x, y, z]);
const sum = (c: number[]) => c[0] + c[1] + c[2];
const night = async (page: Page, query = '?t=21:00', ids = [TABLE, DESK, CAT], items = NIGHT) => { await own(page, ids, items); await page.emulateMedia({ reducedMotion: 'reduce' }); await open(page, query, false); await page.waitForLoadState('networkidle'); await calm(page); };
const lampStep = (page: Page) => page.evaluate(() => (window as unknown as NightWin).__night.step);

test('晚上: 天色跟主房間同一套', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟手機一樣'); const { skyAt } = await import('../src/lib/roomNight');
  await page.addInitScript(() => sessionStorage.setItem('rm-intro', '1')); await page.goto('/?t=12:00');
  for (const t of ['02:47', '03:20', '05:40', '06:10', '06:30', '07:30', '12:00', '16:20', '16:45', '17:05', '17:20', '18:00', '23:30']) {
    await page.goto('/?t=' + t); const day = await page.evaluate(() => Date.now()), j = new Date(day + 9 * 36e5), [h, m] = t.split(':').map(Number); j.setUTCHours(h, m, 0, 0);
    expect(skyAt(j.getTime() - 9 * 36e5), t).toEqual(await page.evaluate(() => (window as unknown as { __room: { now(): unknown } }).__room.now()));
  }
});

test('晚上: 一進來房間的燈是關的, 小物自己的燈亮著; 白天還是原本的樣子', async ({ page }) => {
  await night(page); expect(await lampStep(page)).toBe(0);
  const near = await colour(page, 245, 150, 0), far = await colour(page, 20, 20, 0), wall = await colour(page, 30, 0, 60);
  expect(sum(near)).toBeGreaterThan(sum(far) * 1.6); expect(near[0]).toBeGreaterThan(near[2]); expect(wall[2]).toBeGreaterThan(wall[0]);   // 檯燈旁邊是暖的, 暗的牆偏藍
  await page.goto('/gacha/room/?t=12:00'); await ready(page, false); await page.waitForLoadState('networkidle');
  expect(sum(await colour(page, 20, 20, 0))).toBeGreaterThan(sum(far) * 2.5); expect(await page.evaluate(() => (window as unknown as NightWin).__night.lights?.cur ?? null)).toBeNull();
});

test('吊燈: 拉繩換四段, 鍵盤也可以; 重新整理又是關的, 不寫進存檔', async ({ page }) => {
  await night(page); const kept = await page.evaluate(() => JSON.stringify(localStorage)), floor: number[] = [sum(await colour(page, 20, 20, 0))];
  const ball = await page.evaluate(() => { const r = document.querySelector('#srVp button[aria-label^="吊燈"]')!.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  for (const want of [1, 2, 3, 0]) { await page.mouse.click(ball.x, ball.y); await expect.poll(() => lampStep(page)).toBe(want); await calm(page); floor.push(sum(await colour(page, 20, 20, 0))); }
  expect(floor[1]).toBeGreaterThan(floor[2] + 30); expect(floor[2]).toBeGreaterThan(floor[3] + 30); expect(floor[3]).toBeGreaterThan(floor[0]); expect(floor[4]).toBe(floor[0]);
  const cord = page.getByRole('button', { name: '吊燈的拉繩' }); await cord.focus(); await page.keyboard.press('Enter'); await expect.poll(() => lampStep(page)).toBe(1); await expect(cord).toHaveAccessibleName('吊燈的拉繩，全亮');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(kept); await page.reload(); await ready(page, false); expect(await lampStep(page)).toBe(0);
});

test('吊燈: 左牆的開關; 正面看不到左牆就沒有', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機一進來是正面'); await night(page); const wall = page.getByRole('button', { name: '牆上的開關' }), r = (await wall.boundingBox())!;
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await expect.poll(() => lampStep(page)).toBe(1); await expect(wall).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await expect.poll(() => lampStep(page)).toBe(0);
  await page.evaluate(() => (window as unknown as NightWin).__night.turn(3)); await expect.poll(() => lampStep(page)).toBe(3); await expect(wall).toHaveAttribute('aria-pressed', 'true'); await wall.click({ force: true }); await expect.poll(() => lampStep(page)).toBe(0);   // 小燈泡亮著也是關
  await page.locator('[data-view=front]').click(); await expect(page.locator('[data-view=front]')).toHaveAttribute('aria-pressed', 'true'); await expect(wall).toBeHidden();
});

test('吊燈: 一段比一段亮, 沒有一件東西反而變暗; 剛關掉又開不閃', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟手機一樣'); await night(page); const ids = [TABLE, DESK, CAT];
  /** 每一件自己那一塊的平均亮度 */
  const lum = () => page.evaluate(ids => { const s = (window as unknown as Win).__storage; return ids.map(id => { const e = s.stack.find(e => e.it?.id === id)!, p = e.pic, g = new OffscreenCanvas(p.w, p.h).getContext('2d')!; g.drawImage(p.im, p.sx, p.sy, p.w, p.h, 0, 0, p.w, p.h); const a = g.getImageData(0, 0, p.w, p.h).data, c = s.ctx.getImageData(e.x, e.y, p.w, p.h).data; let t = 0, n = 0; for (let i = 0; i < a.length; i += 4) if (a[i + 3]) { t += c[i] + c[i + 1] + c[i + 2]; n++; } return t / n; }); }, ids);
  let was = await lum(); for (const step of [3, 2, 1]) { await page.evaluate(n => (window as unknown as NightWin).__night.turn(n), step); await expect.poll(() => lampStep(page)).toBe(step); await calm(page); const now = await lum(); now.forEach((v, n) => expect(v, `${ids[n]} 第 ${step} 段`).toBeGreaterThan(was[n] - 1)); was = now; }
  // 關掉, 馬上又開: 一路亮起來, 不會亮了又暗
  await page.emulateMedia({ reducedMotion: 'no-preference' }); const dips = await page.evaluate(async () => { const n = (window as unknown as NightWin).__night, s = (window as unknown as Win).__storage, [x, y] = s.corner(20, 20, 0), wait = (ms: number) => new Promise(r => setTimeout(r, ms)); await wait(100); n.turn(0); await wait(300); n.turn(1); let was = 0, dips = 0; for (const t = performance.now(); performance.now() - t < 1000;) { await new Promise(requestAnimationFrame); const [r, g, b] = s.ctx.getImageData(x, y, 1, 1).data, v = r + g + b; if (v < was - 20) dips++; was = v; } return dips; });
  expect(dips).toBe(0); expect(await lampStep(page)).toBe(1);
});

test('吊燈: 白天也掛著、也能拉, 房間只亮一點點; 關了跟原來一樣', async ({ page }) => {
  await night(page, '?t=12:00'); const whole = () => page.evaluate(() => (window as unknown as Win).__storage.ctx.canvas.toDataURL()), was = await whole(), floor = sum(await colour(page, 150, 170, 0));
  await page.getByRole('button', { name: '吊燈的拉繩' }).press('Enter'); await expect.poll(() => lampStep(page)).toBe(1); await expect.poll(async () => sum(await colour(page, 150, 170, 0)) - floor, { timeout: 10000 }).toBeGreaterThan(8); await calm(page); expect(sum(await colour(page, 150, 170, 0)) - floor).toBeLessThan(90);
  await page.evaluate(() => (window as unknown as NightWin).__night.turn(0)); await expect.poll(whole).toBe(was);
  const shade = () => page.evaluate(() => { const s = (window as unknown as Win).__storage, [x, y, w, h] = (window as unknown as { __night: { data: { lamp: Record<string, { box: number[] }> } } }).__night.data.lamp[s.view].box, d = s.ctx.getImageData(x + Math.round(w * .3), y + Math.round(h * .5), 1, 1).data; return d[0] + d[1]; }), off = await shade();
  for (const n of [1, 2, 3]) { await page.evaluate(n => (window as unknown as NightWin).__night.turn(n), n); await expect.poll(() => lampStep(page)).toBe(n); await calm(page); expect(await shade(), `第 ${n} 段`).toBeGreaterThan(off - 40); }   // 開著的燈罩不會比關著暗一大截
});

test('晚上換一間: 吊燈是關的, 前一間的光不帶過去', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await night(page, '?t=21:00', [CLOCK], [[CLOCK, 'floor', 150, 200, 0]]); const bare = () => colour(page, 60, 150, 0);
  await page.evaluate(() => (window as unknown as NightWin).__night.turn(1)); await expect.poll(() => lampStep(page)).toBe(1); await calm(page); const lit = sum(await bare());
  await page.evaluate(() => { (window as unknown as { __swap: (s: unknown) => unknown }).__swap({ own: () => () => false, read: () => null, write: () => {} }); }); expect(await lampStep(page)).toBe(0); expect(lit - sum(await bare())).toBeGreaterThan(60);
  await calm(page); expect(lit - sum(await bare())).toBeGreaterThan(60); await expect(page.getByRole('button', { name: '牆上的開關' })).toHaveAttribute('aria-pressed', 'false');
});

test('吊燈: 薄明的時候三段也分得開; 閃的時候燈罩跟著房間暗', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟手機一樣'); await night(page, '?t=17:00'); const turn = (n: number) => page.evaluate(n => (window as unknown as NightWin).__night.turn(n), n), lum = async () => { const all = await Promise.all([[20, 150, 0], [150, 170, 0], [300, 250, 0]].map(([x, y, z]) => colour(page, x, y, z))); return all.reduce((n, c) => n + sum(c), 0); };
  await page.evaluate(() => (window as unknown as NightWin).__night.dusk(Date.parse('2027-01-02T17:00:00+09:00'))); await calm(page); let was = await lum();
  for (const n of [3, 2, 1]) { await turn(n); await expect.poll(() => lampStep(page)).toBe(n); await calm(page); const now = await lum(); expect(now, `第 ${n} 段`).toBeGreaterThan(was + 6); was = now; }
  await night(page); await page.emulateMedia({ reducedMotion: 'no-preference' }); const shade = await page.evaluate(async () => {
    const s = (window as unknown as Win).__storage, n = (window as unknown as NightWin).__night, [x, y, w, h] = (n as unknown as { data: { lamp: Record<string, { box: number[] }> } }).data.lamp[s.view].box, at = () => { const d = s.ctx.getImageData(x + Math.round(w * .3), y + Math.round(h * .5), 1, 1).data; return d[0] + d[1] + d[2]; }, off = at();
    await n.turn(1); while (!n.step) await new Promise(requestAnimationFrame); await new Promise(r => setTimeout(r, 120)); return [off, at()];
  }); expect(shade[1]).toBeLessThan(shade[0] + 90);
});

test('吊燈: 白天的繩子看得到; 手指從小球旁邊往上滑不換段', async ({ page, isMobile }) => {
  await night(page, '?t=12:00'); const ball = () => page.evaluate(() => { const s = (window as unknown as Win).__storage, [x, , y] = (window as unknown as { __night: { data: { lamp: Record<string, { cord: number[] }> } } }).__night.data.lamp[s.view].cord, r = s.onScreen(x + 1, y + 2, 1, 1), v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x, y: v.top + r.y, px: [0, -12].map(dx => [...s.ctx.getImageData(x + dx, y - 20, 1, 1).data.slice(0, 3)].reduce((a, b) => a + b)) }; });
  const b = await ball(); expect(Math.abs(b.px[0] - b.px[1])).toBeGreaterThan(90); if (!isMobile) return;
  const swipe = (dy: number, type: string) => page.evaluate(([x, y, dy, type]) => { const vp = document.getElementById('srVp')!, fire = (t: string, y1: number, to: EventTarget) => to.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, pointerType: 'touch', clientX: x as number, clientY: y1 })); fire('pointerdown', y as number, vp); for (let n = 1; n < 6; n++) fire('pointermove', (y as number) + (dy as number) * n / 5, vp); fire(type as string, (y as number) + (dy as number), vp); }, [b.x, b.y, dy, type] as const);
  await swipe(0, 'pointerup'); await expect.poll(() => lampStep(page)).toBe(1); await page.waitForTimeout(400); await swipe(-60, 'pointerup'); await page.waitForTimeout(500); expect(await lampStep(page)).toBe(1); await swipe(30, 'pointerup'); await expect.poll(() => lampStep(page)).toBe(2);
});

/** 掛鐘掛在吊燈後面: 被燈蓋住的一點、露出來的一點 (螢幕上的位置) */
const behind = (page: Page) => page.evaluate(id => {
  const s = (window as unknown as Win).__storage as unknown as { view: string; layout: { items: { id: string }[]; put(i: unknown, on: string, x: number, z: number, s: number): boolean }; draw(): void; stack: { it: { id: string } | null; x: number; y: number; pic: { w: number; h: number } }[]; lamp(x: number, y: number): boolean; topAt(x: number, y: number): { it: { id: string } | null } | null; onScreen(x: number, y: number, w: number, h: number): { x: number; y: number } };
  const i = s.layout.items.find(i => i.id === id)!, [u, z] = s.view === 'iso' ? [32, 84] : [150, 118], lamp = s.lamp; if (!s.layout.put(i, 'wall', u, z, 9)) throw new Error('掛不上去'); s.draw();
  const e = s.stack.find(e => e.it?.id === id)!, v = document.getElementById('srVp')!.getBoundingClientRect(), under: number[][] = [], free: number[][] = [], near = [-4, 0, 4].flatMap(x => [-4, 0, 4].map(y => [x, y]));
  const on = (x: number, y: number) => near.map(([a, b]) => { const l = lamp.call(s, x + a, y + b); s.lamp = () => false; const own = s.topAt(x + a, y + b)?.it?.id === id; s.lamp = lamp; return own ? l ? 2 : 1 : 0; });
  for (let y = e.y; y < e.y + e.pic.h; y += 2) for (let x = e.x; x < e.x + e.pic.w; x += 2) { const q = on(x, y); if (q.every(k => k === 2)) under.push([x, y]); if (q.every(k => k === 1)) free.push([x, y]); }
  const spot = (a: number[][]) => { const [x, y] = a[a.length >> 1], r = s.onScreen(x, y, 1, 1); return { x: v.left + r.x, y: v.top + r.y }; }; return { under: spot(under), free: spot(free) };
}, CLOCK);
/** 吊燈那一塊的每一格 (不含外面一圈) */
const lampLook = (page: Page) => page.evaluate(() => { const s = (window as unknown as Win).__storage as unknown as { view: string; ctx: CanvasRenderingContext2D; lamp(x: number, y: number): boolean }, [a, b, w, h] = (window as unknown as { __night: { data: { lamp: Record<string, { box: number[] }> } } }).__night.data.lamp[s.view].box, d = s.ctx.getImageData(a, b, w, h).data, out: number[] = []; for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) if (s.lamp(a + x, b + y)) out.push(d[(y * w + x) * 4], d[(y * w + x) * 4 + 1], d[(y * w + x) * 4 + 2]); return out.join(); });

test('吊燈: 指著燈身, 樣子不變、外面一圈亮邊; 點下去換一段, 後面露出來的照樣點得到', async ({ page, isMobile }) => {
  for (const view of isMobile ? ['front'] : ['iso', 'front']) {
    await night(page, '?t=12:00', [CLOCK], [[CLOCK, 'wall', 40, 100, 0]]); if (view === 'front' && !isMobile) { await page.locator('[data-view=front]').click(); await page.waitForFunction(() => (window as unknown as Win).__storage.view === 'front'); await page.waitForLoadState('networkidle'); }
    const { under, free } = await behind(page);
    if (isMobile) { await page.touchscreen.tap(under.x, under.y); await expect.poll(() => lampStep(page)).toBe(1); await expect(page.locator('#srDlg')).toBeHidden(); await page.touchscreen.tap(free.x, free.y); await expect(page.locator('#srDlg')).toBeVisible(); return; }
    const whole = () => page.evaluate(() => (window as unknown as Win).__storage.ctx.canvas.toDataURL()); await page.mouse.move(5, 5); await page.waitForTimeout(200); const was = [await lampLook(page), await whole()];
    await page.mouse.move(under.x, under.y); await page.mouse.move(under.x + 1, under.y); await page.waitForTimeout(600); expect(await lampLook(page)).toBe(was[0]); expect(await whole()).not.toBe(was[1]);
    await page.mouse.click(under.x, under.y); await expect.poll(() => lampStep(page)).toBe(1); await expect(page.locator('#srDlg')).toBeHidden(); await page.mouse.click(free.x, free.y); await expect(page.locator('#srDlg')).toBeVisible(); expect(await lampStep(page)).toBe(1);
  }
});

test('吊燈: 布置的時候只留淡淡的框, 後面的照樣拿得到', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await night(page, '?t=12:00', [CLOCK], [[CLOCK, 'wall', 40, 100, 0]]); const { under } = await behind(page);
  const solid = await colour(page, 180, 135, 190); await arrange(page); await page.waitForTimeout(200); const faint = await colour(page, 180, 135, 190); expect(Math.abs(sum(solid) - sum(faint))).toBeGreaterThan(60);
  const where = () => page.evaluate(id => { const i = (window as unknown as Win).__storage.layout.items.find(i => i.id === id)!; return [i.x, i.z].join(); }, CLOCK), was = await where();
  await page.mouse.move(under.x, under.y); await page.mouse.down(); await page.mouse.move(under.x + 60, under.y + 20, { steps: 6 }); await page.mouse.up(); await expect.poll(where).not.toBe(was); expect(await lampStep(page)).toBe(0);
});

test('晚上布置: 能動的照樣有一圈亮邊; 蓋上就沒有, 跟原來一樣', async ({ page }) => {
  await night(page); await page.evaluate(() => (window as unknown as NightWin).__night.turn(0)); const whole = () => page.evaluate(() => { const c = (window as unknown as Win).__storage.ctx.canvas; return c.toDataURL(); }), was = await whole();
  /** 貓的輪廓左邊那一格平均多亮 */
  const side = () => page.evaluate(id => { const s = (window as unknown as Win).__storage, e = s.stack.find(e => e.it?.id === id)!, p = e.pic, g = new OffscreenCanvas(p.w, p.h).getContext('2d')!; g.drawImage(p.im, p.sx, p.sy, p.w, p.h, 0, 0, p.w, p.h); const a = g.getImageData(0, 0, p.w, p.h).data, c = s.ctx.getImageData(e.x - 1, e.y, p.w, p.h).data; let t = 0, n = 0; for (let y = 0; y < p.h; y++) { let x = 0; while (x < p.w && !a[(y * p.w + x) * 4 + 3]) x++; if (x === p.w) continue; const i = (y * p.w + x) * 4; t += c[i] + c[i + 1] + c[i + 2]; n++; } return t / n; }, CAT);
  const dark = await side(); await arrange(page); await calm(page); expect(await side()).toBeGreaterThan(dark + 150); await look(page); await calm(page); await expect.poll(whole).toBe(was);
});

test('晚上: 少載到一張圖就整個還是白天的樣子, 指著燈、點拉繩房間都還在; 一直沒回應也會先出來', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟手機一樣'); await own(page, [CAT], [[CAT, 'floor', 150, 200, 0]]); await page.emulateMedia({ reducedMotion: 'reduce' });
  const whole = () => page.evaluate(() => (window as unknown as Win).__storage.ctx.canvas.toDataURL()), on = (x: number, y: number) => page.evaluate(([x, y]) => { const r = (window as unknown as Win).__storage.onScreen(x, y, 1, 1), v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x, y: v.top + r.y }; }, [x, y]);
  for (const lost of ['**/img/room/sky/*', '**/img/room/city-*', '**/nightLight*']) {
    await page.route(lost, r => r.abort()); await open(page, '?t=21:00', false); await page.waitForLoadState('networkidle'); const was = await whole(), a = await on(653, 455), b = await on(654, 590);
    await page.mouse.move(a.x, a.y); await page.waitForTimeout(100); await page.mouse.click(b.x, b.y); await page.waitForTimeout(300); expect(await whole(), lost).toBe(was); expect(sum(await colour(page, 20, 20, 0))).toBeGreaterThan(400); await page.unroute(lost);
  }
  await page.route('**/night/night.json', () => {}); const from = Date.now(); await open(page, '?t=21:00', false); expect(Date.now() - from).toBeLessThan(8000); expect(sum(await colour(page, 20, 20, 0))).toBeGreaterThan(400);
});

test('吊燈: 按住開關不放只換一次, 連點不會一直閃', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機一進來是正面'); await night(page); const wall = page.getByRole('button', { name: '牆上的開關' }); await wall.focus(); for (let n = 0; n < 20; n++) await page.keyboard.down('Enter'); await page.keyboard.up('Enter'); await page.waitForTimeout(600); expect(await lampStep(page)).toBe(1);
  const turns = await page.evaluate(async () => { const n = (window as unknown as NightWin).__night, b = document.querySelector('#srVp button[aria-label="牆上的開關"]') as HTMLElement; await new Promise(r => setTimeout(r, 500)); let was = n.step, turns = 0; for (const t = performance.now(); performance.now() - t < 2000;) { b.click(); await new Promise(r => setTimeout(r, 40)); if (n.step !== was) { was = n.step; turns++; } } return turns; }); expect(turns).toBeLessThanOrEqual(6);
});

test('晚上布置: 東西拿走, 原地不會留一塊亮的; 情景箱的玻璃罩是透的', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await night(page, '?t=21:00', [CAT, CLOCK], [[CAT, 'floor', 150, 200, 0]]);
  await page.locator('#srLid').click(); await page.waitForTimeout(1500); await calm(page);
  const [was, now, later] = await page.evaluate(async id => {
    const s = (window as unknown as Win).__storage, L = s.layout, e = s.stack.find(e => e.it?.id === id)!, box = [e.x, e.y, e.pic.w, e.pic.h] as const, mean = () => { const d = s.ctx.getImageData(...box).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += d[i] + d[i + 1] + d[i + 2]; return t / d.length; };
    const was = mean(); L.items = L.items.filter(i => i.id !== id); s.draw(); const now = mean(); await new Promise(r => setTimeout(r, 2500)); return [was, now, mean()];
  }, CAT); expect(Math.abs(now - later)).toBeLessThan(5); expect(was - now).toBeGreaterThan(5);
  await own(page, [CAR], []); await page.evaluate(() => localStorage.clear()); await page.addInitScript(car => { localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: { [car]: 1 }, coins: 0, stock: 3, day: '2027-01-01' })); localStorage.removeItem('nishina-storage-room'); }, CAR); await page.reload(); await ready(page, false); await page.waitForLoadState('networkidle'); await calm(page);
  const [inside, outside] = await page.evaluate(() => { const s = (window as unknown as Win).__storage, e = s.stack.find(e => e.near === 'town')!, at = (dx: number) => [...s.ctx.getImageData(e.x + dx, e.y + 60, 1, 1).data.slice(0, 3)]; return [at(12), at(-8)]; }); inside.forEach((v, n) => expect(Math.abs(v - outside[n])).toBeLessThan(12));
});

test('晚上布置: 小燈泡開著, 牆上的拿走也不留痕跡; 剛開就關掉又開, 一秒不閃超過三次', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await night(page, '?t=21:00', [CLOCK], [[CLOCK, 'wall', 100, 110, 0]]); await page.locator('#srLid').click(); await page.waitForTimeout(1200); await page.evaluate(() => (window as unknown as NightWin).__night.turn(3)); await expect.poll(() => lampStep(page)).toBe(3); await calm(page);
  const [now, later] = await page.evaluate(async id => { const s = (window as unknown as Win).__storage, L = s.layout, e = s.stack.find(e => e.it?.id === id)!, box = [e.x + Math.round(e.pic.w * .3), e.y + Math.round(e.pic.h * .4), Math.round(e.pic.w * .4), Math.round(e.pic.h * .3)] as const, mean = () => { const d = s.ctx.getImageData(...box).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += d[i] + d[i + 1] + d[i + 2]; return t / (d.length / 4) / 3; }; L.items = []; s.draw(); const now = mean(); await new Promise(r => setTimeout(r, 2500)); return [now, mean()]; }, CLOCK); expect(Math.abs(now - later)).toBeLessThan(9);
  await night(page); await page.emulateMedia({ reducedMotion: 'no-preference' }); await page.getByRole('button', { name: '牆上的開關' }).focus(); await page.waitForTimeout(600);
  const late = await page.evaluate(async () => { const n = (window as unknown as NightWin).__night, b = document.querySelector('#srVp button[aria-label="牆上的開關"]') as HTMLElement, until = async (on: boolean) => { const t = performance.now(); while (!!n.step !== on && performance.now() - t < 4000) await new Promise(r => setTimeout(r, 10)); return performance.now(); }; b.click(); const on = await until(true); await new Promise(r => setTimeout(r, 730)); b.click(); await until(false); await new Promise(r => setTimeout(r, 420)); b.click(); return await until(true) - on; }); expect(late).toBeGreaterThan(1350);
});

test('晚上布置: 拿起檯燈, 它照的光跟著收掉; 放下在新的地方亮', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機測'); await night(page); await arrange(page); await calm(page); const was = sum(await colour(page, 245, 150, 0)), c = await at(page, DESK);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x - 60, c.y + 60, { steps: 5 }); await calm(page); expect(sum(await colour(page, 245, 150, 0))).toBeLessThan(was * .8);
  await page.mouse.up(); await calm(page); const l = (await where(page, DESK))!; expect(l.x).not.toBe(200); expect(sum(await colour(page, l.x + 45, l.y, 0))).toBeGreaterThan(sum(await colour(page, 20, 20, 0)) * 1.5);
});

test('天黑下來: 開著的頁自己換; 晚上那一包載不到就是白天的樣子', async ({ page, isMobile, context }) => {
  test.skip(isMobile, '跟手機一樣'); await night(page, '?t=12:00'); const noon = sum(await colour(page, 20, 20, 0));
  await page.evaluate(async () => { const w = window as unknown as NightWin, j = new Date(Date.now() + 9 * 36e5); j.setUTCHours(21, 0, 0, 0); await w.__night.dusk(j.getTime() - 9 * 36e5); w.__storage.paint(); }); await calm(page); expect(sum(await colour(page, 20, 20, 0))).toBeLessThan(noon * .5);
  const two = await context.newPage(); await own(two, [CAT], [[CAT, 'floor', 150, 200, 0]]); await two.route('**/night/night.json', r => r.abort()); await two.goto('/gacha/room/?t=21:00'); await ready(two, false); expect(sum(await colour(two, 20, 20, 0))).toBe(noon); expect((await where(two, CAT))?.on).toBe('floor');
});
