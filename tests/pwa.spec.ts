import { test, expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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

  // N80: 單字卡的牌一首歌一個 json, 選到才抓。資料檔裡只有它會存 (自己的快取 decks-*)
  test('單字卡: 開過的牌斷線還能練, 沒開過的那副說「還沒開過」+ 重試, 連上之後抓得到', async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const SONG = 'nishina-wawon';
    const deckPath = (id: string) => `/extras/flashcards/decks/${id}.json`;
    const table = page.locator('#fc-table'), stat = page.locator('#fc-stat'), sel = page.locator('#fc-song');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await withSW(page, `/extras/flashcards/?song=${SONG}`);
    await expect(table).toHaveAttribute('data-state', 'ready');
    await expect.poll(async () => (await cached(page)).includes(deckPath(SONG))).toBe(true);
    await expect.poll(async () => (await cached(page)).includes('/extras/flashcards/')).toBe(true);
    // 牌放自己的快取, 不擠外殼; 也只存開過的那一副
    const byCache = await page.evaluate(async () => {
      const out: Record<string, string[]> = {};
      for (const k of await caches.keys()) out[k.replace(/-v\d+$/, '')] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname);
      return out;
    });
    expect(byCache.decks).toEqual([deckPath(SONG)]);
    expect((byCache.shell ?? []).filter((p) => p.endsWith('.json'))).toEqual([]);
    await page.keyboard.press('ArrowRight');
    await expect(stat).toContainText('記得 1 / 40, 剩 39 張');

    await context.setOffline(true);
    await page.goto(`/extras/flashcards/?song=${SONG}`);
    await expect(table).toHaveAttribute('data-state', 'ready');
    await expect(stat).toContainText('記得 1 / 40, 剩 39 張');
    await page.locator('#fc-card').click();
    await expect(page.locator('#fc-card .fc-back .fc-line mark')).toHaveCount(1);

    // 沒開過的那副: 訊息 + 重試, 卡片收起來; 換回開過的照樣能用
    const other = await sel.locator('option').evaluateAll((os, cur) => os.map((o) => (o as HTMLOptionElement).value).find((v) => v !== cur)!, SONG);
    await sel.selectOption(other);
    const err = page.locator('#fc-err');
    await expect(err).toBeVisible();
    await expect(err).toContainText('現在離線, 這副牌還沒在這台裝置上開過');
    await expect(page.locator('#fc-card')).toBeHidden();
    await page.locator('#fc-retry').click();
    await expect(err).toBeVisible();
    await sel.selectOption(SONG);
    await expect(table).toHaveAttribute('data-state', 'ready');
    await expect(stat).toContainText('記得 1 / 40, 剩 39 張');
    // 斷線時重新整理, 還是回到開得了的那副 (沒抓到的不會記成「上次看的」)
    await sel.selectOption(other);
    await expect(err).toBeVisible();
    await page.goto('/extras/flashcards/');
    await expect(table).toHaveAttribute('data-state', 'ready');
    await expect(sel).toHaveValue(SONG);

    await sel.selectOption(other);
    await expect(err).toBeVisible();
    await context.setOffline(false);
    // 網路回來 (online 事件) 頁面會自己再抓一次; 那一下 service worker 可能還沒連上, 沒抓到就按「重試」
    await expect(async () => {
      if (await page.locator('#fc-retry').isVisible()) await page.locator('#fc-retry').click();
      await expect(table).toHaveAttribute('data-state', 'ready', { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await expect(sel).toHaveValue(other);
    await expect(err).toBeHidden();
    await expect.poll(async () => (await cached(page)).includes(deckPath(other))).toBe(true);
    expect(errors).toEqual([]);
  });

  // N83: 第一次來 sw 還沒接手, 以前這頁跟它的牌什麼都沒存 (只來過一次就斷線 → 離線頁)。sw 接手後頁面會自己把用到的再要一次
  test('第一次造訪不用重新整理: 這頁、它的 CSS / JS、單字卡那副牌都進快取, 斷線重開還在', async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const SONG = 'nishina-wawon';
    const table = page.locator('#fc-table');
    await context.addInitScript(() => { (window as any).__swTest = true; });
    await page.goto(`/extras/flashcards/?song=${SONG}`);
    await expect(table).toHaveAttribute('data-state', 'ready');
    for (const need of ['/extras/flashcards/', `/extras/flashcards/decks/${SONG}.json`, '/css/site-shell.css', '/js/site-shell.js']) {
      await expect.poll(async () => (await cached(page)).includes(need), { message: need, timeout: 15_000 }).toBe(true);
    }
    // 牌還是只進自己的快取, 沒開過的不會順便抓
    const decks = (await cached(page)).filter((p) => p.startsWith('/extras/flashcards/decks/'));
    expect(decks).toEqual([`/extras/flashcards/decks/${SONG}.json`]);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: '目前離線' })).toHaveCount(0);
    await expect(table).toHaveAttribute('data-state', 'ready');
    await context.setOffline(false);
    expect(errors).toEqual([]);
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
    return after;
  };

  test('節省數據 (saveData) 開著: 第一次來 sw 接手後不補要這頁的資源', async ({ page }) => {
    const after = await firstVisitFetches(page, true);
    // 補要排在 requestIdleCallback 裡; 等排在它後面的 idle 也跑過, 再多給一點時間讓 fetch 發出去
    await page.evaluate(() => new Promise((r) => requestIdleCallback(() => setTimeout(r, 1000))));
    const keys = await cached(page);
    expect(await page.evaluate(() => (navigator as any).connection.saveData)).toBe(true);
    expect(after).toEqual([]);
    expect(keys).not.toContain('/about/');
    expect(keys).not.toContain('/css/site-shell.css');
  });

  test('節省數據沒開: 第一次來 sw 接手後照樣補要 (對照組)', async ({ page }) => {
    const after = await firstVisitFetches(page, false);
    // 不固定等幾秒: CI 忙的時候 idle 會晚到, 等到補要出現為止
    await expect.poll(() => after, { timeout: 15_000 }).toContain('/about/');
    await expect.poll(() => after, { timeout: 15_000 }).toContain('/css/site-shell.css');
  });

  // N89: sw 接手那一刻還在下載的 (這裡讓單字卡的牌第一次慢 3 秒), 下載完也要補要一次進快取
  test('第一次造訪: sw 接手時還在下載的牌, 下載完也進快取', async ({ page, context }) => {
    test.setTimeout(60_000);
    const SONG = 'nishina-wawon';
    const path = `/extras/flashcards/decks/${SONG}.json`;
    let hits = 0;
    await context.route((u) => u.pathname === path, async (route) => {
      if (++hits === 1) await new Promise((r) => setTimeout(r, 3000));
      await route.continue();
    });
    await context.addInitScript(() => { (window as any).__swTest = true; });
    await page.goto(`/extras/flashcards/?song=${SONG}`);
    // 接手時牌還沒下載完 (不然這個測試沒測到東西)
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
    expect(await page.locator('#fc-table').getAttribute('data-state')).not.toBe('ready');
    await expect(page.locator('#fc-table')).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
    await expect.poll(async () => (await cached(page)).includes(path), { timeout: 15_000 }).toBe(true);
    expect(hits).toBe(2);   // 原本那次 + 補要一次, 沒有重複要
  });

  // N121: 補要用的假圖示 (1x1 png), 網址自己編的, 確定這頁本來不會載
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  const fakeIcons = (page: Page) => page.context().route(/\/icons\/zz-n121-/, (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
  // 數補要的 fetch; 下載紀錄的 PerformanceObserver 被 disconnect 幾次記在 __resOff
  const firstVisitSpy = async (page: Page, init?: () => void) => {
    await page.context().addInitScript(() => {
      const w = window as any;
      w.__swTest = true;
      w.__resOff = 0;
      const P = PerformanceObserver;
      w.PerformanceObserver = class extends P {
        res = false;
        observe(o?: PerformanceObserverInit) { this.res ||= o?.type === 'resource'; super.observe(o); }
        disconnect() { if (this.res) w.__resOff++; super.disconnect(); }
      };
    });
    if (init) await page.context().addInitScript(init);
    const warmed: string[] = [];
    page.on('request', (r) => { if (r.resourceType() === 'fetch') warmed.push(new URL(r.url()).pathname); });
    return warmed;
  };
  const swOn = (page: Page) =>
    expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);

  // N121: sw 接手後才開始、補要前就下載完的 (經過 sw, 已經存了) 不要再抓一次
  test('第一次造訪: 接手後才開始下載的不重抓', async ({ page }) => {
    const LATE = '/icons/zz-n121-late.png';
    await fakeIcons(page);
    // 讓補要晚 2 秒才跑, 中間插一張接手後才開始、很快就下載完的圖
    const warmed = await firstVisitSpy(page, () => {
      (window as any).requestIdleCallback = (f: () => void) => setTimeout(f, 2000);
    });
    await page.goto('/about/');
    await swOn(page);
    await page.evaluate((src) => new Promise((ok) => { const i = new Image(); i.onload = i.onerror = ok; i.src = src; }), LATE);
    expect(warmed, '圖下載完時補要還沒跑, 不然這條其實沒測到').not.toContain('/css/site-shell.css');
    // 補要跑完 (接手前開始的 CSS 也補了) 才看
    await expect.poll(() => warmed, { timeout: 15_000 }).toContain('/css/site-shell.css');
    await expect.poll(async () => (await cached(page)).includes(LATE), { timeout: 15_000 }).toBe(true);   // 經過 sw 本來就存了
    await page.waitForTimeout(500);
    expect(warmed).not.toContain(LATE);
  });

  // N121: 補滿 60 個就不再看下載紀錄
  test('第一次造訪: 補滿 60 個就關掉下載紀錄的監看', async ({ page }) => {
    await fakeIcons(page);
    // 接手前這頁就開始下載 80 張圖示, 超過 60 個名額
    const warmed = await firstVisitSpy(page, () => {
      document.addEventListener('DOMContentLoaded', () => {
        for (let i = 0; i < 80; i++) document.body.appendChild(new Image()).src = `/icons/zz-n121-${i}.png`;
      });
    });
    await page.goto('/about/');
    await swOn(page);
    // 30 秒還沒到就要關
    await expect.poll(() => page.evaluate(() => (window as any).__resOff), { timeout: 15_000 }).toBeGreaterThan(0);
    const mine = /^\/about\/$|^\/(_astro|css|js|fonts|icons)\//;
    const n = () => new Set(warmed.filter((p) => mine.test(p))).size;
    await expect.poll(n, { timeout: 15_000 }).toBe(60);
    await page.waitForTimeout(500);
    expect(n()).toBe(60);   // 名額用完就不再多要
  });

  // N121: 沒補滿的話 30 秒後也關掉 (把 30 秒的計時器縮成 0.3 秒來測)
  test('第一次造訪: 沒補滿 30 秒後也關掉下載紀錄的監看', async ({ page }) => {
    const warmed = await firstVisitSpy(page, () => {
      const st = window.setTimeout;
      (window as any).setTimeout = (f: () => void, ms?: number, ...a: unknown[]) => st(f, ms === 30_000 ? 300 : ms, ...a);
    });
    await page.goto('/about/');
    await swOn(page);
    await expect.poll(() => warmed, { timeout: 15_000 }).toContain('/about/');
    await expect.poll(() => page.evaluate(() => (window as any).__resOff), { timeout: 15_000 }).toBeGreaterThan(0);
  });

  // 慢網路第一次開某副牌: 超過 4 秒 (其他規則在這裡就放棄) 也要等到, 而且存下來
  test('單字卡: 沒開過的牌回應超過 4 秒照樣載得到, 也進快取', async ({ page, context }) => {
    test.setTimeout(60_000);
    const SONG = 'nishina-wawon';
    const table = page.locator('#fc-table'), sel = page.locator('#fc-song');
    await withSW(page, `/extras/flashcards/?song=${SONG}`);
    await expect(table).toHaveAttribute('data-state', 'ready');
    const other = await sel.locator('option').evaluateAll((os, cur) => os.map((o) => (o as HTMLOptionElement).value).find((v) => v !== cur)!, SONG);
    const path = `/extras/flashcards/decks/${other}.json`;
    // service worker 自己發的請求要掛在 context 上才攔得到
    let hits = 0;
    await context.route((u) => u.pathname === path, async (route) => {
      hits++;
      await new Promise((r) => setTimeout(r, 5500));
      await route.continue();
    });
    const t0 = Date.now();
    await sel.selectOption(other);
    await expect(table).toHaveAttribute('data-state', 'loading');
    await expect(table).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
    expect(Date.now() - t0).toBeGreaterThan(5000);          // 真的慢過 4 秒, 不是沒攔到
    expect(hits).toBe(1);                                    // 等的是原本那個請求, 沒有重發
    await expect(page.locator('#fc-err')).toBeHidden();
    await expect(sel).toHaveValue(other);
    await expect.poll(() => page.evaluate(async (p) => {
      const c = await caches.open('decks-v2');
      return (await c.keys()).map((r) => new URL(r.url).pathname).includes(p);
    }, path)).toBe(true);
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
    // dist 裡有宣告小檔的頁; /projects/ 排第一 (列表頁、標籤總頁只用第 0 片, 不會真的抓小檔)
    const pages: string[] = [];
    const walk = (dir: string) => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        const f = join(dir, d.name);
        if (d.isDirectory()) walk(f);
        else if (d.name === 'index.html' && readFileSync(f, 'utf-8').includes('/fonts/openhuninn/page/')) pages.push('/' + f.slice('dist/'.length, -'index.html'.length));
      }
    };
    walk('dist');
    const first = '/projects/';
    expect(pages).toContain(first);
    expect(pages.length).toBeGreaterThanOrEqual(25);
    // 只看 30 頁: 日記、標籤每天會變多, 全部看完小檔會超過快取上限 120, 最早那頁的就被丟掉了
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
    const N = 200;
    const fetchAll = (from: number, to: number) => page.evaluate(async (urls) => { for (const u of urls) await fetch(u); }, Array.from({ length: to - from }, (_, i) => url(from + i)));
    const state = () => page.evaluate(async () => {
      const names = await caches.keys();
      const list = async (prefix: string) => {
        const k = names.find((n) => n.startsWith(prefix));
        return k ? (await (await caches.open(k)).keys()).map((r) => { const u = new URL(r.url); return u.pathname + u.search; }) : [];
      };
      return { fonts: await list('page-fonts-'), shell: await list('shell-') };
    });
    await fetchAll(0, 100);
    await expect.poll(async () => (await state()).fonts.includes(url(99))).toBe(true);
    // v=0 最早存, 但剛剛又用到 → 排到最後面, 不該被丟; 被丟的是 v=1 (最久沒用到)
    await page.evaluate((u) => fetch(u), url(0));
    await expect.poll(async () => (await state()).fonts.at(-1)).toBe(url(0));
    await fetchAll(100, N);
    await expect.poll(async () => (await state()).fonts.includes(url(N - 1))).toBe(true);
    await expect.poll(async () => (await state()).fonts.length).toBeLessThanOrEqual(120);
    const { fonts, shell } = await state();
    expect(fonts.length).toBeGreaterThan(100);
    expect(fonts).toContain(url(0));
    expect(fonts).not.toContain(url(1));
    expect(shell.filter((p) => p.startsWith('/fonts/openhuninn/page/'))).toEqual([]);
    for (const p of shellBefore) expect(shell).toContain(p);
  });
});
