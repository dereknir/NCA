import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// 歌詞宇宙: 意象的岩心用滑鼠和鍵盤都打得開, 採樣箱一次打開一格, 網絡圖的字不疊在一起。
// 網絡圖的拖曳在 d3-pages.spec.ts, 鍵盤在 keyboard-maps.spec.ts, 手機的側欄在 lyric-universe-mobile.spec.ts。

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.context().route('**/*', (route) => {
    const u = route.request().url();
    return u.startsWith('http://127.0.0.1') ? route.continue() : route.abort('blockedbyclient');
  });
  await page.goto('/lyric-universe/');
  await expect.poll(() => page.locator('#net circle[role="button"]').count()).toBeGreaterThan(5);
  return errors;
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('歌詞宇宙: 每一種意象念得出總計和每張專輯的數字', async ({ page }) => {
  const errors = await open(page);
  const all = await page.locator('#im .key button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const albums = await page.locator('.core .alb-head b').allTextContents();
  expect(all.length).toBeGreaterThan(5);
  expect(all.filter((t) => !/總計 \d+ 次。每 100 行：/.test(t) || !albums.every((a) => t.includes(a)))).toEqual([]);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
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
test('歌詞宇宙: 開著之後變窄, 不會左右捲動', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  const errors = await open(page);
  const pick = page.locator('.key button[data-k="夜"]');
  await pick.click();
  for (const [width, height] of [[320, 568], [412, 915], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([width, width]);
    await expect(pick).toHaveAttribute('aria-expanded', 'true');
  }
  expect(errors).toEqual([]);
});

// 像素大小跟著頁首的月面換 (電腦、平板、手機三種): 視窗拉到另一種寬度之後, 每張圖跟直接用那個寬度開的一樣
test('歌詞宇宙: 視窗變寬變窄, 像素大小跟著換, 選到的東西和焦點都留著', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', '拉視窗只有電腦會');
  const errors = await open(page);
  await page.locator('#s-color').click();
  await page.locator('#drawer .swatch').nth(2).click();
  await page.locator('#drawer .swatch').nth(2).focus();
  const drawn = (p: Page) => p.evaluate(() => [...document.querySelectorAll<HTMLCanvasElement>('main canvas')].map((c) => [c.width, c.height, c.clientWidth, c.toDataURL()].join(' ')));
  const seen = new Set<string>();
  for (const width of [1638, 900, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const fresh = await context.newPage();
    await fresh.setViewportSize({ width, height: 800 });
    await open(fresh);
    await fresh.locator('#s-color').click();
    const want = await drawn(fresh);
    expect(want.length).toBeGreaterThan(8);
    await expect.poll(async () => (await drawn(page)).filter((c, i) => c !== want[i]).length, { message: `${width}` }).toBe(0);
    seen.add(await page.evaluate(() => document.documentElement.style.getPropertyValue('--dot')));
    await fresh.close();
    await expect(page.locator('#drawer .swatch').nth(2)).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => [...document.querySelectorAll('#drawer .swatch')].indexOf(document.activeElement!))).toBe(2);   // 另一頁開過, 這頁不在前景, toBeFocused 不算
  }
  expect(seen.size).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});

// 這頁的段落捲到才出現, 那條樣式以前也管到說明視窗 (?), 打開是空的
test('歌詞宇宙: 說明視窗看得到字; 不要動畫的人段落直接在', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const faint = (sel: string) => page.locator(sel).evaluateAll((els) => els.filter((e) => getComputedStyle(e).opacity !== '1').length);
  expect(await page.locator('main section').count()).toBe(3);
  expect(await faint('main section')).toBe(0);
  await page.keyboard.press('?');
  await expect(page.locator('dialog.sh-help section').first()).toBeVisible();
  expect(await faint('dialog.sh-help section')).toBe(0);
});

// ---- 數字: 直接從歌詞原文用字面再數一次, 跟頁面上的對 ----
type Line = { index: number; ja?: string };
const songs: { id: string; lines: Line[] }[] = JSON.parse(readFileSync('data/lyrics.json', 'utf8')).songs
  .filter((s: any) => s.artist === 'にしな' && !s.instrumental && !s.exclude_from_lyric_analysis)
  .map((s: any) => ({ id: s.id, lines: s.lyric_lines.filter((l: Line) => l.ja) }));
const pageData = (page: Page) => page.evaluate(() => JSON.parse(document.getElementById('page-data')!.textContent!));

