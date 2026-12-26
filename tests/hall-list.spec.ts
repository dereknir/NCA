import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { hallRows } from '../src/lib/liveHall';
import { blocks, fold, pack, PITCH, places, sag, seatAt, unpack, type Lay } from '../src/lib/hallListSeats';
import { BREAK, wrap } from '../src/lib/hallWrap';
import { phrase } from '../src/lib/phrase';
import { isMoved } from './moved';

// 完整 Live 和留席的清單頁。歌會一首一首湊齊、換邊, 所以數字都跟 hallRows() 當場算的比, 不寫死
const hall = hallRows();

const outside = /^https?:\/\/(?!127\.0\.0\.1|localhost)/;
test.beforeEach(async ({ page }) => { await page.route(outside, r => r.abort('blockedbyclient')); });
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

  test('折排: 每一排都對中線、不超過寬度、前後排錯開半個座位, 兩端比中間高', () => {
    const bad: string[] = [];
    for (const k of [23, 26, 27, 34, 38, 46, 49, 55, 64, 74]) for (let n = 1; n <= 120; n++) {
      const rows = fold(n, k), lay: Lay = { k, fold: 46, feet: 66, bend: 8, half: 481 }, seats = places(n, lay), at = `${n} 個座位, 一排 ${k} 個: `;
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
    expect([0, 481, -481, 900].map(x => sag(x, { bend: 8, half: 481 }))).toEqual([0, 8, 8, 8]);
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
