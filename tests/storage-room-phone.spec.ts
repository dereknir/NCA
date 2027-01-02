import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { StorageRoom } from '../src/lib/storageRoom';
import type { TownNear } from '../src/lib/townNear';

// 手機: 手指在房間、情景箱、收藏盤上只做那裡的事, 頁面不動, 手勢不會被瀏覽器打斷; 直的一頁裝得下。
// 手指要用 Input.dispatchTouchEvent 一步一步送, 瀏覽器才真的會捲 (synthesizeScrollGesture 在沒有視窗的 Chrome 不會捲, 量不出來)
type Win = Window & { __storage: StorageRoom & { on: { near(kind: string): void } }; __town: TownNear & { dial: { angle: number } }; __cut: number };
type Cdp = Pick<CDPSession, 'send'>;
const ROOM = JSON.parse(readFileSync('public/gacha/room/room.json', 'utf8')), TOWN: string[] = ROOM.town.home.map((h: [string]) => h[0]);
/** 擺了三件、情景箱和收藏盤都有; 什麼都沒擺 (收納箱是打開的), 有四十件 */
const ITEMS = [['tokyo-marble-01', 'floor', 150, 180, 0], ['panda-girl-07', 'wall', 60, 110, 0], ['mashiro-04', 'tray', 2, 0, 0]], SET = [...ITEMS.map(i => i[0] as string), ...TOWN];
const MANY = Object.keys(ROOM.things).filter(id => !id.endsWith('-stand') && !ROOM.things[id].tray && !TOWN.includes(id)).slice(0, 40);
const open = async (page: Page, own = SET, items: unknown[] = ITEMS) => {
  await page.addInitScript(([own, items]) => {
    (window as unknown as Win).__cut = 0; addEventListener('pointercancel', () => { (window as unknown as Win).__cut++; }, true);
    localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own: Object.fromEntries((own as string[]).map(i => [i, 1])), coins: 0, stock: 3, day: '2027-01-01' })); localStorage.setItem('nishina-storage-room', JSON.stringify({ v: 1, items }));
  }, [own, items] as const);
  await page.goto('/gacha/room/?t=12:00'); await page.waitForFunction(() => '__storage' in window); await page.waitForTimeout(400);
};
const finger = (cdp: Cdp, type: 'touchStart' | 'touchMove' | 'touchEnd', ...at: number[][]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
/** 從 (x, y) 滑過去。回傳頁面捲了多少、手勢有沒有被打斷 */
async function swipe(page: Page, cdp: Cdp, [x, y]: number[], dx: number, dy: number, steps = 12) {
  await page.evaluate(() => { scrollTo(0, 0); (window as unknown as Win).__cut = 0; }); await finger(cdp, 'touchStart', [x, y]);
  for (let n = 1; n <= steps; n++) { await finger(cdp, 'touchMove', [x + dx * n / steps, y + dy * n / steps]); await page.waitForTimeout(16); }
  await finger(cdp, 'touchEnd'); await page.waitForTimeout(150); return page.evaluate(() => [Math.round(scrollY), (window as unknown as Win).__cut]);
}
const WAYS = [[0, -130], [60, -130], [90, -90], [120, -70], [130, 0], [60, 110], [0, 130]];
const middle = (page: Page, css: string) => page.locator(css).evaluate(e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });

test.beforeEach(({ isMobile }) => { test.skip(!isMobile, '手指在手機上測'); });

const press = (page: Page, css: string) => page.locator(css).evaluate(e => (e as HTMLElement).click());
const near = (kind: string) => async (page: Page) => { await page.evaluate(kind => (window as unknown as Win).__storage.on.near(kind), kind); await expect(page.locator(kind === 'town' ? '#srTown' : '#srNear')).toBeVisible(); await page.waitForTimeout(600); };
const PLACES: [string, string, (page: Page) => Promise<unknown>][] = [['觀賞', '#srVp', async () => {}], ['放大', '#srVp', p => press(p, '#srIn')], ['布置', '#srVp', async p => { await press(p, '#srLid'); await expect(p.locator('#sr.edit')).toBeVisible(); }], ['情景箱', '#srTown', near('town')], ['收藏盤', '#srNear', near('tray')]];
for (const [name, css, go] of PLACES) test(`手指在上面往哪裡滑 (${name}): 頁面不捲, 也不會被打斷; 標題列照樣捲`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await open(page); const cdp = await page.context().newCDPSession(page);
  expect((await swipe(page, cdp, [195, 30], 0, -130))[0]).toBeGreaterThan(60);   // 對照: 這樣送手指真的會捲
  await page.evaluate(() => scrollTo(0, 0)); await go(page); const c = await middle(page, css); for (const [dx, dy] of WAYS) expect(await swipe(page, cdp, c, dx, dy), `${dx}, ${dy}`).toEqual([0, 0]);
});

