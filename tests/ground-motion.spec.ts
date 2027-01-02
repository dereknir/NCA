import { test, expect, type Page } from '@playwright/test';
import { PARTIAL_NAME } from '../src/lib/liveHall';
import { groundOf } from '../src/lib/ground.mjs';
import { todaySongs } from '../src/lib/todaySongs';
import { bare, CARRIED, ground, thingAt } from './stations';

// 地面會動的部分: 房間的東西帶過去、按左上的窗放回來, 兩個角落和後面那條底的收放。
// 只等「停好了」的樣子, 不等固定的秒數。停好以後各頁長什麼樣子在 ground.spec.ts。
const html = (page: Page) => page.locator('html');
const MOVING = /\bgd-(carry|show|fly|leave|back|take)\b/;
const T = 15_000;

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  await page.addInitScript(() => {
    // 沒有視窗的瀏覽器換頁以後會自己送一個 (0,0) 的滑鼠事件, 角落會以為游標在最上面
    for (const k of ['pointermove', 'mousemove']) addEventListener(k, e => { const m = e as MouseEvent; if (!m.clientX && !m.clientY) e.stopImmediatePropagation(); }, true);
  });
});
/** 今日の一曲 (room.js 照日本時間的日期一天輪一首) 下一次輪到這一種歌的那一天, 中午 */
const FULL = '完整 Live', SONGS = todaySongs();
function dayOf(kind: string) {
  const first = Date.UTC(2026, 11, 31) / 864e5;
  for (let day = first; day < first + SONGS.length; day++) if (SONGS[day % SONGS.length].kind === kind) return { day: new Date(day * 864e5 + 3 * 36e5), song: SONGS[day % SONGS.length] };
}
/** 這次瀏覽已經推過窗, 直接在房間裡 */
async function openRoom(page: Page, kind = FULL) {
  const { day, song } = dayOf(kind) ?? dayOf(PARTIAL_NAME)!;
  // 只換今天的日期: page.clock 會連 performance 一起換掉, 頁面就認不出重新整理和上一頁
  await page.addInitScript(t => { const now = Date.now, off = t - now(); Date.now = () => now() + off; sessionStorage.setItem('rm-intro', '1'); }, day.getTime());
  await page.goto('/');
  await expect(page.locator('.rm-poster')).toHaveClass(/\bon\b/, { timeout: T });
  await expect(page.locator('.rm-hs[data-k="poster"]')).toHaveAttribute('href', song.page);
  return song;
}
/** 飛回房間的那樣東西最後停在房間圖的哪裡 (480×270 的座標): [左, 上, 寬] */
const LANDING = () => {
  if (location.pathname !== '/') return;
  const look = () => {
    const held = document.querySelector('#gd-hand .held'), stage = document.querySelector('.rm-stage');
    if (held && stage) {
      const h = held.getBoundingClientRect(), r = stage.getBoundingClientRect(), s = r.width / 480;
      (window as any).__landed = [(h.left - r.left) / s, (h.top - r.top) / s, h.width / s];
    }
    requestAnimationFrame(look);
  };
  look();
};
/** 帶到那一頁以後: 手上那件換成地上那件的那一格, 兩件各在哪裡, 底下要換圖的有沒有墊著手上那張 (bare); 之後每一格, 地上那件看得見多少、路上的樣子 (.gd-near) 換掉以後有沒有又回來、在空中有沒有影子 */
const JOIN = () => {
  if (location.pathname === '/') return;
  const w = window as any, animate = Element.prototype.animate;
  const box = (e: Element) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
  Element.prototype.animate = function (...args) {
    const made = animate.apply(this, args), held = document.querySelector('#gd-hand .held');
    if (held && !w.__join && this.matches('.gd-thing')) { w.__join = { held: box(held), thing: box(this), bare: +(!!(this as HTMLElement).style.getPropertyValue('--near') && !this.querySelector('.gd-near')), seen: 1, near: 1, again: 0, shade: 0 }; look(this); }   // 動畫停在第 0 格的樣子
    return made;
  };
  const look = (thing: Element) => {
    let seen = +(getComputedStyle(thing).visibility !== 'hidden');
    for (let e: Element | null = thing; e; e = e.parentElement) seen *= +getComputedStyle(e).opacity;
    if (document.querySelector('#gd-hand')) seen = 1;   // 手上那件還蓋在上面
    w.__join.seen = Math.min(w.__join.seen, seen);
    const near = thing.querySelector('.gd-near');
    if (near) { const now = +getComputedStyle(near).opacity; w.__join.again = Math.max(w.__join.again, now - w.__join.near); w.__join.near = Math.min(w.__join.near, now); }
    for (const side of ['::before', '::after']) { const s = getComputedStyle(thing, side); if (thing.matches('.gd-aloft') && s.content !== 'none') w.__join.shade = Math.max(w.__join.shade, +s.opacity); }
    if (!document.documentElement.classList.contains('gd-leave')) requestAnimationFrame(() => look(thing));
  };
};
async function joined(page: Page) {
  const { held, thing, bare, seen, again, shade } = await page.evaluate(() => (window as any).__join as { held: number[]; thing: number[]; bare: number; seen: number; again: number; shade: number });
  // 高度跟著寬度等比縮放: 兩張圖的比例差不到半格, 給 1%
  held.forEach((v, i) => expect(Math.abs(thing[i] - v), `手上的在 ${held}, 地上那件從 ${thing} 出發`).toBeLessThan(i === 3 ? v / 100 : 1));
  expect(bare, '地上那件這時候才換圖, 要墊著手上那張, 不然會空幾格').toBe(0);
  expect(seen, '一路上都看得見').toBe(1);
  expect(again, '房間裡的樣子換掉以後不會又回來').toBe(0);
  expect(shade, '還在空中就沒有影子').toBe(0);
}
/** 換場的東西都收掉了 */
async function settled(page: Page) {
  await expect(html(page)).not.toHaveClass(MOVING, { timeout: T });
  await expect(page.locator('#gd-hand')).toHaveCount(0);
}
const press = (page: Page, q: string, touch: boolean) => touch ? page.locator(q).tap() : page.locator(q).click();
/** 左上的窗: 回房間 */
const HOME = '.sh-corner-home';
/** 飛回房間的是哪一件: 帶來的東西, 或是左上那扇小窗 (window, 有 corner) */
const flown = (page: Page) => page.evaluate(() => { const h = (window as any).__gdHeld; return h.corner ? '小窗' : h.id as string; });
/** 角落後面那條底有多實 (0 = 沒有) */
const band = (page: Page) => page.locator('.sh-hd').evaluate(e => { const c = getComputedStyle(e).backgroundColor.match(/[\d.]+/g)!; return c.length < 4 ? 1 : +c[3]; });
const shellTop = (page: Page) => page.locator('.sh-corner-home').evaluate(e => e.getBoundingClientRect().top);

