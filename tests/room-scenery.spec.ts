import { test, expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import { PANE, type Night } from '../src/lib/roomNight';
import type { RoomTower } from '../src/lib/roomTower';
import type { StorageRoom } from '../src/lib/storageRoom';
import { fullHouse } from './full-house';

// 收納房間和小樓的窗外: 主房間掛哪一張 (存檔 nishina-window), 這裡就是哪一張
type Win = Window & { __storage: StorageRoom; __tower: RoomTower; __night: Night };
const IMG = 'public/img/room', SEA = { far: 'rendezvous_sea-far' }, TOWN = { far: 'tadaima_shibuya-far' }, BRANCH = { near: 'plum_branch-near' }, FIRE = { sky: 'hanabi1999-sky' };
const LIGHTS = [['d', '12:00'], ['h', '17:00'], ['k', '17:10'], ['n', '21:00']] as const;

const hang = (page: Page, h: object) => page.addInitScript(h => { if (!localStorage.getItem('nishina-window')) localStorage.setItem('nishina-window', JSON.stringify({ v: 1, hang: h })); }, h);
const ready = (page: Page) => page.waitForFunction(() => (window as unknown as Win).__tower?.state.rooms > 0 && !!(window as unknown as Win).__night);
const open = async (page: Page, t = '12:00') => { await fullHouse(page); await page.goto(`/gacha/room/?t=${t}`); await ready(page); };
const view = async (page: Page, v: 'iso' | 'front') => { await page.locator(`[data-view="${v}"]`).click(); await page.waitForFunction(v => { const w = window as unknown as Win; return w.__storage.view === v && w.__night.pane.get(v)?.at === w.__night.mark; }, v); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); };
/** 窗外現在那一張 (352 × 208), 一格一個數字 */
const outside = (page: Page) => page.evaluate(() => [...(window as unknown as Win).__night.still]);
/** 照清單疊起來該長什麼樣子: 天空 → 大樓或遠景 → 近景 */
async function expected(page: Page, t: string, h: { far?: string; near?: string }) {
  const cut = { left: PANE.x, top: PANE.y, width: PANE.w, height: PANE.h }, sky = await page.evaluate(() => (window as unknown as Win).__night['sky']), over = [h.far ? `${IMG}/win/${h.far}-${t}.webp` : await sharp(`${IMG}/city-${t}.webp`).extract(cut).png().toBuffer(), ...h.near ? [`${IMG}/win/${h.near}-${t}.webp`] : []];
  const px = await sharp(await sharp(`${IMG}/sky/${sky}.webp`).extract(cut).png().toBuffer()).composite(over.map(input => ({ input }))).ensureAlpha().raw().toBuffer(); return px;
}
const far = (a: number, b: Buffer, i: number) => [0, 1, 2].some(c => Math.abs((a >> (c * 8) & 255) - b[i * 4 + c]) > 3);
/** 畫面上窗玻璃的每一格跟窗外那張對不上的有幾成 (前面擋著小物的本來就對不上) */
const wrong = (page: Page) => page.evaluate(() => { const { __night: n, __storage: s } = window as unknown as Win, p = n.pane.get(s.view)!, px = new Uint32Array(s.ctx.getImageData(...p.box).data.buffer); return p.to.filter((to, i) => px[to] !== n.still[p.from[i]]).length / p.to.length; });
/** 小樓第 2 到 8 間的窗, 中間那一塊的平均顏色 (第一間的燈剛開頁的時候還在亮起來, 不看) */
const small = (page: Page) => page.evaluate(async () => {
  const c = document.querySelector<HTMLCanvasElement>('#srTower canvas')!, { rooms, size } = (window as unknown as { __tower: { data: { rooms: number[][]; size: number[] } } }).__tower.data;
  return rooms.slice(1).map(([x, w, f]) => { const h = Math.round(w * 682 / 716), d = c.getContext('2d')!.getImageData(Math.round(x + w * .6), Math.round(size[2] - f - h + h * .24), 5, 3).data, sum = [0, 0, 0]; for (let i = 0; i < d.length; i++) if (i % 4 < 3) sum[i % 4] += d[i] / 15; return sum.map(Math.round); });
});

for (const [t, time] of LIGHTS) test(`掛哪一張, 窗外就是哪一張: ${t}`, async ({ page }) => {
  await hang(page, SEA); await open(page, time); const want = await expected(page, t, SEA), got = await outside(page);
  expect(got.filter((c, i) => far(c, want, i)).length, '跟清單上的圖疊起來一樣').toBe(0);
  for (const v of ['iso', 'front'] as const) { await view(page, v); expect(await wrong(page), v).toBeLessThan(.25); }
});

