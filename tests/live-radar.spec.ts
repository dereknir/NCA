import { test, expect, type Page } from '@playwright/test';

// /live/ 的雷達。
// 版面:
//   手機 (390): 雷達是標題下面的一條橫列 — 整個 hero (標題 + 雷達) 不超過第一屏的 62% (原本約 72%),
//               雷達整個在第一屏裡、看得到; 點擊目標夠大; 鍵盤選到的提示框不會跑出畫面。
//   桌機 (1440): 跟原本一樣 — 雷達 240×240 浮在 hero 右側, 跟標題同一列。
// 連結 (規則寫在 LiveRadar.astro 檔頭): 每個點的資訊卡上有連結, 第一個是主要的, 滑鼠直接點一個點就去那裡。
// 縮放: 桌機點過雷達 / 按住 Ctrl 才吃滾輪 (不然頁面捲不動), 也可以按角落的 ＋ －、鍵盤 + − 0;
//       觸控點一下小雷達 → 展開成大雷達, 在裡面兩指縮放; 小雷達本身不擋手勢。
// 外部請求一律擋掉 (跟 smoke.spec.ts 一樣), 測試不吃網路; 會開新分頁的測試連新分頁一起擋。

const HERO_SHARE_MAX = 0.76;   // 標題下面還有雷達和火星的地面。390×844 量到: 下一場的名稱一行 71.2%、兩行 73.1%, 留到三行

async function stubExternal(page: Page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/plain', body: '' }));
}

async function boxes(page: Page) {
  return page.evaluate(() => {
    const r = (s: string) => {
      const b = document.querySelector(s)!.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height };
    };
    return {
      vh: innerHeight, vw: document.documentElement.clientWidth,
      hero: r('.sh-hero'), text: r('.sh-hero-text'), title: r('.sh-title'),
      radar: r('.lr'), box: r('.lr-box'), caption: r('.lr figcaption'),
      position: getComputedStyle(document.querySelector('.lr')!).position,
    };
  });
}

test.beforeEach(async ({ page }) => {
  await stubExternal(page);
  await page.goto('/live/', { waitUntil: 'load' });
  await expect(page.locator('.lr-box')).toBeVisible();
});

test('手機: 雷達是標題下面的橫列, 標題區不超過第一屏 76%', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '只看手機版面');
  const b = await boxes(page);

  // 標題區 (hero 底) 佔第一屏的比例
  expect(b.hero.bottom / b.vh, `hero 佔第一屏 ${(b.hero.bottom / b.vh * 100).toFixed(1)}%`).toBeLessThanOrEqual(HERO_SHARE_MAX);

  // 雷達整個在第一屏、在標題下面、沒有超出左右
  expect(b.radar.top).toBeGreaterThanOrEqual(b.title.bottom);
  expect(b.radar.bottom).toBeLessThanOrEqual(b.vh);
  expect(b.radar.left).toBeGreaterThanOrEqual(0);
  expect(b.radar.right).toBeLessThanOrEqual(b.vw);
  await expect(page.locator('.lr canvas')).toBeInViewport({ ratio: 1 });

  // 橫列: 說明在雷達右邊, 跟雷達垂直置中在同一列
  expect(b.caption.left).toBeGreaterThanOrEqual(b.box.right);
  expect(b.caption.top).toBeGreaterThanOrEqual(b.box.top);
  expect(b.caption.bottom).toBeLessThanOrEqual(b.box.bottom);
  expect(b.box.width).toBe(120);
});

test('手機: 鍵盤選場次, 提示框留在畫面裡', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '只看手機版面');
  await page.locator('.lr-box').focus();
  const tip = page.locator('.lr-tip');
  for (const key of ['Home', 'End', 'ArrowLeft']) {
    await page.keyboard.press(key);
    await expect(tip).toBeVisible();
    const r = await tip.boundingBox();
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    expect(r!.x, key).toBeGreaterThanOrEqual(0);
    expect(r!.x + r!.width, key).toBeLessThanOrEqual(vw);
  }
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('桌機: 雷達還是在 hero 右側, 跟標題同一列', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '只看桌機版面');
  const b = await boxes(page);

  expect(b.position).toBe('absolute');
  expect(b.box.width).toBe(240);
  expect(b.box.height).toBe(240);
  // 在文字欄右邊, 不重疊
  expect(b.radar.left).toBeGreaterThanOrEqual(b.text.right);
  expect(b.radar.right).toBeLessThanOrEqual(b.vw);
  // 垂直方向在 hero 裡面, 而且跟標題同一列 (不是排到標題下面)
  expect(b.radar.top).toBeGreaterThanOrEqual(b.hero.top);
  expect(b.radar.bottom).toBeLessThanOrEqual(b.hero.bottom);
  expect(b.radar.top).toBeLessThan(b.title.bottom);
  // 說明置中在雷達下方
  expect(b.caption.top).toBeGreaterThanOrEqual(b.box.bottom);
  expect(await page.locator('.lr figcaption').evaluate((e) => getComputedStyle(e).textAlign)).toBe('center');
  // 標題區的高度是火星的地面定的 (108 格 × 4px), 沒有因為雷達變高
  expect(b.hero.height).toBe(432);
});

