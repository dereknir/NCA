import { test, expect } from '@playwright/test';

// 年度回顧的粉圓 (N49): build 時 src/integrations/page-fonts.mjs 照這頁印出來的字, 從共用切片切出自己的小檔
// (/fonts/openhuninn/page/<hash>.woff2)。這頁只該抓共用第 0 片 + 自己的小檔。
// 以前一頁抓 12 片粉圓、字型 849 KB; 改完 484 KB。多抓共用切片 = 小檔漏收了頁面上的字 (pageText 沒抓到)。
// 字型上限照 perf-budget 的算法: 現況 × 1.12 進位到 10。
const FONT_KB = 550;

// N59: 作品集、關於、日記、主題標籤頁也照同一套 (astro.config.mjs 的 pageFonts pages)。
// 每頁都只該抓第 0 片 + 自己的小檔; 多抓共用切片 = 那頁的小檔漏收字。
const PAGES: [string, number | null][] = [
  ['/year/2026/', FONT_KB],
  ['/projects/', null],
  ['/projects/how-nca-works/', null],
  ['/projects/sample-project/', null],
  ['/about/', null],
  ['/diary/', 0],   // 列表頁中文都是像素字, 粉圓只用到第 0 片 → 不會抓小檔, 只檢查沒多抓共用切片
  ['/diary/2026-03-23-first-diary/', null],
  ['/translations/tags/', 0],   // 同上
  ['/translations/tags/seasons/', null],
];

for (const [path, limit] of PAGES) {
  test(`${path} 只抓第 0 片粉圓 + 自己的小檔`, async ({ page, context, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    await context.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort('blockedbyclient')));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const reqs = new Map<string, { url?: string; type?: string; bytes?: number }>();
    cdp.on('Network.responseReceived', (e) => reqs.set(e.requestId, { ...reqs.get(e.requestId), url: e.response.url, type: e.type }));
    cdp.on('Network.loadingFinished', (e) => reqs.set(e.requestId, { ...reqs.get(e.requestId), bytes: e.encodedDataLength }));

    await page.goto(path, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);

    const fonts = [...reqs.values()].filter((r) => r.type === 'Font' && r.bytes != null && r.url?.startsWith(origin));
    const paths = fonts.map((r) => new URL(r.url!).pathname);
    const shared = paths.filter((p) => /^\/fonts\/openhuninn\/oh-\d+\.woff2$/.test(p));
    expect(shared, '共用粉圓切片只該剩第 0 片').toEqual(['/fonts/openhuninn/oh-00.woff2']);
    if (limit !== 0) expect(paths.some((p) => p.startsWith('/fonts/openhuninn/page/')), '這頁自己的粉圓小檔').toBe(true);
    if (limit) {
      const kb = fonts.reduce((n, r) => n + r.bytes!, 0) / 1024;
      expect(kb, `字型總量 ${kb.toFixed(1)} KB`).toBeLessThan(limit);
    }
  });
}

// 切小檔只是省流量: 字型檔壞掉 / 讀不到 site-shell.css 時只 warn, 那頁照舊用共用切片, 不能把整個 build 擋下來
test.describe('page-fonts 出錯時降級, 不擋 build', () => {
  const PAGE = '<html><head><title>t</title></head><body><p>海</p></body></html>';
  const FACES = "@font-face { font-family: 'openhuninn'; src: url('/fonts/openhuninn/oh-00.woff2') format('woff2'); font-display: swap; unicode-range: U+21-7E; }\n"
    + "@font-face { font-family: 'openhuninn'; src: url('/fonts/openhuninn/oh-01.woff2') format('woff2'); font-display: swap; unicode-range: U+6D77; }\n";

  async function run(setup: (tmp: string) => Promise<void>) {
    const { mkdtemp, mkdir, writeFile, readFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { pathToFileURL } = await import('node:url');
    const { default: pageFonts } = await import('../src/integrations/page-fonts.mjs');
    const tmp = await mkdtemp(join(tmpdir(), 'page-fonts-'));
    await mkdir(join(tmp, 'dist/year/2026'), { recursive: true });
    await writeFile(join(tmp, 'dist/year/2026/index.html'), PAGE);
    await setup(tmp);
    const warns: string[] = [];
    const logger = { warn: (m: string) => warns.push(m), info: () => {} };
    const cwd = process.cwd();
    process.chdir(tmp);
    try {
      await pageFonts({ pages: ['year'] }).hooks['astro:build:done']({ dir: pathToFileURL(join(tmp, 'dist') + '/'), logger } as never);
    } finally { process.chdir(cwd); }
    return { warns, html: await readFile(join(tmp, 'dist/year/2026/index.html'), 'utf-8') };
  }

  test('切片字型壞掉: 不丟錯、HTML 不動', async () => {
    const { mkdir, writeFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const { warns, html } = await run(async (tmp) => {
      await mkdir(join(tmp, 'public/css'), { recursive: true });
      await mkdir(join(tmp, 'public/fonts/openhuninn'), { recursive: true });
      await writeFile(join(tmp, 'public/css/site-shell.css'), FACES);
      await writeFile(join(tmp, 'public/fonts/openhuninn/oh-01.woff2'), 'not a font');
    });
    expect(html).toBe(PAGE);
    expect(warns.join('\n')).toContain('共用切片');
  });

  test('讀不到 site-shell.css: 不丟錯、HTML 不動', async () => {
    const { warns, html } = await run(async () => {});
    expect(html).toBe(PAGE);
    expect(warns.length).toBeGreaterThan(0);
  });
});

// N60: 標籤頁之間是 ClientRouter 換頁, 先換 head 再換 body。中間那一下舊頁的字對上新頁的小檔 (不含那些字),
// 瀏覽器就去抓共用切片 (oh-02 ~30KB)。換頁前把舊頁的小檔宣告帶進新頁, 換完再拿掉。
test('標籤頁之間 ClientRouter 換頁不多抓共用粉圓切片、換完只剩新頁的小檔宣告', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await context.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort('blockedbyclient')));
  const shared: string[] = [];
  page.on('request', (r) => {
    const p = new URL(r.url()).pathname;
    if (/^\/fonts\/openhuninn\/oh-\d+\.woff2$/.test(p)) shared.push(p);
  });

  await page.goto('/translations/tags/', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => { (window as unknown as { __n60: number }).__n60 = 1; });
  const styles: number[] = [];
  for (const slug of ['seasons', 'love']) {
    await page.locator(`a[href="/translations/tags/${slug}/"]`).first().click();
    await page.waitForURL(`**/translations/tags/${slug}/`);
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-astro-transition'));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    // 確定真的是 ClientRouter 換頁 (整頁重載的話 window 上的標記會不見)
    expect(await page.evaluate(() => (window as unknown as { __n60?: number }).__n60), `${slug}: 沒有整頁重載`).toBe(1);
    styles.push(await page.locator('style[data-page-font]').count());
  }
  expect([...new Set(shared)], '共用粉圓切片只該剩第 0 片').toEqual(['/fonts/openhuninn/oh-00.woff2']);
  expect(styles, '換完只剩新頁的小檔宣告').toEqual([1, 1]);
});

