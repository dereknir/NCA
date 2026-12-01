// 切字平行化 (N98): 冷 build (沒有 N94 的快取) 要切 700 次字, 一次 ~150 ms, 全部在主執行緒排隊 = 快 2 分鐘。
// 切字是 wasm 同步算的, 一條 thread 一次一個; 所以開幾條 worker_threads (subset-worker.mjs), 每條自己一份 wasm,
// 主執行緒只負責派工、收結果、寫檔、進快取。4 核的機器 (GitHub 的 runner 也是) 開 4 條。
// 幾條: PAGE_FONTS_WORKERS=N 指定, 0 = 不開 (完全照原本在主執行緒一個一個切); 沒設 = min(CPU 數, 4)。
// 這只是省時間, 不能因為它壞掉而讓 build 掛掉或切出不一樣的檔:
//   - worker 起不來 (檔案不見、環境不給開 thread) 或中途死掉: 它手上的、還沒派的工作全部退回主執行緒自己切, 一樣的結果
//   - worker 回報「切字失敗」(來源檔壞了之類): 照沒有 worker 時那樣把錯誤丟給呼叫的人, 那頁照舊用大檔
//   - 切出來的檔逐 byte 跟主執行緒切的一樣 (同一份 subset-font、同樣的輸入; 驗過 708 個小檔)
// 快取 (subset-cache.mjs) 不知道 worker 的存在: 它拿到的 subset 函式長得跟 subset-font 一樣, 只是可以同時叫很多次。
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';

const MAX_WORKERS = 4;   // 再多也沒用: 切字 700 次分 4 條已經剩 ~30 秒, 其餘是讀寫檔、跑 Astro

/** 要開幾條: 看環境變數, 沒設就照 CPU 數 (最多 MAX_WORKERS) */
export function workerCount(env = process.env) {
  const v = env.PAGE_FONTS_WORKERS;
  if (v !== undefined && v !== '') {
    const n = Number(v);
    if (Number.isInteger(n) && n >= 0) return Math.min(n, 64);
  }
  let cpus = 1;
  try { cpus = availableParallelism(); } catch { /* 拿不到就當 1 */ }
  return Math.max(0, Math.min(cpus, MAX_WORKERS));
}

/**
 * @param {{
 *   workers?: number,
 *   subset: (src: Buffer, text: string, options: any) => Promise<Buffer | Uint8Array>,
 *   file?: URL | string,
 *   logger?: { warn: (s: string) => void },
 * }} p  subset = 主執行緒自己切的那個函式 (沒有 worker、worker 掛了都用它); file = worker 的檔
 * @returns {{ subset: (src: Buffer, text: string, options: any) => Promise<Buffer>, close: () => Promise<void>, stats: { workers: number, byWorker: number, byMain: number, died: number } }}
 */
