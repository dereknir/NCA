import { test, expect, type Browser, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { hallRows, needText, PARTIAL_NAME, type HallRow } from '../src/lib/liveHall';
import { blocks, fold, pack, PITCH, places, seatAt, unpack, type Lay } from '../src/lib/hallListSeats';
import { BREAK, wrap } from '../src/lib/hallWrap';
import { phrase } from '../src/lib/phrase';
import { isMoved } from './moved';

// 完整 Live 和留席的清單頁。歌會一首一首湊齊、換邊, 所以數字都跟 hallRows() 當場算的比, 不寫死
const hall = hallRows();
interface Side { id: 'full' | 'partial'; name: string; path: string; cmd: string; rows: HallRow[] }
const FULL: Side = { id: 'full', name: '完整 Live', path: '/live/full/', cmd: 'ls --full', rows: hall.full };
const PARTIAL: Side = { id: 'partial', name: PARTIAL_NAME, path: '/live/partial/', cmd: 'ls --partial', rows: hall.partial };
const SIDES = [FULL, PARTIAL];
/** 有歌的那幾邊: 哪一天全部湊齊了, 留席就一首都沒有 */
const SEATED = SIDES.filter(s => s.rows.length);
const NOTE = '空著的位子，是還沒有現場短片的句子';
const WIDTHS = [320, 360, 390, 760, 768, 820, 1024, 1180, 1280, 1440, 1638, 1920, 2560];
const ART = 'public/img/hall/list/';
/** 圖上的人和椅子多大 */
const art: { person: Record<'w' | 'h' | 'low' | 'x', number>; chairs: Record<'n' | 'h' | 'feet', number> } = JSON.parse(readFileSync('src/data/hall_list_art.json', 'utf-8'));

const outside = /^https?:\/\/(?!127\.0\.0\.1|localhost)/;
test.beforeEach(async ({ page }, info) => {
  await page.route(outside, r => r.abort('blockedbyclient'));
  // 沒有開視窗的瀏覽器, 畫面一捲就補一個停在左上角 (0,0) 的滑鼠事件。頁首收起來以後那裡就是內容, 手機上沒有滑鼠, 擋掉
  if (info.project.name === 'mobile') await page.addInitScript(() => {
    for (const t of ['pointerenter', 'pointerover', 'pointermove', 'pointerout', 'pointerleave']) addEventListener(t, e => { const p = e as PointerEvent; if (p.pointerType === 'mouse' && !p.clientX && !p.clientY) e.stopImmediatePropagation(); }, true);
  });
});
/** 開一頁, 等到圖和字型都到。先等 load: 電腦很忙的時候, 頁面才讀到一半 networkidle 就可能算數了 */
const open = async (page: Page, path: string) => {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
};
const songs = (page: Page) => page.locator('.hl-s:not([hidden]) .hl-a');
const tab = (page: Page, s: Side) => page.locator(`.hl-tabs a[href="${s.path}"]`);
const tip = (page: Page) => page.locator('.hl-tip');
/** 下面墊高一個畫面: 歌少的時候, 哪一排也都捲得到想要的高度 */
const tall = (page: Page) => page.addStyleTag({ content: 'body { padding-bottom: 100vh }' });
/** 換到某一邊, 等座位換完。手機用手指按; 電腦按完把滑鼠移開, 停在按鈕那裡的話, 捲過去會指到別的歌 */
async function turnTo(page: Page, s: Side) {
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await tab(page, s).tap();
  else { await tab(page, s).click(); await page.mouse.move(2, 2); }
  await expect(page.locator('.hl-s:not([hidden])')).toHaveCount(1);
  await expect(page.locator('.hl-s:not([hidden])')).toHaveAttribute('aria-label', s.name);
}
/** 歌詞和歌名裡會跟頁面不一樣的地方: 像素字沒有 ⋯ */
const plain = (t: string) => t.replaceAll('⋯', '…');

/* ---------- 舊網址 ---------- */
test.describe('湊齊的歌: 留席的舊網址', () => {
  test('每一首都轉到完整 Live, 還在留席的不轉', () => {
    for (const r of hall.full) {
      const file = `dist/live/partial/${r.song.id}/index.html`;
      expect(isMoved(file), r.song.id).toBe(true);
      expect(readFileSync(file, 'utf-8'), r.song.id).toContain(`content="0;url=${r.href}"`);
    }
    for (const r of hall.partial.filter(r => r.playable)) expect(isMoved(`dist${r.href}index.html`), r.song.id).toBe(false);
  });

  test('網址後面的參數一起帶過去, 上一頁回到原本那一頁', async ({ page }) => {
    const r = hall.full[0];
    await page.goto('/translations/');
    await page.evaluate(to => { location.href = to; }, `/live/partial/${r.song.id}/?embed=1#L3`);
    await page.waitForURL(`**${r.href}?embed=1#L3`);
    await page.goBack();
    await expect(page).toHaveURL(/\/translations\/$/);
  });

  test('沒有 JavaScript 也轉得過去', async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL }), page = await ctx.newPage(), r = hall.full[0];
    await page.route(outside, x => x.abort('blockedbyclient'));
    await page.goto(`/live/partial/${r.song.id}/`);
    await page.waitForURL(`**${r.href}`);
    await ctx.close();
  });
});