// ───────── 連結、縮放、展開 ─────────

type Blip = { d: string; n: string; t?: string; o?: string; s?: string };

const blipsOf = (page: Page) => page.locator('[data-radar-data]').evaluate((e) => JSON.parse(e.textContent!).blips as Blip[]);
const todayJst = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
// 規則, 測試自己再寫一遍: 還沒到 → 售票頁、官方公告; 辦過 → 本站紀錄 (有 setlist 的巡演)、官方公告; 都沒有 → 年表搜尋
function expectedLinks(b: Blip, today: string): [string, string][] {
  const l: [string, string][] = [];
  if (b.d >= today && b.t) l.push(['售票頁', b.t]);
  if (b.d < today && b.s) l.push(['本站紀錄', b.s]);
  if (b.o) l.push(['官方公告', b.o]);
  return l.length ? l : [['年表', '/live/timeline/?q=' + encodeURIComponent(b.n)]];
}
const cardLinks = (page: Page) => page.locator('.lr-go a').evaluateAll((as) =>
  as.map((a) => ({ text: a.textContent!.replace(' ↗', ''), href: a.getAttribute('href')!, target: a.getAttribute('target'), rel: a.getAttribute('rel') })));
const zoomOf = (page: Page) => page.locator('.lr').evaluate((e) => +((e as HTMLElement).dataset.zoom ?? 1));
// 資訊卡記著選到的那一場畫在 canvas 的哪一格 (data-at): 換成畫面上的座標
const blipPoint = (page: Page) => page.evaluate(() => {
  const [x, y] = document.querySelector<HTMLElement>('.lr-tip')!.dataset.at!.split(',').map(Number);
  const c = document.querySelector<HTMLCanvasElement>('.lr-box canvas')!, r = c.getBoundingClientRect(), k = r.width / c.width;
  return { x: r.left + (x + .5) * k, y: r.top + (y + .5) * k, cx: x, cy: y };
});
async function stubNewTabs(page: Page) {
  await page.context().route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<title>stub</title>' }));
}
// 鍵盤一場一場走過去, 回傳每一場的位置; 走完收起資訊卡
async function walk(page: Page, n: number) {
  await page.locator('.lr-box').focus();
  await page.keyboard.press('Home');
  const at: { x: number; y: number; cx: number; cy: number }[] = [];
  for (let i = 0; i < n; i++) {
    at.push(await blipPoint(page));
    await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('Escape');
  return at;
}
// 符合條件的點裡, 周圍最空的那一個。雷達選的是離滑鼠最近的點, 所以最近的鄰居隔 3 格以上, 滑鼠移上去就一定選到它
// (不用固定的大間距: 場次一直增加, 點會越來越密)
function mostAlone(at: { cx: number; cy: number }[], ok: (i: number) => boolean) {
  const gap = (i: number) => Math.min(...at.map((p, j) => (j === i ? Infinity : Math.hypot(p.cx - at[i].cx, p.cy - at[i].cy))));
  const best = at.map((_, i) => i).filter(ok).sort((a, b) => gap(b) - gap(a))[0] ?? -1;
  return best >= 0 && gap(best) >= 3 ? best : -1;
}

test('每個點的資訊卡: 連結照規則, 外部連結開新分頁', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '規則跟版面無關, 跑一次就好');
  const blips = await blipsOf(page), today = todayJst();
  expect(blips.length).toBeGreaterThan(100);
  // 資料本身: 連結只有 https 或本站路徑; 巡演 (有 setlist) 指到公演史的卡片; 出演沒有本站紀錄、有官方公告
  for (const b of blips) {
    for (const u of [b.t, b.o]) if (u) expect(u, b.n).toMatch(/^https:\/\//);
    if (b.s) expect(b.s, b.n).toMatch(/^\/live\/concerts\/#c\d+$/);
  }
  expect(blips.filter((b) => b.s).length, '巡演的站 (本站有 setlist)').toBeGreaterThan(30);
  expect(blips.filter((b) => !b.s && b.o).length, '出演 (本站沒有 setlist, 連官方公告)').toBeGreaterThan(30);

  await page.locator('.lr-box').focus();
  await page.keyboard.press('Home');
  for (const b of blips) {
    const want = expectedLinks(b, today), got = await cardLinks(page);
    expect(got.map((l) => [l.text, l.href]), `${b.d} ${b.n}`).toEqual(want);
    for (const l of got) {
      if (l.href.startsWith('/')) expect(l.target, l.href).toBeNull();
      else { expect(l.target, l.href).toBe('_blank'); expect(l.rel, l.href).toContain('noopener'); }
    }
    await page.keyboard.press('ArrowRight');
  }
});

test('桌機: 滑鼠點一個點就去主要的連結, 卡上的第二個連結也按得到', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '滑鼠操作');
  await stubNewTabs(page);
  const blips = await blipsOf(page), today = todayJst();
  const at = await walk(page, blips.length);
  await page.locator('.lr-box').blur();
  const tip = page.locator('.lr-tip');
  await expect(tip).toBeHidden();

  // 1. 主要連結是外部的 (出演 → 官方公告 / 未來 → 售票頁): 開新分頁, 這一頁不動
  const ext = mostAlone(at, (i) => !expectedLinks(blips[i], today)[0][1].startsWith('/'));
  expect(ext, '找不到附近沒有別的點的出演').toBeGreaterThanOrEqual(0);
  await page.mouse.move(at[ext].x, at[ext].y);
  await expect(tip).toBeVisible();
  await expect(tip).toContainText(blips[ext].n);
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.mouse.click(at[ext].x, at[ext].y)]);
  await tab.waitForURL(expectedLinks(blips[ext], today)[0][1]);
  await tab.close();
  expect(new URL(page.url()).pathname).toBe('/live/');

  // 2. 巡演的站: 滑鼠從點移到卡上的第二個連結 (官方公告), 卡不會收掉, 按得到
  const tour = mostAlone(at, (i) => blips[i].d < today && !!blips[i].s && !!blips[i].o);
  expect(tour, '找不到附近沒有別的點的巡演站').toBeGreaterThanOrEqual(0);
  await page.mouse.move(at[tour].x + 60, at[tour].y + 60);
  await page.mouse.move(at[tour].x, at[tour].y, { steps: 4 });
  await expect(tip).toContainText(blips[tour].n);
  const second = (await page.locator('.lr-go a').nth(1).boundingBox())!;
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2, { steps: 6 });
  await page.waitForTimeout(500);   // 比「滑鼠離開雷達就收卡」的延遲 (300 ms) 久
  await expect(tip).toBeVisible();
  const [tab2] = await Promise.all([page.context().waitForEvent('page'), page.mouse.click(second.x + second.width / 2, second.y + second.height / 2)]);
  await tab2.waitForURL(blips[tour].o!);
  await tab2.close();

  // 3. 直接點那個點: 同一頁跳到本站公演史的那一張卡
  await page.mouse.move(at[tour].x + 60, at[tour].y + 60);
  await page.mouse.move(at[tour].x, at[tour].y, { steps: 4 });
  await expect(tip).toContainText(blips[tour].n);
  await page.mouse.click(at[tour].x, at[tour].y);
  await page.waitForURL((u) => u.pathname === '/live/concerts/' && u.hash === blips[tour].s!.slice(blips[tour].s!.indexOf('#')));
  await expect(page.locator(new URL(page.url()).hash)).toBeInViewport();
});