/* ---------- 帶過去、放回來 ---------- */
for (const { k } of CARRIED) test(`房間的 ${k}: 帶到那一頁, 按左上的窗, 飛回房間的是它`, async ({ page, isMobile }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(LANDING);
  await page.addInitScript(JOIN);
  await openRoom(page);
  const spot = page.locator(`.rm-hs[data-k="${k}"]`);
  await spot.scrollIntoViewIfNeeded();
  const to = bare(new URL((await spot.getAttribute('href'))!, page.url()).pathname), carried = thingAt(to)!;
  await press(page, `.rm-hs[data-k="${k}"]`, isMobile);
  await page.waitForURL(u => bare(u.pathname) === to, { timeout: T });
  await settled(page);
  await joined(page);
  const thing = page.locator('.gd-thing');
  await expect(html(page)).toHaveClass(/gd-by-room/);
  await expect(thing).toBeInViewport({ ratio: .99 });
  if (carried.printed) expect(await thing.evaluate(e => getComputedStyle(e).backgroundImage), '房間畫好的字或封面').toContain('url("data:image/png');
  if (carried.act) await expect(thing).toHaveAttribute('data-open', 'alive', { timeout: T });
  await press(page, HOME, isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  expect(await flown(page)).toBe(carried.id);
  await expect(page.locator('.rm-out')).toHaveCount(0);
  await expect(spot).toBeInViewport();
  const { at, out = 0, doors } = ground.things[carried.id].room, landed = await page.evaluate(() => (window as any).__landed as number[]);
  [at[0], at[1] + (doors ? 0 : out), at[2]].forEach((v, i) => expect(Math.abs(landed[i] - v), `飛回去停在 ${landed}, 應該是 ${at}`).toBeLessThan(1.5));
  expect(errors).toEqual([]);
});

// 牆上的海報每天換一首: 輪到完整 Live 的、輪到留席的各走一趟
for (const kind of [FULL, PARTIAL_NAME]) test(`輪到${kind}的那一天: 海報帶到播放頁, 重新整理還在, 放回來, 再按上一頁`, async ({ page, isMobile }) => {
  test.skip(!dayOf(kind), '沒有這一種歌');
  test.slow();
  await page.addInitScript(JOIN);
  const song = await openRoom(page, kind), poster = page.locator('.gd-thing');
  const there = async () => {
    await settled(page);
    await expect(html(page)).toHaveClass(/gd-by-room/);
    await expect.poll(() => poster.evaluate(e => e.getAnimations().length)).toBe(0);
    await expect(poster).toBeInViewport({ ratio: .99 });
    expect(await poster.evaluate(e => getComputedStyle(e).backgroundImage), '今天的封面').toContain('url("data:image/png');
    // 靠在舞台前緣, 不壓到歌名、影片、歌詞和按鈕
    expect(await poster.evaluate(e => {
      const p = e.getBoundingClientRect(), out: string[] = [];
      for (const q of ['.sh-cli', '.sh-hero .sh-fact', '.sh-hero .sh-row a', '.hl-title span', '.flp-stage', '.flp-list', '.flp-lyr', '.flp-ctl', '.flp-aux']) for (const n of document.querySelectorAll(q)) {
        const text = document.createRange();
        text.selectNodeContents(n);
        for (const r of n.matches('.sh-fact') ? text.getClientRects() : [n.getBoundingClientRect()]) if (r.width && r.height && getComputedStyle(n).visibility !== 'hidden' && r.left < p.right && r.right > p.left && r.top < p.bottom - 1 && r.bottom > p.top + 1) out.push(q);
      }
      return out;
    })).toEqual([]);
    return poster.boundingBox();
  };
  await page.locator('.rm-hs[data-k="poster"]').scrollIntoViewIfNeeded();
  await press(page, '.rm-hs[data-k="poster"]', isMobile);
  await page.waitForURL(u => u.pathname === song.page, { timeout: T });
  const at = await there();
  await joined(page);
  await page.reload();
  expect(await there(), '重新整理').toEqual(at);
  await press(page, HOME, isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  expect(await flown(page)).toBe('poster');
  await expect(page.locator('.rm-hs[data-k="poster"]')).toHaveAttribute('href', song.page);
  await page.goBack({ waitUntil: 'commit' });
  await page.waitForURL(u => u.pathname === song.page, { timeout: T });
  expect(await there(), '上一頁').toEqual(at);
});

// 會打開的 (索引簿、主機): 還在打開的時候就按窗回去, 從開到的那一格收起來再飛, 不會先跳成全開的樣子
for (const [k, when] of [['cabinet', 'turning'], ['tower', 'turning'], ['cabinet', 'shut']]) test(`${k}: ${when === 'shut' ? '還沒落地' : '打開到一半'}就按窗回去`, async ({ page, isMobile }) => {
  test.slow();
  await page.addInitScript(when => {
    if (location.pathname === '/') return;
    const log: string[] = [];
    const look = () => {
      const thing = document.querySelector<HTMLElement>('.gd-thing'), turn = thing?.querySelector('.gd-turn');
      if (thing && turn) {
        const root = document.documentElement, open = thing.dataset.open!, css = getComputedStyle(turn), [cols, rows] = ['--n', '--r'].map(k => +css.getPropertyValue(k));
        // 排成幾列的圖: 第幾格 → 開了百分之幾
        const at = (Math.round(parseFloat(css.backgroundPositionY) / 100 * (rows - 1)) * cols + Math.round(parseFloat(css.backgroundPositionX) / 100 * (cols - 1))) / (cols * rows - 1) * 100;
        if (root.classList.contains('gd-leave')) log.push(`${open} ${open === 'turning' ? at : ''}`);
        else if (open === when && !root.classList.contains('gd-carry') && (when === 'shut' || at > 30)) { (window as any).__from = at; document.querySelector<HTMLElement>('.sh-corner-home')!.click(); }
        sessionStorage.setItem('__log', JSON.stringify({ from: (window as any).__from, log }));
      }
      requestAnimationFrame(look);
    };
    look();
  }, when);
  await openRoom(page);
  await page.locator(`.rm-hs[data-k="${k}"]`).scrollIntoViewIfNeeded();
  await press(page, `.rm-hs[data-k="${k}"]`, isMobile);
  await page.waitForURL(u => u.pathname !== '/', { timeout: T });
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  expect(await flown(page)).toBe(thingAt((await page.locator(`.rm-hs[data-k="${k}"]`).getAttribute('href'))!)!.id);
  const { from, log } = JSON.parse((await page.evaluate(() => sessionStorage.getItem('__log')))!) as { from: number; log: string[] };
  expect(log.filter(s => s.startsWith('alive')), '不會先全開').toEqual([]);
  expect(log.at(-1)).toMatch(/^shut/);
  const back = log.filter(s => s.startsWith('turning')).map(s => +s.split(' ')[1]);
  if (when === 'shut') return expect(back, '本來就闔著, 直接飛').toEqual([]);
  expect(back.length, '看得到收起來的動作').toBeGreaterThan(5);
  expect(back[0], '從開到的那一格開始收').toBeLessThanOrEqual(from + 15);
  expect(back).toEqual([...back].sort((a, b) => b - a));
});

// 沉在地平線後面的星球 (年表的太陽、花絮的火星、關於的海王星): 地面升上來、沉下去的每一格, 剪的線都跟著地平線
const SUNK = CARRIED.filter(({ href }) => { const g = groundOf(ground, bare(href)); return g?.layout === 'hero' && g.world.bodies.some((b: { cut?: number; land?: boolean }) => b.cut && !b.land); });
type Edge = { body: number; under: number; line: number | null };
/** 這一格, 剪過以後的下緣: 比地面圖的下緣低多少 (under)、剪的那條線在地面圖上緣底下多遠 (line; 整顆都在地平線上面的時候沒有剪) */
const edges = () => {
  (window as any).__edges = (): Edge[] => {
    const ground = document.querySelector('.gd-land')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('.gd-sky > .gd-body')].flatMap((e, body) => {
      if (!+e.style.getPropertyValue('--cut')) return [];
      const px = getComputedStyle(e).clipPath.match(/-?[\d.]+(?=px)/g)!, cut = Math.max(0, +(px[2] ?? px[0])), foot = e.getBoundingClientRect().bottom - cut;
      return [{ body, under: Math.min(foot, innerHeight) - ground.bottom, line: cut ? foot - ground.top : null }];
    });
  };
};
/** 每一格都沒有露到地面底下, 剪的線也一直停在停好時的那條地平線上 (跑掉就會看到平的切口) */
const onHorizon = (log: Edge[], rest: Edge[], way: string) => {
  expect(log.length, way).toBeGreaterThan(5);
  expect(Math.max(...log.map(f => f.under)), `${way}: 從地面底下露出來幾 px`).toBeLessThan(1);
  expect(Math.max(...log.map(f => f.line === null ? 0 : Math.abs(f.line - rest.find(r => r.body === f.body)!.line!))), `${way}: 剪的線離地平線幾 px`).toBeLessThan(1);
};
const sunk = (page: Page) => page.evaluate(() => (window as any).__edges() as Edge[]);
for (const { k } of SUNK) test(`房間的 ${k}: 過去和放回來, 天上的星球不會從地面底下露出來`, async ({ page, isMobile }) => {
  test.slow();
  await page.addInitScript(edges);
  await page.addInitScript(() => {
    if (location.pathname === '/') return;
    const log: (Edge & { way: string })[] = [];
    const look = () => {
      const way = document.documentElement?.className.match(/\bgd-(carry|show|leave)\b/)?.[1];
      if (way && document.querySelector('.gd-land')) {
        for (const f of (window as any).__edges()) log.push({ way: way === 'leave' ? 'back' : 'there', ...f });
        sessionStorage.setItem('__sunk', JSON.stringify(log));
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await openRoom(page);
  await page.locator(`.rm-hs[data-k="${k}"]`).scrollIntoViewIfNeeded();
  await press(page, `.rm-hs[data-k="${k}"]`, isMobile);
  await page.waitForURL(u => u.pathname !== '/', { timeout: T });
  await settled(page);
  await expect.poll(() => page.locator('.gd-thing').evaluate(e => e.getAnimations().length)).toBe(0);
  const rest = await sunk(page);
  await press(page, HOME, isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  const log = JSON.parse((await page.evaluate(() => sessionStorage.getItem('__sunk')))!) as (Edge & { way: string })[];
  for (const way of ['there', 'back']) onHorizon(log.filter(f => f.way === way), rest, way);
});
for (const { k, href } of SUNK) test(`${bare(href)} 帶著東西來的: 打開和關掉選單, 天上的星球底下不會露出平的切口`, async ({ page }) => {
  await page.addInitScript(edges);
  await page.addInitScript(([p, print]) => { sessionStorage.setItem('gd-via', p); sessionStorage.setItem(print, 'data:image/gif;base64,R0lGODlhAQABAAAAACw='); }, [bare(href), `gd-print:${k}`]);
  await page.goto(href);
  await expect(html(page)).toHaveClass(/gd-by-room/);
  await expect(html(page)).not.toHaveClass(/gd-(wait|measure)/);
  const rest = await sunk(page), cell = await page.locator('.gd-land').evaluate(e => parseFloat(getComputedStyle(e).getPropertyValue('--gd-c')));
  await page.evaluate(() => {
    const log: Edge[] = (window as any).__sunk = [];
    const look = () => { log.push(...(window as any).__edges()); requestAnimationFrame(look); };
    look();
  });
  for (const [way, y] of [['打開', 60 * cell], ['關掉', 0]] as const) {
    await (y ? openMenu(page) : uni(page).click());
    await expect.poll(() => page.locator('.gd-land').evaluate(e => new DOMMatrix(getComputedStyle(e).transform).f)).toBeCloseTo(y);
    onHorizon(await page.evaluate(() => (window as any).__sunk.splice(0) as Edge[]), rest, way);
  }
});

/* ---------- 網路不順 ---------- */
test('換頁途中下一頁一直沒回, 按了停止: 八秒後把這一頁還回來, 房間和有地面的頁都是', async ({ page, isMobile }) => {
  test.slow();
  await openRoom(page);
  const radio = page.locator('.rm-hs[data-k="radio"]'), thing = page.locator('.gd-thing');
  await radio.scrollIntoViewIfNeeded();
  let stuck = true;
  const noPrefetch = () => page.evaluate(() => document.querySelectorAll('script[type=speculationrules]').forEach(e => e.remove()));   // 先抓好的頁攔不到
  await noPrefetch();
  await page.route(u => /^\/(extras\/)?$/.test(u.pathname), r => stuck ? undefined : r.continue());   // 不回
  const cdp = await page.context().newCDPSession(page);
  const stopped = async (q: string) => {
    await Promise.all([page.waitForRequest(r => r.isNavigationRequest(), { timeout: T }), press(page, q, isMobile)]);
    await cdp.send('Page.stopLoading');
    await expect(page.locator('#gd-hand')).toBeAttached();
    await expect(page.locator('#gd-hand')).toHaveCount(0, { timeout: T });
    await expect(html(page)).not.toHaveClass(MOVING);
  };
  await stopped('.rm-hs[data-k="radio"]');
  await expect(radio).toBeVisible();
  stuck = false;
  await press(page, '.rm-hs[data-k="radio"]', isMobile);
  await page.waitForURL('**/extras/', { timeout: T });
  await settled(page);
  await noPrefetch();
  const stood = await thing.boundingBox();
  stuck = true;
  await stopped(HOME);
  await expect(page.locator('main')).toHaveCSS('opacity', '1');
  await expect.poll(() => thing.boundingBox(), { timeout: T }).toEqual(stood);
  stuck = false;
  await press(page, HOME, isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
});
test('帶東西出門, 下一頁很慢: 房間還回來以後才到, 站著的還是那樣東西', async ({ page, isMobile }) => {
  test.slow();
  await openRoom(page);
  await page.evaluate(() => {
    document.querySelectorAll('script[type=speculationrules]').forEach(e => e.remove());   // 先抓好的頁攔不到
    addEventListener('pagehide', () => { sessionStorage.setItem('__left', document.querySelector('#gd-hand') ? 'held' : 'restored'); });
  });
  await page.route(u => u.pathname === '/extras/', async r => { await new Promise(ok => setTimeout(ok, 9500)); await r.continue(); });   // 房間八秒還回來
  await press(page, '.rm-hs[data-k="radio"]', isMobile);
  await page.waitForURL('**/extras/', { timeout: 2 * T });
  expect(await page.evaluate(() => sessionStorage.getItem('__left')), '離開的時候房間已經還回來').toBe('restored');
  await expect(page.locator('.gd-thing')).toBeVisible();
  await expect(page.locator('.gd-ship')).toBeHidden();
});
test('東西沒帶成, 改從選單開船去同一頁: 站著的是船', async ({ page }) => {
  await openRoom(page);
  await page.evaluate(() => sessionStorage.setItem('gd-via', '/extras'));   // 沒帶成的時候留下的
  await page.keyboard.press('o');
  await page.locator('.uv-at[href="/extras/"] .uv-hit').click();
  await page.waitForURL('**/extras/', { timeout: T });
  await settled(page);
  await expect(page.locator('.gd-ship')).toBeVisible();
  await expect(page.locator('.gd-thing')).toBeHidden();
});
test('房間剛出來就點海報: 等今天那首歌挑好, 帶的是海報, 到那首歌的頁; 挑不到就什麼都不帶, 去完整 Live', async ({ page, isMobile }) => {
  test.slow();
  const { day, song } = dayOf(FULL)!, poster = page.locator('.rm-hs[data-k="poster"]');
  await page.addInitScript(t => {
    const now = Date.now, off = t - now(), set = Storage.prototype.setItem;
    Date.now = () => now() + off;
    Storage.prototype.setItem = function (k, v) { if (k === 'gd-hand') set.call(this, '__held', JSON.parse(v).id); return set.call(this, k, v); };
    sessionStorage.setItem('rm-intro', '1');
  }, day.getTime());
  let answer = () => {};
  await page.route('**/n247i.json', async r => { await new Promise<void>(ok => { answer = ok; }); return r.continue(); });
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__roomCarry);
  await expect(poster).toHaveAttribute('href', '/live/full/');
  await press(page, '.rm-hs[data-k="poster"]', isMobile);
  await page.waitForTimeout(300);
  await expect(page.locator('#gd-hand'), '還不知道是哪一首').toHaveCount(0);
  answer();
  await page.waitForURL(u => bare(u.pathname) === bare(song.page), { timeout: T });
  await settled(page);
  await expect(html(page)).toHaveClass(/gd-by-room/);
  expect(await page.evaluate(() => sessionStorage.getItem('__held'))).toBe('poster');
  await page.unroute('**/n247i.json');
  await page.route('**/n247i.json', r => r.abort());
  await page.evaluate(() => sessionStorage.removeItem('__held'));
  await page.goto('/');
  await expect(page.locator('.rm-poster')).toHaveClass(/\bon\b/, { timeout: T });
  await page.waitForFunction(() => (window as any).__roomCarry);
  await press(page, '.rm-hs[data-k="poster"]', isMobile);
  await page.waitForURL('**/live/full/', { timeout: T });
  await expect(html(page)).not.toHaveClass(/gd-by-room/);
  expect(await page.evaluate(() => sessionStorage.getItem('__held')), '不會拿起別的東西').toBeNull();
});
for (const k of ['tower', 'photo']) test(`房間的 ${k}: 飛到一半離開, 整頁留著再回來: 停好的樣子, 路上那張圖不留著`, async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    if (location.pathname === '/') return;
    const look = () => document.querySelector('.gd-aloft .gd-near') ? ((window as any).__cut = 1, dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))) : requestAnimationFrame(look);
    look();
  });
  await openRoom(page);
  await page.locator(`.rm-hs[data-k="${k}"]`).scrollIntoViewIfNeeded();
  await press(page, `.rm-hs[data-k="${k}"]`, isMobile);
  await page.waitForURL(u => u.pathname !== '/', { timeout: T });
  await page.waitForFunction(() => (window as any).__cut);
  await settled(page);
  await expect(page.locator('.gd-aloft, .gd-near')).toHaveCount(0);
  if (k === 'tower') await expect(page.locator('.gd-thing')).toHaveAttribute('data-open', 'alive');
});
test('那件東西的圖一直沒回: 照樣換頁, 不會停在空的房間或空的地面', async ({ page, isMobile }) => {
  test.slow();
  await openRoom(page);
  // 沒有先備好的圖: 重新整理以後才抓的都不回
  let held = 0;
  await page.route(/\/img\/ground\/things\/(radio|clock)[^/]*\.webp(\?|$)/, () => { held++; });
  await page.reload();
  await page.locator('.rm-hs[data-k="radio"]').scrollIntoViewIfNeeded();
  await press(page, '.rm-hs[data-k="radio"]', isMobile);
  await page.waitForURL('**/extras/', { timeout: T });
  expect(held, '那件東西的圖有攔到').toBeGreaterThan(0);
  await expect(html(page)).not.toHaveClass(/gd-by-room/);
  await page.evaluate(() => sessionStorage.setItem('gd-via', '/live/timeline/'));
  await page.goto('/live/timeline/', { waitUntil: 'domcontentloaded' });
  await expect(html(page)).toHaveClass(/gd-by-room/);
  await page.waitForFunction(() => (window as any).__ground);
  await page.locator(HOME).dispatchEvent('click');
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await expect(page.locator('.rm-stage')).toBeVisible();
});

test('扭蛋機的圖抓不到: 船照樣降下來, 之後不再一直去看機台畫好了沒', async ({ page }) => {
  await page.route('**/gacha/art/**', r => r.abort());
  await page.addInitScript(() => {
    const read = CanvasRenderingContext2D.prototype.getImageData;
    (window as any).__reads = 0;
    CanvasRenderingContext2D.prototype.getImageData = function (...args) { (window as any).__reads++; return read.apply(this, args); };
    sessionStorage.setItem('gd-land', '/gacha/');
  });
  await page.goto('/gacha/');
  const reads = () => page.evaluate(() => (window as any).__reads as number);
  await expect.poll(reads, '先等機台').toBeGreaterThan(5);
  await expect(html(page)).not.toHaveClass(MOVING, { timeout: T });
  await expect(page.locator('.gd-hull')).toBeVisible();
  const before = await reads();
  await page.waitForTimeout(500);
  expect(await reads() - before).toBe(0);
});

test('月曆、海報沒有房間畫好的那一層: 不放空白的, 停著船', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; sessionStorage.setItem('gd-via', '/live/'); } });
  await page.goto('/live/');
  await expect(html(page)).not.toHaveClass(/gd-by-room/);
  await expect(page.locator('.gd-hull')).toBeVisible();
});

