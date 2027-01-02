import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 宇宙選單 (public/js/universe.js): 每一頁右上角、房間的望遠鏡、按 O、手機裡的「宇宙」都打開它; 載不到的時候改用頁尾的連結。
type Item = { name: string; href: string; key: string; planet: string; also?: Item[]; sub?: Item[] };
const nav = JSON.parse(readFileSync('src/data/site-nav.json', 'utf8')) as { universe: Item; groups: { name: string; items: Item[] }[] };
const items = nav.groups.flatMap((g) => g.items.map((it) => ({ ...it, group: g.name, under: [...(it.also ?? []), ...(it.sub ?? [])] })));
const bare = (href: string) => href.replace(/\/$/, '');
const menu = (page: Page) => page.locator('#universe');
const uni = (page: Page) => page.locator('.sh-corner-uni');
async function opened(page: Page) {
  await expect(menu(page)).toHaveClass(/\bon\b/);
  await expect(page.locator('html')).toHaveClass(/universe-on/);
  await expect.poll(() => page.locator('.uv-map').evaluate((e) => getComputedStyle(e).transform)).toBe('none');
}
async function closed(page: Page) {
  await expect(menu(page)).not.toHaveClass(/\bon\b/);
  await expect(page.locator('html')).not.toHaveClass(/universe-on/);
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  // 房間的開場 (推窗) 略過
  await page.addInitScript(() => { try { sessionStorage.setItem('rm-intro', '1'); } catch {} });
});

/* ---------- 每一種打開的方式 ---------- */
test('右上角的小太陽系: 打開、再按一次關掉, 名稱和展開的狀態跟著換, 底下的頁面按不到', async ({ page }) => {
  await page.goto('/live/');
  await expect(uni(page)).toHaveAccessibleName('宇宙');
  await expect(uni(page)).toHaveAttribute('aria-expanded', 'false');
  await uni(page).click();
  await opened(page);
  await expect(page).toHaveURL(/\/live\/$/);
  await expect(uni(page)).toHaveAccessibleName('關閉');
  await expect(uni(page)).toHaveAttribute('aria-expanded', 'true');
  expect(await page.locator('main').evaluate((e) => (e as HTMLElement).inert)).toBe(true);
  await expect(menu(page).locator('.uv-at')).toHaveCount(items.length);
  await expect(menu(page).locator('.uv-at[data-id=mars]')).toHaveAttribute('aria-current', 'page');
  await uni(page).click();
  await closed(page);
  await expect(uni(page)).toHaveAccessibleName('宇宙');
  expect(await page.locator('main').evaluate((e) => (e as HTMLElement).inert)).toBe(false);
});

test('房間: 望遠鏡打開選單, 自己有一個叉可以關', async ({ page }) => {
  await page.goto('/');
  await page.locator('.rm-hs[data-k=telescope]').click();
  await opened(page);
  const x = page.getByRole('button', { name: '關閉' });
  await expect(x).toBeVisible();
  const box = (await x.boundingBox())!, w = page.viewportSize()!.width;
  expect([Math.round(box.y), Math.round(box.x + box.width)]).toEqual([0, w]);
  await x.click();
  await closed(page);
  await expect(page).toHaveURL(/:\d+\/$/);
});

test('指令列: /galaxy 打開選單, 指令列收起來', async ({ page }) => {
  await page.goto('/about/');
  await expect(page.locator('.sh-cli')).toBeAttached();
  await page.keyboard.press('/');
  await page.locator('.sh-cli input').fill('/galaxy');
  await page.keyboard.press('Enter');
  await opened(page);
  await expect(page.locator('.sh-cli')).not.toHaveClass(/open/);
  await expect(page).toHaveURL(/\/about\/$/);
});

test('舊網址 /galaxy/ 轉到首頁並打開選單: 網址乾淨, 上一頁回到原本的地方, 不進站台地圖', async ({ page }) => {
  for (const url of ['/galaxy', '/galaxy/', '/galaxy/index.html', '/?universe']) {
    await page.goto('/live/');
    await page.goto(url).catch(() => {});   // 轉址會把這一次載入蓋掉
    await opened(page);
    expect(new URL(page.url()).pathname + new URL(page.url()).search, url).toBe('/');
    await page.goBack({ waitUntil: 'commit' });
    await expect(page, url).toHaveURL(/\/live\/$/);
  }
  // 主機不先轉址: 沒有 JS 的人看得到清單, 貼出去的連結有自己的分享圖
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { redirects: { source: string }[] };
  expect(vercel.redirects.filter((r) => r.source.includes('galaxy'))).toEqual([]);
});

/* ---------- 每一站 ---------- */
for (const it of items) test(`選「${it.name}」: 到得了, 留下降落的記號`, async ({ page }) => {
  // 到站的那一頁一打開就把記號收走: 在它的程式之前先讀
  await page.addInitScript(() => { (window as any).__land = sessionStorage.getItem('gd-land'); });
  await page.goto(it.planet === 'phobos' ? '/setlists/' : '/extras/');
  await uni(page).click();
  await opened(page);
  await menu(page).locator(`.uv-at[data-id=${it.planet}] .uv-hit`).click();
  await page.waitForURL((u) => bare(u.pathname) === bare(it.href), { waitUntil: 'commit' });
  expect(bare(await page.evaluate(() => (window as any).__land ?? ''))).toBe(bare(it.href));
});

test('底下還有的頁 (公演史、留席…): 選單不列, 各自在一頁的內文裡有夠大的入口; 在那一頁打開選單, 船停在算它的那一站', async ({ page }) => {
  for (const it of items) for (const p of it.under) {
    await page.goto(it.href);
    const links = page.locator(`:is(.sh-hero, main) a[href="${p.href}"]`).filter({ visible: true });
    await expect(links.first(), `${p.name} 的入口`).toBeVisible();
    const tall = await links.evaluateAll((els) => els.map((e) => (e as HTMLElement).offsetHeight)), most = Math.max(...tall);
    expect(most, `${p.name} 的入口`).toBeGreaterThanOrEqual(38);      // Live 演出另外還有一行小字, 挑大的那個
    await links.nth(tall.indexOf(most)).click();
    await page.waitForURL((u) => bare(u.pathname) === bare(p.href), { waitUntil: 'commit' });
    await uni(page).click();
    await opened(page);
    await expect(menu(page).locator('a')).toHaveCount(items.length);
    await expect(menu(page).locator('.uv-at.here'), p.name).toHaveAttribute('data-id', it.planet);
  }
});

test('按住 Ctrl 或 ⌘ 點: 交給瀏覽器開新的分頁, 這一頁和選單都不動', async ({ page }) => {
  await page.goto('/extras/');
  // 不真的開分頁: 測試工具偶爾接不上剛開的分頁, 會一直等下去 (分頁其實開了)。
  // 看的是這一下最後輪到瀏覽器的時候: 按的是哪個連結、鍵還按著、沒有被站上的程式攔掉
  await page.evaluate(() => {
    const left: unknown[] = (window as any).__left = [];
    addEventListener('click', (e) => { left.push([(e.target as Element).closest('a')?.pathname, e.ctrlKey || e.metaKey, e.defaultPrevented]); e.preventDefault(); });
  });
  const left = () => page.evaluate(() => (window as any).__left);
  await uni(page).click({ modifiers: ['ControlOrMeta'] });
  expect(await left()).toEqual([['/galaxy/', true, false]]);
  await page.waitForTimeout(500);   // 選單要打開的話, 這時候也開了
  await expect(page.locator('html')).not.toHaveClass(/universe-on/);
  await uni(page).click();
  await opened(page);
  await page.locator('.uv-at[data-id=mars] .uv-hit').click({ modifiers: ['ControlOrMeta'] });
  expect(await left()).toEqual([['/galaxy/', true, false], ['/live/', true, false]]);   // 中間沒按鍵的那一下是站上接走的, 輪不到瀏覽器
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/extras\/$/);
  await opened(page);
});

test('就在這一頁: 選自己的星球是關掉選單', async ({ page }) => {
  await page.goto('/live/');
  await uni(page).click();
  await opened(page);
  await menu(page).locator('.uv-at[data-id=mars] .uv-hit').click();
  await closed(page);
  await expect(page).toHaveURL(/\/live\/$/);
});

