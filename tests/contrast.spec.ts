import { test, expect, type Page } from '@playwright/test';

// 對比: 影片卡角標 (LIVE / MV / 弾き語り…) 白字 10px、宇宙頁提示字, 都要 4.5:1 以上 (WCAG AA 小字)。
// 角標以前是半透明的亮色底 (琥珀色只有 2.2:1), 宇宙頁提示字 #5a6784 只有 3.5:1。

const lum = (rgb: number[]) => {
  const c = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const parse = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);

async function colors(page: Page, sel: string) {
  return page.$$eval(sel, els => els.map(el => { const cs = getComputedStyle(el); return { cls: el.className, fg: cs.color, bg: cs.backgroundColor }; }));
}

test('影片卡角標: 不透明底、白字對比 ≥ 4.5', async ({ page }) => {
  await page.goto('/translations/nishina-wawon/');
  const list = await colors(page, '.shelf-badge[class*="shelf-badge-"]');
  expect(list.length).toBeGreaterThan(0);
  for (const { cls, fg, bg } of list) {
    const b = parse(bg);
    expect(b[3] ?? 1, `${cls} 背景要不透明`).toBe(1);
    expect(ratio(parse(fg).slice(0, 3), b.slice(0, 3)), `${cls} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  }
});

test('宇宙頁提示字、返回連結對比 ≥ 4.5', async ({ page }) => {
  await page.goto('/galaxy/');
  const bg = parse(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).slice(0, 3);
  for (const sel of ['#hint', '#title a[href="/"]']) {
    const fg = parse(await page.locator(sel).evaluate(el => getComputedStyle(el).color)).slice(0, 3);
    expect(ratio(fg, bg), sel).toBeGreaterThanOrEqual(4.5);
  }
});

test('快捷鍵說明: 分組標題是 h2, 不跳層', async ({ page }) => {
  await page.goto('/about/', { waitUntil: 'load' });
  await expect.poll(async () => {
    await page.keyboard.press('?');
    return page.locator('dialog.sh-help[open]').count();
  }).toBe(1);
  const dlg = page.locator('dialog.sh-help');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('h3')).toHaveCount(0);
  expect(await dlg.locator('h2').count()).toBeGreaterThan(1);
});
