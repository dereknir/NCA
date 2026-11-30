import { test, expect } from '@playwright/test';
import { mkdtemp, readdir, readFile, writeFile, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-ignore subset-font 沒有型別宣告
import subsetFont from 'subset-font';
import { createSubsetCache, depVersions, subsetKey } from '../src/integrations/subset-cache.mjs';

// 字型小檔的 build 快取 (N94): 不開瀏覽器, 直接驗 key 跟快取檔的行為。
// 快取給錯檔 = 那頁的字變成別頁的字 (缺字掉回大檔或系統字), 畫面上很難發現, 所以這裡盯緊:
// 字集 / 來源檔 / 選項 / 套件版本任何一個變, key 都要變; 快取檔壞了要重切, 結果跟沒有快取時一模一樣。

const FONT = 'public/fonts/pixel/fp12-site-ja.woff2';
const OTHER = 'public/fonts/pixel/fp10-site-ja.woff2';
const cps = (s: string) => [...s].map(c => c.codePointAt(0) as number);
const base = { srcHash: 'a'.repeat(64), cps: cps('あいう'), options: { targetFormat: 'woff2' }, versions: { 'subset-font': '2.5.0', harfbuzzjs: '0.10.3' } };

test.describe('字型小檔快取的 key', () => {
  test('字集變 → key 變; 順序、重複不影響', () => {
    const k = subsetKey(base);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(subsetKey({ ...base, cps: cps('あいうえ') })).not.toBe(k);
    expect(subsetKey({ ...base, cps: cps('あい') })).not.toBe(k);
    expect(subsetKey({ ...base, cps: cps('あいえ') })).not.toBe(k);
    expect(subsetKey({ ...base, cps: cps('ういあ') })).toBe(k);
    expect(subsetKey({ ...base, cps: cps('あいうあ') })).toBe(k);
  });

  test('來源檔 / 選項 / 套件版本變 → key 變', () => {
    const k = subsetKey(base);
    expect(subsetKey({ ...base, srcHash: 'b'.repeat(64) })).not.toBe(k);
    expect(subsetKey({ ...base, options: { targetFormat: 'woff' } })).not.toBe(k);
    expect(subsetKey({ ...base, options: { targetFormat: 'woff2', noLayoutClosure: true } })).not.toBe(k);
    expect(subsetKey({ ...base, versions: { ...base.versions, 'subset-font': '2.5.1' } })).not.toBe(k);
    expect(subsetKey({ ...base, versions: { ...base.versions, harfbuzzjs: '0.10.4' } })).not.toBe(k);
    // 物件裡欄位的順序不算變
    expect(subsetKey({ ...base, versions: { harfbuzzjs: '0.10.3', 'subset-font': '2.5.0' } })).toBe(k);
  });

  test('讀得到四個套件的版本 (讀不到會整個不用快取)', async () => {
    const v = await depVersions();
    expect(v).not.toBeNull();
    if (!v) return;
    expect(Object.keys(v).sort()).toEqual(['fontverter', 'harfbuzzjs', 'subset-font', 'wawoff2']);
    for (const ver of Object.values(v)) expect(ver).toMatch(/^\d+\.\d+\.\d+/);
  });
});

test.describe('字型小檔快取', () => {
  let dir: string;
  let calls: number;
  const counted = async (src: Buffer, text: string, options: any) => { calls++; return subsetFont(src, text, options); };
  const make = (extra: object = {}) => createSubsetCache({ dir, subset: counted, versions: base.versions, ...extra });
  const entries = async () => (await readdir(dir).catch(() => [] as string[])).filter(f => f.endsWith('.bin'));

  test.beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'page-fonts-cache-')); calls = 0; });
  test.afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  test('第二次 build 直接讀, 內容跟直接切的逐 byte 一樣', async () => {
    const src = await readFile(FONT);
    const want = await subsetFont(src, 'あいう', { targetFormat: 'woff2' });
    const a = make();
    expect(Buffer.compare(await a.get(src, cps('あいう')), want)).toBe(0);
    expect(calls).toBe(1);
    expect(a.stats).toMatchObject({ hit: 0, cut: 1 });
    expect(await entries()).toHaveLength(1);
    expect((await readdir(dir)).filter(f => f.endsWith('.tmp'))).toHaveLength(0);   // 暫存檔有 rename 掉

    const b = make();   // 新的一次 build
    expect(Buffer.compare(await b.get(src, cps('ういあ')), want)).toBe(0);
    expect(calls).toBe(1);
    expect(b.stats).toMatchObject({ hit: 1, cut: 0 });
  });

  test('字集不一樣 / 來源檔不一樣 → 不會拿到別人的檔', async () => {
    const src = await readFile(FONT), other = await readFile(OTHER);
    const a = make();
    const abc = await a.get(src, cps('あいう'));
    const b = make();
    const abcd = await b.get(src, cps('あいうえ'));
    expect(calls).toBe(2);
    expect(Buffer.compare(abcd, await subsetFont(src, 'あいうえ', { targetFormat: 'woff2' }))).toBe(0);
    expect(Buffer.compare(abcd, abc)).not.toBe(0);
    const fromOther = await b.get(other, cps('あいう'));
    expect(calls).toBe(3);
    expect(Buffer.compare(fromOther, await subsetFont(other, 'あいう', { targetFormat: 'woff2' }))).toBe(0);
    expect(Buffer.compare(fromOther, abc)).not.toBe(0);
    expect(await entries()).toHaveLength(3);
  });

  test('同一次 build 裡一樣的 (來源檔, 字集) 只切一次', async () => {
    const src = await readFile(FONT);
    const c = make();
    const [x, y] = await Promise.all([c.get(src, cps('あいう')), c.get(src, cps('うあい'))]);
    const z = await c.get(src, cps('あいう'));
    expect(calls).toBe(1);
    expect(Buffer.compare(x, y)).toBe(0);
    expect(Buffer.compare(x, z)).toBe(0);
    expect(c.stats).toMatchObject({ cut: 1, reused: 2 });
  });

  for (const [what, damage] of [
    ['被截斷', (raw: Buffer) => raw.subarray(0, raw.length - 7)],
    ['中間被改一個 byte', (raw: Buffer) => { const b = Buffer.from(raw); b[40] ^= 0xff; return b; }],
    ['變成空檔', () => Buffer.alloc(0)],
    ['不是這個格式', () => Buffer.from('not a font')],
  ] as [string, (raw: Buffer) => Buffer][]) {
    test(`快取檔${what} → 重切, 結果正確, 並把好的寫回去`, async () => {
      const src = await readFile(FONT);
      const want = await subsetFont(src, 'あいう', { targetFormat: 'woff2' });
      await make().get(src, cps('あいう'));
      const [name] = await entries();
      await writeFile(join(dir, name), damage(await readFile(join(dir, name))));

      const b = make();
      expect(Buffer.compare(await b.get(src, cps('あいう')), want)).toBe(0);
      expect(calls).toBe(2);
      expect(b.stats).toMatchObject({ hit: 0, cut: 1, bad: 1 });

      const c = make();   // 寫回去的是好的
      expect(Buffer.compare(await c.get(src, cps('あいう')), want)).toBe(0);
      expect(calls).toBe(2);
      expect(c.stats).toMatchObject({ hit: 1, bad: 0 });
    });
  }

  test('快取資料夾不能寫 → 照樣切得出來', async () => {
    const src = await readFile(FONT);
    await writeFile(join(dir, 'file'), '');
    const c = make({ dir: join(dir, 'file', 'under-a-file') });   // mkdir 一定失敗
    const want = await subsetFont(src, 'あいう', { targetFormat: 'woff2' });
    expect(Buffer.compare(await c.get(src, cps('あいう')), want)).toBe(0);
    expect(Buffer.compare(await c.get(src, cps('あいうえ')), await subsetFont(src, 'あいうえ', { targetFormat: 'woff2' }))).toBe(0);
    expect(await c.prune()).toBe(0);
  });

  test('版本讀不到 (versions = null) → 不讀不寫硬碟', async () => {
    const src = await readFile(FONT);
    await make().get(src, cps('あいう'));
    const c = make({ versions: null });
    expect(c.enabled).toBe(false);
    await c.get(src, cps('あいう'));
    await c.get(src, cps('かきく'));
    expect(calls).toBe(3);
    expect(await entries()).toHaveLength(1);
  });

  test('切字失敗不會被記住, 也不留檔', async () => {
    const src = await readFile(FONT);
    let fail = true;
    const c = createSubsetCache({ dir, versions: base.versions, subset: async (s: Buffer, t: string, o: any) => { if (fail) throw new Error('boom'); return subsetFont(s, t, o); } });
    await expect(c.get(src, cps('あいう'))).rejects.toThrow('boom');
    expect(await entries()).toHaveLength(0);
    fail = false;
    expect((await c.get(src, cps('あいう'))).length).toBeGreaterThan(100);
  });

  test('清舊項目: 這次沒用到又超過 30 天的刪掉, 這次有用到的、還新的留著', async () => {
    const src = await readFile(FONT);
    const a = make();
    await a.get(src, cps('あいう'));
    await a.get(src, cps('かきく'));
    await a.get(src, cps('さしす'));
    const old = new Date(Date.now() - 40 * 86400e3);
    for (const f of await entries()) await utimes(join(dir, f), old, old);
    await writeFile(join(dir, 'dead.123.abcd.tmp'), 'x');
    await utimes(join(dir, 'dead.123.abcd.tmp'), old, old);

    const b = make();
    await b.get(src, cps('あいう'));   // 很舊但這次有用到
    await b.get(src, cps('たちつ'));   // 這次新切的
    expect(await b.prune()).toBe(3);   // かきく、さしす、沒寫完的暫存檔
    expect(await entries()).toHaveLength(2);
    expect(await readdir(dir)).toHaveLength(2);

    calls = 0;
    const c = make();
    await c.get(src, cps('あいう'));
    await c.get(src, cps('たちつ'));
    expect(calls).toBe(0);
    await c.get(src, cps('かきく'));
    expect(calls).toBe(1);
  });
});