/* ---------- 位置怎麼算 ---------- */
test.describe('座位怎麼排', () => {
  test('橫走道: 大約每 10 首一道, 平均分, 多的放前面', () => {
    const want: Record<number, number[]> = { 1: [1], 4: [4], 9: [9], 14: [14], 15: [8, 7], 19: [10, 9], 22: [11, 11], 30: [10, 10, 10], 41: [11, 10, 10, 10] };
    for (const [n, b] of Object.entries(want)) expect(blocks(+n), `${n} 首`).toEqual(b);
    for (let n = 1; n <= 200; n++) {
      const b = blocks(n);
      expect([b.length, b.reduce((a, c) => a + c, 0)], `${n} 首`).toEqual([Math.max(1, Math.round(n / 10)), n]);
      expect(b[0] - b.at(-1)!, `${n} 首`).toBeLessThanOrEqual(1);
      expect([...b].sort((x, y) => y - x), `${n} 首`).toEqual(b);
    }
  });

  test('一段一段的狀態寫成字再讀回來, 一句都不差', () => {
    for (const r of [...hall.full, ...hall.partial]) expect(unpack(pack(r.seats)).join(''), r.song.id).toBe(r.seats.map(s => s[0]).join(''));
  });

  test('折排: 每一排都對中線、不超過寬度、前後排錯開半個座位', () => {
    const bad: string[] = [];
    for (const k of [23, 26, 27, 34, 38, 46, 49, 55, 64, 74]) for (let n = 1; n <= 120; n++) {
      const rows = fold(n, k), lay: Lay = { k, fold: 46, feet: 58 }, seats = places(n, lay), at = `${n} 個座位, 一排 ${k} 個: `;
      if (rows.length !== Math.ceil(n / k) || rows.some(r => r.n > k)) bad.push(at + '排數不對');
      if (seats.map(s => s.i).join() !== Array.from({ length: n }, (_, i) => i).join()) bad.push(at + '有座位不見或重複');
      rows.forEach((r, i) => {
        if (Math.abs(r.x + r.n * PITCH / 2) > 3.5) bad.push(`${at}第 ${i + 1} 排沒有對中線`);
        const gap = i ? Math.abs(r.x - rows[i - 1].x) % PITCH : PITCH / 2;
        if (Math.min(gap, PITCH - gap) < 5.5) bad.push(`${at}第 ${i + 1} 排沒有錯開`);
      });
      // 指到每個座位的中間, 算回來就是那一個
      for (const s of seats) if (seatAt(s.x + PITCH / 2, s.y - 12, n, lay) !== s.i) bad.push(`${at}第 ${s.i + 1} 個指不到`);
    }
    expect(bad).toEqual([]);
  });

  test('折行: 字不變, 每一行放得下, 不折在詞的中間', () => {
    const px = (size: number) => (s: string) => [...s].reduce((n, c) => n + (c < '\u2000' ? size / 2 : size), 0);
    const words = { ja: new Intl.Segmenter('ja', { granularity: 'word' }), zh: new Intl.Segmenter('zh-TW', { granularity: 'word' }) };
    const bad: string[] = [];
    for (const r of [...hall.full, ...hall.partial]) for (const l of r.song.lines) for (const [lang, text, wide] of [['ja', l.ja, px(24)], ['zh', plain(l.zh), px(12)]] as const) {
      const marked = phrase(text, lang), joints = new Set([...words[lang].segment(text)].map(s => s.index));
      if (marked.replaceAll(BREAK, '') !== text) bad.push(`字變了: ${text}`);
      for (const room of [268, 334, 432]) {                // 手機 320、390, 電腦
        const lines = wrap(marked, room, wide);
        if (lines.join('') !== text) bad.push(`少字: ${lines.join('／')}`);
        if (lines.some(t => wide(t.trimEnd()) > room)) bad.push(`${room} px 放不下: ${lines.join('／')}`);
        let n = 0;
        for (const t of lines.slice(0, -1)) {
          n += t.length;
          if (!/[\s、。，！？!?…」』）)]$/.test(t) && !joints.has(n)) bad.push(`切在詞的中間: ${lines.join('／')}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

/* ---------- 頁面上的歌 ---------- */
for (const s of SIDES) test(`${s.path}: 兩邊的歌都在 HTML 裡, 不重複不漏, 名字、連結、座位都對; 不是這一邊的藏著`, async ({ page }) => {
  await open(page, s.path);
  const seen = await page.locator('.hl-s').evaluateAll(list => list.map(el => ({
    name: el.getAttribute('aria-label'), hidden: (el as HTMLElement).hidden, blocks: [...el.querySelectorAll('.hl-f')].map(f => f.children.length), aisles: el.querySelectorAll('.hl-x').length,
    songs: [...el.querySelectorAll<HTMLAnchorElement>('.hl-a')].map(a => ({ id: a.dataset.id, href: a.getAttribute('href'), title: a.querySelector('b')!.textContent, label: a.getAttribute('aria-label')!, seats: a.dataset.s!, n: a.style.getPropertyValue('--n'),
      small: [...a.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(), play: 'play' in a.dataset, any: 'any' in a.dataset })),
  })));
  expect(seen.map(q => [q.name, q.hidden])).toEqual(SIDES.map(q => [q.name, q !== s]));
  seen.forEach((q, i) => {
    const { rows } = SIDES[i];
    expect(q.songs.map(a => a.id), q.name!).toEqual(rows.map(r => r.song.id));
    expect(q.blocks).toEqual(blocks(rows.length));
    expect(q.aisles).toBe(q.blocks.length - 1);
    rows.forEach((r, k) => {
      const a = q.songs[k], at = r.song.id;
      expect([a.href, a.title, +a.n], at).toEqual([r.href, r.song.title, r.song.lines.length]);
      expect(unpack(a.seats).join(''), at).toBe(r.seats.map(x => x[0]).join(''));
      expect(a.play, `${at} 能播的才有 ▶`).toBe(r.playable);
      expect(a.label.startsWith(r.label), a.label).toBe(true);
      expect(a.label.endsWith('，歌詞頁'), a.label).toBe(!r.playable);
      if (r.complete) expect(a.small, at).toMatch(new RegExp(`${r.segs} 段・${Math.floor(r.duration / 60)}:\\d\\d$`));
      else if (r.need) {
        expect(a.small, at).toContain(needText(r.need));
        // 寫的數字不比這一排畫出來的缺口少
        expect(+a.small.match(/(\d+) 則/)![1], at).toBeGreaterThanOrEqual(unpack(a.seats).join('').match(/n+/g)!.length);
      }
      expect(a.any, `${at} 沒有自己的圖才用共用的人`).toBe(!existsSync(`${ART}seats/${at}.webp`));
    });
  });
  // 這一頁的: 標題、按鈕、首數
  await expect(page).toHaveTitle(new RegExp(`^${s.name} \\|`));
  await expect(page.locator('h1')).toHaveText(s.name);
  await expect(page.locator('.sh-hero .cmd')).toHaveText(s.cmd);
  await expect(page.locator('.hl-tabs a')).toHaveText(SIDES.map(q => `${q.name}${q.rows.length} 首`));
  await expect(page.locator('.hl-tabs [aria-current="page"]')).toHaveText(`${s.name}${s.rows.length} 首`);
  await expect(page.locator('.hl-say')).toHaveText(NOTE);
  if (s === PARTIAL) await expect(page.locator('.hl-say')).toBeVisible(); else await expect(page.locator('.hl-say')).toBeHidden();
  await expect(page.locator('.hl-note')).toBeVisible();
});

test('兩頁各自的說明; 選單和播放頁的路徑都對到這一邊', async ({ page }) => {
  const desc = (path: string) => readFileSync(`dist${path}index.html`, 'utf-8').match(/<meta name="description" content="([^"]+)"/)![1];
  expect(desc(FULL.path)).not.toBe(desc(PARTIAL.path));
  for (const [path, back] of [[FULL.path, ''], [PARTIAL.path, ''], [hall.full[0]?.href, FULL.path], [hall.partial.find(r => r.playable)?.href, PARTIAL.path]] as const) {
    if (!path) continue;
    await page.goto(path);
    await page.locator('.sh-corner-uni').click();
    await expect(page.locator('#universe .uv-at[aria-current]'), `${path} 宇宙選單標在完整 Live`).toHaveAttribute('href', FULL.path);
    if (back) await expect(page.locator('.sh-hero .pa a').last(), path).toHaveAttribute('href', back);
  }
});

/* ---------- 每一種寬度 ---------- */
/** 一頁的 HTML 和它的樣式 */
const source = (s: Side) => {
  const html = readFileSync(`dist${s.path}index.html`, 'utf-8');
  return [html, ...[...html.matchAll(/<link rel="stylesheet" href="(\/_astro\/[^"]+)"/g)].map(m => readFileSync(`dist${m[1]}`, 'utf-8'))].join('\n');
};
test('用到的圖每一張都在; 封面晚一點載; 換邊的兩個按鈕不預抓', async ({ page }) => {
  for (const s of SIDES) {
    const text = source(s), used = [...new Set(text.match(/\/img\/hall\/[\w/-]+\.webp/g))];
    expect(used.length).toBeGreaterThan(10);
    expect(used.filter(f => !existsSync(`dist${f}`)), s.path).toEqual([]);
    const rules = JSON.parse(text.match(/<script type="speculationrules">(.+?)<\/script>/)![1]);
    expect(rules.prefetch.map((r: { where: { and: { not?: { href_matches: string[] } }[] } }) => SIDES.every(q => r.where.and.some(w => w.not?.href_matches.includes(q.path)))), s.path).toEqual([true]);
  }
  await page.goto(FULL.path);
  expect(await page.locator('.hl-a img:not([loading="lazy"])').count()).toBe(0);
});

for (const s of SEATED) test(`${s.name}: 每一個斷點的前後: 座位在歌名右邊、在畫面裡, 舞台是先載好的那一張, 歌名不折在詞的中間`, async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '寬度是寫死的, 跑一次就好');
  test.slow();
  await open(page, s.path);
  // 斷點從樣式裡讀: 改了、多了都會量到
  const cuts = await page.evaluate(() => [...document.styleSheets].flatMap(q => [...q.cssRules]).filter((r): r is CSSMediaRule => r instanceof CSSMediaRule && /\.hl ?> ?\*/.test(r.cssText)).flatMap(r => [...r.conditionText.matchAll(/(\d+)px/g)].map(m => +m[1])));
  expect(cuts.length).toBeGreaterThan(5);
  const words = new Intl.Segmenter('ja', { granularity: 'word' }), bad: string[] = [];
  for (const w of [...new Set([320, ...cuts.flatMap(n => [n, n + 1]), 2560])].sort((a, b) => a - b)) {
    await page.setViewportSize({ width: w, height: 768 });
    const lay = await layout(page), q = await page.evaluate(() => {
      const g = document.createRange(), px = (v: string) => parseFloat(v), stage = document.querySelector('.hl-stage')!;
      return {
        wide: document.documentElement.scrollWidth, view: document.documentElement.clientWidth, below: getComputedStyle(document.querySelector('.hl-s:not([hidden])')!).getPropertyValue('--below').trim() === '1',
        stage: getComputedStyle(stage).backgroundImage, first: [...document.querySelectorAll<HTMLLinkElement>('link[rel=preload][as=image][href^="/img/hall/"]')].filter(l => matchMedia(l.media).matches).map(l => l.href),
        aisles: [...document.querySelectorAll('.hl-s:not([hidden]) .hl-x')].map(e => e.getBoundingClientRect().height),
        songs: [...document.querySelectorAll<HTMLElement>('.hl-s:not([hidden]) .hl-a')].map(a => {
          const c = a.querySelector('canvas')!.getBoundingClientRect(), b = a.querySelector('b')!, play = getComputedStyle(a, '::after'), x = a.getBoundingClientRect().left;
          // 歌名一行一行寫了什麼
          const lines: string[] = []; let at = -99;
          for (const t of b.childNodes) for (let i = 0; i < (t.nodeType === 3 ? t.textContent!.length : 0); i++) { g.setStart(t, i); g.setEnd(t, i + 1); const y = g.getBoundingClientRect().top; if (Math.abs(y - at) > 8) { lines.push(''); at = y; } lines[lines.length - 1] += t.textContent![i]; }
          const right = (t: Node) => { g.selectNodeContents(t); return g.getBoundingClientRect().right; };
          return { mid: c.left + c.width / 2, name: right(b), small: right([...a.childNodes].find(t => t.nodeType === 3 && t.textContent!.trim())!), play: 'play' in a.dataset ? [x + px(play.left), x + px(play.left) + px(play.width)] : null, lines };
        }),
      };
    });
    if (q.wide > q.view) bad.push(`${w} 寬: 可以橫向捲動`);
    if (q.first.length !== 1 || q.stage !== `url("${q.first[0]}")`) bad.push(`${w} 寬: 舞台是 ${q.stage}, 先載的是 ${q.first}`);
    if (q.aisles.some(h => h < art.person.h)) bad.push(`${w} 寬: 橫走道比人還窄 ${q.aisles}`);
    s.rows.forEach((r, i) => {
      const { mid, name, small, play, lines } = q.songs[i], seats = fold(r.seats.length, lay.k), left = mid + Math.min(...seats.map(f => f.x)), right = mid + Math.max(...seats.map(f => f.x + f.n * PITCH)), at = `${w} 寬 ${r.song.id}: `;
      if (left < 0 || right > q.view) bad.push(`${at}座位在畫面外 ${left}–${right}`);
      if (!q.below && Math.max(name, small, play?.[1] ?? 0) > left - 8) bad.push(`${at}座位蓋到左欄, 字到 ${name}、${small}、▶ 到 ${play?.[1]}, 座位從 ${left}`);
      if (play && (play[0] < small || play[1] > q.view)) bad.push(`${at}▶ 的位置不對 ${play}, 小字到 ${small}`);
      const joints = new Set([...words.segment(r.song.title)].map(t => t.index));
      lines.slice(0, -1).reduce((n, t) => { if (!joints.has(n + t.length) && !t.endsWith(' ')) bad.push(`${at}歌名折成 ${lines.join('／')}`); return n + t.length; }, 0);
    });
  }
  expect(bad).toEqual([]);
});

test('橫走道、最後面的控台和後牆: 捲到了圖就在, 關掉 JavaScript 也在', async ({ page, browser, baseURL }) => {
  const parts = '.hl-s:not([hidden]) .hl-x, .hl-r', back = (e: Element) => getComputedStyle(e, '::before').backgroundImage;
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL, viewport: page.viewportSize() }), still = await ctx.newPage();
  await still.route(outside, r => r.abort('blockedbyclient'));
  for (const s of SIDES) {
    await open(page, s.path);
    await still.goto(s.path);
    expect(await page.locator(parts).count()).toBe(blocks(s.rows.length).length);
    for (const [i, e] of (await page.locator(parts).all()).entries()) {
      await e.scrollIntoViewIfNeeded();
      await expect.poll(() => e.evaluate(back), { message: `${s.path} 第 ${i + 1} 塊` }).toMatch(/\/img\/hall\/list\/(cross|rear)[\w-]*\.webp/);
      expect(await still.locator(parts).nth(i).evaluate(back), `${s.path} 第 ${i + 1} 塊, 沒有 JavaScript`).toBe(await e.evaluate(back));
    }
  }
  await ctx.close();
});

/* ---------- 畫出來的座位 ---------- */
/** 這個寬度的版面 (跟 hallList.ts 一樣從樣式讀) */
const layout = (page: Page) => page.evaluate((): Lay => {
  const css = getComputedStyle(document.querySelector('.hl-s:not([hidden])')!), v = (k: string) => parseFloat(css.getPropertyValue(k));
  return { k: v('--k'), fold: v('--fold'), feet: 58 };
});
/** 捲到第 i 首, 等它的座位畫好 (還沒畫的畫布是 0×0, 座位的位置還算不出來) */
async function rowAt(page: Page, i: number) {
  const a = songs(page).nth(i);
  await a.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await expect.poll(() => a.locator('canvas').evaluate((c: HTMLCanvasElement) => c.width > 0 && c.getContext('2d')!.getImageData(c.width >> 1, c.height - 14, 1, 1).data[3]), { message: '座位沒有畫出來' }).toBe(255);
  return a;
}
/** 讀回第 i 首每個座位畫的是什麼 (l 站著、o 坐著、n 蓋白布、? 認不出來)。只看畫布上的格子 */
async function drawn(page: Page, i: number, lay: Lay, n: number): Promise<string> {
  const a = await rowAt(page, i);
  return a.locator('canvas').evaluate((c: HTMLCanvasElement, seats) => {
    const g = c.getContext('2d')!, W = c.width, d = g.getImageData(0, 0, W, c.height).data, H = W / 2, px = (x: number, y: number) => d.subarray((y * W + x) * 4, (y * W + x) * 4 + 4);
    const solid = (x: number, y: number) => [4, 5, 6, 7, 8].some(k => px(x + k, y)[3] === 255);
    return seats.map(({ x, y }) => {
      let cloth = 0, all = 0;
      for (let k = 2; k < 11; k++) for (let up = 17; up < 23; up++) { const q = px(H + x + k, y - up); all++; if (q[3] === 255 && (q[0] + q[1] + q[2]) / 3 > 84 && q[2] >= q[0]) cloth++; }
      return cloth > all * .7 ? 'n' : solid(H + x, y - 38) ? 'l' : solid(H + x, y - 31) ? 'o' : '?';
    }).join('');
  }, places(n, lay));
}

for (const s of SEATED) test(`${s.name}: 每一首的每個座位都照資料畫 (站著、坐著、空椅), 每一排都對著舞台的正中間`, async ({ page }) => {
  test.slow();
  await open(page, s.path);
  const lay = await layout(page);
  for (const [i, r] of s.rows.entries()) expect(await drawn(page, i, lay, r.seats.length), r.song.id).toBe(r.seats.map(x => x[0]).join(''));
  const mid = await page.evaluate(() => {
    const e = document.querySelector<HTMLElement>('.hl-stage')!, css = getComputedStyle(e);
    return parseFloat(css.backgroundPositionX) + parseFloat(css.getPropertyValue('--sw')) / 2;
  });
  const rows = await page.locator('.hl-s:not([hidden]) canvas').evaluateAll(list => list.map(c => { const q = c.getBoundingClientRect(); return q.left + q.width / 2; }));
  expect(new Set(rows)).toEqual(new Set([mid]));
});

test('改視窗大小: 座位跟著重畫', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '寬度是寫死的, 跑一次就好');
  test.slow();
  const s = SEATED.reduce((a, b) => b.rows.at(-1)!.seats.length > a.rows.at(-1)!.seats.length ? b : a);
  await open(page, s.path);
  await rowAt(page, s.rows.length - 1);                    // 最長的幾首: 窄的時候要折
  for (const w of [1638, 820, 390, 1100]) {
    await page.setViewportSize({ width: w, height: 768 });
    const lay = await layout(page), near = await songs(page).evaluateAll(l => l.flatMap((a, i) => { const q = a.getBoundingClientRect(); return q.bottom > -150 && q.top < innerHeight + 150 ? [i] : []; }));
    expect(near.length).toBeGreaterThan(0);
    for (const i of near) { const { song, seats } = s.rows[i]; await expect.poll(() => drawn(page, i, lay, seats.length), { message: `${w} 寬 ${song.id}` }).toBe(seats.map(x => x[0]).join('')); }
  }
});

/** 一張圖: 讀得到每一格的顏色 (r, g, b, a) */
async function grid(src: string | Buffer) {
  const { data, info: { width: w, height: h } } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { w, h, at: (x: number, y: number) => data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4) };
}
type Grid = Awaited<ReturnType<typeof grid>>;
/** 第 i 首的畫布 */
const canvasOf = async (page: Page, i: number) => grid(Buffer.from((await (await rowAt(page, i)).locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL())).split(',')[1], 'base64'));
/** 畫布上從 (x, y) 開始 w×h 那一塊, 是不是圖上 (sx, sy) 那一塊壓暗之後的樣子: 對得上的有幾成, 壓暗多少 (0–1) */
function same(cv: Grid, x: number, y: number, im: Grid, sx: number, sy: number, w: number, h: number) {
  const night = [10, 10, 21], dots: [Uint8Array | Buffer, Uint8Array | Buffer][] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const p = im.at(sx + i, sy + j); if (p[3] === 255) dots.push([cv.at(x + i, y + j), p]); }
  const dim = dots.map(([c, p]) => (p[0] + p[1] + p[2] - c[0] - c[1] - c[2]) / (p[0] + p[1] + p[2] - 41)).filter(Number.isFinite).sort((a, b) => a - b).at(dots.length >> 1) ?? 0;
  return { dim, part: dots.filter(([c, p]) => night.every((v, k) => Math.abs(p[k] + (v - p[k]) * dim - c[k]) <= 3)).length / dots.length };
}
test('每個座位坐的是圖上的第幾個人; 椅子擋在人前面, 後一排擋在前一排前面; 越後面越暗; 兩端有燈, 坐著的頭上有光', async ({ page }) => {
  test.slow();
  const chairs = await grid(`${ART}chairs.webp`), { person: p, chairs: c } = art, mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
  for (const s of SEATED) {
    await open(page, s.path);
    const lay = await layout(page), own = s.rows.filter(r => existsSync(`${ART}seats/${r.song.id}.webp`)), dims: number[] = [];
    for (const r of new Set([own[0], own[own.length >> 1], own.at(-1)!])) {
      if (!r) continue;
      const at = r.song.id, n = r.seats.length, rows = fold(n, lay.k), seats = places(n, lay), cv = await canvasOf(page, s.rows.indexOf(r)), H = cv.w / 2;
      const strip = { live: r.seats.includes('live') ? await grid(`${ART}seats/${at}.webp`) : null, other: r.seats.includes('other') ? await grid(`${ART}seats/${at}-sit.webp`) : null, none: null };
      const heads: number[][] = rows.map(() => []), backs: ReturnType<typeof same>[] = [];
      for (const { i, r: row, x, y } of seats) {
        const how = r.seats[i], im = strip[how], [tall, top, h] = how === 'live' ? [p.h, 11, 18] : [p.low, 6, 8];
        if (im) heads[row].push(same(cv, H + x, y - tall + top, im, i * p.w + p.x, top, PITCH, h).part);
        backs.push(same(cv, H + x, y - 20, chairs, Math.round(x / PITCH + c.n / 2) * PITCH, (how === 'none' ? c.h : 0) + c.feet - 20, PITCH, 10));
        if (how === 'other' && !row) expect(cv.at(H + x + 6, y - 44)[3], `${at} 第 ${i + 1} 句頭上的光`).toBeGreaterThan(0);
      }
      heads.forEach((l, k) => { if (l.length) expect(mean(l), `${at} 第 ${k + 1} 排的人`).toBeGreaterThan(.8); });
      expect(mean(backs.map(q => q.part)), `${at} 的椅背`).toBeGreaterThan(.9);
      dims.push(mean(backs.filter((_, i) => Math.abs(seats[i].x) < 3 * PITCH).map(q => q.dim)));      // 只量正中間的幾個: 同一排越旁邊也越暗
      // 最寬的那一排, 頭尾兩個座位旁邊的燈
      const wide = rows.reduce((a, b) => b.n > a.n ? b : a), [head, tail] = [seats[wide.a], seats[wide.a + wide.n - 1]];
      for (const [x, y] of [[head.x - 16, head.y], [tail.x + PITCH, tail.y]]) expect([...Array(16 * 24).keys()].filter(d => cv.at(H + x + d % 16, y - 22 + (d >> 4))[3]).length, `${at} 兩端的燈`).toBeGreaterThan(60);
    }
    for (const [i, d] of dims.entries()) expect(d, `${s.name}: 越後面越暗`).toBeGreaterThan((dims[i - 1] ?? 0) - .015);      // 顏色只有整數, 差一階是 .011
    const from = s.rows.indexOf(own[0]), to = s.rows.indexOf(own.at(-1)!);
    if (from < 3 && to > from + 4) expect(dims.at(-1)! - dims[0], `${s.name}: 越後面越暗`).toBeGreaterThan(.05);      // 前面幾排差得最多
  }
});

test('誰擋在誰前面: 椅子擋住人, 後一排的人擋住前一排的椅子', async ({ page }) => {
  // 換成純色的圖 (人是紅的, 椅子是藍的), 每一格是誰看顏色就知道
  const { person: p, chairs: c } = art, flat = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 4, background } }).png().toBuffer();
  const [man, low, chair] = await Promise.all([flat(p.w * 130, p.h, '#f00'), flat(p.w * 130, p.low, '#f00'), flat(PITCH * c.n, c.h * 3, '#00f')]);
  await page.route('**/img/hall/list/seats/**', r => r.fulfill({ body: /-(sit|look)\.webp$/.test(r.request().url()) ? low : man, contentType: 'image/png' }));
  await page.route('**/img/hall/list/chairs.webp', r => r.fulfill({ body: chair, contentType: 'image/png' }));
  for (const s of SEATED) {
    await open(page, s.path);
    const lay = await layout(page);
    for (const i of new Set([0, s.rows.length - 1])) {
      const { song, seats: how } = s.rows[i], seats = places(how.length, lay), last = seats.at(-1)!.r, cv = await canvasOf(page, i), who = (x: number, y: number) => { const q = cv.at(cv.w / 2 + x + (PITCH >> 1), y); return q[3] < 255 ? '空的' : q[0] > q[2] ? '人' : '椅子'; };
      for (const { i: k, r, x, y } of seats) if (how[k] !== 'none') {
        if (r === last) expect(who(x, y - 12), `${song.id} 第 ${k + 1} 句的椅子`).toBe('椅子');
        expect(who(x, y - (how[k] === 'live' ? p.h : p.low) + 3), `${song.id} 第 ${k + 1} 句的頭`).toBe('人');
      }
    }
  }
});

for (const [w, scale] of [[1638, 1.5625], [1440, 1], [820, 1.25], [535, 1.5625], [390, 3]]) test(`歌和歌之間的線 (${w} 寬、放大 ${scale} 倍): 筆直的一條, 從最左到最右沒有斷; 折成幾排的歌也只有最下面一條`, async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', '寬度和倍數是寫死的, 跑一次就好');
  const ctx = await browser.newContext({ baseURL, viewport: { width: w, height: 768 }, deviceScaleFactor: scale }), page = await ctx.newPage(), bad: string[] = [];
  await page.route(outside, r => r.abort('blockedbyclient'));
  for (const s of SEATED) {
    await open(page, s.path);
    await page.addStyleTag({ content: '.hl-a { color: transparent !important } .hl-a > *, .hl-a::after, .sh-cli { visibility: hidden !important }' });      // 留下線和地板
    const { rows, view, stage } = await page.evaluate(() => ({
      rows: [...document.querySelectorAll<HTMLElement>('.hl-s:not([hidden]) :is(.hl-a, .hl-x)')].map(e => { const q = e.getBoundingClientRect(); return { id: e.dataset.id, top: q.top + scrollY, bottom: q.bottom + scrollY }; }),
      view: document.documentElement.clientWidth, stage: document.querySelector('.hl-stage')!.getBoundingClientRect().bottom + scrollY,
    }));
    const { data, info: { width, height } } = await sharp(await page.screenshot({ fullPage: true, scale: 'device' })).greyscale().raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => data[y * width + x], right = Math.round(view * scale);
    for (const { id = '橫走道', top, bottom } of rows) {
      // 每一欄: 底下那條線附近, 比線後面的地板亮很多的是哪幾列。整條線合起來不能超過一條線的粗細
      const y = Math.round(bottom * scale), near = Array.from({ length: 11 }, (_, i) => y - 6 + i).filter(v => v < height), line = new Set<number>();
      let gap = 0;
      for (let x = 1; x < right; x++) {
        const floor = at(x, near.at(-1)!), peak = Math.max(...near.map(v => at(x, v)));
        if (peak - floor < 25) gap++;
        else for (const v of near) if (at(x, v) > floor + (peak - floor) * .6) line.add(v);
      }
      if (gap || line.size > Math.ceil(scale)) bad.push(`${id}: 線在第 ${[...line].sort((a, b) => a - b)} 列, ${gap} 欄沒有線`);
      // 上一條線到這一條線的中間, 沒有哪一列突然變亮
      if (id !== '橫走道') for (const x of [.1, .5, .9].map(v => Math.round(right * v))) for (let v = Math.round(Math.max(top, stage + 4) * scale) + 3; v < y - 6; v++) if (at(x, v) - at(x, v - 1) > 8) { bad.push(`${id}: 第 ${v} 列多了一條線`); break; }
    }
  }
  expect(bad).toEqual([]);
  await ctx.close();
});

test('還沒有圖的歌: 前面少一首, 坐的還是同一排人; 每一首從不同的人開始', async ({ page }) => {
  const s = SEATED.reduce((a, b) => b.rows.length > a.rows.length ? b : a), gone = s.rows[0], look = [...new Set([1, 2, s.rows.length >> 1, s.rows.length - 1])].filter(i => i > 0 && s.rows[i]?.seats.includes('live'));
  test.skip(look.length < 2, '歌太少');
  test.slow();
  const { person: p } = art, crowd = await grid(`${ART}seats/_any.webp`), people = crowd.w / p.w;
  await page.route(/\/hall\/list\/seats\/(?!_any)/, r => r.fulfill({ status: 404 }));
  /** 第 i 首畫布上有東西的格子 (明暗會照第幾排變, 所以只比形狀); 第一個座位是圖上的第幾個人 (拿第一個站著的去跟圖上每一個比) */
  const shape = async (i: number, r: HallRow) => {
    const cv = await canvasOf(page, i), k = r.seats.indexOf('live'), { x, y } = places(r.seats.length, await layout(page))[k];
    const fit = [...Array(people).keys()].map(m => same(cv, cv.w / 2 + x, y - p.h + 11, crowd, m * p.w + p.x, 11, PITCH, 18).part);
    return { all: [...Array(cv.w * cv.h).keys()].map(d => cv.at(d % cv.w, Math.floor(d / cv.w))[3] ? 1 : 0).join(''), first: (fit.indexOf(Math.max(...fit)) - k + people) % people };
  };
  await open(page, s.path);
  const before = []; for (const i of look) before.push(await shape(i, s.rows[i]));
  expect(new Set(before.map(q => q.first)).size, `每一首都從同一個人開始 ${before.map(q => q.first)}`).toBeGreaterThan(1);
  await page.route(`**${s.path}`, async r => {
    const q = await r.fetch(), html = await q.text(), less = html.replace(new RegExp(`<a class="hl-a"[^>]*data-id="${gone.song.id}"[^]*?</a>`), '');
    await r.fulfill({ response: q, body: less });
  });
  await open(page, s.path);
  await expect(songs(page)).toHaveCount(s.rows.length - 1);
  for (const [j, i] of look.entries()) expect((await shape(i - 1, s.rows[i])).all === before[j].all, `${s.rows[i].song.id} 坐的人換了`).toBe(true);
});

test('沒有自己的圖的歌: 用共用的一組人, 座位一樣照資料畫', async ({ page }) => {
  for (const s of SIDES) {
    const i = s.rows.findIndex(r => r.seats.includes('live')), r = s.rows[i];
    if (!r) continue;
    const used: string[] = [];
    await page.route(`**/img/hall/list/seats/${r.song.id}*.webp`, q => q.fulfill({ status: 404 }));
    page.on('request', q => { if (q.url().includes('/seats/_any')) used.push(q.url()); });
    await open(page, s.path);
    expect(await drawn(page, i, await layout(page), r.seats.length), r.song.id).toBe(r.seats.map(x => x[0]).join(''));
    expect(used.length, r.song.id).toBeGreaterThan(0);
  }
});

test('圖全部載不到: 歌名、小字、連結、換邊都還在', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/\/(img|covers)\//, r => r.fulfill({ status: 404 }));
  await open(page, FULL.path);
  for (const s of [PARTIAL, FULL]) {
    await turnTo(page, s);
    expect(await songs(page).evaluateAll(list => list.map(a => (a as HTMLAnchorElement).getAttribute('href')))).toEqual(s.rows.map(r => r.href));
    for (const [i, r] of s.rows.entries()) await expect(songs(page).nth(i).locator('b')).toHaveText(r.song.title);
  }
  const r = hall.full[0];
  await songs(page).first().locator('b').click();
  await expect(page).toHaveURL(new RegExp(`${r.href}$`));
  expect(errors).toEqual([]);
});

test('圖用到才載: 另一邊的人、歌詞、歌詞的字型都不會先抓', async ({ page }, info) => {
  const got: string[] = [];
  page.on('request', r => got.push(new URL(r.url()).pathname));
  const later = [...readFileSync(`dist${FULL.path}index.html`, 'utf-8').match(/<style data-page-px-later>.*?<\/style>/s)![0].matchAll(/url\('([^']+)'\)/g)].map(m => m[1]);
  expect(later).toHaveLength(2);
  await open(page, FULL.path);
  await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 300) { scrollTo(0, y); await new Promise(r => setTimeout(r, 40)); } });
  await page.waitForTimeout(300);
  const seats = () => [...new Set(got.filter(p => p.includes('/hall/list/seats/')).map(p => p.split('/').at(-1)!.replace(/(-sit)?\.webp$/, '')))].sort();
  await expect.poll(seats).toEqual(hall.full.map(r => existsSync(`${ART}seats/${r.song.id}.webp`) ? r.song.id : '_any').filter((v, i, a) => a.indexOf(v) === i).sort());
  expect(got.filter(p => p.endsWith('/words.json') || later.includes(p))).toEqual([]);
  expect(got.filter((p, i) => p.startsWith('/img/hall/') && got.indexOf(p) !== i), '同一張圖抓了兩次').toEqual([]);
  // 指到座位才抓歌詞和字型, 而且只抓那兩個小檔, 不用抓全站的大檔 (讀螢幕唸的那一份也不用)
  const fonts = got.filter(p => p.startsWith('/fonts/'));
  await point(page, info.project.name === 'mobile', 0, 0, hall.full[0].seats.length);
  await expect(tip(page)).toBeVisible();
  await page.waitForTimeout(300);
  await expect.poll(() => got.filter(p => p.startsWith('/fonts/')).slice(fonts.length).sort()).toEqual([...later].sort());
  expect(got.filter(p => p.endsWith('/words.json'))).toEqual(['/live/full/words.json']);
  // 看過歌詞的人換到另一邊, 那一邊的歌詞先載好
  await turnTo(page, PARTIAL);
  await expect.poll(() => got.filter(p => p.endsWith('/words.json'))).toEqual(['/live/full/words.json', '/live/partial/words.json']);
});

/* ---------- 浮出的那一句 ---------- */
/** 第 i 首第 k 個座位在畫面上的位置 (胸口那麼高) */
async function seat(page: Page, i: number, k: number, n: number) {
  const a = await rowAt(page, i), at = places(n, await layout(page))[k];
  await page.waitForTimeout(60);
  const q = (await a.locator('canvas').boundingBox())!;
  return { x: q.x + q.width / 2 + at.x + PITCH / 2, y: q.y + at.y - 18 };
}
/** 指到 (手機是點) 第 i 首的第 k 個座位 */
async function point(page: Page, touch: boolean, i: number, k: number, n: number) {
  const { x, y } = await seat(page, i, k, n);
  if (touch) await page.touchscreen.tap(x, y); else await page.mouse.move(x, y);
  return { x, y };
}
/** 浮出的那一句寫的字: 日文、哪一種影片、中文 */
const said = (page: Page) => tip(page).locator('> *').evaluateAll(list => list.map(e => e.textContent!.replaceAll('\u200b', '')));
const line = (r: HallRow, k: number) => [r.song.lines[k].ja, r.kinds[k] ?? '', plain(r.song.lines[k].zh)];
/** 每一首挑幾個座位: 頭、中間、尾, 加上每一種狀態各一個 */
const picks = (r: HallRow) => [...new Set([0, r.seats.length >> 1, r.seats.length - 1, ...(['live', 'other', 'none'] as const).map(s => r.seats.indexOf(s)).filter(k => k >= 0)])];

for (const s of SEATED) test(`${s.name}: 指到 (手機是點) 座位, 浮出那一句, 整塊在畫面裡, 沒有蓋到那個座位和歌名`, async ({ page }, info) => {
  test.slow();
  const touch = info.project.name === 'mobile';
  await open(page, s.path);
  for (const [i, r] of s.rows.entries()) for (const k of picks(r)) {
    const at = `${r.song.id} 第 ${k + 1} 句`, { x } = await point(page, touch, i, k, r.seats.length);
    await expect(tip(page), at).toBeVisible();
    await expect.poll(() => said(page), { message: at }).toEqual(line(r, k));
    const seat = await songs(page).nth(i).locator('canvas').evaluate((c, y) => c.getBoundingClientRect().top + y, places(r.seats.length, await layout(page))[k].y);
    const { box, view, names, line: x0 } = await tip(page).evaluate(t => {
      const q = t.getBoundingClientRect(), hits = [...document.querySelectorAll('.hl-s:not([hidden]) .hl-a b')].filter(b => { const g = document.createRange(); g.selectNodeContents(b); return [...g.getClientRects()].some(c => q.left < c.right && c.left < q.right && q.top < c.bottom - 4 && c.top + 4 < q.bottom); });
      return { box: { l: q.left, t: q.top, r: q.right, b: q.bottom }, view: { w: document.documentElement.clientWidth, h: innerHeight, hd: document.querySelector('.sh-hd')!.getBoundingClientRect().bottom }, names: hits.map(b => b.textContent), line: q.left + parseFloat((t as HTMLElement).style.getPropertyValue('--sx')) };
    });
    expect(box.l >= 0 && box.r <= view.w && box.t >= view.hd - 1 && box.b <= view.h, `${at} 超出畫面 ${JSON.stringify([box, view])}`).toBe(true);
    expect(box.l < x + 6 && box.r > x - 6 && box.t < seat && box.b > seat - 40, `${at} 蓋到那個座位 ${JSON.stringify([box, seat])}`).toBe(false);
    expect(names, `${at} 蓋到歌名`).toEqual([]);
    expect(Math.abs(x0 - x), `${at} 線沒有對著座位`).toBeLessThanOrEqual(1.5);
  }
  // 讀螢幕唸得到同一句
  const r = s.rows.at(-1)!, k = picks(r).at(-1)!;
  await expect(page.locator('[data-say]')).toHaveText(line(r, k).filter(Boolean).join(' '), { useInnerText: false });
});

test('指到 (手機是點) 座位的反應: 歌名變色、那個人舉手, 手機頭上多一個記號; 按上一頁換回另一邊, 句子就收起來', async ({ page }, info) => {
  const touch = info.project.name === 'mobile';
  await open(page, FULL.path);
  const lay = await layout(page);
  /** 最後一個有現場的座位。每一排頭尾各兩個不算: 前一排尾端的燈會蓋到那裡 */
  const last = (r: HallRow) => existsSync(`${ART}seats/${r.song.id}.webp`) ? fold(r.seats.length, lay.k).flatMap(f => [...r.seats.keys()].slice(f.a + 2, f.a + f.n - 2)).findLast(k => r.seats[k] === 'live') : undefined;
  const at = SEATED.flatMap(s => s.rows.map((r, i) => ({ s, r, i, k: last(r) }))).findLast(q => q.k !== undefined);
  test.skip(!at, '沒有現場的句子');
  const { s, r, i } = at!, k = at!.k!, up = await grid(`${ART}seats/${r.song.id}-up.webp`), { person: p } = art;
  if (s !== FULL) await turnTo(page, s);
  const { x, y } = places(r.seats.length, lay)[k], name = songs(page).nth(i).locator('b');
  /** 歌名的顏色, 那個座位的人跟舉手的圖對得上幾成, 頭上有幾格是記號的顏色 */
  const look = async () => {
    const cv = await canvasOf(page, i), X = cv.w / 2 + x, mark = [...Array(PITCH * 8).keys()].filter(d => { const q = cv.at(X + d % PITCH, y - 56 + Math.floor(d / PITCH)); return q[0] === 236 && q[1] === 214 && q[2] === 184; });
    return { color: await name.evaluate(b => getComputedStyle(b).color), hand: same(cv, X - p.x, y - p.h, up, k * p.w, 0, p.w, p.h - 8).part, mark: mark.length };
  };
  const before = await look();
  await point(page, touch, i, k, r.seats.length);
  await expect(tip(page)).toBeVisible();
  await expect.poll(async () => (await look()).hand, { message: '沒有舉手' }).toBeGreaterThan(.95);
  const after = await look();
  expect(before.hand).toBeLessThan(.95);
  expect(after.color, '歌名的顏色').not.toBe(before.color);
  expect(after.mark - before.mark, '頭上的記號').toBe(touch ? 9 : 0);
  expect(await tip(page).locator('> span').evaluateAll(l => l.map(e => getComputedStyle(e).fontSize))).toEqual(['24px', '12px']);
  if (s === FULL) return;
  await page.goBack();
  await expect(page.locator('h1')).toHaveText(FULL.name);
  await expect(page.locator('.hl-s[hidden] .hl-a.on')).toHaveCount(0);
  if (touch) await expect(tip(page)).toBeHidden();
});

/** 畫面上這一點現在是第幾首的第幾個座位 (照座位的位置算), 不在座位上是 null */
async function under(page: Page, s: Side, x: number, y: number) {
  const lay = await layout(page), box = await page.locator('.hl-s:not([hidden]) canvas').evaluateAll(l => l.map(c => { const q = c.getBoundingClientRect(); return [q.left + q.width / 2, q.top]; }));
  for (let i = box.length - 1; i >= 0; i--) { const k = seatAt(x - box[i][0], y - box[i][1], s.rows[i].seats.length, lay); if (k >= 0) return { i, k }; }
  return null;
}
/** 亮著的、浮出來的, 就是滑鼠底下那一個; 滑鼠底下沒有座位就都沒有 */
async function follows(page: Page, s: Side, x: number, y: number, how: string) {
  const q = await under(page, s, x, y);
  if (!q) { await expect(tip(page), how).toBeHidden(); await expect(page.locator('.hl-a.on'), how).toHaveCount(0); return q; }
  await expect.poll(() => said(page), { message: how }).toEqual(line(s.rows[q.i], q.k));
  await expect(tip(page), how).toBeVisible();
  await expect(page.locator('.hl-a.on'), how).toHaveCount(1);
  await expect(songs(page).nth(q.i), how).toHaveClass(/\bon\b/);
  return q;
}
const scrolled = (page: Page) => page.evaluate(() => scrollY);
for (const w of [1440, 720]) test(`滑鼠停著、畫面捲過去 (${w} 寬): 停下來之後, 亮的和浮出的是現在滑鼠底下那一句`, async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '手機沒有滑鼠');
  const s = SEATED[0], rows = s.rows.slice(0, 3);
  await page.setViewportSize({ width: w, height: 768 });
  await open(page, s.path);
  await tall(page);
  await tab(page, s).click();                              // 焦點留在按鈕上: 用鍵盤捲的也要算
  const lay = await layout(page), chest: number[] = [];    // 前三首正中間的胸口, 離頁面最上面多遠
  for (const i of rows.keys()) { const a = await rowAt(page, i); chest.push(await a.locator('canvas').evaluate(c => scrollY + c.getBoundingClientRect().top) + lay.feet - 18); }
  await page.evaluate(() => scrollTo(0, 0));
  const stage = (await page.locator('.hl-stage').boundingBox())!, x = Math.round((await songs(page).first().locator('canvas').evaluate(c => { const q = c.getBoundingClientRect(); return q.left + q.width / 2; }))) + 3, y = Math.round(stage.y) + 60;
  await page.mouse.move(x, y);
  expect(await follows(page, s, x, y, '還在舞台上')).toBeNull();
  let at = 0;
  for (const [i, top] of [...chest.entries(), [0, chest[0]] as const]) {
    await page.mouse.wheel(0, Math.round(top - y) - at);
    at = Math.round(top - y);
    await expect.poll(() => scrolled(page)).toBe(at);
    expect((await follows(page, s, x, y, `捲到第 ${i + 1} 首`))?.i).toBe(i);
  }
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => scrolled(page)).toBeGreaterThan(at + 20);
  await expect.poll(async () => { const a = await scrolled(page); await page.waitForTimeout(80); return await scrolled(page) - a; }).toBe(0);
  await follows(page, s, x, y, '用鍵盤捲');
  await page.mouse.wheel(0, -2000);
  await expect.poll(() => scrolled(page)).toBe(0);
  expect(await follows(page, s, x, y, '捲回舞台')).toBeNull();
});

test('座位的圖晚到: 還沒畫出來的時候, 滑鼠捲到 (手機是點) 哪裡就認得出是哪一句, 圖到了也沒有變', async ({ page }, info) => {
  const touch = info.project.name === 'mobile', s = SEATED[0];
  for (const w of touch ? [390] : [1440, 720]) for (const i of new Set([s.rows.length >> 1, s.rows.length - 1])) {
    const how = `${w} 寬 ${s.rows[i].song.id}`, canvas = songs(page).nth(i).locator('canvas');
    if (!touch) await page.setViewportSize({ width: w, height: 768 });
    let send = () => {};
    const late = new Promise<void>(ok => { send = ok; });
    await page.route('**/img/hall/list/seats/**', async q => { await late; await q.continue().catch(() => {}); });
    await page.goto(s.path, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    await tall(page);
    const y = Math.round((await page.locator('.hl-stage').boundingBox())!.y) + 60;
    const [mid, down] = await canvas.evaluate((c, y) => { const q = c.getBoundingClientRect(); return [Math.round(q.left + q.width / 2) + 3, Math.round(q.bottom - 22 - y)]; }, y);      // 最後一排正中間的胸口。沒畫的畫布只有中線和下緣是對的
    if (touch) await page.evaluate(d => scrollBy(0, d), down);
    else { await page.mouse.move(mid, y); await page.mouse.wheel(0, down); }
    await expect.poll(() => scrolled(page), { message: how }).toBe(down);
    if (touch) await page.touchscreen.tap(mid, y);
    await expect(songs(page).nth(i), how).toHaveClass(/\bon\b/);
    await expect(tip(page), how).toBeVisible();
    const early = await said(page), width = () => canvas.evaluate((c: HTMLCanvasElement) => c.width);
    expect(await width(), `${how}: 圖還沒到`).toBe(0);
    send();
    await expect.poll(width, { message: how }).toBeGreaterThan(0);
    const q = await under(page, s, mid, y + down - await scrolled(page));
    expect(q?.i, how).toBe(i);
    expect(early, how).toEqual(line(s.rows[i], q!.k));
    await page.waitForTimeout(150);
    expect(await said(page), how).toEqual(early);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.route(outside, r => r.abort('blockedbyclient'));
  }
});

test('滑鼠停在座位上、改用鍵盤走: 句子跟著鍵盤, 滑鼠沒動就搶不走, 動了才換回滑鼠', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '手機沒有滑鼠');
  const s = SEATED[0], r = s.rows[0], last = s.rows.length - 1;
  await open(page, s.path);
  const { x, y } = await point(page, false, 0, 0, r.seats.length);
  await expect.poll(() => said(page)).toEqual(line(r, 0));
  await expect(tip(page)).toBeVisible();
  /** 畫面捲動之後, Safari 會在滑鼠停著的地方補一個事件。浮出的那一塊不能被它換掉 */
  const echo = async (x: number, y: number) => {
    const where = () => tip(page).evaluate((t: HTMLElement) => [t.hidden, t.style.cssText, t.innerText]), before = await where();
    await page.evaluate(([x, y]) => { for (const t of ['pointerover', 'pointermove']) document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent(t, { pointerType: 'mouse', clientX: x, clientY: y, bubbles: true })); }, [x, y]);
    await page.waitForTimeout(150);
    expect(await where(), '滑鼠沒動').toEqual(before);
  };
  await page.locator('.hl-tabs a').last().focus();
  await page.keyboard.press('Tab');
  await expect(tip(page), '改用鍵盤, 滑鼠那一句收起來').toBeHidden();
  for (const _ of s.rows.slice(1)) await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  await expect(tip(page), '只按 Tab, 滑鼠底下的不會自己亮').toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => said(page)).toEqual(line(s.rows[last], 0));
  await expect(tip(page)).toBeVisible();
  await echo(x, y);
  const q = (await songs(page).nth(last).locator('canvas').boundingBox())!, X = Math.round(q.x + q.width / 2) + 3, Y = Math.round(q.y) + 48;
  await page.mouse.move(X, Y);
  const hot = (await follows(page, s, X, Y, '滑鼠動了'))!, next = (hot.k + 1) % s.rows[last].seats.length;
  expect(hot.i).toBe(last);
  await page.keyboard.press('ArrowRight');                 // 焦點還在這一首上: 從滑鼠指的那一句接著走
  await expect.poll(() => said(page)).toEqual(line(s.rows[last], next));
  await expect(tip(page)).toBeVisible();
  await echo(X, Y);
});

test('滑鼠移到頁首、鍵盤走到頁尾: 句子收起來', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '手機沒有滑鼠');
  const s = SEATED[0];
  await open(page, s.path);
  const { x } = await point(page, false, 0, 0, s.rows[0].seats.length);
  await expect(tip(page)).toBeVisible();
  await page.mouse.move(x, 10);
  await expect(tip(page), '滑鼠在頁首').toBeHidden();
  await expect(page.locator('.hl-a.on')).toHaveCount(0);
  await songs(page).last().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tip(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(tip(page), '焦點在頁尾').toBeHidden();
  await expect(page.locator('.hl-a.on')).toHaveCount(0);
});

test('視窗很窄、用滑鼠: 指到的人不會從滑鼠底下跑掉, 頁面不捲也不撐開, 句子整塊看得到', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '手機沒有滑鼠');
  test.slow();
  const s = SEATED.at(-1)!, rows = [...new Set([0, s.rows.length >> 1, s.rows.length - 1])];
  const where = () => page.evaluate(() => [scrollY, ...[...document.querySelectorAll('.hl-s:not([hidden]) .hl-a')].map(a => a.getBoundingClientRect().top)]);
  for (const w of [720, 400]) {
    await page.setViewportSize({ width: w, height: 768 });
    await open(page, s.path);
    await tall(page);
    for (const i of rows) for (const [j, edge] of ['畫面中間', '貼著最下面', '頂到頁首'].entries()) {
      const r = s.rows[i], n = r.seats.length, k = [n >> 1, 0, n - 1][j], a = await rowAt(page, i), at = places(n, await layout(page))[k], how = `${w} 寬 ${r.song.id} 第 ${k + 1} 句, ${edge}`;
      await page.mouse.move(2, 2);
      await a.evaluate((e, j) => { const q = e.getBoundingClientRect(); if (j) scrollBy(0, j === 1 ? q.bottom - innerHeight + 4 : q.top - 60); }, j);
      await page.waitForTimeout(150);
      const q = (await a.locator('canvas').boundingBox())!, x = q.x + q.width / 2 + at.x + PITCH / 2, y = q.y + at.y - 18, before = await where();
      await page.mouse.move(x, y);
      await expect.poll(() => said(page), { message: how }).toEqual(line(r, k));
      await expect(tip(page), how).toBeVisible();
      const box = (await tip(page).boundingBox())!, top = await page.evaluate(() => document.querySelector('.sh-hd')!.getBoundingClientRect().bottom);
      expect(box.x >= 0 && box.x + box.width <= w && box.y >= top && box.y + box.height <= 768, `${how}: 句子在畫面外 ${JSON.stringify(box)}`).toBe(true);
      expect(box.x < x && box.x + box.width > x && box.y < y + 18 && box.y + box.height > y - 18, `${how}: 句子蓋到那個座位 ${JSON.stringify([box, x, y])}`).toBe(false);
      expect(box.y > y, `${how}: 平常放下面, 下面放不下才放上面`).toBe(edge !== '貼著最下面');
      await page.waitForTimeout(120);
      expect(await where(), how).toEqual(before);
    }
  }
});

/** 把第 i 首捲到畫面邊上 (電腦緊貼頁首, 手機在最底下), 再指到第 k 個座位 */
async function pointAtEdge(page: Page, touch: boolean, i: number, k: number, n: number) {
  const a = await rowAt(page, i), at = places(n, await layout(page))[k];
  await a.evaluate((e, touch) => { const q = e.getBoundingClientRect(); scrollBy(0, touch ? q.bottom - innerHeight + 52 : q.top - 70); }, touch);
  await page.waitForTimeout(150);
  const q = (await a.locator('canvas').boundingBox())!, x = q.x + q.width / 2 + at.x + PITCH / 2, y = q.y + at.y - 18;
  if (touch) await page.touchscreen.tap(x, y); else await page.mouse.move(x, y);
  return { a, at, x, y };
}

test('座位在畫面邊上: 電腦頂到頁首就改放在下面, 手機在最底下就捲到整塊看得到', async ({ page }, info) => {
  const touch = info.project.name === 'mobile';
  for (const s of SEATED) {
    await open(page, s.path);
    await tall(page);
    const i = s.rows.length >> 1, r = s.rows[i], k = r.seats.length >> 1, { a, at } = await pointAtEdge(page, touch, i, k, r.seats.length);
    await expect(tip(page)).toBeVisible();
    await expect.poll(() => said(page)).toEqual(line(r, k));
    const box = (await tip(page).boundingBox())!, foot = (await a.locator('canvas').boundingBox())!.y + at.y;
    const [top, bottom] = await page.evaluate(() => [document.querySelector('.sh-hd')!.getBoundingClientRect().bottom, innerHeight]);
    expect(box.y, r.song.id).toBeGreaterThanOrEqual(top);
    expect(box.y + box.height, r.song.id).toBeLessThanOrEqual(bottom);
    expect(box.y, `${r.song.id}: 放在那個座位的下面`).toBeGreaterThan(foot);
  }
});

test('歌詞的字型晚到: 先用備用的字露出來, 字型到了再排一次, 跟字型本來就在的時候一樣', async ({ page }, info) => {
  const touch = info.project.name === 'mobile', wide = (t: string) => [...t].reduce((n, c) => n + (c < '\u2000' ? .5 : 1), 0);
  const [i, k] = FULL.rows.flatMap((r, i) => r.song.lines.map((l, k) => [i, k, wide(l.ja)])).reduce((a, b) => b[2] > a[2] ? b : a), r = FULL.rows[i];      // 最長的一句
  await open(page, FULL.path);
  // 備用的字多寬每台電腦不一樣, 這裡指定一個寬四成的: 少排一次的話, 框和折行一定不對
  await page.addStyleTag({ content: "@font-face { font-family: Wide; src: url('/fonts/pixel/fp12-site-ja.woff2'); size-adjust: 140%; } .hl-tip { --sh-px: Wide; --sh-pxja: Wide; }" });
  await page.evaluate(() => document.fonts.load('24px Wide', 'あ'));
  let send = () => {};
  const late = new Promise<void>(ok => { send = ok; });
  await page.route('**/fonts/**', async q => { await late; await q.continue(); });
  /** 框的位置、大小, 每一行寫到哪裡 */
  const look = () => tip(page).evaluate((t: HTMLElement) => [t.style.cssText, t.offsetWidth, t.offsetHeight, ...[...t.children].map(e => e.innerHTML)]);
  await point(page, touch, i, k, r.seats.length);
  await expect(tip(page)).toBeVisible();
  expect(await page.evaluate(() => document.fonts.status), '字型還沒到').toBe('loading');
  expect(await said(page)).toEqual(line(r, k));
  const early = await look();
  send();
  await page.evaluate(() => document.fonts.ready);
  const after = await look();
  expect(after).not.toEqual(early);
  for (const j of [k ? 0 : 1, k]) {                        // 換到別的座位再回來: 這一次字型已經在了
    await point(page, touch, i, j, r.seats.length);
    await expect.poll(() => said(page)).toEqual(line(r, j));
    await expect(tip(page)).toBeVisible();
  }
  expect(after).toEqual(await look());
});

test('還在等字型的時候自己捲走了: 句子浮出來, 頁面不會被拉回去', async ({ page }, info) => {
  const touch = info.project.name === 'mobile', s = SEATED[0], i = s.rows.length >> 1, n = s.rows[i].seats.length;
  if (!touch) await page.setViewportSize({ width: 720, height: 768 });
  for (const dy of [260, -260]) {
    await open(page, s.path);
    await tall(page);
    let send = () => {};
    const late = new Promise<void>(ok => { send = ok; });
    await page.route('**/fonts/**', async q => { await late; await q.continue().catch(() => {}); });
    await point(page, touch, i, n >> 1, n);
    await expect(songs(page).nth(i)).toHaveClass(/\bon\b/);
    const to = await page.evaluate(d => { scrollBy(0, d); return scrollY; }, dy);
    await page.waitForTimeout(150);
    send();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    expect(await scrolled(page), `捲了 ${dy}`).toBe(to);
    if (touch) await expect(tip(page), `捲了 ${dy}`).toBeVisible();      // 滑鼠底下已經是別的座位了
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.route(outside, r => r.abort('blockedbyclient'));
  }
});

test('鍵盤: Tab 一首一首走, 左右鍵一句一句看, 頭尾相接, Esc 收起來, Enter 進去', async ({ page }) => {
  for (const s of SEATED) {
    await open(page, s.path);
    await page.locator('.hl-tabs a').last().focus();
    const got: string[] = [];
    for (const _ of s.rows) {
      await page.keyboard.press('Tab');
      const q = await page.evaluate(() => { const a = document.activeElement as HTMLElement, q = a.getBoundingClientRect(); return { id: a.dataset.id ?? '', inside: q.top >= document.querySelector('.sh-hd')!.getBoundingClientRect().bottom && q.bottom <= innerHeight }; });
      expect(q.inside, `停在 ${q.id} 的時候整排要在畫面裡`).toBe(true);
      got.push(q.id);
    }
    expect(got).toEqual(s.rows.map(r => r.song.id));
    const r = s.rows.at(-1)!, n = r.seats.length;
    for (const [key, k] of [['ArrowRight', 0], ['ArrowRight', 1], ['ArrowLeft', 0], ['ArrowLeft', n - 1], ['ArrowRight', 0]] as const) {
      await page.keyboard.press(key);
      await expect.poll(() => said(page), { message: `${key} → 第 ${k + 1} 句` }).toEqual(line(r, k));
      await expect(tip(page)).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(tip(page)).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${r.href}$`));
  }
});

test('觸控: 第一下浮出那一句, 換一個座位就換一句, 同一個再點一下才進去; 點歌名直接進去', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '桌機點一下就進去');
  const r = FULL.rows[0], n = r.seats.length;
  await open(page, FULL.path);
  const [one, two] = [n >> 2, n - 1 - (n >> 2)];
  for (const k of [one, two]) {
    await point(page, true, 0, k, n);
    await expect.poll(() => said(page)).toEqual(line(r, k));
    await expect(page).toHaveURL(new RegExp(`${FULL.path}$`));
  }
  await point(page, true, 0, two, n);
  await expect(page).toHaveURL(new RegExp(`${r.href}$`));
  await page.goBack();
  await songs(page).nth(1).locator('b').tap();
  await expect(page).toHaveURL(new RegExp(`${FULL.rows[1].href}$`));
});

