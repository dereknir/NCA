import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { StorageRoom } from '../src/lib/storageRoom';
import type { TownTurn } from '../src/lib/townTurn';
import type { TrayTurn } from '../src/lib/trayTurn';

// 近看轉著看 (情景箱、收藏盤): 拖著轉、停在八個地方、從背面也擺得了; 沒有顯示卡的也一樣, 格子載不到才照原本的圖
const THINGS = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')).things, TRAY14 = Object.keys(THINGS).filter(i => THINGS[i].tray);
const FOIL = 'himitsu-kichi-03', BUTTONS = 'momo-03', CAR = 'suisen-02';
type Win = Window & { __storage: StorageRoom; __tray: TrayTurn; __town: TownTurn };
type Kind = 'tray' | 'town';
const VP = { tray: '#srNear', town: '#srTown' };

/** 轉著看的只在桌機跑一次, 不看動畫的用「減少動態」 */
const heavy = (isMobile: boolean) => { test.skip(isMobile, '跟桌機同一段'); test.setTimeout(180_000); };
const start = async (page: Page, kind: Kind, { edit = false, twice = false } = {}) => {
  await page.addInitScript(({ tray, car }) => {
    if (localStorage.getItem('nishina-gacha-objects')) return;
    localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries([...tray, car].map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
    localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items: [['tokyo-marble-01', 'floor', 100, 200, 0], [tray[0], 'tray', 23.9, 1.7, 0], [tray[1], 'tray', 13.5, 19.5, 0]] }));
  }, { tray: [FOIL, BUTTONS, 'tokyo-marble-01'], car: CAR });
  await page.goto('/gacha/room/'); await page.waitForFunction(() => '__storage' in window); await open(page, kind, edit, twice);
};
const open = async (page: Page, kind: Kind, edit = false, twice = false) => {
  const c = await page.evaluate(k => { const r = (window as unknown as Win).__storage.nearRect(k)!, v = document.getElementById('srVp')!.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, kind);
  await page.mouse.click(c.x, c.y); if (twice) { await page.waitForTimeout(250); await page.mouse.click(c.x, c.y); } await expect(page.locator(VP[kind])).toBeVisible(); await page.waitForFunction(k => { const t = (window as unknown as Win)[`__${k}`]; return (t as unknown as { near?: object })?.near && t.items.every(i => t.rect(i as never)); }, kind, { timeout: 45000 }); await page.waitForTimeout(700);
  const lid = page.locator('#srLid'); if (await lid.getAttribute('aria-expanded') !== String(edit)) await lid.evaluate(b => (b as HTMLElement).click()); await (edit ? expect(page.locator('#sr.edit')).toBeVisible() : expect(page.locator('#srBox')).toBeHidden()); await page.waitForTimeout(400);
};
const angle = (page: Page, kind: Kind) => page.evaluate(k => { const d = (window as unknown as Win)[`__${k}`].dial; return d ? (d.busy ? 'busy' : d.angle) : 'none'; }, kind);
const face = (page: Page, kind: Kind, a: number) => page.evaluate(([k, a]) => { const t = (window as unknown as Win)[`__${k}`], d = t.dial as unknown as { angle: number; to: number }; d.angle = d.to = a; t.draw(); }, [kind, a] as const);
const middle = async (page: Page, kind: Kind) => { const b = (await page.locator(VP[kind]).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
/** 一件的中心在螢幕上的哪裡; 它往箱子的 (dx, dy) 公分走, 螢幕上是多少 */
const spot = (page: Page, kind: Kind, id: string, dx = 0, dy = 0) => page.evaluate(([k, id, dx, dy]) => {
  const w = window as unknown as Win, t = w[`__${k}`], v = t.vp.getBoundingClientRect(), i = t.items.find(i => i.id === id)!, r = t.rect(i as never)!, g = k === 'town' ? 12 : 24, T = (t as unknown as { turner: { at(x: number, y: number, z: number): number[] } }).turner, a = T.at(0, 0, 0), b = T.at(dx * g, dy * g, 0);
  return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2, dx: (b[0] - a[0]) * t.zoom.s, dy: (b[1] - a[1]) * t.zoom.s };
}, [kind, id, dx, dy] as const);

for (const kind of ['tray', 'town'] as const) test(`沒有顯示卡也轉得動: ${kind === 'tray' ? '收藏盤' : '情景箱'}跟著手轉, 一張一張都在變, 停下來是完整的一張`, async ({ page, isMobile }) => {
  heavy(isMobile); await start(page, kind); expect(await page.evaluate(k => !!((window as unknown as Win)[`__${k}`] as unknown as { turner: { gl?: unknown } }).turner.gl, kind)).toBe(false);      // 測試的機器沒有顯示卡: 不經過 WebGL 的那一種
  const c = await middle(page, kind), seen = new Set<string>(), angles = new Set<number>(), look = () => page.evaluate(k => { const t = (window as unknown as Win)[`__${k}`], { cv, turner } = t as unknown as { cv: HTMLCanvasElement; turner: { plan: { size: number[] } } }; return { a: t.dial.angle, px: cv.toDataURL().length + cv.toDataURL().slice(-400), w: cv.width, full: turner.plan.size[0], shown: cv.getBoundingClientRect().width }; }, kind), at0 = await look(); expect(at0.w).toBe(at0.full);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); for (let k = 1; k <= 8; k++) { await page.mouse.move(c.x - k * 37, c.y, { steps: 2 }); await page.waitForTimeout(60); const now = await look(); seen.add(now.px); angles.add(now.a); expect(Math.abs(now.shown - at0.shown)).toBeLessThan(1.5); } await page.mouse.up();
  expect(angles.size).toBeGreaterThan(5); expect(seen.size).toBeGreaterThan(5); await expect.poll(() => angle(page, kind), { timeout: 60000 }).not.toBe('busy'); await page.waitForTimeout(100); const end = await look(); expect(end.a % 45).toBe(0); expect(end.a).not.toBe(315); expect(end.w).toBe(end.full);
});

test('格子載不到: 退回原本的圖, 東西都還在', async ({ page }) => {
  await page.route('**/tray/turn/_base.json*', r => r.abort()); await start(page, 'tray'); expect(await angle(page, 'tray')).toBe('none'); expect(await page.evaluate(() => (window as unknown as Win).__tray.items.length)).toBe(2);
});

test('顯示卡夠快, 可是編不過: 改用不用顯示卡的, 照樣轉得動', async ({ page, isMobile }) => {
  heavy(isMobile); await page.addInitScript(() => { const P = WebGL2RenderingContext.prototype, draw = P.drawArrays, ask = P.getProgramParameter; P.drawArrays = function (m, f, n) { if (n !== 2e5) draw.call(this, m, f, n); }; P.getProgramParameter = function (p, k) { Object.assign(window, { __asked: true }); return k === this.LINK_STATUS ? false : ask.call(this, p, k); }; });
  await start(page, 'tray'); expect(await page.evaluate(() => '__asked' in window)).toBe(true); expect(await angle(page, 'tray')).toBe(315); await page.keyboard.press('ArrowRight'); await expect.poll(() => angle(page, 'tray'), { timeout: 60000 }).toBe(270);
  expect(await page.evaluate(() => { const { cv } = (window as unknown as Win).__tray as unknown as { cv: HTMLCanvasElement }; return document.getElementById('srNearCv') === cv && !!cv.getContext('2d'); })).toBe(true);
});

test('還在載的時候連點: 只建一份, 畫在看得到的那張畫布上', async ({ page, isMobile }) => {
  heavy(isMobile); await page.emulateMedia({ reducedMotion: 'reduce' }); await page.route('**/tray/turn/_base.json*', async r => { await new Promise(d => setTimeout(d, 600)); await r.continue(); });
  await start(page, 'tray', { twice: true }); expect(await angle(page, 'tray')).toBe(315); expect(await page.evaluate(() => { const { cv } = (window as unknown as Win).__tray as unknown as { cv: HTMLCanvasElement }; return cv.isConnected && document.getElementById('srNearCv') === cv; })).toBe(true);
});

test('收藏盤拖著轉: 一打開是正面, 放手停在八個地方裡的一個; 左右鍵也轉; 點一下還是看出處', async ({ page, isMobile }) => {
  heavy(isMobile); await start(page, 'tray'); expect(await angle(page, 'tray')).toBe(315); const c = await middle(page, 'tray');
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x - 30, c.y, { steps: 3 }); await page.mouse.move(c.x - 260, c.y + 5, { steps: 5 }); await page.waitForTimeout(250); await page.mouse.up();
  await expect.poll(() => angle(page, 'tray'), { timeout: 60000 }).not.toBe('busy'); const a = await angle(page, 'tray') as number; expect(a % 45).toBe(0); expect(a).not.toBe(315); await expect(page.locator('#srDlg')).toBeHidden();
  await page.keyboard.press('ArrowRight'); await expect.poll(() => angle(page, 'tray'), { timeout: 60000 }).toBe((a + 315) % 360);
  await face(page, 'tray', 180); const p = await spot(page, 'tray', FOIL); await page.mouse.click(p.x, p.y); await expect(page.locator('#srDlg')).toBeVisible();
});