/* ---------- 船和宇宙選單 ---------- */
const uni = (page: Page) => page.locator('.sh-corner-uni');
const openMenu = async (page: Page) => { await uni(page).click(); await expect(page.locator('#universe')).toHaveClass(/\bon\b/); };
test('開船來的: 降落完停在平常的地方; 打開選單先離地再出現, 關掉降回來; 選一站到了那頁再降下來', async ({ page }) => {
  test.slow();
  await page.goto('/setlists/');
  const hull = page.locator('.gd-hull'), next = await hull.boundingBox();
  await page.goto('/extras/');
  const parked = await hull.boundingBox();
  await page.evaluate(() => sessionStorage.setItem('gd-land', '/extras/'));
  await page.goto('/extras/?land');
  await expect(html(page)).toHaveClass(/gd-in/);
  await settled(page);
  await expect.poll(() => hull.boundingBox(), { timeout: T }).toEqual(parked);
  // 選單出現的那一刻, 船已經離地
  await uni(page).hover();
  await page.waitForFunction(() => document.querySelector('#universe'));
  await page.evaluate(() => {
    const ship = document.querySelector('.gd-hull')!, y = ship.getBoundingClientRect().top;
    new MutationObserver((_, o) => { if (document.querySelector('#universe.on')) { o.disconnect(); (window as any).__gone = document.querySelector('.gd-off') ? 1e4 : y - ship.getBoundingClientRect().top; } })
      .observe(document.querySelector('#universe')!, { attributes: true });
  });
  await openMenu(page);
  expect(await page.evaluate(() => (window as any).__gone)).toBeGreaterThan(4);
  await expect(page.locator('.gd-ship')).toHaveClass(/gd-off/);
  await uni(page).click();
  await expect(page.locator('#universe')).not.toHaveClass(/\bon\b/);
  await expect.poll(() => hull.boundingBox(), { timeout: T }).toEqual(parked);
  await expect(page.locator('.gd-ship')).not.toHaveClass(/gd-(off|burn)/);
  // 開到一半按 Esc、連點: 最後都停回原處
  await uni(page).click();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 4; i++) await uni(page).click();
  await expect(html(page)).not.toHaveClass(/universe-on/);
  await expect.poll(() => hull.boundingBox(), { timeout: T }).toEqual(parked);
  await expect(page.locator('.gd-ship')).not.toHaveClass(/gd-(off|burn)/);
  await openMenu(page);
  await page.locator('.uv-at[href="/setlists/"] .uv-hit').click();
  await page.waitForURL('**/setlists/', { timeout: T });
  await expect(html(page)).toHaveClass(/gd-in/);
  await settled(page);
  await expect.poll(() => hull.boundingBox(), { timeout: T }).toEqual(next);
  await page.goBack({ waitUntil: 'commit' });
  await page.waitForURL('**/extras/?land', { timeout: T });
  await settled(page);
  await expect.poll(() => hull.boundingBox(), { timeout: T }).toEqual(parked);
  await expect(html(page)).not.toHaveClass(/universe-on/);
});
test('手機的 Live 頁: 飛過來、打開和關掉選單, 船都不從看得見的雷達後面穿過去; 停好以後雷達才淡入', async ({ page, isMobile }) => {
  test.skip(!isMobile, '電腦的雷達在桅杆上, 船碰不到');
  await page.addInitScript(() => {
    if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; sessionStorage.setItem('gd-land', '/live/'); }
    const log: { fade?: number; meet?: boolean; seen?: number }[] = (window as any).__radar = [];
    document.addEventListener('transitionrun', e => { if ((e.target as Element).matches('.lr') && e.propertyName === 'opacity') log.push({ fade: document.querySelector('.gd-burn') ? 0 : 1 }); });   // 1: 船停好以後淡入
    const look = () => {
      const radar = document.querySelector('.lr'), hull = document.querySelector('.gd-hull');
      if (radar && hull) {
        const a = radar.getBoundingClientRect(), b = hull.getBoundingClientRect(), shown = getComputedStyle(hull).visibility !== 'hidden';
        log.push({ meet: shown && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top, seen: +getComputedStyle(radar).opacity });
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto('/live/');
  await expect(html(page)).toHaveClass(/gd-in/);
  await settled(page);
  const take = () => page.evaluate(() => (window as any).__radar.splice(0) as { fade?: number; meet?: boolean; seen?: number }[]);
  const radar = page.locator('.lr'), ship = page.locator('.gd-ship');
  const passed = (log: Awaited<ReturnType<typeof take>>, way: string) => {
    expect(log.some(f => f.meet), `${way}: 船有經過雷達的位置`).toBe(true);
    expect(log.filter(f => f.meet && f.seen).length, `${way}: 船碰到看得見的雷達的格`).toBe(0);
  };
  const faded = (log: Awaited<ReturnType<typeof take>>, way: string) => {
    expect(log.some(f => f.fade === 1), `${way}: 船停好以後雷達淡入`).toBe(true);
  };
  await expect(radar).toHaveCSS('opacity', '1');
  let log = await take();
  passed(log, '飛過來'); faded(log, '飛過來');
  await openMenu(page);
  await expect(ship).toHaveClass(/gd-off/);
  passed(await take(), '打開選單');
  await uni(page).click();
  await expect(ship).not.toHaveClass(/gd-(off|burn)/);
  await expect(radar).toHaveCSS('opacity', '1');
  log = await take();
  passed(log, '關掉選單'); faded(log, '關掉選單');
});
for (const path of ['/live/timeline/', '/live/', '/translations/', '/star-map/', '/gacha/']) test(`${path} 開船來的: 風景${/star|gacha/.test(path) ? '照樣淡入' : '整塊一起亮, 透過地面看不到後面的太陽和星星'}, 最後跟直接打開的一樣`, async ({ page }) => {
  const LAYERS = ['.sh-hero-bg', '.sh-hero-bg > canvas', '.gd-scene canvas', '.gd-air', '.gd-sky', '.gd-land', '.gd-far', '.gd-mast', '.lr', '.gd-shade.gd-if-ship', '#machine'];
  const read = (list: string[]) => page.evaluate(list => list.map(q => { const e = document.querySelector(q); return e && +getComputedStyle(e).opacity; }), list);
  await page.goto(path);
  await expect(html(page)).not.toHaveClass(/gd-(wait|measure)/);
  await expect.poll(async () => (await read(['.sh-hero-bg > canvas, .gd-scene canvas, #sky']))[0]).not.toBeNull();
  const still = await read(LAYERS);
  await page.evaluate(p => sessionStorage.setItem('gd-land', p), path);
  await page.addInitScript(() => {
    const log: number[][] = (window as any).__light = [];
    const look = () => {
      const block = document.querySelector('.gd-hero .sh-hero-bg'), parts = [...document.querySelectorAll('.gd-air, .gd-sky, .gd-land, .gd-far')];
      if (parts.length && document.documentElement.classList.contains('gd-fly')) log.push([block ? +getComputedStyle(block).opacity : 1, Math.min(...parts.map(e => +getComputedStyle(e).opacity))]);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto(`${path}?land`);
  await expect(html(page)).toHaveClass(/gd-in/);
  const light = () => page.evaluate(() => (window as any).__light as number[][]);
  await settled(page);
  const log = await light(), hero = !/star|gacha/.test(path);
  expect(log.filter(([block, part]) => (hero ? part : block) < 1).length, hero ? '地面自己是半透明的格' : '標題區跟著淡入的格').toBe(0);
  expect(log.some(([block, part]) => (hero ? block : part) < 1), '看得到亮起來').toBe(true);
  await expect.poll(() => read(LAYERS)).toEqual(still);
});
// 吹起來的土是一條 16 格的圖, 播完就看不見; 太空站的平台上沒有土
for (const [path, soil] of [['/about/', 'triton'], ['/star-map/', 'miranda'], ['/gacha/', 'europa'], ['/kwic/', '']]) test(`${path} 船降落: ${soil ? '土吹起來一次, 播完就沒有' : '沒有土'}`, async ({ page }) => {
  await page.addInitScript(p => {
    sessionStorage.setItem('gd-land', p);
    const log: string[] = (window as any).__soil = [], look = () => { const e = document.querySelector('.gd-blow'); if (e) { const s = getComputedStyle(e); log.push(s.visibility === 'visible' ? s.backgroundPositionX : ''); } requestAnimationFrame(look); };
    look();
  }, path);
  await page.goto(path);
  await settled(page);
  await expect(page.locator('.gd-ship.gd-if-ship')).not.toHaveClass(/gd-burn/);
  await page.waitForTimeout(700);
  if (soil) await expect.poll(() => page.evaluate(() => { const l = (window as any).__soil as string[]; return l.some(Boolean) && !l.at(-1); }), { message: '吹過, 而且播完了', timeout: T }).toBe(true);
  const log = await page.evaluate(() => (window as any).__soil as string[]), shown = log.filter(Boolean).map(parseFloat);
  if (!soil) return expect(log).toEqual([]);
  expect(await page.locator('.gd-blow').evaluate(e => getComputedStyle(e).backgroundImage)).toMatch(new RegExp(`/${soil}/blow(-25)?\\.webp`));
  expect(new Set(shown).size, '看得到幾格 (畫得慢的機器, 播完以前畫不到幾次: 每次都要往前走)').toBeGreaterThan(Math.min(4, shown.length * .6));
  expect(shown, '從頭播到尾, 只播一次').toEqual([...shown].sort((a, b) => a - b));
  expect(log.at(-1), '播完看不見').toBe('');
});
test('帶著東西來的: 打開選單地面往下沉, 關掉升回來; 選一站再按上一頁, 東西還在', async ({ page, isMobile }) => {
  test.slow();
  await openRoom(page);
  await page.locator('.rm-hs[data-k="radio"]').scrollIntoViewIfNeeded();
  await press(page, '.rm-hs[data-k="radio"]', isMobile);
  await page.waitForURL('**/extras/', { timeout: T });
  await settled(page);
  const thing = page.locator('.gd-thing'), stood = (await thing.boundingBox())!;
  await openMenu(page);
  await expect.poll(async () => (await thing.boundingBox())!.y).toBeGreaterThan(stood.y + 100);
  await uni(page).click();
  await expect.poll(() => thing.boundingBox(), { timeout: T }).toEqual(stood);
  await openMenu(page);
  await page.locator('.uv-at[href="/setlists/"] .uv-hit').click();
  await page.waitForURL('**/setlists/', { timeout: T });
  await settled(page);
  await expect(html(page)).not.toHaveClass(/gd-by-room/);
  await page.goBack({ waitUntil: 'commit' });
  await page.waitForURL('**/extras/', { timeout: T });
  await settled(page);
  await expect(html(page)).toHaveClass(/gd-by-room/);
  await expect.poll(() => thing.boundingBox(), { timeout: T }).toEqual(stood);
});
for (const path of ['/extras/', '/live/', '/star-map/', '/gacha/']) test(`${path} 帶著東西來的: 關掉選單, 地面升到定位內容才出現`, async ({ page, isMobile }) => {
  await page.addInitScript(([p, print]) => { sessionStorage.setItem('gd-via', p); sessionStorage.setItem('gd-print:calendar', print); }, [path, 'data:image/gif;base64,R0lGODlhAQABAAAAACw=']);
  await page.goto(path);
  await expect(html(page)).toHaveClass(/gd-by-room/);
  await expect(html(page)).not.toHaveClass(/gd-(wait|measure)/);
  await openMenu(page);
  const parts = path === '/star-map/' ? ['#stage'] : path === '/gacha/' ? ['#app'] : ['main', '.sh-hero-text', ...(path === '/live/' && isMobile ? ['.lr'] : [])];
  await page.evaluate(() => {   // 連外面每一層一起算
    (window as any).__seen = (q: string) => { let o = 1; for (let e = document.querySelector(q); e; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o; };
  });
  await expect.poll(() => page.evaluate(list => list.map((window as any).__seen), parts)).toEqual(parts.map(() => 0));
  await page.waitForTimeout(500);   // 地面沉到底
  await page.evaluate(list => {   // 關掉以後的每一格: 地面離定位多遠, 內容看得見多少
    const log: number[][] = (window as any).__rise = [], root = document.documentElement;
    const look = () => {
      if (!root.classList.contains('universe-on')) log.push([new DOMMatrix(getComputedStyle(document.querySelector('.gd-land')!).transform).f, ...list.map((window as any).__seen as (q: string) => number)]);
      requestAnimationFrame(look);
    };
    look();
  }, parts);
  await uni(page).click();
  const rise = () => page.evaluate(() => (window as any).__rise as number[][]);
  await expect.poll(async () => (await rise()).at(-1)).toEqual([0, ...parts.map(() => 1)]);
  const log = await rise();
  expect(log.some(([far]) => far > 40), '地面是升上來的').toBe(true);
  expect(log.filter(([far, ...seen]) => far > 8 && seen.some(Boolean)).length, '地面還沒到位就看得到內容的格').toBe(0);
});
test('翻譯頁圈內: 從房間帶書來, 進一首歌、在那裡重新整理、按上一頁, 書還在; 點一般連結回來的是船', async ({ page, isMobile }) => {
  test.slow();
  await openRoom(page);
  await page.locator('.rm-hs[data-k="shelf"]').scrollIntoViewIfNeeded();
  await press(page, '.rm-hs[data-k="shelf"]', isMobile);
  await page.waitForURL(u => bare(u.pathname) === '/translations', { timeout: T });
  await settled(page);
  await page.locator('main a[href^="/translations/nishina-"]').first().click();
  await page.waitForURL('**/translations/nishina-*', { timeout: T });
  await page.reload();
  await page.goBack({ waitUntil: 'commit' });
  await page.waitForURL(u => bare(u.pathname) === '/translations', { timeout: T });
  await expect(html(page)).toHaveClass(/gd-by-room/);
  await expect(page.locator('.gd-thing')).toBeVisible();
  await page.reload();
  await expect(html(page)).toHaveClass(/gd-by-room/);
  await page.locator('main a[href^="/translations/nishina-"]').first().click();
  await page.waitForURL('**/translations/nishina-*', { timeout: T });
  await page.locator('.sh-back').click();
  await page.waitForURL(u => bare(u.pathname) === '/translations', { timeout: T });
  await expect(page.locator('.gd-hull')).toBeVisible();
  await expect(html(page)).not.toHaveClass(/gd-by-room/);
});
test('星圖: 選單開著時改了視窗大小, 關掉以後地面還是原來的大小', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機的地面只有一種大小');
  test.slow();
  await openRoom(page);
  await page.locator('.rm-hs[data-k="sky"]').click();
  await page.waitForURL('**/star-map/', { timeout: T });
  await settled(page);
  await page.getByRole('button', { name: '地面', exact: true }).dispatchEvent('click');      // 留在地面: 不然開場一秒多以後自己躺下, 地面會移走
  const thing = page.locator('.gd-thing'), { width, height } = page.viewportSize()!;
  await expect.poll(() => thing.evaluate(e => e.getAnimations().length)).toBe(0);
  const stood = await thing.boundingBox();
  await openMenu(page);
  // 沉下去以後才改
  await expect.poll(async () => (await thing.boundingBox())!.y).toBeGreaterThan(stood!.y + 100);
  await page.setViewportSize({ width: width - 40, height });
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(200);   // 視窗大小變了以後 60 毫秒才量
  await uni(page).click();
  await expect.poll(() => thing.boundingBox(), { timeout: T }).toEqual(stood);
});

/* ---------- 最上面 ---------- */
test('最上面只有兩個角落和進度線: 沒有組名、清單、「選單」、頁名, 讀螢幕也不會念到空的一條', async ({ page }) => {
  for (const path of ['/extras/', '/translations/nishina-1999/', '/live/full/nishina-1999/', '/gacha/', '/live/timeline/', '/star-map/']) {
    await page.goto(path);
    await expect(page.locator('.sh-cli'), path).toBeAttached();   // 指令列放好了, 要補的都補完了
    const bar = page.locator('.sh-hd');
    await expect(bar, path).toHaveCount(1);
    expect(await bar.evaluate(e => ({ text: e.textContent!.trim(), inside: [...e.children].map(x => x.className), h: e.getBoundingClientRect().height, quiet: e.getAttribute('aria-hidden') })), path)
      .toEqual({ text: '', inside: ['sh-prog'], h: 56, quiet: 'true' });
    await expect(page.locator('.sh-nav, .sh-burger, .sh-dock, .sh-grp'), path).toHaveCount(0);
    await expect(page.getByRole('banner'), path).toHaveCount(0);
  }
  await page.goto('/extras/');
  await openMenu(page);
  await expect(page.locator('.sh-nav, .sh-burger, .sh-dock, .sh-grp')).toHaveCount(0);
});

test('角落後面的底: 往上捲、游標移到最上面、鍵盤走到才有; 頁面最上面、選單開著沒有', async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1180, height: 800 });   // 內容會從角落底下經過的寬度
  const to = (top: number) => page.evaluate(top => scrollTo({ top, behavior: 'instant' }), top);
  await page.goto('/translations/');
  await expect(page.locator('.sh-cli')).toBeAttached();
  await page.mouse.move(600, 500);
  expect(await band(page), '剛打開').toBe(0);
  if (!isMobile) {
    await page.mouse.move(600, 20);
    await page.waitForTimeout(400);   // 等的是「沒有事發生」
    expect(await band(page), '在最上面, 游標移上去也沒有').toBe(0);
    await page.mouse.move(600, 500);
  }
  await to(900);
  await expect.poll(() => shellTop(page)).toBe(-56);
  await expect.poll(() => band(page), '收著').toBe(0);
  await to(800);
  await expect.poll(() => shellTop(page)).toBe(0);
  await expect.poll(() => band(page), '往上捲').toBe(.95);
  await openMenu(page);
  await expect.poll(() => band(page), '選單開著').toBe(0);
  await uni(page).click();
  await expect.poll(() => band(page), '選單關掉').toBe(.95);
  await to(0);
  await expect.poll(() => band(page), '捲回最上面').toBe(0);
  expect(await shellTop(page)).toBe(0);
  if (isMobile) return;
  await page.mouse.move(600, 500);   // 剛剛按右上角, 游標還停在那裡
  await to(900);
  await expect.poll(() => shellTop(page)).toBe(-56);
  await page.mouse.move(600, 20);
  await expect.poll(() => shellTop(page), '游標移到最上面').toBe(0);
  await expect.poll(() => band(page)).toBe(.95);
  await page.mouse.move(600, 500);
  await expect.poll(() => shellTop(page)).toBe(-56);
  await expect.poll(() => band(page)).toBe(0);
  await page.locator('.sh-corner-uni').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.sh-corner-home')).toBeFocused();
  await expect.poll(() => shellTop(page), '鍵盤走到').toBe(0);
  await expect.poll(() => band(page)).toBe(.95);
});

test('內容碰不到角落的寬度: 往上捲、游標移到最上面都沒有底', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機的內容都是滿版');
  await page.goto('/extras/');
  await expect(html(page)).toHaveClass(/hd-stay/);
  await page.evaluate(() => scrollTo({ top: 900, behavior: 'instant' }));
  await page.evaluate(() => scrollTo({ top: 700, behavior: 'instant' }));
  await page.mouse.move(700, 20);
  await page.waitForTimeout(400);   // 等的是「沒有事發生」
  expect(await band(page)).toBe(0);
  expect(await shellTop(page)).toBe(0);
});

test('不認得 scripting 條件的瀏覽器 (iOS 16) 拿到的是有 JS 的樣子: 最上面沒有底, 頁尾收著、按得開', async ({ page }) => {
  // 換成沒有瀏覽器認得的條件: 不管寫 enabled 還是 none 都不成立
  await page.route(u => /\.css$/.test(u.pathname) || !/\.\w+$/.test(u.pathname), async route => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/\(\s*scripting\s*:/g, '(nobody-knows:') });
  });
  await page.goto('/translations/nishina-1999/');
  await expect(page.locator('.toc-btn')).toBeVisible();
  expect(await band(page)).toBe(0);
  await expect(page.locator('.sf-more')).toBeHidden();
  await openMenu(page);
  expect(await uni(page).locator('i').evaluate(e => getComputedStyle(e, '::before').content), '太陽系換成叉').toBe('none');
  await uni(page).click();
  await page.locator('.sf-toggle').click();
  await expect(page.locator('.sf-more')).toBeVisible();
});

