import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 點窗簾挑窗景: 兩片拉上, 小圖夾在布上, 挑一張就拉開。集滿一首歌的小物, 那首歌的窗景就能掛
type Scene = { id: string; kind: string; song: string; title: string; name: string; t: Record<string, string> };
const LIST: Scene[] = JSON.parse(readFileSync('public/img/room/win/scenes.json', 'utf8')).scenes, scene = (id: string) => LIST.find((s) => s.id === id)!;
const OBJ: { id: string; song: string }[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects;
const FAR = 'yoru_rooftop-far', FAR2 = 'slow_pampas-far', SKY = 'heavysmoke-sky', NEAR = 'plum_branch-near';
// 一開始就能掛的那張 (room-window-pick.js 的 FREE); 集滿這幾首之後能掛的有幾張
const FREE = 'kyomo-sky', count = (...ids: string[]) => LIST.filter((s) => s.id === FREE || ids.some((i) => scene(i).song === s.song)).length;
const all = (...ids: string[]) => Object.fromEntries(OBJ.filter((o) => ids.some((i) => scene(i).song === o.song)).map((o) => [o.id, 1]));
const label = (id: string) => `${scene(id).title}　${scene(id).name}`;

async function room(page: Page, own: Record<string, number> = {}, win?: object) {
  await page.addInitScript(([own, win]) => {
    if (sessionStorage.getItem('rm-intro')) return;
    sessionStorage.setItem('rm-intro', '1');
    if (Object.keys(own as object).length) localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own, coins: 0, stock: 3, day: '2026-12-10' }));
    if (win) localStorage.setItem('nishina-window', JSON.stringify(win));
  }, [own, win] as const);
  await page.goto(`/?t=21:00`);
}
const curtain = (page: Page) => page.locator('.rm-hs[data-k="curtain"]'), group = (page: Page) => page.getByRole('group', { name: '窗景' });
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('nishina-window') ?? 'null'));
const hung = async (page: Page) => (await stored(page))?.hang ?? {};
const view = (page: Page) => page.locator('.rm-win').evaluate((c: HTMLCanvasElement) => c.classList.contains('on') ? c.toDataURL() : '');
const drape = (page: Page) => page.locator('.rm-drape');
async function open(page: Page) {
  await curtain(page).scrollIntoViewIfNeeded(); await curtain(page).click();
  await expect(group(page)).toBeVisible(); await expect(group(page)).not.toHaveClass(/off/); await expect(curtain(page)).toHaveAttribute('aria-expanded', 'true');
}
const shut = async (page: Page) => { await expect(group(page)).toHaveCount(0); await expect(drape(page)).toHaveCount(0); await expect(curtain(page)).toHaveAttribute('aria-expanded', 'false'); };
const pin = (page: Page, id: string) => group(page).getByRole('button', { name: label(id) });
// 以後有 64 張: 拿現有的圖湊
const many = (page: Page, n = 64) => page.route('**/room/win/scenes.json', (r) => r.fulfill({ json: { v: 1, scenes: Array.from({ length: n }, (_, i) => ({ ...scene([FAR, FAR2, NEAR][i % 3]), song: scene(FAR).song, name: `第${i}張`, id: `x${String.fromCharCode(97 + i / 26, 97 + i % 26)}-${scene([FAR, FAR2, NEAR][i % 3]).kind}` })) } }));
// 布那張 canvas 的一格 (房間 480×270 的座標) 有沒有畫東西
const covered = (page: Page, pts: number[][]) => drape(page).evaluate((c: HTMLCanvasElement, pts) => { const q = c.width / 488, x = c.getContext('2d')!; return pts.map(([a, b]) => x.getImageData(Math.floor((a - 118) * 2 * q), Math.floor((b - 5) * 2 * q), 1, 1).data[3] === 255); }, pts);
// 點房間裡的一點 (480×270 的座標)
const at = async (page: Page, x: number, y: number) => { const p = await page.locator('.rm-stage').evaluate((e, [x, y]) => { const r = e.getBoundingClientRect(), s = r.width / 480; return [r.left + x * s, r.top + y * s]; }, [x, y]); await page.mouse.click(p[0], p[1]); };

