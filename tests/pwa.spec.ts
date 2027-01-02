import { test, expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

// 加到主畫面 (N14): manifest 齊全、service worker 規則 (見 public/sw.js)。
// 本機 127.0.0.1 平常不註冊 SW (免得其他測試吃到快取), 這裡用 __swTest 打開。

test('manifest 與圖示', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  const m = await (await request.get(href!)).json();
  expect(m.display).toBe('standalone');
  expect(m.start_url).toBe('/');
  const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toContain('192x192');
  expect(sizes).toContain('512x512');
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  for (const i of m.icons) expect((await request.get(i.src)).ok()).toBe(true);
});

const cached = (page: Page) => page.evaluate(async () => {
  const out: string[] = [];
  for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
  return out;
});

async function withSW(page: Page, url: string) {
  await page.context().addInitScript(() => { (window as any).__swTest = true; });
  await page.goto(url);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();   // 第一次載入還沒被 SW 接管
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test.describe('service worker', () => {
  test('斷線: 看過的頁打得開 (含少斜線), 沒看過的給離線頁 503', async ({ page, context }) => {
    await withSW(page, '/about/');
    const title = await page.title();
    await expect.poll(async () => (await cached(page)).includes('/about/')).toBe(true);

    await context.setOffline(true);
    await page.goto('/about/');
    expect(await page.title()).toBe(title);
    await page.goto('/about');
    expect(await page.title()).toBe(title);
    const res = await page.goto('/setlists/');
    expect(res?.status()).toBe(503);
    await expect(page.getByRole('heading', { name: '目前離線' })).toBeVisible();
    await context.setOffline(false);
  });

  test('翻譯頁圈內 (ClientRouter 換頁) 看過的頁也存下來', async ({ page, context }) => {
    await withSW(page, '/translations/nishina-wawon/');
    const link = page.locator('main a[href^="/translations/nishina-"]:not([href*="wawon"])').first();
    const href = (await link.getAttribute('href'))!;
    const key = href.endsWith('/') ? href : href + '/';
    await link.click();
    await expect.poll(() => new URL(page.url()).pathname.replace(/\/?$/, '/')).toBe(key);
    await expect.poll(async () => (await cached(page)).includes(key)).toBe(true);
    const title = await page.title();
    await context.setOffline(true);
    await page.goto(key);
    expect(await page.title()).toBe(title);
    await context.setOffline(false);
  });

  // N83: 第一次來 sw 還沒接手, 以前這頁跟它的牌什麼都沒存 (只來過一次就斷線 → 離線頁)。sw 接手後頁面會自己把用到的再要一次
  test('第一次造訪不用重新整理: 這頁、它的 CSS / JS 都進快取, 斷線重開還在', async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const PAGE = '/translations/nishina-wawon/';
    await context.addInitScript(() => { (window as any).__swTest = true; });
    await page.goto(PAGE);
    for (const need of [PAGE, '/css/site-shell.css', '/js/site-shell.js']) {
      await expect.poll(async () => (await cached(page)).includes(need), { message: need, timeout: 15_000 }).toBe(true);
    }
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: '目前離線' })).toHaveCount(0);
    await expect(page.locator('h1').first()).toBeVisible();
    await context.setOffline(false);
    expect(errors).toEqual([]);
  });

  test('斷線重開: 兩個角落的圖還在; 開過一次的選單打得開, 叉也看得到', async ({ page, context }) => {
    await context.addInitScript(() => { (window as any).__swTest = true; });
    await page.goto('/about/');   // 第一次來
    await page.locator('.sh-corner-uni').click();
    await expect(page.locator('#universe')).toHaveClass(/\bon\b/);
    for (const need of ['/css/site-shell.css', '/icons/x.webp', '/js/universe.js', '/js/universe-data.js', '/css/universe.css']) {
      await expect.poll(async () => (await cached(page)).includes(need), { message: need, timeout: 15_000 }).toBe(true);
    }
    await context.setOffline(true);
    await page.goto('/about/');
    /** 這個元素的背景圖解得出來 */
    const drawn = (q: string, pseudo?: string) => page.locator(q).evaluate(async (e, pseudo) => {
      const i = new Image();
      i.src = getComputedStyle(e, pseudo).backgroundImage.match(/url\("(.*?)"\)/)![1];
      return i.decode().then(() => i.naturalWidth > 0, () => false);
    }, pseudo);
    expect(await drawn('.sh-corner-home i')).toBe(true);
    expect(await drawn('.sh-corner-uni i', '::before')).toBe(true);
    await page.locator('.sh-corner-uni').click();
    await expect(page.locator('#universe')).toHaveClass(/\bon\b/);
    expect(await drawn('.sh-corner-uni i')).toBe(true);
    await context.setOffline(false);
  });

  // N89: 開了「節省數據」的人, 第一次來不做那一批補要 (sw 照樣註冊、接手)
  const firstVisitFetches = async (page: Page, saveData: boolean) => {
    if (saveData) await page.context().addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { configurable: true, get: () => ({ saveData: true }) });
    });
    await page.context().addInitScript(() => { (window as any).__swTest = true; });
    // 補要是用 fetch() 再要一次這頁跟它的 CSS / JS; 頁面本來的載入不是 fetch 類型 (這頁自己 fetch 的 json 不算)
    const after: string[] = [];
    const warmed = /^\/(_astro|css|js|fonts|icons)\/|^\/about\/$/;
    page.on('request', (r) => {
      const p = new URL(r.url()).pathname;
      if (r.resourceType() === 'fetch' && warmed.test(p)) after.push(p);
    });
    await page.goto('/about/');
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
    await page.waitForTimeout(2000);   // requestIdleCallback 之後才發, 等它有機會發
    return { after, keys: await cached(page) };
  };

  test('節省數據 (saveData) 開著: 第一次來 sw 接手後不補要這頁的資源', async ({ page }) => {
    const { after, keys } = await firstVisitFetches(page, true);
    expect(await page.evaluate(() => (navigator as any).connection.saveData)).toBe(true);
    expect(after).toEqual([]);
    expect(keys).not.toContain('/about/');
    expect(keys).not.toContain('/css/site-shell.css');
  });

  test('節省數據沒開: 第一次來 sw 接手後照樣補要 (對照組)', async ({ page }) => {
    const { after } = await firstVisitFetches(page, false);
    expect(after).toContain('/about/');
    expect(after).toContain('/css/site-shell.css');
  });

  // N89: sw 接手那一刻還在下載的, 下載完也要補要一次進快取。
  // 這裡在 sw 接手前先開始抓 /js/n247i.js (平常點左下 N247i 才載), 讓第一次慢 3 秒
  test('第一次造訪: sw 接手時還在下載的檔, 下載完也進快取', async ({ page, context }) => {
    test.setTimeout(60_000);
    const path = '/js/n247i.js';
    let hits = 0, done = 0;
    await context.route((u) => u.pathname === path, async (route) => {
      if (++hits === 1) await new Promise((r) => setTimeout(r, 3000));
      await route.continue();
      done++;
    });
    await context.addInitScript(() => { (window as any).__swTest = true; });
    await page.goto('/about/', { waitUntil: 'domcontentloaded' });
    await page.evaluate((p) => { fetch(p).catch(() => {}); }, path);
    // 接手時還沒下載完 (不然這個測試沒測到東西)
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
    expect(done).toBe(0);
    await expect.poll(async () => (await cached(page)).includes(path), { timeout: 15_000 }).toBe(true);
    expect(hits).toBe(2);   // 原本那次 + 補要一次, 沒有重複要
  });

  test('換版後第一次開: 樣式檔再慢也等新的, 不拿舊的配新的頁面; 頁面本身拿快取的時候才拿一起存的那一份, 不再等', async ({ page, context }) => {
    test.setTimeout(60_000);
    const css = '/css/site-shell.css', age = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--age').trim());
    const keep = () => page.evaluate(async (css) => (await caches.open('shell-v2')).put(css, new Response(':root { --age: old }', { headers: { 'content-type': 'text/css' } })), css);
    await withSW(page, '/about/');
    await expect.poll(async () => (await cached(page)).includes(css)).toBe(true);
    await keep();
    let wait = 4600;      // 比 sw.js 等頁面的 4 秒久
    await context.route((u) => u.pathname === css, async (r) => { await new Promise((ok) => setTimeout(ok, wait)); await r.continue().catch(() => {}); });
    await page.goto('/about/');
    expect(await age(), '頁面是新的').toBe('');
    await keep();
    wait = 30_000;
    await context.route((u) => u.pathname === '/about/', () => {});      // 頁面一直不回
    const t0 = Date.now();
    await page.goto('/about/', { waitUntil: 'load' });
    expect(await age(), '頁面是快取裡的').toBe('old');
    expect(Date.now() - t0, '只等頁面那 4 秒').toBeLessThan(8000);
  });

  // 存的東西和網址都沒變的時候不換快取的名字: 換了名字, 每個人看過的頁會一次清光, 連正在看的這頁斷線都打不開
  test('來過的人拿到新的 sw: 之前存的頁還在, 斷線照樣打得開', async ({ page, context }) => {
    await page.goto('/about/');
    await page.evaluate(async () => { for (const p of ['/about/', '/setlists/']) await (await caches.open('pages-v2')).put(p, await fetch(p)); });      // 現在線上那一版存的
    await withSW(page, '/about/');
    await context.setOffline(true);
    expect((await page.goto('/setlists/'))?.status()).toBe(200);
    await context.setOffline(false);
  });

  test('資料檔、標注工具、404 不進快取; css 部署後馬上拿新版', async ({ page }) => {
    await withSW(page, '/');
    await page.evaluate(async () => {
      await fetch('/site-index.json');
      await fetch('/annotate/');
      await fetch('/no-such-page-xyz/');
    });
    await page.goto('/no-such-page-xyz/');
    await page.goto('/');
    await page.waitForTimeout(300);
    const keys = await cached(page);
    expect(keys.filter((k) => k.endsWith('.json'))).toEqual([]);
    expect(keys.filter((k) => k.startsWith('/annotate/'))).toEqual([]);
    expect(keys).not.toContain('/no-such-page-xyz/');
    // 未 hash 的 css: 先走網路 → 回應要跟伺服器上的一樣, 不是快取的舊版
    const css = await page.evaluate(async () => {
      const c = await caches.open('shell-v2');
      await c.put('/css/site-shell.css', new Response('/* stale */', { headers: { 'content-type': 'text/css' } }));
      return (await fetch('/css/site-shell.css')).text();
    });
    expect(css).not.toBe('/* stale */');
  });

  // N57: 每頁的粉圓小檔 (/fonts/openhuninn/page/<hash>.woff2) 放自己的快取、先拿快取、有上限
  test('看過 30 頁有小檔的頁, 斷線打開最早那頁, 小檔還是從快取來', async ({ page, context }) => {
    test.setTimeout(120_000);
    // dist 裡有宣告小檔的頁; /about/ 排第一 (標籤總頁只用第 0 片, 不會真的抓小檔)
    const pages: string[] = [];
    const walk = (dir: string) => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        const f = join(dir, d.name);
        if (d.isDirectory()) walk(f);
        // Windows 的 join 給「dist\about\index.html」: 換成網址用的「/」
        else if (d.name === 'index.html' && readFileSync(f, 'utf-8').includes('/fonts/openhuninn/page/')) pages.push('/' + f.replaceAll('\\', '/').slice('dist/'.length, -'index.html'.length));
      }
    };
    walk('dist');
    const first = '/about/';
    expect(pages).toContain(first);
    expect(pages.length).toBeGreaterThanOrEqual(25);
    // 只看 30 頁: 標籤頁會變多, 全部看完小檔會超過快取上限 120, 最早那頁的就被丟掉了
    const order = [first, ...pages.filter((p) => p !== first)].slice(0, 30);

    await withSW(page, first);
    const firstFonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((p) => p.startsWith('/fonts/openhuninn/page/'));
    });
    expect(firstFonts.length).toBeGreaterThan(0);
    for (const p of order.slice(1)) {
      await page.goto(p);
      await page.evaluate(() => document.fonts.ready);
    }
    // 小檔要在自己的快取 (page-fonts-*), 不在外殼快取 (shell-*)
    const byCache = () => page.evaluate(async () => {
      const out: Record<string, string[]> = {};
      for (const k of await caches.keys()) out[k.replace(/-v\d+$/, '')] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname);
      return out;
    });
    await expect.poll(async () => {
      const c = await byCache();
      return firstFonts.every((f) => (c['page-fonts'] ?? []).includes(f));
    }).toBe(true);
    expect(((await byCache()).shell ?? []).filter((p) => p.startsWith('/fonts/openhuninn/page/'))).toEqual([]);

    await context.setOffline(true);
    const got: { path: string; status: number; sw: boolean }[] = [];
    page.on('response', (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith('/fonts/openhuninn/page/')) got.push({ path, status: r.status(), sw: r.fromServiceWorker() });
    });
    await page.goto(first);
    const failed = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === 'error').length;
    });
    expect(failed).toBe(0);
    expect(got.map((g) => g.path).sort()).toEqual([...firstFonts].sort());
    expect(got.every((g) => g.status === 200 && g.sw)).toBe(true);
    await context.setOffline(false);
  });

  test('粉圓小檔的快取有上限, 塞再多也不會擠掉外殼快取裡的 css/js', async ({ page, context }) => {
    test.setTimeout(60_000);
    await withSW(page, '/about/');
    await page.goto('/');
    await expect.poll(async () => (await cached(page)).includes('/css/site-shell.css')).toBe(true);
    const shellBefore = await page.evaluate(async () => {
      const k = (await caches.keys()).find((n) => n.startsWith('shell-'))!;
      return (await (await caches.open(k)).keys()).map((r) => { const u = new URL(r.url); return u.pathname + u.search; });
    });

    // 檔名一直換、一直進來 (資料每天變的情況): 拿 dist 裡一個真的小檔, 加不同的 ?v= 當成不同的檔
    const real = readdirSync('dist/fonts/openhuninn/page').find((f) => f.endsWith('.woff2'))!;
    const url = (i: number) => `/fonts/openhuninn/page/${real}?v=${i}`;
    const older = Array.from({ length: 100 }, (_, i) => url(i)), newer = Array.from({ length: 100 }, (_, i) => url(100 + i));
    const fetchAll = (urls: string[]) => page.evaluate(async (urls) => { for (const u of urls) await fetch(u); }, urls);
    const state = () => page.evaluate(async () => {
      const names = await caches.keys();
      const list = async (prefix: string) => {
        const k = names.find((n) => n.startsWith(prefix));
        return k ? (await (await caches.open(k)).keys()).map((r) => { const u = new URL(r.url); return u.pathname + u.search; }) : [];
      };
      return { fonts: await list('page-fonts-'), shell: await list('shell-') };
    });
    await fetchAll(older);
    await expect.poll(async () => { const { fonts } = await state(); return older.filter((u) => !fonts.includes(u)); }).toEqual([]);
    // 瀏覽器是照系統時間排先後的。平常看頁面隔幾分鐘、幾天, 這裡全擠在幾秒裡, 電腦校時往回撥一秒多, 剛存的就會排到前面先被丟。
    // 前一批跟後一批之間隔 3 秒 (照系統時間算), 後來的才一定排在後面
    await page.evaluate(async () => { const t = Date.now() + 3000; while (Date.now() < t) await new Promise((r) => setTimeout(r, 100)); });
    // v=0 最早存, 但剛剛又用到 → 排到最後面, 不該被丟
    await page.evaluate((u) => fetch(u), url(0));
    await expect.poll(async () => (await state()).fonts.at(-1)).toBe(url(0));
    const { fonts } = await state();
    await fetchAll(newer);
    // 留下的剛好是最後用到的 120 個 (後來的 100 個、v=0、再往前 19 個), 其他的都是最久沒用到的先丟
    await expect.poll(async () => (await state()).fonts.sort(), { timeout: 15_000 }).toEqual([...fonts, ...newer].slice(-120).sort());
    const { shell } = await state();
    expect(shell.filter((p) => p.startsWith('/fonts/openhuninn/page/'))).toEqual([]);
    for (const p of shellBefore) expect(shell).toContain(p);
  });
});