test('不要動畫的人: 拖和左右鍵都直接換過去', async ({ page, isMobile }) => {
  heavy(isMobile); await page.emulateMedia({ reducedMotion: 'reduce' }); await start(page, 'tray');
  await page.keyboard.press('ArrowLeft'); expect(await angle(page, 'tray')).toBe(0); await page.keyboard.press('ArrowLeft'); expect(await angle(page, 'tray')).toBe(45);
});

test('收藏盤從背面擺: 跟著手走, 位置還是盤子自己的, 看到哪一面不存', async ({ page, isMobile }) => {
  heavy(isMobile); await page.emulateMedia({ reducedMotion: 'reduce' }); await start(page, 'tray', { edit: true }); const was = await page.evaluate(id => { const i = (window as unknown as Win).__tray.items.find(i => i.id === id)!; return [i.u!, i.v!]; }, BUTTONS);
  await face(page, 'tray', 135); const p = await spot(page, 'tray', BUTTONS, -2, 0); expect(p.dx).toBeGreaterThan(8);   // 從背面看, 往盤子的左邊是往畫面的右邊
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + p.dx / 2, p.y + p.dy / 2, { steps: 4 }); await page.mouse.move(p.x + p.dx, p.y + p.dy, { steps: 4 }); await page.mouse.up();
  const now = await page.evaluate(id => { const i = (window as unknown as Win).__tray.items.find(i => i.id === id)!; return [i.u!, i.v!]; }, BUTTONS); expect(Math.abs(now[0] - (was[0] - 2))).toBeLessThan(.35); expect(Math.abs(now[1] - was[1])).toBeLessThan(.35); expect(await angle(page, 'tray')).toBe(135);
  await page.reload(); await page.waitForFunction(() => '__storage' in window); await open(page, 'tray'); expect(await angle(page, 'tray')).toBe(315); expect(await page.evaluate(id => { const i = (window as unknown as Win).__tray.items.find(i => i.id === id)!; return [i.u!, i.v!]; }, BUTTONS)).toEqual(now);
});

