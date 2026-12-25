import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { firstDay } from '../src/lib/showDate';

// 「下一場」: /live/、N247i 待受、房間的月曆讀同一份清單 (src/lib/nextShow.ts)

test('只公告日期範圍的場次: 取第一天; 沒寫到哪一天的不算', () => {
  expect(firstDay('2027.2.20–21（擇一）')).toBe('2027-02-20');
  expect(firstDay('2026.12.30')).toBe('2026-12-30');
  expect(firstDay('2027.2')).toBeNull();
  expect(firstDay('2027年 日程未定')).toBeNull();
  expect(firstDay(null)).toBeNull();
});

test('/live/ 和 N247i 列的是同一批場次', async ({ page, request }) => {
  const phone = (await (await request.get('/n247i.json')).json()).upcoming as { date: string; name: string; venue: string }[];
  expect(phone.map(s => s.date)).toEqual([...phone.map(s => s.date)].sort());
  await page.goto('/live/', { waitUntil: 'domcontentloaded' });
  const raw = await page.locator('[data-next]').first().getAttribute('data-next', { timeout: 3000 }).catch(() => null);
  const live = JSON.parse(raw ?? '[]') as { date: string; name: string }[];
  expect(live.map(s => [s.date, s.name])).toEqual(phone.slice(0, live.length).map(s => [s.date, s.name]));
  for (const s of phone) expect(s.name || s.venue, `${s.date} 沒有場地也沒有名稱`).not.toBe('');
});

test('已公告的巡演: 每一站都排得進「下一場」和事件池, 不靠售票頁還有沒有賣', async ({ request }) => {
  const { tours, planned, meta } = JSON.parse(readFileSync('live/data/tour_stops.json', 'utf-8')) as
    { meta: { total_stops: number }; tours: { stops: unknown[] }[]; planned: { name: string; news_url: string; stops: { date: string; venue: string }[] }[] };
  // 還沒開始的不算進站數
  expect(meta.total_stops).toBe(tours.reduce((n, t) => n + t.stops.length, 0));
  const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
  const phone = (await (await request.get('/n247i.json')).json()).upcoming as { date: string; name: string; venue: string }[];
  const pool = (await (await request.get('/live/events.json')).json()) as { d: string; n: string }[];
  for (const t of planned) for (const s of t.stops) {
    expect(pool.filter(e => e.d === s.date && e.n === t.name), `${t.name} ${s.date} 在事件池裡剛好一筆`).toHaveLength(1);
    if (s.date >= today) expect(phone.find(p => p.date === s.date), `${t.name} ${s.date}`).toMatchObject({ name: t.name, venue: s.venue });
  }
});

test('手機上「下一場」折行時, 場地整段換行, 不從中間拆開', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '桌機放得下一行');
  await page.goto('/live/', { waitUntil: 'load' });
  const chip = page.locator('[data-next]').first();
  test.skip(!(await chip.count()), '目前沒有下一場');
  // 填固定的文字: 390 寬剛好放不下場地的最後一個字, 不受售票資料更新影響
  const lines = await chip.evaluate((a) => {
    a.querySelector('[data-days]')!.textContent = '51 天後';
    a.querySelector('[data-what]')!.textContent = '浮現祭 EMERGE FEST 2027・';
    const where = a.querySelector('[data-where]')!;
    where.textContent = '台灣・台中';
    const r = document.createRange();
    r.selectNodeContents(where);
    const tops = [...r.getClientRects()].map((q) => Math.round(q.top));
    return { where: new Set(tops).size, wrapped: tops[0] > a.querySelector('[data-what]')!.getBoundingClientRect().bottom - 4 };
  });
  expect(lines).toEqual({ where: 1, wrapped: true });
});

test('日期範圍的場次排得進「下一場」, 不會被跳過', async ({ page }) => {
  const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
  const { appearance } = JSON.parse(readFileSync('live/data/nishina_live_events.json', 'utf-8')) as { appearance: { name: string; event_date: string | null; date_text: string }[] };
  const ev = appearance.find(e => !e.event_date && (firstDay(e.date_text) ?? '') > today);
  test.skip(!ev, '目前沒有只公告日期範圍的場次');
  await page.clock.setFixedTime(new Date(Date.parse(`${firstDay(ev!.date_text)}T12:00:00+09:00`) - 864e5));
  await page.goto('/live/', { waitUntil: 'load' });
  await expect(page.locator('[data-days]')).toHaveText('1 天後');
  await expect(page.locator('[data-what]')).toContainText(ev!.name);
});