/* ---------- 約定: 三個事件和 delay ---------- */
test('打開、關掉、出發各發一次事件; 聽的人把 delay 設成幾毫秒, 選單就晚那麼久才出現', async ({ page }) => {
  await page.goto('/translations/nishina-1999/');   // 地上沒有船的頁: 沒有別人會改 delay
  await page.evaluate(() => {
    const log: unknown[] = ((window as any).__log = []);
    document.addEventListener('universe:open', (e) => {
      const d = (e as CustomEvent).detail;
      log.push(['open', { ...d }, document.documentElement.classList.contains('universe-on'), !!document.querySelector('#universe.on')]);
      d.delay = 400;
      const t = performance.now();
      new MutationObserver((_, o) => { if (document.querySelector('#universe.on')) { o.disconnect(); (window as any).__late = performance.now() - t; } }).observe(document.querySelector('#universe')!, { attributes: true });
    });
    document.addEventListener('universe:close', () => log.push(['close', document.documentElement.classList.contains('universe-on')]));
    document.addEventListener('universe:go', (e) => { log.push(['go', (e as CustomEvent).detail, sessionStorage.getItem('gd-land')]); sessionStorage.setItem('__log', JSON.stringify(log)); });
  });
  await uni(page).click();
  await opened(page);
  expect(await page.evaluate(() => (window as any).__late)).toBeGreaterThanOrEqual(395);
  await page.keyboard.press('Escape');
  await closed(page);
  await uni(page).click();
  await opened(page);
  await menu(page).locator('.uv-at[data-id=mars] .uv-hit').click();
  await page.waitForURL('**/live/');
  const open = ['open', { keyboard: false, delay: 0 }, true, false];
  expect(JSON.parse((await page.evaluate(() => sessionStorage.getItem('__log')))!)).toEqual([open, ['close', true], open, ['go', { href: '/live/' }, null]]);
});

/* ---------- 鍵盤 ---------- */
for (const id of ['mercury', 'earth', 'mars', 'uranus']) test(`飛去 ${id}: 星線飛出畫面, 不剩一兩條橫在畫面上`, async ({ page }) => {
  await page.goto('/about/');
  await uni(page).click();
  await opened(page);
  await page.evaluate((id) => {
    (window as any).navigation.addEventListener('navigate', (e: Event) => e.preventDefault());   // 不換頁, 飛完的畫面留著看
    const seen: number[] = [], at = document.querySelector<HTMLElement>(`.uv-at[data-id=${id}]`)!, x = parseFloat(at.style.left), y = parseFloat(at.style.top);
    let from = 0;
    const look = () => {
      const cv = document.querySelector<HTMLCanvasElement>('.uv-streak');
      if (from && performance.now() - from > 800) { (window as any).__lines = seen; return; }   // 飛一趟 560 毫秒
      if (cv?.width) {
        from ||= performance.now();
        // 線都從這顆星球往外, 看有幾個方向 (2 度算一個)
        const { data } = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height), ways = new Set<number>();
        for (let i = 3, p = 0; i < data.length; i += 4, p++) if (data[i]) ways.add(Math.round(Math.atan2(Math.floor(p / cv.width) * 4 + 2 - y, (p % cv.width) * 4 + 2 - x) / Math.PI * 90));
        seen.push(ways.size);
      }
      requestAnimationFrame(look);
    };
    look();
  }, id);
  await page.locator(`.uv-at[data-id=${id}] .uv-hit`).click();
  await page.waitForFunction(() => (window as any).__lines);
  const seen = ((await page.evaluate(() => (window as any).__lines)) as number[]).filter(Boolean);
  expect(seen.length).toBeGreaterThan(5);
  expect(Math.min(...seen), `每一格有幾個方向的線: ${seen}`).toBeGreaterThan(3);
});

test('鍵盤: O 打開、焦點在現在這一站, Tab 不走到底下的頁面, Esc 關掉回到原處; 開著時按字母飛到那一站', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機的鍵盤');
  await page.goto('/live/');
  await uni(page).focus();
  await page.keyboard.press('Enter');
  await opened(page);
  await expect(menu(page).locator('.uv-at[data-id=mars]')).toBeFocused();
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => { const e = document.activeElement!; return e === document.body || !!e.closest('#universe, .sh-hd, .sh-corner, .sh-cli'); })).toBe(true);
  }
  await page.keyboard.press('Escape');
  await closed(page);
  await expect(uni(page)).toBeFocused();
  await page.keyboard.press('o');
  await opened(page);
  await page.keyboard.press('o');
  await closed(page);
  await page.keyboard.press('o');
  await opened(page);
  await page.keyboard.press('?');   // 說明照常打開, 選單先收起來
  await closed(page);
  await expect(page.locator('dialog.sh-help')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('o');
  await opened(page);
  await page.keyboard.press('y');
  await page.waitForURL('**/live/timeline/');
});

test('開關選單的鍵只寫在 site-nav.json: 換一個鍵, 打開和關掉都跟著換', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機的鍵盤');
  const swap = (s: string) => s.replace(new RegExp(`"key":"${nav.universe.key}"`), '"key":"Q"');
  for (const file of ['**/site-index.json', '**/js/universe-data.js*']) await page.route(file, async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, body: swap(await res.text()) }); });
  await page.goto('/extras/');
  await expect(page.locator('.sh-cli')).toBeAttached();
  await page.keyboard.press('q');
  await opened(page);
  await page.keyboard.press(nav.universe.key.toLowerCase());
  await expect(menu(page)).toHaveClass(/\bon\b/);
  await page.keyboard.press('q');
  await closed(page);
});

test('滑鼠點過的不留焦點: 之後按任何鍵都沒有焦點的線, 用鍵盤走到才有', async ({ page, isMobile }) => {
  test.skip(isMobile, '桌機的滑鼠');
  await page.goto('/live/');
  const line = () => page.locator('.sh-corner-uni i').evaluate((e) => getComputedStyle(e).boxShadow);
  await uni(page).click();
  await opened(page);
  await page.keyboard.press('Shift');
  expect(await line()).toBe('none');
  await uni(page).click();
  await closed(page);
  await page.keyboard.press('Shift');
  expect(await line()).toBe('none');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');   // 剛才點的就是它, 往後一步再回來
  await expect(uni(page)).toBeFocused();
  expect(await line()).not.toBe('none');
});

/* ---------- 演出 ---------- */
const DAY = '2028-05-01';
const EVENTS = [
  { d: '2028-09-09', n: '更後面的公演', s: '丙館' },   // 故意排在前面: 要挑最近的一場
  { d: '2024-05-01', n: '五月的公演', s: '甲館' },
  { d: '2028-05-04', n: '下一場, 公演', s: '乙館（東京）', u: 'https://nishina247.jp/news/1/' },
];
async function openOn(page: Page, day: string, events: unknown, path = '/extras/') {
  await page.clock.setFixedTime(new Date(`${day}T03:00:00Z`));
  await page.route('**/live/events.json', (r) => (events === null ? r.abort() : r.fulfill({ json: events })));
  await page.goto(path);
  await uni(page).click();
  await opened(page);
}
// 電腦的寬畫面: 演出名稱和月曆平常收著, 前面多「下一場」三個字
const lead = (isMobile: boolean) => isMobile ? '' : '下一場　';
/** 兩行裡看得到的東西 */
const shown = (page: Page) => page.locator('.uv-when, .uv-name, .uv-cal').evaluateAll(els => els.filter(e => getComputedStyle(e).opacity !== '0').map(e => (e as HTMLElement).innerText.trim() || '月曆'));

test('下一場和 N 年前的今天; 月曆的圖示下載行事曆, 選單不關', async ({ page, isMobile }) => {
  await openOn(page, DAY, EVENTS);
  await expect(page.locator('.uv-comet > div')).toHaveText(`${lead(isMobile)}3 天後　下一場, 公演　5/4・東京`);
  await expect(page.locator('.uv-star')).toHaveText('4 年前的今天　五月的公演');
  await expect(page.getByRole('group', { name: '4 年前的今天 五月的公演', exact: true })).toHaveCount(1);
  const cal = page.getByRole('button', { name: '加入行事曆' });
  if (!isMobile) await page.locator('.uv-comet .uv-sign').hover();
  const [file] = await Promise.all([page.waitForEvent('download'), cal.click()]);
  expect(file.suggestedFilename()).toBe('nishina-20280504.ics');
  expect(readFileSync((await file.path())!, 'utf8').split('\r\n')).toEqual(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nishina-fan//timeline//JA',
    'BEGIN:VEVENT', 'UID:20280504-1@nishina-fan', 'DTSTAMP:20280501T030000Z', 'DTSTART;VALUE=DATE:20280504', 'SUMMARY:下一場  公演', 'LOCATION:乙館（東京）', 'URL:https://nishina247.jp/news/1/', 'END:VEVENT', 'END:VCALENDAR']);
  await expect(menu(page)).toHaveClass(/\bon\b/);
});

test('只公告一段日期的場次: 照公告的寫, 年份不寫兩次; 月曆放在第一天, 名稱後面是公告的寫法', async ({ page, isMobile }) => {
  await openOn(page, DAY, [{ d: '2028-05-04', n: '音樂祭 2028', s: '台灣・台中', t: '2028.5.4–5（擇一）' }]);
  await expect(page.locator('.uv-comet > div')).toHaveText(`${lead(isMobile)}3 天後　音樂祭 2028　5/4–5（擇一）・台灣・台中`);
  if (!isMobile) await page.locator('.uv-comet .uv-sign').hover();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '加入行事曆' }).click()]);
  const ics = readFileSync((await file.path())!, 'utf8').split('\r\n');
  expect(ics).toEqual(expect.arrayContaining(['DTSTART;VALUE=DATE:20280504', 'SUMMARY:音樂祭 2028 2028.5.4–5（擇一）', 'LOCATION:台灣・台中']));
});

