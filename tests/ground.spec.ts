import { test, expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
import { groundOf, groundParts, headHTML, roomCarry, rootAttrs } from '../src/lib/ground.mjs';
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
    const name = r.url().split('/img/ground/')[1];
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
  // 星星在畫布的哪幾格。閃得最暗也看得到 (濃度 .35), 所以看一次就好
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
test('星圖: 船 (和帶來的窗) 不蓋住任何一顆星和星座的名字', async ({ page, isMobile }) => {
  test.slow();
  const sizes = isMobile ? [[390, 844], [360, 740], [844, 390]] : [[1440, 900], [1024, 768], [1920, 1080]];
  for (const room of [false, true]) for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto('/star-map/');
    if (room) { await page.evaluate(() => sessionStorage.setItem('gd-via', '/star-map/')); await page.goto('/star-map/?room'); }
    await expect(page.locator('html')).not.toHaveClass(/gd-wait/);
    const covered = await page.evaluate(() => {
      const b = document.querySelector(document.documentElement.classList.contains('gd-by-room') ? '.gd-thing' : '.gd-ship')!.getBoundingClientRect();
      return [...document.querySelectorAll('#sky circle[aria-label], #sky text.cl')].filter(e => getComputedStyle(e).visibility !== 'hidden').map(e => e.getBoundingClientRect())
        .filter(r => r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom).length;
    });
    expect(covered, `${width}×${height} ${room ? '窗' : '船'}`).toBe(0);
  }
});

test('星圖: 天王星的環不穿過右上角的提示; 碰不到的大小整條都在', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有這一句');
  for (const [width, height, whole] of [[1280, 720, false], [1180, 620, false], [1440, 900, true], [1920, 1080, true]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/star-map/');
    await expect(page.locator('html')).not.toHaveClass(/gd-wait/);
    const seen = await page.evaluate(async () => {
      const planet = document.querySelector<HTMLElement>('.gd-body')!, box = planet.getBoundingClientRect(), text = document.createRange();
      text.selectNodeContents(document.querySelector('#side .ph')!);
      const im = new Image(), c = document.createElement('canvas'), t = text.getBoundingClientRect();
      im.src = getComputedStyle(planet).backgroundImage.slice(5, -2);
      await im.decode();
      c.width = im.width; c.height = im.height;
      const g = c.getContext('2d')!, cell = box.width / im.width, cut = parseFloat(getComputedStyle(planet).clipPath.match(/inset\(([\d.]+)px/)?.[1] ?? '0');
      g.drawImage(im, 0, 0);
      const { data } = g.getImageData(0, 0, im.width, im.height);
      let over = 0;
      for (let y = Math.round(cut / cell); y < im.height; y++) for (let x = 0; x < im.width; x++) {
        const left = box.left + x * cell, top = box.top + y * cell;
        if (data[(y * im.width + x) * 4 + 3] && left + cell > t.left && left < t.right && top + cell > t.top && top < t.bottom) over++;
      }
      return { over, cut };
    });
    expect(seen.over, `${width}×${height} 蓋到字的格`).toBe(0);
    expect(seen.cut === 0, `${width}×${height} 整條都在`).toBe(whole);
  }
});

test('星圖: 圖表元件沒載到, 地面照樣看得到', async ({ page }) => {
  await page.route('**/js/d3-star-map.min.js', route => route.abort());
  await page.goto('/star-map/');
  await expect(page.locator('#side')).toContainText('載入失敗');
  await expect(page.locator('html')).not.toHaveClass(/gd-wait/);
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
  for (const [width, height] of isMobile ? [[390, 844], [360, 740], [320, 640]] : [[1512, 861], [1440, 789], [1280, 720], [1024, 768], [820, 1180], [2560, 1240], [2560, 1305], [1280, 1271]]) {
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
    const { total, under } = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('.gd-scene canvas')!, at = c.getBoundingClientRect(), cell = at.width / c.width, p = document.querySelector('.sh-hero--line .sh-prompt')!.getBoundingClientRect();
      const dots = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, stars: number[][] = [];
      for (let i = 0; i < c.width * c.height; i++) if (dots[i * 4 + 3]) stars.push([at.left + i % c.width * cell, at.top + Math.floor(i / c.width) * cell]);
      return { total: stars.length, under: stars.filter(([x, y]) => x + cell > p.left - 12 && x < p.right + 12 && y + cell > p.top && y < p.bottom) };
    });
    expect(total, `${width}`).toBeGreaterThan(20);
    expect(under, `${width}`).toEqual([]);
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
    expect(await page.locator('link[rel="preload"][as="image"][href*="/img/ground/"]').evaluateAll(l => l.map(e => e.getAttribute('href'))), path).toEqual(ground.worlds[world].air ? [land] : []);
    if (ground.worlds[world].air) expect(asked, `${path} 各抓一次, 地面在前`).toEqual([land, `/img/ground/${world}/air.webp`]);
  }
});

