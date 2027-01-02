import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { StorageRoom } from '../src/lib/storageRoom';

// 房間裡的小物轉四分之一圈: 中間每一張是真的轉過去的樣子 (src/lib/itemTurn.ts), 停下來是原本的圖
const CAT = 'tokyo-marble-01', MUG = 'hot-milk-04', OVEN = 'are-ga-koi-02', TUB = 'cranberry-jam-02', FILES = JSON.parse(readFileSync('public/gacha/room/turn/turn.json', 'utf8')) as Record<string, string>;
type View = 'iso' | 'front';
type Shot = { from: number; to: number; t: number; drawn: boolean };
type Win = Window & { __storage: StorageRoom; __night?: { turn(n: number): void; step: number; tone: string; lights?: { job: unknown; cur: unknown } }; shots: Shot[] };

const start = async (page: Page, { view = 'iso' as View, edit = true, t = '12:00', own = [CAT, MUG], items = [[CAT, 'floor', 150, 180, 0]] as unknown[][] } = {}) => {
  await page.addInitScript(([own, items]) => {
    localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((own as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
    localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
  }, [own, items] as const);
  await page.goto(`/gacha/room/?t=${t}`); await page.waitForFunction(() => '__storage' in window); await page.click(`[data-view=${view}]`); await expect(page.locator(`[data-view=${view}]`)).toHaveAttribute('aria-pressed', 'true');
  if (edit) { await page.locator('#srLid').evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#sr.edit')).toBeVisible(); await page.evaluate(async () => { await Promise.all(document.getElementById('srBox')!.getAnimations().map(a => a.finished)); }); }
};
/** 這一件的格子載到了 */
const loaded = (page: Page, id: string) => page.waitForFunction(id => { const s = (window as unknown as Win).__storage; return !!s.between?.({ id, view: s.view, from: 0, to: 1, t: .5, up: 0, at: [0, 0] }); }, id);
const at = (page: Page, id: string) => page.evaluate(id => { const s = (window as unknown as Win).__storage, r = s.rect(s.layout.items.find(i => i.id === id)!)!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, id);
const side = (page: Page, id: string) => page.evaluate(id => (window as unknown as Win).__storage.layout.items.find(i => i.id === id)!.k, id);
/** 記下畫中間每一張的時候問了什麼 */
const watch = (page: Page) => page.evaluate(() => { const w = window as unknown as Win, { between } = w.__storage; w.shots = []; w.__storage.between = q => { const p = between!(q); w.shots.push({ from: q.from, to: q.to, t: q.t, drawn: !!p }); return p; }; });
const shots = (page: Page) => page.evaluate(() => (window as unknown as Win).shots);
const stopped = (page: Page) => expect.poll(() => page.evaluate(async () => { const s = (window as unknown as Win).__storage; await new Promise(r => setTimeout(r, 150)); return s.spinning; })).toBe(false);
/** 現在畫面上的, 跟整間重新畫一次的差幾個點 */
const jump = (page: Page) => page.evaluate(() => {
  const s = (window as unknown as Win).__storage, { width: W, height: H } = s.ctx.canvas, get = () => s.ctx.getImageData(0, 0, W, H).data, was = get(); (s as unknown as { still: { key: string } }).still.key = ''; s.draw(); const now = get();
  let n = 0; for (let p = 0; p < was.length; p += 4) if (was[p] !== now[p] || was[p + 1] !== now[p + 1] || was[p + 2] !== now[p + 2]) n++; return n;
});

for (const view of ['iso', 'front'] as const) test(`連點三下就是轉三次, 一次一面, 中間都畫得出來; 停下來跟原本的圖一樣 (${view})`, async ({ page }) => {
  await start(page, { view }); await loaded(page, CAT); await watch(page); const c = await at(page, CAT);
  for (let n = 0; n < 3; n++) { await page.mouse.click(c.x, c.y); await page.waitForTimeout(60); }
  expect(await side(page, CAT)).toBe(3); await stopped(page); const all = await shots(page), turns = [...new Set(all.map(q => `${q.from}${q.to}`))];
  expect(turns).toEqual(['01', '12', '23']); expect(all.every(q => q.drawn)).toBe(true); for (const k of turns) { const ts = all.filter(q => `${q.from}${q.to}` === k).map(q => q.t); expect(ts).toEqual([...ts].sort((a, b) => a - b)); }
  expect(await jump(page)).toBe(0);
});

test('要轉的那一面在兩頭都是原本的圖: 開始和停下來不會跳', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟桌機同一段'); await start(page); await loaded(page, CAT);
  const r = await page.evaluate(id => {
    const s = (window as unknown as Win).__storage, i = s.layout.items.find(i => i.id === id)!, art = (s as unknown as { artOf(id: string): { body: { im: unknown; sx: number }[] } }).artOf(id), S = s as unknown as { shot(i: unknown): { im: unknown; sx: number } | null; acts: WeakMap<object, { from: number; ms: number; at?: number }[]> };
    const c = s.rect(i)!, v = document.getElementById('srVp')!.getBoundingClientRect(), o = { clientX: v.left + c.x + c.w / 2, clientY: v.top + c.y + c.h / 2, bubbles: true, pointerId: 1, isPrimary: true, button: 0 }, el = document.elementFromPoint(o.clientX, o.clientY)!;
    el.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 })); el.dispatchEvent(new PointerEvent('pointerup', o));
    const a = S.acts.get(i)![0], see = (t: number) => { a.from = performance.now() - a.ms * t; a.at = undefined; const p = S.shot(i)!; return art.body.findIndex(b => b.im === p.im && b.sx === p.sx); }; return [see(.02), see(.5), see(.97)];
  }, CAT);
  expect(r).toEqual([0, -1, 1]);
});