test.describe('挑窗景: 窗簾拉上、拉開', () => {
  test('平常什麼都不多; 拉上蓋住整扇窗、望遠鏡、窗台, 電腦和檯燈在窗簾前面', async ({ page }) => {
    await room(page, all(FAR, NEAR)); await page.waitForLoadState('networkidle');
    await expect(drape(page)).toHaveCount(0); await expect(page.locator('.rm-pins')).toHaveCount(0);
    await open(page);
    const glass = []; for (let x = 153; x < 328; x += 7) for (let y = 21; y < 118; y += 6) glass.push([x, y]);
    expect(await covered(page, glass)).toEqual(glass.map(() => true));
    expect(await covered(page, [[180, 112], [170, 128], [200, 129], [160, 140]]), '望遠鏡、窗台').toEqual([true, true, true, true]);
    expect(await covered(page, [[300, 125], [270, 140], [172, 138], [175, 145]]), '電腦、檯燈').toEqual([false, false, false, false]);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  test('拉上約 .6 秒, 兩片一起往中間; 環跟著走, 下襬晚一點到, 到了就停', async ({ page }) => {
    await room(page, all(FAR)); await curtain(page).scrollIntoViewIfNeeded();
    const log = await page.evaluate(() => new Promise<{ t: number; top: number; foot: number; right: number }[]>((ok) => {
      const out: { t: number; top: number; foot: number; right: number }[] = []; let t0 = 0;
      const edge = (d: Uint8ClampedArray, w: number, y: number, back = false) => { let n = 0; for (let x = 0; x < w / 2; x++) { const i = (y * w + (back ? w - 1 - x : x)) * 4; if (d[i + 3] === 255) n = x; } return n / (w / 488); };
      (function f() { const c = document.querySelector<HTMLCanvasElement>('.rm-drape'), t = performance.now();
        if (c?.width && c.classList.contains('on')) { t0 ||= t; const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, q = c.width / 488; out.push({ t: t - t0, top: edge(d, c.width, 20 * q), foot: edge(d, c.width, 215 * q), right: edge(d, c.width, 20 * q, true) }); }
        t0 && t - t0 > 1100 ? ok(out) : requestAnimationFrame(f); })();
      document.querySelector<HTMLElement>('.rm-hs[data-k="curtain"]')!.click();
    }));
    const done = log.find((l) => l.top >= 242 && l.foot >= 242)!.t; expect(done).toBeGreaterThan(300); expect(done).toBeLessThan(900);
    for (let i = 1; i < log.length; i++) expect(log[i].top, '一路往中間, 不倒退').toBeGreaterThanOrEqual(log[i - 1].top);
    const mid = log.filter((l) => l.top > 90 && l.top < 200); if (mid.length) { expect(Math.min(...mid.map((l) => l.top - l.foot)), '下襬在後面').toBeGreaterThan(0); expect(Math.max(...mid.map((l) => Math.abs(l.top - l.right))), '左右一起').toBeLessThan(16); }
  });

  test('左邊那片也能點; 讀螢幕只聽到一個', async ({ page }) => {
    await room(page, all(FAR)); const left = page.locator('.rm-hs[data-k="curtain-l"]');
    await expect(page.getByRole('button', { name: '窗簾：窗景' })).toHaveCount(1);
    await left.scrollIntoViewIfNeeded(); await left.click(); await expect(group(page)).toBeVisible();
  });

  test('不換了: 點布、點房間別的地方、Esc, 原樣拉開, 不會順便點到別的東西', async ({ page, isMobile }) => {
    await room(page, all(FAR), { v: 1, hang: { far: FAR } }); await expect.poll(() => view(page)).not.toBe(''); const v = await view(page);
    for (const how of ['布', '房間', 'Esc']) {
      await open(page);
      if (how === '布') await at(page, 240, 15); else if (how === '房間') await at(page, isMobile ? 242 : 417, isMobile ? 190 : 50); else await page.keyboard.press('Escape');
      await shut(page); await expect(curtain(page), how).toBeFocused();
      expect(new URL(page.url()).pathname, how).toBe('/'); await expect(page.locator('dialog[open]')).toHaveCount(0);
      expect(await hung(page), how).toEqual({ far: FAR }); expect(await view(page), how).toBe(v);
    }
  });

  test('減少動態: 直接是拉上、拉開的樣子', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await room(page, all(FAR)); await open(page);
    expect(await covered(page, [[240, 60]])).toEqual([true]);
    await pin(page, FAR).click(); await expect(group(page)).toHaveCount(0, { timeout: 500 }); await expect(drape(page)).toHaveCount(0, { timeout: 500 }); await expect.poll(() => view(page)).not.toBe('');
  });

  test('布還在晃就點: 晃的那一塊收掉, 不疊在拉動的布上面', async ({ page, isMobile }) => {
    test.skip(isMobile, '只有滑鼠'); await room(page); await page.waitForLoadState('networkidle'); await open(page); await page.keyboard.press('Escape'); await shut(page); await page.mouse.move(5, 5); await page.waitForTimeout(400);
    const b = (await curtain(page).boundingBox())!; await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await expect(page.locator('.rm-sway.on')).toHaveCount(1);
    const both = page.evaluate(() => new Promise<number>((ok) => { let n = 0; const t0 = performance.now(); (function f() { if (document.querySelector('.rm-drape.on') && document.querySelector('.rm-sway.on')) n++; performance.now() - t0 > 800 ? ok(n) : requestAnimationFrame(f); })(); }));
    await page.mouse.down(); await page.mouse.up(); expect(await both).toBeLessThanOrEqual(1);
  });

  test('手機: 換完停在看得到窗和窗簾的地方, 想再換不用找; 沒換就回到原來的位置', async ({ page, isMobile }) => {
    test.skip(!isMobile, '桌機整個房間都看得到'); await room(page, all(FAR, FAR2));
    const left = () => page.locator('.rm-pan').evaluate((e) => e.scrollLeft), box = (k: string) => page.locator(k).evaluate((e) => { const r = e.getBoundingClientRect(); return Math.max(0, Math.min(390, r.right) - Math.max(0, r.left)); });
    for (const k of ['curtain-l', 'curtain']) {
      const c = page.locator(`.rm-hs[data-k="${k}"]`); await c.scrollIntoViewIfNeeded(); const was = await left();
      await c.click(); await expect(group(page)).not.toHaveClass(/off/); await at(page, 240, 15); await shut(page); expect(Math.abs(await left() - was), '沒換: 回到原來的位置').toBeLessThan(3);
      await c.click(); await expect(group(page)).not.toHaveClass(/off/); await pin(page, k === 'curtain' ? FAR : FAR2).click(); await shut(page);
      expect(await box('.rm-win'), '窗').toBeGreaterThan(300); expect(await box(`.rm-hs[data-k="${k}"]`), '點過的那片窗簾').toBeGreaterThan(44);
    }
  });

  test('滑鼠移到窗簾: 布晃一下就停, 不多載東西', async ({ page, isMobile }) => {
    test.skip(isMobile, '只有滑鼠'); await room(page); await page.waitForLoadState('networkidle');
    const got: string[] = []; page.on('request', (r) => got.push(r.url()));
    for (const k of ['curtain', 'curtain-l']) {
      await page.locator(`.rm-hs[data-k="${k}"]`).hover(); await expect(page.locator('.rm-sway')).toHaveCount(1); await expect(page.locator('.rm-sway')).toHaveCount(0, { timeout: 2500 });
    }
    expect(got.filter((u) => /room-(drape|window)|room\/win/.test(u))).toEqual([]);
    await expect(curtain(page)).toHaveCSS('cursor', 'pointer');
  });

  test('解鎖過的不收回', async ({ page }) => {
    await room(page, all(FAR)); await open(page);
    await expect.poll(async () => (await stored(page))?.got).toEqual([scene(FAR).song]);
    await page.evaluate(() => localStorage.removeItem('nishina-gacha-objects'));
    await page.reload(); await open(page);
    await pin(page, FAR).click();
    await expect.poll(() => stored(page)).toMatchObject({ v: 1, hang: { far: FAR }, got: [scene(FAR).song] });
  });

  test('載不到就說一聲, 窗簾是開的, 再點一次會重抓; 沒點窗簾的人不載', async ({ page }) => {
    const got: string[] = []; page.on('request', (r) => { if (/room-(window|drape)|room\/win\//.test(r.url())) got.push(r.url()); });
    await room(page); await page.waitForLoadState('networkidle'); expect(got).toEqual([]);
    for (const url of ['**/js/room-window.js', '**/js/room-drape.js', '**/js/room-window-pick.js', '**/room/win/scenes.json']) {
      await page.reload(); await page.route(url, (r) => r.abort()); await curtain(page).scrollIntoViewIfNeeded();
      await Promise.all([page.waitForEvent('requestfailed'), curtain(page).click()]);
      await expect(page.locator('.rm-tip.show'), url).toHaveText('窗景載入失敗，請再試一次'); await expect(group(page)).toHaveCount(0); await expect(drape(page)).toHaveCount(0);
      await page.unroute(url);
    }
    await open(page);
  });
});

test.describe('挑窗景: 夾在布上的小圖', () => {
  test('點一張: 黃框移過去, 窗外先換好才拉開; 同一層換掉、不同層疊上去', async ({ page }) => {
    await room(page, all(FAR, FAR2, NEAR)); await open(page);
    await expect(pin(page, FAR)).toHaveAttribute('aria-pressed', 'false');
    // 小圖有畫出來: 顏色夠多, 每張都不一樣 (能掛的和原本的窗外)
    const pics = () => group(page).locator('.rm-pin:not([aria-disabled]) canvas').evaluateAll((l) => l.map((e) => { const c = e as HTMLCanvasElement, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, n = new Set(); for (let i = 0; i < d.length; i += 4) n.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]); return [n.size > 20, c.toDataURL()]; }));
    await expect.poll(async () => { const p = await pics(); return [p.every((x) => x[0]), new Set(p.map((x) => x[1])).size]; }).toEqual([true, count(FAR, FAR2, NEAR) + 1]);
    const t0 = Date.now(); await pin(page, FAR).click(); expect(await view(page), '布還蓋著的時候就換好了').not.toBe(''); await expect(drape(page)).toHaveCount(1); await shut(page); expect(Date.now() - t0).toBeLessThan(2000);
    const one = await view(page); await page.waitForTimeout(150); expect(await view(page)).toBe(one);
    await open(page); await expect(pin(page, FAR)).toHaveAttribute('aria-pressed', 'true'); await pin(page, FAR2).click(); await shut(page); expect(await view(page)).not.toBe(one);
    await open(page); await pin(page, NEAR).click(); await shut(page); expect(await hung(page)).toEqual({ far: FAR2, near: NEAR });
    // 正在掛的那張 = 拿下來, 也拉開
    await open(page); await pin(page, NEAR).click(); await shut(page); expect(await hung(page)).toEqual({ far: FAR2 });
    await open(page); await pin(page, FAR2).click(); await shut(page); expect(await view(page)).toBe(''); await expect(page.locator('html')).not.toHaveClass(/rm-hung/);
  });

  test('換遠景: 掛著的近景一起拿下來, 挑哪張窗外就是哪張; 換天色不動近景', async ({ page }) => {
    const gold = () => group(page).locator('.rm-pin[aria-pressed="true"]').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label'))), pick = async (id: string) => { await pin(page, id).click(); await shut(page); await open(page); };
    await room(page, all(FAR, FAR2, NEAR, SKY), { v: 1, hang: { far: FAR2, near: NEAR } }); await open(page); expect((await gold()).sort(), '自己加了近景: 兩張').toEqual([label(FAR2), label(NEAR)].sort());
    await pick(FAR); expect(await hung(page)).toEqual({ far: FAR }); expect(await gold()).toEqual([label(FAR)]);
    await pick(NEAR); expect(await hung(page), '近景加在現在的遠景前面').toEqual({ far: FAR, near: NEAR });
    await pick(SKY); expect(await hung(page)).toEqual({ sky: SKY, far: FAR, near: NEAR });
    await pin(page, FAR).click(); await shut(page); expect(await hung(page), '只拿下遠景').toEqual({ sky: SKY, near: NEAR });
  });

  for (const size of [null, [2048, 1000], [1536, 730], [360, 640]] as const) test(`64 張, ${size ? size.join('×') : '這台的大小'}: 一次看得到幾張、不重疊、不躲在電腦後面、不捲整頁`, async ({ page, isMobile }) => {
    test.skip(!!size && (size[0] < 500) !== isMobile, '另一種畫面');
    if (size) await page.setViewportSize({ width: size[0], height: size[1] });
    await many(page); await room(page, all(FAR)); await open(page);
    const r = await page.evaluate(() => {
      const b = (e: Element) => e.getBoundingClientRect(), g = b(document.querySelector('.rm-pins')!), crt = b(document.querySelector('[data-k="crt"]')!), lamp = b(document.querySelector('[data-k="lamp"]')!);
      const pins = [...document.querySelectorAll('.rm-pin')].map(b), all = pins.filter((p) => p.left >= Math.max(0, g.left) - 1 && p.right <= Math.min(innerWidth, g.right) + 1);
      const hit = (p: DOMRect, q: DOMRect) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1;
      return { full: all.length, half: pins.filter((p) => p.left < g.right - 8 && p.right > g.right + 8).length, overlap: all.some((p, i) => all.some((q, j) => i < j && hit(p, q))), behind: all.some((p) => hit(p, crt) || hit(p, lamp)), small: Math.min(...all.map((p) => Math.min(p.width, p.height))), off: [g.left, innerWidth - g.right, g.top], page: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight] };
    });
    expect(r.full).toBe(isMobile ? 9 : 18); expect(r.half, '邊邊留半張').toBe(3); expect(r.overlap).toBe(false); expect(r.behind).toBe(false);
    expect(r.small).toBeGreaterThanOrEqual(isMobile ? 44 : 30); expect(Math.min(...r.off)).toBeGreaterThanOrEqual(-1); expect(Math.max(...r.page), '整頁不能捲').toBeLessThanOrEqual(0);
  });

  test('點開載多少 (全部集滿, 只載看得到的)', async ({ page }) => {
    const hits: string[] = []; page.on('request', (r) => hits.push(r.url()));
    await room(page, all(...LIST.map((s) => s.id))); await page.waitForLoadState('networkidle'); hits.length = 0; await open(page); await page.waitForLoadState('networkidle');
    const kb = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /room-(window|drape)|room\/win/.test(e.name)).reduce((o, e) => { const k = e.name.endsWith('.js') ? 'js' : 'art'; o[k] += (e as PerformanceResourceTiming).encodedBodySize / 1024; return o; }, { js: 0, art: 0 }));
    const seen = await group(page).locator('.rm-pin').evaluateAll((l) => l.filter((e) => (e as HTMLElement & { seen?: boolean }).seen).length);
    console.log(`[perf] 點開窗簾 程式 ${kb.js.toFixed(1)}KB 圖 ${kb.art.toFixed(1)}KB, 畫了 ${seen} 張小圖`);
    expect(kb.js).toBeLessThan(18); expect(seen).toBeLessThanOrEqual(30);
  });

  test('還沒集滿的: 拉上的小窗簾寫收了幾件, 看得到歌名, 掛不上去', async ({ page }) => {
    const objs = OBJ.filter((o) => o.song === scene(FAR).song), some = Object.fromEntries(objs.slice(1).map((o) => [o.id, 2]));
    await room(page, { ...some, ...all(FAR2) }); await open(page);
    const locked = group(page).getByRole('button', { name: `${scene(FAR).title}　${objs.length - 1}/${objs.length}` });
    await expect(locked).toHaveAttribute('aria-disabled', 'true'); await expect(locked).toContainText(`${objs.length - 1}/${objs.length}`);
    await locked.click({ force: true }); await expect(page.locator('.rm-tip.show')).toHaveText(scene(FAR).title); await expect(group(page), '掛不上去就不拉開').toBeVisible();
    await pin(page, FAR2).click(); await expect.poll(() => hung(page)).toEqual({ far: FAR2 });
  });

  test('鍵盤: Enter 拉上, 焦點在正在掛的那張, 方向鍵走、Enter 換, 焦點回到窗簾', async ({ page, isMobile }) => {
    test.skip(isMobile, '鍵盤在桌機上測');
    await many(page); await room(page, all(FAR), { v: 1, hang: { far: 'xaa-far' } }); await curtain(page).focus(); await page.keyboard.press('Enter');
    const nth = (n: number) => group(page).getByRole('button').nth(n), now = () => group(page).getByRole('button').evaluateAll((l) => l.indexOf(document.activeElement as HTMLElement));
    await expect(group(page).locator('[aria-pressed="true"]')).toBeFocused(); const i = await now(); expect(i).toBeGreaterThan(0);
    await page.keyboard.press('ArrowDown'); expect(await now()).toBe(i + 1); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowRight'); expect(await now()).toBe(i + 3); await page.keyboard.press('ArrowLeft'); expect(await now()).toBe(i);
    await expect(page.locator('.rm-tip.show')).not.toBeEmpty();
    await page.keyboard.press('End'); expect(await now()).toBe(64); await expect(nth(64)).toBeInViewport({ ratio: .9 });
    await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); const id = await nth(3).getAttribute('aria-label'); await page.keyboard.press('Enter');
    await shut(page); await expect(curtain(page)).toBeFocused(); expect(Object.keys(await hung(page))).toHaveLength(1); await page.keyboard.press('Enter');
    await expect(group(page).locator('[aria-pressed="true"]')).toHaveAttribute('aria-label', id!); await page.keyboard.press('Escape'); await shut(page); await expect(curtain(page)).toBeFocused();
  });

  test('第一張是原本的窗外, 一次全部拿下來; 看不出差別的排後面', async ({ page }) => {
    await page.route('**/room/win/scenes.json', (r) => r.fulfill({ json: { v: 1, scenes: [{ ...scene(FAR), t: { d: scene(FAR).t.d } }, scene(FAR2), scene(NEAR)] } }));
    await room(page, all(FAR, FAR2, NEAR), { v: 1, hang: { far: FAR2, near: NEAR } }); await open(page);
    const names = await group(page).getByRole('button').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label'))); expect(names).toEqual(['原本的窗外', label(FAR2), label(NEAR), label(FAR)]);
    const none = group(page).getByRole('button', { name: '原本的窗外' }); await expect(none).toHaveAttribute('aria-pressed', 'false');
    await none.click(); await shut(page); expect(await hung(page)).toEqual({}); await open(page); await expect(none).toHaveAttribute('aria-pressed', 'true'); await expect(pin(page, FAR2)).toHaveAttribute('aria-pressed', 'false');
  });

  test('現在這種光看不出差別的, 歌名後面寫什麼時候看得到', async ({ page, isMobile }) => {
    test.skip(isMobile, '滑鼠停在上面才看得到');
    await page.route('**/room/win/scenes.json', (r) => r.fulfill({ json: { v: 1, scenes: [{ ...scene(FAR), t: { d: scene(FAR).t.d } }] } }));
    await room(page, all(FAR)); await open(page); await pin(page, FAR).hover(); await expect(page.locator('.rm-tip.show')).toHaveText(`${scene(FAR).title}　白天限定`);
  });

  test('換完, 滑鼠還停在原地: 不寫底下是什麼, 動了才寫', async ({ page, isMobile }) => {
    test.skip(isMobile, '只有滑鼠'); await room(page, all(FAR, FAR2)); await open(page); const b = (await pin(page, FAR).boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); await shut(page); await page.waitForTimeout(400); await expect(page.locator('.rm-tip.show')).toHaveCount(0);
    await page.mouse.move(x + 4, y + 2); await expect(page.locator('.rm-tip.show')).toHaveText(/歌詞星圖/);
  });

  test('滑鼠拖得動、滾輪也行, 拖完不算點, 放在布上不會拉開', async ({ page }) => {
    await many(page); await room(page, all(FAR)); await open(page); await page.waitForTimeout(400);
    const row = group(page), b = (await row.boundingBox())!, y = b.y + b.height * .3, x = Math.min(page.viewportSize()!.width, b.x + b.width) - 60, left = () => row.evaluate((e) => e.scrollLeft);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 100, y, { steps: 5 }); expect(Math.abs(await left() - 100)).toBeLessThan(3);
    await page.waitForTimeout(120); await page.mouse.move(x - 100, y + 400); await page.waitForTimeout(120); await page.mouse.up(); await page.waitForTimeout(200); expect(await hung(page)).toEqual({}); await expect(group(page)).toBeVisible();
    await page.mouse.move(x, y); await page.mouse.wheel(0, 120); await expect.poll(left).toBeGreaterThan(180); await expect(group(page)).toBeVisible();
    await group(page).getByRole('button').nth(12).press('Enter'); await shut(page); expect(Object.keys(await hung(page)), '拖過之後鍵盤照樣挑得到').toHaveLength(1);
  });
});

