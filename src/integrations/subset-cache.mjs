// 字型小檔的 build 快取 (N94): page-fonts.mjs 每次 build 要切快 900 次字 (113 頁 × 5 個像素字 + 粉圓),
// 切字 + woff2 壓縮是 wasm 一個一個算, build 從 9 秒變 2 分鐘。內容沒變的頁其實每次切出來都一樣, 所以:
//   1. 同一次 build 裡 (來源檔, 字集) 一樣的只切一次 (很多頁用到某個字型的字一模一樣)
//   2. 切好的 woff2 存在 node_modules/.cache/page-fonts/<key>.bin, 下次 build key 一樣就直接讀
// key = 會影響輸出的東西全部: 來源字型檔的內容、字集 (排序過的 code point)、切字選項、subset-font / harfbuzzjs /
// fontverter / wawoff2 的版本。少一樣就可能拿到錯的檔, 所以版本讀不到時整個快取關掉 (照舊每次切), 不猜。
// 快取只是省時間: 讀不到、檔案壞掉、寫不進去都退回重切, 不擋 build。
import { readFile, writeFile, rename, mkdir, readdir, stat, unlink, utimes } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const FORMAT = 1;                 // 快取檔的格式 / key 的算法有改就加一, 舊的全部失效
const MAX_AGE_DAYS = 30;          // 這次 build 沒用到、又這麼久沒人用的項目清掉
const MAX_ENTRIES = 6000;         // 清完還超過這個數, 從最舊的沒用到的開始刪 (一次 build 大約 700 個, 一個 1~40 KB)
const sha256 = (/** @type {string | Uint8Array} */ b) => createHash('sha256').update(b).digest();

/** 套件的版本: 從它的進入點往上找到自己的 package.json (不靠 node_modules 的擺法, 巢狀安裝也找得到) */
async function versionOf(/** @type {string} */ name, /** @type {string} */ from) {
  let dir = dirname(createRequire(from).resolve(name));
  for (;;) {
    try {
      const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf-8'));
      if (pkg.name === name && pkg.version) return { version: /** @type {string} */ (pkg.version), file: join(dir, 'package.json') };
    } catch { /* 這層沒有, 往上 */ }
    const up = dirname(dir);
    if (up === dir) throw new Error(`找不到 ${name} 的 package.json`);
    dir = up;
  }
}

/** 會影響切出來的檔的套件版本; 有一個讀不到就回 null (= 不用快取) */
export async function depVersions() {
  try {
    const sub = await versionOf('subset-font', import.meta.url);
    // harfbuzzjs、fontverter 要的是 subset-font 實際載到的那一份, wawoff2 (woff2 壓縮) 是 fontverter 的
    const hb = await versionOf('harfbuzzjs', sub.file), fv = await versionOf('fontverter', sub.file);
    const w2 = await versionOf('wawoff2', fv.file);
    return { 'subset-font': sub.version, harfbuzzjs: hb.version, fontverter: fv.version, wawoff2: w2.version };
  } catch { return null; }
}

/**
 * @param {{ srcHash: string, cps: Iterable<number>, options: Record<string, unknown>, versions: Record<string, string> }} p
 *   srcHash = 來源字型檔內容的 sha256 (hex); cps 的順序、重複不影響 (切出來的檔也不看順序)
 */
