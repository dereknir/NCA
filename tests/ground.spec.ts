import { test, expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
import { FINE, groundOf, groundParts, headHTML, roomCarry, rootAttrs } from '../src/lib/ground.mjs';
import { putGround } from '../src/integrations/static-ground.mjs';
import { hallRows } from '../src/lib/liveHall';
import { isMoved } from './moved';

// 每一頁站在一顆星球上: 地面在 HTML 裡就有, 停著船; 從房間點東西來的換成那樣東西 (src/data/ground.json)。
// 停好的樣子在這裡擋; 房間怎麼把目的地交過來 (sessionStorage 的 gd-via) 這裡直接填。
const ground = JSON.parse(readFileSync('src/data/ground.json', 'utf8')) as { worlds: Record<string, any>; pages: Record<string, { world: string; thing?: { id: string } }>; things: Record<string, unknown> };
const REAL: Record<string, string> = { '/translations/tags/*': '/translations/tags/city', '/live/full/*': '/live/full/nishina-1999' };
const HELD = hallRows().partial.find(r => r.playable)?.href;   // 留席裡播得了的 (都湊齊了就沒有)
if (HELD) REAL['/live/partial/*'] = HELD.replace(/\/$/, '');
const PAGES = Object.entries(ground.pages).filter(([key]) => !key.endsWith('/*') || REAL[key]).map(([key, p]) => ({ path: `${REAL[key] ?? key}/`, world: p.world, thing: p.thing?.id }));
const STAND = PAGES.filter(p => p.world !== 'hall');
const STATIC = ['/lyric-universe/', '/kwic/', '/star-map/', '/live/timeline/', '/live/concerts/', '/live/footprint/', '/gacha/'];

// 月曆的日期、海報的封面是房間畫好交過來的 (gd-print), 這裡給一張空的圖
const PRINT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const fromRoom = (page: Page, path: string) => page.addInitScript(([p, print]) => {
  if (sessionStorage.seeded) return;
  sessionStorage.seeded = '1'; sessionStorage.setItem('gd-via', p);
  for (const id of ['calendar', 'poster']) sessionStorage.setItem(`gd-print:${id}`, print);
}, [path, PRINT]);
/** 抓了哪些地面的圖 (不含每一頁都有的兩個角落) */
function groundImages(page: Page) {
  const got: string[] = [], failed: string[] = [];
  page.on('response', r => {
    const name = r.url().split('/img/ground/')[1]?.split('?')[0];
    if (!name || name.startsWith('corner-')) return;
    got.push(name);
    if (r.status() >= 400) failed.push(name);
  });
  return { got, failed };
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
});

/** 地上站著的只是風景: 沒有連結和按鈕, 鍵盤不停, 報讀軟體不念, 點下去點到的是底下的東西 */
async function scenery(page: Page, q: string) {
  await expect(page.locator('body :is(a, button, [href], [tabindex], [role])[class*="gd-"], body [class*="gd-"] :is(a, button, [href], [tabindex], [role])')).toHaveCount(0);
  expect(await page.locator(q).evaluate(e => {
    const r = e.getBoundingClientRect(), hit: string[] = [];
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
      const at = document.elementFromPoint(r.left + r.width * i / 8, r.top + r.height * j / 8)?.closest('[class*="gd-"]:not(html)');
      if (at) hit.push(at.className);
    }
    return { quiet: !!e.closest('[aria-hidden="true"]'), cursor: getComputedStyle(e).cursor, hit };
  }), q).toEqual({ quiet: true, cursor: 'auto', hit: [] });
}

for (const { path, thing } of STAND) {
  test(`${path} 直接打開: 停著船, 只是風景, 只抓船用到的圖`, async ({ page }) => {
    const img = groundImages(page);
    await page.goto(path);
    await expect(page.locator('.gd-hull')).toBeVisible();
    await scenery(page, '.gd-ship');
    await expect(page.locator('.gd-land')).toBeVisible();
    await expect(page.locator('.gd-if-room').filter({ visible: true })).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(img.failed).toEqual([]);
    expect(img.got.some(n => /^ship/.test(n)), `沒抓到船: ${img.got}`).toBe(true);
    expect(img.got.filter(n => n.startsWith('things/') || (n.includes('shade-') && !n.includes('shade-ship'))), '沒站著的東西不用抓').toEqual([]);
  });

  if (thing) test(`${path} 從房間來: 站著帶來的東西, 只是風景, 不抓船的圖`, async ({ page }) => {
    const img = groundImages(page);
    await fromRoom(page, path);
    await page.goto(path);
    const spot = page.locator('.gd-thing');
    await expect(spot).toBeVisible();
    await scenery(page, '.gd-thing');
    await expect(page.locator('.gd-if-ship').filter({ visible: true })).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(img.failed).toEqual([]);
    if (thing !== 'calendar') expect(img.got.some(n => n.startsWith('things/'))).toBe(true);   // 月曆的圖是房間交過來的
    expect(img.got.filter(n => /ship/.test(n))).toEqual([]);
  });
}

test('重新整理還是同一種; 從別頁點過來的是船, 按上一頁回來又是帶來的東西', async ({ page }) => {
  await fromRoom(page, '/extras/');
  await page.goto('/extras/');
  await expect(page.locator('html')).toHaveClass(/gd-by-room/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/gd-by-room/);
  await page.goto('/setlists/');
  await expect(page.locator('html')).not.toHaveClass(/gd-by-room/);
  await page.goBack();
  await expect(page.locator('html')).toHaveClass(/gd-by-room/);
  await page.goto('/extras/?again');
  await expect(page.locator('html')).not.toHaveClass(/gd-by-room/);
});