test('挑窗景: 整片的蓋掉全部; 地球一開始就送', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const four = { d: 'x', h: 'x', k: 'x', n: 'x' }, far = { ...scene(FAR), t: four }, whole = { ...scene(FAR2), id: 'x-special', kind: 'special', name: '整片', t: four }, earth = { ...scene(SKY), id: 'kyomo-sky', song: 'nishina-kyou-mo-kyou-tote-remix', title: '今日も今日とて remix', name: '地球', t: four, front: undefined };
  const body = readFileSync(`public/img/room/win/${scene(FAR).t.n}.webp`);
  await page.route('**/room/win/*', (r) => r.request().url().endsWith('.json') ? r.fulfill({ json: { v: 1, scenes: [far, whole, earth] } }) : r.fulfill({ body, contentType: 'image/webp' }));
  await room(page, all(FAR, FAR2));
  const go = async (n: string, on: number) => { await open(page); await group(page).getByRole('button', { name: n }).click(); await shut(page); await open(page); await expect(group(page).locator('[aria-pressed="true"]')).toHaveCount(on); await page.keyboard.press('Escape'); await shut(page); };
  await go('地球', 1); await go(far.name, 2); expect(await hung(page)).toEqual({ sky: 'kyomo-sky', far: FAR });
  await go('整片', 1); await go('整片', 2); await go('整片', 1); await go('地球', 2); expect((await hung(page)).special).toBeUndefined();
});

