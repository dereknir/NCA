import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import type { Night } from '../src/lib/roomNight';
import { RoomLayout, type Item } from '../src/lib/roomLayout';
import type { StorageRoom } from '../src/lib/storageRoom';
import type { TownNear } from '../src/lib/townNear';
import '../src/lib/roomMoves';

// 收納房間的小地方: 看得清楚、點得到、讀得出來、不要動畫的時候真的不動
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), MODELS: string[] = ROOM.town.home.map((h: string[]) => h[0]);
const CAT = 'tokyo-marble-01', FISH = 'seiran-yuuei-02';
type Win = Window & { __storage: StorageRoom; __town: TownNear; __night: Night };

const own = (page: Page, ids: string[], items: unknown[] = []) => page.addInitScript(([ids, items]) => {
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if (!localStorage.getItem('nishina-storage-room')) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, hang: 1, items }));
}, [ids, items] as const);
const open = async (page: Page, t = '12:00') => { await page.goto(`/gacha/room/?t=${t}`); await page.waitForFunction(() => '__storage' in window && '__night' in window); await page.waitForTimeout(900); };   // 進場的時候整個房間會往上滑一點, 停好才量得準
const view = async (page: Page, v: string) => { await page.locator(`[data-view=${v}]`).evaluate(b => (b as HTMLElement).click()); await page.waitForFunction(v => (window as unknown as Win).__storage.view === v, v); };
const arrange = async (page: Page) => { await page.locator('#srLid').evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#sr.edit #srBox')).toBeVisible(); await page.waitForFunction(() => !!(window as unknown as Win).__storage.hand); await page.waitForTimeout(700); };
const town = async (page: Page) => { await page.locator('#srKeys [data-id="town"]').focus(); await page.keyboard.press('Enter'); await expect(page.locator('#srTown')).toBeVisible(); await page.waitForFunction(() => (window as unknown as Win).__town?.items.length > 0); await page.waitForTimeout(600); };

test('桌機放大一級: 左上角的站名底下有房間的時候墊底色, 縮小就拿掉', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機的站名不會壓在房間上'); await page.setViewportSize({ width: 1440, height: 900 }); await own(page, [CAT], [[CAT, 'floor', 100, 200, 0]]); await open(page); await view(page, 'iso');
  const name = page.locator('.sh-corner-home'), ground = () => name.locator('b').evaluate(b => getComputedStyle(b).backgroundColor); await expect(name).not.toHaveClass(/back/);
  await page.locator('#srIn').click(); await expect(name).toHaveClass(/back/); expect(await ground()).toBe('rgb(16, 22, 42)'); await page.locator('#srOut').click(); await expect(name).not.toHaveClass(/back/);
});

test('布置: 拉繩旁邊, 點在東西的縫隙不會拉燈; 觀賞的時候照舊拉得到', async ({ page, isMobile }) => {
  await own(page, [CAT], [[CAT, 'floor', 30, 30, 0]]); await open(page); await view(page, 'iso'); await arrange(page);
  /** 把拉繩的小球移到那一件左邊外面一點: 離小球六點、離那一件三點 */
  const at = await page.evaluate(() => {
    const { __storage: s, __night: n } = window as unknown as Win, e = s.stack.find(e => e.it)!, y = e.y + Math.round(e.pic.h / 2), px = 1 / s.zoom.s, v = s.vp.getBoundingClientRect(); let x = e.x; while (!s.topAt(x, y)?.it) x++;
    const X = Math.floor(x - 3 * px), c = n.data.lamp.iso.cord; c[0] = Math.round(X - 6 * px); c[2] = y - 2; c[1] = Math.min(c[1], y - 20); const p = s.onScreen(X, y, 1, 1); return { x: v.left + p.x + p.w / 2, y: v.top + p.y + p.h / 2, top: !!s.topAt(X, y) };
  });
  expect(at.top, '那裡是空的').toBe(false); const step = () => page.evaluate(() => (window as unknown as { __night: { want: number } }).__night.want), press = () => isMobile ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y);
  await press(); await page.waitForTimeout(600); expect(await step()).toBe(0);
  await page.locator('#srLid').evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#sr')).not.toHaveClass(/edit/); await page.waitForTimeout(600); await press(); await expect.poll(step).not.toBe(0);
});

