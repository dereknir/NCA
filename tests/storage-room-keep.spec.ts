import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { RoomTower } from '../src/lib/roomTower';
import type { StorageRoom } from '../src/lib/storageRoom';
import type { TownNear } from '../src/lib/townNear';
import type { TrayNear } from '../src/lib/trayNear';

// 收納房間: 每一件小物永遠剛好在一個地方。擺在哪一間、情景箱、收藏盤、收納箱都算, 不會不見, 也不會變兩個
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), THINGS = ROOM.things, MODELS: string[] = ROOM.town.home.map((h: string[]) => h[0]);
const ALL: string[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects.map((o: { id: string }) => o.id);
const CAT = 'tokyo-marble-01', MUG = 'hot-milk-04', TABLE = 'one-room-03', CHARMS = ALL.filter(i => THINGS[i]?.tray), KEY = 'nishina-storage-room', REST = 'nishina-storage-tower';
type Win = Window & { __storage: StorageRoom; __tower: RoomTower; __tray?: TrayNear; __town?: TownNear };

const own = (page: Page, ids: string[], items: unknown[] = []) => page.addInitScript(([ids, items]) => {
  if (localStorage.getItem('nishina-gacha-objects')) return;
  localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((ids as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' }));
  if ((items as unknown[]).length) localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
}, [ids, items] as const);
const ready = (page: Page) => page.waitForFunction(() => '__storage' in window && (window as unknown as Win).__tower?.state.rooms > 0);
const open = async (page: Page) => { await page.goto('/gacha/room/?t=12:00'); await ready(page); };
const inRoom = (page: Page) => page.evaluate(() => (window as unknown as Win).__storage.layout.items.map(i => i.id).sort());
const saved = (page: Page, key = KEY) => page.evaluate(k => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
const thumb = (page: Page, id: string) => page.locator(`#srBox [data-id="${id}"]`);
const arrange = async (page: Page) => { if (await page.locator('#srLid').getAttribute('aria-expanded') === 'false') await page.locator('#srLid').evaluate(b => (b as HTMLElement).click()); await expect(page.locator('#sr.edit #srBox')).toBeVisible(); await page.waitForFunction(() => !!(window as unknown as Win).__storage.hand); };
const late = (page: Page, file: RegExp, ms: number) => page.route(file, async r => { await new Promise(f => setTimeout(f, ms)); await r.continue().catch(() => {}); });

test('擺放的程式還沒載到就換視角: 擺好的都還在, 視角照他選的', async ({ page, isMobile }) => {
  await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0], [MUG, 'floor', 200, 200, 0]]); await late(page, /_astro\/roomThings\./, 2500);
  await page.goto('/gacha/room/?t=12:00'); const other = page.locator('[data-view]').nth(isMobile ? 0 : 1), view = await other.getAttribute('data-view');
  await page.waitForTimeout(900); await other.click(); await ready(page); await expect(page.locator(`[data-view="${view}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await saved(page)).view).toBe(view); expect(await inRoom(page)).toEqual([MUG, CAT].sort()); expect((await saved(page)).items).toHaveLength(2);
});

test('擺放的程式還沒載到就打開收納箱: 載好之後點得出來', async ({ page }) => {
  await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0]]); await late(page, /_astro\/roomThings\./, 2000);
  await page.goto('/gacha/room/?t=12:00'); await page.waitForTimeout(900); await page.locator('#srLid').click(); await ready(page);
  await expect(page.locator('#sr.edit')).toBeVisible(); await expect.poll(() => page.evaluate(() => !!(window as unknown as Win).__storage.hand)).toBe(true); await thumb(page, MUG).click(); await expect.poll(() => inRoom(page)).toEqual([MUG, CAT].sort());
});

test('點出來、圖還在載, 別的分頁擺了同一件: 只有一個, 在那邊擺的地方', async ({ page, context }) => {
  await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0]]); await open(page); await arrange(page); const two = await context.newPage(); await two.goto('/gacha/');
  await page.evaluate(id => { const s = (window as unknown as Win).__storage, get = s.fetch.bind(s); s.fetch = async (i, v) => { const a = await get(i, v); if (i === id) await new Promise<void>(f => { addEventListener('art', () => f(), { once: true }); }); return a; }; }, MUG);   // 這一件的圖等叫了才到
  await thumb(page, MUG).evaluate(b => (b as HTMLElement).click());
  await two.evaluate(([k, id]) => { const s = JSON.parse(localStorage.getItem(k)!); s.items.push([id, 'floor', 200, 200, 0]); localStorage.setItem(k, JSON.stringify(s)); }, [KEY, MUG]);
  await expect.poll(() => inRoom(page)).toEqual([MUG, CAT].sort()); await page.evaluate(() => dispatchEvent(new Event('art'))); await page.waitForTimeout(500);
  expect(await inRoom(page)).toEqual([MUG, CAT].sort()); expect((await saved(page)).items).toEqual([[CAT, 'floor', 60, 200, 0], [MUG, 'floor', 200, 200, 0]]);
});

for (const [what, file, press, done] of [['打開收納箱', /_astro\/roomEdit\./, '#srLid', '#sr.edit'], ['點小物', /gacha\/item\.js/, `#srKeys [data-id="${CAT}"]`, '#srDlg[open]'], ['靠近看收藏盤', /_astro\/trayNear\./, '#srKeys [data-id="tray"]', '#srNear:visible']] as const) test(`斷線的時候${what}: 連回來再按就好了`, async ({ page }) => {
  await own(page, [CAT, CHARMS[0]], [[CAT, 'floor', 150, 200, 0], [CHARMS[0], 'tray', 2, 0, 0]]); let cut = true; await page.route(u => file.test(u.href) || u.pathname === '/gacha/room/', r => cut && (r.request().method() === 'HEAD' || file.test(r.request().url())) ? r.abort() : r.continue());
  await open(page); const go = async () => { await page.locator(press).focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(700); }; await go(); await expect(page.locator(done)).toHaveCount(0);
  cut = false; await expect(async () => { await ready(page); await go(); await expect(page.locator(done)).toHaveCount(1, { timeout: 1500 }); }).toPass({ timeout: 15000 });
});

test('手指從收納箱拖出來、圖還在載, 第二根手指碰到: 那一件回到收納箱, 看得到', async ({ page, isMobile }) => {
  test.skip(!isMobile, '手指'); await own(page, [CAT, MUG], [[CAT, 'floor', 60, 200, 0]]); await open(page); await arrange(page); await page.waitForTimeout(400);
  await page.evaluate(id => { const s = (window as unknown as Win).__storage, get = s.fetch.bind(s); s.fetch = async (i, v) => { const a = await get(i, v); if (i === id) { await new Promise(f => setTimeout(f, 900)); } return a; }; }, MUG);
  const r = (await thumb(page, MUG).boundingBox())!, v = (await page.locator('#srVp').boundingBox())!, touch = fingers(await page.context().newCDPSession(page));
  const a = { x: r.x + 20, y: r.y + 20 }, b = { x: v.x + 190, y: v.y + 200 }; await touch('touchStart', [a]); for (let n = 1; n <= 6; n++) await touch('touchMove', [{ x: a.x + (b.x - a.x) * n / 6, y: a.y + (b.y - a.y) * n / 6 }]);
  await touch('touchStart', [b, { x: v.x + 60, y: v.y + 60 }]); await touch('touchEnd', []); await page.waitForTimeout(1300); expect(await inRoom(page)).toEqual([CAT]); await expect(thumb(page, MUG)).toBeVisible();
});

test('按上一頁回來 (瀏覽器留著的那一頁, 離開時收不到通知): 擺法和新抽到的都是現在的', async ({ page }) => {
  await own(page, [CAT], [[CAT, 'floor', 60, 200, 0]]); await open(page);
  await page.evaluate(([k, cat, mug]) => { localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: { [cat]: 1, [mug]: 1 }, coins: 0, stock: 3, day: '2027-01-01' })); localStorage.setItem(k, JSON.stringify({ v: 1, items: [[cat, 'floor', 60, 200, 0], [mug, 'floor', 200, 200, 0]] })); dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }, [KEY, CAT, MUG]);
  await expect.poll(() => inRoom(page)).toEqual([MUG, CAT].sort()); await page.locator('[data-view][aria-pressed="false"]').click(); await expect.poll(async () => (await saved(page)).view).toBeTruthy(); expect((await saved(page)).items).toHaveLength(2);
});