for (const path of ['/live/full/nishina-1999/', ...(HELD ? [HELD] : [])]) test(`${path} 播放頁: 從房間帶來的海報靠在舞台前緣; 直接打開的、手機畫面用的那種 (?embed=1) 沒有`, async ({ page, isMobile }) => {
  const poster = page.locator('.gd-thing');
  await page.goto(path);
  await expect(poster).toBeHidden();
  await page.evaluate(([p, print]) => { sessionStorage.setItem('gd-via', p); sessionStorage.setItem('gd-print:poster', print); }, [path, PRINT]);
  await page.goto(`${path}?room`);
  await expect(poster).toBeVisible();
  await scenery(page, '.gd-thing');
  if (!isMobile) {   // 腳在舞台前緣的線上: 觀眾席再往上 48px
    const [b, seats] = [await poster.boundingBox(), await page.locator('.hl-seats').boundingBox()];
    expect(Math.abs(b!.y + b!.height - (seats!.y - 48))).toBeLessThanOrEqual(1);
  }
  await page.evaluate(p => sessionStorage.setItem('gd-via', p), path);
  await page.goto(`${path}?embed=1`);
  await expect(poster).toBeHidden();
  await expect(page.locator('.sh-corner')).toBeHidden();
});

test('年表頁的鬧鐘: 數字是現在的時間, 會走; 停著船的時候不載那支程式', async ({ page }) => {
  let asked = 0;
  page.on('request', r => { if (r.url().endsWith('/js/clock.js')) asked++; });
  await page.goto('/live/timeline/');
  await page.waitForLoadState('networkidle');
  expect(asked).toBe(0);
  await page.evaluate(() => sessionStorage.setItem('gd-via', '/live/timeline/'));
  await page.goto('/live/timeline/?room');
  const lit = () => page.locator('.gd-digits').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, 50, 16).data.join().length);
  const inked = () => page.locator('.gd-digits').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, 50, 16).data.some(v => v > 0));
  await expect.poll(inked).toBe(true);
  const first = await lit();
  await expect.poll(lit, { timeout: 4000 }).not.toBe(first);   // 冒號一秒亮、一秒暗
});

test('標題底下的說明只折在標點和空格, 不把一個詞切成兩半', async ({ page, isMobile }) => {
  test.slow();
  const split: string[] = [];
  for (const path of [...STAND.map(p => p.path), '/live/partial/', '/404.html']) {
    await page.goto(path);
    for (const width of isMobile ? [390, 360] : [1440, 820]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => document.fonts.ready);
      // 每一行從第幾個字開始: 看每個字的上緣
      const cuts = await page.evaluate(() => [...document.querySelectorAll('.sh-desc:not(.off)')].flatMap(e => {
        const text = e.firstChild as Text, one = document.createRange(), out: string[][] = [];
        let y = -1;
        for (let i = 0; i < text.length; i++) {
          one.setStart(text, i); one.setEnd(text, i + 1);
          const r = one.getClientRects()[0];
          if (!r?.width) continue;
          if (y >= 0 && r.top > y + 8) out.push([text.data.slice(0, i), text.data.slice(i)]);
          y = r.top;
        }
        return out;
      }));
      const word = /[\p{L}\p{N}]/u;
      for (const [a, b] of cuts) if ((word.test(a.at(-1)!) && word.test(b[0])) || /^.[、，。]/u.test(b)) split.push(`${path} ${width}: ${a.slice(-6)}／${b.slice(0, 6)}`);
    }
  }
  expect(split).toEqual([]);
});

test.describe('沒有 JS', () => {
  test.use({ javaScriptEnabled: false });
  for (const { path } of STAND) test(`${path} 地面和船都看得到, 整艘在畫面裡`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('.gd-land')).toBeVisible();
    const box = (await page.locator('.gd-hull').boundingBox())!, w = page.viewportSize()!.width;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(w);
  });
});

/* ---------- 兩個角落 ---------- */
test('兩個角落: 每一頁都在左上和右上; 房間沒有', async ({ page }) => {
  for (const path of [...PAGES.map(p => p.path), '/translations/nishina-1999/', '/404.html']) {
    await page.goto(path);
    const home = page.locator('.sh-corner-home'), uni = page.locator('.sh-corner-uni');
    await expect(home, path).toBeVisible();
    await expect(home, path).toHaveAccessibleName('西窗：房間');
    await expect(home, path).toHaveAttribute('href', '/');
    await expect(uni, path).toHaveAccessibleName('宇宙');
    await expect(uni, path).toHaveAttribute('href', '/galaxy/');
    const hit = await page.evaluate(() => {
      const r = (e: Element) => e.getBoundingClientRect(), W = document.documentElement.clientWidth;
      const [h, u] = ['.sh-corner-home', '.sh-corner-uni'].map(q => r(document.querySelector(q)!));
      return { left: h.left, right: W - u.right, top: [h.top, u.top], tall: Math.min(h.height, u.height) };
    });
    expect(hit, path).toEqual({ left: 0, right: 0, top: [0, 0], tall: 56 });
  }
  await page.goto('/');
  await expect(page.locator('.sh-corner')).toHaveCount(0);
});

