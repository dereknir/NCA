import { test, expect, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { summary, type FLSong } from '../src/lib/fullLive';
import { liveLines, partialSongs, planOf, playable, type PLReal } from '../src/lib/partialLive';

// 還湊不齊的歌: /live/full/ 下半部的街 (一首一棟公寓, 一句一扇窗, 有現場的亮燈) 和 /live/partial/<id>/ 播放頁。
// 窗的位置 = src/data/street.json; 亮哪幾扇、差幾則、能不能播 = src/lib/partialLive.ts 當場算
const json = (f: string) => JSON.parse(readFileSync(f, 'utf-8'));
type Cell = [number, number, number, number];
const blocks = json('src/data/street.json') as Record<string, { w: number; h: number; cells: Cell[] }>;
const all = json('src/data/full_live.json').songs as FLSong[];
const songs = partialSongs(all, json('src/data/partial_live.json').songs).filter(s => liveLines(s).some(Boolean));
const canPlay = songs.filter(playable);
const file = (id: string) => id.replace(/^nishina-/, '');

const local = (page: Page) => page.route('**/*', r => /^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort('blockedbyclient'));
async function open(page: Page, path = '/live/full/') { await local(page); await page.goto(path); }
/** 第 i 扇窗在畫面上的中心 (先把它捲進來) */
const at = (page: Page, id: string, i: number) => page.evaluate(([id, i]) => {
  const v = document.querySelector<HTMLElement>('.st-view')!, b = document.querySelector<HTMLElement>(`[data-id="${id}"] .st-b`)!, [x, y, w, h] = JSON.parse(b.dataset.cells!)[i as number];
  b.scrollIntoView({ block: 'center', behavior: 'instant' });
  v.scrollLeft += b.getBoundingClientRect().left + x + w / 2 - v.getBoundingClientRect().left - v.clientWidth / 2;
  const r = b.getBoundingClientRect(); return [r.left + x + w / 2, r.top + y + h / 2];
}, [id, i] as const);

test('每一棟: 窗數 = 句數、照歌詞的順序從左上排到右下、不重疊, 三張圖都在', () => {
  expect(songs.length).toBeGreaterThan(0);
  for (const s of songs) {
    const b = blocks[s.id];
    expect(b, `${s.id} 還沒有公寓`).toBeTruthy();
    expect(b.cells.length, s.id).toBe(s.lines.length);
    for (const v of ['', '-lit', '-st']) expect(existsSync(`public/img/street/${file(s.id)}${v}.webp`), `${s.id}${v}`).toBe(true);
    const wrong = b.cells.flatMap(([x, y, w, h], i) => {
      const p = b.cells[i - 1], n = `第 ${i + 1} 扇`;
      return [x < 0 || y < 0 || x + w > b.w || y + h > b.h ? `${n}超出圖` : '', w < 14 || h < 10 ? `${n}太小` : '',
        p && y <= p[1] + p[3] - 4 && x < p[0] + p[2] ? `${n}順序不對` : '',
        b.cells.slice(0, i).some(o => x < o[0] + o[2] && o[0] < x + w && y < o[1] + o[3] && o[1] < y + h) ? `${n}重疊` : ''].filter(Boolean);
    });
    expect(wrong, s.id).toEqual([]);
  }
});

test('街上: 每一首湊不齊的歌一棟, 亮的窗、門牌、名稱跟資料一樣; 差得少的在前面', async ({ page }) => {
  await open(page);
  const got = await page.locator('.st-lot').evaluateAll(els => els.map(e => ({
    id: (e as HTMLElement).dataset.id!, lit: (e as HTMLElement).dataset.lit!, href: e.getAttribute('href')!, label: e.getAttribute('aria-label')!,
    clip: (e.querySelector('.st-b img + img') as HTMLElement).style.clipPath.match(/M/g)?.length ?? 0, name: e.querySelector('.st-plate b')!.textContent, need: e.querySelector('.st-plate i')!.textContent!.trim() })));
  expect(got.map(g => g.id).sort()).toEqual(songs.map(s => s.id).sort());
  const need = got.map(g => songs.find(s => s.id === g.id)!.need);
  expect(need).toEqual([...need].sort((a, b) => a - b));
  for (const g of got) {
    const s = songs.find(x => x.id === g.id)!, live = liveLines(s), n = live.filter(Boolean).length;
    expect(g.lit, g.id).toBe(live.map(v => v ? '1' : '0').join(''));
    expect(g.clip, g.id).toBe(n);
    expect(g.name).toBe(s.title);
    expect(g.need).toBe(`差 ${s.need} 則${playable(s) ? '▶' : ''}`);
    expect(g.label).toBe(`${s.title}，${live.length} 句裡 ${n} 句有現場，差 ${s.need} 則`);
    expect(g.href).toBe(playable(s) ? `/live/partial/${s.id}/` : `/translations/${s.id}/`);
    expect(existsSync(`dist${g.href}index.html`), g.href).toBe(true);
  }
});

test('上半部只有湊齊的歌, 一首不少, 跟街上的不重複', async ({ page }) => {
  await open(page);
  const top = await page.locator('.flx-it').evaluateAll(els => els.map(e => e.getAttribute('href')));
  expect(top.slice().sort()).toEqual(all.filter(s => summary(s).complete).map(s => `/live/full/${s.id}/`).sort());
  for (const s of songs) expect(top).not.toContain(`/live/full/${s.id}/`);
});

test('指到 (手機點到) 一扇窗出現那一句; 亮著的點下去到那一句', async ({ page, isMobile }) => {
  await open(page);
  const s = songs.find(x => !playable(x) && liveLines(x).includes(false))!, live = liveLines(s);
  const on = live.indexOf(true), off = live.indexOf(false), tip = page.locator('.st-tip');
  await expect(tip).toBeHidden();
  for (const i of [off, on]) {
    const [x, y] = await at(page, s.id, i);
    await page.waitForTimeout(150);                         // 捲動會把上一張卡片收起來
    if (isMobile) await page.touchscreen.tap(x, y); else await page.mouse.move(x, y, { steps: 3 });
    await expect(tip.locator('span').first()).toHaveText(s.lines[i].ja);
    if (s.lines[i].zh) await expect(tip.locator('span').last()).toHaveText(s.lines[i].zh);
    const box = (await tip.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(tip).toHaveClass(i === on ? /\bon\b/ : /^(?!.*\bon\b)/);
  }
  await expect(page).toHaveURL(/\/live\/full\/$/);           // 手機第一下只看是哪一句
  const [x, y] = await at(page, s.id, on);
  await page.waitForTimeout(150);
  if (isMobile) await page.touchscreen.tap(x, y);           // 卡片還開著: 再點同一扇窗就去
  else await page.mouse.click(x, y);
  await expect(page).toHaveURL(new RegExp(`/translations/${s.id}/#L${on + 1}$`));
});

test('鍵盤: 一棟一站照順序走, 走到的那棟捲進畫面, Enter 進去, Esc 收起卡片', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '桌機');
  await open(page);
  const lots = page.locator('.st-lot'), n = await lots.count();
  await lots.first().focus();
  for (let i = 1; i < n; i++) {
    await page.keyboard.press('Tab');
    await expect(lots.nth(i)).toBeFocused();
  }
  await expect.poll(async () => { const b = (await lots.nth(n - 1).boundingBox())!; return b.x >= 0 && b.x + b.width <= 1440; }).toBe(true);
  const [x, y] = await at(page, songs[0].id, 0);
  await page.waitForTimeout(150);
  await page.mouse.move(x, y, { steps: 3 });
  await expect(page.locator('.st-tip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.st-tip')).toBeHidden();
  const href = await lots.nth(n - 1).getAttribute('href');
  await lots.nth(n - 1).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

test('按住拖街跟著走, 放手不會點進去', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '手機是瀏覽器自己的左右滑');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const [x, y] = await at(page, songs[0].id, 0), left = () => page.locator('.st-view').evaluate(v => v.scrollLeft);
  await page.locator('.st-view').evaluate(v => { v.scrollLeft = 1000; });
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 200, y, { steps: 8 });
  expect(await left()).toBe(1200);
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(await left()).toBe(1200);                          // 減少動態: 放手就停
  await expect(page).toHaveURL(/\/live\/full\/$/);
});

