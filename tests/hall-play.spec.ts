import { test, expect, type Page, type Request, type Route } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { hallRows, type HallRow } from '../src/lib/liveHall';
import { planOf, type PLReal, type PLSong } from '../src/lib/partialLive';
import { castOf, PEOPLE, perRow, rowsOf } from '../src/lib/hallStageSeats';
import { lineBreaks, widthOf } from '../src/lib/lineBreaks';
import { Curtain, POOLS } from '../src/lib/hallCurtain';
import { ARM_H, ARM_W, ARM_X, drawArm, joints, PEOPLE as ARMS, type Pose } from '../src/lib/hallArm';
import { atRest, lookOf, move, newArm, waveOf } from '../src/lib/hallWave';

// 播放頁的音樂廳 (/live/full/<id>/、/live/partial/<id>/): 座位照資料坐, 燈、幕、觀眾跟著播放器走, 三面螢幕排得整齊,
// 影片上面沒有別的東西, 廳壞掉的時候照樣能聽。
// 用假播放器 (?mock=1), 頁面的時間停住、由測試往前撥 (run): 機器忙不忙, 結果都一樣。圖是真的時間在載, 另外等 (art)。
// 要用哪一首當場照資料挑, 不寫死: 短片越審越多, 空椅會坐滿, 歌會搬到完整 Live
test.describe.configure({ timeout: 90_000 });      // 一條會開好幾頁、一步一步走, 機器忙的時候 30 秒不夠
const hall = hallRows(), full = hall.full, held = hall.partial.filter(r => r.playable), all: HallRow[] = [...full, ...held];
type Seg = PLReal & { i: number };
/** 會播的段落, i = 第幾段 (中間沒有版本可以播的不算) */
const segs = (r: HallRow) => planOf(r.song as PLSong).flatMap((g, i): Seg[] => g.gap ? [] : [{ ...g, i }]);
const sung = (r: HallRow) => segs(r).filter(g => !g.fill);
const others = (r: HallRow) => sung(r).filter(g => !g.live).length;
/** 播到第一段現場之前有幾秒 */
const before = (r: HallRow) => segs(r).slice(0, segs(r).findIndex(g => g.live)).reduce((a, g) => a + g.end - g.start, 0);
const longest = (r: HallRow) => Math.max(...r.song.lines.map(l => l.ja.length + l.zh.length));
const most = <T>(list: T[], f: (x: T) => number): T | undefined => [...list].sort((a, b) => f(b) - f(a))[0];

const early = full.find(r => segs(r)[0].live);                                    // 一開始就是現場
const late = most(full.filter(r => !segs(r)[0].live), r => -before(r));           // 開頭不是現場 (挑最快輪到現場的)
const mixed = most(full.filter(others), others);                                  // 中間有好幾段不是現場
const keep = most(held, r => new Set(sung(r).map(g => g.live)).size * 100 - sung(r).length);      // 留席, 現場和錄音室版都有
const some = [early ?? full[0], mixed, keep].filter(r => !!r).filter((r, i, a) => a.indexOf(r) === i);

const PER_ROW = 26, SEAT = 26, ROW = 56;   // 一排最多幾個人; 座位的間距、一排跟下一排差多高 (px)
const SITTING = 64, CHAIR = 48, HAND = 104; // 坐著的人、空椅的椅背、舉到頂的手離腳底多高 (px)
const DROP = 2.95;                         // 幕從鬆開到收乾淨要幾秒
const TALL = 114;                          // 台上最高的人 (鍵盤手) 頭頂離舞台前緣多高 (px)

const asked = new WeakMap<Page, { art: Set<string>; busy: Set<string>; urls: string[] }>();
/** 開播放頁, 時間停在那裡 */
async function open(page: Page, r: HallRow, { q = '', still = false, broken, api, wait, late }: { q?: string; still?: boolean; broken?: RegExp; api?: string; wait?: Route[]; late?: Route[] } = {}) {
  if (asked.has(page)) { await page.goto('about:blank'); asked.get(page)!.busy.clear(); }      // 上一頁還沒抓完的不等了
  else {
    const log = { art: new Set<string>(), busy: new Set<string>(), urls: [] as string[] };
    asked.set(page, log);
    page.on('request', q => { const p = new URL(q.url()).pathname; log.urls.push(p); if (p.startsWith('/img/hall/')) { log.art.add(p); log.busy.add(p); } });
    const got = (q: Request) => void log.busy.delete(new URL(q.url()).pathname);
    page.on('requestfinished', got); page.on('requestfailed', got);
    await page.route('**/*', r => /^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort('blockedbyclient'));
    if (broken) await page.route(broken, r => r.fulfill({ status: 404, body: '' }));
    if (api) await page.route('https://www.youtube.com/iframe_api*', r => r.fulfill({ contentType: 'text/javascript', body: api }));
    if (wait) await page.route('https://www.youtube.com/iframe_api*', r => void wait.push(r));      // 真的播放器, 可是 YouTube 的程式一直不來
    if (late) await page.route(/\/_astro\/hallStage\.[^/]*\.js/, r => void late.push(r));      // 廳的程式先扣著, 由測試放行
    await page.addInitScript(() => {
      const w = window as any;
      w.Worker = undefined;                                  // 另外打拍子的那顆不歸這裡的時間管: 拿掉, 改由頁面自己的計時器打
      w.__log = [];                                          // 幕和燈每換一次記一筆: 那一刻聽得到的是哪一支、真的播到第幾秒
      document.addEventListener('DOMContentLoaded', () => {
        const root = document.querySelector<HTMLElement>('[data-flp]');
        if (!root) return;
        new MutationObserver(() => {
          const p = w.__flpMock?.probe().find((p: any) => p.on && p.vol > 0), { light, curtain } = root.dataset, last = w.__log.at(-1);
          if (last?.light !== light || last?.curtain !== curtain) w.__log.push({ light, curtain, v: p?.v ?? null, t: p?.t ?? null, seg: w.__flpMock?.state().k ?? -1, at: performance.now() / 1000 });
        }).observe(root, { attributeFilter: ['data-light', 'data-curtain'] });
      });
    });
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 3600_000);
  }
  await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' });
  await page.goto(api || wait ? r.href : `${r.href}?mock=1${q}`, { waitUntil: 'load' });
  if (!q.includes('embed') && !broken && !late) await expect(seats(page), r.href).toHaveCount(r.seats.length);
  await run(page, .1);
}
const seats = (page: Page) => page.locator('.hl-seats > button');
/** 換視窗的大小, 等座位照新的寬度排好 */
async function size(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await expect.poll(async () => { await run(page, .1); return page.evaluate(() => document.querySelector<HTMLCanvasElement>('.hl-crowd')!.width - document.querySelector('.hl-bg')!.clientWidth); }, `${width} 寬的座位`).toBe(0);
}
/** 往前走幾秒 */
const run = (page: Page, s: number) => page.clock.runFor(Math.round(s * 1000));
/** 等廳要的圖都到、解碼完 */
async function art(page: Page) {
  const log = asked.get(page)!;
  await expect.poll(() => [...log.busy]).toEqual([]);
  await page.evaluate(list => Promise.all(list.map(async src => { const im = new Image(); im.src = src; await im.decode().catch(() => {}); })), [...log.art]);
}
/** 按播放 (l = 直接從第幾句開始), 等廳的圖到齊 */
async function play(page: Page, l?: number) {
  if (l == null) await page.evaluate(() => document.querySelector<HTMLElement>('[data-start]')!.click()); else await goto(page, l);
  await run(page, .05);
  await expect(page.locator('.hall')).toHaveAttribute('data-on', '');
  await art(page);
  await run(page, .05);
}
const goto = (page: Page, l: number) => page.evaluate(l => void document.querySelector('[data-flp]')!.dispatchEvent(new CustomEvent('flp:goto', { detail: l })), l);
const look = (page: Page) => page.evaluate(() => {
  const root = document.querySelector<HTMLElement>('[data-flp]')!, m = (window as any).__flpMock, p = m.probe().find((p: any) => p.on && p.vol > 0);
  return { light: root.dataset.light, curtain: root.dataset.curtain, title: root.hasAttribute('data-title'), rest: root.hasAttribute('data-rest'), seg: m.state().k as number, v: (p?.v ?? null) as string | null, t: (p?.t ?? -1) as number,
    line: +(root.querySelector<HTMLElement>('.flp-ln.cur')?.dataset.l ?? -1), seat: [...root.querySelectorAll('.hl-seats > button')].findIndex(b => b.getAttribute('aria-current') === 'true') };
});
type State = Awaited<ReturnType<typeof look>>;
/** 一小步一小步往前走, 走到 ok 為止; 回傳走了幾秒 */
async function until(page: Page, what: string, ok: (s: State) => boolean, max = 5, step = .05) {
  for (let s = 0; ; s += step) { const now = await look(page); if (ok(now)) return s; expect(s, `${what} (現在 ${JSON.stringify(now)})`).toBeLessThan(max); await run(page, step); }
}
/** 從第 l 句開始播, 最多等幾秒才唱到。整首的第一句從前奏開始放, 前奏有的歌二十幾秒 */
const lead = (g: Seg, l = g.from) => 5 + (l === g.from ? Math.max(0, g.cues[0][1] - g.start) : 0);
type Note = { light: string; curtain: string; v: string | null; t: number | null; seg: number; at: number };
const notes = (page: Page) => page.evaluate(() => (window as any).__log) as Promise<Note[]>;
/** 分頁切走、切回來 */
const hide = async (page: Page, v: boolean) => { await page.evaluate(v => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, v); await run(page, .1); };
const once = (a: string[]) => a.filter((x, i) => x !== a[i - 1]);
const tip = (page: Page) => page.locator('.hl-tip');

/* ---------- 座位 ---------- */
test('每一頁: 一句一個座位, 站著、坐著、空著都照座位表; 一排最多 26 個, 從最前面一排的左邊往右排; 歌名放得下', async ({ page, isMobile }) => {
  test.setTimeout(60_000 + all.length * 4000);
  for (const r of all) {
    const id = r.song.id;
    await open(page, r);
    const got = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-flp]')!, made = root.style.getPropertyValue('--seats'), box = (s: string) => { const { left, right, top, bottom } = document.querySelector(s)!.getBoundingClientRect(); return { left, right, top, bottom }; };
      root.style.removeProperty('--seats');
      const kept = getComputedStyle(root).getPropertyValue('--seats').trim();      // 程式還沒跑之前, 樣式先留的高度
      root.style.setProperty('--seats', made);
      return { made, kept, notes: [...document.querySelectorAll<HTMLElement>('.hl-note')].filter(e => e.checkVisibility()).map(e => e.innerText), width: document.documentElement.clientWidth, cast: JSON.parse(root.dataset.hall!).cast as number[], title: box('.hl-title p'), pane: box('.hl-pane.r'), lyrics: box('.flp-lyr'), video: box('.flp-stage'), open: box('.hl-open'),
        px: [...document.querySelectorAll('.hl-title span')].map(e => parseFloat(getComputedStyle(e).fontSize)), seats: [...root.querySelectorAll<HTMLElement>('.hl-seats > button')].map(b => ({ seat: b.dataset.seat, say: b.textContent!, x: b.offsetLeft, w: b.offsetWidth, foot: b.offsetTop + b.offsetHeight })) };
    });
    expect(got.seats.map(s => s.seat), id).toEqual(r.seats);
    got.seats.forEach((s, i) => expect(s.say, id).toContain(r.song.lines[i].ja));
    const rows = [...new Set(got.seats.map(s => s.foot))].map(y => got.seats.filter(s => s.foot === y));
    expect(rows.flat(), `${id} 由左到右、由前到後`).toEqual(got.seats);
    expect(rows.map(q => q[0].foot), id).toEqual(rows.map(q => q[0].foot).sort((a, b) => a - b));
    expect(rows[0][0].foot, `${id} 第一排的手舉到頂, 指尖不能被舞台前緣切掉`).toBeGreaterThanOrEqual(HAND);
    for (const q of rows) {
      expect(q.length, `${id} 一排 ${q.length} 個`).toBeLessThanOrEqual(PER_ROW);
      q.slice(1).forEach((s, k) => expect(s.x - q[k].x, id).toBe(SEAT));
      expect(q[0].x, id).toBeGreaterThanOrEqual(0); expect(q.at(-1)!.x + q.at(-1)!.w, id).toBeLessThanOrEqual(got.width);
    }
    const many = rows.map(q => q.length);
    expect(Math.max(...many) - Math.min(...many), `${id} 每一排差不多多 (${many})`).toBeLessThanOrEqual(1);
    expect(got.kept, `${id} 先留的高度跟排好的不一樣, 下面會往下跳`).toBe(got.made);
    expect(got.cast, `${id} 誰坐哪裡只看是哪一首、第幾句: 多審一支短片, 其他位子的人不會換`).toEqual(castOf(id, r.seats.length));
    expect(got.notes.some(s => s.includes('空著的位子，是還沒有現場短片的句子')), `${id} 空椅是什麼意思, 有空椅的留席才寫`).toBe(!r.complete && r.seats.includes('none'));
    // 歌名: 電腦上在右邊那一面的上面, 手機在影片上面的幕上
    const { title, pane, lyrics, video } = got, home = isMobile ? video : pane;
    expect(title.left, `${id} 歌名`).toBeGreaterThanOrEqual(home.left); expect(title.right, `${id} 歌名`).toBeLessThanOrEqual(home.right);
    expect(title.top, `${id} 歌名`).toBeGreaterThanOrEqual((isMobile ? got.open : pane).top); expect(title.bottom, `${id} 歌名`).toBeLessThanOrEqual((isMobile ? video : lyrics).top);
    for (const px of got.px) expect(px % 12, `${id} 歌名 ${px}px (像素字要是 12 的倍數)`).toBe(0);
  }
});

test('一排最多 26 個, 每一種寬度都是', () => {
  const counts = [...new Set(all.map(r => r.seats.length))], bad: string[] = [];
  for (let width = 320; width <= 2560; width++) for (const n of counts) {
    const phone = width <= 760, rows = rowsOf(n, perRow(width, phone), phone);
    if (Math.max(...rows) > PER_ROW || rows.reduce((a, b) => a + b, 0) !== n) bad.push(`${width} 寬 ${n} 句: ${rows}`);
  }
  expect(bad).toEqual([]);
});

test('誰坐哪裡: 28 種人都有, 前後左右看不到同一個人, 每一種出場的次數差不多', () => {
  for (const r of all) {
    const cast = castOf(r.song.id, r.seats.length), used = PEOPLE.map((_, k) => cast.filter(c => c === k).length);
    cast.forEach((c, i) => expect(cast.slice(Math.max(0, i - 15), i), `${r.song.id} 第 ${i + 1} 個`).not.toContain(c));
    expect(Math.max(...used) - Math.min(...used), r.song.id).toBeLessThanOrEqual(2);
  }
  expect(new Set(all.flatMap(r => castOf(r.song.id, r.seats.length))).size).toBe(PEOPLE.length);
});

test('點座位從那一句開始播; 手機第一下先看是哪一句, 第二下才播', async ({ page, isMobile }) => {
  for (const r of some) {
    const g = sung(r).find(g => g.live && g.to > g.from) ?? sung(r).find(g => g.live)!, l = Math.min(g.from + 1, g.to), cue = g.cues.find(c => c[0] === l)![1];
    await open(page, r);
    const at = await page.evaluate(l => { const b = document.querySelectorAll('.hl-seats > button')[l]; b.scrollIntoView({ block: 'center', behavior: 'instant' }); const q = b.getBoundingClientRect(); return [q.left + q.width / 2, q.top + 8]; }, l);
    const press = () => isMobile ? page.touchscreen.tap(at[0], at[1]) : page.mouse.click(at[0], at[1]);
    await press();
    if (isMobile) {
      await expect(tip(page)).toContainText(r.song.lines[l].ja);
      await run(page, .5);
      expect((await look(page)).seg, '第一下就播了').toBe(-1);
      await press();
    }
    await run(page, .05);
    await expect(page.locator('.hall')).toHaveAttribute('data-on', '');
    await art(page);
    await run(page, .9);
    const s = await look(page);
    expect({ seg: s.seg, line: s.line, seat: s.seat, v: s.v }, `${r.song.id} 第 ${l + 1} 句`).toEqual({ seg: g.i, line: l, seat: l, v: g.v });
    expect(Math.abs(s.t - cue), `${r.song.id} 第 ${l + 1} 句在 ${cue} 秒, 播到 ${s.t} 秒`).toBeLessThan(1.5);
    await expect(tip(page)).toBeHidden();
  }
});

