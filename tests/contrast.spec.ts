import { test, expect, type Page } from '@playwright/test';

// 對比: 影片卡角標 (LIVE / MV / 弾き語り…) 白字 10px、宇宙選單的字, 都要 4.5:1 以上 (WCAG AA 小字)。
// 角標以前是半透明的亮色底 (琥珀色只有 2.2:1)。

const lum = (rgb: number[]) => {
  const c = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const parse = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);

async function colors(page: Page, sel: string) {
  return page.$$eval(sel, els => els.map(el => { const cs = getComputedStyle(el); return { cls: el.className, fg: cs.color, bg: cs.backgroundColor }; }));
}

test('影片卡角標: 五種都是不透明底、白字對比 ≥ 4.5', async ({ page }) => {
  // わをん 有 live / mv / acoustic / other, 青嵐遊泳 有 tft
  const list = [];
  for (const url of ['/translations/nishina-wawon/', '/translations/nishina-seiran-yuuei/']) {
    await page.goto(url);
    list.push(...await colors(page, '.shelf-badge[class*="shelf-badge-"]'));
  }
  const seen = new Set(list.flatMap(({ cls }) => cls.split(/\s+/)).filter(c => c.startsWith('shelf-badge-')));
  expect([...seen].sort()).toEqual(['shelf-badge-acoustic', 'shelf-badge-live', 'shelf-badge-mv', 'shelf-badge-other', 'shelf-badge-tft']);
  for (const { cls, fg, bg } of list) {
    const b = parse(bg);
    expect(b[3] ?? 1, `${cls} 背景要不透明`).toBe(1);
    expect(ratio(parse(fg).slice(0, 3), b.slice(0, 3)), `${cls} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  }
});

test('宇宙選單的字對比 ≥ 4.5', async ({ page }) => {
  await page.route('**/live/events.json', (r) => r.fulfill({ json: [{ d: '2024-05-01', n: '甲', s: '' }, { d: '2028-05-04', n: '乙', s: '' }] }));
  await page.clock.setFixedTime(new Date('2028-05-01T03:00:00Z'));
  await page.goto('/live/');
  await page.locator('.sh-corner-uni').click();
  await expect(page.locator('.uv-flare > span')).toBeVisible();
  const bg = parse(await page.evaluate(() => getComputedStyle(document.getElementById('universe')!).backgroundColor)).slice(0, 3);
  for (const sel of ['.uv-at[data-id=earth]', '.uv-at.here', '.uv-sub > a', '.uv-comet > a', '.uv-flare']) {
    const fg = parse(await page.locator(sel).first().evaluate(el => getComputedStyle(el).color)).slice(0, 3);
    expect(ratio(fg, bg), sel).toBeGreaterThanOrEqual(4.5);
  }
});

for (const url of ['/about/', '/translations/nishina-wawon/']) {
  // 歌詞頁多一組這頁自己的鍵 (B / R / H…), 那組標題也要是 h2
  test(`快捷鍵說明: 分組標題是 h2, 不跳層 (${url})`, async ({ page }) => {
    await page.goto(url, { waitUntil: 'load' });
    await expect.poll(async () => {
      await page.keyboard.press('?');
      return page.locator('dialog.sh-help[open]').count();
    }).toBe(1);
    const dlg = page.locator('dialog.sh-help');
    await expect(dlg.locator('h3')).toHaveCount(0);
    expect(await dlg.locator('h2').count()).toBeGreaterThan(1);
    if (url.startsWith('/translations/')) await expect(dlg.locator('section.pg h2')).toHaveCount(1);
  });
}

// 歌詞頁舞台 YouTube 出錯時的「到 YouTube 觀看」按鈕: 底色是這一頁的行星色, 字是深色。
// 行星色每一組不一樣, 舞台裡也有半透明的底, 所以把每一層半透明背景由下往上一層一層疊起來,
// 算出真正看到的底色, 不能只看第一個不透明的祖先。
// pseudo 給 '::after' 之類的: 最上面那層用偽元素自己的底色跟字色, 再往下疊元素本身跟祖先
async function composited(page: Page, sel: string, pseudo: string | null = null) {
  return page.locator(sel).first().evaluate((el, pseudo) => {
    const parse = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const styles = [getComputedStyle(el, pseudo)];
    for (let n: Element | null = pseudo ? el : el.parentElement; n; n = n.parentElement) styles.push(getComputedStyle(n));
    const layers: number[][] = [];
    for (const cs of styles) {
      const b = parse(cs.backgroundColor);
      const a = b[3] ?? 1;
      if (a > 0) layers.push([b[0], b[1], b[2], a]);
      if (a === 1) break;
    }
    let bg = [255, 255, 255];   // 一路都沒有不透明的就當白底 (畫布預設)
    for (const [r, g, b, a] of layers.reverse()) bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
    return { fg: parse(styles[0].color).slice(0, 3), bg };
  }, pseudo);
}

test('歌詞頁 YouTube 錯誤框: 「到 YouTube 觀看」的字對比 ≥ 4.5 (平常 + 滑過)', async ({ page }) => {
  // iframe_api 直接斷線 → 舞台出錯誤框; 其他外站回空的
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r =>
    r.request().url().startsWith('https://www.youtube.com/iframe_api') ? r.abort('failed') : r.fulfill({ status: 404, body: '' }));
  await page.goto('/translations/nishina-1999/', { waitUntil: 'load' });
  await page.locator('[data-video-id]').first().click();
  const link = page.locator('.stage-error-link');
  await expect(link).toBeVisible();
  await page.mouse.move(0, 0);
  const idle = await composited(page, '.stage-error-link');
  expect(ratio(idle.fg, idle.bg), `平常 ${idle.fg} on ${idle.bg.map(Math.round)}`).toBeGreaterThanOrEqual(4.5);
  await link.hover();
  const key = (c: { bg: number[] }) => c.bg.map(Math.round).join();
  await expect.poll(async () => key(await composited(page, '.stage-error-link'))).not.toBe(key(idle));
  const hover = await composited(page, '.stage-error-link');
  expect(ratio(hover.fg, hover.bg), `滑過 ${hover.fg} on ${hover.bg.map(Math.round)}`).toBeGreaterThanOrEqual(4.5);
});

// 舞台其他有底色的地方: 選中的分頁、「回到目前句」、縮圖的 ▶。
// 舞台打開時整個淡入, 要等動畫跑完再量, 不然量到的是半路的顏色。
async function openStageQuiet(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.fulfill({ status: 404, body: '' }));
  await page.goto('/translations/nishina-1999/', { waitUntil: 'load' });
  await page.locator('[data-video-id]').first().click();
  await expect(page.locator('.stage-tab.active')).toBeVisible();
  await page.mouse.move(0, 0);
}
const settled = (page: Page, sel: string) =>
  expect.poll(() => page.locator(sel).first().evaluate(el => document.getAnimations().filter(a => {
    const t = (a.effect as KeyframeEffect | null)?.target;
    return a.playState === 'running' && t?.contains(el);   // 自己或祖先 (例如整個舞台淡入) 還在動
  }).length)).toBe(0);
const aa = (c: { fg: number[]; bg: number[] }, what: string) =>
  expect(ratio(c.fg, c.bg), `${what} ${c.fg} on ${c.bg.map(Math.round)}`).toBeGreaterThanOrEqual(4.5);

test('舞台選中的分頁: 字對比 ≥ 4.5 (平常 + 滑過)', async ({ page }) => {
  await openStageQuiet(page);
  await settled(page, '.stage-tab.active');
  aa(await composited(page, '.stage-tab.active'), '選中分頁');
  await page.locator('.stage-tab.active').hover();
  await settled(page, '.stage-tab.active');
  aa(await composited(page, '.stage-tab.active'), '選中分頁滑過');
});

test('舞台「回到目前句」按鈕: 字對比 ≥ 4.5', async ({ page }) => {
  await openStageQuiet(page);
  const btn = page.locator('.stage-followback');
  // 在歌詞欄自己滾一下 = 不跟了, 按鈕才會出來
  await page.locator('.stage-lyrics').hover();
  await expect.poll(async () => { await page.mouse.wheel(0, 400); return btn.isVisible(); }).toBe(true);
  aa(await composited(page, '.stage-followback'), '回到目前句');
  await btn.hover();
  aa(await composited(page, '.stage-followback'), '回到目前句滑過');
});

test('舞台縮圖正在播的 ▶ 角標: 對比 ≥ 4.5', async ({ page }) => {
  await openStageQuiet(page);
  await expect(page.locator('.stage-thumb.playing')).toHaveCount(1);
  aa(await composited(page, '.stage-thumb.playing', '::after'), '▶ 角標');
});

test('admin 刪除鈕: 白字對比 ≥ 4.5 (平常 + 滑過)', async ({ page }) => {
  await page.goto('/admin/', { waitUntil: 'load' });
  // 沒登入看不到編輯畫面, 直接把那幾層的 hidden 拿掉來量顏色就好
  await page.evaluate(() => document.querySelectorAll('#admin-panel, #editor-view, #delete-btn').forEach(e => e.classList.remove('hidden')));
  const del = page.locator('#delete-btn');
  await expect(del).toBeVisible();
  await page.mouse.move(0, 0);
  const idle = await composited(page, '#delete-btn');
  aa(idle, '刪除鈕');
  await del.hover();
  const key = (c: { bg: number[] }) => c.bg.map(Math.round).join();
  await expect.poll(async () => key(await composited(page, '#delete-btn'))).not.toBe(key(idle));
  aa(await composited(page, '#delete-btn'), '刪除鈕滑過');
});