/* ---------- 兩個角落 ---------- */
test('內容會從角落底下經過的頁, 往下捲收起來, 往上捲回來; 停在底下的那一條跟著走', async ({ page, isMobile }) => {
  test.skip(!isMobile, '寬的畫面內容碰不到角落, 看下一條');
  await page.goto('/live/timeline/');
  const chips = () => page.locator('#chips').evaluate(e => e.getBoundingClientRect().top);
  await page.evaluate(() => scrollTo({ top: 1600, behavior: 'instant' }));
  await expect.poll(() => shellTop(page)).toBe(-56);
  await expect.poll(chips).toBe(0);
  await page.evaluate(() => scrollTo({ top: 1500, behavior: 'instant' }));
  await expect.poll(() => shellTop(page)).toBe(0);
  await expect.poll(chips).toBe(57);
});
test('只往下捲一點點就停住: 角落看得到的時候, 沒有字從它們後面經過', async ({ page, isMobile }) => {
  test.slow();
  for (const [w, h] of isMobile ? [[320, 640], [390, 844]] : [[1024, 768], [1180, 800], [1280, 720]]) for (const path of ['/gacha/', '/star-map/', '/translations/', '/live/full/']) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(path);
    await expect(page.locator('.sh-cli'), path).toBeAttached();
    await page.mouse.move(w / 2, h / 2);
    for (const y of [10, 15, 17, 19, 21, 24, 30, 38]) {
      await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y);
      await expect.poll(() => page.evaluate(() => {
        const text = (root: Node) => { const g = document.createRange(); g.selectNodeContents(root); return [...g.getClientRects()].filter(r => r.width > 1); };
        const ink = [...document.querySelectorAll('.sh-corner > *')].flatMap(e => [...[...e.querySelectorAll('i')].map(i => i.getBoundingClientRect()), ...text(e)]).filter(r => r.bottom > 0);
        const walk = document.createTreeWalker(document.querySelector('.sh-hero')!, NodeFilter.SHOW_TEXT), out: string[] = [];
        for (let n; (n = walk.nextNode() as Text | null);) if (n.data.trim()) for (const r of text(n)) if (ink.some(k => r.left < k.right && r.right > k.left && r.top + 2 < k.bottom && r.bottom - 2 > k.top)) out.push(n.data.trim());
        return out;
      }), { message: `${path} ${w} 寬, 捲 ${y}` }).toEqual([]);
    }
  }
});
test('在收起來的那條線上來回一點點: 角落收一次就好, 不會一直收放; 捲回最上面、鍵盤走到就出來', async ({ page, isMobile }) => {
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1024, height: 768 });
  const to = (y: number) => page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y);
  for (const [path, pairs, near] of [['/gacha/', [[13, 18], [15, 17], [10, 20]], 12], ['/translations/', [[13, 18], [15, 17], [10, 20]], 12], ['/live/full/nishina-1999/', [[7, 9], [5, 12]], 6]] as [string, number[][], number][]) {
    await page.goto(path);
    await expect(page.locator('.sh-cli'), path).toBeAttached();
    await page.mouse.move(300, 500);
    for (const pair of pairs) {
      await to(0);
      await expect(html(page), path).not.toHaveClass(/hd-away/);
      expect(await page.evaluate(async pair => {
        let times = 0, was = false;
        for (let i = 0; i < 12; i++) {
          scrollTo({ top: pair[i % 2], behavior: 'instant' });
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const now = document.documentElement.classList.contains('hd-away');
          if (now !== was) times++;
          was = now;
        }
        return times;
      }, pair), `${path} 在 ${pair.join(' 和 ')} 之間來回, 收放幾次`).toBe(1);
    }
    // 停在那條線上面一點, 角落還收著: 鍵盤走到就出來, 捲回最上面也是
    await to(near);
    await expect.poll(() => shellTop(page), `${path} 停在 ${near}`).toBe(-56);
    await page.keyboard.press('Shift');
    await page.locator('.sh-corner-uni').focus();
    await expect.poll(() => shellTop(page), `${path} 鍵盤走到`).toBe(0);
    await page.locator('.sh-corner-uni').blur();
    await expect.poll(() => shellTop(page), `${path} 走開`).toBe(-56);
    await to(0);
    await expect.poll(() => shellTop(page), `${path} 最上面`).toBe(0);
  }
});
test('內容碰不到角落的頁, 捲到哪都在', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機的內容都是滿版');
  await page.goto('/extras/');
  await expect(html(page)).toHaveClass(/hd-stay/);
  await page.evaluate(() => scrollTo({ top: 1600, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(400);
  await expect(html(page)).not.toHaveClass(/hd-away/);
  expect(await shellTop(page)).toBe(0);
});
test('捲到中間去別頁再按上一頁: 角落照樣收著, 不壓在字上; 寬的畫面照樣一直放著', async ({ page, isMobile }) => {
  await page.goto('/translations/');
  if (!isMobile) await expect(html(page)).toHaveClass(/hd-stay/);
  await page.evaluate(() => { (window as any).__same = 0; document.addEventListener('astro:page-load', () => (window as any).__same++); scrollTo({ top: 1200, behavior: 'instant' }); });
  if (isMobile) await expect.poll(() => shellTop(page)).toBe(-56);
  await expect.poll(() => page.evaluate(() => history.state?.scrollY)).toBe(1200);   // 捲到哪記下來了, 按上一頁才回得到這裡
  const link = page.locator('main a[href^="/translations/"]').filter({ visible: true });
  await link.evaluateAll(els => (els.find(e => { const r = e.getBoundingClientRect(); return r.top > 300 && r.bottom < innerHeight; }) as HTMLElement).click());   // 直接按, 不讓測試工具先捲到別的地方
  await expect.poll(() => page.evaluate(() => (window as any).__same), '這兩頁之間不重新載入').toBe(1);
  await expect(html(page)).not.toHaveAttribute('data-astro-transition');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(() => page.evaluate(() => (window as any).__same)).toBe(2);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1100);
  await expect(html(page)).toHaveClass(isMobile ? /hd-away/ : /hd-stay/);
  await expect.poll(() => shellTop(page)).toBe(isMobile ? -56 : 0);
});
test('瀏覽器把整頁留著的時候, 從選單去別頁再按上一頁: 角落收回去', async ({ playwright, baseURL, isMobile }) => {
  test.skip(isMobile, '自己開視窗大小, 跑一次就好');
  // 只有完整的 Chromium 會把整頁留著, 平常測試用的那種 (headless shell) 不會
  const b = await playwright.chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] });
  try {
    const page = await b.newPage({ baseURL, viewport: { width: 1000, height: 800 } });   // 角落會收起來的寬度
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
    await page.addInitScript(() => addEventListener('pageshow', e => { (window as any).__kept = e.persisted; }));
    await page.goto('/setlists/');
    await page.evaluate(() => scrollTo({ top: 600, behavior: 'instant' }));
    await expect(html(page)).toHaveClass(/hd-away/);
    await page.mouse.move(700, 500);
    await page.keyboard.press('o');
    await expect(page.locator('#universe')).toHaveClass(/\bon\b/);
    await expect(html(page)).toHaveClass(/hd-on/);
    await page.locator('.uv-at[data-id=venus] .uv-hit').click();
    await page.waitForURL('**/live/full/');
    await page.goBack({ waitUntil: 'commit' });
    await expect.poll(() => page.evaluate(() => location.pathname + (window as any).__kept), '整頁留著').toBe('/setlists/true');
    await expect(page.locator('#universe')).not.toHaveClass(/\bon\b/);
    await expect(html(page)).not.toHaveClass(/hd-on/);
  } finally { await b.close(); }
});
test('選了星球一直換不過去: 選單自己收掉, 地上的船降回來, 角落後面沒有底', async ({ page }) => {
  await page.addInitScript(() => { const real = setTimeout; (window as any).setTimeout = (f: TimerHandler, ms?: number, ...a: unknown[]) => real(f, ms === 20000 ? 3000 : ms, ...a); });   // 不真的等 20 秒
  await page.goto('/extras/');
  await page.evaluate(() => document.querySelectorAll('script[type=speculationrules]').forEach(e => e.remove()));   // 先抓好的頁攔不到
  await page.route(u => u.pathname === '/live/', () => {});   // 不回
  await openMenu(page);
  await Promise.all([page.waitForRequest(r => r.isNavigationRequest()), page.locator('.uv-at[data-id=mars] .uv-hit').click()]);
  await (await page.context().newCDPSession(page)).send('Page.stopLoading');   // 還在等下一頁的時候讀不到這一頁
  await expect(html(page)).toHaveClass(/universe-on/);
  await expect(page.locator('#universe')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('.gd-ship')).not.toHaveClass(/gd-off|gd-burn/);
  await expect(page.locator('.gd-hull')).toHaveCSS('visibility', 'visible');
  await expect(html(page)).not.toHaveClass(/hd-on|universe-on/);
});
test('手機的 N247i 鈕: 底下有字的頁一開始就收著, 不會先閃一下; 底下是空的頁照樣出來', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有觸控裝置有');
  test.slow();
  await page.addInitScript(() => {   // 從第一次出現起, 每一格看得見多少
    const seen: number[] = (window as any).__pill = [];
    const look = () => {
      const pill = document.querySelector('.sh-cli-pill');
      if (pill) seen.push(getComputedStyle(pill).visibility === 'hidden' ? 0 : +getComputedStyle(pill).opacity);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const flashed: string[] = [];
  let hidden = 0, shown = 0;
  for (const path of ['/about/', '/setlists/', '/extras/', '/live/', '/live/full/', '/live/footprint/', '/lyric-universe/']) for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(700);   // 內容淡入 .5 秒, 停好以後才決定
    const seen = await page.evaluate(() => (window as any).__pill as number[]);
    expect(seen.length, path).toBeGreaterThan(0);
    if (seen.at(-1)) shown++; else { hidden++; if (seen.some(Boolean)) flashed.push(`${path} ${width}: ${seen.filter(Boolean).length} 格`); }
  }
  expect(flashed).toEqual([]);
  expect([hidden > 0, shown > 0]).toEqual([true, true]);
});

test('手機的 N247i 鈕: 宇宙選單開著的時候轉手機, 關掉以後照樣是底下有字就收著, 沒有就出來', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只有觸控裝置有');
  const [w, h] = [390, 844], away = () => page.locator('.sh-cli').evaluate(e => 'away' in (e as HTMLElement).dataset);
  await page.setViewportSize({ width: w, height: h });
  for (const [path, hidden] of [['/live/', true], ['/kwic/', false]] as const) {
    await page.goto(path);
    await expect.poll(away, path).toBe(hidden);
    await page.waitForLoadState('networkidle');
    await openMenu(page);
    await page.setViewportSize({ width: h, height: w });
    await page.waitForTimeout(200);
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(200);
    await uni(page).click();
    await expect(page.locator('#universe')).toBeHidden();
    await page.waitForTimeout(300);   // 收掉以後才重新看一次
    expect(await away(), path).toBe(hidden);
    // 船剛起飛、選單還沒出來的那一下, 頁面已經按不到了: 這時候重新看會以為底下是空的
    await page.evaluate(() => document.addEventListener('universe:open', () => requestAnimationFrame(() => dispatchEvent(new Event('resize'))), { once: true }));
    await openMenu(page);
    expect(await away(), `${path} 選單開著`).toBe(hidden);
    await uni(page).click();
    await expect(page.locator('#universe')).toBeHidden();
    await page.waitForTimeout(300);
    expect(await away(), `${path} 只開關一次`).toBe(hidden);
  }
});