/** 那個座位看得到多高: 空椅是椅背; 第一段現場以後 (up) 有現場的站起來, 照那個人的身高 */
const tall = (r: HallRow, i: number, up: boolean) => r.seats[i] === 'none' ? CHAIR : r.seats[i] === 'live' && up ? PEOPLE[castOf(r.song.id, r.seats.length)[i]][3] : SITTING;
test('指到座位: 看得到的人從頭到腳都指得到他, 浮出那一句和翻譯, 不是現場的寫出是什麼版本; 不超出畫面, 不蓋到影片、控制列和那個人', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '手機沒有滑鼠');
  for (const [r, width, height] of [[mixed ?? full[0], 1638, 768], [keep ?? full[0], 1100, 900], [most(all, longest)!, 820, 1180]] as const) {
    await page.setViewportSize({ width, height });
    await open(page, r, { still: true });                     // 減少動態: 一出聲大家就站好了
    for (const up of [false, true]) {
      if (up) {
        await play(page, sung(r).find(g => g.live)!.from);
        await until(page, '現場', s => s.light === 'live');
        await run(page, .5);
      }
      await page.evaluate(() => document.querySelector('.hl-seats')!.scrollIntoView({ block: 'end', behavior: 'instant' }));
      const when = `${r.song.id} ${width} 寬 ${up ? '現場' : '開演前'}`, top = await page.locator('.hl-seats').evaluate(e => e.getBoundingClientRect().top);
      const at = (await seats(page).evaluateAll((a: HTMLElement[]) => a.map(b => ({ x: b.offsetLeft + b.offsetWidth / 2, foot: b.offsetTop + b.offsetHeight })))).map((s, i) => ({ ...s, head: s.foot - tall(r, i, up) }));
      // 每個人看得到的那一段: 從頭頂, 到前面 (離鏡頭近的) 那一排擋住的地方
      const seen = at.map(s => ({ x: s.x, head: s.head, foot: Math.min(s.foot, ...at.filter(q => q.foot === s.foot + ROW && Math.abs(q.x - s.x) < SEAT).map(q => q.head)) }));
      const wrong = await seats(page).evaluateAll((a, [seen, top]) => seen.flatMap((s, i) => [s.head + 3, (s.head + s.foot) / 2, s.foot - 3].flatMap(y => {
        const hit = document.elementFromPoint(s.x, top + y)?.closest<HTMLElement>('.hl-seats > button');
        return hit === a[i] ? [] : [`第 ${i + 1} 句頭頂下面 ${Math.round(y - s.head)} px 指到${hit ? `第 ${+hit.dataset.i! + 1} 句` : '別的'}`];
      })), [seen, top] as const);
      expect(wrong, when).toEqual([]);
      for (const [i, s] of seen.entries()) {
        const { ja, zh } = r.song.lines[i], g = sung(r).find(g => g.from <= i && i <= g.to), what = `${when} 第 ${i + 1} 句`;
        await page.mouse.move(s.x, top + (s.head + s.foot) / 2);
        const t = await tip(page).evaluate(e => {
          const q = e.getBoundingClientRect(), ja = e.querySelector('[lang]')!, box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
          return { on: !(e as HTMLElement).hidden, ja: ja.textContent, px: [...new Set([ja, ...ja.querySelectorAll('*')].map(x => getComputedStyle(x).fontSize))].join(), rest: e.querySelector(':scope > span')?.textContent ?? '',
            over: ['.flp-stage', '.flp-ctl', '.flp-aux'].filter(s => { const b = box(s); return q.left < b.right && q.right > b.left && q.top < b.bottom && q.bottom > b.top; }),
            out: q.left < 0 || q.right > document.documentElement.clientWidth || q.top < box('.sh-hd').bottom || q.bottom > innerHeight, bottom: q.bottom };
        });
        expect(t, what).toMatchObject({ on: true, ja, px: '24px', rest: (r.seats[i] === 'live' ? '' : g ? g.kind : '還沒有人拍到') + (zh && zh !== ja ? zh : ''), over: [], out: false });
        expect(t.bottom, `${what} 蓋到那個人 (站著的被指到會舉手)`).toBeLessThanOrEqual(top + (up && r.seats[i] === 'live' ? at[i].foot - HAND : s.head));
      }
      await page.mouse.move(5, 300);
      await expect(tip(page)).toBeHidden();
    }
    // 頁面往下捲, 第一排貼著頁首: 上面沒有位置, 浮在腳下
    await page.evaluate(() => { const head = document.querySelector('.sh-hd')!.getBoundingClientRect().bottom, b = document.querySelector('.hl-seats > button')!; document.body.append(Object.assign(document.createElement('div'), { style: 'height: 2000px' })); scrollBy({ top: b.getBoundingClientRect().top - head - 2, behavior: 'instant' }); });
    const low = await seats(page).first().evaluate(b => { const q = b.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + 6, head: document.querySelector('.sh-hd')!.getBoundingClientRect().bottom }; });
    await page.mouse.move(low.x, low.y);
    await expect(tip(page)).toContainText(r.song.lines[0].ja);
    expect(await tip(page).evaluate(e => e.getBoundingClientRect().top), `${r.song.id} 浮出來的那一句被頁首蓋住`).toBeGreaterThanOrEqual(low.head);
    await page.mouse.move(5, 300);
  }
});

test('鍵盤: 整個觀眾席只佔一個 Tab, 方向鍵換座位, Enter 從那一句播, Esc 收起浮出的歌詞', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '手機沒有鍵盤');
  const r = most(all, r => r.seats.length)!, n = r.seats.length;
  await open(page, r);
  expect(await seats(page).evaluateAll(a => a.filter(b => (b as HTMLElement).tabIndex === 0).length)).toBe(1);
  await expect(page.locator('.hl-seats')).toHaveAttribute('role', 'group');
  await seats(page).first().focus();
  const at = () => page.evaluate(() => +(document.activeElement as HTMLElement).dataset.i!), foot = (i: number) => seats(page).nth(i).evaluate(b => (b as HTMLElement).offsetTop + (b as HTMLElement).offsetHeight);
  await expect(tip(page)).toContainText(r.song.lines[0].ja);
  for (const [key, to] of [['ArrowRight', 1], ['ArrowRight', 2], ['ArrowLeft', 1], ['End', n - 1], ['ArrowRight', n - 1], ['Home', 0], ['ArrowLeft', 0], ['ArrowUp', 0], ['ArrowRight', 1]] as const) {
    await page.keyboard.press(key);
    expect(await at(), key).toBe(to);
    await expect(tip(page)).toContainText(r.song.lines[to].ja);
  }
  await page.keyboard.press('ArrowDown');
  const below = await at();
  expect(await foot(below) - await foot(1), '往下一排').toBe(56);
  await page.keyboard.press('ArrowUp');
  expect(await at(), '往下再往上, 回到原本那個').toBe(1);
  await page.keyboard.press('Escape');
  await expect(tip(page)).toBeHidden();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await until(page, `從第 ${below + 1} 句播`, s => s.line === below && s.seat === below);
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement!.closest('.hl-seats')), '再按 Tab 就離開觀眾席').toBe(false);
});

/* ---------- 燈、幕、觀眾 ---------- */
test('從頭播, 自己一段接一段: 燈跟著正在播的那一段是不是現場; 完整 Live 的幕在第一段現場出聲時落下、只落一次, 留席的一直掛著; 播完、再聽一次也對', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關, 桌機測一次');
  const list = [mixed, segs(mixed ?? full[0])[0].live && late, keep].filter(r => !!r).filter((r, i, a) => a.indexOf(r) === i), speed = 8;      // 完整 Live 至少要有一首開頭不是現場
  test.setTimeout(60_000 + list.length * 60_000);
  for (const r of list) {
    const id = r.song.id, plan = segs(r), live = (k: number) => !!plan.find(g => g.i === k)?.live;
    const turns = plan.filter((g, k) => k && g.live !== plan[k - 1].live).map(g => g.i), last = turns[2] ?? plan.at(-1)!.i;      // 燈換過三次就夠了, 後面直接跳到最後一句
    await open(page, r, { q: `&speed=${speed}` });
    expect(await look(page)).toMatchObject({ light: 'pre', curtain: 'closed', title: true, seat: -1 });
    await play(page);
    let seg = -1, line = -1, since = 0, lit = 0;
    for (let now = 0; now < 90; now += .1) {
      const s = await look(page);
      if (s.seg < 0) break;
      if (s.seg > last) { await goto(page, r.seats.length - 1); await until(page, `${id} 播完`, s => s.seg < 0, 30, .25); break; }
      if (s.seg !== seg) { seg = s.seg; since = now; }
      if (s.line !== line) { line = s.line; lit = now; }
      if (now - since > .4) expect(s.light, `${id} 第 ${seg + 1} 格播了 ${(now - since).toFixed(1)} 秒`).toBe(live(seg) ? 'live' : 'studio');
      if (now - lit > .15) expect(s.seat, `${id} 有反應的是唱到的那一句`).toBe(line);
      await run(page, .1);
    }
    expect(seg, `${id} 走到第幾格`).toBe(last);
    const list = await notes(page), first = list.find(x => x.light === 'live')!;
    // 燈是「出聲了」才亮: 那一刻聽得到的那支是現場, 而且真的在走
    expect(plan.find(g => g.live)!.v, `${id} 第一次亮燈的時候聽到的`).toBe(first.v);
    expect(first.t! - plan.find(g => g.live)!.start, id).toBeGreaterThan(0);
    await run(page, 1);
    expect(await look(page), `${id} 播完`).toMatchObject({ light: 'live', curtain: r.complete ? 'open' : 'closed', seat: -1 });
    if (r.complete) {
      expect(once(list.map(x => x.curtain)), id).toEqual(['closed', 'falling', 'open']);
      const drop = list.find(x => x.curtain === 'falling')!;
      expect(drop.at - first.at, `${id} 燈亮了幕就落`).toBeLessThan(.1);
      expect(live(drop.seg), `${id} 落幕的時候在播現場`).toBe(true);
    } else expect(list.every(x => x.curtain === 'closed'), `${id} 留席的幕不落`).toBe(true);
    // 再聽一次: 幕已經開了, 不再落一次
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-start]')!.click());
    await run(page, 1.2);
    expect(await look(page), `${id} 再聽一次`).toMatchObject({ light: live(plan[0].i) ? 'live' : 'studio', curtain: r.complete ? 'open' : 'closed' });
    expect(once((await notes(page)).map(x => x.curtain)).length, id).toBe(r.complete ? 3 : 1);
  }
});

test('影片一直在緩衝: 幕不落、燈不亮, 也不會閃; 出聲了才落', async ({ page, isMobile }) => {
  test.skip(!early || !!isMobile, '沒有一開始就是現場的歌, 或跟版面無關');
  const { v, fill, start, cues } = segs(early!)[0], music = !!fill || cues[0][1] - start > .1;      // 前面有音樂的 (補的前奏, 或影片從前奏放起): 歌名留著; 沒有的: 一按就是第一句, 歌名收起來
  await open(page, early!, { q: '&load=6000' });
  await play(page);
  await run(page, 5.7);
  expect(await look(page)).toMatchObject({ v: null, light: 'dim', curtain: 'closed', title: music });
  expect((await notes(page)).map(x => x.light), '等的時候只暗一次').toEqual(['dim']);
  await run(page, .8);
  expect(await look(page)).toMatchObject({ light: 'live', curtain: 'falling', title: false });
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click());      // 落到一半暫停又切走分頁: 回來是落完的樣子
  await hide(page, true); await run(page, DROP); await hide(page, false);
  expect((await look(page)).curtain).toBe('open');
  const drop = (await notes(page)).find(x => x.curtain === 'falling')!;
  expect(drop.v, '落幕的那一刻聽得到聲音').toBe(v);
});

// 假的慢網路: 按下去 3 秒才出聲。等的時候只有客席的燈先暗 (一按就暗, 那是在等的樣子); 幕、舞台的燈、觀眾都要等到出聲才動
const SLOW = 3, slow = `&load=${SLOW * 1000}`;
/** 站起來的人數 (人站起來, 座位的按鈕跟著變高) */
const up = (page: Page) => seats(page).evaluateAll((a: HTMLElement[], sit) => a.filter(b => b.offsetHeight > sit).length, SITTING);
/** 一小步一小步走到出聲為止, 每一步都看: 燈是 lights 裡的一種, 幕沒有動, 沒有人站起來。between = 等的時候順便做的事; 回傳等了幾秒 */
async function quiet(page: Page, what: string, lights: string[], curtain: string, between?: (s: number) => Promise<void>) {
  for (let s = 0; ; s += .05) {
    const now = await look(page), when = `${what}: 等了 ${s.toFixed(2)} 秒還沒出聲`;
    if (now.v !== null) return s;
    expect(lights, `${when}, 燈是 ${now.light}`).toContain(now.light);
    expect(now.curtain, `${when}, 幕`).toBe(curtain);
    expect(await up(page), `${when}, 站起來的人`).toBe(0);
    expect(s, `${what}: 一直沒有出聲`).toBeLessThan(SLOW + 2);
    await between?.(s);
    await run(page, .05);
  }
}
const deep = (r?: HallRow) => r && sung(r).find(g => g.live && g.to - g.from > 2);      // 至少四句的現場段落: 點它中間的句子
for (const [what, r, l, after] of [
  ['從頭播, 一開始就是現場', early, undefined, { light: 'live', curtain: 'falling' }],
  ['從頭播, 開頭不是現場', late, undefined, { light: 'studio', curtain: 'closed' }],
  ['還沒播就點現場段落中間的座位', mixed ?? early, deep(mixed ?? early)?.from, { light: 'live', curtain: 'falling' }],
] as const) test(`網路慢, 按下去 ${SLOW} 秒才出聲: 出聲之前幕和舞台的燈都不動, 沒有人站起來 (${what})`, async ({ page, isMobile }) => {
  test.skip(!r || !!isMobile, '沒有這樣的歌, 或跟版面無關');
  await open(page, r!, { q: slow });
  await play(page, l == null ? undefined : l + 2);
  expect(await quiet(page, what, ['pre', 'dim'], 'closed'), `${what}: 真的等了快 ${SLOW} 秒`).toBeGreaterThan(SLOW - .5);
  await until(page, `${what}: 出聲之後`, s => s.light === after.light && s.curtain === after.curtain, .5);
  expect((await notes(page)).filter(x => x.v === null).map(x => x.light), `${what}: 等的時候只暗一次`).toEqual(['dim']);
});

test(`網路慢, 不是現場的段落播到一半點現場的座位, 等的時候視窗變寬或手機轉向: 幕和燈照樣等到出聲`, async ({ page, isMobile }) => {
  const a = mixed && sung(mixed).find(g => !g.live), b = deep(mixed);
  test.skip(!a || !b, '沒有中間不是現場的歌');
  if (!isMobile) await page.setViewportSize({ width: 1100, height: 800 });      // 這個寬度時間軸會跟著視窗變寬
  await open(page, mixed!, { q: slow });
  await play(page, a!.from);
  await until(page, '不是現場的那一段出聲', s => s.v !== null && s.light === 'studio', SLOW + 2);
  await goto(page, b!.from + 2);
  let turned = false;
  const waited = await quiet(page, '等現場的那一段', ['studio'], 'closed', async s => {
    if (s < .6 || turned) return;
    turned = true;
    await size(page, isMobile ? 844 : 1280, isMobile ? 390 : 800);
  });
  expect(turned, '等的時候視窗有變').toBe(true);
  expect(waited, '真的等了一陣子').toBeGreaterThan(1);
  await until(page, '出聲之後', s => s.light === 'live' && s.curtain === 'falling', .5);
});

// ?mock=1 的假播放器載入中不理暫停和繼續, 真的播放器會理: 換掉 iframe_api, 照它的回報方式演。
// 載入中 (緩衝) 回報 3, 暫停回報 2, 再按播放回到 3 從頭緩衝, 緩衝好了才回報 1 開始走。zero = 剛載入的那一次緩衝, 時間回報 0 (不是要求的秒數)。
// __flpMock 只給 probe() 和 state(): 上面的 look()、記錄幕和燈的那一段照樣讀得到聽得到的是哪一支
const buffering = (ms: number, zero: boolean) => `window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); el.replaceWith(f);
  let st, v = '', asked = 0, base = 0, t0 = 0, timer = 0, vol = 100, muted = false;
  const now = () => st === 1 ? base + (performance.now() - t0) / 1000 : base;
  const buffer = () => { clearTimeout(timer); st = 3; timer = setTimeout(() => { st = 1; t0 = performance.now(); }, ${ms}); };
  this.loadVideoById = a => { v = a.videoId; asked = base = a.startSeconds || 0; buffer(); };
  this.playVideo = () => { if (st === 2) buffer(); };
  this.pauseVideo = () => { if (st !== 1 && st !== 3) return; base = now(); clearTimeout(timer); st = 2; };
  this.seekTo = s => { base = s; t0 = performance.now(); };
  this.mute = () => { muted = true; }; this.unMute = () => { muted = false; }; this.setVolume = x => { vol = x; }; this.isMuted = () => muted; this.destroy = () => {};
  this.getPlayerState = () => st; this.getCurrentTime = () => st == null ? undefined : ${zero} && st === 3 && base === asked ? 0 : now();
  this.getDuration = () => 6000; this.getIframe = () => f;
  (window.__fake ??= []).push(() => ({ v, t: now(), on: st === 1, vol: muted ? 0 : vol / 100 }));
  setTimeout(() => o.events.onReady({ target: this }), 50);
} }; window.__flpMock = { probe: () => window.__fake.map(p => p()), state: () => ({ k: -1 }) }; window.onYouTubeIframeAPIReady?.();`;
for (const [how, zero] of [['回報要求的秒數', false], ['回報 0', true]] as const) test(`點了座位, 影片還在緩衝 (時間${how}) 的時候暫停再繼續: 幕和舞台的燈照樣等到出聲, 沒有人站起來`, async ({ page, isMobile }) => {
  const r = mixed ?? early, l = deep(r)?.from;
  test.skip(l == null || !!isMobile, '沒有這樣的歌, 或跟版面無關');
  await open(page, r!, { api: buffering(SLOW * 1000, zero) });
  await page.locator('.flp-osd').click();                   // 這一頁點過東西了, 播放器載好就直接播, 不用再按一次
  await goto(page, l! + 2);
  await expect.poll(() => page.evaluate(() => !!(window as any).YT?.Player)).toBe(true);
  await run(page, .1);
  await expect(page.locator('.hall')).toHaveAttribute('data-on', '');
  await art(page);
  const press = () => page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click());
  let paused = false, back = -1;
  const waited = await quiet(page, '緩衝的時候暫停再繼續', ['pre', 'dim'], 'closed', async s => {
    if (s >= 1 && !paused) { paused = true; await press(); }
    if (s >= 1.5 && back < 0) { back = s; await press(); }
  });
  expect(back, '等的時候按了暫停再繼續').toBeGreaterThan(0);
  expect(waited - back, `繼續之後真的又等了快 ${SLOW} 秒`).toBeGreaterThan(SLOW - .5);
  await until(page, '出聲之後', s => s.light === 'live' && s.curtain === (r!.complete ? 'falling' : 'closed'), .5);
  expect((await notes(page)).filter(x => x.v === null).map(x => x.light), '等的時候只暗一次').toEqual(['dim']);
});