test('畫到一半剛好轉完: 再畫一次, 不會一直當成還在轉', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟桌機同一段'); await start(page); await loaded(page, CAT); const c = await at(page, CAT); await page.mouse.click(c.x, c.y);
  const mid = await page.evaluate(id => {
    const s = (window as unknown as Win).__storage, S = s as unknown as { acts: WeakMap<object, { from: number; ms: number }[]>; order(i: unknown): unknown; frame: number }, a = S.acts.get(s.layout.items.find(i => i.id === id)!)![0], real = performance.now, { order } = S; let now = a.from + a.ms - 1;
    performance.now = () => now; S.order = i => { now = a.from + a.ms + 1; return order.call(s, i); }; cancelAnimationFrame(S.frame); S.frame = 0; s.draw(); performance.now = real; S.order = order; a.from = -1e6; return s.spinning;
  }, CAT);
  expect(mid).toBe(true); await stopped(page); expect(await jump(page)).toBe(0);
});

test('格子最多的那一件轉到一半沒有破洞', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟桌機同一段'); await start(page, { own: [TUB], items: [[TUB, 'floor', 130, 150, 0]] }); await loaded(page, TUB);
  const holes = await page.evaluate(id => [0, 1, 2, 3].map(k => {
    const p = (window as unknown as Win).__storage.between!({ id, view: 'iso', from: k, to: (k + 1) % 4, t: .5, up: 0, at: [0, 0] })!, g = document.createElement('canvas'); g.width = p.w; g.height = p.h; const c = g.getContext('2d')!; c.drawImage(p.im, 0, 0); const d = c.getImageData(0, 0, p.w, p.h).data, on = (x: number, y: number) => d[(y * p.w + x) * 4 + 3] > 0;
    const out = new Uint8Array(p.w * p.h), todo = [0]; while (todo.length) { const q = todo.pop()!, x = q % p.w, y = q / p.w | 0; if (out[q] || on(x, y)) continue; out[q] = 1; if (x) todo.push(q - 1); if (x < p.w - 1) todo.push(q + 1); if (y) todo.push(q - p.w); if (y < p.h - 1) todo.push(q + p.w); }   // 從外面走得到的不算洞
    let n = 0; for (let q = 0; q < out.length; q++) if (!out[q] && !on(q % p.w, q / p.w | 0)) n++; return n;
  }), TUB);
  expect(Math.max(...holes), holes.join()).toBeLessThan(40);
});

test('減少動態: 直接換面, 中間一張都不畫', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟桌機同一段'); await page.emulateMedia({ reducedMotion: 'reduce' }); await start(page); await loaded(page, CAT); await watch(page);
  const c = await at(page, CAT); await page.mouse.click(c.x, c.y); await stopped(page); expect(await side(page, CAT)).toBe(1); expect(await shots(page)).toEqual([]); expect(await jump(page)).toBe(0);
});

for (const [why, stop] of [['清單', '**/room/turn/turn.json'], ['那一件', `**/room/turn/${CAT}-iso.json*`]]) test(`格子載不到 (${why}): 直接換面, 沒有錯誤`, async ({ page, isMobile }) => {
  test.skip(isMobile, '跟桌機同一段'); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); await page.route(stop, r => r.abort()); const lost = page.waitForEvent('requestfailed', r => r.url().includes('/room/turn/')); await start(page); await lost; await watch(page);
  const c = await at(page, CAT); await page.mouse.click(c.x, c.y); await stopped(page); expect(await side(page, CAT)).toBe(1); expect(await shots(page)).toEqual([]); expect(await jump(page)).toBe(0); expect(errors).toEqual([]);
});