test('演出名稱、哪一天、在哪裡用到的字, 都在選單自己的小字型裡', async ({ page, isMobile }) => {
  test.skip(isMobile, '字型是同一份');
  const covers = async (css: string, src: RegExp) => {
    const faces = (await (await page.request.get(css)).text()).match(/@font-face\s*\{[^}]*\}/g)!.filter((f) => src.test(f));
    const ranges = faces.flatMap((f) => [...f.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/gi)].map((m) => [parseInt(m[1], 16), parseInt(m[2] ?? m[1], 16)]));
    expect(ranges.length, css).toBeGreaterThan(9);
    return (c: string) => ranges.some(([a, b]) => c.codePointAt(0)! >= a && c.codePointAt(0)! <= b);
  };
  const small = await covers('/css/universe.css', /UV-(ZH|JA)/), all = await covers('/css/site-shell.css', /fp12-site-/), now = new Date(Date.now() + 324e5).toISOString().slice(0, 10);
  const list = JSON.parse(readFileSync('public/live/events.json', 'utf8')) as { d: string; n: string; s?: string; t?: string }[];
  // 名稱每一場都可能輪到 (N 年前的今天), 日期和地點只有還沒到的用得到
  const text = new Set([...'下一場今天天後年前的今天　・/', ...list.flatMap((e) => [...e.n, ...(e.d >= now ? `${e.t ?? ''}${e.s ?? ''}` : '')])]);
  expect([...text].filter((c) => all(c) && !small(c)), '全站的像素字有、選單的小檔沒收的字').toEqual([]);
});

test('電腦: 演出名稱和月曆滑過去才出現, 什麼都不移動; 空的那一段不算, 慢慢斜著滑到月曆按得到, 移開就收', async ({ page, isMobile }) => {
  test.skip(isMobile, '用手指的全部寫出來');
  await openOn(page, DAY, EVENTS);
  const short = ['4 年前的今天', '下一場　3 天後'];
  const place = () => page.locator('.uv-sign, .uv-when, .uv-ship').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top].map(Math.round); }));
  const box = async (q: string) => (await page.locator(q).boundingBox())!, away = () => page.mouse.move(720, 880);
  await expect.poll(() => shown(page)).toEqual(short);
  // 亮星在看得到的那幾個字的正上方, 不是整行的中間
  expect(await page.evaluate(() => { const [i, w] = ['.uv-star .uv-sign', '.uv-star .uv-when'].map(q => document.querySelector(q)!.getBoundingClientRect()); return Math.abs((i.left + i.right - w.left - w.right) / 2); })).toBeLessThanOrEqual(2);
  const at = await place();
  for (const [who, all] of [['.uv-comet', ['4 年前的今天', '下一場　3 天後', '下一場, 公演　5/4・東京', '月曆']], ['.uv-star', ['4 年前的今天', '五月的公演', '下一場　3 天後']]] as const) {
    // 看不到的名稱和月曆: 滑過去不出現, 也按不到
    for (const hidden of ['.uv-name', '.uv-cal']) for (const { x, y, width, height } of await page.locator(`${who} ${hidden}`).evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()))) {
      const spot = [x + width - 10, y + height / 2] as const;
      await page.mouse.move(...spot);
      await page.waitForTimeout(300);
      expect(await shown(page), `${who} ${hidden} 看不到的時候滑過去`).toEqual(short);
      expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.closest('a, button')?.textContent, spot), `${who} ${hidden} 看不到的時候按下去`).toBeUndefined();
    }
    for (const part of ['.uv-sign', '.uv-when']) {
      await page.locator(`${who} ${part}`).hover();
      await expect.poll(() => shown(page), `${who} ${part}`).toEqual(all);
      expect(await place(), `${who} ${part}`).toEqual(at);
      await away();
      await expect.poll(() => shown(page), `${who} ${part} 移開`).toEqual(short);
    }
  }
  // 尾巴在右上、月曆在右下: 中間經過空的天空, 慢慢滑 (一秒多) 也不會先收掉
  const tail = await box('.uv-comet .uv-sign'), cal = await box('.uv-cal'), from = [tail.x + tail.width - 12, tail.y + 12], to = [cal.x + cal.width / 2, cal.y + cal.height / 2];
  for (let i = 0; i <= 12; i++) {
    await page.mouse.move(from[0] + (to[0] - from[0]) * i / 12, from[1] + (to[1] - from[1]) * i / 12);
    await page.waitForTimeout(100);
  }
  expect(await page.locator('.uv-cal').evaluate(e => { const r = e.getBoundingClientRect(); return [1, r.height / 2, r.height - 1].map(y => document.elementFromPoint(r.left + r.width / 2, r.top + y)!.closest('.uv-cal') === e); }), '月曆從上緣到下緣都按得到').toEqual([true, true, true]);
  const saved = page.waitForEvent('download');
  await page.mouse.down();
  await page.mouse.up();
  await saved;
  await away();
  await expect.poll(() => shown(page), '按過月曆再移開').toEqual(short);
  // 視窗拉窄變成直的一排: 地方夠, 全部寫出來; 拉回來又收著
  await page.setViewportSize({ width: 700, height: 900 });
  await expect.poll(() => shown(page)).toEqual(['4 年前的今天', '五月的公演', '3 天後', '下一場, 公演', '月曆']);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => shown(page)).toEqual(short);
});

test('電腦: 按過右鍵再移開, 演出名稱一樣收起來', async ({ page, isMobile }) => {
  test.skip(isMobile, '用手指的全部寫出來');
  await openOn(page, DAY, EVENTS);
  const away = () => page.mouse.move(720, 880);
  for (const who of ['.uv-comet', '.uv-star']) {
    await page.locator(`${who} .uv-sign`).click({ button: 'right' });
    await expect.poll(() => shown(page), who).toHaveLength(who === '.uv-comet' ? 4 : 3);
    await away();
    await expect.poll(() => shown(page), `${who} 移開`).toEqual(['4 年前的今天', '下一場　3 天後']);
  }
});

test('電腦: 高對比模式 (系統換掉所有顏色) 下演出名稱和月曆一直都在, 不會留一條空白的底', async ({ page, isMobile }) => {
  test.skip(isMobile, '用手指的全部寫出來');
  await page.emulateMedia({ forcedColors: 'active' });
  await openOn(page, DAY, EVENTS);
  await expect.poll(() => shown(page)).toEqual(['4 年前的今天', '五月的公演', '3 天後', '下一場, 公演', '月曆']);
});

test('電腦: 鍵盤走到也出現名稱, 走得到月曆; 報讀的名稱一直是完整的', async ({ page, isMobile }) => {
  test.skip(isMobile, '用手指的全部寫出來');
  await openOn(page, DAY, EVENTS);
  const next = page.locator('.uv-cal'), ago = page.locator('.uv-star');
  await expect(page.locator('#universe')).toContainText('下一場　3 天後　下一場, 公演　5/4・東京');
  await expect(ago).toHaveText('4 年前的今天　五月的公演');
  // 真的按鍵盤: 用程式指定的焦點, 瀏覽器不當成鍵盤走到的
  const tabTo = async (to: typeof next) => { for (let i = 0; i < 40 && !await to.evaluate(e => e === document.activeElement); i++) await page.keyboard.press('Tab'); await expect(to).toBeFocused(); };
  await tabTo(next);
  await expect.poll(() => shown(page)).toEqual(['4 年前的今天', '下一場　3 天後', '下一場, 公演　5/4・東京', '月曆']);
  await tabTo(ago);
  await expect.poll(() => shown(page)).toEqual(['4 年前的今天', '五月的公演', '下一場　3 天後']);
});

test('用手指的: 橫放的平板和手機, 演出名稱和月曆一直都在', async ({ page, isMobile }) => {
  test.skip(!isMobile, '電腦滑過去才出現');
  await openOn(page, DAY, EVENTS);
  for (const [width, height] of [[1024, 768], [1180, 820], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(menu(page)).toHaveJSProperty('clientWidth', width);
    await expect(page.locator('.uv-comet > div')).toHaveText('3 天後　下一場, 公演', { useInnerText: true });
    expect(await shown(page), `${width}×${height}`).toEqual(['4 年前的今天', '五月的公演', '3 天後', '下一場, 公演', '月曆']);
  }
});

test('手機: 下一場離第一站遠一點, 比離自己上面那行遠; 兩行都不碰角落, 名稱折成兩行也一樣', async ({ page, isMobile }) => {
  test.skip(!isMobile, '電腦的兩行字在圖的下面');
  const long = '名稱很長很長的一場公演, 一行放不下要折成兩行的那一種';
  for (const [n, then] of [['下一場, 公演', '五月的公演'], [long, '五月的公演'], ['下一場, 公演', long], [long, long]]) {
    await openOn(page, DAY, [{ d: '2024-05-01', n: then, s: '甲館' }, { d: '2028-05-04', n, s: '乙館' }]);
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      const seen = () => page.evaluate(() => {
        const box = (q: string) => document.querySelector(q)!.getBoundingClientRect(), next = box('.uv-comet > div'), ago = box('.uv-star > span');
        return { below: box('.uv-at > span').top - next.bottom, above: next.top - ago.bottom, corner: ago.top - box('.sh-corner-home').bottom };
      });
      await expect.poll(async () => { const { below, above } = await seen(); return below > above && below >= 24; }, { message: `${width} ${n} ${then}` }).toBe(true);
      expect((await seen()).corner, `${width} ${n} ${then}: 最上面那行離左上角的窗`).toBeGreaterThanOrEqual(0);
    }
  }
});

