import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 長頁面右邊的一排小橫線 (public/js/page-rail.js): 滑過去打開一張清單, 點了才捲過去。它在的時候左上的「目錄」收起來。
// 出現的規則: 有滑鼠、比三個畫面高、至少四段、內容右邊還有空位。
const SONG = '/translations/nishina-1999/';
const rail = (page: Page) => page.locator('.pr');
const list = (page: Page) => page.locator('.pr-list');
const toc = (page: Page) => page.locator('.toc-btn');
const lit = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.pr > i')].findIndex((e) => e.classList.contains('on')));
const y = (page: Page) => page.evaluate(() => scrollY);

/** 歌詞每一段, 從原稿讀: [日文第一句, 中文第一句, 中文第二句] */
const stanzas = (id: string) => {
  const md = readFileSync(`src/content/translations/${id}.md`, 'utf-8');
  return md.slice(md.indexOf('class="lyrics-section"')).split('class="lyrics-break"').map((s) => [/class="ja">([^<]*)</.exec(s)![1].trim(), ...[...s.matchAll(/class="zh">([^<]*)</g)].slice(0, 2).map((m) => m[1].trim())]);
};
async function open(page: Page, path: string, width = 1536, height = 730) {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
}
/** 停在第 i 條上, 回傳清單中間那一段的字 */
async function hover(page: Page, i: number) {
  const r = (await rail(page).boundingBox())!, n = await rail(page).locator('> i').count();
  await page.mouse.move(r.x + 25, r.y + (i + .5) * r.height / n);
  return list(page).locator('.at').evaluate((e) => [...e.children].map((x) => x.textContent!.replace(/\s+/g, ' ').trim()));
}
/** 打開清單, 每一段的字 */
async function rows(page: Page) {
  await page.mouse.move(600, 400);
  await expect(list(page)).toBeHidden();
  await hover(page, 0);
  return list(page).locator('> div > div').evaluateAll((all) => all.map((r) => [...r.children].map((x) => x.textContent!.replace(/\s+/g, ' ').trim())));
}
/** 停在第 i 條上, 等它打開 (只是經過的 0.09 秒內不打開), 慢慢移進清單 */
async function enter(page: Page, i: number) {
  await hover(page, i);
  await expect(list(page)).toBeVisible();
  const r = (await rail(page).boundingBox())!, n = await rail(page).locator('> i').count();
  await page.mouse.move(r.x - 100, r.y + (i + .5) * r.height / n, { steps: 12 });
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
          const r = document.querySelector('.pr')!.getBoundingClientRect(), bars = [...document.querySelectorAll('.pr > i')], gap = bars[1].getBoundingClientRect().top - bars[0].getBoundingClientRect().top;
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
    await expect(toc(page)).toHaveCSS('opacity', '0');
    await page.setViewportSize({ width: 1100, height: 730 });
    await expect(rail(page)).toHaveCount(0);
    await expect(toc(page)).toHaveCSS('opacity', '1');
    await page.setViewportSize({ width: 1160, height: 730 });
    await expect(rail(page)).toBeVisible();
    await expect(toc(page)).toHaveCSS('opacity', '0');
    await page.evaluate(() => { document.querySelector<HTMLElement>('main')!.style.cssText = 'position: relative; height: 900px; overflow: hidden'; });
    await expect(rail(page)).toHaveCount(0);
    await expect(toc(page), '沒有線就要有目錄').toHaveCSS('opacity', '1');
    await page.evaluate(() => { document.querySelector<HTMLElement>('main')!.style.cssText = ''; });
    await expect(rail(page)).toBeVisible();
  });

  test('滑到線上打開清單: 停的那一段在中間跟線一樣高, 上下各三段越外面越淡; 頁面不動, 離開就收', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    await expect(list(page)).toBeHidden();
    const all = await rows(page), want = stanzas('nishina-1999'), from = all.findIndex(([t]) => t === want[0][0]);
    expect(all.slice(from, from + want.length)).toEqual(want);
    expect(all.every((r) => r.length > 1 && r.every(Boolean)), '每一段都有標題和預覽').toBe(true);
    expect(all.find(([t]) => t === '各版本')![1]).toMatch(/^全部 \d+ LIVE \d+/);
    const r = (await rail(page).boundingBox())!, step = r.height / all.length;
    for (const i of [from + 5, from + 1, from + 9, all.length - 1]) {
      expect(await hover(page, i)).toEqual(all[i]);
      await page.waitForTimeout(160);   // 滾到定位
      await expect(list(page)).toHaveCSS('opacity', '1');
      const seen = await list(page).evaluate((box) => {
        const b = box.getBoundingClientRect(), all = [...box.querySelectorAll<HTMLElement>(':scope > div > div')], at = all.find((e) => e.matches('.at'))!.getBoundingClientRect();
        const inside = all.filter((e) => { const q = e.getBoundingClientRect(); return q.bottom > b.top + 3 && q.top < b.bottom - 3; });
        return { mid: at.top + at.height / 2, right: b.right, inside: inside.map((e) => String(Math.abs(all.indexOf(e) - all.findIndex((x) => x.matches('.at'))))), colors: new Set(inside.map((e) => getComputedStyle(e).color)).size };
      });
      expect(Math.abs(seen.mid - (r.y + (i + .5) * step)), '跟線一樣高').toBeLessThanOrEqual(1);
      expect(seen.inside).toEqual(i === all.length - 1 ? ['3', '2', '1', '0'] : ['3', '2', '1', '0', '1', '2', '3']);
      expect(seen.colors).toBe(4);
      expect(seen.right, '在線的左邊').toBeLessThanOrEqual(r.x);
    }
    expect(await y(page)).toBe(0);
    await page.mouse.move(600, 400);
    await expect(list(page)).toBeHidden();
  });

  test('移進清單不會關: 滾輪看全部, 滾到底頁面不動; 點哪一段去哪一段。出去一下就回來也不關', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    const all = await rows(page);
    await enter(page, 8);
    await expect(list(page)).toHaveCSS('opacity', '1');
    expect(await list(page).locator('> div > div:not(.at)').evaluateAll((all) => new Set(all.map((e) => getComputedStyle(e).color)).size), '進了清單每一段都一樣清楚').toBe(1);
    const end = () => list(page).evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop);
    for (let i = 0; i < 30 && await end() > 1; i++) { await page.mouse.wheel(0, 200); await page.waitForTimeout(50); }
    expect(await end()).toBeLessThanOrEqual(1);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(50); }
    expect(await y(page), '頁面').toBe(0);
    const row = list(page).locator('> div > div').nth(all.length - 3);
    await row.click();
    await expect.poll(() => lit(page)).toBe(all.length - 3);
    await expect.poll(() => y(page)).toBeGreaterThan(3000);
    await expect(row).toHaveClass(/\bon\b/);
    await expect(list(page), '還在清單裡就開著').toBeVisible();
    const box = (await list(page).boundingBox())!;
    await page.mouse.move(box.x - 30, box.y + 60); await page.waitForTimeout(60); await page.mouse.move(box.x + 30, box.y + 60);
    await page.waitForTimeout(400);
    await expect(list(page)).toBeVisible();
    await page.mouse.move(600, 400);
    await expect(list(page)).toBeHidden();
  });

  test('一次就看得到全部的清單, 滾輪也不帶著頁面捲', async ({ page }) => {
    await open(page, '/live/timeline/', 2048, 1000);
    await expect(rail(page)).toBeVisible();
    await enter(page, 3);
    await expect(list(page)).toBeVisible();
    expect(await list(page).evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(50); }
    expect(await y(page)).toBe(0);
  });

  test('大段長、小段短; 預覽是底下的內容', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    const bars = await rail(page).locator('> i').evaluateAll((all) => all.map((e) => getComputedStyle(e, '::before').width)), all = await rows(page);
    const long = all.filter((_, i) => bars[i] === '24px').map(([t]) => t);
    expect(long).toEqual(['歌曲介紹', '各版本', '歌詞 / 翻譯', '翻譯筆記', '為什麼《1999》是專輯的靈魂', '創作背景', '現場履歷']);
    expect(new Set(bars)).toEqual(new Set(['24px', '12px']));
    await open(page, '/translations/nishina-inaho/');   // 合唱: 每一段前面還有一行誰唱的
    await expect(rail(page)).toBeVisible();
    const duet = await rows(page), want = stanzas('nishina-inaho'), from = duet.findIndex(([t]) => t === want[0][0]);
    expect(duet.slice(from, from + want.length)).toEqual(want);
    await open(page, '/setlists/');
    await expect(rail(page)).toBeVisible();
    for (const [title, date] of await rows(page)) { expect(title).toBeTruthy(); expect(date).toMatch(/^20\d\d\.\d/); }
  });

  test('「目錄」和清單寫的段落名稱一樣', async ({ page }) => {
    await open(page, '/translations/nishina-wawon/');
    await expect(rail(page)).toBeVisible();
    const flat = (t: string | null) => t!.replace(/#$/, '').replace(/\s/g, ''), titles = (await rows(page)).map(([t]) => flat(t));
    const names = (await page.locator('.toc-item').allTextContents()).map(flat);
    expect(names).toContain('各版本');
    expect(names.filter((n) => !titles.includes(n))).toEqual([]);
  });

  test('「目錄」從打開頁面就沒閃出來過; 鍵盤走到才出現, 按了打得開', async ({ page }) => {
    await page.addInitScript(() => {
      const seen: string[] = (window as any).__seen = [];
      const look = () => { const b = document.querySelector('.toc-btn'); if (b) seen.push(getComputedStyle(b).opacity); requestAnimationFrame(look); };
      look();
    });
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    await page.waitForTimeout(700);   // 比按鈕等橫線的 0.6 秒久
    expect(await page.evaluate(() => [...new Set((window as any).__seen)])).toEqual(['0']);
    for (let i = 0; i < 12 && !await toc(page).evaluate((e) => e === document.activeElement); i++) await page.keyboard.press('Tab');
    await expect(toc(page)).toBeFocused();
    await expect(toc(page)).toHaveCSS('opacity', '1');
    await page.keyboard.press('Enter');
    await expect(page.locator('#toc-drawer')).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await expect(toc(page)).toHaveCSS('opacity', '0');
  });

  test('開著的時候頁面變高 (圖載進來) 清單不會收; 改過的中文下次打開就是新的; 列印沒有', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    const want = stanzas('nishina-1999')[0], i = (await rows(page)).findIndex(([t]) => t === want[0]);
    await hover(page, i);
    await page.evaluate(() => { document.querySelector<HTMLElement>('main')!.style.paddingBottom = '400px'; document.querySelector('.lyrics-line .zh')!.textContent = '改過的這一句'; });
    await page.waitForTimeout(400);
    await expect(list(page)).toBeVisible();
    await expect(list(page).locator('.at p')).toHaveText(want[0]);
    expect((await rows(page))[i][1]).toBe('改過的這一句');
    await page.emulateMedia({ media: 'print' });
    await expect(rail(page)).toBeHidden();
  });

  test('點了捲到那一段, 沒被上面那幾條蓋住; 亮的是點的那一條', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    const all = await rows(page), lyric = all.findIndex(([t]) => t === stanzas('nishina-1999')[0][0]);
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
    await hover(page, 2);
    await hover(page, 4);
    expect(await list(page).evaluate((e) => e.firstElementChild!.getAnimations().length), '清單不滾, 直接換').toBe(0);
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
    const all = await rows(page), want = stanzas('nishina-1999'), lyric = all.findIndex(([t]) => t === want[0][0]);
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

  test('矮的視窗: 相鄰的幾段併成一條, 線和線還是至少隔 8; 清單照樣全部列, 每一段都停得到', async ({ page }) => {
    await open(page, '/translations/nishina-twinkle-little-star/', 1536, 900);
    await expect(rail(page)).toBeVisible();
    const full = await rail(page).locator('> i').count(), half = Math.ceil(full / 2);
    await page.setViewportSize({ width: 1536, height: 400 });
    await expect.poll(() => rail(page).locator('> i').count()).toBe(half);
    const r = (await rail(page).boundingBox())!, all = await rows(page), seen = new Set<string>();
    expect(r.height / half).toBeGreaterThanOrEqual(8);
    expect(all.length).toBe(full);
    for (let at = r.y + 1; at < r.y + r.height; at += r.height / half / 4) {
      await page.mouse.move(r.x + 25, at);
      seen.add(await list(page).evaluate((e) => String([...e.firstElementChild!.children].findIndex((x) => x.matches('.at')))));
      const b = (await list(page).boundingBox())!;
      expect(b.y, '讓開角落').toBeGreaterThanOrEqual(60); expect(b.y + b.height).toBeLessThanOrEqual(400);
    }
    expect(seen.size).toBe(full);
  });

  test('年表篩選以後照新的年份', async ({ page }) => {
    await open(page, '/live/timeline/');
    await expect(rail(page)).toBeVisible();
    const years = () => page.locator('.yr').evaluateAll((all) => all.map((e) => e.firstChild!.textContent));
    const all = await rows(page);
    expect(all.map(([t]) => t)).toEqual(await years());
    const two = await page.locator('.yr').nth(2).evaluate((e) => [...document.querySelectorAll(`.tl[data-y="${e.id.slice(1)}"] .t > a:first-child`)].slice(0, 2).map((a) => a.textContent!.replace(/\s+/g, ' ').trim()));
    expect(all[2].slice(1), '那一年前兩件事').toEqual(two);
    await page.locator('#chips button').first().click();   // 關掉演出
    await expect.poll(async () => (await rail(page).count()) ? (await rows(page)).map(([t]) => t) : 'none').toEqual(await years());
  });

  test('翻譯頁圈內換到下一首: 只有一排, 寫的是新的那首', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    await rail(page).evaluate((e) => { e.dataset.old = '1'; });
    await page.locator('a.tr-adj').first().click();
    await page.waitForURL((u) => u.pathname !== SONG && u.pathname.includes('nishina-'));
    await expect(page.locator('.pr:not([data-old])')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition');   // 換頁的動畫蓋在上面, 滑鼠碰不到線
    await expect(rail(page)).toHaveCount(1);
    const id = new URL(page.url()).pathname.split('/')[2];
    const want = stanzas(id);
    const all = await rows(page), from = all.findIndex(([t]) => t === want[0][0]);
    expect(all.slice(from, from + want.length)).toEqual(want);
    await expect(toc(page)).toHaveCSS('opacity', '0');
  });

  test('清單的字落在整數格上', async ({ page }) => {
    await open(page, '/translations/nishina-momo/');
    await expect(rail(page)).toBeVisible();
    for (let i = 0, n = await rail(page).locator('> i').count(); i < n; i += 3) {
      await hover(page, i);
      await expect.poll(() => list(page).evaluate((box) => box.firstElementChild!.getAnimations().length + [...box.querySelectorAll('p')].filter((e) => { const r = e.getBoundingClientRect(); return r.left % 1 || r.top % 1; }).length), `第 ${i} 條`).toBe(0);
    }
  });

  test('觸控筆電: 手指點了捲過去, 清單不留在畫面上', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toBeVisible();
    const r = (await rail(page).boundingBox())!, n = await rail(page).locator('> i').count(), touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x + 25, y: r.y + 5.5 * r.height / n }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => lit(page)).toBe(5);
    await page.waitForTimeout(400);
    await expect(list(page)).toBeHidden();
  });

  test('鍵盤和讀螢幕的軟體走不到這一排', async ({ page }) => {
    await open(page, SONG);
    await expect(rail(page)).toHaveAttribute('aria-hidden', 'true');
    await expect(rail(page).locator('a, button, [tabindex="0"]')).toHaveCount(0);
    await hover(page, 5);   // 捲得動的框, 開著的時候 Chrome 會讓 Tab 停上來
    for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement!.closest('.pr'))).toBe(false); }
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