// 一種歌開一個新的分頁: 同一個分頁抓過的圖, 瀏覽器會留著, 就擋不到了
for (const [what, r] of [['開頭就是現場', early], ['中間不是現場', mixed], ['留席', keep]] as const) test(`網路慢, 要用的圖還沒到: 燈先不換, 椅子、地板和人都留在原來的樣子; 圖到了才換 (${what})`, async ({ page }) => {
  test.skip(!r, '沒有這樣的歌');
  await open(page, r!, { still: true });
  await art(page);
  await run(page, .1);
  const before = await cells(page), first = segs(r!)[0], dusk = planOf(r!.song as PLSong).every(g => !g.gap && g.live);      // 整首都是現場的, 客席暗下來是把開演前那兩張圖壓暗, 不用等
  const hold: Route[] = []; let slow = true;
  await page.route(/\/img\/hall\//, q => slow ? void hold.push(q) : q.fallback());
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-start]')!.click());
  await run(page, 2);
  expect(hold.length, '按了播放才抓的圖').toBeGreaterThan(2);
  expect(await look(page), '圖還沒到').toMatchObject({ light: dusk ? 'dim' : 'pre', curtain: 'closed', v: first.v });
  if (!dusk) expect(await cells(page), '觀眾席跟開演前一樣').toEqual(before);
  slow = false;
  for (const q of hold) await q.continue();
  await art(page);
  await until(page, '圖到了', s => s.light === (first.live ? 'live' : 'studio'), 1);
});

test('從中間開始、暫停、換到不是現場的一段、時間退回來一點: 幕和燈都是對的樣子', async ({ page, isMobile }) => {
  test.skip(!mixed || !!isMobile, '沒有這樣的歌, 或跟版面無關');
  const g = sung(mixed!), a = g.find(x => !x.live)!, b = g.find(x => x.live && x.to > x.from) ?? g.find(x => x.live)!;
  await open(page, mixed!, { q: '&rewind=0.6' });
  await play(page, a.from);                                 // 從不是現場的那一段開始: 幕還不落
  await until(page, '不是現場', s => s.light === 'studio' && s.line === a.from);
  await run(page, 1);
  expect((await look(page)).curtain).toBe('closed');
  await goto(page, b.to);
  await until(page, '幕落下', s => s.curtain === 'falling');
  await run(page, .5);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click());      // 幕落到一半按暫停: 照樣落完
  await run(page, DROP);
  expect(await look(page), '暫停').toMatchObject({ v: null, light: 'live', curtain: 'open', line: b.to });
  await goto(page, a.from);
  await until(page, '跳回不是現場的', s => s.light === 'studio');
  expect((await look(page)).curtain, '幕落了就不再關').toBe('open');
  await goto(page, b.from);
  await until(page, '跳回現場', s => s.light === 'live');
  expect(once((await notes(page)).map(x => x.curtain))).toEqual(['closed', 'falling', 'open']);
});

/** 觀眾席某個座位那一格的畫面 (24 × 112, 頭上到腳底) 湊成一個數字: 變了就是有反應 */
const cells = (page: Page) => page.evaluate(() => {
  const g = document.querySelector<HTMLCanvasElement>('.hl-crowd')!.getContext('2d')!;
  return [...document.querySelectorAll<HTMLElement>('.hl-seats > button')].map(b => {
    const d = g.getImageData(b.offsetLeft + 1, b.offsetTop + b.offsetHeight - 112, 24, 112).data; let h = 0;
    for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]) | 0;
    return { h, x: b.offsetLeft, foot: b.offsetTop + b.offsetHeight };
  });
});
test('唱到哪一句, 那個座位的人就有反應 (站著的舉手、坐著的抬頭、空椅亮起來), 其他人不動', async ({ page }) => {
  for (const r of some) {
    // 減少動態: 舉手直接到頂, 沒有人換重心, 前後兩張才比得出來
    await open(page, r, { still: true });
    for (const kind of new Set(r.seats)) {
      const g = sung(r).filter(g => g.to > g.from && r.seats[g.from] === kind).sort((a, b) => b.to - b.from - a.to + a.from)[0];
      if (!g) continue;
      const [a, b] = [g.from, g.to];                        // 同一段的兩句: 燈一樣, 差的只有唱到誰
      if ((await look(page)).seg < 0) await play(page, a); else await goto(page, a);
      await until(page, '唱到前一句', s => s.line === a && s.light === (g.live ? 'live' : 'studio'), lead(g));
      await run(page, .5);
      const one = await cells(page);
      await goto(page, b);
      await until(page, '唱到後一句', s => s.line === b);
      await run(page, .5);
      const two = await cells(page), moved = two.flatMap((c, i) => c.h === one[i].h ? [] : [i]);
      expect(moved, `${r.song.id} ${kind} 第 ${a + 1}、${b + 1} 句的座位都要變`).toEqual(expect.arrayContaining([a, b]));
      const near = (i: number, j: number) => Math.abs(two[i].x - two[j].x) < 40 && Math.abs(two[i].foot - two[j].foot) < 112;      // 圖比座位寬, 會碰到旁邊和前後排的格子
      expect(moved.filter(i => !near(i, a) && !near(i, b)), `${r.song.id} ${kind} 不該動的也動了`).toEqual([]);
    }
  }
});

/* ---------- 揮手 ---------- */
type Hand = { top: number; x: number; h: number; line: number; v: string | null; t: number };
/** 某個座位上舉起來的手, 每 0.05 秒看一次。top 最高的一格離腳底多高, x 那附近 8 列的中間在哪 (從座位左邊算), h 這一塊的畫面湊成一個數字。
 *  跟 rest() 記下的樣子比, 變了的格子才算: 燈照到的頭和身體也會變, 但是手在最上面 */
const rest = (page: Page, i: number) => page.evaluate(i => {
  const w = window as any, b = document.querySelectorAll<HTMLElement>('.hl-seats > button')[i], c = document.querySelector<HTMLCanvasElement>('.hl-crowd')!, X = b.offsetLeft - 6, Y = b.offsetTop + b.offsetHeight - 112, see = () => c.getContext('2d')!.getImageData(X, Y, 38, 64).data, was = see();
  w.__hand = () => {
    const d = see(), rows: number[][] = []; let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]) | 0;
    for (let y = 0; y < 64; y++) { const xs: number[] = []; for (let x = 0; x < 38; x++) { const k = (y * 38 + x) * 4; if (Math.abs(d[k] - was[k]) + Math.abs(d[k + 1] - was[k + 1]) + Math.abs(d[k + 2] - was[k + 2]) > 50) xs.push(x); } rows.push(xs); }
    const top = rows.findIndex(r => r.length), near = rows.slice(Math.max(0, top), top + 8).flat(); return { top: top < 0 ? 0 : 112 - top, x: near.length ? near.reduce((a, x) => a + x, 0) / near.length : 0, h, wide: rows.map(r => r.length) };
  };
}, i);
async function watch(page: Page, s: number): Promise<Hand[]> {
  const out: Hand[] = [];
  for (let k = 0; k < Math.round(s / .05); k++) { await run(page, .05); out.push(await page.evaluate(() => { const w = window as any, p = w.__flpMock.probe().find((p: any) => p.on && p.vol > 0), { top, x, h } = w.__hand(); return { top, x, h, line: [...document.querySelectorAll('.hl-seats > button')].findIndex(b => b.getAttribute('aria-current') === 'true'), v: p?.v ?? null, t: p?.t ?? -1 }; })); }
  return out;
}
const span = (a: number[]) => Math.max(...a) - Math.min(...a);
/** 現場的句子, 唱得久的在前面: 看得到揮好幾下 */
const lasting = (r: HallRow) => segs(r).filter(g => g.live && !g.fill).flatMap(g => Array.from({ length: g.to - g.from + 1 }, (_, k) => ({ g, l: g.from + k, s: (g.cues[k + 1]?.[1] ?? g.end) - g.cues[k][1] }))).filter(q => r.seats[q.l] === 'live').sort((a, b) => b.s - a.s);
/** 坐在最前面一排: 後面幾排的手舉在前一排的人身上, 前面的人換重心也會變, 分不出是誰在動 */
const front = (r: HallRow, wide = 1440) => ({ l }: { l: number }) => l < rowsOf(r.seats.length, perRow(wide, wide < 761), wide < 761)[0];
/** 先唱別的句子, 等大家站好, 再唱到第 l 句, 手舉好。l 那個人站著的樣子先記下來 */
async function singing(page: Page, r: HallRow, l: number, from: number) {
  await goto(page, from); await until(page, '別的句子', s => s.light === 'live' && s.seat === from, 40); await run(page, 3); await rest(page, l);
  await goto(page, l); await until(page, `${r.song.id} 唱到第 ${l + 1} 句`, s => s.seat === l, 40); await run(page, .7);
}

test('唱到的那個人一直在揮手, 不是舉著定格; 一隻手的粗細像真的手', async ({ page }) => {
  const wide = page.viewportSize()!.width;
  for (const r of [early ?? full[0], keep].filter(r => !!r)) {
    const all = lasting(r), list = all.filter(front(r, wide)).slice(0, 2);
    await open(page, r); await play(page, list[0].g.from); await until(page, '現場', s => s.light === 'live', 40); await run(page, 3);
    for (const { l, s } of list) {
      await singing(page, r, l, all.find(q => Math.abs(q.l - l) > 3)!.l);
      const rows = (await page.evaluate(() => (window as any).__hand().wide)) as number[], top = rows.findIndex(n => n);
      expect(Math.max(...rows.slice(top, top + 9)), `${r.song.id} 第 ${l + 1} 句: 手掌`).toBeGreaterThanOrEqual(4);
      const seen = (await watch(page, Math.min(3, s - 1))).filter(f => f.line === l), what = `${r.song.id} 第 ${l + 1} 句`;
      expect(Math.max(span(seen.map(f => f.top)), span(seen.map(f => f.x))), `${what}: 手動了幾格`).toBeGreaterThanOrEqual(3);
      expect(new Set(seen.map(f => f.h)).size / seen.length, `${what}: 有幾成的畫面跟別的不一樣`).toBeGreaterThan(.3);
      expect(Math.max(...seen.map(f => f.top)), `${what}: 最高`).toBeLessThanOrEqual(HAND);
      expect(Math.min(...seen.map(f => f.top)), `${what}: 一直舉著`).toBeGreaterThan(80);
    }
  }
});

test('揮手跟著正在播的那一支的拍子: 往下揮到底的那一刻落在拍子上', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關, 桌機測一次');
  const beats: Record<string, { tempo: number; at: Record<string, [number, number]> }> = JSON.parse(readFileSync('data/live_beats.json', 'utf8')).songs;
  // 上下揮的 (一拍一下) 才看得出最低在哪。三首歌各挑唱得最久的一句, 那支影片要量得到拍子
  const list = full.flatMap(r => { const B = beats[r.song.id], cast = castOf(r.song.id, r.seats.length), q = B && lasting(r).filter(front(r)).find(q => B.at[q.g.v] && !q.g.rate && waveOf(cast[q.l], q.l, B.tempo) === 'nod'); return q ? [{ r, ...q }] : []; }).sort((a, b) => b.s - a.s).slice(0, 3);
  expect(list.length).toBe(3);
  for (const { r, g, l, s } of list) {
    await open(page, r); await play(page, g.from); await until(page, '現場', s => s.light === 'live', 40); await singing(page, r, l, lasting(r).find(q => Math.abs(q.l - l) > 3)!.l);
    const [bpm, first] = beats[r.song.id].at[g.v], seen = (await watch(page, Math.min(4, s - 1))).filter(f => f.line === l && f.v === g.v), mid = seen.reduce((a, f) => a + f.top, 0) / seen.length;
    let c = 0, n = 0, p = 0; for (const f of seen) { const u = (f.t - first) * bpm / 60 * 2 * Math.PI; c -= (f.top - mid) * Math.cos(u); n -= (f.top - mid) * Math.sin(u); p += (f.top - mid) ** 2; }
    const what = `${r.song.id} 第 ${l + 1} 句 (一分鐘 ${bpm} 拍)`;
    expect(Math.hypot(c, n) / Math.sqrt(p * seen.length / 2 || 1), `${what}: 有多像一拍一下`).toBeGreaterThan(.7);
    expect(Math.abs(Math.atan2(n, c) / 2 / Math.PI), `${what}: 最低的那一刻離拍子幾拍`).toBeLessThan(.15);
  }
});

test('暫停: 手慢慢收住, 還舉著; 繼續播就接著揮', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關, 桌機測一次');
  const r = early ?? full[0], list = lasting(r).filter(front(r)), { l } = list[0];
  await open(page, r); await play(page, list[0].g.from); await until(page, '現場', s => s.light === 'live', 40);
  await singing(page, r, l, lasting(r).find(q => Math.abs(q.l - l) > 3)!.l);
  const toggle = () => page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click());
  await toggle(); await run(page, 1.5);
  const held = await watch(page, 1); expect(new Set(held.map(f => f.top)).size, '停了就不揮').toBe(1); expect(held[0].top, '手還舉著').toBeGreaterThan(84);
  await toggle(); await run(page, .6);
  const again = (await watch(page, 1.6)).filter(f => f.line === l); expect(Math.max(span(again.map(f => f.top)), span(again.map(f => f.x))), '接著揮').toBeGreaterThanOrEqual(3);
});

test('指到站著的人: 舉手揮一兩下就停在那裡, 移開就放下', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '手機沒有指到');
  const r = early ?? full[0], list = lasting(r).filter(front(r)), now = list[0].l, i = r.seats.findIndex((s, i) => s === 'live' && Math.abs(i - now) > 3 && Math.abs(i - now) < 20);
  await open(page, r); await play(page, list[0].g.from); await until(page, '現場', s => s.light === 'live', 40); await goto(page, now); await until(page, '唱最久的那一句', s => s.seat === now, 40); await run(page, 3); await rest(page, i);
  await seats(page).nth(i).focus(); await run(page, .6);
  const first = await watch(page, 1); expect(Math.max(span(first.map(f => f.top)), span(first.map(f => f.x))), '揮了').toBeGreaterThanOrEqual(3);
  await run(page, 2.5);
  const then = await watch(page, 1); expect(span(then.map(f => f.top)), '停著').toBeLessThanOrEqual(1); expect(then[0].top, '還舉著').toBeGreaterThan(84);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur()); await run(page, 1.6);
  expect((await watch(page, .1))[0].top, '放下了').toBeLessThanOrEqual(PEOPLE[castOf(r.song.id, r.seats.length)[i]][3] + 1);
});

test('舉起來的手臂: 28 種人的粗細長短照真人, 一直連著身體, 不超過 104 格; 換人和打斷都不會跳一格', () => {
  const out = new Uint32Array(ARM_W * ARM_H), got: string[] = [], kinds = new Set<string>();
  ARMS.forEach((K, who) => {
    const [ru, , rf, rw] = K.build, near = (what: string, v: number, lo: number, hi: number) => { if (v < lo || v > hi) got.push(`${who} ${what} ${v.toFixed(2)} 格, 要 ${lo}–${hi}`); };
    // 日本人的尺寸 (1 格 2 公分, 平均加減兩個標準差)。女生的手腕 2.5 格, 圖上只能畫 2 或 3
    near('上臂', ru * 2, ...(K.man ? [3.6, 5.4] : [3.3, 4.9]) as [number, number]); near('前臂', rf * 2, ...(K.man ? [3.4, 4.6] : [3.1, 4.1]) as [number, number]); near('手腕', rw * 2, ...(K.man ? [2.6, 3.2] : [2.3, 3]) as [number, number]);
    near('肩到肘', K.up, 13.5, 18.8); near('肘到腕', K.fore, 11, 14);
    for (const tempo of [70, 100, 140]) for (const seat of [who, who + 31, who + 62]) {
      kinds.add(waveOf(who, seat, tempo)); expect(waveOf(who, seat, tempo)).toBe(waveOf(who, seat, tempo));
      let a: ReturnType<typeof newArm> | null = null, was: readonly number[] | null = null;
      for (let k = 0; k < 120; k++) {                      // 6 秒: 舉到一半放下、又舉起來、揮、音樂停、最後放下
        const t = k * .05, up = !(t > .25 && t < .4) && t < 4.8; if (!a && up) a = newArm(t); if (!a) break; move(a, .05, up, !(t > 3 && t < 4)); if (!up && atRest(a)) { a = null; was = null; continue; }
        const { q, body } = lookOf(a, who, seat, t * tempo / 60, tempo, t), W = joints(K, q)[2], at = [K.s * W[0] + body[0], W[1] + body[1]]; if (was && Math.hypot(at[0] - was[0], at[1] - was[1]) > 13) got.push(`${who} ${waveOf(who, seat, tempo)} ${t.toFixed(2)} 秒跳了 ${Math.hypot(at[0] - was[0], at[1] - was[1]).toFixed(0)} 格`); was = at;
        if (k % 4) continue; drawArm(who, q, .7, ['live'], [out]);
        const on = Array.from(out, v => v > 0), top = ARM_H - Math.floor(on.indexOf(true) / ARM_W); if (top + (body[1] < 0 ? 1 : 0) > HAND) got.push(`${who} 高 ${top}`);
        K.body.forEach((h, r) => { for (let x = -h; x < h; x++) on[(K.neck + r) * ARM_W + ARM_X + x] = true; });      // 從脖子往外走, 走不到的就是飛出去的點
        const go = [(K.neck + 4) * ARM_W + ARM_X]; on[go[0]] = false; while (go.length) { const i = go.pop()!; for (const d of [-1, 1, -ARM_W, ARM_W, -ARM_W - 1, -ARM_W + 1, ARM_W - 1, ARM_W + 1]) if (on[i + d]) { on[i + d] = false; go.push(i + d); } } if (on.some(v => v)) got.push(`${who} ${t.toFixed(2)} 秒有斷開的點`);
      }
    }
  });
  expect(got.slice(0, 20)).toEqual([]);
  expect([...kinds].sort()).toEqual(['flick', 'nod', 'pump', 'sway']);
});