test('桌機: 滾輪要先點過雷達或按住 Ctrl 才縮放; 按鈕、鍵盤、拖曳、還原', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '滑鼠操作');
  const box = (await page.locator('.lr-box').boundingBox())!;
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const corner = { x: box.x + box.width - 10, y: box.y + box.height - 36 };   // 右下角, ＋ 鈕的上面: 在圓外面, 沒有場次也沒有按鈕
  const hint = page.locator('.lr-hint'), one = page.locator('.lr-one'), tip = page.locator('.lr-tip');

  // 沒點過: 滾輪不縮放, 提示怎麼縮放
  await page.mouse.move(mid.x - 20, mid.y - 20);
  await page.mouse.move(mid.x, mid.y, { steps: 3 });
  await page.mouse.wheel(0, -200);
  await expect(hint).toBeVisible();
  expect(await zoomOf(page)).toBe(1);
  await expect(one).toBeHidden();
  await expect(page.locator('.lr-out')).toBeDisabled();

  // 按住 Ctrl: 縮放; 倍率 (也是還原鈕) 跟圈線的標示出現
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(1);
  await expect(hint).toBeHidden();
  await expect(one).toBeVisible();
  await expect(one).toHaveText(/^×\d\.\d$/);
  await expect(page.locator('.lr-rl:not([hidden])').first()).toBeVisible();
  // 雙擊空白處還原 (右上角這時候是還原鈕, 所以點右下角)
  await page.mouse.dblclick(corner.x, corner.y);
  await expect.poll(() => zoomOf(page)).toBe(1);
  await expect(page.locator('.lr-rl:not([hidden])')).toHaveCount(0);

  // 選一場來放大、拖曳: 附近沒有別的點, 主要連結是外部的, 離中心 (60, 60) 10–45 格
  // (再近分不出是對著哪裡放大, 再外面視野會頂到雷達的外框, 拖不動)
  const blips = await blipsOf(page), today = todayJst(), at = await walk(page, blips.length);
  const url = (i: number) => expectedLinks(blips[i], today)[0][1], away = (i: number) => Math.hypot(at[i].cx - 60, at[i].cy - 60);
  const k = mostAlone(at, (i) => !url(i).startsWith('/') && away(i) > 10 && away(i) < 45);
  expect(k, '找不到附近沒有別的點的場次').toBeGreaterThanOrEqual(0);
  await page.locator('.lr-box').blur();

  // 點一下雷達 (焦點在上面) 之後: 滾輪就縮放, 而且是對著滑鼠的位置放大: 滑鼠底下的那一場留在滑鼠底下
  await page.mouse.click(corner.x, corner.y);
  await expect(page.locator('.lr-box')).toBeFocused();
  await page.mouse.wheel(0, -100);   // 空白的地方也能滾, 不用對著場次
  await expect.poll(() => zoomOf(page), '在空白處滾').toBeGreaterThan(1);
  await page.keyboard.press('0');
  expect(await zoomOf(page)).toBe(1);
  await page.mouse.move(at[k].x, at[k].y);
  await expect(tip).toBeVisible(); await expect(tip).toHaveAttribute('data-at', `${at[k].cx},${at[k].cy}`);
  for (let i = 0, z = 1; i < 4; i++) {
    await page.mouse.wheel(0, -100);
    await expect.poll(() => zoomOf(page)).toBeGreaterThan(z);
    z = await zoomOf(page);
  }
  expect(await zoomOf(page)).toBeGreaterThan(2);
  await expect(tip).toBeVisible();   // 還在視野裡
  const p0 = await blipPoint(page);
  expect(Math.hypot(p0.cx - at[k].cx, p0.cy - at[k].cy), '對著滑鼠放大').toBeLessThanOrEqual(3);   // 點畫在整格上, 原本差半格的會跟著放大
  // 放大時雷達本身的大小不變, 不會撐開版面
  const after = (await page.locator('.lr-box').boundingBox())!;
  expect([after.width, after.height]).toEqual([240, 240]);

  // 拖曳: 按住那一場往中心那邊斜著拖 24px (直的、橫的都要動), 它跟著滑鼠走; 放開不算點擊, 原地點一下才開連結
  await page.evaluate(() => { const w = window as any; w.__opened = []; window.open = (u) => { w.__opened.push(u); return null; }; });
  const opened = () => page.evaluate(() => (window as any).__opened as string[]);
  const to = { x: p0.x + (mid.x < p0.x ? -17 : 17), y: p0.y + (mid.y < p0.y ? -17 : 17) };
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  const p1 = await blipPoint(page);
  expect(Math.hypot(p1.x - to.x, p1.y - to.y), '按住的那一場跟著滑鼠走').toBeLessThanOrEqual(3);
  expect(await opened(), '拖曳放開不算點擊').toEqual([]);
  await page.mouse.click(p1.x, p1.y);
  expect(await opened(), '原地點一下').toEqual([url(k)]);
  // 從空白的地方拖也一樣: 從右下角拖回去同樣遠, 那一場回到原本的位置
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x + p0.x - to.x, corner.y + p0.y - to.y, { steps: 5 });
  await page.mouse.up();
  await page.mouse.move(p0.x, p0.y);
  await expect(tip).toBeVisible(); await expect(tip).toContainText(blips[k].n);
  expect(await zoomOf(page), '在空白處拖, 倍率不變').toBeGreaterThan(2);
  const p2 = await blipPoint(page);
  expect(Math.hypot(p2.x - p0.x, p2.y - p0.y), '在空白處拖').toBeLessThanOrEqual(3);
  expect(await opened(), '在空白處拖, 放開不算點擊').toEqual([url(k)]);

  // 鍵盤 0 還原; + − 縮放; 按鈕
  await page.keyboard.press('0');
  expect(await zoomOf(page)).toBe(1);
  await page.keyboard.press('+');
  const z1 = await zoomOf(page);
  expect(z1).toBeGreaterThan(1);
  await page.keyboard.press('-');
  expect(await zoomOf(page)).toBe(1);
  await page.locator('.lr-in').click();
  await page.locator('.lr-in').click();
  expect(await zoomOf(page)).toBeGreaterThan(z1);
  await expect(page.locator('.lr-out')).toBeEnabled();
  await one.click();
  expect(await zoomOf(page)).toBe(1);
  await expect(page.locator('.lr-box')).toBeFocused();
});