test('觸控: 上面那一首收起來的時候, 點的這一首留在原地', async ({ page }, info) => {
  const s = SEATED.find(s => s.rows.length > 1);
  test.skip(info.project.name !== 'mobile' || !s, '滑鼠指的不撐開, 或歌太少');
  if (!s) return;
  await open(page, s.path);
  await tall(page);
  const a = await rowAt(page, 0), lay = await layout(page);
  await a.evaluate(e => scrollBy(0, e.getBoundingClientRect().top - 150));
  await page.waitForTimeout(150);
  /** 點第 i 首正中間的座位, 不捲動 */
  const tap = async (i: number) => {
    const n = s.rows[i].seats.length, k = n >> 1, q = (await songs(page).nth(i).locator('canvas').boundingBox())!, { x, y } = places(n, lay)[k];
    await page.touchscreen.tap(q.x + q.width / 2 + x + PITCH / 2, q.y + y - 18);
    await expect.poll(() => said(page)).toEqual(line(s.rows[i], k));
    await expect(tip(page)).toBeVisible();
  };
  const top = () => songs(page).nth(1).evaluate(e => e.getBoundingClientRect().top), shut = await top();
  await tap(0);
  const before = await top();
  expect(before, '第一首撐開, 下一首往下讓').toBeGreaterThan(shut + 40);
  await tap(1);
  expect(Math.abs(await top() - before), '點的這一首跑掉了').toBeLessThanOrEqual(1);
});

