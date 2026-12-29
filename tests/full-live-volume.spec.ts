import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { plan, level, summary, LV_CAP, LV_DROP, type FLSong, type FLSeg, type FLReal } from '../src/lib/fullLive';

// 完整 Live 換段時音量不能跳。每支影片收音、混音不一樣大聲: song.lv 記著每支播出來比錄音室版大聲幾 dB
// (scripts/experiments/live_timeline/tl_loud.py → data/full_live_loudness.json → build_full_live.py),
// 排好之後 level() 把大聲的段落調小 (seg.gain), 播放器照著乘。
const songs = (JSON.parse(readFileSync('src/data/full_live.json', 'utf-8')).songs as FLSong[]).filter(s => summary(s).complete);
const withTl = songs.filter(s => s.tl);
const real = (segs: FLSeg[]) => segs.filter((g): g is FLReal => !g.gap);
const db = (g: FLReal) => 20 * Math.log10(g.gain ?? 1);
const MIN = +(10 ** (-LV_CAP / 20)).toFixed(3);
const JUMP = 2;          // 接點前後算出來的音量最多差幾 dB (不同場的錄音差到這裡以內聽不出是音量在跳)

const seg = (v: string): FLReal => ({ v, title: v, views: 0, live: true, kind: '', from: 0, to: 0, start: 0, end: 10, safe: 10, cues: [] });
const fake = (lv?: Record<string, number>): FLSong => ({ id: 'x', title: 'x', lines: [], L: [], shorts: [], ...(lv ? { lv } : {}) });
const gains = (lv: Record<string, number> | undefined, vs: string[]) => real(level(fake(lv), vs.map(seg))).map(g => g.gain ?? 1);

test('規則: 大聲的調小到最小聲的那一段, 只調小; 沒量過音量的歌不動', () => {
  expect(gains({ a: 0, b: 2, c: 1 }, ['a', 'b', 'c', 'b'])).toEqual([1, 0.794, 0.891, 0.794]);
  expect(gains({ a: -1.5, b: -1.5 }, ['a', 'b'])).toEqual([1, 1]);
  const segs = ['a', 'b'].map(seg);
  expect(level(fake(), segs), '沒有 lv').toBe(segs);
  expect(level(fake({ z: 3 }), segs), '排到的影片都沒量過').toBe(segs);
  const gap: FLSeg = { gap: true, from: 1, to: 1, len: 4 };
  expect(level(fake({ a: 0, b: 2 }), [seg('a'), gap, seg('b')])[1], '還沒有人唱的空白段不碰').toBe(gap);
});

test('規則: 一段最多調小 LV_CAP dB; 特別小聲的一支不把整首拖下去; 沒量過的影片當成中間值', () => {
  // 一支比別人大聲 12 dB: 只調到上限, 其他段落照樣對齊
  expect(gains({ a: 0, b: 12, c: 1 }, ['a', 'b', 'c', 'a'])).toEqual([1, MIN, 0.891, 1]);
  // 一支比中間值小聲 8 dB: 基準只降到中間值以下 LV_DROP dB, 那一支維持小聲
  expect(gains({ q: -8, a: 0, b: 2 }, ['q', 'a', 'a', 'a', 'b'])).toEqual([1, +(10 ** (-LV_DROP / 20)).toFixed(3), 0.708, 0.708, +(10 ** (-(LV_DROP + 2) / 20)).toFixed(3)]);
  // x 沒量過: 當成 a、b 的中間 (1 dB)
  expect(gains({ a: 0, b: 2 }, ['a', 'b', 'x'])).toEqual([1, 0.794, 0.891]);
});

