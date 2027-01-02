import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

// 點右邊那片窗簾挑窗景: 集滿一首歌的小物, 那首歌的窗景就能掛。兩種挑法 (?pick=):
//   a 直接在窗裡左右拖, 上面是天色、中間是遠景、窗台是窗邊的東西   b 小圖夾在窗簾桿上, 橫著捲
type Scene = { id: string; kind: string; song: string; title: string; name: string; t: Record<string, string> };
const LIST: Scene[] = JSON.parse(readFileSync('public/img/room/win/scenes.json', 'utf8')).scenes, scene = (id: string) => LIST.find((s) => s.id === id)!;
const OBJ: { id: string; song: string }[] = JSON.parse(readFileSync('public/gacha/objects.json', 'utf8')).objects;
const FAR = 'yoru_rooftop-far', FAR2 = 'slow_pampas-far', SKY = 'heavysmoke-sky', NEAR = 'plum_branch-near';
const all = (...ids: string[]) => Object.fromEntries(OBJ.filter((o) => ids.some((i) => scene(i).song === o.song)).map((o) => [o.id, 1]));
const label = (id: string) => `${scene(id).title}　${scene(id).name}`;

async function room(page: Page, pick: string, own: Record<string, number> = {}, win?: object) {
  await page.addInitScript(([own, win]) => {
    if (sessionStorage.getItem('rm-intro')) return;
    sessionStorage.setItem('rm-intro', '1');
    if (Object.keys(own as object).length) localStorage.setItem('nishina-gacha-objects', JSON.stringify({ v: 1, own, coins: 0, stock: 3, day: '2026-12-10' }));
    if (win) localStorage.setItem('nishina-window', JSON.stringify(win));
  }, [own, win] as const);
  await page.goto(`/?t=21:00&pick=${pick}`);
}
const curtain = (page: Page) => page.locator('.rm-hs[data-k="curtain"]'), group = (page: Page) => page.getByRole('group', { name: '窗景' });
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('nishina-window') ?? 'null'));
const hung = async (page: Page) => (await stored(page))?.hang ?? {};
const view = (page: Page) => page.locator('.rm-win').evaluate((c: HTMLCanvasElement) => c.classList.contains('on') ? c.toDataURL() : '');
async function open(page: Page) {
  await curtain(page).scrollIntoViewIfNeeded(); await curtain(page).click();
  await expect(group(page)).toBeVisible(); await expect(curtain(page)).toHaveAttribute('aria-expanded', 'true');
}
const shut = async (page: Page) => { await curtain(page).click(); await expect(group(page)).toHaveCount(0); await expect(curtain(page)).toHaveAttribute('aria-expanded', 'false'); };
const band = (page: Page, name: '天色' | '遠景' | '窗邊') => page.getByRole('slider', { name });
const pin = (page: Page, id: string) => group(page).getByRole('button', { name: label(id) });
// 在那一條上往左拖 px (螢幕), 慢慢放手
async function drag(page: Page, name: '天色' | '遠景' | '窗邊', dx: number) {
  const b = (await band(page, name).boundingBox())!, w = page.viewportSize()!.width, x = Math.min(w, b.x + b.width) / 2 + Math.max(0, b.x) / 2 - dx / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y, { steps: 4 }); await page.mouse.move(x + dx, y, { steps: 4 });
  await page.waitForTimeout(120); await page.mouse.up();
}