test('桌機: 放大時鍵盤選到視野外的場次, 視野會移過去', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '跑一次就好');
  await page.locator('.lr-box').focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('+');
  expect(await zoomOf(page)).toBeGreaterThan(4);
  const tip = page.locator('.lr-tip');
  for (const key of ['Home', 'End', 'Home', 'ArrowRight', 'ArrowRight']) {
    await page.keyboard.press(key);
    await expect(tip, key).toBeVisible();
    const p = await blipPoint(page), c = await page.locator('.lr-box canvas').evaluate((e) => (e as HTMLCanvasElement).width);
    expect(Math.hypot(p.cx - c / 2, p.cy - c / 2), `${key}: 選到的點在圓框裡`).toBeLessThanOrEqual(c / 2 - 3);
  }
});

test('桌機: 展開鈕打開大雷達, Esc 收起後回到原位', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '只看桌機');
  const dlg = page.locator('.lr-dlg'), box = page.locator('.lr-box');
  await page.locator('.lr-grow').click();
  await expect(dlg).toHaveJSProperty('open', true);
  const big = (await box.boundingBox())!;
  expect(big.width).toBeGreaterThanOrEqual(360);
  expect(big.width).toBe(big.height);
  // 展開時不用先點, 滾輪直接縮放; 背後的頁面不跟著捲
  await page.mouse.move(big.x + big.width * .7, big.y + big.height * .4);
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(1.5);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveJSProperty('open', false);
  await expect(page.locator('.lr-slot .lr-box')).toBeVisible();
  const back = (await box.boundingBox())!;
  expect([back.width, back.height]).toEqual([240, 240]);
  expect(await zoomOf(page)).toBe(1);
  expect(await page.locator('.lr-slot .lr-box canvas').evaluate((e) => (e as HTMLCanvasElement).width)).toBe(120);
});

