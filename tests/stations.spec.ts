import { test, expect, type Page } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { groundOf } from '../src/lib/ground.mjs';
import { todaySongs } from '../src/lib/todaySongs';
import { bare, CARRIED, ground, NAMES, SPOTS, STATIONS, thingAt } from './stations';
import { isMoved } from './moved';

// 每一站都通: 選單的每一站在房間都有一樣東西通過去, 通到的頁都有地面, 帶過去的就是點的那一件, 每一頁都有兩條回去的路。
// 清單從 site-nav.json、ground.json、房間的 SPOTS 讀 (stations.ts): 以後加一站忘了補入口, 這裡會紅。
// 帶過去的動作本身在 ground-motion.spec.ts, 每一件都走一趟。
const PLACES = STATIONS.flatMap(s => [s, ...s.under]);
const pageFile = (href: string) => `dist${bare(href)}/index.html`;

test.describe('資料', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', '不開頁面, 跑一次就好'));

  test('選單的每一站, 房間都有一樣東西帶過去', () => {
    expect(STATIONS.length).toBeGreaterThan(0);
    const lost = STATIONS.filter(s => !CARRIED.some(c => bare(c.href) === bare(s.href)));
    expect(lost.map(s => `${s.name} ${s.href}`), '在 RoomScene.astro 的 SPOTS 補一個入口, 在 ground.json 那一頁寫 thing').toEqual([]);
  });

  test('選單的每一站和底下的頁都建得出來, 都有地面', () => {
    expect(PLACES.filter(p => !existsSync(pageFile(p.href))).map(p => p.href), '沒有這一頁').toEqual([]);
    expect(PLACES.filter(p => !groundOf(ground, p.href)).map(p => p.href), '在 ground.json 補那一頁的地面').toEqual([]);
    for (const p of PLACES) expect(readFileSync(pageFile(p.href), 'utf8'), `${p.href} 沒有印出地面`).toMatch(/<html[^>]*class="[^"]*\bgd\b[\s\S]*class="gd-(land|scene)"/);
  });

  test('歌曲標籤: 選單、日文歌翻譯的按鈕和那一頁的標題, 寫的是同一個名字', () => {
    const name = NAMES.get('/translations/tags')!;
    expect(readFileSync(pageFile('/translations/tags/'), 'utf8').match(/<h1[^>]*>\s*([^<]*?)\s*</)![1]).toBe(name);
    expect(readFileSync(pageFile('/translations'), 'utf8').match(/<a[^>]*href="\/translations\/tags\/"[^>]*>\s*([^<]*?)\s*<\/a>/)![1]).toBe(name);
  });

  test('帶過去的就是點的那一件: 點的地方和帶走的那一塊在房間圖上疊在一起', () => {
    const over = (s: typeof CARRIED[number]) => {
      const [x, y, w, h] = ground.things[thingAt(s.href)!.id].room.crop;
      return s.x < x + w && s.x + s.w > x && s.y < y + h && s.y + s.h > y;
    };
    // 一頁有兩個入口的 (運作方式: 電腦上的資料夾和書桌底下的主機), 帶走的是其中一個
    const wrong = CARRIED.filter(s => !over(s) && !CARRIED.some(o => o !== s && bare(o.href) === bare(s.href) && over(o)));
    expect(wrong.map(s => `${s.k} 帶走的是 ${thingAt(s.href)!.id}`)).toEqual([]);
  });

  test('ground.json 有放東西的頁, 房間都有入口; 房間的入口都通到一頁', () => {
    const things = Object.entries<{ thing?: unknown }>(ground.pages).filter(([path, p]) => p.thing && !path.endsWith('/*')).map(([path]) => path);
    expect(things.filter(path => !CARRIED.some(s => bare(s.href) === path))).toEqual([]);
    expect(SPOTS.filter(s => s.href && !existsSync(pageFile(s.href))).map(s => s.k)).toEqual([]);
  });

  test('牆上的海報每一天都帶得過去: 輪到的每一首, 播放頁都有靠著海報的舞台', () => {
    const songs = todaySongs();
    expect(songs.length).toBeGreaterThan(0);
    expect(songs.filter(s => thingAt(s.page)?.id !== 'poster').map(s => s.page)).toEqual([]);
    for (const s of songs) expect(readFileSync(pageFile(s.page), 'utf8'), s.page).toMatch(/<html[^>]*data-gd-thing="poster"[\s\S]*class="gd-spot gd-thing gd-if-room"/);
  });

  test('每一頁都有兩條回去的路: 左上回房間, 右上打開宇宙; 地上停著船, 地上的東西都不是連結', () => {
    const files = readdirSync('dist', { recursive: true, encoding: 'utf8' }).map(f => f.replaceAll('\\', '/')).filter(f => f.endsWith('.html'));
    // 沒有角落的: 房間自己、舊網址的轉址頁、斷線時的頁、內部工具
    const own = files.filter(f => !/^(index|offline|galaxy\/index)\.html$|^(admin|annotate)\//.test(f) && !isMoved(`dist/${f}`));
    expect(own.length).toBeGreaterThan(100);
    const count = (html: string, re: RegExp) => html.match(re)?.length ?? 0, bad: string[] = [];
    for (const f of own) {
      const html = readFileSync(`dist/${f}`, 'utf8'), path = bare(`/${f}`), g = groundOf(ground, path);
      if (count(html, /<a class="sh-corner-home" href="\/"/g) !== 1) bad.push(`${path} 左上回房間`);
      if (count(html, /<a class="sh-corner-uni" href="\/galaxy\/"/g) !== 1) bad.push(`${path} 右上宇宙`);
      if (g && g.layout !== 'hall' && count(html, /<i class="gd-ship gd-if-ship/g) !== 1) bad.push(`${path} 地上的船`);
      if (count(html, /<(a|button)\b[^>]*class="(gd-|[^"]* gd-)/g)) bad.push(`${path} 地上有連結`);
    }
    expect(bad).toEqual([]);
  });
});

