import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { groundOf } from '../src/lib/ground.mjs';

// 地面會動的部分: 房間的東西帶過去、放回來, 頁首和兩個角落的收放, 點窗回房間。
// 只等「停好了」的樣子, 不等固定的秒數。停好以後各頁長什麼樣子在 ground.spec.ts。
const ground = JSON.parse(readFileSync('src/data/ground.json', 'utf8'));
const html = (page: Page) => page.locator('html');
const MOVING = /\bgd-(carry|show|fly|leave|back|take)\b/;
const T = 15_000;

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  await page.addInitScript(() => {
    // 沒有視窗的瀏覽器換頁以後會自己送一個 (0,0) 的滑鼠事件, 頁首會以為游標在最上面
    for (const k of ['pointermove', 'mousemove']) addEventListener(k, e => { const m = e as MouseEvent; if (!m.clientX && !m.clientY) e.stopImmediatePropagation(); }, true);
  });
});
/** 這次瀏覽已經推過窗, 直接在房間裡; 今日の一曲固定是有完整 Live 的歌 */
async function openRoom(page: Page) {
  await page.addInitScript(() => sessionStorage.setItem('rm-intro', '1'));
  await page.route('**/n247i.json', async route => {
    const res = await route.fetch(), data = await res.json();
    data.songs = data.songs.filter((s: { page: string }) => s.page.startsWith('/live/full/'));
    await route.fulfill({ response: res, json: data });
  });
  await page.goto('/');
  await expect(page.locator('.rm-poster')).toHaveClass(/\bon\b/, { timeout: T });
  await expect(page.locator('.rm-hs[data-k="poster"]')).toHaveAttribute('href', /^\/live\/full\/./);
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
/** 換場的東西都收掉了 */
async function settled(page: Page) {
  await expect(html(page)).not.toHaveClass(MOVING, { timeout: T });
  await expect(page.locator('#gd-hand')).toHaveCount(0);
}
const press = (page: Page, q: string, touch: boolean) => touch ? page.locator(q).tap() : page.locator(q).click();
const shellTop = (page: Page) => page.locator('.sh-corner-home').evaluate(e => e.getBoundingClientRect().top);

/* ---------- 帶過去、放回來 ---------- */
const CARRY = ['poster', 'sky', 'moon', 'clock', 'photo', 'shelf', 'cabinet', 'drawer', 'about', 'how', 'tower', 'radio', 'calendar', 'corkboard'];
for (const k of CARRY) test(`房間的 ${k}: 帶到那一頁, 點它放回房間`, async ({ page, isMobile }) => {
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(LANDING);
  await openRoom(page);
  const spot = page.locator(`.rm-hs[data-k="${k}"]`);
  await spot.scrollIntoViewIfNeeded();
  const to = new URL((await spot.getAttribute('href'))!, page.url()).pathname.replace(/\/$/, ''), g = groundOf(ground, to);
  await press(page, `.rm-hs[data-k="${k}"]`, isMobile);
  await page.waitForURL(u => u.pathname.replace(/\/$/, '') === to, { timeout: T });
  await settled(page);
  const thing = page.locator('.gd-thing');
  await expect(html(page)).toHaveClass(/gd-by-room/);
  await expect(thing).toBeInViewport({ ratio: .99 });
  await expect(thing).toHaveAccessibleName(`${ground.things[g!.thing.id].name}：放回房間`);
  if (g!.thing.printed) expect(await thing.evaluate(e => getComputedStyle(e).backgroundImage), '房間畫好的字或封面').toContain('url("data:image/png');
  if (g!.thing.act) await expect(thing).toHaveAttribute('data-open', 'alive', { timeout: T });
  await press(page, '.gd-thing', isMobile);
  await page.waitForURL(u => u.pathname === '/', { timeout: T });
  await settled(page);
  await expect(page.locator('.rm-out')).toHaveCount(0);
  await expect(spot).toBeInViewport();
  const { at, out = 0, doors } = ground.things[g!.thing.id].room, landed = await page.evaluate(() => (window as any).__landed as number[]);
  [at[0], at[1] + (doors ? 0 : out), at[2]].forEach((v, i) => expect(Math.abs(landed[i] - v), `飛回去停在 ${landed}, 應該是 ${at}`).toBeLessThan(1.5));
  expect(errors).toEqual([]);
});

test('月曆、海報沒有房間畫好的那一層: 不放空白的, 停著船', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = '1'; sessionStorage.setItem('gd-via', '/live/'); } });
  await page.goto('/live/');
  await expect(html(page)).not.toHaveClass(/gd-by-room/);
  await expect(page.locator('.gd-hull')).toBeVisible();
});