test('歌詞宇宙: 羈絆榜的次數, 同一行只算一次', async ({ page }) => {
  await open(page);
  // 副歌重複的行只留一次, 同一行算一次、相鄰兩行算一次
  const together = (a: RegExp, b: RegExp) => songs.reduce((n, s) => {
    const rows = [...new Set(s.lines.map((l) => l.ja!.normalize('NFKC').replace(/\s/g, '')))];
    return n + rows.reduce((m, x, i) => {
      const y = rows[i + 1] ?? '';
      return m + Number(a.test(x) && b.test(x)) + Number((a.test(x) && b.test(y)) || (b.test(x) && a.test(y)));
    }, 0);
  }, 0);
  let seen = 0;   // 歌詞更新之後榜上的詞會換, 不在榜上的就跳過
  for (const [a, b, ra, rb] of [['悲しみ', '愛しい', /悲しみ/, /愛し/], ['変わる', '甘い', /変わ/, /甘/], ['泣く', '笑う', /泣/, /笑/]] as const) {
    const row = page.locator('#bond-list li').filter({ hasText: a }).filter({ hasText: b });
    if (!await row.count()) continue;
    seen++;
    await expect(row.locator('.stat'), `${a} × ${b}`).toHaveText(`${together(ra, rb)} 次`);
  }
  expect(seen).toBeGreaterThan(0);
});

test('歌詞宇宙: 寫「夜更」的歌也在深夜那一格', async ({ page }) => {
  await open(page);
  const late = (await pageData(page)).times.find((t: any) => t.label === '深夜').refs.map((r: any) => r.song);
  const want = songs.filter((s) => s.lines.some((l) => /深夜|夜中|夜更|終電/.test(l.ja!))).map((s) => s.id);
  expect(want.filter((id) => !late.includes(id))).toEqual([]);
});

test('歌詞宇宙: 味道的詞一種都沒漏', async ({ page }) => {
  await open(page);
  await page.locator('#s-food').click();
  const count = (re: RegExp) => songs.reduce((n, s) => n + s.lines.reduce((m, l) => m + (l.ja!.match(re) ?? []).length, 0), 0);
  const said = page.locator('#drawer .sub');
  for (const [word, re] of [['酸っぱい', /酸っぱ/g], ['しょっぱい', /しょっぱ/g], ['苦い', /苦[いくか]/g], ['辛い', /辛[いくか]/g]] as const) {
    const n = count(re);
    if (n) await expect(said).toContainText(`${word}（${n} 次）`);
    else await expect(said).not.toContainText(word);
  }
});

test('歌詞宇宙: 每 100 行的數字只四捨五入一次', async ({ page }) => {
  await open(page);
  const d = await pageData(page);
  const lines = Object.fromEntries(d.fingerprints.map((f: any) => [f.album, f.lines]));
  for (const g of d.imagery) {
    const label = await page.locator(`.key button[data-k="${g.group}"]`).getAttribute('aria-label');
    const want = g.perAlbum.map((p: any) => `${p.album} ${((p.count / lines[p.album]) * 100).toFixed(1).replace('.0', '')}`).join('、');
    expect(label).toContain(`每 100 行：${want}`);
  }
});

test('歌詞宇宙: 窄手機的採樣箱, 預覽圖不被切掉、不壓到名字', async ({ page }) => {
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    await open(page);
    const bad = await page.evaluate(() => [...document.querySelectorAll('#box .slot')].flatMap((s) => {
      const q = s.getBoundingClientRect(), name = s.lastElementChild!.getBoundingClientRect();
      return [...s.querySelectorAll('.sp canvas, .sp .mini, .sp .tags span')].map((e) => e.getBoundingClientRect())
        .filter((r) => r.width && (r.left < q.left || r.right > q.right || r.top < q.top || r.bottom > name.top + 4)).map(() => s.id);
    }));
    expect(bad, `${width}`).toEqual([]);
  }
});

test('歌詞宇宙: 管子旁邊的字不念, 名單的按鈕已經念過', async ({ page }) => {
  await open(page);
  expect(await page.locator('#s-imagery').ariaSnapshot()).not.toContain('天上');
});

test('歌詞宇宙: 再短的歌, 織紋也有 24px 可以點', async ({ page }) => {
  await open(page);
  await page.locator('#s-weave').click();
  const small = await page.locator('#drawer .weaves button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width < 24 || r.height < 24).length);
  expect(small).toBe(0);
});
