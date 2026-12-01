import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
// @ts-ignore subset-font 沒有型別宣告
import subsetFont from 'subset-font';
import { createSubsetPool, workerCount } from '../src/integrations/subset-pool.mjs';
import { createSubsetCache } from '../src/integrations/subset-cache.mjs';

// 切字平行化 (N98): 不開瀏覽器, 直接驗 worker 切出來的跟主執行緒切的逐 byte 一樣, 以及 worker 不能用的時候退回主執行緒。
// 退回的路徑最重要: worker 起不來 (檔案不見、環境不給開 thread) 只能慢, 不能讓 build 掛掉、不能切出不一樣的檔。

const FONT = 'public/fonts/pixel/fp12-site-ja.woff2';
const OTHER = 'public/fonts/pixel/fp10-site-ja.woff2';
const OPT = { targetFormat: 'woff2' };
const TEXTS = ['あいう', '東京タワー', 'テスト', 'あいう', '日本語の文字', 'ん', '夜に駆ける'];
const warns: string[] = [];
const logger = { warn: (s: string) => { warns.push(s); } };
let calls: number;
const counted = async (src: Buffer, text: string, options: any) => { calls++; return subsetFont(src, text, options); };

test.beforeEach(() => { calls = 0; warns.length = 0; });

test('要開幾條: 環境變數優先, 0 = 不開; 亂寫就照 CPU 數 (最多 4)', () => {
  expect(workerCount({ PAGE_FONTS_WORKERS: '0' })).toBe(0);
  expect(workerCount({ PAGE_FONTS_WORKERS: '2' })).toBe(2);
  expect(workerCount({ PAGE_FONTS_WORKERS: 'abc' })).toBe(workerCount({}));
  expect(workerCount({ PAGE_FONTS_WORKERS: '-1' })).toBe(workerCount({}));
  expect(workerCount({})).toBeGreaterThanOrEqual(1);
  expect(workerCount({})).toBeLessThanOrEqual(4);
});

test('2 條 worker 同時切, 每一個都跟主執行緒切的逐 byte 一樣; 兩個來源檔不會混', async () => {
  const src = await readFile(FONT), other = await readFile(OTHER);
  const pool = createSubsetPool({ workers: 2, subset: counted, logger });
  const got = await Promise.all([...TEXTS.map(t => pool.subset(src, t, OPT)), ...TEXTS.map(t => pool.subset(other, t, OPT))]);
  await pool.close();
  const want = await Promise.all([...TEXTS.map(t => subsetFont(src, t, OPT)), ...TEXTS.map(t => subsetFont(other, t, OPT))]);
  for (const [i, buf] of got.entries()) expect(Buffer.compare(buf, want[i]), `第 ${i} 個`).toBe(0);
  expect(calls).toBe(0);   // 全部是 worker 切的
  expect(pool.stats).toMatchObject({ workers: 2, byWorker: TEXTS.length * 2, byMain: 0, died: 0 });
  expect(warns).toEqual([]);
});

test('worker 數 0 → 完全在主執行緒切 (原本的路徑)', async () => {
  const src = await readFile(FONT);
  const pool = createSubsetPool({ workers: 0, subset: counted, logger });
  const got = await Promise.all(TEXTS.map(t => pool.subset(src, t, OPT)));
  await pool.close();
  for (const [i, t] of TEXTS.entries()) expect(Buffer.compare(got[i], await subsetFont(src, t, OPT))).toBe(0);
  expect(calls).toBe(TEXTS.length);
  expect(pool.stats).toMatchObject({ workers: 0, byWorker: 0, byMain: TEXTS.length, died: 0 });
});

test('worker 的檔不見了 → 全部退回主執行緒, 結果一樣, build 不會掛', async () => {
  const src = await readFile(FONT);
  const pool = createSubsetPool({ workers: 2, subset: counted, logger, file: new URL('./no-such-worker.mjs', import.meta.url) });
  const got = await Promise.all(TEXTS.map(t => pool.subset(src, t, OPT)));
  await pool.close();
  for (const [i, t] of TEXTS.entries()) expect(Buffer.compare(got[i], await subsetFont(src, t, OPT))).toBe(0);
  expect(calls).toBe(TEXTS.length);
  expect(pool.stats).toMatchObject({ byWorker: 0, byMain: TEXTS.length, died: 2 });
  expect(warns.length).toBeGreaterThan(0);
  expect(warns.join('\n')).toContain('全部在主執行緒切');
  // 掛了之後再叫也直接在主執行緒切
  expect(Buffer.compare(await pool.subset(src, 'ん', OPT), await subsetFont(src, 'ん', OPT))).toBe(0);
});

test('worker 切不動的輸入 (不是字型檔) → 跟主執行緒一樣丟錯, worker 沒掛, 下一個照切', async () => {
  const src = await readFile(FONT);
  const pool = createSubsetPool({ workers: 1, subset: counted, logger });
  await expect(pool.subset(Buffer.from('not a font'), 'あ', OPT)).rejects.toThrow(/font/i);
  await expect(subsetFont(Buffer.from('not a font'), 'あ', OPT)).rejects.toThrow(/font/i);
  expect(Buffer.compare(await pool.subset(src, 'あいう', OPT), await subsetFont(src, 'あいう', OPT))).toBe(0);
  await pool.close();
  expect(pool.stats).toMatchObject({ workers: 1, byWorker: 1, byMain: 0, died: 0 });
});

test('接在快取後面: 同一次 build 一樣的只切一次, 平行丟一堆進去結果也對', async () => {
  const src = await readFile(FONT);
  const pool = createSubsetPool({ workers: 2, subset: counted, logger });
  const cache = createSubsetCache({ dir: '', subset: pool.subset, versions: null });   // versions null = 不碰硬碟
  const cps = (s: string) => [...s].map(c => c.codePointAt(0) as number);
  const got = await Promise.all([...TEXTS, ...TEXTS].map(t => cache.get(src, cps(t))));
  await pool.close();
  for (const [i, t] of [...TEXTS, ...TEXTS].entries()) expect(Buffer.compare(got[i], await subsetFont(src, t, OPT))).toBe(0);
  const distinct = new Set(TEXTS).size;
  expect(cache.stats).toMatchObject({ cut: distinct, reused: TEXTS.length * 2 - distinct });
  expect(pool.stats.byWorker).toBe(distinct);
});
