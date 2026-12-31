// 指定頁面自己的粉圓小檔 (N49): build 完照「這頁實際印出來的字」從共用切片裡挑出來另外存一份。
//
// 年度回顧一頁會抓 12 片粉圓 (~533KB), 但每片其實只用到幾個字。歌詞頁的做法 (N17) 是 build_pixel_fonts.py
// 從粉圓原檔切一個每首歌的檔, 可是年度回顧的內容每天跟著資料排程變 (新場次、地名), 那條排程不會重切字型。
// 所以這裡改在 build 的時候做, 不用 workflow 也不用原檔 (fonts_src/ 不在 git 裡):
//   1. 讀 dist 裡這頁的 HTML, 抓出畫面上的字
//   2. 照 site-shell.css 的 unicode-range 找出每個字在哪一片; 第 0 片全站共用 (多半已經快取), 不動
//   3. 其他片各自用 subset-font 切成只剩這頁的字 → dist/fonts/openhuninn/page/<hash>.woff2
//   4. 在 </head> 前面宣告 (同一個 'READ', 在 site-shell.css 後面 → 這些字先用小檔)
//      <style data-page-font>: ClientRouter 換頁時 site-shell.js 靠這個認出來 (N60)
// 沒收到的字 (例如 JS 之後才塞進來的) 照舊從共用切片補, 不會掉到後備字型。
// 一片切一個檔而不是合成一個: harfbuzz 只能切不能合併, 每個小檔 1~3KB, 多幾個請求換掉 ~380KB。
// 檔名是內容的 hash, 資料一變字就跟著變, 快取不會吃到舊檔。dev server 不經過這裡 → 照舊用共用切片。
// 這只是省流量: 讀不到 CSS、切字失敗都只 warn, 那頁留著共用切片照樣能看, 不擋整個 build / 部署。
// 切字很慢 (一次幾十 ms, 一次 build 快九百次): 一律經過 subset-cache.mjs — 同一份 (來源檔, 字集) 只切一次,
// 切好的存在 node_modules/.cache/page-fonts/, 下次 build 內容沒變的直接讀 (N94)。PAGE_FONTS_CACHE=0 可以關掉硬碟那層。
// 快取沒有的 (冷 build: GitHub 檢查每次都是) 交給幾條 worker 同時切 (subset-pool.mjs, N98): 每頁每套字要切什麼先全部算好丟給快取,
// 再照原本的順序一頁一頁等結果、寫檔, 所以切出來的檔、HTML 跟一個一個切的逐 byte 一樣。PAGE_FONTS_WORKERS=0 回到原本一個一個切。
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join, sep } from 'node:path';
import subsetFont from 'subset-font';
import fontverter from 'fontverter';
import harfbuzz from 'harfbuzzjs';
import { createSubsetCache, depVersions } from './subset-cache.mjs';
import { createSubsetPool } from './subset-pool.mjs';

const CSS = 'public/css/site-shell.css';
const CACHE_DIR = 'node_modules/.cache/page-fonts';
// 切出來的小檔也是散布出去的字型檔, 授權資訊要跟著: harfbuzz 預設只留 name 表的 0~6 (著作權、名稱、版本),
// 另外指定留 7 商標、10 說明 (從哪一套切出來的)、13 授權說明、14 授權網址。來源檔沒有的欄位 (像素字沒有 7) 就是沒有。
// 一個檔多 0.1~0.4 KB。選項算進快取的 key, 改了這裡舊的快取自動不用
export const SUBSET_OPTIONS = { targetFormat: 'woff2', preserveNameIds: [7, 10, 13, 14] };
// readdir 在 Windows 回的是「year\2026\index.html」: 下面都用「/」比對資料夾 (pages / pixelSkip / pixelData 的設定也是「/」),
// 不換的話本機 build 子資料夾的頁全部比不到 (粉圓小檔沒切、JS 畫的頁沒收資料裡的字), 跟線上 (Linux) 的結果不一樣
const slash = (/** @type {string} */ f) => sep === '/' ? f : f.replaceAll(sep, '/');
const FACE = /@font-face\s*\{[^}]*font-family:\s*'READ'[^}]*url\('(\/fonts\/openhuninn\/oh-\d+\.woff2)'\)[^}]*unicode-range:\s*([^;]+);[^}]*\}/g;