test('資料: 時間軸排到的影片都量過; 每段的 gain 在範圍內, 同一支影片同一個值, 接點前後的音量差在範圍內', () => {
  expect(withTl.length).toBeGreaterThan(0);
  let moved = 0;
  for (const s of withTl) {
    const segs = real(plan(s)), lv = s.lv!;
    expect(lv, `${s.id} 沒有音量資料 (要跑 tl_loud.py 再 build_full_live.py)`).toBeTruthy();
    const byVideo = new Map<string, number>();
    for (const g of segs) {
      const at = `${s.id} ${g.v}`;
      expect(typeof lv[g.v], `${at} 沒量過音量`).toBe('number');
      expect(Math.abs(lv[g.v]), `${at} 量到的值不合理`).toBeLessThan(15);
      expect(g.gain ?? 1, at).toBeGreaterThanOrEqual(MIN);
      expect(g.gain ?? 1, at).toBeLessThanOrEqual(1);
      expect(byVideo.get(g.v) ?? g.gain ?? 1, `${at} 同一支影片要同一個值`).toBe(g.gain ?? 1);
      byVideo.set(g.v, g.gain ?? 1);
      if (g.gain) moved++;
    }
    expect(segs.some(g => !g.gain), `${s.id} 只能調小: 最小聲的那一段不動`).toBe(true);
    for (let i = 1; i < segs.length; i++) {
      const a = segs[i - 1], b = segs[i], d = lv[b.v] + db(b) - lv[a.v] - db(a);
      expect(Math.abs(d), `${s.id} 第 ${i} 個接點 ${a.v} → ${b.v} 差 ${d.toFixed(1)} dB`).toBeLessThanOrEqual(JUMP);
    }
    // 整首歌不能被壓得太小聲 (照播放時間平均)
    const total = segs.reduce((n, g) => n + g.end - g.start, 0);
    expect(segs.reduce((n, g) => n + db(g) * (g.end - g.start), 0) / total, `${s.id} 整首平均`).toBeGreaterThan(-6);
  }
  expect(moved, '至少有段落被調過').toBeGreaterThan(0);
});

test('資料: 備用的排法 (某支影片播不了、從中間重排) 也照同一條規則, 接點前後的音量差在範圍內', () => {
  let n = 0;
  for (const s of withTl) {
    const lv = s.lv!, tl = real(plan(s)), bare: FLSong = { ...s, lv: undefined };
    const cases: [string, Set<string>, number][] = [
      ...[...new Set(tl.map(g => g.v))].map((v): [string, Set<string>, number] => [`${v} 播不了`, new Set([v]), 0]),
      ...tl.filter(g => !g.fill && g.from > 0).map((g): [string, Set<string>, number] => [`從第 ${g.from + 1} 句重排`, new Set(), g.from]),
    ];
    for (const [what, bad, from] of cases) {
      const p = plan(s, bad, from), segs = real(p);
      // 音量不影響排法: 拿掉 gain 就跟沒有音量資料時排出來的一樣
      expect(p.map(g => g.gap ? g : (({ gain, ...r }) => r)(g)), `${s.id} ${what}`).toEqual(plan(bare, bad, from));
      for (const g of segs) { expect(g.gain ?? 1, `${s.id} ${what}`).toBeGreaterThanOrEqual(MIN); expect(g.gain ?? 1, `${s.id} ${what}`).toBeLessThanOrEqual(1); }
      for (let i = 1; i < segs.length; i++) {
        const a = segs[i - 1], b = segs[i];
        if (lv[a.v] == null || lv[b.v] == null) continue;
        expect(Math.abs(lv[b.v] + db(b) - lv[a.v] - db(a)), `${s.id} ${what}: ${a.v} → ${b.v}`).toBeLessThanOrEqual(JUMP);
        n++;
      }
    }
  }
  expect(n).toBeGreaterThan(0);
});

/* ---------- 播放器 (?mock=1): 設給播放器的音量 = 淡入淡出 × 這段的 gain × 使用者調的音量 ---------- */
const dur = (g: FLReal) => g.end - g.start;
const distinct = (s: FLSong) => new Set(real(plan(s)).map(g => g.gain ?? 1)).size;
// 拿音量種類夠多的歌裡最短的一首 (整首快轉播一次)
const SONG = withTl.filter(s => distinct(s) >= 3).sort((a, b) => summary(a).duration - summary(b).duration)[0];
const segs = SONG ? real(plan(SONG)) : [];
// A = 有調小、夠長的一段; B = 另一段音量不一樣、也夠長的
const A = segs.findIndex(g => !!g.gain && dur(g) >= 8), B = segs.findIndex((g, i) => i !== A && A >= 0 && (g.gain ?? 1) !== segs[A].gain && dur(g) >= 8);
const volOf = (g: FLReal, step = 10) => Math.round(100 * (g.gain ?? 1) * step / 10) / 100;

