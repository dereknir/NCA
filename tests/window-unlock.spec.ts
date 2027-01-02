import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 集滿一首歌的小物 → 那首歌的窗景解鎖 (nishina-window 的 got, 記歌的 id)。引繼碼 NCA2 連窗外掛著的一起帶走, 什麼都沒掛就還是 NCA1。
type Obj = { id: string; song: string };
const DATA: { songs: { id: string; title: string }[]; objects: Obj[] } = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8'));
const LIST: { id: string; kind: string; song: string; name: string; title: string; t: Record<string, string> }[] = JSON.parse(readFileSync('public/img/room/win/scenes.json', 'utf8')).scenes;
const YORU = LIST.find((s) => s.id === 'yoru_rooftop-far')!, objs = (song: string) => DATA.objects.filter((o) => o.song === song).map((o) => o.id);
const own = (...ids: string[]) => Object.fromEntries(ids.map((i) => [i, 1]));
const d = new Date(), TODAY = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;   // 存檔的日期不是今天的話, 一開頁就會換
const save = (own: object, more = {}) => ({ v: 1, own, coins: 0, stock: 3, day: TODAY, ...more });

// 進站前放好存檔 (只放一次, 重新整理照頁面自己存的)
const seed = (page: Page, gacha: object | null, win: object | null = null) => page.addInitScript(([g, w]) => {
  if (sessionStorage.getItem('rm-intro')) return;
  sessionStorage.setItem('rm-intro', '1');
  if (g) localStorage.setItem('nishina-gacha-objects', JSON.stringify(g));
  if (w) localStorage.setItem('nishina-window', JSON.stringify(w));
}, [gacha, win]);
const read = (page: Page, key = 'nishina-window') => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), key);
const ready = (page: Page) => expect(page.locator('#xferOpen')).toBeEnabled();
// 收藏冊只差 id 那一件, 下一抽就是它
async function drawLast(page: Page, id: string) {
  const song = DATA.objects.find((o) => o.id === id)!.song, at = DATA.objects.findIndex((o) => o.id === id);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((r) => { Math.random = () => r; }, (at + .5) / DATA.objects.length);
  await seed(page, save(own(...objs(song).filter((o) => o !== id)), { day: TODAY }));
  await page.goto('/gacha/'); await ready(page);
  const box = (await page.locator('#machine').boundingBox())!;
  await page.locator('#machine').click({ position: { x: (64.5 / 160) * box.width, y: (108.5 / 148) * box.height } });
  await expect(page.locator('#hero')).toBeVisible();
  await expect(page.locator('#heroInfo .tag')).toContainText('已收齊');
}

test('集滿一首歌: 寫進存檔, 說解鎖了哪一張, 點過去窗簾拉開就是那一張', async ({ page }) => {
  await drawLast(page, objs(YORU.song).at(-1)!);
  expect((await read(page)).got).toEqual([YORU.song]);
  // 一首歌可以有好幾張: 全部都說、都記下來, 回到房間演的是第一張
  const views = LIST.filter((s) => s.song === YORU.song); expect(views[0]).toBe(YORU);
  expect((await read(page)).due).toEqual(views.map((s) => ({ song: s.song, id: s.id, on: [...'dhkn'].filter((l) => s.t[l]).join('') })));
  const link = page.locator('#heroInfo').getByRole('link', { name: `解鎖窗景：${views.map((s) => s.name).join('、')}` });
  await link.click();
  await expect(page).toHaveURL(/\/#curtain$/);
  // 減少動態 (drawLast 開的): 不演, 直接掛好
  await expect.poll(async () => (await read(page)).hang).toEqual({ far: YORU.id }); expect((await read(page)).due).toEqual([]);
  const curtain = page.locator('.rm-hs[data-k="curtain"]');
  await expect(curtain).toBeFocused(); await expect(page.locator('.rm-tip.show')).toHaveText('窗景');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: `${YORU.title}　${YORU.name}` })).toHaveAttribute('aria-pressed', 'true');
});

test('那首歌還沒有窗景: 照樣記著, 不多說', async ({ page }) => {
  const none = DATA.songs[0];   // 現在每首歌都有, 拿掉第一首的來試
  await page.route('**/room/win/scenes.json', (r) => r.fulfill({ json: { v: 1, scenes: LIST.filter((l) => l.song !== none.id) } }));
  await drawLast(page, objs(none.id).at(-1)!);
  await expect(page.locator('#heroInfo .links a').first()).toBeVisible();
  await expect(page.locator('#heroInfo')).not.toContainText('窗景');
  expect((await read(page)).got).toEqual([none.id]);
});

test('以前就集滿的, 開扭蛋頁會補記; 那首歌之後多了小物, 也不收回', async ({ page }) => {
  await seed(page, save(own(...objs(YORU.song))), { v: 1, hang: { far: YORU.id }, pos: { a: 3 } });
  await page.goto('/gacha/'); await ready(page);
  expect(await read(page)).toEqual({ v: 1, hang: { far: YORU.id }, pos: { a: 3 }, got: [YORU.song] });
  await page.route('**/gacha/objects.json', (r) => r.fulfill({ json: { ...DATA, objects: [...DATA.objects, { ...DATA.objects[0], id: 'new-99', song: YORU.song }] } }));
  await page.reload(); await ready(page);
  expect((await read(page)).got).toEqual([YORU.song]);
  await page.goto('/'); await page.locator('.rm-hs[data-k="curtain"]').focus(); await page.keyboard.press('Enter');
  const print = page.getByRole('button', { name: `${YORU.title}　${YORU.name}` });   // 掛著的就是那張; 沒解鎖的話名字會是收了幾件
  await expect(print).toHaveAttribute('aria-pressed', 'true');
});