/** "U+21-7E, U+A9" → Set<code point> */
function parseRange(/** @type {string} */ s) {
  const out = new Set();
  for (const part of s.split(',')) {
    const m = part.trim().match(/^U\+([0-9A-F]+)(?:-([0-9A-F]+))?$/i);
    if (!m) continue;
    const a = parseInt(m[1], 16), b = m[2] ? parseInt(m[2], 16) : a;
    for (let c = a; c <= b; c++) out.add(c);
  }
  return out;
}

/** @param {number[]} cps */
function toRange(cps) {
  const s = [...new Set(cps)].sort((a, b) => a - b), out = [];
  const hex = (/** @type {number} */ n) => n.toString(16).toUpperCase();
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(i === j ? `U+${hex(s[i])}` : `U+${hex(s[i])}-${hex(s[j])}`);
    i = j;
  }
  return out.join(', ');
}

/** 頁面資料裡某個欄位的字 (例 zh): 內容整個是 JS 從內嵌資料畫的頁, HTML 裡只有這份資料, 而且只有那個欄位用粉圓 */
function fieldText(/** @type {string} */ html, /** @type {string} */ field) {
  return [...html.matchAll(new RegExp(`"${field}":\\s*("(?:[^"\\\\]|\\\\.)*")`, 'g'))].map(m => JSON.parse(m[1])).join('');
}

