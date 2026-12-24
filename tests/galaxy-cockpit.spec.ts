import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const nav = JSON.parse(readFileSync('src/data/site-nav.json', 'utf8')) as { groups: { items: { name: string; href: string }[] }[] };

// 選過操縦席的人 (localStorage 記著) 一進來就是操縦席模式。
// 之前 renderCockpit 在宣告雷達位置 (RX) 之前就拿它畫彗星青點 → TDZ 錯, rAF 迴圈斷掉, 切回星図天體也不動了。
test('銀河: 一進來就是操縦席也不丟錯, 切回星図天體照常公轉', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await context.route('**/*', (r) => (r.request().url().startsWith('http://127.0.0.1') ? r.continue() : r.abort('blockedbyclient')));
  await context.addInitScript(() => { try { localStorage.setItem('nishina-galaxy-mode', 'cockpit'); } catch (e) {} });
  await page.goto('/galaxy/');
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'cockpit');
  await page.waitForTimeout(1500);
  expect(errors).toEqual([]);

  await page.locator('#modeBtn').click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'map');
  const pos = () => page.locator('.body-cv').evaluateAll((els) => els.map((e) => (e as HTMLElement).style.left + ',' + (e as HTMLElement).style.top).join('|'));
  const a = await pos();
  await expect.poll(pos, { timeout: 5000 }).not.toBe(a);
  expect(errors).toEqual([]);
});

// 行星的名牌 = 它通往的那一頁, 寫法跟站上選單一樣 (年表不在選單裡, 用該頁自己的標題)。
test('銀河: 行星名牌跟選單的頁名一致', async ({ page }) => {
  await page.goto('/galaxy/');
  const names = new Map(nav.groups.flatMap((g) => g.items).map((i) => [i.href.replace(/\/$/, ''), i.name]));
  names.set('/live/timeline', '年表');
  const got = await page.evaluate('BODIES.filter(b => b.orbit).map(b => [ROUTES[b.id], b.page, b.lbl.textContent])') as string[][];
  expect(got).toHaveLength(8);
  for (const [href, pageName, label] of got) {
    expect(pageName, href).toBe(names.get(href.replace(/\/$/, '')));
    expect(label, href).toBe(pageName);
  }
});

for (const [w, h] of [[390, 844], [360, 740]]) {
  test(`銀河 ${w}×${h}: 標題不壓太陽、名牌不出畫面, 操縦席的儀表排成一列`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/galaxy/');
    await page.waitForFunction(() => document.querySelectorAll('.plabel.side').length === 8);
    const box = (sel: string) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
    const title = await box('#title');
    // 太陽的畫布含日冕, 圓盤是 SUN_R 那一圈
    const sunTop = await page.evaluate('SUNY - SUN_R * BODIES[0].scale * SUNK') as number;
    expect(sunTop).toBeGreaterThanOrEqual(title.b);
    const hud = await box('#hud');
    const rows = await page.locator('.plabel.side').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }));
    for (let i = 0; i < rows.length; i++) {
      expect(rows[i].r, `名牌 ${i} 右緣`).toBeLessThanOrEqual(w);
      expect(rows[i].b, `名牌 ${i} 不壓探索數`).toBeLessThanOrEqual(hud.t);
      if (i) expect(rows[i].t, `名牌 ${i} 不疊上一個`).toBeGreaterThanOrEqual(rows[i - 1].b);
    }
    await page.locator('#modeBtn').click();
    await expect(page.locator('body')).toHaveAttribute('data-mode', 'cockpit');
    const con = await box('#console');
    expect(con.b - con.t).toBeLessThanOrEqual(44);          // 一列
    expect(con.l).toBeGreaterThanOrEqual(0);
    expect(con.r).toBeLessThanOrEqual(w);
    await expect(page.locator('#hud')).toBeHidden();
    const radarBottom = await page.evaluate(() => innerHeight - 64);   // 手機雷達: 圓心 VH-64-44, 半徑 44
    expect(radarBottom).toBeLessThanOrEqual(con.t);
  });
}