test('觸控: 句子打開、畫面自己捲了之後, 點過的位置補來一個滑鼠事件 (Safari 會補), 句子不會收起來', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', '手指點的時候才有');
  const i = FULL.rows.length >> 1, r = FULL.rows[i], k = r.seats.length >> 1;
  await open(page, FULL.path);
  const { x, y } = await pointAtEdge(page, true, i, k, r.seats.length);
  await expect(tip(page)).toBeVisible();
  await expect.poll(() => said(page)).toEqual(line(r, k));
  const mouse = (type: string, x: number) => page.evaluate(({ type, x, y }) => {
    document.elementFromPoint(x, y)!.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', clientX: x, clientY: y, bubbles: true }));
  }, { type, x, y });
  for (const type of ['pointermove', 'pointerleave']) await mouse(type, x);
  await page.waitForTimeout(100);
  await expect(tip(page)).toBeVisible();
  expect(await said(page)).toEqual(line(r, k));
  await mouse('pointermove', x + 30);                      // 換了位置的是真的滑鼠, 照樣算: 那裡已經不是座位, 句子收起來
  await expect(tip(page)).toBeHidden();
});

test('滑鼠: 座位從頭到腳都算自己那一首, 點下去進到那一首; 中鍵照連結走', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '手機是觸控');
  const i = Math.min(1, FULL.rows.length - 1), r = FULL.rows[i], n = r.seats.length;
  await open(page, FULL.path);
  const { x, y } = await seat(page, i, n >> 1, n);
  for (const [part, dy] of [['頭', -24], ['胸口', 0], ['腳', 18]] as const) {
    await page.mouse.move(x, y + dy);
    await expect(page.locator('.hl-a.on'), part).toHaveCount(1);
    await expect(songs(page).nth(i), part).toHaveClass(/\bon\b/);
  }
  // 中鍵只看按到哪一首、有沒有攔下來。分頁開不開是瀏覽器的事 (下面開新分頁那一項也是)
  await page.evaluate(() => addEventListener('auxclick', e => { document.body.dataset.kept = e.defaultPrevented ? '' : (e.target as Element).closest('a')?.getAttribute('href') ?? ''; }));
  await page.mouse.click(x, y, { button: 'middle' });
  await expect(page.locator('body')).toHaveAttribute('data-kept', r.href);
  await expect(page).toHaveURL(new RegExp(`${FULL.path}$`));
  await page.mouse.click(x, y);
  await expect(page).toHaveURL(new RegExp(`${r.href}$`));
});