const fingers = (cdp: CDPSession) => (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', pts: { x: number; y: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ x: Math.round(p.x), y: Math.round(p.y), id })) });

/** 這一頁看到的, 跟存檔對一次。回傳不對的地方 */
const wrong = (page: Page) => page.evaluate(([first, rest, only]) => {
  const w = window as unknown as Win, s = w.__storage, bad: string[] = []; if (!w.__tower || s.holding || s.taking.size || w.__tray?.holding || w.__town?.holding || document.querySelector('#sr.leaving')) return ['還沒停下來'];
  const read = (k: string) => JSON.parse(localStorage.getItem(k) ?? 'null'), mine = Object.keys(read('nishina-gacha-objects').own), ids = (r: { items?: unknown[][] } | null) => (r?.items ?? []).map(i => i[0] as string), { at, rooms } = w.__tower.state;
  const all = [ids(read(first)), ...(read(rest)?.rooms ?? []).slice(1, rooms).map(ids)], here = s.layout.items.map(i => i.id), town = s.town.items.map(i => i.id), box = [...document.querySelectorAll<HTMLElement>('#srBox [data-id]')].filter(b => !b.classList.contains('out')).map(b => b.dataset.id!);
  const on = new Set(here.map(id => all.findIndex(r => r.includes(id)))); if (here.length && on.size === 1 && !on.has(at) && !on.has(-1)) return [`畫面是第 ${[...on][0] + 1} 間, 小樓說第 ${at + 1} 間`];
  for (const id of mine) {
    const kept = all.flatMap((r, n) => r.filter((i: string) => i === id).map(() => n)), n = (l: string[]) => l.filter(i => i === id).length, away = kept.filter(n => n !== at).length;
    if (kept.length > 1) bad.push(`${id} 存檔裡有 ${kept.length} 個: 第 ${kept} 間`);
    if (at && only.includes(id)) { if (n(here) + n(town) + n(box)) bad.push(`${id} 不該在第 ${at} 間`); continue; }
    if (n(here) + n(town) + n(box) + away !== 1) bad.push(`${id}: 房間 ${n(here)}、情景箱 ${n(town)}、收納箱 ${n(box)}、別間 ${away}`);
    if (n(here) !== kept.filter(n => n === at).length) bad.push(`${id}: 房間裡 ${n(here)} 個, 存檔 ${kept.filter(n => n === at).length} 個`);
  }
  return bad;
}, [KEY, REST, [...CHARMS, ...MODELS]] as const);

for (const [what, id, pull] of [['點出來, 擺得到別間的', MUG, false], ['點出來, 只在第一間的', CHARMS[0], false], ['拖出來', MUG, true]] as const) test(`從收納箱拿出來、圖一直沒到就換間 (${what}): 房間不會一直暗著, 那一件留在收納箱`, async ({ page, isMobile }) => {
  test.skip(pull && isMobile, '滑鼠');
  await own(page, [...new Set([CAT, MUG, CHARMS[0], ...ALL])].slice(0, 60), [[CAT, 'floor', 60, 200, 0]]); let come = () => {}; const held = new Promise<void>(f => { come = f; }); await page.route(new RegExp(`/room/${id}-(iso|front)\\.webp`), async r => { await held; await r.continue().catch(() => {}); });
  await open(page); await arrange(page);
  if (pull) { await thumb(page, id).scrollIntoViewIfNeeded(); const r = (await thumb(page, id).boundingBox())!, v = (await page.locator('#srVp').boundingBox())!; await page.mouse.move(r.x + 20, r.y + 20); await page.mouse.down(); await page.mouse.move(v.x + v.width / 2, v.y + v.height * .6, { steps: 6 }); await page.mouse.up(); } else await thumb(page, id).evaluate(b => (b as HTMLElement).click());
  expect(await page.evaluate(() => [...(window as unknown as Win).__storage.taking])).toEqual([id]); await page.evaluate(() => document.querySelectorAll<HTMLElement>('#srTower button')[1].click()); await expect(page.locator('#sr.leaving')).toHaveCount(1);
  await expect(page.locator('#sr.leaving')).toHaveCount(0, { timeout: 7000 }); expect(await page.evaluate(() => document.getElementById('srVp')!.inert)).toBe(false); expect(await inRoom(page)).toEqual([]);
  come(); await page.waitForTimeout(700); expect(await inRoom(page)).toEqual([]); await page.evaluate(() => document.querySelectorAll<HTMLElement>('#srTower button')[0].click()); await expect.poll(() => inRoom(page)).toEqual([CAT]);
  await expect(thumb(page, id)).toHaveCount(1); await expect.poll(() => wrong(page)).toEqual([]);
});

/** 兩個分頁輪流亂動: 拖、點、收、轉、靠近看、換間、換視角、上一頁、重新整理, 有時候手上拿著的時候另一頁也在動 */
for (const seed of [11, 23, 37, 59]) test(`亂動一百步, 每一步每一件都剛好在一個地方 (${seed})`, async ({ page, context, isMobile }) => {
  test.setTimeout(150_000); let at = seed; const rnd = (n: number) => (at = at * 48271 % 2147483647) % n, pick = <T,>(l: T[]) => l[rnd(l.length)];
  const have = [...new Set([TABLE, CAT, MUG, ...CHARMS.slice(0, 7), ...MODELS.slice(0, 8), ...ALL.filter(i => THINGS[i])])].slice(0, 62), two = await context.newPage(), log: string[] = [], errors: string[] = [];
  for (const p of [page, two]) { p.on('pageerror', e => { if (!/ResizeObserver loop/.test(String(e))) errors.push(String(e)); }); await p.emulateMedia({ reducedMotion: 'reduce' }); await own(p, have); await open(p); }
  const touch = new Map<Page, ReturnType<typeof fingers>>(); if (isMobile) for (const p of [page, two]) touch.set(p, fingers(await context.newCDPSession(p)));
  /** 拖過去。hold: 拿著的時候做別的; end: 放手、被系統打斷、第二根手指碰到 */
  const drag = async (p: Page, a: { x: number; y: number }, b: { x: number; y: number }, hold?: () => Promise<void>) => {
    const go = [.3, .7, 1].map(t => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })), t = touch.get(p);
    if (!t) { await p.mouse.move(a.x, a.y); await p.mouse.down(); for (const q of go) await p.mouse.move(q.x, q.y); await hold?.(); await p.mouse.move(b.x + 2, b.y); await p.mouse.up(); return ''; }
    const end = rnd(8); await t('touchStart', [a]); for (const q of go) await t('touchMove', [q]); await hold?.(); if (end === 1) await t('touchStart', [b, { x: b.x - 60, y: b.y - 40 }]); await t(end === 0 ? 'touchCancel' : 'touchEnd', []); return ['，被打斷', '，第二根手指'][end] ?? '';
  };
  /** 這一頁現在碰得到的東西 (收納箱裡的先捲到看得到) */
  const scene = (p: Page, n: number) => p.evaluate(n => {
    const w = window as unknown as Win, near = w.__tray?.opened ? w.__tray : w.__town?.opened ? w.__town : null, v = document.getElementById(near ? (near === w.__tray ? 'srNear' : 'srTown') : 'srVp')!.getBoundingClientRect(), mid = (r: { x: number; y: number; w: number; h: number } | null, id: string) => r && { id, x: v.x + r.x + r.w / 2, y: v.y + r.y + r.h / 2 };
    const list = [...document.querySelectorAll<HTMLElement>('#srBox button[data-id]')].filter(b => !near || b.closest(near === w.__tray ? '.tray' : '.town')), b = list[n % (list.length || 1)]; b?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = b?.getBoundingClientRect(), box = document.getElementById('srBox')!.getBoundingClientRect();
    const items = near ? near.items.map(i => mid(near.rect(i as never), i.id)) : w.__storage.layout.items.filter(i => i.on !== 'tray').map(i => mid(w.__storage.rect(i), i.id));
    return { near: !!near, dlg: document.querySelector<HTMLDialogElement>('#srDlg')!.open, edit: !!document.querySelector('#sr.edit'), v: { x: v.x, y: v.y, w: v.width, h: v.height }, box: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, thumb: r && { id: b.dataset.id!, x: r.x + r.width / 2, y: r.y + r.height / 2 }, items: items.filter(i => !!i) };
  }, n);
  const act = async (p: Page, hold?: () => Promise<void>): Promise<string> => {
    const s = await scene(p, rnd(60)), in_ = () => ({ x: s.v.x + s.v.w * (10 + rnd(80)) / 100, y: s.v.y + s.v.h * (10 + rnd(80)) / 100 }), i = s.items.length ? pick(s.items) : null, what = rnd(20);
    if (s.dlg) { await p.keyboard.press('Escape'); return '關小卡'; }
    if (!s.edit && what < 15) { await p.evaluate(() => document.getElementById('srLid')!.click()); await p.waitForFunction(() => document.querySelector('#sr.edit') && (window as unknown as Win).__storage.hand, null, { timeout: 5000 }).catch(() => {}); return '打開收納箱'; }
    if (what < 6 && s.thumb) return `從收納箱拖出 ${s.thumb.id}${await drag(p, s.thumb, in_(), hold)}`;
    if (what < 8 && s.thumb) { await p.evaluate(id => document.querySelector<HTMLElement>(`#srBox [data-id="${id}"]`)?.click(), s.thumb.id); return `點出 ${s.thumb.id}`; }
    if (what < 11 && i) return `拖 ${i.id}${await drag(p, i, in_(), hold)}`;
    if (what < 13 && i) return `收 ${i.id}${await drag(p, i, s.box, hold)}`;
    if (what < 14 && i) { await p.evaluate(id => document.querySelector<HTMLElement>(`.sr-view [data-id="${id}"]`)?.focus(), i.id); await p.keyboard.press(pick(['Delete', 'r', 'PageUp', 'ArrowLeft'])); return `鍵盤 ${i.id}`; }
    if (s.near) { await p.evaluate(rnd(2) ? () => history.back() : () => document.getElementById('srBack')!.click()); return '回房間'; }
    if (what < 16) { const k = pick(['tray', 'town']); await p.evaluate(k => document.querySelector<HTMLElement>(`#srKeys [data-id="${k}"]`)?.click(), k); await p.waitForTimeout(150); return `靠近看 ${k}`; }
    if (what < 18) { const n = rnd(3); await p.evaluate(n => document.querySelectorAll<HTMLElement>('#srTower button')[n]?.click(), n); return `去第 ${n + 1} 間`; }
    if (what < 19) { await p.evaluate(() => document.querySelector<HTMLElement>('[data-view][aria-pressed="false"]')?.click()); return '換視角'; }
    await p.reload(); await p.waitForFunction(() => '__storage' in window && (window as unknown as Win).__tower?.state.rooms > 0, null, { timeout: 30_000 }).catch(async () => {   // 沒開好: 留下現場
      const now = await p.evaluate(() => JSON.stringify({ 載到: document.readyState, 房間: '__storage' in window, 小樓: (window as unknown as Win).__tower?.state ?? null, 紀錄: [history.length, history.state], 箱子: document.getElementById('srBox')?.textContent?.slice(0, 40) })).catch(String); throw new Error(`重新整理之後沒開好: ${p.url()} ${now}\n${log.slice(-10).join('\n')}`);
    }); return '重新整理';
  };
  for (let n = 0; n < 100; n++) {
    const p = rnd(3) ? page : two, other = p === page ? two : page, name = p === page ? '甲' : '乙'; let more = '';
    log.push(`${n} ${name} ${await act(p, rnd(5) ? undefined : async () => { more = `, 拿著的時候另一頁 ${await act(other)}`; })}${more}`);
    for (const q of [page, two]) await expect.poll(() => wrong(q), { message: `${q === page ? '甲' : '乙'}\n${log.slice(-10).join('\n')}`, timeout: 6000, intervals: [20, 40, 80, 150, 300] }).toEqual([]);
  }
  expect(errors).toEqual([]);
});