test('橫的排法: 亮星和它的字不頂到左上角的窗、不碰彗星和下一場那行, 都在畫面裡; 長的名稱最多兩行', async ({ page }) => {
  for (const n of ['COUNTDOWN JAPAN 23/24', 'FM NORTH WAVE & WESS PRESENTS IMPACT！XIX supported by アルキタ']) {
    await openOn(page, DAY, [{ d: '2024-05-01', n, s: '' }, { d: '2028-05-04', n: '浮現祭 EMERGE FEST 2027', s: '' }]);
    for (const [w, h] of [[667, 320], [640, 360], [844, 340], [844, 390], [820, 1180], [1440, 789]]) {
      await page.setViewportSize({ width: w, height: h });
      await expect(menu(page)).toHaveJSProperty('clientWidth', w);
      const near = () => page.evaluate(() => {
        const box = (q: string) => document.querySelector(q)!.getBoundingClientRect(), mine = ['.uv-star > i', '.uv-star > span'], theirs = ['.uv-comet i', '.uv-comet > div'];
        const hit = (p: string, q: string) => { const a = box(p), b = box(q); return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; };
        return [...mine.flatMap(p => ['.sh-corner-home', ...theirs].filter(q => hit(p, q)).map(q => `${p} 碰到 ${q}`)),
          ...[...mine, ...theirs].filter(q => { const r = box(q); return r.left < 0 || r.top < 0 || r.right > innerWidth; }).map(q => `${q} 出畫面`)];
      });
      await expect.poll(near, { message: `${w}×${h} ${n}` }).toEqual([]);
      await expect.poll(() => page.locator('.uv-star > span').evaluate(e => (e as HTMLElement).offsetHeight / 16), { message: `${w}×${h} ${n} 幾行` }).toBeLessThanOrEqual(2);
      if (n.length < 30) expect(await page.locator('.uv-star > span').evaluate(e => e.scrollHeight - e.clientHeight), `${w}×${h} ${n}: 整個看得到, 沒有切掉`).toBeLessThanOrEqual(1);
    }
  }
});

test('很矮的手機橫放: 月曆按得到的範圍不疊到任何一顆星球, 下一場的名稱長短都一樣', async ({ page, isMobile }) => {
  test.skip(!isMobile, '電腦的月曆滑過去才出現');
  for (const n of ['短', '浮現祭 EMERGE FEST 2027', '名稱很長很長的一場公演, 一行放不下要折成兩行的那一種']) {
    // 第一個大小是還沒打開選單就設好的 (打開時有放大的動畫), 其他的是開著的時候改的
    await page.setViewportSize({ width: 640, height: 280 });
    await openOn(page, DAY, [{ d: '2024-05-01', n: 'COUNTDOWN JAPAN 23/24', s: '' }, { d: '2028-05-04', n, s: '' }]);
    for (const [k, [w, h]] of [[640, 280], [640, 256], [640, 280], [640, 296], [667, 300], [740, 280], [844, 390]].entries()) {
      if (k) await page.setViewportSize({ width: w, height: h });
      await expect(menu(page)).toHaveJSProperty('clientWidth', w);
      const near = () => page.evaluate(() => {
        const c = document.querySelector('.uv-cal')!.getBoundingClientRect(), gap = (lo: number, hi: number, x: number) => Math.max(lo - x, 0, x - hi);
        return [...document.querySelectorAll('.uv-at:not([data-id=belt])')].filter(a => {
          const r = a.querySelector('.uv-ball')!.getBoundingClientRect();
          return Math.hypot(gap(c.left, c.right, r.left + r.width / 2), gap(c.top, c.bottom, r.top + r.height / 2)) < Math.min(r.width, r.height) / 2 - 1;
        }).map(a => (a as HTMLElement).dataset.id);
      });
      await expect.poll(near, { message: `${w}×${h} ${n}${k ? '' : ' (剛打開)'}` }).toEqual([]);
      expect(await page.locator('.uv-star > span').evaluate(e => e.scrollHeight - e.clientHeight), `${w}×${h}: 亮星的名稱沒有切掉`).toBeLessThanOrEqual(h < 320 ? 16 : 1);
    }
  }
});

test('彗星和亮星只是資訊: 點圖、點字都留在這一頁, 選單開著; 手機點最上面的空白會關掉選單', async ({ page, isMobile }) => {
  await openOn(page, DAY, EVENTS);
  await expect(page.locator('.uv-star > span')).toBeVisible();
  if (isMobile) {
    await page.mouse.click(page.viewportSize()!.width / 2 - 20, 50);   // 窗和叉的中間, 太陽底下
    await closed(page);
    await uni(page).click();
    await opened(page);
  }
  await expect(page.locator(':is(.uv-comet, .uv-star) a, a:is(.uv-comet, .uv-star)')).toHaveCount(0);
  for (const what of ['.uv-star > i', '.uv-star .uv-when', '.uv-comet .uv-sign', '.uv-comet .uv-when']) {
    const b = (await page.locator(what).boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(700);      // 出發的動畫 0.56 秒就換頁
    await expect(page, what).toHaveURL(/\/extras\/$/);
    await expect(menu(page), what).toHaveClass(/\bon\b/);
    expect(await page.locator(what).evaluate((e) => getComputedStyle(e).cursor), `${what} 的游標`).toBe('default');
  }
});

test('彗星的尾巴一直往外流、亮星偶爾閃一下: 一次換一整格; 關掉就停, 減少動態的時候停在第一格', async ({ page, isMobile }) => {
  await openOn(page, DAY, EVENTS);
  // 每一格都有東西, 左右是空的, 上下兩條隔開 (圖一格 2×2 個點) (放大的倍數不是整數的螢幕, 才不會露出隔壁那一格)
  expect(await page.evaluate(async () => {
    const { sheet, ...signs } = (window as any).__universeData.art.signs as Record<string, number[]>, i = new Image(), c = document.createElement('canvas'), g = c.getContext('2d')!, bad: string[] = [];
    i.src = '/img/universe/signs.webp'; await i.decode(); c.width = i.width; c.height = i.height; g.drawImage(i, 0, 0);
    if (i.width !== sheet[0] * 2 || i.height !== sheet[1] * 2) bad.push('整張的大小對不上');
    const ink = (x: number, y: number, w: number, h: number) => g.getImageData(x, y, w, h).data.filter((v, k) => k % 4 === 3 && v > 0).length;
    for (const [name, [y, w, h, n]] of Object.entries(signs).map(([name, q]) => [name, [q[0] * 2, q[1] * 2, q[2] * 2, q[3]]] as const)) for (let k = 0; k < n; k++) if (ink(k * w, y, w, h) < 40 || ink(k * w, y, 1, h) || ink(k * w + w - 1, y, 1, h) || y && ink(k * w, y - 1, w, 1)) bad.push(`${name} 第 ${k} 格`);
    return bad;
  })).toEqual([]);
  // 畫面上放的是自己那一條, 上下沒有錯開, 大小沒有拉扁
  expect(await page.locator('.uv-sign').evaluateAll((els, little) => els.map(e => {
    const art = (window as any).__universeData.art.signs as Record<string, number[]>, name = e.closest('.uv-comet') ? 'comet' : 'star', [y, w, h] = art[name + little], [sw, sh] = art.sheet, { offsetWidth, offsetHeight } = e as HTMLElement, C = offsetWidth / w, s = getComputedStyle(e);
    return { name, row: -parseFloat(s.backgroundPositionY) / C === y, tall: offsetHeight / C === h, sheet: s.backgroundSize === `${sw * C}px ${sh * C}px` };
  }), isMobile ? '-sp' : '')).toEqual(['star', 'comet'].map(name => ({ name, row: true, tall: true, sheet: true })));
  const state = () => page.locator('.uv-sign').evaluateAll(els => els.map(e => { const s = getComputedStyle(e); return { x: parseFloat(s.backgroundPositionX), wide: (e as HTMLElement).offsetWidth, name: s.animationName, play: s.animationPlayState }; }));
  for (const which of [0, 1]) {
    const seen = new Set<number>();
    await expect.poll(async () => { const s = (await state())[which]; seen.add(s.x); expect(s.x % s.wide).toBeCloseTo(0, 3); return seen.size; }, { timeout: 8000, intervals: [120] }).toBeGreaterThan(2);
  }
  await page.keyboard.press('Escape');
  await closed(page);
  expect((await state()).map(s => s.play)).toEqual(['paused', 'paused']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await uni(page).click();
  await opened(page);
  await expect(page.locator('.uv-star > span')).toBeVisible();
  expect((await state()).map(({ x, name }) => [x, name])).toEqual([[0, 'none'], [0, 'none']]);
});

test('下一場就在今天; 沒有下一場、沒有同月同日、演出資料抓不到都不會壞', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => { if (!/ViewTransition/.test(e.message)) errors.push(e.message); });
  await openOn(page, '2028-05-04', EVENTS);
  await expect(page.locator('.uv-comet > div')).toHaveText(`${lead(isMobile)}今天　下一場, 公演　5/4・東京`);
  await expect(page.locator('.uv-star')).toHaveCount(0);
  await page.unroute('**/live/events.json');
  for (const events of [EVENTS.filter((e) => e.d < '2028'), null]) {
    await openOn(page, '2028-05-05', events);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.uv-comet, .uv-star')).toHaveCount(0);
    await expect(menu(page).locator('.uv-at > span').filter({ visible: true })).toHaveCount(items.length);
    await page.unroute('**/live/events.json');
  }
  expect(errors).toEqual([]);
});