/** 指到第 i 首的歌名前後, 那一階的線亮了幾欄 */
async function lit(page: Page, i: number) {
  const a = songs(page).nth(i);
  await a.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await page.mouse.move(2, 2);
  const y = await a.evaluate(e => Math.round(e.getBoundingClientRect().bottom)), clip = { x: 0, y: y - 14, width: page.viewportSize()!.width, height: 18 };
  const shot = async () => sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const off = await shot(), b = (await a.locator('b').boundingBox())!;
  await page.mouse.move(b.x + 10, b.y + 12);
  await expect(tip(page)).toBeHidden();
  const on = await shot(), { width: w, height: h } = on.info;
  let n = 0;
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
    const p = (y * w + x) * 3;
    if (on.data[p] + on.data[p + 1] + on.data[p + 2] - off.data[p] - off.data[p + 1] - off.data[p + 2] >= 9) { n++; break; }
  }
  return n;
}
test('指到歌名: 底下的線從最左亮到最右, 走道前面的最後一排也一樣', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '手機沒有指到');
  for (const s of SEATED) {
    await open(page, s.path);
    const first = await lit(page, 0);
    expect(first).toBeGreaterThan(300);
    let at = 0;
    for (const n of blocks(s.rows.length)) {
      at += n;
      expect(await lit(page, at - 1), `${s.rows[at - 1].song.id} (第 ${at} 排)`).toBeGreaterThanOrEqual(first * .9);
    }
  }
});

