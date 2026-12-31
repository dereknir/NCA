import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 年表的「下一場」、足跡的「即將演出」、宇宙選單的彗星要指同一場: 只公告日期範圍的取第一天,
// 還沒登記站點的公演看售票資料。期望值從 events.json 算, 排程更新資料之後照樣成立。
type Ev = { d: string; n: string; t?: string };
const pool: Ev[] = JSON.parse(readFileSync('public/live/events.json', 'utf8'));
const news: Array<{ title: string; live_type?: string; url: string }> = JSON.parse(readFileSync('live/data/nishina_news_classified.json', 'utf8'));

async function openAt(page: Page, day: string, path: string) {
  await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
  await page.goto(path);
}

for (const day of ['2026-12-25', '2026-12-28', '2026-12-31', '2027-02-21', '2027-02-22']) {
  test(`下一場三頁一致 (${day})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', '跟寬度無關, 桌機跑一次');
    const next = pool.filter((e) => e.d >= day).sort((a, b) => a.d.localeCompare(b.d))[0];
    test.skip(!next, '資料裡沒有這天以後的場次');
    await openAt(page, day, '/live/timeline/');
    await expect(page.locator('#next')).toContainText(`・${next.d.slice(5).replace('-', '/')}・`);
    await openAt(page, day, '/live/footprint/');
    const first = page.locator('#sideList .sgh', { hasText: '即將演出' }).locator('+ .ev .d');
    const [y, m, d] = (await first.innerText()).match(/\d+/g)!.map((n) => n.padStart(2, '0'));
    expect(`${y}-${m}-${d}`).toBe(next.d);
    await page.locator('.sh-corner-uni').click();
    const days = Math.round((Date.parse(next.d) - Date.parse(day)) / 864e5);
    await expect(page.locator('.uv-comet > div')).toContainText(`下一場　${days ? `${days} 天後` : '今天'}　${next.n}　`);
  });
}

test('年表: 公演的日期是演出日, 不是公告日; 新到舊沒有排錯', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '跟寬度無關, 桌機跑一次');
  await page.goto('/live/timeline/');
  const rows = await page.locator('#tl .item').evaluateAll((els) => els.map((el) => ({
    day: el.querySelector('.d')!.textContent!.slice(0, 10).replace(/\./g, '-'),
    url: el.querySelector<HTMLAnchorElement>('.t a')!.href,
  })));
  const days = rows.map((r) => r.day).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  expect(days).toEqual([...days].sort().reverse());
  // 站點還沒登記、但售票資料有日期的公演: 年表的日期就是第一場
  for (const n of news.filter((x) => x.live_type === 'ONEMAN')) {
    const name = n.title.replace(/^(【[^】]*】\s*)+/, '').replace(/\s*※.*$/, '');
    const show = pool.filter((e) => e.n === name).sort((a, b) => a.d.localeCompare(b.d))[0];
    if (show) expect(rows.find((r) => r.url === n.url)?.day, name).toBe(show.d);
  }
});

test('只公告日期範圍的場次不算進宇宙選單的「N 年前的今天」', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '跟寬度無關, 桌機跑一次');
  await page.route('**/live/events.json', (r) => r.fulfill({ json: [
    { d: '2026-02-20', n: '日期未定', s: '', t: '2026.2.20–21（擇一）' }, { d: '2028-05-01', n: '下一場', s: '' }] }));
  await openAt(page, '2027-02-20', '/live/');
  await page.locator('.sh-corner-uni').click();
  await expect(page.locator('.uv-comet')).toBeVisible();
  await expect(page.locator('.uv-star')).toHaveCount(0);
});

test('還沒定哪一天的場次加入行事曆: 放在第一天, 名稱帶著公告的寫法, 年表、出演足跡和宇宙選單一樣', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '跟寬度無關, 桌機跑一次');
  const open = pool.filter((e) => e.t);
  test.skip(!open.length, '資料裡沒有只公告日期範圍的場次');
  const summary = async (click: () => Promise<void>) => {
    const [file] = await Promise.all([page.waitForEvent('download'), click()]);
    return readFileSync((await file.path())!, 'utf8').match(/^SUMMARY:(.*)$/m)![1].trim();
  };
  for (const e of open) {
    await openAt(page, new Date(Date.parse(e.d) - 864e5).toISOString().slice(0, 10), '/live/timeline/');
    const mark = `${e.n} ${e.t}`.replace(/[,;\\]/g, ' ');
    expect(await summary(() => page.locator('#next .ics').click())).toContain(mark);
    expect(await summary(() => page.locator(`#tl .item:has(a[href="${(e as { u?: string }).u}"]) .ics`).click())).toContain(mark);
    await page.locator('.sh-corner-uni').click();
    await page.locator('.uv-comet .uv-sign').hover();   // 滑到彗星, 月曆才出現
    expect(await summary(() => page.locator('.uv-cal').click())).toBe(mark);
    await page.goto('/live/footprint/');
    expect(await summary(() => page.locator(`#sideList .icsb[data-u="${(e as { u?: string }).u}"]`).click())).toBe(mark);
  }
});

test('同一場不管從哪裡加入行事曆都是同一個 UID (再加一次是更新), 不同場不會一樣; 帶著 UTC 的時間戳記', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '跟寬度無關, 桌機跑一次');
  const seen = new Map<string, string>();
  const add = async (click: () => Promise<void>, day: string) => {
    const [file] = await Promise.all([page.waitForEvent('download'), click()]);
    const text = readFileSync((await file.path())!, 'utf8');
    expect(text).toContain(`\r\nDTSTAMP:${day.replace(/-/g, '')}T030000Z\r\n`);
    return text.match(/^UID:(.*)$/m)![1].trim();
  };
  for (const day of ['2026-12-25', '2026-12-28', '2026-12-31', '2027-02-22']) {
    const next = pool.filter((e) => e.d > day).sort((a, b) => a.d.localeCompare(b.d))[0];
    if (!next) continue;
    await openAt(page, day, '/live/timeline/');
    const uid = await add(() => page.locator('#next .ics').click(), day);
    expect(uid).toMatch(/^[!-~]+@nishina-fan$/);
    expect(await add(() => page.locator(`#tl .ics[data-k="${next.d}"]`).first().click(), day), '年表的清單').toBe(uid);
    await page.locator('.sh-corner-uni').click();
    await page.locator('.uv-comet .uv-sign').hover();
    expect(await add(() => page.locator('.uv-cal').click(), day), '宇宙選單').toBe(uid);
    await page.goto('/live/footprint/');
    expect(await add(() => page.locator(`#sideList .icsb[data-k="${next.d}"]`).click(), day), '出演足跡').toBe(uid);
    expect([...seen].filter(([d, u]) => d !== next.d && u === uid)).toEqual([]);
    seen.set(next.d, uid);
  }
  expect(seen.size).toBeGreaterThan(1);
});