export function createSubsetPool({ workers = workerCount(), subset, file = new URL('./subset-worker.mjs', import.meta.url), logger }) {
  const stats = { workers: 0, byWorker: 0, byMain: 0, died: 0 };
  // 主執行緒自己切的時候一個接一個 (跟原本完全一樣的路徑, 不同時跑兩個)
  let mainChain = Promise.resolve();
  const onMain = (/** @type {Buffer} */ src, /** @type {string} */ text, /** @type {any} */ options) => {
    const p = mainChain.then(() => subset(src, text, options)).then(b => { stats.byMain++; return Buffer.from(b); });
    mainChain = p.then(() => {}, () => {});
    return p;
  };
  const closeMain = async () => { await mainChain; };
  if (!(workers > 0)) return { subset: onMain, close: closeMain, stats };

  /** @typedef {{ id: number, src: Buffer, text: string, options: any, resolve: (b: Buffer) => void, reject: (e: Error) => void }} Job */
  /** @type {Job[]} */
  const queue = [];
  /** @type {{ w: Worker, job: Job | null, known: Set<number>, dead: boolean }[]} */
  const pool = [];
  /** @type {WeakMap<Buffer, number>} 來源字型 → 編號 (worker 那邊用這個認, 每條只傳一次) */
  const srcIds = new WeakMap();
  let nextId = 1, nextSrc = 1;

  /** 這條 worker 不能用了: 手上的工作退回主執行緒; 一條都不剩時排隊的也全部退回 */
  function drop(/** @type {typeof pool[number]} */ slot, /** @type {unknown} */ why) {
    if (slot.dead) return;
    slot.dead = true; stats.died++;
    const last = pool.every(s => s.dead);
    const job = slot.job; slot.job = null;
    logger?.warn(`切字的 worker 掛了${job ? ', 它手上的工作退回主執行緒切' : ''}${last ? ', 剩下的全部在主執行緒切' : ''} (${why instanceof Error ? why.message : why})`);
    if (job) onMain(job.src, job.text, job.options).then(job.resolve, job.reject);
    slot.w.terminate().catch(() => {});
    if (last) for (const j of queue.splice(0)) onMain(j.src, j.text, j.options).then(j.resolve, j.reject);
  }

  for (let i = 0; i < workers; i++) {
    let w;
    try { w = new Worker(file); } catch (e) { logger?.warn(`切字的 worker 開不起來, 照舊在主執行緒切 (${e instanceof Error ? e.message : e})`); break; }
    const slot = { w, job: /** @type {Job | null} */ (null), known: new Set(), dead: false };
    pool.push(slot);
    stats.workers++;
    w.on('message', (/** @type {{ id: number, buf?: Uint8Array, error?: string }} */ m) => {
      const job = slot.job;
      if (!job || job.id !== m.id) return;   // 不是在等的 (不該發生), 不理
      slot.job = null;
      if (m.buf) { stats.byWorker++; job.resolve(Buffer.from(m.buf.buffer, m.buf.byteOffset, m.buf.byteLength)); }
      else job.reject(new Error(m.error ?? '切字失敗'));
      pump();
    });
    w.on('error', e => drop(slot, e));
    w.on('exit', code => drop(slot, `exit ${code}`));
  }
  // 一條都開不起來 (new Worker 直接丟錯): 整個照原本的路徑
  if (!pool.length) return { subset: onMain, close: closeMain, stats };

  /** 有空的 worker 就派下一個 */
  function pump() {
    for (const slot of pool) {
      if (slot.dead || slot.job) continue;
      const job = queue.shift();
      if (!job) return;
      slot.job = job;
      let srcId = srcIds.get(job.src);
      if (!srcId) srcIds.set(job.src, srcId = nextSrc++);
      const first = !slot.known.has(srcId);
      if (first) slot.known.add(srcId);
      try {
        slot.w.postMessage({ id: job.id, srcId, src: first ? job.src : undefined, text: job.text, options: job.options });
      } catch (e) { drop(slot, e); }
    }
  }

  return {
    subset: (src, text, options) => new Promise((resolve, reject) => {
      if (pool.every(s => s.dead)) { onMain(src, text, options).then(resolve, reject); return; }
      queue.push({ id: nextId++, src, text, options, resolve, reject });
      pump();
    }),
    async close() {
      // 還沒做完的退回主執行緒做完 (正常用法 close 之前都已經 await 過了, 這只是保險); 關掉不算掛掉
      for (const slot of pool) {
        if (slot.dead) continue;
        slot.dead = true;
        const job = slot.job; slot.job = null;
        if (job) onMain(job.src, job.text, job.options).then(job.resolve, job.reject);
      }
      for (const j of queue.splice(0)) onMain(j.src, j.text, j.options).then(j.resolve, j.reject);
      await Promise.all(pool.map(s => s.w.terminate().catch(() => {})));
      // 退回來的也要切完才算關好 (不然 close() 回來了主執行緒還在背景切, 印出來的數字也少算)
      await mainChain;
    },
    stats,
  };
}