test('iPhone 連點兩下不會把整頁放大: 玩的地方是 none, 其他是 manipulation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await open(page, MANY, []); await expect(page.locator('#srBox')).toBeVisible();
  // 往上找到第一個有寫的, 就是 Safari 用的。箱子要橫的捲, 另外擋 (下一項)
  const used = () => page.evaluate(() => Object.fromEntries(['#srVp', '#srNear', '#srTown', '#srSpin', '.sr-dim', '#srFoot', '#srLid', '#srTower', '#srTower button', '#srIn', '#srOut', '#srBack', '#srViews button', '#srBox', '.sh-corner-home', '.sh-corner-uni'].map(k => { let e = document.querySelector(k); while (e && getComputedStyle(e).touchAction === 'auto') e = e.parentElement; return [k, e ? getComputedStyle(e).touchAction : 'auto']; })));
  const all = await used(); for (const k of ['#srVp', '#srNear', '#srTown', '#srSpin']) expect(all[k], k).toBe('none'); expect(all['#srBox']).toBe('pan-x');
  for (const [k, v] of Object.entries(all)) if (k !== '#srBox') expect(['none', 'manipulation'], `${k}: ${v}`).toContain(v);
  await page.goto('/gacha/'); expect(await page.evaluate(() => [getComputedStyle(document.documentElement).touchAction, getComputedStyle(document.querySelector('#machine')!).touchAction, getComputedStyle(document.querySelector('#itemDlg .spin')!).touchAction])).toEqual(['manipulation', 'auto', 'none']);
});

test('收納箱連點兩下: 第二下擋掉, 拿出一件; 隔久一點再點照樣拿', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await open(page, MANY, []); await expect(page.locator('#sr.edit')).toBeVisible(); await page.waitForTimeout(500);
  await page.evaluate(() => { const w = window as unknown as { __ends: boolean[] }; w.__ends = []; addEventListener('touchend', e => w.__ends.push(e.defaultPrevented)); }); const ends = () => page.evaluate(() => (window as unknown as { __ends: boolean[] }).__ends);
  const cdp = await page.context().newCDPSession(page), b = (await page.locator('#srBox').boundingBox())!, at = [b.x + 30, b.y + 40], tap = async () => { await finger(cdp, 'touchStart', at); await finger(cdp, 'touchEnd'); }, count = () => page.evaluate(() => (window as unknown as Win).__storage.layout.items.length);
  await tap(); await page.waitForTimeout(80); await tap(); expect(await ends()).toEqual([false, true]); await expect.poll(count).toBe(1); await page.waitForTimeout(900); expect(await count()).toBe(1);
  await tap(); expect((await ends()).at(-1)).toBe(false); await expect.poll(count).toBe(2); expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
});

test('手指斜著滑, 情景箱跟著轉', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await open(page); await page.evaluate(() => (window as unknown as Win).__storage.on.near('town')); await expect(page.locator('#srTown')).toBeVisible();
  const angle = () => page.evaluate(() => (window as unknown as Win).__town?.dial?.angle); await expect.poll(angle).toBeDefined(); await page.waitForTimeout(600);
  const cdp = await page.context().newCDPSession(page), c = await middle(page, '#srTown'), was = (await angle())!;
  await finger(cdp, 'touchStart', c); for (let n = 1; n <= 12; n++) { await finger(cdp, 'touchMove', [c[0] + n * 4, c[1] - n * 9]); await page.waitForTimeout(16); }
  expect(await angle()).not.toBe(was); expect(await page.evaluate(() => [scrollY, (window as unknown as Win).__cut])).toEqual([0, 0]); await finger(cdp, 'touchEnd');
});

test('收納箱捲到最後拖一件進房間: 箱子留在那裡', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await open(page, MANY, []); await expect(page.locator('#sr.edit')).toBeVisible(); await page.waitForTimeout(400);
  const box = page.locator('#srBox'), left = () => box.evaluate(b => Math.round(b.scrollLeft)); await box.evaluate(b => { b.scrollLeft = b.scrollWidth; }); const was = await left(); expect(was).toBeGreaterThan(300);
  const b = (await box.boundingBox())!, cdp = await page.context().newCDPSession(page), from = [b.x + b.width / 2, b.y + 90], count = () => page.evaluate(() => (window as unknown as Win).__storage.layout.items.length);
  await finger(cdp, 'touchStart', from); for (let n = 1; n <= 12; n++) { await finger(cdp, 'touchMove', [from[0], from[1] - n * 20]); await page.waitForTimeout(16); }
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__storage.taking.size)).toBe(0); await finger(cdp, 'touchEnd'); await expect.poll(count).toBe(1);
  expect(Math.abs(await left() - was)).toBeLessThan(60);   // 少了一件, 最多短一欄
});

