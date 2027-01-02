import { test, expect, type Page } from '@playwright/test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';

// 掛在窗外的風景: 一張 352×208 的 canvas 夾在天空和房間圖中間。圖和清單在 /img/room/win/, 掛了什麼記在 localStorage 的 nishina-window。
const DIR = 'public/img/room', GW = 352, GH = 208;
type Sheet = { n: number; cols: number; box: number[]; ms: number };
type Scene = { id: string; kind: string; song: string; title: string; name: string; t: Record<string, string>; front?: Record<string, string>; loop?: Sheet & { still: number };
  once?: Sheet & { every: number[]; t: Record<string, string> }; pull?: { n: number; cols: number; box: number[]; axis: 'x' | 'y'; handle: number[]; start: number; glide?: 1 } };
const LIST: Scene[] = JSON.parse(readFileSync(`${DIR}/win/scenes.json`, 'utf8')).scenes, scene = (id: string) => LIST.find((s) => s.id === id)!;
// 這天東京的四種光 (跟 room-canvas.spec.ts 同一天)
const at = (hhmm: string) => new Date(`2026-12-10T${hhmm}:00+09:00`);
const LIGHTS = [['d', '12:00'], ['h', '16:40'], ['k', '17:00'], ['n', '21:00']] as const;
const FAR = 'yoru_rooftop-far', NEAR = 'plum_branch-near', SKY = 'heavysmoke-sky';