export function subsetKey({ srcHash, cps, options, versions }) {
  const sorted = [...new Set(cps)].sort((a, b) => a - b);
  const sortKeys = (/** @type {Record<string, unknown>} */ o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  return sha256(JSON.stringify({ format: FORMAT, src: srcHash, cps: sorted, options: sortKeys(options), versions: sortKeys(versions) })).toString('hex');
}

/**
 * @param {{
 *   dir: string,
 *   subset: (src: Buffer, text: string, options: any) => Promise<Buffer | Uint8Array>,
 *   versions: Record<string, string> | null,
 *   options?: Record<string, unknown>,
 *   disk?: boolean,
 *   maxEntries?: number,
 *   maxAgeDays?: number,
 * }} p  versions = null 或 disk = false: 不讀不寫硬碟, 只做同一次 build 裡的去重
 */
export function createSubsetCache({ dir, subset, versions, options = { targetFormat: 'woff2' }, disk = true, maxEntries = MAX_ENTRIES, maxAgeDays = MAX_AGE_DAYS }) {
  const useDisk = disk && !!versions;
  const stats = { hit: 0, cut: 0, reused: 0, bad: 0, ms: 0 };
  /** @type {WeakMap<object, string>} */
  const srcHashes = new WeakMap();
  /** @type {Map<string, Promise<Buffer>>} */
  const mem = new Map();
  const used = new Set();
  let ready = false, writable = true;

  /** 快取檔 = 內容的 sha256 (32 bytes) + woff2; 對不上 (寫到一半、被截斷、被改過) 就當沒有 */
  async function read(/** @type {string} */ key) {
    let raw;
    try { raw = await readFile(join(dir, key + '.bin')); } catch { return null; }
    const body = raw.subarray(32);
    if (raw.length <= 32 || !sha256(body).equals(raw.subarray(0, 32))) { stats.bad++; return null; }
    return body;
  }

  /** 先寫暫存檔再 rename: 同時兩個 build、寫到一半被砍, 都不會留下半個檔給下次讀 */
  async function write(/** @type {string} */ key, /** @type {Buffer} */ body) {
    if (!writable) return;
    const tmp = join(dir, `${key}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      if (!ready) { await mkdir(dir, { recursive: true }); ready = true; }
      await writeFile(tmp, Buffer.concat([sha256(body), body]));
      await rename(tmp, join(dir, key + '.bin'));
    } catch {
      writable = false;   // 唯讀的檔案系統之類: 這次 build 不再試
      await unlink(tmp).catch(() => {});
    }
  }

  // stats.ms = 有切字 / 讀快取在跑的時間 (牆鐘): 同時叫好幾個 (N98 的 worker 平行切) 算一份, 不是每一次各自的加總; 一個一個叫的時候兩種算法一樣
  let inFlight = 0, since = 0;

  /** @param {Buffer} src 來源字型檔 @param {number[]} cps 要留的字 */
  async function get(src, cps) {
    if (!inFlight++) since = performance.now();
    try {
      let srcHash = srcHashes.get(src);
      if (!srcHash) srcHashes.set(src, srcHash = sha256(src).toString('hex'));
      const sorted = [...new Set(cps)].sort((a, b) => a - b);
      const key = subsetKey({ srcHash, cps: sorted, options, versions: versions ?? {} });
      const had = mem.get(key);
      if (had) { stats.reused++; return await had; }
      const p = (async () => {
        if (useDisk) {
          const hit = await read(key);
          if (hit) {
            stats.hit++; used.add(key);
            const now = new Date();
            utimes(join(dir, key + '.bin'), now, now).catch(() => {});   // 還有人在用 → 清舊檔時不會輪到它
            return hit;
          }
        }
        const buf = Buffer.from(await subset(src, String.fromCodePoint(...sorted), options));
        stats.cut++;
        if (useDisk) { used.add(key); await write(key, buf); }
        return buf;
      })();
      mem.set(key, p);
      p.catch(() => mem.delete(key));   // 切失敗的不留, 下一頁再試一次 (跟沒有快取時一樣)
      return await p;
    } finally { if (!--inFlight) stats.ms += performance.now() - since; }
  }

  /** build 最後叫一次: 沒寫完的暫存檔、太久沒用的、超過上限的清掉。失敗就算了。 */
  async function prune(now = Date.now()) {
    if (!useDisk) return 0;
    let removed = 0;
    const rm = async (/** @type {string} */ file) => { try { await unlink(file); removed++; } catch { /* 刪不掉就留著 */ } };
    try {
      /** @type {{ file: string, mtime: number }[]} */
      const idle = [];
      let kept = 0;
      for (const name of await readdir(dir)) {
        const file = join(dir, name);
        const st = await stat(file).catch(() => null);
        if (!st?.isFile()) continue;
        if (name.endsWith('.tmp')) {
          if (now - st.mtimeMs > 3600e3) await rm(file);   // 一小時前的暫存檔 = 那次 build 早就死了
          continue;
        }
        if (!name.endsWith('.bin')) continue;
        if (used.has(name.slice(0, -4))) { kept++; continue; }
        if (now - st.mtimeMs > maxAgeDays * 86400e3) { await rm(file); continue; }
        idle.push({ file, mtime: st.mtimeMs });
      }
      idle.sort((a, b) => a.mtime - b.mtime);
      for (let i = 0; kept + idle.length - i > maxEntries && i < idle.length; i++) await rm(idle[i].file);
    } catch { /* 資料夾還不存在之類 */ }
    return removed;
  }

  return { get, prune, stats, enabled: useDisk };
}