/* ---------- 真的打開 ---------- */
const hits = (page: Page, q: string) => page.locator(q).evaluate(e => {
  const r = e.getBoundingClientRect();
  return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
});
test('房間裡看得到每一件入口, 名牌前面有那一頁的星球', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('rm-intro', '1'));
  await page.goto('/');
  await expect(page.locator('.rm-poster')).toHaveClass(/\bon\b/);   // 海報和月曆的名牌這時候換好了
  const real = await page.locator('.rm-hs').evaluateAll(els => els.map(e => { const { k, planet, sub } = (e as HTMLElement).dataset; return { k, planet, sub, href: e.getAttribute('href') }; }));
  expect(real.map(r => r.k)).toEqual(SPOTS.map(s => s.k));
  expect(real.filter(r => CARRIED.some(s => s.k === r.k) && !r.planet).map(r => r.k)).toEqual([]);
  // 海報寫的是「歌名 · 那一頁的名字」, 月曆寫的是「那一頁的名字 · 下一場的日期」
  const [poster, calendar] = ['poster', 'calendar'].map(k => real.find(r => r.k === k)!);
  expect(poster.sub!.split(' · ').pop()).toBe(NAMES.get(poster.href!.startsWith('/live/partial/') ? '/live/partial' : '/live/full'));
  expect(calendar.sub!.split(' · ')[0]).toBe(NAMES.get('/live'));
  expect(real.filter(r => r.href && r !== poster && r !== calendar && r.sub !== NAMES.get(bare(r.href))).map(r => `${r.k}: ${r.sub}`), '名牌要跟選單 (site-nav.json) 寫的一樣').toEqual([]);
});

for (const s of STATIONS) test(`${s.name} 和底下的頁: 地上的船看得到, 兩個角落按得到`, async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  for (const { href } of [s, ...s.under]) {
    await page.goto(href);
    await expect(page.locator('.gd-ship')).toBeInViewport();
    for (const q of ['.sh-corner-home', '.sh-corner-uni']) expect(await hits(page, q), `${href} ${q}`).toBe(true);
  }
});