/* ---------- 換邊 ---------- */
/** 換邊的時候不能動的東西 */
const still = (page: Page) => page.evaluate(() => {
  const q = (s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }, both = document.querySelectorAll('.hl-s:has(.hl-a)').length > 1;
  return { stage: q('.hl-stage'), tabs: q('.hl-tabs'), hero: q('.sh-hero'), y: scrollY, first: both && q('.hl-s:not([hidden]) .hl-a').slice(0, 2), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
});
for (const w of WIDTHS) test(`換邊 ${w} 寬: 舞台、頁首、按鈕、捲動都不動, 第一排在同一個高度, 沒有橫向捲動`, async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '寬度是寫死的, 跑一次就好');
  await page.setViewportSize({ width: w, height: w < 760 ? 844 : 768 });
  const down = () => page.evaluate(y => scrollTo(0, y), SEATED.length === 2 ? 60 : 0);      // 一首歌都沒有的那一邊很短, 沒有東西可以捲
  await open(page, FULL.path);
  await down();
  const before = await still(page);
  expect(before.wide).toBe(0);
  await turnTo(page, PARTIAL);
  expect(await still(page)).toEqual(before);
  await turnTo(page, FULL);
  expect(await still(page)).toEqual(before);
  // 直接打開留席也是同一個位置
  await open(page, PARTIAL.path);
  await down();
  expect(await still(page)).toEqual(before);
});

