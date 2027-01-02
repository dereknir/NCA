import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 點右邊那片窗簾挑窗景: 集滿一首歌的小物, 那首歌的窗景就能掛。清單 /img/room/win/scenes.json, 小物 /gacha/objects.json, 收藏 nishina-gacha-objects。
type Scene = { id: string; kind: string; song: string; title: string; name: string; t: Record<string, string> };
const LIST: Scene[] = JSON.parse(readFileSync('public/img/room/win/scenes.json', 'utf8')).scenes, scene = (id: string) => LIST.find((s) => s.id === id)!;
const OBJ: { id: string; song: string }[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects;
const FAR = 'yoru_rooftop-far', FAR2 = 'slow_pampas-far', SKY = 'heavysmoke-sky', NEAR = 'plum_branch-near';
const all = (...ids: string[]) => Object.fromEntries(OBJ.filter((o) => ids.some((i) => scene(i).song === o.song)).map((o) => [o.id, 1]));

async function room(page: Page, own: Record<string, number> = {}, win?: object, url = '/?t=21:00') {
  await page.addInitScript(([own, win]) => {
    if (sessionStorage.getItem('rm-intro')) return;
    sessionStorage.setItem('rm-intro', '1');
    if (Object.keys(own as object).length) localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own, coins: 0, stock: 3, day: '2026-12-10' }));
    if (win) localStorage.setItem('nishina-window', JSON.stringify(win));
  }, [own, win] as const);
  await page.goto(url);
}
const curtain = (page: Page) => page.locator('.rm-hs[data-k="curtain"]'), panel = (page: Page) => page.getByRole('dialog', { name: '窗景' });
const tile = (page: Page, id: string) => panel(page).getByRole('button', { name: `${scene(id).name}　${scene(id).title}` });
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('nishina-window') ?? 'null'));
const view = (page: Page) => page.locator('.rm-win').evaluate((c: HTMLCanvasElement) => c.classList.contains('on') ? c.toDataURL() : '');
async function open(page: Page) {
  await curtain(page).scrollIntoViewIfNeeded(); await curtain(page).click();
  await expect(panel(page)).toBeVisible(); await expect(panel(page).getByRole('button').nth(1)).toBeAttached();
}

test('點窗簾打開, 挑了窗外馬上換, 再點一次拿下來', async ({ page }) => {
  await room(page, all(FAR, FAR2, NEAR)); await open(page);
  await expect(tile(page, FAR)).toHaveAttribute('aria-pressed', 'false');
  await tile(page, FAR).click();
  await expect(tile(page, FAR)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => view(page)).not.toBe('');
  const one = await view(page);
  await tile(page, FAR2).click();   // 同一層: 換掉
  await expect(tile(page, FAR)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => view(page)).not.toBe(one);
  const two = await view(page);
  await tile(page, NEAR).click();   // 不同層: 疊上去
  await expect.poll(() => view(page)).not.toBe(two);
  expect((await stored(page)).hang).toEqual({ far: FAR2, near: NEAR });
  await expect(page.locator('.rm-bg')).toHaveAttribute('aria-label', new RegExp(`外面是${scene(FAR2).name}、${scene(NEAR).name}`));
  await tile(page, NEAR).click(); await tile(page, FAR2).click();
  await expect.poll(() => view(page)).toBe('');
  await expect(page.locator('html')).not.toHaveClass(/rm-hung/);
  await tile(page, FAR).click(); await page.reload();
  await expect.poll(() => view(page)).toBe(one);
});

test('面板不蓋到窗, 整片窗大半看得到; 點房間就闔上, 焦點回到窗簾', async ({ page }) => {
  await room(page, all(FAR)); await open(page);
  const r = await page.evaluate(() => {
    const b = (q: string) => document.querySelector(q)!.getBoundingClientRect(), w = b('.rm-win'), p = b('.rm-wn');
    const over = Math.max(0, Math.min(w.right, p.right) - Math.max(w.left, p.left)) * Math.max(0, Math.min(w.bottom, p.bottom) - Math.max(w.top, p.top));
    const seen = (Math.min(w.right, innerWidth) - Math.max(w.left, 0)) / Math.min(w.width, innerWidth);
    return { over, seen, in: p.left >= 0 && p.top >= 0 && p.right <= innerWidth && p.bottom <= innerHeight, h: p.height, mid: [(Math.max(w.left, 0) + Math.min(w.right, innerWidth)) / 2, (w.top + w.bottom) / 2] };
  });
  expect(r.over, '蓋到窗的面積').toBe(0); expect(r.seen).toBeGreaterThan(.95); expect(r.in).toBe(true); expect(r.h).toBeGreaterThan(180);
  await page.mouse.click(r.mid[0], r.mid[1]);
  await expect(panel(page)).toBeHidden(); await expect(curtain(page)).toBeFocused();
  await open(page); await page.keyboard.press('Escape'); await expect(panel(page)).toBeHidden();
  await open(page); await panel(page).getByRole('button', { name: '闔上' }).click(); await expect(panel(page)).toBeHidden();
});

