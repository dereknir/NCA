/* /api/stats — 「本週 NCA」面板的資料 (Vercel Function)。
 * 伺服器端拿 GOATCOUNTER_KEY (Vercel 的環境變數, 不進程式碼) 去讀 GoatCounter, 整理成面板要的樣子 (api/_stats.js)。
 * 回應讓 Vercel 的 CDN 快取一小時 (過期後一天內先給舊的、背景再更新), 所以不管多少人點放大鏡, GoatCounter 一小時只會被讀一輪
 * (一輪大約 4–6 次請求, GoatCounter 限制每秒 4 次, 這裡每次間隔 0.3 秒)。
 * Vercel 上還沒設 GOATCOUNTER_KEY: 回 503 { ok: false, reason: 'not-configured' }, 面板會寫「還沒有資料」。
 * key 只開「讀統計」(和唯讀的匯出), 只給 derekk.goatcounter.com 這個站。 */
import { weekly } from './_stats.js';

const SITE = process.env.GOATCOUNTER_SITE || 'derekk';   // GoatCounter 的站台代號 (https://<代號>.goatcounter.com), 跟 site-shell.js 的 GC_CODE 同一個
const KEY = process.env.GOATCOUNTER_KEY || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!KEY || !SITE) {
    res.setHeader('Cache-Control', 'public, s-maxage=300');
    return res.status(503).send(JSON.stringify({ ok: false, reason: 'not-configured' }));
  }
  const base = `https://${SITE}.goatcounter.com/api/v0`;
  let calls = 0;
  const get = async (path) => {
    if (calls++) await sleep(300);
    const r = await fetch(base + path, { headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json' } });
    if (!r.ok) {
      // GoatCounter 自己的錯誤訊息只寫進 Vercel 的紀錄 (不公開), 先把 key 遮掉; 公開的回應只說狀態碼和路徑
      const why = (await r.text().catch(() => '')).replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ').trim().split(KEY).join('***').slice(-200);
      console.error('goatcounter', r.status, path.split('?')[0], why);
      throw new Error(`goatcounter ${r.status} ${path.split('?')[0]}`);
    }
    return r.json();
  };
  try {
    const data = await weekly(get, Date.now());
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(JSON.stringify({ ...data, updated: new Date().toISOString() }));
  } catch (e) {
    res.setHeader('Cache-Control', 'public, s-maxage=60');
    return res.status(502).send(JSON.stringify({ ok: false, reason: 'upstream', detail: String(e.message || e).slice(0, 120) }));
  }
}