test('換邊: 網址、標題、說明、指令列跟著換, 焦點留在按鈕上, 唸得出是哪一邊、幾首', async ({ page }) => {
  await open(page, FULL.path);
  const site = (await page.title()).slice(FULL.name.length);
  await page.evaluate(path => { document.head.append(Object.assign(document.createElement('link'), { rel: 'canonical', href: `https://hall.example${path}` })); }, FULL.path);      // 沒設網址的建置沒有這一行, 補一個假的
  for (const [i, s] of [PARTIAL, FULL, PARTIAL].entries()) {
    if (i === 1) { await tab(page, s).focus(); await page.keyboard.press('Enter'); } else await tab(page, s).click();      // 滑鼠、鍵盤都換得過去
    await expect(page).toHaveURL(new RegExp(`${s.path}$`));
    await expect(page).toHaveTitle(s.name + site);
    await expect(page.locator('h1')).toHaveText(s.name);
    await expect(page.locator('.sh-hero .cmd')).toHaveText(s.cmd);
    await expect(page.locator('.sh-hero .sh-desc:visible')).toHaveText(readFileSync(`dist${s.path}index.html`, 'utf-8').match(/<meta name="description" content="([^"]+)"/)![1]);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', `https://hall.example${s.path}`);
    await expect(page.locator('.hl-tabs [aria-current="page"]')).toHaveCount(1);
    await expect(tab(page, s)).toHaveAttribute('aria-current', 'page');
    await expect(tab(page, s)).toBeFocused();
    await expect(page.locator('[data-say]')).toHaveText(`${s.name}，${s.rows.length} 首`);
    await expect(songs(page)).toHaveCount(s.rows.length);
  }
});

