import { test, expect } from '@playwright/test';

// 標題區的指令列和左下角的指令列是同一個使用者 (guest@nishina), 不放我的名字; 署名在頁尾。
// 一般頁面的寫在 PageHero.astro, 靜態頁各自寫在自己的 HTML (範本)
const PAGES = ['/about/', '/translations/', '/translations/nishina-1999/', '/live/full/', '/live/partial/', '/year/2026/',
  '/gacha/', '/kwic/', '/star-map/', '/lyric-universe/', '/live/timeline/', '/live/footprint/', '/live/concerts/'];

test('每一頁標題區的指令列都是 guest@nishina', async ({ request }, info) => {
  test.skip(info.project.name !== 'desktop', '只看 HTML, 跑一次就好');
  for (const path of PAGES) {
    const res = await request.get(path), html = await res.text();
    expect(res.status(), path).toBe(200);
    const users = [...html.matchAll(/<div class="sh-prompt"[^>]*><span class="u"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(users.length, path).toBeGreaterThan(0);
    expect([...new Set(users)], path).toEqual(['guest@nishina']);
  }
});