test('還沒集滿的: 看得出是哪首歌、收了幾件, 掛不上去', async ({ page }) => {
  const objs = OBJ.filter((o) => o.song === scene(FAR).song), some = Object.fromEntries(objs.slice(1).map((o) => [o.id, 2]));
  await room(page, { ...some, ...all(FAR2) }); await open(page);
  const locked = panel(page).getByRole('button', { name: `${scene(FAR).title} ${objs.length - 1}/${objs.length}` });
  await expect(locked).toBeDisabled(); await expect(locked).toContainText(scene(FAR).title);
  await expect(tile(page, FAR)).toHaveCount(0);
  await locked.click({ force: true }); await tile(page, FAR2).click();
  expect((await stored(page)).hang).toEqual({ far: FAR2 });
  // 能掛的排前面; 沒解鎖的一首歌只有一格
  const on = await panel(page).locator('.rm-wn-b').evaluateAll((l) => l.map((b) => !(b as HTMLButtonElement).disabled));
  expect(on).toEqual([...on].sort((a, b) => +b - +a));
  expect(on.length).toBe(LIST.filter((s) => s.song === scene(FAR2).song).length + new Set(LIST.map((s) => s.song).filter((s) => s !== scene(FAR2).song)).size);
});

test('解鎖過的不收回: 收藏清掉、歌多了小物, 還是掛得上去', async ({ page }) => {
  await room(page, all(FAR)); await open(page); await expect(tile(page, FAR)).toBeEnabled();
  expect((await stored(page)).got).toContain(scene(FAR).song);
  await page.evaluate(() => localStorage.removeItem('nishina-gacha-objects'));
  await page.reload(); await open(page);
  await expect(tile(page, FAR)).toBeEnabled();
  await tile(page, FAR).click();
  expect(await stored(page)).toMatchObject({ v: 1, hang: { far: FAR }, got: [scene(FAR).song] });
});

test('鍵盤走得完: 窗簾 → Enter → Tab → 空白鍵掛上 → Esc 回來', async ({ page, isMobile }) => {
  test.skip(isMobile, '鍵盤在桌機上測');
  await room(page, all(FAR, FAR2)); await curtain(page).focus(); await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible(); await expect(tile(page, FAR)).toBeVisible();
  const at = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  for (let i = 0; i < 5 && await at() !== `${scene(FAR).name}　${scene(FAR).title}`; i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(tile(page, FAR)).toHaveAttribute('aria-pressed', 'true'); await expect(tile(page, FAR)).toBeFocused();
  await page.keyboard.press('Escape'); await expect(curtain(page)).toBeFocused();
  expect((await stored(page)).hang).toEqual({ far: FAR });
});

test('小圖照現在的天光, 看得到的才載; 手指按得到', async ({ page }) => {
  const got: string[] = []; page.on('request', (r) => { const m = r.url().match(/room\/win\/(.+)\.webp/); if (m) got.push(m[1]); });
  await room(page, all(FAR)); await page.waitForLoadState('networkidle'); expect(got).toEqual([]);
  await open(page); await expect(panel(page).locator('canvas.on')).toHaveCount(1);
  expect(got).toEqual([scene(FAR).t.n]);
  for (const b of await panel(page).getByRole('button').all()) { const r = (await b.boundingBox())!; expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(24); }
  const c = (await curtain(page).boundingBox())!; expect(Math.min(c.width, c.height)).toBeGreaterThanOrEqual(24);
});

test('整片的蓋掉全部, 拿下來原本掛的還在; 地球一開始就送', async ({ page }) => {
  const four = { d: 'x', h: 'x', k: 'x', n: 'x' }, far = { ...scene(FAR), t: four }, whole = { ...scene(FAR2), id: 'x-special', kind: 'special', name: '整片', t: four }, earth = { ...scene(SKY), id: 'kyomo-sky', song: 'nishina-kyou-mo-kyou-tote-remix', title: '今日も今日とて remix', name: '地球', t: four };
  const body = readFileSync(`public/img/room/win/${scene(FAR).t.n}.webp`);
  await page.route('**/room/win/*', (r) => r.request().url().endsWith('.json') ? r.fulfill({ json: { v: 1, scenes: [far, whole, earth] } }) : r.fulfill({ body, contentType: 'image/webp' }));
  await room(page, all(FAR, FAR2)); await open(page);
  const by = (n: string) => panel(page).getByRole('button', { name: n }), on = () => panel(page).locator('[aria-pressed="true"]').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')!.split('　')[0]));
  await by('地球').click(); await by(far.name).click(); await expect.poll(on).toEqual([far.name, '地球']);
  await by('整片').click(); await expect.poll(on).toEqual(['整片']);
  await by('整片').click(); await expect.poll(on).toEqual([far.name, '地球']);
  await by('整片').click(); await by('地球').click();   // 挑別層的 = 不要整片的了
  await expect.poll(async () => (await on()).includes('整片')).toBe(false);
});

test('載不到就說一聲, 再點一次會重抓', async ({ page }) => {
  await room(page);
  for (const url of ['**/js/room-window.js', '**/room/win/scenes.json']) {
    await page.route(url, (r) => r.abort());
    await curtain(page).scrollIntoViewIfNeeded();
    await Promise.all([page.waitForEvent('requestfailed'), curtain(page).click()]);
    await expect(page.locator('.rm-tip.show'), url).toHaveText('窗景載入失敗，請再試一次'); await expect(panel(page)).toBeHidden();
    await page.unroute(url);
  }
  await open(page);
});