test('同名的兩件: 讀出來的名字後面加歌名, 別件照舊', async ({ page }) => {
  await own(page, ['dress-code-05', 'plum-04', CAT, 'slow-motion-04', 'toumei-na-kuro-02'], [[CAT, 'floor', 100, 200, 0], ['slow-motion-04', 'floor', 200, 200, 0], ['toumei-na-kuro-02', 'floor', 260, 250, 0]]); await open(page); await arrange(page);
  const label = (at: string, id: string) => page.locator(`${at} [data-id="${id}"]`).getAttribute('aria-label');
  expect(await label('#srBox', 'dress-code-05')).toMatch(/^口紅，ドレスコード/); expect(await label('#srBox', 'plum-04')).toMatch(/^口紅，plum/); expect(await label('#srKeys', 'slow-motion-04')).toBe('花，スローモーション'); expect(await label('#srKeys', 'toumei-na-kuro-02')).toBe('花，透明な黒と鉄分のある赤'); expect(await label('#srKeys', CAT)).not.toContain('，');
  await page.locator('#srKeys [data-id="slow-motion-04"]').focus(); await expect.poll(() => label('#srKeys', 'slow-motion-04')).toBe('花，スローモーション，地上');
});

test('中途改成減少動態: 開到一半的電車直接到站, 不再開', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機上測'); test.slow(); await own(page, MODELS); await open(page); await town(page);
  const to = await page.waitForFunction(() => { const i = (window as unknown as Win).__town?.items.find(i => i.run?.go && Math.abs(i.run.target - i.run.x) > 5); return i && [i.id, i.run!.target]; }, null, { timeout: 30000 }).then(h => h.jsonValue()) as [string, number];
  await page.emulateMedia({ reducedMotion: 'reduce' }); const now = () => page.evaluate(id => { const t = (window as unknown as Win).__town; return [t.items.some(i => i.run), t.items.find(i => i.id === id)!.x]; }, to[0]); await expect.poll(now, { timeout: 2000 }).toEqual([false, to[1]]);
  const saved = await page.evaluate(id => JSON.parse(localStorage.getItem('nishina-storage-room')!).town.find((r: unknown[]) => r[0] === id)[1], to[0]); expect(saved).toBeCloseTo(to[1], 3);
});

test('中途改成減少動態: 小卡的轉盤停住', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機上測'); await own(page, [CAT], [[CAT, 'floor', 100, 200, 0]]); await open(page); await page.locator(`#srKeys [data-id="${CAT}"]`).focus(); await page.keyboard.press('Enter'); await expect(page.locator('#srDlg')).toBeVisible();
  const face = () => page.evaluate(() => (document.getElementById('srSpin') as HTMLCanvasElement).toDataURL()), blank = await face(); await expect.poll(face).not.toBe(blank); const was = await face(); await expect.poll(face, { intervals: [50] }).not.toBe(was);
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.waitForTimeout(150); const still = await face(); await page.waitForTimeout(500); expect(await face()).toBe(still);
});

test('中途改成減少動態: 窗外的煙火停住', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機上測'); test.setTimeout(60000); await page.addInitScript(() => localStorage.setItem('nishina-window', JSON.stringify({ v: 1, hang: { sky: 'hanabi1999-sky' } }))); await own(page, [CAT], [[CAT, 'floor', 100, 200, 0]]); await open(page, '21:00');
  const lit = () => page.evaluate(() => { const { __night: n, __storage: s } = window as unknown as Win, p = n.pane.get(s.view)!, px = new Uint32Array(s.ctx.getImageData(...p.box).data.buffer); return p.to.filter((to, i) => px[to] !== n.still[p.from[i]]).length; });
  await page.waitForTimeout(600); const base = await lit(); await expect.poll(lit, { timeout: 20000, intervals: [100] }).toBeGreaterThan(base + 150); await page.emulateMedia({ reducedMotion: 'reduce' }); await expect.poll(lit, { timeout: 2000 }).toBe(base);
  await page.waitForTimeout(1500); expect(await lit()).toBe(base);
});

test('減少動態: 放不下的縮圖不左右搖', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await own(page, [CAT, 'hot-milk-04'], [[CAT, 'floor', 100, 200, 0]]); await open(page); await arrange(page);
  const b = page.locator('#srBox [data-id="hot-milk-04"]'); await b.evaluate(b => b.classList.add('no')); expect(await b.evaluate(b => getComputedStyle(b).animationName)).toBe('none'); await page.emulateMedia({ reducedMotion: 'no-preference' }); expect(await b.evaluate(b => getComputedStyle(b).animationName)).toBe('sr-no');
});