test('收藏盤能放的每一件, 格子都打包了, 四個方向都有東西', () => {
  const plan = JSON.parse(readFileSync('public/gacha/room/tray/turn/turn.json', 'utf8')); expect(Object.keys(plan.turn).sort()).toEqual([...TRAY14].sort());
  for (const id of TRAY14) { const { parts, gz } = JSON.parse(readFileSync(`public/gacha/room/tray/turn/${id}.json`, 'utf8')); expect(parts[id].n).toBeGreaterThan(100); expect(parts[id].dup.length).toBe(4); expect(gz.length).toBeGreaterThan(100); }
});

test('情景箱從背面擺: 車沿著馬路走', async ({ page, isMobile }) => {
  heavy(isMobile); await page.emulateMedia({ reducedMotion: 'reduce' }); await start(page, 'town', { edit: true }); expect(await angle(page, 'town')).toBe(315); const was = await page.evaluate(id => { const i = (window as unknown as Win).__town.items.find(i => i.id === id)!; return [i.x, i.y, i.k]; }, CAR);
  await face(page, 'town', 135); const p = await spot(page, 'town', CAR, -6, 0);
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + p.dx / 2, p.y, { steps: 2 }); await page.mouse.move(p.x + p.dx, p.y, { steps: 2 }); await page.mouse.up();
  const now = await page.evaluate(id => { const i = (window as unknown as Win).__town.items.find(i => i.id === id)!; return [i.x, i.y, i.k]; }, CAR); expect(now[0]).toBeLessThan(was[0] - 4); expect(now.slice(1)).toEqual(was.slice(1));
});

