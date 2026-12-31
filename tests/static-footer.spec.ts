import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// public/ 底下自己一份 HTML 的頁: 頁尾跟一般頁面是同一份 (build 時放進去, src/integrations/static-footer.mjs)。
// 一進頁看不到, 往下捲才出現; 放進去之後長相、位置、鍵盤走法都要跟一般頁面一樣。
const PAGES = ['/gacha/', '/kwic/', '/star-map/', '/lyric-universe/', '/live/timeline/', '/live/footprint/', '/live/concerts/'];
// 整頁剛好一個畫面的頁 (只算桌機): 頁尾緊接在畫面下緣
const ONE_SCREEN = ['/gacha/', '/kwic/', '/star-map/'];
const FOOTER = /<footer class="site-footer"[\s\S]*?<\/footer>\s*<script>[\s\S]*?<\/script>/g;

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.fulfill({ status: 204, body: '' }));
});

// 等指令列膠囊放好、頁尾照它的寬度排過 (元件的 script 過 0.8 秒會再量一次)
const open = async (page: Page, path: string) => {
  await page.goto(path);
  await expect(page.locator('.sh-cli')).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1000);
};
const toEnd = async (page: Page) => {
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => Math.abs(document.querySelector('.site-footer')!.getBoundingClientRect().bottom - innerHeight))).toBeLessThan(1);
};
// 頁尾裡看得見的每一個元素: 橫向位置、大小、字和顏色 (直向從頁尾上緣算, 取整: 各頁的頁尾不一定從整數 px 開始)。
// 只比畫得出來的: 框線有寬度才算, 字型和底線有字才算 (一般頁面有 Tailwind 的 reset, 靜態頁沒有, 只有圖示的按鈕這幾項的值本來就不同)
const looks = (page: Page) => page.evaluate(() => {
  const foot = document.querySelector('.site-footer')!, top = foot.getBoundingClientRect().top;
  return [foot, ...foot.querySelectorAll(':not(svg *)')].filter((e) => e.getClientRects().length).map((e) => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    return [e.tagName, e.getAttribute('class'), r.left, Math.round(r.top - top), r.width, r.height,
      s.color, s.backgroundColor, s.borderTopWidth === '0px' ? '' : s.borderTop,
      ...(text ? [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing, s.textDecorationLine] : [])].join(' | ');
  });
});
// 中心點點下去會不會落在自己身上 (沒被膠囊或別的東西蓋住)
const covered = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.site-footer :is(a, button)')]
  .filter((e) => e.getClientRects().length)
  .filter((e) => {
    e.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const r = e.getBoundingClientRect();
    return !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  }).map((e) => e.getAttribute('aria-label') || e.textContent));

test('頁尾跟一般頁面是同一份, 每頁一個; 只負責轉址的 /galaxy/ 不放', async ({ request }, info) => {
  test.skip(info.project.name !== 'desktop', '只看 HTML, 跑一次就好');
  const footers = async (path: string) => (await (await request.get(path)).text()).match(FOOTER) ?? [];
  const about = await footers('/about/');
  expect(about).toHaveLength(1);
  for (const path of PAGES) expect(await footers(path), path).toEqual(about);
  expect(await footers('/galaxy/')).toEqual([]);
});

