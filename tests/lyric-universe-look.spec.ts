import { test, expect, type Page } from '@playwright/test';

// 歌詞宇宙: 意象的三種看法 (岩心、小圖示、月面的坑) 是同一份數字, 採樣箱一次打開一格, 網絡圖的字不疊在一起。
// 網絡圖的拖曳在 d3-pages.spec.ts, 鍵盤在 keyboard-maps.spec.ts, 手機的側欄在 lyric-universe-mobile.spec.ts。

async function open(page: Page, query = '') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.context().route('**/*', (route) => {
    const u = route.request().url();
    return u.startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient');
  });
  await page.goto('/lyric-universe/' + query);
  await expect.poll(() => page.locator('#net circle[role="button"]').count()).toBeGreaterThan(5);
  return errors;
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('歌詞宇宙: 三種看法念出來的數字一樣', async ({ page }) => {
  const read: string[][] = [];
  for (const [query, row] of [['', '.key button'], ['?look=icons', '.row'], ['?look=crater', '.row']]) {
    const errors = await open(page, query);
    const all = await page.locator(`#im ${row}`).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    expect(all.length).toBeGreaterThan(5);
    expect(all.every((t) => /總計 \d+ 次。每 100 行：/.test(t))).toBe(true);
    read.push(all.sort());
    expect(await sideways(page), query).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  }
  expect(read[1]).toEqual(read[0]);
  expect(read[2]).toEqual(read[0]);
});

test('歌詞宇宙: 岩心用鍵盤選一種意象, 四管各出現一個數字和例句, 再按一次收起', async ({ page }) => {
  const errors = await open(page);
  const b = page.locator('.key button').first();
  await b.focus();
  await page.keyboard.press('Enter');
  await expect(b).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.tubes i.n')).toHaveCount(await page.locator('.core .alb-head > div').count());
  await expect(page.locator('#im-refs .refline').first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(b).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#im-refs')).toBeHidden();
  expect(errors).toEqual([]);
});

test('歌詞宇宙: 直接點岩心的一層也打得開', async ({ page }) => {
  await open(page);
  const can = page.locator('.tubes canvas');
  await can.scrollIntoViewIfNeeded();
  // 找最左邊那一管: 第一個從上到下畫滿一大段的直行, 再往右一點, 點在中間
  const at = await can.evaluate((c: HTMLCanvasElement) => {
    const a = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    for (let x = 0; x < c.width; x++) {
      const ys = [...Array(c.height).keys()].filter((y) => a[(y * c.width + x) * 4 + 3]);
      if (ys.length > c.height / 3) return { x: ((x + 6) / c.width) * c.clientWidth, y: ((ys[0] + ys[ys.length - 1]) / 2 / c.height) * c.clientHeight };
    }
    throw new Error('找不到管子');
  });
  await can.click({ position: at });
  await expect(page.locator('.key button[aria-expanded="true"]')).toHaveCount(1);
  await expect(page.locator('#im-refs .refline').first()).toBeVisible();
});

test('歌詞宇宙: 採樣箱一次打開一格, 接在那一排下面, Esc 收起、焦點回到那一格', async ({ page }) => {
  const errors = await open(page);
  const slots = page.locator('#box .slot'), drawer = page.locator('#drawer');
  await expect(drawer).toBeHidden();
  for (let i = 0; i < await slots.count(); i++) {
    await slots.nth(i).click();
    await expect(page.locator('#box .slot[aria-expanded="true"]')).toHaveCount(1);
    await expect(slots.nth(i)).toHaveAttribute('aria-expanded', 'true');
    await expect(drawer).toBeVisible();
    const s = (await slots.nth(i).boundingBox())!, d = (await drawer.boundingBox())!;
    expect(d.y - (s.y + s.height)).toBeGreaterThanOrEqual(0);
    expect(d.y - (s.y + s.height)).toBeLessThan(16);
    expect(await sideways(page), `第 ${i + 1} 格`).toBeLessThanOrEqual(0);
  }
  await drawer.evaluate((el) => { el.tabIndex = -1; (el as HTMLElement).focus(); });
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.classList.contains('slot'))).toBe(true);
  expect(errors).toEqual([]);
});

test('歌詞宇宙: 窗、食物、織紋點了換成那首歌', async ({ page }) => {
  await open(page);
  for (const [slot, item] of [['#s-day', '.win button'], ['#s-food', '.food'], ['#s-weave', '.weaves button']]) {
    await page.locator(slot).click();
    const last = page.locator(`#drawer ${item}`).last();
    await last.click();
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#drawer [aria-pressed="true"]')).toHaveCount(1);
    await expect(page.locator('#drawer .pick a').first()).toHaveAttribute('href', /^\/translations\/.+\/$/);
  }
});

test('歌詞宇宙: 網絡圖每個詞都有連到別的詞, 字不疊在一起、不壓到星球、不超出框', async ({ page }) => {
  await open(page);
  const bad = await page.evaluate(() => {
    const net = JSON.parse(document.getElementById('page-data')!.textContent!).network;
    const linked = new Set(net.links.flatMap((l: any) => [l.source, l.target]));
    const out: string[] = net.nodes.filter((n: any) => !linked.has(n.id)).map((n: any) => `${n.id} 沒有連到別的詞`);
    const box = document.getElementById('net')!.getBoundingClientRect();
    const words = [...document.querySelectorAll('#net text')].map((t) => ({ id: t.textContent!, r: t.getBoundingClientRect() }));
    const balls = [...document.querySelectorAll('#net circle')].map((c) => ({ id: c.getAttribute('data-name')!, r: c.getBoundingClientRect() }));
    const hit = (a: DOMRect, b: DOMRect, m: number) => a.left < b.right - m && b.left < a.right - m && a.top < b.bottom - m && b.top < a.bottom - m;
    words.forEach((w, i) => {
      if (w.r.left < box.left || w.r.right > box.right || w.r.bottom > box.bottom) out.push(`${w.id} 超出框`);
      for (const v of words.slice(i + 1)) if (hit(w.r, v.r, 1)) out.push(`${w.id} 和 ${v.id} 的字疊在一起`);
      for (const c of balls) if (c.id !== w.id && hit(w.r, c.r, 4)) out.push(`${w.id} 壓到 ${c.id} 的星球`);
    });
    return out;
  });
  expect(bad).toEqual([]);
});

// 手機由橫轉直: 圖照新的寬度重畫, 不會撐出左右捲動, 選的那一種還在
for (const look of ['', '?look=icons', '?look=crater']) test(`歌詞宇宙${look}: 開著之後變窄, 不會左右捲動`, async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto('/lyric-universe/' + look);
  await expect(page.locator('#box .slot')).toHaveCount(6);
  const pick = page.locator('.key button[data-k="夜"]');
  if (!look) await pick.click();
  for (const [width, height] of [[320, 568], [412, 915], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([width, width]);
    if (!look) await expect(pick).toHaveAttribute('aria-expanded', 'true');
  }
});