for (const pick of ['a', 'b']) test.describe(`挑窗景 ${pick}`, () => {
  test('沒有浮動視窗: 不蓋住房間裡別的東西; 窗大半看得到', async ({ page }) => {
    await room(page, pick, all(FAR, NEAR)); await open(page); await page.waitForTimeout(700);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    const r = await page.evaluate(() => {
      const b = (q: string) => document.querySelector(q)!.getBoundingClientRect(), w = b('.rm-win'), g = b('[role="group"][aria-label="窗景"]'), k = w.width / 176;
      const hit = [...document.querySelectorAll<HTMLElement>('.rm-hs')].filter((e) => !['sky', 'moon', 'telescope'].includes(e.dataset.k!)).filter((e) => { const r = e.getBoundingClientRect(); return Math.min(r.right, g.right) - Math.max(r.left, g.left) > 1 && Math.min(r.bottom, g.bottom) - Math.max(r.top, g.top) > 1; }).map((e) => e.dataset.k);
      return { hit, over: Math.max(0, Math.min(w.bottom, g.bottom) - w.top) / w.height, seen: (Math.min(w.right, innerWidth) - Math.max(w.left, 0)) / Math.min(w.width, innerWidth), k };
    });
    expect(r.hit.filter((k) => k !== 'crt'), '蓋到的東西').toEqual([]);
    if (pick === 'b') { expect(r.hit).toEqual([]); expect(r.over, '小圖擋到窗的高度').toBeLessThan(.12); }
    expect(r.seen).toBeGreaterThan(.8);
    const c = (await curtain(page).boundingBox())!; expect(page.viewportSize()!.width - c.x, '右邊窗簾要留在畫面上, 才收得起來').toBeGreaterThan(24);
  });

  test('左邊那片窗簾也能點, 再點一次收起來; 讀螢幕只聽到一個', async ({ page }) => {
    await room(page, pick, all(FAR)); const left = page.locator('.rm-hs[data-k="curtain-l"]');
    await left.scrollIntoViewIfNeeded(); await left.click(); await expect(group(page)).toBeVisible();
    await page.waitForTimeout(600); const b = (await left.boundingBox())!; expect(b.x + b.width, '剛點的那片要留在畫面上').toBeGreaterThan(24);
    await page.mouse.click(Math.max(0, b.x) + 8, b.y + b.height / 2); await expect(group(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '窗簾：窗景' })).toHaveCount(1);
  });

  test('再點窗簾、Esc 都會收起來, 焦點在窗簾; 挑的留著', async ({ page }) => {
    await room(page, pick, all(FAR)); await open(page);
    if (pick === 'a') await band(page, '遠景').press('ArrowRight'); else await pin(page, FAR).click();
    await expect.poll(() => hung(page)).toEqual({ far: FAR });
    await shut(page); await open(page); await page.keyboard.press('Escape');
    await expect(group(page)).toHaveCount(0); await expect(curtain(page)).toBeFocused();
    await expect.poll(() => view(page)).not.toBe(''); const v = await view(page);
    await page.reload(); await expect.poll(() => view(page)).toBe(v);
    await expect(page.locator('.rm-bg')).toHaveAttribute('aria-label', new RegExp(`外面是${scene(FAR).name}`));
  });

  test('點房間別的地方也收起來', async ({ page }) => {
    await room(page, pick, all(FAR)); await open(page);
    await page.locator('.rm-stage').click({ position: await page.evaluate(() => { const s = +getComputedStyle(document.querySelector('.rm-stage')!).getPropertyValue('--s'); return { x: 240 * s, y: 140 * s }; }) });
    await expect(group(page)).toHaveCount(0);
  });

  test('解鎖過的不收回', async ({ page }) => {
    await room(page, pick, all(FAR)); await open(page);
    await expect.poll(async () => (await stored(page))?.got).toEqual([scene(FAR).song]);
    await page.evaluate(() => localStorage.removeItem('nishina-gacha-objects'));
    await page.reload(); await open(page);
    if (pick === 'a') await band(page, '遠景').press('ArrowRight'); else await pin(page, FAR).click();
    await expect.poll(() => stored(page)).toMatchObject({ v: 1, hang: { far: FAR }, got: [scene(FAR).song] });
  });

  test('載不到就說一聲, 再點一次會重抓; 沒點窗簾的人不載', async ({ page }) => {
    const got: string[] = []; page.on('request', (r) => { if (/room-window|room\/win\//.test(r.url())) got.push(r.url()); });
    await room(page, pick); await page.waitForLoadState('networkidle'); expect(got).toEqual([]);
    for (const url of ['**/js/room-window.js', '**/js/room-window-pick.js', '**/room/win/scenes.json']) {
      await page.reload(); await page.route(url, (r) => r.abort()); await curtain(page).scrollIntoViewIfNeeded();
      await Promise.all([page.waitForEvent('requestfailed'), curtain(page).click()]);
      await expect(page.locator('.rm-tip.show'), url).toHaveText('窗景載入失敗，請再試一次'); await expect(group(page)).toHaveCount(0);
      await page.unroute(url);
    }
    await open(page);
  });
});

test.describe('挑窗景 a: 在窗裡滑', () => {
  test('拖多少走多少, 放手停在那張; 再拖回來就是原本的窗外', async ({ page }) => {
    await room(page, 'a', all(FAR, FAR2)); await open(page); await page.waitForTimeout(900);   // 進去那一下輕輕動完
    const w = (await page.locator('.rm-win').boundingBox())!.width, step = Math.min(w, page.viewportSize()!.width) * .45;
    await drag(page, '遠景', -step);
    await expect.poll(() => hung(page)).toEqual({ far: LIST.filter((s) => s.kind === 'far')[0].id });
    await drag(page, '遠景', step);
    await expect.poll(() => hung(page)).toEqual({});
    await shut(page); await expect.poll(() => view(page)).toBe('');
    await expect(page.locator('html')).not.toHaveClass(/rm-hung/);
  });

  // 比螢幕上看到的: 滑的時候天空畫在 canvas 裡, 收起來之後是後面那層
  const seen = async (page: Page) => { await page.mouse.move(2, 2); await page.addStyleTag({ content: '.rm-tip, .rm-hs, .rm-sky, .rm-px { visibility: hidden !important; } .rm-band { opacity: 0 !important; }' }); return sharp(await page.locator('.rm-win').screenshot()).removeAlpha().raw().toBuffer(); };
  test('收起來之後, 窗外跟滑的時候停著的那張一格不差', async ({ page }) => {
    // 倍率是整數才比得準: 不整除的時候, 後面那層天空和 canvas 各自縮放, 邊上會差幾點
    test.skip(test.info().project.name !== 'desktop', '手機的倍率不是整數'); await page.setViewportSize({ width: 1920, height: 1080 });
    await room(page, 'a', all(SKY, FAR, NEAR)); await open(page);
    for (const n of ['天色', '遠景', '窗邊'] as const) await band(page, n).press('ArrowRight');
    await expect.poll(() => hung(page)).toEqual({ sky: SKY, far: FAR, near: NEAR });
    await page.waitForTimeout(1500); const a = await seen(page);
    await page.keyboard.press('Escape'); await expect(group(page)).toHaveCount(0); await page.waitForTimeout(500);
    const b = await seen(page); expect(a.length).toBe(b.length); expect(a.filter((v, n) => v !== b[n]).length, '不一樣的點').toBe(0);
  });

  test('兩邊有箭頭: 點左邊是上一張; 歌名停一下就收', async ({ page }) => {
    await room(page, 'a', all(FAR, FAR2)); await open(page); await page.waitForTimeout(900);
    const b = (await band(page, '遠景').boundingBox())!, x = Math.max(0, b.x) + 20, y = b.y + b.height / 2;
    expect(await band(page, '遠景').evaluate((e) => ['::before', '::after'].map((p) => getComputedStyle(e, p).content))).toEqual(['""', '""']);
    await band(page, '遠景').press('ArrowRight'); await expect.poll(() => hung(page)).not.toEqual({}); await expect(page.locator('.rm-tip.show')).toBeVisible();
    await expect(page.locator('.rm-tip.show')).toHaveCount(0, { timeout: 4000 });
    await page.mouse.click(x, y); await expect.poll(() => hung(page)).toEqual({});
  });

  test('點窗的中間就是選好了; 滑鼠停在哪條, 那一層晃一下', async ({ page, isMobile }) => {
    await room(page, 'a', all(FAR, FAR2)); await open(page); await page.waitForTimeout(1200);
    await band(page, '遠景').press('ArrowRight'); await expect.poll(() => hung(page)).not.toEqual({}); await page.waitForTimeout(1200); const h = await hung(page);
    const b = (await band(page, '遠景').boundingBox())!, w = page.viewportSize()!.width, x = (Math.max(0, b.x) + Math.min(w, b.x + b.width)) / 2, y = b.y + b.height / 2;
    if (!isMobile) { await page.mouse.move(5, 5); const still = await view(page); await page.mouse.move(x, y); await expect.poll(() => view(page), { intervals: [40] }).not.toBe(still); await expect.poll(() => view(page)).toBe(still); }
    await page.mouse.click(x, y); await expect(group(page)).toHaveCount(0); expect(await hung(page)).toEqual(h); expect(new URL(page.url()).pathname).toBe('/');
  });

  test('現在這種光看不出差別的, 名字後面寫什麼時候看得到', async ({ page }) => {
    await page.route('**/room/win/scenes.json', (r) => r.fulfill({ json: { v: 1, scenes: [{ ...scene(FAR), t: { d: scene(FAR).t.d } }] } }));
    await room(page, 'a', all(FAR)); await open(page); await band(page, '遠景').press('ArrowRight');
    await expect(band(page, '遠景')).toHaveAttribute('aria-valuetext', `${label(FAR)}　白天限定`); await expect(page.locator('.rm-tip.show')).toHaveText(`${scene(FAR).title}　白天限定`);
  });

  test('點一下也會換下一張; 三條各管各的', async ({ page }) => {
    await room(page, 'a', all(SKY, FAR)); await open(page); await page.waitForTimeout(900);
    const tap = async (n: '天色' | '遠景') => { const b = (await band(page, n).boundingBox())!; await page.mouse.click(Math.min(page.viewportSize()!.width, b.x + b.width) - 40, b.y + b.height / 2); };
    await tap('遠景'); await expect.poll(() => hung(page)).toEqual({ far: FAR });
    await tap('天色'); await expect.poll(() => hung(page)).toEqual({ far: FAR, sky: SKY });
  });

  test('還沒集滿的是一片拉上的窗簾, 寫歌名和收了幾件; 停在那裡不會掛上去', async ({ page }) => {
    const objs = OBJ.filter((o) => o.song === scene(FAR).song), some = Object.fromEntries(objs.slice(1).map((o) => [o.id, 2]));
    await room(page, 'a', { ...some, ...all(FAR2) }, { v: 1, hang: { far: FAR2 } }); await open(page);
    const b = band(page, '遠景'); await expect(b).toHaveAttribute('aria-valuetext', label(FAR2));
    await b.press('ArrowRight');
    await expect(b).toHaveAttribute('aria-valuetext', `${scene(FAR).title}　${objs.length - 1}/${objs.length}`);
    const sign = page.locator('.rm-shut.on', { hasText: scene(FAR).title }); await expect(sign).toContainText(scene(FAR).title); await expect(sign).toContainText(`${objs.length - 1}/${objs.length}`); await expect(sign).toBeInViewport({ ratio: .9 });
    await page.waitForTimeout(600); expect(await hung(page)).toEqual({ far: FAR2 });
    await shut(page); await expect.poll(() => view(page)).not.toBe('');
    expect(await hung(page)).toEqual({ far: FAR2 });
  });

  test('鍵盤: 窗簾 → Enter → 三條都走得到, Home 是原本的窗外', async ({ page, isMobile }) => {
    test.skip(isMobile, '鍵盤在桌機上測');
    await room(page, 'a', all(SKY, FAR, FAR2, NEAR)); await curtain(page).focus(); await page.keyboard.press('Enter');
    await expect(band(page, '遠景')).toBeFocused();
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    await expect.poll(() => hung(page)).toEqual({ far: LIST.filter((s) => s.kind === 'far')[1].id });
    await page.keyboard.press('Tab'); await expect(band(page, '窗邊')).toBeFocused(); await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Home');
    await expect.poll(() => hung(page)).toEqual({ near: NEAR });
    await expect(band(page, '遠景')).toHaveAttribute('aria-valuetext', '原本的窗外');
  });

  test('減少動態: 進去不動, 換的時候直接換', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await room(page, 'a', all(FAR)); await open(page);
    const a = await view(page); await page.waitForTimeout(300); expect(await view(page)).toBe(a);
    await band(page, '遠景').press('ArrowRight'); await expect.poll(() => view(page)).not.toBe(a);
    const b = await view(page); await page.waitForTimeout(200); expect(await view(page)).toBe(b);
  });
});

test.describe('挑窗景 b: 夾在窗簾桿上', () => {
  test('點哪張換哪張, 同一層換掉、不同層疊上去, 再點一次拿下來', async ({ page }) => {
    await room(page, 'b', all(FAR, FAR2, NEAR)); await open(page);
    await expect(pin(page, FAR)).toHaveAttribute('aria-pressed', 'false');
    // 小圖有畫出來: 顏色夠多, 三張都不一樣
    const pics = () => group(page).locator('.rm-pin:not([aria-disabled]) canvas').evaluateAll((l) => l.map((c) => { const d = (c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 52, 30).data, n = new Set(); for (let i = 0; i < d.length; i += 4) n.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]); return [n.size > 20, (c as HTMLCanvasElement).toDataURL()]; }));
    await expect.poll(async () => { const p = await pics(); return [p.every((x) => x[0]), new Set(p.map((x) => x[1])).size]; }).toEqual([true, 4]);   // 三張和原本的窗外
    await pin(page, FAR).click(); await expect(pin(page, FAR)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => view(page)).not.toBe(''); const one = await view(page);
    await pin(page, FAR2).click(); await expect(pin(page, FAR)).toHaveAttribute('aria-pressed', 'false'); await expect.poll(() => view(page)).not.toBe(one);
    await pin(page, NEAR).click(); await expect.poll(() => hung(page)).toEqual({ far: FAR2, near: NEAR });
    await pin(page, NEAR).click(); await pin(page, FAR2).click();
    await expect.poll(() => view(page)).toBe(''); await expect(page.locator('html')).not.toHaveClass(/rm-hung/);
  });

  test('還沒集滿的: 拉上的小窗簾寫收了幾件, 看得到歌名, 掛不上去', async ({ page }) => {
    const objs = OBJ.filter((o) => o.song === scene(FAR).song), some = Object.fromEntries(objs.slice(1).map((o) => [o.id, 2]));
    await room(page, 'b', { ...some, ...all(FAR2) }); await open(page);
    const locked = group(page).getByRole('button', { name: `${scene(FAR).title}　${objs.length - 1}/${objs.length}` });
    await expect(locked).toHaveAttribute('aria-disabled', 'true'); await expect(locked).toContainText(`${objs.length - 1}/${objs.length}`);
    await page.waitForTimeout(600); await locked.click({ force: true }); await expect(page.locator('.rm-tip.show')).toHaveText(scene(FAR).title);
    await pin(page, FAR2).click(); await expect.poll(() => hung(page)).toEqual({ far: FAR2 });
  });

  test('鍵盤: 一個停點, 左右鍵走、空白鍵掛; 走到的會捲進來', async ({ page, isMobile }) => {
    test.skip(isMobile, '鍵盤在桌機上測');
    await room(page, 'b', all(FAR, FAR2)); await curtain(page).focus(); await page.keyboard.press('Enter');
    const first = group(page).getByRole('button').first(); await expect(first).toBeFocused();
    await page.keyboard.press('End'); const last = group(page).getByRole('button').last(); await expect(last).toBeFocused(); await expect(last).toBeInViewport();
    await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space'); const next = group(page).getByRole('button').nth(1); await expect(next).toHaveAttribute('aria-pressed', 'true'); await expect(next).toBeFocused();
    await expect(page.locator('.rm-tip.show')).not.toBeEmpty();
    await page.keyboard.press('Tab'); await expect(group(page).locator(':focus')).toHaveCount(0);
  });

  test('第一張是原本的窗外, 一次全部拿下來; 看不出差別的排後面', async ({ page }) => {
    await page.route('**/room/win/scenes.json', (r) => r.fulfill({ json: { v: 1, scenes: [{ ...scene(FAR), t: { d: scene(FAR).t.d } }, scene(FAR2), scene(NEAR)] } }));
    await room(page, 'b', all(FAR, FAR2, NEAR), { v: 1, hang: { far: FAR2, near: NEAR } }); await open(page);
    const names = await group(page).getByRole('button').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label'))); expect(names).toEqual(['原本的窗外', label(FAR2), label(NEAR), label(FAR)]);
    const none = group(page).getByRole('button', { name: '原本的窗外' }); await expect(none).toHaveAttribute('aria-pressed', 'false');
    await none.click(); await expect.poll(() => hung(page)).toEqual({}); await expect(none).toHaveAttribute('aria-pressed', 'true'); await expect(pin(page, FAR2)).toHaveAttribute('aria-pressed', 'false');
  });

  test('小圖拖到窗上才放手, 不會整排收起來', async ({ page }) => {
    await room(page, 'b', all(FAR, FAR2, NEAR)); await open(page); await page.waitForTimeout(600);
    const b = (await pin(page, NEAR).boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height * .6;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 20, y + 150, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(200); await expect(group(page)).toBeVisible();
  });

  test('滑鼠拖得動, 拖完不算點; 手指按得到', async ({ page }) => {
    await page.route('**/room/win/scenes.json', (r) => r.fulfill({ json: { v: 1, scenes: Array.from({ length: 24 }, (_, i) => ({ ...scene(FAR), id: `x${String.fromCharCode(97 + i)}-far` })) } }));
    await room(page, 'b', all(FAR)); await open(page); await page.waitForTimeout(600);
    const row = group(page), b = (await row.boundingBox())!, y = b.y + b.height * .6, x = Math.min(page.viewportSize()!.width, b.x + b.width) - 60;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 100, y, { steps: 5 });
    expect(Math.abs((await row.evaluate((e) => e.scrollLeft)) - 100)).toBeLessThan(3);
    await page.waitForTimeout(120); await page.mouse.up(); expect(await hung(page)).toEqual({});
    const one = (await row.getByRole('button').nth(3).boundingBox())!; expect(Math.min(one.width, one.height)).toBeGreaterThanOrEqual(24);
  });
});