test('小鎮轉到別的角度, 也能拖回收納箱、再拖進去', async ({ page, isMobile }) => {
  heavy(isMobile); await page.emulateMedia({ reducedMotion: 'reduce' }); await start(page, 'town', { edit: true });
  const ids = () => page.evaluate(() => (window as unknown as Win).__town.items.map(i => i.id)), go = async (a: { x: number; y: number }, b: { x: number; y: number }) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 2 }); await page.mouse.move(b.x, b.y, { steps: 2 }); await page.mouse.up(); };
  expect(await angle(page, 'town')).not.toBe('none'); await face(page, 'town', 45);
  const at = await page.evaluate(id => { const t = (window as unknown as Win).__town, r = t.rect(t.items.find(i => i.id === id)! as never)!, v = t.vp.getBoundingClientRect(); return { x: v.left + r.x + r.w / 2, y: v.top + r.y + r.h / 2 }; }, CAR), box = (await page.locator('#srBox').boundingBox())!;
  await go(at, { x: box.x + box.width / 2, y: box.y + box.height / 2 }); expect(await ids()).toEqual([]);
  const b = (await page.locator(`#srBox .town [data-id="${CAR}"]`).boundingBox())!; await go({ x: b.x + 28, y: b.y + 28 }, await middle(page, 'town')); expect(await ids()).toEqual([CAR]);
  expect(await page.evaluate(() => { const T = (window as unknown as Win).__storage.town; return T.items.every(i => T.valid(i)); })).toBe(true); await expect(page.locator(`#srBox [data-id="${CAR}"]`)).toHaveCount(0);
});

test('沒有顯示卡: 轉到快正面的時候, 畫面沒有一條一條的縫', async ({ page, isMobile }) => {
  heavy(isMobile);
  for (const kind of ['tray', 'town'] as const) {
    if (kind === 'tray') await start(page, kind); else { await page.keyboard.press('Escape'); await expect(page.locator(VP.tray)).toBeHidden(); await open(page, kind); }
    for (const a of [318, 313, 138, 42]) { await face(page, kind, a); const [holes, all] = await page.evaluate(k => {
      const { cv } = (window as unknown as Win)[`__${k}`] as unknown as { cv: HTMLCanvasElement }, { width: w, height: h } = cv, d = cv.getContext('2d')!.getImageData(0, 0, w, h).data, on = (o: number) => d[o * 4 + 3] === 255; let holes = 0, all = 0;
      for (let y = 0; y < h; y++) for (let o = y * w + 1; o < y * w + w - 1; o++) { if (on(o)) all++; else if (on(o - 1) && on(o + 1)) holes++; } return [holes, all];
    }, kind); expect(all).toBeGreaterThan(20000); expect(holes, `${kind} ${a}`).toBeLessThan(all * .005); }
  }
});

test('情景箱八個角度: 點箱子裡面不會關掉, 點外面才回房間', async ({ page, isMobile }) => {
  heavy(isMobile); await page.emulateMedia({ reducedMotion: 'reduce' }); await start(page, 'town'); const near = page.locator(VP.town);
  const on = (x: number, y: number) => page.evaluate(([x, y]) => { const t = (window as unknown as Win).__town as unknown as { turner: { at(x: number, y: number, z: number): number[]; plan: { box: number[] } }; cv: HTMLCanvasElement; zoom: { s: number } }, [a, b] = t.turner.at(t.turner.plan.box[0] * x, t.turner.plan.box[1] * y, 30), r = t.cv.getBoundingClientRect(); return { x: r.left + a * t.zoom.s, y: r.top + b * t.zoom.s }; }, [x, y] as const);
  for (const a of [0, 45, 90, 135, 180, 225, 270, 315]) { await face(page, 'town', a); for (const [x, y] of [[.5, .5], [.1, .9], [.9, .1]]) { const p = await on(x, y); await page.mouse.click(p.x, p.y); if (await page.locator('#srDlg').isVisible()) await page.keyboard.press('Escape'); await expect(near, `${a} 度 ${x} ${y}`).toBeVisible(); } }
  const b = (await near.boundingBox())!; await page.mouse.click(b.x + 12, b.y + b.height - 12); await expect(near).toBeHidden();
});

test('沒有顯示卡: 一件一件動過再放回去, 整張跟原來一模一樣', async ({ page, isMobile }) => {
  heavy(isMobile);
  for (const kind of ['tray', 'town'] as const) {
    if (kind === 'tray') await start(page, kind); else { await page.keyboard.press('Escape'); await expect(page.locator(VP.tray)).toBeHidden(); await open(page, kind); }
    for (const a of [180, 270, 315]) { await face(page, kind, a); expect(await page.evaluate(([k, a]) => {
      const { cv, turner: t, puts } = (window as unknown as Win)[`__${k as 'tray'}`] as unknown as { cv: HTMLCanvasElement; puts: { o: number[] }[]; turner: { draw(a: number, l: object[], s: number, o: object): void } }, shot = () => new Uint32Array(cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data.buffer), l = [...puts], off = l.map((p, n) => n ? { ...p, o: [p.o[0] + 1, p.o[1], p.o[2]] } : p);
      t.draw(+a, off, 1, {}); t.draw(+a, l, 1, {}); const was = shot();
      for (let m = 1; m < l.length; m++) { for (const r of [20, 40]) t.draw(+a, l.map((p, n) => n === m ? { ...p, spin: { a: r, c: [p.o[0] + 30, p.o[1] + 30], up: 0 } } : p), 1, {}); t.draw(+a, l, 1, {}); } t.draw(+a, l, 1, {});
      return shot().reduce((n, v, o) => n + +(v !== was[o]), 0);
    }, [kind, a] as const), `${kind} ${a}`).toBe(0); }
  }
});