async function open(page: Page, q = '') {
  await page.route('**/*', r => /^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort('blockedbyclient'));
  await page.goto(`/live/full/${SONG.id}/?mock=1${q}`);
}
const state = (page: Page) => page.evaluate(() => (window as any).__flpMock.state() as { k: number; paused: boolean });
/** 現在聽得到的影片和音量 (最大聲的那支) */
const heard = (page: Page) => page.evaluate(() => {
  const p = ((window as any).__flpMock.probe() as { v: string; on: boolean; vol: number }[]).filter(p => p.on && p.vol > 0).sort((a, b) => b.vol - a.vol)[0];
  return p ? [p.v, p.vol] : null;
});

test('從頭播完: 每一段設給播放器的音量照它的 gain', async ({ page, isMobile }) => {
  test.skip(!SONG || !!isMobile, '桌機測一次');
  const total = summary(SONG).duration;
  test.setTimeout(total / 8 * 1000 + 45_000);
  await open(page, '&speed=8');
  // 每一段最大聲的時候多大聲 (一段一段自己接過去的, 不是按的)
  await page.evaluate(() => {
    const w = window as any, vol: Record<number, number> = w.__vol = {};
    document.querySelector('[data-flp]')!.addEventListener('flp:end', () => { w.__end = true; });
    setInterval(() => { const s = w.__flpMock.state(), p = w.__flpMock.probe()[s.act]; if (s.k >= 0 && p.on) vol[s.k] = Math.max(vol[s.k] ?? 0, p.vol); }, 4);
  });
  await page.locator('[data-start]').click();
  await page.waitForFunction(() => (window as any).__end, null, { timeout: total / 8 * 1000 + 30_000 });
  expect(await page.evaluate(() => Object.values((window as any).__vol)), '每一段的音量').toEqual(segs.map(g => volOf(g)));
});

test('使用者調音量、靜音之後, 換段還是照 gain 相乘', async ({ page }) => {
  test.skip(!SONG || A < 0 || B < 0, '沒有兩段音量不一樣、都夠長的歌');
  await open(page);
  const items = page.locator('.flp-seg'), vol = page.locator('[data-vol]'), mute = page.locator('[data-mute]');
  await items.nth(A).click();
  await expect.poll(() => heard(page), '全開').toEqual([segs[A].v, volOf(segs[A])]);
  await vol.focus();
  for (let i = 0; i < 5; i++) await vol.press('ArrowLeft');
  await expect.poll(() => heard(page), '音量調到一半').toEqual([segs[A].v, volOf(segs[A], 5)]);
  await mute.click();
  await expect.poll(() => heard(page), '靜音').toBeNull();
  await items.nth(B).click();
  await expect.poll(async () => (await state(page)).k).toBe(B);
  await page.waitForTimeout(600);
  expect(await heard(page), '靜音中換段: 還是沒有聲音').toBeNull();
  await mute.click();
  await expect.poll(() => heard(page), '取消靜音: 這一段自己的 gain × 一半').toEqual([segs[B].v, volOf(segs[B], 5)]);
  await vol.press('End');
  await expect.poll(() => heard(page), '調回全開').toEqual([segs[B].v, volOf(segs[B])]);
});

test('iPhone 調不了音量: 音量格藏起來, 照樣一段接一段, 聽到的音量不受 gain 影響', async ({ page, isMobile }) => {
  test.skip(!SONG || !isMobile, '手機測一次');
  await open(page, '&ios&speed=8');
  await expect(page.locator('[data-vol]')).toBeHidden();
  await page.evaluate(() => {
    const w = window as any, vols: number[] = w.__vols = [];
    setInterval(() => { for (const p of w.__flpMock.probe()) if (p.on && p.vol > 0 && !vols.includes(p.vol)) vols.push(p.vol); }, 4);
  });
  await page.locator('[data-start]').click();
  await expect.poll(async () => (await state(page)).k, { timeout: 30_000 }).toBeGreaterThanOrEqual(Math.min(3, segs.length - 1));
  expect(await page.evaluate(() => (window as any).__vols)).toEqual([1]);
  expect((await state(page)).paused).toBe(false);
});