test('靜態子站放進去的跟一般頁面同一支程式印的一樣', async ({ request, isMobile }) => {
  test.skip(isMobile, '只看 HTML, 跑一次就好');
  const corners = (await (await request.get('/about/')).text()).match(/<nav class="sh-corner"[\s\S]*?<\/nav>/)![0];
  for (const path of STATIC) {
    const html = await (await request.get(path)).text(), g = groundOf(ground, path);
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
  const { data, info } = await sharp('public/img/ground/station/earth.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([w, h]);
  const lit = Array.from({ length: w }, (_, x) => data[x * 4 + 3]).filter(Boolean).length;
  expect(lit, '第一列有顏色的格').toBe(0);
});

// 每次都要問伺服器的話, Safari 換頁的時候不等它就先畫, 地面會暗一下。只有線上的主機照這份設定, 本機預覽沒有
test('地面的圖在瀏覽器留 10 分鐘; 跟著部署換的頁面、CSS、JS 不留', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const kept = (path: string) => headers.filter(h => new RegExp(`^${h.source}$`).test(path)).flatMap(h => h.headers).filter(h => h.key === 'Cache-Control').map(h => h.value);
  for (const f of ['ship.webp', 'mars/ground.webp', 'things/note-idle.webp']) expect(kept(`/img/ground/${f}`), f).toEqual(['public, max-age=600']);
  for (const f of ['/', '/live/', '/css/site-shell.css', '/js/ground.js', '/sw.js']) expect(kept(f), f).toEqual([]);
});

test('public/img/ground 的每一張圖都有頁面用到, 用到的都在', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  const files = (readdirSync('public/img/ground', { recursive: true }) as string[]).filter(f => f.endsWith('.webp')).map(f => f.replaceAll('\\', '/'));
  const source = ['public/css/ground.css', 'public/css/site-shell.css', 'public/gacha/index.html'].map(f => readFileSync(f, 'utf8')).join('')
    + PAGES.map(p => Object.values(groundParts(groundOf(ground, p.path))).join('')).join('');
  const used = new Set([...source.matchAll(/\/img\/ground\/([\w/-]+\.webp)/g)].map(m => m[1]));
  // 動起來才用到的: 船的火和光、打開的動作、房間裁下來的那一塊的形狀、帶在路上的圖、櫃子裡面、名牌前面的星球
  for (const n of ['ship', 'ship-far']) used.add(`${n}-fire.webp`).add(`${n}-glow.webp`);
  for (const p of PAGES) { const act = groundOf(ground, p.path)!.thing?.act; for (const a of act ? [act, ...act.idle] : []) used.add(`things/${a.img}.webp`); }
  const { pages, things } = roomCarry(ground);
  for (const { id, img } of Object.values(pages).filter(p => p !== null)) {
    used.add(`things/${img ?? id}.webp`);
    if (!things[id].plain) used.add(`things/${id}-mask.webp`);
    if (things[id].inside) used.add(`things/${things[id].inside.img}.webp`);
  }
  for (const [, planet] of readFileSync('dist/index.html', 'utf8').matchAll(/data-planet="(\w+)"/g)) used.add(`planets/${planet}.webp`);
  expect(files.filter(f => !used.has(f)), '沒有人用的圖').toEqual([]);
  expect([...used].filter(f => !files.includes(f)), '缺圖').toEqual([]);
});
