import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 長頁面右邊的一排小橫線 (public/js/page-rail.js): 停上去只預覽, 點了才捲過去。
// 出現的規則: 有滑鼠、比三個畫面高、至少四段、內容右邊還有空位。
const SONG = '/translations/nishina-1999/';
const rail = (page: Page) => page.locator('.pr');
const card = (page: Page) => page.locator('.pr-card');
const lit = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.pr i')].findIndex((e) => e.classList.contains('on')));

/** 歌詞每一段的第一句, 從原稿讀: [日文, 中文] */
const stanzas = (id: string) => {
  const md = readFileSync(`src/content/translations/${id}.md`, 'utf-8');
  return md.slice(md.indexOf('class="lyrics-section"')).split('class="lyrics-break"').map((s) => [/class="ja">([^<]*)</.exec(s)![1].trim(), /class="zh">([^<]*)</.exec(s)![1].trim()]);
};
async function open(page: Page, path: string, width = 1536, height = 730) {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
}
/** 停在第 i 條上, 回傳小卡的字 */
async function hover(page: Page, i: number) {
  const r = (await rail(page).boundingBox())!, n = await rail(page).locator('i').count();
  await page.mouse.move(r.x + 25, r.y + (i + .5) * r.height / n);
  return card(page).evaluate((e) => [...e.children].map((x) => x.textContent));
}
/** 每一條的小卡 */
async function previews(page: Page) {
  const out = [];
  for (let i = 0, n = await rail(page).locator('i').count(); i < n; i++) out.push(await hover(page, i));
  return out;
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
});