const hang = (page: Page, h: Record<string, string>, more = {}) => page.addInitScript((s) => {
  sessionStorage.setItem('rm-intro', '1');
  if (!sessionStorage.getItem(s)) { sessionStorage.setItem(s, '1'); localStorage.setItem('nishina-window', s); }   // 只在第一次, 重開的時候照頁面自己存的
}, JSON.stringify({ v: 1, hang: h, ...more }));
const win = (page: Page) => page.locator('.rm-win');
// canvas 縮回一格一點的樣子 (RGBA)
const cells = (page: Page) => win(page).evaluate((c: HTMLCanvasElement) => {
  const q = c.width / 352, a = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, o: number[] = [];
  for (let y = 0; y < 208; y++) for (let x = 0; x < 352; x++) { const i = (y * q * c.width + x * q) * 4; o.push(a[i], a[i + 1], a[i + 2], a[i + 3]); }
  return o;
});
// 照清單把這幾層疊起來該長什麼樣子: 天色 → 大樓或遠景 → 天色自己帶的近景 → 其他
async function expected(ids: string[], set: string) {
  const S = ids.map(scene), by = (k: string) => S.find((s) => s.kind === k), file = (n?: string) => n && `${DIR}/win/${n}.webp`, layers: (string | Buffer)[] = [];
  const sky = by('sky'), far = by('far'), add = (f?: string) => { if (f) layers.push(f); };
  add(file(sky?.t[set]));
  if (sky?.t[set] && !far?.t[set]) layers.push(await sharp(`${DIR}/city-${set}.webp`).extract({ left: 304, top: 40, width: GW, height: GH }).png().toBuffer());
  add(file(far?.t[set])); add(file(sky?.front?.[set])); add(file(by('near')?.t[set]));
  return sharp({ create: { width: GW, height: GH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers.map((input) => ({ input }))).raw().toBuffer();
}
// 不一樣的格數。半透明的燈暈在 canvas 裡是乘過透明度存的, 讀回來的顏色不準, 所以乘回去再比
const off = (a: ArrayLike<number>, b: ArrayLike<number>) => { let n = 0; for (let i = 0; i < b.length; i += 4) if ([0, 1, 2, 3].some((k) => Math.abs(k < 3 ? (a[i + k] * a[i + 3] - b[i + k] * b[i + 3]) / 255 : a[i + 3] - b[i + 3]) > 3)) n++; return n; };

test.describe('窗外的風景: 圖和清單', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop', '讀檔案, 跑一次就好'); });

  test('清單上的檔都在、沒有多的; 每張 352×208; 天色以外的不碰月亮', async () => {
    const used = new Set(LIST.flatMap((s) => [s.t, s.front, s.once?.t].flatMap((g) => Object.values(g ?? {}))));
    expect(readdirSync(`${DIR}/win`).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)).sort()).toEqual([...used].sort());
    expect(new Set(LIST.map((s) => s.id)).size).toBe(LIST.length);
    for (const s of LIST) {
      expect(s.id.endsWith('-' + s.kind), s.id).toBe(true);
      for (const [k, g] of [['t', s.t], ['front', s.front]] as const) for (const f of Object.values(g ?? {})) {
        const sheet = k === 't' ? s.loop || s.pull : undefined, { data, info } = await sharp(`${DIR}/win/${f}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const [bx, by, bw, bh] = sheet?.box ?? [0, 0, GW, GH];
        expect([info.width, info.height], f).toEqual(sheet ? [sheet.cols * bw, Math.ceil(sheet.n / sheet.cols) * bh] : [GW, GH]);
        expect(Math.max(info.width, info.height), `${f}: 手機的貼圖放得下`).toBeLessThanOrEqual(4096);
        if (k === 't' && /sky|special/.test(s.kind)) continue;
        let hit = 0;
        for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) { const gx = x % bw + bx, gy = y % bh + by; if (data[(y * info.width + x) * 4 + 3] && gx >= 264 && gx <= 331 && gy >= 2 && gy <= 71) hit++; }
        expect(hit, `${f}: 蓋到月亮的格數`).toBe(0);
      }
    }
  });

  test('名字用到的字, 像素字型都有 (沒有的話重跑 build_site_charset.py 和 build_pixel_fonts.py)', () => {
    const have = new Set(readFileSync('data/site_charset.txt', 'utf8'));
    expect([...new Set(LIST.map((s) => s.name + s.title).join(''))].filter((c) => c.trim() && !have.has(c))).toEqual([]);
  });

  test('原本那排大樓: 望遠鏡和電腦擋住的地方也是滿的 (小圖、別的窗沒有東西擋; 左右最外一格在窗簾後面, 不算)', async () => {
    for (const set of 'dhkn') {
      const { data } = await sharp(`${DIR}/city-${set}.webp`).ensureAlpha().extract({ left: 305, top: 246, width: GW - 2, height: 1 }).raw().toBuffer({ resolveWithObject: true });
      expect(data.filter((v, i) => i % 4 === 3 && v < 255).length, set).toBe(0);
      // 一格不是整數個點的時候用的那張: 每一格放大成 2×2, 一格不差
      const big = await sharp(`${DIR}/city-${set}.webp`).ensureAlpha().resize(1920, 1080, { kernel: 'nearest' }).raw().toBuffer();
      expect(off(await sharp(`${DIR}/x2/city-${set}.webp`).ensureAlpha().raw().toBuffer(), big), `x2/city-${set}`).toBe(0);
    }
  });
});

test.describe('窗外的風景: 掛在首頁', () => {
  test('沒掛東西: 不多載程式和圖, 窗外照原本的', async ({ page }) => {
    const got: string[] = [];
    page.on('request', (r) => { if (/room-window|\/room\/win\//.test(r.url())) got.push(r.url()); });
    await page.addInitScript(() => sessionStorage.setItem('rm-intro', '1'));
    await page.goto('/'); await page.waitForLoadState('networkidle');
    expect(got).toEqual([]);
    await expect(win(page)).toBeHidden();
    await expect(page.locator('html')).not.toHaveClass(/rm-hung/);
  });

  for (const ids of [[FAR], [NEAR], [SKY], [FAR, NEAR], [SKY, FAR, NEAR]]) test(`${ids.join(' + ')}: 四種光疊出來都對, 只載現在這種光的`, async ({ page }, info) => {
    const got: string[] = [], lights = info.project.name === 'desktop' ? LIGHTS : LIGHTS.slice(3);
    page.on('request', (r) => { const m = r.url().match(/\/room\/win\/(.+)\.webp/); if (m) got.push(m[1]); });
    await hang(page, Object.fromEntries(ids.map((i) => [scene(i).kind, i])));
    for (const [set, t] of lights) {
      await page.clock.setFixedTime(at(t)); got.length = 0;
      await page.goto('/');
      await expect(win(page), set).toHaveClass(/\bon\b/);
      expect(off(await cells(page), await expected(ids, set)), `${set}: 不一樣的格數`).toBe(0);
      expect([...new Set(got)].sort(), set).toEqual([...new Set(ids.flatMap((i) => [scene(i).t[set], scene(i).front?.[set]]).filter(Boolean))].sort());
      // 換掉天空或大樓的時候, 房間自己的那排大樓收起來
      await expect(page.locator('html')).toHaveAttribute('class', ids.some((i) => scene(i).kind !== 'near' && scene(i).t[set]) ? /\brm-hung\b/ : /^(?!.*\brm-hung\b)/);
    }
  });

  test('正好在玻璃上, 夾在天空和房間圖中間; 月亮照樣點得到', async ({ page }) => {
    await hang(page, { far: FAR });
    await page.goto('/?t=21:00'); await expect(win(page)).toHaveClass(/\bon\b/);
    const r = await page.evaluate(() => {
      const q = (s: string) => document.querySelector(s)!, st = q('.rm-stage').getBoundingClientRect(), c = q('.rm-win').getBoundingClientRect(), k = st.width / 480, m = q('[data-k="moon"]').getBoundingClientRect();
      const order = [...q('.rm-stage').children].map((e) => e.classList[0]), pan = q('.rm-pan');
      pan.scrollLeft += m.left - 100; const m2 = q('[data-k="moon"]').getBoundingClientRect();
      return { box: [c.left - st.left, c.top - st.top, c.width, c.height].map((v) => v / k), order: order.slice(0, 3), moon: (document.elementFromPoint(m2.left + m2.width / 2, m2.top + m2.height / 2) as HTMLElement).dataset.k };
    });
    r.box.forEach((v, i) => expect(v).toBeCloseTo([152, 20, 176, 104][i], 1));
    expect(r.order).toEqual(['rm-back', 'rm-win', 'rm-bg']);
    expect(r.moon).toBe('moon');
  });

  test('天黑的時候跟房間同一刻換; 讀螢幕的說明寫得出掛著什麼', async ({ page }) => {
    await hang(page, { far: FAR });
    await page.clock.install({ time: at('16:50') });
    await page.goto('/'); await expect(win(page)).toHaveClass(/\bon\b/);
    await expect(page.locator('.rm-bg')).toHaveAttribute('aria-label', new RegExp(`外面是${scene(FAR).name}`));
    await page.evaluate(() => {   // 每次房間換光的那一刻, 看窗外那張換了沒
      const c = document.querySelector<HTMLCanvasElement>('.rm-win')!, look = () => c.toDataURL(), w = window as any; w.__was = look(); w.__same = [];
      new MutationObserver(() => w.__same.push(look() === w.__was)).observe(document.documentElement, { attributeFilter: ['data-rm-set'] });
    });
    await page.clock.fastForward('10:00');
    await expect(page.locator('html')).toHaveAttribute('data-rm-set', 'k');
    await expect.poll(async () => off(await cells(page), await expected([FAR], 'k'))).toBe(0);
    expect(await page.evaluate(() => (window as any).__same)).toEqual([false]);
  });

  test('存檔壞掉、代號認不得、放錯層: 照房間原本的, 沒有錯誤', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => sessionStorage.setItem('rm-intro', '1'));
    await page.goto('/');
    for (const bad of ['{', 'null', '[]', '{"v":1}', '{"v":1,"hang":"x"}', '{"v":2,"hang":{"far":"yoru_rooftop-far"}}', '{"v":1,"hang":{"far":"nope-far"}}', '{"v":1,"hang":{"sky":"yoru_rooftop-far"}}', '{"v":1,"hang":{"far":7},"pos":3}']) {
      await page.evaluate((s) => localStorage.setItem('nishina-window', s), bad);
      await page.reload(); await page.waitForLoadState('networkidle');
      await expect(win(page), bad).toBeHidden();
      await expect(page.locator('html'), bad).not.toHaveClass(/rm-hung/);
    }
    expect(errors).toEqual([]);
  });

  test('圖、清單、程式載不到: 放回原本那排大樓', async ({ page }) => {
    await hang(page, { far: FAR });
    for (const url of ['**/room/win/*.webp', '**/room/win/scenes.json', '**/js/room-window.js']) {
      await page.route(url, (r) => r.abort());
      await page.goto('/');
      await expect(page.locator('html'), url).not.toHaveClass(/rm-hung/);
      await expect(win(page), url).toBeHidden();
      await page.unroute(url);
    }
  });

  test('掛三張也只多載一點點: 程式 6 KB、圖和清單 40 KB 以內', async ({ page }) => {
    await hang(page, { sky: SKY, far: 'slow_pampas-far', near: NEAR });
    await page.goto('/?t=21:00'); await expect(win(page)).toHaveClass(/\bon\b/);
    const kb = await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /room-window|room\/win/.test(e.name)).reduce((o, e) => { const k = e.name.endsWith('.js') ? 'js' : 'art'; o[k] += (e as PerformanceResourceTiming).encodedBodySize / 1024; return o; }, { js: 0, art: 0 }));
    console.log(`[perf] 掛三張 程式 ${kb.js.toFixed(1)}KB 圖和清單 ${kb.art.toFixed(1)}KB`);
    expect(kb.js).toBeGreaterThan(1); expect(kb.js).toBeLessThan(6);
    expect(kb.art).toBeGreaterThan(1); expect(kb.art).toBeLessThan(40);
  });

  test('在另一個分頁換了, 這一頁跟著換', async ({ page, context }) => {
    await hang(page, { far: FAR });
    await page.clock.setFixedTime(at('21:00'));
    await page.goto('/'); await expect(win(page)).toHaveClass(/\bon\b/);
    const other = await context.newPage(); await other.goto('/robots.txt');
    await other.evaluate((id) => localStorage.setItem('nishina-window', JSON.stringify({ v: 1, hang: { far: id } })), 'slow_pampas-far');
    await expect.poll(async () => off(await cells(page), await expected(['slow_pampas-far'], 'n'))).toBe(0);
  });
});

/* 會動的、可以拉的: 站上還沒有這種圖, 先用畫出來的假圖測程式 */
test.describe('窗外的風景: 會動的', () => {
  const PINK = { r: 255, g: 0, b: 128, alpha: 1 };
  // 第 i 格: box 裡從左邊 (上面) 塗到 (i+1)/n
  async function strip(n: number, cols: number, [, , w, h]: number[], axis: 'x' | 'y') {
    const bars = Array.from({ length: n }, (_, i) => ({ left: i % cols * w, top: Math.floor(i / cols) * h, input: { create: { width: axis === 'x' ? Math.max(1, Math.round(w * (i + 1) / n)) : w, height: axis === 'y' ? Math.max(1, Math.round(h * (i + 1) / n)) : h, channels: 4 as const, background: PINK } } }));
    return sharp({ create: { width: cols * w, height: Math.ceil(n / cols) * h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(bars).webp({ lossless: true }).toBuffer();
  }
  const four = (f: string) => ({ d: f, h: f, k: f, n: f }), base = { song: 'x', title: 'x' };
  const RAIN = { ...base, id: 'rain-weather', kind: 'weather', name: '雨', t: four('rain'), loop: { n: 20, cols: 8, box: [0, 100, 200, 50], ms: 60, still: 7 } };
  const SPARK = { ...base, id: 'spark-sky', kind: 'sky', name: '煙火', t: four('spark'), once: { n: 10, cols: 5, box: [20, 20, 100, 40], ms: 70, every: [30, 70], t: four('spark-once') } };
  const BLIND = { ...base, id: 'blind-near', kind: 'near', name: '百葉窗', t: four('blind'), pull: { n: 14, cols: 7, box: [0, 46, 120, 110], axis: 'y', handle: Array.from({ length: 14 }, (_, i) => 46 + i * 8), start: 9 } };
  const DRAPE = { ...base, id: 'drape-near', kind: 'near', name: '紗簾', t: four('drape'), pull: { n: 91, cols: 16, box: [72, 0, 180, 208], axis: 'x', handle: Array.from({ length: 91 }, (_, i) => 250 - i * 2), start: 0, glide: 1 } };

  async function open(page: Page, s: typeof RAIN | typeof SPARK | typeof BLIND | typeof DRAPE, pos = {}) {
    const files: Record<string, Buffer> = { rain: await strip(20, 8, RAIN.loop.box, 'x'), blind: await strip(14, 7, BLIND.pull.box, 'y'), drape: await strip(91, 16, DRAPE.pull.box, 'x'),
      spark: await sharp({ create: { width: GW, height: GH, channels: 4, background: { r: 0, g: 0, b: 90, alpha: 1 } } }).webp({ lossless: true }).toBuffer(), 'spark-once': await strip(10, 5, SPARK.once.box, 'x') };
    await page.route('**/room/win/*', (r) => { const f = r.request().url().split('/').pop()!; return f === 'scenes.json' ? r.fulfill({ json: { v: 1, scenes: [s] } }) : r.fulfill({ body: files[f.replace('.webp', '')], contentType: 'image/webp' }); });
    await hang(page, { [s.kind]: s.id }, { pos });
    await page.goto('/?t=21:00'); await expect(win(page)).toHaveClass(/\bon\b/);
  }
  // 每一格記下 { 時間, 粉紅的範圍有多寬 (高) }
  const watch = (page: Page, ms: number, axis: 'x' | 'y') => page.evaluate(([ms, axis]) => new Promise<[number, number][]>((ok) => {
    const c = document.querySelector<HTMLCanvasElement>('.rm-win')!, q = c.width / 352, out: [number, number][] = [], t0 = performance.now();
    const look = () => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let lo = 1e9, hi = -1; for (let y = 0; y < c.height; y += q) for (let x = 0; x < c.width; x += q) { const i = (y * c.width + x) * 4; if (d[i] === 255 && d[i + 2] === 128) { const v = (axis === 'x' ? x : y) / q; lo = Math.min(lo, v); hi = Math.max(hi, v); } } return hi < 0 ? 0 : hi - lo + 1; };
    (function f() { const t = performance.now() - t0; out.push([t, look()]); t < (ms as number) ? requestAnimationFrame(f) : ok(out); })();
  }), [ms, axis] as const);
  const steps = (log: [number, number][]) => log.filter(([, v], i) => !i || v !== log[i - 1][1]);
  const saved = (page: Page, id: string) => page.evaluate((id) => JSON.parse(localStorage.getItem('nishina-window')!).pos?.[id], id);
  const grip = async (page: Page) => { await page.locator('.rm-pull').evaluate((e) => { const p = document.querySelector('.rm-pan')!, b = e.getBoundingClientRect(); p.scrollLeft += b.left + b.width / 2 - innerWidth / 2; }); const b = (await page.locator('.rm-pull').boundingBox())!; return { ...b, cx: b.x + b.width / 2, cy: b.y + b.height / 2, k: (await win(page).boundingBox())!.width / GW }; };

  test('一直輪的照自己的速度一格一格播', async ({ page }) => {
    await open(page, RAIN);
    const s = steps(await watch(page, 1500, 'x')).slice(1), each = (s.at(-1)![0] - s[0][0]) / (s.length - 1);
    expect(each).toBeGreaterThan(54); expect(each).toBeLessThan(75);   // 60ms 一格, 機器忙的時候會跳過幾格
  });

  test('偶爾才放的: 過一陣子放一輪就收, 隔一陣子再放', async ({ page }) => {
    await page.clock.install({ time: at('21:00') });
    await open(page, SPARK);
    const seen = async (total: number) => { let n = 0, was = ''; for (let t = 0; t < total; t += 70) { await page.clock.runFor(70); const now = await win(page).evaluate((c: HTMLCanvasElement) => c.toDataURL()); if (now !== was && was) n++; was = now; } return n; };
    expect(await seen(4000), '五秒內還沒開始').toBe(0);
    expect(await seen(7000), '放一輪: 十格加收掉').toBeGreaterThanOrEqual(8);
    expect(await seen(15000), '放完就停一陣子').toBe(0);
  });

  test('減少動態: 停在代表的那一格, 偶爾的不放也不載', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const got: string[] = []; page.on('request', (r) => got.push(r.url()));
    await open(page, RAIN);
    const log = await watch(page, 400, 'x');
    expect(new Set(log.map(([, v]) => v))).toEqual(new Set([Math.round(200 * 8 / 20)]));
    await open(page, SPARK); await page.waitForLoadState('networkidle');
    expect(got.filter((u) => u.includes('spark-once'))).toEqual([]);
  });

  test('百葉窗: 跟著手走, 放手就停在那一片, 重開還在', async ({ page }) => {
    await open(page, BLIND);
    const g = await grip(page), now = async () => (await watch(page, 1, 'y'))[0][1];
    expect(g.height, '手指按得到').toBeGreaterThanOrEqual(24);
    await page.mouse.move(g.cx, g.cy); await page.mouse.down();
    await page.mouse.move(g.cx, g.cy - 33 * g.k, { steps: 5 });
    expect(await saved(page, BLIND.id), '還沒放手').toBeUndefined();
    const held = await now();
    await page.mouse.up();
    expect(await saved(page, BLIND.id)).toBe(46 + 5 * 8);
    const after = await watch(page, 300, 'y');
    expect(new Set(after.map(([, v]) => v)), '放手後不動').toEqual(new Set([held]));
    await page.reload(); await expect(win(page)).toHaveClass(/\bon\b/);
    expect(await now()).toBe(held);
  });

  test('紗簾: 手走多遠它走多遠; 甩出去照等減速滑到停', async ({ page }) => {
    await open(page, DRAPE, { [DRAPE.id]: 240 });
    const g = await grip(page), y = g.y + g.height * .8;
    await page.mouse.move(g.cx, y); await page.mouse.down(); await page.mouse.move(g.cx - 30 * g.k, y, { steps: 4 });
    expect(await page.locator('.rm-pull').evaluate((e) => +e.style.getPropertyValue('--x'))).toBeCloseTo(152 + (210 - 10) / 2, 0);
    await page.waitForTimeout(120); await page.mouse.up();
    expect(await saved(page, DRAPE.id), '停住才放手: 留在原地').toBeCloseTo(210, 0);
    // 用頁面自己的時鐘送事件, 速度才是準的: 每秒往左 300 格
    const run = await page.evaluate(([k]) => new Promise<{ x: number; t: number }[]>((ok) => {
      const e = document.querySelector<HTMLElement>('.rm-pull')!, r = e.getBoundingClientRect(), x0 = r.x + r.width / 2, y = r.y + r.height * .8, log: { x: number; t: number }[] = [];
      const fire = (type: string, x: number) => e.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, bubbles: true }));
      e.setPointerCapture = () => {}; const t0 = performance.now(); fire('pointerdown', x0);
      const V = -300, go = () => { const t = performance.now(), d = V * (t - t0) / 1000; fire('pointermove', x0 + d * k); if (t - t0 < 100) return setTimeout(go, 5); fire('pointerup', x0 + d * k); rec(); };
      const rec = () => { const t = performance.now(), v = e.style.getPropertyValue('--x'); log.push({ x: +v, t }); t - log[0].t < 1200 ? requestAnimationFrame(rec) : ok(log); };
      go();
    }), [g.k]);
    const x = run.map((r) => (r.x - 152) * 2 + 10), d = x[0] - x.at(-1)!;
    for (let i = 1; i < x.length; i++) expect(x[i], '一路往左, 不倒退').toBeLessThanOrEqual(x[i - 1]);
    expect(d, '滑的距離 = v²/2a = 300² / (2 × 686) ≈ 66 格').toBeGreaterThan(52); expect(d).toBeLessThan(80);
    const stop = run.find((r, i) => x[i] === x.at(-1))!.t - run[0].t;
    expect(stop, '停下來的時間 = v/a ≈ 0.44 秒').toBeGreaterThan(320); expect(stop).toBeLessThan(560);
  });

  test('鍵盤: 百葉窗和紗簾都拉得動, 報得出拉到哪', async ({ page }) => {
    await open(page, BLIND);
    const h = page.getByRole('slider', { name: '百葉窗' });
    await h.focus();
    await page.keyboard.press('ArrowDown'); await expect(h).toHaveAttribute('aria-valuetext', '放下 77%');
    await page.keyboard.press('Home'); await expect(h).toHaveAttribute('aria-valuetext', '放下 0%');
    await page.keyboard.press('End'); await expect(h).toHaveAttribute('aria-valuetext', '放下 100%');
    expect(await saved(page, BLIND.id)).toBe(46 + 13 * 8);
    await open(page, DRAPE);
    const c = page.getByRole('slider', { name: '紗簾' });
    await c.focus(); await page.keyboard.press('ArrowLeft'); await expect(c).toHaveAttribute('aria-valuetext', '拉開 7%');
    await page.keyboard.press('ArrowRight'); await expect(c).toHaveAttribute('aria-valuetext', '拉開 0%');
  });
});