test.describe('人在別的時區', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('「今天」照日本的日期, 不照訪客的時區', async ({ page, isMobile }) => {
    await openOn(page, DAY, EVENTS);   // 日本的中午, 洛杉磯還是前一天晚上
    await expect(page.locator('.uv-comet > div')).toHaveText(`${lead(isMobile)}3 天後　下一場, 公演　5/4・東京`);
    await expect(page.locator('.uv-star')).toHaveText('4 年前的今天　五月的公演');
  });
});

test('年表用登記的演出名稱也搜得到', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '跟寬度無關, 桌機跑一次');
  const pool = JSON.parse(readFileSync('public/live/events.json', 'utf8')) as { n: string; t?: string; d: string }[];
  await page.goto('/live/timeline/');
  const none = [];
  for (const n of new Set(pool.filter((e) => !e.t && e.d < '2026-12-31').map((e) => e.n))) {
    await page.locator('#q').fill(n);
    if (!(await page.locator('#tl .item').count())) none.push(n);
  }
  expect(none).toEqual([]);
});

/* ---------- 出發、自轉、減少動態 ---------- */
test('出發: 換頁以前就全黑了, 不會暗到一半亮回來', async ({ page }) => {
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  await page.route('**/live/', () => {});   // 換不過去, 停在出發的畫面
  await page.evaluate(() => {
    const u = document.querySelector('#universe')!;
    new MutationObserver((_, o) => {
      if (!u.classList.contains('go')) return;
      o.disconnect();
      (window as any).__dark = document.getAnimations().find((a) => (a as CSSAnimation).animationName === 'uv-dark')!.effect!.getComputedTiming().endTime;
    }).observe(u, { attributes: true });
  });
  await menu(page).locator('.uv-at[data-id=mars] .uv-hit').click({ noWaitAfter: true });
  await expect.poll(() => page.evaluate(() => (window as any).__dark)).toBeGreaterThan(0);
  const fly = Number(readFileSync('public/js/universe.js', 'utf8').match(/FLY = (\d+)/)![1]);
  expect(await page.evaluate(() => (window as any).__dark)).toBeLessThanOrEqual(fly - 30);   // 留兩格的時間
});

test('停好以後行星才開始自轉 (第一格跟靜的圖一樣大), 關掉就停; 小行星、太空站不轉', async ({ page }) => {
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  await expect(menu(page).locator('[data-turning]')).toHaveCount(9);
  const ids = await menu(page).locator('.uv-at:not(:has([data-turning]))').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));
  expect(ids.sort()).toEqual(['belt', 'orbit', 'phobos']);
  const state = () => menu(page).locator('[data-turning]').evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).animationPlayState))]);
  expect(await state()).toEqual(['running']);
  await uni(page).click();
  await closed(page);
  expect(await state()).toEqual(['paused']);
});

test('自轉的每一格: 一列走完換下一列, 一格都不跳; 外框每一格一樣, 第一格就是停住的那張', async ({ page }) => {
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  await expect(menu(page).locator('[data-turning]')).toHaveCount(9);
  expect(await menu(page).locator('[data-turning]').evaluateAll(async (els) => {
    const { at, grid } = (window as any).__universeData.art as Record<string, Record<string, number[]>>, bad: string[] = [];
    const pixels = async (url: string) => { const i = new Image(), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!; i.src = url; await i.decode(); c.width = i.width; c.height = i.height; g.drawImage(i, 0, 0); return g; };
    const sheet = await pixels('/img/universe/planets.webp');
    for (const e of els as HTMLElement[]) {
      const s = getComputedStyle(e), url = s.backgroundImage.match(/"(.*)"/)![1], name = url.match(/spin-(.*)\.webp/)![1], [cols, rows] = grid[name], n = cols * rows, a = e.getAnimations()[0], all = Number(a.effect!.getComputedTiming().duration);
      a.pause();
      for (let k = 0; k < n; k++) for (const part of [.01, .5, .99]) {
        a.currentTime = (k + part) / n * all;
        if (-parseFloat(s.backgroundPositionX) / e.offsetWidth + -parseFloat(s.backgroundPositionY) / e.offsetHeight * cols !== k) bad.push(`${name} 第 ${k} 格`);
      }
      const g = await pixels(url), [x, y, w, h] = at[name].map((v) => v * 2), cut = (k: number) => g.getImageData(k % cols * w, Math.floor(k / cols) * h, w, h).data, first = cut(0);
      if (g.canvas.width !== cols * w || g.canvas.height !== rows * h) bad.push(`${name} 整張的大小`);
      if (sheet.getImageData(x, y, w, h).data.some((v, i) => v !== first[i])) bad.push(`${name} 第一格跟停住的不一樣`);
      for (let k = 1; k < n; k++) if (cut(k).some((v, i) => i % 4 === 3 && v !== first[i])) bad.push(`${name} 第 ${k} 格的外框`);
    }
    return bad;
  })).toEqual([]);
});

for (const [dpr, cut, other] of [[1, '', '-25'], [1.25, '-25', '']] as const) test(`螢幕 ${dpr} 倍: 只抓自己那一份圖, 會轉的和換格的樣式等停好才抓`, async ({ browser, baseURL }, info) => {
  const phone = info.project.name === 'mobile', context = await browser.newContext({ ...info.project.use, deviceScaleFactor: dpr, baseURL }), page = await context.newPage(), got: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()).pathname; if (/\/img\/universe\/|universe-spin/.test(u)) got.push(u.replace('/img/universe/', '')); });
  await page.addInitScript(() => document.addEventListener('universe:open', () => { (window as any).__openAt = performance.now(); }));
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  expect(got).toEqual(expect.arrayContaining([phone ? 'sky-3.webp' : `sky${cut}.webp`, `sun${cut}.webp`, `planets${cut}.webp`]));
  await expect(menu(page).locator('[data-turning]')).toHaveCount(9);
  expect(got.filter((u) => u.startsWith('spin-'))).toHaveLength(9);
  const early = await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /spin/.test(r.name) && r.startTime < (window as any).__openAt + 700).map((r) => r.name));
  expect(early, '拉遠的動畫 (0.7 秒) 還沒停就抓了').toEqual([]);
  expect(got.filter((u) => u.endsWith('.webp') && !u.startsWith('sky-3') && u.endsWith('-25.webp') !== (cut === '-25')), `沒有抓到${other || '另一'}份`).toEqual([]);
  expect(got.filter((u) => u.includes('universe-spin'))).toHaveLength(1);
  // 圖上的一點是整數個螢幕點
  const dot = await menu(page).locator('.uv-ball:visible, .uv-sun').evaluateAll(async (els) => [...new Set(await Promise.all(els.map(async (e) => { const s = getComputedStyle(e), i = new Image(); i.src = s.backgroundImage.match(/"(.*)"/)![1]; await i.decode(); return (s.backgroundSize.includes('%') ? (e as HTMLElement).offsetWidth : parseFloat(s.backgroundSize)) * devicePixelRatio / i.width; })))]);
  expect(dot.filter((n) => Math.abs(n - Math.round(n)) > 1e-6 || n < 1)).toEqual([]);
  await context.close();
});