for (const pick of ['a', 'b']) test(`挑窗景 ${pick}: 整片的蓋掉全部; 地球一開始就送`, async ({ page }) => {
  const four = { d: 'x', h: 'x', k: 'x', n: 'x' }, far = { ...scene(FAR), t: four }, whole = { ...scene(FAR2), id: 'x-special', kind: 'special', name: '整片', t: four }, earth = { ...scene(SKY), id: 'kyomo-sky', song: 'nishina-kyou-mo-kyou-tote-remix', title: '今日も今日とて remix', name: '地球', t: four, front: undefined };
  const body = readFileSync(`public/img/room/win/${scene(FAR).t.n}.webp`);
  await page.route('**/room/win/*', (r) => r.request().url().endsWith('.json') ? r.fulfill({ json: { v: 1, scenes: [far, whole, earth] } }) : r.fulfill({ body, contentType: 'image/webp' }));
  await room(page, pick, all(FAR, FAR2)); await open(page);
  const go = async (n: string) => pick === 'b' ? group(page).getByRole('button', { name: n }).click() : undefined;
  if (pick === 'b') {
    await go('地球'); await go(far.name); await expect.poll(() => hung(page)).toEqual({ sky: 'kyomo-sky', far: FAR });
    await go('整片'); await expect(group(page).locator('[aria-pressed="true"]')).toHaveCount(1);
    await go('整片'); await expect(group(page).locator('[aria-pressed="true"]')).toHaveCount(2);
    await go('整片'); await go('地球'); await expect.poll(async () => (await hung(page)).special).toBeUndefined();
  } else {
    await band(page, '天色').press('ArrowRight'); await expect(band(page, '天色')).toHaveAttribute('aria-valuetext', '今日も今日とて remix　地球');
    await band(page, '遠景').press('End'); await expect.poll(async () => (await hung(page)).special).toBe('x-special');
    // 整片的掛著, 別層看不到: 只剩一條, 整扇窗都是它; 換掉它, 別層原本掛的就回來
    await expect(page.getByRole('slider')).toHaveCount(1); const b = (await band(page, '遠景').boundingBox())!, w = (await page.locator('.rm-win').boundingBox())!; expect(b.height / w.height).toBeGreaterThan(.9);
    await band(page, '遠景').press('Home'); await expect.poll(() => hung(page)).toEqual({ sky: 'kyomo-sky' }); await expect(page.getByRole('slider')).toHaveCount(3);
  }
});