test('標題區的星星: 兩個角落周圍、一行字的左右沒有, 天色的圖上緣沒有只剩半顆的; 捲下去再改大小也一樣', async ({ page, isMobile }) => {
  test.slow();
  // 星星在畫布的哪幾格, 光暈也算。閃的時候只會換小一號, 所以看一次就好
  const look = () => page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.sh-hero-bg > canvas')!, bg = c.parentElement!, b = bg.getBoundingClientRect(), k = b.height / c.height, w = b.width / c.width;
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height), top = b.top + scrollY, air = bg.querySelector<HTMLElement>('.gd-air')?.offsetTop ?? -99;
    const corners = [...document.querySelectorAll<HTMLElement>('.sh-corner > a')].map(a => [a.offsetLeft, a.offsetLeft + a.offsetWidth, a.offsetHeight]);
    const lines: DOMRect[] = [], walk = document.createTreeWalker(document.querySelector('.sh-hero-inner')!, NodeFilter.SHOW_TEXT), range = document.createRange();
    for (let n; (n = walk.nextNode());) if (n.nodeValue!.trim()) { range.selectNodeContents(n); lines.push(...range.getClientRects()); }
    const out = { all: 0, near: [] as number[][], half: [] as number[][], stop: [] as number[][] };
    for (let i = 3; i < data.length; i += 4) if (data[i]) {
      const n = i >> 2, x = b.left + n % c.width * w, y = (n / c.width | 0) * k;
      out.all++;
      if (corners.some(([l, r, h]) => x + w > l && x < r && top + y < h)) out.near.push([x, y]);
      if (y < air - 1 && y + k > air + 1) out.half.push([x, y]);
      if (lines.some(q => q.width && x + w > q.left - 24 && x < q.right + 24 && b.top + y + k > q.top && b.top + y < q.bottom)) out.stop.push([x, y]);
    }
    return out;
  });
  const bad: string[] = [];
  for (const path of ['/live/', '/live/full/', '/translations/', '/setlists/', '/about/how-nca-works/', '/lyric-universe/', '/year/2026/', '/404.html']) for (const [width, height] of isMobile ? [[390, 844], [844, 390]] : [[1440, 789], [820, 1180]]) {
    await page.setViewportSize({ width, height });
    await page.goto(path);
    await expect(page.locator('.sh-hero-bg > canvas')).toBeAttached();
    await expect.poll(async () => (await look()).all).toBeGreaterThan(10);
    await page.evaluate(() => document.fonts.ready);
    const now = await look();
    if (now.near.length || now.half.length || now.stop.length) bad.push(`${path} ${width}: 角落 ${now.near.length} 顆, 半顆 ${now.half.length} 顆, 字的左右 ${now.stop.length} 顆`);
    if (path !== '/setlists/') continue;
    await page.evaluate(() => scrollTo(0, 300));
    await page.setViewportSize({ width: width - 40, height });
    await page.waitForTimeout(300);
    const later = (await look()).near.length;
    if (later) bad.push(`${path} ${width - 40}, 捲下去以後: 角落 ${later} 顆`);
  }
  expect(bad).toEqual([]);
});

/* ---------- 版面自己量的兩頁 ---------- */
test('星圖: 躺下以後地面、船 (或帶來的窗)、天王星都出了畫面; 站著的時候天王星不碰到標題和按鈕', async ({ page, isMobile }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: 'reduce' });   // 直接躺好
  const sizes = isMobile ? [[390, 844], [360, 740], [844, 390]] : [[1440, 900], [1024, 768], [1280, 720], [1180, 620], [1920, 1080], [2048, 1000]];
  for (const room of [false, true]) for (const [width, height] of sizes) {
    const where = `${width}×${height} ${room ? '窗' : '船'}`;
    await page.setViewportSize({ width, height });
    await page.goto('/star-map/');
    if (room) { await page.evaluate(() => sessionStorage.setItem('gd-via', '/star-map/')); await page.goto('/star-map/?room'); }
    await expect(page.locator('html'), where).toHaveClass(/sky-up/);
    expect(await page.evaluate(() => [...document.querySelectorAll('.gd-body, .gd-land, .gd-ship, .gd-thing, .gd-prop')].filter(e => getComputedStyle(e).visibility !== 'hidden').length), where).toBe(0);
    await page.getByRole('button', { name: '地面' }).click();
    await expect(page.locator('html'), where).not.toHaveClass(/sky-up|lying/);
    const seen = await page.evaluate(async () => {
      const planet = document.querySelector('.gd-body')!.getBoundingClientRect(), box = (e: Element) => { const words = document.createRange(); words.selectNodeContents(e); return (e.matches('.sh-title') ? words : e).getBoundingClientRect(); };   // 標題量字本身, 它的框一路到右邊
      // 環和星球之間是空的: 看真的有顏色的點
      const im = new Image(); im.src = getComputedStyle(document.querySelector('.gd-body')!).backgroundImage.slice(5, -2); await im.decode();
      const g = Object.assign(document.createElement('canvas'), { width: planet.width, height: planet.height }).getContext('2d')!; g.drawImage(im, 0, 0, planet.width, planet.height);
      const hit = (e: Element) => { const r = box(e); return r.width && g.getImageData(r.left - planet.left, r.top - planet.top, r.width, r.height).data.some((v, i) => i % 4 === 3 && v); };
      return { land: getComputedStyle(document.querySelector('.gd-land')!).visibility, over: innerHeight < 500 ? [] : [...document.querySelectorAll('.sh-corner > a, #find button, .sh-title')].filter(hit).map(e => e.className) };
    });
    expect(seen, where).toEqual({ land: 'visible', over: [] });
  }
});