test('滑鼠點過角落不留焦點, 之後按鍵盤沒有框; 鍵盤走到才有線', async ({ page, isMobile }) => {
  test.skip(isMobile, '看滑鼠和鍵盤');
  await page.goto('/extras/');
  await page.evaluate(() => addEventListener('click', e => e.preventDefault()));   // 不換頁, 只看焦點
  const corner = uni(page), line = () => corner.locator('i').evaluate(e => getComputedStyle(e).boxShadow);
  await corner.click();
  await page.keyboard.press('Shift');
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  expect(await line()).toBe('none');
  await page.keyboard.press('Shift+Tab');   // 從剛剛點的地方往回走一步就是它
  await expect(corner).toBeFocused();
  expect(await line()).not.toBe('none');
});

test('高對比模式: 鍵盤走到角落, 看得到外框', async ({ page, isMobile }) => {
  test.skip(isMobile, '看鍵盤');
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/extras/');
  for (const q of [HOME, '.sh-corner-uni']) {
    const corner = page.locator(q);
    for (let i = 0; i < 4 && !await corner.evaluate(e => e === document.activeElement); i++) await page.keyboard.press('Tab');
    await expect(corner).toBeFocused();
    await expect(corner).toHaveCSS('outline-style', 'solid');
    expect(await corner.evaluate(e => getComputedStyle(e).outlineColor), '強制顏色下是系統色').not.toMatch(/, 0\)$/);
  }
});