// N60 補: 上一頁 / 下一頁 (popstate) 也走同一條換頁, 每一步都只該剩新頁那份宣告、沒有殘留、不多抓共用切片
test('標籤頁之間上一頁 / 下一頁也不多抓共用粉圓切片、不留舊宣告', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await context.route('**/*', (r) => (r.request().url().startsWith(origin) ? r.continue() : r.abort('blockedbyclient')));
  const shared: string[] = [];
  page.on('request', (r) => {
    const p = new URL(r.url()).pathname;
    if (/^\/fonts\/openhuninn\/oh-\d+\.woff2$/.test(p)) shared.push(p);
  });
  const settle = async (slug: string) => {
    await page.waitForURL(slug ? `**/translations/tags/${slug}/` : '**/translations/tags/');
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-astro-transition'));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const s = await page.evaluate(() => ({
      mark: (window as unknown as { __n60?: number }).__n60,
      fonts: document.querySelectorAll('style[data-page-font]').length,
      old: document.querySelectorAll('[data-page-font-old]').length,
    }));
    return `${slug || 'tags'} ${s.mark} ${s.fonts} ${s.old}`;
  };

  await page.goto('/translations/tags/', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => { (window as unknown as { __n60: number }).__n60 = 1; });
  const steps: string[] = [];
  for (const slug of ['seasons', 'love']) {
    await page.locator(`a[href="/translations/tags/${slug}/"]`).first().click();
    steps.push(await settle(slug));
  }
  await page.goBack(); steps.push(await settle('seasons'));
  await page.goBack(); steps.push(await settle(''));
  await page.goForward(); steps.push(await settle('seasons'));
  // 每一步: 沒整頁重載 (標記 1)、data-page-font 剛好 1 個、舊宣告 0 個
  expect(steps).toEqual(['seasons 1 1 0', 'love 1 1 0', 'seasons 1 1 0', 'tags 1 1 0', 'seasons 1 1 0']);
  expect([...new Set(shared)], '共用粉圓切片只該剩第 0 片').toEqual(['/fonts/openhuninn/oh-00.woff2']);
});

// 換到沒有粉圓小檔的頁 (歌詞頁用自己的每首歌字型): 舊頁的宣告換完要拿掉, 不留在新頁
test('從標籤頁換到歌詞頁: 不留粉圓小檔宣告', async ({ page }) => {
  await page.goto('/translations/tags/love/', { waitUntil: 'load' });
  await page.evaluate(() => { (window as unknown as { __n60: number }).__n60 = 1; });
  expect(await page.locator('style[data-page-font]').count()).toBe(1);
  await page.locator('a[href="/translations/nishina-rendezvous"]').first().click();
  await page.waitForURL('**/translations/nishina-rendezvous**');
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-astro-transition'));
  expect(await page.evaluate(() => (window as unknown as { __n60?: number }).__n60), '沒有整頁重載').toBe(1);
  expect(await page.locator('style[data-page-font]').count()).toBe(0);
  expect(await page.locator('[data-page-font-old]').count()).toBe(0);
});
