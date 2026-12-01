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

// 假的 worker (data: URL, 不用另外放檔): 字串是 CRASH 就直接死、THROW 就丟錯, 其他回「w:」+ 字串; 主執行緒的假 subset 回「m:」+ 字串。
// 這樣看得出每一個是誰切的, 專門驗 worker 切到一半掛掉的派工邏輯 (真的 subset-font 不會聽話在中途死)。
const FAKE_WORKER = new URL('data:text/javascript,' + encodeURIComponent(`
  import { parentPort } from 'node:worker_threads';
  parentPort.on('message', m => {
    if (m.text === 'CRASH') process.exit(3);
    if (m.text === 'THROW') throw new Error('boom');
    setTimeout(() => parentPort.postMessage({ id: m.id, buf: new Uint8Array(Buffer.from('w:' + m.text)) }), 5);
  });`));
const fakeMain = async (_src: Buffer, text: string) => { await new Promise(r => setTimeout(r, 5)); return Buffer.from('m:' + text); };

test('worker 切到一半掛掉 → 它手上的退回主執行緒, 其他 worker 照切; 全掛了排隊的也全部退回', async () => {
  const src = Buffer.from('font');
  // 一條掛掉 (死掉、丟錯各一次), 另一條還活著: 只有掛掉那條手上的那一個在主執行緒切, 其他全是 worker 切的
  for (const dead of ['CRASH', 'THROW']) {
    warns.length = 0;
    const pool = createSubsetPool({ workers: 2, subset: fakeMain, file: FAKE_WORKER, logger });
    const texts = [dead, 'a', 'b', 'c', 'd', 'e'];
    const got = await Promise.all(texts.map(t => pool.subset(src, t, OPT)));
    await pool.close();
    expect(got.map(b => b.toString())).toEqual([`m:${dead}`, 'w:a', 'w:b', 'w:c', 'w:d', 'w:e']);
    expect(pool.stats).toMatchObject({ workers: 2, byWorker: 5, byMain: 1, died: 1 });
    expect(warns.join('\n')).toContain('手上的工作退回主執行緒');
    expect(warns.join('\n')).not.toContain('全部在主執行緒切');
  }
  // 兩條都掛: 手上的兩個 + 還在排隊的四個全部退回主執行緒, 一個都不能漏、順序不變
  warns.length = 0;
  const pool = createSubsetPool({ workers: 2, subset: fakeMain, file: FAKE_WORKER, logger });
  const got = await Promise.all(['CRASH', 'CRASH', 'a', 'b', 'c', 'd'].map(t => pool.subset(src, t, OPT)));
  await pool.close();
  expect(got.map(b => b.toString())).toEqual(['m:CRASH', 'm:CRASH', 'm:a', 'm:b', 'm:c', 'm:d']);
  expect(pool.stats).toMatchObject({ workers: 2, byWorker: 0, byMain: 6, died: 2 });
  expect(warns.join('\n')).toContain('剩下的全部在主執行緒切');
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

test('還沒切完就 close(): 退回主執行緒的那些 close() 回來時已經全部切完, 不會留在背景', async () => {
  const src = Buffer.from('font');
  const pool = createSubsetPool({ workers: 2, subset: fakeMain, file: FAKE_WORKER, logger });
  const settled: string[] = [];
  const ps = ['a', 'b', 'c', 'd', 'e', 'f'].map(t => pool.subset(src, t, OPT).then(b => { settled.push(b.toString()); }));
  await pool.close();
  // close() 一回來就要全部有結果 (一個都不能還在切)
  expect(settled).toHaveLength(6);
  expect(pool.stats.byWorker + pool.stats.byMain).toBe(6);
  await Promise.all(ps);
});

test('還沒切完就 close(), 退回主執行緒的有一個切壞了 → close() 照樣回來, 壞的那個丟錯給呼叫的人, 其他照切', async () => {
  const src = Buffer.from('font');
  const badMain = async (s: Buffer, text: string) => { if (text === 'c') throw new Error('壞掉的來源'); return fakeMain(s, text); };
  const pool = createSubsetPool({ workers: 2, subset: badMain, file: FAKE_WORKER, logger });
  const ps = ['a', 'b', 'c', 'd', 'e', 'f'].map(t => pool.subset(src, t, OPT).then(b => b.toString(), e => `錯:${e.message}`));
  await pool.close();   // 不能因為 c 丟錯就跟著丟錯或卡住
  const got = await Promise.all(ps);
  // close() 的時候 a、b 還在 worker 手上、c~f 在排隊: 全部退回主執行緒切, 只有 c 丟錯
  expect(got).toEqual(['m:a', 'm:b', '錯:壞掉的來源', 'm:d', 'm:e', 'm:f']);
  expect(pool.stats).toMatchObject({ byWorker: 0, byMain: 5 });
});