test('扭蛋: 木星不碰到兩個角落, 兩張只抓一張; 船的腳踩在地面圖的同一列', async ({ page }) => {
  const img = groundImages(page);
  await page.goto('/gacha/');
  await expect(page.locator('html')).not.toHaveClass(/gd-measure/);
  await page.waitForLoadState('networkidle');
  expect(img.got.filter(n => /jupiter/.test(n))).toHaveLength(1);
  const gap = await page.evaluate(() => {
    const j = document.querySelector('.gd-sky')!.getBoundingClientRect(), r = j.width / 2, x = j.left + r, y = j.top + r;
    return Math.min(...[...document.querySelectorAll('.sh-corner > a')].map(a => { const b = a.getBoundingClientRect(); return Math.hypot(Math.max(b.left, Math.min(x, b.right)) - x, Math.max(b.top, Math.min(y, b.bottom)) - y) - r; }));
  });
  expect(gap).toBeGreaterThanOrEqual(0);
});

test('扭蛋: 往下移過的木星整顆在提示列底下, 頂端不會被墊的底切平; 大紅斑不沉到地平線下', async ({ page, isMobile }) => {
  for (const [width, height] of isMobile ? [[390, 844], [360, 740], [320, 640]] : [[1512, 861], [1440, 789], [1280, 720], [1024, 768], [820, 1180], [1280, 620], [1440, 700], [1920, 700], [2560, 1240], [2560, 1305], [1280, 1271]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/gacha/');
    await expect(page.locator('html')).toHaveClass(/gd-low/);
    const at = await page.evaluate(() => {
      const box = (c: string) => document.querySelector(c)!.getBoundingClientRect(), sky = box('.gd-sky');
      return { gap: sky.top - box('.sh-hero--line').bottom, cell: sky.width / 196, spot: sky.top + sky.height * 70 / 196, land: box('.gd-land').top + box('.gd-land').height * 107 / 300 };   // 圖上的列: 大紅斑到第 70 列, 地面最高的石頭從第 107 列開始
    });
    expect(at.gap, `${width} 木星的頂端離提示列`).toBeGreaterThanOrEqual(-.5);
    expect(at.gap, `${width} 不多移`).toBeLessThan(at.cell);
    expect(at.spot, `${width} 大紅斑的下緣`).toBeLessThan(at.land);
  }
});

test('扭蛋: 提示列墊的底那裡沒有星星, 不會露出半顆', async ({ page, isMobile }) => {
  for (const [width, height] of isMobile ? [[390, 844], [320, 640]] : [[1440, 789], [1366, 668], [1280, 720]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/gacha/');
    await page.evaluate(() => document.fonts.ready);
    const { total, under, front } = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('.gd-scene canvas')!, at = c.getBoundingClientRect(), cell = at.width / c.width, p = document.querySelector(innerWidth < 761 ? '.sh-hero--line' : '.sh-hero--line .sh-prompt')!.getBoundingClientRect();   // 手機整條都墊
      const dots = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, stars: number[][] = [];
      for (let i = 0; i < c.width * c.height; i++) if (dots[i * 4 + 3]) stars.push([at.left + i % c.width * cell, at.top + Math.floor(i / c.width) * cell]);
      return { total: stars.length, under: stars.filter(([x, y]) => x + cell > p.left - 12 && x < p.right + 12 && y + cell > p.top + .5 && y < p.bottom - .5), front: document.querySelectorAll('.sh-hero-bg canvas').length };
    });
    expect(total, `${width}`).toBeGreaterThan(20);
    expect(under, `${width}`).toEqual([]);
    expect(front, '標題區不另外畫一層, 不然星星會壓在木星上').toBe(0);
  }
});

test('扭蛋: 提示列的暗底只墊在字後面, 不把木星橫切成兩半; 手機整條都墊', async ({ page, isMobile }) => {
  for (const [width, height] of isMobile ? [[390, 844], [360, 740]] : [[1728, 996], [1440, 789], [820, 1180]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/gacha/');
    const row = await page.evaluate(() => {
      const line = document.querySelector('.sh-hero--line')!, prompt = line.querySelector('.sh-prompt')!, text = document.createRange();
      text.selectNodeContents(prompt);
      const alpha = (e: Element) => +(getComputedStyle(e).backgroundColor.match(/[\d.]+(?=\)$)/)?.[0] ?? 1);
      const { borderImageSource, borderImageOutset } = getComputedStyle(prompt), box = prompt.getBoundingClientRect();
      return { line: alpha(line), prompt: +(borderImageSource.match(/rgba\(10, 11, 20, ([\d.]+)\)/)?.[1] ?? 0), out: borderImageOutset, spare: box.width - text.getBoundingClientRect().width };
    });
    expect(row.line > 0, `${width} 整條的底`).toBe(isMobile);
    if (!isMobile) {
      expect(row.prompt, `${width} 字後面的底`).toBeGreaterThan(.8);
      expect(row.spare, `${width} 比字寬多少`).toBeLessThanOrEqual(12);
      expect(row.out, `${width} 左右各多墊一點`).toBe('0 12px');
    }
  }
});