test('沒有顯示卡: 小鎮停在斜角再轉, 頭一張影子就在', async ({ page, isMobile }) => {
  heavy(isMobile); await start(page, 'town');
  for (const a of [0, 90, 180, 270]) { await face(page, 'town', a); expect(await page.evaluate(a => {
    const { turner: t, puts } = (window as unknown as Win).__town as unknown as { puts: object[]; turner: { sunW: Float32Array; draw(a: number, l: object[], s: number, o: object): void } }, l = [...puts], lit = () => t.sunW.some(v => v > -1e8);
    return [1, 2, 3].map(n => { for (let r = 0; r < 4; r++) t.draw(a - 10, l, 1, {}); for (let r = n; r; r--) t.draw(a - r, l, 1, {}); t.draw(a, l, 1, {}); const rest = lit(); t.draw(a + 2, l, 1, {}); return [rest, lit()]; });      // 影子幾張才重算一次: 停在哪一張都要試
  }, a), `${a} 度`).toEqual([[false, true], [false, true], [false, true]]); }
});

for (const kind of ['tray', 'town'] as const) test(`沒有顯示卡: ${kind === 'tray' ? '收藏盤' : '情景箱'}按著停住就在那個角度補一張完整的, 再動馬上換回快的`, async ({ page, isMobile }) => {
  heavy(isMobile); await start(page, kind); const c = await middle(page, kind);
  await page.evaluate(k => { const t = (window as unknown as Win)[`__${k}`] as unknown as { cv: HTMLCanvasElement; turner: { draw(...a: unknown[]): void } }, T = t.turner, draw = T.draw, log: number[][] = []; Object.assign(window, { __log: log }); T.draw = (...a) => { draw.apply(T, a); log.push([a[0] as number, t.cv.width]); }; }, kind);
  const now = () => page.evaluate(k => { const t = (window as unknown as Win)[`__${k}`], { cv, turner } = t as unknown as { cv: HTMLCanvasElement; turner: { plan: { size: number[] } } }; return { a: t.dial.angle, busy: t.dial.busy, full: cv.width === turner.plan.size[0] && cv.height === turner.plan.size[1] }; }, kind);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x - 90, c.y, { steps: 6 });
  await expect.poll(async () => (await now()).full, { timeout: 60000 }).toBe(true); const held = await now(); expect(held.busy).toBe(true); expect(Math.abs(held.a % 45)).toBeGreaterThan(1);
  // 補的那張跟整張重畫一樣; 手還按著, 有一件在動, 只補它那一塊也一樣
  expect(await page.evaluate(k => {
    const t = (window as unknown as Win)[`__${k as 'tray'}`], { cv, turner: T, puts } = t as unknown as { cv: HTMLCanvasElement; puts: { o: number[] }[]; turner: { was: null; draw(a: number, l: object[], s: number, o: object): void } }, a = t.dial.angle, shot = () => new Uint32Array(cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data.buffer), l = [...puts], off = l.map((p, n) => n === 1 ? { ...p, o: [p.o[0] + 9, p.o[1], p.o[2]] } : p);
    return [l, off, l].map(x => { T.draw(a, x, 1, {}); const some = shot(); T.was = null; T.draw(a, x, 1, {}); return shot().reduce((n, v, o) => n + +(v !== some[o]), 0); });
  }, kind)).toEqual([0, 0, 0]);
  await page.evaluate(() => { (window as unknown as { __log: number[][] }).__log.length = 0; }); await page.mouse.move(c.x - 120, c.y); const full = await page.evaluate(k => ((window as unknown as Win)[`__${k}`] as unknown as { turner: { plan: { size: number[] } } }).turner.plan.size[0], kind);
  await expect.poll(() => page.evaluate(a => (window as unknown as { __log: number[][] }).__log.find(d => d[0] !== a)?.[1] ?? 9999, held.a)).toBeLessThan(full * .6);
  await page.mouse.up(); await expect.poll(async () => { const n = await now(); return !n.busy && n.full && n.a % 45 === 0; }, { timeout: 60000 }).toBe(true);
});