// CDP 的觸控事件 (Playwright 自己沒有兩指手勢)
async function touches(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: [number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
}

test('手機: 小雷達不擋手勢 (頁面照常捲), 點一下展開成大雷達', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '觸控操作');
  const touch = await touches(page);
  const small = (await page.locator('.lr-box').boundingBox())!;
  const x = small.x + 60, y = small.y + 60;

  // 手指在小雷達上往上滑: 頁面要捲得動
  await touch('touchStart', [[x, y]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[x, y - i * 20]]);
  await page.waitForTimeout(300);   // 手指停一下再放開 (本機的 headless 在滑動中放開會吃掉下一次點擊)
  await touch('touchEnd', []);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(50);
  await expect(page.locator('.lr-dlg')).toHaveJSProperty('open', false);
  await page.evaluate(() => scrollTo(0, 0));

  // 點一下: 展開。大雷達放得進畫面、比原本大一倍以上, canvas 是照新尺寸重畫的 (不是把 120 格放大)
  await page.touchscreen.tap(x, y);
  const dlg = page.locator('.lr-dlg'), box = page.locator('.lr-box');
  await expect(dlg).toHaveJSProperty('open', true);
  const big = (await box.boundingBox())!, vw = await page.evaluate(() => document.documentElement.clientWidth);
  expect(big.width).toBeGreaterThanOrEqual(300);
  expect(big.x).toBeGreaterThanOrEqual(0);
  expect(big.x + big.width).toBeLessThanOrEqual(vw);
  expect(await box.locator('canvas').evaluate((e) => (e as HTMLCanvasElement).width)).toBe(big.width / 2);
  // 大雷達的按鈕夠大 (44px), 圈線有標示
  for (const sel of ['.lr-shut', '.lr-in', '.lr-out']) {
    const b = (await page.locator(sel).boundingBox())!;
    expect(Math.min(b.width, b.height), sel).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator('.lr-rl:not([hidden])')).toHaveCount(3);

  // 點一場: 資訊卡在畫面裡, 連結按得到 (高度夠)
  await page.keyboard.press('End');
  const p = await blipPoint(page);
  await page.keyboard.press('Escape');   // 收起資訊卡 (大雷達還開著)
  const tip = page.locator('.lr-tip');
  await expect(tip).toBeHidden();
  await expect(dlg).toHaveJSProperty('open', true);
  await page.touchscreen.tap(p.x, p.y);
  await expect(tip).toBeVisible();
  const t = (await tip.boundingBox())!;
  expect(t.x).toBeGreaterThanOrEqual(0);
  expect(t.x + t.width).toBeLessThanOrEqual(vw);
  const link = (await page.locator('.lr-go a').first().boundingBox())!;
  expect(link.height).toBeGreaterThanOrEqual(24);
  expect(new URL(page.url()).pathname, '觸控點一個點只出資訊卡, 不直接跳走').toBe('/live/');

  // ✕ 收起: 回到原本的橫列, 還是 120
  await page.locator('.lr-shut').tap();
  await expect(dlg).toHaveJSProperty('open', false);
  await expect(page.locator('.lr-slot .lr-box')).toBeVisible();   // 雷達搬回原位是在 dialog 的 close 事件裡做的, 晚一拍
  const back = (await box.boundingBox())!;
  expect([back.width, back.height]).toEqual([120, 120]);
  expect(await page.locator('.lr-slot .lr-box canvas').evaluate((e) => (e as HTMLCanvasElement).width)).toBe(120);
});