// 翻譯頁那一圈換頁不會重新載入: 有人抓著舊頁的一張畫布, 舊的那一整頁就跟著留在記憶體裡, 越逛越多
test('翻譯頁之間來回換頁: 舊的天空畫布一張都不留', async ({ page, context }) => {
  await page.goto('/translations/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { (window as any).__same = true; });
  for (let i = 0; i < 3; i++) for (const to of ['/translations/nishina-1999/', '/translations/']) {
    await page.evaluate((href) => { const a = document.createElement('a'); a.href = href; document.body.append(a); a.click(); }, to);
    await page.waitForURL(`**${to}`);
    if (to === '/translations/') await expect.poll(() => page.evaluate(() => (document.querySelector('.sh-hero-bg canvas') as any)?.stars?.list.length ?? 0), '新的天空畫好了').toBeGreaterThan(0);
  }
  expect(await page.evaluate(() => (window as any).__same), '都沒有重新載入').toBe(true);
  const cdp = await context.newCDPSession(page);
  const left = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'HTMLCanvasElement.prototype' }), { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: result.objectId! });
    const n = await cdp.send('Runtime.callFunctionOn', { objectId: objects.objectId!, functionDeclaration: 'function () { return this.filter((c) => c.stars && !c.isConnected).length; }', returnByValue: true });
    await cdp.send('Runtime.releaseObject', { objectId: objects.objectId! });
    return n.result.value as number;
  };
  await expect.poll(left, '不在頁面上、還留著的天空').toBe(0);
});
test('換頁的時候, 標題區的風景跟整頁一起淡; 自己一層的只有標題、頁首、角落和封面: 只有下一頁才有的那一層會蓋在最上面', async ({ page }) => {
  for (const path of [...STAND.map(s => s.path), '/translations/nishina-momo/', '/translations/tags/city/', '/about/how-nca-works/', '/no-such-page/']) {
    await page.goto(path);
    const own = await page.evaluate(() => [...document.querySelectorAll('body *')].map(e => getComputedStyle(e).viewTransitionName).filter(n => n !== 'none'));
    expect(own.filter(n => !/^(sh-title|sh-header|sh-corner|cover-.+)$/.test(n)), path).toEqual([]);
  }
});
test('換頁的時候, 新的一頁蓋上去、舊的不淡出: 同一顆星球的風景中間不會暗一下; 封面照樣自己移動', async ({ page }) => {
  for (const path of ['/live/', '/live/concerts/']) {   // 一般的頁和自己一份 HTML 的頁
    await page.goto(path);
    const got = await page.evaluate(async () => {
      const change = document.startViewTransition(() => {});
      await change.ready;
      const look = ['old', 'new'].map(k => getComputedStyle(document.documentElement, `::view-transition-${k}(root)`)).map(s => [s.animationName, s.mixBlendMode, s.animationTimingFunction]);
      change.skipTransition();
      return look;
    });
    expect(got, path).toEqual([['none', 'normal', 'ease'], ['sh-vt-in', 'normal', 'steps(4)']]);
  }
});

/* ---------- 資料、圖、靜態頁 ---------- */
test('有一整片天色的頁先抓地面: 天色先到的話, 地面的位置會露出一大片亮的', async ({ page, isMobile }) => {
  test.skip(isMobile, '同一份 HTML, 跑一次就好');
  for (const { path, world } of STAND) {
    const asked: string[] = [], hear = (r: { url(): string }) => { if (/\/img\/ground\/\w+\/(ground|air)\.webp/.test(r.url())) asked.push(new URL(r.url()).pathname); };
    page.on('request', hear);
    await page.goto(path, { waitUntil: 'networkidle' });
    page.off('request', hear);
    const land = `/img/ground/${world}/ground.webp`;
    expect(await page.locator('link[rel="preload"][as="image"][href*="/img/ground/"]').evaluateAll(l => l.map(e => e.getAttribute('href')!.replace(/\?v=\w{6}$/, ''))), path).toEqual(ground.worlds[world].air ? [land, land.replace('.webp', '-25.webp')] : []);
    if (ground.worlds[world].air) expect(asked, `${path} 各抓一次, 地面在前`).toEqual([land, `/img/ground/${world}/air.webp`]);
  }
});

// 一格切成 2×2 個點的圖, 在放大 125% 的螢幕上一格是 5 個螢幕點, 分不平均, 線會有粗有細: 那時候整頁都要換成 2.5×2.5 的那一份 (-25), 一張都不能混
for (const [scale, fine] of [[1, false], [1.25, true], [1.5, false], [2, false], [2.5, true]] as const) test(`螢幕 ${scale} 倍: 地面的圖整頁都用${fine ? '細的' : '平常的'}那一份`, async ({ browser, isMobile }) => {
  test.skip(isMobile, '自己開視窗, 跑一次就好');
  test.setTimeout(120_000);   // 十二頁各開兩次
  const context = await browser.newContext({ deviceScaleFactor: scale, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }), page = await context.newPage(), { got, failed } = groundImages(page);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  for (const { path } of STAND) for (const room of [false, true]) {
    await page.goto('/site-index.json');   // 離開上一頁; 這裡沒有別的東西要載
    got.length = 0;
    await page.evaluate(([p, print, yes]) => { sessionStorage.clear(); if (yes) { sessionStorage.setItem('gd-via', p); for (const id of ['calendar', 'poster']) sessionStorage.setItem(`gd-print:${id}`, print); } }, [path, PRINT, room ? '1' : ''] as const);
    await page.goto(path, { waitUntil: 'networkidle' });
    expect(got.length, path).toBeGreaterThan(2);
    expect(got.filter(n => n.endsWith('-25.webp') !== fine), `${path}${room ? ' 從房間來' : ''}`).toEqual([]);
  }
  expect(failed).toEqual([]);
  await context.close();
});

