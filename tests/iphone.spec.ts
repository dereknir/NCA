import { test, expect, type Page } from '@playwright/test';
import { globSync, readFileSync } from 'node:fs';

// iPhone (Safari) 才有的毛病, 照樣式一頁一頁量: 測試用的瀏覽器不會真的放大、沒有橡皮筋。
// 頁面從 dist/ 列出來, 加新頁不用回來改; 同一個版型的 (每首歌、每個標籤) 看一頁就好。

const PAGES = [...new Map(globSync('dist/**/{index,404}.html').sort()
  .filter(f => !/^dist.(annotate|admin|galaxy)\b/.test(f) && !/http-equiv="refresh"/.test(readFileSync(f, 'utf8')))   // 標注工具不是給訪客的; 搬走的頁 (含 galaxy) 只會轉址
  .map(f => f.replaceAll('\\', '/').slice(4).replace(/index\.html$/, ''))
  .map(p => [p.replace(/nishina-[^/]+/, '*').replace(/tags\/[^/]+/, 'tags/*'), p])).values()];

test.use({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '大小是上面寫死的, 跑一次就好');
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.fulfill({ status: 204, body: '' }));
});

/** 連點兩下會放大整頁的按鈕: 真正的 touch-action 要連外層一起算 (WebKit StyleAdjuster 的 computeUsedTouchAction) */
const zooming = (page: Page, scope = 'body') => page.evaluate(scope => {
  const used = (e: Element | null): string => {
    if (!e) return 'auto';
    const s = getComputedStyle(e), own = s.touchAction, out = /auto|scroll/.test(s.overflowX + s.overflowY) ? 'auto' : used(e.parentElement);
    if (own === 'auto') return out;
    if (own === 'none' || out === 'none') return 'none';
    if (out === 'auto' || out === 'manipulation') return own;
    if (own === 'manipulation') return out;
    return own.split(' ').filter(x => out.split(' ').includes(x)).join(' ') || 'none';
  };
  return [...new Set([...document.querySelectorAll(`${scope} :is(button, summary, label, select, [role=button])`)]
    .filter(e => !e.closest('.wv, .sr-vp, .sr-box') && !['none', 'manipulation'].includes(used(e)))   // 按住拖的地方直的要捲頁, 只能是 pan-y: 歌曲頁的波形、收納房間的房間和箱子
    .map(e => `${e.tagName.toLowerCase()}#${e.id}.${e.getAttribute('class')}: ${used(e)}`))];
}, scope);

test('列得到每一種頁面', () => { expect(PAGES.length).toBeGreaterThan(21); });

for (const path of PAGES) {
  test(`iPhone ${path}`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'load' });
    await expect.soft(page.locator('body')).toBeVisible();
    expect.soft(await zooming(page), '連點兩下會放大整頁').toEqual([]);
    const r = await page.evaluate(() => {
      const name = (e: Element) => `${e.tagName.toLowerCase()}#${e.id}`, sheets = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } });
      const stuck: string[] = [];
      const walk = (rules: Iterable<CSSRule>) => { for (const x of rules) {
        if (x instanceof CSSMediaRule && /hover: ?hover/.test(x.conditionText)) continue;
        if (x instanceof CSSStyleRule && /:hover/.test(x.selectorText) && /\[aria-pressed|button\.on\b/.test(x.selectorText)) stuck.push(x.selectorText);
        if ('cssRules' in x) walk((x as CSSGroupingRule).cssRules);
      } };
      walk(sheets);
      return {
        small: [...document.querySelectorAll<HTMLInputElement>('input, textarea, select')].filter(e => !/checkbox|radio|range|hidden/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16).map(name),
        big: [...document.querySelectorAll('canvas')].filter(c => c.width * c.height > 4096 * 4096).map(c => `${name(c)} ${c.width}x${c.height}`),
        refresh: document.scrollingElement!.scrollHeight <= innerHeight && getComputedStyle(document.documentElement).overscrollBehaviorY === 'auto',
        stuck,
      };
    });
    expect.soft(r.small, '字小於 16px, 點了整頁會放大').toEqual([]);
    expect.soft(r.big, 'iOS 17 以前一張畫布最大 4096×4096').toEqual([]);
    expect.soft(r.refresh, '整頁不捲, 往下拖會變成重新整理').toBe(false);
    expect.soft(r.stuck, '觸控點過會一直算 :hover: 關掉了還像開著').toEqual([]);
  });
}

test('宇宙選單的按鈕連點不放大', async ({ page }) => {
  await page.goto('/');
  await page.locator('.rm-hs[data-k=telescope]').click();
  await expect(page.locator('.uv-x')).toBeVisible();
  expect(await zooming(page, '#universe')).toEqual([]);
});

test('場次的章: 蓋了再取消, 跟沒蓋過一樣', async ({ page }) => {
  await page.goto('/live/concerts/');
  const b = page.locator('.stbtn').first(), look = () => b.evaluate(e => { const s = getComputedStyle(e); return [e.textContent, s.color, s.borderTopColor]; });
  const was = await look();
  await b.tap(); await expect.poll(look).not.toEqual(was);
  await b.tap(); await page.waitForTimeout(300);   // 一直算 :hover 的樣子要等一下才會上去
  expect(await b.evaluate(e => e.matches(':hover'))).toBe(true);
  expect(await look()).toEqual(was);
});

test('Safari 只認 -webkit-user-select', () => {
  const bad = globSync('dist/**/*.{css,html}').filter(f => !/^dist.(annotate|admin)\b/.test(f)).flatMap(f => readFileSync(f, 'utf8').split('}')
    .filter(rule => /[{;\s]user-select:/.test(rule) && !rule.includes('-webkit-user-select:')).map(rule => `${f}: ${rule.slice(-120)}`));
  expect(bad).toEqual([]);
});