test('第一段現場以後, 有現場的那幾句站著, 不是現場的還是坐著; 浮著的那一句往上讓', async ({ page }) => {
  test.skip(!mixed, '沒有中間不是現場的歌');
  await open(page, mixed!, { still: true });
  // 開演前就停在第二排的一個人身上: 他站起來舉手, 浮著的那一句不能蓋到他
  const behind = await seats(page).evaluateAll((a: HTMLElement[]) => { const foot = (b: HTMLElement) => b.offsetTop + b.offsetHeight; return a.findIndex(b => b.dataset.seat === 'live' && foot(b) > foot(a[0])); });
  const above = () => tip(page).evaluate((e, i) => document.querySelectorAll('.hl-seats > button')[i].getBoundingClientRect().bottom - e.getBoundingClientRect().bottom, behind);
  if (behind >= 0) { await seats(page).nth(behind).focus(); expect(await above(), '坐著').toBeGreaterThanOrEqual(SITTING); }
  await play(page, sung(mixed!).find(g => g.live)!.from);
  await until(page, '現場', s => s.light === 'live');
  await run(page, .5);
  if (behind >= 0) { await expect(tip(page)).toBeVisible(); expect(await above(), '站起來舉手').toBeGreaterThanOrEqual(HAND); }
  // 指到誰, 誰就有反應: 站著的舉手, 坐著的抬頭。前後兩張比, 變了的最高那一列就是他現在多高 (手舉在座位外面一點, 左右各多看 13 格)
  const high = (i: number, first: boolean) => seats(page).nth(i).evaluate((b: HTMLElement, first) => {
    const w = window as any, c = document.querySelector<HTMLCanvasElement>('.hl-crowd')!, now = c.getContext('2d')!.getImageData(b.offsetLeft - 12, b.offsetTop + b.offsetHeight - 112, 50, 112).data;
    if (first) { w.__was = now; return 0; }
    const k = now.findIndex((v, k) => v !== w.__was[k]); return k < 0 ? 0 : 112 - Math.floor(k / 4 / 50);
  }, first);
  const now = (await look(page)).line, got: string[] = [];
  for (const [i, seat] of mixed!.seats.entries()) {
    if (i === now || (seat === 'live' && i % 5)) continue;      // 站著的抽幾個看
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); await run(page, .1);
    await high(i, true);
    await seats(page).nth(i).focus(); await run(page, .1);
    const h = await high(i, false);
    if (seat === 'live' ? h < 90 : h < SITTING - 8 || h > SITTING + 4) got.push(`第 ${i + 1} 句 (${seat}) 高 ${h}`);
  }
  expect(got, mixed!.song.id).toEqual([]);
});

test('留席: 播現場的時候樂手的影子映在幕上, 錄音室版的時候幕是暗的', async ({ page }) => {
  test.skip(!keep, '還沒有能播的留席');
  const lit = () => page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('.hl-cloth')!, d = c.getContext('2d')!.getImageData(0, c.height - 160, c.width, 160).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i + 2]; return s / (d.length / 4); });
  const g = sung(keep!), live = g.find(x => x.live)!, studio = g.find(x => !x.live);
  await open(page, keep!, { still: true });
  await play(page, live.from);
  await until(page, '現場', s => s.light === 'live');
  await run(page, .5);
  const bright = await lit();
  if (!studio) return;
  await goto(page, studio.from);
  await until(page, '錄音室版', s => s.light === 'studio');
  await run(page, .5);
  expect(bright, `幕下半截的亮度: 現場 ${bright}, 錄音室版`).toBeGreaterThan(await lit() * 2);
});

/** 幕下半截有多亮 (0–255): pool 光圈中間沒有影子的格子, dark 樂手的影子。幕後沒有光的時候兩個一樣 */
const glow = (page: Page) => page.evaluate(async POOLS => {
  const c = document.querySelector<HTMLCanvasElement>('.hl-cloth')!, im = new Image(); im.src = `/img/hall/play/silhouette${matchMedia('(max-width: 760px)').matches ? '-sp' : ''}.webp`; await im.decode();
  const k = document.createElement('canvas'), g = k.getContext('2d')!, rows = 130, y = c.height - rows; k.width = c.width; k.height = c.height; g.drawImage(im, Math.round((c.width - im.width) / 2), c.height - im.height);
  const shadow = g.getImageData(0, y, c.width, rows).data, cloth = c.getContext('2d')!.getImageData(0, y, c.width, rows).data, sum = [0, 0], n = [0, 0];
  const near = (x: number, up: number) => POOLS[im.width].some(([cx, cy, rx, ry]) => Math.hypot((x - cx) / rx, (up - cy) / ry) < .36);
  for (let i = 0; i < shadow.length; i += 4) { const x = i / 4 % c.width, up = rows - Math.floor(i / 4 / c.width), j = shadow[i] < 80 ? 1 : shadow[i] > 200 && near(x, up) ? 0 : -1; if (j >= 0) { sum[j] += (cloth[i] + cloth[i + 1] + cloth[i + 2]) / 3; n[j]++; } }
  return { pool: sum[0] / n[0], dark: sum[1] / n[1] };
}, POOLS);
test('完整 Live 開演前: 幕後打著光, 樂手的影子映在幕上; 客席一暗影子最清楚, 出聲才落幕, 落下的頭幾格光圈併進亮起來的布', async ({ page }) => {
  const r = early ?? full[0];
  await open(page, r, { q: slow });
  await art(page);
  await run(page, .1);
  const pre = await glow(page);
  expect(pre.pool, `開演前: 光圈 ${pre.pool}, 影子 ${pre.dark}`).toBeGreaterThan(pre.dark * 1.5);
  expect(pre.pool, '隔著幕的光是灰藍的, 不是一塊白').toBeLessThan(150);
  expect(await page.locator('.hl-pane.r').evaluate(e => getComputedStyle(e).backgroundColor), '螢幕不透光').toBe('rgb(10, 10, 21)');
  await play(page);
  await run(page, 1);
  expect(await look(page)).toMatchObject({ v: null, light: 'dim', curtain: 'closed' });
  const dim = await glow(page);
  expect(dim.dark, '客席暗了, 幕也暗').toBeLessThan(pre.dark * .8);
  expect(dim.pool, '幕後的燈沒有暗').toBeGreaterThanOrEqual(pre.pool);
  expect(dim.pool / dim.dark, '影子比開演前清楚').toBeGreaterThan(pre.pool / pre.dark * 1.5);
  await until(page, '落幕', s => s.curtain === 'falling', SLOW + 2, .01);
  if (!segs(r)[0].live) return;                             // 開頭不是現場: 落幕之前幕後的燈已經關了
  const first = await glow(page);
  expect(Math.abs(first.pool - dim.pool), `鬆開的那一格光圈不閃: ${dim.pool} → ${first.pool}`).toBeLessThan(dim.pool * .2);
  await run(page, .32);
  const merged = await glow(page);
  expect(merged.pool / merged.dark, '布亮起來, 光圈和影子都併進去').toBeLessThan(1.2);
  expect(merged.pool, '布比光圈亮, 不是先暗下去').toBeGreaterThan(dim.pool * .9);
});