test('第一次打開: 太陽和星球的圖跟程式一起抓, 不等資料檔; 每一種倍率都是後來用的那一份', async ({ browser, baseURL }, info) => {
  for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.75]) {
    const context = await browser.newContext({ ...info.project.use, deviceScaleFactor: dpr, baseURL, serviceWorkers: 'block' }), page = await context.newPage(), got: string[] = [];
    page.on('request', (r) => { const f = new URL(r.url()).pathname; if (/universe\/(sun|planets)/.test(f)) got.push(f); });
    let go = () => {};
    const held = new Promise<void>((ok) => { go = ok; });
    await page.route('**/js/universe-data.js*', async (r) => { await held; await r.continue(); });
    await page.goto('/extras/');
    await uni(page).click();
    await expect.poll(() => got.length, `${dpr} 倍: 資料檔還沒到就開始抓`).toBe(2);
    go();
    await opened(page);
    expect([...new Set(got)].sort(), `${dpr} 倍`).toEqual(await page.evaluate(() => ['planets', 'sun'].map((n) => (window as any).__universeData.file(n))));
    await context.close();
  }
});

test('天上的星星不碰到名字、星球和角落; 關掉以後不再閃; 拿不到 stars.js 選單照常', async ({ page }) => {
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  const sky = menu(page).locator('.uv-sky canvas');
  await expect.poll(() => sky.evaluate((c) => (c as any).stars?.list.length ?? 0)).toBeGreaterThan(20);
  expect(await sky.evaluate((c: HTMLCanvasElement) => {
    const k = c.offsetWidth / c.width, boxes = [...document.querySelectorAll('.uv-at > span, .uv-ball, .uv-sign, .sh-corner > a')].map((e) => [e.textContent || e.className, e.getBoundingClientRect(), e.matches('.uv-at > span') ? 27 : 0] as const);   // 名字的左右多留一點: 緊跟在後面的一顆像句點
    return (c as any).stars.list.flatMap(({ x, y, far }: Record<string, number>) => boxes.filter(([, r, side]) => (x - far) * k < r.right + side && (x + far + 1) * k > r.left - side && (y - far) * k < r.bottom && (y + far + 1) * k > r.top).map(([n]) => n));
  })).toEqual([]);
  await page.keyboard.press('Escape');
  await closed(page);
  await expect(sky).toBeHidden();
  await page.route('**/js/stars.js*', (r) => r.abort());
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  await expect(menu(page).locator('[data-turning]')).toHaveCount(9);
});

test('開了節省數據: 不自轉, 不抓那些圖', async ({ page }) => {
  const spins: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/spin-')) spins.push(r.url()); });
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  await page.waitForTimeout(1200);
  await expect(menu(page).locator('[data-turning]')).toHaveCount(0);
  expect(spins).toEqual([]);
});

test('減少動態: 不自轉、不抓那些圖、一按就換頁', async ({ page }) => {
  const spins: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/spin-')) spins.push(r.url()); });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  await page.waitForTimeout(1200);
  await expect(menu(page).locator('[data-turning]')).toHaveCount(0);
  await menu(page).locator('.uv-at[data-id=mars] .uv-hit').click();
  await page.waitForURL('**/live/', { timeout: 3000 });
  expect(spins).toEqual([]);
});

/* ---------- 載不到的時候 ---------- */
/** 還在原本的頁, 頁尾整塊看得到, 連結打開, 每一頁都點得到 */
async function footed(page: Page, path: string) {
  const foot = page.locator('.site-footer');
  await expect(foot.locator('.sf-more')).toBeInViewport({ ratio: .99 });
  await expect(foot.locator('.sf-toggle')).toBeInViewport({ ratio: 1 });
  await expect(foot.locator('.sf-toggle')).toHaveAttribute('aria-expanded', 'true');
  expect(new URL(page.url()).pathname).toBe(path);
  const links = foot.locator('.sf-col a');
  expect(await links.evaluateAll((els) => els.map((e) => e.getAttribute('href')))).toEqual(items.map((it) => it.href));
  expect(await links.evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).length), '沒有被別的東西蓋住').toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('sh-foot')), '不記住').toBeNull();
}
/** 收回去、捲回最上面, 換下一種打開的方式 */
async function again(page: Page) {
  await page.locator('.sf-toggle').click();
  await expect(page.locator('.sf-more')).toBeHidden();
  await page.evaluate(() => { localStorage.removeItem('sh-foot'); (document.activeElement as HTMLElement)?.blur(); scrollTo({ top: 0, behavior: 'instant' }); });
  await expect(page.locator('.sf-more')).not.toBeInViewport();
}
const focused = (page: Page) => page.evaluate(() => { const e = document.activeElement as HTMLElement, s = getComputedStyle(e); return { at: e.matches('.sf-more') ? 'sf-more' : e.getAttribute('href'), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 }; });

test('平常不載選單; 碰到才載。載不到: 留在這一頁, 捲到頁尾、打開那裡的連結; 載得到了再按就是宇宙選單', async ({ page, isMobile }) => {
  const got: string[] = [];
  page.on('request', (r) => { if (/\/(js|css|img)\/universe/.test(r.url())) got.push(r.url()); });
  await page.route('**/js/universe.js*', (r) => r.abort());
  await page.goto('/extras/');
  await page.waitForLoadState('networkidle');
  expect(got).toEqual([]);
  await uni(page).click();
  await footed(page, '/extras/');
  expect(got.length).toBeGreaterThan(0);
  expect(await focused(page), '滑鼠、手指按的: 沒有框').toEqual({ at: 'sf-more', ring: false });
  await page.keyboard.press('Tab');
  expect((await focused(page)).at, '接著按 Tab 從那裡往下走').toBe('/');
  if (isMobile) {   // 手機 N247i 裡的「宇宙」
    await again(page);
    await page.evaluate(() => (window as any).__shellUniverse.open(false));
    await footed(page, '/extras/');
  } else {
    for (const go of [() => page.keyboard.press('o'), async () => { await uni(page).focus(); await page.keyboard.press('Enter'); },
      async () => { await page.keyboard.press('/'); await page.keyboard.type('/galaxy'); await page.keyboard.press('Enter'); }]) {
      await again(page);
      await go();
      await footed(page, '/extras/');
      expect((await focused(page)).at, '鍵盤按的: 焦點在第一個連結').toBe('/');
      await expect(page.locator('.sh-cli.open')).toHaveCount(0);
    }
  }
  await page.unroute('**/js/universe.js*');
  if (isMobile) { await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await uni(page).click(); } else await page.keyboard.press('o');
  await opened(page);
  await expect(page).toHaveURL(/\/extras\/$/);
});

test('載不到選單: 很長的頁、換頁來的歌曲頁、靜態頁也一樣一下就到頁尾', async ({ page }) => {
  test.slow();
  await page.route('**/js/universe.js*', (r) => r.abort());
  for (const path of ['/setlists/', '/star-map/', '/gacha/', '/live/timeline/', '/live/full/']) {
    await page.goto(path);
    await expect(page.locator('.sh-cli')).toBeAttached();
    await uni(page).click();
    await footed(page, path);
  }
  await page.goto('/translations/');
  await page.evaluate(() => { (window as any).__same = true; });
  await page.locator('main a[href^="/translations/nishina-"]').first().click();
  await page.waitForURL('**/translations/nishina-*');
  await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition');
  await expect(page.locator('.sf-toggle')).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => (window as any).__same), '這兩頁之間不重新載入').toBe(true);
  await uni(page).click();
  await footed(page, new URL(page.url()).pathname);
});

test('載不到選單: 房間沒有頁尾, 留在房間', async ({ page }) => {
  let asked = 0;
  await page.route('**/js/universe.js*', (r) => { asked++; return r.abort(); });
  await page.goto('/');
  await page.locator('.rm-hs[data-k=telescope]').click();
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(page.locator('html')).not.toHaveClass(/universe-(wait|on)/);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.rm-stage')).toBeVisible();
});

test('程式卡住不回: 等 8 秒改用頁尾的連結, 再按一次重抓就打開; 兩支程式誰先到都可以', async ({ page }) => {
  await page.clock.install();
  let asked = 0, stuck = true;
  await page.route('**/js/universe-data.js*', async (r) => {
    asked++;
    if (stuck) return;   // 不回
    await expect.poll(() => page.evaluate(() => !!(window as any).__universeStart)).toBe(true);   // 等選單的程式先到
    return r.continue();
  });
  await page.goto('/translations/nishina-1999/');
  await uni(page).click();
  await expect.poll(() => asked).toBe(1);
  await page.clock.runFor(200);
  await expect(uni(page).locator('i')).toHaveCSS('opacity', '0.5');   // 還在載: 右上角變暗
  await page.clock.runFor(8_300);
  await expect(uni(page).locator('i')).toHaveCSS('opacity', '1');
  await expect(menu(page)).toHaveCount(0);
  await footed(page, '/translations/nishina-1999/');
  stuck = false;
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.clock.runFor(400);
  await uni(page).click();
  await opened(page);
  expect(asked).toBe(2);
  await expect(menu(page).locator('.uv-at')).toHaveCount(items.length);
});