for (const width of [320, 390, 820, 1280, 1440]) test(`${width} 寬: 頁面不左右捲`, async ({ page, isMobile }) => {
  test.skip(!!isMobile, '寬度自己設');
  await page.setViewportSize({ width, height: 900 });
  for (const p of ['/live/full/', ...canPlay.slice(0, 1).map(s => `/live/partial/${s.id}/?mock=1`)]) {
    await open(page, p);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), p).toBeLessThanOrEqual(width);
  }
});

/* ---------- 播放頁 (假播放器) ---------- */
type State = { k: number; act: number; paused: boolean };
const mock = <T>(page: Page, fn: string) => page.evaluate(f => (window as any).__flpMock[f](), fn) as Promise<T>;
const song = canPlay[0], segs = song ? planOf(song) as PLReal[] : [];
const studioAt = segs.findIndex(s => s.studio && !s.fill), liveAt = segs.findIndex(s => s.live && !s.fill && s.to > s.from);

test('播放頁: 只有算好接法的歌才有, 分享圖是歌曲卡', () => {
  for (const s of songs) expect(existsSync(`dist/live/partial/${s.id}/index.html`), s.id).toBe(playable(s));
  for (const s of canPlay) expect(readFileSync(`dist/live/partial/${s.id}/index.html`, 'utf-8')).toContain(`/og/song/${s.id}.png`);
});