// 扭蛋機那頁在矮的視窗自己挑 (gd-20、gd-25), 跟上面的倍率剛好相反: 一樣一張都不能混
for (const [scale, width, height, fine] of [[1, 1280, 720, true], [1.25, 1536, 730, false]] as const) test(`扭蛋 ${width}×${height} 螢幕 ${scale} 倍: 整頁都用${fine ? '細的' : '平常的'}那一份`, async ({ browser, isMobile }) => {
  test.skip(isMobile, '自己開視窗, 跑一次就好');
  const context = await browser.newContext({ deviceScaleFactor: scale, viewport: { width, height }, serviceWorkers: 'block' }), page = await context.newPage(), { got, failed } = groundImages(page);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  for (const room of [false, true]) {
    got.length = 0;
    await page.goto('/404.html');
    await page.evaluate(yes => { sessionStorage.clear(); if (yes) sessionStorage.setItem('gd-via', '/gacha/'); }, room);
    got.length = 0;
    await page.goto('/gacha/', { waitUntil: 'networkidle' });
    expect(got.length).toBeGreaterThan(2);
    expect(got.filter(n => n.endsWith('-25.webp') !== fine), room ? '從房間來' : '').toEqual([]);
  }
  expect(failed).toEqual([]);
  await context.close();
});

test('挑哪一份圖的條件, 樣式檔和程式寫的是同一句', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  expect(readFileSync('public/css/ground.css', 'utf8')).toContain(`@media ${FINE} {`);
  expect(readFileSync('public/gacha/index.html', 'utf8')).toContain(`matchMedia('${FINE}')`);
});

// 扭蛋機是畫布: 一格也切成 2 或 2.5 個點, 跟後面的地面同一種; 左上角要落在整個螢幕點上, 不然細的線會糊
const machineOf = (page: Page) => page.evaluate(() => {
  const m = document.getElementById('machine') as HTMLCanvasElement, r = m.getBoundingClientRect(), css = getComputedStyle(document.documentElement), v = (n: string) => parseFloat(css.getPropertyValue(n)), k = devicePixelRatio;
  const off = (n: number) => Math.abs(n * k - Math.round(n * k));
  return { size: [m.width, m.height], point: r.width * k / m.width, fit: document.body.offsetHeight <= innerHeight, land: getComputedStyle(document.querySelector('.gd-land')!).backgroundImage.includes('-25.webp'), drawn: m.getContext('2d')!.getImageData(m.width >> 1, m.height >> 1, 1, 1).data[3], off: Math.max(off(r.left + scrollX), off(r.top + scrollY)),
    cell: r.width / 160 - v('--gd-c'), foot: (r.left + scrollX + r.width / 2 - v('--gx')) / v('--gd-c'), floor: (r.top + scrollY + r.height * 143 / 148 - v('--gy')) / v('--gd-c') };
});
async function machineStands(page: Page, points: number, when: string) {
  await expect.poll(async () => { const m = await machineOf(page); return [m.size, m.drawn]; }, when).toEqual([[160 * points, 148 * points], 255]);
  const m = await machineOf(page);
  expect(m.off, `${when}: 對齊螢幕點`).toBeLessThan(.02);
  expect(Math.abs(m.point - Math.round(m.point)), `${when}: 圖上一點是整數個螢幕點 (${m.point})`).toBeLessThan(.001);
  expect(m.land, `${when}: 地面跟機台用同一套圖`).toBe(points === 2.5);
  expect(Math.abs(m.cell), `${when}: 一格跟地面一樣大`).toBeLessThan(.001);
  expect(Math.abs(m.foot - 275), `${when}: 左右站在同一個地方`).toBeLessThan(.3);
  expect(Math.abs(m.floor - 174), `${when}: 腳踩在地上`).toBeLessThan(.3);
}
for (const [scale, width, height, fine] of [[1, 1440, 900, false], [1.25, 2048, 1000, true], [2, 1470, 840, false], [2, 820, 1180, false], [3, 390, 844, false],
  // 矮的視窗放不下 4px 一格: 一格小一點, 一點還是整數個螢幕點
  [1, 1280, 660, true], [1, 1280, 720, true], [1, 1366, 768, true], [1.25, 1536, 730, false], [1.25, 1280, 660, false], [1.5, 1280, 720, false], [1.75, 1097, 617, true], [2, 1280, 720, false],
  [1, 1280, 620, true], [1.25, 1280, 620, false], [1.5, 1280, 620, false], [2, 1280, 620, false]] as const) {
  test(`扭蛋機 ${width}×${height} 螢幕 ${scale} 倍: 用${fine ? '細的' : '平常的'}那一份, 站在地面上、對齊螢幕點`, async ({ browser, isMobile }) => {
    test.skip(isMobile, '自己開視窗, 跑一次就好');
    const context = await browser.newContext({ deviceScaleFactor: scale, viewport: { width, height }, serviceWorkers: 'block' }), page = await context.newPage(), got: string[] = [];
    page.on('request', r => { const m = r.url().match(/\/gacha\/art\/((?:machine|knob|capsule).*)/); if (m) got.push(m[1]); });
    await page.goto('/gacha/', { waitUntil: 'networkidle' });
    await machineStands(page, fine ? 2.5 : 2, '打開');
    expect(got.sort()).toEqual(['capsule', 'capsule-open', 'knob', 'machine'].map(n => `${n}${fine ? '-25' : ''}.webp`).sort());
    if (height >= 620 && width > 900) expect((await machineOf(page)).fit, '整頁一個畫面').toBe(true);
    await context.close();
  });
}
test('扭蛋: 地面鋪滿整個寬度, 左右兩邊不露出底色', async ({ page, isMobile }) => {
  for (const [width, height] of isMobile ? [[390, 844], [740, 360]] : [[901, 700], [1280, 720], [1366, 768], [1366, 650], [1440, 700], [1536, 790], [1920, 620], [1920, 700], [1920, 1080], [2560, 700], [2560, 1240], [3440, 1440]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/gacha/', { waitUntil: 'networkidle' });
    const land = await page.evaluate(() => { const r = document.querySelector('.gd-land')!.getBoundingClientRect(), c = r.width / 1040; return { y: Math.ceil(r.top + 120 * c), h: Math.floor(30 * c), w: document.documentElement.clientWidth, left: r.left, right: r.right }; });   // 圖上第 120 到 150 列: 整列都是冰原
    if (width <= 1920) expect([land.left <= 0, land.right >= land.w], `${width}×${height} 看得到左右相反的接縫`).toEqual([true, true]);
    await page.addStyleTag({ content: 'body > :not(.gd-scene){visibility:hidden!important}' });
    for (const x of [0, land.w - 4]) {
      const { data, info } = await sharp(await page.screenshot({ clip: { x, y: land.y, width: 4, height: land.h } })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let bare = 0; for (let i = 0; i < data.length; i += info.channels) if (data[i] + data[i + 1] + data[i + 2] < 70) bare++;
      expect(bare / (data.length / info.channels), `${width}×${height} ${x ? '右' : '左'}邊沒有地面的地方`).toBeLessThan(.5);
    }
  }
});
test('扭蛋機: 視窗拉矮再拉高, 機台和地面一起換大小、換圖', async ({ browser, isMobile }) => {
  test.skip(isMobile, '自己開視窗, 跑一次就好');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' }), page = await context.newPage();
  await page.goto('/gacha/', { waitUntil: 'networkidle' });
  await machineStands(page, 2, '高的');
  await page.setViewportSize({ width: 1440, height: 720 });
  await machineStands(page, 2.5, '拉矮');
  await page.setViewportSize({ width: 1440, height: 900 });
  await machineStands(page, 2, '拉高');
  await context.close();
});
test('扭蛋機: 視窗拖到另一種倍率的螢幕, 換成那一份圖; 拖回來再換回來', async ({ browser, isMobile }) => {
  test.skip(isMobile, '自己開視窗, 跑一次就好');
  const context = await browser.newContext({ deviceScaleFactor: 1.25, viewport: { width: 2048, height: 1000 }, serviceWorkers: 'block' }), page = await context.newPage(), cdp = await context.newCDPSession(page);
  const screen = (width: number, deviceScaleFactor: number) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor, mobile: false });
  await page.goto('/gacha/', { waitUntil: 'networkidle' });
  await machineStands(page, 2.5, '1.25 倍');
  await screen(1440, 2);
  await machineStands(page, 2, '拖到 2 倍');
  await screen(2048, 1.25);
  await machineStands(page, 2.5, '拖回 1.25 倍');
  await context.close();
});