test('換邊: 跟換頁一樣 160 毫秒淡出淡入, 只有座位那一塊; 減少動態直接換', async ({ page }) => {
  await open(page, FULL.path);
  /** 按下去的當下有哪些動畫 */
  const moving = (s: Side) => tab(page, s).evaluate(a => { (a as HTMLElement).click(); return document.querySelector('.hl')!.getAnimations({ subtree: true }).map(x => `${((x.effect as KeyframeEffect).target as Element).className} ${(x as CSSAnimation).animationName} ${x.effect!.getTiming().duration} ${x.effect!.getTiming().easing}`).sort(); });
  expect(await moving(PARTIAL)).toEqual(['hl-s in sh-vt-in 160 linear', 'hl-s out sh-vt-out 160 linear']);
  await expect(page.locator('.hl-s.in, .hl-s.out')).toHaveCount(0);
  await expect(page.locator('.hl-s:not([hidden])')).toHaveAttribute('aria-label', PARTIAL.name);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await moving(FULL)).toEqual([]);
  expect(await page.locator('.hl-s').evaluateAll(l => l.map(e => (e as HTMLElement).hidden))).toEqual([false, true]);
});

test('換邊按得很快: 停在最後按的那一邊', async ({ page }) => {
  await open(page, FULL.path);
  await page.evaluate(async ([a, b]) => {
    const go = (h: string) => document.querySelector<HTMLElement>(`.hl-tabs a[href="${h}"]`)!.click();
    for (const [h, ms] of [[b, 30], [a, 50], [b, 0], [a, 80], [b, 10]] as [string, number][]) { go(h); await new Promise(r => setTimeout(r, ms)); }
  }, [FULL.path, PARTIAL.path]);
  await expect(page.locator('.hl-s:not([hidden])')).toHaveCount(1);
  await expect(page.locator('.hl-s:not([hidden])')).toHaveAttribute('aria-label', PARTIAL.name);
  await expect(page).toHaveURL(new RegExp(`${PARTIAL.path}$`));
  await expect(page.locator('h1')).toHaveText(PARTIAL.name);
});

test('上一頁、下一頁、重新整理、從播放頁回來: 都在剛才那一邊、剛才的位置', async ({ page }) => {
  const at = async (s: Side, y: number) => {
    await expect(page.locator('.hl-s:not([hidden])')).toHaveCount(1);
    await expect(page.locator('.hl-s:not([hidden])')).toHaveAttribute('aria-label', s.name);
    await expect(page.locator('h1')).toHaveText(s.name);
    await expect(tab(page, s)).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
  };
  /** 捲到 y (那一邊沒有那麼長就捲到底), 回傳實際捲到哪裡 */
  const scroll = async (y: number) => { await page.evaluate(y => scrollTo(0, y), y); await page.waitForTimeout(150); return page.evaluate(() => scrollY); };
  await open(page, FULL.path);
  const one = await scroll(110);
  await turnTo(page, PARTIAL);
  const two = await scroll(700);
  expect(two).not.toBe(one);
  await page.goBack();
  await at(FULL, one);
  await page.goForward();
  await at(PARTIAL, two);
  await page.reload();
  await at(PARTIAL, two);
  const i = hall.partial.findIndex(r => r.playable);
  if (i < 0) return;                                       // 留席沒有能播的歌
  await songs(page).nth(i).evaluate(e => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(150);
  const y = await page.evaluate(() => scrollY);
  await songs(page).nth(i).locator('b').click();
  await expect(page).toHaveURL(new RegExp(`${hall.partial[i].href}$`));
  await page.goBack();
  await at(PARTIAL, y);
  await page.goBack();
  await at(FULL, one);
});

test('開新分頁的按法照連結走, 這一頁不動', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '手機沒有這種按法');
  await open(page, FULL.path);
  // 只看有沒有攔下來。分頁開不開是瀏覽器的事: 電腦忙的時候, 沒有視窗的 Chromium 偶爾不開
  await page.evaluate(() => addEventListener('click', e => { document.body.dataset.kept = String(!e.defaultPrevented); }));
  for (const key of ['ControlOrMeta', 'Shift'] as const) {
    await tab(page, PARTIAL).click({ modifiers: [key] });
    await expect(page.locator('body')).toHaveAttribute('data-kept', 'true');
    await page.evaluate(() => { delete document.body.dataset.kept; });
    await expect(page).toHaveURL(new RegExp(`${FULL.path}$`));
    await expect(page.locator('.hl-s:not([hidden])')).toHaveAttribute('aria-label', FULL.name);
  }
});

test('沒有 JavaScript: 兩個按鈕是普通的連結, 各自是完整的一頁', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, baseURL }), page = await ctx.newPage();
  await page.route(outside, r => r.abort('blockedbyclient'));
  for (const [from, s] of [[FULL, PARTIAL], [PARTIAL, FULL]] as const) {
    await page.goto(from.path);   // 每次都重新開: 沒有 JavaScript 的時候, Chromium 剛換完頁就點會等不到畫面
    await tab(page, s).click();
    await expect(page).toHaveURL(new RegExp(`${s.path}$`));
    await expect(page.locator('h1')).toHaveText(s.name);
    await expect(songs(page)).toHaveCount(s.rows.length);
    expect(await songs(page).evaluateAll(list => list.map(a => a.getAttribute('href')))).toEqual(s.rows.map(r => r.href));
    if (s.rows.length) await expect(songs(page).last()).toBeVisible();
  }
  await ctx.close();
});

/** 本機不記流量: 用一個假的網址指到同一份網站, 統計的程式也換成假的 (跟真的一樣, 載好的時候自己記一次)。什麼都不會送出去 */
async function counted(browser: Browser, baseURL: string, run: (page: Page) => Promise<void>) {
  const ctx = await browser.newContext(), page = await ctx.newPage(), views: string[] = [], host = 'http://hall.example';
  await page.exposeFunction('viewed', (p: string) => { views.push(p); });
  await page.route('**/*', async r => {
    const url = new URL(r.request().url());
    if (url.origin === host) return r.fulfill({ response: await r.fetch({ url: baseURL + url.pathname + url.search }) });
    if (url.href === 'https://gc.zgo.at/count.js') return r.fulfill({ contentType: 'text/javascript', body: 'window.goatcounter = { count: v => viewed((v && v.path) || location.pathname) }; goatcounter.count();' });
    return r.abort('blockedbyclient');
  });
  await open(page, host + FULL.path);
  await run(page);
  await page.waitForTimeout(300);
  await ctx.close();
  return views;
}
test('流量統計: 開頁記一次, 每換一次邊再記一次, 按目前這一邊不記', async ({ browser, baseURL }) => {
  const views = await counted(browser, baseURL!, async page => {
    await turnTo(page, PARTIAL);
    await tab(page, PARTIAL).click();
    await page.waitForTimeout(200);
    await page.goBack();
    await expect(page.locator('h1')).toHaveText(FULL.name);
  });
  expect(views).toEqual([FULL.path, PARTIAL.path, FULL.path]);
});

/* ---------- 不蓋到、不亂動 ---------- */
test('左下角的搜尋提示不蓋到封面和字, 按 / 都打得開', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '手機是 N247i 鈕, 另有測試');
  test.slow();
  for (const s of SIDES) for (const w of [1024, 1280, 1407, 1408, 1440, 1638, 1855, 1856, 1920, 2560]) {
    await page.setViewportSize({ width: w, height: 768 });
    await open(page, s.path);
    await page.locator('.sh-cli-pill').waitFor({ state: 'attached' });      // site-shell.js 載好才有
    const q = await page.evaluate(() => {
      const g = document.createRange(), pill = document.querySelector('.sh-cli-pill')!.getBoundingClientRect();
      const left = [...document.querySelectorAll('.hl-s:not([hidden]) :is(.hl-a img, .hl-a b, .hl-say), .hl-tabs .t, .hl-note')].map(e => { if (e.nodeName === 'IMG') return e.getBoundingClientRect().left; g.selectNodeContents(e); return g.getBoundingClientRect().left; });
      return { pill: pill.width ? pill.right : 0, left: Math.min(...left) };
    });
    expect(q.pill, `${w} 寬`).toBeLessThan(q.left);
    await page.keyboard.press('/');
    await expect(page.locator('.sh-cli.open input')).toBeFocused();
    await page.keyboard.press('Escape');
  }
});

test('廳裡沒有自己會動的東西; 第一排的人沒有被舞台底下的暗帶蓋到', async ({ page }) => {
  for (const s of SEATED) {
    await open(page, s.path);
    expect(await page.evaluate(() => document.querySelector('.hl')!.getAnimations({ subtree: true }).length)).toBe(0);
    const y = await page.evaluate(() => { scrollTo(0, 200); return Math.round(document.querySelector('.hl-stage')!.getBoundingClientRect().bottom); });
    await page.waitForTimeout(150);
    const clip = { x: 0, y, width: page.viewportSize()!.width, height: 6 }, shot = async () => sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer();
    const on = await shot();
    await page.addStyleTag({ content: '.hl-stage::after { display: none }' });
    const off = await shot();
    const people = new Set(await songs(page).first().locator('canvas').evaluate((c: HTMLCanvasElement, { y, width, height }) => {
      const q = c.getBoundingClientRect(), g = c.getContext('2d')!, out: number[] = [];
      for (let j = 0; j < height; j++) for (let x = 0; x < width; x++) { const X = x - Math.round(q.left), Y = y + j - Math.round(q.top); if (X >= 0 && Y >= 0 && X < c.width && Y < c.height && g.getImageData(X, Y, 1, 1).data[3] === 255) out.push(j * width + x); }
      return out;
    }, clip));
    let man = 0, floor = 0;
    for (let i = 0; i < on.length / 3; i++) if ([0, 1, 2].some(k => Math.abs(on[i * 3 + k] - off[i * 3 + k]) > 1)) { if (people.has(i)) man++; else floor++; }
    expect(man).toBe(0);
    expect(floor).toBeGreaterThan(100);
  }
});