/* ---------- 船 ---------- */
test('開船來的: 降落完停在平常的地方; 選單打開起飛, 關掉降回來', async ({ page }) => {
  await page.goto('/extras/');
  const hull = page.locator('.gd-hull'), parked = await hull.boundingBox();
  await page.evaluate(() => sessionStorage.setItem('gd-land', '/extras/'));
  await page.goto('/extras/?land');
  await expect(html(page)).toHaveClass(/gd-in/);
  await settled(page);
  await expect.poll(() => hull.boundingBox(), { timeout: T }).toEqual(parked);
  const delay = await page.evaluate(() => {
    const detail = { group: '', keyboard: false, delay: 0 };
    document.dispatchEvent(new CustomEvent('universe:open', { detail }));
    return detail.delay;
  });
  expect(delay, '選單等船先離地').toBe(300);
  await expect(page.locator('.gd-ship')).toHaveClass(/gd-off/);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('universe:close')));
  await expect.poll(() => hull.boundingBox(), { timeout: T }).toEqual(parked);
  await expect(page.locator('.gd-ship')).not.toHaveClass(/gd-(off|burn)/);
});

/* ---------- 頁首 ---------- */
test('頁首平常收著, 游標移到最上面、鍵盤走到才出來', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機沒有那一排');
  await page.goto('/extras/');
  const row = page.locator('.sh-hd .sh-wrap');
  await expect(page.locator('.sh-hd .sh-grp').first()).toBeAttached();
  await page.mouse.move(700, 500);
  await expect(row).toHaveCSS('opacity', '0');
  await page.mouse.move(700, 20);
  await expect(row).toHaveCSS('opacity', '1');
  await page.locator('.sh-grp > button').nth(1).hover();
  await page.mouse.move(700, 500);
  await expect(row).toHaveCSS('opacity', '0');
  for (let i = 0; i < 6 && !await page.evaluate(() => !!document.activeElement?.closest('.sh-hd')); i++) await page.keyboard.press('Tab');
  await expect(row).toHaveCSS('opacity', '1');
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
test('內容碰不到角落的頁, 捲到哪都在', async ({ page, isMobile }) => {
  test.skip(isMobile, '手機的內容都是滿版');
  await page.goto('/extras/');
  await expect(html(page)).toHaveClass(/hd-stay/);
  await page.evaluate(() => scrollTo({ top: 1600, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(400);
  await expect(html(page)).not.toHaveClass(/hd-away/);
  expect(await shellTop(page)).toBe(0);
});
test('手機的歌曲頁: 「目錄」排在宇宙左邊, 跟著角落一起收', async ({ page, isMobile }) => {
  test.skip(!isMobile, '電腦的目錄在左邊');
  await page.goto('/translations/nishina-1999/');
  const [toc, uni] = [await page.locator('.toc-btn').boundingBox(), await page.locator('.sh-corner-uni').boundingBox()];
  expect(toc!.x + toc!.width).toBeLessThanOrEqual(uni!.x);
  await page.evaluate(() => scrollTo({ top: 1600, behavior: 'instant' }));
  await expect(page.locator('.toc-btn')).not.toBeInViewport();
});

test('滑鼠點過角落不留焦點, 之後按鍵盤沒有框; 鍵盤走到才有線', async ({ page, isMobile }) => {
  test.skip(isMobile, '看滑鼠和鍵盤');
  await page.goto('/extras/');
  await page.evaluate(() => addEventListener('click', e => e.preventDefault()));   // 不換頁, 只看焦點
  const uni = page.locator('.sh-corner-uni'), line = () => uni.locator('i').evaluate(e => getComputedStyle(e).boxShadow);
  await uni.click();
  await page.keyboard.press('Shift');
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  expect(await line()).toBe('none');
  await page.keyboard.press('Shift+Tab');   // 從剛剛點的地方往回走一步就是它
  await expect(uni).toBeFocused();
  expect(await line()).not.toBe('none');
});

/* ---------- 左上的窗 ---------- */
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
    await press(page, '.gd-thing', isMobile);
    await page.waitForURL(u => u.pathname === '/');
    await expect(page.locator('.rm-stage')).toBeVisible();
    await expect(page.locator('#gd-hand')).toHaveCount(0);
  });
});
test.describe('沒有 JS', () => {
  test.use({ javaScriptEnabled: false });
  test('頁首和兩個角落都在, 角落是一般的連結', async ({ page, isMobile }) => {
    await page.goto('/extras/');
    await expect(page.locator('.sh-hd .sh-wrap')).toHaveCSS('opacity', '1');
    await expect(isMobile ? page.locator('.sh-hd .sh-burger') : page.locator('.sh-hd .sh-grp').first()).toBeVisible();
    await expect(page.locator('.sh-corner-home')).toHaveAttribute('href', '/');
    await expect(page.locator('.gd-hull')).toBeVisible();
  });
});