test('靜態子站放進去的跟一般頁面同一支程式印的一樣', async ({ request, isMobile }) => {
  test.skip(isMobile, '只看 HTML, 跑一次就好');
  const corners = (await (await request.get('/about/')).text()).match(/<nav class="sh-corner"[\s\S]*?<\/nav>/)![0];
  for (const path of STATIC) {
    const html = (await (await request.get(path)).text()).replace(/(\/img\/ground\/[\w/-]+\.webp)\?v=\w+/g, '$1'), g = groundOf(ground, path);      // 建置的時候才加的代號不比
    expect(html, path).toContain(headHTML(g));
    expect(html, path).toContain(corners);
    expect(html, path).not.toContain('<!-- ground:');
    for (const v of Object.values(rootAttrs(g)).filter(Boolean)) expect(html.match(/<html[^>]*>/)![0], path).toContain(`"${v!.replaceAll('"', '&quot;')}"`);
    for (const piece of Object.values(groundParts(g))) expect(html, path).toContain(piece);
  }
});

test('靜態頁少了放地面的位置, 建置會停下來', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  const page = '<!DOCTYPE html><html lang="zh-Hant"><head></head><body><div class="sh-hd" aria-hidden="true"><div class="sh-prog"></div></div><!-- ground:scene --><!-- ground:spot --></body></html>';
  const put = (html: string, at = '/kwic/') => () => putGround(html, { page: at, ground, corners: '<nav></nav>' });
  expect(put(page)()).toContain('gd-land');
  expect(put(page.replace('<!-- ground:spot -->', ''))).toThrow(/ground:spot/);
  expect(put(page.replace('<div class="sh-hd" aria-hidden="true"><div class="sh-prog"></div></div>', ''))).toThrow(/sh-hd/);
  expect(put(`${page}<!-- ground:front -->`)).toThrow(/ground:front/);
  expect(put(page, '/nowhere/')).toThrow(/沒有這一頁/);
});

test('子頁跟上一層站在同一顆星球上', async ({ isMobile }) => {
  test.skip(isMobile, '不用瀏覽器, 跑一次就好');
  const { groups } = JSON.parse(readFileSync('src/data/site-nav.json', 'utf8')) as { groups: { items: { href: string; planet: string; sub?: { href: string }[] }[] }[] };
  const subs = groups.flatMap(g => g.items).flatMap(it => (it.sub ?? []).map(s => ({ ...it, page: s.href })));
  expect(subs.length).toBeGreaterThan(0);
  for (const { page, href, planet } of subs) {
    expect(groundOf(ground, page)?.id, page).toBe(groundOf(ground, href)!.id);
    expect(readFileSync(`dist${page}index.html`, 'utf8').match(/ data-planet="([^"]+)"/)?.[1], `${page} 標題區`).toBe(planet);
  }
});

