// 切字的 worker (N98): subset-pool.mjs 開幾條這個, 主執行緒把 (來源字型, 字集) 丟過來, 這裡切完丟回去。
// harfbuzz / woff2 壓縮都是 wasm 同步算, 一條 thread 一次只能切一個 → 一條 worker 自己載一份 wasm, 幾條就幾倍。
// 來源字型 (每個 94~169 KB) 只在第一次用到時傳過來, 之後用主執行緒給的編號認 (不然 700 次每次都複製一份)。
// 切壞了 (字型檔有問題之類) 把錯誤丟回去, 主執行緒照沒有 worker 時那樣當成這一次切字失敗; worker 本身掛掉是主執行緒那邊處理。
import { parentPort } from 'node:worker_threads';
import subsetFont from 'subset-font';

/** @type {Map<number, Buffer>} 主執行緒給的編號 → 來源字型 */
const srcs = new Map();

parentPort?.on('message', async (/** @type {{ id: number, srcId: number, src?: Uint8Array, text: string, options: any }} */ m) => {
  try {
    if (m.src) srcs.set(m.srcId, Buffer.from(m.src.buffer, m.src.byteOffset, m.src.byteLength));
    const src = srcs.get(m.srcId);
    if (!src) throw new Error(`worker 沒收到來源字型 #${m.srcId}`);
    const buf = await subsetFont(src, m.text, m.options);
    // 複製成剛好大小的 Uint8Array 再傳: Buffer 小的時候是共用一塊 8 KB 的切片, 直接傳會把整塊都複製過去
    parentPort?.postMessage({ id: m.id, buf: new Uint8Array(buf) });
  } catch (e) {
    parentPort?.postMessage({ id: m.id, error: e instanceof Error ? e.message : String(e) });
  }
});