test('收納箱的焦點框: 四邊都看得到, 沒有被箱子的圖蓋住', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤在桌機上測'); await own(page, [CAT], [[CAT, 'floor', 100, 200, 0]]); await open(page); await page.keyboard.press('Tab');
  for (const on of [false, true]) {
    await page.locator('#srLid').focus(); if (on) { await page.keyboard.press('Enter'); await page.waitForTimeout(700); } const r = (await page.locator('#srLid').boundingBox())!, pad = 6; if (on) { r.x--; r.width += 2; r.y -= 34; r.height += 30; }   // 打開的時候連蓋子一起框
    const clip = { x: Math.floor(r.x) - pad, y: Math.floor(r.y) - pad, width: Math.ceil(r.width) + 2 * pad, height: Math.ceil(r.height) + 2 * pad };
    const { data, info } = await sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer({ resolveWithObject: true }), k = info.width / clip.width, gold = (x: number, y: number) => { const i = (Math.round(y * k) * info.width + Math.round(x * k)) * 3; return data[i] > 180 && data[i + 1] > 140 && data[i + 2] < 120; };
    const along = (n: number, at: (f: number) => [number, number]) => [...Array(40)].filter((_, i) => { const [x, y] = at(i / 39); return [-2, -1, 0, 1, 2].some(d => gold(n ? x + d : x, n ? y : y + d)); }).length, [l, t, w, h] = [pad - 3, pad - 3, r.width + 6, r.height + 6];
    for (const [n, name, at] of [[0, '上', (f: number) => [l + 3 + f * (w - 6), t]], [0, '下', (f: number) => [l + 3 + f * (w - 6), t + h]], [1, '左', (f: number) => [l, t + 3 + f * (h - 6)]], [1, '右', (f: number) => [l + w, t + 3 + f * (h - 6)]]] as [number, string, (f: number) => [number, number]][]) expect(along(n, at), `${on ? '打開' : '蓋著'}, ${name}`).toBeGreaterThan(36);
  }
});

test('靠近看玻璃箱: 點箱子的上、下、左、右外面都回房間, 點箱子不會', async ({ page, isMobile }) => {
  test.slow(); await own(page, MODELS); await open(page); const press = (x: number, y: number) => isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);
  for (const side of ['中', '上', '下', '左', '右']) {
    await town(page); const at = await page.evaluate(side => {
      const t = (window as unknown as Win).__town, im = t.cv.getContext('2d', { willReadFrequently: true }) ? t.cv : null, c = document.createElement('canvas'); c.width = t.cv.width; c.height = t.cv.height; const g = c.getContext('2d')!; g.drawImage(im ?? t.cv, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, r = t.cv.getBoundingClientRect(), v = t.vp.getBoundingClientRect(); let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
      for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 200) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const k = r.width / c.width, b = { l: r.left + x0 * k, t: r.top + y0 * k, r: r.left + x1 * k, b: r.top + y1 * k }, mx = (b.l + b.r) / 2, my = (b.t + b.b) / 2, box = document.querySelector('.sr-near:not([hidden])')!.getBoundingClientRect();
      return ({ 中: [mx, my], 上: [mx, (b.t + Math.max(v.top, box.top)) / 2], 下: [mx, (b.b + Math.min(v.bottom, box.bottom)) / 2], 左: [(b.l + v.left) / 2, my], 右: [(b.r + v.right) / 2, my] } as Record<string, number[]>)[side].concat(b.t - v.top, v.bottom - b.b, b.l - v.left, v.right - b.r);
    }, side), room = ({ 中: 99, 上: at[2], 下: at[3], 左: at[4], 右: at[5] } as Record<string, number>)[side];
    if (room < 12) { await page.keyboard.press('Escape'); await expect(page.locator('#srTown')).toBeHidden(); continue; }   // 這一邊沒有空的地方
    await press(at[0], at[1]); if (side === '中') { await page.waitForTimeout(300); const dlg = page.locator('#srDlg'); if (await dlg.isVisible()) await page.keyboard.press('Escape'); await expect(page.locator('#srTown')).toBeVisible(); await page.keyboard.press('Escape'); }
    await expect(page.locator('#srTown'), side).toBeHidden(); await page.waitForTimeout(300);
  }
});

test('金魚放下來的架子放得進長邊櫃的格子', () => {
  const L = new RoomLayout(ROOM.things), it = { id: FISH, on: 3, x: 0, y: 0, z: 0, k: 0 } as Item; expect(ROOM.things[`${FISH}-stand`].size[2]).toBe(26.5); expect([1, 2, 3, 4, 5, 6, 7, 8].filter(c => L.put(it, c, 0, 0, 200))).not.toEqual([]);
});