test('湊齊的歌的留席舊網址只負責轉址: 沒有地面', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  for (const { song } of hallRows().full) {
    const file = `dist/live/partial/${song.id}/index.html`;
    expect(isMoved(file), file).toBe(true);
    expect(readFileSync(file, 'utf8'), file).not.toMatch(/ground\.(css|js)|class="gd-/);
  }
});

test('太空站後面的地球: 圖跟寫的一樣大, 弧線在圖裡面收完, 上緣沒有切平', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  const { w, h } = ground.worlds.station.bodies.find((b: { img: string }) => b.img === 'earth');
  for (const [cut, k] of [['', 2], ['-25', 2.5]] as const) {
    const { data, info } = await sharp(`public/img/ground/station/earth${cut}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([w * k, h * k]);
    const lit = Array.from({ length: info.width }, (_, x) => data[x * 4 + 3]).filter(Boolean).length;
    expect(lit, '第一列有顏色的點').toBe(0);
  }
});

// 每次都要問伺服器的話, Safari 換頁的時候不等它就先畫, 地面會暗一下。只有線上的主機照這份設定, 本機預覽沒有
test('地面的圖在瀏覽器留 10 分鐘; 跟著部署換的頁面、CSS、JS 不留', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const kept = (path: string) => headers.filter(h => new RegExp(`^${h.source}$`).test(path)).flatMap(h => h.headers).filter(h => h.key === 'Cache-Control').map(h => h.value);
  for (const f of ['ship.webp', 'mars/ground.webp', 'things/note-idle.webp']) expect(kept(`/img/ground/${f}`), f).toEqual(['public, max-age=600']);
  for (const f of ['/', '/live/', '/css/site-shell.css', '/js/ground.js', '/sw.js']) expect(kept(f), f).toEqual([]);
});

test('地面的圖網址都帶內容的代號, 全站同一個: 換了圖就是新網址, 不用整頁重新整理', async ({ page, isMobile }) => {
  test.skip(isMobile, '同一份檔案, 跑一次就好');
  const bare: string[] = [], seen = new Set<string>();
  for (const f of (readdirSync('dist', { recursive: true }) as string[]).filter(f => /\.(html|css|js)$/.test(f)))
    for (const [url, , v] of readFileSync(`dist/${f}`, 'utf8').matchAll(/\/img\/ground\/(\$\{[^}]*\}|[^\s"'`()<>?$])*\.webp(?:\?v=(\w+))?/g)) v ? seen.add(v) : bare.push(`${f} ${url}`);
  expect(bare).toEqual([]);
  expect([...seen]).toHaveLength(1);
  const asked: string[] = []; page.on('request', r => { if (r.url().includes('/img/ground/')) asked.push(r.url()); });
  await page.goto('/', { waitUntil: 'networkidle' }); await page.goto('/about/', { waitUntil: 'networkidle' });
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.filter(u => !u.endsWith(`?v=${[...seen][0]}`))).toEqual([]);
});

test('public/img/ground 的每一張圖都有頁面用到, 用到的都在', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  const files = (readdirSync('public/img/ground', { recursive: true }) as string[]).filter(f => f.endsWith('.webp')).map(f => f.replaceAll('\\', '/'));
  const source = ['public/css/ground.css', 'public/css/site-shell.css', 'public/gacha/index.html'].map(f => readFileSync(f, 'utf8')).join('')
    + PAGES.map(p => Object.values(groundParts(groundOf(ground, p.path))).join('')).join('');
  const used = new Set([...source.matchAll(/\/img\/ground\/([\w/-]+\.webp)/g)].map(m => m[1]));
  // 動起來才用到的: 船的火和光、吹起來的土、打開的動作、房間裁下來的那一塊的形狀、帶在路上的圖、櫃子裡面、名牌前面的星球
  for (const n of ['ship', 'ship-far']) used.add(`${n}-fire.webp`).add(`${n}-glow.webp`);
  for (const [w, { dust }] of Object.entries(ground.worlds)) if (dust?.length) used.add(`${w}/blow.webp`);
  for (const p of PAGES) { const act = groundOf(ground, p.path)!.thing?.act; for (const a of act ? [act, ...act.idle] : []) used.add(`things/${a.img}.webp`); }
  const { pages, things } = roomCarry(ground);
  for (const { id, img } of Object.values(pages).filter(p => p !== null)) {
    used.add(`things/${img ?? id}.webp`);
    if (!things[id].plain) used.add(`things/${id}-mask.webp`);
    if (things[id].inside) used.add(`things/${things[id].inside.img}.webp`);
  }
  for (const [, planet] of readFileSync('dist/index.html', 'utf8').matchAll(/data-planet="(\w+)"/g)) used.add(`planets/${planet}.webp`);
  // 每一張都有兩份 (-25 是放大 125% 的螢幕用的); 房間裁下來的形狀、櫃子裡面只有一份
  for (const f of [...used]) if (!/-mask\.|cabinet-in\.|-25\./.test(f)) used.add(f.replace('.webp', '-25.webp'));
  expect(files.filter(f => !used.has(f)), '沒有人用的圖').toEqual([]);
  expect([...used].filter(f => !files.includes(f)), '缺圖').toEqual([]);
});