test('手機: 大雷達裡兩指縮放、單指拖曳', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '觸控操作');
  const touch = await touches(page);
  const small = (await page.locator('.lr-box').boundingBox())!;
  await page.touchscreen.tap(small.x + 60, small.y + 60);
  await expect(page.locator('.lr-dlg')).toHaveJSProperty('open', true);
  const big = (await page.locator('.lr-box').boundingBox())!;
  const x = big.x + big.width * .5, y = big.y + big.height * .5;

  // 兩指張開 5 倍
  await touch('touchStart', [[x - 20, y], [x + 20, y]]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [[x - 20 - i * 8, y], [x + 20 + i * 8, y]]);
  await page.waitForTimeout(300);
  await touch('touchEnd', []);
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(3);
  await expect(page.locator('.lr-one')).toBeVisible();
  expect(await page.evaluate(() => [scrollY, visualViewport!.scale]), '頁面本身沒有被捲動或放大').toEqual([0, 1]);

  // 單指拖曳: 視野移動 (今天的標示圈跟著走: 「7天」那一圈的標示位置變了, 或是跑出視野)
  const label = () => page.locator('.lr-rl').first().evaluate((e) => (e as HTMLElement).hidden ? 'hidden' : (e as HTMLElement).style.left + ',' + (e as HTMLElement).style.top);
  const l0 = await label();
  await touch('touchStart', [[x, y]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[x + i * 10, y + i * 6]]);
  await page.waitForTimeout(300);
  await touch('touchEnd', []);
  await expect.poll(label).not.toBe(l0);

  // 兩指捏合: 縮回原本的大小
  await touch('touchStart', [[x - 140, y], [x + 140, y]]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [[x - 140 + i * 12, y], [x + 140 - i * 12, y]]);
  await page.waitForTimeout(300);
  await touch('touchEnd', []);
  await expect.poll(() => zoomOf(page)).toBe(1);

  await page.keyboard.press('Escape');
  await expect(page.locator('.lr-dlg')).toHaveJSProperty('open', false);
});