test('幕後的光圈和影子: 每一格都跟看過的那一版一樣 (要改樣子就重看一次圖, 再換下面的代號)', async ({ isMobile }) => {
  test.skip(isMobile, '不開頁面, 跑一次就好');
  const had = (globalThis as any).document;
  for (const [name, w, h, want] of [['silhouette', 1280, 590, '3585ae894fba'], ['silhouette-sp', 440, 420, '3b284accb12a']] as const) {
    // 假的畫布: 只有把影子那張圖貼上去、讀回來, 其他的都用不到
    const { data, info } = await sharp(`public/img/hall/play/${name}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), im = { width: info.width, height: info.height };
    const canvas = () => { const c = { width: 0, height: 0, getContext: () => {
      const px = new Uint8ClampedArray(c.width * c.height * 4);
      return { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), getImageData: () => ({ data: px }), drawImage: (_: unknown, left: number, top: number) => {
        for (let y = Math.max(0, top); y < c.height; y++) for (let x = Math.max(0, left); x < Math.min(c.width, left + im.width); x++) for (let k = 0; k < 4; k++) px[(y * c.width + x) * 4 + k] = data[((y - top) * im.width + x - left) * 4 + k];
      } };
    } }; return c; };
    try {
      (globalThis as any).document = { createElement: canvas };
      const cloth = new Curtain(canvas() as unknown as HTMLCanvasElement, w, h); cloth.backlight(im as HTMLImageElement);
      const light = Uint8Array.from((cloth as unknown as { shadow: Float32Array }).shadow, v => Math.round(v * 255));
      expect(light.filter(v => v > 0).length, `${name} 有光`).toBeGreaterThan(w * 100);
      expect(createHash('sha1').update(light).digest('hex').slice(0, 12), name).toBe(want);
    } finally { (globalThis as any).document = had; }
  }
});
test('完整 Live 開頭是 MV 或錄音室版: 影片一出聲, 幕後的燈就關掉', async ({ page }) => {
  test.skip(!late, '沒有開頭不是現場的歌');
  await open(page, late!);
  await art(page);
  await run(page, .1);
  const pre = await glow(page);
  expect(pre.pool).toBeGreaterThan(pre.dark * 1.5);
  await play(page);
  await until(page, '影片出聲', s => s.light === 'studio');
  await run(page, .5);
  expect((await look(page)).curtain).toBe('closed');
  const off = await glow(page);
  expect(off.pool / off.dark, `光圈 ${off.pool}, 影子 ${off.dark}`).toBeLessThan(1.15);
});

/* ---------- 還在載、播不了 ---------- */
const hung = (page: Page) => page.evaluate(() => { const d = document.querySelector<HTMLElement>('[data-flp]')!.dataset; return { light: d.light, curtain: d.curtain, title: 'title' in d }; });
for (const [what, r] of [['完整 Live', early ?? full[0]], ['留席', keep]] as const) test(`播放器還在載、載不進來 (${what}): 完整 Live 一按就是暗場, 幕上是樂手的影子, 歌名還在; 留席照舊`, async ({ page }) => {
  test.skip(!r, '沒有這樣的歌');
  const wait: Route[] = [], start = page.locator('[data-start]'), dark = { light: r!.complete ? 'dim' : 'pre', curtain: 'closed', title: true };
  const shadows = async (when: string) => { if (!r!.complete) return; const g = await glow(page); expect(g.pool / g.dark, `${when}: 光圈 ${g.pool}, 影子 ${g.dark}`).toBeGreaterThan(2.5); };
  await open(page, r!, { wait });
  await start.evaluate((b: HTMLElement) => b.click());
  await expect(start).toHaveAttribute('aria-busy', 'true');
  await run(page, 1);
  await art(page);
  await run(page, .1);
  expect(wait.length, 'YouTube 的程式只要一次').toBe(1);
  expect(await hung(page), '載入中').toEqual(dark);
  await shadows('載入中');
  await wait[0].abort('failed');
  await expect(start).toContainText('再試一次');
  await run(page, 8);
  expect(await hung(page), '載不進來').toEqual(dark);
  await shadows('載不進來');
});

test('影片一直沒開始, 12 秒後請人再點一下: 這段時間都是暗場, 幕上是樂手的影子, 幕不落', async ({ page }) => {
  const r = early ?? full[0];
  await open(page, r, { q: `&stuck=${segs(r)[0].v}` });
  await play(page);
  for (const s of [1, 6, 7]) {
    await run(page, s);
    expect(await look(page)).toMatchObject({ v: null, light: 'dim', curtain: 'closed' });
    const g = await glow(page);
    expect(g.pool / g.dark, `光圈 ${g.pool}, 影子 ${g.dark}`).toBeGreaterThan(2.5);
  }
  await expect(page.locator('[data-start]')).toContainText('點一下繼續');
  expect(await up(page), '沒有人站起來').toBe(0);
});

// 每一支影片都報錯: 播放器一句一句換別支, 最後整首都沒有東西可以播
const broken = `window.YT = { Player: function (el, o) {
  const f = document.createElement('iframe'); el.replaceWith(f); let st;
  this.loadVideoById = () => { st = -1; setTimeout(() => o.events.onError({ target: this, data: 150 }), 300); };
  this.playVideo = this.pauseVideo = this.seekTo = this.mute = this.unMute = this.setVolume = this.destroy = () => {};
  this.isMuted = () => true; this.getPlayerState = () => st; this.getCurrentTime = () => 0; this.getDuration = () => 0; this.getIframe = () => f;
  setTimeout(() => o.events.onReady({ target: this }), 50);
} }; window.__flpMock = { probe: () => [], state: () => ({ k: -1 }) }; window.onYouTubeIframeAPIReady?.();`;
test('每一支影片都播不了: 完整 Live 的幕不落, 暗場, 幕上是樂手的影子', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關, 桌機測一次');
  const r = early ?? full[0];
  await open(page, r, { api: broken });
  await page.locator('.flp-osd').click();                   // 這一頁點過東西了, 播放器載好就直接播
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-start]')!.click());
  await expect.poll(() => page.evaluate(() => !!(window as any).YT?.Player)).toBe(true);
  await expect.poll(async () => { await run(page, .5); return page.locator('.flp-seg.gap').count(); }, '播不了的段落變成空的').toBeGreaterThan(0);
  await art(page);
  for (let s = 0; s < 6; s++) {
    await run(page, 2);
    expect(await hung(page)).toMatchObject({ light: 'dim', curtain: 'closed' });
    const g = await glow(page);
    expect(g.pool / g.dark, `光圈 ${g.pool}, 影子 ${g.dark}`).toBeGreaterThan(2.5);
  }
});

/* ---------- 沒有歌詞的音樂: 舞台轉成背光 ---------- */
const REST = 3, LONG = 6;                  // 影片自己帶的前奏播了幾秒還沒唱才轉; 補的前奏、間奏、尾奏多長才轉 (秒)
const long = (g: Seg) => g.end - g.start, intro = (g: Seg) => Math.max(0, g.cues[0][1] - g.start);
/** 舞台上每一層要到的樣子 (換的那 0.3 秒不歸頁面的時間管, 等它換完) */
const layers = (page: Page) => page.evaluate(() => Object.fromEntries(['.hl-live', '.hl-back', '.hl-rig.on'].map(q => [q, +getComputedStyle(document.querySelector(q)!).opacity])));
/** 觀眾席有多亮; lamps 排頭小燈那個顏色的點有幾個 */
const house = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>('.hl-crowd')!, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let sum = 0, lamps = 0;
  for (let i = 0; i < d.length; i += 4) { sum += d[i] + d[i + 1] + d[i + 2]; if (d[i] === 232 && d[i + 1] === 217 && d[i + 2] === 168) lamps++; }
  return { mean: sum / d.length * 4 / 3, lamps };
});
/** 舞台每換一次背光記一筆 */
const turns = async (page: Page) => { await page.evaluate(() => { const w = window as any, root = document.querySelector<HTMLElement>('[data-flp]')!; w.__rest = []; new MutationObserver(() => w.__rest.push(root.hasAttribute('data-rest'))).observe(root, { attributeFilter: ['data-rest'] }); }); return () => page.evaluate(() => (window as any).__rest as boolean[]); };
/** 之後燈和背光每換一次記一筆; 重複叫就重新記 */
const lights = async (page: Page) => { await page.evaluate(() => { const w = window as any, root = document.querySelector<HTMLElement>('[data-flp]')!; w.__turn = []; w.__eye?.disconnect(); (w.__eye = new MutationObserver(() => w.__turn.push([root.dataset.light, root.hasAttribute('data-rest')].join(' ')))).observe(root, { attributeFilter: ['data-light', 'data-rest'] }); }); return async () => once(await page.evaluate(() => (window as any).__turn as string[])); };

test('完整 Live 的前奏、間奏夠長: 幕落完舞台轉成背光, 台上的燈關掉、樂手是剪影、客席也暗一點; 一格一格換, 一唱歌詞就亮回來, 中間不閃', async ({ page }) => {
  const r = full.find(r => segs(r)[0].live && segs(r).some((g, k) => k && g.fill === 'inter' && g.live && long(g) >= LONG + 2));
  test.skip(!r, '沒有這樣的歌');
  const S = segs(r!), first = S[0], g = S.find((g, k) => k && g.fill === 'inter' && g.live && long(g) >= LONG + 2)!;
  await open(page, r!);
  const log = await turns(page);
  await play(page);
  await until(page, '落幕', s => s.curtain === 'falling');
  expect(await look(page), '幕還在落, 台上的燈亮著').toMatchObject({ rest: false, light: 'live' });
  await until(page, '幕落完', s => s.curtain === 'open', DROP + 1);
  await run(page, .1);
  if (first.fill ? long(first) >= LONG : intro(first) >= REST + DROP) expect((await look(page)).rest, '前奏夠長, 幕落完就是背光').toBe(true);
  await goto(page, g.from - 1);
  await until(page, '間奏前的那一句', s => s.line === g.from - 1 && !s.rest, 8);
  await run(page, .5);
  await expect.poll(() => layers(page), '唱歌詞的時候').toEqual({ '.hl-live': 1, '.hl-back': 0, '.hl-rig.on': 1 });
  const lit = await house(page), before = (await log()).length;
  await until(page, '間奏', s => s.seg === g.i, 60, .1);
  await until(page, '轉成背光', s => s.rest, 1, .02);
  const steps = new Set<number>(); let last = Infinity;
  for (let i = 0; i < 8; i++) { await run(page, .05); const { mean } = await house(page); expect(mean, '客席只會越來越暗').toBeLessThanOrEqual(last + .5); steps.add(Math.round(last = mean)); }
  expect(steps.size, `客席一格一格暗下來: ${[...steps]}`).toBeGreaterThan(2); expect(steps.size).toBeLessThan(7);
  expect(await page.locator('.hl-back').evaluate(e => getComputedStyle(e).transitionTimingFunction), '舞台也是一格一格換').toContain('steps(5');
  await expect.poll(() => layers(page), '背光').toEqual({ '.hl-live': 0, '.hl-back': 1, '.hl-rig.on': 0 });
  const dark = await house(page);
  expect(dark.mean, `客席: ${lit.mean} → ${dark.mean}`).toBeLessThan(lit.mean * .8); expect(dark.mean, '還看得到人').toBeGreaterThan(lit.mean * .4);
  expect(dark.lamps, '排頭的小燈自己會亮, 不跟著暗').toBeGreaterThanOrEqual(8);
  expect(await page.locator('.hl-back').evaluate(e => getComputedStyle(e).backgroundImage), '背光的舞台').toMatch(/back(-sp)?\.webp/);
  await until(page, '唱下一句', s => s.line === g.from, long(g) + 8);
  await run(page, .05);
  expect((await look(page)).rest, '一唱歌詞就亮回來').toBe(false);
  await expect.poll(() => layers(page), '亮回來').toEqual({ '.hl-live': 1, '.hl-back': 0, '.hl-rig.on': 1 });
  expect((await log()).slice(before), '整段間奏只轉過去一次、轉回來一次').toEqual([true, false]);
  expect((await look(page)).light).toBe('live');
});

test('短的間奏、尾奏和換段的空檔不轉背光; 唱完拍手的時候舞台是亮的', async ({ page, isMobile }) => {
  const quick = (g: Seg) => g.live && (g.fill ? long(g) < LONG : intro(g) < REST), r = most(full, r => segs(r).filter((g, k, a) => k && a[k - 1].live && !a[k - 1].fill && g.fill && quick(g)).length);
  test.skip(!r || !!isMobile, '沒有這樣的歌, 或跟版面無關');
  const S = segs(r!), pairs = S.flatMap((g, k) => k && S[k - 1].live && !S[k - 1].fill && quick(g) ? [[S[k - 1], g]] : []).sort((a, b) => +!!b[1].fill - +!!a[1].fill).slice(0, 3);
  expect(pairs.length).toBeGreaterThan(0);
  await open(page, r!);
  await play(page, pairs[0][0].to);
  await until(page, '幕落完', s => s.curtain === 'open', lead(pairs[0][0], pairs[0][0].to) + DROP + 1);
  const log = await turns(page);
  for (const [a, b] of pairs) {
    await goto(page, a.to);
    await until(page, '前一段的最後一句', s => s.line === a.to && s.seg === a.i, 8);
    await until(page, '下一段', s => s.seg === b.i, 60, .1);
    await until(page, '再下一句, 或唱完', s => s.seg !== b.i || (!b.fill && s.line >= b.from), long(b) + 8);
    expect(await log(), `${b.fill ?? '換段'} ${long(b).toFixed(1)} 秒`).toEqual([]);
  }
  const end = S.at(-1)!;
  if (end.fill ? long(end) >= LONG : !end.live) return;      // 尾奏夠長的另外看
  await goto(page, r!.seats.length - 1);
  await until(page, '唱完', s => s.seg < 0, 90, .2);
  await run(page, 1);
  expect(await look(page)).toMatchObject({ rest: false, light: 'live' });
  expect(await log()).toEqual([]);
});

test('影片自己帶的前奏、間奏: 播了 3 秒還沒唱才轉背光, 暫停的時間不算; 夠長的尾奏也轉, 唱完亮回來', async ({ page, isMobile }) => {
  const slow = (g: Seg, k: number, a: Seg[]) => k > 0 && !g.fill && g.live && intro(g) >= REST + 3 && a[k - 1].live && !a[k - 1].fill, r = full.find(r => segs(r).some(slow));
  test.skip(!r || !!isMobile, '沒有這樣的歌, 或跟版面無關');
  const S = segs(r!), k = S.findIndex(slow), g = S[k], a = S[k - 1];
  await open(page, r!);
  await play(page, a.to);
  await until(page, '幕落完', s => s.curtain === 'open', lead(a, a.to) + DROP + 1);
  const log = await turns(page);
  await goto(page, a.to);                                   // 點座位是從那一句開始, 聽不到前奏: 從前一段的最後一句播過來
  await until(page, '前一段的最後一句', s => s.seg === a.i && s.line === a.to, 8);
  await until(page, '那一段出聲', s => s.seg === g.i && s.v === g.v && s.t > g.start + .8 && s.line < 0, 60, .1);
  expect((await look(page)).rest, '才剛開始').toBe(false);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click());      // 暫停 6 秒
  await run(page, 6);
  expect((await look(page)).rest, '暫停的時間不算').toBe(false);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click());
  await until(page, '轉成背光', s => s.rest, REST + 2, .05);
  const at = (await look(page)).t - g.start;
  expect(at, `這一段播到第 ${at} 秒轉的`).toBeGreaterThan(REST - .4); expect(at).toBeLessThan(REST + 1);
  await until(page, '唱第一句', s => s.line === g.from, intro(g) + 3);
  await run(page, .05);
  expect((await look(page)).rest).toBe(false);
  expect(await log()).toEqual([true, false]);
  const end = S.at(-1)!;
  if (!(end.fill && end.live && long(end) >= LONG)) return;
  await goto(page, r!.seats.length - 1);
  await until(page, '尾奏', s => s.seg === end.i, 60, .1);
  await until(page, '最後一句的尾音唱完', s => s.line < 0, 10, .02);
  await until(page, '轉成背光', s => s.rest, 1, .02);
  await until(page, '唱完', s => s.seg < 0, long(end) + 5, .1);
  await run(page, .1);
  expect(await look(page), '唱完: 燈亮回來, 大家拍手').toMatchObject({ rest: false, light: 'live' });
});

test('網路慢, 背光的時候點時間軸跳到 MV 或錄音室版: 等影片的時候還是背光, 出聲才全關, 中間台上的燈不亮', async ({ page }) => {
  const dim = (g: Seg) => g.live && (g.fill ? long(g) >= LONG + 2 : intro(g) >= REST + DROP + 2), sings = (g: Seg) => !g.live && !g.fill && intro(g) < .1, r = full.find(r => segs(r).some(dim) && segs(r).some(sings));
  test.skip(!r, '沒有這樣的歌');
  const S = segs(r!), from = S.find(dim)!, SLOW = 2.5, seg = (g: Seg) => page.evaluate(i => document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.click(), g.i);
  await open(page, r!, { q: `&load=${SLOW * 1000}` });
  await play(page, S.find(g => g.live && !g.fill)!.to);
  await until(page, '幕落完', s => s.curtain === 'open', 60, .1);
  for (const to of S.filter(sings).slice(0, 2)) {
    await seg(from);
    await until(page, '背光', s => s.seg === from.i && s.rest, SLOW + REST + DROP + 2);
    await run(page, .5);
    await expect.poll(() => layers(page), '背光').toEqual({ '.hl-live': 0, '.hl-back': 1, '.hl-rig.on': 0 });
    const dark = (await house(page)).mean;
    const log = await lights(page);
    await seg(to);
    for (let s = 0; s < SLOW - .2; s += .2) {
      await run(page, .2);
      const now = await look(page), { mean } = await house(page), at = `點下去 ${(s + .2).toFixed(1)} 秒, 還沒出聲`;
      expect(now, at).toMatchObject({ seg: to.i, light: 'live', rest: true });
      expect(mean, `${at}: 客席 ${dark} → ${mean}`).toBeLessThan(dark * 1.1);
    }
    expect(await layers(page), '快要出聲').toEqual({ '.hl-live': 0, '.hl-back': 1, '.hl-rig.on': 0 });
    expect((await look(page)).line, '播放器已經報了那一段的第一句').toBe(to.from);
    await until(page, '出聲', s => s.light === 'studio', SLOW + 2);
    expect(await look(page)).toMatchObject({ rest: false, light: 'studio', seg: to.i });
    await expect.poll(() => layers(page), '出聲以後').toEqual({ '.hl-live': 0, '.hl-back': 0, '.hl-rig.on': 0 });
    expect(await log(), '只換一次: 背光直接到全暗').toEqual(['studio false']);
  }
});

test('唱歌的時候點時間軸跳到 MV 或錄音室版: 等影片的時候轉成背光, 出聲才全關, 燈只會越來越暗; 很快就出聲的直接全關, 不閃', async ({ page }) => {
  const sings = (g: Seg) => !g.live && !g.fill && intro(g) < .1, r = full.find(r => segs(r).some(g => g.live && !g.fill && g.to > g.from) && segs(r).some(sings));
  test.skip(!r, '沒有這樣的歌');
  const S = segs(r!), from = S.find(g => g.live && !g.fill && g.to > g.from)!, to = S.find(sings)!, WAIT = .6, seg = (g: Seg) => page.evaluate(i => document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.click(), g.i);
  for (const [load, still] of [[2.5, false], [2.5, true], [.3, false]] as const) {
    const what = `載入 ${load} 秒${still ? ', 減少動態' : ''}`;
    await open(page, r!, { q: `&load=${load * 1000}`, still });
    await play(page, from.to);
    await until(page, `${what}: 幕落完`, s => s.curtain === 'open', load + lead(from, from.to) + DROP + 1, .2);
    await seg(from);
    await until(page, `${what}: 唱歌`, s => s.seg === from.i && s.v === from.v && s.line >= from.from && !s.rest, load + lead(from), .2);
    await run(page, .7);
    const log = await lights(page); let last = (await house(page)).mean;
    await seg(to);
    if (load < WAIT) {
      await until(page, `${what}: 出聲`, s => s.light === 'studio', load + 1, .02);
      expect(await log(), `${what}: 直接全關`).toEqual(['studio false']);
      continue;
    }
    for (let s = .2; s < load - .1; s += .2) {
      await run(page, .2);
      const now = await look(page), { mean } = await house(page), at = `${what}: 點下去 ${s.toFixed(1)} 秒, 還沒出聲`;
      expect(now, at).toMatchObject({ seg: to.i, light: 'live' });
      if (Math.abs(s - WAIT) > .1) expect(now.rest, at).toBe(s > WAIT);
      expect(mean, `${at}: 客席 ${last} → ${mean}`).toBeLessThan(last * 1.03); last = mean;
    }
    await expect.poll(() => layers(page), `${what}: 快要出聲`).toEqual({ '.hl-live': 0, '.hl-back': 1, '.hl-rig.on': 0 });
    expect((await look(page)).line, '播放器已經報了那一段的第一句').toBe(to.from);
    await until(page, `${what}: 出聲`, s => s.light === 'studio', 1, .02);
    expect(await log(), `${what}: 亮、背光、全暗, 中間不亮回來`).toEqual(['live true', 'studio false']);
    if (still) continue;
    await seg(from);                                       // 等到一半又點回現場: 照現場的樣子, 一報歌詞就亮
    await until(page, `${what}: 回到唱歌`, s => s.seg === from.i && s.light === 'live' && s.line >= from.from && !s.rest, load + lead(from), .2);
    await seg(to); await run(page, WAIT + .3);
    expect((await look(page)).rest, `${what}: 又在等影片`).toBe(true);
    await seg(from);
    await until(page, `${what}: 點回現場`, s => s.line === from.from && !s.rest && s.light === 'live', .5 + intro(from), .02);
  }
});

test('還沒出聲又點另一支 MV 或錄音室版: 從第一次點下去開始算, 不重新等', async ({ page, isMobile }) => {
  const sings = (g: Seg) => !g.live && !g.fill && intro(g) < .1, r = most(full.filter(r => segs(r).some(g => g.live && !g.fill && g.to > g.from)), r => segs(r).filter(sings).length);
  test.skip(!r || segs(r).filter(sings).length < 2 || !!isMobile, '沒有這樣的歌, 或跟版面無關');
  const S = segs(r!), from = S.find(g => g.live && !g.fill && g.to > g.from)!, [a, b] = S.filter(sings), LOAD = 2.5, seg = (g: Seg) => page.evaluate(i => document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.click(), g.i);
  await open(page, r!, { q: `&load=${LOAD * 1000}` });
  await play(page, from.to);
  await until(page, '幕落完', s => s.curtain === 'open', LOAD + lead(from, from.to) + DROP + 1, .2);
  await seg(from);
  await until(page, '唱歌', s => s.seg === from.i && s.v === from.v && s.line >= from.from && !s.rest, LOAD + lead(from), .2);
  await run(page, .7);
  const log = await lights(page);
  await seg(a); await run(page, .4);
  expect(await look(page), '點第一支之後 0.4 秒').toMatchObject({ seg: a.i, light: 'live', rest: false });
  await seg(b); await run(page, .35);
  expect(await look(page), '點第一支之後 0.75 秒, 第二支之後 0.35 秒').toMatchObject({ seg: b.i, light: 'live', rest: true });
  await until(page, '第二支出聲', s => s.light === 'studio', LOAD + 1);
  expect(await log(), '亮、背光、全暗, 只各換一次').toEqual(['live true', 'studio false']);
});

test('留席唱歌的時候點載得慢的錄音室版: 沒有背光, 幕後的燈亮到出聲才關', async ({ page, isMobile }) => {
  const sings = (g: Seg) => !g.live && !g.fill && intro(g) < .1, r = held.find(r => segs(r).some(g => g.live && !g.fill && g.to > g.from) && segs(r).some(sings));
  test.skip(!r || !!isMobile, '沒有這樣的歌, 或跟版面無關');
  const S = segs(r!), from = S.find(g => g.live && !g.fill && g.to > g.from)!, to = S.find(sings)!, LOAD = 2.5, seg = (g: Seg) => page.evaluate(i => document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.click(), g.i);
  await open(page, r!, { q: `&load=${LOAD * 1000}` });
  await play(page, from.to);
  await until(page, '現場出聲', s => s.light === 'live', LOAD + lead(from, from.to), .2);
  await run(page, DROP + .3);                              // 換成完整 Live, 這時候幕落完了, 可以轉背光
  await seg(from);
  await until(page, '唱歌', s => s.seg === from.i && s.v === from.v && s.line >= from.from && s.light === 'live', LOAD + lead(from), .2);
  await run(page, .7);
  const log = await lights(page);
  await seg(to);
  for (let s = .2; s < LOAD - .1; s += .2) {
    await run(page, .2);
    expect(await look(page), `點下去 ${s.toFixed(1)} 秒, 還沒出聲`).toMatchObject({ seg: to.i, light: 'live', curtain: 'closed', rest: false });
  }
  await until(page, '出聲', s => s.light === 'studio', 1, .02);
  expect(await log(), '亮著直接全關').toEqual(['studio false']);
});

test('現場自己接到 MV 或錄音室版: 現場還聽得到的時候燈一直亮著; 停了還在等影片才轉背光', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關');
  const joins = full.flatMap(r => segs(r).flatMap((g, k, a) => k && !g.live && a[k - 1].live && !a[k - 1].fill ? [{ r, g, a: a[k - 1] }] : [])), j = most(joins, j => j.g.xf ?? 0);
  test.skip(!j, '沒有這樣的歌');
  const { r, g, a } = j!, live = segs(r).filter(g => g.live).map(g => g.v), sound = (s: State) => !!s.v && live.includes(s.v);
  for (const load of [.4, 4]) {                            // 來得及先載好, 兩段疊一點點; 來不及, 現場停了還要等
    const what = `${r.song.id} 第 ${g.i + 1} 格, 載入 ${load} 秒`;
    await open(page, r, { q: `&load=${load * 1000}` });
    await play(page, a.to);
    await until(page, `${what}: 幕落完`, s => s.curtain === 'open', load + lead(a, a.to) + DROP + 1, .2);
    await goto(page, a.to);
    await until(page, `${what}: 前一段的最後一句`, s => s.seg === a.i && s.line === a.to && sound(s) && s.light === 'live' && !s.rest, load + lead(a, a.to));
    const log = await lights(page); let left = 0, wait = 0;
    for (let s = 0; ; s += .02) {
      const now = await look(page), on = await page.evaluate(live => (window as any).__flpMock.probe().some((p: any) => p.on && p.vol > 0 && live.includes(p.v)), live);
      if (now.light === 'studio') break;
      expect(s, `${what}: 一直沒換過去`).toBeLessThan(long(a) + load + 5);
      if (on) { left = s; expect(now, `${what}: 現場還聽得到`).toMatchObject({ light: 'live', rest: false }); } else wait = s - left;
      await run(page, .02);
    }
    expect(await log(), `${what}: 現場停了 ${wait.toFixed(2)} 秒才出聲`).toEqual(load > 1 ? ['live true', 'studio false'] : ['studio false']);
  }
});

test('MV、錄音室版的前奏間奏, 還有留席: 舞台不轉背光', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關');
  const r = full.find(r => segs(r).some((g, k, a) => k && g.fill && !g.live && long(g) >= LONG && a.slice(0, k).some(x => x.live)));
  if (r) {
    const S = segs(r), g = S.find((g, k) => k && g.fill && !g.live && long(g) >= LONG && S.slice(0, k).some(x => x.live))!, a = S.find(x => x.live && !x.fill)!;
    await open(page, r);
    await play(page, a.to);
    await until(page, '幕落完', s => s.curtain === 'open', lead(a, a.to) + DROP + 1);
    const log = await turns(page);
    await goto(page, g.from - 1);
    await until(page, '不是現場的間奏、尾奏', s => s.seg === g.i && s.light === 'studio', 60, .1);
    await run(page, Math.min(long(g) - 1, 5));
    expect(await look(page)).toMatchObject({ rest: false, light: 'studio' });
    expect(await log()).toEqual([]);
  }
  test.skip(!keep, '沒有留席的歌');
  const live = sung(keep!).filter(g => g.live).sort((a, b) => intro(b) - intro(a))[0];
  await open(page, keep!);
  await expect(page.locator('.hl-back')).toHaveCount(0);
  await play(page, live.from);
  const log = await turns(page);
  await until(page, '留席的現場', s => s.light === 'live', lead(live));
  await run(page, 5);
  expect(await log()).toEqual([]);
});

/** 28 種人各坐三個座位、三種快慢, 揮到 cut 秒放下: 每 0.05 秒的臂彎、手腕 (x 往外, y 往下, 從脖子根算) 和身體、頭挪了幾格 */
const lifes = (cut: number, len: number) => ARMS.flatMap((K, who) => [70, 100, 140].flatMap(tempo => [who, who + 31, who + 62].map(seat => {
  const a = newArm(0), at: { t: number; up: boolean; S: number[]; E: number[]; W: number[]; body: number; head: number }[] = [];
  for (let k = 1; k * .05 < len; k++) { const t = k * .05, up = t < cut; move(a, .05, up, true); if (!up && atRest(a)) break; const { q, body, head } = lookOf(a, who, seat, t * tempo / 60, tempo, t), [S, E, W] = joints(K, q); at.push({ t, up, S: [...S], E: [...E], W: [W[0] + body[0] * K.s, W[1]], body: body[0] * K.s, head: (body[0] + head[0]) * K.s }); }
  return { what: `${who} 號第 ${seat} 個座位 ${waveOf(who, seat, tempo)} (一分鐘 ${tempo} 拍)`, kind: waveOf(who, seat, tempo), at };
})));
test('放下手: 手肘先掉, 手還留在頭旁邊, 大約 .4 秒才收到肩膀, 一秒多垂好; 不甩下來, 也不往外伸', () => {
  const got: string[] = [];
  for (const cut of [2.8, 3.1, 3.4]) for (const { what, at } of lifes(cut, 6)) {
    const k = at.findIndex(p => !p.up), top = at[k - 1], fall = at.slice(k), end = fall.at(-1)!, when = (ok: (p: typeof top) => boolean) => fall.find(ok)!.t - top.t, half = (j: 'E' | 'W') => when(p => p[j][1] >= (top[j][1] + end[j][1]) / 2);
    const near = (name: string, v: number, lo: number, hi: number) => { if (v < lo - 1e-6 || v > hi + 1e-6) got.push(`${what} ${name} ${v.toFixed(2)}, 要 ${lo}–${hi}`); };
    near('幾秒到肩膀', when(p => p.W[1] >= 5), .35, .6); near('幾秒垂好', end.t - top.t, .95, 1.45);
    near('手比手肘晚幾秒掉到一半', half('W') - half('E'), .05, .2);
    near('比揮的時候多往外伸幾格', Math.max(...fall.map(p => p.W[0])) - Math.max(...at.filter(p => p.up && p.t > .9).map(p => p.W[0])), -99, 0);
    near('一步最多幾格', Math.max(...fall.map((p, i) => Math.hypot(p.W[0] - (fall[i - 1] ?? top).W[0], p.W[1] - (fall[i - 1] ?? top).W[1]))), 0, 6);
  }
  expect(got.slice(0, 20)).toEqual([]);
});
test('小幅度揮的人: 看得到手肘, 前臂不是直接從肩膀長出來; 身體跟著靠過去一格, 頭晚一點', () => {
  const flick = lifes(9, 9).filter(p => p.kind === 'flick'), got: string[] = []; expect(flick.length).toBeGreaterThan(20);
  for (const { what, at } of flick) {
    const on = at.filter(p => p.t > 1.2), span = (f: (p: (typeof on)[number]) => number) => Math.max(...on.map(f)) - Math.min(...on.map(f));
    const arm = Math.min(...on.map(p => Math.hypot(p.E[0] - p.S[0], p.E[1] - p.S[1]))); if (arm < 9.5) got.push(`${what} 肩到手肘只看得到 ${arm.toFixed(1)} 格`);
    if (span(p => p.W[0]) < 2 || span(p => p.W[0]) > 5) got.push(`${what} 手左右 ${span(p => p.W[0])} 格`);
    if (span(p => p.body) !== 1 || span(p => p.head) !== 1) got.push(`${what} 身體動 ${span(p => p.body)} 格、頭動 ${span(p => p.head)} 格`);
    const turns = (f: (p: (typeof on)[number]) => number) => on.flatMap((p, i) => i && f(p) !== f(on[i - 1]) ? [p.t] : []), late = turns(p => p.body).filter(t => t < 8).map(t => turns(p => p.head).find(h => h >= t)! - t); if (late.some(v => !(v >= .05 && v < .6))) got.push(`${what} 頭比身體晚 ${late.map(v => v.toFixed(2))} 秒`);
  }
  expect(got.slice(0, 20)).toEqual([]);
});
test('被燈照到的人: 黑頭髮、黑衣服、黑袖子都比後面的牆亮一點, 還是黑的', async () => {
  const WALL = 32.5, luma = (r: number, g: number, b: number) => .2126 * r + .7152 * g + .0722 * b, mid = (a: number[]) => a.sort((a, b) => a - b)[a.length >> 1];      // 牆在頭那個高度是 #221e36
  const { data: d, info: { width: w, height: h } } = await sharp('public/img/hall/play/crowd-hot.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true }), out = new Uint32Array(ARM_W * ARM_H), pose: Pose = [1, 115, 54, 174, 96, 6];
  expect([w, h]).toEqual([6 * 112, PEOPLE.length * 36]);      // 三種側光, 各一張身體、一張頭; 圖是轉過來存的, 橫的是由上往下
  const cell = (who: number, c: number, to: number) => { const a: number[] = []; for (let y = who * 36; y < who * 36 + 36; y++) for (let x = c * 112; x < c * 112 + to; x++) { const k = (y * w + x) * 4; if (d[k + 3]) a.push(luma(d[k], d[k + 1], d[k + 2])); } return mid(a); };
  const all = PEOPLE.map((_, who) => { drawArm(who, pose, 0, ['hot'], [out]); return { who, head: cell(who, 3, 112), body: cell(who, 2, 62), arm: mid(Array.from(out).filter(v => v).map(v => luma(v & 255, v >> 8 & 255, v >> 16 & 255))) }; });
  expect(all.filter(p => Math.min(p.head, p.body, p.arm) < WALL + 9)).toEqual([]);
  const black = all.filter(p => p.body < 60); expect(black.length, '穿黑衣服的').toBeGreaterThanOrEqual(3); expect(Math.max(...black.map(p => p.body)), '還是黑的').toBeLessThan(55);
});
test('真的頁面上, 舉手和放手都看得到過程, 不是一下子換一張圖', async ({ page }) => {
  const r = early ?? full[0], wide = page.viewportSize()!.width, all = lasting(r), { l, g } = all.filter(front(r, wide)).find(q => q.s < 5)!, far = all.find(q => Math.abs(q.l - l) > 3)!.l;
  await open(page, r); await play(page, g.from); await until(page, '現場', s => s.light === 'live', 40);
  await goto(page, far); await until(page, '別的句子', s => s.seat === far, 40); await run(page, 3); await rest(page, l);
  await goto(page, l); await until(page, `唱到第 ${l + 1} 句`, s => s.seat === l, 40);
  const up = (await watch(page, .8)).map(f => f.top); await goto(page, far); await until(page, '換人', s => s.seat !== l, 40);
  const down = (await watch(page, 1.5)).map(f => f.top), head = PEOPLE[castOf(r.song.id, r.seats.length)[l]][3], top = Math.max(...up);      // 手低過頭以後, 變了的格子裡最高的可能是頭 (換重心), 看不出手在哪
  expect(new Set(up.filter(v => v < top - 3)).size, `舉起來: ${up}`).toBeGreaterThanOrEqual(3);
  expect(down.filter(v => v > head + 3).length, `手比頭高幾格: ${down}`).toBeGreaterThanOrEqual(6); expect(down.at(-1), `放到底: ${down}`).toBeLessThanOrEqual(head + 1);
});
test('暫停很久以後滑鼠移開: 手一樣慢慢放下來, 不是一格就不見', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '手機沒有指到');
  const r = early ?? full[0], all = lasting(r), now = all.filter(front(r))[0], i = r.seats.findIndex((s, i) => s === 'live' && Math.abs(i - now.l) > 3 && Math.abs(i - now.l) < 20), head = PEOPLE[castOf(r.song.id, r.seats.length)[i]][3];
  await open(page, r); await play(page, now.g.from); await until(page, '現場', s => s.light === 'live', 40); await goto(page, now.l); await until(page, '唱最久的那一句', s => s.seat === now.l, 40); await run(page, 3);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click()); await run(page, 1); await rest(page, i);
  await seats(page).nth(i).focus(); await run(page, .1); await art(page); await run(page, 9);      // 7 秒沒有新的事 (指到才抓的圖也到了) 就不畫了
  expect(await page.evaluate(() => (window as any).__hand().top), '舉著').toBeGreaterThan(84);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur()); const down = (await watch(page, 1.5)).map(f => f.top);
  expect(new Set(down).size, `經過幾個高度: ${down}`).toBeGreaterThanOrEqual(6); expect(down.at(-1), `放到底: ${down}`).toBeLessThanOrEqual(head + 1);
});
test('唱到的那個人: 身體、手臂、頭三層照順序疊好, 跟算出來的一格都不差', async ({ page }) => {
  const r = early ?? full[0], wide = page.viewportSize()!.width, cast = castOf(r.song.id, r.seats.length), list = lasting(r).filter(front(r, wide)), pick = [1, -1].flatMap(s => list.filter(q => ARMS[cast[q.l]].s === s).slice(0, 2));
  const { data: d, info: { width: w } } = await sharp('public/img/hall/play/crowd-hot.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true }), tempo = JSON.parse(readFileSync('data/live_beats.json', 'utf8')).songs[r.song.id]?.tempo ?? 98, arm = new Uint32Array(ARM_W * ARM_H), TALL = 62;      // TALL 椅背以上
  await open(page, r, { still: true }); await play(page, pick[0].g.from); await until(page, '現場', s => s.light === 'live', 40);      // 減少動態: 手停在自然的位置, 是哪個姿勢算得出來
  for (const { l } of pick) {
    await goto(page, l); await until(page, `唱到第 ${l + 1} 句`, s => s.seat === l, 40); await run(page, .5);
    const { x, foot, W } = await page.evaluate(l => { const b = document.querySelectorAll<HTMLElement>('.hl-seats > button')[l]; return { x: b.offsetLeft + 1, foot: b.offsetTop + b.offsetHeight, W: document.querySelector<HTMLCanvasElement>('.hl-crowd')!.width }; }, l);
    const seen = await page.evaluate(([x, y, w, h]) => [...document.querySelector<HTMLCanvasElement>('.hl-crowd')!.getContext('2d')!.getImageData(x, y, w, h).data], [x + 12 - ARM_X, foot - 112, ARM_W, TALL]);
    const mid = x + 12 - W / 2, side = mid < -170 ? 0 : mid > 170 ? 2 : 1, { q, body, head } = lookOf(newArm(0, 1), cast[l], l, 0, tempo, 0), want: number[][] = []; drawArm(cast[l], q, [.7, 0, -.7][side], ['hot'], [arm]);
    const put = (to: number, c: number[]) => { if (c[3]) want[to] = c; }, layer = (part: number, dx: number, dy: number) => { for (let v = 0; v < 36; v++) for (let u = 0; u < 66; u++) { const X = v + ARM_X - 18 + dx, Y = u + dy, k = ((cast[l] * 36 + v) * w + (side * 2 + part) * 112 + u) * 4; if (Y >= 0 && Y < TALL) put(Y * ARM_W + X, [...d.subarray(k, k + 4)]); } };
    layer(0, body[0], body[1]); arm.forEach((v, k) => { const to = k + body[0] + body[1] * ARM_W; if (to < ARM_W * TALL) put(to, [v & 255, v >> 8 & 255, v >> 16 & 255, v >>> 24]); }); layer(1, body[0] + head[0], body[1] + head[1]);
    const bad = want.flatMap((c, k) => Math.max(...[0, 1, 2].map(j => Math.abs(seen[k * 4 + j] - c[j]))) > 1 ? [`${k % ARM_W},${Math.floor(k / ARM_W)}`] : []);
    expect(want.filter(c => c).length, `第 ${l + 1} 句的人有多大`).toBeGreaterThan(400); expect(bad.length, `第 ${l + 1} 句的人 (${cast[l]} 號) 跟算出來的不一樣的格子: ${bad.slice(0, 12).join(' ')}`).toBe(0);
  }
});
/** 某個座位椅背以上的畫面 (38 × 60, 身體中線在第 19 格) 每一格多亮 */
const lit = (page: Page, i: number) => page.evaluate(i => { const b = document.querySelectorAll<HTMLElement>('.hl-seats > button')[i], d = document.querySelector<HTMLCanvasElement>('.hl-crowd')!.getContext('2d')!.getImageData(b.offsetLeft - 6, b.offsetTop + b.offsetHeight - 112, 38, 60).data; return Array.from({ length: d.length / 4 }, (_, k) => .2126 * d[k * 4] + .7152 * d[k * 4 + 1] + .0722 * d[k * 4 + 2]); }, i);
test('影片照著觀眾席的時候指過再移開: 手放下來的一路上都照得到影片的光, 也沒有多一隻手', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '手機沒有指到');
  const r = most(held.filter(r => r.seats.includes('live')), others)!, g = sung(r).filter(g => !g.live).sort((a, b) => b.end - b.start - a.end + a.start)[0], cast = castOf(r.song.id, r.seats.length), tempo = JSON.parse(readFileSync('data/live_beats.json', 'utf8')).songs[r.song.id]?.tempo ?? 98;
  await open(page, r); await play(page, sung(r).find(g => g.live)!.from); await until(page, '現場', s => s.light === 'live', 40); await run(page, 2);
  await goto(page, g.from); await until(page, '不是現場', s => s.light === 'studio' && s.line === g.from, 40); await run(page, 2);
  // 影片的光正中間最亮: 挑第一排站著的、離中間最近的淺色衣服, 左右擺的人 (手一直在頭上面)
  const mid = page.viewportSize()!.width / 2, at = await seats(page).evaluateAll((a: HTMLElement[]) => a.map(b => [b.offsetLeft + 12, b.offsetTop + b.offsetHeight])), pick = (a: number[], x0: number, x1: number, y0: number) => a.filter((_, k) => k % 38 >= x0 && k % 38 < x1 && k >= y0 * 38), mean = (a: number[]) => pick(a, 11, 27, 40).reduce((s, v) => s + v, 0) / (16 * 20);
  const near = at.map(([x, y], i) => ({ i, y, d: Math.abs(x - mid) })).filter(p => r.seats[p.i] === 'live' && p.i !== g.from && p.y === at[0][1] && waveOf(cast[p.i], p.i, tempo) === 'sway').sort((a, b) => a.d - b.d).slice(0, 5), all = await Promise.all(near.map(async p => ({ i: p.i, still: await lit(page, p.i) }))), { i, still } = most(all, p => mean(p.still))!, side = ARMS[cast[i]].s > 0 ? [28, 31] : [7, 10];
  await seats(page).nth(i).focus(); await run(page, 1); const high = await lit(page, i), was = pick(still, side[0], side[1], 46), now = pick(high, side[0], side[1], 46);
  expect(was.filter((v, k) => v - now[k] > 12).length, `手舉起來, 原本垂在旁邊的那隻手就不在了 (第 ${i + 1} 個座位, ${was.length} 格裡)`).toBeGreaterThan(was.length / 2);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur()); const seen: number[] = [], hand: number[] = [], out = new Uint32Array(ARM_W * ARM_H); for (let k = 0; k < 30; k++) { await run(page, .05); const a = await lit(page, i); seen.push(mean(a) / mean(still)); if (k < 3) hand.push(Math.max(...a.slice(0, 38 * (109 - PEOPLE[cast[i]][3])))); }      // 頭頂以上只有舉著的手
  drawArm(cast[i], [1, 131, 63, 174, 92, 6], 0, ['dim'], [out]); const dim = Math.max(...Array.from(out, v => .2126 * (v & 255) + .7152 * (v >> 8 & 255) + .0722 * (v >> 16 & 255)));
  expect(Math.max(...hand), '剛開始放下的手也照得到影片的光').toBeGreaterThan(dim * 1.2);
  expect(Math.min(...seen), `放下來的時候是站著的幾成亮: ${seen.map(v => v.toFixed(2))}`).toBeGreaterThan(.88); expect(Math.abs(seen.at(-1)! - 1), '放好了跟原本一樣亮').toBeLessThan(.05);
});

test('揮手的程式抓不到: 沒有人舉手, 唱到的那個人還是會亮起來', async ({ page }) => {
  const r = early ?? full[0], all = lasting(r), { l, g } = all.filter(front(r, page.viewportSize()!.width))[0], far = all.find(q => Math.abs(q.l - l) > 3)!.l, mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  await open(page, r, { broken: /\/_astro\/hallWave\.[^/]*\.js/ }); await expect(seats(page)).toHaveCount(r.seats.length); await play(page, g.from); await until(page, '現場', s => s.light === 'live', 40); await goto(page, far); await until(page, '別的句子', s => s.seat === far, 40); await run(page, 3);
  const was = mean(await lit(page, l)); await goto(page, l); await until(page, `唱到第 ${l + 1} 句`, s => s.seat === l, 40); await run(page, .5);
  expect(mean(await lit(page, l)) / was, '亮了幾倍').toBeGreaterThan(1.1);
});

test('廳的程式比播放晚到: 一到就跟上正在播的那一段, 不用等換段', async ({ page }) => {
  const late: Route[] = [];
  for (const r of [early ?? full[0], keep].filter(r => !!r)) {
    const g = sung(r).find(g => g.live && g.cues.length)!;
    late.length = 0; await open(page, r, { late }); await expect(seats(page), '廳還沒到').toHaveCount(0);
    await page.evaluate(i => document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.click(), g.i);
    await until(page, `${r.song.id} 第 ${g.i + 1} 格唱第一句`, s => s.v === g.v && s.line === g.from, 3 + lead(g), .2);
    await page.evaluate(() => { const w = window as any; w.__again = []; document.querySelector('[data-flp]')!.addEventListener('flp:seg', e => w.__again.push((e as CustomEvent).detail.seg)); });
    await expect.poll(() => late.length).toBeGreaterThan(0); await late[0].continue(); await expect(seats(page)).toHaveCount(r.seats.length);
    await run(page, .5); await expect(page.locator('.hall')).toHaveAttribute('data-on', ''); await art(page);
    await until(page, `${r.song.id} 燈和幕跟上, 唱到的座位亮起來`, s => s.light === 'live' && s.curtain === (r.complete ? 'open' : 'closed') && s.seat === s.line, 6);
    expect((await look(page)).seg, `${r.song.id} 還在同一段`).toBe(g.i);
    expect(await page.evaluate(() => (window as any).__again), '補講的話只有廳聽到, 頁面上其他的 (票根) 不會再聽一次').toEqual([]);
  }
});

test('減少動態: 幕直接打開, 換燈不漸變, 觀眾站好不晃', async ({ page }) => {
  const r = early ?? full[0], g = sung(r).filter(g => g.live).sort((a, b) => (b.cues[1]?.[1] ?? b.end) - b.cues[0][1] - (a.cues[1]?.[1] ?? a.end) + a.cues[0][1])[0];      // 第一句最長的那一段: 中間不換句, 才看得出有沒有人在晃
  await open(page, r, { still: true });
  await play(page, g.from);
  await until(page, '現場', s => s.curtain !== 'closed' && s.line === g.from, 8);
  expect(once((await notes(page)).map(x => x.curtain))).toEqual(['closed', 'open']);
  for (const s of ['.hl-live', '.hl-back', '.hl-lit', '.hl-rig.on']) expect(await page.locator(s).first().evaluate(e => getComputedStyle(e).transitionDuration), s).toBe('0s');
  await run(page, .3);
  const a = await cells(page);
  await run(page, 1);
  if ((await look(page)).line === g.from) expect(await cells(page)).toEqual(a);
});

test('沒有東西在動就不畫: 暫停以後、廳捲出畫面、切走分頁; 回來再補畫', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關, 桌機測一次');
  await open(page, early ?? full[0]);
  await play(page);
  await run(page, 4);
  await page.evaluate(() => {
    const w = window as any, P = CanvasRenderingContext2D.prototype as any; w.__drawn = 0;
    for (const k of ['drawImage', 'putImageData', 'clearRect']) { const f = P[k]; P[k] = function (...a: unknown[]) { if (/hl-(crowd|cloth)/.test(this.canvas.className)) w.__drawn++; return f.apply(this, a); }; }      // 頁首的星空不算
    document.body.append(Object.assign(document.createElement('div'), { style: 'height: 3000px' }));
  });
  const drawn = async (s: number) => { const n = () => page.evaluate(() => (window as any).__drawn as number), a = await n(); await run(page, s); return await n() - a; };
  const scroll = (top: number) => page.evaluate(top => scrollTo({ top, behavior: 'instant' }), top);
  expect(await drawn(.5), '在播的時候要畫').toBeGreaterThan(0);
  await scroll(1e5); await expect.poll(() => drawn(1.5), '捲出畫面').toBe(0);
  await scroll(0); await expect.poll(() => drawn(.5), '捲回來').toBeGreaterThan(0);
  await hide(page, true); expect(await drawn(1.5), '切走分頁').toBe(0);
  await hide(page, false); expect(await drawn(.5), '切回來').toBeGreaterThan(0);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click());
  await run(page, 7.5); expect(await drawn(1.5), '暫停').toBe(0);
  await page.evaluate(() => document.querySelector<HTMLElement>('[data-play]')!.click());
  await run(page, .5); expect(await drawn(.5), '繼續').toBeGreaterThan(0);
});

test('時間一秒才寫一次: 每一拍都重寫一樣的字, 整首歌都在重算樣式', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '跟版面無關, 桌機測一次');
  await open(page, early ?? full[0]);
  await play(page);
  await run(page, 1);
  const now = page.locator('[data-now]'), from = await now.textContent();
  await now.evaluate(e => { const w = window as any; w.__wrote = 0; new MutationObserver(list => { w.__wrote += list.length; }).observe(e, { childList: true, characterData: true, subtree: true }); });
  await run(page, 5);
  expect(await now.textContent()).not.toBe(from);
  expect(await page.evaluate(() => (window as any).__wrote as number), '5 秒裡寫了幾次').toBeLessThanOrEqual(6);
});

/* ---------- 版面 ---------- */
/** 影片框每 8px 掃一點, 最上面的要是影片框自己的東西; 點不到的 (pointer-events: none) 也算。回傳蓋在上面的 */
async function over(page: Page) {
  const out = new Set<string>(), narrow = page.viewportSize()!.width < 761, y = await page.evaluate(() => scrollY);
  for (const end of [false, true]) {
    await page.evaluate(end => {
      const r = document.querySelector('.flp-stage')!.getBoundingClientRect(), head = document.querySelector('.sh-hd')!.getBoundingClientRect().bottom;
      scrollTo({ top: scrollY + (end ? r.bottom - innerHeight + 8 : r.top - head - 8), behavior: 'instant' });
    }, end);
    // 手機左下角的鈕看到底下是影片才滑開: 等它整段滑完 (滑到一半就已經離開影片, 可是還沒全透明)
    if (narrow) await expect.poll(() => page.evaluate(() => { const pill = document.querySelector('.sh-cli-pill--phone'), a = pill?.getBoundingClientRect(), b = document.querySelector('.flp-stage')!.getBoundingClientRect(); return !a?.width || !pill!.getAnimations().length && (getComputedStyle(pill!).opacity === '0' || a.top >= b.bottom || a.bottom <= b.top); }), '手機左下角的鈕讓開影片').toBe(true);
    for (const s of await page.evaluate(() => {
      const cli = document.querySelector('.sh-cli'), pill = cli?.querySelector('.sh-cli-pill--phone'), away = !!pill && getComputedStyle(cli!).pointerEvents === 'none' && getComputedStyle(pill).opacity === '0';      // 滑開了: 看不到也點不到
      const css = Object.assign(document.createElement('style'), { textContent: '*, ::before, ::after { pointer-events: auto !important; transition: none !important; }' }); document.head.append(css);
      const stage = document.querySelector('.flp-stage')!, r = stage.getBoundingClientRect(), head = document.querySelector('.sh-hd')!.getBoundingClientRect().bottom, out: string[] = []; let n = 0;
      for (let y = Math.max(r.top, head) + 1; y < Math.min(r.bottom, innerHeight); y += 8) for (let x = r.left + 1; x < r.right; x += 8) { const e = document.elementFromPoint(x, y); n++; if (e && !stage.contains(e) && !(away && cli!.contains(e))) out.push(e.className || e.tagName); }
      css.remove(); return n > 500 ? out : [...out, `只掃到 ${n} 點`];
    })) out.add(s);
  }
  await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y);
  return [...out];
}
for (const [width, height] of [[1638, 768], [820, 1180], [390, 844]]) test(`影片上面沒有別的東西: 開演前、落幕、現場、不是現場、指到座位、播完 (${width}×${height})`, async ({ page, isMobile }) => {
  test.skip((width < 761) !== !!isMobile, '電腦的大小用桌機測, 手機的用手機測');
  await page.setViewportSize({ width, height });
  const r = mixed ?? full[0], g = sung(r), live = g.find(x => x.live)!, other = g.find(x => !x.live);
  await open(page, r, { q: '&speed=4' });
  expect(await over(page), '開演前').toEqual([]);
  await play(page, live.from);
  await until(page, '落幕', s => s.curtain === 'falling');
  expect(await over(page), '落幕').toEqual([]);
  await run(page, DROP);
  await seats(page).first().focus();
  await expect(tip(page)).toBeVisible();
  expect(await over(page), '現場, 浮出一句').toEqual([]);
  if (other) { await goto(page, other.from); await until(page, '不是現場', s => s.light === 'studio'); expect(await over(page), '不是現場').toEqual([]); }
  await goto(page, r.seats.length - 1);
  await until(page, '播完', s => s.seg < 0, 30, .5);
  expect(await over(page), '播完').toEqual([]);
});

const frames = (page: Page) => page.evaluate(() => {
  const box = (s: string) => { const e = document.querySelector(s)!, { left, right, top, bottom } = e.getBoundingClientRect(); return getComputedStyle(e).display === 'none' ? null : { left, right, top, bottom }; }, doc = document.documentElement;
  scrollTo(300, scrollY); const moved = scrollX; scrollTo(0, scrollY);
  return { video: box('.flp-stage')!, left: box('.hl-pane.l'), right: box('.hl-pane.r')!, list: box('.flp-list'), lyrics: box('.flp-lyr')!, open: box('.hl-open')!, seats: box('.hl-seats')!, ctl: box('.flp-ctl')!, aux: box('.flp-aux')!, track: box('.flp-track')!,
    head: document.querySelector('.sh-hd')!.getBoundingClientRect().bottom, moved, bar: innerHeight - doc.clientHeight, w: innerWidth, room: doc.clientWidth };
});
type Box = { left: number; right: number; top: number; bottom: number };
/** 三面 (兩面、手機是由上往下) 螢幕有沒有排整齊; 回傳不對的地方 */
function tidy({ video: v, left: l, right: r, list, lyrics, open, seats, ctl, aux, track, moved, bar, w }: Awaited<ReturnType<typeof frames>>) {
  const bad: string[] = [], same = (a: number, b: number, what: string) => { if (Math.abs(a - b) > .6) bad.push(`${what} ${a.toFixed(1)} / ${b.toFixed(1)}`); }, least = (a: number, b: number, what: string) => { if (a < b - .1) bad.push(`${what} ${a.toFixed(1)}, 至少要 ${b}`); };
  const inside = (a: Box, b: Box, what: string) => { if (a.left < b.left + 2 || a.right > b.right - 2 || a.top < b.top + 2 || a.bottom > b.bottom - 2) bad.push(`${what}超出框`); };
  if (moved) bad.push(`可以左右捲 ${moved}`);
  if (bar) bad.push('下面多了一條左右的捲軸');
  inside(lyrics, r, '歌詞');
  if (w > 760) {
    for (const [p, what] of [[l, '清單'], [r, '歌詞']] as const) if (p) { same(p.top, v.top, `${what}和影片的上緣`); same(p.bottom, v.bottom, `${what}和影片的下緣`); }
    same(r.left - v.right, 16, '影片和歌詞的間隔');
    if (l && list) { same(v.left - l.right, 16, '清單和影片的間隔'); same(l.right - l.left, r.right - r.left, '兩側一樣寬'); same((l.left + r.right) / 2, (open.left + open.right) / 2, '三面在舞台正中間'); inside(list, l, '清單'); }
    if (!!l !== w > 1023) bad.push(`${w} 寬${l ? '不該有' : '沒有'}清單`);
    least(v.top - open.top, 40, '螢幕離舞台上緣');
    least(open.bottom - TALL - (v.bottom + 4), 10, '螢幕離樂手的頭');
    least(ctl.top, open.bottom, '控制列在舞台前緣'); least(seats.top, ctl.bottom, '控制列不碰到觀眾席');
    same(ctl.top, aux.top, '按鈕和音量在同一列'); same((ctl.left + aux.right) / 2, (open.left + open.right) / 2, '控制列在正中間'); least(aux.left - ctl.right, 6, '按鈕和音量不重疊');
  } else {
    same(r.left, v.left, '歌詞和影片的左邊'); same(r.right, v.right, '歌詞和影片的右邊'); same(ctl.left, v.left, '控制列和影片的左邊'); same(aux.right, v.right, '控制列和影片的右邊');
    least(ctl.top - v.bottom, 8, '控制列在影片下面'); least(r.top - aux.bottom, 8, '歌詞在控制列下面'); least(open.bottom - TALL - r.bottom, 0, '樂手在歌詞下面');
  }
  least(track.top, seats.bottom, '時間軸在觀眾席下面');
  return bad;
}
test('各種寬度: 螢幕上下切齊、間隔一樣、離舞台上緣和樂手的頭都有空, 頁面不左右捲 (捲軸佔寬度的瀏覽器也是)', async ({ playwright, baseURL, isMobile }) => {
  test.skip(!!isMobile, '寬度自己設');
  const b = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  for (const [r, when] of [[most(all, r => r.seats.length)!, [false, true]], [most(all, r => -r.seats.length)!, [true]]] as const) {
    const page = await b.newPage({ baseURL, viewport: { width: 1440, height: 900 } });
    await open(page, r);
    for (const on of when) {
      if (on) await play(page, 0);
      for (const [width, height] of [[320, 640], [360, 740], [390, 844], [440, 900], [441, 900], [600, 900], [760, 900], [761, 900], [768, 1024], [820, 1180], [1023, 800], [1024, 768], [1180, 800], [1280, 720], [1366, 657], [1440, 900], [1638, 768], [1920, 1080], [2560, 1440]]) {
        await size(page, width, height);
        const f = await frames(page);
        expect(tidy(f), `${r.song.id} ${width}×${height} ${on ? '播放中' : '開演前'}`).toEqual([]);
        expect(await seats(page).evaluateAll((a, w) => a.filter(b => { const q = b.getBoundingClientRect(); return q.left < -.1 || q.right > w + .1; }).length, f.room), `${width} 超出畫面的座位`).toBe(0);
      }
    }
    await page.close();
  }
  await b.close();
});

for (const [width, height] of [[1638, 768], [1440, 900], [1280, 740], [1366, 657], [1920, 1080], [1024, 768], [820, 1180]]) test(`第一個畫面看得到整個舞台和控制列, 按播放之後看得到第一排觀眾的頭 (${width}×${height})`, async ({ page, isMobile }) => {
  test.skip(!!isMobile, '電腦的大小');
  await page.setViewportSize({ width, height });
  for (const r of new Set([most(all, r => r.seats.length)!, most(all, r => -r.seats.length)!, late ?? full[0]])) {
    await open(page, r, { still: true });                   // 減少動態: 捲動直接到定位
    const a = await frames(page), low = height < 720, front = () => page.evaluate(() => innerHeight - Math.min(...[...document.querySelectorAll('.hl-seats > button:not([data-seat="none"])')].map(b => b.getBoundingClientRect().top)));
    expect(a.open.top, '舞台的上緣').toBeGreaterThanOrEqual(a.head);
    if (!low) expect(a.aux.bottom, '控制列').toBeLessThanOrEqual(height);
    await play(page, 0);
    const z = await frames(page);
    expect(z.aux.bottom, '按播放之後的控制列').toBeLessThanOrEqual(height);
    expect(z.video.top - z.head, '按播放之後, 螢幕不被頁首蓋住').toBeGreaterThanOrEqual(8);
    if (low) continue;
    expect(z.open.top, '按播放之後, 舞台的上緣').toBeGreaterThanOrEqual(z.head - .5);
    if (height >= 800) expect(await front(), `${r.song.id} 坐著的第一排露出多少`).toBeGreaterThanOrEqual(12);      // 坐著矮一截: 比 800 矮的視窗, 開頭不是現場的歌要等大家站起來才看得到頭
    await play(page, sung(r).find(g => g.live)!.from);
    await until(page, '現場', s => s.light === 'live');
    await run(page, .5);
    expect(await front(), `${r.song.id} 站起來的第一排露出多少`).toBeGreaterThanOrEqual(12);
  }
});

// 頁首收成一行以後又寬又矮: 星空的格子要是方的, 不然星星會被壓成一條一條的橫線
test('頁首那一行的星星是方的', async ({ page, isMobile }) => {
  for (const [width, height] of isMobile ? [[320, 568], [390, 844], [430, 932], [600, 900]] : [[820, 1180], [1024, 768], [1638, 768], [2560, 1440]]) {
    await page.setViewportSize({ width, height });
    await open(page, all[0], { still: true });
    const sky = page.locator('.sh-hero-bg canvas');
    await expect(sky).toHaveCount(1);
    const wide = await sky.evaluate((c: HTMLCanvasElement) => { const b = c.getBoundingClientRect(); return (b.width / c.width) / (b.height / c.height); });
    expect(Math.abs(wide - 1), `${width} 寬: 一格的寬是高的 ${wide.toFixed(2)} 倍`).toBeLessThan(.15);
  }
});

// 按了播放, 右邊那一面的歌名收起來, 頁面往下捲 40 露出第一排觀眾的頭: 歌名看指令列, 兩個角落要讓開
const WIDE = [[820, 1180], [861, 900], [1024, 1100], [1024, 768], [1180, 800], [1280, 720], [1366, 768], [1440, 789], [1536, 864], [1680, 1050], [1920, 1080]];
/** 兩個角落的框 (看得到的時候) 碰到指令列的哪些字、哪些按鈕; 還有被別的東西蓋住的按鈕 */
const crowded = (page: Page) => page.evaluate(() => {
  const corner = [...document.querySelectorAll('.sh-corner > a')].map(e => e.getBoundingClientRect()).filter(r => r.bottom > 0), bad: string[] = [];
  const meet = (r: DOMRect) => corner.some(c => r.width && r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top), hero = document.querySelector('.sh-hero-inner')!;
  const words = document.createTreeWalker(hero, NodeFilter.SHOW_TEXT);
  for (let n; (n = words.nextNode());) { if (!n.nodeValue!.trim() || n.parentElement!.closest('.sh-title, .sh-desc')) continue; const g = document.createRange(); g.selectNodeContents(n); if ([...g.getClientRects()].some(meet)) bad.push(n.nodeValue!.trim()); }
  for (const e of hero.querySelectorAll('a, button')) { const r = e.getBoundingClientRect(); if (r.width && r.top >= 0 && (meet(r) || !e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))) bad.push(`按鈕 ${e.textContent!.trim()}`); }
  return bad;
});
for (const [width, height] of [...WIDE, [390, 844], [360, 740]]) test(`播放中: 捲到第一排觀眾的頭, 指令列的字看得到、按鈕按得到, 游標移到最上面也一樣 (${width}×${height})`, async ({ page, isMobile }) => {
  test.skip((width < 761) !== !!isMobile, '電腦的大小用桌機測, 手機的用手機測');
  test.setTimeout(120_000);
  for (const r of [full[0], keep].filter(r => !!r)) {
    const at = `${r.href} ${width}×${height}`;
    await page.setViewportSize({ width, height });
    await open(page, r);
    await page.mouse.move(width / 2, 400);
    await run(page, 1);
    // 第一排觀眾的頭: 觀眾席的下緣進到畫面裡, 舞台的上緣最多捲到 56
    const want = isMobile || width <= 860 ? null : await page.evaluate(() => { const q = (s: string) => document.querySelector(s)!.getBoundingClientRect(); return Math.max(0, Math.min(q('.hl-seats').bottom - innerHeight, q('.hl-bg').top - 56), Math.min(q('.flp-ctl').bottom + 8 - innerHeight, q('.flp-stage').top - 68)); });
    await play(page, sung(r).find(g => g.live)!.from);
    await page.waitForTimeout(600);                         // 按播放之後那一下捲動 (真的時間)
    await run(page, 1);
    if (want !== null) expect(Math.abs(await page.evaluate(() => scrollY) - (want > 1 ? want : 0)), `${at} 捲多少`).toBeLessThan(1.5);
    expect(await crowded(page), at).toEqual([]);
    await expect(page.locator('.sh-hero .sh-prompt'), at).toContainText(r.song.title);
    if (!isMobile) for (const x of [90, width / 2, width - 70]) {
      await page.mouse.move(x, 25);
      await run(page, 1);
      expect(await crowded(page), `${at} 游標在最上面 ${x}`).toEqual([]);
      await page.mouse.move(x, 400);
      await run(page, 1);
    }
    // 捲回最上面, 角落回來, 後面沒有底
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await expect.poll(async () => { await run(page, .2); return page.evaluate(() => [document.querySelector('.sh-corner-home')!.getBoundingClientRect().top, document.documentElement.classList.contains('hd-on')]); }, at).toEqual([0, false]);
    expect(await crowded(page), `${at} 捲回最上面`).toEqual([]);
  }
});
test('播放頁: 捲得更下面再往上捲, 角落回來、後面有底; 游標移到最上面也叫得出來', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '看滑鼠');
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, full[0], { still: true });
  const state = () => page.evaluate(() => [document.querySelector('.sh-corner-home')!.getBoundingClientRect().top, document.documentElement.classList.contains('hd-on')]);
  const to = async (y: number) => { await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), y); await expect.poll(async () => { await run(page, .5); return page.evaluate(() => scrollY); }).toBe(y); };
  await page.mouse.move(600, 400);
  await run(page, 1);
  await to(300);
  expect(await state()).toEqual([-56, false]);
  await page.mouse.move(600, 20);
  await run(page, 1);
  expect(await state()).toEqual([0, true]);
  await page.mouse.move(600, 400);
  await run(page, 1);
  expect(await state()).toEqual([-56, false]);
  await to(250);
  expect(await state()).toEqual([0, true]);
});

test('每一首的每一句放大以後, 整句都放得進歌詞那一面, 不伸進淡掉的地方', async ({ page, isMobile }) => {
  test.setTimeout(60_000 + all.length * 4000);
  const bad: string[] = [];
  for (const r of all) {
    await open(page, r, { still: true });
    for (const [width, height] of isMobile ? [[390, 844], [360, 740], [320, 568]] : [[1440, 900], [1280, 720], [820, 1180]]) {
      await page.setViewportSize({ width, height });
      bad.push(...(await page.evaluate(() => {
        const root = document.querySelector('[data-flp]')!, box = document.querySelector('.flp-lyr')!, lines = [...box.querySelectorAll('.flp-ln')];
        root.removeAttribute('data-title'); box.classList.remove('top', 'end'); lines.forEach(e => e.classList.add('cur'));      // 歌名收起來以後的大小; 每一句都當成正在唱的那一句
        const css = getComputedStyle(box), room = box.clientHeight - parseFloat(css.getPropertyValue('--ft')) - parseFloat(css.getPropertyValue('--fb'));
        const out = lines.map((e, i) => ({ i, h: e.getBoundingClientRect().height - 14 })).filter(s => !(s.h > 30 && s.h <= room)).map(s => `第 ${s.i + 1} 句高 ${s.h}, 放得下的是 ${room}`);
        lines.forEach(e => e.classList.remove('cur')); return out;
      })).map(s => `${r.song.id} ${width}×${height} ${s}`));
    }
  }
  expect(bad).toEqual([]);
});

for (const [width, height] of [[1440, 900], [1280, 720], [390, 844], [320, 568]]) test(`唱到的每一句整句看得到, 播到的那一段卡片整張看得到, 都不在淡掉的地方 (${width}×${height})`, async ({ page, isMobile }) => {
  test.skip((width < 761) !== !!isMobile, '電腦的大小用桌機測, 手機的用手機測');
  test.setTimeout(120_000);
  await page.setViewportSize({ width, height });
  for (const r of [most(all, longest)!, most(all, r => segs(r).length)!].filter((r, i, a) => a.indexOf(r) === i)) {
    await open(page, r, { still: true });
    await play(page, 0);
    const cut: string[] = [];
    for (const g of sung(r)) for (let l = g.from; l <= g.to; l++) {
      await goto(page, l);
      await until(page, `第 ${l + 1} 句`, s => s.line === l, lead(g, l), .1);
      await run(page, .02);                                 // 下一格畫面才捲過去
      const got = () => page.evaluate(() => {
        // 上下各要離邊緣多遠: 淡出的那一段 (樣式的 --ft / --fb), 捲到頂、捲到底的那一邊沒有
        const room = (box: Element, e: Element, pad: number) => { const a = box.getBoundingClientRect(), b = e.getBoundingClientRect(), css = getComputedStyle(box), px = (k: string) => parseFloat(css.getPropertyValue(k)) || 0; return Math.min(b.top + pad - a.top - px('--ft'), a.bottom - px('--fb') - b.bottom + pad); };
        const list = document.querySelector('.flp-list')!, card = list.querySelector('.flp-it.cur')!, box = document.querySelector('.flp-lyr')!, line = box.querySelector('.flp-ln.cur')!, text = document.createRange(); text.selectNodeContents(line);
        return { line: Math.round(room(box, line, 7)), wide: Math.round(text.getBoundingClientRect().right - box.getBoundingClientRect().right), card: getComputedStyle(list).display === 'none' ? 99 : Math.round(room(list, card, 0)), px: getComputedStyle(line.querySelector('.ja')!).fontSize };
      });
      let s = await got();
      for (let i = 0; s.card < 0 && i < 20; i++) { await page.waitForTimeout(50); s = await got(); }      // 清單捲過去以後, 淡出要等捲動的事件來才更新
      if (s.line < 0 || s.wide > 0 || s.card < 0 || s.px !== '24px') cut.push(`第 ${l + 1} 句 ${JSON.stringify(s)}`);
    }
    expect(cut, r.song.id).toEqual([]);
  }
});

/* ---------- 歌詞換行 ---------- */
// 不能放在一行開頭的: 收尾的標點、小字、長音、ん、送假名後面的 ない。不能放在一行最後的: 開頭的括號, 跟著後面走的 この、あの
const HEAD = /^[\s、。，．,.！？!?)）」』】…～々ーぁぃぅぇぉっゃゅょァィゥェォッャュョん]/u, TAIL = /(?:[(（「『【“‘]|[こそあど]の)$/, LETTER = /[A-Za-z0-9'’]/;
const torn = (a: string, b: string) => HEAD.test(b) || TAIL.test(a) || (LETTER.test(a.at(-1)!) && LETTER.test(b[0])) || (/^ない/.test(b) && /\p{Script=Han}[かがさたなばまらわ]$/u.test(a));
/** 照這些位置分成一行一行 */
const cutAt = (text: string, at: number[]) => [0, ...at].map((from, i) => text.slice(from, at[i]));

test('歌詞換行的位置: 每一種寬度都放得下, 不把詞切開', () => {
  for (const r of all) for (const { ja } of r.song.lines) {
    const at = lineBreaks(ja);
    expect(at.every((x, i) => Math.abs(x) > (i ? Math.abs(at[i - 1]) : 0) && Math.abs(x) < ja.length), `${ja} ${at}`).toBe(true);
    for (const width of [15.6, 13.2, 12, 10.3]) {             // 平板、電腦和 390 寬的手機、360、320, 一行放得下幾個字
      const parts = cutAt(ja, at.filter(x => x > 0 || width < 11).map(Math.abs));
      expect(Math.max(...parts.map(widthOf)), `${width} 個字寬: ${parts.join('|')}`).toBeLessThanOrEqual(width);
    }
  }
});

test('正在唱的那一句 (24px): 只在挑好的位置換行, 詞不切開、不剩一兩個字、不超出去; 影片放不出來, 歌詞重排以後也一樣', async ({ page, isMobile }) => {
  const folds = (r: HallRow) => r.song.lines.filter(l => widthOf(l.ja) > 12).length, list = [most(all, longest)!, most(all, folds)!].filter((r, i, a) => a.indexOf(r) === i);
  // 每一句都輪流當成正在唱的那一句, 照真的位置量每一行從哪個字開始
  const rows = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.flp-ln')].map(e => {
    e.classList.add('cur');
    const at: number[] = [], g = document.createRange(), ja = e.querySelector('.ja')!, walk = document.createTreeWalker(ja, NodeFilter.SHOW_TEXT), edge = document.querySelector('.flp-lyr')!.getBoundingClientRect().right; let y = NaN, k = 0, over = 0;
    for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) for (let i = 0; i < t.length; i++, k++) { g.setStart(t, i); g.setEnd(t, i + 1); const q = g.getBoundingClientRect(); if (!q.width || !t.data[i].trim()) continue; over = Math.max(over, q.right - edge); if (q.top > y + 8) at.push(k); y = q.top; }
    e.classList.remove('cur'); return { at, over, text: ja.textContent };
  }));
  for (const width of isMobile ? [390, 360, 320] : [1440, 820]) {
    await page.setViewportSize({ width, height: 844 });
    for (const r of list) {
      const check = (got: Awaited<ReturnType<typeof rows>>, when: string) => {
        expect(got.map(g => g.text), when).toEqual(r.song.lines.map(l => l.ja));
        const bad = got.flatMap(({ at, over }, l) => {
          const { ja } = r.song.lines[l], ok = lineBreaks(ja).filter(x => x > 0 || width < 360).map(Math.abs), parts = cutAt(ja, at);
          return over > .5 || at.some(i => !ok.includes(i)) || parts.some((p, i) => i && torn(parts[i - 1], p)) || (width >= 360 && at.length && Math.min(...parts.map(widthOf)) < 2.6) ? [parts.join('｜')] : [];
        });
        expect(bad, `${r.song.id} ${width} 寬 ${when}`).toEqual([]);
      };
      await open(page, r);
      check(await rows(), '一打開');
      if (width !== 1440 && width !== 390) continue;
      const g = sung(r)[1] ?? sung(r)[0], before = await page.locator('.flp-ln wbr').count();
      await open(page, r, { q: `&fail=${g.v}` });
      await page.evaluate(() => { const ln = document.querySelector('.flp-ln')!; (window as any).__first = ln; });
      await play(page, g.from);
      await expect.poll(async () => { await run(page, .2); return page.evaluate(() => (window as any).__first.isConnected); }, '歌詞重排過').toBe(false);
      expect(await page.locator('.flp-ln wbr').count(), '重排之後還是只在那些位置換').toBe(before);
      check(await rows(), '重排之後');
    }
  }
});

test('捲到下面看觀眾席的時候, 點座位、點時間軸、自己換到下一段, 頁面都不會自己捲回去', async ({ page, isMobile }) => {
  test.skip(!!isMobile, '手機的清單本來就不顯示');
  const r = most(all, r => segs(r).length)!;
  await open(page, r, { q: '&speed=8' });
  await play(page);
  await page.waitForTimeout(600);                           // 按播放之後那一下捲動 (真的時間)
  const low = await page.evaluate(() => { scrollTo({ top: 1e5, behavior: 'instant' }); return scrollY; }), y = () => page.evaluate(() => scrollY);
  const seen = new Set<number>();
  for (let i = 0; seen.size < 4; i++) {                    // 自己換三次
    await run(page, .5); const { seg } = await look(page); seen.add(seg);
    expect(await y(), `播到第 ${seg + 1} 格`).toBe(low); expect(i, `換到第 ${seg + 1} 格就不走了`).toBeLessThan(120);
  }
  for (const [box, f] of [['.flp-track > button', .5], ['.flp-track > button', .1], ['.hl-seats > button', .9], ['.hl-seats > button', .2]] as const) {
    const at = await page.locator(box).evaluateAll((a, f) => { const q = a[Math.floor(a.length * f)].getBoundingClientRect(); return [q.left + q.width / 2, q.top + 6]; }, f);
    await page.mouse.click(at[0], at[1]);
    await page.waitForTimeout(300);
    await run(page, .5);
    expect(await y(), `點 ${box}`).toBe(low);
  }
});

/* ---------- 圖、程式、壞掉的時候 ---------- */
test('廳的圖用到才載, 每一種寬度只載自己那一套: 一打開 80 KB 以內, 按播放之後完整 Live 420 KB、留席 300 KB 以內; 不另外抓整包的像素字', async ({ page, isMobile }) => {
  const kb = () => [...asked.get(page)!.art].reduce((a, f) => a + statSync(`dist${f}`).size, 0) / 1024;
  for (const width of isMobile ? [390, 640] : [1440]) for (const r of some) {
    await page.setViewportSize({ width, height: 844 });
    await open(page, r);
    await art(page);
    const first = kb(), what = `${r.song.id} ${width} 寬`;
    expect(first, `${what} 一打開`).toBeGreaterThan(1); expect(first, `${what} 一打開`).toBeLessThan(80);
    expect([...asked.get(page)!.art].filter(n => /silhouette/.test(n)).length, `${what} 一打開就要影子的只有完整 Live (開演前幕後打著光)`).toBe(r.complete ? 1 : 0);
    await play(page);
    await run(page, 3);
    await art(page);
    expect(kb() - first, `${what} 按播放之後`).toBeLessThan(r.complete ? 420 : 300);
    const names = [...asked.get(page)!.art];
    if (!r.complete) expect(names.filter(n => /crowd-live|rig|\/(live|off|back)/.test(n)), '留席的幕不落, 用不到台上的圖').toEqual([]);
    else expect(names.filter(n => /crowd-veil/.test(n)), '完整 Live 用不到隔著幕看的觀眾').toEqual([]);
    if (r.seats.every(s => s === 'live') && segs(r).every(g => g.live)) expect(names.filter(n => /crowd-(dim|tv)/.test(n)), '整首都是現場, 用不到影片照的光').toEqual([]);
    expect(names.filter(n => (width > 760 ? /-sp|mid/ : width > 440 ? /house|front|\/lit|\/(live|off|back|rig|silhouette)\./ : /house|mid|\/(live|off|back|rig|silhouette)\./).test(n)), `${what}用不到的圖`).toEqual([]);
    if (width === 640) {                                    // 台口 440 寬, 視窗比它寬的時候兩邊要有牆
      expect(names.filter(n => /mid/.test(n)).length, `${what} 兩邊的牆, 燈亮和沒亮`).toBe(2);
      expect(await page.locator('.hl-house').first().evaluate(e => { const q = e.getBoundingClientRect(); return e.checkVisibility() && q.left <= 0 && q.right >= innerWidth; }), `${what} 牆到視窗的兩邊`).toBe(true);
    }
    asked.get(page)!.art.clear();
  }
  expect(asked.get(page)!.urls.filter(u => /\/fonts\/pixel\/fp1\d-site/.test(u))).toEqual([]);
});
test('?embed=1 (N247i 的大螢幕): 沒有廳, 也不載廳的圖和程式, 照樣能播', async ({ page }) => {
  for (const r of [full[0], keep].filter(r => !!r)) {
    await open(page, r, { q: '&embed=1' });
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-start]')!.click());
    await run(page, 1);
    expect((await look(page)).v, `${r.song.id} 按播放`).toBe(segs(r)[0].v);
    expect(await page.evaluate(() => [...document.querySelectorAll('.hall, [class^="hl-"], [class*=" hl-"], .hl-seats > *')].filter(e => e.checkVisibility()).map(e => e.className || e.tagName)), `${r.song.id} 看得到的廳`).toEqual([]);
  }
  expect(asked.get(page)!.urls.filter(u => /\/img\/hall\/|\/hallStage\./.test(u))).toEqual([]);
});
for (const [what, broken] of [['圖全部抓不到', /\/img\/hall\//], ['廳的程式抓不到', /\/_astro\/hallStage\.[^/]*\.js/]] as const) test(`${what}: 播放器照樣能播, 歌名和連結都在`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  for (const r of [mixed ?? full[0], keep].filter(r => !!r)) {
    const g = sung(r).find(g => g.live)!;
    await open(page, r, { broken });
    await expect(page.locator('.hl-title')).toContainText(r.song.title.split(' ')[0]);
    await expect(page.locator(`a[href="/translations/${r.song.id}/"]`).first()).toBeVisible();
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-start]')!.click());
    await run(page, 1);
    expect((await look(page)).v, `${r.song.id} 按播放`).toBe(segs(r)[0].v);
    await page.evaluate(i => document.querySelector<HTMLElement>(`.flp-seg[data-i="${i}"]`)!.click(), g.i);
    await until(page, `${r.song.id} 播第 ${g.i + 1} 格`, s => s.v === g.v && s.line === g.from, 3 + lead(g), .2);
    await art(page);
    await run(page, 3);
    if (what.startsWith('圖')) expect(await look(page), '沒有圖, 燈和幕照樣換').toMatchObject({ light: 'live', curtain: r.complete ? 'open' : 'closed' });
  }
  expect(errors).toEqual([]);
});

test('沒有 JavaScript: 歌名、歌詞翻譯和 YouTube 的連結都在', async ({ browser, baseURL, isMobile }) => {
  const c = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 } }), page = await c.newPage();
  await page.route('**/*', r => /^http:\/\/127\.0\.0\.1/.test(r.request().url()) ? r.continue() : r.abort());
  for (const r of [mixed ?? full[0], keep].filter(r => !!r)) {
    await page.goto(r.href);
    await expect(page.locator('h1')).toHaveText(r.song.title);
    await expect(page.locator('.hl-title')).toBeVisible();
    await expect(page.locator('.hl-title')).toHaveAttribute('aria-hidden', 'true');      // 讀螢幕的人聽 h1, 不唸兩次
    await expect(page.locator(`a[href="/translations/${r.song.id}/"]`).first()).toBeVisible();
    expect(await page.locator('a[data-yt]').getAttribute('href')).toMatch(/^https:\/\/www\.youtube\.com\//);
  }
  await c.close();
});