test('只有近景: 後面還是天空和大樓; 窗框、窗簾、房間一格都沒變', async ({ page }) => {
  await open(page); const plain: number[][] = [], grab = () => page.evaluate(() => { const { ctx, cv } = (window as unknown as Win).__storage; return [...new Uint32Array(ctx.getImageData(0, 0, cv.width, cv.height).data.buffer)]; });
  await page.emulateMedia({ reducedMotion: 'reduce' }); for (const v of ['iso', 'front'] as const) { await view(page, v); plain.push(await grab()); }
  await page.evaluate(h => { localStorage.setItem('nishina-window', JSON.stringify({ v: 1, hang: h })); dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }, BRANCH);   // 換好了按上一頁回來
  await page.waitForFunction(() => (window as unknown as { __night: { small: unknown } }).__night.small); const want = await expected(page, 'd', BRANCH), got = await outside(page); expect(got.filter((c, i) => far(c, want, i)).length).toBe(0);
  for (const v of ['front', 'iso'] as const) {
    await view(page, v); const now = await grab(), was = plain[v === 'iso' ? 0 : 1], glass = new Set(await page.evaluate(v => { const { __night: n, __storage: s } = window as unknown as Win, { to, box: [l, t, w] } = n.pane.get(v)!; return to.map(i => (Math.floor(i / w) + t) * s.cv.width + i % w + l); }, v));
    const moved = now.flatMap((c, i) => c === was[i] ? [] : i); expect(moved.length, v).toBeGreaterThan(1500); expect(moved.filter(i => !glass.has(i)), v).toEqual([]);
  }
});

test('小樓每一間的窗外都是同一張, 換一張一眼看得出來; 沒掛的時候照舊', async ({ page }) => {
  await open(page); await expect.poll(async () => (await small(page))[5][2]).toBeGreaterThan(60); const plain = await small(page);
  const swap = async (h: object) => { const was = JSON.stringify(await small(page)); await page.evaluate(h => { localStorage.setItem('nishina-window', JSON.stringify({ v: 1, hang: h })); dispatchEvent(new StorageEvent('storage', { key: 'nishina-window' })); }, h); await expect.poll(async () => JSON.stringify(await small(page))).not.toBe(was); return small(page); };
  const sea = await swap(SEA), town = await swap(TOWN); for (let n = 0; n < 7; n++) { const d = (a: number[], b: number[]) => Math.hypot(...a.map((v, c) => v - b[c])); expect(d(sea[n], plain[n]), `第 ${n + 2} 間`).toBeGreaterThan(40); expect(d(sea[n], town[n]), `第 ${n + 2} 間`).toBeGreaterThan(25); }
  await page.evaluate(h => localStorage.setItem('nishina-window', JSON.stringify({ v: 1, hang: h })), SEA); await page.reload(); await ready(page); await expect.poll(async () => JSON.stringify(await small(page)), '一開頁就掛著的').toBe(JSON.stringify(sea));
  expect(await swap({})).toEqual(plain);
});

test('兩個分頁: 主房間那邊換了, 這邊馬上換', async ({ page, context }) => {
  await open(page); const other = await context.newPage(); await other.goto('/offline.html'); await other.evaluate(h => localStorage.setItem('nishina-window', JSON.stringify({ v: 1, hang: h })), TOWN);
  await page.waitForFunction(() => (window as unknown as { __night: { small: unknown } }).__night.small); const want = await expected(page, 'd', TOWN), got = await outside(page); expect(got.filter((c, i) => far(c, want, i)).length).toBe(0);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); expect(await wrong(page), '畫面上也換了').toBeLessThan(.25);
});

test('沒掛就什麼都不載; 掛了只載那一張、現在這種光的', async ({ page, context }) => {
  const got: string[] = [], note = (p: Page) => p.on('request', r => { const u = new URL(r.url()).pathname; if (/room-window|roomScenery|\/win\//.test(u)) got.push(u.replace(/.*\//, '').replace(/^roomScenery.*/, 'roomScenery')); });
  note(page); await open(page); await page.waitForLoadState('networkidle'); expect(got).toEqual([]);
  const other = await context.newPage(); note(other); await hang(other, SEA); await open(other); await other.waitForLoadState('networkidle'); expect([...new Set(got)].sort()).toEqual(['rendezvous_sea-far-d.webp', 'room-window.js', 'roomScenery', 'scenes.json']);
});

test('窗景載不到: 房間照舊打得開, 窗外是原本的天空', async ({ page }) => {
  await hang(page, SEA); for (const lost of ['**/js/room-window.js', '**/win/scenes.json']) {
    await page.route(lost, r => r.abort()); await open(page); const want = await expected(page, 'd', {}), got = await outside(page); expect(got.filter((c, i) => far(c, want, i)).length, lost).toBe(0); expect(await wrong(page)).toBeLessThan(.25); await page.unroute(lost);
  }
});

test('煙火: 一開頁就會自己放, 只動窗玻璃; 減少動態就停著', async ({ page }) => {
  test.setTimeout(60000); await hang(page, FIRE); await open(page, '21:00');
  const grab = () => page.evaluate(() => { const { __night: n, __storage: s } = window as unknown as Win, p = n.pane.get(s.view)!; let lit = 0; const px = new Uint32Array(s.ctx.getImageData(...p.box).data.buffer), still = p.to.map((to, i) => px[to] === n.still[p.from[i]] ? 0 : 1); still.forEach(v => { lit += v; }); return lit; });
  await page.evaluate(() => new Promise(r => setTimeout(r, 600))); const base = await grab(); await expect.poll(grab, { timeout: 20000, intervals: [200] }).toBeGreaterThan(base + 150);
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.reload(); await ready(page); expect(await page.evaluate(() => (window as unknown as { __night: { scene: { moving: boolean } } }).__night.scene.moving)).toBe(false);
});