/* ---------- 引繼碼 ---------- */
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const old = (ids: string[], c = 2) => 'NCA1.' + b64({ o: DATA.objects.map((o) => (ids.includes(o.id) ? '1' : '0')).join(''), c, s: 4, d: TODAY });
async function load(page: Page, code: string) {
  await page.locator('#xferOpen').click(); await page.locator('#xferCode').fill(code); await page.locator('#xferLoad').click();
}

test('舊的碼讀得進來, 窗外掛著的不動', async ({ page }) => {
  const win = { v: 1, hang: { far: YORU.id }, pos: {}, got: [YORU.song] };
  await seed(page, null, win); await page.goto('/gacha/'); await ready(page);
  await load(page, old(['bugs-01'])); await page.locator('#xferLoad').click();
  await expect(page.locator('#xferMsg')).toHaveText('已還原');
  expect(await read(page, 'nishina-gacha-objects')).toEqual({ v: 1, own: own('bugs-01'), coins: 2, stock: 4, day: TODAY });
  expect(await read(page)).toEqual(win);
});

test('新的碼來回一趟不變; QR 畫得出來, 網址帶著也讀得到', async ({ page, browser }, info) => {
  // 最滿的狀況: 每一層都掛、全部解鎖; 小物只差一件 (那首歌集滿之後才多出來的)
  const hang = { sky: 'heavysmoke-sky', far: 'yoru_rooftop-far', weather: 'rain_window-weather', near: 'curtain_lace-near', glass: 'heart_breath-glass' }, got = DATA.songs.map((s) => s.id);
  const g = save(Object.fromEntries(DATA.objects.map((o, i) => [o.id, i % 7 + 1]).slice(0, -1)), { coins: 123, stock: 7, day: TODAY }), w = { v: 1, hang, pos: { 'curtain_lace-near': 143.25, 'blind-near': 88 }, got };
  await seed(page, g, w); await page.goto('/gacha/'); await ready(page);
  await page.locator('#xferOpen').click();
  await expect(page.locator('#xferQr')).toBeVisible(); await expect(page.locator('#xferQr')).toHaveCSS('visibility', 'visible');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await page.locator('#xferCopy').click();
  const code = await page.locator('#xferCode').inputValue();
  expect(code).toMatch(/^NCA2\.[\w-]+$/);

  const other = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: info.project.use.viewport }), p2 = await other.newPage();
  await seed(p2, save({}), { v: 1, hang: { special: 'x-special' }, got: [] });
  await p2.goto(`/gacha/#${code}`); await ready(p2);
  expect(new URL(p2.url()).hash).toBe('');
  await p2.locator('#arriveOk').click(); await expect(p2.locator('#arriveMsg')).toHaveText('已還原。');
  expect(await read(p2, 'nishina-gacha-objects')).toEqual(g);
  const back = await read(p2);
  expect({ ...back, got: [...back.got].sort() }).toEqual({ ...w, pos: { 'curtain_lace-near': 143 }, got: [...got].sort() });   // 沒掛著的那張拉到哪不帶
  await other.close();
});

test('新的碼有一項不對就整個不收', async ({ page }) => {
  const g = save(own('bugs-01'), { day: TODAY }), w = { v: 1, hang: { far: YORU.id }, got: [] };
  await seed(page, g, w); await page.goto('/gacha/'); await ready(page); await page.locator('#xferOpen').click();
  const fine = { o: '1', c: 0, s: 3, d: TODAY, w: { far: YORU.id }, p: {}, g: '0' };
  for (const bad of [{ w: { door: 'x-far' } }, { w: { far: '<b>x</b>' } }, { w: { far: 3 } }, { w: [] }, { w: null }, { p: { [YORU.id]: 'x' } }, { p: { [YORU.id]: -1 } }, { p: { [YORU.id]: 9999 } }, { p: 3 }, { g: 'zz' }, { g: 5 }, { g: '0'.repeat(99) }, { extra: 1 }, { __proto__x: 1 }]) {
    await page.locator('#xferCode').fill('NCA2.' + b64({ ...fine, ...bad })); await page.locator('#xferLoad').click();
    await expect(page.locator('#xferMsg'), JSON.stringify(bad)).toHaveText('無法讀取引繼碼，請確認是否完整貼上');
  }
  for (const miss of ['w', 'p', 'g']) {
    const c: Record<string, unknown> = { ...fine }; delete c[miss];
    await page.locator('#xferCode').fill('NCA2.' + b64(c)); await page.locator('#xferLoad').click();
    await expect(page.locator('#xferMsg'), miss).toHaveText('無法讀取引繼碼，請確認是否完整貼上');
  }
  expect(await read(page, 'nishina-gacha-objects')).toEqual(g);
  expect(await read(page)).toEqual(w);
  await page.locator('#xferCode').fill('NCA2.' + b64(fine)); await page.locator('#xferLoad').click();
  await expect(page.locator('#xferMsg')).toContainText('再按一次確認');
});
