import { test, expect, type Page } from '@playwright/test';

// 像素字每頁自己的小檔 (N74): build 時 src/integrations/page-fonts.mjs 照這頁印出來的字, 從全站大檔
// (fp12 / fp10 各 94~111 KB、DotGothic16 169 KB) 切出 /fonts/pixel/page/<hash>.woff2, preload 也換成小檔。
// 以前每頁光像素字就 300~400 KB, 現在這幾頁應該只剩幾十 KB、而且一個大檔都不抓。

const BIG = /^\/fonts\/(pixel\/fp\d+-site-|dotgothic16\/dg16-site)/;
// 上限 = 2026-11 現況 (手機 / 桌機取大的) × ~1.5: 首頁 32、公演 73、年度回顧 42、關於 44、歌詞列表 48、歌單 53
const PAGES: [string, number][] = [['/', 50], ['/live/', 110], ['/year/2026/', 65], ['/about/', 65], ['/translations/', 75], ['/setlists/', 80]];

async function open(page: Page, path: string) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  const got: { path: string; bytes: number }[] = [];
  page.on('requestfinished', async (r) => {
    const p = new URL(r.url()).pathname;
    if (/^\/fonts\/(pixel|dotgothic16)\//.test(p)) got.push({ path: p, bytes: (await r.sizes()).responseBodySize });
  });
  await page.goto(path, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  return got;
}

for (const [path, limit] of PAGES) {
  test(`像素字只抓這頁的小檔: ${path}`, async ({ page }) => {
    const got = await open(page, path);
    expect(got.filter((g) => BIG.test(g.path)).map((g) => g.path), '不該抓全站大檔 (小檔漏收了頁面上的字?)').toEqual([]);
    expect(got.some((g) => g.path.startsWith('/fonts/pixel/page/'))).toBe(true);
    const kb = got.reduce((s, g) => s + g.bytes, 0) / 1024;
    expect(kb, `像素字傳輸量 ${kb.toFixed(0)} KB`).toBeLessThan(limit);
    // preload 的都是小檔, 而且真的有用到 (沒用到的 preload 是白抓)
    const pre = await page.evaluate(() => [...document.querySelectorAll('link[rel=preload][as=font]')].map((l) => l.getAttribute('href')));
    expect(pre.length).toBeGreaterThan(0);
    for (const h of pre) expect(h).toMatch(/^\/fonts\/pixel\/page\/[0-9a-f]{12}\.woff2$/);
    // 沒有載入失敗的
    expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').length)).toBe(0);
  });

  test(`頁面上用像素字的字都在小檔裡: ${path}`, async ({ page }) => {
    await open(page, path);
    // 看得到的文字裡, 「全站大檔有、這頁小檔沒收」的字 = 會逼瀏覽器去抓大檔的字, 應該一個都沒有
    const miss = await page.evaluate(() => {
      const parse = (s: string) => {
        const out: [number, number][] = [];
        for (const part of s.split(',')) {
          const m = part.trim().match(/^U\+([0-9A-F]+)(?:-([0-9A-F]+))?$/i);
          if (m) out.push([parseInt(m[1], 16), m[2] ? parseInt(m[2], 16) : parseInt(m[1], 16)]);
        }
        return out;
      };
      const has = (r: [number, number][], c: number) => r.some(([a, b]) => c >= a && c <= b);
      const small: Record<string, [number, number][]> = {}, big: Record<string, [number, number][]> = {};
      for (const sheet of [...document.styleSheets]) {
        let rules: CSSRule[] = [];
        try { rules = [...sheet.cssRules]; } catch { continue; }
        for (const r of rules) {
          if (!(r instanceof CSSFontFaceRule)) continue;
          const fam = r.style.getPropertyValue('font-family').replace(/["']/g, ''), src = r.style.getPropertyValue('src');
          const range = parse(r.style.getPropertyValue('unicode-range'));
          if (src.includes('/fonts/pixel/page/')) small[fam] = range;
          else if (/\/fonts\/(pixel\/fp|dotgothic16\/)/.test(src)) big[fam] = range;
        }
      }
      const out = new Set<string>();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const el = walker.currentNode.parentElement;
        if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || !el.checkVisibility()) continue;
        const fams = getComputedStyle(el).fontFamily.split(',').map((f) => f.trim().replace(/["']/g, ''));
        for (const ch of walker.currentNode.nodeValue ?? '') {
          const c = ch.codePointAt(0)!;
          for (const f of fams) {
            if (!small[f] || !big[f]) continue;
            if (has(small[f], c)) break;                       // 小檔有 → 這個字就用它, 不會再往後找
            if (has(big[f], c)) out.add(`${f} ${ch} U+${c.toString(16)}`);
          }
        }
      }
      return { miss: [...out], families: Object.keys(small).sort(), bigRanged: Object.values(big).every((r) => r.length > 0) };
    });
    expect(miss.families).toEqual(['DotGothic16', 'PX-JA', 'PX-ZH', 'PX10-JA', 'PX10-ZH']);
    expect(miss.bigRanged, '大檔要有 unicode-range (沒有的話任何怪字都會去抓大檔)').toBe(true);
    expect(miss.miss).toEqual([]);
  });
}

test('小檔沒收的字 (之後才出現的字) 有退路: 從全站大檔補, 照樣是像素字', async ({ page }) => {
  const got = await open(page, '/about/');
  expect(got.filter((g) => BIG.test(g.path))).toEqual([]);
  // 找一個「別頁有 (歌詞列表)、這頁小檔沒收、大檔的 unicode-range 有收」的漢字塞進頁面。
  // 站上出現過又在大檔 unicode-range 裡的字, 字型檔裡一定有 (沒有的 build 時會從 unicode-range 挖掉) → 大檔一定會被抓
  const ch = await page.evaluate(async () => {
    const parse = (s: string) => [...s.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/gi)].map((m) => [parseInt(m[1], 16), m[2] ? parseInt(m[2], 16) : parseInt(m[1], 16)]);
    const has = (r: number[][], c: number) => r.some(([a, b]) => c >= a && c <= b);
    let small: number[][] = [], big: number[][] = [];
    for (const sheet of [...document.styleSheets]) {
      let rules: CSSRule[] = [];
      try { rules = [...sheet.cssRules]; } catch { continue; }
      for (const r of rules) {
        if (!(r instanceof CSSFontFaceRule) || r.style.getPropertyValue('font-family').replace(/["']/g, '') !== 'PX-ZH') continue;
        const src = r.style.getPropertyValue('src'), range = parse(r.style.getPropertyValue('unicode-range'));
        if (src.includes('/fonts/pixel/page/')) small = range;
        else if (src.includes('/fonts/pixel/fp12-site-zh_hant.woff2')) big = range;
      }
    }
    if (!small.length || !big.length) return 'no-face';
    const doc = new DOMParser().parseFromString(await (await fetch('/translations/')).text(), 'text/html');
    doc.querySelectorAll('script, style, template, noscript').forEach((e) => e.remove());   // 只要畫面上的字
    for (const c of doc.body.textContent ?? '') {
      const cp = c.codePointAt(0)!;
      if (cp >= 0x4e00 && cp <= 0x9fff && !has(small, cp) && has(big, cp)) return c;
    }
    return '';
  });
  expect(ch, 'PX-ZH 的小檔 / 大檔宣告要都在, 而且都有 unicode-range').not.toBe('no-face');
  expect(ch, '歌詞列表上找不到 /about/ 小檔沒收的漢字 (換一頁來找)').not.toBe('');
  const big = page.waitForResponse((r) => new URL(r.url()).pathname === '/fonts/pixel/fp12-site-zh_hant.woff2', { timeout: 10_000 });
  await page.evaluate((c) => {
    const s = document.createElement('span');
    s.id = 'n74-probe';
    s.style.cssText = "font: 12px 'PX-ZH', monospace; position: fixed; top: 0; left: 0;";
    s.textContent = c;
    document.body.appendChild(s);
  }, ch);
  expect((await big).status(), '小檔沒收的字要去抓大檔').toBe(200);
  await page.evaluate(() => document.fonts.ready);
  // 大檔那份宣告載好了。像素字子集現在有空白, 大檔、小檔的 unicode-range 都從 U+20 開始 → 用「有收這個字」認大檔 (小檔沒收)
  await expect.poll(() => page.evaluate((c) => {
    const cp = c.codePointAt(0)!;
    const has = (r: string) => [...r.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/gi)].some((m) => cp >= parseInt(m[1], 16) && cp <= parseInt(m[2] ?? m[1], 16));
    return [...document.fonts].some((f) => f.family.replace(/["']/g, '') === 'PX-ZH' && f.status === 'loaded' && has(f.unicodeRange));
  }, ch)).toBe(true);
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').length)).toBe(0);
  // 真的是用像素字畫的, 不是掉到後備字型: 同一個字用「PX-ZH, monospace」跟只用 monospace 畫出來的點陣要不一樣
  // (基線用 alphabetic + 固定 y: 用 top 的話位置照第一個字型的高度算, 就算字是後備字型畫的也會差一點, 永遠「不一樣」)
  const same = await page.evaluate((c) => {
    const draw = (font: string) => {
      const cv = document.createElement('canvas');
      cv.width = 48; cv.height = 48;
      const g = cv.getContext('2d')!;
      g.font = font; g.textBaseline = 'alphabetic'; g.fillText(c, 4, 32);
      return g.getImageData(0, 0, 48, 48).data;
    };
    const a = draw("24px 'PX-ZH', monospace"), b = draw('24px monospace');
    return { same: a.every((v, i) => v === b[i]), ink: a.some((v) => v > 0) };
  }, ch);
  expect(same.ink, '字有畫出來').toBe(true);
  expect(same.same, `「${ch}」不該跟後備字型畫得一模一樣`).toBe(false);
});

test('歌詞頁: DotGothic16 換成這首歌自己的小檔, 像素字比以前少一半', async ({ page }) => {
  const got = await open(page, '/translations/nishina-1999/');
  expect(got.map((g) => g.path)).not.toContain('/fonts/dotgothic16/dg16-site.woff2');
  const kb = got.reduce((s, g) => s + g.bytes, 0) / 1024;
  // 以前 578 (像素字 409 + DotGothic16 169), 現在 249
  expect(kb, `${kb.toFixed(0)} KB`).toBeLessThan(330);
});

test('換頁 (ClientRouter) 之後換成新頁的小檔, 不抓大檔、不留舊宣告', async ({ page }) => {
  const got = await open(page, '/translations/tags/');
  await page.evaluate(() => { (window as unknown as { __n74: number }).__n74 = 1; });
  await page.locator('a[href="/translations/tags/love/"]').first().click();
  await page.waitForURL('**/translations/tags/love/');
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-astro-transition'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as unknown as { __n74?: number }).__n74), '沒有整頁重載').toBe(1);
  expect(await page.locator('style[data-page-px]').count()).toBe(1);
  expect(await page.locator('[data-page-font-old]').count()).toBe(0);
  expect(got.filter((g) => BIG.test(g.path)).map((g) => g.path)).toEqual([]);
});

// 內容是 JS 畫的頁 (資料在頁面 script 裡): build 時那些字也餵進小檔 (astro.config 的 pixelData),
// 不然小檔 + 大檔都抓, 比沒切還胖。上限 = 2026-11 現況 (年表 79、公演清單 65、足跡 75) × ~1.5。
const JS_PAGES: [string, number][] = [['/live/timeline/', 120], ['/live/concerts/', 100], ['/live/footprint/', 115]];
for (const [path, limit] of JS_PAGES) {
  test(`內容是 JS 畫的頁也只抓小檔: ${path}`, async ({ page }) => {
    const got = await open(page, path);
    await page.waitForTimeout(800);   // 資料抓回來、畫完
    expect(got.filter((g) => BIG.test(g.path)).map((g) => g.path), '不該抓全站大檔 (資料檔裡的字沒收進小檔?)').toEqual([]);
    expect(got.some((g) => g.path.startsWith('/fonts/pixel/page/'))).toBe(true);
    const kb = got.reduce((s, g) => s + g.bytes, 0) / 1024;
    expect(kb, `像素字傳輸量 ${kb.toFixed(0)} KB`).toBeLessThan(limit);
    expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').length)).toBe(0);
  });
}

// 「☀️」(U+2600 + U+FE0F) 這種字瀏覽器要的是彩色 emoji: 大檔的 unicode-range 還收著 U+2600 的話, PX-ZH、PX-JA 的大檔各白抓一個 (222 KB)
for (const path of ['/extras/']) {
  test(`有 emoji (字後面接 U+FE0F) 的頁也不抓大檔: ${path}`, async ({ page }) => {
    const got = await open(page, path);
    expect(got.filter((g) => BIG.test(g.path)).map((g) => g.path)).toEqual([]);
    expect(got.some((g) => g.path.startsWith('/fonts/pixel/page/'))).toBe(true);
    expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').length)).toBe(0);
  });
}

test('扭蛋也切小檔: 小物名、歌詞行在 objects.json 裡 (build 時跟著 script 收), 抽一次、開收藏冊都不抓大檔', async ({ page }) => {
  const got = await open(page, '/gacha/');
  expect(got.some((g) => g.path.startsWith('/fonts/pixel/page/'))).toBe(true);
  await expect(page.locator('#gauge .cells i')).toHaveCount(9);   // 資料載完, 次數的量表才畫出來
  // 抽一個 (Enter = 轉旋鈕), 小物名、歌名、歌詞行都畫出來之後再看
  await page.locator('#machine').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#hero')).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  expect(got.filter((g) => BIG.test(g.path)).map((g) => g.path)).toEqual([]);
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').length)).toBe(0);
});

test('歌詞頁一個大檔都不抓 (快捷鍵說明的「羅馬拼音」寫在頁面 script 裡, 也要收)', async ({ page }) => {
  const got = await open(page, '/translations/nishina-1999/');
  expect(got.filter((g) => BIG.test(g.path)).map((g) => g.path)).toEqual([]);
});

test('小檔抓不到 (壞掉 / 被擋) 時退回全站大檔, 字照樣是像素字', async ({ page }) => {
  await page.route('**/fonts/pixel/page/**', (route) => route.abort());
  const got = await open(page, '/about/');
  const big = got.filter((g) => BIG.test(g.path)).map((g) => g.path);
  expect(big.length, '小檔失敗後應該改抓大檔').toBeGreaterThan(0);
  // 頁面上的中文字有像素字可用 (大檔載好了), 不是掉到系統字
  const zh = await page.evaluate(() => (document.body.innerText.match(/[一-鿿]/) ?? [''])[0]);
  expect(zh).not.toBe('');
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')));
  expect(loaded.some((f) => /^PX|DotGothic16/.test(f))).toBe(true);
});

test('小檔離線可用: 看過的頁斷線再開, 像素字小檔從快取來', async ({ page, context }) => {
  await context.addInitScript(() => { (window as unknown as { __swTest: boolean }).__swTest = true; });
  await page.goto('/about/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();   // 第一次載入還沒被 SW 接管
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  const want = await page.evaluate(() => [...document.querySelectorAll('link[rel=preload][as=font]')].map((l) => l.getAttribute('href')!));
  expect(want.length).toBeGreaterThan(0);
  const cached = () => page.evaluate(async () => {
    const out: string[] = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
    return out;
  });
  await expect.poll(async () => { const c = await cached(); return c.includes('/about/') && want.every((w) => c.includes(w)); }).toBe(true);

  await context.setOffline(true);
  const ok: string[] = [], bad: string[] = [];
  page.on('response', (r) => { const p = new URL(r.url()).pathname; if (p.startsWith('/fonts/pixel/page/') && r.status() === 200 && r.fromServiceWorker()) ok.push(p); });
  page.on('requestfailed', (r) => { const p = new URL(r.url()).pathname; if (p.startsWith('/fonts/')) bad.push(p); });
  await page.goto('/about/');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  // 放自己的快取 (page-px-*), 不擠外殼快取
  const where = await page.evaluate(async () => {
    const out: Record<string, string[]> = {};
    for (const k of await caches.keys()) out[k.replace(/-v\d+$/, '')] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname).filter((p) => p.startsWith('/fonts/pixel/page/'));
    return out;
  });
  for (const w of want) expect(where['page-px'] ?? []).toContain(w);
  expect(where.shell ?? []).toEqual([]);
  const st = await page.evaluate(() => [...document.fonts].map((f) => f.status));
  expect(st.filter((s) => s === 'error')).toEqual([]);
  expect(bad, '斷線時不該有抓不到的字型').toEqual([]);
  // 小檔真的是從快取拿到的 (不是剛好沒用到)
  expect(ok.length).toBeGreaterThan(0);
  await context.setOffline(false);
});