test.describe('有滑鼠的電腦', () => {
  test.skip(({ isMobile }) => isMobile, '手機沒有這一排');

  for (const [path, n] of [['/about/how-nca-works/', 8], ['/setlists/', 0], ['/live/timeline/', 0], [SONG, 0]] as const) {
    test(`長的頁有: ${path}`, async ({ page }) => {
      for (const [w, h] of [[2048, 1000], [1536, 730]]) {
        await open(page, path, w, h);
        await expect(rail(page)).toBeVisible();
        const seen = await page.evaluate(() => {
          const r = document.querySelector('.pr')!.getBoundingClientRect(), bars = [...document.querySelectorAll('.pr i')], gap = bars[1].getBoundingClientRect().top - bars[0].getBoundingClientRect().top;
          return { n: bars.length, gap, top: r.top, bottom: innerHeight - r.bottom, right: document.documentElement.clientWidth - r.right };
        });
        if (n) expect(seen.n).toBe(n); else expect(seen.n).toBeGreaterThanOrEqual(4);
        expect(seen.gap).toBeGreaterThanOrEqual(8);
        expect(seen.gap % 2, '線落在整數格').toBe(0);
        expect(Math.abs(seen.top - seen.bottom), '上下置中').toBeLessThanOrEqual(1);
        expect(seen.top, '讓開角落').toBeGreaterThanOrEqual(112);
        expect(seen.right).toBe(0);
      }
    });
  }

  test('短的頁、滿版的頁沒有', async ({ page }) => {
    for (const path of ['/', '/about/', '/live/', '/live/partial/', '/live/full/nishina-1999/', '/gacha/', '/star-map/', '/extras/']) {
      await open(page, path);
      await page.waitForTimeout(600);   // 比重算的間隔 (160ms) 久
      await expect(rail(page), path).toHaveCount(0);
    }
  });

  test('視窗窄、頁面變短就拿掉, 變回來又有', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    await page.setViewportSize({ width: 1100, height: 730 });
    await expect(rail(page)).toHaveCount(0);
    await page.setViewportSize({ width: 1160, height: 730 });
    await expect(rail(page)).toBeVisible();
    await page.evaluate(() => { document.querySelector<HTMLElement>('main')!.style.cssText = 'position: relative; height: 900px; overflow: hidden'; });
    await expect(rail(page)).toHaveCount(0);
    await page.evaluate(() => { document.querySelector<HTMLElement>('main')!.style.cssText = ''; });
    await expect(rail(page)).toBeVisible();
  });

  test('停上去頁面不動, 小卡寫那一段的開頭; 沿著移動就換, 離開就收', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    await expect(card(page)).toHaveCSS('opacity', '0');
    const all = await previews(page), want = stanzas('nishina-1999');
    expect(all.filter(([, zh]) => zh)).toEqual(want);
    expect(all.filter(([, zh]) => !zh).map(([t]) => t)).toEqual(expect.arrayContaining(['歌曲介紹', '歌詞 / 翻譯', '翻譯筆記', '現場履歷']));
    await expect(card(page)).toHaveCSS('opacity', '1');
    expect(await page.evaluate(() => scrollY)).toBe(0);
    const box = (await card(page).boundingBox())!, r = (await rail(page).boundingBox())!;
    expect(box.x + box.width, '小卡在線的左邊').toBeLessThanOrEqual(r.x);
    await page.mouse.move(600, 400);
    await expect(card(page)).toHaveCSS('opacity', '0');
  });

  test('點了捲到那一段, 沒被上面那幾條蓋住; 亮的是點的那一條', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    const all = await previews(page), lyric = all.findIndex(([, zh]) => zh);
    for (const i of [lyric + 5, lyric + 1, all.length - 1, 0]) {
      const [text] = await hover(page, i);
      await page.mouse.down(); await page.mouse.up();
      await expect.poll(() => lit(page)).toBe(i);
      const top = () => page.evaluate((t) => {
        const e = [...document.querySelectorAll<HTMLElement>('main h2, main h3, .lyrics-line .ja')].find((x) => x.offsetHeight && x.textContent!.replace(/#$/, '').replace(/\s+/g, ' ').trim() === t)!, b = e.getBoundingClientRect();
        const end = scrollY + innerHeight > document.documentElement.scrollHeight - 2;
        const over = document.elementFromPoint(b.left + 4, b.top + b.height / 2);
        return { ok: b.top >= 60 && (b.top < 190 || end), clear: !!over && (e.contains(over) || over.contains(e)) };
      }, text!);
      await expect.poll(top, `${text}`).toEqual({ ok: true, clear: true });
      await page.waitForTimeout(150);
      expect(await lit(page), `${text}: 停好以後`).toBe(i);
    }
  });

  test('減少動態: 直接到', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, '/setlists/');
    await expect(rail(page)).toBeVisible();
    await hover(page, 4);
    const moved = await page.evaluate(() => {
      const r = document.querySelector('.pr')!.getBoundingClientRect();
      document.querySelector('.pr')!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + 20, clientY: r.top + r.height * .45 }));
      return scrollY;
    });
    expect(moved).toBeGreaterThan(1000);
    expect(await lit(page)).toBe(4);
  });

  test('不管是誰捲的, 亮的那一條跟著走; 捲到底是最後一條', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    expect(await lit(page)).toBe(0);
    const all = await previews(page), lyric = all.findIndex(([, zh]) => zh), want = stanzas('nishina-1999');
    for (const k of [0, 2, 4]) {   // 聲波跳到某一句也是這樣捲: 那一句放在畫面中間
      await page.evaluate((t) => [...document.querySelectorAll('.lyrics-line')].find((e) => e.querySelector('.ja')!.textContent === t)!.scrollIntoView({ block: 'center', behavior: 'instant' }), want[k][0]);
      await expect.poll(() => lit(page), want[k][0]).toBe(lyric + k);
    }
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect.poll(() => lit(page)).toBe(all.length - 1);
  });

  test('一路捲下去, 這一排底下沒有字、按鈕、圖', async ({ page }) => {
    test.slow();
    for (const path of [SONG, '/setlists/', '/about/how-nca-works/', '/live/timeline/', '/lyric-universe/']) for (const width of [1160, 1536]) {
      await open(page, path, width);
      await expect(rail(page), `${path} ${width}`).toBeVisible();
      const hit = await page.evaluate(async () => {
        const out = new Set<string>(), bar = document.querySelector<HTMLElement>('.pr')!, text = document.createRange();
        for (let y = 0, end = document.documentElement.scrollHeight - innerHeight; y <= end; y += Math.max(innerHeight * .8, end / 12)) {
          scrollTo({ top: y, behavior: 'instant' });
          await new Promise((r) => requestAnimationFrame(r));
          const b = bar.getBoundingClientRect();
          for (const e of document.querySelectorAll('.sh-hero *, main *, footer *, .sh-corner *')) {
            const r = e.getBoundingClientRect();
            if (r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom || e.closest('.sh-hero-bg, .gd-scene, .gd-front') || getComputedStyle(e).visibility === 'hidden') continue;
            const seen = (q: DOMRect) => { for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).overflowX !== 'visible' && x.getBoundingClientRect().right <= b.left) return false; return q.width > 1 && q.right > b.left && q.left < b.right && q.bottom > b.top && q.top < b.bottom; };
            if (e.matches('a, button, input, img, video, iframe, canvas') && seen(r)) out.add(e.className || e.tagName);
            for (const n of e.childNodes) if (n.nodeType === 3 && n.nodeValue!.trim()) { text.selectNodeContents(n); if ([...text.getClientRects()].some(seen)) out.add(n.nodeValue!.trim().slice(0, 12)); }
          }
        }
        return [...out];
      });
      expect(hit, `${path} ${width}`).toEqual([]);
    }
  });

  test('矮的視窗: 相鄰的幾段併成一條, 線和線還是至少隔 8', async ({ page }) => {
    await open(page, '/translations/nishina-twinkle-little-star/', 1536, 900);
    await expect(rail(page)).toBeVisible();
    const full = await rail(page).locator('i').count();
    await page.setViewportSize({ width: 1536, height: 400 });
    await expect.poll(() => rail(page).locator('i').count()).toBe(Math.ceil(full / 2));
    expect((await rail(page).boundingBox())!.height / Math.ceil(full / 2)).toBeGreaterThanOrEqual(8);
  });

  test('年表篩選以後照新的年份', async ({ page }) => {
    await open(page, '/live/timeline/');
    await expect(rail(page)).toBeVisible();
    const years = () => page.locator('.yr').evaluateAll((all) => all.map((e) => e.firstChild!.textContent));
    expect((await previews(page)).map(([t]) => t)).toEqual(await years());
    await page.locator('#chips button').first().click();   // 關掉演出
    await expect.poll(async () => (await rail(page).count()) ? (await previews(page)).map(([t]) => t) : 'none').toEqual(await years());
  });

  test('翻譯頁圈內換到下一首: 只有一排, 寫的是新的那首', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    await page.locator('a.tr-adj').first().click();
    await page.waitForURL((u) => u.pathname !== SONG && u.pathname.includes('nishina-'));
    await expect(rail(page)).toHaveCount(1);
    const id = new URL(page.url()).pathname.split('/')[2];
    await expect.poll(async () => (await previews(page)).filter(([, zh]) => zh)).toEqual(stanzas(id));
  });

  test('小卡的字落在整數格上', async ({ page }) => {
    await open(page, '/translations/nishina-momo/');   // 中文比日文長的幾段, 寬度帶小數
    await expect(rail(page)).toBeVisible();
    for (let i = 0, n = await rail(page).locator('i').count(); i < n; i++) {
      await hover(page, i);
      expect(await card(page).locator('p').evaluate((e) => { const r = e.getBoundingClientRect(); return [r.left % 1, r.top % 1]; }), `第 ${i} 條`).toEqual([0, 0]);
    }
  });

  test('觸控筆電: 手指點了捲過去, 小卡自己收掉', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    const r = (await rail(page).boundingBox())!, n = await rail(page).locator('i').count(), touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + 25, y: r.y + 5.5 * r.height / n }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => lit(page)).toBe(5);
    await expect(card(page)).toHaveCSS('opacity', '0');
  });

  test('鍵盤和讀螢幕的軟體走不到這一排', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toHaveAttribute('aria-hidden', 'true');
    await expect(rail(page).locator('a, button, [tabindex]')).toHaveCount(0);
  });
});

test('手機沒有, 程式也不載', async ({ page, isMobile }) => {
  test.skip(!isMobile, '只看手機');
  let asked = false;
  page.on('request', (r) => { asked ||= r.url().includes('page-rail'); });
  await page.goto(SONG);
  await page.waitForTimeout(800);
  await expect(rail(page)).toHaveCount(0);
  expect(asked).toBe(false);
});