test('播放頁: 唱到哪一句哪一扇窗亮; 錄音室版唱的時候窗是冷光、舞台上寫錄音室版', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  await open(page, `/live/partial/${song.id}/?mock=1`);
  await expect(page.locator('.st-on')).toHaveCount(0);
  const house = page.locator('.st-lot');
  await expect(house).toHaveAttribute('data-lit', liveLines(song).map(v => v ? '1' : '0').join(''));
  await page.locator('[data-start]').click();
  for (const [i, studio] of [[liveAt, false], [studioAt, true]] as const) {
    if (i < 0) continue;
    await page.locator(`.flp-seg[data-i="${i}"]`).click();
    await expect(page.locator('[data-osd-l]')).toHaveText(studio ? '錄音室版' : 'LIVE');
    const on = page.locator('.st-on:not(.off)');
    await expect(on).toHaveCount(1);
    await expect(on).toHaveAttribute('data-i', String(segs[i].from));
    if (studio) await expect(on).toHaveClass(/studio/); else await expect(on).not.toHaveClass(/studio/);
    // 窗跟著歌詞走
    const same = () => page.evaluate(() => [document.querySelector<HTMLElement>('.st-on:not(.off)')?.dataset.i, document.querySelector<HTMLElement>('.flp-ln.cur')?.dataset.l]);
    await expect.poll(async () => { const [a, b] = await same(); return a === b; }).toBe(true);
    // 音量乘上量好的倍數
    await expect.poll(async () => (await mock<{ on: boolean; vol: number }[]>(page, 'probe')).filter(p => p.on).map(p => +p.vol.toFixed(2)))
      .toEqual([+(Math.round(100 * (segs[i].gain ?? 1)) / 100).toFixed(2)]);
  }
});

test('播放頁: 點亮著的窗從那一句開始; 暗的窗點了不動', async ({ page, isMobile }) => {
  test.skip(!song, '還沒有能播的歌');
  await open(page, `/live/partial/${song.id}/?mock=1`);
  const l = segs[liveAt].from + 1, cue = segs[liveAt].cues.find(c => c[0] === l)![1], dark = liveLines(song).indexOf(false);
  const press = async (i: number) => { const [x, y] = await at(page, song.id, i); await page.waitForTimeout(150); if (isMobile) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); };
  await press(dark);
  await expect(page.locator('[data-start]')).toBeVisible();
  await press(l);
  if (isMobile) await press(l);                             // 第一下看是哪一句, 第二下才播
  await expect.poll(async () => (await mock<State>(page, 'state')).k).toBe(liveAt);
  await expect.poll(async () => (await mock<{ v: string; on: boolean; t: number }[]>(page, 'probe')).find(p => p.on)?.v).toBe(segs[liveAt].v);
  const t = (await mock<{ on: boolean; t: number }[]>(page, 'probe')).find(p => p.on)!.t;
  expect(t).toBeGreaterThan(cue - .3); expect(t).toBeLessThan(cue + 4);
});

test('播放頁: 網址帶 #L 就從那一句開始', async ({ page }) => {
  test.skip(!song, '還沒有能播的歌');
  const l = segs[liveAt].to;
  await open(page, `/live/partial/${song.id}/?mock=1#L${l + 1}`);
  await expect(page.locator('.flp-ln.cur')).toHaveAttribute('data-l', String(l));
  await page.locator('[data-start]').click();
  await expect.poll(async () => (await mock<State>(page, 'state')).k).toBe(liveAt);
  await expect(page.locator('.st-on:not(.off)')).toHaveAttribute('data-i', String(l));
});

test('播放頁: 從頭快轉播完, 每一句的窗都亮過, 播完收掉', async ({ page, isMobile }) => {
  test.skip(!song || !!isMobile, '桌機測一次');
  test.setTimeout(90_000);
  await open(page, `/live/partial/${song.id}/?mock=1&speed=8`);
  await page.evaluate(() => {
    const w = window as any, p = document.querySelector('[data-flp]')!; w.__seen = new Set(); w.__end = false;
    new MutationObserver(() => document.querySelectorAll<HTMLElement>('.st-on').forEach(e => w.__seen.add(`${e.dataset.i}${e.classList.contains('studio') ? 's' : ''}`)))
      .observe(document.querySelector('.st-b')!, { childList: true });
    p.addEventListener('flp:end', () => { w.__end = true; });
  });
  await page.locator('[data-start]').click();
  await page.waitForFunction(() => (window as any).__end, null, { timeout: 75_000 });
  const live = liveLines(song), seen = await page.evaluate(() => [...(window as any).__seen]) as string[];
  const miss = live.map((v, i) => v ? `${i}` : `${i}s`).filter(k => !seen.includes(k));
  expect(miss.length, `沒亮過: ${miss.join(' ')}`).toBeLessThanOrEqual(2);     // 快轉 8 倍, 很短的句子可能一拍跳過
  for (const k of seen) expect(live[parseInt(k)], k).toBe(!k.endsWith('s'));
  await expect(page.locator('.st-on')).toHaveCount(0);
  await expect(page.locator('.st-view')).not.toHaveClass(/playing/);
});