// 頁面裡自己會捲的清單、嵌進來的影片: 換成一塊假的
const inner = (page: Page) => page.evaluate(() => {
  const list = document.createElement('div'), film = document.createElement('iframe');
  list.className = 't-list'; list.innerHTML = '<p style="height:2000px">清單</p>'; film.srcdoc = '<button>播放</button>';
  for (const [e, y] of [[list, 120], [film, 340]] as const) { e.style.cssText = `position:fixed;left:40px;top:${y}px;width:240px;height:200px;overflow:auto;z-index:99`; document.body.append(e); }
});
const moves: Record<string, (page: Page) => Promise<unknown>> = {
  往下讀: (page) => page.evaluate(() => scrollTo({ top: 900, behavior: 'instant' })),
  捲下去又捲回來: async (page) => {
    await page.mouse.move(600, 700);
    await page.mouse.wheel(0, 900);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
    await page.mouse.wheel(0, -2000);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  },
  捲頁面裡的清單: async (page) => {
    await page.mouse.move(100, 200);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.locator('.t-list').evaluate((e) => e.scrollTop)).toBeGreaterThan(100);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  },
  按嵌進來的影片: (page) => page.frameLocator('iframe[srcdoc]').getByRole('button').click(),
  打開目錄: (page) => page.locator('.toc-btn').press('Enter'),   // 有小橫線的視窗, 這顆只有鍵盤走得到
  換到下一首: async (page) => {
    await page.evaluate(() => ([...document.querySelectorAll('.tr-adj')].at(-1) as HTMLElement).click());
    await page.waitForURL((u) => !u.pathname.endsWith('/nishina-1999/'));
    await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition');
  },
};
for (const [what, act] of Object.entries(moves)) test(`選單的程式卡住, 等的時候${what}: 不把人拉到頁尾, 晚到也不蓋上來`, async ({ page, isMobile }) => {
  test.skip(isMobile && what.startsWith('捲'), '滾輪');
  for (const late of [false, true]) {
    let go = () => {};
    const wait = new Promise<void>((r) => { go = r; });
    await page.unroute('**/js/universe.js*');
    await page.route('**/js/universe.js*', async (r) => { if (late) { await wait; await r.continue(); } });
    await page.goto('about:blank');   // 直接再開同一頁, 瀏覽器會捲回剛才的地方
    if (!late) await page.clock.install();
    await page.goto('/translations/nishina-1999/');
    await inner(page);
    await uni(page).click();
    await page.clock.runFor(1_200);
    await expect(uni(page).locator('i')).toHaveCSS('opacity', '0.5');   // 還在載
    await act(page);
    await page.clock.runFor(1_000);
    const at = await page.evaluate(() => scrollY);
    if (late) { go(); await expect.poll(() => page.evaluate(() => !!(window as any).__universe)).toBe(true); }
    await page.clock.runFor(8_000);
    await expect(page.locator('html')).not.toHaveClass(/universe-(wait|on)/);
    await expect(page.locator('#universe.on')).toHaveCount(0);
    await expect(page.locator('.sf-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => scrollY)).toBe(at);
  }
});

test('選單的程式慢幾秒才到: 只是在等的人, 到了就打開', async ({ page }) => {
  let go = () => {};
  const wait = new Promise<void>((r) => { go = r; });
  await page.clock.install();
  await page.route('**/js/universe.js*', async (r) => { await wait; await r.continue(); });
  await page.goto('/translations/nishina-1999/');
  await uni(page).click();
  await page.mouse.move(300, 500);
  await page.evaluate(() => scrollTo({ top: 20, behavior: 'instant' }));
  await page.clock.runFor(4_000);
  go();
  await expect.poll(() => page.evaluate(() => !!(window as any).__universe)).toBe(true);
  await page.clock.runFor(2_000);
  await opened(page);
});

// 換頁會拿掉下一頁沒有的樣式。選單的程式晚到, 樣式已經不在, 亮星怎麼擺都不動: 整頁停住
for (const press of [false, true]) test(`選單還沒載好就換到下一首: ${press ? '在那裡又按了一次, 載好就打開' : '不自己跳出來, 按了才打開'}`, async ({ page }) => {
  let go = () => {};
  const late = new Promise<void>((r) => { go = r; });
  await page.clock.setFixedTime(new Date(`${DAY}T03:00:00Z`));
  await page.route('**/live/events.json', (r) => r.fulfill({ json: EVENTS }));
  await page.route('**/js/universe.js*', async (r) => { await late; await r.continue(); });
  await page.goto('/translations/nishina-1999/');
  await page.evaluate(() => { (window as any).__same = true; });
  await uni(page).click();
  await expect.poll(() => page.evaluate(() => [...document.styleSheets].some((s) => s.href?.includes('/css/universe.css')))).toBe(true);
  await page.evaluate(() => ([...document.querySelectorAll('.tr-adj')].at(-1) as HTMLElement).click());
  await page.waitForURL((u) => !u.pathname.endsWith('/nishina-1999/'));
  await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition');
  expect(await page.evaluate(() => (window as any).__same), '這兩頁之間不重新載入').toBe(true);
  if (press) await uni(page).click();
  go();
  await expect.poll(() => page.evaluate(() => !!(window as any).__universe)).toBe(true);
  if (!press) {
    await page.waitForTimeout(300);
    await expect(page.locator('html')).not.toHaveClass(/universe-(wait|on)/);
    await expect(page.locator('#universe.on')).toHaveCount(0);
    await uni(page).click();
  }
  await opened(page);
  await expect(menu(page)).toHaveCSS('position', 'fixed');
  await expect(page.locator('.uv-star .uv-when')).toBeVisible();
});

test('選單的樣式不見了: 擺位置的時候不會停不下來', async ({ page }) => {
  await openOn(page, DAY, EVENTS);
  await uni(page).click();
  await closed(page);
  await page.evaluate(() => { document.querySelector('link[href^="/css/universe.css"]')!.remove(); (window as any).__universe.open(); });
  await expect.poll(() => page.evaluate(() => (window as any).__universe.state)).toBe('open');
});

test('圖和演出資料都抓不到: 名字看得到、點得到', async ({ page }) => {
  await page.route(/\/img\/universe\/|\/live\/events\.json/, (r) => r.abort());
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  await expect(menu(page).locator('.uv-at > span').filter({ visible: true })).toHaveCount(items.length);
  await menu(page).locator('.uv-at[data-id=mars] > span').click();
  await page.waitForURL('**/live/');
});

test('沒有 JS: 右上角連到 /galaxy/, 那裡列出每一頁', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', '只看連結, 跑一次');
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto('/live/');
  await page.locator('.sh-corner-uni').click();
  await expect(page).toHaveURL(/\/galaxy\/$/);
  const hrefs = await page.locator('a').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  expect(hrefs).toEqual(['/', ...items.flatMap((it) => [it.href, ...it.under.map((x) => x.href)])]);
  await context.close();
});

/* ---------- 排版 ---------- */
test('選單開著的時候改視窗大小: 每一站的位置跟在那個大小重新打開一樣', async ({ page }) => {
  const at = () => menu(page).locator('.uv-at').evaluateAll((els) => els.map((e) => { const r = e.querySelector('.uv-hit')!.getBoundingClientRect(); return [(e as HTMLElement).dataset.id, Math.round(r.left), Math.round(r.top)]; }));
  const open = async () => { await page.goto('/live/'); await uni(page).click(); await opened(page); };
  const [small, large] = [{ width: 390, height: 844 }, { width: 1280, height: 720 }];
  await page.setViewportSize(large);
  await open();
  const fresh = await at();
  await page.setViewportSize(small);
  await open();
  expect(await at()).not.toEqual(fresh);
  await page.setViewportSize(large);
  await expect.poll(at).toEqual(fresh);
});

test('軌道的畫布不自成一層: 不然疊在上面的船, 在 WebKit 放大的時候會糊', async ({ page }) => {
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  expect(await page.locator('.uv-map > canvas').evaluate((e) => (e as HTMLCanvasElement).getContext('2d')!.getContextAttributes().willReadFrequently)).toBe(true);
});

// 打開的那一下整張放大 6 倍, 從現在這一站往外退: 那一站從頭到尾不動。框跟著捲的話整張圖會先歪掉 (Safari 停好以後才一次跳回來)
for (const [w, h, path] of [[1440, 789, '/setlists/'], [1440, 789, '/about/'], [390, 844, '/about/'], [427, 240, '/live/'], [427, 240, '/about/']] as const) test(`打開選單 ${w}×${h}, 人在 ${path}: 現在這一站從頭到尾不動`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(path);
  const log = page.evaluate(() => new Promise<{ top: number; scroll: number }[]>((done) => {
    const rows: { top: number; scroll: number }[] = [];
    const look = () => {
      const u = document.querySelector('#universe.on'), here = u?.querySelector('.uv-at.here');
      if (here) rows.push({ top: Math.round(here.getBoundingClientRect().top), scroll: Math.round(u!.scrollTop) });
      if (rows.length && !u!.querySelector('.uv-map')!.getAnimations().length) done(rows); else requestAnimationFrame(look);
    };
    look();
  }));
  await uni(page).click();
  const rows = await log, last = rows.at(-1)!;
  expect(rows.length).toBeGreaterThan(5);
  expect(rows.filter((r) => Math.abs(r.top - last.top) > 1 || r.scroll !== last.scroll)).toEqual([]);
  if (h > 300) expect(last.scroll, '不用捲的時候一格都不捲: 不然出發全黑以後, 最下面會留一條亮的').toBe(0);
  expect(last.top, '在畫面裡').toBeGreaterThan(0);
  expect(last.top, '在畫面裡').toBeLessThan(h);
});