/* 小圖多到放不下的時候, 窗簾桿上的夾子帶著小圖走: 停在哪個夾子, 小圖就滑到那一段 (public/js/rail.js) */
test.describe('窗簾桿上的夾子', () => {
  const rail = (page: Page) => page.locator('.rm-rail'), row = (page: Page) => page.locator('.rm-pins'), left = (page: Page) => row(page).evaluate((e) => e.scrollLeft);
  // 每個夾子現在是哪一種: on 亮的、here 正在掛的 (黃的)、off; y 是夾子最低到第幾格 (指著的會沉下去)。讀畫出來的顏色, 不看程式裡記的
  const clips = (page: Page) => page.locator('.rm-clips').evaluate((c: HTMLCanvasElement) => {
    const q = c.width / 488, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, kind = (x: number, y: number) => { const i = (Math.floor((y + .5) * q) * c.width + Math.floor((x + .5) * q)) * 4, [r, g, b] = [d[i], d[i + 1], d[i + 2]]; return r - b > 60 && r > 150 ? 'here' : b > 200 ? 'on' : r >= 85 && b >= 115 && b - g > 25 ? 'off' : ''; };
    const out: { x: number; k: string; y: number }[] = []; for (let x = 0; x < 488; x++) { const k = kind(x, 9); if (k && (!out.length || x / 2 + 118 - out.at(-1)!.x > 2.5)) { let y = 9; while (y < 17 && kind(x, y + 1)) y++; out.push({ x: x / 2 + 118, k, y }); } } return out; });
  // rail: 1 = 已經用過夾子了, 拉上的時候不再跑一趟
  const open64 = async (page: Page, win?: object) => { await many(page); await room(page, all(FAR), { v: 1, rail: 1, ...win }); await open(page); await expect(rail(page)).toBeVisible(); await page.waitForTimeout(350); };
  const spot = async (page: Page, f: number) => { const b = (await rail(page).boundingBox())!; return { x: b.x + b.width * f, y: b.y + b.height * .4, b }; };
  const settled = async (page: Page) => { let was = -1; await expect.poll(async () => { const n = await left(page), same = Math.abs(n - was) < .6; was = n; return same; }, { intervals: [120] }).toBe(true); return was; };

  test('停在夾子上: 小圖滑到那一段, 正好在夾子下面; 離開停在原地; 亮的夾子就是看得到的那一段', async ({ page, isMobile }) => {
    test.skip(isMobile, '滑鼠'); await open64(page); await expect(rail(page)).toHaveAttribute('aria-hidden', 'true');
    // 沒掛東西的時候, 黃的是第一個 (原本的窗外): 旁邊那個亮著才算在看得到的那一段裡
    const lit = async () => { const c = await clips(page); return c.map((e, i) => e.k === 'on' || e.k === 'here' && c[i + 1]?.k === 'on' ? i : -1).filter((i) => i >= 0); }, first = await lit();
    expect((await clips(page)).length).toBe(24); expect(first[0]).toBe(0); expect(first.length).toBeGreaterThan(3); expect(first.length).toBeLessThan(12);
    for (const f of [.75, .3, .97, .03]) {
      const { x, y, b } = await spot(page, f); await page.mouse.move(x, y); await settled(page); const now = await settled(page);
      const under = await page.evaluate(([x, y]) => { const e = document.elementsFromPoint(x, y).find((e) => e.closest('.rm-pin'))?.closest('.rm-pin'), l = [...document.querySelectorAll('.rm-pin')]; return e ? l.indexOf(e) / l.length : -1; }, [x, b.y + b.height + 30]);
      expect(Math.abs(under - f), `指著 ${f}, 底下是 ${under}`).toBeLessThan(.07);
      const c = await clips(page), on = await lit(), at = c.findIndex((e) => e.y === Math.max(...c.map((e) => e.y))); expect(on).toEqual(Array.from({ length: on.length }, (_, i) => on[0] + i)); expect(on).toContain(at); expect(c[at].y - c[(at + 5) % 24].y, '指著的往下沉').toBeGreaterThanOrEqual(1);
      await page.mouse.move(x, b.y + b.height + 30, { steps: 4 }); await page.waitForTimeout(350); expect(Math.abs(await left(page) - now), '離開之後停在原地').toBeLessThan(40);
    }
    const before = await lit(); await page.mouse.wheel(0, 900); await settled(page); expect((await lit())[0], '滾輪: 亮的跟著走').toBeGreaterThan(before[0]);
  });

  test('跟著手走有緩衝, 不用跳的; 很快掃過不算; 沿著桿子移就動', async ({ page, isMobile }) => {
    test.skip(isMobile, '滑鼠'); await open64(page); const { x, y, b } = await spot(page, .8);
    for (let i = 0; i < 3; i++) { await page.mouse.move(x - 100 + i * 40, b.y + b.height + 40); await page.mouse.move(x - 100 + i * 40, b.y - 8, { steps: 6 }); } await page.waitForTimeout(300); expect(await left(page), '掃過去').toBe(0);
    const trace = page.evaluate(() => new Promise<number[]>((ok) => { const e = document.querySelector('.rm-pins')!, l: number[] = [], t0 = performance.now(); (function f() { l.push(e.scrollLeft); performance.now() - t0 > 1500 ? ok(l) : requestAnimationFrame(f); })(); }));
    await page.mouse.move(x, y); const l = await trace, d = l.slice(1).map((v, i) => v - l[i]), all = l.at(-1)!;
    expect(all).toBeGreaterThan(200); expect(Math.min(...d), '不會衝過頭再回來').toBeGreaterThan(-1.5); expect(d.filter((v) => v > .5).length, '分好幾格走到').toBeGreaterThan(6); expect(Math.max(...d)).toBeLessThan(all * .5);
    await page.mouse.move(b.x + b.width * .3, b.y - 20); await page.waitForTimeout(150); await page.mouse.move(b.x + b.width * .3, y);
    for (let i = 1; i < 14; i++) { await page.mouse.move(b.x + b.width * .3 + i * 5, y); await page.waitForTimeout(16); } expect(await left(page), '一路沒停也會動').toBeLessThan(all - 30);
  });

  test('按下去直接到, 窗簾不會拉開; 正在掛的那張的夾子是黃的, 跟黃框同一個黃', async ({ page, isMobile }) => {
    await open64(page, { v: 1, hang: { far: 'xbk-far' } }); const c = await clips(page), here = c.filter((e) => e.k === 'here'); expect(here).toHaveLength(1);
    const at = await page.evaluate(() => { const b = document.querySelector<HTMLElement>('.rm-pin[aria-pressed="true"]')!, e = b.closest<HTMLElement>('.rm-pins')!, r = document.querySelector('.rm-rail')!.getBoundingClientRect(), s = document.querySelector('.rm-stage')!.getBoundingClientRect(); return { c: (b.offsetLeft + b.offsetWidth / 2) / e.scrollWidth, l: (r.left - s.left) / s.width * 480, w: r.width / s.width * 480, gold: getComputedStyle(b).getPropertyValue('--gold').trim() }; });
    expect(Math.abs((here[0].x - at.l) / at.w - at.c), '夾子在桿子上的位置 = 那張在全部裡的位置').toBeLessThan(.08);
    expect(await page.locator('.rm-clips').evaluate((c: HTMLCanvasElement, [x, gold]) => { const q = c.width / 488, d = c.getContext('2d')!.getImageData((+x - 118) * 2 * q, 0, 4 * q, c.height).data; for (let i = 0; i < d.length; i += 4) if ('#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('') === gold) return true; return false; }, [here[0].x, at.gold] as const)).toBe(true);
    const { x, y } = await spot(page, .9), was = await left(page); if (isMobile) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); await settled(page); expect(await left(page)).toBeGreaterThan(was + 60); await expect(group(page)).toBeVisible(); await expect(curtain(page)).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape'); await shut(page); await expect(rail(page)).toHaveCount(0); await expect(page.locator('.rm-clips')).toHaveCount(0);
  });

  test('手指沿著桿子滑: 碰得到的高度夠, 小圖跟著走, 房間不動, 放開停在原地', async ({ page, isMobile }) => {
    test.skip(!isMobile, '手指'); await open64(page); const { x, y, b } = await spot(page, .2); expect(b.height).toBeGreaterThanOrEqual(44); const pan = () => page.locator('.rm-pan').evaluate((e) => e.scrollLeft), was = await pan();
    const cdp = await page.context().newCDPSession(page), touch = (type: string, x?: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: x == null ? [] : [{ x, y }] });
    await touch('touchStart', x); const seen = []; for (let i = 1; i <= 20; i++) { await touch('touchMove', x + b.width * .03 * i); await page.waitForTimeout(16); seen.push(await left(page)); } await settled(page); const end = await left(page); await touch('touchEnd');
    expect(new Set(seen).size, '邊滑邊動').toBeGreaterThan(8); expect(end).toBeGreaterThan(600); await page.waitForTimeout(300); expect(Math.abs(await left(page) - end)).toBeLessThan(2); expect(await pan()).toBe(was); await expect(group(page)).toBeVisible();
    for (const [w, h] of [[360, 640], [844, 390]]) { await page.keyboard.press('Escape'); await shut(page); await page.setViewportSize({ width: w, height: h }); await open(page); await expect(rail(page)).toBeVisible();
      const r = await page.evaluate(() => { const a = document.querySelector('.rm-rail')!.getBoundingClientRect(), p = Math.min(...[...document.querySelectorAll('.rm-pin canvas')].map((c) => c.getBoundingClientRect().top)); return [a.height, a.bottom - p]; }); expect(r[0], `${w}×${h}`).toBeGreaterThanOrEqual(44); expect(r[1], '不蓋住小圖').toBeLessThanOrEqual(1); }
  });

  test('放得下的時候就只是夾子: 停上去、按下去都跟布一樣', async ({ page, isMobile }) => {
    await many(page, 5); await room(page, all(FAR)); await open(page); await page.waitForTimeout(350); await expect(rail(page)).toHaveCount(0); await expect(page.locator('.rm-clips')).toHaveCount(0);
    if (!isMobile) await expect.poll(() => row(page).evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await at(page, 240, 8); await shut(page);
  });

  test('鍵盤: Home 到第一張、End 到最後一張, 亮的夾子跟著', async ({ page, isMobile }) => {
    test.skip(isMobile, '鍵盤在桌機上測'); await open64(page); const on = async () => (await clips(page)).map((c, i) => c.k === 'off' ? -1 : i).filter((i) => i >= 0);
    await page.keyboard.press('End'); await expect(group(page).getByRole('button').last()).toBeFocused(); await expect.poll(async () => (await on()).at(-1)).toBe(23);
    await page.keyboard.press('Home'); await expect(group(page).getByRole('button').first()).toBeFocused(); await expect.poll(async () => (await on())[0]).toBe(0);
  });

  test('剛拉上的時候亮的那一段沿著桿子跑一趟, 經過的夾子往下沉, 小圖不動; 用過夾子就不再跑', async ({ page }) => {
    const log = () => page.evaluate(() => new Promise<{ on: number; low: number; left: number }[]>((ok) => {
      const out: { on: number; low: number; left: number }[] = []; let t0 = 0; document.querySelector<HTMLElement>('.rm-hs[data-k="curtain"]')!.click();
      (function f() { const c = document.querySelector<HTMLCanvasElement>('.rm-clips'); if (c?.width) { t0 ||= performance.now(); const q = c.width / 488, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, at = (y: number, x: number) => (Math.floor((y + .5) * q) * c.width + Math.floor((x + .5) * q)) * 4; let on = -1, low = -1;
          for (let x = 0; x < 488; x++) { if (d[at(9, x) + 2] > 200 && d[at(9, x)] > 190) on = x; if (d[at(14, x) + 2] > 200 && d[at(14, x)] > 190) low = x; } out.push({ on, low, left: document.querySelector('.rm-pins')!.scrollLeft }); }
        t0 && performance.now() - t0 > 2200 ? ok(out) : requestAnimationFrame(f); })(); }));
    await many(page); await room(page, all(FAR)); await page.waitForLoadState('networkidle'); const l = await log(), far = Math.max(...l.map((e) => e.on)), seen = await rail(page).evaluate((e) => (e.getBoundingClientRect().right - document.querySelector('.rm-clips')!.getBoundingClientRect().left) / document.querySelector('.rm-clips')!.getBoundingClientRect().width * 488);
    expect(far, '跑到最右邊').toBeGreaterThan(seen - 40); expect(l.at(-1)!.on, '跑回來').toBe(l[0].on); expect(new Set(l.map((e) => e.low)).size, '一個一個往下沉').toBeGreaterThan(5); expect(l.at(-1)!.low).toBe(-1); expect(new Set(l.map((e) => e.left)).size, '小圖不動').toBe(1);
    const { x, y } = await spot(page, .8); if (page.viewportSize()!.width < 500) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); await settled(page); await page.keyboard.press('Escape'); await shut(page);
    const m = await log(); expect(new Set(m.map((e) => e.on)).size, '用過了, 不再跑').toBe(1);
  });

  test('一開始捲, 下一段就先畫好, 不會先空著', async ({ page, isMobile }) => {
    test.skip(isMobile, '滑鼠'); await open64(page); const ready = () => row(page).evaluate((e) => [...e.querySelectorAll<HTMLElement>('.rm-pin.in')].length); const n = await ready();
    await page.mouse.move(700, 250); await page.mouse.wheel(0, 120); await expect.poll(ready).toBeGreaterThan(n + 15); expect(await ready()).toBeLessThan(60);
  });

  test('減少動態: 直接到那一段', async ({ page, isMobile }) => {
    test.skip(isMobile, '滑鼠'); await page.emulateMedia({ reducedMotion: 'reduce' }); await open64(page);
    const steps = page.evaluate(() => new Promise<number>((ok) => { const e = document.querySelector('.rm-pins')!, l = new Set<number>(), t0 = performance.now(); (function f() { l.add(e.scrollLeft); performance.now() - t0 > 700 ? ok(l.size) : requestAnimationFrame(f); })(); }));
    const { x, y } = await spot(page, .7); await page.mouse.move(x, y); expect(await steps).toBe(2);
  });

  // 別的地方也能用: 直的一排、自己的記號, 只認得幾段和現在看到哪裡
  test('rail.js 自己一支: 直的也行, 只回去哪裡, 不碰別人的東西', async ({ page, isMobile }) => {
    test.skip(isMobile, '滑鼠'); await page.goto('/'); await page.setContent('<div id="r" style="position:fixed;left:50px;top:100px;width:20px;height:400px"></div>'); await page.addScriptTag({ url: '/js/rail.js' });
    await page.evaluate(() => { const w = window as any; w.out = []; w.looks = []; w.rail = w.Rail({ el: document.getElementById('r'), at: [.1, .3, .5, .7, .9], along: 'y', go: (f: number) => { w.out.push(f); w.rail.see(f * .8, f * .8 + .2); }, draw: (s: object) => w.looks.push(JSON.stringify(s)) }); w.rail.see(0, .2); });
    await page.mouse.move(60, 380); await page.waitForTimeout(700);
    const r = await page.evaluate(() => { const w = window as any; return { last: w.out.at(-1), n: w.out.length, look: JSON.parse(w.looks.at(-1)), near: w.rail.near(.95) }; });
    expect(Math.abs(r.last - .75)).toBeLessThan(.01); expect(r.n).toBeGreaterThan(5); expect(r.look).toEqual({ on: [false, false, false, true, false], at: 3 }); expect(r.near).toBe(4);
  });
});

/* 剛集滿一首歌, 第一次回到房間: 窗簾是拉上的, 停一下自己拉開, 窗外就是新的那張。扭蛋頁把它寫進 due */
test.describe('剛集滿一首歌的那一幕', () => {
  const due = (id: string, on = 'dhkn') => ({ song: scene(id).song, id, on });
  // 房間第一次看得到的那一刻, 布蓋住窗了沒; 之後什麼時候拉開完
  const watch = (page: Page) => page.addInitScript(() => {
    const w = window as any; w.__log = { first: null, open: 0 }; let t0 = 0;
    (function f() { const st = document.querySelector('.rm-stage'), c = document.querySelector<HTMLCanvasElement>('.rm-drape'), on = st && getComputedStyle(st).visibility === 'visible' && !document.documentElement.classList.contains('rm-intro');
      if (on && w.__log.first === null && document.querySelector('.rm-snd')) { w.__log.first = !!c?.classList.contains('on'); t0 = performance.now(); } if (w.__log.first && !c && !w.__log.open) w.__log.open = performance.now() - t0; requestAnimationFrame(f); })();
  });
  const log = (page: Page) => page.evaluate(() => (window as any).__log as { first: boolean | null; open: number });

  test('房間出現的時候是拉上的, 慢慢拉開, 掛著新的那張; 只演一次', async ({ page, isMobile }) => {
    await watch(page); await room(page, all(FAR, FAR2), { v: 1, hang: { far: FAR2, near: NEAR }, due: [due(FAR)] });
    await expect.poll(async () => (await log(page)).open, { timeout: 9000 }).toBeGreaterThan(0); const l = await log(page);
    expect(l.first).toBe(true); expect(l.open).toBeGreaterThan(1800); expect(l.open).toBeLessThan(4500);
    expect(await stored(page)).toMatchObject({ due: [] }); expect(await hung(page), '換了遠景, 近景一起拿下來').toEqual({ far: FAR }); await expect.poll(() => view(page)).not.toBe('');
    if (isMobile) { const b = (await page.locator('.rm-win').boundingBox())!, c = (await page.locator('.rm-hs[data-k="curtain-l"]').boundingBox())!; expect(390 - b.x, '手機停在窗戶').toBeGreaterThan(300); expect(c.x + c.width, '收好的窗簾也看得到').toBeGreaterThan(48); }
    await page.locator('.rm-hs[data-k="sky"]').click({ trial: true });
    await page.reload(); await expect.poll(() => view(page)).not.toBe(''); await expect(drape(page)).toHaveCount(0); expect((await log(page)).first).toBe(false);
  });

  test('一次集滿兩首, 一張近景一張遠景: 一起掛上, 只演一次', async ({ page }) => {
    await watch(page); await room(page, all(FAR, NEAR), { v: 1, hang: { far: FAR2 }, due: [due(NEAR), due(FAR)] });
    await expect.poll(async () => (await log(page)).open, { timeout: 9000 }).toBeGreaterThan(0); expect(await stored(page)).toMatchObject({ due: [] }); expect(await hung(page)).toEqual({ far: FAR, near: NEAR });
  });

  test('現在這種光看不出來的留著, 等看得出來的時候再演', async ({ page }) => {
    await watch(page); await room(page, all(FAR), { v: 1, due: [due(FAR, 'd')] }); await page.waitForLoadState('networkidle');
    expect((await log(page)).first).toBe(false); expect((await stored(page)).due).toHaveLength(1);
    await page.goto('/?t=12:00'); await expect.poll(async () => (await stored(page)).due).toEqual([]); expect((await log(page)).first).toBe(true); expect(await hung(page)).toEqual({ far: FAR });
  });

  test('按上一頁回來 (瀏覽器留著的舊房間) 也會演; 流星不從布前面劃過去', async ({ page }) => {
    await watch(page); await room(page, all(FAR)); await page.waitForLoadState('networkidle');
    await page.evaluate((d) => { localStorage.setItem('nishina-window', JSON.stringify({ v: 1, due: [d] })); dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }, due(FAR));
    await expect.poll(async () => (await log(page).catch(() => null))?.first).toBe(true); await expect(page.locator('.rm-sky')).toBeHidden();
    await expect.poll(() => hung(page).catch(() => null)).toEqual({ far: FAR });
  });

  test('從窗外進來的: 拉開外面那扇窗, 看到的房間窗簾是拉上的', async ({ page }) => {
    await watch(page); await page.addInitScript((d) => localStorage.setItem('nishina-window', JSON.stringify({ v: 1, due: [d] })), due(FAR)); await page.goto('/?t=21:00');
    await page.waitForTimeout(1500); expect((await log(page)).first).toBe(null); await page.keyboard.press('Escape');
    await expect.poll(async () => (await log(page)).first).toBe(true); await expect.poll(async () => (await log(page)).open, { timeout: 6000 }).toBeGreaterThan(0);
  });

  test('減少動態: 不演, 直接掛好; 圖載不到: 房間照樣出現', async ({ page }) => {
    await page.route('**/js/room-drape.js', (r) => r.abort()); await watch(page); await room(page, all(FAR), { v: 1, due: [due(FAR)] });
    await expect(page.locator('.rm-stage')).toBeVisible(); await expect(page.locator('html')).not.toHaveClass(/rm-due/); await page.unroute('**/js/room-drape.js');
    await page.emulateMedia({ reducedMotion: 'reduce' }); await page.reload(); await expect.poll(() => hung(page)).toEqual({ far: FAR }); await expect(drape(page)).toHaveCount(0); expect((await log(page)).first).toBe(false); await expect.poll(() => view(page)).not.toBe('');
  });
});