test('布置之前什麼都不載; 打開只載房間裡的, 箱子裡的拿出來才載; 換視角載那個視角的', async ({ page }) => {
  const got: string[] = []; page.on('request', r => { const m = /\/room\/turn\/(.+)\.json/.exec(r.url()); if (m) got.push(m[1]); });
  await start(page, { edit: false }); await page.waitForLoadState('networkidle'); expect(got).toEqual([]); expect(await page.evaluate(() => (window as unknown as Win).__storage.between)).toBeNull();
  await page.locator('#srLid').evaluate(b => (b as HTMLElement).click()); await expect.poll(() => got).toEqual(['turn', `${CAT}-iso`]);
  await page.locator(`#srBox [data-id="${MUG}"]`).focus(); await page.keyboard.press('Enter'); await expect.poll(() => got).toEqual(['turn', `${CAT}-iso`, `${MUG}-iso`]);
  await page.click('[data-view=front]'); await expect.poll(() => [...got].sort()).toEqual(['turn', `${CAT}-iso`, `${CAT}-front`, `${MUG}-iso`, `${MUG}-front`].sort());
});

test('布置的時候換到別間: 那一間的小物也載', async ({ page, isMobile }) => {
  test.skip(isMobile, '跟桌機同一段'); await start(page); await loaded(page, CAT);
  await page.evaluate(id => { const w = window as unknown as { __swap(s: object): unknown; __storage: StorageRoom }; w.__swap({ own: () => (i: string) => i === id, read: () => ({ v: 1, items: [[id, 'floor', 100, 200, 0]] }), write: () => {} }); w.__storage.draw(); }, MUG); await loaded(page, MUG);
});

test('房間放得下的每一件, 兩種視角都有格子', () => {
  const things = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')).things as Record<string, { tray?: unknown; rest: string }>, miss = Object.keys(things).filter(i => !['sideboard', 'tray', 'town', 'rinne-02-stand'].includes(i) && !things[i].tray && !['wall', 'hook', 'hang', 'lean'].includes(things[i].rest))   // 掛著的不轉, 肥皂泡直接換面
    .flatMap(i => [`${i}-iso`, `${i}-front`]).filter(k => !FILES[k]);
  expect(miss).toEqual([]);
});

// 0 關, 1 全亮, 2 一圈, 3 小燈泡
for (const [step, name] of [[0, '關燈'], [3, '小燈泡'], [1, '全亮']] as const) test(`晚上 (${name}) 轉的時候亮度不跳, 不會閃出白天`, async ({ page, isMobile }) => {
  test.skip(isMobile, '跟桌機同一段'); test.setTimeout(60_000); await start(page, { t: '21:00', own: [CAT, OVEN], items: [[CAT, 'floor', 150, 180, 0], [OVEN, 'floor', 220, 120, 0]] });
  const calm = () => expect.poll(() => page.evaluate(async () => { const n = (window as unknown as Win).__night; await new Promise(r => setTimeout(r, 120)); return !!n && !n.lights?.job && !!n.lights?.cur; }), { timeout: 20000 }).toBe(true);
  await page.waitForFunction(() => !!(window as unknown as Win).__night); await page.evaluate(n => (window as unknown as Win).__night!.turn(n), step); await calm(); await page.waitForTimeout(900); await calm();
  for (const id of [CAT, OVEN]) {
    await loaded(page, id); await watch(page); const c = await at(page, id);
    const film = page.evaluate(([x, y]) => new Promise<number[]>(done => {
      const s = (window as unknown as Win).__storage, el = s.ctx.canvas, b = el.getBoundingClientRect(), k = el.width / b.width, R = 24, out: number[] = [], real = performance.now.bind(performance), from = real(); performance.now = () => from + (real() - from) / 3;
      const look = () => { const d = s.ctx.getImageData((x - b.left) * k - R, (y - b.top) * k - R, 2 * R, 2 * R).data; let t = 0; for (let n = 0; n < d.length; n += 4) t += d[n] + d[n + 1] + d[n + 2]; out.push(t / (4 * R * R * 3)); if (real() - from < 2200) requestAnimationFrame(look); else { performance.now = real; done(out); } }; look();
    }), [c.x, c.y]);
    await page.mouse.click(c.x, c.y); const light = await film, lo = Math.min(light[0], light.at(-1)!), hi = Math.max(light[0], light.at(-1)!); expect((await shots(page)).filter(q => q.drawn).length).toBeGreaterThan(5);
    expect(Math.max(...light), `${id} 最亮`).toBeLessThan(hi * 1.25 + 4); expect(Math.min(...light), `${id} 最暗`).toBeGreaterThan(lo * .75 - 4); await calm();
  }
});