test('小物的轉盤斜著轉, 後面的頁面不捲', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await open(page); await page.evaluate(() => { const s = (window as unknown as Win).__storage; s.on.open(s.layout.items[0].id); }); await expect(page.locator('#srDlg')).toBeVisible(); await page.waitForTimeout(300);
  const cdp = await page.context().newCDPSession(page), c = await middle(page, '#srSpin'); for (const [dx, dy] of WAYS) expect(await swipe(page, cdp, c, dx * .7, dy * .7), `${dx}, ${dy}`).toEqual([0, 0]);
});

test('小卡的連結和關閉鈕: 手指按得到的範圍至少 40 高', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await open(page);
  for (const id of SET.slice(0, 3)) {
    await page.evaluate(id => (window as unknown as Win).__storage.on.open(id), id); await expect(page.locator('#srDlg .links a').first()).toBeVisible();
    const got = await page.locator('#srDlg').evaluate(d => [...d.querySelectorAll('a, .x')].map(a => { const r = a.getBoundingClientRect(), x = r.left + r.width / 2, y = Math.round(r.top + r.height / 2); let n = 1; for (const s of [-1, 1]) for (let k = 1; k < 60 && a.contains(document.elementFromPoint(x, y + s * k)); k++) n++; return n; }));
    expect(got.length).toBeGreaterThan(2); expect(Math.min(...got), `${id}: ${got}`).toBeGreaterThanOrEqual(40); await page.keyboard.press('Escape'); await expect(page.locator('#srDlg')).toBeHidden();
  }
});

test('扭蛋: 手指按著旋鈕轉, 頁面不捲, 放開就抽一次', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await page.addInitScript(() => { (window as unknown as Win).__cut = 0; addEventListener('pointercancel', () => { (window as unknown as Win).__cut++; }, true); });
  await page.goto('/gacha/'); await page.waitForLoadState('networkidle'); const cdp = await page.context().newCDPSession(page);
  const knob = await page.locator('#machine').evaluate(async c => { const { KNOB_HIT: k, SCENE_W, SCENE_H } = await import('/gacha/machine.js' as string); c.scrollIntoView({ block: 'end' }); const r = c.getBoundingClientRect(); return [r.left + r.width * k.x / SCENE_W, r.top + r.height * k.y / SCENE_H]; }), y = await page.evaluate(() => scrollY);
  await finger(cdp, 'touchStart', knob); for (let n = 1; n <= 10; n++) { await finger(cdp, 'touchMove', [knob[0] + n * 3, knob[1] - n * 5]); await page.waitForTimeout(16); } await finger(cdp, 'touchEnd');
  expect(await page.evaluate(() => [scrollY, (window as unknown as Win).__cut])).toEqual([y, 0]);
  await expect.poll(() => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('nishina-gacha-objects') ?? '{}').own ?? {}).reduce((a: number, b) => a + (b as number), 0))).toBe(1);
});

for (const [width, height] of [[320, 454], [360, 560], [375, 553], [390, 664], [412, 732], [430, 780], [667, 331], [844, 340]]) test(`一頁裝得下 ${width}x${height}: 房間、收納箱、小樓、按鈕都在第一個畫面, 不互相蓋住`, async ({ page }) => {
  await page.setViewportSize({ width, height }); await open(page, MANY, []); await expect(page.locator('#srBox')).toBeVisible(); await page.waitForTimeout(400);
  const got = await page.evaluate(() => {
    const box = (css: string) => { const r = document.querySelector(css)!.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }, all = Object.fromEntries(['#srCv', '#srBar', '#srLid', '#srBox', '#srTower'].map(k => [k, box(k)])), names = Object.keys(all), bad: string[] = [];
    for (const k of names) { const [l, t, r, b] = all[k]; if (l < 0 || t < 0 || r > innerWidth || b > innerHeight + 2) bad.push(`${k} 超出 ${all[k]}`); }
    for (const a of names) for (const b of names) if (a < b && Math.min(all[a][2], all[b][2]) - Math.max(all[a][0], all[b][0]) > 2 && Math.min(all[a][3], all[b][3]) - Math.max(all[a][1], all[b][1]) > 2) bad.push(`${a} ${all[a]} 蓋到 ${b} ${all[b]}`);
    for (const b of document.querySelectorAll<HTMLElement>('#srBar button')) if (b.checkVisibility()) { const r = b.getBoundingClientRect(); for (const f of [.1, .5, .9]) if (!b.contains(document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2))) bad.push(`${b.id || b.textContent} 按不到`); }
    return bad;
  });
  expect(got).toEqual([]); expect((await page.locator('#srCv').boundingBox())!.height).toBeGreaterThan(170);
});
