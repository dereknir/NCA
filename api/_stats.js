/* 「本週 NCA」的統計: 從 GoatCounter 讀這 7 天 (和再前 7 天) 的數字, 整理成面板要的樣子。
 * 只做計算, 不碰網路: 讀資料的函式 (get) 從外面傳進來, 測試可以換成假資料。api/stats.js 才是 Vercel 的入口。
 * 底線開頭的檔案 Vercel 不會把它當成一個網址。
 *
 * GoatCounter 只算「訪次」: 同一個人同一個路徑 8 小時內只算一次 (事件也一樣)。所以:
 * - 完整 Live 的聆聽時數: 播放器聽滿第 n 分鐘送一筆 listen-<歌>-<n>, 各分鐘的人數加起來 = 這首歌被聽了幾分鐘
 * - 歌詞頁: /translations/<歌>/ 的訪次
 * - 國家、從哪裡點進來: 只給百分比 */

export const DAY = 864e5;
const LISTEN = /^listen-(nishina-[a-z0-9-]+?)-(\d+)$/;
const LYRICS = /^\/translations\/(nishina-[a-z0-9-]+)\/?$/;

/** 把時間往下對齊到整點 (GoatCounter 要整點) */
export const hour = (ms) => new Date(Math.floor(ms / 36e5) * 36e5).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** 一段時間內所有路徑的訪次 (含事件)。一次最多 100 個路徑, 有 more 就把拿過的排除掉再要下一頁 */
export async function allHits(get, start, end, maxPages = 8) {
  const out = []; const seen = [];
  for (let p = 0; p < maxPages; p++) {
    const q = new URLSearchParams({ start, end, limit: '100' });
    if (seen.length) q.set('exclude_paths', seen.join(','));
    const r = await get(`/stats/hits?${q}`);
    for (const h of r.hits || []) { out.push(h); seen.push(h.path_id); }
    if (!r.more || !(r.hits || []).length) break;
  }
  return out;
}

/** 每首歌這段時間被聽了幾分鐘 */
export function listenMinutes(hits) {
  const m = {};
  for (const h of hits) {
    const x = LISTEN.exec(h.path || '');
    if (x) m[x[1]] = (m[x[1]] || 0) + (h.count || 0);
  }
  return m;
}

/** 每首歌的歌詞頁訪次 */
export function lyricVisits(hits) {
  const m = {};
  for (const h of hits) {
    if (h.event) continue;
    const x = LYRICS.exec(h.path || '');
    if (x) m[x[1]] = (m[x[1]] || 0) + (h.count || 0);
  }
  return m;
}

const top = (m, n) => Object.entries(m).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n);

/** 這週突然變多的歌: 比上週多最多的那首, 要至少 5 次、而且至少是上週的兩倍; 已經在前 5 名的不算 (面板上看得到了) */
export function rising(now, before, exclude = []) {
  let best = null;
  for (const [song, n] of Object.entries(now)) {
    if (exclude.includes(song)) continue;
    const b = before[song] || 0;
    if (n < 5 || n < 2 * Math.max(b, 1)) continue;
    const gain = n - b;
    if (!best || gain > best.gain || (gain === best.gain && song < best.song)) best = { song, now: n, before: b, gain };
  }
  return best && { song: best.song, now: best.now, before: best.before };
}

/** 依 count 算百分比 (四捨五入到整數), 前 n 名之外併成「其他」 */
export function shares(stats, n = 5, label = (s) => s.name) {
  const rows = (stats || []).filter((s) => s.count > 0);
  const total = rows.reduce((a, s) => a + s.count, 0);
  if (!total) return [];
  const merged = {};
  for (const s of rows) { const k = label(s); merged[k] = (merged[k] || 0) + s.count; }
  const list = Object.entries(merged).sort((a, b) => b[1] - a[1]);
  const head = list.slice(0, n), rest = list.slice(n).reduce((a, [, c]) => a + c, 0);
  const out = head.map(([name, c]) => ({ name, pct: Math.round((c / total) * 100) }));
  if (rest) out.push({ name: '其他', pct: Math.round((rest / total) * 100) });
  return out;
}

// 國家: GoatCounter 給 ISO 代碼 (id) 和英文名, 常見的換成中文
const COUNTRY = { TW: '台灣', JP: '日本', HK: '香港', MO: '澳門', CN: '中國', US: '美國', CA: '加拿大', GB: '英國', AU: '澳洲', NZ: '紐西蘭',
  SG: '新加坡', MY: '馬來西亞', KR: '韓國', TH: '泰國', PH: '菲律賓', VN: '越南', ID: '印尼', DE: '德國', FR: '法國', NL: '荷蘭' };
export const countryName = (s) => COUNTRY[(s.id || '').toUpperCase()] || s.name || '其他';

// 從哪裡點進來: 網域整理成平台名; 認不得的歸「其他網站」
const REF = [
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/i, 'X'], [/instagram/i, 'Instagram'], [/threads\.(net|com)/i, 'Threads'],
  [/facebook|fb\.com|messenger/i, 'Facebook'], [/youtube|youtu\.be/i, 'YouTube'], [/^google$|google\./i, 'Google'],
  [/bing/i, 'Bing'], [/yahoo/i, 'Yahoo'], [/duckduckgo/i, 'DuckDuckGo'], [/ptt\.cc/i, 'PTT'], [/dcard/i, 'Dcard'],
  [/line\.me|^line$/i, 'LINE'], [/discord/i, 'Discord'], [/reddit/i, 'Reddit'], [/bsky|bluesky/i, 'Bluesky'], [/plurk/i, 'Plurk'],
  [/^(\(none\)|)$/i, '直接造訪'],
];
export const refName = (s) => { const n = (s.name || '').trim(); for (const [re, v] of REF) if (re.test(n)) return v; return '其他網站'; };

/** 整份面板資料。now = 結束時間 (ms) */
export async function weekly(get, now) {
  const end = hour(now), start = hour(now - 7 * DAY), prev = hour(now - 14 * DAY);
  const hitsNow = await allHits(get, start, end);
  const hitsBefore = await allHits(get, prev, start);
  const [locs, refs] = [await get(`/stats/locations?${new URLSearchParams({ start, end, limit: '20' })}`),
    await get(`/stats/toprefs?${new URLSearchParams({ start, end, limit: '20' })}`)];
  const lyr = lyricVisits(hitsNow), lyrTop = top(lyr, 5);
  return {
    ok: true,
    range: { start, end },
    listen: top(listenMinutes(hitsNow), 5).map(([song, min]) => ({ song, min })),
    lyrics: lyrTop.map(([song, n]) => ({ song, n })),
    rising: rising(lyr, lyricVisits(hitsBefore), lyrTop.map(([s]) => s)),
    countries: shares(locs.stats, 5, countryName),
    refs: shares(refs.stats, 5, refName),
  };
}