// 放大到 300%、400% 的視窗, 橫放的小手機: 直的一排放不下, 改成往下捲
for (const [w, h, scrolls] of [[427, 240, true], [320, 256, true], [568, 320, true], [599, 400, false]] as const) test(`矮視窗 ${w}×${h}: 名字互不相疊, ${scrolls ? '往下捲每一站都點得到' : '不用捲'}`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h });
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  const box = await menu(page).evaluate((e) => ({ over: e.scrollHeight - e.clientHeight, touch: getComputedStyle(e).touchAction }));
  expect(box.over > 0).toBe(scrolls);
  if (scrolls) expect(box.touch).toContain('pan-y');
  const bad = await page.evaluate(() => {
    const out: string[] = [], names: [string, DOMRect][] = [], all = [...document.querySelectorAll<HTMLElement>('.uv-at')];
    for (const a of all) {
      const n = a.querySelector('span')!, r = n.getBoundingClientRect();
      for (const [m, s] of names) if (r.left < s.right && r.right > s.left && r.top < s.bottom - 2 && r.bottom - 2 > s.top) out.push(`${n.textContent} 疊到 ${m}`);
      names.push([n.textContent!, r]);
    }
    for (const a of all) {
      const n = a.querySelector('span')!;
      n.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = n.getBoundingClientRect();
      if (document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.uv-at') !== a) out.push(`${n.textContent} 點不到`);
    }
    return out;
  });
  expect(bad).toEqual([]);
  await expect(uni(page)).toBeInViewport();   // 關掉的叉一直都在
  await menu(page).locator('.uv-at').last().locator('span').click();
  await page.waitForURL((u) => u.pathname !== '/extras/');
});
for (const [w, h] of [[1440, 900], [1024, 768], [844, 390], [390, 844], [320, 640]]) test(`${w}×${h}: 每一站的名字都在畫面裡、互不相疊, 中央點得到自己`, async ({ page, isMobile }) => {
  test.skip(isMobile !== w < 900, '跟裝置對得上的寬度');
  await page.setViewportSize({ width: w, height: h });
  await page.goto('/extras/');
  await uni(page).click();
  await opened(page);
  const bad = await page.evaluate(() => {
    const out: string[] = [], names: [string, DOMRect][] = [];
    for (const a of document.querySelectorAll<HTMLElement>('.uv-at')) {
      const n = a.querySelector('span')!, r = n.getBoundingClientRect(), q = a.querySelector('.uv-hit')!.getBoundingClientRect();
      if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push(`${n.textContent} 出畫面`);
      if (document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)?.closest('.uv-at') !== a) out.push(`${n.textContent} 被擋住`);
      if (Math.min(q.width, q.height) < 24) out.push(`${n.textContent} 太小`);
      for (const [m, s] of names) if (r.left < s.right && r.right > s.left && r.top < s.bottom - 2 && r.bottom - 2 > s.top) out.push(`${n.textContent} 疊到 ${m}`);
      names.push([n.textContent!, r]);
    }
    return out;
  });
  expect(bad).toEqual([]);
});

// 電腦的寬度用滑鼠, 平板和手機用手指 (底下的頁一直列著)
const SIZES = { desktop: [[1440, 789], [1366, 650], [1280, 720], [1024, 768]], mobile: [[820, 1180], [834, 1194], [390, 844], [320, 640]] } as const;
for (const here of ['/no-such-page/', ...items.map((it) => it.href)]) test(`人在 ${here}: 船、彗星、亮星、它們的字、太陽、星球、名字兩兩不重疊`, async ({ page }, info) => {
  await openOn(page, '2026-12-31', [{ d: '2023-12-31', n: 'COUNTDOWN JAPAN 23/24', s: '' }, { d: '2027-02-20', n: '浮現祭 EMERGE FEST 2027', s: '' }], here);
  await expect(page.locator('.uv-star > span')).toBeVisible();
  for (const [w, h] of SIZES[info.project.name as keyof typeof SIZES]) {
    await page.setViewportSize({ width: w, height: h });
    await expect(menu(page)).toHaveJSProperty('clientWidth', w);
    await expect.poll(() => overlaps(page), { message: `${w}×${h}` }).toEqual([]);
  }
});
/** 選單上疊在一起的東西。圖只算看得見的格子 (土星的框四個角是空的), 字算整個框; 圖和字一格一格登記, 登記到同一格就是疊到 */
const overlaps = (page: Page) => page.evaluate(async () => {
  const W = innerWidth, V = innerHeight, owner: string[] = Array(W * V), out = new Set<string>();
  const bitmap = async (url: string) => {
    const i = new Image(), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
    i.src = url; await i.decode(); c.width = i.width; c.height = i.height; g.drawImage(i, 0, 0);
    return (x: number, y: number) => { const d = g.getImageData(x * 2, y * 2, 2, 2).data; return [3, 7, 11, 15].some((k) => d[k] > 20); };   // 圖一格 2×2 個點, 畫到一個就算
  };
  const cache = ((window as any).__solid ??= {}) as Record<string, [number, number][]>;
  const { at } = (window as any).__universeData.art as { at: Record<string, number[]> };
  const solid = async (name: string) => cache[name] ??= await (async () => {
    const see = await bitmap(name === 'sun' ? '/img/universe/sun.webp' : '/img/universe/planets.webp'), [x, y, w, h] = at[name] ?? [0, 0, 150, 150];
    return Array.from({ length: w * h }, (_, i) => [i % w, Math.floor(i / w)] as [number, number]).filter(([i, j]) => see(x + i, y + j));
  })();
  const sp = !!document.querySelector('#universe.sp');
  const put = (who: string, l: number, t: number, w: number, h: number) => {
    if (who !== '太陽' && (l < 0 || t < 0 || l + w > W || t + h > V)) out.add(`${who} 出畫面`);
    for (let y = Math.max(0, Math.round(t)); y < Math.min(V, t + h); y++) for (let x = Math.max(0, Math.round(l)); x < Math.min(W, l + w); x++) {
      const o = owner[y * W + x];
      // 手機直的一排, 星球一顆接一顆, 矮的螢幕會碰在一起
      if (o && o !== who && !(sp && o[0] === '●' && who[0] === '●')) out.add(`${o} 疊到 ${who}`);
      owner[y * W + x] = who;
    }
  };
  const art = async (who: string, el: Element, name: string) => {
    const r = el.getBoundingClientRect(), k = r.width / (at[name]?.[2] ?? 150);
    if (k) for (const [i, j] of await solid(name)) put(who, r.left + i * k, r.top + j * k, k, k);
  };
  const words = (who: string, el: Element) => { const g = document.createRange(); g.selectNodeContents(el); const r = g.getBoundingClientRect(); put(who, r.left, r.top + 1, r.width, r.height - 2); };
  await art('太陽', document.querySelector('.uv-sun')!, 'sun');
  for (const a of document.querySelectorAll<HTMLElement>('.uv-at')) {
    const id = a.dataset.id!, name = a.querySelector('span')!;
    for (const b of a.querySelectorAll<HTMLElement>('.uv-ball')) await art(`●${id}`, b, id === 'belt' ? `belt${b.dataset.i}` : sp && at[`${id}-sp`] ? `${id}-sp` : id);
    words(name.textContent!, name);
  }
  for (const p of document.querySelectorAll('.uv-phone')) words(p.textContent!, p);
  // 彗星和亮星: 每一格畫到的地方都算
  const signs = (window as any).__universeData.art.signs as Record<string, number[]>, sheet = await bitmap('/img/universe/signs.webp');
  for (const [who, name, q] of [['彗星', 'comet', '.uv-comet .uv-sign'], ['亮星', 'star', '.uv-star > i']]) {
    const r = document.querySelector(q)!.getBoundingClientRect(), [y, w, h, n] = [name, `${name}-sp`].map(k => signs[k]).find(s => [2, 4].includes(r.width / s[1]) && r.width / s[1] === r.height / s[2])!, k = r.width / w;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (Array.from({ length: n }, (_, f) => f).some(f => sheet(f * w + i, y + j))) put(who, r.left + i * k, r.top + j * k, k, k);
  }
  const ago = document.querySelector<HTMLElement>('.uv-star > span')!;
  if (ago.offsetHeight > 16) out.add('幾年前的今天那行折成兩行');
  words('幾年前的今天', ago); words('下一場', document.querySelector('.uv-comet > div > span')!);
  await art('船', document.querySelector('.uv-ship')!, 'ship');
  return [...out];
});