// Safari 重存同一個檔, 位置留在原本那裡 (Chrome、Firefox 會排到最後)。每一頁都用到的樣式最早存, 改版幾次快取滿了, 先丟的就是它, 斷線時整頁沒樣式
test('快取滿了先丟最久沒用到的: 重存不會往後排的瀏覽器 (Safari) 也一樣', async ({}, info) => {
  test.skip(info.project.name !== 'desktop', '不開頁面, 跑一次就好');
  const files = new Map<string, Response>();      // Map 重設同一個 key 也是留在原本的位置
  const cache = { keys: async () => [...files.keys()].map((url) => ({ url })), match: async (k: string) => files.get(k)?.clone(), put: async (k: string, r: Response) => { files.set(k, r); }, delete: async (k: string | { url: string }) => files.delete(typeof k === 'string' ? k : k.url) };
  const store = runInNewContext(readFileSync('public/sw.js', 'utf-8') + '\nstore', { self: { addEventListener() {} }, caches: { open: async () => cache }, URL }) as (name: string, key: string, res: Response) => Promise<void>;
  const at = (path: string) => 'https://a.test' + path;
  for (let i = 0; i < 200; i++) {
    await Promise.all([store('shell-v2', at('/css/site-shell.css'), new Response(`${i}`)), store('shell-v2', at('/css/site-shell.css'), new Response(`${i}`))]);      // 兩個分頁同時存
    await store('shell-v2', at(`/_astro/${i}.css`), new Response(''));
    expect(await files.get(at('/css/site-shell.css'))?.text(), `第 ${i + 1} 頁`).toBe(`${i}`);
  }
  expect(files.size).toBe(150);
  expect(files.has(at('/_astro/0.css')), '最早存、沒再用到的').toBe(false);
});