for (const path of PAGES) {
  test(`${path}: 一進頁看不到頁尾, 捲到底整條看得到, 沒有橫向捲軸`, async ({ page, isMobile }) => {
    await open(page, path);
    const m = await page.evaluate(() => ({ y: scrollY, top: document.querySelector('.site-footer')!.getBoundingClientRect().top, view: innerHeight }));
    expect(m.y).toBe(0);
    if (!isMobile && ONE_SCREEN.includes(path)) expect(m.top).toBe(m.view);
    else expect(m.top).toBeGreaterThanOrEqual(m.view);
    await toEnd(page);
    await expect(page.locator('.sf-copy')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test(`${path}: 頁尾的長相跟一般頁面一樣 (收著、展開), 每個連結都點得到`, async ({ page }) => {
    const toggle = page.locator('.sf-toggle');
    const both = async (at: string) => {
      await open(page, at);
      await toEnd(page);
      const closed = await looks(page), hidden = await covered(page);
      await toggle.click();
      await expect(page.locator('.sf-more')).toBeVisible();
      await page.mouse.move(1, 200);           // 游標移開, 量沒有 hover 的樣子
      await expect(toggle).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
      const opened = await looks(page);
      hidden.push(...await covered(page));
      await toggle.click();                    // 展開過會記住, 收回去再開下一頁
      await expect(page.locator('.sf-more')).toBeHidden();
      return { closed, opened, hidden };
    };
    const about = await both('/about/');
    expect(about.closed.length).toBeGreaterThan(8);
    expect(about.opened.length).toBeGreaterThan(30);
    expect(await both(path)).toEqual({ ...about, hidden: [] });
  });

  test(`${path}: Tab 走得到頁尾, 用鍵盤展開之後走得到連結`, async ({ page, isMobile }) => {
    await open(page, path);
    const at = () => page.evaluate(() => {
      const e = document.activeElement!;
      return e.closest('.site-footer') ? e.getAttribute('aria-label') || e.textContent : null;
    });
    const line = [...(isMobile ? [] : ['鍵盤快捷鍵']), '寄信給我', 'GitHub', '展開頁尾連結'];
    // 從頁尾第一個往回退一步, 站在頁面自己的最後一個上, 再往前走
    await page.locator('.sf-line').getByLabel(line[0], { exact: true }).focus();
    await page.keyboard.press('Shift+Tab');
    expect(await at()).toBeNull();
    for (const name of line) { await page.keyboard.press('Tab'); expect(await at()).toBe(name); }
    await expect(page.locator('.sf-toggle')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(page.locator('.sf-toggle')).toHaveAttribute('aria-expanded', 'true');
    for (let i = 1; i < line.length; i++) await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');    // 狀態列前面就是展開的連結, 最後一個先到
    expect(await at()).toBe(await page.locator('.sf-col a').last().textContent());
  });
}

test('歌詞索引自己的收錄說明還在, 全站頁尾接在後面', async ({ page }) => {
  await open(page, '/kwic/');
  await expect(page.locator('main footer')).toHaveCount(1);
  const [own, site] = await page.evaluate(() => ['main footer', '.site-footer'].map((q) => document.querySelector(q)!.getBoundingClientRect()));
  expect(own.bottom).toBeLessThanOrEqual(site.top);
});

test('靜態頁頁尾的 ? 打開快捷鍵說明', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有這顆');
  await open(page, '/gacha/');
  await page.locator('.sf-help').click();
  await expect(page.locator('.sh-help')).toBeVisible();
});

test.describe('沒有 JS', () => {
  test.use({ javaScriptEnabled: false });
  const nav = JSON.parse(readFileSync('src/data/site-nav.json', 'utf8')) as { groups: { items: { href: string }[] }[] };
  test('頁尾的連結直接打開, 每一頁都走得到; 按了沒反應的展開鈕、快捷鍵說明不出現', async ({ page }) => {
    for (const path of [...PAGES, '/about/', '/translations/', '/translations/nishina-1999/', '/live/full/', '/404.html']) {
      await page.goto(path);
      const links = page.locator('.site-footer .sf-col a');
      expect(await links.evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => e.getAttribute('href'))), path).toEqual(nav.groups.flatMap((g) => g.items.map((it) => it.href)));
      await links.last().scrollIntoViewIfNeeded();
      await expect(links.last(), path).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.sf-toggle'), path).toBeHidden();
      await expect(page.locator('.sf-help'), path).toBeHidden();
    }
    await page.locator('.sf-col a[href="/kwic/"]').click();
    await expect(page).toHaveURL(/\/kwic\/$/);
  });
});

test('從歌曲清單點進一首歌 (不重新載入): 頁尾照樣展開、收得起來', async ({ page }) => {
  await page.goto('/translations/');
  await page.evaluate(() => { (window as any).__same = true; });
  await page.locator('main a[href^="/translations/nishina-"]').first().click();
  await page.waitForURL('**/translations/nishina-*');
  const toggle = page.locator('.sf-toggle');
  await toggle.click();
  await expect(page.locator('.sf-more')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(page.locator('.sf-more')).toBeHidden();
  expect(await page.evaluate(() => (window as any).__same)).toBe(true);
});