/* ---------- 左上的窗 ---------- */
/** 從房間帶收音機到花絮頁, 站好 */
async function withRadio(page: Page, touch: boolean) {
  await openRoom(page);
  await page.locator('.rm-hs[data-k="radio"]').scrollIntoViewIfNeeded();
  await press(page, '.rm-hs[data-k="radio"]', touch);
  await page.waitForURL('**/extras/', { timeout: T });
  await settled(page);
  await expect.poll(() => page.locator('.gd-thing').evaluate(e => e.getAnimations().length)).toBe(0);
}
for (const [seen, who] of [[.65, 'radio'], [.35, '小窗']] as const) test(`帶來的東西捲到只剩 ${seen * 100}% 在畫面裡, 按窗: 飛回去的是${who === 'radio' ? '東西' : '小窗, 東西跟著地面沉下去'}`, async ({ page, isMobile }) => {
  await withRadio(page, isMobile);
  await page.evaluate(seen => {
    const r = document.querySelector('.gd-thing')!.getBoundingClientRect(), y = scrollY + r.top + r.height * (1 - seen);
    scrollTo({ top: y + 60, behavior: 'instant' });   // 再往上捲回來一點, 收起來的角落才會出來
    requestAnimationFrame(() => requestAnimationFrame(() => scrollTo({ top: y, behavior: 'instant' })));
  }, seen);
  await expect.poll(() => page.locator('.gd-thing').evaluate(e => { const r = e.getBoundingClientRect(); return Math.round(r.bottom / r.height * 100); })).toBe(seen * 100);
  await expect.poll(() => shellTop(page)).toBe(0);
  await press(page, HOME, isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  expect(await flown(page)).toBe(who);
});
test('宇宙選單開著的時候按窗: 東西已經沉下去了, 飛回去的是小窗', async ({ page, isMobile }) => {
  await withRadio(page, isMobile);
  await openMenu(page);
  await press(page, HOME, isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  expect(await flown(page)).toBe('小窗');
});
// hand 手上那件還沒交給地面, carry 正在飛、內容還沒出現, show 快到了、角落剛出現
for (const when of ['hand', 'carry', 'show']) test(`東西還在飛過來就按窗 (${when}): 從飛到的那裡折回去`, async ({ page, isMobile }) => {
  test.slow();
  await page.addInitScript(LANDING);
  await page.addInitScript(when => {
    if (location.pathname === '/') return;
    const one = (q: string) => document.querySelector<HTMLElement>(q), box = (e: Element) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width]; };
    const now = () => one('#gd-hand') ? 'hand' : !one('.gd-aloft') ? '' : one('html.gd-carry') ? 'carry' : 'show';
    const look = () => {
      if (now() !== when || !(window as any).__ground) return void requestAnimationFrame(look);
      // 手上那件出現的那一刻, 跟地上那件一定在同一個地方
      new MutationObserver((_, o) => {
        const held = one('#gd-hand .held'), thing = one('.gd-thing');
        if (!held || !thing) return;
        o.disconnect(); sessionStorage.setItem('__turned', JSON.stringify([box(held), box(thing), thing.getAnimations().length]));
      }).observe(document.documentElement, { childList: true });
      one('.sh-corner-home')!.click();
    };
    look();
  }, when);
  await openRoom(page);
  await page.locator('.rm-hs[data-k="radio"]').scrollIntoViewIfNeeded();
  await press(page, '.rm-hs[data-k="radio"]', isMobile);
  await page.waitForURL(u => u.pathname !== '/', { timeout: T });
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  expect(await flown(page)).toBe('radio');
  if (when !== 'hand') {
    const [held, thing, moving] = JSON.parse((await page.evaluate(() => sessionStorage.getItem('__turned')))!) as [number[], number[], number];
    held.forEach((v, i) => expect(Math.abs(v - thing[i]), `手上的在 ${held}, 地上那件在 ${thing}`).toBeLessThan(1));
    expect(moving, '還沒停好就折回去').toBe(1);
  }
  const { at } = ground.things.radio.room, landed = await page.evaluate(() => (window as any).__landed as number[]);
  at.slice(0, 3).forEach((v: number, i: number) => expect(Math.abs(landed[i] - v), `飛回去停在 ${landed}, 應該是 ${at}`).toBeLessThan(1.5));
});
test('點窗回房間: 這次還沒推過窗的停在屋子外面, 推開以後再點就直接在房間裡', async ({ page, isMobile }) => {
  await page.goto('/kwic/');
  await press(page, '.sh-corner-home', isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  await expect(html(page)).toHaveClass(/rm-intro/);
  await expect(page.locator('.rm-out')).toBeVisible();
  await press(page, '.rm-grab', isMobile);
  await expect(html(page)).not.toHaveClass(/rm-intro/, { timeout: T });
  await page.goto('/404.html');   // 沒有地面的頁, 動畫那支是碰到窗才載的
  await press(page, '.sh-corner-home', isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  await expect(page.locator('.rm-out')).toHaveCount(0);
});

/* ---------- 不要動畫、沒有 JS ---------- */
test.describe('減少動態', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('東西直接站好、直接回房間', async ({ page, isMobile }) => {
    await openRoom(page);
    await page.locator('.rm-hs[data-k="cabinet"]').scrollIntoViewIfNeeded();
    await press(page, '.rm-hs[data-k="cabinet"]', isMobile);
    await page.waitForURL('**/kwic/');
    await expect(page.locator('.gd-thing')).toBeVisible();
    expect(await page.evaluate(() => ({ moving: document.documentElement.className.match(/\bgd-(carry|fly|show)\b/), hand: !!document.querySelector('#gd-hand'),
      running: document.getAnimations().filter(a => a.playState === 'running').length }))).toEqual({ moving: null, hand: false, running: 0 });
    await press(page, HOME, isMobile);
    await page.waitForURL(u => u.pathname === '/');
    await expect(page.locator('.rm-stage')).toBeVisible();
    await expect(page.locator('#gd-hand')).toHaveCount(0);
  });
});
test.describe('沒有 JS', () => {
  test.use({ javaScriptEnabled: false });
  test('兩個角落和後面的底一直都在, 角落是一般的連結', async ({ page }) => {
    await page.goto('/extras/');
    expect(await band(page)).toBeGreaterThan(.7);
    await expect(page.locator('.sh-corner-home')).toHaveAttribute('href', '/');
    await expect(page.locator('.gd-hull')).toBeVisible();
  });
});