/** 畫面上看得到的字: 標籤之間的文字 + CSS 的 content: '…' (script 內容、屬性不算) */
function pageText(/** @type {string} */ html) {
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('');
  const content = [...css.matchAll(/content:\s*(?:"([^"]*)"|'([^']*)')/g)].map(m => m[1] ?? m[2]).join('');
  // 輸入框的提示字、按鈕的 value 也是畫在畫面上的字 (title / aria-label 不是用網頁字型畫的, 不用)
  // data-xxx='{…}' 是塞給元件的資料 (完整 Live 的歌詞在 data-song), JS 會整包畫出來
  const attrs = [...html.matchAll(/\s(?:placeholder|value)="([^"]*)"|\sdata-[\w-]+="((?:\{|\[)[^"]*)"/g)].map(m => m[1] ?? m[2]).join(' ');
  const body = (html + ' ' + attrs)
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[e]);
  return body + content;
}

// ── 像素字 (N74) ──────────────────────────────────────────────────────────────
// 像素字 (PX-ZH / PX-JA / PX10-*) 跟 DotGothic16 是全站一個大檔 (94~169 KB), 每頁 preload 兩三個就 300 KB 起跳,
// 但一頁實際用到的字只有幾百個。做法跟上面粉圓一樣: build 完照這頁印出來的字各切一個小檔
// → dist/fonts/pixel/page/<hash>.woff2, 在 </head> 前用同一個 family 名 + unicode-range 宣告 (<style data-page-px>),
// preload 也換成小檔。沒收到的字 (指令列打的字、JS 之後才塞的字) 照舊從 site-shell.css 的全站大檔補。
// 兩個前提, 少一個就白切 (小檔 + 大檔都抓):
//   1. 大檔的宣告原本沒有 unicode-range = 「什麼字都歸我」, 頁面上只要有一個像素字沒有的字 (emoji、✦、空白以外的怪符號)
//      瀏覽器就去抓大檔找。所以 build 時順手在 dist 的 site-shell.css 給大檔補上 unicode-range (照字型檔的 cmap;
//      U+3000 以上整段算, 不然五份清單 CSS 會胖 100 KB)。
//      空白 (U+20): 像素字子集有自己的空白 (build_pixel_fonts.py 另外收的), 大檔照 cmap 收、小檔也一定收到 (頁面上一定有空白);
//      小檔宣告在後面、先試, 所以不會為了空白去抓大檔。行高照「第一個 unicode-range 收空白的字型」算 = 小檔, 行高數字跟大檔一樣,
//      版面才不會變。所以用 site-shell.css 的頁全部都要切。(以前子集沒有空白: 大檔不收空白, 空白掉到後備字型)
//   2. 外殼 JS 之後才畫的字 (選單、指令列說明: site-shell.js 裡的字串 + site-index.json) 每頁都要收進小檔。
const PX_FACES = [
  { family: 'PX-ZH', url: '/fonts/pixel/fp12-site-zh_hant.woff2' },
  { family: 'PX-JA', url: '/fonts/pixel/fp12-site-ja.woff2' },
  { family: 'PX10-ZH', url: '/fonts/pixel/fp10-site-zh_hant.woff2' },
  { family: 'PX10-JA', url: '/fonts/pixel/fp10-site-ja.woff2' },
  { family: 'DotGothic16', url: '/fonts/dotgothic16/dg16-site.woff2', extra: ' font-weight: 400; font-style: normal;' },
];

/** 程式的註解不會畫到畫面上 */
const noComment = (/** @type {string} */ js) => js.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/.*$/gm, ' ');
const INLINE_MAX = 600;   // 一段 script 裡不同的非英數字超過這個數 = 資料, 不是介面文字

/**
 * 頁面自己的 <script> 裡的字 (JS 之後才畫上去的: 歌詞頁快捷鍵說明的「羅馬拼音」、完整 Live 的歌單)。
 * follow = 內容整個是 JS 畫的頁 (年表 / 公演清單 / 足跡 / 扭蛋): script 裡 fetch / import 的站內 json、js 也收, 只跟一層
 * (扭蛋: objects.json、machine.js)。這些字不收的話小檔 + 大檔都抓, 比沒切還胖。
 */
async function scriptData(/** @type {string} */ html, /** @type {string} */ root, /** @type {boolean} */ follow) {
  const unesc = (/** @type {string} */ s) => s.replace(/\\u\{([0-9a-f]+)\}/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  // 不是 follow 的頁: 字很多的 script 是整包資料 (星圖的星點、KWIC 的語料, 滑過去 / 搜尋才會畫其中幾個字), 全收的話小檔比大檔還大 → 不收,
  // 真的畫到再從大檔補。type="application/json" 的內嵌資料 (完整 Live 歌單) 是整包都會畫的, 照收; 標了 data-later 的 (星圖的歌詞) 由 laterFonts 另外切。
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(m => !/\bsrc=|ld\+json|data-later/.test(m[1]))
    .map(m => /application\/json/.test(m[1]) ? m[2] : noComment(m[2]))
    .filter(t => follow || /^\s*[[{]/.test(t) || new Set(t.replace(/[\x00-\x7f]/g, '')).size <= INLINE_MAX).join('\n');
  let out = unesc(inline);
  if (follow) for (const ref of new Set([...inline.matchAll(/['"`](\/[\w\-./]+\.(?:json|js))['"`]/g)].map(m => m[1]))) {
    if (ref === '/js/site-shell.js' || ref === '/site-index.json') continue;   // shellText 收過了
    // 讀不到就丟出去: 這頁整個不切 (照舊用大檔), 比切一個漏字的小檔好
    const t = await readFile(join(root, ref), 'utf-8');
    out += unesc(ref.endsWith('.js') ? noComment(t) : t);
  }
  return out.replace(/[\x00-\x7f]/g, '');
}

/** 字型檔裡有哪些字 (woff2 → sfnt → cmap) */
async function coverage(/** @type {Buffer} */ woff2) {
  const hb = await harfbuzz;
  const blob = hb.createBlob(await fontverter.convert(woff2, 'sfnt'));
  const face = hb.createFace(blob, 0);
  const cps = new Set(face.collectUnicodes());
  face.destroy(); blob.destroy();
  return cps;
}

/** 大檔的 unicode-range: U+3000 以下照實列, 以上 (假名、漢字、全形) 用 256 字一段的整段 */
function baseRange(/** @type {Set<number>} */ cps, /** @type {Set<number>} */ site, /** @type {Set<number>} */ emoji) {
  const low = [...cps].filter(c => c < 0x3000 && !emoji.has(c)), rows = [...new Set([...cps].filter(c => c >= 0x3000).map(c => c >> 8))].sort((a, b) => a - b);
  // 整段裡「站上有出現、這個字型其實沒有」的字要挖掉 (DotGothic16 沒有「內」, 頁尾有這個字 → 白抓 169 KB 去找)
  // 後面接 U+FE0F 的字 (emoji) 也挖掉, 見 pixelPages 裡 emoji 的說明
  const holes = [...site].filter(c => c >= 0x3000 && (!cps.has(c) || emoji.has(c)) && rows.includes(c >> 8)).sort((a, b) => a - b);
  const hex = (/** @type {number} */ n) => n.toString(16).toUpperCase(), out = [];
  for (let i = 0; i < rows.length; i++) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1] === rows[j] + 1) j++;
    let a = rows[i] << 8;
    const b = (rows[j] << 8) | 0xff;
    for (const h of holes) {
      if (h < a || h > b) continue;
      if (h > a) out.push(a === h - 1 ? `U+${hex(a)}` : `U+${hex(a)}-${hex(h - 1)}`);
      a = h + 1;
    }
    if (a <= b) out.push(a === b ? `U+${hex(a)}` : `U+${hex(a)}-${hex(b)}`);
    i = j;
  }
  return [toRange(low), ...out].join(', ');
}

/** 外殼 JS 會畫出來的字: site-shell.js 的字串 (註解拿掉) + site-index.json (選單、頁名) */
async function shellText(/** @type {string} */ root) {
  const js = noComment(await readFile(join(root, 'js', 'site-shell.js'), 'utf-8'));
  const idx = await readFile(join(root, 'site-index.json'), 'utf-8').catch(() => '');
  return (js + idx.replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))).replace(/[\x00-\x7f]/g, '');
}

/** @param {string} root dist @param {string[]} skip 不處理的資料夾 @param {string[]} dataDirs 內容是 JS 畫的資料夾 @param {any} logger @param {ReturnType<typeof createSubsetCache>} cache */
async function pixelPages(root, skip, dataDirs, logger, cache) {
  /** @type {{ family: string, url: string, extra?: string, src: Buffer, cps: Set<number> }[]} */
  const fonts = [];
  try {
    for (const f of PX_FACES) {
      const src = await readFile(join('public', f.url));
      fonts.push({ ...f, src, cps: await coverage(src) });
    }
  } catch (e) { logger.warn(`像素字讀不到 / 讀不出字集, 跳過 (${e})`); return; }
  const cssFile = join(root, 'css', 'site-shell.css');
  let css, shell;
  try { css = await readFile(cssFile, 'utf-8'); shell = await shellText(root); } catch (e) { logger.warn(`像素字: 讀不到 dist 的 site-shell.css / js, 跳過 (${e})`); return; }
  for (const f of fonts) {
    const at = css.indexOf(`url('${f.url}') format('woff2');`);
    if (at < 0 || css.slice(at, css.indexOf('}', at)).includes('unicode-range')) { logger.warn(`像素字: site-shell.css 裡 ${f.family} 的宣告跟預期不一樣, 跳過`); return; }
  }
  const outDir = join(root, 'fonts', 'pixel', 'page');
  await mkdir(outDir, { recursive: true });
  const all = (await readdir(root, { recursive: true })).map(slash).filter(f => f.endsWith('.html'));
  const skipped = (/** @type {string} */ f) => skip.some(s => f === s || f.startsWith(s + '/'));
  /** @type {Map<string, string>} */
  const jsCache = new Map();
  // 第一輪: 每頁會畫到哪些字 (收不齊的頁 = null, 那頁不切)
  /** @type {Map<string, Set<number> | null>} */
  const pageCps = new Map();
  const site = new Set();
  // 後面接 U+FE0F 的字 (「☀️」= U+2600 U+FE0F): 瀏覽器要的是彩色 emoji, 像素字不是, 小檔試完會接著試同一個 family 的大檔,
  // PX-ZH、PX-JA 各白抓一個 (番外就是這樣多 222 KB), 最後還是用系統的 emoji。全站有這樣用到的字, 大檔的 unicode-range 都不收;
  // 小檔照收 (同一個字沒接 U+FE0F 時還是像素字)。
  /** @type {Set<number>} */
  const emoji = new Set();
  /** @type {Map<number, string>} 第一個用到的頁, 只給 log 用 */
  const emojiAt = new Map();
  for (const rel of all) try {
    const html = await readFile(join(root, rel), 'utf-8');
    if (!html.includes('/css/site-shell.css') || html.includes('data-page-px')) continue;
    // 這頁自己掛的 JS (/_astro/ 元件的 script) 裡的字串: 按鈕切換的字也是之後才畫的
    let own = '';
    for (const m of html.matchAll(/<script\b[^>]*\bsrc="(\/_astro\/[^"?]+\.js)"/g)) {
      if (!jsCache.has(m[1])) jsCache.set(m[1], (await readFile(join(root, m[1]), 'utf-8').catch(() => '')).replace(/[\x00-\x7f]/g, ''));
      own += jsCache.get(m[1]);
    }
    // 外部樣式表的 content: '…' (歌詞頁「羅馬」開關的字是 ::after 畫的)
    for (const m of html.matchAll(/<link\b[^>]*\bhref="(\/(?:_astro|css)\/[^"?]+\.css)"/g)) {
      if (!jsCache.has(m[1])) {
        const css = await readFile(join(root, m[1]), 'utf-8').catch(() => '');
        jsCache.set(m[1], [...css.matchAll(/content:\s*(?:"([^"]*)"|'([^']*)')/g)].map(c => c[1] ?? c[2]).join(''));
      }
      own += jsCache.get(m[1]);
    }
    own += await scriptData(html, root, dataDirs.some(d => rel.startsWith(d + '/')));
    const text = pageText(html) + shell + own;
    // 只認 Unicode 標了 Emoji 的字 (☀ ✈ ❤ ▶ …): 別的字後面剛好接到 U+FE0F 不算, 不然那個字全站都會從大檔消失。英數 (1️⃣ 的 1) 也不挖。
    for (const m of text.matchAll(/(\p{Emoji})\uFE0F/gu)) {
      const c = /** @type {number} */ (m[1].codePointAt(0));
      if (c <= 0x7f) continue;
      if (!emojiAt.has(c)) emojiAt.set(c, rel);
      emoji.add(c);
    }
    const cps = new Set([...text].map(c => /** @type {number} */ (c.codePointAt(0))));
    for (let c = 0x21; c <= 0x7e; c++) cps.add(c);   // 英數符號一律收: 指令列打字、JS 拼出來的數字不用為了一個字去抓大檔
    for (const c of cps) site.add(c);
    pageCps.set(rel, cps);
  } catch (e) {
    pageCps.set(rel, null);
    logger.warn(`${rel}: 像素字收不齊這頁的字, 這頁照舊用全站大檔 (${e})`);
  }
  // 被挖掉的字印出來: 以後哪一頁用 JS 畫了同一個字 (沒接 U+FE0F、build 時又收不到) 會掉成系統字, 看 log 才知道是這裡挖的
  const dug = [...emoji].filter(c => fonts.some(f => f.cps.has(c))).sort((a, b) => a - b);
  if (dug.length) logger.info(`像素字: 當 emoji 用的字大檔不收 (小檔照收): ${dug.map(c => `${String.fromCodePoint(c)} U+${c.toString(16).toUpperCase()} (${emojiAt.get(c)})`).join('、')}`);
  // dist 的 site-shell.css: 大檔補 unicode-range
  for (const f of fonts) {
    const end = css.indexOf('}', css.indexOf(`url('${f.url}') format('woff2');`));
    css = css.slice(0, end) + `unicode-range: ${baseRange(f.cps, site, emoji)}; ` + css.slice(end);
  }
  await writeFile(cssFile, css);
  // 不切的頁 (pixelSkip、上面收不齊的): 補一份「空白歸大檔」的宣告, 行高照像素字算 (像素字子集現在有空白, 大檔的 unicode-range
  // 本來就收 U+20, 這份是保險: 字型檔沒有空白時大檔不收空白, 行高會改從後備字型算)。
  // 上面從大檔挖掉的 emoji 字這裡也加回來 (這些頁沒有小檔可以收)。
  const whole = `<style data-page-px>${fonts.map(f => `@font-face { font-family: '${f.family}'; src: url('${f.url}') format('woff2');${f.extra ?? ''} font-display: swap; unicode-range: ${toRange([0x20, ...[...emoji].filter(c => f.cps.has(c))])}; }`).join('\n')}</style>`;
  let before = 0, after = 0, n = 0;
  // 每頁每套字要切的先全部丟給快取 (N98): 快取沒有的 worker 會同時切好幾個; 下面的迴圈再照原本的順序一頁一頁等結果、寫檔
  /** @type {Map<string, { mine: number[], buf: Promise<Buffer> }[]>} */
  const jobs = new Map();
  for (const [rel, cps] of pageCps) {
    if (!cps || skipped(rel)) continue;
    jobs.set(rel, fonts.map(f => {
      const mine = [...cps].filter(c => f.cps.has(c));
      const buf = cache.get(f.src, mine);
      buf.catch(() => {});   // 失敗的到下面 await 的時候才處理 (那頁照舊用大檔); 這裡先接住, 不然 Node 當成沒人管的 rejection
      return { mine, buf };
    }));
  }
  for (const [rel] of pageCps) {
    const file = join(root, rel);
    let html = await readFile(file, 'utf-8');
    try {
      const pending = jobs.get(rel);
      if (!pending) throw null;
      const faces = [];
      let b = 0, a = 0;
      for (const [i, f] of fonts.entries()) {
        const { mine } = pending[i];
        const buf = await pending[i].buf;
        const name = createHash('sha1').update(buf).digest('hex').slice(0, 12) + '.woff2';
        await writeFile(join(outDir, name), buf);
        const url = `/fonts/pixel/page/${name}`;
        faces.push(`@font-face { font-family: '${f.family}'; src: url('${url}') format('woff2');${f.extra ?? ''} font-display: swap; unicode-range: ${toRange([0x20, ...mine])}; }`);
        html = html.replaceAll(`href="${f.url}"`, `href="${url}"`);   // preload 換成小檔
        b += f.src.length; a += buf.length;
      }
      // 公演史那幾頁 (public/live/ 下排程重產的) 自己的 <style> 又宣告了一次大檔, 沒有 unicode-range → 照樣整個抓。
      // 跟 site-shell.css 那份重複 (這頁有掛 site-shell.css 才會走到這裡), 拿掉。
      html = html.replace(/@font-face\s*\{[^}]*\}/g, m => fonts.some(f => m.includes(`url('${f.url}')`)) && !m.includes('unicode-range') ? '' : m);
      await writeFile(file, html.replace('</head>', `<style data-page-px>${faces.join('\n')}</style></head>`));
      before += b; after += a; n++;
    } catch (e) {
      if (e) logger.warn(`${rel}: 切像素字小檔失敗, 這頁照舊用全站大檔 (${e})`);
      // html 這個變數可能換了一半的 preload, 從檔案重讀
      await writeFile(file, (await readFile(file, 'utf-8')).replace('</head>', `${whole}</head>`)).catch(() => {});
    }
  }
  logger.info(`像素字: ${n} 頁各自的小檔, 平均每頁 ${Math.round(before / (n || 1) / 1024)}KB → ${Math.round(after / (n || 1) / 1024)}KB`);
}

/**
 * 滑過去才浮出來的字 (清單頁的歌詞): 字在另外抓的 json 裡, 頁面上沒有。收進那頁的小檔的話一開頁就多抓一百 KB, 不收的話為了一句歌詞要抓兩個全站大檔 (226 KB)。
 * 所以另外切一份、宣告成自己的 family 名 (樣式裡排在 PX-JA / PX-ZH 前面), 真的畫到才會抓。切不成就沒有這個宣告, 照舊用大檔。
 * data 是 json 檔, 或一頁的 HTML (字在那頁標了 data-later 的 <script> 裡)。
 * css = 寫進那個樣式檔的最前面 (哪一頁都可能用到的), 不寫進頁面。這時候附 unicode-range: 兩種字各抓各的, 都沒有的字不會白抓。
 * @typedef {{ pages?: string[], css?: string, data: string[], faces: { family: string, from: string, text: (json: any) => string }[] }} Later
 * @param {string} root dist @param {Later[]} list @param {any} logger @param {ReturnType<typeof createSubsetCache>} cache
 */
async function laterFonts(root, list, logger, cache) {
  for (const { pages = [], css: sheet, data, faces } of list) try {
    const json = await Promise.all(data.map(async f => {
      const t = await readFile(join(root, f), 'utf-8');
      return JSON.parse(f.endsWith('.html') ? /** @type {RegExpMatchArray} */ (t.match(/<script\b[^>]*\bdata-later\b[^>]*>([\s\S]*?)<\/script>/))[1] : t);
    }));
    const css = [];
    for (const { family, from, text } of faces) {
      const src = await readFile(join('public', /** @type {{ url: string }} */ (PX_FACES.find(f => f.family === from)).url)), cps = await coverage(src);
      const mine = [...new Set([...json.map(text).join('')].map(c => /** @type {number} */ (c.codePointAt(0))))].filter(c => cps.has(c));
      const buf = await cache.get(src, mine), name = createHash('sha1').update(buf).digest('hex').slice(0, 12) + '.woff2';
      await writeFile(join(root, 'fonts', 'pixel', 'page', name), buf);
      css.push(`@font-face { font-family: '${family}'; src: url('/fonts/pixel/page/${name}') format('woff2'); font-display: swap;${sheet ? ` unicode-range: ${toRange(mine)};` : ''} }`);
      logger.info(`${sheet ?? pages.join('、')}: ${family} ${mine.length} 字 ${Math.round(buf.length / 1024)}KB, 畫到才抓`);
    }
    if (sheet) await writeFile(join(root, sheet), css.join('\n') + '\n' + await readFile(join(root, sheet), 'utf-8'));
    for (const dir of pages) {
      const file = join(root, dir, 'index.html');
      await writeFile(file, (await readFile(file, 'utf-8')).replace('</head>', `<style data-page-px-later>${css.join('')}</style></head>`));
    }
  } catch (e) { logger.warn(`${sheet ?? pages.join('、')}: 浮出來的字切不成小檔, 照舊用全站大檔 (${e})`); }
}

/**
 * @param {{ pages: string[], pageField?: Record<string, string>, pixelSkip?: string[], pixelData?: string[], pixelLater?: Later[] }} opts
 *   pages = dist 底下的資料夾 (例 'year'), 底下每個 index.html 都切粉圓小檔; 只要切一頁的寫到檔名 (例 'live/full/index.html')
 *   pageField = 只有內嵌資料的一個欄位用粉圓的資料夾 → 欄位名 (例 { kwic: 'zh' } 歌詞索引的中譯)
 *   pixelSkip = 不切像素字小檔的資料夾
 *   pixelData = 內容是 JS 抓資料畫的資料夾: 頁面 script 裡的字、script 抓的站內 json / js 的字也收進小檔
 *   pixelLater = 滑過去才浮出來的字: 哪幾頁 (資料夾) 或哪個樣式檔、字在哪幾個 json、從哪一個像素字切、叫什麼名字
 */
export default function pageFonts({ pages, pageField = {}, pixelSkip = [], pixelData = [], pixelLater = [] }) {
  return {
    name: 'page-fonts',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const t0 = performance.now();
        // worker 開了就一定要關 (開著的 thread 會讓 node 不結束, build 卡住): 所以要先算的 (depVersions 可能丟錯) 放在開 worker 之前
        const versions = await depVersions();
        const pool = createSubsetPool({ subset: subsetFont, logger });
        /** @type {ReturnType<typeof createSubsetCache>} */
        let cache;
        try {
          cache = createSubsetCache({ dir: CACHE_DIR, subset: pool.subset, versions, options: SUBSET_OPTIONS, disk: process.env.PAGE_FONTS_CACHE !== '0' });
        } catch (e) { await pool.close(); throw e; }
        try { await run(root, logger, cache); } finally {
          await pool.close();
          const removed = await cache.prune();
          const { hit, cut, reused, bad, ms } = cache.stats;
          const { workers, byWorker, byMain, died } = pool.stats;
          logger.info(`字型小檔快取${cache.enabled ? '' : ' (硬碟快取沒開, 只有同一次 build 裡不重切)'}: 命中 ${hit}、重切 ${cut}、同一次 build 重複的 ${reused} 次直接沿用`
            + `${bad ? `、壞掉重切的快取檔 ${bad}` : ''}${removed ? `、清掉舊項目 ${removed}` : ''}; 有在切字 / 讀快取的時間 ${(ms / 1000).toFixed(1)} 秒, 整段 ${((performance.now() - t0) / 1000).toFixed(1)} 秒`
            + (cut ? `; 重切的${workers ? ` ${workers} 條 worker 切了 ${byWorker}、` : ''}主執行緒切了 ${byMain}${died ? ` (worker 掛了 ${died} 條)` : ''}` : ''));
        }
      },
    },
  };

  // 原本 hook 裡的內容原封不動搬下來 (縮排沒動, diff 才看得出改了哪幾行): 外面包一層是為了中途 return 也會印快取那一行、清舊檔
  /** @param {string} root @param {any} logger @param {ReturnType<typeof createSubsetCache>} cache */
  async function run(root, logger, cache) {
        let css;
        try { css = await readFile(CSS, 'utf-8'); } catch (e) { logger.warn(`讀不到 ${CSS}, 跳過 (${e})`); return; }
        const slices = [...css.matchAll(FACE)].map(m => ({ url: m[1], cps: parseRange(m[2]) }));
        if (!slices.length) { logger.warn(`${CSS} 裡找不到粉圓切片, 跳過`); return; }
        const head = slices.find(s => s.url.endsWith('/oh-00.woff2'));
        const outDir = join(root, 'fonts', 'openhuninn', 'page');
        await mkdir(outDir, { recursive: true });
        /** @type {Map<string, Buffer>} */
        const srcCache = new Map();

        // 每頁每片要切的字先算好、全部丟給快取 (N98: 快取沒有的 worker 同時切), 再照原本的順序一頁一頁等結果、寫檔
        /** @type {{ file: string, html: string, jobs: { src: Buffer, mine: number[], buf: Promise<Buffer> }[] }[]} */
        const plan = [];
        for (const sub of [...pages, ...Object.keys(pageField)]) {
          let files = sub.endsWith('.html') ? [join(root, sub)] : [];
          if (!files.length) try {
            files = (await readdir(join(root, sub), { recursive: true })).map(slash)
              .filter(f => f === 'index.html' || f.endsWith('/index.html')).map(f => join(root, sub, f));
          } catch { continue; }
          for (const file of files) try {
            const html = await readFile(file, 'utf-8');
            const cps = new Set([...(pageField[sub] ? fieldText(html, pageField[sub]) : pageText(html))].map(c => c.codePointAt(0)));
            const jobs = [];
            for (const s of slices) {
              if (s === head) continue;
              const mine = [...cps].filter(c => s.cps.has(c));
              if (!mine.length) continue;
              if (!srcCache.has(s.url)) srcCache.set(s.url, await readFile(join('public', s.url)));
              const src = /** @type {Buffer} */ (srcCache.get(s.url));
              const buf = cache.get(src, mine);
              buf.catch(() => {});   // 失敗的到下面 await 的時候才處理; 先接住, 不然 Node 當成沒人管的 rejection
              jobs.push({ src, mine, buf });
            }
            plan.push({ file, html, jobs });
          } catch (e) {
            // 這頁的 HTML 沒動 → 照舊用共用切片
            logger.warn(`${file.slice(root.length)}: 切粉圓小檔失敗, 這頁照舊用共用切片 (${e})`);
          }
        }
        for (const { file, html, jobs } of plan) try {
          const faces = [];
          let bytes = 0, before = 0;
          for (const { src, mine, buf: pending } of jobs) {
            const buf = await pending;
            const name = createHash('sha1').update(buf).digest('hex').slice(0, 12) + '.woff2';
            await writeFile(join(outDir, name), buf);
            bytes += buf.length;
            before += src.length;
            faces.push(`@font-face { font-family: 'READ'; src: url('/fonts/openhuninn/page/${name}') format('woff2'); font-display: swap; unicode-range: ${toRange(mine)}; }`);
          }
          if (!faces.length) continue;
          await writeFile(file, html.replace('</head>', `<style data-page-font>${faces.join('\n')}</style></head>`));
          logger.info(`${file.slice(root.length)}: 粉圓 ${faces.length} 片 ${Math.round(before / 1024)}KB → 自己的小檔 ${Math.round(bytes / 1024)}KB`);
        } catch (e) {
          // 這頁的 HTML 沒動 → 照舊用共用切片
          logger.warn(`${file.slice(root.length)}: 切粉圓小檔失敗, 這頁照舊用共用切片 (${e})`);
        }
        await pixelPages(root, pixelSkip, pixelData, logger, cache);
        await laterFonts(root, pixelLater, logger, cache);
  }
}
