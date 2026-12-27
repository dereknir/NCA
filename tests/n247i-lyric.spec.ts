import { test, expect, type Page } from '@playwright/test';

// N247i 裡的一句歌詞 (待受畫面、撥 247 接通的時候): 日文下面是中文。
// 整句英文、擬聲詞的日文跟中文一模一樣, 只寫一次; 待受那句放在原本兩行的正中間。
const SAME = "It's a piece of cake", JA = '真白な雪', ZH = '純白的雪';

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem('rm-intro', '1');
      localStorage.setItem('n247i-mail', new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10));
    } catch { /* */ }
  });
});

// 每首歌都換成只有這一句, 拿起手機
async function pickUp(page: Page, ja: string, zh: string) {
  await page.route('**/n247i.json', async (route) => {
    const res = await route.fetch(), d = await res.json();
    for (const s of d.songs) s.lines = [{ ja, zh }];
    await route.fulfill({ response: res, json: d });
  });
  await page.goto('/');
  await page.locator('[data-k="phone"]').click({ force: true });
  await expect(page.locator('.rm-pick .n2')).toHaveClass(/is-open/);
  await expect(page.locator('.rm-pick .n2-np-lyric .ja')).toHaveText(ja);
}
// 手機裡排的位置 (offsetTop, 掀開的動畫不影響): 整塊、日文、中文各從哪裡開始、多高
const layout = (page: Page) => page.evaluate(() => {
  const at = (s: string) => { const e = document.querySelector<HTMLElement>(`.rm-pick .n2-np-lyric${s}`)!; return { top: e.offsetTop, h: e.offsetHeight }; };
  return { box: at(''), ja: at(' .ja'), zh: at(' .zh') };
});
// 用手機上的鍵撥 247 (にしな), 等到接通
async function call(page: Page) {
  for (const n of [2, 4, 7]) await page.locator('.rm-pick .n2-keys button').nth(n - 1).click();
  await page.locator('.rm-pick .n2-pad').click({ position: { x: 44, y: 44 } });
  await expect(page.locator('.rm-pick .n2-call')).toContainText('通話中');
}

test('日文、中文不一樣: 兩行都寫', async ({ page }) => {
  await pickUp(page, JA, ZH);
  await expect(page.locator('.rm-pick .n2-np-lyric')).toHaveText(JA + ZH);
  const { box, ja, zh } = await layout(page);
  expect([box.top, ja.top, zh.top]).toEqual([104, 0, ja.h]);
  expect(Math.abs(box.h - ja.h - zh.h), '兩行剛好是這一塊的高度').toBeLessThanOrEqual(1);
  await call(page);
  await expect(page.locator('.rm-pick .n2-call .ly')).toHaveText(new RegExp(`^「${JA}」${ZH}—「.+」$`));
});

test('日文、中文一模一樣: 只寫一次, 待受那句在兩行的正中間', async ({ page }) => {
  await pickUp(page, SAME, SAME);
  await expect(page.locator('.rm-pick .n2-np-lyric')).toHaveText(SAME);
  const { box, ja, zh } = await layout(page);
  expect(box.top).toBe(104);
  expect(box.h, '還是兩行的高度').toBe(38);
  expect(zh.h).toBe(0);
  expect(Math.abs(ja.top + ja.h / 2 - box.h / 2), '在正中間').toBeLessThanOrEqual(1);
  await call(page);
  await expect(page.locator('.rm-pick .n2-call .ly')).toHaveText(new RegExp(`^「${SAME}」—「.+」$`));
});
